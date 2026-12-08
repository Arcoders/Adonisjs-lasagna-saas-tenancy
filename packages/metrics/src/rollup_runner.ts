import { getConfig } from '@adonisjs-lasagna/sol'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import TenantMetric from './models/tenant_metric.js'
import TenantMetricMonthly from './models/tenant_metric_monthly.js'
import {
  buildMonthlyRollupSql,
  monthBuckets,
  monthChunkBounds,
  resolveRollupWindow,
} from './rollup.js'
import type { FlushTenancy, MetricsFleetRead, RollupOutcome } from './types.js'

/**
 * The monthly rollup's EXECUTOR, which is the glue `src/rollup.ts` has described since it landed
 * and which nothing in this package had.
 *
 * WHY IT IS A MODULE OF ITS OWN AND NOT A FEW LINES IN EITHER NEIGHBOUR. `src/rollup.ts` is this
 * wave's first carried row and it landed BYTE-IDENTICAL, so its blob is the one thing rule 1 of
 * `scripts/check-satellite-carried-diff.mjs` holds in this tree; adding the IO to it would move
 * that blob and the row would have to claim an edit an apply tool never made. `src/flusher.ts` is a
 * `rewritten` row and is held the same way, by reversal. And the service cannot hold it inline for
 * the reason its own `#flushSeams` docblock gives: the two models below import sol's model base and
 * therefore Lucid, and `metrics_service.ts` is the module every emitting caller loads on the
 * request path. So the shape here is the flusher's exactly, a module the service reaches by a lazy
 * import, which is also what makes this function testable against two fakes.
 *
 * THE RUN IS TWO DIFFERENT KINDS OF ACCESS AND THAT IS THE WHOLE DESIGN. Discovery is a read across
 * every tenant, so it is a platform session the provider opens with `shared-plane:read`; the write
 * is one claim per tenant, because ISO-13's policy admits a row into `tenant_metrics_monthly` only
 * under the claim of the tenant it belongs to. Neither half is a preference: a tenant cannot be
 * discovered from inside its own claim, and a platform session cannot write to a tenant's row at
 * all, which `06-isolation.md`'s ISO-13 says in those words.
 *
 * AND THE FROZEN STATEMENT IS CORRECT PER TENANT WITHOUT MOVING A BYTE, which is the measurement
 * that made this row cheap and is worth stating because the flush's equivalent was not.
 * `buildMonthlyRollupSql()` is `INSERT INTO monthly SELECT ... FROM tenant_metrics ... GROUP BY
 * tenant_id`, and under one tenant's claim the policy filters the SELECT to that tenant's rows, so
 * the aggregate yields one group, and the `WITH CHECK` admits the row because its `tenant_id` is
 * the claim's. The flush's frozen statement carried many tenants' rows in one INSERT and no claim
 * can satisfy that; this one carries whatever the SELECT saw, which is exactly one tenant's. That
 * is derived from the policy shapes ISO-13 renders rather than observed against an engine, and the
 * integration tier is where it would be observed.
 */

/**
 * Recompute `tenant_metrics_monthly` from `tenant_metrics`, one tenant at a time.
 *
 * Idempotent, because the statement overwrites with `EXCLUDED.*` rather than accumulating, so a
 * re-run over the same window is a no-op and a cron that fires twice costs round trips and nothing
 * else. Explicit bounds are honoured verbatim, which is how a host backfills; omitted bounds run
 * from each tenant's own first metric through the last COMPLETED month.
 */
export async function recomputeMonthlyRollupForFleet(
  fleet: MetricsFleetRead,
  tenancy: FlushTenancy,
  options: { since?: string | undefined; until?: string | undefined; asOf: string }
): Promise<RollupOutcome> {
  const earliest = await fleet.earliestPeriodByTenant()
  if (earliest.length === 0) {
    return { tenants: 0, statements: 0, unknownTenants: 0, noClosedMonth: 0 }
  }

  const minPeriods = new Map(earliest.map((row) => [row.tenantId, row.minPeriod]))
  const cfg = getConfig()
  const schema = cfg.backofficeSchemaName
  const sql = buildMonthlyRollupSql()

  let tenants = 0
  let statements = 0
  let noClosedMonth = 0

  // The registry decides which ids become claims, which is `claimed()`'s argument in the flusher
  // one module over: an id `tenant_metrics` carries that the registry no longer answers for has no
  // tenant to open a claim for, so its daily rows stay unrolled and the count below says so. The
  // pairs are INTERSECTED rather than looked up inside the loop, so a tenant with no earliest
  // period is an impossible state here instead of one with an arm nobody can reach.
  const known = await tenancy.tenants([...minPeriods.keys()])
  const claimed: Array<[TenantModelContract, string]> = []
  for (const tenant of known) {
    const minPeriod = minPeriods.get(tenant.id)
    if (minPeriod !== undefined) claimed.push([tenant, minPeriod])
  }

  for (const [tenant, minPeriod] of claimed) {
    const window = resolveRollupWindow({
      minPeriod,
      ...(options.since !== undefined ? { since: options.since } : {}),
      ...(options.until !== undefined ? { until: options.until } : {}),
      asOf: options.asOf,
    })
    // `resolveRollupWindow` answers null only with no `since` and no earliest period, and every
    // tenant here carries one, so what reaches this arm is an inverted explicit window and, far
    // more often, a tenant whose only metrics are in the month still being flushed.
    const buckets = window ? monthBuckets(window.since, window.until) : []
    if (!window || buckets.length === 0) {
      noClosedMonth += 1
      continue
    }

    // ONE CLAIM PER TENANT AND NOT ONE PER MONTH. A tenant's buckets are the same tenant's rows, so
    // they belong in one transaction: a crash halfway leaves the months it reached recomputed and
    // the rest at their previous values, which is a state a re-run repairs exactly.
    await tenancy.write(tenant, async (bound) => {
      for (const monthStart of buckets) {
        const { lo, hi } = monthChunkBounds(monthStart, window)
        await bound.transaction.rawQuery(sql, [
          schema,
          TenantMetricMonthly.table,
          schema,
          TenantMetric.table,
          lo,
          hi,
        ])
      }
    })

    tenants += 1
    statements += buckets.length
  }

  return {
    tenants,
    statements,
    unknownTenants: minPeriods.size - claimed.length,
    noClosedMonth,
  }
}
