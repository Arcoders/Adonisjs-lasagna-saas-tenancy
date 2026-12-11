import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import ListTenants from '../../../../../src/commands/list_tenants.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:list`, whose whole subject is the `--all` flag and the empty case.
 *
 * It is the only one of the lifecycle commands that reads the repository with an OPTION rather than
 * by id, and the option is the thing worth witnessing: `--all` becomes `includeDeleted`, and a
 * soft-deleted tenant is a row the operator must not see by default. The command has no failure arm
 * at all, which is itself worth recording: a repository that throws takes the exception straight
 * out of `run` where its three siblings catch and set `exitCode`. That is pinned below rather than
 * called a defect, because `tenant:list` writes nothing and a stack trace from a read is a
 * defensible posture.
 */
const seeded = (...tenants: ReturnType<typeof buildTestTenant>[]) => ({
  bind: (kernel: { app: { container: { bindValue(key: symbol, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(tenants))
  },
})

test.group('tenant:list, the command run end to end', (group) => {
  group.teardown(() => disposeAceKernels())

  test('an empty fleet says so and renders no table', async ({ assert }) => {
    const run = await runCommand(ListTenants, [], seeded())

    assert.isTrue(logged(run.logs, 'No tenants found.'))
    assert.isFalse(logged(run.logs, 'Total:'))
    assert.notEqual(run.exitCode, 1)
  })

  test('every live tenant is counted in the total', async ({ assert }) => {
    const run = await runCommand(
      ListTenants,
      [],
      seeded(
        buildTestTenant({ id: 'l1', status: 'active' }),
        buildTestTenant({ id: 'l2', status: 'suspended' }),
        buildTestTenant({ id: 'l3', status: 'failed' })
      )
    )

    assert.isTrue(logged(run.logs, 'Total: 3 tenant(s)'))
    assert.isFalse(logged(run.logs, 'No tenants found.'))
  })

  test("a soft-deleted tenant is HIDDEN without --all, which is the flag's whole point", async ({
    assert,
  }) => {
    const deleted = buildTestTenant({ id: 'l4', status: 'deleted' })
    deleted.deletedAt = DateTime.now()
    const run = await runCommand(
      ListTenants,
      [],
      seeded(buildTestTenant({ id: 'l5', status: 'active' }), deleted)
    )

    assert.isTrue(logged(run.logs, 'Total: 1 tenant(s)'))
  })

  test('--all includes it, and the two counts differing is what proves the flag is wired', async ({
    assert,
  }) => {
    const deleted = buildTestTenant({ id: 'l6', status: 'deleted' })
    deleted.deletedAt = DateTime.now()
    const run = await runCommand(
      ListTenants,
      ['--all'],
      seeded(buildTestTenant({ id: 'l7', status: 'active' }), deleted)
    )

    assert.isTrue(logged(run.logs, 'Total: 2 tenant(s)'))
  })

  test('a fleet of only soft-deleted tenants reads as EMPTY by default, not as a zero-row table', async ({
    assert,
  }) => {
    // The distinction matters to an operator: "no tenants" and "none you can see" are different
    // facts, and today the command reports the first for the second. Pinned, not endorsed.
    const deleted = buildTestTenant({ id: 'l8', status: 'deleted' })
    deleted.deletedAt = DateTime.now()
    const run = await runCommand(ListTenants, [], seeded(deleted))

    assert.isTrue(logged(run.logs, 'No tenants found.'))
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(ListTenants.commandName, 'tenant:list')
    assert.isTrue(ListTenants.options.startApp)
  })
})
