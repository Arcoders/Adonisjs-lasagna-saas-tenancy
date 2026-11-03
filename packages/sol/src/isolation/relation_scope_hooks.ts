import type { LucidModel } from '@adonisjs/lucid/types/model'
import SharedPlaneRelationException from '../exceptions/shared_plane_relation_exception.js'
import { planeOf } from '../models/plane.js'
import { registeredModels } from '../models/registry.js'
import { tenancy } from '../tenancy.js'
import { platformSessionOfClient } from './unpublished/platform_transaction.js'
import {
  relationOf,
  tenantColumnOf,
  type ReadableModel,
} from './unpublished/derive_protected_relations.js'

/**
 * ISO-12's second choke: the tenant filter on every query Lucid runs against a per-tenant
 * shared-plane model, including the ones no sol code built.
 *
 * `06-isolation.md`'s ISO-12 has two halves because the spellings it governs reach the engine by two
 * routes. `backoffice.table` is the raw half and it is a function a caller calls. This is the relation
 * half, and what makes it necessary is that `preload` builds its own query: the frozen monorepo's
 * adapter added `.withSchema` in `query()`, and `HasManyQueryClient` builds its builder from
 * `client.knexQuery()` directly and never calls `adapter.query` at all. So a filter placed in the
 * adapter passes the static case and misses the relation case, which is why the audit's phrase is
 * "relation query hooks" and why these are registered on the models rather than written at a seam.
 *
 * THE CHOKE IS IN LUCID'S OWN MACHINERY AND NOT IN SOL'S, which is the measurement this mechanism
 * rests on. Read in the installed Lucid 22.4.2 and not run: `ModelQueryBuilder` runs the model's
 * `before:find` runner at `orm/query_builder/index.js:361`, `before:fetch` at `:625`, and
 * `before:paginate` then `before:fetch` at `:655-656`; the relationship builders extend it, `class
 * BaseQueryBuilder extends ModelQueryBuilder` at `orm/relations/base/query_builder.js:13`; and their
 * `exec()` at `:145-160` reaches `super.exec()` on both the eager-load branch and the plain one. So a
 * `preload` query and a `forTenant` query run the same hook on the same model. ISO-12's own mechanism
 * field marks this read as read rather than Observed, which was a correction of 2026-09-15 after the
 * field claimed otherwise, and nothing here upgrades it: what turns it into a fact is
 * `shared_plane_raw_and_relation.spec.ts` in the fault-injection tier, and that tier does not exist
 * in this tree, which section 6 of this package's own docs owes.
 *
 * REGISTERED FROM THE REGISTRY AND NOT FROM A BASE CLASS, which is ISO-12's statement and the half
 * that does not need measuring. There are four authoring shapes on this plane, `BackofficeBaseModel`,
 * `TenantBackofficeModel`, the `BackofficePlane` mixin and the `PerTenantBackofficePlane` mixin, and
 * the audit's finding 4 added the last of them. A hook written into a base class covers the models
 * that extend that class, so four spellings would mean four registrations and the fifth authoring
 * shape somebody adds would be covered by none. One derivation over the registry covers every shape
 * that has registered, and a per-tenant model that registered and has no hook has no spelling.
 *
 * WHAT IT DOES WITH A PLATFORM READ, and the construct ISO-03 retired to make it possible. The hook
 * admits a query whose CLIENT carries a platform session, unfiltered, because such a query was opened
 * by ISO-13's mint inside a recorded session and the engine is what decides which of its rows come
 * back. ISO-03 originally gave the sweep a private marker on the builder for this purpose and the
 * review's first panel retired it the day the sweep started taking a transaction: once
 * `acrossTenants` can only be handed a platform read transaction, the client's brand says everything
 * the marker said, and a marker beside it could only ever disagree with it. That is also why the
 * invariant's old mutant "remove the marker" was replaced: the hook admits the query by its client
 * whatever the builder carries.
 */

/**
 * The models this process has already hooked, so a second boot does not filter twice.
 *
 * Lucid's hooks accumulate: `Model.before('fetch', fn)` called twice runs `fn` twice. Two copies of
 * this filter are harmless in SQL, since the same equality ANDed with itself selects the same rows,
 * and the reason the guard is here anyway is the test suite rather than production. A spec that boots
 * sol twice over one model registry would otherwise accumulate hooks across cases, and the case that
 * then failed would be the one that ran last rather than the one with the defect.
 *
 * A `WeakSet` and not a flag on the model, because a flag would be a property sol writes onto a
 * host's class, which is the kind of mutation that survives into a golden and into a reader's mental
 * model of what a model carries.
 */
const hooked = new WeakSet<object>()

// @sol-invariant ISO-12 derivation
// ISO-12's second half: the filter Lucid's OWN reads get, which the choke never sees. `find`,
// `fetch` and both of `paginate`'s queries, from the relation's own declaration.
/**
 * Register the tenant filter on every per-tenant shared-plane model in `models`.
 *
 * It is called at boot with the registry's contents and takes them as an argument rather than reading
 * the registry itself, for the reason every derivation in this cluster takes its input: a spec needs
 * no app, and the one process-wide read belongs at the one call site that is boot.
 */
export function registerRelationScopeHooks(models: readonly unknown[]): number {
  let registered = 0
  for (const candidate of models) {
    const model = candidate as ReadableModel
    // Through `planeOf` and never off the static, which is discipline rule 3 and the mutant ISO-01's
    // campaign watched survive. A model with a shadowed `static plane` reads `undefined` and
    // `planeOf`'s fourth arm refuses it by name, which is what keeps this loop from silently leaving
    // a per-tenant relation unhooked.
    if (planeOf(model as unknown as LucidModel) !== 'backoffice') continue
    if (model.scope !== 'per-tenant') continue
    if (hooked.has(candidate as object)) continue

    const relation = relationOf(model)
    const column = tenantColumnOf(model)
    const lucid = candidate as unknown as LucidModel

    // THE THREE EVENTS ARE LUCID'S AND THE ANCHOR NAMES THE SECOND. `find` covers the lookup path,
    // `fetch` covers every multi-row read including the one a `preload` performs, and `paginate`
    // covers the count query Lucid issues beside the page, which is a second statement against the
    // same relation and would otherwise return a count over every tenant beside a page of one
    // tenant's rows. There is no `before:update` or `before:delete` member here: a write reaches the
    // engine through the adapter's instance path, where SCP-04's compare already runs, and the
    // engine's tenant policy is what refuses a write to another tenant's row.
    lucid.before('find', (query) => applyTenantFilter(query, relation, column))
    lucid.before('fetch', (query) => applyTenantFilter(query, relation, column))
    lucid.before('paginate', ([countQuery, pageQuery]) => {
      applyTenantFilter(countQuery, relation, column)
      applyTenantFilter(pageQuery, relation, column)
    })

    hooked.add(candidate as object)
    registered += 1
  }
  return registered
}

/** Boot's call: the hooks over everything registered in this process. */
export function registerRelationScopeHooksFromRegistry(): number {
  return registerRelationScopeHooks(registeredModels())
}

/**
 * The filter itself: this tenant's rows, or the sweep's unfiltered query, or a refusal.
 *
 * THE ORDER OF THE THREE ANSWERS IS THE MECHANISM. The platform read is tested FIRST, because a
 * sweep legitimately runs with no tenant scope active and testing the scope first would refuse it;
 * ISO-03's sweep is its own transaction and never carries a tenant claim, which is the corrected
 * spelling the review's panel wrote after finding that the old one assumed a sweep inside tenant A's
 * open scope. The scope is tested second, and its absence is a refusal rather than an empty filter,
 * because a query against a relation holding every tenant's rows with nothing to filter by has three
 * possible answers and two of them are wrong: every tenant's rows is the defect this invariant
 * exists for, and zero rows is a silence an operator reads as "no data".
 */
function applyTenantFilter(query: unknown, relation: string, column: string): void {
  const builder = query as {
    client?: unknown
    where: (column: string, value: unknown) => unknown
  }

  // A declared sweep, admitted unfiltered. The brand travels on the CLIENT and not on the builder,
  // which is what makes this one test cover `acrossTenants`, `backoffice.table`'s platform overload
  // and any `preload` performed inside either of them: all three run on the transaction the mint
  // opened, and a relationship builder inherits its parent's client.
  if (platformSessionOfClient(builder.client)) return

  const scope = tenancy.currentScope()
  if (!scope) {
    throw new SharedPlaneRelationException({
      refusal: 'no-scope',
      relation,
      detail:
        `The relation is per-tenant on the shared plane, its tenant column is "${column}", and no ` +
        `tenant scope is active to filter it by. Run the work inside tenancy.run(tenant, fn), or, ` +
        `if this is a deliberate read across tenants, open a platform session with ` +
        `tenancy.runAsPlatform and read through session.readTransaction, which is the spelling that ` +
        `carries a principal, a grant and a horizon.`,
    })
  }

  builder.where(column, scope.tenantId)
}
// @sol-invariant-end ISO-12
