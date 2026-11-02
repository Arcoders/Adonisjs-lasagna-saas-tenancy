import { test } from '@japa/runner'
import IsolationDriverRegistry from '../../../../src/isolation/registry.js'
import { ISOLATION_CONTRACT_VERSION } from '../../../../src/isolation/driver.js'
import { PG_CATALOG } from '../../../../src/isolation/engine_catalog.js'
import { assertDriverProtection } from '../../../../src/isolation/unpublished/validate_driver_protection.js'
import SchemaPgDriver from '../../../../src/isolation/unpublished/schema_pg_driver.js'
import DatabasePgDriver from '../../../../src/isolation/unpublished/database_pg_driver.js'
import RowScopePgDriver from '../../../../src/isolation/unpublished/rowscope_pg_driver.js'
import SqliteMemoryDriver from '../../../../src/isolation/unpublished/sqlite_memory_driver.js'
import { ISOLATION_PLANES } from '../../../../src/types/isolation_kind.js'

/**
 * ISO-05's `protection` member: the shipped answers, and the registration check for a driver the
 * compiler never saw.
 *
 * WHY THERE IS A RUNTIME CHECK AT ALL, which the compiler would seem to make redundant.
 * `IsolationDriverRegistry.register` takes a driver a HOST wrote, and a host may write it in plain
 * JavaScript, in which case no part of `DriverProtection` was ever checked. The version comparison
 * refuses a driver declaring an older contract and an unversioned one, and it says nothing about a
 * driver that declares the current version and answers for two planes out of three. That is the gap,
 * and it is the same one the v2 bump recorded when `tableLocation` became required.
 *
 * THE SHIPPED TABLE IS ASSERTED LITERALLY, which is the other half of this file. ISO-05's extension
 * of 2026-09-16 renders the four drivers' answers as a table for the reader and says that where the
 * table and the record disagree the record wins. These tests are that table held against the record,
 * cell by cell, because four of the cells in the report the cross-tenant review validated described
 * two layers where there is one and the invariant names them so nobody copies them.
 */

/** A driver that passes every other gate, so only the thing under test can refuse it. */
function driverWith(protection: unknown): never {
  return {
    name: 'host-pg',
    contractVersion: ISOLATION_CONTRACT_VERSION,
    tableLocation: () => ({ kind: 'connection', connectionName: 'c' }),
    protection,
    // ISO-06's member, and it has to be the `engine` arm here rather than `none`: every `protection`
    // this file hands in walls at least one plane with a row predicate, and ISO-06 refuses that pair
    // beside a driver whose engine cannot be questioned. A `none` here would have made every case
    // below red for a reason that is not the one it is testing.
    catalog: PG_CATALOG,
  } as never
}

const COMPLETE = {
  tenant: { backstop: 'row-scope' },
  backoffice: { backstop: 'row-scope' },
  central: { backstop: 'none', reason: 'no per-tenant rows live on the central plane' },
}

test.group('ISO-05 the shipped drivers answer for every plane', () => {
  test('schema-pg walls the tenant plane with a schema and the shared plane with a row predicate', ({
    assert,
  }) => {
    const driver = new SchemaPgDriver({ templateConnectionName: 'tenant' })
    assert.deepEqual(driver.protection.tenant, { backstop: 'schema' })
    assert.deepEqual(driver.protection.backoffice, { backstop: 'row-scope' })
    assert.equal(driver.protection.central.backstop, 'none')
  })

  test('database-pg walls the tenant plane with a database', ({ assert }) => {
    const driver = new DatabasePgDriver({ templateConnectionName: 'tenant' })
    assert.deepEqual(driver.protection.tenant, { backstop: 'database' })
    assert.deepEqual(driver.protection.backoffice, { backstop: 'row-scope' })
  })

  test('rowscope-pg walls the tenant plane with a row predicate and nothing else', ({ assert }) => {
    // The cell that matters most in the whole record. `core-06-tenancy-and-connections.md` finding 14
    // says the tenant boundary here is a query-shape convention with no structural backstop unless
    // the operator separately enables row security, so this plane's entry is the boundary rather than
    // defence in depth, and `PLANE_ROW_SCOPE.tenant.declinable` is `false` for that reason.
    const driver = new RowScopePgDriver({ centralConnectionName: 'central' })
    assert.deepEqual(driver.protection.tenant, { backstop: 'row-scope' })
    assert.deepEqual(driver.protection.backoffice, { backstop: 'row-scope' })
  })

  test('sqlite-memory answers none three times, each with a reason', ({ assert }) => {
    // `none` is the one answer that owes a sentence, because the other three ARE the reason: a plane
    // answering `schema` has said what its wall is. `16-health-doctor.md`'s HLT-04 reads these
    // reasons out to the operator, and `11-config-boot.md`'s CFG-05 removed the environment branch
    // that used to let the posture be implied instead of chosen.
    const driver = new SqliteMemoryDriver()
    for (const plane of ISOLATION_PLANES) {
      const entry = driver.protection[plane]
      assert.equal(entry.backstop, 'none')
      assert.isAbove(entry.backstop === 'none' ? entry.reason.length : 0, 20)
    }
  })

  test('every shipped driver answers for every plane and only for the planes that exist', ({
    assert,
  }) => {
    const drivers = [
      new SchemaPgDriver({ templateConnectionName: 'tenant' }),
      new DatabasePgDriver({ templateConnectionName: 'tenant' }),
      new RowScopePgDriver({ centralConnectionName: 'central' }),
      new SqliteMemoryDriver(),
    ]
    for (const driver of drivers) {
      assert.deepEqual(
        Object.keys(driver.protection).sort(),
        [...ISOLATION_PLANES].sort(),
        `${driver.name} must answer for exactly the three planes`
      )
    }
  })

  test('the shared plane reads the same under all three PostgreSQL drivers', ({ assert }) => {
    // ISO-05's reason, which is the one the rendered table gets wrong: the shared plane is one schema
    // for every tenant under every driver, so its wall is the row policy alone. "Schema + RLS" and
    // "Database + RLS" describe two layers where there is one.
    const pg = [
      new SchemaPgDriver({ templateConnectionName: 'tenant' }),
      new DatabasePgDriver({ templateConnectionName: 'tenant' }),
      new RowScopePgDriver({ centralConnectionName: 'central' }),
    ]
    for (const driver of pg) {
      assert.deepEqual(driver.protection.backoffice, { backstop: 'row-scope' }, driver.name)
    }
  })
})

test.group('ISO-05 a driver the compiler never saw is refused at registration', () => {
  test('a driver with no protection record is refused', ({ assert }) => {
    assert.throws(
      () => new IsolationDriverRegistry().register(driverWith(undefined)),
      /declares no protection record/
    )
  })

  test('a driver that answers for two planes out of three is refused, naming the third', ({
    assert,
  }) => {
    // THE CASE THE VERSION COMPARISON CANNOT SEE, which is why this check exists beside it. The
    // driver below declares the current contract version honestly and is still unusable: the plane it
    // omits is left out of the derived protected set, which reads at boot exactly like a plane with
    // nothing to protect.
    const partial = { tenant: { backstop: 'schema' }, backoffice: { backstop: 'row-scope' } }
    assert.throws(
      () => new IsolationDriverRegistry().register(driverWith(partial)),
      /does not answer for the "central" plane/
    )
  })

  test('a none answer with no reason is refused', ({ assert }) => {
    const silent = {
      ...COMPLETE,
      central: { backstop: 'none' },
    }
    assert.throws(() => assertDriverProtection(driverWith(silent)), /with no reason/)
  })

  test('a none answer with a blank reason is refused too', ({ assert }) => {
    // The direction a presence check misses. `reason: ''` satisfies "the key is there" and says
    // nothing to the operator the doctor reads it out to.
    const blank = { ...COMPLETE, central: { backstop: 'none', reason: '   ' } }
    assert.throws(() => assertDriverProtection(driverWith(blank)), /with no reason/)
  })

  test('row-scope for a plane that owns no setting is refused at runtime too', ({ assert }) => {
    // The RUNTIME half of the type tie. `PlaneProtectionPolicy` refuses this at compile time for a
    // plane whose `PLANE_ROW_SCOPE` entry owns no setting, and a JavaScript driver never met that
    // type, so the pairing is asked again here. A wall whose policy has no setting to read and no
    // setter to run returns zero rows to every query, which is the fail-closed silence ISO-09 exists
    // to end. The compile-time half of this same mutant is in the campaign.
    const central = { ...COMPLETE, central: { backstop: 'row-scope' } }
    assert.throws(
      () => assertDriverProtection(driverWith(central)),
      /"central" plane, and that plane owns no row-scope setting/
    )
  })

  test('a backstop word outside the vocabulary is refused', ({ assert }) => {
    const invented = { ...COMPLETE, tenant: { backstop: 'firewall' } }
    assert.throws(() => assertDriverProtection(driverWith(invented)), /not one of 'schema'/)
  })

  test('a complete record registers, which is the null mutant', ({ assert }) => {
    // Without this every assertion above would be satisfied by a check that refused everything.
    const registry = new IsolationDriverRegistry()
    assert.doesNotThrow(() => registry.register(driverWith(COMPLETE)))
    assert.isTrue(registry.has('host-pg'))
  })

  test('and every shipped driver passes the same check', ({ assert }) => {
    // The check runs on sol's own drivers at every boot, so a check that refused one of them would
    // make the package unbootable. Asserting it here is what keeps the refusals above from being
    // tuned until only a stub passes.
    for (const driver of [
      new SchemaPgDriver({ templateConnectionName: 'tenant' }),
      new DatabasePgDriver({ templateConnectionName: 'tenant' }),
      new RowScopePgDriver({ centralConnectionName: 'central' }),
      new SqliteMemoryDriver(),
    ]) {
      assert.doesNotThrow(() => assertDriverProtection(driver), driver.name)
    }
  })
})
