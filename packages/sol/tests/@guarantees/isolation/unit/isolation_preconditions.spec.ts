import { test } from '@japa/runner'
import { answerIso15 } from '../../../helpers/iso15_facts.js'
import IsolationDriverRegistry from '../../../../src/isolation/registry.js'
import { ISOLATION_CONTRACT_VERSION } from '../../../../src/isolation/driver.js'
import {
  PG_CATALOG,
  SQLITE_NO_CATALOG,
  type EngineCatalog,
} from '../../../../src/isolation/engine_catalog.js'
import { DRIVER_CATALOG } from '../../../../src/isolation/unpublished/driver_catalog.js'
import { BUILT_IN_ISOLATION_DRIVERS } from '../../../../src/isolation/unpublished/built_in_drivers.js'
import { assertDriverCatalog } from '../../../../src/isolation/unpublished/validate_driver_protection.js'
import { assertIsolationPreconditions } from '../../../../src/isolation/isolation_preconditions.js'
import { __setIsolationPreconditionDepsForTests } from '../../../../src/isolation/unpublished/isolation_precondition_seam.js'
import { probeRlsCatalog } from '../../../../src/isolation/rls_boot_probe.js'
import { deriveScopedRelations } from '../../../../src/isolation/unpublished/derive_protected_relations.js'
import { PLANE_ROW_SCOPE } from '../../../../src/isolation/plane_row_scope.js'
import {
  protectedSetReport,
  __resetProtectedSetForTests,
} from '../../../../src/isolation/unpublished/protected_set_report.js'
import SchemaPgDriver from '../../../../src/isolation/unpublished/schema_pg_driver.js'
import DatabasePgDriver from '../../../../src/isolation/unpublished/database_pg_driver.js'
import RowScopePgDriver from '../../../../src/isolation/unpublished/rowscope_pg_driver.js'
import SqliteMemoryDriver from '../../../../src/isolation/unpublished/sqlite_memory_driver.js'
import { ISOLATION_DRIVERS } from '../../../../src/types/contracts.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import { FixtureInvoice } from '../../../fixtures/models/declared_models.js'

/**
 * ISO-06: the probe's trigger is the derived set and the driver's own declaration, never a name.
 *
 * THE DECISIVE CASE IN THIS FILE IS THE POSITIVE ONE and ISO-06 says so in those words: "a spec that
 * only asserts the probe throws on a bad catalog stays green in a build where nothing calls the probe,
 * which is the state core is in". So the group below drives `assertIsolationPreconditions` over a
 * `schema-pg` fixture, this package's headline topology and the one for which the carried provider
 * never ran the probe at all, and asserts that it RAN and that the verdict for a relation with its
 * policy in place came back protected. A probe handed the wrong schema, or one that answers not-found
 * for everything, fails that case rather than passing as a boot failure that looks like the red one.
 */

const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_schema',
  backofficeConnectionName: 'backoffice_conn',
  backofficeSchemaName: 'backoffice_schema',
  isolation: { driver: 'schema-pg', rowScopeColumn: 'tenant_id' },
} as unknown as MultitenancyConfig

/** The shared plane's migration as the host's ledger actually spells it, with the stub's timestamp. */
const BACKOFFICE_APPLIED = `database/migrations/1700000000002_${PLANE_ROW_SCOPE.backoffice.installedBy}`

/**
 * A stand-in Lucid that answers the ledger read and the catalog read, and records every call.
 *
 * `policies` is what the catalog says about each relation it is asked for. The default is a relation
 * fully protected under the plane the schema binding names, so a test that wants the red case spoils
 * exactly one thing and the rest of the run is the same.
 */
function fakeDb(options: { applied?: string[]; protect?: boolean } = {}) {
  const calls: { connection: string; sql: string; bindings: unknown[] }[] = []
  const applied = options.applied ?? [BACKOFFICE_APPLIED]
  const protect = options.protect ?? true
  return {
    calls,
    // THE FILTER IS `relrowsecurity` AND NOT `pg_class`, which ISO-15 forced and is worth the line.
    // ISO-15's layer-one statement names `pg_class` too, in the subqueries that read each relation's
    // owner, so once that read landed behind the same choke this counter answered three where the
    // catalog probe had run once. `relrowsecurity` is projected by ISO-08's declaration and by
    // nothing else, so it counts the probe and only the probe.
    probes: () => calls.filter((call) => call.sql.includes('relrowsecurity')),
    connection(name: string) {
      return {
        async rawQuery(sql: string, bindings: unknown[] = []) {
          calls.push({ connection: name, sql, bindings })
          // ISO-15's reads, answered as the host its own invariant requires: layer one clean and each
          // axis its recorded set. It is chained FIRST and returns `undefined` for everything else,
          // so a statement neither side recognises still falls through to the branches below rather
          // than becoming an empty result that reads like a clean answer.
          const iso15 = answerIso15(sql, bindings)
          if (iso15) return iso15
          if (sql.includes('information_schema.tables')) {
            return { rows: applied.length > 0 ? [{ name: 'adonis_schema' }] : [] }
          }
          if (sql.includes('adonis_schema')) return { rows: applied.map((n) => ({ name: n })) }
          if (sql.includes('pg_has_role')) return { rows: [{ rolname: 'app_user' }] }
          // ISO-07 put the relation KINDS in front of the relation names, because the kinds
          // stopped being the literal `'r'` and became a bound parameter.
          const asked = (bindings[3] as string[]) ?? []
          const guc =
            bindings[1] === CONFIG.backofficeSchemaName
              ? PLANE_ROW_SCOPE.backoffice.guc
              : PLANE_ROW_SCOPE.tenant.guc
          return {
            rows: asked.map((relation) => ({
              relation,
              rowSecurity: protect,
              forceRowSecurity: protect,
              policyCount: protect ? 1 : 0,
              scopeColumnNotNull: protect,
              // ISO-08's eighth field, and it stays TRUE in the unprotected arm on purpose. The
              // defect this fixture plants is "the migration did not run", not "the model names a
              // column the relation has not got": a relation whose tenant column is absent is a
              // different refusal, with a different sentence for the operator, and ISO-14's own
              // spec is where that one is driven.
              scopeColumnPresent: true,
              policyRoles: protect ? [{ policy: 'tenant_isolation', roles: ['public'] }] : [],
              policyQuals: protect
                ? [
                    {
                      policy: 'tenant_isolation',
                      qualifier: `(tenant_id = nullif(current_setting('${guc}'::text, true), ''::text))`,
                      check: null,
                    },
                  ]
                : [],
            })),
          }
        },
      }
    },
  }
}

function driverWith(catalog: unknown, protection?: unknown): never {
  return {
    name: 'host-pg',
    contractVersion: ISOLATION_CONTRACT_VERSION,
    tableLocation: () => ({ kind: 'connection', connectionName: 'c' }),
    protection:
      protection ??
      ({
        tenant: { backstop: 'none', reason: 'a stub with no engine behind it' },
        backoffice: { backstop: 'none', reason: 'a stub with no engine behind it' },
        central: { backstop: 'none', reason: 'a stub with no engine behind it' },
      } as const),
    catalog,
  } as never
}

test.group('ISO-06 the catalogue over the closed driver set', () => {
  test('DRIVER_CATALOG is total over ISOLATION_DRIVERS and carries nothing else', ({ assert }) => {
    // The compile error is the real mechanism, since the record is keyed on the tuple. This is the
    // runtime half of the same tie, and it is what says the tuple and the record did not drift in
    // the one direction a `Record` cannot see: a key present in both with nothing behind it.
    assert.sameMembers(Object.keys(DRIVER_CATALOG), [...ISOLATION_DRIVERS])
    for (const name of ISOLATION_DRIVERS) assert.isObject(DRIVER_CATALOG[name])
  })

  test('the tuple and the built-in factory map are the same four names', ({ assert }) => {
    // They used to be two spellings of one fact, this tuple having been written out inside
    // `IsolationDriverName` while the factory map was keyed `Record<string, ...>`. A name in one and
    // not the other compiled.
    assert.sameMembers(Object.keys(BUILT_IN_ISOLATION_DRIVERS), [...ISOLATION_DRIVERS])
  })

  test("each entry IS the driver's own declaration and not a second statement of it", ({
    assert,
  }) => {
    // WHAT THIS CAN AND CANNOT SEE, corrected by the campaign of 2026-11-02 after this comment
    // claimed more than it had. It asserts that the record's value and the driver's member are the
    // same object, which rules out a record that computed or copied its entries. It does NOT rule
    // out the record naming the shared const directly, `'schema-pg': PG_CATALOG`, because the
    // driver's own declaration IS that const: the two are the same object and no runtime assertion
    // can tell them apart. Mutant M10 is exactly that and it survived all three oracles. ISO-06's
    // "never a second statement" is a property of the SOURCE, so rule 6 of
    // `check-rls-probe-choke.mjs` is what holds it, and this test holds the half it can.
    assert.strictEqual(DRIVER_CATALOG['schema-pg'], new SchemaPgDriver({}).catalog)
    assert.strictEqual(DRIVER_CATALOG['database-pg'], new DatabasePgDriver({}).catalog)
    assert.strictEqual(
      DRIVER_CATALOG['rowscope-pg'],
      new RowScopePgDriver({ centralConnectionName: 'c' }).catalog
    )
    assert.strictEqual(DRIVER_CATALOG['sqlite-memory'], new SqliteMemoryDriver().catalog)
  })

  test('the pg drivers answer with the published probe, and the test driver with a reason', ({
    assert,
  }) => {
    // ISO-06's altitude is that "publication removes the reason" for a satellite to write a second
    // probe, and this is that claim at the one place sol can hold it: the reader the drivers declare
    // IS the published function and not a copy of it.
    for (const catalog of [DRIVER_CATALOG['schema-pg'], DRIVER_CATALOG['rowscope-pg']]) {
      assert.equal(catalog.catalog, 'engine')
      if (catalog.catalog === 'engine') assert.strictEqual(catalog.probe, probeRlsCatalog)
    }
    const none = DRIVER_CATALOG['sqlite-memory']
    assert.equal(none.catalog, 'none')
    if (none.catalog === 'none') assert.match(none.reason, /no PostgreSQL catalog/)
  })
})

test.group('ISO-06 a driver the compiler never saw answers the same question', () => {
  test('a driver with no catalog member is refused at registration', ({ assert }) => {
    const registry = new IsolationDriverRegistry()
    assert.throws(() => registry.register(driverWith(undefined)), /declares no catalog answer/)
  })

  test("an 'engine' answer with no probe is refused", ({ assert }) => {
    const registry = new IsolationDriverRegistry()
    assert.throws(
      () => registry.register(driverWith({ catalog: 'engine' })),
      /with no probe function/
    )
  })

  test("a 'none' answer with no reason is refused, on the same footing ISO-05 put it", ({
    assert,
  }) => {
    const registry = new IsolationDriverRegistry()
    assert.throws(() => registry.register(driverWith({ catalog: 'none' })), /with no reason/)
  })

  test('a third word outside the vocabulary is refused', ({ assert }) => {
    const registry = new IsolationDriverRegistry()
    assert.throws(
      () => registry.register(driverWith({ catalog: 'maybe' })),
      /neither 'engine' nor 'none'/
    )
  })

  test('row-scope beside a catalog of none is refused naming BOTH halves', ({ assert }) => {
    // THE PAIR, which neither member can state alone and which ISO-06 calls unconfigurable. A plane
    // walled by a row predicate whose engine cannot be questioned is the state where the wall reads
    // identically whether its policy was installed or not. There is no acknowledgement flag and
    // ISO-06 says why: no host can be in it, since a driver with no reader declares no row-scope
    // plane, so an earlier version's `acceptNoEngineBackstop` would have reported on nothing.
    const walled = {
      tenant: { backstop: 'none', reason: 'walled by its schema' },
      backoffice: { backstop: 'row-scope' },
      central: { backstop: 'none', reason: 'no per-tenant rows' },
    } as const
    const registry = new IsolationDriverRegistry()
    assert.throws(
      () => registry.register(driverWith(SQLITE_NO_CATALOG, walled)),
      /"backoffice" plane\(s\) and \{ catalog: 'none'/
    )
  })

  test('and every shipped driver passes the same check, which is the null mutant', ({ assert }) => {
    // The check runs on sol's own drivers at every boot, so a check that refused one of them would
    // make the package unbootable. Asserting it here keeps the refusals above from being tuned until
    // only a stub passes.
    for (const driver of [
      new SchemaPgDriver({ templateConnectionName: 'tenant' }),
      new DatabasePgDriver({ templateConnectionName: 'tenant' }),
      new RowScopePgDriver({ centralConnectionName: 'central' }),
      new SqliteMemoryDriver(),
    ]) {
      assert.doesNotThrow(() => assertDriverCatalog(driver), driver.name)
    }
  })
})

test.group('ISO-06 the choke runs the probe for a schema-pg host', (group) => {
  group.each.setup(() => {
    __resetProtectedSetForTests()
    return () => {
      __setIsolationPreconditionDepsForTests(undefined)
      __resetProtectedSetForTests()
    }
  })

  /** The per-plane row the choke recorded, which is the only place its findings are readable. */
  const recorded = (plane: string) => protectedSetReport()?.find((row) => row.plane === plane)

  const schemaPgSetup = (
    options: Parameters<typeof fakeDb>[0] = {},
    // ISO-09's flag arrives through the configuration this choke reads, so the one case that needs
    // it overrides here rather than reaching for a second setup function.
    configOverrides: Partial<MultitenancyConfig> = {}
  ) => {
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    const db = fakeDb(options)
    const relations = deriveScopedRelations([FixtureInvoice], driver.protection, 'tenant_id')
    __setIsolationPreconditionDepsForTests({
      environment: 'web',
      db: db as never,
      config: { ...CONFIG, ...configOverrides },
      protection: driver.protection,
      catalog: driver.catalog,
    })
    return { db, relations }
  }

  test('THE CASE CORE WOULD PASS TODAY: the probe runs and the verdict is positive', async ({
    assert,
  }) => {
    // This is ISO-06's null mutant and it is not optional. Under the carried provider the probe ran
    // behind `choice === 'rowscope-pg' && config.isolation.rowScopeRls === true`, so for a
    // `schema-pg` host, the package's headline topology, it never ran: a host that applied the
    // backoffice backstop and declared per-tenant models on the shared plane had neither half
    // checked. Here the driver is `schema-pg`, the configuration carries no flag at all, and the
    // probe runs because the derived set is non-empty and the driver says it can answer.
    const { db, relations } = schemaPgSetup()
    assert.isNotEmpty(relations)

    const result = await assertIsolationPreconditions(relations)
    assert.isEmpty(result.warnings)

    // WHAT THE CHOKE FOUND IS READ OFF THE RECORDING, which is also what makes the recording
    // reachable rather than merely written: ISO-05's `recordProtectedSet` moved inside the choke on
    // this change, because the result type it takes is declared in `unpublished/` and ABI-08 refuses
    // an unpublished type reachable from a published signature. Delete that call and this goes red.
    assert.isTrue(recorded('backoffice')?.armed)
    assert.equal(recorded('backoffice')?.relations, relations.length)
    assert.isFalse(recorded('tenant')?.armed)
    assert.isFalse(recorded('central')?.armed)
    // THE PROBE ACTUALLY EXECUTED, which is the reachability half: a spec that only asserted the
    // refusal would stay green in a build where nothing calls the probe at all.
    const probes = db.probes()
    assert.lengthOf(probes, 1)
    // And it was handed the SHARED plane's schema and connection, not the central ones. A probe
    // handed the wrong schema answers not-found for everything, which would have failed as a boot
    // refusal looking exactly like the red case below.
    assert.equal(probes[0]?.connection, CONFIG.backofficeConnectionName)
    assert.equal(probes[0]?.bindings[1], CONFIG.backofficeSchemaName)
  })

  test('and the same host with the policy dropped fails the boot', async ({ assert }) => {
    // The red case, which is only worth anything beside the green one above.
    const { relations } = schemaPgSetup({ protect: false })
    await assert.rejects(
      () => assertIsolationPreconditions(relations),
      /ROW LEVEL SECURITY is not ENABLED/
    )
  })

  test('no flag and no driver name can switch it off', async ({ assert }) => {
    // `isolation.rowScopeRls` is gone and `isolation.rowScopeTables` with it, so there is no field
    // to set. What is asserted here is the other half: the configuration this choke reads carries
    // neither, and the trigger it does read is the derived set.
    const { db, relations } = schemaPgSetup()
    await assertIsolationPreconditions(relations)
    // THE COMPILER IS THE ASSERTION FOR THE TWO FIELDS. Reading my own fixture object back would
    // have tested the fixture; what matters is that `IsolationConfig` no longer HAS either field, so
    // a host that sets one does not typecheck and sol has nothing to read. ISO-05 deleted them and
    // these two lines are what notices if either comes back.
    // @ts-expect-error ISO-05 deleted `isolation.rowScopeRls`; this line is red if it returns.
    void CONFIG.isolation?.rowScopeRls
    // @ts-expect-error ISO-05 deleted `isolation.rowScopeTables`; this line is red if it returns.
    void CONFIG.isolation?.rowScopeTables
    assert.lengthOf(db.probes(), 1)
  })

  test('a plane whose migration the ledger lacks refuses THROUGH the choke', async ({ assert }) => {
    // ISO-09'S DEFAULT INSTALL REACHED THROUGH ISO-06'S CHOKE, and this test asserted a WARNING
    // until ISO-09 landed. What it holds now is that the refusal travels through the one call the
    // provider makes: the choke is where every boot-time isolation precondition is asserted, so a
    // precondition added by a later invariant is a line in that function rather than a second
    // unconditional statement somebody has to remember to add to the provider.
    const { db, relations } = schemaPgSetup({ applied: [] })
    try {
      await assertIsolationPreconditions(relations)
      assert.fail('the choke should have refused')
    } catch (error) {
      assert.include(String((error as Error).message), PLANE_ROW_SCOPE.backoffice.installedBy)
    }
    // NOTHING WAS PROBED, which is the same honest skip as before and is worth keeping asserted: the
    // policies are not there, so there is nothing to find, and the refusal is about the migration
    // rather than about a probe that came back empty.
    assert.lengthOf(db.probes(), 0)
  })

  test('with the flag set the choke returns the warning as DATA, not an emission', async ({
    assert,
  }) => {
    // The half that survives of the test this replaced, and the reason it is still worth a case:
    // `assertIsolationPreconditions` takes ONE argument, so the provider's deferred logger sink
    // cannot travel into it and the warnings have to come back as values. ISO-06 requires the single
    // argument and this is what notices if the warning ever becomes an emission from inside the
    // choke. The text has not moved from where ISO-05 wrote it.
    const { db, relations } = schemaPgSetup(
      { applied: [] },
      { acknowledgeNoBackofficeBackstop: true }
    )
    const result = await assertIsolationPreconditions(relations)
    assert.isFalse(recorded('backoffice')?.armed)
    assert.isNotEmpty(result.warnings)
    assert.isTrue(result.warnings.some((w) => w.includes(PLANE_ROW_SCOPE.backoffice.installedBy)))
    assert.isTrue(result.warnings.some((w) => w.includes('acknowledgeNoBackofficeBackstop')))
    assert.lengthOf(db.probes(), 0)
  })

  test("a HOST driver's own reader is the one that runs, not sol's function", async ({
    assert,
  }) => {
    // THE MUTANT THIS EXISTS FOR writes `probeRlsCatalog(...)` back into the verifier in place of
    // `catalog.probe(...)`. Behaviour on every shipped driver is identical, because all three pg
    // drivers declare sol's own published probe as their reader, so no fixture built out of them can
    // tell the two apart and the identity assertions further up pass either way. What it breaks is
    // the only case that matters for a member whose whole purpose is that a host can answer for
    // itself: a driver that brought its own reader has it ignored, silently, and sol questions the
    // catalog in the way sol would rather than in the way that driver said its engine must be asked.
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    const asked: { schema: string; relations: string[] }[] = []
    // ISO-07 MADE THIS RETURN A REPORT and the fixture follows: a host reader answers with a total
    // `verdictFor` and not with an array, so there is no collection here whose emptiness a caller
    // could read as a pass either.
    const hostCatalog: EngineCatalog = {
      catalog: 'engine',
      probe: async (_db, _connection, schema, relations, _column, _relkinds) => {
        asked.push({ schema, relations: [...relations] })
        const held = new Set(relations)
        return {
          verdictFor: (relation) =>
            held.has(relation.relation)
              ? {
                  kind: 'protected',
                  row: {
                    relation: relation.relation,
                    rowSecurity: true,
                    forceRowSecurity: true,
                    policyCount: 1,
                    scopeColumnNotNull: true,
                    scopeColumnPresent: true,
                    policyRoles: [{ policy: 'host_policy', grant: 'public' as const }],
                    policyQuals: [
                      {
                        policy: 'host_policy',
                        qualifier: `(tenant_id = current_setting('${PLANE_ROW_SCOPE.backoffice.guc}'))`,
                        check: null,
                      },
                    ],
                  },
                }
              : { kind: 'not-found' },
        }
      },
    }
    const db = fakeDb()
    const relations = deriveScopedRelations([FixtureInvoice], driver.protection, 'tenant_id')
    __setIsolationPreconditionDepsForTests({
      environment: 'web',
      db: db as never,
      config: CONFIG,
      protection: driver.protection,
      catalog: hostCatalog,
    })

    await assertIsolationPreconditions(relations)

    // The HOST's reader ran, with the shared plane's schema and the derived relation names.
    assert.lengthOf(asked, 1)
    assert.equal(asked[0]?.schema, CONFIG.backofficeSchemaName)
    assert.deepEqual(
      asked[0]?.relations,
      relations.map((r) => r.relation)
    )
    // And sol's own probe never touched the connection: the catalog read this db recorded is zero,
    // because the only read that reached it would have been sol's.
    assert.lengthOf(db.probes(), 0)
  })

  test('a driver that cannot answer but has groups to probe refuses rather than skipping', async ({
    assert,
  }) => {
    // Defence in depth behind the registration pair, and the refusal says so. This state is
    // unreachable through `IsolationDriverRegistry`, which is exactly why a silent skip here would
    // never be noticed if a path ever did reach it.
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    const relations = deriveScopedRelations([FixtureInvoice], driver.protection, 'tenant_id')
    __setIsolationPreconditionDepsForTests({
      environment: 'web',
      db: fakeDb() as never,
      config: CONFIG,
      protection: driver.protection,
      catalog: SQLITE_NO_CATALOG as EngineCatalog,
    })
    await assert.rejects(
      () => assertIsolationPreconditions(relations),
      /declares no engine catalog/
    )
  })
})
