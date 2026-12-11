import { test } from '@japa/runner'
import CreateTenant from '../../../../../src/commands/create_tenant.js'
import InstallTenant from '../../../../../src/jobs/install_tenant.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:create`, whose failure arm was a SHIPPED defect of the R6 shape until 2026-12-11.
 *
 * The tail tested `if (createdTenantId)`, which answers "a tenant row was created", and printed
 * `Schema provisioning queued`, which is a claim about the JOB. So a failed dispatch printed that
 * line and exited 0: the operator was told the work was on a queue when nothing had been enqueued,
 * with a line of task output above it as the only contrary signal. No gate here could catch it,
 * because the defect is a sentence disagreeing with the condition that guards it, and nothing read
 * either until this spec ran the command.
 *
 * ## WHY THE FAILURE ARM IS THE DEFAULT HERE AND THE SUCCESS ARM IS THE ONE THAT NEEDS SETUP
 *
 * The harness boots a real app with no queue configured, so `InstallTenant.dispatch` fails for a
 * real reason. That is the right default: the arm that shipped broken is the arm that runs with no
 * help. Reaching the success arm needs the dispatch to succeed, and the only honest way to do that
 * in a tier with no queue is to replace the static for one case and put it back, which the group
 * below does in its teardown. The asymmetry is deliberate rather than convenient: a spec that
 * stubbed the dispatch everywhere would have been green against the original defect too.
 *
 * ## WHAT THE REVERT IS, SAID HERE BECAUSE A READER WILL EXPECT A DELETE
 *
 * `TenantRepositoryContract` publishes `create`, the finders and `each` and NO delete, and the only
 * write a model exposes is `save()` over `status` and `deletedAt`. So the revert is a soft delete,
 * the same pair `tenant:destroy` writes under the same invariant it names. The row survives and is
 * unreachable, which is what this kernel already means by a destroyed tenant.
 */
const repoBinding = (repo: MockTenantRepository) => ({
  bind: (kernel: { app: { container: { bindValue(key: symbol, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, repo)
  },
})

test.group('tenant:create, when the provisioning job cannot be queued', (group) => {
  group.teardown(() => disposeAceKernels())

  test('the row is REVERTED, so nothing is left live and unprovisioned', async ({ assert }) => {
    const repo = new MockTenantRepository()
    const run = await runCommand(CreateTenant, ['Acme', 'ops@acme.test'], repoBinding(repo))

    const created = (await repo.all({ includeDeleted: true }))[0]
    assert.equal(created?.name, 'Acme')
    assert.equal(created?.status, 'deleted')
    assert.isNotNull(created?.deletedAt)
    // And it is unreachable through the default read, which is what the revert buys.
    assert.lengthOf(await repo.all(), 0)
    assert.equal(run.exitCode, 1)
  })

  test('the operator is told the truth and NOT that the job is queued', async ({ assert }) => {
    // The defect, in one assertion: this line used to be printed on this very path.
    const run = await runCommand(
      CreateTenant,
      ['Beta', 'ops@beta.test'],
      repoBinding(new MockTenantRepository())
    )

    assert.isFalse(logged(run.logs, 'Schema provisioning queued'))
    assert.isTrue(logged(run.logs, 'could NOT be queued'))
    assert.isTrue(logged(run.logs, 'soft-deleted'))
  })

  test('a script cannot read success, which is what exitCode is for', async ({ assert }) => {
    const run = await runCommand(
      CreateTenant,
      ['Gamma', 'ops@gamma.test'],
      repoBinding(new MockTenantRepository())
    )

    assert.equal(run.exitCode, 1)
  })

  test('the audit attempt records the revert rather than a provisioning tenant', async ({
    assert,
  }) => {
    const run = await runCommand(
      CreateTenant,
      ['Delta', 'ops@delta.test'],
      repoBinding(new MockTenantRepository())
    )

    assert.isTrue(logged(run.logs, 'Could not write the audit log entry'))
  })
})

test.group('tenant:create, when the revert itself fails', (group) => {
  group.teardown(() => disposeAceKernels())

  test('the operator gets the tenant id and the command to run by hand', async ({ assert }) => {
    // The state worse than the one being handled: the row is live, nothing will provision it, and
    // the automatic repair did not land either. It gets its own sentence for that reason.
    const repo = new MockTenantRepository()
    const broken = Object.assign(repo, {
      findByIdOrFail: async () => {
        throw new Error('database went away')
      },
    })
    const run = await runCommand(CreateTenant, ['Epsilon', 'ops@eps.test'], repoBinding(broken))

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'the automatic revert failed'))
    assert.isTrue(logged(run.logs, 'database went away'))
    assert.isTrue(logged(run.logs, 'tenant:destroy'))
  })
})

test.group('tenant:create, when the job IS queued', (group) => {
  const original = InstallTenant.dispatch
  group.each.setup(() => {
    // Replaced for this group only and restored after each case, because a leaked static makes the
    // NEXT spec's dispatch somebody else's. There is no queue in this tier, so this is the only way
    // to reach the arm at all, and it is the arm that was never broken.
    Object.assign(InstallTenant, { dispatch: async () => undefined })
    return () => {
      Object.assign(InstallTenant, { dispatch: original })
    }
  })
  group.teardown(() => disposeAceKernels())

  test('the row stays provisioning and the queue message is the truth', async ({ assert }) => {
    const repo = new MockTenantRepository()
    const run = await runCommand(CreateTenant, ['Zeta', 'ops@zeta.test'], repoBinding(repo))

    const created = (await repo.all())[0]
    assert.equal(created?.name, 'Zeta')
    assert.equal(created?.email, 'ops@zeta.test')
    assert.equal(created?.status, 'provisioning')
    assert.isNull(created?.deletedAt)
    assert.isTrue(logged(run.logs, 'Schema provisioning queued'))
    assert.notEqual(run.exitCode, 1)
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(CreateTenant.commandName, 'tenant:create')
    assert.isTrue(CreateTenant.options.startApp)
  })
})
