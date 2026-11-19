import type { DoctorCheck, DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import { qualifyBackofficeTable } from '@adonisjs-lasagna/sol/isolation'
import type { AiConfig } from '../config/define_config.js'
import type { AuditDb } from '../audit/ai_audit_writer.js'
import { AI_AUDIT_REPLICATION_TABLE, AI_AUDIT_TABLE } from '../config/constants.js'
import { replicationStanding, type ReplicationPosition } from '../audit/audit_replication.js'

export interface AiAuditCheckDeps {
  /** The live `ai` config, read at run time so the check reflects the current posture. */
  getAiConfig: () => AiConfig | undefined
  /** Resolve the Lucid db manager (via the container `lucid.db` alias), so this stays free of a direct lucid import. */
  getDb: () => Promise<AuditDb>
  /** The backoffice connection name the audit table lives on. */
  connectionName: string
  /** The backoffice SCHEMA name (`config.backofficeSchemaName`), so the probe honors a renamed schema. */
  schemaName: string
}

function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

/**
 * The `ai_audit` doctor check. Audit is fail-closed and on by default,
 * so a host that enables the AI satellite but forgets to run `migration:run` (the
 * satellite publishes the audit migration on configure) would see every AI request
 * 503 at runtime. This surfaces that early, at `tenant:doctor` time:
 *
 *   1. The append-only `backoffice.ai_audit_logs` table exists. Missing => an
 *      error (AI requests fail-closed until it is migrated).
 *   2. The app database role is NOT a superuser: the DB triggers reject
 *      UPDATE/DELETE/TRUNCATE regardless of role, but a superuser could DROP them,
 *      so a superuser app role is a warning (serve requests least-privilege).
 *   3. Where the OFF-SITE copy stands. This is the right home for it precisely
 *      because of (2): the superuser warning used to end at a risk with no remedy,
 *      and replication is the remedy for the half least privilege cannot reach, so
 *      the two belong in one report rather than two.
 *
 * Returns nothing when audit is disabled (`config.ai.audit.enabled === false`) or
 * `config.ai` is absent. Config + db are injected, so it unit-tests without an app.
 */
export function aiAuditCheck(deps: AiAuditCheckDeps): DoctorCheck {
  return {
    name: 'ai_audit',
    description:
      'Verifies the append-only AI audit table exists (audit is fail-closed), that the app ' +
      'role is not a superuser (it could drop the append-only triggers), and how far behind ' +
      'the off-site replication of the chain is.',

    async run(): Promise<DiagnosisIssue[]> {
      const ai = deps.getAiConfig()
      if (!ai || ai.audit?.enabled === false) return []

      let conn
      try {
        const db = await deps.getDb()
        conn = db.connection(deps.connectionName)
      } catch (error) {
        return [
          {
            code: 'ai_audit_db_unavailable',
            severity: 'warn',
            message: `could not resolve the "${deps.connectionName}" connection to probe the AI audit table: ${(error as Error).message}`,
          },
        ]
      }

      const issues: DiagnosisIssue[] = []

      const auditTable = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)
      const reg = rowsOf(await conn.rawQuery('SELECT to_regclass(?) AS reg', [auditTable]))
      if (!reg[0]?.reg) {
        issues.push({
          code: 'ai_audit_table_missing',
          severity: 'error',
          message:
            `the append-only AI audit table ${auditTable} is missing. AI audit is ` +
            'fail-closed, so AI requests will 503 until it is created: run `node ace migration:run` ' +
            '(the satellite publishes the migration on configure).',
        })
      }

      const su = rowsOf(
        await conn.rawQuery('SELECT rolsuper FROM pg_roles WHERE rolname = current_user')
      )
      const replicating = typeof ai.audit?.replication?.sink === 'function'
      if (su[0]?.rolsuper === true) {
        issues.push({
          code: 'app_role_superuser',
          severity: 'warn',
          message:
            'the app database role is a SUPERUSER, so it could DROP the append-only audit triggers. ' +
            'Serve requests under a least-privilege role and provision under a separate connection.' +
            // The warning used to stop at "and there is nothing more you can do about a
            // superuser". Now there is, so it says so: replication is the answer to the
            // half of this risk that least privilege cannot reach, namely someone who
            // legitimately holds the higher role.
            (replicating
              ? ' Rows already confirmed off-site by tenant:ai:audit:replicate survive that.'
              : ' Nothing is replicated off-site, so a drop would take the only copy: wire ' +
                'config.ai.audit.replication.sink and schedule tenant:ai:audit:replicate.'),
        })
      }

      issues.push(...(await replicationIssues(conn, deps, replicating)))
      return issues
    },
  }
}

/** The narrow slice of a Lucid client this check queries through. */
type ProbeClient = { rawQuery: (sql: string, bindings?: unknown[]) => Promise<unknown> }

/**
 * Report where the off-site copy stands. Info when nothing is wired (an unconfigured
 * optional feature is not a fault), warn once rows are provably behind: lag nobody is
 * told about is the failure mode this whole feature exists to close, because tamper
 * evidence nobody is watching is not evidence.
 *
 * Per-tenant detail belongs HERE rather than on the Prometheus gauge, which is
 * fleet-summed on purpose. A doctor run is where a human is already reading per-tenant
 * output; a scrape is where fanning out per tenant would be a cardinality bomb.
 */
async function replicationIssues(
  conn: ProbeClient,
  deps: AiAuditCheckDeps,
  replicating: boolean
): Promise<DiagnosisIssue[]> {
  if (!replicating) {
    return [
      {
        code: 'ai_audit_no_offsite_replication',
        severity: 'info',
        message:
          'the AI audit chain is not replicated off-site, so it exists only in this database. ' +
          'The hash chain and the append-only triggers make tampering detectable, but a role that ' +
          'can DROP them takes the evidence with it. Set config.ai.audit.replication.sink and ' +
          'schedule `tenant:ai:audit:replicate`.',
      },
    ]
  }

  const replicationTable = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_REPLICATION_TABLE)
  const auditTable = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)
  let positions: ReplicationPosition[]
  try {
    // THE QUERY NO LONGER DECIDES ANYTHING, which is the half of A8 that is about this file.
    //
    // It used to compute the lag in SQL, as `h.head_seq - COALESCE(c.last_replicated_seq, 0)`,
    // and then filter `WHERE h.head_seq > COALESCE(...)`. Two things were wrong and the second is
    // worse. The subtraction can be negative, which the filter then dropped, so an above-head
    // tenant was excluded by the WHERE. And the derived table was driven FROM THE CHAIN TABLE, so
    // a tenant whose rows are gone produced no group, no row and no judgement at all: it was
    // dropped before the WHERE was ever evaluated, `behind.length === 0`, and this check printed
    // "every tenant with AI audit rows is fully replicated off-site". Literally true,
    // operationally a lie, and it is the signal an operator believes over a new verdict.
    //
    // Now it reads POSITIONS, in the same full-outer shape `readReplicationPositions` uses so the
    // two cannot disagree, and `replicationStanding` does the judging in one place.
    // safe-sql: both table names are qualified via qualifyBackofficeTable; no interpolated input.
    // chain-read: aggregate
    const rows = rowsOf(
      await conn.rawQuery(
        `SELECT COALESCE(h.tenant_id, c.tenant_id) AS tenant_id, h.head_seq, ` +
          `COALESCE(c.last_replicated_seq, 0) AS replicated_seq ` +
          `FROM (SELECT tenant_id, MAX(seq) AS head_seq FROM ${auditTable} GROUP BY tenant_id) h ` +
          `FULL JOIN ${replicationTable} c ON c.tenant_id = h.tenant_id`
      )
    )
    positions = rows.map((row) => ({
      tenantId: String(row.tenant_id),
      headSeq: row.head_seq === null || row.head_seq === undefined ? null : Number(row.head_seq),
      replicatedSeq: Number(row.replicated_seq ?? 0),
    }))
  } catch (error) {
    // A missing checkpoint table is the ordinary "configured but not migrated yet" state.
    // A warning rather than an error: replication has not started, but nothing about the
    // chain itself is broken and no request is at risk.
    return [
      {
        code: 'ai_audit_replication_unreadable',
        severity: 'warn',
        message:
          `a replication sink is configured but ${replicationTable} could not be read ` +
          `(${(error as Error).message}). Run \`node ace migration:run\`; until then no run can ` +
          'record what landed off-site.',
      },
    ]
  }

  const judged = positions.map((position) => ({
    position,
    standing: replicationStanding(position),
  }))
  const aboveHead = judged
    .filter((row) => row.standing.kind === 'above_head')
    .sort(
      (left, right) =>
        (right.standing.kind === 'above_head' ? right.standing.excess : 0) -
        (left.standing.kind === 'above_head' ? left.standing.excess : 0)
    )
  const behind = judged
    .filter((row) => row.standing.kind === 'behind')
    .sort(
      (left, right) =>
        (right.standing.kind === 'behind' ? right.standing.rows : 0) -
        (left.standing.kind === 'behind' ? left.standing.rows : 0)
    )

  const issues: DiagnosisIssue[] = []

  // ABOVE HEAD FIRST, AND AT `error`. Rows confirmed off-site and now gone from this box have no
  // benign reading a report should smooth over: either something removed them, which is the
  // tamper the chain exists to make visible, or a retention path nobody declared is running. It
  // is reported before the lag so an operator reading top-down meets the worse fact first.
  if (aboveHead.length > 0) {
    const worst = aboveHead[0]!
    const excess = worst.standing.kind === 'above_head' ? worst.standing.excess : 0
    issues.push({
      code: 'ai_audit_replication_above_head',
      severity: 'error',
      message:
        `${aboveHead.length} tenant(s) have a replication mark ABOVE their surviving chain head, ` +
        `worst ${excess} row(s) (tenant ${worst.position.tenantId}` +
        `${worst.position.headSeq === null ? ', which has no chain rows left at all' : ''}). ` +
        'Rows confirmed off-site under a stored receipt are no longer in this database, so either ' +
        'something removed them or a retention path nobody declared is running. The off-site copy ' +
        'is the evidence now: re-walk it with `tenant:ai:audit:verify` against the exported ' +
        'segment before anything else touches this chain.',
    })
  }

  if (behind.length > 0) {
    const worst = behind[0]!
    const rows = worst.standing.kind === 'behind' ? worst.standing.rows : 0
    issues.push({
      code: 'ai_audit_replication_lagging',
      severity: 'warn',
      message:
        `${behind.length} tenant(s) have AI audit rows not confirmed off-site, worst ${rows} ` +
        `row(s) behind (tenant ${worst.position.tenantId}). Those rows exist only in this ` +
        'database. Run `node ace tenant:ai:audit:replicate` and check that its schedule is ' +
        'actually firing.',
    })
  }

  // The reassuring line is reachable ONLY when nothing else was said. It used to be reachable
  // whenever the lag query returned no rows, which a wiped tenant guaranteed.
  if (issues.length === 0) {
    issues.push({
      code: 'ai_audit_replication_current',
      severity: 'info',
      message:
        'every tenant with AI audit rows is fully replicated off-site, and every replication mark ' +
        'is at or below its chain head. Whether that destination is genuinely write-once is yours ' +
        'to assure: this library can see that rows landed and a receipt came back, not that they ' +
        'cannot be rewritten.',
    })
  }

  return issues
}
