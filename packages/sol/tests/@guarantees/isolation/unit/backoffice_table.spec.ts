import { test } from '@japa/runner'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { backoffice, backofficeTable } from '../../../../src/isolation/backoffice_table.js'
import SharedPlaneRelationException from '../../../../src/exceptions/shared_plane_relation_exception.js'
import {
  __resetSharedPlaneModels,
  __setSharedPlaneModelsForTests,
} from '../../../../src/isolation/unpublished/shared_plane_registry_seam.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import {
  FixtureInvoice,
  FixturePlanCatalogue,
  FixtureShadowed,
  FixtureTaxRate,
} from '../../../fixtures/models/declared_models.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { ScopedTransaction } from '../../../../src/types/scope.js'
import type { PlatformReadTransaction } from '../../../../src/types/platform_session.js'

/**
 * ISO-12's choke, `backoffice.table(trx, relation)`, and the two overloads that are its whole point.
 *
 * WHAT THE INVARIANT REPLACES, because the shape of this file follows from it. A shared-plane read
 * used to be a raw `db.connection(backoffice).from('fixture_invoices')` with a comment next to it, and the
 * tenant filter was the caller's to remember. ISO-12 makes the filter the CHOKE's, derived from the
 * relation's own model, so "which column says whose row this is" is answered once by the declaration
 * rather than at each call site.
 *
 * THE TWO OVERLOADS ARE THE MECHANISM AND NOT A CONVENIENCE. One takes SCP-04's `ScopedTransaction`
 * and filters; the other takes ISO-13's `PlatformReadTransaction` and does not, because a platform
 * read reaches the engine with no tenant claim and there is nothing to filter BY: which rows it may
 * see is the platform policy's answer per relation and per grant. A single signature taking both would
 * have to decide at runtime, and the decision it would make is the one the engine has already made.
 * What the overloads buy is that a value carrying NEITHER brand has no spelling at any call site, so
 * the unfiltered read of a shared relation is a compile error rather than a review finding.
 *
 * WHAT THIS FILE CANNOT WITNESS. The compile failures are the overloads' real guarantee and a spec
 * cannot assert a type error; `04-mixins.md`'s contract tier is where `@ts-expect-error` lives, and
 * `active_tenant_scope_mint.spec.ts` is the file that holds brand provenance that way. What is here is
 * the runtime half: which builder comes back, what it was filtered by, and each refusal by name.
 */

const BO_SCHEMA = 'bo_schema'

const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_schema',
  backofficeConnectionName: 'backoffice_conn',
  backofficeSchemaName: BO_SCHEMA,
  isolation: { driver: 'schema-pg' },
} as unknown as MultitenancyConfig

/** What a call to the choke did to the client it was given. */
type Recorded = { from?: string; where?: [string, unknown] }

/**
 * A transaction stand-in that records `from` and `where` and carries whichever brand it was given.
 *
 * THE BRAND IS ATTACHED THE WAY THE MINTS ATTACH IT, with `Object.assign` onto the client rather than
 * by building a literal of the branded type, because that is the one assertion this file makes and it
 * should be the same shape the real mints use. Both readers, `scopeOfClient` and
 * `platformSessionOfClient`, are structural by necessity, which each of them states about itself: the
 * brand keys are type-level `unique symbol`s with no runtime existence, so there is nothing for a
 * runtime check to look at. A stand-in is therefore what a spec can honestly build, and the thing it
 * cannot witness, that a fabricated brand is refused, is ISO-11's cast scan and not this file.
 */
function clientWith(extra: object, recorded: Recorded): TransactionClientContract {
  const client = {
    connectionName: 'backoffice_conn',
    isTransaction: true,
    from: (relation: string) => {
      recorded.from = relation
      return {
        where: (column: string, value: unknown) => {
          recorded.where = [column, value]
          return { __filtered: true }
        },
      }
    },
  }
  return Object.assign(client, extra) as unknown as TransactionClientContract
}

const scoped = (tenantId: string, plane: 'tenant' | 'backoffice', recorded: Recorded) =>
  clientWith(
    { scope: Object.freeze({ tenantId, plane, entry: 'job', expiresAt: Date.now() + 60_000 }) },
    recorded
  ) as ScopedTransaction

const platform = (recorded: Recorded) =>
  clientWith(
    { session: { id: 'sess-1', grants: ['shared-plane:read'], expiresAt: Date.now() + 60_000 } },
    recorded
  ) as unknown as PlatformReadTransaction

test.group('ISO-12 the shared plane has one door', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    // THE MODELS COME THROUGH THE SEAM AND NOT FROM THE PROCESS REGISTRY, and the reason is in
    // `shared_plane_registry_seam.ts`: that registry is a global `Set` that only grows, so every
    // fixture any spec file registers at module scope is registered for the whole run, and one of
    // them is ISO-01's shadow witness, which reads `undefined` for its plane on purpose. With it in
    // the registry every call below refuses, which is correct behaviour and is specced as its own
    // case at the end of this file.
    //
    // `FixtureInvoice` renames its column to `owner_tenant_id`, which is the fixture that makes a
    // hard-coded `tenant_id` visible, and `FixtureTaxRate` is the platform-scoped one whose rows
    // belong to the deployment.
    __setSharedPlaneModelsForTests([FixtureInvoice, FixturePlanCatalogue, FixtureTaxRate])
    return () => {
      __resetSharedPlaneModels()
      __resetConfigForTests()
    }
  })

  test('a scoped transaction gets a builder filtered by the relation own declared column', ({
    assert,
  }) => {
    // The column is the MODEL's and not one name asked of every relation, which is the fixture's whole
    // reason for renaming it: a choke that hard-coded `tenant_id` would build a filter on a column
    // that is not there, and the shared relation would come back whole for one tenant to read.
    const recorded: Recorded = {}
    backoffice.table(scoped('ten-1', 'backoffice', recorded), 'fixture_invoices')
    assert.equal(recorded.from, `"${BO_SCHEMA}"."fixture_invoices"`)
    assert.deepEqual(recorded.where, ['owner_tenant_id', 'ten-1'])
  })

  test('a platform read transaction gets the SAME relation and NO filter', ({ assert }) => {
    // The unfiltered builder is the correct answer and not a missing step: the transaction was minted
    // by an open session rather than by a scope, so there is no tenant to filter by, and what it may
    // read is the platform policy's answer. A filter invented here would narrow a sweep to one tenant
    // and make the whole of ISO-13 unreachable through the published door.
    const recorded: Recorded = {}
    backoffice.table(platform(recorded), 'fixture_invoices')
    assert.equal(recorded.from, `"${BO_SCHEMA}"."fixture_invoices"`)
    assert.isUndefined(recorded.where)
  })

  test('a platform-scoped relation is unfiltered even for a scoped transaction', ({ assert }) => {
    // ISO-01 says its rows belong to the deployment, so there is no column to filter on. The
    // declaration's own `reason` is what makes this a decision somebody wrote rather than a column
    // somebody forgot, and inventing a filter would return zero rows for every read of it.
    const recorded: Recorded = {}
    backoffice.table(scoped('ten-1', 'backoffice', recorded), 'fixture_plan_catalogues')
    assert.equal(recorded.from, `"${BO_SCHEMA}"."fixture_plan_catalogues"`)
    assert.isUndefined(recorded.where)
  })

  test('an undeclared relation is refused by name, not read whole', ({ assert }) => {
    // The refusal is the point. Without a declaration sol does not know which column says whose row it
    // is, and the two other things it could do are both worse: read the relation unfiltered, which
    // hands one tenant the fleet, or filter on a guessed column, which returns zero rows and reads as
    // "no data".
    const recorded: Recorded = {}
    const error = (() => {
      try {
        backoffice.table(scoped('ten-1', 'backoffice', recorded), 'not_declared_anywhere')
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.instanceOf(error, SharedPlaneRelationException)
    assert.equal((error as SharedPlaneRelationException).refusal, 'undeclared-relation')
    assert.isUndefined(recorded.from, 'it must refuse before it builds anything')
  })

  test('a transaction minted against the tenant plane is refused for the plane and not filtered', ({
    assert,
  }) => {
    // Nothing about the brand's CONTENTS could tell the two planes apart: both carry the same tenant
    // id and the same horizon. What separates them is the connection the transaction was opened on,
    // and the shared schema lives on another one, so a tenant-plane transaction reading a shared
    // relation is a query against a schema that does not hold it.
    const recorded: Recorded = {}
    const error = (() => {
      try {
        backoffice.table(scoped('ten-1', 'tenant', recorded), 'fixture_invoices')
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.instanceOf(error, SharedPlaneRelationException)
    assert.equal((error as SharedPlaneRelationException).refusal, 'plane-mismatch')
  })

  test('a client carrying neither brand is refused, which is the arm only a cast reaches', ({
    assert,
  }) => {
    // Both overloads refuse such a value at compile time, so this arm is unreachable through the
    // published door and is a refusal rather than a non-null assertion. It exists because the reader
    // is structural by necessity: a cast gets here, and this is what it meets instead of a
    // `TypeError` three frames deeper.
    const recorded: Recorded = {}
    const error = (() => {
      try {
        backoffice.table(
          clientWith({}, recorded) as unknown as ScopedTransaction,
          'fixture_invoices'
        )
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.instanceOf(error, SharedPlaneRelationException)
    assert.equal((error as SharedPlaneRelationException).refusal, 'plane-mismatch')
    assert.include((error as SharedPlaneRelationException).message, 'cast')
  })

  test('the platform brand wins over a scope brand on one client, because a sweep carries no scope', ({
    assert,
  }) => {
    // The order inside the choke is load bearing and this is its witness. A sweep runs with no tenant
    // scope by construction, and SCP-04's explicit-client branch admits the platform brands FIRST for
    // the same reason. A client carrying both is not a shape the mints produce, so what this pins is
    // the ORDER rather than a supported state: read the other way round, a sweep that happened to run
    // inside a request's scope would come back filtered to that request's tenant, which is a sweep
    // silently reading one tenant.
    const recorded: Recorded = {}
    const both = Object.assign(clientWith({}, recorded), {
      scope: Object.freeze({
        tenantId: 'ten-1',
        plane: 'backoffice',
        entry: 'request',
        expiresAt: Date.now() + 1000,
      }),
      session: { id: 'sess-1', grants: ['shared-plane:read'], expiresAt: Date.now() + 1000 },
    })
    backoffice.table(both as unknown as PlatformReadTransaction, 'fixture_invoices')
    assert.isUndefined(recorded.where, 'the platform arm must answer first')
  })

  test('an injected EMPTY list means no models, not "nothing injected"', ({ assert }) => {
    // THE SEAM'S OWN DOCBLOCK CLAIMED THIS AND NOTHING TESTED IT, which the ISO-03/ISO-12 campaign
    // found as M14: the reader is written `seam.models ?? registeredModels()`, and swapping `??` for
    // `||` compiles, passes every spec, and folds an injected empty list into no injection at all.
    // The derivation then answers from the PROCESS registry, so a spec asserting a refusal passes for
    // the wrong reason: it is the R6 conflation inside a test seam, where the symptom is a green spec.
    //
    // So this is the case that tells the two states apart. With `[]` injected no model declares
    // anything, and `fixture_invoices` must be refused as undeclared even though the process registry
    // holds a model that declares it.
    __setSharedPlaneModelsForTests([])
    const error = (() => {
      try {
        backoffice.table(scoped('ten-1', 'backoffice', {}), 'fixture_invoices')
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.instanceOf(error, SharedPlaneRelationException)
    assert.equal(
      (error as SharedPlaneRelationException).refusal,
      'undeclared-relation',
      'an injected empty list must mean no declarations, not a fall back to the process registry'
    )
  })

  test('one mis-declared model anywhere fails EVERY shared-plane read closed, naming it', ({
    assert,
  }) => {
    // THE PROPERTY THE SEAM EXISTS BECAUSE OF, specced rather than worked around. `FixtureShadowed`
    // declares `static plane: 'tenant'` with no initializer, which compiles, satisfies
    // `registerModel`'s constraint and reads `undefined` at runtime: ISO-01's sentence "the compiler
    // alone does not close this invariant" with a class behind it. The derivation refuses such a
    // model, so a process holding one cannot read ANY shared relation, including the ones declared
    // correctly beside it.
    //
    // THE WIDE BLAST RADIUS IS THE RIGHT ANSWER and that is the half worth arguing. The alternative
    // is a choke that skips the model it cannot read, and then `invoices` resolves fine while the
    // relation belonging to the broken model answers "no registered model declares that relation",
    // which is an absence conflated with a value and sends a reader looking for a missing model
    // rather than at the one line that is wrong. Failing closed and naming the model is what makes
    // this ISO-01's third control rather than a crash.
    __setSharedPlaneModelsForTests([FixtureInvoice, FixtureShadowed])
    const error = (() => {
      try {
        backoffice.table(scoped('ten-1', 'backoffice', {}), 'fixture_invoices')
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.isDefined(error, 'a registry holding a plane-less model must refuse')
    assert.include((error as Error).message, 'FixtureShadowed')
  })
})

test.group('ISO-12 the qualified name comes from the configuration', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    return () => __resetConfigForTests()
  })

  test('both halves are quoted, and an unsafe schema name is REFUSED rather than quoted', ({
    assert,
  }) => {
    // ISO-10's rule reaching this module: the schema is a name the host owns, so it is read rather
    // than written down, and an unquoted reference would resolve through whichever schema headed the
    // connection's `search_path`, which is the class ISO-10 spends its altitude on.
    //
    // THE REFUSAL IS THE STRONGER HALF, AND IT CORRECTED THIS TEST. A first version asserted that
    // `'My Schema'` came back as `"My Schema"`, on the reading that quoting is what makes an odd name
    // work. It is not: quoting makes an odd name RESOLVE, and it does nothing about a name carrying a
    // quote of its own, which is how a configured schema becomes DDL injection. So the identifier is
    // validated against a character class and a name outside it is refused here, before any statement
    // exists to inject into.
    // IT GOES THROUGH THE CONFIGURATION AND NOT THROUGH THE LOW-LEVEL CALL, which ISO-10's own gate
    // is what forced: a first version called `qualifyBackofficeTable(schema, relation)` directly and
    // `check-no-hardcoded-backoffice.mjs` reported three violations, because hand-qualifying a
    // shared-plane relation instead of reaching it through the published choke is exactly the call
    // shape that rule exists to refuse. Driving it from the config is also the honest subject: a host
    // does not pass a schema name to this function, it CONFIGURES one, and what the refusal protects
    // is the host that configured something the DDL cannot carry.
    assert.equal(backofficeTable('fixture_invoices'), `"${BO_SCHEMA}"."fixture_invoices"`)

    for (const unsafe of ['My Schema', 'a"; drop table x; --']) {
      setConfig({ ...CONFIG, backofficeSchemaName: unsafe } as unknown as MultitenancyConfig)
      assert.throws(
        () => backofficeTable('fixture_invoices'),
        /unsafe backoffice schema name/,
        `a configured schema of ${JSON.stringify(unsafe)} must be refused rather than quoted`
      )
    }
  })

  test('the schema is read at call time, so a reconfigured host is not stale', ({ assert }) => {
    setConfig({ ...CONFIG, backofficeSchemaName: 'renamed' } as unknown as MultitenancyConfig)
    assert.equal(backofficeTable('fixture_invoices'), '"renamed"."fixture_invoices"')
  })
})
