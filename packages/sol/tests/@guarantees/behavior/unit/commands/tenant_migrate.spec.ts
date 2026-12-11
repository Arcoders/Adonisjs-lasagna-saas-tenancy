import { test } from '@japa/runner'
import TenantMigrate from '../../../../../src/commands/tenant_migrate.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'
import {
  bootedMigrationConfig,
  callsTo,
  installMigrationDriver,
  recordingHooks,
  stubMigratedEvent,
  tenantsOf,
  wiredTenants,
} from '../../../../helpers/migration_command_harness.js'

/**
 * `tenant:migrate`, whose description calls it an alias for `migration:tenant:run` and which is not
 * one.
 *
 * THE TWO FACTS THIS FILE EXISTS TO WRITE DOWN, both measured by running the command rather than
 * read off its body. It FOLDS the satellite per-tenant migration directories into every tenant's
 * run and `migration:tenant:run` does not, so the two commands an operator is told are the same
 * leave different databases, and it USED TO report a failed tenant inside the task UI while exiting
 * 0, which is the R6 shape this package is written against: a deploy step that ran this command saw
 * success while a tenant was left unmigrated. Both were pinned here first and both are repaired, by
 * the user's decision of 2026-12-11, so the cases below assert the repaired behaviour and the commit
 * that repaired it is the one where these assertions flipped.
 *
 * WHAT IT SELECTS IS ALSO A DECISION NOBODY HAD WRITTEN DOWN. The lookup is
 * `repo.all({ includeDeleted: true })` with no status filter, so a SOFT-DELETED tenant is migrated
 * like any other. That is defensible, since a schema that still exists still owes its migrations and
 * `tenant:destroy --keep-schema` leaves exactly that state, and it is the opposite of what a reader
 * would assume from a command with no flag for it.
 */
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const twoTenants = () => [
  buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'active' }),
  buildTestTenant({ id: TENANT_B, name: 'Beta', status: 'active' }),
]

test.group('tenant:migrate', (group) => {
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

  test('an empty fleet says so and never reaches the driver', async ({ assert }) => {
    const calls = installMigrationDriver()
    const run = await runCommand(TenantMigrate, [], wiredTenants([]))

    assert.isTrue(logged(run.logs, 'No tenants found.'))
    assert.deepEqual(calls, [])
  })

  test('it connects and then migrates UP, once per tenant and in that order', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(TenantMigrate, [], wiredTenants(twoTenants()))

    assert.deepEqual(
      calls.map((call) => `${call.method}:${call.tenantId}`),
      [`connect:${TENANT_A}`, `migrate:${TENANT_A}`, `connect:${TENANT_B}`, `migrate:${TENANT_B}`],
      'each tenant is connected before it is migrated, and tenants do not interleave'
    )
    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.direction),
      ['up', 'up']
    )
    assert.deepEqual(event.dispatched, [
      { tenantId: TENANT_A, direction: 'up' },
      { tenantId: TENANT_B, direction: 'up' },
    ])
    assert.isTrue(logged(run.logs, 'Done: 2 succeeded, 0 failed'))
  })

  test('a SOFT-DELETED tenant is migrated, because the lookup includes deleted and filters no status', async ({
    assert,
  }) => {
    // Stated nowhere outside the call. A deleted tenant whose schema was kept still owes its
    // migrations, so this is defensible; what it is not is obvious, and there is no flag to turn it
    // off.
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(
      TenantMigrate,
      [],
      wiredTenants([
        buildTestTenant({ id: TENANT_A, status: 'deleted', deletedAt: null }),
        buildTestTenant({ id: TENANT_B, status: 'failed' }),
      ])
    )

    assert.deepEqual(tenantsOf(calls, 'migrate'), [TENANT_A, TENANT_B])
  })

  test('--dry-run migrates with dryRun set and runs NEITHER hook nor the event', async ({
    assert,
  }) => {
    // The body guards the hooks and the dispatch on `!this.dryRun`, so a dry run is readable without
    // a host's `before:migrate` firing or a subscriber hearing that a migration happened.
    const calls = installMigrationDriver()
    const hooks = recordingHooks()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrate, ['--dry-run'], wiredTenants(twoTenants(), hooks.registry))

    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.dryRun),
      [true, true]
    )
    assert.deepEqual(hooks.fired, [], 'no hook fired')
    assert.deepEqual(event.dispatched, [], 'and nothing was dispatched')
  })

  test('a real run fires the before and after hooks around each tenant, in that order', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const hooks = recordingHooks()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrate, [], wiredTenants(twoTenants(), hooks.registry))

    assert.deepEqual(
      hooks.fired.map((row) => `${row.phase}:${row.tenantId}`),
      [`before:${TENANT_A}`, `after:${TENANT_A}`, `before:${TENANT_B}`, `after:${TENANT_B}`]
    )
    assert.deepEqual(
      hooks.fired.map((row) => row.direction),
      ['up', 'up', 'up', 'up']
    )
    assert.lengthOf(callsTo(calls, 'migrate'), 2)
  })

  test('--disable-locks reaches the driver rather than being read and dropped', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrate, ['--disable-locks'], wiredTenants(twoTenants()))

    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.disableLocks),
      [true, true]
    )
  })

  test('it FOLDS satellite per-tenant migration directories, which its alias does not', async ({
    assert,
  }) => {
    // The first half of this file's reason to exist. An app root with no satellites yields an empty
    // list, so what this case pins is that the field is PASSED at all: `migration:tenant:run` omits
    // it entirely, and the difference is invisible until a host installs a satellite, at which point
    // the two commands an operator is told are aliases migrate different sets of tables.
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrate, [], wiredTenants(twoTenants()))

    for (const call of callsTo(calls, 'migrate')) {
      assert.isArray(call.extraMigrationPaths, 'the field reaches the driver')
    }
  })

  test('one failing tenant does not stop the sweep, and is counted', async ({ assert }) => {
    const calls = installMigrationDriver({
      failMigrateFor: [TENANT_A],
      message: 'relation already exists',
    })
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(TenantMigrate, [], wiredTenants(twoTenants()))

    assert.deepEqual(tenantsOf(calls, 'migrate'), [TENANT_A, TENANT_B], 'the second tenant ran')
    assert.deepEqual(
      event.dispatched,
      [{ tenantId: TENANT_B, direction: 'up' }],
      'and only the one that succeeded was announced'
    )
    assert.isTrue(logged(run.logs, 'Done: 1 succeeded, 1 failed'))
  })

  test('A FAILED MIGRATION EXITS 1, repaired after this case measured the opposite', async ({
    assert,
  }) => {
    // THE SECOND HALF OF THIS FILE'S REASON TO EXIST, and it is R6 in the place it costs most. The
    // failure is reported, inside the task UI and in the summary line, and the PROCESS says success,
    // so `node ace tenant:migrate` in a deploy step is green while a tenant was left unmigrated.
    //
    // The author knew the exit code mattered: `run_tenant_migrations.ts`'s batch path sets it and
    // says in its own docblock that it does so "so a CI/deploy step still fails loudly", and
    // `tenant:migrate:fresh` sets it too. This command, that command's sequential path and the two
    // rollbacks do not, which is four of the five.
    //
    // PINNED AND NOT REPAIRED HERE, by the same reasoning as the comma list: the repair is a
    // behaviour change across four published commands that turns currently green CI steps red, and
    // it lands in its own commit where this assertion flips and can be reviewed as a flip.
    const calls = installMigrationDriver({
      failMigrateFor: [TENANT_A, TENANT_B],
      message: 'relation already exists',
    })
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(TenantMigrate, [], wiredTenants(twoTenants()))

    assert.isTrue(logged(run.logs, 'Done: 0 succeeded, 2 failed'), 'it says every tenant failed')
    assert.isTrue(logged(run.logs, 'relation already exists'), 'and the driver message is surfaced')
    assert.equal(run.exitCode, 1, 'and the process agrees with what it printed')
    assert.lengthOf(callsTo(calls, 'migrate'), 2)
  })
})
