import { column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { registerModel, TenantBackofficeModel } from '@adonisjs-lasagna/sol/models'

/**
 * The built-in daily counters, one row per (tenant, period), in the shared backoffice schema.
 *
 * WHAT THE AXIS COSTS HERE, because the three statics below are the whole shape change this row is
 * `rewritten` for. The frozen class extended `BackofficeBaseModel`, which declares the plane and
 * leaves the scope axis to the model on purpose, and then declared no axis at all; it also reached
 * no `registerModel`, so nothing checked it and ISO-05's derivation never saw the relation.
 * Extending `TenantBackofficeModel` supplies the axis and asks for the three facts no shim can
 * know: which column says whose row this is, what a null in it would mean, and who may read it
 * from outside every tenant.
 *
 * AND THE NARROWING IS WHY NO FIRST-PARTY READER IS HERE YET. ISO-02 narrows twenty-two Lucid
 * statics to `never`, so `TenantMetric.query()` and `TenantMetric.create(...)` are compile errors
 * and the one route in is `forTenant(scope, bound)` inside `withBackofficeRls`. The frozen drain
 * read and wrote this table through exactly those statics, with no claim on a relation the default
 * install polices, which is why it is a pending row of this wave rather than a body that arrived
 * with the model.
 */
export default class TenantMetric extends TenantBackofficeModel {
  static readonly table = 'tenant_metrics'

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

  @column({ consume: (v: string | null) => (v !== null ? Number(v) : 0) })
  declare requestCount: number

  @column({ consume: (v: string | null) => (v !== null ? Number(v) : 0) })
  declare errorCount: number

  @column({ consume: (v: string | null) => (v !== null ? Number(v) : 0) })
  declare bandwidthBytes: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}

/**
 * ISO-01's choke, called as a STATEMENT rather than wrapped around the declaration, which is the
 * spelling `packages/sol/src/audit/tenant_audit_log.ts` records and the reason is worth carrying
 * here too: wrapping the class makes the default export an expression, so the name stops being a
 * TYPE and every signature naming it becomes TS2749. The constraint is checked on this line either
 * way, because the argument is what `PlaneDeclaredModel` is checked against, so the statement form
 * costs the invariant nothing and keeps the class a class.
 *
 * Without this line nothing checks the three statics above at all. A model that is never registered
 * and never listed compiles with no declarations whatever, which is the first of the two classes
 * `check-model-declarations.mjs` exists for, and until the commit that lands this row that scan
 * could not see a satellite model either: its shim table is derived from the JUDGED package's own
 * `src/models/`, so a class extending a base class sol publishes reached no heritage name it knew.
 */
registerModel(TenantMetric)
