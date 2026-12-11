import { test } from '@japa/runner'
import SuspendTenant from '../../../../../src/commands/suspend_tenant.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:suspend`, the mirror of `tenant:activate`, and the asymmetry is the reason it gets its
 * own cases rather than a shared table.
 *
 * The two commands look like one body with a word swapped, and they are not: activate's guard arm
 * is `isActive`, so it admits BOTH `suspended` and `failed`, while suspend's guard arm is
 * `isSuspended`, so it admits `active`, `failed` AND `provisioning`. A tenant mid-provision can
 * therefore be suspended, which is either correct or a defect depending on a decision nobody has
 * written down, and the case below pins today's behaviour so the next reader argues with a measured
 * fact instead of guessing. That is the whole value of covering a mirror pair separately: a shared
 * fixture would have hidden the difference by construction.
 */
const seeded = (...tenants: ReturnType<typeof buildTestTenant>[]) => ({
  bind: (kernel: { app: { container: { bindValue(key: symbol, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(tenants))
  },
})

test.group('tenant:suspend, the command run end to end', (group) => {
  group.teardown(() => disposeAceKernels())

  test('an active tenant is suspended and the success is reported', async ({ assert }) => {
    const tenant = buildTestTenant({ id: 's1', name: 'Acme', status: 'active' })
    const run = await runCommand(SuspendTenant, ['s1'], seeded(tenant))

    assert.equal(tenant.status, 'suspended')
    assert.isTrue(logged(run.logs, 'has been suspended'))
    assert.isTrue(logged(run.logs, 'Acme'))
    assert.notEqual(run.exitCode, 1)
  })

  test('an already suspended tenant warns, and is NOT reported as suspended', async ({
    assert,
  }) => {
    const tenant = buildTestTenant({ id: 's2', status: 'suspended' })
    const run = await runCommand(SuspendTenant, ['s2'], seeded(tenant))

    assert.isTrue(logged(run.logs, 'is already suspended'))
    assert.isFalse(logged(run.logs, 'has been suspended'))
    assert.notEqual(run.exitCode, 1)
  })

  test('a PROVISIONING tenant is suspended, which is the asymmetry with tenant:activate', async ({
    assert,
  }) => {
    // activate's guard is `isActive` and suspend's is `isSuspended`, so this arm exists here and
    // has no counterpart there. Pinned rather than endorsed: if a tenant mid-provision should be
    // refused, this case is where that decision becomes visible.
    const tenant = buildTestTenant({ id: 's3', status: 'provisioning' })
    const run = await runCommand(SuspendTenant, ['s3'], seeded(tenant))

    assert.equal(tenant.status, 'suspended')
    assert.isTrue(logged(run.logs, 'has been suspended'))
  })

  test('an unknown tenant sets exitCode 1 and reports it, rather than throwing out of run', async ({
    assert,
  }) => {
    const run = await runCommand(SuspendTenant, ['nope'], seeded())

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'Failed to suspend tenant'))
  })

  test('the audit write failing does not fail the command', async ({ assert }) => {
    const tenant = buildTestTenant({ id: 's4', status: 'active' })
    const run = await runCommand(SuspendTenant, ['s4'], seeded(tenant))

    assert.isTrue(logged(run.logs, 'Could not write the audit log entry'))
    assert.equal(tenant.status, 'suspended')
    assert.notEqual(run.exitCode, 1)
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(SuspendTenant.commandName, 'tenant:suspend')
    assert.isTrue(SuspendTenant.options.startApp)
  })
})
