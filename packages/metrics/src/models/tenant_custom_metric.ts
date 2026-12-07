import { column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { registerModel, TenantBackofficeModel } from '@adonisjs-lasagna/sol/models'

/**
 * A host-defined named metric, one row per (tenant, period, name), in the shared backoffice schema.
 *
 * THE FROZEN PROSE NAMED A DRAIN AND A PACKAGE THAT DO NOT EXIST, which is this row's second reason
 * and is why it is `rewritten` rather than `carried`. It said the table is populated by
 * `MetricsService.emitMetric()` then `flushCustomMetrics()` and aggregated cross-tenant by the
 * `reporting` satellite. `emitMetric` is here and writes a COUNTER that expires in forty eight
 * hours rather than a row of this table; `flushCustomMetrics` lives in `src/flusher.ts`, a pending
 * row of this same wave; and no `reporting` package exists in this repository or among the seven
 * `CARRY-MANIFEST.md` names.
 *
 * AND ITS LAST CLAUSE WAS THE WRONG ARGUMENT RATHER THAN A STALE ONE, which is the half worth
 * reading. It held that living in the shared backoffice schema, never a tenant's `search_path`,
 * makes aggregating this table "isolation-safe by construction". The schema is not what isolates
 * these rows: every tenant's sit in ONE relation behind ISO-09's row predicate, so a read carrying
 * no single tenant's claim is admitted only inside a platform session holding both
 * `shared-plane:read` and this relation's own grant, which is what the static below declares. A
 * reader who believed the frozen sentence would have written the cross-tenant sweep that comes back
 * with zero rows and no error.
 *
 * What the axis costs is the three statics, for the reason `tenant_metric.ts` carries, and the
 * narrowing is why the drain is a pending row rather than a body that arrived with the model.
 */
export default class TenantCustomMetric extends TenantBackofficeModel {
  static readonly table = 'tenant_custom_metrics'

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
  declare period: string

  @column()
  declare name: string

  @column({ consume: (v: string | null) => (v !== null ? Number(v) : 0) })
  declare value: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}

/**
 * ISO-01's choke, as a statement and not a wrapper, for the reason `tenant_metric.ts` carries: the
 * class stays a type and the constraint is checked on this line all the same.
 */
registerModel(TenantCustomMetric)
