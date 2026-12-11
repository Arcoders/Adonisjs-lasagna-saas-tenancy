import { test } from '@japa/runner'
import TenantMigrateRollback from '../../../../../src/commands/tenant_migrate_rollback.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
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
 * `tenant:migrate:rollback`, the twin of `migration:tenant:rollback` that gets the satellite
 * directories right, and the contrast is the reason this file is separate from that one.
 *
 * Its folding carries a comment stating exactly what its twin's absence costs, so the pair is this
 * package's clearest example of a defect and its repair living side by side in the same tree with
 * nothing to tell a reader which is which. A case below asserts that this one passes the field and
 * the matching case in `rollback_tenant_migrations.spec.ts` asserts that the other does not, which
 * is the only place the difference is written down.
 *
 * IT USED TO EXIT 0 OVER A FAILED ROLLBACK, like three of the other four, while printing a tally
 * that said otherwise, so the information was on one surface and contradicted on the other. Pinned
 * here first and repaired on 2026-12-11 with the other three.
 */
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const twoTenants = () => [
  buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'active' }),
  buildTestTenant({ id: TENANT_B, name: 'Beta', status: 'active' }),
]

test.group('tenant:migrate:rollback', (group) => {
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
    const run = await runCommand(TenantMigrateRollback, [], wiredTenants([]))

    assert.isTrue(logged(run.logs, 'No tenants found.'))
    assert.deepEqual(calls, [])
  })

  test('it migrates DOWN and DOES pass extraMigrationPaths, unlike its twin', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrateRollback, [], wiredTenants(twoTenants()))

    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.direction),
      ['down', 'down']
    )
    for (const call of callsTo(calls, 'migrate')) {
      assert.isArray(call.extraMigrationPaths, 'the field reaches the driver')
    }
    assert.deepEqual(event.dispatched, [
      { tenantId: TENANT_A, direction: 'down' },
      { tenantId: TENANT_B, direction: 'down' },
    ])
  })

  test('--dry-run reaches the driver and skips the event', async ({ assert }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrateRollback, ['--dry-run'], wiredTenants(twoTenants()))

    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.dryRun),
      [true, true]
    )
    assert.deepEqual(event.dispatched, [])
  })

  test('A FAILED ROLLBACK EXITS 1, and the tally and the exit code now agree', async ({
    assert,
  }) => {
    const calls = installMigrationDriver({
      failMigrateFor: [TENANT_A],
      message: 'no migrations to rollback',
    })
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(TenantMigrateRollback, [], wiredTenants(twoTenants()))

    assert.deepEqual(tenantsOf(calls, 'migrate'), [TENANT_A, TENANT_B])
    assert.isTrue(logged(run.logs, 'Done: 1 succeeded, 1 failed'), 'the tally is right')
    assert.equal(run.exitCode, 1, 'and the exit code says the same thing')
  })
})
