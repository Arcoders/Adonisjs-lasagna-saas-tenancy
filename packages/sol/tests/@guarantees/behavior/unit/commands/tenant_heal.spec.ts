import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import { Database } from '@adonisjs/lucid/database'
import TenantHeal from '../../../../../src/commands/tenant_heal.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import { resolveMigrationConcurrency } from '../../../../../src/isolation/unpublished/operational_budget.js'
import {
  disposeAceKernels,
  logged,
  makeAceKernel,
  readLogs,
  runCommand,
} from '../../../../helpers/ace_harness.js'
import {
  bootedMigrationConfig,
  installMigrationDriver,
} from '../../../../helpers/migration_command_harness.js'
import type { TenantMetadata, TenantModelContract } from '../../../../../src/types/contracts.js'

/**
 * `tenant:heal`, the provision-if-missing plus migrate-to-head sweep, and the one of the five whose
 * CONFIRMATION depends on how it was invoked.
 *
 * THE PROMPT FIRES ONLY WHEN THE SWEEP IS UNTARGETED: the guard is `!targeted && !this.force`, so
 * `--tenant=x` skips the question entirely and `--force` is needed only for the whole-fleet run.
 * That is defensible, since naming a tenant IS the confirmation, and it is the opposite of
 * `tenant:migrate:fresh` and `tenant:purge-expired`, which ask whatever they were given. Two cases
 * hold the difference.
 *
 * ITS TWO SELECTIONS DISAGREE ABOUT DELETED TENANTS AND THEN AGREE AGAIN. Targeted goes through
 * `whereIn(ids, true)`, which INCLUDES soft-deleted tenants, and untargeted goes through
 * `all({ includeDeleted: false })`, which does not. Both results are then filtered by
 * `!t.isDeleted`, so the outcomes match. What differs is the MESSAGE: an operator who names a
 * deleted tenant is told "No tenants to heal." with nothing said about why the tenant they asked
 * about was dropped, which is the absence-as-value shape in a sentence rather than in a type. The
 * body's comment explains the filter to a reader of the source and not to the operator.
 *
 * WHAT IS NOT DRIVEN HERE AND WHY. `healTenant` is imported directly and has no seam, so these cases
 * drive the real healer against the doubled driver and repository, which is the honest arrangement
 * and reaches the arms that return before any migration. The COLLISIONS arm, a third outcome that is
 * neither healed nor failed and that bumps a "need reconcile" counter, needs a migration whose error
 * matches an already-exists pattern, so it belongs to the integration tier. It is named here because
 * it is the arm an operator meets after a relocated migration and the one least likely to have been
 * read.
 */
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const DELETED = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

/** The repository plus the `Database` the healer's own lazy db import resolves. */
const wired = (seeded: TenantModelContract<TenantMetadata>[]) => ({
  bind: (kernel: { app: { container: { bindValue(key: never, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY as never, new MockTenantRepository(seeded))
    kernel.app.container.bindValue(Database as never, { manager: { get: () => undefined } })
  },
})

const deletedTenant = () =>
  buildTestTenant({
    id: DELETED,
    name: 'Gone',
    status: 'deleted',
    deletedAt: DateTime.now().minus({ days: 1 }),
  })

test.group('tenant:heal', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    bootedMigrationConfig()
    return () => {
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('an empty fleet says there is nothing to heal and asks nothing', async ({ assert }) => {
    installMigrationDriver()
    const run = await runCommand(TenantHeal, ['--force'], wired([]))

    assert.isTrue(logged(run.logs, 'No tenants to heal.'))
  })

  test('A DELETED TENANT NAMED BY ID READS AS AN EMPTY FLEET, with no word about why', async ({
    assert,
  }) => {
    // The targeted lookup passes `includeDeleted: true` on purpose and the filter below it drops
    // the tenant again, so the operator who named exactly one tenant is told the fleet had none.
    // The reason is in a source comment and in no message. It is correct not to heal a deleted
    // tenant, whose dropped storage is the right state, and saying so would cost one line.
    installMigrationDriver()
    const run = await runCommand(TenantHeal, [`--tenant=${DELETED}`], wired([deletedTenant()]))

    assert.isTrue(logged(run.logs, 'No tenants to heal.'))
    assert.isFalse(logged(run.logs, 'deleted'), 'and the word does not appear anywhere')
  })

  test('an untargeted sweep never sees a deleted tenant at all', async ({ assert }) => {
    // The other half: the two selections disagree about what they FETCH and agree about what they
    // heal, which is why this case and the one above read the same.
    installMigrationDriver()
    const run = await runCommand(TenantHeal, ['--force'], wired([deletedTenant()]))

    assert.isTrue(logged(run.logs, 'No tenants to heal.'))
  })

  test('--dry-run lists the targets, names the doctor check, and asks nothing', async ({
    assert,
  }) => {
    // Driven with no trap set, so a prompt would not resolve: reaching the listing is the evidence
    // that the dry run returns before the question.
    installMigrationDriver()
    const run = await runCommand(
      TenantHeal,
      ['--dry-run'],
      wired([buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'failed' })])
    )

    assert.isTrue(logged(run.logs, '1 tenant(s) would be healed'))
    assert.isTrue(logged(run.logs, TENANT_A))
    assert.isTrue(logged(run.logs, 'tenant:doctor --check=migration_drift'))
    assert.isFalse(logged(run.logs, 'Done:'), 'and it never reaches the sweep')
  })

  test('an UNTARGETED sweep asks before healing, and a rejection heals nothing', async ({
    assert,
  }) => {
    const kernel = await makeAceKernel(
      wired([buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'failed' })])
    )
    installMigrationDriver()
    const command = (await kernel.create(TenantHeal as never, [])) as TenantHeal
    command.prompt.trap('Heal all 1 non-deleted tenant(s)?').reject()

    await command.exec()

    assert.isTrue(logged(readLogs(kernel), 'Aborted.'))
    assert.isFalse(logged(readLogs(kernel), 'Done:'))
  })

  test('A TARGETED sweep SKIPS the question, which --force is not needed for', async ({
    assert,
  }) => {
    // The asymmetry this file exists to write down. The guard is `!targeted && !this.force`, so
    // naming a tenant is treated as the confirmation and no prompt is set up here at all. Reaching
    // the tally is the evidence, because an untrapped prompt would not have resolved.
    installMigrationDriver()
    const run = await runCommand(
      TenantHeal,
      [`--tenant=${TENANT_A}`],
      wired([buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'failed' })])
    )

    assert.isFalse(logged(run.logs, 'Aborted.'))
    assert.isTrue(logged(run.logs, 'Done:'), 'it reached the end with no question asked')
  })

  test('the concurrency flag is clamped by the same budget the migration sweep uses', async ({
    assert,
  }) => {
    // Asserted against the helper rather than through the command, because the command's only use
    // of it is choosing between a `for` loop and `mapWithConcurrency` and both end at the same
    // tally. What is worth pinning is that this command and `migration:tenant:run` share the
    // clamp, so a fleet-wide heal cannot open more connections than a fleet-wide migration.
    assert.equal(resolveMigrationConcurrency(undefined), 1)
    assert.isAbove(resolveMigrationConcurrency(4), 1)
  })
})
