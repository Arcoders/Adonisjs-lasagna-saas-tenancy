import { test } from '@japa/runner'
import TenantVectorProvision from '../../../../../src/commands/tenant_vector_provision.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import { Database } from '@adonisjs/lucid/database'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'
import {
  bootedMigrationConfig,
  installMigrationDriver,
} from '../../../../helpers/migration_command_harness.js'
import type { TenantMetadata, TenantModelContract } from '../../../../../src/types/contracts.js'

/**
 * The repository AND a `Database`, and the second one is a measurement rather than a convenience.
 *
 * `provisionExtension` awaits `lazyDb()` on the line BEFORE the branch that decides an extension is
 * not applicable at all, so the `@adonisjs/lucid/services/db` service is resolved even on the
 * driver whose whole arm is "there is nothing to do here". That service is
 * `app.container.make(Database)` behind `app.booted`, so in a process with no Lucid configuration it
 * throws and the skip is unreachable: the first version of these cases logged NOTHING and exited
 * non-zero, which is how this was found. Binding the class is what lets the arm run, and the arm
 * existing for a test driver while needing a configured database to be reached is the finding.
 */
const wiredTenants = (seeded: TenantModelContract<TenantMetadata>[]) => ({
  bind: (kernel: { app: { container: { bindValue(key: never, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY as never, new MockTenantRepository(seeded))
    kernel.app.container.bindValue(Database as never, { manager: { get: () => undefined } })
  },
})

/**
 * `tenant:vector:provision`, the thinnest command of the five sweeps: it forwards three things to
 * `provisionVectorExtension` and renders the summary it gets back.
 *
 * WHAT THESE CASES CAN REACH AND WHAT THEY CANNOT, stated because the honest boundary here is
 * narrower than for the other four. The DDL this command exists to run needs a privileged
 * provisioning connection and a real PostgreSQL, so what a unit spec can drive is the two arms that
 * return BEFORE any statement: the `sqlite-memory` driver, for which an extension is not applicable
 * at all, and the summary rendering that every arm shares. The per-database `CREATE EXTENSION` path
 * belongs to the integration tier, and `provisionVectorExtension` already takes a `deps` record
 * carrying `getDriver`, `getDb` and `getRepo` for exactly that purpose, which this command does not
 * pass. Driving the command rather than the module is deliberate: what the command decides is the
 * wording, the exit code and that the flags reach the module at all.
 *
 * THE DRIVER NAME IS WHAT SELECTS THE SKIP, not a method on the driver. `provisionExtension`
 * compares `driver.name` against the literal `'sqlite-memory'`, so the arm is reachable only by
 * naming the double, and a case that made a method throw would never get there.
 */
const TENANT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

test.group('tenant:vector:provision', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    bootedMigrationConfig()
    return () => {
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('on sqlite-memory it says the extension is not applicable and provisions nothing', async ({
    assert,
  }) => {
    installMigrationDriver({ name: 'sqlite-memory' })
    const run = await runCommand(
      TenantVectorProvision,
      [],
      wiredTenants([buildTestTenant({ id: TENANT, status: 'active' })])
    )

    assert.isTrue(logged(run.logs, 'is not applicable, skipping'))
    assert.isTrue(logged(run.logs, 'pgvector: provisioned 0 database(s), 0 failed'))
    assert.isTrue(logged(run.logs, 'scope skipped'), 'and the scope says which arm answered')
    assert.notEqual(run.exitCode, 1, 'a skip is not a failure')
  })

  test('the summary names the driver, so a reader can tell WHY nothing happened', async ({
    assert,
  }) => {
    // The rendering is this command's whole contribution, and the driver name in it is what
    // distinguishes "nothing to do on this driver" from "nothing was done".
    installMigrationDriver({ name: 'sqlite-memory' })
    const run = await runCommand(TenantVectorProvision, [], wiredTenants([]))

    assert.isTrue(logged(run.logs, 'driver sqlite-memory'))
  })

  test('--dry-run changes the verb and the closing line rather than being silent', async ({
    assert,
  }) => {
    installMigrationDriver({ name: 'sqlite-memory' })
    const run = await runCommand(TenantVectorProvision, ['--dry-run'], wiredTenants([]))

    assert.isTrue(logged(run.logs, 'would provision'))
    assert.isTrue(logged(run.logs, 'Dry run complete'))
    assert.isFalse(logged(run.logs, 'pgvector provisioning complete'))
  })

  test('a real run closes with the success line and not the dry-run one', async ({ assert }) => {
    // The null arm of the case above: without it, both wordings could come from the same branch.
    installMigrationDriver({ name: 'sqlite-memory' })
    const run = await runCommand(TenantVectorProvision, [], wiredTenants([]))

    assert.isTrue(logged(run.logs, 'pgvector provisioning complete'))
    assert.isFalse(logged(run.logs, 'Dry run complete'))
  })
})
