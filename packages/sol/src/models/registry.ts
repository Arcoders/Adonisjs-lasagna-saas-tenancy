import type { LucidBaseModelClass } from './tracks_data_changes.js'
import { modelRegistry } from './unpublished/model_registry_seam.js'
import { wireLateModel } from './unpublished/late_model_wiring_seam.js'
import type { PlatformRead, TenantNullMeaning } from '../types/tenant_null.js'

/**
 * ISO-01's choke: the one place a model is passed as a VALUE, which is the only place a static can be
 * forced.
 *
 * WHY THIS EXISTS AT ALL, and it is the finding that shaped the whole invariant. The obvious
 * mechanism is an abstract static on the base class, and TypeScript has no such spelling: 5.9.3
 * rejects `abstract static plane: Plane` with "'static' modifier cannot be used with 'abstract'
 * modifier". The static side of a class is checked only where the class is passed as a value, so no
 * base class and no mixin can make a subclass carry one, and the two spellings that look like they
 * do are worse than nothing: `static plane: Plane` with no initializer emits `static plane;` and
 * `declare static plane: Plane` emits nothing, and both leave every silent subclass's `plane` typed
 * `Plane` and `undefined` at runtime, which is the compiler performing the conflation this bundle is
 * named after. Both were observed by the audit roadmap's step 0c probe.
 *
 * So the force is a constraint on a parameter. A host writes either
 * `registerModel(Customer)` or the discovery list, `export const models = [Customer, Plan] satisfies
 * readonly PlaneDeclaredModel[]`, and the compiler reports the missing static at that line with the
 * name of the class in the message. What keeps a spelling is stated rather than hidden: a class that
 * is never registered and never listed compiles, and only the discovery scan and, on its first
 * query, `planeOf`'s refusal see it.
 *
 * THE CONSTRAINT DOES NOT NAME `LucidModel`, AND ISO-01 SAYS IT SHOULD. Its Mechanism field writes
 * the parameter as `T extends LucidModel & PlaneDeclaredModel`, and that spelling accepts no model
 * this package can build. Measured here on 2026-11-02, against Lucid 22.4.2 under sol's flags: a
 * class extending `BaseModel`, composed or not, is not assignable to Lucid's own `LucidModel`
 * interface under `exactOptionalPropertyTypes: true`, because `LucidRow.isDirty` is declared
 * `(fields?: undefined[]) => boolean` there while `BaseModel.isDirty` takes
 * `(fields?: string | string[])`, and TS2379 reports the pair as incompatible. The invariant's own
 * record says why nobody saw it: its type probe "compiled the constraint with
 * `{ readonly plane: Plane }` alone", so the half that fails was never in the measurement.
 *
 * What the constraint says instead is what it can check: a CONSTRUCTOR carrying the declarations.
 * The model-ness is not what this invariant guards, and claiming to check it while accepting no model
 * would be the worse of the two. `planeOf` still takes a `LucidModel`, which is sound in that
 * direction: the adapter is handed one by Lucid rather than assigning a class to it.
 */

/**
 * What a shared-plane model owes beside its plane.
 *
 * The per-tenant arm carries the axis and three statics beside it, and the three are the model's own
 * lines because no shim can know any of them: the column that holds the tenant, what a null in it
 * MEANS (ISO-14), and who may read the relation from a platform session (ISO-13's `platformRead`).
 * The axis itself a shim CAN write, which is what `PerTenantBackofficePlane` and
 * `TenantBackofficeModel` do. The platform arm carries a written reason instead, which api-extractor
 * carries into the golden.
 *
 * `tenantColumn` is `string` rather than a key of the model, deliberately: the column is the DATABASE
 * column, which Lucid's naming strategy maps from a property, and ISO-05's derivation and ISO-13's
 * policies both render SQL from it. Section 6 of `06-isolation.md` names the `declare tenantId` to
 * `columnName` mapping the discovery scan reads to check the pair agree.
 */
// @sol-invariant ISO-14 constraint
export type ScopeDeclared =
  | {
      readonly scope: 'per-tenant'
      readonly tenantColumn: string
      readonly tenantNull: TenantNullMeaning
      readonly platformRead: PlatformRead
    }
  | { readonly scope: 'platform'; readonly reason: string }
// @sol-invariant-end ISO-14

/**
 * A model that has declared what sol needs to route it, as the union the choke's parameter is
 * constrained by.
 *
 * It is a union over the planes rather than one object with optional members, so that a backoffice
 * model owes a plane, a scope AND the fields its scope requires, while a tenant or central model owes
 * only the plane. An optional `scope` would make "I did not say" spellable again on the one plane
 * where it is the whole question.
 */
// @sol-invariant ISO-01 constraint
export type PlaneDeclaredModel =
  | { readonly plane: 'tenant' }
  | { readonly plane: 'central' }
  | ({ readonly plane: 'backoffice' } & ScopeDeclared)

/**
 * The models this process has registered. The set itself lives in
 * `unpublished/model_registry_seam.ts` with the test-only reset beside it, because `/models`
 * publishes every module in this directory and a process-wide mutator here would be published API.
 */

/**
 * Register a model with sol, which is where the compiler checks its declarations.
 *
 * The return value is the model itself, so a host can write
 * `export default registerModel(class Customer extends ... {})` and keep one statement.
 *
 * It does NOT read the statics at runtime, and that absence is deliberate: a runtime check here would
 * be a second answer to the question `planeOf` answers at the adapter, and the two would drift. What
 * this function adds is the compile failure at the call site, which is the only thing a runtime check
 * cannot buy.
 */
export function registerModel<T extends LucidBaseModelClass & PlaneDeclaredModel>(model: T): T {
  modelRegistry.add(model)
  // AND WIRE IT IF BOOT HAS ALREADY RUN, which is finding 20 of the consolidated round of
  // 2026-11-05. Boot's two loops read this registry ONCE, and `app.start()` warms up the preload
  // files only after `app.boot()` has finished, so there is no import order a host can choose that
  // puts its models in the registry before those loops: a model imported from `start/models.ts` is
  // as late as one imported lazily by a controller. Without this it keeps Lucid's own adapter and
  // queries the host's default connection with no tenant schema, and it gets none of ISO-12's
  // relation filters. See `unpublished/late_model_wiring_seam.ts` for the measurement and for why
  // the wiring itself stays in boot.
  //
  // This is still not a runtime check of the statics, which the paragraph above rules out and which
  // remains ruled out: the seam applies boot's own assignment and reads nothing this function did
  // not already have.
  wireLateModel(model)
  return model
}
// @sol-invariant-end ISO-01

/** Every registered model, for the discovery census and for a host's own diagnostics. */
export function registeredModels(): readonly (LucidBaseModelClass & PlaneDeclaredModel)[] {
  return [...modelRegistry]
}
