import { definePlugin } from '@adonisjs-lasagna/sol/plugin'
import type { ScopeAdmissionSet } from '@adonisjs-lasagna/sol/types'
import { MetricsService } from '../src/metrics_service.js'
import { InMemoryCounterStore } from '../src/in_memory_counter_store.js'
import type { FlushTenancy } from '../src/types.js'

/**
 * Which tenant states a flush may enter, written out here because sol does not publish the set.
 *
 * Sol's own `OPERATIONAL_ADMITS` is exactly this list and lives in
 * `packages/sol/src/scope/active_tenant_scope.ts`, which no entry exports, so a satellite that
 * needs an operator-side admission set re-types it. That is a measured gap rather than a
 * preference and it is named here because this is where a reader meets the duplicate.
 *
 * The set is WIDE on purpose and the reason is the drain's subject: a counter exists for whatever
 * state its tenant was in when the request was served, so admitting `serve` alone would make every
 * flush throw on the first suspended tenant and leave the rest of the fleet unflushed. A suspended
 * or soft-deleted tenant's counters are the ones an operator investigating a bill most wants.
 */
const FLUSH_ADMITS: ScopeAdmissionSet = [
  'serve',
  'suspended',
  'soft-deleted',
  'deleted-status',
  'provisioning',
  'failed',
  'unrecognised-status',
]

/**
 * The drain's claim seam, which is the production half of the user's decision of 2026-12-08: the
 * metrics flush writes one tenant at a time, inside that tenant's own claim, through sol's
 * published `tenancy.run` and `withBackofficeRls`.
 *
 * BOTH IMPORTS ARE LAZY, for the reason every other import in this file is: this module is a
 * provider and is imported by a host's `adonisrc.ts` before anything has booted. Sol's root entry
 * and its `/isolation` entry are both bare-safe, which `check-entry-bare-import.mjs` holds over all
 * nineteen, so the laziness here buys loading order rather than importability.
 *
 * `currentScope()` is read rather than asserted, and the refusal names what happened: `tenancy.run`
 * establishes the scope and hands `fn` nothing, so the only way this can be absent is sol's own
 * door having changed, which is worth a sentence rather than a `!`.
 */
const FLUSH_TENANCY: FlushTenancy = {
  tenants: async (ids) => {
    const { resolveTenantRepository } = await import('@adonisjs-lasagna/sol/sdk')
    const repo = await resolveTenantRepository()
    // ONE query for the whole fleet the keys named, and `includeDeleted` is true because
    // `FLUSH_ADMITS` admits a soft-deleted tenant: a repository that filtered them out would make
    // that admission unreachable and the two would disagree with nothing to say so.
    return repo.whereIn([...ids], true)
  },
  write: async (tenant, fn) => {
    const [{ tenancy, currentScope }, { withBackofficeRls }] = await Promise.all([
      import('@adonisjs-lasagna/sol'),
      import('@adonisjs-lasagna/sol/isolation'),
    ])
    await tenancy.run(tenant, { entry: 'command', accepts: FLUSH_ADMITS }, async () => {
      const scope = currentScope()
      if (!scope) {
        throw new Error(
          `[metrics] the flush entered tenant ${tenant.id} and sol reports no active scope, so ` +
            `there is no claim to write the counters under. Nothing was written for this tenant.`
        )
      }
      await withBackofficeRls(scope, fn)
    })
  },
}

/**
 * The metrics satellite's provider.
 *
 * THE ABI ASSERTION IS NOT WRITTEN HERE AND THAT IS THE POINT. `definePlugin` runs both
 * backstops, the Satellite ABI and the facade contract, at the head of its own `boot()`, so
 * a satellite cannot ship a provider that forgets them. The two integers below are the
 * literals those backstops compare, and they MIRROR
 * `package.json#lasagnaSatellite.satelliteApi` and `.pluginApiVersion`. A mirror that
 * nothing checks drifts, which is what `check-abi-boot-assertion.mjs` is for.
 *
 * Nothing in this module's body imports a service that touches `app.booted`. The redis
 * adapter is reached from inside the container factory, which runs on resolution rather than
 * at import, so this file can be imported by a process that has not booted an app.
 */
export default definePlugin({
  name: 'metrics',
  satelliteApi: 1,
  pluginApiVersion: 1,
  packageName: '@adonisjs-lasagna/metrics',

  bind: (app) => {
    app.container.singleton(MetricsService, async () => {
      const { createRedisCounterSeams } = await import('../src/adapters/redis_counter_store.js')
      const seams = await createRedisCounterSeams()

      if (seams !== undefined) {
        return new MetricsService({ ...seams, tenancy: FLUSH_TENANCY })
      }

      // ANNOUNCED ONCE, HERE, rather than per metric. The sink keeps working because every
      // caller in this tree emits best-effort off the reject path and a throw here would
      // break a request to report a counter. What the host loses is said plainly, because
      // "metrics are on" and "metrics are on, in this process only, until it restarts" are
      // different enough that an operator reading a flat dashboard deserves to know which
      // one they have.
      console.warn(
        '[metrics] @adonisjs/redis is not installed, so counters are kept in this process ' +
          'only: they are lost on restart and never aggregated across instances. Install the ' +
          'peer to get a shared store.'
      )
      return new MetricsService({ store: new InMemoryCounterStore() })
    })
  },
})
