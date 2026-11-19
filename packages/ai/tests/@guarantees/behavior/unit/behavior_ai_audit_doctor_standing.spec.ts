import { test } from '@japa/runner'
import { aiAuditCheck, type AiAuditCheckDeps } from '../../../../src/diagnostics/ai_audit_check.js'
import type { AuditDb, AuditQueryClient } from '../../../../src/audit/ai_audit_writer.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * The `ai_audit` doctor check reports where the off-site copy stands, in three states.
 *
 * THIS CHECK HAD NO UNIT SPEC AT ALL, which is worth saying because of what it is: the signal an
 * operator reads when a verify verdict worries them. Its own docblock says "config + db are
 * injected, so it unit-tests without an app", and nothing took it up on that for the life of the
 * feature. The one thing that drove it was the integration tier, which does not run in this
 * repository.
 *
 * The case that matters is the WIPED TENANT, and it is the one the old shape could not even
 * produce: the lag query's derived table was driven FROM the chain table, so a tenant whose rows
 * are gone contributed no group, no row and no judgement, `behind.length === 0`, and this check
 * printed "every tenant with AI audit rows is fully replicated off-site". Literally true,
 * operationally a lie.
 */

interface FakeRow {
  readonly tenant_id: string
  readonly head_seq: number | null
  readonly replicated_seq: number
}

function fakeDeps(options: {
  positions?: FakeRow[]
  sink?: boolean
  tableMissing?: boolean
  positionsThrow?: boolean
  /** How many tenants carry an anchor. Zero by default, which is a deployment that never archived. */
  anchors?: number
}): AiAuditCheckDeps {
  const client: AuditQueryClient = {
    async rawQuery(sql: string) {
      if (sql.includes('to_regclass')) {
        return { rows: [{ reg: options.tableMissing ? null : 'backoffice.ai_audit_logs' }] }
      }
      if (sql.includes('rolsuper')) return { rows: [{ rolsuper: false }] }
      if (sql.includes('FULL JOIN')) {
        if (options.positionsThrow) throw new Error('relation does not exist')
        return { rows: options.positions ?? [] }
      }
      // The anchor-posture read A2 added: the acknowledgement paired to `unanchored` exiting 0.
      if (sql.includes('UNION')) return { rows: [{ n: options.anchors ?? 0 }] }
      return { rows: [] }
    },
    async transaction<T>(callback: (trx: AuditQueryClient) => Promise<T>): Promise<T> {
      return callback(client)
    },
  }
  const db: AuditDb = { connection: () => client }
  const ai = {
    audit: options.sink === false ? {} : { replication: { sink: async () => ({ receipt: 'r' }) } },
  } as unknown as AiConfig

  return {
    getAiConfig: () => ai,
    getDb: async () => db,
    connectionName: 'central',
    schemaName: 'backoffice',
  }
}

/** The run context a doctor pass hands every check. This one reads none of it. */
const DOCTOR_CTX = { tenants: [], repo: {} as never, attemptFix: false }

const codes = async (deps: AiAuditCheckDeps) =>
  (await aiAuditCheck(deps).run(DOCTOR_CTX)).map((issue) => `${issue.code}:${issue.severity}`)

test.group('behavior: the ai_audit doctor reports three replication standings', () => {
  test('a WIPED tenant is an ERROR, and the reassuring line is not printed', async ({ assert }) => {
    // Head NULL with a mark of 40: every row the receipt claims is off-site has left this
    // database. The FULL JOIN is what produces this row at all.
    const found = await codes(
      fakeDeps({ positions: [{ tenant_id: 'a', head_seq: null, replicated_seq: 40 }] })
    )
    assert.include(found, 'ai_audit_replication_above_head:error')
    assert.notInclude(found, 'ai_audit_replication_current:info')
  })

  test('a mark above a surviving head is the same error, not a zero lag', async ({ assert }) => {
    const found = await codes(
      fakeDeps({ positions: [{ tenant_id: 'a', head_seq: 3, replicated_seq: 9 }] })
    )
    assert.include(found, 'ai_audit_replication_above_head:error')
  })

  test('a behind tenant is still a warning and says how far', async ({ assert }) => {
    const issues = await aiAuditCheck(
      fakeDeps({ positions: [{ tenant_id: 'a', head_seq: 20, replicated_seq: 5 }] })
    ).run(DOCTOR_CTX)
    const lagging = issues.find((issue) => issue.code === 'ai_audit_replication_lagging')
    assert.isDefined(lagging)
    assert.equal(lagging!.severity, 'warn')
    assert.include(lagging!.message, '15 row(s) behind')
  })

  test('the ERROR is reported BEFORE the warning, so top-down reading meets the worse fact', async ({
    assert,
  }) => {
    const found = await codes(
      fakeDeps({
        positions: [
          { tenant_id: 'a', head_seq: 20, replicated_seq: 5 },
          { tenant_id: 'b', head_seq: null, replicated_seq: 2 },
        ],
      })
    )
    assert.isBelow(
      found.indexOf('ai_audit_replication_above_head:error'),
      found.indexOf('ai_audit_replication_lagging:warn')
    )
  })

  test('the reassuring line is reachable only when nothing else was said', async ({ assert }) => {
    const found = await codes(
      fakeDeps({
        positions: [
          { tenant_id: 'a', head_seq: 10, replicated_seq: 10 },
          { tenant_id: 'b', head_seq: null, replicated_seq: 0 },
        ],
        anchors: 2,
      })
    )
    assert.deepEqual(found, ['ai_audit_replication_current:info', 'ai_audit_anchored:info'])
  })

  test('an unreadable replication table is a warning, not a clean report', async ({ assert }) => {
    const found = await codes(fakeDeps({ positionsThrow: true }))
    assert.include(found, 'ai_audit_replication_unreadable:warn')
    assert.notInclude(found, 'ai_audit_replication_current:info')
  })

  test('no sink wired is info, since an unconfigured optional feature is not a fault', async ({
    assert,
  }) => {
    const found = await codes(fakeDeps({ sink: false, anchors: 1 }))
    assert.deepEqual(found, ['ai_audit_no_offsite_replication:info', 'ai_audit_anchored:info'])
  })

  test('A DEPLOYMENT WITH NO ANCHOR IS REPORTED, which is the acknowledgement the relaxed default owes', async ({
    assert,
  }) => {
    // `tenant:ai:audit:verify` exits 0 on `unanchored` by the user's decision, and the house rule
    // on a relaxed fail-closed default is that the relaxed arm carries a paired acknowledgement.
    // This is it: "my nightly verify exits 0" and "my nightly verify can detect a truncation" stop
    // being the same sentence.
    const found = await codes(fakeDeps({ positions: [], anchors: 0 }))
    assert.include(found, 'ai_audit_unanchored:warn')
  })

  test('a missing chain table is still an error, which this check existed for first', async ({
    assert,
  }) => {
    const found = await codes(fakeDeps({ tableMissing: true, positions: [] }))
    assert.include(found, 'ai_audit_table_missing:error')
  })
})
