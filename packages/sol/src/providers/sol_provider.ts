import type { ApplicationService } from '@adonisjs/core/types'
import { assertSingleKernel, resolverFor } from '../boot/single_kernel.js'
import { INSTALLERS, createInstallerContext, type InstallerContext } from '../boot/installers.js'
import { stopServingAfterBootRefusal } from '../boot/unpublished/boot_refusal.js'
import { refuseIsolationVerification } from '../isolation/unpublished/isolation_verification_gate.js'

/**
 * Sol's provider: a thin orchestrator over an ordered array of per-subsystem installers
 * (`INSTALLERS`). Each installer owns its slice of the AdonisJS lifecycle (the singleton
 * registrations, the boot-time wiring, the start-time asserts, the ready-time arming), so this class
 * holds no subsystem logic of its own. It iterates the installers in array order for
 * register/boot/start/ready, and generalizes the old `#disposers` registry (PLD-6) via
 * `ctx.addDisposer`, which shutdown() runs LIFO.
 *
 * This mirrors the native AdonisJS idiom (`@adonisjs/core`'s AppServiceProvider runs an ordered
 * sequence of per-concern register methods; `@adonisjs/lucid`'s provider delegates to internal
 * `src/bindings/` modules) and dogfoods the same decomposition the package already ships as
 * `definePlugin` for satellites.
 *
 * It is published, and it is published from its own entry, for the reason in
 * `DECISION-2026-09-19-greenfield-execution.md` section H: the kernel this one replaces published
 * `./providers/multitenancy_provider` and wrote that exact string into the host's own `adonisrc.ts`,
 * while `03-abi.md`'s designed set had eighteen entries and none of them was a provider, so the rule
 * `20-execution.md` calls more important than the waves lived inside a module no host could load.
 * Running the line a host runs after the rename gave `ERR_PACKAGE_PATH_NOT_EXPORTED`.
 *
 * `register()` refuses to run beside the kernel it replaces BEFORE it binds anything, sol's own
 * singletons included: the race this refuses is a race between two providers' container bindings, so
 * the refusal has to come first. The resolver is built from the application root, which is the whole
 * of what `single_kernel.ts` learned from the closing round of 2026-09-20: resolving from this
 * module's own URL asks whether SOL's directory can reach the legacy package, a different question
 * with a different answer under pnpm and yarn.
 *
 * @public
 * @publishedFor host-facing: a host registers this provider by string from its own `adonisrc.ts`,
 * so no workspace ever imports it and `03-abi.md`'s ABI-04 demand scan will always see zero
 * consumers for it. That is the first of the three reasons that invariant accepts.
 */
export default class SolProvider {
  /** Lifecycle disposers, torn down LIFO in shutdown(). Populated via ctx.addDisposer in ready(). */
  #disposers: Array<() => void | Promise<void>> = []
  readonly #ctx: InstallerContext

  constructor(protected app: ApplicationService) {
    this.#ctx = createInstallerContext(app, (dispose) => this.#disposers.push(dispose))
  }

  register(): void {
    assertSingleKernel(resolverFor(this.app.appRoot))
    // Synchronous, like the framework's own providers: singleton factories are lazy.
    for (const installer of INSTALLERS) installer.register?.(this.#ctx)
  }

  async boot() {
    // Sequential (not Promise.all): FoundationWiring must commit the config
    // singleton before any later installer reads getConfig(), and the array order
    // encodes the remaining boot dependencies.
    for (const installer of INSTALLERS) await installer.boot?.(this.#ctx)
  }

  async start() {
    for (const installer of INSTALLERS) await installer.start?.(this.#ctx)
  }

  async ready() {
    // THE REFUSAL HAS TO STOP THE PROCESS ITSELF HERE, which is root 1 of the round of 2026-11-07.
    // This phase runs AFTER `app.start`'s callback has bound and listened, so a throw rejects
    // `app.start()` into the starter kit's `process.exitCode = 1` catch, and that does not exit while
    // a listening socket holds the loop open: the measured result was a process that kept answering
    // requests, never ready, with the installers after the refusal never run. See
    // `stopServingAfterBootRefusal` for the measurement and for why moving the phase again is not an
    // option. The error is rethrown unchanged, so a host reading the rejection sees what it always saw.
    //
    // It is NOT wrapped around the choke's own call site, which `check-rls-probe-choke.mjs` requires
    // to sit at the top level of its host method inside no try, loop or conditional. Catching one
    // layer out, in the dispatcher, is what keeps both that rule and this one.
    try {
      for (const installer of INSTALLERS) await installer.ready?.(this.#ctx)
    } catch (error) {
      await stopServingAfterBootRefusal(this.app, error)
      throw error
    }
  }

  /**
   * Graceful teardown on `app.terminate()` (the SIGTERM path in worker/web
   * processes). Three steps, in order:
   *
   * 1. Run the lifecycle disposers registered during ready() in reverse (LIFO),
   *    chiefly the resolution-cache-invalidation listeners, so our emitter
   *    subscriptions are detached before the singletons they reference are torn
   *    down.
   * 2. Close the long-lived libuv handles our singletons own (see
   *    `closeOwnedHandles`), chiefly `TenantQueueService`'s per-tenant
   *    BullMQ queues, whose ioredis sockets would otherwise keep the event loop
   *    alive after terminate() and hang the process until SIGKILL.
   * 3. Invalidate module-level caches that hold references to container
   *    singletons (see `resetModuleCaches` for the why).
   *
   * Handles before caches: dropping the module-cache references before releasing
   * the sockets would orphan the very services that still own them.
   */
  async shutdown() {
    // A GATE THAT NEVER SETTLED IS CLOSED HERE, so a waiter cannot hold a promise nothing will ever
    // settle. It is the one remaining shape: `start()` armed the verification, `ready()` never
    // reached the choke, and no boot refusal ran either, which is what happens when `app.start()`'s
    // own callback throws on the way to listening. A gate that already verified stays verified, so
    // this refuses nothing on an ordinary teardown; `refuseIsolationVerification` carries that.
    refuseIsolationVerification(
      new Error('the application terminated before sol verified isolation')
    )

    // LIFO teardown of what ready() wired (the cache-invalidation listeners),
    // before the singletons they close over are released below. Each disposer is
    // isolated: a throwing one must never skip closeOwnedHandles, which drains the
    // BullMQ sockets that otherwise keep the event loop alive and hang SIGTERM.
    for (const dispose of this.#disposers.reverse()) {
      try {
        await dispose()
      } catch (error) {
        const logger = await this.app.container.make('logger').catch(() => undefined)
        logger?.warn(
          { err: (error as Error)?.message },
          '[multitenancy] a shutdown disposer threw; continuing teardown'
        )
      }
    }
    this.#disposers = []

    const { closeOwnedHandles } = await import('../boot/shutdown_handles.js')
    await closeOwnedHandles(this.app)

    const { resetModuleCaches } = await import('../boot/shutdown_caches.js')
    await resetModuleCaches()
  }
}
