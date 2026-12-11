import { test } from '@japa/runner'
import RollbackTenantMigrations from '../../../../../src/commands/rollback_tenant_migrations.js'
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
 * `migration:tenant:rollback`, and the one of the five whose missing satellite directories its own
 * twin names as a bug in writing.
 *
 * `tenant_migrate_rollback.ts` folds them and says why directly above the call: "Fold in the
 * satellite per-tenant migration dirs exactly as `tenant:migrate` does. Otherwise a rollback cannot
 * find a satellite migration's `down()`." This command does not fold them, so on a host with a
 * satellite installed it is exactly the state that comment describes: the rollback runs, reports
 * success, and the satellite's own `down()` was never a candidate. A rollback that silently skips
 * half of what it is rolling back is worse than one that refuses, because the operator proceeds.
 *
 * AND IT NEVER TOUCHES `exitCode`, so a failed rollback exits 0. Pinned below and repaired in its own
 * commit, with the other three.
 */
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const twoTenants = () => [
  buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'active' }),
  buildTestTenant({ id: TENANT_B, name: 'Beta', status: 'active' }),
]

test.group('migration:tenant:rollback', (group) => {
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

  test('it migrates DOWN once per tenant and announces the direction', async ({ assert }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(RollbackTenantMigrations, [], wiredTenants(twoTenants()))

    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.direction),
      ['down', 'down']
    )
    assert.deepEqual(event.dispatched, [
      { tenantId: TENANT_A, direction: 'down' },
      { tenantId: TENANT_B, direction: 'down' },
    ])
  })

  test("it passes NO extraMigrationPaths, so a satellite's down() is never a candidate", async ({
    assert,
  }) => {
    // The defect `tenant_migrate_rollback.ts` names in a comment about its own folding, present here
    // and nowhere stated.
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(RollbackTenantMigrations, [], wiredTenants(twoTenants()))

    for (const call of callsTo(calls, 'migrate')) {
      assert.isUndefined(call.extraMigrationPaths)
    }
  })

  test('--dry-run rolls back with dryRun set and fires neither hook nor the event', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const hooks = recordingHooks()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(
      RollbackTenantMigrations,
      ['--dry-run'],
      wiredTenants(twoTenants(), hooks.registry)
    )

    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.dryRun),
      [true, true]
    )
    assert.deepEqual(hooks.fired, [])
    assert.deepEqual(event.dispatched, [])
  })

  test('a real run fires both hooks with direction down', async ({ assert }) => {
    installMigrationDriver()
    const hooks = recordingHooks()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(RollbackTenantMigrations, [], wiredTenants(twoTenants(), hooks.registry))

    assert.deepEqual(
      hooks.fired.map((row) => `${row.phase}:${row.direction}`),
      ['before:down', 'after:down', 'before:down', 'after:down']
    )
  })

  test('A FAILED ROLLBACK EXITS 0, which is the defect this file pins', async ({ assert }) => {
    const calls = installMigrationDriver({
      failMigrateFor: [TENANT_A],
      message: 'no migrations to rollback',
    })
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(RollbackTenantMigrations, [], wiredTenants(twoTenants()))

    assert.deepEqual(tenantsOf(calls, 'migrate'), [TENANT_A, TENANT_B], 'the sweep continued')
    assert.deepEqual(event.dispatched, [{ tenantId: TENANT_B, direction: 'down' }])
    assert.isTrue(logged(run.logs, 'no migrations to rollback'))
    assert.notEqual(run.exitCode, 1)
  })

  test('and it prints NO summary line at all, so the only count is the task blocks', async ({
    assert,
  }) => {
    // The difference from `tenant:migrate`, which at least says "Done: N succeeded, M failed". This
    // command's `run` loops and returns, so there is no tally anywhere: an operator reading a
    // thousand-tenant rollback has to count red task blocks by eye, and a script has nothing to
    // parse. It is the same absence the exit code is, one surface up.
    installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(RollbackTenantMigrations, [], wiredTenants(twoTenants()))

    assert.isFalse(logged(run.logs, 'Done:'))
    assert.isFalse(logged(run.logs, 'succeeded'))
  })
})
