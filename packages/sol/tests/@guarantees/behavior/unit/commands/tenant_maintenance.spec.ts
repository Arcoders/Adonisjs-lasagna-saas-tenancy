import { test } from '@japa/runner'
import TenantMaintenance from '../../../../../src/commands/tenant_maintenance.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:maintenance`, and the two arms worth the whole file are the ones that handle a host model
 * which does NOT implement maintenance at all.
 *
 * `isMaintenance`, `enterMaintenance` and `exitMaintenance` are OPTIONAL members of
 * `TenantModelContract`, so a host that never added the column satisfies the type completely and
 * the compiler has nothing to say. The command checks `typeof tenant.enterMaintenance !== 'function'`
 * and refuses with a message naming the repair, which is a control that exists only in the body and
 * can only be witnessed by running it. `buildTestTenant` is exactly such a model, so the degraded
 * arms need no fixture of their own: the default double IS the host that never added the column.
 *
 * THE TWO ARMS ARE NOT SYMMETRIC AND THAT IS THE FINDING. Entering maintenance on a model with no
 * methods is an ERROR with `exitCode` 1, because the operator asked for something the model cannot
 * do. Leaving it is a WARNING with no exit code, because `!tenant.isMaintenance` is checked FIRST
 * and `undefined` is falsy, so the command answers "not in maintenance mode" and never reaches the
 * `typeof` guard below it. Both are defensible and they are different, and the difference is
 * invisible to every gate in this repository.
 */
const seeded = (...tenants: ReturnType<typeof buildTestTenant>[]) => ({
  bind: (kernel: { app: { container: { bindValue(key: symbol, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(tenants))
  },
})

/** The double plus the three optional members, which is the host that DID add the column. */
function withMaintenance(id: string, inMaintenance = false) {
  const tenant = buildTestTenant({ id, name: `Host ${id}`, status: 'active' }) as ReturnType<
    typeof buildTestTenant
  > & {
    isMaintenance: boolean
    maintenanceMessage: string | null
    enterMaintenance(message: string | null): Promise<void>
    exitMaintenance(): Promise<void>
  }
  tenant.isMaintenance = inMaintenance
  tenant.maintenanceMessage = null
  tenant.enterMaintenance = async (message: string | null) => {
    tenant.isMaintenance = true
    tenant.maintenanceMessage = message
  }
  tenant.exitMaintenance = async () => {
    tenant.isMaintenance = false
    tenant.maintenanceMessage = null
  }
  return tenant
}

test.group('tenant:maintenance, a host model that implements it', (group) => {
  group.teardown(() => disposeAceKernels())

  test('entering maintenance sets the flag and reports success', async ({ assert }) => {
    const tenant = withMaintenance('m1')
    const run = await runCommand(TenantMaintenance, ['m1'], seeded(tenant))

    assert.isTrue(tenant.isMaintenance)
    assert.isTrue(logged(run.logs, 'entered maintenance mode'))
    assert.notEqual(run.exitCode, 1)
  })

  test('the --message flag reaches the model, which is what the 503 body reads', async ({
    assert,
  }) => {
    const tenant = withMaintenance('m2')
    await runCommand(TenantMaintenance, ['m2', '--message=back at six'], seeded(tenant))

    assert.equal(tenant.maintenanceMessage, 'back at six')
  })

  test('with no --message the model is handed null rather than undefined', async ({ assert }) => {
    // `this.message ?? null` is the body's own normalisation, and the difference matters to a
    // column that is NOT NULL-able in one host and nullable in another.
    const tenant = withMaintenance('m3')
    await runCommand(TenantMaintenance, ['m3'], seeded(tenant))

    assert.isNull(tenant.maintenanceMessage)
  })

  test('entering twice warns and does not re-enter', async ({ assert }) => {
    const tenant = withMaintenance('m4', true)
    const run = await runCommand(TenantMaintenance, ['m4'], seeded(tenant))

    assert.isTrue(logged(run.logs, 'is already in maintenance mode'))
    assert.isFalse(logged(run.logs, 'entered maintenance mode'))
  })

  test('--off leaves maintenance and reports it', async ({ assert }) => {
    const tenant = withMaintenance('m5', true)
    const run = await runCommand(TenantMaintenance, ['m5', '--off'], seeded(tenant))

    assert.isFalse(tenant.isMaintenance)
    assert.isTrue(logged(run.logs, 'exited maintenance mode'))
  })

  test('--off on a tenant that is not in maintenance warns and does nothing', async ({
    assert,
  }) => {
    const tenant = withMaintenance('m6', false)
    const run = await runCommand(TenantMaintenance, ['m6', '--off'], seeded(tenant))

    assert.isTrue(logged(run.logs, 'is not in maintenance mode'))
    assert.isFalse(logged(run.logs, 'exited maintenance mode'))
  })
})

test.group('tenant:maintenance, a host model that never added the column', (group) => {
  group.teardown(() => disposeAceKernels())

  test('entering REFUSES with exitCode 1 and names the repair', async ({ assert }) => {
    // The default double has none of the three optional members, which is the host the `typeof`
    // guard exists for and which satisfies `TenantModelContract` completely.
    const tenant = buildTestTenant({ id: 'm7', status: 'active' })
    const run = await runCommand(TenantMaintenance, ['m7'], seeded(tenant))

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'does not implement enterMaintenance()'))
    assert.isTrue(logged(run.logs, 'add the column and methods'))
  })

  test('--off WARNS instead, with no exit code, because the falsy flag is read first', async ({
    assert,
  }) => {
    // Not a copy of the case above: `!tenant.isMaintenance` is checked before the `typeof` guard,
    // and `undefined` is falsy, so this path never reaches the refusal its sibling reaches.
    const tenant = buildTestTenant({ id: 'm8', status: 'active' })
    const run = await runCommand(TenantMaintenance, ['m8', '--off'], seeded(tenant))

    assert.notEqual(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'is not in maintenance mode'))
    assert.isFalse(logged(run.logs, 'does not implement exitMaintenance()'))
  })

  test('an unknown tenant sets exitCode 1 and reports the toggle failure', async ({ assert }) => {
    const run = await runCommand(TenantMaintenance, ['nope'], seeded())

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'Failed to toggle maintenance'))
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(TenantMaintenance.commandName, 'tenant:maintenance')
    assert.isTrue(TenantMaintenance.options.startApp)
  })
})
