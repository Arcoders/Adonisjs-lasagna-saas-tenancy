import { BaseModel } from '@adonisjs/lucid/orm'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { RowScopeBound } from '../types/row_scope.js'
import type { ActiveTenantScope } from '../types/scope.js'
import { buildForTenantQuery } from './unpublished/for_tenant.js'
import type { ScopedModelQuery } from './scoped_model_query.js'
import type { ForTenantCallable } from './tenant_column.js'
import type { LucidBaseModelClass } from './tracks_data_changes.js'

/**
 * The shared backoffice schema, per-tenant: the base-class twin of `PerTenantBackofficePlane`, for a
 * model with no generated schema class to compose onto.
 *
 * It is the fourth base class, added by ISO-01's correction of 2026-09-15 together with the fourth
 * mixin. The first version of the invariant said "no shim can know it" of the scope axis and left it,
 * and ISO-02's `declare static` lines, to be written by hand on every per-tenant model: eighteen
 * lines with the emit scan as the only thing that would notice a missing one. It contradicted ISO-02,
 * whose per-tenant form by definition knows the axis.
 *
 * WHAT A MODEL EXTENDING THIS STILL OWES, because the compiler asks for it at `registerModel` and not
 * here: `tenantColumn`, `tenantNull` (ISO-14) and `platformRead` (ISO-13). No shim can know a column,
 * what a null in it MEANS, or who may read the relation across tenants, so those three are the
 * model's own lines by construction rather than by convention. Since ISO-02 the first of the three is
 * also asked for at every `forTenant` call, by that method's `this` parameter.
 *
 * ```ts
 *   export default registerModel(
 *     class Invoice extends TenantBackofficeModel {
 *       static tenantColumn = 'tenant_id'
 *       static tenantNull = 'not-null' as const
 *       static platformRead = { grant: 'reporting:read' } as const
 *     }
 *   )
 * ```
 *
 * THE TWENTY-TWO `declare static` LINES ARE ISO-02 AND THE `declare` IS LOAD-BEARING, which is the
 * one thing to understand before touching any of them. Under the compiler flags
 * `00-foundation.md` section 5 lists, which leave `useDefineForClassFields` at its default, a class
 * field is emitted as a DEFINED property: `static query: never` without `declare` emits
 * `static query;` and assigns `undefined` to this class's own static at class-definition time,
 * shadowing the inherited function that `forTenant` itself has to reach. The step 0c probe of
 * 2026-09-15 observed both halves: with `declare`, `tsc` exits 0, the emitted class body is empty and
 * `Customer.query === BaseModel.query` holds at runtime; without it, `tsc` exits 0 with the SAME
 * diagnostics at the same places, so the compiler cannot tell the mutant from the original, and every
 * query through the model throws `is not a function`, the sanctioned `forTenant` route included.
 * `scripts/check-emitted-statics.mjs` is the control for that twin and the compiler is not.
 *
 * WHY THE LIST IS AN ENUMERATION AT ALL, since ISO-02's altitude field is about replacing one. There
 * is a spelling that needs no names, recorded in the invariant and deliberately not taken: erase the
 * static side with `BaseModel as unknown as` a bare constructor of `LucidRow`, under which a made-up
 * `Customer.someStaticLucidAddsNextYear()` is a type error too. Its cost is that the class no longer
 * satisfies `LucidModel` and the generated schema class's `$columns` leaves the type, which every
 * other Lucid-facing signature in this bundle assumes. So the list is kept and what closes it is a
 * derivation rather than a person: `lucid_static_surface.spec.ts` classifies every own property of the
 * installed `BaseModel` and every key of `LucidModel` as narrowed here, allowlisted with a written
 * reason, or a function intrinsic, and a name in none of the three is a red spec. That spec is why
 * the list is twenty-two and `06-isolation.md` says eighteen; `unpublished/narrowed_statics.ts`
 * carries the four it found and what the difference owes.
 *
 * WHAT THE NARROWING DOES NOT REACH, named here so nobody reads "unavailable" as "unreachable". It is
 * type-level and its whole reach is a TypeScript call site: at runtime the methods are where Lucid put
 * them, so a JavaScript caller, an `as any` cast and `BaseModel.query.call(Customer)` all reach them.
 * The instance path, `save`, `delete` and `refresh`, is narrowed by no static spelling at all and
 * compiles on an instance of this class. What stands behind those is the engine backstop ISO-09
 * installs by default, SCP-04's compare on the explicit-client branch, and ISO-12's relation hooks,
 * none of which is this file's mechanism.
 */
export class TenantBackofficeModel extends BaseModel {
  /**
   * The shared plane's connection, reassigned from `backofficeConnectionName` at boot by
   * `isolation_wiring.ts`, which is where its two siblings have always been reassigned.
   *
   * IT WAS A LITERAL NOTHING REASSIGNED UNTIL ISO-02, which is a defect this class arrived with:
   * ISO-01 added the class with `static connection = 'backoffice'` and boot assigned the name to
   * `BackofficeBaseModel` and `CentralBaseModel` only, so a host that configured any other
   * `backofficeConnectionName` had every model extending THIS class resolve a connection Lucid does
   * not have. The literal stays as the shipped default, which is the value `backofficeConnectionName`
   * itself defaults to, and the assignment at boot is what makes it configuration.
   */
  static connection = 'backoffice'
  /** Routed to the shared backoffice schema by the unified adapter. */
  static plane = 'backoffice' as const
  /** ISO-01's axis, the one declaration a shim CAN make for this form. */
  static scope = 'per-tenant' as const

  // @sol-invariant ISO-02 constraint
  declare static all: never
  declare static create: never
  declare static createMany: never
  declare static createManyQuietly: never
  declare static createQuietly: never
  declare static fetchOrCreateMany: never
  declare static fetchOrNewUpMany: never
  declare static find: never
  declare static findBy: never
  declare static findByOrFail: never
  declare static findMany: never
  declare static findManyBy: never
  declare static findOrFail: never
  declare static first: never
  declare static firstOrCreate: never
  declare static firstOrFail: never
  declare static firstOrNew: never
  declare static query: never
  declare static transaction: never
  declare static truncate: never
  declare static updateOrCreate: never
  declare static updateOrCreateMany: never
  // @sol-invariant-end ISO-02

  /**
   * ISO-02's only entry to a per-tenant shared-plane relation: the builder, already filtered.
   *
   * ```ts
   *   await withBackofficeRls(scope, async (bound) => {
   *     const open = await Invoice.forTenant(scope, bound).where('status', 'open')
   *     const one = await Invoice.forTenant(scope, bound).find(id)
   *   })
   * ```
   *
   * TWO BRANDS, TWO QUESTIONS, and that is why the signature is not one argument. `scope` is LIF-02's
   * handle and answers WHICH TENANT: it cannot be written down, so the filter is built from a tenant
   * somebody was classified into rather than from a string a caller had. `bound` is ISO-09's and
   * answers WHICH PRECONDITION: on the shared plane the rows of every tenant sit in one relation
   * behind a row predicate, and a query is isolated only on a transaction where the setting that
   * predicate reads has been set. `06-isolation.md` puts it in those words, that the two "answer
   * different questions, which tenant and which precondition, and ISO-09 owns the second".
   *
   * The second argument is also the client. It carries the transaction the setting was set on, which
   * is why there is no third argument and no options bag: a caller who could choose the client could
   * choose one the setting was never set on, and the engine answers that pair with zero rows and no
   * error.
   *
   * THE `this` PARAMETER IS WHERE THE COMPILER ASKS FOR THE COLUMN. Calling this on the base class
   * itself, or on a subclass that declares no `tenantColumn`, is TS2684 at the call line. That is the
   * only place in ISO-01's cluster where the compiler reaches a model without `registerModel`, and it
   * works here for the reason `abstract static` does not work there: a `this` parameter is checked at
   * the call rather than at the declaration. `tenantColumnOf`'s refusal remains for the model the
   * compiler cannot see.
   *
   * `find`, `first`, `firstOrFail` and the rest come back on the RETURNED BUILDER, which is the half
   * of ISO-02's statement that keeps the invariant usable: the statics are gone and Lucid's own
   * `ModelQueryBuilderContract` carries the same lookups with the filter already applied, so
   * `forTenant(scope, bound).find(id)` is a lookup by primary key AND by tenant.
   */
  // @sol-invariant ISO-02 brand
  static forTenant<T extends LucidBaseModelClass & ForTenantCallable>(
    this: T,
    scope: ActiveTenantScope,
    bound: RowScopeBound<'backoffice'>
  ): ScopedModelQuery<LucidModel, InstanceType<T>> {
    return buildForTenantQuery(this, scope, bound) as ScopedModelQuery<LucidModel, InstanceType<T>>
  }
  // @sol-invariant-end ISO-02
}
