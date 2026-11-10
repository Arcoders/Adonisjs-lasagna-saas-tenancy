import type { InstallerContext, ProviderInstaller } from './installer.js'

/**
 * The per-tenant job queue, which this installer no longer registers.
 *
 * CTR-02 of `12-contracts.md` makes the queue a published binding, `observability/queue.ts`, which
 * ABI-08 requires to be a declaration in a directory `/observability` owns. The carried service was
 * a container singleton and its own docblock said why it HAD to be one: it holds a per-tenant handle
 * map, so a fresh instance per call would leak one ioredis connection per dispatch and would make
 * `destroy` and the stats read see an empty map. A published `const` beside that registration would
 * be precisely the second instance that docblock warns about, so the registration goes and the
 * module const is the one instance. It is still the only thing here owning a libuv handle, and the
 * provider still drains it in shutdown through `closeOwnedHandles`, which now reaches the same
 * object the dispatch path uses rather than resolving the class.
 *
 * What is left in this installer is the half that was never about the singleton: registering sol's
 * own jobs with the queue package's Locator.
 */
export const queueWiring: ProviderInstaller = {
  name: 'queue',

  // Register package jobs with @adonisjs/queue's Locator. Host apps
  // auto-discover from `app/jobs/**`, which doesn't reach node_modules,
  // so without this dispatched InstallTenant/etc. dead-letter at the worker.
  // Best-effort: a host without @adonisjs/queue just skips it.
  async boot(ctx: InstallerContext): Promise<void> {
    try {
      const { Locator } = await import('@adonisjs/queue')
      const jobs = await import('../jobs/index.js')
      // The scheduler's tick job is registered by name because the `/jobs` barrel publishes
      // only the two jobs a host queues, and a job the queue never registered fails every
      // plugin schedule's tick at the worker.
      const { default: TenantSchedulerTickJob } =
        await import('../jobs/unpublished/tenant_scheduler_tick_job.js')
      for (const exported of [...Object.values(jobs), TenantSchedulerTickJob]) {
        // Skip type-only re-exports, which erase to undefined at runtime.
        if (
          typeof exported !== 'function' ||
          typeof (exported as { dispatch?: unknown }).dispatch !== 'function'
        ) {
          continue
        }
        const JobClass = exported as { name: string; options?: { name?: string } }
        Locator.register(JobClass.options?.name ?? JobClass.name, JobClass as never)
      }
    } catch (error) {
      // Deferred to app.booted: this runs during boot(), before the eager
      // `@adonisjs/core/services/logger` binding exists (same constraint as the
      // rowscope warning), and a dropped warning here would hide a real dispatch gap.
      ctx.warnWhenBooted((logger) =>
        logger.warn(
          { err: (error as Error)?.message },
          '[multitenancy] could not auto-register queue jobs with the @adonisjs/queue Locator — dispatch a job through a worker only if you register them yourself'
        )
      )
    }
  },
}
