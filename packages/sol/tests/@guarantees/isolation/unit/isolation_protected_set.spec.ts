import { test } from '@japa/runner'
import SchemaPgDriver from '../../../../src/isolation/unpublished/schema_pg_driver.js'
import DatabasePgDriver from '../../../../src/isolation/unpublished/database_pg_driver.js'
import RowScopePgDriver from '../../../../src/isolation/unpublished/rowscope_pg_driver.js'
import SqliteMemoryDriver from '../../../../src/isolation/unpublished/sqlite_memory_driver.js'
import {
  deriveScopedRelations,
  filterByAppliedMigrations,
  isMigrationApplied,
  readAppliedMigrations,
  rowScopePlanesOf,
} from '../../../../src/isolation/unpublished/derive_protected_relations.js'
import { assertRowScopeTablesDeclared } from '../../../../src/isolation/rls_boot_probe.js'
import { PLANE_ROW_SCOPE } from '../../../../src/isolation/plane_row_scope.js'
import { SOL_CHAIN_MODELS } from '../../../../src/audit/unpublished/sol_chain_models.js'
import type { DriverProtection } from '../../../../src/isolation/driver.js'
import {
  FixtureAuditTrail,
  FixtureDeploymentFlag,
  FixtureInvoice,
  FixtureJob,
  FixtureLedgerEntry,
  FixtureMigrationLock,
  FixtureOrder,
  FixturePlanCatalogue,
  FixtureShadowedColumn,
  FixtureTaxRate,
  FixtureUndeclared,
} from '../../../fixtures/models/declared_models.js'

/**
 * ISO-05: which relations must carry row-level security, derived rather than listed.
 *
 * THE FIXTURE IS AN EXPLICIT LIST AND NOT `registeredModels()`, which is worth the paragraph because
 * the invariant's own Mechanism field says the boot derivation runs over the registered set. It does,
 * and `base_models.spec.ts` drives that path through the real installer. Here the models are named,
 * for two reasons. The registry is process-wide and every spec that imports a fixture adds to it, so
 * a derivation over the whole of it would answer differently depending on which files japa loaded
 * first. And the fixture directory deliberately contains models that are DEFECTS, planted for
 * ISO-01's and ISO-02's refusals, so a derivation over all of them throws by construction, which is
 * itself one of the cases below rather than a thing to work around.
 *
 * WHAT MAKES THE COMPARISON A GUARD AND NOT A TAUTOLOGY, in ISO-05's words: "asserting that the
 * derived set contains the declarations it was derived from is the same statement twice and is not a
 * guard". So the hand-written expectations below are relation NAMES, which no part of the derivation
 * is handed: they come from Lucid's naming strategy at `Model.boot()`, so writing `fixture_invoices`
 * here and reading it out of the derivation is a statement about two different computations. The
 * second half is the equality against the SOURCE-derived set, which walks the directory instead of
 * the import graph, in the last group.
 *
 * AND THE DRIVER AXIS IS THE ONE AN EARLIER VERSION OF THE INVARIANT WOULD HAVE FAILED. Every group
 * below runs the same models through two drivers and expects DIFFERENT sets, because the tenant plane
 * is walled by a schema under `schema-pg` and by a row predicate under `rowscope-pg`. ISO-05 records
 * that its own block once wrote the tenant plane's backstop as `schema` for every driver, and a
 * fixture that ran on one driver could not see it.
 */

/** The shipped drivers, constructed with explicit options so no ambient config is read. */
const schemaPg = new SchemaPgDriver({ templateConnectionName: 'tenant' })
const databasePg = new DatabasePgDriver({ templateConnectionName: 'tenant' })
const rowscopePg = new RowScopePgDriver({ centralConnectionName: 'central' })
const sqliteMemory = new SqliteMemoryDriver()

/** The well-formed fixtures, one per plane and per authoring shape. The defects are named per test. */
const WELL_FORMED = [
  FixtureOrder,
  FixtureJob,
  FixtureInvoice,
  FixtureLedgerEntry,
  FixtureTaxRate,
  FixturePlanCatalogue,
  FixtureAuditTrail,
  FixtureDeploymentFlag,
  FixtureMigrationLock,
]

/** Every migration applied, in the shape Lucid's ledger actually stores. */
const ALL_APPLIED = new Set([
  `database/migrations/1700000000001_${PLANE_ROW_SCOPE.tenant.installedBy}`,
  `database/migrations/1700000000002_${PLANE_ROW_SCOPE.backoffice.installedBy}`,
])

const relationsOf = (set: readonly { relation: string }[]) => set.map((r) => r.relation).sort()

/**
 * What `scripts/check-model-declarations.mjs` returns, as this file needs it.
 *
 * The scan is a `.mjs` guard with no declaration file, so an untyped dynamic import of it is an
 * implicit `any` that `noImplicitAny` refuses. It is typed HERE rather than given a `.d.ts`, because
 * a declaration file beside the guard would be a second statement of the guard's own shape that
 * nothing holds against it; a local type that goes stale makes this spec red, which is the direction
 * that reports the drift.
 */
interface ModelScanResult {
  relations: { tenant: string[]; backoffice: string[] }
  models: { name: string }[]
}
const runModelScan = async (): Promise<ModelScanResult> => {
  // THE SPECIFIER IS A VARIABLE ON PURPOSE. The guard is a `.mjs` with no declaration file, so a
  // literal specifier makes `noImplicitAny` refuse the import itself (TS7016) and the cast below
  // never gets a chance to apply. A `.d.ts` beside the guard would be a second statement of its shape
  // that nothing holds against it; this way the type lives here, where going stale turns this spec
  // red, which is the direction that reports the drift.
  const specifier = '../../../../../../scripts/check-model-declarations.mjs'
  const scan = (await import(specifier)) as { run: (packageDir: string) => ModelScanResult }
  return scan.run('.')
}

test.group('ISO-05 the protected set is derived from the declarations and the driver', () => {
  test('under schema-pg only the shared plane is behind a row predicate', ({ assert }) => {
    // The tenant plane is walled by a real PostgreSQL schema here, so no tenant-plane relation needs
    // a policy and none enters the set. The two that do are the per-tenant shared-plane models.
    const derived = deriveScopedRelations(WELL_FORMED, schemaPg.protection, 'tenant_id')
    assert.deepEqual(relationsOf(derived), [
      'fixture_invoices',
      'fixture_ledger_entries',
      'fixture_tax_rates',
    ])
    assert.deepEqual([...new Set(derived.map((r) => r.plane))], ['backoffice'])
  })

  test('under database-pg the same, because the shared plane is one schema under every driver', ({
    assert,
  }) => {
    const derived = deriveScopedRelations(WELL_FORMED, databasePg.protection, 'tenant_id')
    assert.deepEqual(relationsOf(derived), [
      'fixture_invoices',
      'fixture_ledger_entries',
      'fixture_tax_rates',
    ])
  })

  test('under rowscope-pg the tenant plane joins it, which is the driver axis', ({ assert }) => {
    // ISO-05's FOURTH MUTANT, as a positive assertion. Under this driver there is no schema wall at
    // all, so every tenant-plane relation is in the shared tables and the row predicate is the whole
    // boundary. With the tenant plane written `schema` for every driver, which is the mistake the
    // invariant records having made, this list would be the two above and a per-tenant model with no
    // policy would boot green.
    const derived = deriveScopedRelations(WELL_FORMED, rowscopePg.protection, 'tenant_id')
    assert.deepEqual(relationsOf(derived), [
      'fixture_invoices',
      'fixture_jobs',
      'fixture_ledger_entries',
      'fixture_orders',
      'fixture_tax_rates',
    ])
  })

  test('under sqlite-memory nothing is, because that driver has no engine', ({ assert }) => {
    const derived = deriveScopedRelations(WELL_FORMED, sqliteMemory.protection, 'tenant_id')
    assert.deepEqual(relationsOf(derived), [])
  })

  test('a platform-scoped shared-plane relation is NOT in the set, which is the null mutant', ({
    assert,
  }) => {
    // ISO-05's own null mutant: "add a `platform` model on the backoffice plane, which must not enter
    // the subject and must not fail the boot". Its rows belong to the deployment rather than to a
    // tenant, so a policy keyed on the tenant setting would return zero rows for every read of it.
    const derived = deriveScopedRelations(WELL_FORMED, rowscopePg.protection, 'tenant_id')
    assert.notInclude(relationsOf(derived), 'fixture_plan_catalogues')
    assert.notInclude(relationsOf(derived), 'fixture_audit_trails')
  })

  test('a central-plane relation is never in the set under any driver', ({ assert }) => {
    for (const driver of [schemaPg, databasePg, rowscopePg, sqliteMemory]) {
      const derived = deriveScopedRelations(WELL_FORMED, driver.protection, 'tenant_id')
      assert.notInclude(relationsOf(derived), 'fixture_deployment_flags')
      assert.notInclude(relationsOf(derived), 'fixture_migration_locks')
    }
  })

  test('each relation carries the column its own model declared', ({ assert }) => {
    // THE COLUMN IS NOT ONE VALUE FOR THE WHOLE SET, which the configuration array could never say
    // and which the probe has to group by. `FixtureInvoice` declares `owner_tenant_id` on purpose:
    // ISO-02's campaign found that a mutant hard-coding `'tenant_id'` passed every test while putting
    // back the shape ISO-01 is named after, a default right for most models and silently wrong for
    // the one that renamed its column.
    const derived = deriveScopedRelations(WELL_FORMED, rowscopePg.protection, 'scope_column')
    const byRelation = new Map(derived.map((r) => [r.relation, r.tenantColumn]))
    assert.equal(byRelation.get('fixture_invoices'), 'owner_tenant_id')
    assert.equal(byRelation.get('fixture_ledger_entries'), 'tenant_id')
    // The tenant plane's column is the DRIVER's, because ISO-01 gives that plane no scope axis and so
    // no model on it declares one. Under `rowscope-pg` it is `isolation.rowScopeColumn`.
    assert.equal(byRelation.get('fixture_orders'), 'scope_column')
    assert.equal(byRelation.get('fixture_jobs'), 'scope_column')
  })

  test('each relation names the model it came from, so a refusal can say where to look', ({
    assert,
  }) => {
    const derived = deriveScopedRelations(WELL_FORMED, schemaPg.protection, 'tenant_id')
    assert.deepEqual(derived.map((r) => r.model).sort(), [
      'FixtureInvoice',
      'FixtureLedgerEntry',
      'FixtureTaxRate',
    ])
  })

  test('the planes are read off `protection` and never off the driver name', ({ assert }) => {
    // ISO-06's rule applied in ISO-05's reader: "the driver name enters that decision only as the key
    // that selects the driver, never as a literal compared at a call site". A host's own driver is
    // filtered by the same rule as a built-in one, which this asserts by handing a protection record
    // with no driver behind it at all.
    const hostDriver: DriverProtection = {
      tenant: { backstop: 'row-scope' },
      backoffice: {
        backstop: 'none',
        reason: 'this host keeps nothing per-tenant on the shared plane',
      },
      central: { backstop: 'none', reason: 'no per-tenant rows' },
    }
    assert.deepEqual([...rowScopePlanesOf(hostDriver)], ['tenant'])
    assert.deepEqual([...rowScopePlanesOf(schemaPg.protection)], ['backoffice'])
    assert.deepEqual([...rowScopePlanesOf(rowscopePg.protection)], ['tenant', 'backoffice'])
    assert.deepEqual([...rowScopePlanesOf(sqliteMemory.protection)], [])
  })
})

test.group('ISO-14 the derivation carries what a null tenant means', () => {
  test('each relation carries the declaration its own model made, all three meanings', ({
    assert,
  }) => {
    // The same reasoning as the column one test above: the meaning is not one value for the whole
    // set, it is per relation, and until this commit the derived relation did not carry it at all.
    const derived = deriveScopedRelations(WELL_FORMED, schemaPg.protection, 'tenant_id')
    const byRelation = new Map(derived.map((r) => [r.relation, r.tenantNull]))
    assert.equal(byRelation.get('fixture_invoices'), 'not-null')
    assert.equal(byRelation.get('fixture_ledger_entries'), 'unattributed')
    assert.equal(byRelation.get('fixture_tax_rates'), 'shared-default')
  })

  test('a tenant-plane relation answers not-null without declaring it', ({ assert }) => {
    // THE ASYMMETRY IS ISO-01's AND NOT THIS FUNCTION'S, and it is the one place in this change
    // where a value is produced rather than read. ISO-01 gives the tenant plane no scope axis, so a
    // tenant-plane model declares neither a column nor a meaning; under `rowscope-pg` its column is
    // `isolation.rowScopeColumn`, which that plane's own migration creates NOT NULL. So `not-null`
    // here is DERIVED from the plane and is not a default standing in for an absent declaration:
    // there is no declaration it could be disagreeing with, which is exactly the distinction
    // `planeOf`'s fourth arm exists to keep.
    const derived = deriveScopedRelations(WELL_FORMED, rowscopePg.protection, 'scope_column')
    const tenantPlane = derived.filter((r) => r.plane === 'tenant')
    assert.isAbove(tenantPlane.length, 0)
    assert.isTrue(tenantPlane.every((r) => r.tenantNull === 'not-null'))
  })

  test('a per-tenant shared-plane model with no legal meaning is a refusal', ({ assert }) => {
    // The third control, on the same footing as `tenantColumnOf`'s. `registerModel` asks for the
    // static at compile time, so a model arriving here without one came through the discovery
    // scan's list, was written in JavaScript, or was written `static tenantNull: TenantNullMeaning`
    // with no initializer, which compiles and reads `undefined`. Skipping it would leave its
    // relation out of the probe's subject; choosing a meaning for it would be this bundle writing
    // the `declared ?? 'tenant'` ISO-01 is named after, one static over.
    const undeclared = {
      name: 'MeaninglessNull',
      plane: 'backoffice',
      scope: 'per-tenant',
      tenantColumn: 'tenant_id',
      table: 'meaningless_nulls',
    }
    assert.throws(
      () => deriveScopedRelations([undeclared], schemaPg.protection, 'tenant_id'),
      /MeaninglessNull.*no legal `tenantNull`/s
    )
  })

  test('and a meaning outside the vocabulary is the same refusal, not a TypeError later', ({
    assert,
  }) => {
    // Why the test is membership in the closed array and not `typeof === 'string'`: a string that is
    // not one of the three would otherwise index the boot comparison's record with a key it does not
    // carry, answer `undefined`, and throw a `TypeError` several frames away from the model that
    // caused it. The refusal names the model and the value it read back.
    const wrong = {
      name: 'EveryTenantRow',
      plane: 'backoffice',
      scope: 'per-tenant',
      tenantColumn: 'tenant_id',
      tenantNull: 'every-tenant',
      table: 'every_tenant_rows',
    }
    assert.throws(
      () => deriveScopedRelations([wrong], schemaPg.protection, 'tenant_id'),
      /EveryTenantRow.*"every-tenant"/s
    )
  })
})

test.group('ISO-05 the derivation refuses rather than skipping', () => {
  test('a per-tenant model with no readable tenant column is a refusal', ({ assert }) => {
    // `FixtureShadowedColumn` declares `static tenantColumn: string` with no initializer, which
    // satisfies `registerModel`'s constraint because the constraint reads the TYPE, and emits
    // `static tenantColumn;` so the value is `undefined`. SKIPPING it would be the expensive
    // failure: a relation left out of the derived set is one the probe never asks about, and the
    // boot then reports protected over a subject one relation short.
    assert.throws(
      () => deriveScopedRelations([FixtureShadowedColumn], schemaPg.protection, 'tenant_id'),
      /FixtureShadowedColumn.*no `tenantColumn`/s
    )
  })

  test('a per-tenant model whose relation name cannot be read is a refusal', ({ assert }) => {
    // MUTANT M15 SURVIVED ITS FIRST OUTING BECAUSE THIS CASE DID NOT EXIST. Every fixture on disk
    // boots and gets a table name out of Lucid's naming strategy, so `relationOf`'s refusal had no
    // behavioural witness at all: the campaign killed the mutant with `tsc`, for the unrelated reason
    // that removing the narrowing left `table` typed `unknown`, and a mutant killed by the wrong
    // oracle leaves the control unwitnessed while reading as a kill.
    //
    // The model is written here rather than added to the fixture directory on purpose: a class with
    // no readable table is not an authoring shape anybody should copy, and `deriveScopedRelations`
    // takes `readonly unknown[]` precisely so the models it is handed can come from anywhere. What
    // makes the refusal matter is the alternative: a fabricated or skipped relation name is one the
    // probe never asks about, so the boot reports protected over a subject one relation short.
    const headless = {
      name: 'HeadlessRelation',
      plane: 'backoffice',
      scope: 'per-tenant',
      tenantColumn: 'tenant_id',
    }
    assert.throws(
      () => deriveScopedRelations([headless], schemaPg.protection, 'tenant_id'),
      /HeadlessRelation.*cannot/s
    )
  })

  test('a model that declares no plane is a refusal, through planeOf and not a second read', ({
    assert,
  }) => {
    // READ THROUGH `planeOf` AND NOT OFF THE STATIC, which is discipline rule 3 and a mutant this
    // repository has already watched survive: ISO-01's campaign found that reading the static raw
    // rather than through `planeOf` passed every test, because the adapter's ordinary routing path
    // had no witness. `FixtureUndeclared` is the model that proves this derivation is not that
    // mutant, and the refusal is `PlaneUndeclaredError`'s message.
    assert.throws(
      () => deriveScopedRelations([FixtureUndeclared], schemaPg.protection, 'tenant_id'),
      /declares no isolation plane/
    )
  })
})

test.group('ISO-05 the applied-migration filter', () => {
  test('a plane whose migration the ledger carries stays in the set', ({ assert }) => {
    const scoped = deriveScopedRelations(WELL_FORMED, rowscopePg.protection, 'tenant_id')
    // Named rather than counted. A length is the assertion that moves every time a fixture lands,
    // and it says nothing about WHICH relation survived the filter, which is the only thing this
    // function decides.
    assert.deepEqual(relationsOf(filterByAppliedMigrations(scoped, ALL_APPLIED)), [
      'fixture_invoices',
      'fixture_jobs',
      'fixture_ledger_entries',
      'fixture_orders',
      'fixture_tax_rates',
    ])
  })

  test('a plane whose migration the ledger lacks drops out of it', ({ assert }) => {
    // The distinction ISO-05 draws between the ledger and configuration: a host that CONFIGURED the
    // backstop and never ran the migration has policy-free relations, and asking the configuration
    // returns the host's intention, which is the fact that was already wrong.
    const scoped = deriveScopedRelations(WELL_FORMED, rowscopePg.protection, 'tenant_id')
    const onlyTenant = new Set([
      `database/migrations/1700000000001_${PLANE_ROW_SCOPE.tenant.installedBy}`,
    ])
    assert.deepEqual(relationsOf(filterByAppliedMigrations(scoped, onlyTenant)), [
      'fixture_jobs',
      'fixture_orders',
    ])
    assert.deepEqual(relationsOf(filterByAppliedMigrations(scoped, new Set())), [])
  })

  test('the ledger match is by suffix, because sol does not choose the timestamp', ({ assert }) => {
    // MEASURED RATHER THAN PREFERRED. A migration id is a stub base name, the only half of the name
    // sol owns; the stub renders to `${Date.now()}_enable_rls_tenant_isolation.ts` on the host, so
    // the ledger holds `database/migrations/<digits>_enable_rls_tenant_isolation` and no constant in
    // this package can carry those digits. An equality test matches nothing on every host.
    const id = PLANE_ROW_SCOPE.tenant.installedBy
    assert.isTrue(isMigrationApplied(new Set([`database/migrations/1700000000001_${id}`]), id))
    assert.isTrue(
      isMigrationApplied(new Set([id]), id),
      'a host that published without a timestamp'
    )
    assert.isFalse(isMigrationApplied(new Set([`database/migrations/1700000000001_other`]), id))
    // The near miss that must NOT match: the id as a prefix rather than a suffix, which is what an
    // `includes` would have accepted.
    assert.isFalse(isMigrationApplied(new Set([`database/migrations/1_${id}_v2`]), id))
  })

  test('a missing adonis_schema is an empty ledger and a failed read is not', async ({
    assert,
  }) => {
    // THE TWO STATES THIS KEEPS APART. A host that has never run a migration has applied none, which
    // is what an empty set says. A read that THROWS is not that, and this function lets it throw
    // rather than returning empty, because "I could not ask" and "nothing is applied" are the pair
    // whose conflation is the shape this bundle is named after. The pool item of wave 3 took the same
    // decision one commit earlier with its `unreadable` member.
    const noTable = {
      connection: () => ({ rawQuery: async () => ({ rows: [] }) }),
    }
    assert.deepEqual([...(await readAppliedMigrations(noTable, 'central', 'public'))], [])

    let asked = 0
    const present = {
      connection: () => ({
        rawQuery: async () => {
          asked += 1
          return asked === 1
            ? { rows: [{ name: 'adonis_schema' }] }
            : { rows: [{ name: 'database/migrations/1_create_tenants_table' }] }
        },
      }),
    }
    assert.deepEqual(
      [...(await readAppliedMigrations(present, 'central', 'public'))],
      ['database/migrations/1_create_tenants_table']
    )

    // IT THROWS ON THE SECOND QUERY AND NOT THE FIRST, and the campaign is why. The first version of
    // this reader threw on every call, so it was refused by the information_schema probe before the
    // ledger SELECT was ever reached. Mutant M19 wraps only the SELECT in a try/catch returning an
    // empty set, and it SURVIVED: the witness could not tell a reader that fails at the probe from
    // one that fails at the read. So the reader below answers the probe honestly and fails where the
    // mutant catches.
    let reached = 0
    const brokenAtTheRead = {
      connection: () => ({
        rawQuery: async (sql: string) => {
          reached += 1
          if (sql.includes('information_schema.tables'))
            return { rows: [{ name: 'adonis_schema' }] }
          throw new Error('could not connect to server')
        },
      }),
    }
    await assert.rejects(
      () => readAppliedMigrations(brokenAtTheRead, 'central', 'public'),
      /could not connect to server/
    )
    assert.equal(reached, 2, 'the failure has to be the ledger read and not the existence probe')

    // And a reader that fails at the probe is a failure too, which is the case the first witness
    // covered. Both are kept, because the two queries are two chances to conflate the states.
    const brokenAtTheProbe = {
      connection: () => ({
        rawQuery: async () => {
          throw new Error('relation does not exist')
        },
      }),
    }
    await assert.rejects(
      () => readAppliedMigrations(brokenAtTheProbe, 'central', 'public'),
      /relation does not exist/
    )
  })
})

test.group('ISO-05 a wall with nothing behind it', () => {
  test('an armed plane that derives no relation is a boot failure naming the plane', ({
    assert,
  }) => {
    // ISO-05's third fail state. Its subject is empty in this tree, which the invariant says in those
    // words after the hardening of 2026-09-17 withdrew the re-scoping and its closing round made the
    // withdrawal admit that it "replaced an unreachable report with an unreachable refusal": after
    // decision 11 sol owns two per-tenant shared-plane relations, so a fresh host derives at least
    // two. It is kept as a TOTAL read over the derivation and it is watched failing here, which is
    // the difference between defence in depth and decoration.
    assert.throws(
      () => assertRowScopeTablesDeclared([], ['backoffice']),
      /"backoffice".*derives no relation to protect/s
    )
  })

  test('the refusal names the migration an operator would roll back', ({ assert }) => {
    assert.throws(
      () => assertRowScopeTablesDeclared([], ['tenant']),
      new RegExp(PLANE_ROW_SCOPE.tenant.installedBy)
    )
  })

  test('an armed plane with a relation behind it is silent', ({ assert }) => {
    const scoped = deriveScopedRelations(WELL_FORMED, schemaPg.protection, 'tenant_id')
    assert.doesNotThrow(() => assertRowScopeTablesDeclared(scoped, ['backoffice']))
  })

  test('a plane nobody armed is not asked, which is the null mutant', ({ assert }) => {
    // The empty-set-on-an-UNARMED-plane case, which must stay silent. A host under `schema-pg` that
    // has not applied the shared plane's migration has no policies and no subject, and refusing there
    // would refuse every host that declined the backstop, which is ISO-09's `installedBy` question
    // and not this one.
    assert.doesNotThrow(() => assertRowScopeTablesDeclared([], []))
  })
})

test.group('ISO-05 the boot set and the source set are two computations', () => {
  test('the source-derived per-tenant models equal the boot-derived ones', async ({ assert }) => {
    // ISO-05's COMPLETENESS half, and the reason there are two derivations at all. The boot one sees
    // only the models the application IMPORTED, so a per-tenant model in a file nothing imports is
    // absent from it and the probe is never asked about its relation while the boot reports
    // protected. This one walks `src/` and `tests/fixtures/models/` as source, so the two are
    // computed from different inputs and can be compared. ISO-05's guard field is explicit that the
    // comparison is the point rather than either set alone.
    //
    // THE SOURCE ROOT WIDENED FROM `src/models/` TO `src/` ON 2026-11-05 and that is why the
    // backoffice difference below is no longer empty. `TenantAuditLog` lived in `src/audit/` and was
    // the only model in `src/` outside `src/models/`, so the scan that exists to find "the model
    // nobody registered" had a blind spot and sol's own model was sitting in it. Widening the root
    // is what closed it, and the consequence here is honest rather than inconvenient: source now
    // finds sol's own two chain models, a real boot carries them because they register by module
    // evaluation, and `WELL_FORMED` is a list of FIXTURES which they are not.
    //
    // It answers in MODELS and not relation names, which is measured: a relation name is
    // `Model.table`, defined during `BaseModel.boot()` from a naming strategy a host can replace, and
    // source cannot evaluate it. The invariant states a disagreement in models too, "a CI failure
    // naming the model that did not register", so nothing is lost.
    const derived = await runModelScan()

    const bootUnderRowscope = deriveScopedRelations(WELL_FORMED, rowscopePg.protection, 'tenant_id')
    const bootTenant = bootUnderRowscope
      .filter((r) => r.plane === 'tenant')
      .map((r) => r.model)
      .sort()
    const bootBackoffice = bootUnderRowscope
      .filter((r) => r.plane === 'backoffice')
      .map((r) => r.model)
      .sort()

    // The source set is every well-formed model in the two roots; the boot set here is the explicit
    // list this file hands in, which is that same population minus the planted defects. So the
    // comparison is an inclusion in the direction that matters: a model source finds and boot does
    // not is the one the invariant calls a CI failure.
    for (const model of bootTenant) assert.include(derived.relations.tenant, model)
    for (const model of bootBackoffice) assert.include(derived.relations.backoffice, model)
    assert.deepEqual(
      derived.relations.tenant.filter((name) => !bootTenant.includes(name)),
      ['FixtureRedeclared'],
      'the only tenant-plane model source finds and this list omits is the `declare static` null ' +
        'mutant, which is a fixture for ISO-01 rather than a model a host would write'
    )
    // THE DIFFERENCE IS EXACTLY SOL'S OWN MODELS, AND THE EXPECTATION IS DERIVED FROM
    // `SOL_CHAIN_MODELS` rather than typed out. Typing the two names here would be a third place
    // naming sol's chain models, and the one that drifts is the one nobody re-reads; deriving it
    // means a third chain table added to that array turns this test's message into a statement about
    // the new model instead of a mystery about a count. What the assertion still says is the thing
    // the invariant calls a CI failure: a per-tenant shared-plane model that source finds and a boot
    // does not carry. Sol's own are carried by every real boot, so they belong on this side of the
    // comparison and nothing else may join them.
    const solOwnModels = SOL_CHAIN_MODELS.map(
      (model) => (model as { name?: string }).name ?? '<anonymous>'
    ).sort()
    assert.deepEqual(
      derived.relations.backoffice.filter((name) => !bootBackoffice.includes(name)).sort(),
      solOwnModels,
      "the only per-tenant shared-plane models source finds beyond this file's fixtures are SOL'S " +
        'OWN, which a real boot always carries because they register by module evaluation; anything ' +
        'else here is a model that would reach no derivation and no policy'
    )
  })

  test('the source set excludes the planted witnesses, so the comparison reports real drift', async ({
    assert,
  }) => {
    // Without this exclusion the equality above would be red on a clean tree forever, and the first
    // draft of this test asserted it with two `void` statements and no assertion at all, which is the
    // vacuous green this repository has paid for more than once. What it asserts now is the
    // exclusion itself, in both directions: the two planted defects are NOT in the source-derived
    // set, and the boot derivation refuses each of them, so the two halves agree about them by
    // leaving them out rather than by coincidence.
    const { relations, models } = await runModelScan()
    const everywhere = [...relations.tenant, ...relations.backoffice]

    // `FixtureShadowedColumn` declares `per-tenant` and no readable column, and `FixtureShadowed`
    // reads `undefined` for its plane. Both are discovered as models and neither is derivable.
    assert.notInclude(everywhere, 'FixtureShadowedColumn')
    assert.notInclude(everywhere, 'FixtureShadowed')
    assert.notInclude(everywhere, 'FixtureUndeclared')

    // And the scan DID see them, so the exclusion is a judgement rather than a population that never
    // contained them. A source set that silently stopped reading the fixture directory would pass
    // every assertion above.
    const discovered = models.map((model) => model.name)
    assert.include(discovered, 'FixtureShadowedColumn')
    assert.include(discovered, 'FixtureShadowed')
    assert.include(discovered, 'FixtureUndeclared')

    // The boot half refuses each of the two it can be handed. `FixtureShadowed` is not asserted here
    // because `planeOf` is ISO-01's refusal and `model_declarations.spec.ts` owns watching it.
    assert.throws(() =>
      deriveScopedRelations([FixtureShadowedColumn], schemaPg.protection, 'tenant_id')
    )
    assert.throws(() =>
      deriveScopedRelations([FixtureUndeclared], schemaPg.protection, 'tenant_id')
    )
  })
})
