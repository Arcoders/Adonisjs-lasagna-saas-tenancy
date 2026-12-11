import { test } from '@japa/runner'
import ActivateTenant from '../../../../../src/commands/activate_tenant.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:activate`, and THE FIRST COMMAND THIS REPOSITORY HAS EVER RUN.
 *
 * ## WHY THAT SENTENCE IS TRUE AND WHAT IT COST
 *
 * `command_manifest.spec.ts` closes its docblock with the gap in those words: "no spec here can
 * construct a command, so nothing in this repository has ever RUN one", and it names that as the
 * sharpest instance of what the missing tier costs. The measured consequence is in the coverage
 * report: `src/commands/` is 34 files and 3919 statements at **1.5%**, the largest single hole in a
 * package measuring 69.5 overall, and 3859 of those statements are reached by nothing.
 *
 * `tests/helpers/ace_harness.ts` carries why it is possible now and why the reason on file for it
 * being impossible had gone stale. The short version is that 28 of the 34 command modules import
 * cleanly in a bare process today, so the blanket claim that none can be imported held when it was
 * written and not since.
 *
 * ## WHAT THESE CASES ASSERT, AND IT IS BEHAVIOUR RATHER THAN LINES
 *
 * The command has four outcomes and three of them are easy to get wrong in a way no type catches:
 * the already-active arm must NOT activate again and must not report success, the failure arm must
 * set `exitCode` rather than throwing out of `run`, and a failure to write the audit entry must NOT
 * fail the command. That last one is not a guess: it was observed on the first run of the harness,
 * where the audit write warns `not configured` on a host with no provider and the command still
 * exits 0. A spec that only checked the happy path would have left the most load-bearing of the
 * four unwitnessed, since it is the one a reader would expect to go the other way.
 */
const seeded = (...tenants: ReturnType<typeof buildTestTenant>[]) => ({
  bind: (kernel: { app: { container: { bindValue(key: symbol, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(tenants))
  },
})

test.group('tenant:activate, the command run end to end', (group) => {
  group.teardown(() => disposeAceKernels())

  test('a suspended tenant is activated and the success is reported', async ({ assert }) => {
    const tenant = buildTestTenant({ id: 't1', name: 'Acme', status: 'suspended' })
    const run = await runCommand(ActivateTenant, ['t1'], seeded(tenant))

    assert.equal(tenant.status, 'active')
    assert.isTrue(logged(run.logs, 'has been activated'))
    assert.isTrue(logged(run.logs, 'Acme'))
    assert.notEqual(run.exitCode, 1)
  })

  test('a failed tenant is activated too, because the arm is "not active" and not "suspended"', async ({
    assert,
  }) => {
    const tenant = buildTestTenant({ id: 't2', status: 'failed' })
    const run = await runCommand(ActivateTenant, ['t2'], seeded(tenant))

    assert.equal(tenant.status, 'active')
    assert.isTrue(logged(run.logs, 'has been activated'))
  })

  test('an already active tenant warns, and is NOT reported as activated', async ({ assert }) => {
    const tenant = buildTestTenant({ id: 't3', name: 'Already', status: 'active' })
    const run = await runCommand(ActivateTenant, ['t3'], seeded(tenant))

    assert.isTrue(logged(run.logs, 'is already active'))
    assert.isFalse(logged(run.logs, 'has been activated'))
    assert.notEqual(run.exitCode, 1)
  })

  test('an unknown tenant sets exitCode 1 and reports it, rather than throwing out of run', async ({
    assert,
  }) => {
    const run = await runCommand(ActivateTenant, ['nope'], seeded())

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'Failed to activate tenant'))
    assert.isFalse(logged(run.logs, 'has been activated'))
  })

  test('the audit write failing does not fail the command, which is the arm a reader expects to go the other way', async ({
    assert,
  }) => {
    const tenant = buildTestTenant({ id: 't4', status: 'suspended' })
    const run = await runCommand(ActivateTenant, ['t4'], seeded(tenant))

    // No provider is registered in the harness app, so the audit write cannot land and says so.
    assert.isTrue(logged(run.logs, 'Could not write the audit log entry'))
    // And the activation still happened and still reported success.
    assert.equal(tenant.status, 'active')
    assert.isTrue(logged(run.logs, 'has been activated'))
    assert.notEqual(run.exitCode, 1)
  })

  test('the declared command name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(ActivateTenant.commandName, 'tenant:activate')
    assert.isTrue(ActivateTenant.options.startApp)
  })
})
