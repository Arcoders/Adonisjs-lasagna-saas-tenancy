import { test } from '@japa/runner'
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
import { PerTenantBackofficePlane, TenantPlane } from '../../../src/models/planes.js'
import { TenantBackofficeModel } from '../../../src/models/tenant_backoffice_model.js'
import { NARROWED_MODEL_STATICS } from '../../../src/models/narrowed_statics.js'
import type { RowScopeBound } from '../../../src/types/row_scope.js'
import type { ActiveTenantScope } from '../../../src/types/scope.js'
import { FixtureInvoice, FixtureLedgerEntry } from '../../fixtures/models/declared_models.js'

/**
 * ISO-02's type-level half: the statics are unavailable to a TypeScript call site, and `forTenant`
 * cannot be called without both brands and without a declared tenant column.
 *
 * WHY THE MUTANTS ARE DIRECTIVES IN FUNCTIONS NOBODY CALLS, which is the arrangement
 * `active_tenant_scope_types.spec.ts` established and whose reason its own docblock records: a
 * `@ts-expect-error` is checked by `tsc` and a `declare const` has no runtime value, so a file japa
 * IMPORTS can carry compile mutants as long as nothing executes them. Every function below is
 * exported so nothing is dead code, and none is called.
 *
 * WHAT A GREEN RUN OF THIS FILE PROVES AND WHAT IT DOES NOT. It proves the narrowing is in force at
 * every call site `tsc` sees, which is ISO-02's whole reach and is stated in its corrected fail
 * posture: at runtime the methods are where Lucid put them, so a JavaScript caller, an `as any` cast
 * and `BaseModel.query.call(Customer)` reach them with nothing here in their way. It also does not
 * see the EMIT: dropping `declare` from the lines leaves `tsc` at exit 0 with the same diagnostics at
 * the same places, which is `scripts/check-emitted-statics.mjs`'s subject and the reason that scan
 * exists at all.
 *
 * THE ONE ASSERTION THAT RUNS IS THE LIST'S SIZE, and it is here rather than in the derivation spec
 * for a reason: the directives below name four of the twenty-two by hand, so a reader could conclude
 * the file witnesses the whole list. It does not. What closes the list is
 * `lucid_static_surface.spec.ts`, which classifies every own property of `BaseModel` and every key of
 * `LucidModel`; this assertion is the pointer at it.
 */
test.group('ISO-02 the narrowed statics at the type level', () => {
  test('the directives below name four names out of a list of twenty-two', ({ assert }) => {
    // The eighteen ISO-02's statement names plus the four the derivation spec found reaching a row
    // against the exact version the invariant cites: `createQuietly`, `createManyQuietly`,
    // `fetchOrNewUpMany` and `transaction`. `unpublished/narrowed_statics.ts` carries what each one
    // does and what the divergence from the document owes.
    assert.lengthOf(NARROWED_MODEL_STATICS, 22)
    for (const name of ['query', 'find', 'create', 'transaction'] as const) {
      assert.include([...NARROWED_MODEL_STATICS], name)
    }
  })
})

declare const scope: ActiveTenantScope
declare const bound: RowScopeBound<'backoffice'>
declare const tenantBound: RowScopeBound<'tenant'>

/**
 * Mutant 1: ISO-02's own Mutant field, `BillingCustomer.find(id)` called directly. The 45 blind sites
 * the invariant counts become 45 of these.
 */
export async function unscopedFind(): Promise<unknown> {
  // @ts-expect-error `find` is narrowed to never on a per-tenant backoffice model
  return FixtureLedgerEntry.find(1)
}

/** Mutant 2: the builder itself, which is the one every other static is reachable through. */
export function unscopedQuery(): unknown {
  // @ts-expect-error `query` is narrowed to never, so there is no unscoped builder to get
  return FixtureLedgerEntry.query()
}

/** Mutant 3: a write, because a shared relation is as reachable for writing as for reading. */
export async function unscopedCreate(): Promise<unknown> {
  // @ts-expect-error `create` is narrowed to never
  return FixtureLedgerEntry.create({})
}

/**
 * Mutant 4: `transaction`, which is one of the four the derivation spec found and the one that is not
 * about rows at all. `BaseModel.transaction` opens a RAW transaction on the model's own client, which
 * is the spelling `08-scope.md`'s SCP-04 exists to remove, and it was reachable as a static on every
 * model until the list grew to twenty-two.
 */
export async function unscopedTransaction(): Promise<unknown> {
  // @ts-expect-error `transaction` is narrowed to never: scope.transaction(plane, fn) is the mint
  return FixtureLedgerEntry.transaction(async () => 1)
}

/** Mutant 5: the same four on the COMPOSED form, which is the default authoring shape. */
export async function unscopedOnComposedForm(): Promise<void> {
  // @ts-expect-error the mixin narrows the same twenty-two names
  await FixtureInvoice.find(1)
  // @ts-expect-error and the builder with them
  FixtureInvoice.query()
  // @ts-expect-error and the writes
  await FixtureInvoice.create({})
  // @ts-expect-error and the raw transaction
  await FixtureInvoice.transaction(async () => 1)
}

/**
 * Mutant 6: `forTenant` with the scope and no bound. ISO-09's brand is the second argument and it
 * answers a different question from the first, so a call with one argument is the unbound read: the
 * filter would be written and the setting the policy reads would never be set, which the engine
 * answers with zero rows and no error on a host with the backstop.
 */
export function forTenantWithoutBound(): unknown {
  // @ts-expect-error the row-scope bound is required, because the precondition cannot be skipped
  return FixtureLedgerEntry.forTenant(scope)
}

/** Mutant 7: the bound alone, with no scope. Which tenant is not a question the bound answers. */
export function forTenantWithoutScope(): unknown {
  // @ts-expect-error the scope is required: the bound says which precondition, not which tenant
  return FixtureLedgerEntry.forTenant(bound)
}

/**
 * Mutant 8: a tenant-plane bound on a shared-plane model, which is why `RowScopeBound` is generic
 * over the plane rather than one type for all of them. Both are minted by a setter and both say a
 * precondition holds, and they say it about two different settings.
 */
export function forTenantWithTheWrongPlanesBound(): unknown {
  // @ts-expect-error RowScopeBound<'tenant'> is not RowScopeBound<'backoffice'>
  return FixtureLedgerEntry.forTenant(scope, tenantBound)
}

/**
 * Mutant 9: a fabricated bound, which is the brand in the same shape as LIF-02's and SCP-04's. The
 * symbol key is declared in `types/row_scope.ts` and deliberately not exported, so there is no way to
 * write the property even with every other member in place. What this does NOT stop is a cast, which
 * `row_scope_bound.spec.ts` pins as a recorded limit.
 */
export function forgedBound(): void {
  // @ts-expect-error the brand property is missing and unwritable outside types/row_scope.ts
  const forged: RowScopeBound<'backoffice'> = {
    plane: 'backoffice',
    tenantId: 't',
    transaction: undefined as never,
  }
  void forged
}

/**
 * Mutant 10: `forTenant` on the base class itself, which declares no tenant column.
 *
 * THIS IS THE ONE PLACE IN ISO-01'S CLUSTER WHERE THE COMPILER REACHES A MODEL WITHOUT
 * `registerModel`, and it works here for the reason `abstract static` does not work there: a `this`
 * parameter is checked at the CALL rather than at the declaration. So a host that forgets
 * `tenantColumn` meets the omission at the line it wrote, and `tenantColumnOf`'s refusal is left for
 * the model the compiler cannot see, which is the shadow spelling and the JavaScript caller.
 */
export function forTenantOnTheBaseClass(): unknown {
  // @ts-expect-error TenantBackofficeModel declares no tenantColumn, so forTenant is not callable
  return TenantBackofficeModel.forTenant(scope, bound)
}

/** Mutant 11: a subclass that declares none either, which is the realistic shape of mutant 10. */
export function forTenantOnAModelWithNoColumn(): unknown {
  class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {}
  // @ts-expect-error the `this` parameter asks for tenantColumn and this class has none
  return Invoice.forTenant(scope, bound)
}

/**
 * The null mutants, which MUST compile. Without them every directive above would be satisfied by a
 * signature that refuses everything, which is the inert shape this bundle counts and which
 * `00-foundation.md` asks for by name.
 */
export async function theSanctionedRoute(): Promise<void> {
  const builder = FixtureLedgerEntry.forTenant(scope, bound)
  // The lookups come back ON THE BUILDER, which is the half of ISO-02's statement that keeps the
  // invariant usable: `forTenant(scope, bound).find(id)` is a lookup by primary key AND by tenant.
  await builder.find(1)
  await FixtureLedgerEntry.forTenant(scope, bound).first()
  await FixtureLedgerEntry.forTenant(scope, bound).where('status', 'open')
  await FixtureInvoice.forTenant(scope, bound).find(1)
}

/**
 * And the row type survives, which is the reason ISO-02 took the per-name list over the cheaper
 * spelling that needs no names at all.
 *
 * The alternative, recorded in the invariant and not taken, erases the static side with
 * `BaseModel as unknown as` a bare constructor of `LucidRow`, under which even a made-up static is a
 * type error. Its cost is that the class no longer satisfies `LucidModel` and the generated schema
 * class's `$columns` leaves the type. This function is what that cost would have broken: the builder
 * is typed by the model, so an instance comes back as the model and not as a bare row.
 */
export async function theRowTypeSurvives(): Promise<void> {
  const row = await FixtureLedgerEntry.forTenant(scope, bound).find(1)
  if (row !== null) {
    const asModel: FixtureLedgerEntry = row
    void asModel
  }
}

// -------------------------------------------------------------------------------------------------
// findings 16 and 17 of the round of 2026-11-04: the composed authoring form.
// -------------------------------------------------------------------------------------------------

/**
 * FINDING 16: a model composed the DEFAULT documented way has a query surface at all.
 *
 * Every Lucid static on a composed model used to be a compile error under `strictNullChecks` alone:
 * ten diagnostics, nine TS2684 and one TS2769, measured on this exact shape, while `truncate`,
 * `save` and `delete` compiled. That combination is what kept finding 15 reachable, because the
 * authoring form `06-isolation.md` names as the default looked usable and could not run a query.
 *
 * The cause was the mixins returning their own anonymous class type, which is not assignable to
 * `LucidModel`, and NOT `exactOptionalPropertyTypes` as ISO-01's record attributed it. Each mixin now
 * annotates its return as `T & { ... }`. This function is the witness: nothing calls it, and it
 * failing to compile is the defect returning.
 */
export async function composedModelHasAQuerySurface(): Promise<void> {
  class Composed extends compose(BaseModel, TenantPlane) {
    static override table = 'composed_probe'
  }
  void Composed.query()
  void (await Composed.find(1))
  void (await Composed.findOrFail(1))
  void (await Composed.all())
  void (await Composed.first())
  void (await Composed.findBy('id', 1))
  void (await Composed.findMany([1]))
  // And the plane the mixin wrote is still readable as a literal, so the repair did not buy the
  // query surface by widening away the declaration the whole invariant turns on.
  const plane: 'tenant' = Composed.plane
  void plane
}

/**
 * FINDING 17: the narrowing reaches the COMPOSED form and not only the two base classes.
 *
 * ISO-02's twenty-two `never` statics existed on `TenantBackofficeModel` and
 * `PerTenantBackofficePlane`'s class body, and the type `registerModel` constrains by does not
 * require them, so a per-tenant shared-plane model could satisfy the constraint with all twenty-two
 * callable. Finding 16's repair made that worse before it made it better: an intersection of
 * `T & { plane; scope }` alone hands the composed form back every static the `declare static
 * <name>: never` lines exist to take away, leaving those lines to read and meaning nothing.
 *
 * So the return type carries `NarrowedStatics`, DERIVED from `NARROWED_MODEL_STATICS` rather than
 * written out again, and these directives are what hold it. If the narrowing stopped reaching this
 * form, each `@ts-expect-error` below would become an unused-directive error and this file would go
 * red, which is the direction that matters: a control that quietly stops applying.
 */
export async function theNarrowingReachesTheComposedForm(): Promise<void> {
  class ComposedShared extends compose(BaseModel, PerTenantBackofficePlane) {
    static override table = 'composed_shared_probe'
    static tenantColumn = 'tenant_id' as const
    static tenantNull = 'not-null' as const
    static platformRead = { denied: 'a fixture' } as const
  }

  // @ts-expect-error `find` is narrowed to never on a per-tenant backoffice model, composed or not
  void (await ComposedShared.find(1))
  // @ts-expect-error `query` is narrowed to never, which is the one the 45 blind sites used
  void ComposedShared.query()
  // @ts-expect-error `create` is narrowed to never, so a write cannot skip the scope either
  void (await ComposedShared.create({}))
  // @ts-expect-error `transaction` is narrowed to never, which SCP-04 is the reason for
  void (await ComposedShared.transaction())

  // AND `forTenant` IS STILL THERE, which is the anti-inert half: a return type that narrowed
  // everything would satisfy the four directives above and leave the form with no way in at all.
  void ComposedShared.forTenant(scope, bound)
}
