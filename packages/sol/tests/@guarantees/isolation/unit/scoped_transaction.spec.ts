import { test } from '@japa/runner'
import type { Database } from '@adonisjs/lucid/database'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ScopedTransactionMismatchException from '../../../../src/exceptions/scoped_transaction_mismatch_exception.js'
import TenantAdapter, {
  assertClientBelongsToScope,
} from '../../../../src/isolation/unpublished/tenant_adapter.js'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import {
  __resetScopedTransactionOpener,
  __setScopedTransactionOpenerForTests,
  scopeOfClient,
} from '../../../../src/scope/scoped_transaction.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import { __setActiveDriverRegistryForTests } from '../../../../src/isolation/unpublished/active_driver_seam.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'
import type IsolationDriverRegistry from '../../../../src/isolation/registry.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import type { ActiveTenantScope, ScopedTransaction } from '../../../../src/types/scope.js'

/**
 * SCP-04's runtime half: the scope mints its transactions, and a client the scope did not mint
 * reaches no tenant-plane or backoffice-plane query.
 *
 * THE MUTANT THIS FILE IS WRITTEN AROUND IS F94, and it is a defect the old core has rather than one
 * this file imagines. `08-scope.md`'s Mutant field states it: open `trx` inside `tenancy.run(A)`, run
 * a model query with `{ client: trx }` inside `tenancy.run(B)`, and the query reaches A's schema with
 * no event. The old core's own ledger row F94 calls that route "the one unsealed route to the wrong
 * schema", because the adapter returned `options.client` before any seal ran. The test named "a
 * transaction that crosses scopes is refused" is that mutant, after.
 *
 * WHY IT DRIVES THE ADAPTER AND NOT ONLY THE COMPARE. A spec that called
 * `assertClientBelongsToScope` alone would pass with the call site deleted from
 * `modelConstructorClient`, which is the shape `00-foundation.md` calls a guard nobody has watched
 * fail: the control has a spec, the spec fails when the control is removed, and nothing in production
 * enters the state the control reads. So every refusal below goes through
 * `adapter.modelConstructorClient(model, { client })`, which is the one function Lucid's static
 * `query(options)` hands an explicit client to.
 *
 * WHAT IT DOES NOT WITNESS, AND THE ORDERING IS THE REASON. SCP-04 promises a COMPILE failure at
 * `forTenant(scope)`, whose client type admits a `ScopedTransaction` and nothing else. `forTenant` is
 * `06-isolation.md`'s ISO-02 and lands in wave 4, so that half has no witness in the tree that lands
 * the brand, which the invariant's own block says in those words: wave 3 observes the brand, the
 * adapter's refusal and the scan. Section 4 requires that ordering, because a `forTenant` shipping for
 * one wave with any `TransactionClientContract` as its client type is the explicit-client route
 * reopened under a new name.
 *
 * THE OTHER TWO LIMITS ARE PINNED AT THE END RATHER THAN ASSERTED AWAY, each in its own test, so the
 * day either closes this file goes red and the test is deleted on purpose: a fabricated brand passes
 * the adapter, and a backoffice-plane client with no tenant scope is refused here although SCP-05's
 * platform mints are what wave 4 admits there.
 */

const TENANT_A = '11111111-1111-4111-8111-111111111111'
const TENANT_B = '22222222-2222-4222-8222-222222222222'

function tenant(id: string): TenantModelContract {
  return {
    id,
    name: `Tenant ${id.slice(0, 1)}`,
    status: 'active',
    isDeleted: false,
  } as unknown as TenantModelContract
}

/** The one fact the driver seam contributes, in the shape `schema-pg` and `database-pg` give it. */
const connectionFor = (tenantId: string) => `tenant_${tenantId}`

/** The thunk the adapter passes the compare, stood in for directly. */
const driver = () => ({ connectionName: connectionFor })

function scopeFor(id: string, entry: ActiveTenantScope['entry'] = 'job'): ActiveTenantScope {
  return admitTenantScope({ tenant: tenant(id), entry, accepts: ['serve'] })
}

/** Run `fn` with `scope` bound to a live AsyncLocalStorage the way `tenancy.run` binds it. */
function inScope<T>(scope: ActiveTenantScope, fn: () => T): T {
  const logCtx = new TenantLogContext()
  __configureTenancyForTests({ logCtx })
  try {
    return logCtx.run(scope, fn)
  } finally {
    __configureTenancyForTests({})
  }
}

/**
 * A model constructor, as the adapter reads one: ISO-01's `planeOf` reads `static plane` and refuses
 * a model that declares none, and nothing else on the constructor is touched by the branch under
 * test.
 *
 * IT USED TO SPELL THE STATIC `isolation` AND TAKE NO ARGUMENT AT ALL, and the change is ISO-01's:
 * the read was `resolveIsolationKind`, which answered `declared ?? 'tenant'`, so the omitted
 * argument below meant "the tenant plane" rather than "no declaration". The last test in this group
 * is where that shows.
 */
const model = (plane?: 'tenant' | 'backoffice' | 'central') =>
  ({ name: 'StandIn', ...(plane ? { plane } : {}) }) as unknown as LucidModel

/**
 * The adapter, built with a stand-in `Database` and a stand-in registry.
 *
 * The explicit-client branch never reaches `this.db`, which is why an empty object is honest for the
 * first argument: the branch's whole job is to decide about a client it was HANDED. THE REGISTRY IS
 * NOT OPTIONAL, and the first run of this file is what showed it: four tests failed with
 * `this.drivers.active is not a function`, all of them on paths where the client ROUTES, because the
 * connection compare is the last check and so runs on every success. The thunk the adapter passes
 * therefore saves exactly one plane, the central one, and nothing else. That is not a regression: the
 * ordinary routing path below this branch already resolves the active driver on every query.
 */
const registry = () =>
  ({ active: () => ({ connectionName: connectionFor }) }) as unknown as IsolationDriverRegistry

const adapter = () => new TenantAdapter({} as Database, registry())

/** A raw transaction handle, which is what `db.transaction()` gives a caller today. */
const rawClient = (connectionName: string) =>
  ({ connectionName, isTransaction: true }) as unknown as TransactionClientContract

function contextSeals(): number {
  const row = snapshotIsthmusCounters().rejected.find((r) => r.id === 'seal.tenant_context')
  return row?.value ?? 0
}

test.group('SCP-04 the scope mints its transactions', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __configureTenancyForTests({})
      __resetScopedTransactionOpener()
    }
  })

  test('the mint brands the transaction with the scope that opened it', async ({ assert }) => {
    const scope = scopeFor(TENANT_A, 'request')
    let openedOn: string | undefined
    __setActiveDriverRegistryForTests({
      active: () => ({ connectionName: connectionFor }),
    } as unknown as IsolationDriverRegistry)
    __setScopedTransactionOpenerForTests(async (connectionName) => {
      openedOn = connectionName
      return { transaction: async (cb) => cb(rawClient(connectionName)) }
    })

    const seen = await scope.transaction(async (trx) => trx)

    // The connection is the DRIVER's answer for this tenant and never the caller's, which is the
    // half of SCP-04 the adapter's compare depends on: both sides of that comparison come from
    // `connectionName`, here at mint time and there at query time.
    assert.equal(openedOn, connectionFor(TENANT_A))
    assert.equal(seen.scope.tenantId, TENANT_A)
    assert.equal(seen.scope.entry, 'request')
    assert.equal(seen.scope.expiresAt, scope.expiresAt)
  })

  test('the minted scope projection is frozen, so a holder cannot extend its horizon', async ({
    assert,
  }) => {
    const scope = scopeFor(TENANT_A)
    __setActiveDriverRegistryForTests({
      active: () => ({ connectionName: connectionFor }),
    } as unknown as IsolationDriverRegistry)
    __setScopedTransactionOpenerForTests(async (connectionName) => ({
      transaction: async (cb) => cb(rawClient(connectionName)),
    }))

    const seen = await scope.transaction(async (trx) => trx)
    assert.isTrue(Object.isFrozen(seen.scope))
  })

  test('a scope-minted transaction routes, which is the null mutant', ({ assert }) => {
    const scope = scopeFor(TENANT_A)
    const client = minted(TENANT_A, scope)

    // The null mutant matters as much as the refusals: a compare that refused everything would pass
    // every test below and break every legitimate caller.
    inScope(scope, () => {
      assert.equal(adapter().modelConstructorClient(model('tenant'), { client }), client)
    })
  })

  // @sol-invariant SCP-04 spec
  test('a transaction that crosses scopes is refused, which is F94 reproduced and closed', ({
    assert,
  }) => {
    const scopeA = scopeFor(TENANT_A)
    const scopeB = scopeFor(TENANT_B)
    // Opened inside A, used inside B: before this invariant the adapter returned it and the query
    // reached A's schema with no event.
    const fromA = minted(TENANT_A, scopeA)

    inScope(scopeB, () => {
      try {
        adapter().modelConstructorClient(model('tenant'), { client: fromA })
        assert.fail('a client minted in another scope must not route')
      } catch (error) {
        assert.instanceOf(error, ScopedTransactionMismatchException)
        const refused = error as ScopedTransactionMismatchException
        assert.equal(refused.refusal, 'tenant-mismatch')
        assert.equal(refused.plane, 'tenant')
        // The ACTIVE tenant, not the client's: the precise foreign id stays out of the event and is
        // tokenised there, the way the other site of this seal already does it.
        assert.equal(refused.tenantId, TENANT_B)
      }
    })
  })
  // @sol-invariant-end SCP-04

  test('a raw transaction handle is refused, because it carries no minting scope', ({ assert }) => {
    const scope = scopeFor(TENANT_A)
    // What `db.transaction()` hands a caller: the right connection, no provenance. The connection
    // compare alone would let this through, which is why the brand is checked first.
    const raw = rawClient(connectionFor(TENANT_A))

    inScope(scope, () => {
      try {
        adapter().modelConstructorClient(model('tenant'), { client: raw })
        assert.fail('an unbranded client must not route')
      } catch (error) {
        assert.equal((error as ScopedTransactionMismatchException).refusal, 'unbranded-client')
      }
    })
  })

  test('a client on the wrong connection is refused even when its brand names this tenant', ({
    assert,
  }) => {
    const scope = scopeFor(TENANT_A)
    // The backstop for a client attached through Lucid's own instance-level `useTransaction` rather
    // than through `forTenant`: the brand can be right and the connection wrong.
    const client = {
      ...minted(TENANT_A, scope),
      connectionName: 'somewhere_else',
    } as ScopedTransaction

    inScope(scope, () => {
      try {
        adapter().modelConstructorClient(model('tenant'), { client })
        assert.fail('a client on another connection must not route')
      } catch (error) {
        const refused = error as ScopedTransactionMismatchException
        assert.equal(refused.refusal, 'connection-mismatch')
        assert.match(refused.message, /somewhere_else/)
      }
    })
  })

  test('an explicit client with no scope at all is refused on the tenant plane', ({ assert }) => {
    const client = minted(TENANT_A, scopeFor(TENANT_A))
    // Outside any scope there is nothing for a client to belong to, so the only honest answer is to
    // refuse. On a job path this is usually a caller that forgot `tenancy.run`.
    try {
      adapter().modelConstructorClient(model('tenant'), { client })
      assert.fail('a tenant-plane query outside a scope must not route an explicit client')
    } catch (error) {
      const refused = error as ScopedTransactionMismatchException
      assert.equal(refused.refusal, 'no-scope')
      assert.isUndefined(refused.tenantId)
    }
  })

  test('the central plane returns the explicit client as it did before', ({ assert }) => {
    const raw = rawClient('public')
    // SCP-04's own statement: `db.transaction()` keeps its spelling on the central plane, where the
    // tenants registry belongs to no tenant and there is no scope for a client to belong to. This is
    // the one branch the invariant leaves exactly as the frozen adapter had it.
    assert.equal(adapter().modelConstructorClient(model('central'), { client: raw }), raw)
    inScope(scopeFor(TENANT_A), () => {
      assert.equal(adapter().modelConstructorClient(model('central'), { client: raw }), raw)
    })
  })

  test('an unmarked model is refused before this choke rather than read as the tenant plane', ({
    assert,
  }) => {
    // THIS TEST IS THE ONE ISO-01 TURNED OVER, and its old comment said so: "`resolveIsolationKind`
    // defaults to `tenant`, so a host model with no marker is NOT a hole in this choke. If that
    // default ever changed, this test is what goes red." It changed. An undeclared model no longer
    // reaches SCP-04's compare at all, because `planeOf` refuses first and names the model, so what
    // this group asserts about it is which refusal arrives: the plane's, not the scope's.
    inScope(scopeFor(TENANT_A), () => {
      assert.throws(
        () => adapter().modelConstructorClient(model(), { client: rawClient('x') }),
        /declares no isolation plane/
      )
    })
  })

  test('the refusal records on the seal plane under seal.tenant_context', ({ assert }) => {
    const scopeA = scopeFor(TENANT_A)
    const scopeB = scopeFor(TENANT_B)
    const before = contextSeals()

    inScope(scopeB, () => {
      try {
        adapter().modelConstructorClient(model('backoffice'), { client: minted(TENANT_A, scopeA) })
      } catch {
        // The throw is the refusal; this test is about it not being silent. SCP-04's fail posture
        // puts the emission on `seal.tenant_context`, whose bug class is context confusion, rather
        // than on a registry row of its own: whether a second emission site is a widened `guardFile`
        // or a second row is a wave 10 question for `09-isthmus.md`'s GRD-01.
      }
    })

    assert.equal(contextSeals() - before, 1)
  })

  test('a client that routes records nothing', ({ assert }) => {
    const scope = scopeFor(TENANT_A)
    const before = contextSeals()
    inScope(scope, () => {
      adapter().modelConstructorClient(model('tenant'), { client: minted(TENANT_A, scope) })
    })
    assert.equal(contextSeals() - before, 0, 'the seal must not fire on a client that belongs here')
  })

  test('scopeOfClient reads the three facts and refuses anything short of them', ({ assert }) => {
    const scope = scopeFor(TENANT_A)
    assert.equal(scopeOfClient(minted(TENANT_A, scope))?.tenantId, TENANT_A)
    assert.isUndefined(scopeOfClient(undefined))
    assert.isUndefined(scopeOfClient({}))
    assert.isUndefined(scopeOfClient({ scope: null }))
    assert.isUndefined(scopeOfClient({ scope: 'tenant-a' }))
    assert.isUndefined(scopeOfClient({ scope: { tenantId: TENANT_A } }))
    assert.isUndefined(
      scopeOfClient({ scope: { tenantId: TENANT_A, expiresAt: '1' as never, entry: 'job' } })
    )
    assert.isUndefined(
      scopeOfClient({ scope: { tenantId: TENANT_A, expiresAt: 1, entry: 7 as never } })
    )
  })

  test('the compare is reachable on its own and says the same thing', ({ assert }) => {
    // The function is exported because the adapter is `unpublished/` and a spec needs it; this test
    // is what stops that export being an untested convenience. Every other test here goes through
    // the adapter, which is what witnesses the call site.
    const scope = scopeFor(TENANT_A)
    inScope(scope, () => {
      assert.doesNotThrow(() =>
        assertClientBelongsToScope(minted(TENANT_A, scope), 'tenant', driver)
      )
      assert.throws(
        () => assertClientBelongsToScope(rawClient(connectionFor(TENANT_A)), 'backoffice', driver),
        /unbranded-client/
      )
    })
  })

  test('RECORDED LIMIT: a fabricated brand passes the adapter, and the scan is what refuses it', ({
    assert,
  }) => {
    const scope = scopeFor(TENANT_A)
    // The brand key is a type-level `unique symbol` with no runtime existence, so there is nothing
    // for a runtime check to look at and `scopeOfClient` reads the three facts structurally. A caller
    // willing to write `as ScopedTransaction` therefore gets through here. That is SCP-04's own
    // stated limit, in its own words: the fabrication is a CI failure through the cast scan in
    // `active_tenant_scope_mint.spec.ts` and not a compile error, and on that path the mechanism only
    // makes the bug less likely. This test is the hole's shape, pinned.
    const forged = {
      connectionName: connectionFor(TENANT_A),
      scope: { tenantId: TENANT_A, expiresAt: scope.expiresAt, entry: 'job' },
    } as unknown as ScopedTransaction

    inScope(scope, () => {
      assert.equal(adapter().modelConstructorClient(model('tenant'), { client: forged }), forged)
    })
  })

  test('RECORDED LIMIT: a backoffice client with no tenant scope is refused, which wave 4 admits', ({
    assert,
  }) => {
    // `08-scope.md`'s extension of 2026-09-16 widens this branch to admit SCP-05's
    // `PlatformReadTransaction` and `UnattributedWriteTransaction` for a backoffice-plane model when
    // no tenant scope is active, identified by their brands. Those mints land in wave 4 with ISO-13,
    // so nothing in this package can produce the value the widening would admit, and a branch whose
    // condition no code can reach is not a mechanism. The day they land, this test goes red and is
    // replaced by the one that admits them.
    try {
      adapter().modelConstructorClient(model('backoffice'), { client: rawClient('backoffice') })
      assert.fail('wave 3 refuses this')
    } catch (error) {
      assert.equal((error as ScopedTransactionMismatchException).refusal, 'no-scope')
    }
  })
})

/**
 * A transaction as the mint produces one, without opening a database transaction to get it.
 *
 * It is built here rather than through `scope.transaction` because every test above is about what the
 * ADAPTER does with such a value, and routing them all through the opener seam would make each
 * assertion depend on two mechanisms instead of one. The first two tests in the group are what hold
 * this stand-in honest: they drive the real mint and assert the shape this function imitates.
 */
function minted(tenantId: string, scope: ActiveTenantScope): ScopedTransaction {
  return {
    connectionName: connectionFor(tenantId),
    isTransaction: true,
    scope: Object.freeze({ tenantId, expiresAt: scope.expiresAt, entry: scope.entry }),
  } as unknown as ScopedTransaction
}
