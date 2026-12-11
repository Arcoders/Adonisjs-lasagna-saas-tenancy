import { test } from '@japa/runner'
import { BaseCommand, flags, ListLoader } from '@adonisjs/core/ace'
import type { Kernel } from '@adonisjs/core/ace'
import TenantMigrateFresh from '../../../../../src/commands/tenant_migrate_fresh.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import {
  disposeAceKernels,
  logged,
  makeAceKernel,
  readLogs,
  runCommand,
} from '../../../../helpers/ace_harness.js'
import {
  bootedMigrationConfig,
  callsTo,
  installMigrationDriver,
  recordingHooks,
  stubMigratedEvent,
  tenantsOf,
  wiredTenants,
} from '../../../../helpers/migration_command_harness.js'
import type { TenantMetadata, TenantModelContract } from '../../../../../src/types/contracts.js'

/**
 * `tenant:migrate:fresh`, the only destructive command of the five and the only one of them that
 * gets its exit code right.
 *
 * ITS ONE GUARD IS A PROMPT AND THE PROMPT IS THE WHOLE OF IT. `reset` drops and re-provisions a
 * tenant's storage, so this command destroys data by design, and what stands between an operator and
 * the whole fleet is one `confirm` that `--force` skips. There is no `--dry-run` here, which is
 * consistent, since a dry run of a drop is not a thing, and it means the only way to find out what
 * this command would do is to let it do it. The exact prompt text is held below rather than matched
 * loosely, because it is the sentence an operator reads at the moment they decide and it names the
 * tenant count.
 *
 * AND IT USED TO PASS NO SATELLITE MIGRATION DIRECTORIES, which was the worst of the three commands
 * that omitted them. `tenant:migrate` only failed to ADD a satellite's tables; this one RESETS the
 * storage first, so a refreshed tenant came back without them and nothing said so.
 * `tenant_healer.ts` calls that field MANDATORY for exactly this reason, in the body that heals what
 * this one used to break, and it is folded here since 2026-12-11.
 *
 * WHAT IT GETS RIGHT, and it is worth naming because four of its five siblings do not: it counts
 * failures and sets `exitCode` 1, so a deploy step reading this command's status is told the truth.
 */
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

/** The exact sentence the command asks, for two tenants. */
const CONFIRM_TWO =
  'Refreshing 2 tenant(s) will DROP and recreate their storage. ' +
  'All data outside the schema is lost. Continue?'

const twoTenants = () => [
  buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'active' }),
  buildTestTenant({ id: TENANT_B, name: 'Beta', status: 'active' }),
]

/**
 * A stand-in for Lucid's seeder, and the flag below is the whole reason this works.
 *
 * `#runSeeder` calls `kernel.exec('db:seed', ['--connection', name])`, and ace REFUSES an unknown
 * flag before a command's `run` is entered, so a stand-in that declared no `--connection` was never
 * invoked at all and the tenant failed with `db:seed exited with code 1`. That is what the first
 * version of these two cases measured, and it is the same lesson `tenant_audit_export.spec.ts`
 * recorded from the other side: ace's own `validate` runs before the body, so a spec that means to
 * exercise a body has to satisfy the parser first.
 */
const seeder: { connections: (string | undefined)[]; exitCode: number } = {
  connections: [],
  exitCode: 0,
}

class FakeSeed extends BaseCommand {
  static readonly commandName = 'db:seed'
  static readonly description = 'A stand-in for Lucid seeder command'

  @flags.string({ flagName: 'connection', required: false })
  declare connection?: string

  async run() {
    seeder.connections.push(this.connection)
    this.exitCode = seeder.exitCode
  }
}

/** The repository plus a registered `db:seed`, which only the seeding cases need. */
const wiredWithSeeder = (seeded: TenantModelContract<TenantMetadata>[]) => ({
  bind: (kernel: Kernel) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(seeded))
    kernel.addLoader(new ListLoader([FakeSeed]))
  },
})

test.group('tenant:migrate:fresh', (group) => {
  let restoreEvent: (() => void) | undefined

  group.each.setup(() => {
    seeder.connections = []
    seeder.exitCode = 0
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

  test('an empty fleet says so and never asks the question', async ({ assert }) => {
    const calls = installMigrationDriver()
    const run = await runCommand(TenantMigrateFresh, [], wiredTenants([]))

    assert.isTrue(logged(run.logs, 'No tenants found.'))
    assert.deepEqual(calls, [])
  })

  test('REJECTING the prompt aborts and the driver is never touched', async ({ assert }) => {
    // The only guard on a destructive command, driven through the real prompt rather than around it.
    // `runCommand` cannot do this, because the trap has to be set between `create` and `exec`, so
    // this case drives the harness's two halves itself.
    const calls = installMigrationDriver()
    const kernel = await makeAceKernel(wiredTenants(twoTenants()))
    const command = (await kernel.create(TenantMigrateFresh as never, [])) as TenantMigrateFresh
    command.prompt.trap(CONFIRM_TWO).reject()

    await command.exec()

    assert.isTrue(logged(readLogs(kernel), 'Aborted.'))
    assert.deepEqual(calls, [], 'nothing was reset and nothing was migrated')
  })

  test('ACCEPTING the prompt proceeds, which is what makes the rejection meaningful', async ({
    assert,
  }) => {
    // The null arm. Without it, the case above would pass over a command that never prompts at all.
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore
    const kernel = await makeAceKernel(wiredTenants(twoTenants()))
    const command = (await kernel.create(TenantMigrateFresh as never, [])) as TenantMigrateFresh
    command.prompt.trap(CONFIRM_TWO).accept()

    await command.exec()

    assert.deepEqual(tenantsOf(calls, 'reset'), [TENANT_A, TENANT_B])
    assert.isFalse(logged(readLogs(kernel), 'Aborted.'))
  })

  test('--force skips the prompt entirely', async ({ assert }) => {
    // Asserted by running with NO trap set: an untrapped prompt in this environment would not
    // resolve to a confirmation, so reaching the driver is the evidence that nothing asked.
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(TenantMigrateFresh, ['--force'], wiredTenants(twoTenants()))

    assert.deepEqual(tenantsOf(calls, 'reset'), [TENANT_A, TENANT_B])
    assert.isFalse(logged(run.logs, 'Aborted.'))
  })

  test('it RESETS before it migrates, for each tenant in turn', async ({ assert }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrateFresh, ['--force'], wiredTenants(twoTenants()))

    assert.deepEqual(
      calls.map((call) => `${call.method}:${call.tenantId}`),
      [`reset:${TENANT_A}`, `migrate:${TENANT_A}`, `reset:${TENANT_B}`, `migrate:${TENANT_B}`],
      'the drop comes first and the tenants do not interleave'
    )
    assert.deepEqual(
      callsTo(calls, 'migrate').map((call) => call.direction),
      ['up', 'up']
    )
  })

  test('it never calls connect, because reset re-opens the connection on its way through', async ({
    assert,
  }) => {
    // The command's own comment says so and nothing read it. Worth pinning because a reader adding a
    // `connect` here would be making a second connection to a database that was just dropped.
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrateFresh, ['--force'], wiredTenants(twoTenants()))

    assert.deepEqual(callsTo(calls, 'connect'), [])
  })

  test('it FOLDS extraMigrationPaths, so a refreshed tenant gets its satellite tables back', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrateFresh, ['--force'], wiredTenants(twoTenants()))

    for (const call of callsTo(calls, 'migrate')) {
      // The field reaches the driver since 2026-12-11. This was the worst of the three omissions,
      // because `reset` drops the storage first, so a refreshed tenant came back without its
      // satellite tables at all and nothing said so.
      assert.isArray(call.extraMigrationPaths)
    }
  })

  test('the hooks fire on every run, because there is no dry run to guard them with', async ({
    assert,
  }) => {
    installMigrationDriver()
    const hooks = recordingHooks()
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    await runCommand(TenantMigrateFresh, ['--force'], wiredTenants(twoTenants(), hooks.registry))

    assert.deepEqual(
      hooks.fired.map((row) => `${row.phase}:${row.direction}`),
      ['before:up', 'after:up', 'before:up', 'after:up']
    )
  })

  test('A FAILED REFRESH EXITS 1, which four of its five siblings do not', async ({ assert }) => {
    const calls = installMigrationDriver({
      failResetFor: [TENANT_A],
      message: 'cannot drop schema in use',
    })
    const event = stubMigratedEvent()
    restoreEvent = event.restore

    const run = await runCommand(TenantMigrateFresh, ['--force'], wiredTenants(twoTenants()))

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'Done: 1 succeeded, 1 failed'))
    assert.isTrue(logged(run.logs, 'cannot drop schema in use'))
    assert.deepEqual(
      event.dispatched,
      [{ tenantId: TENANT_B, direction: 'up' }],
      'and a tenant whose reset failed was never announced as migrated'
    )
    assert.deepEqual(tenantsOf(calls, 'migrate'), [TENANT_B], 'nor migrated')
  })

  test('--seed runs db:seed against the tenant connection name', async ({ assert }) => {
    const event = stubMigratedEvent()
    restoreEvent = event.restore
    installMigrationDriver()

    const run = await runCommand(
      TenantMigrateFresh,
      ['--force', '--seed'],
      wiredWithSeeder(twoTenants())
    )

    assert.deepEqual(
      seeder.connections,
      [`tenant_${TENANT_A}`, `tenant_${TENANT_B}`],
      'once per tenant, each with that tenant own connection name'
    )
    assert.isTrue(logged(run.logs, 'Done: 2 succeeded, 0 failed'))
  })

  test('a seeder that exits non-zero fails its tenant rather than being ignored', async ({
    assert,
  }) => {
    // The arm worth having, because the seeder runs INSIDE the task and its exit code is read rather
    // than assumed: a refreshed tenant with no seed data is a tenant whose refresh did not finish.
    seeder.exitCode = 3
    const event = stubMigratedEvent()
    restoreEvent = event.restore
    installMigrationDriver()

    const run = await runCommand(
      TenantMigrateFresh,
      ['--force', '--seed'],
      wiredWithSeeder(twoTenants())
    )

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'db:seed exited with code 3'))
    assert.isTrue(logged(run.logs, 'Done: 0 succeeded, 2 failed'))
  })
})
