import type { LucidModel, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'

/**
 * What ISO-02's `forTenant` hands back: Lucid's filtered builder plus the two primary-key lookups it
 * does not have.
 *
 * THE TWO EXTRA METHODS ARE A MEASUREMENT AGAINST THE DESIGN, and it is the fourth divergence in this
 * cluster. ISO-02's statement reads "the only entry is `Model.forTenant(scope)`, which returns a
 * builder already filtered, and `Model.forTenant(scope).find(id)`, which adds the filter to the
 * lookup". Measured on 2026-11-02 against Lucid 22.4.2: `ModelQueryBuilderContract` carries `first`,
 * `firstOrFail`, `del`, `forPage` and `paginate`, and carries NO `find`. In Lucid a lookup by primary
 * key is a STATIC whose body is `query().where(primaryKey, value).first()`, and that static is one of
 * the twenty-two this invariant narrows away. So the bare builder would have made the invariant's own
 * example a type error, and every one of the 117 call sites it breaks would have had to learn the
 * model's primary key by hand, which is the per-call-site discipline the block exists to delete.
 *
 * WHY THE TYPE IS PUBLISHED AND THE BODY IS NOT. `models/unpublished/for_tenant.ts` builds the value,
 * because ISO-02 says there is one entry and a published builder function would be a second. The
 * TYPE has to be published anyway: it is the return type of two published signatures, and a signature
 * naming a declaration no entry exports is the `ae-forgotten-export` class
 * `DECISION-2026-10-01-cross-entry-class.md` settled and ABI-02 fails on. Publishing it also lets a
 * host write the type in its own repository signatures, which is the trade
 * `00-foundation.md`'s discipline rule 12 argues for by name.
 *
 * WHAT IS NOT HERE, so that nobody reads the pair as a gap. Everything else in the narrowed list is
 * already reachable on the filtered builder: `first` and `firstOrFail` and `del` are Lucid's own,
 * awaiting the builder is `all`, `findMany` is `.whereIn(primaryKey, ids)`, and `truncate` has no
 * scoped meaning at all, since there is no such thing as truncating one tenant's share of a shared
 * relation. A method added here with no reader would be the R4 shape this bundle counts 36 times in
 * the old core.
 */
export type ScopedModelQuery<Model extends LucidModel, Result> = ModelQueryBuilderContract<
  Model,
  Result
> & {
  /**
   * Lookup by primary key, with this tenant's filter already applied, which is the spelling ISO-02's
   * statement names. The key is read from `Model.primaryKey` rather than assumed, so a model
   * declaring another one is looked up by its own.
   */
  find(value: unknown): Promise<Result | null>

  /**
   * The same lookup, refusing rather than answering null.
   *
   * It is here and not left to the caller because the alternative is `find` followed by a
   * hand-written throw at every lookup site, which is the per-call-site discipline this invariant
   * replaces. It is also one of the twenty-two narrowed names, so a host that had `findOrFail` before
   * this change has it after.
   */
  findOrFail(value: unknown): Promise<Result>
}
