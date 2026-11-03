import { test } from '@japa/runner'
import { registerRelationScopeHooks } from '../../../../src/isolation/relation_scope_hooks.js'
import SharedPlaneRelationException from '../../../../src/exceptions/shared_plane_relation_exception.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import {
  FixtureInvoice,
  FixtureJob,
  FixturePlanCatalogue,
  FixtureShadowed,
} from '../../../fixtures/models/declared_models.js'
import type { ActiveTenantScope } from '../../../../src/types/scope.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'

/**
 * ISO-12's relation hooks: the filter a query gets when nobody wrote a `where` for it.
 *
 * WHAT THE INVARIANT IS AFTER. ISO-12's choke covers the reads a caller writes through
 * `backoffice.table`. It does not cover the reads LUCID writes: `Model.find`, `Model.all`, a
 * `preload` of a relationship, and the count query `paginate` issues beside the page. Each of those
 * builds its own query against a relation holding every tenant's rows, and none of them passes through
 * the choke. So the hooks put the same filter on Lucid's own three events, from the same declaration,
 * and the relation's tenant column is read from the model rather than assumed.
 *
 * THE THREE ANSWERS AND THEIR ORDER ARE THE MECHANISM. A declared sweep is admitted unfiltered and is
 * tested FIRST, because a sweep runs with no tenant scope by construction and testing the scope first
 * would refuse the one read ISO-03 exists to permit. An active scope filters. And NO scope with NO
 * sweep is a REFUSAL, which is the case worth the most: the other two answers available there are
 * every tenant's rows, which is the defect this invariant exists for, and zero rows, which is a
 * silence an operator reads as "no data".
 */

/** A Lucid-shaped model stand-in that records the handlers registered against each event. */
type Handlers = Record<string, ((payload: unknown) => void)[]>

function spyOn(model: object): Handlers {
  const handlers: Handlers = {}
  Object.assign(model, {
    before: (event: string, handler: (payload: unknown) => void) => {
      handlers[event] = handlers[event] ?? []
      handlers[event]!.push(handler)
    },
  })
  return handlers
}

/** A query builder stand-in that records the filter it was given, on a client we choose. */
function builderOn(client: unknown) {
  const filters: [string, unknown][] = []
  return {
    query: {
      client,
      where: (column: string, value: unknown) => void filters.push([column, value]),
    },
    filters,
  }
}

/**
 * A FRESH per-tenant shared-plane model each time, with its relation named explicitly.
 *
 * Fresh, because the hooks keep a `WeakSet` of what they have already hooked, so reusing one class
 * would make every case after the first assert about a registration that did not happen. Named
 * explicitly, because Lucid derives `table` from the class NAME and an anonymous subclass has none:
 * `relationOf` then refuses with `Model.table is ""`, which is the derivation being right about a
 * model that really cannot say what relation it is.
 */
function freshPerTenant(table = 'fixture_invoices') {
  const model = class extends FixtureInvoice {
    static table = table
  }
  return model
}

/** The same, for a model on the tenant plane. */
function freshTenantPlane() {
  return class extends FixtureJob {
    static table = 'fixture_jobs'
  }
}

/** The same, for the platform-scoped shared relation. */
function freshPlatformScoped() {
  return class extends FixturePlanCatalogue {
    static table = 'fixture_plan_catalogues'
  }
}

const tenant = (id: string) =>
  ({
    id,
    name: `Tenant ${id}`,
    status: 'active',
    isDeleted: false,
  }) as unknown as TenantModelContract
const scopeFor = (id: string): ActiveTenantScope =>
  admitTenantScope({ tenant: tenant(id), entry: 'job', accepts: ['serve'] })

/** Run `fn` with `scope` bound the way `tenancy.run` binds it. */
function inScope<T>(scope: ActiveTenantScope | undefined, fn: () => T): T {
  const logCtx = new TenantLogContext()
  __configureTenancyForTests({ logCtx })
  try {
    return scope === undefined ? fn() : logCtx.run(scope, fn)
  } finally {
    __configureTenancyForTests({})
  }
}

test.group('ISO-12 the relation hooks filter the reads Lucid writes', () => {
  test('it hooks the three events, and paginate carries BOTH of its queries', ({ assert }) => {
    // `find` covers the lookup path, `fetch` covers every multi-row read including the one a `preload`
    // performs, and `paginate` covers the COUNT query Lucid issues beside the page. That count is a
    // second statement against the same relation, so a hook that filtered only the page query would
    // return one tenant's rows beside a total over every tenant: a page of 10 of 4,000, and the 4,000
    // is the fleet.
    const model = freshPerTenant()
    const handlers = spyOn(model)
    const registered = registerRelationScopeHooks([model])

    assert.equal(registered, 1)
    assert.deepEqual(Object.keys(handlers).sort(), ['fetch', 'find', 'paginate'])

    const count = builderOn(undefined)
    const page = builderOn(undefined)
    inScope(scopeFor('ten-1'), () => handlers.paginate![0]!([count.query, page.query]))
    assert.deepEqual(count.filters, [['owner_tenant_id', 'ten-1']])
    assert.deepEqual(page.filters, [['owner_tenant_id', 'ten-1']])
  })

  test('the column is the model own and never one name asked of every relation', ({ assert }) => {
    // `FixtureInvoice` renames its column to `owner_tenant_id` for exactly this: a hook that
    // hard-coded `tenant_id` would build a filter on a column the relation does not have, and the
    // statement would fail or, worse, match nothing.
    const model = freshPerTenant()
    const handlers = spyOn(model)
    registerRelationScopeHooks([model])
    const read = builderOn(undefined)
    inScope(scopeFor('ten-9'), () => handlers.find![0]!(read.query))
    assert.deepEqual(read.filters, [['owner_tenant_id', 'ten-9']])
  })

  test('a declared sweep is admitted UNFILTERED, and that test comes first', ({ assert }) => {
    // The brand travels on the CLIENT and not on the builder, which is what makes this one test cover
    // `acrossTenants`, `backoffice.table`'s platform overload and any `preload` performed inside
    // either: all three run on the transaction the mint opened, and a relationship builder inherits
    // its parent's client.
    //
    // AND IT IS TESTED FIRST, which the scope here proves rather than asserts. This query carries a
    // platform session AND runs inside tenant A's scope, which is the shape the review's panel found
    // the old order breaking: tested second, the sweep would come back filtered to tenant A, and a
    // sweep silently reading one tenant is worse than one that refuses.
    const model = freshPerTenant()
    const handlers = spyOn(model)
    registerRelationScopeHooks([model])
    const sweep = builderOn({
      session: { id: 's1', grants: ['shared-plane:read'], expiresAt: Date.now() + 1000 },
    })
    inScope(scopeFor('ten-A'), () => handlers.fetch![0]!(sweep.query))
    assert.lengthOf(sweep.filters, 0)
  })

  test('no scope and no sweep is a REFUSAL, not an empty filter and not every tenant', ({
    assert,
  }) => {
    // The case this invariant exists for. Three answers are available and two are wrong: an unfiltered
    // read hands the caller every tenant's rows, and a filter on nothing returns zero rows, which an
    // operator reads as "no data" and nobody investigates. The refusal names the relation, its column,
    // and both legitimate spellings.
    const model = freshPerTenant()
    const handlers = spyOn(model)
    registerRelationScopeHooks([model])
    const read = builderOn(undefined)
    const error = (() => {
      try {
        inScope(undefined, () => handlers.fetch![0]!(read.query))
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.instanceOf(error, SharedPlaneRelationException)
    assert.equal((error as SharedPlaneRelationException).refusal, 'no-scope')
    assert.lengthOf(read.filters, 0, 'it must refuse rather than filter by nothing')
    assert.include((error as SharedPlaneRelationException).message, 'owner_tenant_id')
    assert.include((error as SharedPlaneRelationException).message, 'runAsPlatform')
  })

  test('a model on another plane is not hooked, and neither is a platform-scoped one', ({
    assert,
  }) => {
    // The boundary in both directions. A tenant-plane model's rows are walled by its schema or its
    // database, so a row filter there is a second answer to a question the driver already answers;
    // and a platform-scoped shared relation has no tenant column to filter on, which is ISO-01's
    // `reason` being a decision rather than an omission.
    assert.equal(registerRelationScopeHooks([freshTenantPlane()]), 0)
    assert.equal(registerRelationScopeHooks([freshPlatformScoped()]), 0)
  })

  test('a model whose plane is shadowed is REFUSED by name, not skipped', ({ assert }) => {
    // Through `planeOf` and never off the static, which is the mutant ISO-01's campaign watched
    // survive. `FixtureShadowed` declares `static plane: 'tenant'` with no initializer, so it compiles
    // and reads `undefined`. A loop reading the static directly would compare `undefined` against
    // `'backoffice'`, skip it, and leave a per-tenant relation unhooked: every read of it then arrives
    // at the engine with no filter and no refusal.
    assert.throws(
      () =>
        registerRelationScopeHooks([
          class extends FixtureShadowed {
            static table = 'fixture_shadowed'
          },
        ]),
      /plane/
    )
  })

  test('registering twice hooks once, so a double boot does not filter twice', ({ assert }) => {
    // Lucid's `before` appends, so a second registration would put two identical `where` clauses on
    // every query. Harmless for a read and not harmless as a signal: it means boot ran twice and
    // nothing said so.
    const model = freshPerTenant()
    const handlers = spyOn(model)
    assert.equal(registerRelationScopeHooks([model]), 1)
    assert.equal(registerRelationScopeHooks([model]), 0)
    assert.lengthOf(handlers.find ?? [], 1)
  })

  test('it counts what it hooked, so boot can report a subject of zero', ({ assert }) => {
    // The count is the return value because a boot that hooked nothing and a boot that hooked
    // everything print the same thing otherwise, and the first is a host whose shared-plane models
    // were never imported.
    assert.equal(registerRelationScopeHooks([]), 0)
    assert.equal(registerRelationScopeHooks([freshPerTenant(), freshTenantPlane()]), 1)
  })
})
