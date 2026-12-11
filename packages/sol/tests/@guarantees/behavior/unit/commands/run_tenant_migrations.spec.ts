import { test } from '@japa/runner'
import RunTenantMigrations from '../../../../../src/commands/run_tenant_migrations.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import { resolveMigrationConcurrency } from '../../../../../src/isolation/unpublished/operational_budget.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'
import {
  bootedMigrationConfig,
  callsTo,
  installMigrationDriver,
  stubMigratedEvent,
  tenantsOf,
  wiredTenants,
} from '../../../../helpers/migration_command_harness.js'

/**
 * `migration:tenant:run`, the command `tenant:migrate` describes itself as an alias for, and the one
 * place in this package where a command disagrees with ITSELF about whether a failure is a failure.
 *
 * THE ASYMMETRY IS INSIDE ONE COMMAND AND THAT IS WHY IT IS THE SHARPEST VERSION OF THIS DEFECT.
 * `run()` branches on the resolved concurrency: one or less goes to `migrateTenant`, the interactive
 * sequential path, and anything higher goes to `migrateBatch`. Only the batch path sets
 * `exitCode = 1` when a tenant fails, and its own docblock says it does so "so a CI/deploy step
 * still fails loudly". The DEFAULT is sequential, because the flag's description says "default 1 =
 * sequential", so the path a deploy actually takes is the one that exits 0 over a failed migration.
 * Two cases below drive the same failure down both branches and read the two different exit codes.
 *
 * AND IT DOES NOT FOLD THE SATELLITE MIGRATION DIRECTORIES WHILE ITS DOCUMENTED ALIAS DOES.
 * `tenant:migrate` resolves `discoverSatellites` once and threads `extraMigrationPaths` into every
 * `driver.migrate`; this command passes no such field at all. So two commands an operator is told
 * are the same thing migrate different sets of tables on any host with a satellite installed, and
 * the tree says which side is right in three places, most plainly in `tenant_healer.ts`, which calls
 * that field MANDATORY "or a healed tenant would silently lose" its satellite tables.
 *
 * ONE MORE DIFFERENCE, HARMLESS AND WORTH A SENTENCE. `migrateCore` resolves the hook registry and
 * the active driver INSIDE each tenant's work, where `tenant:migrate` resolves both once before the
 * loop. On the batch path that means one container lookup per tenant rather than per run, which the
 * container memoises anyway, so it costs nothing and is pinned only so that a later reader moving it
 * knows a spec is watching.
 */
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const twoTenants = () => [
  buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'active' }),
  buildTestTenant({ id: TENANT_B, name: 'Beta', status: 'active' }),
]

test.group('migration:tenant:run', (group) => {
  let restoreEvent: (() => void) | undefined

  group.each.setup(() => {
    __resetConfigForTests()
    bootedMigrationConfig()
    return () => {
      restoreEvent?.()
      restoreEvent = undefined
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('the default path is sequential, which the budget confirms rather than the flag text', async ({
    assert,
  }) => {
    // The branch is taken on `resolveMigrationConcurrency(undefined)`, which answers 1 for an absent
    // or non-finite request without consulting the budget at all. Asserted directly, because every
    // case below depends on which branch it picks and reading the flag's description is not a
    // measurement.
    assert.equal(resolveMigrationConcurrency(undefined), 1)
    assert.equal(resolveMigrationConcurrency(Number.NaN), 1)
    assert.isAbove(
      resolveMigrationConcurrency(2),
      1,
      'and an explicit 2 does leave the budget above 1'
    )
  })

  test('it connects and migrates UP once per tenant, sequentially', async ({ assert }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(RunTenantMigrations, [], wiredTenants(twoTenants()))

    assert.deepEqual(
      calls.map((call) => `${call.method}:${call.tenantId}`),
      [`connect:${TENANT_A}`, `migrate:${TENANT_A}`, `connect:${TENANT_B}`, `migrate:${TENANT_B}`]
    )
    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.direction),
      ['up', 'up']
    )
    assert.deepEqual(event.dispatched, [
      { tenantId: TENANT_A, direction: 'up' },
      { tenantId: TENANT_B, direction: 'up' },
    ])
  })

  test('it FOLDS the satellite migration directories, repaired to match its documented alias', async ({
    assert,
  }) => {
    // The second half of this file's reason to exist, and the field is absent rather than empty,
    // which is the difference a case can see: `tenant:migrate` passes an array and this passes
    // nothing, so the driver cannot tell "no satellites installed" from "nobody asked".
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(RunTenantMigrations, [], wiredTenants(twoTenants()))

    for (const call of callsTo(calls, 'migrate')) {
      // The field reaches the driver since 2026-12-11. It used to pass nothing at all, so the driver
      // could not tell "no satellites installed" from "nobody asked", and `tenant:migrate`, which
      // this command's own description calls an alias for it, had always passed an array.
      assert.isArray(call.extraMigrationPaths)
    }
  })

  test('--dry-run reaches the driver and skips the event', async ({ assert }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(RunTenantMigrations, ['--dry-run'], wiredTenants(twoTenants()))

    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.dryRun),
      [true, true]
    )
    assert.deepEqual(event.dispatched, [])
  })

  test('A FAILED TENANT ON THE DEFAULT PATH EXITS 1, as the batch path always did', async ({
    assert,
  }) => {
    // Read this beside the next case. Same command, same failure, same fleet, and the exit code
    // differs because of a flag whose stated purpose is parallelism. PINNED and not repaired here,
    // so the repair commit shows this assertion flipping.
    const calls = installMigrationDriver({
      failMigrateFor: [TENANT_A],
      message: 'relation already exists',
    })
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(RunTenantMigrations, [], wiredTenants(twoTenants()))

    assert.deepEqual(tenantsOf(calls, 'migrate'), [TENANT_A, TENANT_B], 'the sweep continued')
    assert.deepEqual(event.dispatched, [{ tenantId: TENANT_B, direction: 'up' }])
    assert.isTrue(logged(run.logs, 'relation already exists'), 'the operator is told')
    assert.equal(run.exitCode, 1, 'and so is the process')
    assert.isTrue(logged(run.logs, '1 tenant(s) failed to migrate'), 'in the batch path wording')
  })

  test('the SAME failure with --concurrency 2 exits 1, which is the same command disagreeing with itself', async ({
    assert,
  }) => {
    const calls = installMigrationDriver({
      failMigrateFor: [TENANT_A],
      message: 'relation already exists',
    })
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(
      RunTenantMigrations,
      ['--concurrency', '2'],
      wiredTenants(twoTenants())
    )

    assert.equal(run.exitCode, 1)
    assert.lengthOf(callsTo(calls, 'migrate'), 2)
    assert.isTrue(logged(run.logs, '1 tenant(s) failed to migrate'))
  })

  test('the batch path reports per tenant on the logger instead of the task UI', async ({
    assert,
  }) => {
    // Worth pinning because it is the operator-visible consequence of the flag: the sequential path
    // renders a task block per tenant and the batch path writes plain success and failure lines,
    // plus a header and a count. A script scraping one surface sees nothing on the other.
    installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(
      RunTenantMigrations,
      ['--concurrency', '2'],
      wiredTenants(twoTenants())
    )

    assert.isTrue(logged(run.logs, 'Migrating 2 tenant(s) with concurrency 2'))
    assert.isTrue(logged(run.logs, 'migrated "Alpha"'))
    assert.isTrue(logged(run.logs, 'migrated "Beta"'))
    assert.isTrue(logged(run.logs, 'Migrated 2/2 tenant(s)'))
  })
})
