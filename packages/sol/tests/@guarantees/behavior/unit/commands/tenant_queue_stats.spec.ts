import { test } from '@japa/runner'
import TenantQueueStats from '../../../../../src/commands/tenant_queue_stats.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:queue:stats`, whose two interesting facts are both about WHICH tenants it asks about.
 *
 * The iteration is keyset-paginated through `repo.each` with `statuses: ['active', 'suspended']`,
 * so a `failed`, `provisioning` or `deleted` tenant is never asked about at all. That is a real
 * decision with a real consequence, since a `failed` tenant is exactly the one whose queue an
 * operator wants to look at, and it is stated nowhere outside this call. The `--tenant` filter is
 * then applied IN MEMORY over what the query returned, so filtering to a tenant the query excluded
 * yields "No tenants found" rather than that tenant's empty stats, which reads as "no such tenant".
 *
 * WHAT THE CASES DELIBERATELY STOP SHORT OF. The stats call itself reaches `queue.statsForTenants`,
 * which needs the optional `bullmq` peer, and `run` has no try/catch at all, so on a host without
 * that peer the command throws out of `run` rather than reporting anything. These cases cover the
 * two arms that return BEFORE that call, which are the two the body decides, and do not pretend to
 * witness the stats path: doing that honestly needs the peer, which is the integration tier's
 * subject and not this one's. The gap is named here rather than papered over with a stub that would
 * only prove a double agrees with itself.
 */
const seeded = (...tenants: ReturnType<typeof buildTestTenant>[]) => ({
  bind: (kernel: { app: { container: { bindValue(key: symbol, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(tenants))
  },
})

test.group('tenant:queue:stats, which tenants it asks about', (group) => {
  group.teardown(() => disposeAceKernels())

  test('an empty fleet says so and never reaches the queue', async ({ assert }) => {
    const run = await runCommand(TenantQueueStats, [], seeded())

    assert.isTrue(logged(run.logs, 'No tenants found.'))
  })

  test('a fleet of only FAILED tenants reads as empty, because the query asks for two statuses', async ({
    assert,
  }) => {
    // The consequence worth pinning: the tenant an operator most wants to inspect is the one the
    // status filter excludes, and nothing outside this call says so.
    const run = await runCommand(
      TenantQueueStats,
      [],
      seeded(
        buildTestTenant({ id: 'q1', status: 'failed' }),
        buildTestTenant({ id: 'q2', status: 'provisioning' })
      )
    )

    assert.isTrue(logged(run.logs, 'No tenants found.'))
  })

  test('--tenant naming an excluded tenant also reads as empty, since the filter is in memory', async ({
    assert,
  }) => {
    const run = await runCommand(
      TenantQueueStats,
      ['--tenant=q3'],
      seeded(
        buildTestTenant({ id: 'q3', status: 'failed' }),
        buildTestTenant({ id: 'q4', status: 'active' })
      )
    )

    assert.isTrue(logged(run.logs, 'No tenants found.'))
  })

  test('--tenant naming a tenant that does not exist at all reads the same way', async ({
    assert,
  }) => {
    const run = await runCommand(
      TenantQueueStats,
      ['--tenant=nope'],
      seeded(buildTestTenant({ id: 'q5', status: 'active' }))
    )

    assert.isTrue(logged(run.logs, 'No tenants found.'))
  })

  test('a COMMA list in --tenant is split, which it was not until 2026-12-11', async ({
    assert,
  }) => {
    // The same defect and the same miss as `tenant_doctor`: the census that repaired eight commands
    // keyed on the field name `tenantsIds` and this one calls its field `tenant`. Here the filter is
    // an in-memory `Set`, so `--tenant=q1,q2` matched no tenant at all and the command answered "No
    // tenants found.", which is this file's own subject one layer up: a selection that was never
    // parsed and a fleet with nothing selected gave the same line.
    const run = await runCommand(
      TenantQueueStats,
      ['--tenant=q1,q2'],
      seeded(
        buildTestTenant({ id: 'q1', status: 'active' }),
        buildTestTenant({ id: 'q2', status: 'active' })
      )
    )

    assert.isFalse(
      logged(run.logs, 'No tenants found.'),
      'both named tenants were understood from one comma-separated value'
    )
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(TenantQueueStats.commandName, 'tenant:queue:stats')
    assert.isTrue(TenantQueueStats.options.startApp)
  })
})
