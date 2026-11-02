import { test } from '@japa/runner'
import { HttpContext } from '@adonisjs/core/http'
import { ModelQueryBuilder } from '@adonisjs/lucid/orm'
import TenantAdapter from '../../../../src/isolation/unpublished/tenant_adapter.js'
import TenantContextResolver from '../../../../src/identity/tenant_context_resolver.js'
import IsolationConfigException from '../../../../src/exceptions/unpublished/isolation_config_exception.js'
import PlatformEntryRefusedException from '../../../../src/exceptions/platform_entry_refused_exception.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import {
  __resetPlatformSessionLedger,
  __setPlatformSessionLedgerForTests,
  runAsPlatform,
} from '../../../../src/scope/platform_session.js'
import {
  __resetPlatformAuditWriter,
  __setPlatformAuditWriterForTests,
} from '../../../../src/audit/unpublished/platform_audit_writer.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import { __setActiveDriverRegistryForTests } from '../../../../src/isolation/unpublished/active_driver_seam.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import BootstrapperRegistry from '../../../../src/scope/bootstrapper_registry.js'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import type { Database } from '@adonisjs/lucid/database'
import type { LucidModel, LucidRow } from '@adonisjs/lucid/types/model'
import type IsolationDriverRegistry from '../../../../src/isolation/registry.js'
import type TenantResolverRegistry from '../../../../src/identity/registry.js'
import type { PlatformSessionLedger } from '../../../../src/scope/platform_session.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { ActiveTenantScope } from '../../../../src/types/scope.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'

/**
 * SCP-05's two readers of the scope's actor: the adapter's per-statement check, and the half of the
 * context seal that refuses a tenant scope opened by a request which resolved no tenant.
 *
 * WHY THESE TWO SIT IN ONE FILE. They are the same claim read from two ends. The seal decides WHETHER
 * a platform principal may be inside a tenant's data at all on the request path; the adapter decides
 * whether the authority is STILL good at each statement. Together they are what makes
 * `ActiveTenantScope.actor` load bearing rather than a field somebody wrote down, which is the rule
 * `types/scope.ts` states for that member and the reason it did not land a commit earlier.
 *
 * THE MUTANT THIS FILE IS WRITTEN AROUND IS MEASURED AND NOT IMAGINED. `08-scope.md`'s altitude field
 * records it in the old tree: `packages/admin` resolves its actor per route for mutations, records
 * nothing for the twelve handlers that return a tenant's data or state, and writes `actorId: null`
 * for a mutation when no resolver is wired (**Observed**,
 * `_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 1 and 2). Both halves below are that
 * state becoming impossible to reach rather than merely discouraged.
 *
 * WHAT IT DOES NOT WITNESS, in the shape `scoped_transaction.spec.ts` carries.
 *
 *   - THE DEFINER FUNCTION. `sol_platform_session_is_open` is a stand-in behind the ledger seam here,
 *     so what these cases hold is that the adapter ASKS once per statement and refuses on a negative
 *     or an error. That the SQL function answers correctly, that the runtime role may call it and
 *     that it reads the closure row, is `platform_session_engine.spec.ts` in the fault-injection
 *     tier, which section 4 places in wave 4.
 *   - `paginate`'s COUNT QUERY, for which there is a canary rather than a case. The gate wraps
 *     `clone` because `paginate` builds its count query with `this.clone()` and `clone` constructs a
 *     builder directly rather than through the client, so an unwrapped clone would run one unchecked
 *     statement per paginate. What is asserted below is that a CLONE is gated; that Lucid's
 *     `paginate` still reaches `clone` and `execQuery` is the shape canary, which is the honest
 *     division: a real `paginate` needs a database.
 *   - A RAW `db.connection(name)` OR `db.rawQuery`, which present no scope and no builder to
 *     anybody. `08-scope.md` section 6 carries that as the honest size of SCP-01's own per-query
 *     check and `06-isolation.md` section 7's decision 9 owns closing it.
 */

const TENANT_A = '11111111-1111-4111-8111-111111111111'
const TENANT_B = '22222222-2222-4222-8222-222222222222'

function tenantModel(id = TENANT_A): TenantModelContract {
  return {
    id,
    name: 'Tenant One',
    status: 'active',
    isDeleted: false,
  } as unknown as TenantModelContract
}

const connectionFor = (tenantId: string) => `tenant_${tenantId}`

/**
 * A stand-in model query builder with the two methods the gate wraps and nothing else.
 *
 * `statements` counts what actually reached the database, so a case can tell "refused before the
 * statement" from "ran and then complained", which is the whole difference between a check and a log
 * line.
 */
function builderStub(statements: { count: number }) {
  const builder = {
    async execQuery() {
      statements.count++
      return []
    },
    clone() {
      return builderStub(statements)
    },
    withSchema() {
      return builder
    },
  }
  return builder
}

/** What `adapter.query` returns, as this file drives it. */
type GatedBuilder = { execQuery: () => Promise<unknown>; clone: () => GatedBuilder }

/**
 * The adapter over a stand-in `Database` whose connections hand back {@link builderStub}.
 *
 * The registry carries `connect` as well as `connectionName` because `enterTenant` connects the
 * tenant on the way in, which `scoped_transaction.spec.ts` learned the hard way for the compare: the
 * thunk saves one plane and every successful route resolves the driver.
 */
function harness() {
  const statements = { count: 0 }
  const db = {
    connection: (name: string) => ({
      connectionName: name,
      modelQuery: () => builderStub(statements),
    }),
  } as unknown as Database
  const drivers = {
    active: () => ({ connectionName: connectionFor, connect: async () => {} }),
  } as unknown as IsolationDriverRegistry

  __setActiveDriverRegistryForTests(drivers)
  return { adapter: new TenantAdapter(db, drivers), statements }
}

/**
 * A tenant-plane model constructor, as the adapter reads one.
 *
 * IT USED TO BE `({}) as unknown as LucidModel` AND THAT STOPPED WORKING WITH ISO-01, which is worth
 * one paragraph because of HOW it stopped. `query()` routes through ISO-01's total `planeOf`, which
 * refuses a model declaring no plane rather than answering `'tenant'`, so every test in this file
 * that reaches the adapter began throwing `PlaneUndeclaredError` the day that invariant landed. All
 * six went unnoticed for a commit, because japa's error printer crashes on this tree after four or
 * five error blocks and the suite's failure count was being read by counting the blocks that
 * survived. The runner now prints its own tally, which `summariseUnitRun` carries; this is one of the
 * twelve failures that tally made visible.
 *
 * The plane is a VALUE, as ISO-01 requires of every model, so this stand-in is also the shape a host
 * writes rather than the shape the compiler tolerates.
 */
const model = () => ({ plane: 'tenant' }) as unknown as LucidModel

/** The ledger, with the out-of-process revoke `sol:platform:revoke` performs. */
function ledgerStub() {
  const asked: string[] = []
  const revoked = new Set<string>()
  const ledger: PlatformSessionLedger = {
    async open(args) {
      return { granted: args.requested, expiresAt: Date.now() + args.horizonMs }
    },
    async close() {},
    async isOpen(args) {
      asked.push(args.id)
      return !revoked.has(args.id)
    },
  }
  return { ledger, asked, revoke: (id: string) => revoked.add(id) }
}

function booted(): void {
  setConfig(
    {
      centralConnectionName: 'central',
      backofficeConnectionName: 'backoffice',
      backofficeSchemaName: 'backoffice',
    } as MultitenancyConfig,
    { inProduction: false }
  )
}

function contextSeals(): number {
  const row = snapshotIsthmusCounters().rejected.find((r) => r.id === 'seal.tenant_context')
  return row?.value ?? 0
}

/** Run `fn` with `scope` bound, the way `tenancy.run` binds it. */
function inScope<T>(scope: ActiveTenantScope, fn: () => T): T {
  const logCtx = new TenantLogContext()
  __configureTenancyForTests({ logCtx, registry: new BootstrapperRegistry() })
  return logCtx.run(scope, fn)
}

/** Open a session, enter `tenantId`, and run `fn` inside the entered scope. */
async function entered<T>(
  ledger: PlatformSessionLedger,
  tenantId: string,
  fn: (session: { id: string }) => Promise<T>
): Promise<T> {
  __setPlatformSessionLedgerForTests(ledger)
  return runAsPlatform(
    { system: { entry: 'command', name: 'tenant-exec' } },
    { grants: ['tenant:enter'], reason: 'node ace tenant:exec db:seed' },
    (session) =>
      session.enterTenant(tenantModel(tenantId), { accepts: ['serve'] }, () => fn(session))
  )
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a rejection and the promise resolved')
}

test.group('SCP-05 a platform actor is checked per statement', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    __resetConfigForTests()
    booted()
    __configureTenancyForTests({
      logCtx: new TenantLogContext(),
      registry: new BootstrapperRegistry(),
    })
    __setPlatformAuditWriterForTests(async () => {})
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __configureTenancyForTests({})
      __resetPlatformSessionLedger()
      __resetPlatformAuditWriter()
      __resetConfigForTests()
      __setActiveDriverRegistryForTests(undefined as unknown as IsolationDriverRegistry)
    }
  })

  test('ordinary tenant work asks the ledger NOTHING, which is what the actor union buys', async ({
    assert,
  }) => {
    // SCP-05's sixth honest limit prices the check at one round trip per statement in an OPERATOR's
    // tenant scope. This is the other side of that sentence, and it is why `actor` is a two-member
    // union read on the first line rather than an optional session every statement has to probe.
    const { adapter, statements } = harness()
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)

    const scope = admitTenantScope({ tenant: tenantModel(), entry: 'job', accepts: ['serve'] })
    const builder = inScope(scope, () => adapter.query(model()) as GatedBuilder)
    await inScope(scope, () => builder.execQuery())

    assert.equal(statements.count, 1, 'the statement runs')
    assert.deepEqual(stub.asked, [], 'and nothing was asked of the ledger')
  })

  test('a statement in an entered tenant scope asks the ledger FIRST', async ({ assert }) => {
    const { adapter, statements } = harness()
    const stub = ledgerStub()

    const sessionId = await entered(stub.ledger, TENANT_A, async (session) => {
      const builder = adapter.query(model()) as GatedBuilder
      await builder.execQuery()
      return session.id
    })

    assert.equal(statements.count, 1)
    assert.deepEqual(stub.asked, [sessionId], 'exactly one ask, naming this session')
  })

  test('each statement asks AGAIN, because revocation is per statement and not per scope', async ({
    assert,
  }) => {
    const { adapter, statements } = harness()
    const stub = ledgerStub()

    await entered(stub.ledger, TENANT_A, async () => {
      const builder = adapter.query(model()) as GatedBuilder
      await builder.execQuery()
      await builder.execQuery()
      await builder.execQuery()
    })

    assert.equal(statements.count, 3)
    assert.equal(stub.asked.length, 3)
  })

  test('a revoke from another process stops the NEXT statement and not the next tenant', async ({
    assert,
  }) => {
    // The case section 7's decision 9 exists for, and the one no in-process flag can see: the owner
    // writes the closure row from the provisioning connection and nothing tells this process.
    const { adapter, statements } = harness()
    const stub = ledgerStub()

    const error = await rejection(
      entered(stub.ledger, TENANT_A, async (session) => {
        const builder = adapter.query(model()) as GatedBuilder
        await builder.execQuery()
        stub.revoke(session.id)
        await builder.execQuery()
      })
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(
      statements.count,
      1,
      'the refused statement must not reach the database at all, which is the difference between a check and an audit'
    )
  })

  test('the refusal emits on the SEAL plane, which is SCP-05 fail posture in its own words', async ({
    assert,
  }) => {
    const { adapter } = harness()
    const stub = ledgerStub()
    const before = contextSeals()

    await rejection(
      entered(stub.ledger, TENANT_A, async (session) => {
        stub.revoke(session.id)
        await (adapter.query(model()) as GatedBuilder).execQuery()
      })
    )

    assert.isAbove(contextSeals(), before)
  })

  test('a CLONE of the builder is gated too, which is the paginate count query', async ({
    assert,
  }) => {
    // The measured hole, found by reading Lucid's funnel rather than by a failing test: `paginate`
    // builds its count query with `this.clone()`, and `clone` constructs a `ModelQueryBuilder`
    // directly rather than going back through the client, so an unwrapped clone would run one
    // statement per paginate with no check at all.
    const { adapter, statements } = harness()
    const stub = ledgerStub()

    const error = await rejection(
      entered(stub.ledger, TENANT_A, async (session) => {
        const builder = adapter.query(model()) as GatedBuilder
        stub.revoke(session.id)
        await builder.clone().execQuery()
      })
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(statements.count, 0)
  })

  test('the four write paths are gated as well, through the adapter own async methods', async ({
    assert,
  }) => {
    // `insert`, `update`, `delete` and `refresh` bypass `query()` entirely and await their statement
    // inside a method of the adapter, so the gate there is an ordinary `await` and needs no builder
    // surgery. One of the four is driven here; all four are the same three lines.
    const { adapter } = harness()
    const stub = ledgerStub()
    let inserted = false

    const instance = {
      constructor: model(),
      $trx: { connectionName: connectionFor(TENANT_A) },
      $getQueryFor: () => ({
        insert: () => ({
          async reporterData() {
            inserted = true
            return []
          },
        }),
      }),
    } as unknown as LucidRow

    const error = await rejection(
      entered(stub.ledger, TENANT_A, async (session) => {
        stub.revoke(session.id)
        await adapter.insert(instance, {})
      })
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.isFalse(inserted, 'the insert must not reach the database')
  })

  test('a builder with no execQuery/clone pair is REFUSED and not passed through', async ({
    assert,
  }) => {
    // The price of reaching into a third party's object, paid in the fail-closed direction. A Lucid
    // upgrade that renamed either method would otherwise disable this check silently with every gate
    // green, which is the inert-guard shape `00-foundation.md` names.
    const drivers = {
      active: () => ({ connectionName: connectionFor, connect: async () => {} }),
    } as unknown as IsolationDriverRegistry
    const db = {
      connection: (name: string) => ({ connectionName: name, modelQuery: () => ({}) }),
    } as unknown as Database
    __setActiveDriverRegistryForTests(drivers)
    const adapter = new TenantAdapter(db, drivers)

    const scope = admitTenantScope({ tenant: tenantModel(), entry: 'job', accepts: ['serve'] })
    assert.throws(
      () => inScope(scope, () => adapter.query(model())),
      /no execQuery\/clone pair/,
      'a shape the gate does not recognise must stop the query, not route it unchecked'
    )
    assert.instanceOf(
      (() => {
        try {
          inScope(scope, () => adapter.query(model()))
        } catch (error) {
          return error
        }
        return undefined
      })(),
      IsolationConfigException
    )
  })

  test('the installed Lucid still has the funnel this gate is attached to', async ({ assert }) => {
    // The canary for a Lucid upgrade, so the skew is caught at CI time and not at an operator's
    // first entry. `execQuery` is the single asynchronous funnel every ORM read reaches, read off
    // Lucid 22.4.2: `exec`, `then`, `catch`, `finally`, `first` and `paginate` all arrive there, and
    // `paginate` additionally clones.
    const proto = ModelQueryBuilder.prototype as unknown as Record<string, unknown>
    for (const method of ['execQuery', 'clone', 'exec', 'paginate', 'first']) {
      assert.isFunction(proto[method], `Lucid's ModelQueryBuilder.${method} is the gate's premise`)
    }
  })
})

test.group('SCP-05 a request that resolved no tenant needs a platform actor', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    __resetConfigForTests()
    booted()
    __setPlatformAuditWriterForTests(async () => {})
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __configureTenancyForTests({})
      __resetPlatformSessionLedger()
      __resetPlatformAuditWriter()
      __resetConfigForTests()
    }
  })

  /**
   * Run `fn` as though an HTTP request were in flight.
   *
   * WHAT IT PATCHES AND WHY THAT IS THE NARROW CHOICE. The seal reads the framework's
   * `HttpContext.get()`, which is SCP-05's fifth honest limit in its own words: the request-path rule
   * holds wherever that seal holds and nowhere else. Binding a real context would mean reaching the
   * framework's own async storage, which `@adonisjs/http-server` does not export from its package
   * root, so a spec that wanted one would deep-import an unexported module path and break on a patch
   * release. Replacing the one static the resolver calls, and restoring it, touches less.
   *
   * WHAT THE REQUEST RESOLVES IS NOT PATCHED AT ALL. It comes through the resolver registry this
   * class already takes as a constructor argument, which is the seam the frozen context seal was
   * built around: a registry answering `{ type: 'id' }` is a request that resolved that tenant, and
   * one answering `undefined` is the admin's and every central-domain request.
   */
  function inRequest<T>(fn: () => T): T {
    const statics = HttpContext as unknown as { get: () => HttpContext | null }
    const original = statics.get
    statics.get = () => ({ request: {} }) as unknown as HttpContext
    try {
      return fn()
    } finally {
      statics.get = original
    }
  }

  /** A resolver whose synchronous chain answers `resolves`, or answers with no tenant at all. */
  function resolverFor(resolves: string | undefined): TenantContextResolver {
    return new TenantContextResolver({
      resolveSync: () => (resolves === undefined ? undefined : { type: 'id', tenantId: resolves }),
    } as unknown as TenantResolverRegistry)
  }

  test('a tenant scope with the TENANT actor is refused when the request resolved none', async ({
    assert,
  }) => {
    // Section 7's decision 8, and the branch that did not exist before SCP-05: this request used to
    // route under the scope's tenant with nothing compared, so an operator's console code on the
    // central domain produced a scope indistinguishable from the tenant's own work.
    const before = contextSeals()
    const scope = admitTenantScope({ tenant: tenantModel(), entry: 'job', accepts: ['serve'] })
    const resolver = resolverFor(undefined)

    const error = inRequest(() =>
      inScope(scope, () => {
        try {
          resolver.currentId({ seal: true })
        } catch (thrown) {
          return thrown
        }
        return undefined
      })
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(
      error instanceof PlatformEntryRefusedException ? error.refusal : undefined,
      'no-platform-actor'
    )
    assert.isAbove(contextSeals(), before, 'and it emits on the same seal')
  })

  test('the same scope with a PLATFORM actor routes, which is the null mutant', async ({
    assert,
  }) => {
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    __configureTenancyForTests({
      logCtx: new TenantLogContext(),
      registry: new BootstrapperRegistry(),
    })
    __setActiveDriverRegistryForTests({
      active: () => ({ connectionName: connectionFor, connect: async () => {} }),
    } as unknown as IsolationDriverRegistry)
    const resolver = resolverFor(undefined)

    const routed = await runAsPlatform(
      { system: { entry: 'command', name: 'tenant-exec' } },
      { grants: ['tenant:enter'], reason: 'exec' },
      (session) =>
        session.enterTenant(tenantModel(), { accepts: ['serve'] }, () =>
          inRequest(() => resolver.currentId({ seal: true }))
        )
    )

    assert.equal(routed, TENANT_A)
  })

  test('a request that DID resolve a tenant keeps today seal, unchanged in both directions', ({
    assert,
  }) => {
    // The other half of decision 8, and the half that does not move: a request that resolved tenant
    // X refuses a scope for any other tenant whatever its actor, so a platform session does not
    // widen what a tenant's own domain can reach. The agreeing case is the null mutant.
    const scopeA = admitTenantScope({
      tenant: tenantModel(TENANT_A),
      entry: 'job',
      accepts: ['serve'],
    })

    assert.equal(
      inRequest(() => inScope(scopeA, () => resolverFor(TENANT_A).currentId({ seal: true }))),
      TENANT_A,
      'agreeing answers route, with no platform actor needed'
    )

    assert.throws(() =>
      inRequest(() => inScope(scopeA, () => resolverFor(TENANT_B).currentId({ seal: true })))
    )
  })

  test('a job or a command is untouched, because the seal is inert with no HttpContext', ({
    assert,
  }) => {
    // SCP-05's fifth honest limit: the request-path rule is the HTTP path's. A background door with
    // the tenant actor is exactly what it should be, and refusing it here would refuse every job in
    // every host.
    const resolver = new TenantContextResolver()
    const scope = admitTenantScope({ tenant: tenantModel(), entry: 'job', accepts: ['serve'] })
    assert.equal(
      inScope(scope, () => resolver.currentId({ seal: true })),
      TENANT_A
    )
  })
})
