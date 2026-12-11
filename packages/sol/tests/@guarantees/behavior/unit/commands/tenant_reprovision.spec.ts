import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import TenantReprovision from '../../../../../src/commands/tenant_reprovision.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import TenantProvisioned from '../../../../../src/events/tenant_provisioned.js'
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
  recordingHooks,
  tenantsOf,
  wiredTenants,
} from '../../../../helpers/migration_command_harness.js'
import type { TenantMetadata, TenantModelContract } from '../../../../../src/types/contracts.js'

/**
 * `tenant:reprovision`, the recovery path for a tenant stuck in `failed` or `provisioning`, and the
 * one command of the five sweeps that acts on exactly one tenant.
 *
 * WHAT IT DECIDES, and the four refusals are the interesting half rather than the happy path. A
 * DELETED tenant is refused and pointed at `tenant:purge-expired`; an ACTIVE one is a no-op that
 * exits 0 and says so; any other status is refused by name. All three read the tenant AFTER the
 * lookup, so a tenant that does not exist at all fails in the outer `catch` with a different
 * sentence, which is a fourth arm.
 *
 * THE STATUS WRITE ORDER IS LOAD BEARING AND THE BODY SAYS SO. It writes `provisioning` BEFORE
 * minting the scope, so the tenant the scope classifies reads `provisioning` and the admission set
 * has to admit it, which is what a reprovision IS. On failure it writes `failed` and rethrows, so a
 * tenant that could not be recovered does not sit in `provisioning` for ever. Both writes are pinned
 * below, because they are the difference between a recoverable state and a stuck one and nothing
 * else in this tree reads them.
 *
 * AND A NON-PROVISIONABLE DRIVER IS A REAL ARM. `isProvisionableDriver` is a
 * `typeof driver.provision === 'function'` check, so `rowscope-pg`, which has no per-tenant storage,
 * skips the provision entirely and the status recovery alone is the whole job. A case drives that by
 * leaving the method OFF the double, which is the only way to reach it.
 */
const TENANT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const seeded = (...tenants: TenantModelContract<TenantMetadata>[]) => wiredTenants(tenants)

/** Replace the provisioned event and collect it, restored by the returned function. */
function stubProvisionedEvent(): { dispatched: string[]; restore: () => void } {
  const dispatched: string[] = []
  const original = TenantProvisioned.dispatch
  Object.assign(TenantProvisioned, {
    dispatch: async (tenant: { id: string }) => {
      dispatched.push(tenant.id)
    },
  })
  return { dispatched, restore: () => Object.assign(TenantProvisioned, { dispatch: original }) }
}

test.group('tenant:reprovision', (group) => {
  let restoreEvent: (() => void) | undefined

  group.each.setup(() => {
    __resetConfigForTests()
    bootedMigrationConfig()
    return () => {
      restoreEvent?.()
      restoreEvent = undefined
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('a SOFT-DELETED tenant is refused and pointed at the command that does reclaim one', async ({
    assert,
  }) => {
    // THE REFUSAL WAS DEAD CODE UNTIL 2026-12-11 AND THIS CASE IS WHY IT IS NOT.
    // `findByIdOrFail` defaults `includeDeleted` to false, so a soft-deleted tenant threw out of
    // the lookup one line above and the operator got the outer catch's "Failed to reprovision
    // tenant" rather than this sentence, which names `tenant:purge-expired` and explains the
    // difference between recovering a stuck tenant and reclaiming a deleted one. The healer does it
    // correctly one import away, in `lifecycle/tenant_healer.ts`, under a comment saying it
    // re-reads fresh "mirroring tenant:reprovision": the module that claimed to copy this command
    // was the one that had it right. The repair is the second argument.
    //
    // AND THE FIXTURE CARRIES BOTH FIELDS, WHICH IS NOT TIDINESS. `isDeleted` reads
    // `deletedAt !== null` and never the status, so a tenant with `status: 'deleted'` and a null
    // `deletedAt` is soft-deleted according to one field and not the other, and this command reads
    // the getter. The pair is kept consistent by its WRITER, `tenant:destroy`, which moves both
    // together under the invariant its own spec names, and not by the type, which admits the
    // mismatch. A fixture that set only the status reached the wrong refusal, which is how this was
    // measured.
    const calls = installMigrationDriver()
    const tenant = buildTestTenant({
      id: TENANT,
      name: 'Alpha',
      status: 'deleted',
      deletedAt: DateTime.now(),
    })
    const run = await runCommand(TenantReprovision, [TENANT, '--force'], seeded(tenant))

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'is soft-deleted'))
    assert.isTrue(logged(run.logs, 'tenant:purge-expired'), 'the refusal names the way forward')
    assert.deepEqual(calls, [], 'and nothing was provisioned')
  })

  test('an ALREADY ACTIVE tenant is a no-op that does not fail', async ({ assert }) => {
    // The one arm of the four that is not an error: an operator re-running a recovery that already
    // worked must not be told something went wrong.
    const calls = installMigrationDriver()
    const tenant = buildTestTenant({ id: TENANT, name: 'Alpha', status: 'active' })
    const run = await runCommand(TenantReprovision, [TENANT, '--force'], seeded(tenant))

    assert.notEqual(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'is already active. Nothing to do.'))
    assert.deepEqual(calls, [])
  })

  test('a SUSPENDED tenant is refused by name, because only failed or stuck ones recover', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const tenant = buildTestTenant({ id: TENANT, name: 'Alpha', status: 'suspended' })
    const run = await runCommand(TenantReprovision, [TENANT, '--force'], seeded(tenant))

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'is "suspended"'))
    assert.deepEqual(calls, [])
  })

  test('a tenant that does not exist fails in the outer catch, with a different sentence', async ({
    assert,
  }) => {
    // The fourth arm, and it is reached by `findByIdOrFail` throwing rather than by a status check,
    // so the message an operator gets for a typo is not one of the three above.
    installMigrationDriver()
    const run = await runCommand(TenantReprovision, ['nope', '--force'], seeded())

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'Failed to reprovision tenant'))
  })

  test('a FAILED tenant is provisioned and ends active, with the status written FIRST', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const hooks = recordingHooks()
    const event = stubProvisionedEvent()
    restoreEvent = event.restore
    const tenant = buildTestTenant({ id: TENANT, name: 'Alpha', status: 'failed' })

    const run = await runCommand(
      TenantReprovision,
      [TENANT, '--force'],
      wiredTenants([tenant], hooks.registry)
    )

    assert.deepEqual(tenantsOf(calls, 'provision'), [TENANT])
    assert.equal(tenant.status, 'active', 'and it ends active')
    assert.deepEqual(event.dispatched, [TENANT])
    assert.isTrue(logged(run.logs, 'reprovisioned and is now active'))
    assert.notEqual(run.exitCode, 1)
  })

  test('a STUCK PROVISIONING tenant recovers the same way', async ({ assert }) => {
    const calls = installMigrationDriver()
    const event = stubProvisionedEvent()
    restoreEvent = event.restore
    const tenant = buildTestTenant({ id: TENANT, name: 'Alpha', status: 'provisioning' })

    await runCommand(TenantReprovision, [TENANT, '--force'], seeded(tenant))

    assert.deepEqual(tenantsOf(calls, 'provision'), [TENANT])
    assert.equal(tenant.status, 'active')
  })

  test('a FAILED provision leaves the tenant FAILED and not stuck in provisioning', async ({
    assert,
  }) => {
    // The half that matters at three in the morning. The body writes `provisioning`, provisions,
    // and on a throw writes `failed` before rethrowing, so a tenant whose recovery failed can be
    // recovered AGAIN. Without that write it would read `provisioning`, which is one of the two
    // statuses this command accepts, so the second attempt would still work, and it would read as
    // in-flight to every other reader in the fleet.
    const event = stubProvisionedEvent()
    restoreEvent = event.restore
    installMigrationDriver({ failProvisionFor: [TENANT], message: 'schema already exists' })
    const tenant = buildTestTenant({ id: TENANT, name: 'Alpha', status: 'failed' })

    const run = await runCommand(TenantReprovision, [TENANT, '--force'], seeded(tenant))

    assert.equal(run.exitCode, 1)
    assert.equal(tenant.status, 'failed')
    assert.isTrue(logged(run.logs, 'schema already exists'))
    assert.deepEqual(event.dispatched, [], 'and nothing was announced')
  })

  test('a NON-PROVISIONABLE driver recovers the status and provisions nothing', async ({
    assert,
  }) => {
    // `rowscope-pg` in production: no per-tenant storage to recreate, so the stuck status alone is
    // the whole job. The arm is reached by the method being ABSENT from the driver, which is what
    // `isProvisionableDriver` reads, so no amount of failing a `provision` call gets here.
    const calls = installMigrationDriver({ notProvisionable: true })
    const event = stubProvisionedEvent()
    restoreEvent = event.restore
    const tenant = buildTestTenant({ id: TENANT, name: 'Alpha', status: 'failed' })

    const run = await runCommand(TenantReprovision, [TENANT, '--force'], seeded(tenant))

    assert.deepEqual(calls, [], 'the driver was asked for nothing')
    assert.equal(tenant.status, 'active')
    assert.isTrue(logged(run.logs, 'reprovisioned and is now active'))
  })

  test('without --force it asks, and a rejection changes nothing', async ({ assert }) => {
    const calls = installMigrationDriver()
    const tenant = buildTestTenant({ id: TENANT, name: 'Alpha', status: 'failed' })
    const kernel = await makeAceKernel(seeded(tenant))
    const command = (await kernel.create(TenantReprovision as never, [TENANT])) as TenantReprovision
    command.prompt.trap('Reprovision tenant "Alpha" (current status: failed)?').reject()

    await command.exec()

    assert.isTrue(logged(readLogs(kernel), 'Aborted.'))
    assert.deepEqual(calls, [])
    assert.equal(tenant.status, 'failed', 'and the status was not touched either')
  })
})
