import { test } from '@japa/runner'
import { answerIso15 } from '../../../helpers/iso15_facts.js'
import RowScopePgDriver, {
  __setRowScopeLucidForTests,
} from '../../../../src/isolation/unpublished/rowscope_pg_driver.js'
import SchemaPgDriver from '../../../../src/isolation/unpublished/schema_pg_driver.js'
import {
  verifyRowScopeBackstop,
  schemaOfPlane,
  connectionOfPlane,
} from '../../../../src/isolation/unpublished/verify_row_scope_backstop.js'
import {
  recordProtectedSet,
  protectedSetReport,
  __resetProtectedSetForTests,
} from '../../../../src/isolation/unpublished/protected_set_report.js'
import { deriveScopedRelations } from '../../../../src/isolation/unpublished/derive_protected_relations.js'
import { renderPrometheus } from '../../../../src/health/unpublished/metrics_exporter.js'
import { RLS_PROTECTED_SET_GAUGE } from '../../../../src/observability/unpublished/names.js'
import { PLANE_ROW_SCOPE } from '../../../../src/isolation/plane_row_scope.js'
import { SQLITE_NO_CATALOG } from '../../../../src/isolation/engine_catalog.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import {
  modelRegistry,
  __clearModelRegistryForTests,
} from '../../../../src/models/unpublished/model_registry_seam.js'
import { registerModel } from '../../../../src/models/registry.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import {
  FixtureInvoice,
  FixtureLedgerEntry,
  FixtureOrder,
  FixtureTaxRate,
} from '../../../fixtures/models/declared_models.js'

/**
 * What boot does with ISO-05's derived set, and what teardown does with it.
 *
 * THESE THREE SUBJECTS ARE HERE BECAUSE A MUTANT CAMPAIGN FOUND THEM UNWITNESSED, which is the
 * ordinary way a file like this gets written in this repository. Writing the ISO-05 campaign turned up
 * three mutants with no oracle: the `rowscope-pg` teardown going back to its silent early return, the
 * probe being called once for a set spanning two schemas and two tenant columns, and the metric
 * rendering zeros for a process that never derived a set. Each of them is a control that existed and
 * that nothing had watched fail, which `00-foundation.md` calls not a guard at all.
 *
 * NOTHING HERE TOUCHES A DATABASE. `verifyRowScopeBackstop` takes its reader as an argument for that
 * reason, so the ledger read and the catalog probe are both recorded by a stand-in that answers and
 * counts. What a real PostgreSQL is needed for is the half ISO-09's guard field names, that a setter
 * written `async () => {}` mints the brand and leaves the policy reading an unset setting, and that
 * spec lands with ISO-13's fault injection in this wave.
 */

const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_schema',
  backofficeConnectionName: 'backoffice_conn',
  backofficeSchemaName: 'backoffice_schema',
  isolation: { driver: 'rowscope-pg', rowScopeColumn: 'tenant_id' },
} as unknown as MultitenancyConfig

/**
 * The same host under `schema-pg`, which is the topology ISO-09's default install changes most.
 *
 * It is a second constant and not a spread with one key overridden, because the driver name and the
 * `rowScopeColumn` travel together: `schema-pg` walls the tenant plane with a schema and has no row
 * scope column at all, so a config that named one would be describing a host that cannot exist.
 */
const SCHEMA_PG_CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_schema',
  backofficeConnectionName: 'backoffice_conn',
  backofficeSchemaName: 'backoffice_schema',
  isolation: { driver: 'schema-pg' },
} as unknown as MultitenancyConfig

const APPLIED = [
  `database/migrations/1700000000001_${PLANE_ROW_SCOPE.tenant.installedBy}`,
  `database/migrations/1700000000002_${PLANE_ROW_SCOPE.backoffice.installedBy}`,
]

/**
 * A stand-in Lucid that answers the ledger read and the catalog probe, and RECORDS every call.
 *
 * The recording is the point for the grouping case: what that mutant changes is how many times the
 * probe is called and with which schema and column, and a reader that only answered could not tell
 * one call from three.
 */
function fakeDb(
  options: {
    applied?: string[]
    relations?: string[]
    /**
     * ISO-17's findings, injected so a case can drive the boot block rather than the decider.
     *
     * It is intercepted BEFORE `answerIso15`, whose own ISO-17 branch answers no findings, because a
     * fixture that could only answer "correct" leaves the refusal and the per-plane loop with no
     * witness at all. Those are the two things no unit case reached until 2026-11-04.
     */
    referenceFindings?: { finding: string; obj: string }[]
  } = {}
) {
  const calls: { connection: string; sql: string; bindings: unknown[] }[] = []
  const applied = options.applied ?? APPLIED
  // WHICH RELATIONS HAVE A NULLABLE TENANT COLUMN, derived from the declarations rather than
  // answered `true` for all of them, which is what this fixture did until ISO-14. The probe's
  // nullability answer is no longer a constant the catalog happens to agree with: ISO-14 compares it
  // against each model's own `tenantNull` in both directions, so a fixture that said NOT NULL for
  // everything made `FixtureLedgerEntry`, which declares `unattributed`, contradict itself and
  // refuse the boot in a test about call grouping. Deriving the answer keeps this fixture a host
  // whose catalog AGREES with its models, which is what these cases are about; the disagreements are
  // driven in `rls_catalog_declaration.spec.ts`, where they are the subject.
  const nullableColumns = new Set(
    deriveScopedRelations(
      [FixtureOrder, FixtureInvoice, FixtureLedgerEntry, FixtureTaxRate],
      new RowScopePgDriver({ centralConnectionName: 'central_conn' }).protection,
      'tenant_id'
    )
      .filter((relation) => relation.tenantNull !== 'not-null')
      .map((relation) => relation.relation)
  )
  return {
    calls,
    connection(name: string) {
      return {
        async rawQuery(sql: string, bindings: unknown[] = []) {
          calls.push({ connection: name, sql, bindings })
          // ISO-15's reads, answered as the host its own invariant requires: layer one clean and each
          // axis its recorded set. It is chained FIRST and returns `undefined` for everything else,
          // so a statement neither side recognises still falls through to the branches below rather
          // than becoming an empty result that reads like a clean answer.
          // ISO-17's derivation, recognised by the binding its statement alone carries, and answered
          // before ISO-15's chain so a case can inject findings the shared fixture cannot.
          if (sql.includes('AS sol_declared(relname, tenant_col, tenant_null)')) {
            return { rows: options.referenceFindings ?? [] }
          }
          const iso15 = answerIso15(sql, bindings)
          if (iso15) return iso15
          if (sql.includes('information_schema.tables')) {
            return { rows: applied.length > 0 ? [{ name: 'adonis_schema' }] : [] }
          }
          if (sql.includes('adonis_schema')) return { rows: applied.map((n) => ({ name: n })) }
          // ISO-08's second declared read, which travels with the catalog read rather than beside
          // it. The shipped stubs create their policy with no `TO` clause, so the grant is public and
          // the role set is not what decides anything here; it is answered so the probe's own call
          // shape is exercised and not stubbed out of existence.
          if (sql.includes('pg_roles')) return { rows: [{ rolname: 'app_user' }] }
          // The catalog probe. Every relation it was asked about comes back fully protected, so the
          // only thing a failure here can be about is which relations were asked and with what.
          //
          // THE KEYS ARE THE DECLARATION'S KEYS because ISO-08 aliases every projected column to the
          // name it was declared under, quoted, which removed the snake-case mapping this fixture
          // used to mirror. And the qualifier is built from the SCHEMA the probe asked about, because
          // ISO-09's catalog guard now compares the setting a policy names against the plane's
          // declaration: a fixture that named one plane's setting for both would fail the boot on
          // whichever plane it was not.
          // ISO-07 PUT THE RELATION KINDS IN FRONT OF THE RELATION NAMES. The bindings are the
          // scope column, the schema, the relation kinds and then the names, because the kinds
          // stopped being the literal `'r'` in the WHERE clause and became a bound parameter.
          const asked = (bindings[3] as string[]) ?? []
          const guc =
            bindings[1] === CONFIG.backofficeSchemaName
              ? PLANE_ROW_SCOPE.backoffice.guc
              : PLANE_ROW_SCOPE.tenant.guc
          return {
            rows: asked.map((relation) => ({
              relation,
              rowSecurity: true,
              forceRowSecurity: true,
              policyCount: 1,
              scopeColumnNotNull: !nullableColumns.has(relation),
              // ISO-08's eighth field: this fixture's relations carry the column their model names.
              scopeColumnPresent: true,
              policyRoles: [{ policy: 'fixture_tenant_isolation', roles: ['public'] }],
              policyQuals: [
                {
                  policy: 'fixture_tenant_isolation',
                  qualifier: `(tenant_id = nullif(current_setting('${guc}'::text, true), ''::text))`,
                  check: null,
                },
              ],
            })),
          }
        },
      }
    },
  }
}

test.group('ISO-05 boot reads the derived set', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    return () => {
      __resetConfigForTests()
      __resetProtectedSetForTests()
    }
  })

  test('the probe is called once per plane and tenant column, not once for the set', async ({
    assert,
  }) => {
    // THE MUTANT THIS EXISTS FOR calls `probeRlsCatalog` once with every relation. It cannot be
    // right: `probeRlsCatalog` takes ONE schema and ONE scope column, the shared plane lives in
    // `backofficeSchemaName` while the tenant plane under this driver lives in `centralSchemaName`,
    // and each shared-plane model declares its own `tenantColumn`. A single call would probe one
    // schema for relations in two, and ask one column of relations carrying another, which comes back
    // as `scopeColumnNotNull: false` for every relation whose column was not the one asked about.
    const driver = new RowScopePgDriver({ centralConnectionName: 'central_conn' })
    // A TENANT-PLANE MODEL IS IN THE LIST and its absence is what the first draft of this test got
    // wrong: with both migrations in the ledger both planes are ARMED, and an armed plane with no
    // relation is ISO-05's third fail state, so the fixture has to match its own ledger or the
    // refusal fires before the probe is ever called. It also makes the grouping assertion stronger,
    // because the three relations now fall into three groups across two schemas.
    const scoped = deriveScopedRelations(
      [FixtureOrder, FixtureInvoice, FixtureLedgerEntry],
      driver.protection,
      'tenant_id'
    )
    const db = fakeDb()
    const result = await verifyRowScopeBackstop({
      environment: 'web',
      db,
      config: CONFIG,
      protection: driver.protection,
      catalog: driver.catalog,
      scoped,
      warn: () => {},
    })

    assert.deepEqual([...result.armedPlanes].sort(), ['backoffice', 'tenant'])
    // `relrowsecurity` AND NOT `pg_class`, which ISO-15 forced: its layer-one statement names
    // `pg_class` too, in the subqueries that read each relation's owner, so once that read landed
    // behind the same choke this filter counted five where the catalog probe had run three times.
    // `relrowsecurity` is projected by ISO-08's declaration and by nothing else.
    const probes = db.calls.filter((call) => call.sql.includes('relrowsecurity'))
    // THREE GROUPS OVER TWO SCHEMAS. The two shared-plane fixtures declare `owner_tenant_id` and
    // `tenant_id`, so that plane alone yields two groups, and the tenant-plane relation is a third in
    // a different schema on a different connection. One call could have carried none of this.
    assert.lengthOf(probes, 3)
    const shaped = probes
      .map((call) => ({
        connection: call.connection,
        schema: call.bindings[1],
        column: call.bindings[0],
        // ISO-07 inserted the relation kinds at index 2, so the names are index 3.
        tables: call.bindings[3],
      }))
      // Sorted by connection AND column, because two of the three groups share the column
      // `tenant_id` and a sort on the column alone is unstable between them.
      .sort((a, b) => `${a.connection}:${a.column}`.localeCompare(`${b.connection}:${b.column}`))
    assert.deepEqual(shaped, [
      {
        connection: 'backoffice_conn',
        schema: 'backoffice_schema',
        column: 'owner_tenant_id',
        tables: ['fixture_invoices'],
      },
      {
        connection: 'backoffice_conn',
        schema: 'backoffice_schema',
        column: 'tenant_id',
        tables: ['fixture_ledger_entries'],
      },
      {
        connection: 'central_conn',
        schema: 'central_schema',
        column: 'tenant_id',
        tables: ['fixture_orders'],
      },
    ])
  })

  test('an unarmed plane that cannot be declined refuses the boot with no flag to name', async ({
    assert,
  }) => {
    // ISO-09'S DEFAULT INSTALL ARRIVING, and this test used to assert a WARNING. It was a warning
    // while the backoffice migration was opt-in, because a host that never asked for
    // `--with=rls-backoffice` had no backstop and no reason to be stopped over one. Now sol's own
    // configure step puts the migration of every row-scope plane into the host's plan without being
    // asked, so an unarmed plane is a host that either has not finished migrating or has decided
    // against the wall, and the only thing that tells those two apart is the configuration.
    //
    // THE TENANT PLANE IS THE ONE THAT CANNOT BE DECLINED, which is why this case names no flag:
    // under `rowscope-pg` the row predicate is the whole tenant boundary, so there is no weaker
    // posture to acknowledge. The refusal carries the reason from the record rather than a sentence
    // written here.
    const driver = new RowScopePgDriver({ centralConnectionName: 'central_conn' })
    const scoped = deriveScopedRelations([FixtureInvoice], driver.protection, 'tenant_id')
    const run = () =>
      verifyRowScopeBackstop({
        environment: 'web',
        db: fakeDb({ applied: [APPLIED[1]!] }),
        config: CONFIG,
        protection: driver.protection,
        catalog: driver.catalog,
        scoped,
        warn: () => {},
      })
    try {
      await run()
      assert.fail('the boot should have been refused')
    } catch (error) {
      const message = String((error as Error).message)
      assert.include(message, PLANE_ROW_SCOPE.tenant.installedBy)
      assert.include(message, 'Nothing in the engine separates')
      assert.include(message, 'cannot be declined')
      // The record's own reason, so a rewrite of the record moves this refusal with no edit here.
      const entry = PLANE_ROW_SCOPE.tenant
      assert.isTrue(entry.rowScope)
      if (entry.rowScope && 'declinable' in entry.declinable) {
        assert.include(message, entry.declinable.reason.slice(0, 40))
      }
      // AND IT NAMES NO FLAG, because there is none to name. The test is the flag SPELLING and not
      // the word "acknowledge", which the record's own reason uses in prose ("no weaker posture to
      // acknowledge") and which therefore made the first version of this assertion fail for a reason
      // that had nothing to do with the property. Every member of `AcknowledgementFlag` begins
      // `acknowledgeNo`, so that prefix is what separates a flag from a sentence about one.
      assert.notInclude(message, 'acknowledgeNo')
    }
  })

  test('an unarmed declinable plane refuses naming its migration AND its flag', async ({
    assert,
  }) => {
    // The positive half of ISO-09's extension, on a `schema-pg` host, which is this package's
    // headline topology and the one the default install changes the most: before it, the shared
    // plane's backstop was opt-in and this host booted with no engine wall at all.
    const driver = new SchemaPgDriver()
    const scoped = deriveScopedRelations([FixtureInvoice], driver.protection, 'tenant_id')
    try {
      await verifyRowScopeBackstop({
        environment: 'web',
        db: fakeDb({ applied: [] }),
        config: SCHEMA_PG_CONFIG,
        protection: driver.protection,
        catalog: driver.catalog,
        scoped,
        warn: () => {},
      })
      assert.fail('the boot should have been refused')
    } catch (error) {
      const message = String((error as Error).message)
      assert.include(message, PLANE_ROW_SCOPE.backoffice.installedBy)
      // THE FLAG'S NAME COMES OFF THE RECORD. `AcknowledgementFlag` ties it to the config type's own
      // keys, so this assertion and the config field and the doctor's line are three readers of one
      // declaration: a flag renamed in the record is a compile error before it is a failure here.
      const entry = PLANE_ROW_SCOPE.backoffice
      assert.isTrue(entry.rowScope)
      if (entry.rowScope && 'flag' in entry.declinable) {
        assert.include(message, entry.declinable.flag)
      }
      assert.include(message, 'migration:run')
    }
  })

  test('the flag turns that refusal into a warning and the boot proceeds', async ({ assert }) => {
    // Discipline rule 7's shape: the flag is the only way through, and what it buys is a boot rather
    // than a silence. The warning is DATA and not an emission, which is the one shape
    // `assertIsolationPreconditions` forces on its caller, so the text is asserted here and the
    // provider is what forwards it.
    const driver = new SchemaPgDriver()
    const scoped = deriveScopedRelations([FixtureInvoice], driver.protection, 'tenant_id')
    const warnings: string[] = []
    const result = await verifyRowScopeBackstop({
      environment: 'web',
      db: fakeDb({ applied: [] }),
      config: { ...SCHEMA_PG_CONFIG, acknowledgeNoBackofficeBackstop: true },
      protection: driver.protection,
      catalog: driver.catalog,
      scoped,
      warn: (message) => void warnings.push(message),
    })
    assert.deepEqual([...result.unarmedPlanes], ['backoffice'])
    assert.deepEqual([...result.armedPlanes], [])
    assert.lengthOf(warnings, 1)
    assert.include(warnings[0]!, 'acknowledgeNoBackofficeBackstop')
    // It says what the host is now resting on, by name, so the acknowledgement is not a blank cheque:
    // the type, ISO-12's choke filter and the scan, with the spellings the scan cannot see named as
    // the residual.
    assert.include(warnings[0]!, 'concatenation')
  })

  test('an armed plane with an empty derived set stops the boot', async ({ assert }) => {
    // ISO-05's third fail state reached through the boot path rather than through the assertion
    // alone, which is the difference between a control with a unit test and a control on the path.
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    await assert.rejects(
      () =>
        verifyRowScopeBackstop({
          environment: 'web',
          db: fakeDb(),
          config: CONFIG,
          protection: driver.protection,
          catalog: driver.catalog,
          scoped: [],
          warn: () => {},
        }),
      /derives no relation to protect/
    )
  })

  test('an ace command is NOT refused by that state, so the migration repairing it can run', async ({
    assert,
  }) => {
    // THE DEADLOCK OF 2026-11-04, WITNESSED FROM THE OTHER SIDE. The refusal above names two
    // repairs and both of them are an `ace` command: AdonisJS boots every provider before it
    // constructs the migration runner, because `migration:run` declares `startApp: true`, so on a
    // bare install this refusal fired inside the very command that fixes it and the host could
    // neither boot nor migrate. The remaining exits were a hand-written psql session this design
    // never mentions, or rolling sol back.
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    const warnings: string[] = []
    const result = await verifyRowScopeBackstop({
      environment: 'console',
      db: fakeDb(),
      config: CONFIG,
      protection: driver.protection,
      catalog: driver.catalog,
      scoped: [],
      warn: (message) => warnings.push(message),
    })
    assert.isDefined(result)
    assert.lengthOf(warnings, 1)
    assert.include(warnings[0]!, 'derives no relation to protect')
    // And it says the refusal was DEFERRED rather than passed, because a deferral that reads like
    // an ordinary warning is how a host learns the wrong thing about its own posture.
    assert.include(warnings[0]!, 'A serving process REFUSES')
  })

  test('ROOT 3 OF 2026-11-07: the PROBE loop defers under console like every other refusal here', async ({
    assert,
  }) => {
    // THE DEADLOCK OF 2026-11-04 REOPENED ON A DIFFERENT ROUTE, and the route a host actually walks.
    // `deferRefusalsToDoctorIn('console')` exists, in its own words, because deferring is "the only
    // way the migration that repairs it can run". Five sibling assertions in this function ask it;
    // the probe loop threw DIRECTLY. So a host that adds a per-tenant shared-plane model, writes the
    // migration creating its table and policy, and runs `node ace migration:run` had `ready` derive
    // a relation the migration has not created yet, this loop throw `not-found`, and the command
    // never run. It was unreachable before `f19aa7f` only because the derivation then ran in `boot`,
    // where no host model has registered.
    //
    // THE CATALOG IS INJECTED rather than driven through the db double, because the double echoes
    // back whatever it is asked and is therefore incapable of a `not-found`. That is exactly the
    // state a host is in before its migration runs.
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    const scoped = deriveScopedRelations([FixtureInvoice], driver.protection, 'tenant_id')
    assert.isAbove(scoped.length, 0, 'the fixture host has a derived relation to probe')

    const notFoundCatalog = {
      ...driver.catalog,
      probe: async () => ({ verdictFor: () => ({ kind: 'not-found' as const }) }),
    } as unknown as typeof driver.catalog

    const warnings: string[] = []
    const result = await verifyRowScopeBackstop({
      environment: 'console',
      db: fakeDb({ applied: APPLIED }),
      config: SCHEMA_PG_CONFIG,
      protection: driver.protection,
      catalog: notFoundCatalog,
      scoped,
      warn: (message) => warnings.push(message),
    })

    // IT RETURNED, which is the whole property: before the repair this threw and `migration:run`
    // died inside `Kernel.find()` before the command body ran.
    assert.isDefined(result)
    assert.isAbove(warnings.length, 0, 'the finding travels out as a warning rather than vanishing')
    const deferred = warnings.find((w) => w.includes('did not find it'))
    assert.isDefined(deferred, 'the probe finding itself is what was deferred')
    assert.include(deferred!, 'A serving process REFUSES')
  })

  test('ROOT 3 OF 2026-11-07: and a SERVING process still refuses on that same state', async ({
    assert,
  }) => {
    // The load-bearing half. A deferral that applied everywhere would be a backstop deleted rather
    // than deferred, so the `web` environment has to still throw on exactly the state above.
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    const scoped = deriveScopedRelations([FixtureInvoice], driver.protection, 'tenant_id')
    const notFoundCatalog = {
      ...driver.catalog,
      probe: async () => ({ verdictFor: () => ({ kind: 'not-found' as const }) }),
    } as unknown as typeof driver.catalog

    try {
      await verifyRowScopeBackstop({
        environment: 'web',
        db: fakeDb({ applied: APPLIED }),
        config: SCHEMA_PG_CONFIG,
        protection: driver.protection,
        catalog: notFoundCatalog,
        scoped,
        warn: () => {},
      })
      assert.fail('a serving process must refuse a relation the catalog cannot find')
    } catch (error) {
      assert.include(String((error as Error).message), 'did not find it')
    }
  })

  test('web, test, repl and unknown all still refuse, which is what keeps this suite worth running', async ({
    assert,
  }) => {
    // THE LOAD-BEARING HALF OF THAT VOCABULARY, and the reason it is a case of its own. Every
    // refusal spec in this package runs under the `test` environment, so an exemption one word wider
    // than `console` would leave all of them passing while asserting nothing, which is the inert
    // guard this package spends most of its gates on. If this case ever goes green because the
    // refusal stopped happening, the suite has been disarmed and not fixed.
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    for (const environment of ['web', 'test', 'repl', 'unknown'] as const) {
      await assert.rejects(
        () =>
          verifyRowScopeBackstop({
            environment,
            db: fakeDb(),
            config: CONFIG,
            protection: driver.protection,
            catalog: driver.catalog,
            scoped: [],
            warn: () => {},
          }),
        /derives no relation to protect/
      )
    }
  })

  test('a driver that walls no plane reads no ledger at all', async ({ assert }) => {
    // The `sqlite-memory` shape, asserted positively: with no row-scope plane there is nothing to ask
    // the ledger about, and asking anyway would make every test run open a connection.
    const noWall = {
      tenant: { backstop: 'none', reason: 'no engine' },
      backoffice: { backstop: 'none', reason: 'no engine' },
      central: { backstop: 'none', reason: 'no engine' },
    } as const
    const db = fakeDb()
    const result = await verifyRowScopeBackstop({
      environment: 'web',
      db,
      config: CONFIG,
      protection: noWall,
      // The `sqlite-memory` answer goes with the `sqlite-memory` shape: ISO-06 refuses the pair at
      // registration, so a protection that walls nothing is the only one that may arrive beside it.
      catalog: SQLITE_NO_CATALOG,
      scoped: [],
      warn: () => {},
    })
    assert.lengthOf(db.calls, 0)
    assert.deepEqual([...result.armedPlanes], [])
  })

  test('the schema and the connection are a property of the plane', ({ assert }) => {
    // Two lines rather than one, because the shared plane has its own configurable connection and a
    // host that points it elsewhere would otherwise have its shared relations probed on a connection
    // they are not in. The tenant plane only reaches here under a row-scoping driver, where every
    // tenant's rows are in the central connection and schema.
    assert.equal(schemaOfPlane('backoffice', CONFIG), 'backoffice_schema')
    assert.equal(schemaOfPlane('tenant', CONFIG), 'central_schema')
    assert.equal(connectionOfPlane('backoffice', CONFIG), 'backoffice_conn')
    assert.equal(connectionOfPlane('tenant', CONFIG), 'central_conn')
  })
})

test.group('ISO-05 the per-plane count is observable', (group) => {
  group.each.setup(() => () => __resetProtectedSetForTests())

  test('before boot the family is ABSENT and not a row of zeros', async ({ assert }) => {
    // THE DISTINCTION THIS KEEPS. A scrape in a process that never booted sol has no answer, and
    // three gauges reading zero would publish "no relation is protected" as a measurement nobody
    // made. That conflation is the R6 shape this bundle counts 39 times in the old core.
    //
    // IT OBSERVES A FRESH MODULE AND NOT A RESET ONE, and mutant M24 is the reason. That mutant
    // changes the module-level `report` binding's INITIAL value to a row of zeros, which is exactly
    // the defect, and it SURVIVED: this test used to call `__resetProtectedSetForTests()` first,
    // which assigns `undefined` over whatever the initial value was, so the witness destroyed the
    // state it meant to observe. A cache-busting specifier gives a second instance of the module
    // with its own initialisation, which is the only way to watch an initial value from inside a
    // process that has already imported it.
    // The specifier is a variable because tsc cannot resolve one carrying a query string, which is
    // the same reason `isolation_protected_set.spec.ts` imports the model scan through one.
    const freshSpecifier =
      '../../../../src/isolation/unpublished/protected_set_report.js?iso05-initial'
    const fresh = (await import(freshSpecifier)) as { protectedSetReport: () => unknown }
    assert.isUndefined(
      fresh.protectedSetReport(),
      'a module that has recorded nothing answers `undefined`, not a row of zeros'
    )

    // The reset path is asserted too, because it is what every other test in this file relies on.
    __resetProtectedSetForTests()
    assert.isUndefined(protectedSetReport())
    const rendered = renderPrometheus({
      tenantsTotal: 0,
      tenantsByStatus: {},
      circuits: {},
      queues: [],
      uptimeSeconds: 1,
    })
    assert.notInclude(rendered, RLS_PROTECTED_SET_GAUGE.relations)
  })

  test('after boot every plane is emitted, zeros included', ({ assert }) => {
    // The other half: a count of zero on an ARMED plane and a count of zero on a plane nobody walls
    // are different states, and the whole reason the family exists is that they used to be one
    // silence. So the rows are emitted for all three planes rather than only the interesting ones.
    recordProtectedSet({
      armedPlanes: ['backoffice'],
      unarmedPlanes: ['tenant'],
      relations: [],
      countByPlane: new Map([
        ['tenant', 0],
        ['backoffice', 2],
        ['central', 0],
      ]),
    })
    const report = protectedSetReport()
    assert.isDefined(report)
    // Narrowed before it is spread into the snapshot: `exactOptionalPropertyTypes` refuses an
    // `undefined` where the field is optional-but-defined, which is the same distinction the
    // collector binds to a const for.
    if (report === undefined) return
    const rendered = renderPrometheus({
      tenantsTotal: 0,
      tenantsByStatus: {},
      circuits: {},
      queues: [],
      uptimeSeconds: 1,
      rlsProtectedSet: report,
    })
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.relations}{plane="backoffice"} 2`)
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.relations}{plane="tenant"} 0`)
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.relations}{plane="central"} 0`)
    // The pair an operator alerts on: a plane walled by a row predicate whose policies were never
    // created reads `row_scope 1, armed 0`.
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.rowScope}{plane="tenant"} 1`)
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.armed}{plane="tenant"} 0`)
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.armed}{plane="backoffice"} 1`)
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.rowScope}{plane="central"} 0`)
  })
})

test.group('ISO-05 teardown reads the derivation too', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    const registered = [...modelRegistry]
    // THE FULL CLEAR AND NOT THE RESET, chosen 2026-11-05 and the distinction is this group's whole
    // fixture. Every test here is about what the derivation answers over a model set this group
    // controls exactly, and the first one is about the refusal that meets an EMPTY answer. Sol now
    // registers two models of its own by module evaluation, so the ordinary reset keeps them and the
    // derived set is never empty; the state this group refuses would have become unbuildable and the
    // guard unwitnessed. `model_registry_seam.ts` carries why the artificial state gets a function of
    // its own rather than the reset being widened back.
    __clearModelRegistryForTests()
    return () => {
      __resetConfigForTests()
      __clearModelRegistryForTests()
      for (const model of registered) modelRegistry.add(model)
    }
  })

  test('an empty derived set REFUSES rather than reporting a silent success', async ({
    assert,
  }) => {
    // THE POSTURE CHANGE THE USER TOOK ON 2026-11-02, and the line it replaces is
    // `if (this.#scopedTables.length === 0) return`. An unconfigured host destroyed a tenant,
    // reported success and kept every row: the absence of a list MEANT "this tenant has no rows",
    // which is an absence folded into a successful return. The registry is emptied by this group's
    // setup, so this is exactly that host.
    const driver = new RowScopePgDriver({ centralConnectionName: 'central_conn' })
    const tenant = { id: 'ten-1' } as unknown as TenantModelContract
    await assert.rejects(() => driver.destroy(tenant), /Refusing to destroy tenant "ten-1"/)
    await assert.rejects(() => driver.destroy(tenant), /derived NONE from the registered models/)
  })

  test('keepData still returns before the derivation is consulted', async ({ assert }) => {
    // The recycle-bin path, which must stay reachable on a host with no registered model: it deletes
    // nothing by definition, so refusing it would refuse an operation that was always a no-op.
    const driver = new RowScopePgDriver({ centralConnectionName: 'central_conn' })
    const tenant = { id: 'ten-1' } as unknown as TenantModelContract
    await assert.doesNotReject(() => driver.destroy(tenant, { keepData: true }))
  })

  test('with models registered it deletes per relation, each by its own column', async ({
    assert,
  }) => {
    // THE POSITIVE HALF, AND IT DRIVES `destroy` RATHER THAN ITS SUBJECT. The first version of this
    // test asserted what `deriveScopedRelations` returns and stopped there, and mutant M26, a filter
    // that empties teardown's subject, was killed only by `tsc` and for an unrelated reason: nothing
    // in the suite reached `destroy`'s body, because the body resolves the real Lucid service. So the
    // one path that DELETES a tenant's rows had its subject witnessed and its use of that subject
    // not, which is the shape `00-foundation.md` calls a guard nobody has watched fail.
    //
    // Two relations with two different tenant columns, because `FixtureInvoice` declares
    // `owner_tenant_id`: a teardown that hardwired `tenant_id` would report success and leave every
    // destroyed tenant's invoices in the shared table.
    registerModel(FixtureInvoice)
    registerModel(FixtureLedgerEntry)

    const deletes: { relation: string; column: string; value: unknown }[] = []
    __setRowScopeLucidForTests(async () => ({
      db: {
        connection: () => ({
          from: (relation: string) => ({
            where: (column: string, value: unknown) => ({
              delete: async () => void deletes.push({ relation, column, value }),
            }),
          }),
        }),
      },
    }))
    try {
      const driver = new RowScopePgDriver({ centralConnectionName: 'central_conn' })
      await driver.destroy({ id: 'ten-7' } as unknown as TenantModelContract)
      assert.deepEqual(
        deletes.sort((a, b) => a.relation.localeCompare(b.relation)),
        [
          { relation: 'fixture_invoices', column: 'owner_tenant_id', value: 'ten-7' },
          { relation: 'fixture_ledger_entries', column: 'tenant_id', value: 'ten-7' },
        ],
        'one DELETE per derived relation, each on the column that relation declared'
      )
    } finally {
      __setRowScopeLucidForTests()
    }
  })

  test('a teardown subject that was filtered to nothing refuses instead of deleting nothing', async ({
    assert,
  }) => {
    // M26 STATED AS A BEHAVIOUR. Teardown reads the UNFILTERED derivation on purpose: whether the
    // host armed row-level security has nothing to do with whether a destroyed tenant's rows exist,
    // so narrowing this subject by the applied-migration ledger would mean a host that never ran the
    // migration silently retains every destroyed tenant's data. Any filter that empties the subject
    // comes out here as the refusal rather than as a successful no-op, which is what makes the
    // emptiness answerable at all.
    const deletes: string[] = []
    __setRowScopeLucidForTests(async () => ({
      db: {
        connection: () => ({
          from: (relation: string) => ({
            where: () => ({ delete: async () => void deletes.push(relation) }),
          }),
        }),
      },
    }))
    try {
      const driver = new RowScopePgDriver({ centralConnectionName: 'central_conn' })
      // The registry is empty for the duration of this group, which is that host exactly.
      await assert.rejects(
        () => driver.destroy({ id: 'ten-7' } as unknown as TenantModelContract),
        /derived NONE from the registered models/
      )
      assert.lengthOf(deletes, 0, 'and it issues no DELETE on the way to refusing')
    } finally {
      __setRowScopeLucidForTests()
    }
  })
})

/**
 * ISO-17's boot block, which had no unit witness at all until 2026-11-04.
 *
 * WHY IT IS HERE AND NOT IN `tenant_keys.spec.ts`. That file drives the decider, which is a pure
 * function of rows: it pins the vocabulary, the throw on an undeclared kind and the shape of the
 * subject. What it cannot reach is the three decisions the BOOT makes around it, and each of them is a
 * line somebody could change without a single case going red: whether a refusing finding actually
 * refuses, whether the read happens once per plane with that plane's own schema, and whether the
 * subject is the unfiltered derived set or the one the applied backstop migration filtered. The third
 * is the one ISO-17 spends a paragraph on, because a host that declined its row policies under
 * `acknowledgeNoBackofficeBackstop` declined POLICIES and did not thereby decline referential
 * integrity.
 */
test.group('ISO-17 the boot read, its refusal and its subject', () => {
  const driver = new RowScopePgDriver({ centralConnectionName: 'central_conn' })
  const scopedOf = (models: readonly unknown[]) =>
    deriveScopedRelations(models, driver.protection, 'tenant_id')

  const run = (
    db: ReturnType<typeof fakeDb>,
    scoped: ReturnType<typeof scopedOf>,
    warn: (message: string) => void = () => {}
  ) =>
    verifyRowScopeBackstop({
      environment: 'web',
      db,
      config: CONFIG,
      protection: driver.protection,
      catalog: driver.catalog,
      scoped,
      warn,
    })

  test('a refusing finding refuses the boot, naming the kind and the constraint', async ({
    assert,
  }) => {
    const db = fakeDb({
      referenceFindings: [
        { finding: 'reference-without-tenant', obj: 'invoices_customer_id_fkey' },
      ],
    })
    try {
      await run(db, scopedOf([FixtureOrder, FixtureInvoice]))
      assert.fail('the boot should have been refused')
    } catch (error) {
      const message = String((error as Error).message)
      assert.include(message, 'reference-without-tenant')
      assert.include(message, 'invoices_customer_id_fkey')
      // The repair, because a refusal an operator cannot act on is one they route around. The staged
      // path and its three steps are ISO-17's, and the widest lock is the last one.
      assert.include(message, 'NOT VALID')
      assert.include(message, 'REFERENCES parent (tenant_column, id)')
      // And it names the flag, which every sibling refusal in this bundle already did and this one
      // did not, because the flag did not exist. Discipline rule 7.
      assert.include(message, 'acknowledgeUnkeyedTenantReferences')
    }
  })

  test('the decline flag admits the boot and prices what the host keeps', async ({ assert }) => {
    // ISO-17'S FLAG, SPECIFIED BY `06-isolation.md` AND LANDED BY NOTHING UNTIL 2026-11-04. That
    // document says its own design round added this flag and the ace-command exemption together
    // "after measuring that without them it is a deadlock", and the closing round measured that
    // neither arrived: the name appeared in four documents and in no source file. A fleet with one
    // ordinary single-column foreign key between two per-tenant relations, which is what
    // `table.foreign('x').references('y.id')` produces, could not boot and could not migrate.
    //
    // It is a POSTURE and admits no entries, which is the shape the design chose over the
    // per-constraint exception list an earlier pass wrote and its own panel withdrew.
    const declined = {
      ...CONFIG,
      isolation: {
        driver: 'rowscope-pg',
        rowScopeColumn: 'tenant_id',
        acknowledgeUnkeyedTenantReferences: true,
      },
    } as unknown as MultitenancyConfig
    const warnings: string[] = []
    const db = fakeDb({
      referenceFindings: [
        { finding: 'reference-without-tenant', obj: 'invoices_customer_id_fkey' },
      ],
    })
    await verifyRowScopeBackstop({
      environment: 'web',
      db,
      config: declined,
      protection: driver.protection,
      catalog: driver.catalog,
      scoped: scopedOf([FixtureOrder, FixtureInvoice]),
      warn: (message) => warnings.push(message),
    })
    assert.lengthOf(warnings, 1)
    assert.include(warnings[0]!, 'acknowledgeUnkeyedTenantReferences')
    // It PRICES the posture rather than reading as a clean boot: what the host keeps is a set of
    // reads available to request-path code inside one tenant's claim with no session in existence.
    assert.include(warnings[0]!, 'no platform session in existence')
  })

  test('and an ace command is not refused by a reference finding either', async ({ assert }) => {
    // The same exemption as ISO-05's, on ISO-17's refusal, which is the one `06-isolation.md`
    // actually specified it for. Without it the staged repair the refusal prints, three migrations,
    // cannot be applied by the host that needs it.
    const warnings: string[] = []
    const db = fakeDb({
      referenceFindings: [
        { finding: 'reference-without-tenant', obj: 'invoices_customer_id_fkey' },
      ],
    })
    await verifyRowScopeBackstop({
      environment: 'console',
      db,
      config: CONFIG,
      protection: driver.protection,
      catalog: driver.catalog,
      scoped: scopedOf([FixtureOrder, FixtureInvoice]),
      warn: (message) => warnings.push(message),
    })
    assert.isAtLeast(warnings.length, 1)
    assert.include(warnings[0]!, 'reference-without-tenant')
    assert.include(warnings[0]!, 'A serving process REFUSES')
  })

  test('and a reporting finding WARNS while the boot proceeds', async ({ assert }) => {
    // Fourteen of the sixteen kinds are lines rather than refusals, and the split is read off the
    // vocabulary. Every one of them is a shape a host can hold on purpose, like a deliberately
    // fleet-wide idempotency key, or cannot repair at all, like the unique constraint a partitioned
    // parent refuses outright.
    const warnings: string[] = []
    const db = fakeDb({
      referenceFindings: [{ finding: 'unique-key-fleet-wide', obj: 'invoices_number_key' }],
    })
    await run(db, scopedOf([FixtureOrder, FixtureInvoice]), (message) => warnings.push(message))
    assert.isTrue(
      warnings.some(
        (w) => w.includes('unique-key-fleet-wide') && w.includes('invoices_number_key')
      ),
      JSON.stringify(warnings)
    )
  })

  test('the derivation runs once per plane, with that plane own schema', async ({ assert }) => {
    // One read for both planes would pass the shared plane's schema with the tenant plane's
    // relations, and the statement resolves a declared name against a SCHEMA: every one of them would
    // resolve to NULL, which the derivation reports rather than refusing. That is this whole
    // invariant answering green on a host that has the defect, which is the same failure its own
    // closing round measured about `search_path`.
    const db = fakeDb()
    const scoped = scopedOf([FixtureOrder, FixtureInvoice])
    await run(db, scoped)
    const reads = db.calls.filter((call) =>
      call.sql.includes('AS sol_declared(relname, tenant_col, tenant_null)')
    )
    assert.lengthOf(reads, 2)
    assert.deepEqual(
      reads.map((call) => call.bindings[0]).sort(),
      [CONFIG.backofficeSchemaName, CONFIG.centralSchemaName].sort()
    )
    // And on the plane's own connection, for the same reason: a catalog read on another connection
    // answers about another database.
    assert.deepEqual(
      reads.map((call) => call.connection).sort(),
      [CONFIG.backofficeConnectionName, CONFIG.centralConnectionName].sort()
    )

    // EACH READ CARRIES ITS OWN PLANE'S RELATIONS AND NOT THE WHOLE SET, which is the half the first
    // version of this case missed and a mutant found. Collapsing the per-plane filter leaves the
    // COUNT at two and the SCHEMAS right, so every assertion above still passes while each read is
    // handed the other plane's relations too: those resolve to NULL against the wrong schema, the
    // derivation reports them as `declared-relation-missing` rather than refusing, and the real
    // references never get judged. The count and the schema are not the property; the PAIRING is.
    for (const read of reads) {
      const plane = read.bindings[0] === CONFIG.backofficeSchemaName ? 'backoffice' : 'tenant'
      const expected = scoped
        .filter((relation) => relation.plane === plane)
        .map((relation) => relation.relation)
        .sort()
      assert.deepEqual(
        [...(read.bindings[1] as string[])].sort(),
        expected,
        `the ${plane} read was handed ${JSON.stringify(read.bindings[1])}`
      )
      assert.isAbove(expected.length, 0, `the fixture gives ${plane} no relation to pair`)
    }
  })

  test('A HOST THAT DECLINED THE BACKSTOP IS STILL READ, which is the paragraph ISO-17 spends', async ({
    assert,
  }) => {
    // The scenario the invariant names, and the first version of this case tested the wrong host.
    // "No migration applied" is a host ISO-05 refuses outright, so ISO-17 not reading it is moot: it
    // does not boot either way. The host that MATTERS is the one that set
    // `acknowledgeNoBackofficeBackstop` and therefore BOOTS with no row policies on its shared plane,
    // because it declined POLICIES and did not thereby decline referential integrity. One boolean
    // waiving a second guarantee is the conflation section 7's decision 13 spent a pass undoing, and
    // what keeps them apart in code is one identifier: `scoped` and not `relations`, the latter being
    // `scoped` filtered by the armed planes. Nothing but this case notices if it changes.
    const schemaDriver = new SchemaPgDriver()
    const scoped = deriveScopedRelations([FixtureInvoice], schemaDriver.protection, 'tenant_id')
    const db = fakeDb({ applied: [] })
    await verifyRowScopeBackstop({
      environment: 'web',
      db,
      config: { ...SCHEMA_PG_CONFIG, acknowledgeNoBackofficeBackstop: true },
      protection: schemaDriver.protection,
      catalog: schemaDriver.catalog,
      scoped,
      warn: () => {},
    })
    const reads = db.calls.filter((call) =>
      call.sql.includes('AS sol_declared(relname, tenant_col, tenant_null)')
    )
    assert.isAbove(reads.length, 0, 'ISO-17 read nothing on a host that declined its row policies')
    const named = reads.flatMap((call) => call.bindings[1] as string[])
    for (const relation of scoped) {
      assert.include(named, relation.relation)
    }
  })
})
