// CARRIED FROM `packages/satellite-test-kit/src/runner_entries.ts` AT `e861abd`. The kit itself
// is NOT carried: its manifest declares the kernel sol replaces as a dev dependency, which in the
// frozen root resolved to a sibling workspace and here resolves to nothing, so wave 1's own
// `npm install --package-lock-only` dies E404 on it
// (`DECISION-2026-09-19-greenfield-execution.md` section D, reproduced). So the harness the
// baseline ledger's rows 8, 9 and 10 say sol inherits on day one is carried file by file into this
// kernel-owned home, and `satellite-test-kit` stays on the migration list as a later rewiring of
// its other consumers.
//
// Thin unit-suite runner entry shared by every package's `bin/test.ts`, so the
// 6+ byte-identical copies collapse to one call and the harness globs live in a
// single place (`guarantees.ts`). Side-effectful (calls `run()`); like
// `run_integration_suite.ts` it is NOT in the kit's coverage include: its only
// logic is the glob selection, which is unit-tested in `guaranteeGlobs`, and the
// exit fold, which is unit-tested in `decideUnitExit`.
//
// Boot-safe: imports only `@japa/runner` / `@japa/assert` (no `@adonisjs/*`
// service touches `app.booted` at import time), and is reached from the no-build
// unit loop via a relative source path.

import { configure, processCLIArgs, run } from '@japa/runner'
import { assert } from '@japa/assert'
import { guaranteeGlobs, type GuaranteeGlobsOptions } from './guarantees.js'
import { resolveOrderedSpecFiles } from './spec_order.js'
import { decideUnitExit, summariseUnitRun, type SummaryLike } from './runner_logic.js'

export interface RunUnitSuiteOptions extends GuaranteeGlobsOptions {
  /**
   * Allow a run that matched no spec files to pass. Off by default: a glob that
   * matches nothing reports no error and would otherwise exit 0 having verified
   * nothing, which is the most expensive kind of green there is.
   */
  allowEmpty?: boolean
}

/**
 * Run a package's unit suite: the guarantee unit-leaf specs plus, when
 * `withArchitecture` is set, the architecture specs (globs from
 * {@link guaranteeGlobs}).
 *
 * Files are resolved through {@link resolveOrderedSpecFiles} so the run order is
 * deterministic (sorted), matching the integration runner; passing a `files`
 * thunk bypasses japa's unsorted fast-glob discovery while keeping its default
 * file-URL contract.
 *
 * No `reporters` is passed on purpose. Japa's default is already the spec
 * reporter (spec locally, spec+github under GitHub Actions, dot under an AI
 * agent); forcing `activated: ['spec']` would drop the CI GitHub annotations,
 * and there is no `@japa/spec-reporter` plugin in this repo to import.
 *
 * The exit code is recomputed in `.finally` rather than left to japa, for the two
 * reasons written on {@link decideUnitExit}: japa's exceptions monitor flips the
 * run to exit 1 on any unhandled rejection WITHOUT naming it, and a run that
 * matched zero specs exits 0. The integration runner grew both fixes and the unit
 * runner, which is the one every package actually calls, never got either.
 */
export function runUnitSuite(options: RunUnitSuiteOptions = {}): void {
  processCLIArgs(process.argv.splice(2))
  const globs = guaranteeGlobs(options).unit
  const cwd = process.cwd()

  // Observed, never swallowed. Unlike the integration path there is no benign
  // rejection here, so the handler's whole job is to make sure the next
  // occurrence names itself instead of vanishing into a bare exit 1.
  let sawProcessError = false
  const onProcessError = (reason: unknown): void => {
    sawProcessError = true
    console.error('[sol] unit run: process-level error, printed where it fired:')
    console.error(reason)
  }
  process.on('unhandledRejection', onProcessError)
  process.on('uncaughtException', onProcessError)

  // Captured so `.finally` can read the authoritative result. `runner:end` fires
  // only when execution reached a clean end, so it doubles as proof the run
  // completed rather than aborting early.
  let capturedRunner: { getSummary(): SummaryLike } | undefined
  let runnerEnded = false
  const captureRunner = ({ runner, emitter }: { runner: any; emitter: any }): void => {
    capturedRunner = runner
    emitter.on('runner:end', () => {
      runnerEnded = true
    })
  }

  configure({
    files: () => resolveOrderedSpecFiles(globs, cwd),
    plugins: [assert(), captureRunner],
  })

  void Promise.resolve(run()).finally(() => {
    let summary: SummaryLike | undefined
    try {
      summary = capturedRunner?.getSummary()
    } catch {
      summary = undefined
    }

    // THE TALLY IS PRINTED HERE AND NOT BY THE REPORTER, which is the repair for a measurement defect
    // rather than a nicety: japa's error printer crashes on this tree and takes its own "Tests N
    // failed" line with it, so for one commit the suite's failure count was read by counting the
    // error blocks that survived, which answered five over a run with seventeen failures. `.finally`
    // runs after the reporter, so nothing the reporter throws can reach this line.
    // `summariseUnitRun` carries the whole measurement and its spec.
    console.error(summariseUnitRun(summary))

    const { code, reason } = decideUnitExit({
      sawProcessError,
      runnerEnded,
      summary,
      currentExitCode: Number(process.exitCode ?? 0),
      allowEmpty: options.allowEmpty ?? false,
      suiteGlobs: globs,
      cwd,
    })

    if (reason !== undefined) console.error(reason)
    // `process.exitCode`, not `process.exit()`: there is no pg handle to escape
    // from on this path, and letting the process end on its own keeps the
    // reporter's last writes from being truncated on Windows.
    process.exitCode = code
  })
}
