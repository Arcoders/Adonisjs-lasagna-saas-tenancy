import { column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { registerModel, TenantBackofficeModel } from '@adonisjs-lasagna/sol/models'

/**
 * Where a plan assignment came from, as an OPEN vocabulary with its three known members.
 *
 * THE FROZEN SPELLING WAS `'stripe' | 'manual' | 'backfill' | string` AND A GUARD OF THIS TREE
 * REFUSES IT, which is the row's `guard-refused` reason and the first use of the vocabulary's tenth
 * word. That union collapses to `string`: the three literals buy nothing, a `Record` over it
 * accepts `{}`, a `switch` has no remainder left to check, and no compiler says a word. CTR-08's
 * scan `scripts/check-closed-record-keys.mjs` reads it off the parse tree, names this repair in its
 * own message and admits no declared debt, and its docblock carries the measurement: the branded
 * opening keeps every `Record` total and costs only `switch` exhaustiveness, which the compiler
 * reports itself. The same scan records the old core doing this to `TenantResolverStrategy` at
 * `types/config.ts:449`, so the frozen line is that habit arriving inside a carried row rather than
 * an accident of this one.
 *
 * IT STAYS OPEN RATHER THAN CLOSING TO THE THREE, by the user's decision of 2026-12-07. Closing it
 * would make a fourth source a compile error in host code for a column no first-party reader reads,
 * and `stripe` names a provider nothing in this tree integrates while billing is deferred. What the
 * repair buys is that the three members are hints a reader and an editor can see while the type
 * admits what the column really holds.
 */
export type TenantPlanSource = 'stripe' | 'manual' | 'backfill' | (string & {})

/**
 * A tenant's plan assignment, one row per tenant with the tenant id as the primary key, in the
 * shared backoffice schema.
 *
 * WHAT THE AXIS COSTS HERE AND WHY THE READ IS DENIED. `TenantBackofficeModel` supplies the
 * per-tenant axis the frozen base class left to the model and asks for the three declarations no
 * shim can know. The third of them is a POSTURE rather than a fact about the table, and the user's
 * decision of 2026-12-07 is a denial: no first-party reader in this tree aggregates plans across
 * tenants, billing has been deferred since 2026-10-31, and the decision of 2026-09-22 withdraws
 * surface with no measured demand, which in ISO-13's direction is a cross-tenant read nobody has
 * asked for. A denial costs a tenant nothing, since every tenant still reads its own row through
 * `forTenant`, and opening the relation later is a one-line diff a reviewer sees rather than an
 * absent line nobody does.
 *
 * AND THE NARROWING IS WHAT KEPT THE THREE FROZEN READERS OUT OF THIS SATELLITE. `assignPlan`,
 * `getAssignedPlan` and `clearAssignedPlan` reached this table through `TenantPlan.find`,
 * `TenantPlan.create` and `TenantPlan.query`, three of the twenty-two statics ISO-02 narrows to
 * `never`, and none of the three landed on 2026-11-11: the satellite answers `reserve`, `settle`
 * and `release`. `src/plan_storage.ts` is the pending row that would read this model and it waits
 * on more than a diagnostic, because its own probe reads a `config.plans` block sol deleted in
 * `044cf63`.
 */
export default class TenantPlan extends TenantBackofficeModel {
  static readonly table = 'tenant_plans'

  static selfAssignPrimaryKey = true

  /** ISO-01's column, which is also this relation's primary key: one row per tenant. */
  static tenantColumn = 'tenant_id'
  /** ISO-14's meaning, read off the stub: the tenant id is the primary key, so no row has a null. */
  static tenantNull = 'not-null' as const
  /** ISO-13's reader, declined by the user's decision of 2026-12-07 for the reason above. */
  static platformRead = {
    denied:
      'No first-party reader aggregates plan assignments across tenants in this tree and billing ' +
      'is deferred, so this relation is opened to no platform session. Each tenant reads its own ' +
      'row through forTenant. Declining is a reviewable diff; opening it is one line.',
  } as const

  @column({ isPrimary: true })
  declare tenantId: string

  @column()
  declare planName: string

  @column()
  declare source: TenantPlanSource

  @column.dateTime({ autoCreate: true })
  declare assignedAt: DateTime

  @column.dateTime()
  declare expiresAt: DateTime | null
}

/**
 * ISO-01's choke, as a statement and not a wrapper, for the reason
 * `packages/sol/src/audit/tenant_audit_log.ts` records: wrapping the class makes the default export
 * an expression and the name stops being a type, while the constraint is checked on this line
 * either way.
 */
registerModel(TenantPlan)
