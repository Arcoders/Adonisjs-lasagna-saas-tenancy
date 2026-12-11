import { test } from '@japa/runner'
import { BaseCommand, flags, ListLoader } from '@adonisjs/core/ace'
import type { Kernel } from '@adonisjs/core/ace'
import TenantSeed from '../../../../../src/commands/tenant_seed.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'
import {
  bootedMigrationConfig,
  installMigrationDriver,
  tenantsOf,
} from '../../../../helpers/migration_command_harness.js'
import type { TenantMetadata, TenantModelContract } from '../../../../../src/types/contracts.js'

/**
 * `tenant:seed`, whose two decisions are both about WHICH tenants it will touch and whose third is
 * about how a failure propagates.
 *
 * IT SELECTS ACTIVE TENANTS AND NOTHING ELSE, through `repo.all({ statuses: ['active'] })`, and the
 * `--tenant` filter is then applied IN MEMORY over that result. So naming a suspended, failed or
 * provisioning tenant yields "No matching active tenants found." rather than that tenant being
 * seeded or refused, which reads as "no such tenant". Its LIF-02 comment argues the narrow admission
 * set from exactly this fact, and the set and the query agree, which is the pleasant case.
 *
 * ITS CONNECTION STEP IS A SEPARATE FAILURE FROM ITS SEED STEP and the two report differently. A
 * `driver.connect` that throws is caught, logged as "Could not open connection", and the tenant is
 * counted failed without the seeder ever being spawned. A seeder that exits non-zero is counted
 * failed with no message of this command's own, because the inner command already printed. Both are
 * below, because the difference decides where an operator looks.
 *
 * AND `--continue-on-error` IS THE DEFAULT-OFF SHAPE, so one failure stops the sweep. The `break` is
 * checked AFTER the counters, so the failing tenant is counted and the remaining ones are not
 * visited at all rather than counted as skipped.
 */
const ACTIVE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ACTIVE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

/** What the fake `db:seed` was asked, since this command's whole output is which tenants it ran. */
const seeder: { calls: { connection?: string; files?: string[] }[]; exitCode: number } = {
  calls: [],
  exitCode: 0,
}

class FakeSeed extends BaseCommand {
  static readonly commandName = 'db:seed'
  static readonly description = 'A stand-in for Lucid seeder command'

  @flags.string({ flagName: 'connection', required: false })
  declare connection?: string

  @flags.array({ flagName: 'files', required: false })
  declare files?: string[]

  async run() {
    seeder.calls.push({
      ...(this.connection === undefined ? {} : { connection: this.connection }),
      ...(this.files === undefined ? {} : { files: this.files }),
    })
    this.exitCode = seeder.exitCode
  }
}

const wired = (seeded: TenantModelContract<TenantMetadata>[]) => ({
  bind: (kernel: Kernel) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(seeded))
    kernel.addLoader(new ListLoader([FakeSeed]))
  },
})

const twoActive = () => [
  buildTestTenant({ id: ACTIVE_A, name: 'Alpha', status: 'active' }),
  buildTestTenant({ id: ACTIVE_B, name: 'Beta', status: 'active' }),
]

test.group('tenant:seed', (group) => {
  group.each.setup(() => {
    seeder.calls = []
    seeder.exitCode = 0
    __resetConfigForTests()
    bootedMigrationConfig()
    return () => {
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('a fleet with no ACTIVE tenant reads as empty, whatever else is in it', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const run = await runCommand(
      TenantSeed,
      [],
      wired([
        buildTestTenant({ id: ACTIVE_A, status: 'suspended' }),
        buildTestTenant({ id: ACTIVE_B, status: 'failed' }),
      ])
    )

    assert.isTrue(logged(run.logs, 'No matching active tenants found.'))
    assert.deepEqual(calls, [])
    assert.deepEqual(seeder.calls, [])
  })

  test('it connects per tenant and seeds through that tenant own connection name', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const run = await runCommand(TenantSeed, [], wired(twoActive()))

    assert.deepEqual(tenantsOf(calls, 'connect'), [ACTIVE_A, ACTIVE_B])
    assert.deepEqual(seeder.calls, [
      { connection: `tenant_${ACTIVE_A}` },
      { connection: `tenant_${ACTIVE_B}` },
    ])
    assert.isTrue(logged(run.logs, 'Done: 2 succeeded, 0 failed'))
  })

  test('--files is forwarded to the seeder, repeated once per file', async ({ assert }) => {
    installMigrationDriver()
    await runCommand(
      TenantSeed,
      ['--files', 'database/seeders/plans.ts', '--files', 'database/seeders/roles.ts'],
      wired([buildTestTenant({ id: ACTIVE_A, status: 'active' })])
    )

    assert.deepEqual(seeder.calls, [
      {
        connection: `tenant_${ACTIVE_A}`,
        files: ['database/seeders/plans.ts', 'database/seeders/roles.ts'],
      },
    ])
  })

  test('--tenant naming a NON-ACTIVE tenant reads as empty, since the filter is in memory', async ({
    assert,
  }) => {
    // The consequence of selecting by status in the query and filtering by id afterwards: the
    // tenant an operator named exists, and the answer is the one for a tenant that does not.
    installMigrationDriver()
    const run = await runCommand(
      TenantSeed,
      [`--tenant=${ACTIVE_B}`],
      wired([
        buildTestTenant({ id: ACTIVE_A, status: 'active' }),
        buildTestTenant({ id: ACTIVE_B, status: 'suspended' }),
      ])
    )

    assert.isTrue(logged(run.logs, 'No matching active tenants found.'))
    assert.deepEqual(seeder.calls, [])
  })

  test('a COMMA list in --tenant is split, which it was not until 2026-12-11', async ({
    assert,
  }) => {
    // The witness the comma repair owed this command. It was the third of three that the census
    // behind that repair missed, because the census keyed on the field name `tenantsIds` and this
    // command calls its field `tenant`. Here the filter is an in-memory `includes`, so
    // `--tenant=a,b` matched nothing and the command answered "No matching active tenants found.",
    // which is the same sentence it gives for a fleet with no active tenant at all.
    installMigrationDriver()
    const run = await runCommand(
      TenantSeed,
      [`--tenant=${ACTIVE_A},${ACTIVE_B}`],
      wired(twoActive())
    )

    assert.deepEqual(
      seeder.calls.map((call) => call.connection),
      [`tenant_${ACTIVE_A}`, `tenant_${ACTIVE_B}`],
      'both named tenants were understood from one comma-separated value'
    )
    assert.isTrue(logged(run.logs, 'Done: 2 succeeded, 0 failed'))
  })

  test('a CONNECTION failure is reported as its own thing and never reaches the seeder', async ({
    assert,
  }) => {
    const calls = installMigrationDriver({
      failConnectFor: [ACTIVE_A],
      message: 'too many connections',
    })

    const run = await runCommand(TenantSeed, ['--continue-on-error'], wired(twoActive()))

    assert.isTrue(logged(run.logs, `Could not open connection for ${ACTIVE_A}`))
    assert.isTrue(logged(run.logs, 'too many connections'))
    assert.deepEqual(
      seeder.calls.map((call) => call.connection),
      [`tenant_${ACTIVE_B}`],
      'the tenant whose connection failed was never seeded'
    )
    assert.deepEqual(tenantsOf(calls, 'connect'), [ACTIVE_A, ACTIVE_B])
    assert.equal(run.exitCode, 1)
  })

  test('a SEEDER that exits non-zero fails its tenant with no message of this command own', async ({
    assert,
  }) => {
    // The other failure, and the difference is where an operator looks: the inner command has
    // already printed, so this one adds a count and nothing else.
    seeder.exitCode = 4
    installMigrationDriver()

    const run = await runCommand(TenantSeed, ['--continue-on-error'], wired(twoActive()))

    assert.lengthOf(seeder.calls, 2, 'both were attempted')
    assert.isFalse(logged(run.logs, 'Could not open connection'))
    assert.isTrue(logged(run.logs, 'Done: 0 succeeded, 2 failed'))
    assert.equal(run.exitCode, 1)
  })

  test('without --continue-on-error the first failure stops the sweep', async ({ assert }) => {
    // The `break` sits AFTER the counters, so the failing tenant is counted and the rest are never
    // visited rather than counted as skipped, which is why the tally reads 0 and 1 over a fleet of
    // two.
    seeder.exitCode = 4
    installMigrationDriver()

    const run = await runCommand(TenantSeed, [], wired(twoActive()))

    assert.lengthOf(seeder.calls, 1, 'the second tenant was never reached')
    assert.isTrue(logged(run.logs, 'Done: 0 succeeded, 1 failed'))
    assert.equal(run.exitCode, 1)
  })
})
