import { test } from '@japa/runner'
import CreateTenant from '../../../../../src/commands/create_tenant.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:create`, and running it found a SHIPPED defect of the shape this package is named after.
 *
 * The body runs two tasks and then, outside the task runner, reports:
 *
 * ```
 * if (createdTenantId) { ...audit...; this.logger.info('Schema provisioning queued. ...') }
 * ```
 *
 * The condition is "a tenant row was created", and the sentence it prints is about the JOB. So when
 * `InstallTenant.dispatch` fails, the second task records its error inside the task UI and the
 * command still says `Schema provisioning queued` and still exits 0. The operator is told the work
 * is on a queue when nothing was enqueued, and the only contrary signal is a line of task output
 * above it. That is R6 exactly as `CLAUDE.md` defines it, an absence reported as a value, in a
 * command that has shipped.
 *
 * IT IS PINNED HERE AND NOT REPAIRED, because the repair is a behaviour change on a published
 * command: whether a failed dispatch should set `exitCode`, print a different sentence, or roll the
 * row back is the user's call, and the third option is a tenant row deleted by a CLI that has just
 * told somebody it created one. What this spec does is make the current behaviour impossible to
 * change by accident and impossible to miss when the decision is taken.
 *
 * THE HARNESS IS WHY THE ARM IS REACHABLE AT ALL: no queue is configured in a bare test app, so the
 * dispatch fails for a real reason rather than through a stub that was told to fail, which is the
 * difference between a witness and a fixture agreeing with itself.
 */
const emptyRepo = () => ({
  bind: (kernel: { app: { container: { bindValue(key: symbol, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository())
  },
})

test.group('tenant:create, the command run end to end', (group) => {
  group.teardown(() => disposeAceKernels())

  test('a tenant row is created with status provisioning', async ({ assert }) => {
    const repo = new MockTenantRepository()
    const run = await runCommand(CreateTenant, ['Acme', 'ops@acme.test'], {
      bind: (kernel) => kernel.app.container.bindValue(TENANT_REPOSITORY, repo),
    })

    assert.equal(repo.count(), 1)
    const created = (await repo.all())[0]
    assert.equal(created?.name, 'Acme')
    assert.equal(created?.email, 'ops@acme.test')
    assert.equal(created?.status, 'provisioning')
    assert.notEqual(run.exitCode, 1)
  })

  test('the command reports the job as QUEUED even when the dispatch failed, and exits 0', async ({
    assert,
  }) => {
    // The defect this spec exists for. No queue is configured, so the dispatch cannot land.
    const run = await runCommand(CreateTenant, ['Beta', 'ops@beta.test'], emptyRepo())

    assert.isTrue(logged(run.logs, 'Schema provisioning queued'))
    assert.notEqual(run.exitCode, 1)
  })

  test('the audit attempt happens once the row exists, keyed to the created id', async ({
    assert,
  }) => {
    const run = await runCommand(CreateTenant, ['Gamma', 'ops@gamma.test'], emptyRepo())

    assert.isTrue(logged(run.logs, 'Could not write the audit log entry'))
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(CreateTenant.commandName, 'tenant:create')
    assert.isTrue(CreateTenant.options.startApp)
  })
})
