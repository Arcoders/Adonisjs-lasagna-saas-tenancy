import { createHash } from 'node:crypto'
import { getConfig } from '../../config.js'
import type { DoctorCheck, DiagnosisIssue, DoctorInconclusive } from '../types.js'

const DEFAULT_WARN_SECONDS = 30
const DEFAULT_ERROR_SECONDS = 120

/**
 * Non-reversible 12-hex-char fingerprint of a SQL statement, so operators can
 * tell two slow queries apart and correlate across probes WITHOUT the raw text
 * (which can carry another tenant's secrets/PII as literals) ever reaching the
 * HTTP-exposed `/health/report` meta.
 */
function fingerprintQuery(query: unknown): string | undefined {
  if (typeof query !== 'string' || query.length === 0) return undefined
  return createHash('sha256').update(query).digest('hex').slice(0, 12)
}

/** A `pg_stat_activity` row as selected by the check. */
export interface ActivityRow {
  pid: number | string
  datname: string
  usename: string
  application_name: string
  duration_seconds: number | string
  query: string
}

/**
 * Map one long-running backend to a diagnosis issue. Exported and pure so the
 * security-sensitive projection (raw SQL text never reaches meta unless opted
 * in) is unit-testable without a live database.
 */
export function buildLongQueryIssue(
  row: ActivityRow,
  errorSec: number,
  includeQueryText: boolean
): DiagnosisIssue {
  const duration = Number(row.duration_seconds ?? 0)
  const severity: 'warn' | 'error' = duration >= errorSec ? 'error' : 'warn'
  return {
    code: severity === 'error' ? 'long_running_query_critical' : 'long_running_query',
    severity,
    message: `Query on db "${row.datname}" running for ${duration.toFixed(1)}s (pid ${row.pid})`,
    meta: {
      pid: row.pid,
      database: row.datname,
      user: row.usename,
      applicationName: row.application_name,
      durationSeconds: duration,
      // Non-reversible by default; the raw statement (which can carry
      // cross-tenant secrets/PII as SQL literals) is included only behind the
      // explicit opt-in, never on the default HTTP-exposed report.
      queryFingerprint: fingerprintQuery(row.query),
      ...(includeQueryText ? { query: row.query } : {}),
    },
  }
}

/** The error's own code when it is code-shaped, and `unknown` otherwise. Never its message. */
function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code
  return typeof code === 'string' && /^[A-Z0-9_]{1,64}$/.test(code) ? code : 'unknown'
}

const lazyDb = () => import('@adonisjs/lucid/services/db').then((m) => m.default).catch(() => null)

/**
 * Doctor check that queries `pg_stat_activity` on the central connection for client
 * backends in `state=active` whose query duration exceeds the configured warn or error
 * threshold, returning one diagnosis issue per offending backend. Raw SQL text is replaced
 * with a non-reversible fingerprint by default and only emitted into the issue meta when
 * the `doctor.includeQueryText` opt-in is set, keeping cross-tenant secrets out of the
 * HTTP-exposed health report. Reports its own issue when Lucid is unavailable, and answers
 * `could-not-check` when the central connection or the activity view cannot be read.
 *
 * F72, AND BOTH ARMS BELOW WERE IT. `db.connection(name)` throws when no connection is registered
 * under that name, and the arm that caught it returned `[]`, which is how this check says it looked
 * at every backend and none was slow. So a misspelled `centralConnectionName` printed a clean line.
 * The second arm was the same fold one severity up: a refused read of `pg_stat_activity` came back
 * as an `info` issue, and an `info` leaves the run at `ok` with an exit code of 0. HLT-02 gave the
 * doctor a word for "I could not look", and it keeps the run off `ok`.
 *
 * The reason names the error's CODE and never its message, which is `replica_lag_check.ts`'s rule: a
 * driver's connect error can carry a DSN, and this text reaches `--json` and `/health/report`.
 */
const longRunningQueriesCheck: DoctorCheck = {
  name: 'long_running_queries',
  description:
    'Surfaces PostgreSQL backends with `state=active` whose query duration exceeds the configured threshold.',

  async run(_ctx): Promise<DiagnosisIssue[] | DoctorInconclusive> {
    const db = await lazyDb()
    if (!db) {
      return [
        {
          code: 'lucid_unavailable',
          severity: 'error',
          message: '@adonisjs/lucid is not available; cannot inspect activity',
        },
      ]
    }

    const cfg = getConfig()
    const warnSec = cfg.doctor?.longQueryWarnSeconds ?? DEFAULT_WARN_SECONDS
    const errorSec = cfg.doctor?.longQueryErrorSeconds ?? DEFAULT_ERROR_SECONDS
    // Off by default: raw SQL text never reaches the HTTP-exposed report unless a
    // host deliberately opts in for trusted local CLI diagnosis.
    const includeQueryText = cfg.doctor?.includeQueryText === true

    let conn
    try {
      conn = db.connection(cfg.centralConnectionName)
    } catch (error) {
      return {
        outcome: 'could-not-check',
        why:
          `the central connection "${cfg.centralConnectionName}" could not be opened ` +
          `(code: ${errorCode(error)}), so no backend was inspected`,
      }
    }

    const issues: DiagnosisIssue[] = []
    try {
      // We exclude our own backend (the one running this query) and any
      // non-client backend (autovacuum/walwriter/etc.). `query` is truncated
      // server-side via left() to avoid blowing up `meta` payloads; it is only
      // emitted into meta when `doctor.includeQueryText` is on (see below).
      const result = await conn.rawQuery(
        `SELECT
           pid,
           datname,
           usename,
           application_name,
           state,
           EXTRACT(EPOCH FROM (NOW() - query_start))::float AS duration_seconds,
           left(query, 500) AS query
         FROM pg_stat_activity
         WHERE state = 'active'
           AND pid <> pg_backend_pid()
           AND backend_type = 'client backend'
           AND query_start IS NOT NULL
           AND NOW() - query_start > make_interval(secs => ?)
         ORDER BY query_start ASC
         LIMIT 50`,
        [warnSec]
      )
      const rows: any[] = result.rows ?? result ?? []

      for (const row of rows) {
        issues.push(buildLongQueryIssue(row, errorSec, includeQueryText))
      }
    } catch (error) {
      return {
        outcome: 'could-not-check',
        why:
          `pg_stat_activity could not be read on "${cfg.centralConnectionName}" ` +
          `(code: ${errorCode(error)}), so no backend was inspected`,
      }
    }

    return issues
  },
}

export default longRunningQueriesCheck
