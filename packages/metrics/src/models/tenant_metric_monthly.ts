import { column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { registerModel, TenantBackofficeModel } from '@adonisjs-lasagna/sol/models'

/**
 * A per-tenant monthly rollup of `tenant_metrics`, one row per (tenant, month) with `month` the
 * first-of-month in UTC, in the shared backoffice schema.
 *
 * THE FROZEN PROSE NAMED A WRITER, A COMMAND AND A READER THAT DO NOT EXIST, which is this row's
 * second reason. `MetricsService.recomputeMonthlyRollup()` is a pending row of this wave and the
 * landed service answers `emitMetric` alone; `tenant:metrics:rollup` is a pending command row
 * whose body calls that very method; and the `reporting` satellite with its opt-in dual read is in
 * no package of this repository and none of the seven `CARRY-MANIFEST.md` names. What survives of
 * the claim is the shape of the table and the arithmetic, and the arithmetic is already here:
 * `src/rollup.ts`, this wave's first carried row, holds the seven pure functions that compute a
 * month from the daily base.
 *
 * AND "ISOLATION-SAFE BY CONSTRUCTION" WAS THE WRONG ARGUMENT, for the reason
 * `tenant_custom_metric.ts` states at length: the schema does not isolate these rows, ISO-09's row
 * predicate does, and a read across tenants is admitted only inside a platform session holding the
 * grant the static below declares beside `shared-plane:read`.
 */
export default class TenantMetricMonthly extends TenantBackofficeModel {
  static readonly table = 'tenant_metrics_monthly'

  /** ISO-01's column, the database spelling Lucid's naming strategy maps `tenantId` onto. */
  static tenantColumn = 'tenant_id'
  /** ISO-14's meaning, read off the stub rather than chosen: `tenant_id` is `notNullable()`. */
  static tenantNull = 'not-null' as const
  /**
   * ISO-13's reader. Fleet aggregation is the whole reason this table exists, so the relation asks
   * for no grant of its own beyond the base one every cross-tenant read of the shared plane needs:
   * `sol_platform_read_allowed` requires `shared-plane:read` AND the relation's grant, and naming
   * the base grant here is how a relation says "the gate is the session, not the table".
   */
  static platformRead = { grant: 'shared-plane:read' } as const

  @column({ isPrimary: true })
  declare id: string

  @column()
  declare tenantId: string

  @column()
  declare month: string

  @column({ consume: (v: string | null) => (v !== null ? Number(v) : 0) })
  declare requestCount: number

  @column({ consume: (v: string | null) => (v !== null ? Number(v) : 0) })
  declare errorCount: number

  @column({ consume: (v: string | null) => (v !== null ? Number(v) : 0) })
  declare bandwidthBytes: number

  @column.dateTime({ autoCreate: true })
  declare computedAt: DateTime
}

/**
 * ISO-01's choke, as a statement and not a wrapper, for the reason `tenant_metric.ts` carries: the
 * class stays a type and the constraint is checked on this line all the same.
 */
registerModel(TenantMetricMonthly)
