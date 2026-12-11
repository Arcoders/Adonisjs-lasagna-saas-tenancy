import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import TenantPurgeExpired from '../../../../../src/commands/tenant_purge_expired.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import TenantDeleted from '../../../../../src/events/tenant_deleted.js'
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

/**
 * `tenant:purge-expired`, the only command in this package that destroys data it was not asked about
 * by id, and the one whose selection is a DATE comparison rather than a status.
 *
 * WHAT IT SELECTS, and it is the half a reader would get wrong. `selectPurgeable` keeps a tenant only
 * if `isDeleted`, and then only if `deletedAt` is older than the retention window OR
 * `--include-orphans` was passed. `isDeleted` reads `deletedAt !== null` and never the status, so a
 * tenant whose status says `deleted` with a null `deletedAt` is invisible to this command, and a
 * tenant inside its window is listed by nothing. Three cases drive those boundaries.
 *
 * THE ORDER OF ITS THREE EXITS IS LOAD BEARING. It lists the candidates FIRST, then returns on
 * `--dry-run` BEFORE prompting, then prompts unless `--force`. So a dry run never asks a question,
 * which is right, and the listing an operator reads before confirming is the same listing a dry run
 * prints, which is what makes the dry run worth running.
 *
 * AND THE RETENTION WINDOW HAS THREE SOURCES IN PRECEDENCE ORDER: the flag, then the host's
 * `softDelete.retentionDays`, then the package default. A case drives the flag overriding the
 * config, because that precedence is written in one `??` chain and read by nothing else.
 */
const OLD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const RECENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const deletedDaysAgo = (id: string, days: number) =>
  buildTestTenant({
    id,
    name: `T-${id.slice(0, 4)}`,
    status: 'deleted',
    deletedAt: DateTime.now().minus({ days }),
  })

function stubDeletedEvent(): { dispatched: string[]; restore: () => void } {
  const dispatched: string[] = []
  const original = TenantDeleted.dispatch
  Object.assign(TenantDeleted, {
    dispatch: async (tenant: { id: string }) => {
      dispatched.push(tenant.id)
    },
  })
  return { dispatched, restore: () => Object.assign(TenantDeleted, { dispatch: original }) }
}

test.group('tenant:purge-expired', (group) => {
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

  test('a LIVE tenant is never a candidate, however old', async ({ assert }) => {
    const calls = installMigrationDriver()
    const run = await runCommand(
      TenantPurgeExpired,
      ['--force'],
      wiredTenants([buildTestTenant({ id: OLD, status: 'active' })])
    )

    assert.isTrue(logged(run.logs, 'Nothing to purge.'))
    assert.deepEqual(calls, [])
  })

  test('a tenant INSIDE the retention window is not a candidate either', async ({ assert }) => {
    const calls = installMigrationDriver()
    const run = await runCommand(
      TenantPurgeExpired,
      ['--force', '--retention-days=30'],
      wiredTenants([deletedDaysAgo(RECENT, 5)])
    )

    assert.isTrue(logged(run.logs, 'tenants past the 30-day retention window'))
    assert.isTrue(logged(run.logs, 'Nothing to purge.'))
    assert.deepEqual(calls, [])
  })

  test('--retention-days overrides the config, and the window appears in the message', async ({
    assert,
  }) => {
    // The precedence chain is `flag ?? config ?? default`, read in one place and nowhere else.
    const calls = installMigrationDriver()
    const event = stubDeletedEvent()
    restoreEvent = event.restore

    const run = await runCommand(
      TenantPurgeExpired,
      ['--force', '--retention-days=1'],
      wiredTenants([deletedDaysAgo(OLD, 5)])
    )

    assert.isTrue(logged(run.logs, 'past the 1-day window'))
    assert.deepEqual(tenantsOf(calls, 'destroy'), [OLD])
  })

  test('--include-orphans takes every soft-deleted tenant regardless of the window', async ({
    assert,
  }) => {
    // The flag changes the PREDICATE and the message with it: the window stops being mentioned
    // because it stops applying, which is the honest wording for a different selection.
    const calls = installMigrationDriver()
    const event = stubDeletedEvent()
    restoreEvent = event.restore

    const run = await runCommand(
      TenantPurgeExpired,
      ['--force', '--include-orphans', '--retention-days=365'],
      wiredTenants([deletedDaysAgo(RECENT, 1)])
    )

    assert.deepEqual(tenantsOf(calls, 'destroy'), [RECENT])
    assert.isTrue(logged(run.logs, 'Done: 1 purged, 0 failed'))
  })

  test('--dry-run lists the candidates and returns BEFORE asking anything', async ({ assert }) => {
    // Driven with no trap set, so a prompt would not resolve to a confirmation: reaching the end
    // with the driver untouched is the evidence that nothing was asked and nothing was dropped.
    const calls = installMigrationDriver()
    const run = await runCommand(
      TenantPurgeExpired,
      ['--dry-run', '--retention-days=1'],
      wiredTenants([deletedDaysAgo(OLD, 5)])
    )

    assert.isTrue(logged(run.logs, 'Found 1 tenant(s) past the 1-day window'))
    assert.isTrue(logged(run.logs, 'Dry run'))
    assert.deepEqual(calls, [], 'no schema was dropped')
  })

  test('the full purge runs both hooks, drops the schema and announces the deletion', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const hooks = recordingHooks()
    const event = stubDeletedEvent()
    restoreEvent = event.restore

    const run = await runCommand(
      TenantPurgeExpired,
      ['--force', '--retention-days=1'],
      wiredTenants([deletedDaysAgo(OLD, 5)], hooks.registry)
    )

    assert.deepEqual(tenantsOf(calls, 'destroy'), [OLD])
    assert.deepEqual(event.dispatched, [OLD])
    assert.isTrue(logged(run.logs, `purged ${OLD}`))
    assert.isTrue(logged(run.logs, 'Done: 1 purged, 0 failed'))
    assert.notEqual(run.exitCode, 1)
  })

  test('a failed drop is counted, does not stop the sweep, and exits 1', async ({ assert }) => {
    const calls = installMigrationDriver({
      failDestroyFor: [OLD],
      message: 'schema is in use',
    })
    const event = stubDeletedEvent()
    restoreEvent = event.restore

    const run = await runCommand(
      TenantPurgeExpired,
      ['--force', '--retention-days=1'],
      wiredTenants([deletedDaysAgo(OLD, 5), deletedDaysAgo(RECENT, 5)])
    )

    assert.deepEqual(tenantsOf(calls, 'destroy'), [OLD, RECENT], 'the second tenant still ran')
    assert.deepEqual(event.dispatched, [RECENT], 'and only the one that was dropped was announced')
    assert.isTrue(logged(run.logs, 'schema is in use'))
    assert.isTrue(logged(run.logs, 'Done: 1 purged, 1 failed'))
    assert.equal(run.exitCode, 1)
  })

  test('REJECTING the prompt drops nothing, which is the only guard on this command', async ({
    assert,
  }) => {
    const calls = installMigrationDriver()
    const kernel = await makeAceKernel(wiredTenants([deletedDaysAgo(OLD, 5)]))
    const command = (await kernel.create(TenantPurgeExpired as never, [
      '--retention-days=1',
    ])) as TenantPurgeExpired
    command.prompt
      .trap('Drop the schema for each of the 1 tenant(s) above? This cannot be undone.')
      .reject()

    await command.exec()

    assert.isTrue(logged(readLogs(kernel), 'Aborted.'))
    assert.deepEqual(calls, [])
  })
})
