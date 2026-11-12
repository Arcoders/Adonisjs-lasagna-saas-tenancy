import {
  AI_AUDIT_COLUMNS,
  AI_AUDIT_FIELDS_VERSION,
  type AuditDb,
  type AuditQueryClient,
  type AiAuditRow,
  type AiAuditWriterDeps,
} from '../../src/audit/ai_audit_writer.js'

export interface FakeAuditOptions {
  /** The active tenancy scope id (the ContextSeal). Default undefined (seal passes). */
  activeScope?: string
  /**
   * Inject INSERT failures: `'always'` throws a generic error every time;
   * `{ code, times }` throws that PG error code the first `times` inserts, then
   * succeeds (drives the 23505 retry).
   */
  failInsert?: 'always' | { code: string; times: number }
  /**
   * Rows the verify SELECT (`ORDER BY tenant_id, seq`) returns (snake_case db
   * rows). When omitted, verify returns the rows this fake has auto-tracked from
   * prior INSERTs, so a write-then-verify flow is self-consistent.
   */
  verifyRows?: Array<Record<string, unknown>>
  /**
   * Column widths the INSERT enforces, raising PG `22001` past them exactly as a real
   * `varchar(n)` does. Off by default, because almost no spec here is about column widths and a
   * fake that enforces them everywhere would start failing specs for a reason they are not
   * about.
   *
   * THE CALLER SUPPLIES THE WIDTHS AND THAT IS DELIBERATE. Reading them from
   * `AI_AUDIT_COLUMN_BOUNDS` would make the fake enforce exactly what the code applies, so the
   * witness would pass by construction: D4-I6's end-to-end row was INERT for that reason before
   * this option existed, asserting that a row landed on a fake that accepts any length.
   * `contracts_ai_audit_column_bounds.spec.ts` passes widths it parses out of the migration
   * stubs, which is the only non-circular source there is.
   */
  varcharWidths?: Readonly<Record<string, number>>
}

export interface FakeAuditEnv {
  deps: AiAuditWriterDeps
  queries: Array<{ sql: string; bindings: readonly unknown[] }>
  connections: string[]
  /** The snake_case rows the writer INSERTed, in order (bindings mapped by AI_AUDIT_COLUMNS). */
  inserts: Array<Record<string, unknown>>
}

/**
 * A fake backoffice db for AiAuditWriter unit tests. It records every raw query,
 * answers the advisory lock / tail read / verify read / INSERT by SQL shape, and
 * auto-tracks inserted rows so the per-tenant tail read returns the tenant's last
 * chained row (seq + checksum). Failure injection drives the fail-closed and
 * unique-violation-retry paths without a real Postgres.
 */
export function fakeAuditEnv(opts: FakeAuditOptions = {}): FakeAuditEnv {
  const queries: FakeAuditEnv['queries'] = []
  const connections: string[] = []
  const inserts: FakeAuditEnv['inserts'] = []
  let insertFailures = 0

  const client: AuditQueryClient = {
    async rawQuery(sql, bindings = []) {
      queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), bindings })
      const s = sql.toLowerCase()
      if (s.includes('pg_advisory_xact_lock')) return { rows: [] }
      if (s.includes('order by tenant_id')) {
        const all = opts.verifyRows ?? inserts
        const tid = bindings[0]
        return { rows: tid ? all.filter((r) => String(r.tenant_id) === String(tid)) : all }
      }
      if (s.includes('order by seq desc')) {
        const tid = String(bindings[0])
        const forTenant = inserts.filter((r) => String(r.tenant_id) === tid)
        const last = forTenant[forTenant.length - 1]
        return { rows: last ? [{ seq: last.seq, checksum: last.checksum }] : [] }
      }
      if (s.includes('insert into')) {
        if (opts.failInsert === 'always') throw new Error('audit db down')
        if (opts.failInsert && typeof opts.failInsert === 'object') {
          if (insertFailures < opts.failInsert.times) {
            insertFailures++
            throw Object.assign(new Error('duplicate key value'), { code: opts.failInsert.code })
          }
        }
        const row: Record<string, unknown> = {}
        AI_AUDIT_COLUMNS.forEach((col, i) => {
          row[col] = bindings[i]
        })
        for (const [col, width] of Object.entries(opts.varcharWidths ?? {})) {
          const value = row[col]
          if (typeof value === 'string' && value.length > width) {
            throw Object.assign(new Error(`value too long for type character varying(${width})`), {
              code: '22001',
            })
          }
        }
        inserts.push(row)
        return { rows: [] }
      }
      return { rows: [] }
    },
    async transaction(callback) {
      return callback(client)
    },
  }

  const db: AuditDb = {
    connection(name) {
      connections.push(name)
      return client
    },
  }

  const deps: AiAuditWriterDeps = {
    getDb: async () => db,
    connectionName: 'backoffice',
    schemaName: 'backoffice',
    activeScopeTenantId: () => opts.activeScope,
  }

  return { deps, queries, connections, inserts }
}

/**
 * A sample non-PII audit row for writer specs. Typed as the real `AiAuditRow`
 * rather than an inferred object literal, so a new required field on the row is a
 * compile error HERE (one place) instead of at each of the two dozen call sites
 * that spread this helper.
 */
export function sampleAuditRow(over: Partial<AiAuditRow> = {}): AiAuditRow {
  return {
    tenantId: 'tenant-1',
    op: 'chat',
    outcome: 'completed',
    reason: null,
    principalHash: 'a'.repeat(64),
    sourceHash: null,
    provider: 'claude',
    model: 'claude-opus-4-8',
    tokens: 42,
    fragments: 3,
    embeddingsCount: 0,
    dimension: 0,
    matchCount: 0,
    idempotentReplay: false,
    occurredAt: '2026-07-03T12:00:00.000Z',
    fieldsVersion: AI_AUDIT_FIELDS_VERSION,
    modelVersion: null,
    latencyMs: null,
    estimatedCostMicros: null,
    actualCostMicros: null,
    policyDigest: null,
    derivation: null,
    ...over,
  }
}
