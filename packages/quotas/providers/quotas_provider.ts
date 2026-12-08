import { defineCapability, definePlugin } from '@adonisjs-lasagna/sol/plugin'
import { METERING_CONTRACT_VERSION } from '@adonisjs-lasagna/sol/metering'
import { QuotaService } from '../src/quota_service.js'
import type { QuotaRedis } from '../src/types.js'
import { readAssignedPlan } from '../src/plan_storage.js'
// Imported for its side effect on the type graph and for nothing else: `src/types.ts` augments
// sol's `SatelliteConfigRegistry` with the `plans` block, and that augmentation is what makes
// `getConfig().plans` below typecheck. Without this import the augmentation would be a `declare
// module` nothing applied, which is a control resolved and read by nobody.
import type {} from '../src/types.js'

/**
 * The quotas satellite's provider.
 *
 * It binds the engine as a singleton, and the Redis handle is resolved INSIDE the per-call seam
 * rather than once at construction, so a process that boots before Redis is reachable still
 * gets a service, and the first call is the one that fails under its declared posture. Resolving
 * once at bind time would turn a transient startup outage into a permanently broken binding,
 * which is the shape findings 13 and 14 of the round of 2026-11-05 measured on the connection
 * ceiling: a read awaited once with nothing looking again.
 *
 * Nothing in this module's body imports a service that touches `app.booted`. Both halves of the
 * wiring, the Redis client and sol's `ResilienceService`, are reached with a lazy `import()`
 * inside the factory. `src/plan_storage.ts` is the one static import past the kernel's own
 * entries, and it is bare-safe for the same reason: its three imports, sol's root, its
 * `/isolation` entry and the plan model, are all inside the function that performs the read.
 */
export default definePlugin({
  name: 'quotas',
  satelliteApi: 1,
  pluginApiVersion: 1,
  packageName: '@adonisjs-lasagna/quotas',

  bind: (app) => {
    app.container.singleton(QuotaService, async () => {
      const [{ ResilienceService }, { getConfig }] = await Promise.all([
        import('@adonisjs-lasagna/sol/observability'),
        import('@adonisjs-lasagna/sol'),
      ])
      const resilience = await app.container.make(ResilienceService)

      return new QuotaService({
        redis: async () => {
          const redis = await import('@adonisjs/redis/services/main').then((m) => m.default)
          // The peer is REQUIRED for this package, unlike the metrics satellite's: a quota
          // engine with no store cannot degrade to an in-process counter, because a per-process
          // budget is not a budget. A missing client surfaces here, inside the fail-closed
          // runner, so `reserve` refuses the request rather than admitting unmetered work.
          return redis as unknown as QuotaRedis
        },
        resilience,
        // READ THROUGH `getConfig()` AND NOT `app.config.get()`, which is what makes the
        // augmentation a control. `getConfig` returns sol's RESOLVED config, so `plans` is typed
        // here only because this package augments `SatelliteConfigRegistry`; drop the augmentation
        // and tsc refuses this line. An `app.config.get<MyShape>()` would have typechecked with no
        // augmentation at all, because the shape is the caller's assertion rather than sol's.
        //
        // Read on every call rather than captured once, so a config the host reloads is not cached
        // behind a binding that outlives it.
        plans: () => getConfig().plans,
        assignments: readAssignedPlan,
      })
    })
  },

  /**
   * MTR-05's provision: this engine IS the `metering` capability sol declares.
   *
   * ## The key and the shape are sol's, and that is the point rather than a formality
   *
   * `LasagnaCapabilities` carries `metering: MeteringRail` in the KERNEL, so this provision is
   * checked against a type this package did not write. `defineCapability`'s typed overload keys
   * `api` on that interface, which is what makes the line below a compile error the day this
   * engine stops satisfying the contract: a provider inventing its own shape and staying
   * nominally compatible is the defect `02-boundary.md` and MTR-04 both exist to end.
   *
   * ## Why the api is resolved and not constructed here
   *
   * `bind` above registers the engine as a container singleton whose Redis handle is resolved
   * inside the per-call seam, so a process that boots before Redis is reachable still gets a
   * service. Newing a second one here would give the fleet two engines with two lazily-bound
   * clients and no shared state worth having, and `provides` resolves through the same container,
   * so the capability and `resolver.make(QuotaService)` are the same object.
   */
  provides: async (app) => [
    defineCapability({
      name: 'metering',
      api: await app.container.make(QuotaService),
      contractVersion: METERING_CONTRACT_VERSION,
    }),
  ],
})
