import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { LucidBaseModelClass } from './tracks_data_changes.js'
import type { ScopeDeclared } from './registry.js'
import type { RowScopeBound } from '../types/row_scope.js'
import type { ActiveTenantScope } from '../types/scope.js'
import { buildForTenantQuery } from './unpublished/for_tenant.js'
import type { ScopedModelQuery } from './scoped_model_query.js'
import type { ForTenantCallable } from './tenant_column.js'
import type { TenantBackofficeModel } from './tenant_backoffice_model.js'

/**
 * ISO-01's four plane mixins, which write the statics so an author does not.
 *
 * THE MIXINS COME FIRST AND THE BASE CLASSES ARE THE EXCEPTION, which is `03-abi.md`'s `/models` row
 * as the audit of 2026-09-14 corrected it: under Lucid 22's generated schema classes
 * `compose(CustomerSchema, TenantPlane)` is the default authoring shape, and a base class is for a
 * model with no schema class to extend.
 *
 * WHAT A MIXIN CAN AND CANNOT DO HERE. It can write a static as a VALUE, which is all ISO-01 asks of
 * a shim, and the composed class's static side carries the literal type so `registerModel` accepts
 * it. It cannot FORCE one on a subclass: a subclass that re-declares `static plane: 'tenant'` without
 * `declare` shadows the shim's value with `undefined` and still compiles, which is the shadow mutant
 * the emit scan and `planeOf` exist for. So these four are a convenience that removes a line a human
 * would otherwise get wrong, and they are not the control.
 *
 * THE SCOPE IS THE MODEL'S OWN LINE UNLESS IT COMPOSES THE PER-TENANT FORM. That was the correction of
 * 2026-09-15: the first version of the invariant said "no shim can know it" and left the scope and
 * ISO-02's `declare static` lines to be written by hand on every per-tenant model, which contradicted
 * ISO-02's own per-tenant form. {@link PerTenantBackofficePlane} writes the plane and the axis
 * together; `tenantColumn`, `tenantNull` and `platformRead` stay the model's own lines, because no
 * shim can know a column, what its nulls mean, or who may read it.
 */

/**
 * THE SHAPE A MIXIN APPLIES TO IS `LucidBaseModelClass`, WHICH THIS ENTRY ALREADY PUBLISHES, and the
 * first version of this file declared a `ModelClass` of its own with the identical body. Two
 * spellings of one fact is what `00-foundation.md`'s discipline rule 3 forbids, and the golden is
 * where it showed: both names landed in `etc/sol.models.api.md` as
 * `new (...args: any[]) => any`. `TracksDataChanges` has used it since the carry.
 *
 * IT IS NOT `abstract new (...)`, and that is a measurement rather than a preference. With an
 * abstract construct signature in the type variable, TypeScript 5.9 refuses the mixin body itself
 * with TS2797, "a mixin class that extends from a type variable containing an abstract construct
 * signature must also be declared 'abstract'", and declaring the returned class abstract would make
 * the composed model uninstantiable, which is the one thing a Lucid model has to be.
 */

/**
 * Per-tenant storage, routed by the active `IsolationDriver`. The tenant plane owes no scope axis: a
 * relation inside one tenant's own schema or database needs no column to say whose it is.
 */
export function TenantPlane<T extends LucidBaseModelClass>(Base: T) {
  class WithTenantPlane extends Base {
    static plane = 'tenant' as const
  }
  return WithTenantPlane
}

/**
 * The shared backoffice schema, with the scope axis left to the model.
 *
 * Compose this one for a PLATFORM-scoped relation and write `static scope = 'platform' as const`
 * with its `reason`; compose {@link PerTenantBackofficePlane} for a per-tenant one. This mixin
 * deliberately does not default the axis, because the shared plane is the one place where "I did not
 * think about whether this table is per-tenant" is the question, and a default here is the answer
 * ISO-01 exists to delete.
 */
export function BackofficePlane<T extends LucidBaseModelClass>(Base: T) {
  class WithBackofficePlane extends Base {
    static plane = 'backoffice' as const
  }
  return WithBackofficePlane
}

/**
 * The shared backoffice schema, per-tenant: the plane and the axis together.
 *
 * The three fields the per-tenant arm of {@link ScopeDeclared} requires beside the axis stay the
 * model's own lines, so a model composing this one still does not compile at `registerModel` until it
 * writes `tenantColumn`, `tenantNull` and `platformRead`. That is the division of labour ISO-01
 * settled: a shim writes what it can know, and the compiler asks for the rest at the choke.
 */
export function PerTenantBackofficePlane<T extends LucidBaseModelClass>(Base: T) {
  class WithPerTenantBackofficePlane extends Base {
    static plane = 'backoffice' as const
    static scope = 'per-tenant' as const

    // ISO-02, the same twenty-two lines `TenantBackofficeModel` carries, with the same `declare`
    // doing the same load-bearing work: without it each line emits `static <name>;` into the
    // composed class and assigns `undefined` over the inherited function, which `tsc` cannot see and
    // `check-emitted-statics.mjs` is red on. The list is NOT repeated as data here, which is the
    // point of `unpublished/narrowed_statics.ts`: the scan holds these lines against that array for
    // both forms, so a name added there with no line here is red and a line here with no name there
    // is red too. Read that file before editing one of them.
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

    /**
     * ISO-02's entry, identical to the one on {@link TenantBackofficeModel} and delegating to the
     * same body, which is why `unpublished/for_tenant.ts` exists. Read that class's `forTenant` for
     * the two brands and the `this` parameter; the only thing worth saying here is that the mixin
     * form carries it so that `compose(InvoiceSchema, PerTenantBackofficePlane)`, which
     * `03-abi.md`'s `/models` row calls the default authoring shape, is not the shape where the
     * entry is missing and the statics are closed.
     */
    static forTenant<TModel extends LucidBaseModelClass & ForTenantCallable>(
      this: TModel,
      scope: ActiveTenantScope,
      bound: RowScopeBound<'backoffice'>
    ): ScopedModelQuery<LucidModel, InstanceType<TModel>> {
      return buildForTenantQuery(this, scope, bound) as ScopedModelQuery<
        LucidModel,
        InstanceType<TModel>
      >
    }
  }
  return WithPerTenantBackofficePlane
}

/** The central connection: the deployment's own relations, which belong to no tenant. */
export function CentralPlane<T extends LucidBaseModelClass>(Base: T) {
  class WithCentralPlane extends Base {
    static plane = 'central' as const
  }
  return WithCentralPlane
}
