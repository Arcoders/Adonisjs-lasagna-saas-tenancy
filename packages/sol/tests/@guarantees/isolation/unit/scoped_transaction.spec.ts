import { test } from '@japa/runner'
import type { Database } from '@adonisjs/lucid/database'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ScopedTransactionMismatchException from '../../../../src/exceptions/scoped_transaction_mismatch_exception.js'
import TenantScopeExpiredException from '../../../../src/exceptions/tenant_scope_expired_exception.js'
import { withTenantRls } from '../../../../src/isolation/rls.js'
import { ModelQueryBuilder } from '@adonisjs/lucid/orm'
import { InsertQueryBuilder } from '@adonisjs/lucid/database'
import {
  installStatementGate,
  __resetStatementGateForTests,
} from '../../../../src/isolation/unpublished/statement_gate.js'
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
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import {
  __resetActiveDriverCache,
  __setActiveDriverRegistryForTests,
} from '../../../../src/isolation/unpublished/active_driver_seam.js'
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
 * THE HALF THIS FILE DID NOT WITNESS IS WITNESSED NOW, ELSEWHERE, and the paragraph it replaces is
 * worth keeping in mind: it said SCP-04's promised COMPILE failure at `forTenant` had no witness in
 * the tree that landed the brand, because `forTenant` is `06-isolation.md`'s ISO-02 and arrived a
 * wave later. It has arrived. `for_tenant.spec.ts` drives the entry and
 * `@architecture/contracts/for_tenant_types.spec.ts` carries the directives, and what changed HERE
 * is smaller and sharper: the compare learned the PLANE, because a shared-plane client is on the
 * host's configured backoffice connection and the expectation was the tenant's own for both planes.
 * Two tests below are the branch that was unreachable until an entry needed it.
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

/**
 * The shared plane's connection, and it is deliberately NOT the string `'backoffice'`.
 *
 * ISO-02 found that `TenantBackofficeModel` carried the shipped default as a literal nothing at boot
 * reassigned, so a host that renamed the connection had every model extending it resolve a name Lucid
 * does not have. A fixture using the default name here would pass either way and witness neither the
 * repair nor its absence.
 */
const BACKOFFICE_CONNECTION = 'shared_backoffice'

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
    // The config is read since ISO-02, by the compare's expected connection for the shared plane.
    // Before it the explicit-client branch read none, which is why this setup is new rather than
    // tidied: the branch now has a plane whose right answer is the host's configured name.
    __resetConfigForTests()
    setConfig({
      backofficeConnectionName: BACKOFFICE_CONNECTION,
      backofficeSchemaName: 'backoffice',
    } as unknown as MultitenancyConfig)
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __configureTenancyForTests({})
      __resetScopedTransactionOpener()
      __resetConfigForTests()
      // THE ACTIVE DRIVER SEAM WAS SET AND NEVER RESET, and that leak cost six failures in
      // `platform_session.spec.ts` for one commit. Two tests here inject a registry whose driver
      // carries `connectionName` and nothing else, which is honest for the compare under test and is
      // not a driver: `enterTenant` connects the tenant on the way in, so the next file to run got
      // `driver.connect is not a function`. The six passed when that file ran alone, which is why
      // nothing read as broken, and what made them visible is the tally the runner now prints.
      __resetActiveDriverCache()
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

    const seen = await scope.transaction('tenant', async (trx) => trx)

    // The connection is the DRIVER's answer for this tenant and never the caller's, which is the
    // half of SCP-04 the adapter's compare depends on: both sides of that comparison come from
    // `connectionName`, here at mint time and there at query time.
    assert.equal(openedOn, connectionFor(TENANT_A))
    assert.equal(seen.scope.tenantId, TENANT_A)
    assert.equal(seen.scope.entry, 'request')
    assert.equal(seen.scope.expiresAt, scope.expiresAt)
  })

  test('ROOT 5 OF 2026-11-07: a SAVEPOINT opened from a scoped transaction is branded too', async ({
    assert,
  }) => {
    // The brand is an own property of the transaction's knex client, and knex builds every
    // transaction client with `Object.create(client.constructor.prototype)` in `makeTxClient`,
    // keeping the parent only in closures. So `trx.transaction(cb)`, which is how a host opens a
    // savepoint, produced a child inheriting nothing, and the widened per-statement compare refused
    // it `unbranded-client`. The child carries its PARENT's scope, because a savepoint runs on its
    // parent's connection inside its parent's transaction: the tenant that admitted the parent is
    // the tenant the child reads.
    const scope = scopeFor(TENANT_A, 'request')
    __setActiveDriverRegistryForTests({
      active: () => ({ connectionName: connectionFor }),
    } as unknown as IsolationDriverRegistry)
    __setScopedTransactionOpenerForTests(async (connectionName) => ({
      transaction: async <T>(cb: (c: TransactionClientContract) => Promise<T>) => {
        // A double that DOES carry a nested opener, which the others deliberately do not: that is
        // what makes this case the one that sees the wrap at all.
        const parent = {
          connectionName,
          isTransaction: true,
          transaction: async (inner: (c: TransactionClientContract) => Promise<unknown>) =>
            inner(rawClient(connectionName)),
        } as unknown as TransactionClientContract
        return cb(parent)
      },
    }))

    const child = await scope.transaction('tenant', async (trx) =>
      (
        trx as unknown as {
          transaction: (cb: (c: unknown) => Promise<unknown>) => Promise<unknown>
        }
      ).transaction(async (nested) => nested)
    )

    const seen = child as { scope?: { tenantId?: string; entry?: string } }
    assert.equal(seen.scope?.tenantId, TENANT_A, 'the savepoint carries the parent tenant')
    assert.equal(seen.scope?.entry, 'request', 'and the parent entry, not a fresh one')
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

    const seen = await scope.transaction('tenant', async (trx) => trx)
    assert.isTrue(Object.isFrozen(seen.scope))
  })

  test('a scope-minted transaction routes, which is the null mutant', ({ assert }) => {
    const scope = scopeFor(TENANT_A)
    const client = minted(TENANT_A, scope, 'tenant')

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
    const fromA = minted(TENANT_A, scopeA, 'tenant')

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

  // ---- Finding 9 of the round of 2026-11-04: the platform widening was a bare early return. ----
  // `if (platformSessionOfClient(client)) return` turned this whole compare off for ANY object whose
  // `.session` has a string `id`, an array `grants` and a number `expiresAt`. No cast is needed, so
  // the cast scan both SCP-04 and ISO-13 name as their limit does not see it either, and
  // `08-scope.md`'s extension of 2026-09-16 states three conditions and a tenant-plane refusal that
  // none of the code implemented. The forged client below is the measurement: it is a plain object.
  const forgedPlatformClient = (connectionName: string, expiresAt = Date.now() + 60_000) =>
    ({
      connectionName,
      isTransaction: true,
      session: { id: 'sess-forged', grants: ['audit:read'], expiresAt },
    }) as unknown as ScopedTransaction

  test('a platform brand on the TENANT plane is refused, however real the session', ({
    assert,
  }) => {
    // The design's own words: it "refuses either brand for a model on the tenant plane, whose data a
    // platform principal reaches only through SCP-05's enterTenant". A platform transaction is scoped
    // to no tenant by construction, so admitting one here hands a tenant-plane model a client
    // carrying no claim at all, under a policy that reads a setting this transaction never set.
    try {
      adapter().modelConstructorClient(model('tenant'), {
        client: forgedPlatformClient(connectionFor(TENANT_A)),
      })
      assert.fail('a platform transaction must not route for a tenant-plane model')
    } catch (error) {
      const refused = error as ScopedTransactionMismatchException
      assert.equal(refused.refusal, 'platform-on-tenant-plane')
      assert.match(refused.message, /enterTenant/)
    }
  })

  test('a platform brand INSIDE an active tenant scope is refused', ({ assert }) => {
    // "A tenant scope and a platform claim in one unit of work is the combination ISO-13's honesty
    // field names, under which the engine admits every tenant's rows": the transaction carries the
    // platform claim and the surrounding scope carries the tenant setting, so both policies pass and
    // the read is unbounded. Refused rather than ordered one way or the other.
    const scope = scopeFor(TENANT_A)
    inScope(scope, () => {
      try {
        adapter().modelConstructorClient(model('backoffice'), {
          client: forgedPlatformClient(BACKOFFICE_CONNECTION),
        })
        assert.fail('a platform transaction must not route inside a tenant scope')
      } catch (error) {
        const refused = error as ScopedTransactionMismatchException
        assert.equal(refused.refusal, 'platform-inside-tenant-scope')
        assert.equal(refused.tenantId, TENANT_A)
      }
    })
  })

  test('a platform brand on the wrong connection is refused', ({ assert }) => {
    // The third of the design's three conditions, and the same string compare the tenant route ends
    // with: a platform transaction belongs on the shared plane's configured connection and nowhere
    // else, so a client that reached another connection is not the sweep it claims to be.
    try {
      adapter().modelConstructorClient(model('backoffice'), {
        client: forgedPlatformClient('somewhere_else'),
      })
      assert.fail('a platform transaction on another connection must not route')
    } catch (error) {
      const refused = error as ScopedTransactionMismatchException
      assert.equal(refused.refusal, 'connection-mismatch')
      assert.match(refused.message, /somewhere_else/)
    }
  })

  test('an EXPIRED platform session is refused rather than quietly reading nothing', ({
    assert,
  }) => {
    // Beyond the design's three and stated as defence in depth where it is written: the engine stops
    // admitting a session's reads after `expiresAt`, so this query would return no rows whatever the
    // adapter did. What the refusal buys is that "the sweep came back empty" becomes a sentence
    // naming the session and the instant, which is the difference between a fail-closed outcome an
    // operator can diagnose and one they cannot.
    try {
      adapter().modelConstructorClient(model('backoffice'), {
        client: forgedPlatformClient(BACKOFFICE_CONNECTION, Date.now() - 1_000),
      })
      assert.fail('an expired platform session must not route')
    } catch (error) {
      const refused = error as ScopedTransactionMismatchException
      assert.equal(refused.refusal, 'platform-session-expired')
      assert.match(refused.message, /sess-forged/)
    }
  })

  test('THE NULL MUTANT: a platform brand on the shared plane, outside any scope, routes', ({
    assert,
  }) => {
    // Without this case the four refusals above would be safe to write and would have broken every
    // declared sweep, which is the failure the widening was added to prevent in the first place:
    // `08-scope.md`'s extension exists because ISO-13 as first written "could not route a single
    // sweep". So the admitted shape is asserted as explicitly as the refused ones.
    const client = forgedPlatformClient(BACKOFFICE_CONNECTION)
    assert.equal(adapter().modelConstructorClient(model('backoffice'), { client }), client)
  })

  test('finding 10: the horizon is compared on the EXPLICIT-CLIENT route too', ({ assert }) => {
    // SCP-01's horizon lives in `currentId({ seal: true })`, and this branch returned above that
    // call, so every query inside a `scope.transaction` written the idiomatic way ran with no horizon
    // comparison for as long as the transaction lived. That is the whole of the bound SCP-01 exists
    // to state, and `AUDIT-2026-09-14.md`'s finding 5 is why it has to be per QUERY: a check at entry
    // leaves a four-minute job writing for four minutes after its tenant is suspended.
    //
    // The scope is built with a past `expiresAt` rather than by waiting on a clock, because a spec
    // that waits for a timer is the flake this repository has already paid for on Windows, where
    // `Date.now()` can fail to advance across a short `setTimeout`.
    const live = scopeFor(TENANT_A)
    const expired = { ...live, expiresAt: Date.now() - 1_000 } as ActiveTenantScope
    // The client is minted from the LIVE scope and is correct in every respect the compare reads:
    // right tenant, right plane, right connection. The only thing wrong is that time has passed, so
    // nothing but the horizon comparison can refuse this.
    const client = minted(TENANT_A, live, 'tenant')

    inScope(expired, () => {
      try {
        adapter().modelConstructorClient(model('tenant'), { client })
        assert.fail('an explicit client in an expired scope must not route')
      } catch (error) {
        assert.instanceOf(error, TenantScopeExpiredException)
      }
    })
  })

  test('and a client in a LIVE scope still routes, so the horizon refuses time and nothing else', ({
    assert,
  }) => {
    const scope = scopeFor(TENANT_A)
    const client = minted(TENANT_A, scope, 'tenant')
    inScope(scope, () => {
      assert.equal(adapter().modelConstructorClient(model('tenant'), { client }), client)
    })
  })

  // ---- Finding 8 of the round of 2026-11-04: the two routes the compare never reached. ----------
  // SCP-04's compare ran in `modelConstructorClient` and nowhere else, so both of Lucid's own ways of
  // attaching a transaction skipped it: `ModelQueryBuilder.useTransaction(trx)`, which replaces
  // `builder.client` AFTER the adapter has routed, and `instance.$trx`, which Lucid reads instead of
  // calling the adapter at all. A transaction minted for tenant A then read and wrote tenant A's
  // connection from inside tenant B's scope with no refusal and no `seal.tenant_context` event, which
  // is F94 of the old core reproduced verbatim.
  //
  // THESE CASES DRIVE THE REAL ROUTES AND THAT IS THE POINT. The round's own words about the spec
  // that existed: it "drives the check through `modelConstructorClient`, which is the one route a
  // real `useTransaction` never takes, so the control is reachable in the spec and not in
  // production". A witness that called `modelConstructorClient` again would reproduce exactly that
  // mistake, so the first case goes through `query()` and then swaps the builder's client the way
  // `useTransaction` does, and the second calls `queryForInstance` with a transaction attached.

  /**
   * A client that hands back a builder INHERITING from Lucid's own prototype.
   *
   * `Object.create` and not an object literal, which is the change of 2026-11-05: the checks moved
   * from a wrapper the adapter put on each builder to a patch on `ModelQueryBuilder.prototype`, so a
   * stub owning its `execQuery` would shadow the patch and these cases would assert over a builder
   * no gate had touched. That is green and about nothing, which is the failure mode this file's own
   * comments keep naming.
   */
  const clientWithBuilder = (client: ScopedTransaction) => {
    const builder = Object.create(ModelQueryBuilder.prototype) as Record<string, unknown>
    builder.client = client
    builder.model = model('tenant')
    builder.withSchema = () => builder
    builder.clone = () => {
      const copy = Object.create(ModelQueryBuilder.prototype) as Record<string, unknown>
      Object.assign(copy, { client: builder.client, model: builder.model })
      return copy
    }
    return Object.assign({}, client, { modelQuery: () => builder }) as unknown as ScopedTransaction
  }

  /**
   * Install the gate over a counting `execQuery`, and hand back the undo.
   *
   * The order matters: `installStatementGate` captures whatever is on the prototype and calls it as
   * the original, so stubbing first makes the counter the thing the gate defends and lets a case see
   * whether the statement was reached at all. The undo is not politeness, the prototype is Lucid's.
   */
  const gateOver = (ran: { count: number }) => {
    const proto = ModelQueryBuilder.prototype as unknown as Record<string, unknown>
    const real = proto.execQuery
    proto.execQuery = async function counting() {
      ran.count++
      return 'ran'
    }
    __resetStatementGateForTests()
    installStatementGate({ active: () => ({ connectionName: connectionFor }) })
    return () => {
      proto.execQuery = real
      __resetStatementGateForTests()
    }
  }

  test('useTransaction with a FOREIGN transaction is refused at the statement', async ({
    assert,
  }) => {
    const scope = scopeFor(TENANT_A)
    const own = minted(TENANT_A, scope, 'tenant')
    // Routed correctly, exactly as a host would: the client the adapter is handed belongs to this
    // scope and passes the compare at routing time.
    const ran = { count: 0 }
    const undo = gateOver(ran)
    try {
      const builder = inScope(scope, () =>
        adapter().query(model('tenant'), { client: clientWithBuilder(own) })
      ) as { client: unknown; execQuery: () => Promise<unknown> }

      // THEN SOMETHING SWAPS IT, which is the mutation the adapter's routing cannot see because it
      // already happened. THIS LINE IS NOT WHAT `useTransaction` DOES, and the comment here used to
      // say it was: finding 7 of the round of 2026-11-05 measured that Lucid's
      // `ModelQueryBuilder.useTransaction` never assigns to `this.client` at all, so this case was
      // driving the compare through a state no Lucid path produces. It is kept as the
      // `Model.query({ client })` family's case, which is real and is the route a `clone`, a
      // `paginate` count and a `preload`'s second statement all take; the `useTransaction` route has
      // its own cases below, and the dependency fact they rest on is pinned beside them.
      const foreign = minted(TENANT_B, scopeFor(TENANT_B), 'tenant')
      builder.client = foreign

      await inScope(scope, async () => {
        try {
          await builder.execQuery()
          assert.fail('a foreign transaction attached after routing must not reach the engine')
        } catch (error) {
          const refused = error as ScopedTransactionMismatchException
          assert.equal(refused.refusal, 'tenant-mismatch')
          assert.equal(refused.tenantId, TENANT_A)
        }
      })
      // AND THE STATEMENT NEVER RAN, which is the half a refusal test can leave out. The check is in
      // front of the original `execQuery`, so a refusal that arrived after the rows had been read
      // would be an audit trail and not a boundary.
      assert.equal(ran.count, 0, 'the statement must not have reached the engine')
    } finally {
      undo()
    }
  })

  test('finding 10: a statement inside an EXPIRED scope is refused on the relation route', async ({
    assert,
  }) => {
    // SCP-01 said the horizon is re-read on EVERY query and named two exceptions. It was compared in
    // one place, `modelConstructorClient`, and Lucid reaches the engine on routes that never go
    // through it: `related(..).query()` builds from `Model.$adapter.modelClient(this)`, which hands
    // back `instance.$trx` directly. So an expired scope kept serving for the transaction's whole
    // life. Every builder statement is covered here, relation builders included, by inheritance.
    //
    // The wait is on the OBSERVED clock and not on a timer, because `Date.now()` can fail to advance
    // across a short `setTimeout` on Windows and a spec that waits for the timer instead of the
    // reading goes flaky.
    //
    // AND THE HORIZON HAS TO OUTLAST THIS CASE'S OWN SETUP, which is finding 20 of the round of
    // 2026-11-06 and a flake this case shipped with. It was `horizonMs: 1`, and the builder below is
    // constructed while the scope is meant to still be live: `adapter().query(...)` reaches
    // `modelConstructorClient`, which compares the horizon, so one millisecond of scheduling between
    // the admission and that call made the SETUP throw `TenantScopeExpiredException` and the case
    // fail for the right reason at the wrong moment. Reproduced at roughly one run in six, which is
    // what made the suite's declared floor of five flicker to six, and the floor is the oracle every
    // plant in this repository is judged against. `SETUP_SAFE_HORIZON_MS` is far longer than the few
    // calls below it and the spin that follows still waits for the observed clock to pass it, so the
    // case is deterministic without being slower than the thing it measures.
    const SETUP_SAFE_HORIZON_MS = 50
    const scope = admitTenantScope({
      tenant: tenant(TENANT_A),
      entry: 'job',
      accepts: ['serve'],
      horizonMs: SETUP_SAFE_HORIZON_MS,
    })
    const ran = { count: 0 }
    const undo = gateOver(ran)
    try {
      // THE BUILDER IS BUILT WHILE THE SCOPE IS STILL LIVE, because routing now compares the horizon
      // too: `adapter().query(...)` reaches `modelConstructorClient`, so building it after expiry
      // would refuse in the setup and witness the route that already worked. The subject here is the
      // STATEMENT, issued later on a builder a host already holds, which is the shape of a job that
      // loops over rows inside one transaction.
      const builder = inScope(scope, () =>
        adapter().query(model('tenant'), {
          client: clientWithBuilder(minted(TENANT_A, scope, 'tenant')),
        })
      ) as { execQuery: () => Promise<unknown> }

      while (Date.now() <= scope.expiresAt) {
        /* spin until the clock we compare against has really passed the horizon */
      }

      await inScope(scope, async () => {
        try {
          await builder.execQuery()
          assert.fail('a statement past its horizon must not reach the engine')
        } catch (error) {
          assert.instanceOf(error, TenantScopeExpiredException)
        }
      })
      assert.equal(ran.count, 0, 'and it did not reach the engine first')
    } finally {
      undo()
    }
  })

  test('finding 9: a pivot insert on a FOREIGN branded transaction is refused', async ({
    assert,
  }) => {
    // `attach()` runs `client.insertQuery().table(pivot).multiInsert(rows)`, which is no
    // `ModelQueryBuilder` and fires no hook, so it reached the engine with only SCP-05's authority
    // check. The reason given for leaving SCP-04 out was that an insert builder carries no model and
    // the compare needs the plane; the plane is needed for two of that function's refusals and the
    // tenant-identity ones read nothing but the client and the active scope. So a transaction minted
    // for tenant A, used inside tenant B's scope, wrote pivot rows to A's connection unrefused while
    // the same instance's `save()` on the same transaction was refused.
    const ran = { count: 0 }
    const proto = InsertQueryBuilder.prototype as unknown as Record<string, unknown>
    const real = proto.exec
    proto.exec = async function counting() {
      ran.count++
      return 'ran'
    }
    __resetStatementGateForTests()
    installStatementGate({ active: () => ({ connectionName: connectionFor }) })
    try {
      const foreign = minted(TENANT_B, scopeFor(TENANT_B), 'tenant')
      const insert = Object.create(InsertQueryBuilder.prototype) as {
        client: unknown
        exec: () => Promise<unknown>
      }
      insert.client = foreign

      await inScope(scopeFor(TENANT_A), async () => {
        try {
          await insert.exec()
          assert.fail('a pivot write on another tenant transaction must not reach the engine')
        } catch (error) {
          const refused = error as ScopedTransactionMismatchException
          assert.equal(refused.refusal, 'tenant-mismatch')
        }
      })
      assert.equal(ran.count, 0, 'the insert must not have reached the engine')
    } finally {
      proto.exec = real
      __resetStatementGateForTests()
    }
  })

  test('Lucid useTransaction touches knexQuery and NOT the builder client', ({ assert }) => {
    // THE PREMISE THE REPAIR RESTS ON, PINNED IN THE DEPENDENCY RATHER THAN ASSUMED. Finding 7
    // existed because a docblock asserted the opposite of this and nothing checked: the gate read
    // `builder.client` on the stated grounds that `useTransaction` replaces it after routing, and
    // Lucid 22.4.2's method is one line that calls `this.knexQuery.transacting(t.knexClient)`. So
    // the compare took no branch and knex rebound the statement anyway.
    //
    // This reads the INSTALLED method rather than a stub of it, because a stub here would encode the
    // same belief that was wrong the first time. If a Lucid upgrade starts assigning to
    // `this.client`, this goes red and a reader re-derives whether the knex-level brand is still
    // the right reader, instead of the package silently keeping a second answer.
    const source = String(
      (ModelQueryBuilder.prototype as unknown as Record<string, unknown>).useTransaction
    )
    assert.include(source, 'knexQuery', 'useTransaction must still reach the knex query')
    assert.notInclude(
      source.replace(/knexQuery/g, ''),
      'this.client =',
      'and must still not assign the builder client, which is what makes the knex-level brand the reader'
    )
  })

  test('a transaction attached by the REAL useTransaction route is refused', async ({ assert }) => {
    // FINDING 7 ON ITS OWN ROUTE. The brand the mint leaves on the per-transaction knex client is
    // what makes this reachable: `transacting(t)` assigns `this.client = t.client`, and `t.client` is
    // the object `makeTxClient` builds per transaction, so a builder retargeted by `useTransaction`
    // carries the foreign scope on `knexQuery.client` even though `builder.client` still belongs to
    // the routing. Driven through the real mint, so the brand is applied by the real `brand`.
    const scope = scopeFor(TENANT_A)
    const ran = { count: 0 }
    const undo = gateOver(ran)
    try {
      // THE REAL MINT APPLIES THE BRAND, so this case does not re-spell the registry key and cannot
      // drift away from it: the knex client below is branded by `brand` itself, through
      // `scope.transaction`, exactly as a host's transaction is.
      const foreignKnexClient: Record<string, unknown> = { transacting: true }
      __setActiveDriverRegistryForTests({
        active: () => ({ connectionName: connectionFor }),
      } as unknown as IsolationDriverRegistry)
      __setScopedTransactionOpenerForTests(async (connectionName) => ({
        transaction: async (cb) =>
          cb({
            connectionName,
            isTransaction: true,
            knexClient: { client: foreignKnexClient },
          } as unknown as TransactionClientContract),
      }))
      await scopeFor(TENANT_B).transaction('tenant', async (trx) => trx)

      const builder = inScope(scope, () =>
        adapter().query(model('tenant'), {
          client: clientWithBuilder(minted(TENANT_A, scope, 'tenant')),
        })
      ) as { knexQuery?: unknown; execQuery: () => Promise<unknown> }
      // What `transacting(t)` leaves behind, measured in knex: the builder's knex query takes the
      // TRANSACTION's client, which is the per-transaction object the mint just branded.
      builder.knexQuery = { client: foreignKnexClient }

      await inScope(scope, async () => {
        try {
          await builder.execQuery()
          assert.fail('a transaction retargeted through useTransaction must not reach the engine')
        } catch (error) {
          const refused = error as ScopedTransactionMismatchException
          assert.equal(refused.refusal, 'tenant-mismatch')
        }
      })
      assert.equal(ran.count, 0, 'the statement must not have reached the engine')
    } finally {
      undo()
    }
  })

  test('and the statement still runs when the attached transaction is this scope own', async ({
    assert,
  }) => {
    // The null mutant. A compare at statement time is only safe if the ordinary case survives it,
    // and the ordinary case here is a builder whose client is the one that routed.
    const scope = scopeFor(TENANT_A)
    const own = minted(TENANT_A, scope, 'tenant')
    const ran = { count: 0 }
    const undo = gateOver(ran)
    try {
      const builder = inScope(scope, () =>
        adapter().query(model('tenant'), { client: clientWithBuilder(own) })
      ) as { execQuery: () => Promise<unknown> }

      await inScope(scope, async () => {
        assert.equal(await builder.execQuery(), 'ran')
      })
      assert.equal(ran.count, 1)
    } finally {
      undo()
    }
  })

  test('a NON-transaction client is not compared at the statement, or every query would refuse', async ({
    assert,
  }) => {
    // The condition that keeps the statement-time compare from refusing ordinary work: the routine
    // route resolves `db.connection(name)`, a query client with no minting scope, and comparing that
    // would answer `unbranded-client` for every query sol serves. Asserted rather than assumed,
    // because it is the one way this repair could have broken every host.
    const scope = scopeFor(TENANT_A)
    const plain = { connectionName: connectionFor(TENANT_A) } as unknown as ScopedTransaction
    const ran = { count: 0 }
    const undo = gateOver(ran)
    try {
      const builder = inScope(scope, () =>
        adapter().query(model('tenant'), {
          client: clientWithBuilder(minted(TENANT_A, scope, 'tenant')),
        })
      ) as { client: unknown; execQuery: () => Promise<unknown> }
      builder.client = plain

      await inScope(scope, async () => {
        assert.equal(await builder.execQuery(), 'ran')
      })
      assert.equal(ran.count, 1)
    } finally {
      undo()
    }
  })

  test('an instance carrying a FOREIGN $trx is refused before the write is built', ({ assert }) => {
    // The write half. Lucid builds an instance's query from `instance.$trx` when one is set and never
    // calls `modelConstructorClient`, so every `insert`, `update`, `delete` and `refresh` on a model
    // the caller had attached a transaction to went unchecked.
    //
    // ONLY THE REFUSAL DIRECTION IS DRIVEN HERE, and the reason is stated rather than left as a gap:
    // the compare runs before `super.queryForInstance`, so a refusal never reaches Lucid's own
    // adapter, while the admitted direction would, and that needs a real connection this unit run
    // has none of. The admitted direction is covered by the rest of this suite, where every ordinary
    // write still passes.
    const scope = scopeFor(TENANT_A)
    const foreign = minted(TENANT_B, scopeFor(TENANT_B), 'tenant')
    const instance = {
      constructor: model('tenant'),
      $trx: foreign,
    } as unknown as Parameters<TenantAdapter['insert']>[0]

    inScope(scope, () => {
      try {
        ;(
          adapter() as unknown as {
            queryForInstance: (i: unknown, a: string) => unknown
          }
        ).queryForInstance(instance, 'insert')
        assert.fail('an instance with a foreign $trx must not build a write')
      } catch (error) {
        const refused = error as ScopedTransactionMismatchException
        assert.equal(refused.refusal, 'tenant-mismatch')
        assert.equal(refused.tenantId, TENANT_A)
      }
    })
  })

  test('finding 10: an instance WRITE past the horizon is refused too', ({ assert }) => {
    // THE OTHER HALF OF FINDING 10, and the half that survived its first plant because this case did
    // not exist. Lucid builds an instance's query from `instance.$trx` when one is set, so this route
    // never reaches `modelConstructorClient` and never compared the horizon: `row.useTransaction(trx)`
    // then `row.save()` wrote for the whole life of the transaction with no bound. That is the
    // spelling `withTenantRls`'s own published docblock recommends, so following sol's advice put a
    // host's WRITES on the one route SCP-01 did not reach.
    //
    // The transaction here belongs to this very scope, so the tenant compare cannot be what refuses:
    // the only thing wrong with this write is that its scope has run out.
    const scope = admitTenantScope({
      tenant: tenant(TENANT_A),
      entry: 'job',
      accepts: ['serve'],
      horizonMs: 1,
    })
    const own = minted(TENANT_A, scope, 'tenant')
    const instance = {
      constructor: model('tenant'),
      $trx: own,
    } as unknown as Parameters<TenantAdapter['insert']>[0]

    while (Date.now() <= scope.expiresAt) {
      /* spin on the observed clock, which is the one the comparison reads */
    }

    inScope(scope, () => {
      try {
        ;(
          adapter() as unknown as { queryForInstance: (i: unknown, a: string) => unknown }
        ).queryForInstance(instance, 'insert')
        assert.fail('a write past its horizon must not be built')
      } catch (error) {
        assert.instanceOf(error, TenantScopeExpiredException)
      }
    })
  })

  test('ROOT 8 OF 2026-11-07: a CENTRAL-plane instance write past the horizon is exempt', ({
    assert,
  }) => {
    // THE THIRD OF THREE HORIZON SITES, which root 3 of the round of 2026-11-06 reached only two of.
    // Two lenses measured the same thing independently: the two plane-gated sites exempt the central
    // plane and this one did not, so a central-plane `row.save()` inside an aged scope was refused
    // `E_TENANT_SCOPE_EXPIRED` while the central-plane READ in the same breath ran. The adapter
    // disagreed with itself about the same plane in the same class, three methods apart, which is the
    // exact wording the previous repair used about what it was fixing.
    //
    // WHY CENTRAL IS EXEMPT, and it is not leniency: that plane belongs to no tenant,
    // `PLANE_ROW_SCOPE` has no third entry, and `TenantScopeExpiredException` tells a host to recover
    // by re-entering through `tenancy.run`, which re-classifies the tenant by READING THE CENTRAL
    // REGISTRY. Refusing that read is the control refusing the remedy it prescribes.
    const scope = admitTenantScope({
      tenant: tenant(TENANT_A),
      entry: 'job',
      accepts: ['serve'],
      horizonMs: 1,
    })
    // THE MODEL CARRIES `connection`, AND THE FIRST VERSION OF THIS CASE DID NOT, which cost a
    // measurement worth keeping. Without it the case still failed after the repair, because
    // `modelConstructorClient` falls through to `currentId({ seal: true })` when a model names no
    // connection, and `currentId` compares the horizon unconditionally. A real `CentralBaseModel`
    // declares `static connection = 'public'`, so it returns at the explicit-connection branch and
    // never reaches that site. So the fourth call site is unreachable for the central plane as sol
    // ships it, and the way to know that was to make the double honest rather than to widen the fix.
    const instance = {
      constructor: { name: 'StandInCentral', plane: 'central', connection: 'public' },
    } as unknown as Parameters<TenantAdapter['insert']>[0]

    while (Date.now() <= scope.expiresAt) {
      /* spin on the observed clock, which is the one the comparison reads */
    }

    inScope(scope, () => {
      // It must not throw the horizon refusal. Anything else that happens downstream is Lucid's
      // business and is not what this case is about, so only that one exception is excluded.
      try {
        ;(
          adapter() as unknown as { queryForInstance: (i: unknown, a: string) => unknown }
        ).queryForInstance(instance, 'insert')
      } catch (error) {
        assert.notInstanceOf(
          error,
          TenantScopeExpiredException,
          'a central-plane write needs no live scope, exactly as the central-plane read does not'
        )
      }
    })
  })

  test('finding 20: the spelling withTenantRls DOCUMENTS now passes the compare', async ({
    assert,
  }) => {
    // FINDING 20 OF THE ROUND OF 2026-11-04: SCP-04 refused the exact spelling sol's own published
    // helper tells callers to use. `withTenantRls`'s docblock says to pass `trx` to every
    // tenant-scoped query inside `fn`, naming `model.useTransaction(trx)`, and the helper opened a
    // plain `db.transaction()`, so the client carried no minting scope and the compare answered
    // `unbranded-client`.
    //
    // AND FINDING 8'S REPAIR IS WHAT MADE IT VISIBLE, which looks like a regression and is the
    // opposite: until that repair `useTransaction` escaped the compare entirely, so the documented
    // spelling worked BY ACCIDENT because the control never ran on that route. There was no spec over
    // `withTenantRls` at all, which is part of why it shipped.
    //
    // The repair makes the documented spelling CORRECT rather than relaxing the control: with a
    // tenant scope active for this tenant the helper mints through `scope.transaction('tenant', fn)`,
    // the same shape `withBackofficeRls` beside it already has.
    const scope = scopeFor(TENANT_A, 'request')
    __setActiveDriverRegistryForTests({
      active: () => ({ connectionName: connectionFor }),
    } as unknown as IsolationDriverRegistry)
    // `rawClient` plus the one method the row-scope setter calls, which it needs and does not have.
    const settable = (connectionName: string) =>
      ({ connectionName, isTransaction: true, rawQuery: async () => ({ rows: [] }) }) as never
    __setScopedTransactionOpenerForTests(async (connectionName) => ({
      transaction: async (cb) => cb(settable(connectionName)),
    }))

    const handed = await inScope(scope, async () =>
      withTenantRls(TENANT_A, (trx) => trx as unknown as ScopedTransaction)
    )

    // IT CARRIES THE BRAND, which is the whole of the repair: the compare reads the scope off the
    // client, so a branded client is one `useTransaction` can hand to a query.
    const carried = scopeOfClient(handed)
    assert.isDefined(carried, 'the client handed to fn must carry its minting scope')
    assert.equal(carried!.tenantId, TENANT_A)
    assert.equal(carried!.plane, 'tenant')

    // And the compare accepts it, asked the way the adapter asks it.
    inScope(scope, () => {
      assert.doesNotThrow(
        () => adapter().modelConstructorClient(model('tenant'), { client: handed }),
        'the client sol own helper hands out must route'
      )
    })
  })

  test('finding 17: the other-tenant guard is witnessed with NO transactor, so the tenant compare is what decides', async ({
    assert,
  }) => {
    // THE CASE BELOW DOES NOT WITNESS ITS OWN GUARD, which finding 17 of the round of 2026-11-05
    // measured by planting. It supplies a `transactor`, and the branch condition is
    // `options.transactor === undefined && <same tenant>`, so the first half is already false and
    // the tenant compare could be deleted with that case still green. What it then permits is worse
    // than a leak: `withScopedTenantRls` sets the GUC from the SCOPE's tenant, so a caller asking
    // for tenant A's rows inside tenant B's scope would be handed B's rows as a successful answer.
    //
    // So this case passes no transactor at all. The oracle is the mint: if the tenant compare holds,
    // the scope's opener is never reached and the helper falls through to its carried path, which has
    // no database here and rejects. If the compare is removed, the opener IS reached.
    let openerCalls = 0
    __setActiveDriverRegistryForTests({
      active: () => ({ connectionName: connectionFor }),
    } as unknown as IsolationDriverRegistry)
    __setScopedTransactionOpenerForTests(async (connectionName) => {
      openerCalls++
      return { transaction: async (cb) => cb(rawClient(connectionName)) }
    })

    await inScope(scopeFor(TENANT_B, 'request'), async () => {
      try {
        await withTenantRls(TENANT_A, (trx) => trx as unknown as ScopedTransaction)
      } catch {
        // The carried path has no db in this process, which is the point: it was not minted here.
      }
    })

    assert.equal(openerCalls, 0, "another tenant's read must not mint from this scope")
  })

  test('finding 14: a named connection inside a same-tenant scope is refused, not silently dropped', async ({
    assert,
  }) => {
    // `options.connectionName` is published and documented, and the scoped route has nowhere to put
    // it: `scope.transaction` asks the driver which connection the tenant is on. So it was dropped,
    // and a host naming a read replica got the plane's connection with no warning and no event. The
    // two requests disagree, so sol says so instead of picking one.
    let openerCalls = 0
    __setActiveDriverRegistryForTests({
      active: () => ({ connectionName: connectionFor }),
    } as unknown as IsolationDriverRegistry)
    __setScopedTransactionOpenerForTests(async (connectionName) => {
      openerCalls++
      return { transaction: async (cb) => cb(rawClient(connectionName)) }
    })

    let message = ''
    await inScope(scopeFor(TENANT_A, 'request'), async () => {
      try {
        await withTenantRls(TENANT_A, (trx) => trx as unknown as ScopedTransaction, {
          connectionName: 'reporting_replica',
        })
        assert.fail('a named connection the scoped route cannot honour must be refused')
      } catch (error) {
        message = (error as Error).message
      }
    })

    assert.include(message, 'reporting_replica', 'the refusal names the connection asked for')
    assert.include(message, 'scope.transaction', 'and why it cannot be honoured')
    assert.equal(openerCalls, 0, 'and nothing was opened on the wrong connection first')
  })

  test('finding 18: no scope plus no tenant id is a typed refusal and not a TypeError', async ({
    assert,
  }) => {
    // The condition was `active?.tenantId === tenantId`, which folds "no scope" and "no tenant id"
    // into one comparison: with neither present both sides are `undefined`, the branch was entered
    // with `active` undefined, and `withScopedTenantRls` dereferenced it. A host reading its tenant
    // from untyped input in a worker with no scope open got
    // `TypeError: Cannot read properties of undefined (reading 'transaction')` out of an unpublished
    // module, where before the branch existed it got sol's own refusal naming the bad id.
    // NO TRANSACTOR IS SUPPLIED, and that is the whole point of the case. The branch condition is
    // `options.transactor === undefined && <same tenant>`, so handing it a transactor makes the
    // first half false and the second half unreachable, and the case would pass with the repair
    // removed. The first version of this case did exactly that, which is the same defect finding 17
    // reports about the case below, committed by the commit repairing it.
    let message = ''
    try {
      await withTenantRls(
        undefined as unknown as string,
        (trx) => trx as unknown as ScopedTransaction
      )
    } catch (error) {
      message = (error as Error).message
    }

    // The oracle is the SPELLING of the failure and not its presence: with no database in this
    // process the carried path fails either way, and what the defect produced was specifically
    // `withScopedTenantRls` dereferencing an absent scope, which reads 'transaction' off undefined.
    assert.notInclude(
      message,
      "reading 'transaction'",
      'the absence of a scope must not be dereferenced as if it were one'
    )
  })

  test('and withTenantRls for ANOTHER tenant is not minted from the active scope', async ({
    assert,
  }) => {
    // The half that keeps the repair from becoming a door. Minting tenant A's transaction out of
    // tenant B's scope is exactly the confusion the compare exists to catch, so the helper falls
    // through to its carried path instead, and the unbranded client it then opens is refused at the
    // first statement rather than being quietly blessed by the scope that happened to be active.
    const scope = scopeFor(TENANT_A, 'request')
    let openedByHelper = false
    const handed = await inScope(scope, async () =>
      withTenantRls(TENANT_B, (trx) => trx as unknown as ScopedTransaction, {
        transactor: {
          transaction: async (cb: (trx: unknown) => unknown) => {
            openedByHelper = true
            return cb({
              connectionName: connectionFor(TENANT_B),
              isTransaction: true,
              rawQuery: async () => ({ rows: [] }),
            })
          },
        } as never,
      })
    )

    assert.isTrue(openedByHelper, 'the carried path opened it, not the active scope')
    assert.isUndefined(
      scopeOfClient(handed),
      "a client for another tenant must not carry this scope's brand"
    )
  })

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
      ...minted(TENANT_A, scope, 'tenant'),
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

  test('a shared-plane client routes on the CONFIGURED backoffice connection', ({ assert }) => {
    // THE COMPARE WAS WRONG FOR THIS PLANE UNTIL ISO-02 AND NOTHING COULD REACH IT. `expected` was
    // `driver().connectionName(scope.tenantId)` for both planes, so a correctly minted backoffice
    // client was refused with `connection-mismatch` and the only client that could pass was one on
    // the tenant's own connection, where a shared relation is not. The branch was unreachable
    // because the shared plane's entry is `forTenant`, which lands in this change, which is exactly
    // the shape `00-foundation.md` calls a guard nobody has watched fail: a control with a spec and
    // nothing in production entering the state it reads.
    const scope = scopeFor(TENANT_A)
    const client = minted(TENANT_A, scope, 'backoffice')
    inScope(scope, () => {
      assert.equal(adapter().modelConstructorClient(model('backoffice'), { client }), client)
    })
  })

  test('a shared-plane client is refused on a tenant-plane model, which no other compare sees', ({
    assert,
  }) => {
    // `plane-mismatch`, and it is a third confusion rather than a shade of the two above. Both of a
    // tenant's planes carry the same tenant id and the same horizon, so the brand compare passes;
    // the connection compare then asks the question for the MODEL's plane, so the tenant-plane
    // expectation and the backoffice client disagree and it would refuse with `connection-mismatch`,
    // naming the connection when the fact worth naming is that the caller crossed planes inside one
    // tenant. The order below is what makes the event say which.
    const scope = scopeFor(TENANT_A)
    const shared = minted(TENANT_A, scope, 'backoffice')
    inScope(scope, () => {
      try {
        adapter().modelConstructorClient(model('tenant'), { client: shared })
        assert.fail('a backoffice client must not route a tenant-plane query')
      } catch (error) {
        const refused = error as ScopedTransactionMismatchException
        assert.equal(refused.refusal, 'plane-mismatch')
        assert.equal(refused.plane, 'tenant')
        assert.match(refused.message, /minted against the backoffice plane/)
      }
    })

    // And the other direction, which is the one that reaches the wrong SCHEMA rather than the wrong
    // predicate: a tenant-plane client handed to a shared-plane model.
    const own = minted(TENANT_A, scope, 'tenant')
    inScope(scope, () => {
      try {
        adapter().modelConstructorClient(model('backoffice'), { client: own })
        assert.fail('a tenant-plane client must not route a backoffice query')
      } catch (error) {
        assert.equal((error as ScopedTransactionMismatchException).refusal, 'plane-mismatch')
      }
    })
  })

  test('an explicit client with no scope at all is refused on the tenant plane', ({ assert }) => {
    const client = minted(TENANT_A, scopeFor(TENANT_A), 'tenant')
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
        adapter().modelConstructorClient(model('backoffice'), {
          client: minted(TENANT_A, scopeA, 'backoffice'),
        })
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
      adapter().modelConstructorClient(model('tenant'), {
        client: minted(TENANT_A, scope, 'tenant'),
      })
    })
    assert.equal(contextSeals() - before, 0, 'the seal must not fire on a client that belongs here')
  })

  test('scopeOfClient reads the four facts and refuses anything short of them', ({ assert }) => {
    const scope = scopeFor(TENANT_A)
    assert.equal(scopeOfClient(minted(TENANT_A, scope, 'tenant'))?.tenantId, TENANT_A)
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
    // The plane joined the projection with ISO-02 and is read rather than defaulted, so a brand
    // that carries none is not a brand. Answering `'tenant'` for it would have been this reader
    // deciding which connection the adapter should have expected.
    assert.isUndefined(scopeOfClient({ scope: { tenantId: TENANT_A, expiresAt: 1, entry: 'job' } }))
    assert.isUndefined(
      scopeOfClient({
        scope: { tenantId: TENANT_A, expiresAt: 1, entry: 'job', plane: 'central' },
      })
    )
    assert.equal(
      scopeOfClient({
        scope: { tenantId: TENANT_A, expiresAt: 1, entry: 'job', plane: 'backoffice' },
      })?.plane,
      'backoffice'
    )
  })

  test('the compare is reachable on its own and says the same thing', ({ assert }) => {
    // The function is exported because the adapter is `unpublished/` and a spec needs it; this test
    // is what stops that export being an untested convenience. Every other test here goes through
    // the adapter, which is what witnesses the call site.
    const scope = scopeFor(TENANT_A)
    inScope(scope, () => {
      assert.doesNotThrow(() =>
        assertClientBelongsToScope(minted(TENANT_A, scope, 'tenant'), 'tenant', driver)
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
      scope: { tenantId: TENANT_A, expiresAt: scope.expiresAt, entry: 'job', plane: 'tenant' },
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
function minted(
  tenantId: string,
  scope: ActiveTenantScope,
  plane: 'tenant' | 'backoffice'
): ScopedTransaction {
  return {
    // The connection is a function of the PLANE since ISO-02, because that is what the real mint
    // does: the shared plane is one connection for every tenant and the tenant plane is the
    // driver's answer per tenant. A stand-in that put every client on the tenant's connection would
    // have made the backoffice half of the compare untestable, which is how the wrong expectation
    // survived in the adapter until a call site needed it.
    connectionName: plane === 'backoffice' ? BACKOFFICE_CONNECTION : connectionFor(tenantId),
    isTransaction: true,
    scope: Object.freeze({ tenantId, expiresAt: scope.expiresAt, entry: scope.entry, plane }),
  } as unknown as ScopedTransaction
}
