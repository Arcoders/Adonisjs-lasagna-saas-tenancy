import { test } from '@japa/runner'
import type { Database } from '@adonisjs/lucid/database'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import TenantAdapter from '../../../../src/isolation/unpublished/tenant_adapter.js'
import ScopedTransactionMismatchException from '../../../../src/exceptions/scoped_transaction_mismatch_exception.js'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import { withBackofficeRls } from '../../../../src/isolation/row_scope.js'
import {
  __resetScopedTransactionOpener,
  __setScopedTransactionOpenerForTests,
} from '../../../../src/scope/scoped_transaction.js'
import {
  __resetActiveDriverCache,
  __setActiveDriverRegistryForTests,
} from '../../../../src/isolation/unpublished/active_driver_seam.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
} from '../../../../src/isthmus/audit.js'
import { RowScopeBoundMismatchError } from '../../../../src/models/tenant_column.js'
import type IsolationDriverRegistry from '../../../../src/isolation/registry.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import type { ActiveTenantScope } from '../../../../src/types/scope.js'
import {
  FixtureInvoice,
  FixtureLedgerEntry,
  FixtureShadowedColumn,
} from '../../../fixtures/models/declared_models.js'

/**
 * ISO-02's entry: a per-tenant shared-plane relation is reached through `forTenant(scope, bound)` and
 * through nothing else, and the builder it hands back is already filtered.
 *
 * WHAT THIS FILE WITNESSES AND WHAT IT DOES NOT. The narrowing of the twenty-two statics is a
 * TYPE-level claim, so its witnesses are directives, in
 * `@architecture/contracts/for_tenant_types.spec.ts`, and its emit twin is
 * `scripts/check-emitted-statics.mjs`. What is left is the half a type cannot carry, which is what
 * runs here: the predicate the builder is given, the client it is given, the two refusals no type can
 * reach, and the fact that the whole thing routes through the adapter rather than around it.
 *
 * EVERY TEST GOES THROUGH THE REAL ADAPTER AND THE REAL MINT, which is deliberate and is the shape
 * `00-foundation.md` asks for. A spec that called `buildForTenantQuery` directly would pass with
 * `forTenant` deleted from both authoring forms, and one that stubbed the mint would pass with the
 * setter replaced by a no-op. So the opener seam is the only thing stood in for, because opening a
 * real transaction needs a database, and everything between the scope and the predicate is the code
 * that ships.
 *
 * THE ONE THING STILL UNWITNESSED IS THE ENGINE, and it is stated rather than asserted away: the
 * setting this path sets exists so a PostgreSQL policy can read it, and nothing here applies a policy.
 * `withBackofficeRls` could be `async () => {}` and every test below would still pass, which is
 * ISO-09's own words about its setter. `row_scope_bound.spec.ts` closes the half that can be closed
 * without a server, by asserting the statement was issued; the other half is the fault-injection spec
 * this wave lands with ISO-13.
 */

const TENANT_A = '11111111-1111-4111-8111-111111111111'
const TENANT_B = '22222222-2222-4222-8222-222222222222'
const BACKOFFICE_CONNECTION = 'shared_backoffice'
const BACKOFFICE_SCHEMA = 'shared'

function tenant(id: string): TenantModelContract {
  return { id, status: 'active', isDeleted: false } as unknown as TenantModelContract
}

function scopeFor(id: string): ActiveTenantScope {
  return admitTenantScope({ tenant: tenant(id), entry: 'job', accepts: ['serve'] })
}

/**
 * What a query built through this path records about itself.
 *
 * The builder is a stand-in and not Lucid's, which costs this file nothing it needs: what ISO-02
 * promises is a `where` on the tenant column with the scope's tenant, and what SCP-04 promises is
 * that the client is the minted one. Both are arguments, and arguments are what this records.
 */
type Recorded = {
  schemas: string[]
  wheres: [string, unknown][]
  clients: unknown[]
  firsts: number
  failing: number
}

function builderStub(recorded: Recorded): any {
  const builder: any = {
    withSchema(schema: string) {
      recorded.schemas.push(schema)
      return builder
    },
    where(column: string, value: unknown) {
      recorded.wheres.push([column, value])
      return builder
    },
    // Lucid's own terminators, which the two primary-key lookups are built on top of.
    async first() {
      recorded.firsts += 1
      return null
    },
    async firstOrFail() {
      recorded.failing += 1
      return {}
    },
    // SCP-05's gate REFUSES a builder carrying neither, which is deliberate on its side: a Lucid
    // rename would otherwise disable the per-statement session check in silence.
    execQuery: async () => [],
    clone: () => builder,
  }
  return builder
}

/**
 * The adapter as the models see it, with the recorded builder behind every client.
 *
 * The models' `$adapter` is assigned here rather than at boot, because `isolation_wiring.ts` is the
 * boot path and this is a unit spec. That assignment is itself a thing ISO-02 found missing for
 * `TenantBackofficeModel`, so the two fixtures below are deliberately one of each authoring form:
 * the base-class form, whose `$adapter` boot did not set, and the composed form, whose base class
 * boot did.
 */
function harness() {
  const recorded: Recorded = { schemas: [], wheres: [], clients: [], firsts: 0, failing: 0 }
  const client = {
    connectionName: BACKOFFICE_CONNECTION,
    modelQuery: () => builderStub(recorded),
  }
  const db = { connection: () => client } as unknown as Database
  const drivers = {
    active: () => ({ connectionName: (id: string) => `tenant_${id}`, connect: async () => {} }),
  } as unknown as IsolationDriverRegistry
  __setActiveDriverRegistryForTests(drivers)
  const adapter = new TenantAdapter(db, drivers)
  for (const model of [FixtureLedgerEntry, FixtureInvoice, FixtureShadowedColumn]) {
    ;(model as unknown as { $adapter: unknown }).$adapter = adapter
  }
  return { recorded, adapter }
}

/**
 * The mint's opener, stood in so no database is needed, branded by the real mint.
 *
 * IT CARRIES `modelQuery` BECAUSE THE PATH UNDER TEST RUNS THROUGH IT, which the first run of this
 * file is what showed: the adapter returns the explicit client from `modelConstructorClient` and then
 * asks THAT client for the builder, so a transaction stand-in without it fails one call after the
 * compare. Lucid's own `TransactionClientContract` declares it, so this is the stand-in being made
 * honest rather than the test being made to pass. It also means the recorded builder reached in these
 * tests is the one the TRANSACTION hands out, which is exactly the fact ISO-02 is about.
 */
function openerOn(recorded: Recorded) {
  __setScopedTransactionOpenerForTests(async (connectionName) => ({
    transaction: async (cb) =>
      cb({
        connectionName,
        isTransaction: true,
        rawQuery: async () => [],
        modelQuery: () => builderStub(recorded),
      } as unknown as TransactionClientContract),
  }))
  return recorded
}

/** Run `fn` with `scope` bound to a live AsyncLocalStorage the way `tenancy.run` binds it. */
async function inScope<T>(scope: ActiveTenantScope, fn: () => Promise<T>): Promise<T> {
  const logCtx = new TenantLogContext()
  __configureTenancyForTests({ logCtx })
  try {
    return await logCtx.run(scope, fn)
  } finally {
    __configureTenancyForTests({})
  }
}

test.group('ISO-02 forTenant is the only entry', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    __resetConfigForTests()
    setConfig({
      backofficeConnectionName: BACKOFFICE_CONNECTION,
      backofficeSchemaName: BACKOFFICE_SCHEMA,
      centralConnectionName: 'central',
      isolation: { driver: 'schema-pg' },
    } as unknown as MultitenancyConfig)
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __configureTenancyForTests({})
      __resetScopedTransactionOpener()
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })

  test('the builder carries the declared tenant column and the scope tenant', async ({
    assert,
  }) => {
    // ISO-02's statement: `forTenant` "returns a builder already filtered". The column is the
    // MODEL's declaration and the value is the SCOPE's tenant, so neither is a thing the call site
    // passed, which is the whole difference from the 45 blind sites the invariant counts.
    const { recorded } = harness()
    openerOn(recorded)
    const scope = scopeFor(TENANT_A)

    await inScope(scope, () =>
      withBackofficeRls(scope, async (bound) => {
        FixtureLedgerEntry.forTenant(scope, bound)
      })
    )

    assert.deepEqual(recorded.wheres, [['tenant_id', TENANT_A]])
    // And the schema qualification the adapter adds for the shared plane, which is the host's
    // configured name rather than a literal.
    assert.deepEqual(recorded.schemas, [BACKOFFICE_SCHEMA])
  })

  test('the query runs on the transaction the setting was set on and no other', async ({
    assert,
  }) => {
    // THE HALF THAT MAKES THE BRAND WORTH HAVING. The setting is transaction-local, so a builder on
    // any other client is a builder the policy answers with zero rows. The bound carries the
    // transaction, so the client is not something the call site chose, and the adapter's compare is
    // what checks it: a client on another connection, from another tenant or from another plane is
    // refused before a statement runs.
    const { recorded } = harness()
    openerOn(recorded)
    const scope = scopeFor(TENANT_A)

    const seen = await inScope(scope, () =>
      withBackofficeRls(scope, async (bound) => {
        FixtureLedgerEntry.forTenant(scope, bound)
        return bound.transaction
      })
    )

    assert.equal(seen.connectionName, BACKOFFICE_CONNECTION)
    assert.equal(seen.scope.plane, 'backoffice')
    assert.equal(seen.scope.tenantId, TENANT_A)
    assert.equal(seen.scope.expiresAt, scope.expiresAt)
  })

  test('both authoring forms reach the same body', async ({ assert }) => {
    // The mixin form is the one `03-abi.md` calls the default and the base-class form is the
    // exception, and ISO-01's campaign is why this test exists at all: a mutant that widened a base
    // class lived because every fixture composed a mixin, so half the published authoring surface had
    // no model behind it. Here the two forms declare different columns, so a body reading the wrong
    // model's declaration is visible rather than merely possible.
    const { recorded } = harness()
    openerOn(recorded)
    const scope = scopeFor(TENANT_A)

    await inScope(scope, () =>
      withBackofficeRls(scope, async (bound) => {
        FixtureLedgerEntry.forTenant(scope, bound)
        FixtureInvoice.forTenant(scope, bound)
      })
    )

    // TWO DIFFERENT COLUMNS, which is what makes this test kill the mutant it was written for: a
    // body that hard-coded `'tenant_id'` would be right about the first model and wrong about the
    // second, and with one column in both fixtures it passed.
    assert.deepEqual(recorded.wheres, [
      ['tenant_id', TENANT_A],
      ['owner_tenant_id', TENANT_A],
    ])
  })

  test('find adds the primary key to the tenant filter rather than replacing it', async ({
    assert,
  }) => {
    // THE CAMPAIGN IS WHY THIS TEST EXISTS. A mutant that returned the bare builder instead of the
    // one carrying the lookups LIVED: the types spec calls `.find(1)` but nothing executes it, and no
    // behaviour test reached the pair at all. That is the shape `00-foundation.md` calls a guard
    // nobody has watched fail, and it mattered here because the lookups are a MEASUREMENT against the
    // design: ISO-02's statement names `forTenant(scope).find(id)` and Lucid's
    // `ModelQueryBuilderContract` has no `find`, so the pair is this package's own code rather than
    // Lucid's and needs its own witness.
    const { recorded } = harness()
    openerOn(recorded)
    const scope = scopeFor(TENANT_A)

    await inScope(scope, () =>
      withBackofficeRls(scope, async (bound) => {
        await FixtureLedgerEntry.forTenant(scope, bound).find(7)
        await FixtureInvoice.forTenant(scope, bound).findOrFail(9)
      })
    )

    // The tenant predicate FIRST and the primary key added to it, per model, with each model's own
    // column and its own primary key. A lookup that replaced the filter would show one `where`.
    assert.deepEqual(recorded.wheres, [
      ['tenant_id', TENANT_A],
      ['id', 7],
      ['owner_tenant_id', TENANT_A],
      ['id', 9],
    ])
    assert.equal(recorded.firsts, 1, 'find terminates on first()')
    assert.equal(recorded.failing, 1, 'findOrFail terminates on firstOrFail()')
  })

  test('a bound minted for another tenant is refused, which no type can reach', async ({
    assert,
  }) => {
    // THE ONE REFUSAL TYPESCRIPT CANNOT REPLACE. The two brands are minted by two functions and
    // nothing ties one instance to another, so a caller holding a scope for A and a bound minted
    // inside B's scope has two individually unforgeable values and a cross-tenant pair: the filter
    // would say A and the engine's predicate B, so the query returns nothing on a host with the
    // backstop and the filter alone decides on a host without it. A dependent type would close it
    // and TypeScript has none, which is why this is a compare at the choke.
    const { recorded } = harness()
    openerOn(recorded)
    const scopeA = scopeFor(TENANT_A)
    const scopeB = scopeFor(TENANT_B)

    const boundForB = await inScope(scopeB, () => withBackofficeRls(scopeB, async (bound) => bound))

    await inScope(scopeA, async () => {
      assert.throws(
        () => FixtureLedgerEntry.forTenant(scopeA, boundForB),
        /active scope admits tenant 11111111.*bound was minted for tenant 22222222/s
      )
      try {
        FixtureLedgerEntry.forTenant(scopeA, boundForB)
      } catch (error) {
        assert.instanceOf(error, RowScopeBoundMismatchError)
        assert.equal((error as RowScopeBoundMismatchError).code, 'E_ROW_SCOPE_BOUND_MISMATCH')
      }
    })
    assert.deepEqual(recorded.wheres, [], 'no query may be built from a crossed pair')
  })

  test('a model whose tenantColumn is shadowed is refused at the first call', async ({
    assert,
  }) => {
    // The ISO-01 shadow one declaration over: `static tenantColumn: string` with no initializer
    // satisfies `registerModel`'s constraint, because the constraint reads the type, and emits
    // `static tenantColumn;` so the value is `undefined`. What would be built from it is a filter
    // with no column, which is the whole shared relation handed to one tenant, so the refusal is the
    // only honest answer and a default would be the defect ISO-01 is named after.
    const { recorded } = harness()
    openerOn(recorded)
    const scope = scopeFor(TENANT_A)

    await inScope(scope, () =>
      withBackofficeRls(scope, async (bound) => {
        assert.throws(
          () => FixtureShadowedColumn.forTenant(scope, bound),
          /declares no tenant column/
        )
      })
    )
    assert.deepEqual(recorded.wheres, [])
  })

  test('the entry is refused outside the scope it was handed', async ({ assert }) => {
    // `forTenant` takes a scope OBJECT, and holding one is not the same as running inside it. This
    // is not a second compare: the bound's client goes through the adapter's explicit-client branch,
    // which reads the ACTIVE scope, so a caller who passes a scope that is not running is refused
    // there with `no-scope`. A compare in `forTenant` would be a second answer to a question already
    // answered at the one place every query traverses.
    const { recorded } = harness()
    openerOn(recorded)
    const scope = scopeFor(TENANT_A)

    const bound = await inScope(scope, () => withBackofficeRls(scope, async (b) => b))

    try {
      FixtureLedgerEntry.forTenant(scope, bound)
      assert.fail('a forTenant call outside a live scope must not build a query')
    } catch (error) {
      assert.instanceOf(error, ScopedTransactionMismatchException)
      assert.equal((error as ScopedTransactionMismatchException).refusal, 'no-scope')
    }
    assert.deepEqual(recorded.wheres, [])
  })

  test('RECORDED LIMIT: the narrowed statics are still there at runtime', async ({ assert }) => {
    // ISO-02's fail posture in one assertion, and it is a limit rather than a defect: the narrowing
    // is type-level, the methods are where Lucid put them, and `forTenant` reaches `query` through
    // the class precisely because they are. So a JavaScript caller and an `as any` cast reach them,
    // which the invariant says in its own words so that nobody reads "compile failure" as
    // "unreachable". What stands behind them is the engine backstop ISO-09 installs by default,
    // SCP-04's compare on the explicit-client branch, and ISO-12's relation hooks.
    const asAny = FixtureLedgerEntry as unknown as Record<string, unknown>
    assert.isFunction(asAny.query)
    assert.isFunction(asAny.find)
    assert.isFunction(asAny.create)
  })
})
