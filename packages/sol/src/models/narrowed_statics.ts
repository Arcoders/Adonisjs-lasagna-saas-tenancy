/**
 * ISO-02's narrowed names, as the one place they are enumerated as DATA.
 *
 * The `declare static <name>: never` lines themselves are source text on two classes and cannot be
 * generated, so this array is not their source. What it is is the thing that makes a missing line
 * VISIBLE: `scripts/check-emitted-statics.mjs` reads it, and goes red when a name here has no line on
 * either authoring form, when a line exists without the `declare` modifier, and when the compiled
 * output carries one of these names as an own static. Without the array the scan would carry a
 * hand-written list of its own, which is the same list in a second file, and the first edit to one of
 * them would be invisible.
 *
 * THE LIST IS TWENTY-TWO AND ISO-02'S STATEMENT NAMES EIGHTEEN. That is not a disagreement about
 * style and it is not a later Lucid: it is the invariant's own closing mechanism firing on the first
 * run, against the exact version its statement names. The statement says "the eighteen statics of
 * `@adonisjs/lucid` 22.4.2's `LucidModel` interface that reach a row", and the probe of 2026-09-15
 * that produced them read the interface less completely than the derivation spec does. Measured here
 * on 2026-11-02 against the installed 22.4.2, with each body read rather than inferred from its name:
 *
 *   - `createQuietly` boots the model, news up a row and awaits `instance.saveQuietly()`. It writes.
 *   - `createManyQuietly` loops `createQuietly` inside a managed transaction. It writes.
 *   - `fetchOrNewUpMany` calls `this.query(options)` and awaits it before newing up the misses. It
 *     reads, and it reads unfiltered.
 *   - `transaction` calls `client.transaction(...)` on the model's own client, which opens a raw
 *     transaction against the model's plane. It is the spelling `08-scope.md`'s SCP-04 exists to
 *     remove, reachable as a static on every model.
 *
 * All four were callable on a per-tenant backoffice model with no scope and no brand, and the first
 * three of them return rows. So the list is twenty-two, which is what the invariant's own Mechanism
 * asks for in those words ("a method Lucid adds in a future version arrives as a red spec naming it,
 * and stays callable until somebody classifies it") and `lucid_static_surface.spec.ts` is the spec
 * that said so. Narrowing them rather than allowlisting them is forced: the allowlist arm is for "a
 * static that reaches no row", and three of the four fetch or persist.
 *
 * WHAT THIS DIVERGENCE OWES, named here because this is where a reader meets it. The number in
 * `06-isolation.md`'s statement is wrong about the version it cites, and correcting it is an edit to
 * an invariant body, which `00-foundation.md`'s discipline rules 14 and 15 and VRF-06 make a record
 * with a behaviour-only closing round rather than a line in a commit. That record is not in this
 * change, so what the code and the spec carry is the measured set and what the document carries is
 * the measurement of 2026-09-15, with this paragraph as the bridge, on the same footing as LIF-02's
 * three divergences and SCP-05's five.
 *
 * `truncate` IS IN THE LIST AND TAKES NO TENANT, which is worth knowing before reading the lines as
 * uniform: narrowing it does not give it a scoped twin, because there is no such thing as truncating
 * one tenant's share of a shared relation. A per-tenant backoffice relation is emptied for one tenant
 * by a delete through `forTenant`, and `truncate` is simply unavailable.
 */
export const NARROWED_MODEL_STATICS = [
  'all',
  'create',
  'createMany',
  'createManyQuietly',
  'createQuietly',
  'fetchOrCreateMany',
  'fetchOrNewUpMany',
  'find',
  'findBy',
  'findByOrFail',
  'findMany',
  'findManyBy',
  'findOrFail',
  'first',
  'firstOrCreate',
  'firstOrFail',
  'firstOrNew',
  'query',
  'transaction',
  'truncate',
  'updateOrCreate',
  'updateOrCreateMany',
] as const

/** One of {@link NARROWED_MODEL_STATICS}. */
export type NarrowedModelStatic = (typeof NARROWED_MODEL_STATICS)[number]

/**
 * The narrowing as a TYPE, derived from the same array, for a mixin's return type to intersect with.
 *
 * WHY IT EXISTS, added 2026-11-05 for findings 16 and 17 of the round of 2026-11-04. Finding 16's
 * repair annotates each plane mixin's return as `T & { ... }`, because the inferred
 * `typeof WithSomePlane` is not assignable to `LucidModel` and that cost every composed model its
 * whole query surface. For `PerTenantBackofficePlane` the annotation has to carry ISO-02's narrowing
 * as well, or the repair would hand the composed form back the twenty-two statics the narrowing
 * lines exist to take away: the class body would narrow them and the return
 * type would widen them straight back, which is a worse state than before, because the `declare`
 * lines would still be there to read and would mean nothing.
 *
 * IT IS DERIVED AND NOT WRITTEN OUT, which is the whole reason this file owns the array. A second
 * hand-written list of twenty-two names is discipline rule 3's axis declared twice, and
 * `check-emitted-statics.mjs` already holds the class bodies against the array in both directions;
 * this makes the type a third reader of the same one place rather than a third place.
 */
export type NarrowedStatics = { readonly [K in NarrowedModelStatic]: never }
