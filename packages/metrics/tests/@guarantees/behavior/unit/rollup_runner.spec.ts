import { test } from '@japa/runner'
import { setConfig } from '@adonisjs-lasagna/sol'
import { buildTestTenant } from '@adonisjs-lasagna/sol/testing'
import type { RowScopeBound, TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { recomputeMonthlyRollupForFleet } from '../../../../src/rollup_runner.js'
import type { FlushTenancy, MetricsFleetRead } from '../../../../src/types.js'

/**
 * The witness for the monthly rollup's executor, the glue `src/rollup.ts` has described since it
 * landed byte-identical as this wave's first carried row.
 *
 * WHAT IT IS FOR, and it is the same property the flusher's witness holds from the other side: a
 * recompute runs ONE TENANT AT A TIME, inside that tenant's own claim, and the statement it runs
 * carries the frozen SQL unchanged. The second half is the interesting one, because it is why this
 * row cost no new arithmetic: `buildMonthlyRollupSql()` groups by `tenant_id`, and under one
 * tenant's claim ISO-13's policy filters the SELECT to that tenant's rows, so the aggregate yields
 * one group and the `WITH CHECK` admits it. The flush's frozen statement had to be rewritten for
 * exactly the reason this one did not: it carried many tenants' rows in one INSERT.
 *
 * AND THE THIRD PROPERTY IS THE ONE A READER WOULD NOT PREDICT: the earliest period is read PER
 * TENANT, so a tenant onboarded this year does not run a statement per month since the fleet's
 * first metric. The rows are the same rows either way, which is what makes it an efficiency and not
 * a behaviour, and the assertion is the statement COUNT.
 *
 * WHAT THE PLANTS WERE. Four, all red: the per-tenant window replaced by the fleet minimum, which
 * leaves the counts right and the statement count wrong; the `noClosedMonth` arm made to run the
 * recompute anyway, which writes a partial open month into the rollup; the unknown-tenant drop
 * removed so an id the registry does not answer for reached `tenancy.write`; and the two identifier
 * bindings swapped, which reads the monthly table and writes the daily one.
 *
 * WHAT IT CANNOT WITNESS, named rather than implied. It never opens PostgreSQL, so that the policy
 * admits this statement under a claim is ISO-13's subject and derived here from the policy shapes
 * rather than observed. And the discovery read's own half is the provider's `runAsPlatform` call,
 * which no unit process can open: what this file holds is that the executor ASKS a seam and never
 * reaches for a connection.
 */

type Statement = { sql: string; bindings: readonly unknown[] }
type Write = { tenantId: string; boundTenantId: string; statements: Statement[] }

/** The fleet read over a fixed answer, which is the whole of what a fake owes here. */
function fleetOver(rows: Record<string, string>): MetricsFleetRead {
  return {
    async earliestPeriodByTenant() {
      return Object.entries(rows).map(([tenantId, minPeriod]) => ({ tenantId, minPeriod }))
    },
  }
}

function tenancyOver(known: readonly string[], writes: Write[]): FlushTenancy {
  return {
    async tenants(ids) {
      return ids
        .filter((id) => known.includes(id))
        .map((id) => buildTestTenant({ id }) as TenantModelContract)
    },
    async write(tenant, fn) {
      const statements: Statement[] = []
      // The brand is a `unique symbol` sol declares and does not export, so a bound cannot be built
      // outside the one mint and a fake is a cast by construction. It is cast to the PUBLISHED type
      // rather than to `any`, so a member the executor starts reading that this fake does not carry
      // is a compile error here.
      const bound = {
        plane: 'backoffice',
        tenantId: tenant.id,
        transaction: {
          async rawQuery(sql: string, bindings: readonly unknown[]) {
            statements.push({ sql, bindings })
            return { rows: [] }
          },
        },
      } as unknown as RowScopeBound<'backoffice'>

      await fn(bound)
      writes.push({ tenantId: tenant.id, boundTenantId: bound.tenantId, statements })
    },
  }
}

test.group('metrics | the monthly rollup recomputes one tenant at a time', (group) => {
  group.setup(() => {
    setConfig({ backofficeSchemaName: 'backoffice' } as never)
  })

  test('each tenant gets its own claim, and every statement runs under it', async ({ assert }) => {
    const writes: Write[] = []
    const outcome = await recomputeMonthlyRollupForFleet(
      fleetOver({ alpha: '2026-03-04', beta: '2026-05-20' }),
      tenancyOver(['alpha', 'beta'], writes),
      { asOf: '2026-06-10' }
    )

    assert.deepEqual(
      writes.map((w) => w.tenantId),
      ['alpha', 'beta']
    )
    for (const write of writes) {
      assert.equal(
        write.boundTenantId,
        write.tenantId,
        'the bound a statement ran on must be the claim of the tenant it belongs to'
      )
      assert.isAtLeast(write.statements.length, 1)
    }
    assert.equal(outcome.tenants, 2)
    assert.equal(outcome.unknownTenants, 0)
    assert.equal(outcome.noClosedMonth, 0)
  })

  test('the window starts at each tenant own first metric, not the fleet minimum', async ({
    assert,
  }) => {
    const writes: Write[] = []
    const outcome = await recomputeMonthlyRollupForFleet(
      fleetOver({ alpha: '2026-01-15', beta: '2026-05-02' }),
      tenancyOver(['alpha', 'beta'], writes),
      { asOf: '2026-06-10' }
    )

    // Through the last completed month, May: alpha runs January to May, beta runs May alone. A
    // fleet-wide minimum would give beta five statements writing nothing for four of them.
    const byTenant = new Map(writes.map((w) => [w.tenantId, w.statements.length]))
    assert.equal(byTenant.get('alpha'), 5)
    assert.equal(byTenant.get('beta'), 1)
    assert.equal(outcome.statements, 6)
  })

  test('a tenant whose metrics are all in the open month is counted and not written', async ({
    assert,
  }) => {
    const writes: Write[] = []
    const outcome = await recomputeMonthlyRollupForFleet(
      fleetOver({ alpha: '2026-06-02' }),
      tenancyOver(['alpha'], writes),
      { asOf: '2026-06-10' }
    )

    assert.lengthOf(writes, 0)
    assert.equal(outcome.tenants, 0)
    assert.equal(outcome.statements, 0)
    assert.equal(
      outcome.noClosedMonth,
      1,
      'the open month is excluded on purpose, so this is the rule working and deserves its own number'
    )
  })

  test('an id the registry does not answer for is dropped and counted apart', async ({
    assert,
  }) => {
    const writes: Write[] = []
    const outcome = await recomputeMonthlyRollupForFleet(
      fleetOver({ alpha: '2026-03-04', ghost: '2026-03-04' }),
      tenancyOver(['alpha'], writes),
      { asOf: '2026-06-10' }
    )

    assert.deepEqual(
      writes.map((w) => w.tenantId),
      ['alpha']
    )
    assert.equal(outcome.unknownTenants, 1)
    assert.equal(outcome.noClosedMonth, 0, 'an unknown id is not a tenant with no closed month')
  })

  test('the statement is the frozen SQL, with the monthly table as its insert target', async ({
    assert,
  }) => {
    const writes: Write[] = []
    await recomputeMonthlyRollupForFleet(
      fleetOver({ alpha: '2026-04-04' }),
      tenancyOver(['alpha'], writes),
      { asOf: '2026-06-10' }
    )

    const statement = writes[0]!.statements[0]!
    assert.match(statement.sql, /INSERT INTO \?\?\.\?\?/)
    assert.match(statement.sql, /ON CONFLICT \(tenant_id, month\) DO UPDATE/)
    assert.deepEqual(statement.bindings.slice(0, 4), [
      'backoffice',
      'tenant_metrics_monthly',
      'backoffice',
      'tenant_metrics',
    ])
  })

  test('explicit bounds are honoured verbatim, which is how a host backfills', async ({
    assert,
  }) => {
    const writes: Write[] = []
    const outcome = await recomputeMonthlyRollupForFleet(
      fleetOver({ alpha: '2026-05-01' }),
      tenancyOver(['alpha'], writes),
      { asOf: '2026-06-10', since: '2026-01-01', until: '2026-02-28' }
    )

    assert.equal(outcome.statements, 2)
    const [first, second] = writes[0]!.statements
    assert.deepEqual(first!.bindings.slice(4), ['2026-01-01', '2026-01-31'])
    assert.deepEqual(second!.bindings.slice(4), ['2026-02-01', '2026-02-28'])
  })

  test('an empty base table writes nothing and never asks the registry', async ({ assert }) => {
    const writes: Write[] = []
    const base = tenancyOver([], writes)
    let asked = false
    const tenancy: FlushTenancy = {
      async tenants(ids) {
        asked = true
        return base.tenants(ids)
      },
      write: base.write,
    }

    const outcome = await recomputeMonthlyRollupForFleet(fleetOver({}), tenancy, {
      asOf: '2026-06-10',
    })

    assert.isFalse(asked)
    assert.deepEqual(outcome, {
      tenants: 0,
      statements: 0,
      unknownTenants: 0,
      noClosedMonth: 0,
    })
  })
})
