import { test } from '@japa/runner'
import { setConfig } from '@adonisjs-lasagna/sol'
import { buildTestTenant } from '@adonisjs-lasagna/sol/testing'
import type { RowScopeBound, TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { flushBuiltInCounters, flushCustomCounters } from '../../../../src/flusher.js'
import type { FlushTenancy, MetricCounterDrain } from '../../../../src/types.js'

/**
 * The witness for wave 10's `flusher` row, landed on 2026-12-08 as `rewritten` for
 * `docblock-rewrite`, `kernel-api` and `seam-types`.
 *
 * WHAT IT IS FOR, and it is one property above all others: the frozen body wrote every tenant's
 * counters in ONE statement against a connection it addressed by name, and the engine refuses that
 * now, because registering the four models on 2026-12-07 put `tenant_metrics` and
 * `tenant_custom_metrics` into ISO-05's protected set with a tenant policy whose `WITH CHECK` no
 * multi-tenant statement can satisfy. So the property to hold is that the drain writes ONE TENANT
 * AT A TIME, inside that tenant's own claim, and that a row of tenant A never travels in tenant B's
 * statement. Nothing in a type can see that: the rows are plain objects with a `tenant_id` string
 * and the claim is established by a function the compiler is happy to see called once for the lot.
 *
 * AND THE SECOND PROPERTY IS A DROP, which is the one behaviour change a reader would not predict.
 * A tenant id read off a counter key is a string; a claim is opened for a tenant the registry
 * answers for; so an id the registry no longer has is dropped with its counters rather than written
 * unattributed, which is what the frozen statement did.
 *
 * WHAT THE PLANTS WERE. Four, all red: the grouping removed so one statement carried both tenants;
 * the drop removed so an unknown id reached `tenancy.write` with no tenant; the conflict columns
 * changed from `(tenant_id, period)` to `(tenant_id)`, which is the upsert silently collapsing
 * every period into one row; and the custom flush's `name` dropped out of its conflict triple,
 * which is the same collapse one table over.
 *
 * WHAT IT CANNOT WITNESS, named rather than implied. It never opens PostgreSQL, so that the policy
 * really does refuse a two-tenant statement is ISO-13's own subject and is held against a live
 * engine in sol's integration tier. What this file holds is that the drain no longer ASKS for one.
 */

/** The insert-query chain, recorded. Awaiting the chain is what the flusher does, so it is thenable. */
type Statement = {
  schema?: string
  table?: string
  rows: Array<Record<string, unknown>>
  conflict?: readonly string[]
  merge?: readonly string[]
}

function transactionRecorder(statements: Statement[]) {
  const chain = {
    withSchema(schema: string) {
      statements[statements.length - 1]!.schema = schema
      return chain
    },
    table(table: string) {
      statements[statements.length - 1]!.table = table
      return chain
    },
    insert(rows: Array<Record<string, unknown>>) {
      statements[statements.length - 1]!.rows = rows
      return chain
    },
    onConflict(columns: readonly string[]) {
      statements[statements.length - 1]!.conflict = columns
      return chain
    },
    merge(columns: readonly string[]) {
      statements[statements.length - 1]!.merge = columns
      return chain
    },
    then(resolve: (value: unknown) => unknown) {
      return Promise.resolve(undefined).then(resolve)
    },
  }
  return {
    insertQuery() {
      statements.push({ rows: [] })
      return chain
    },
  }
}

/**
 * The drain over a fixed keyspace. `scan` answers in one page, which is what a fake owes: the
 * cursor loop is the flusher's and is exercised by the real client, and a fake that paged would be
 * asserting its own paging.
 */
function drainOver(keys: Record<string, string>): MetricCounterDrain {
  return {
    async scan(_cursor, ...args) {
      const pattern = String(args[1] ?? '')
      const re = new RegExp(
        `^${pattern
          .split('*')
          .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('[^:]*')}$`
      )
      return ['0', Object.keys(keys).filter((k) => re.test(k))]
    },
    async mget(...wanted) {
      return wanted.map((k) => keys[k] ?? null)
    },
  }
}

type Write = { tenantId: string; boundTenantId: string; statements: Statement[] }

function tenancyOver(known: readonly string[], writes: Write[]): FlushTenancy {
  return {
    async tenants(ids) {
      return ids
        .filter((id) => known.includes(id))
        .map((id) => buildTestTenant({ id }) as TenantModelContract)
    },
    async write(tenant, fn) {
      const statements: Statement[] = []
      // The brand is a `unique symbol` sol declares and does not export, so a bound cannot be
      // written outside the one mint and a fake is a cast by construction. It is cast to the
      // PUBLISHED type rather than to `any`, so a member the flusher starts reading that this fake
      // does not carry is a compile error here.
      const bound = {
        plane: 'backoffice',
        tenantId: tenant.id,
        transaction: transactionRecorder(statements),
      } as unknown as RowScopeBound<'backoffice'>
      writes.push({ tenantId: tenant.id, boundTenantId: bound.tenantId, statements })
      await fn(bound)
    },
  }
}

test.group('metrics | the drain writes one tenant at a time inside its own claim', (group) => {
  group.setup(() => {
    // The flusher reads one field, the schema the host owns, which ISO-10 requires to be read at
    // run time. The cast is the shape every unit spec of this tree uses for a partial config.
    setConfig({ backofficeSchemaName: 'backoffice' } as never)
  })

  test('two tenants are two statements, each carrying only its own rows', async ({ assert }) => {
    const writes: Write[] = []
    await flushBuiltInCounters(
      drainOver({
        'metrics:tenant-a:2026-12-08:requests': '12',
        'metrics:tenant-a:2026-12-08:errors': '2',
        'metrics:tenant-b:2026-12-08:requests': '5',
      }),
      tenancyOver(['tenant-a', 'tenant-b'], writes),
      '2026-12-08'
    )

    assert.deepEqual(
      writes.map((w) => w.tenantId),
      ['tenant-a', 'tenant-b']
    )
    for (const write of writes) {
      assert.equal(write.boundTenantId, write.tenantId)
      assert.lengthOf(write.statements, 1)
      const rows = write.statements[0]!.rows
      assert.deepEqual(
        [...new Set(rows.map((r) => r.tenant_id))],
        [write.tenantId],
        'a statement carried another tenant rows'
      )
    }
    assert.deepEqual(writes[0]!.statements[0]!.rows, [
      {
        tenant_id: 'tenant-a',
        period: '2026-12-08',
        request_count: 12,
        error_count: 2,
        bandwidth_bytes: 0,
      },
    ])
  })

  test('the statement is the idempotent upsert on (tenant_id, period)', async ({ assert }) => {
    const writes: Write[] = []
    await flushBuiltInCounters(
      drainOver({ 'metrics:tenant-a:2026-12-08:requests': '1' }),
      tenancyOver(['tenant-a'], writes),
      '2026-12-08'
    )

    const statement = writes[0]!.statements[0]!
    assert.equal(statement.schema, 'backoffice')
    assert.equal(statement.table, 'tenant_metrics')
    assert.deepEqual(statement.conflict, ['tenant_id', 'period'])
    assert.deepEqual(statement.merge, ['request_count', 'error_count', 'bandwidth_bytes'])
  })

  test('a tenant the registry no longer has is dropped and the rest still flush', async ({
    assert,
  }) => {
    const writes: Write[] = []
    await flushBuiltInCounters(
      drainOver({
        'metrics:gone:2026-12-08:requests': '99',
        'metrics:tenant-a:2026-12-08:requests': '1',
      }),
      tenancyOver(['tenant-a'], writes),
      '2026-12-08'
    )

    assert.deepEqual(
      writes.map((w) => w.tenantId),
      ['tenant-a']
    )
  })

  test('no counters is no claim and no statement', async ({ assert }) => {
    const writes: Write[] = []
    await flushBuiltInCounters(drainOver({}), tenancyOver(['tenant-a'], writes), '2026-12-08')
    assert.lengthOf(writes, 0)
  })

  test('the custom flush keys its upsert on the name as well', async ({ assert }) => {
    const writes: Write[] = []
    await flushCustomCounters(
      drainOver({
        'custom_metrics:tenant-a:2026-12-08:ai_tokens_in': '412',
        'custom_metrics:tenant-a:2026-12-08:ai_tokens_out': '77',
      }),
      tenancyOver(['tenant-a'], writes),
      '2026-12-08'
    )

    const statement = writes[0]!.statements[0]!
    assert.equal(statement.table, 'tenant_custom_metrics')
    assert.deepEqual(statement.conflict, ['tenant_id', 'period', 'name'])
    assert.deepEqual(statement.merge, ['value'])
    assert.deepEqual(
      statement.rows.map((r) => [r.name, r.value]),
      [
        ['ai_tokens_in', 412],
        ['ai_tokens_out', 77],
      ]
    )
  })
})
