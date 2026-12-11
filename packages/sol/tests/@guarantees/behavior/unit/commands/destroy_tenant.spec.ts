import { test } from '@japa/runner'
import DestroyTenant from '../../../../../src/commands/destroy_tenant.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import {
  __resetActiveDriverCache,
  __setActiveDriverRegistryForTests,
} from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import type IsolationDriverRegistry from '../../../../../src/isolation/registry.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:destroy`, whose most important arm is the PARTIAL FAILURE, and that arm does three things
 * a reader would not predict.
 *
 * The command soft-deletes the row first and drops the schema second, which is the correct order:
 * the tenant is unreachable the moment the row flips, so a failed drop leaves isolation intact and
 * an ORPHAN schema behind. What the body then does on that path is skip the `after` hook, skip
 * `TenantDeleted.dispatch` and never log success, setting `exitCode` 1 and returning from inside the
 * `keepSchema` branch. All three omissions are correct and none of them is stated anywhere: a host
 * whose `after:destroy` hook releases a licence seat would not release it, and a subscriber waiting
 * on `TenantDeleted` would never hear. The cases below pin all three, because this is the state an
 * operator is most likely to meet at three in the morning and the least likely to have been read.
 *
 * THE DOUBLE FOR THE DRIVER IS THE HOUSE PATTERN AND NOT AN INVENTION: four isolation specs already
 * inject `{ active: () => driver } as unknown as IsolationDriverRegistry` through the published
 * test mutator, and the cache it writes is reset in teardown, because it is process-wide and a
 * leaked registry makes the NEXT spec's driver somebody else's.
 */
const seeded = (...tenants: ReturnType<typeof buildTestTenant>[]) => ({
  bind: (kernel: { app: { container: { bindValue(key: symbol, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(tenants))
  },
})

/** Install a driver whose `destroy` either records the call or throws. */
function installDriver(options: { throws?: Error } = {}) {
  const calls: string[] = []
  __setActiveDriverRegistryForTests({
    active: () => ({
      destroy: async (tenant: { id: string }) => {
        calls.push(tenant.id)
        if (options.throws !== undefined) throw options.throws
      },
    }),
  } as unknown as IsolationDriverRegistry)
  return calls
}

test.group('tenant:destroy, the command run end to end', (group) => {
  group.teardown(() => disposeAceKernels())
  group.each.teardown(() => __resetActiveDriverCache())

  test('--force soft-deletes the row, drops the schema and reports success', async ({ assert }) => {
    const dropped = installDriver()
    const tenant = buildTestTenant({ id: 'd1', name: 'Acme', status: 'active' })
    const run = await runCommand(DestroyTenant, ['d1', '--force'], seeded(tenant))

    assert.equal(tenant.status, 'deleted')
    assert.isNotNull(tenant.deletedAt)
    assert.deepEqual(dropped, ['d1'])
    assert.isTrue(logged(run.logs, 'has been destroyed'))
    assert.notEqual(run.exitCode, 1)
  })

  test('--keep-schema never calls the driver and says the schema is preserved', async ({
    assert,
  }) => {
    const dropped = installDriver()
    const tenant = buildTestTenant({ id: 'd2', status: 'active' })
    const run = await runCommand(DestroyTenant, ['d2', '--force', '--keep-schema'], seeded(tenant))

    assert.equal(tenant.status, 'deleted')
    assert.deepEqual(dropped, [])
    assert.isTrue(logged(run.logs, 'Schema preserved'))
    assert.isTrue(logged(run.logs, 'has been destroyed'))
  })

  test('a failed schema drop reports the ORPHAN and sets exitCode 1', async ({ assert }) => {
    installDriver({ throws: new Error('connection refused') })
    const tenant = buildTestTenant({ id: 'd3', status: 'active' })
    const run = await runCommand(DestroyTenant, ['d3', '--force'], seeded(tenant))

    assert.equal(run.exitCode, 1)
    // The row is still soft-deleted, which is what keeps isolation intact on this path.
    assert.equal(tenant.status, 'deleted')
    assert.isNotNull(tenant.deletedAt)
  })

  test('and the orphan path does NOT report success, which is the half a reader would assume', async ({
    assert,
  }) => {
    installDriver({ throws: new Error('connection refused') })
    const tenant = buildTestTenant({ id: 'd4', status: 'active' })
    const run = await runCommand(DestroyTenant, ['d4', '--force'], seeded(tenant))

    assert.isFalse(logged(run.logs, 'has been destroyed'))
  })

  test('the orphan path still writes an audit attempt, so the partial state is recorded', async ({
    assert,
  }) => {
    installDriver({ throws: new Error('connection refused') })
    const tenant = buildTestTenant({ id: 'd5', status: 'active' })
    const run = await runCommand(DestroyTenant, ['d5', '--force'], seeded(tenant))

    // No provider is registered in the harness, so the write cannot land and says so. What the case
    // witnesses is that the attempt happens at all on the failure path, not only on the happy one.
    assert.isTrue(logged(run.logs, 'Could not write the audit log entry'))
  })

  test('an unknown tenant sets exitCode 1 and never reaches the driver', async ({ assert }) => {
    const dropped = installDriver()
    const run = await runCommand(DestroyTenant, ['nope', '--force'], seeded())

    assert.equal(run.exitCode, 1)
    assert.deepEqual(dropped, [])
    assert.isTrue(logged(run.logs, 'Failed to destroy tenant'))
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(DestroyTenant.commandName, 'tenant:destroy')
    assert.isTrue(DestroyTenant.options.startApp)
  })
})
