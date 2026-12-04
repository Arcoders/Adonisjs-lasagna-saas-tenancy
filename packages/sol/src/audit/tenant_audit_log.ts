import { registerModel } from '../models/registry.js'
import { __declareSolOwnedModel } from '../models/unpublished/model_registry_seam.js'
import { TenantBackofficeModel } from '../models/tenant_backoffice_model.js'
import { column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'

/**
 * Who an audit row is attributed to. `admin` is a human operator acting through the
 * backoffice, `system` an automated backend action with no human behind it, and `ai`
 * an action the AI assistant took on behalf of a staff member (the staff principal
 * it acted for is the row's `actorId`). Kept a first-class actor rather than a
 * metadata flag so "the assistant did this" is queryable and exportable, not buried.
 */
export type AuditActorType = 'admin' | 'system' | 'ai'

/**
 * Sol's own audit chain, and the first of the two relations `13-audit-worm.md`'s WRM-11 owns.
 *
 * IT EXTENDS THE PER-TENANT BASE AND IS REGISTERED, which is a change of 2026-11-05 and the repair of
 * finding 3 of the round of 2026-11-04. Until that date this class extended `BackofficeBaseModel`,
 * declaring `plane = 'backoffice'` and no `scope`, and it reached no `registerModel`. The consequence
 * was not a missing declaration but a host that could not boot: `13-audit-worm.md` section 8 decision
 * 11 and `06-isolation.md`'s lines 758 to 766 both place this relation and `worm_ledger` on the shared
 * plane as per-tenant relations sol owns, so ISO-05's derivation is supposed to answer at least two on
 * a fresh host. It answered ZERO, because the derivation reads registered models and this package
 * registered none, and `assertRowScopeTablesDeclared` therefore refused every bare install whose
 * backoffice migration the ledger said was applied. The branch that fires carried a docblock asserting
 * its own unreachability, on the reading that these two relations exist, which was true of the design
 * and false of the code.
 *
 * WHAT THE AXIS COSTS HERE, because the three statics below are not ceremony. `tenantNull` is
 * `unattributed` and not `not-null`, which decision 11 states in its own words: a row with no tenant
 * is a platform row no tenant should read. This relation's `tenant_id` is nullable by its own
 * migration and sol's own writers put a null in it, for a platform session's outcome and for a scope
 * bypass with no tenant in context, so the column's null is a real state rather than a column that
 * should have been tightened. `platformRead` names `audit:read`, the grant sol declares because sol
 * enforces it, so reading this chain across tenants needs that grant beside `shared-plane:read`.
 * Reading one's OWN tenant's audit log is a tenant scope and not a grant, which is why every read
 * below goes through `forTenant` and none of them through a session.
 *
 * THE NARROWING IS WHAT MOVED THE SERVICE, and it is the point rather than a side effect. Extending
 * `TenantBackofficeModel` narrows the twenty-two Lucid statics ISO-02 lists, so
 * `TenantAuditLog.create(...)` and `TenantAuditLog.query()` are compile errors at every call site.
 * They were not errors before and they were not correct either: the adapter schema-qualifies a
 * backoffice query and sets no row-scope setting, and only `withBackofficeRls` sets one, so every one
 * of those call sites read or wrote with no claim on a relation the default install polices. On a host
 * that had applied `enable_rls_backoffice_isolation` they were already answered with zero rows and a
 * refused insert. What the narrowing buys is that the same defect is now a diagnostic rather than an
 * empty page.
 */
export default class TenantAuditLog extends TenantBackofficeModel {
  static readonly table = 'tenant_audit_logs'

  /** ISO-01's column, the database spelling Lucid's naming strategy maps `tenantId` onto. */
  static tenantColumn = 'tenant_id'
  /** ISO-14's meaning, decision 11's own: a null row is a platform row no tenant reads. */
  static tenantNull = 'unattributed' as const
  /** ISO-13's reader, the grant WRM-11 puts this chain behind. */
  static platformRead = { grant: 'audit:read' } as const

  @column({ isPrimary: true })
  declare id: string

  @column()
  declare tenantId: string | null

  @column()
  declare actorType: AuditActorType

  @column()
  declare actorId: string | null

  @column()
  declare action: string

  @column()
  declare metadata: Record<string, unknown> | null

  @column()
  declare ipAddress: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  /**
   * WRM-03's five chain columns, which make this relation a chain rather than a log.
   *
   * THEY ARE NULLABLE ON THE MODEL AND `NOT NULL` ON NEW ROWS, which is section 8's decision 3 taken
   * as recommended: the chain starts at the migration. A host that already holds audit rows cannot
   * have them chained, because computing a checksum over rows nobody can attest to is a chain that
   * proves nothing while looking like one, so the backfill fills `chain_key` for every existing row
   * and leaves `seq`, `format`, `checksum` and `prev_checksum` null. Those rows are what
   * `chain_tenant_audit_logs.stub` records an anchor for, and `verify` is told where the chain
   * begins rather than reporting `broken` at row one.
   *
   * SO THE TYPES HERE ARE WIDER THAN THE WRITER'S, and that is the honest reading rather than a
   * looseness: a row this model can hold is any row the TABLE can hold, which after a backfill
   * includes the unchained prefix, while `AuditChainEntry` is the shape the writer produces and is
   * narrow. A reader of a row off this model therefore has to ask whether it is chained, which is
   * what the nullability says.
   */
  @column()
  declare chainKey: string | null

  @column()
  declare seq: string | null

  @column()
  declare format: string | null

  @column()
  declare checksum: string | null

  @column()
  declare prevChecksum: string | null
}

/**
 * ISO-01's choke, called as a STATEMENT and not wrapped around the declaration.
 *
 * `registerModel(class X extends ... {})` is the spelling `TenantBackofficeModel`'s own example shows,
 * and it is the wrong one here for a reason worth keeping: wrapping the class makes the default export
 * an expression, so the name stops being a TYPE and every `row: TenantAuditLog` in this package
 * becomes TS2749. The constraint is checked at this call either way, because it is the argument that
 * `PlaneDeclaredModel` is checked against, so the statement form costs the invariant nothing and keeps
 * the class a class. The return value is this same class and there is nothing to do with it, except
 * to declare it sol's own: `__declareSolOwnedModel` is what keeps a test reset from producing a
 * process this model is absent from, which no real deployment can be, and its own block carries why.
 */
__declareSolOwnedModel(registerModel(TenantAuditLog))

export { TenantAuditLog }
