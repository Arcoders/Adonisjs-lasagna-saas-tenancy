import type { ApplicationService } from '@adonisjs/core/types'
import { refuseIsolationVerification } from '../../isolation/unpublished/isolation_verification_gate.js'

/**
 * What sol does when a boot-time refusal fires in provider `ready()`, which is the phase that runs
 * AFTER the HTTP server is already listening.
 *
 * ROOT 1 OF THE ROUND OF 2026-11-07, AND THE CLAIM IT FALSIFIED WAS SOL'S OWN. ISO-05's and ISO-06's
 * choke moved to `ready` because that is the first phase whose model registry is complete, and the
 * move was written down with the words "that window is milliseconds on a cold process and the
 * refusal still takes the process down, since a throw here rejects `app.start()`". The second half
 * is false on the shipped host shape, and two lenses reproduced it independently against the real
 * `@adonisjs/application`:
 *
 * `app.start(cb)` awaits `warmUp()`, then `cb()`, which binds `server.handle` and listens, and only
 * then `providersManager.ready()`. A throw here rejects `app.start()`, and the starter kit's
 * `bin/server.ts` catches it with `process.exitCode = 1; prettyPrintError(error)`. Setting
 * `exitCode` does NOT exit: the listening socket is an active handle, so the loop never drains. The
 * measured result is a process that stays alive, answers requests, reports `isReady: false`, and has
 * run only the installers up to the one that threw, so sol's own resolution-cache invalidation and
 * scheduler arming never happen. `/readyz` answers 200 throughout, because no built-in check reads
 * the protected-set report, so an orchestrator keeps the pod in rotation. A host that does NOT catch
 * is killed by Node's default unhandled-rejection handler, which means the host was punished for
 * having the catch the framework's own starter kit ships.
 *
 * WHY THIS IS NOT FIXED BY MOVING THE PHASE AGAIN. Measured in the framework: `warmUp()` is
 * `providersManager.start()`, then the `starting` hooks, then the preload imports, and host models
 * register during those preloads. `app.booted(handler)` runs its handler IMMEDIATELY once the app is
 * booted, so it is not a later hook. There is therefore NO lifecycle phase that both sees the host's
 * model registry and precedes the listen, and `ready` was the only available answer rather than a
 * careless one. What was missing is this: having refused, sol has to stop the process itself instead
 * of trusting a rejection to do it.
 *
 * WHAT IT DOES, IN ORDER, AND WHY THAT ORDER. The refusal is printed first and synchronously,
 * because everything after it can be truncated and the operator needs the reason more than the
 * mechanism needs tidiness. Then `app.terminate()`, which is the framework's own way out and the one
 * thing that closes the listening socket: `#monitorAppAndServer` closes the node server on
 * `app.terminating()`, so this is what makes the host stop answering. Then, only if the process is
 * still alive, `process.exit(1)`, because `terminate()` cannot promise that no host handle is left
 * holding the loop open and a serving process that failed its tenant-isolation verification is the
 * one state this package exists to make impossible.
 *
 * THE EXIT IS A SEAM, NOT A CALL, for the reason every seam in this package is one: a spec that
 * drove this function with the real `process.exit` would take the test runner with it, so the
 * function would be the one piece of the refusal path no case could reach.
 */
export interface BootRefusalTerminator {
  /** Printed synchronously, before anything that can be truncated. */
  report: (message: string) => void
  /** The framework's way out: closes the listening socket. */
  terminate: (app: ApplicationService) => Promise<void>
  /** The last resort, reached only when the loop is still alive. */
  exit: (code: number) => void
}

const REAL: BootRefusalTerminator = {
  report: (message) => console.error(message),
  terminate: async (app) => {
    await app.terminate()
  },
  exit: (code) => {
    process.exit(code)
  },
}

let terminator: BootRefusalTerminator = REAL

/** Test seam. See this module's docblock for why the exit is one. */
export function __setBootRefusalTerminatorForTests(
  next: Partial<BootRefusalTerminator> | undefined
): void {
  terminator = next === undefined ? REAL : { ...REAL, ...next }
}

/**
 * Stop serving, having refused.
 *
 * It swallows nothing and returns nothing: the caller rethrows, so a host that reads `app.start()`'s
 * rejection still sees the original error with its original stack. What this adds is that the socket
 * is shut and the process ends, which is what the invariant's fail posture always said happened.
 */
export async function stopServingAfterBootRefusal(
  app: ApplicationService,
  error: unknown
): Promise<void> {
  const reason = error instanceof Error ? error.message : String(error)
  terminator.report(
    `multitenancy: a boot-time verification refused this process AFTER the HTTP server began ` +
      `listening, which is the phase ISO-05 and ISO-06 run in because it is the first one that can ` +
      `see the host's model registry. sol is closing the server and ending the process: a node that ` +
      `could not verify its tenant isolation must not serve. The refusal was: ${reason}`
  )

  // THE GATE IS CLOSED BEFORE THE SOCKET AND THE ORDER IS THE WHOLE POINT. A request already waiting
  // on the verification has to be refused before `terminate()` closes the server, because
  // `server.close()` waits for what is in flight and a request blocked on a gate nothing settles is
  // in flight for ever: closing first turns that wait into a 500 and lets the teardown finish. It is
  // after the report so the operator's reason still arrives before anything that can be truncated,
  // and it is here rather than beside the choke because this is the one function every boot refusal
  // reaches, isolation's own and any other installer's. See `isolation_verification_gate.ts`.
  refuseIsolationVerification(error)

  // Best effort, and deliberately not allowed to mask the refusal: a `terminate()` that throws on
  // the way down must not replace the reason the process is going down at all.
  try {
    await terminator.terminate(app)
  } catch {
    terminator.report(
      'multitenancy: app.terminate() itself failed on the way down. Exiting regardless.'
    )
  }

  terminator.exit(1)
}
