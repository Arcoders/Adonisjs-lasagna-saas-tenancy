import type { LucidModel, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type { ScopedModelQuery } from '../scoped_model_query.js'
import type { RowScopeBound } from '../../types/row_scope.js'
import type { ActiveTenantScope } from '../../types/scope.js'
import { planeOf } from '../plane.js'
import { RowScopeBoundMismatchError, tenantColumnOf } from '../tenant_column.js'

/**
 * ISO-02's choke: the ONE place a query against a per-tenant shared-plane relation is built.
 *
 * Both authoring forms delegate here, `TenantBackofficeModel.forTenant` and the one
 * `PerTenantBackofficePlane` writes, so the body exists once. Two bodies would be two chances to get
 * the filter wrong, and the mixin's copy would be the one nobody reads.
 *
 * IT LIVES IN `unpublished/` BECAUSE ISO-02 SAYS THERE IS ONE ENTRY. Its statement is that "the only
 * entry is `Model.forTenant(scope)`", and a published free function taking a model would be a second
 * one: it would still require both brands, so it would not be a hole, but it would let a caller reach
 * the shared plane for a model whose static side the `this` parameter would have refused. MFT-07's
 * barrel scan never reaches this directory, so the name is not importable by a host at all.
 *
 * THE FOUR THINGS IT CHECKS, IN THE ORDER IT CHECKS THEM, and each is here rather than in the type
 * because the type cannot reach it:
 *
 *   1. The plane, through ISO-01's total `planeOf`. A subclass that shadows `static plane` compiles,
 *      reads `undefined` and would otherwise have its filter built as though it were on the shared
 *      plane; a subclass that re-declares it as another plane with `declare` keeps the base class's
 *      runtime value, so the only answers this can see are `'backoffice'` and the refusal, and the
 *      third arm says which it got rather than assuming.
 *   2. The bound's tenant against the scope's, which `RowScopeBoundMismatchError` exists for and
 *      which no type can do: the two brands are minted by two functions and TypeScript has no
 *      dependent type that ties one instance to another.
 *   3. The tenant column, through ISO-02's total `tenantColumnOf`, so a model with none is a refusal
 *      rather than a query with no predicate.
 *   4. Everything SCP-04 checks, which this function deliberately does NOT repeat. Handing the
 *      bound's transaction as `{ client }` routes through the adapter's explicit-client branch, which
 *      compares the client's brand against the ACTIVE scope: so a caller who passes a scope object
 *      that is not the one running is refused there, with the plane, the tenant and the connection
 *      all compared, and a second compare here would be a second answer to a question already
 *      answered at the one place every query traverses.
 *
 * THE ONE CAST, AND WHY IT IS NOT A WEAKNESS. `model` is narrowed: the twenty-two statics ISO-02
 * closes include `query`, so on the type the caller holds, `model.query` is `never` and cannot be
 * called. At runtime it is `BaseModel.query`, untouched, which the step 0c probe of 2026-09-15
 * observed by identity. ISO-02's own Mechanism predicts this cost in those words, that the per-name
 * list "keeps `LucidModel` compatibility" and the choke "carries one cast". It is `as unknown as`
 * rather than a direct assertion because ISO-01 measured that no `BaseModel` subclass is assignable
 * to Lucid's `LucidModel` under `exactOptionalPropertyTypes`, on `isDirty`, which is a fact about
 * Lucid's own declarations and not about this cast.
 */
export function buildForTenantQuery(
  model: object,
  scope: ActiveTenantScope,
  bound: RowScopeBound<'backoffice'>
): ScopedModelQuery<LucidModel, unknown> {
  const lucid = model as unknown as LucidModel
  const plane = planeOf(lucid)
  if (plane !== 'backoffice') {
    throw new RowScopeBoundMismatchError(
      lucid?.name ?? '<anonymous>',
      `${scope.tenantId} on the ${plane} plane`,
      `${bound.tenantId} on the ${bound.plane} plane`
    )
  }
  if (bound.tenantId !== scope.tenantId) {
    throw new RowScopeBoundMismatchError(
      lucid?.name ?? '<anonymous>',
      scope.tenantId,
      bound.tenantId
    )
  }
  const column = tenantColumnOf(lucid)
  const builder = lucid.query({ client: bound.transaction }).where(column, scope.tenantId)
  return withPrimaryKeyLookups(builder, lucid)
}

/**
 * The two lookups ISO-02's statement names on the returned builder, added here because Lucid's own
 * builder does not have them.
 *
 * THIS IS A MEASUREMENT AGAINST THE DESIGN AND THE FOURTH IN THIS CLUSTER. ISO-02's statement reads
 * "the only entry is `Model.forTenant(scope)`, which returns a builder already filtered, and
 * `Model.forTenant(scope).find(id)`, which adds the filter to the lookup". Measured here on
 * 2026-11-02 against Lucid 22.4.2: `ModelQueryBuilderContract` has `first`, `firstOrFail`, `del`,
 * `forPage` and `paginate`, and it has NO `find`. In Lucid a lookup by primary key is a STATIC, which
 * internally is `query().where(primaryKey, value).first()`, and the static is one of the twenty-two
 * ISO-02 narrows away. So returning the bare builder would have made the invariant's own example a
 * type error, and the 117 call sites it breaks would each have had to learn the primary key by hand,
 * which is the per-call-site discipline this block exists to delete.
 *
 * TWO METHODS AND NOT TWENTY-TWO, which is the line this function draws and the reason it draws it
 * there. `find` is the one the statement names. `findOrFail` is the same lookup plus a throw, and
 * leaving it out would send a host to `find` followed by a hand-written refusal, which is a worse
 * trade in the same direction. Everything else in the narrowed list is already reachable on the
 * filtered builder: `first`, `firstOrFail` and `del` are Lucid's own, awaiting the builder is `all`,
 * `findMany` is `.whereIn(primaryKey, ids)`, and `truncate` has no scoped meaning at all, since there
 * is no such thing as truncating one tenant's share of a shared relation. A member added here with no
 * reader would be the R4 shape this bundle counts 36 times.
 *
 * THE PRIMARY KEY IS READ FROM THE MODEL AND NOT GUESSED, which is why `primaryKey` is allowlisted in
 * `lucid_static_surface.spec.ts` with the reason "the primary key declaration, which the builder
 * reads for a lookup". A model that declares another one, which Lucid supports, is looked up by its
 * own key.
 *
 * `Object.assign` mutates the builder rather than wrapping it, which is the direction SCP-04's own
 * brand already took and whose reasoning applies unchanged: a proxy or a spread would hand the caller
 * something that is not the object Lucid will execute, and every chained builder method returns
 * `this`, so a wrapper would lose the lookups on the first `.where`.
 */
function withPrimaryKeyLookups<T>(
  builder: ModelQueryBuilderContract<LucidModel, T>,
  model: LucidModel
): ScopedModelQuery<LucidModel, T> {
  const key = model.primaryKey
  return Object.assign(builder, {
    find: (value: unknown) => builder.where(key, value as never).first(),
    findOrFail: (value: unknown) => builder.where(key, value as never).firstOrFail(),
  }) as ScopedModelQuery<LucidModel, T>
}
