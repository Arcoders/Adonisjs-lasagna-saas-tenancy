import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import {
  setupRealAudit,
  realWriter,
  auditRow,
  centralConn,
  rowsOfResult,
} from '../../../helpers/real_audit_pg.js'
import { aiAuditCheck } from '../../../../src/diagnostics/ai_audit_check.js'
import type { AuditDb } from '../../../../src/audit/ai_audit_writer.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * A replication mark above the surviving chain head, proved against real Postgres.
 *
 * WHAT ONLY THE DATABASE CAN SAY, and it is the half A8 declares spec-enforced: nothing in
 * TypeScript sees a JOIN DIRECTION. The old reader and the old doctor query both drove their
 * derived table FROM the chain table, so a tenant whose rows are gone contributed no group, no row
 * and no judgement, and the check printed "every tenant with AI audit rows is fully replicated
 * off-site". A unit spec with a fake db can pin what the reader does with the rows it is handed;
 * only Postgres can say whether a wiped tenant produces a row at all.
 *
 * THE DELETE NEEDS THE TRIGGERS DISABLED, which is the point rather than a nuisance: the chain
 * table refuses DELETE for every role, so the only way to reach this state is the way an attacker
 * or an undeclared retention job would, from a role that can drop or disable the triggers. That is
 * exactly the threat the off-site copy exists for, and the state the signal has to survive.
 *
 * Self-skips when Postgres is unavailable, which in this repository is always: `packages/ai` has no
 * runnable integration tier, so this spec is red-by-absence rather than green-by-skip, and
 * `REQUIRE_REAL_PG` is what stops a hardened runner pretending otherwise. The half that runs here
 * is `behavior_ai_audit_doctor_standing.spec.ts` plus
 * `scripts/check-ai-replication-standing.mjs` rule 1, which holds the join direction as text.
 */
let ready = false

/** The run context a doctor pass hands every check. This one reads none of it. */
const DOCTOR_CTX = { tenants: [], repo: {} as never, attemptFix: false }

function doctorDeps() {
  return {
    getAiConfig: () =>
      ({
        audit: { replication: { sink: async () => ({ receipt: 'r' }) } },
      }) as unknown as AiConfig,
    getDb: async () => db as unknown as AuditDb,
    connectionName: centralConn(),
    schemaName: 'backoffice',
  }
}

test.group('a replication mark above the surviving head is reported (real pg)', (group) => {
  group.setup(async () => {
    const s = await setupRealAudit()
    ready = s.ready
    return s.cleanup
  })

  test('the wiped tenant is an above-head ERROR and the fleet is not called current', async ({
    assert,
  }) => {
    const wiped = randomUUID()
    const healthy = randomUUID()
    const client = db.connection(centralConn())

    // Two tenants with real chains, both "replicated" up to their heads.
    for (const tenant of [wiped, healthy]) {
      const writer = realWriter(tenant)
      await writer.append(auditRow(tenant))
      const second = await writer.append(auditRow(tenant))
      await client.rawQuery(
        'INSERT INTO backoffice.ai_audit_replication_checkpoints ' +
          '(tenant_id, last_replicated_seq, head_checksum, receipt) VALUES (?, ?, ?, ?)',
        [tenant, second.seq, second.checksum, `receipt-${tenant}`]
      )
    }

    // Now take one tenant's rows away the only way the database permits.
    await client.rawQuery('ALTER TABLE backoffice.ai_audit_logs DISABLE TRIGGER USER')
    try {
      await client.rawQuery('DELETE FROM backoffice.ai_audit_logs WHERE tenant_id = ?', [wiped])
    } finally {
      await client.rawQuery('ALTER TABLE backoffice.ai_audit_logs ENABLE TRIGGER USER')
    }
    const left = rowsOfResult(
      await client.rawQuery(
        'SELECT count(*) AS n FROM backoffice.ai_audit_logs WHERE tenant_id = ?',
        [wiped]
      )
    )
    assert.equal(Number(left[0]!.n), 0, 'the rows really are gone')

    const issues = await aiAuditCheck(doctorDeps()).run(DOCTOR_CTX)
    const codes = issues.map((issue) => issue.code)

    assert.include(codes, 'ai_audit_replication_above_head')
    assert.notInclude(
      codes,
      'ai_audit_replication_current',
      'this is the exact sentence the old chain-driven query printed over this state'
    )
    const above = issues.find((issue) => issue.code === 'ai_audit_replication_above_head')!
    assert.equal(above.severity, 'error')
    assert.include(above.message, wiped)
    assert.include(
      above.message,
      'no chain rows left at all',
      'and it names the stronger case, since headSeq came back null rather than absent'
    )
  }).skip(() => !ready, 'postgres not available; runs in CI')

  test('the healthy tenant alone is reported as current, so the case above is not a blanket', async ({
    assert,
  }) => {
    const healthy = randomUUID()
    const client = db.connection(centralConn())
    const writer = realWriter(healthy)
    const only = await writer.append(auditRow(healthy))
    await client.rawQuery(
      'INSERT INTO backoffice.ai_audit_replication_checkpoints ' +
        '(tenant_id, last_replicated_seq, head_checksum, receipt) VALUES (?, ?, ?, ?)',
      [healthy, only.seq, only.checksum, 'receipt']
    )

    const codes = (await aiAuditCheck(doctorDeps()).run(DOCTOR_CTX)).map((issue) => issue.code)
    assert.include(codes, 'ai_audit_replication_current')
    assert.notInclude(codes, 'ai_audit_replication_above_head')
  }).skip(() => !ready, 'postgres not available; runs in CI')
})
