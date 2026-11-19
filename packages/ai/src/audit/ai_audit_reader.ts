import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import AIException from '../runtime/ai_exception.js'
import { qualifyBackofficeTable } from '@adonisjs-lasagna/sol/isolation'
import {
  AI_AUDIT_TABLE,
  AI_AUDIT_CHECKPOINT_TABLE,
  AI_AUDIT_REPLICATION_TABLE,
  DEFAULT_AI_AUDIT_PAGE_SIZE,
  MAX_AI_AUDIT_PAGE_SIZE,
  MAX_AI_AUDIT_PAGE,
  DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE,
} from '../config/constants.js'
import type { ReplicationPosition } from './audit_replication.js'
import type { IsoInstant } from './audit_query.js'
import {
  writeOutcomeOf,
  type CheckpointAdvance,
  type CheckpointWriteOutcome,
} from './checkpoint_advance.js'
import {
  AI_AUDIT_COLUMNS,
  AI_AUDIT_OPS,
  AI_AUDIT_OUTCOMES,
  AI_AUDIT_FIELDS_VERSIONS,
  type AiAuditEntry,
  type AiAuditRow,
  type AiAuditCheckpoint,
  type AiAuditFieldsVersion,
  type AuditDb,
} from './ai_audit_writer.js'

/**
 * The read/query side of the AI audit trail. A SELECT-only companion to
 * {@link AiAuditWriter}, taking the SAME injected deps so it inherits the
 * qualified-table discipline (never a `'backoffice'` literal) and the
 * re-assert-before-raw-SQL ContextSeal backstop for free. It NEVER emits
 * INSERT/UPDATE/DELETE against the chain table `ai_audit_logs`; it reads rows,
 * streams exports in chain order, and advances the ADDITIVE
 * `ai_audit_checkpoints` table (a consumption artifact, never a chained row).
 *
 * Both checkpoint writes take a {@link CheckpointAdvance}, so neither can be called with a bare
 * seq a caller happens to hold: see `checkpoint_advance.ts` for why the plan carries the payload
 * and why the SQL repeats the comparison anyway.
 *
 * The one invariant this pillar holds above all: no consumption path ever rewrites a
 * `seq`, `checksum`, or `prev_checksum`. Rewriting a chained row is exactly the
 * tampering the chain exists to catch.
 */

/** The reader's injected deps: the same tenancy pair the writer takes. */
export interface AiAuditReaderDeps {
  getDb: () => Promise<AuditDb>
  connectionName: string
  schemaName: string
  activeScopeTenantId: () => string | undefined
}

/** All-optional, all `?`-bound filters over the audit chain. A caller queries by the one-way `principalHash`, never a raw principal. */
export interface AiAuditQueryFilter {
  readonly tenantId?: string
  readonly op?: AiAuditRow['op']
  readonly outcome?: AiAuditRow['outcome']
  readonly principalHash?: string
  /**
   * Inclusive lower bound on `occurred_at`, as an instant this package PARSED.
   *
   * `IsoInstant` and not `string`, which is A1's whole mechanism: these two fields bind straight
   * into `occurred_at >= ?` and nothing used to look at them, so `?from=nonsense` reached
   * PostgreSQL as a 22007 (a 500 on an admin endpoint) and `?from=now` reached it as a value the
   * engine ACCEPTS and resolves at query time, which makes two identical audit queries return
   * different answers. The brand follows the TYPE rather than the route, so it also lands on
   * `tenant:ai:audit:export` and `tenant:ai:audit:archive`, whose `@flags.string` values bind
   * here too: a route-level parser would have left both commands exactly as they were.
   */
  readonly from?: IsoInstant
  /** Inclusive upper bound on `occurred_at`. See {@link AiAuditQueryFilter.from}. */
  readonly to?: IsoInstant
  /**
   * EXCLUSIVE lower bound on `seq`: rows strictly after this one. Distinct from
   * `from`/`to`, which bound wall-clock time and cannot express "resume where the last
   * run stopped": two rows can share an `occurred_at` to the microsecond, so a
   * time-based resume either re-sends or skips one. Off-site replication resumes on
   * `seq` for exactly that reason, since a skipped row is a permanent gap.
   */
  readonly fromSeq?: number
  /** 1-based page, clamped to {@link MAX_AI_AUDIT_PAGE} (the OFFSET-DoS ceiling). */
  readonly page?: number
  /** Rows per page, clamped to {@link MAX_AI_AUDIT_PAGE_SIZE}. */
  readonly limit?: number
}

export interface AiAuditQueryResult {
  readonly rows: AiAuditEntry[]
  readonly page: number
  readonly limit: number
}

/**
 * The valid `op` and `outcome` values, so a bound filter is validated against the
 * union before it reaches SQL.
 *
 * Built from the writer's own value lists rather than retyped here. This file used
 * to spell them out, and so did the REST controller, and one of the three copies
 * fell behind: a vocabulary written down twice is a vocabulary that will eventually
 * disagree with itself, and the disagreement here was silent.
 */
const OP_VALUES: ReadonlySet<AiAuditRow['op']> = new Set(AI_AUDIT_OPS)
const OUTCOME_VALUES: ReadonlySet<AiAuditRow['outcome']> = new Set(AI_AUDIT_OUTCOMES)

/** Clamp an untrusted integer into `[min, max]`, defaulting a non-integer (the pure.ts idiom). */
function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || !Number.isInteger(n)) return fallback
  return Math.min(Math.max(Math.trunc(n), min), max)
}

function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

/** Map a snake_case db row back to a full {@link AiAuditEntry} (row fields + chain fields). */
function entryFromDb(db: Record<string, unknown>): AiAuditEntry {
  return {
    id: String(db.id),
    tenantId: String(db.tenant_id),
    seq: Number(db.seq),
    checksum: String(db.checksum),
    prevChecksum: (db.prev_checksum ?? null) as string | null,
    op: db.op as AiAuditRow['op'],
    outcome: db.outcome as AiAuditRow['outcome'],
    reason: (db.reason ?? null) as string | null,
    principalHash: (db.principal_hash ?? null) as string | null,
    sourceHash: (db.source_hash ?? null) as string | null,
    provider: (db.provider ?? null) as string | null,
    model: (db.model ?? null) as string | null,
    tokens: Number(db.tokens ?? 0),
    fragments: Number(db.fragments ?? 0),
    embeddingsCount: Number(db.embeddings_count ?? 0),
    dimension: Number(db.dimension ?? 0),
    matchCount: Number(db.match_count ?? 0),
    idempotentReplay: db.idempotent_replay === true || db.idempotent_replay === 't',
    occurredAt:
      db.occurred_at instanceof Date ? db.occurred_at.toISOString() : String(db.occurred_at),
    // Rows written before the v2 columns existed read NULL and are v1 by definition,
    // so an export carries the version and an external re-walk can pick the right
    // field set without knowing when the deploy happened.
    fieldsVersion: readFieldsVersion(db.fields_version),
    modelVersion: (db.model_version ?? null) as string | null,
    latencyMs: readNullableNumber(db.latency_ms),
    estimatedCostMicros: readNullableNumber(db.estimated_cost_micros),
    actualCostMicros: readNullableNumber(db.actual_cost_micros),
    policyDigest: (db.policy_digest ?? null) as string | null,
    derivation: (db.derivation ?? null) as string | null,
  }
}

function readFieldsVersion(raw: unknown): AiAuditFieldsVersion {
  const n = Number(raw ?? 1)
  return (AI_AUDIT_FIELDS_VERSIONS as readonly number[]).includes(n)
    ? (n as AiAuditFieldsVersion)
    : 1
}

function readNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/** One tenant's off-site replication mark: what is provably elsewhere, and under what receipt. */
export interface AiAuditReplicationCheckpoint {
  readonly tenantId: string
  /** Highest `seq` confirmed off-site. */
  readonly seq: number
  /** The chain checksum at that seq, so the claim names a chain state and not just a number. */
  readonly headChecksum: string
  /** Whatever the sink returned. Stored and reported, never parsed. */
  readonly receipt: string
  readonly replicatedAt: string
}

export default class AiAuditReader {
  readonly #table: string
  readonly #checkpointTable: string
  readonly #replicationTable: string

  constructor(private readonly deps: AiAuditReaderDeps) {
    this.#table = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)
    this.#checkpointTable = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_CHECKPOINT_TABLE)
    this.#replicationTable = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_REPLICATION_TABLE)
  }

  /**
   * Re-assert the active tenancy scope before any raw read (raw SQL bypasses the
   * kernel ContextSeal). Under a bound scope only a read of THAT tenant passes; an
   * all-tenants or cross-tenant read is reachable only with NO bound scope (the admin
   * gate path). A disagreement trips `guard.ai_scope_mismatch` and throws.
   */
  #assertScope(tenantId: string | undefined): void {
    const active = this.deps.activeScopeTenantId()
    if (active !== undefined && tenantId !== active) {
      emitAiGuardEvent('guard.ai_scope_mismatch', {
        tenantId: active,
        metadata: { op: 'audit_read' },
      })
      throw new AIException(
        'tenant_scope_mismatch',
        'Refusing an AI audit read: the requested tenant does not match the active tenancy scope.'
      )
    }
  }

  /**
   * Read one clamped page of the chain, SELECT-only, every filter `?`-bound. Ordered
   * `tenant_id ASC, seq ASC` (the verify order), so a reader can re-walk what it reads.
   * A malformed `op`/`outcome` filter is ignored (never concatenated), and a hostile
   * `principalHash` like `x' OR '1'='1` is a bound value, so it matches zero rows.
   */
  async query(filter: AiAuditQueryFilter = {}): Promise<AiAuditQueryResult> {
    this.#assertScope(filter.tenantId)
    const limit = clampInt(filter.limit, 1, MAX_AI_AUDIT_PAGE_SIZE, DEFAULT_AI_AUDIT_PAGE_SIZE)
    const page = clampInt(filter.page, 1, MAX_AI_AUDIT_PAGE, 1)
    const offset = (page - 1) * limit

    const { clauses, bindings } = this.#filterClauses(filter)
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)
    // safe-sql: column list is a module constant; #table is qualified via qualifyBackofficeTable (validates the schema); every filter + LIMIT/OFFSET is a ? bind.
    const res = await client.rawQuery(
      `SELECT ${AI_AUDIT_COLUMNS.join(', ')} FROM ${this.#table} ${where} ` +
        `ORDER BY tenant_id ASC, seq ASC LIMIT ? OFFSET ?`,
      [...bindings, limit, offset]
    )
    return { rows: rowsOf(res).map(entryFromDb), page, limit }
  }

  /**
   * Stream the chain out in `(tenant_id, seq)` order for export, pulling
   * KEYSET pages of {@link DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE} so an export of millions
   * of rows never buffers the whole table and never pays the O(n) OFFSET cost. Chain
   * order (not `created_at`) is load-bearing: only in `(tenant_id, seq)` order is the
   * exported file self-verifiable by an external re-walk. SELECT-only.
   */
  async *exportStream(
    filter: AiAuditQueryFilter = {},
    batchSize: number = DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE
  ): AsyncGenerator<AiAuditEntry[]> {
    this.#assertScope(filter.tenantId)
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)

    let lastTenant: string | null = null
    let lastSeq = 0
    for (;;) {
      const { clauses, bindings } = this.#filterClauses(filter)
      if (lastTenant !== null) {
        // Keyset cursor: strictly after the last row emitted, in chain order.
        clauses.push('(tenant_id, seq) > (?, ?)')
        bindings.push(lastTenant, lastSeq)
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
      // safe-sql: column list is a module constant; #table is qualified; every filter, the keyset cursor, and LIMIT are ? binds.
      const res = await client.rawQuery(
        `SELECT ${AI_AUDIT_COLUMNS.join(', ')} FROM ${this.#table} ${where} ` +
          `ORDER BY tenant_id ASC, seq ASC LIMIT ?`,
        [...bindings, batchSize]
      )
      const rows = rowsOf(res)
      if (rows.length === 0) return
      yield rows.map(entryFromDb)
      const last = rows[rows.length - 1]!
      lastTenant = String(last.tenant_id)
      lastSeq = Number(last.seq)
      if (rows.length < batchSize) return
    }
  }

  /** Read one tenant's retention checkpoint (the seed an incremental verify folds from), or undefined. */
  async readCheckpoint(tenantId: string): Promise<AiAuditCheckpoint | undefined> {
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)
    // safe-sql: #checkpointTable is qualified via qualifyBackofficeTable; tenant_id is a ? bind.
    const res = await client.rawQuery(
      `SELECT last_seq, last_checksum FROM ${this.#checkpointTable} WHERE tenant_id = ? LIMIT 1`,
      [tenantId]
    )
    const row = rowsOf(res)[0]
    if (!row) return undefined
    return { seq: Number(row.last_seq), checksum: String(row.last_checksum) }
  }

  /** Read every tenant's checkpoint as a lookup, so an all-tenants incremental verify can seed per boundary. */
  async readCheckpoints(): Promise<Map<string, AiAuditCheckpoint>> {
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)
    // safe-sql: #checkpointTable is qualified via qualifyBackofficeTable; no interpolated input.
    const res = await client.rawQuery(
      `SELECT tenant_id, last_seq, last_checksum FROM ${this.#checkpointTable}`
    )
    const map = new Map<string, AiAuditCheckpoint>()
    for (const row of rowsOf(res)) {
      map.set(String(row.tenant_id), {
        seq: Number(row.last_seq),
        checksum: String(row.last_checksum),
      })
    }
    return map
  }

  /**
   * Advance a tenant's retention checkpoint, on the ADDITIVE checkpoint
   * table, never a chain row. This is one of the two writes this reader performs, and it
   * touches no `ai_audit_logs` row, so the chain-mutation invariant holds.
   *
   * THE PAYLOAD IS THE WHOLE MECHANISM. It takes a {@link CheckpointAdvance}, which only
   * {@link planCheckpointAdvance} can produce and only for a candidate strictly above what is
   * stored, so "upsert the mark forward" stops being the docblock claim it was and becomes the
   * only call this method HAS. The 0003 stub's own line said "a checkpoint is UPSERTED forward"
   * while an `--to <old date>` archive run lowered it, which is the defect this closes.
   *
   * The SQL repeats the comparison rather than trusting the caller, and the two are not
   * redundant: the clause is what holds under a concurrent run that advanced past this one
   * between the plan and the write, where the planner's answer is simply stale. The returned
   * outcome is what the clause decided, so the operator line reports the write rather than the
   * intention.
   */
  async advanceCheckpoint(
    tenantId: string,
    advance: CheckpointAdvance
  ): Promise<CheckpointWriteOutcome> {
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)
    // safe-sql: #checkpointTable is qualified via qualifyBackofficeTable; every value is a ? bind.
    const res = await client.rawQuery(
      `INSERT INTO ${this.#checkpointTable} AS cp (tenant_id, last_seq, last_checksum, updated_at) ` +
        `VALUES (?, ?, ?, now()) ` +
        `ON CONFLICT (tenant_id) DO UPDATE SET last_seq = EXCLUDED.last_seq, ` +
        `last_checksum = EXCLUDED.last_checksum, updated_at = now() ` +
        `WHERE EXCLUDED.last_seq > cp.last_seq`,
      [tenantId, advance.seq, advance.checksum]
    )
    return writeOutcomeOf(res)
  }

  /**
   * Read one tenant's OFF-SITE replication high-water mark, or undefined when nothing
   * has ever replicated. Separate table, separate claim: see
   * {@link AI_AUDIT_REPLICATION_TABLE}.
   */
  async readReplicationCheckpoint(
    tenantId: string
  ): Promise<AiAuditReplicationCheckpoint | undefined> {
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)
    // safe-sql: #replicationTable is qualified via qualifyBackofficeTable; tenant_id is a ? bind.
    const res = await client.rawQuery(
      `SELECT last_replicated_seq, head_checksum, receipt, replicated_at ` +
        `FROM ${this.#replicationTable} WHERE tenant_id = ? LIMIT 1`,
      [tenantId]
    )
    const row = rowsOf(res)[0]
    if (!row) return undefined
    return {
      tenantId,
      seq: Number(row.last_replicated_seq),
      headChecksum: String(row.head_checksum),
      receipt: String(row.receipt),
      replicatedAt:
        row.replicated_at instanceof Date
          ? row.replicated_at.toISOString()
          : String(row.replicated_at),
    }
  }

  /**
   * Advance the replication mark, on the ADDITIVE checkpoint table, never a chain row.
   *
   * Called ONLY after the sink returned a usable receipt. That ordering is the entire
   * fail-closed posture of this feature and it lives at the call site rather than here:
   * a checkpoint written before the sink confirmed would claim rows are off-box that
   * may never have left, and a gap created that way is invisible forever after, since
   * the next run resumes from the number this row holds.
   */
  async advanceReplicationCheckpoint(
    tenantId: string,
    advance: CheckpointAdvance,
    receipt: string
  ): Promise<CheckpointWriteOutcome> {
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)
    // safe-sql: #replicationTable is qualified via qualifyBackofficeTable; every value is a ? bind.
    const res = await client.rawQuery(
      `INSERT INTO ${this.#replicationTable} AS cp ` +
        `(tenant_id, last_replicated_seq, head_checksum, receipt, replicated_at) ` +
        `VALUES (?, ?, ?, ?, now()) ` +
        `ON CONFLICT (tenant_id) DO UPDATE SET ` +
        `last_replicated_seq = EXCLUDED.last_replicated_seq, ` +
        `head_checksum = EXCLUDED.head_checksum, receipt = EXCLUDED.receipt, ` +
        `replicated_at = now() ` +
        `WHERE EXCLUDED.last_replicated_seq > cp.last_replicated_seq`,
      [tenantId, advance.seq, advance.checksum, receipt]
    )
    return writeOutcomeOf(res)
  }

  /**
   * Every tenant's committed head against its replicated mark, in one pass.
   *
   * One query rather than two reads zipped in memory, because the two are only comparable when
   * read at the same instant: a row committed between a head query and a checkpoint query would
   * show up as lag that does not exist, and a gauge that flickers is a gauge nobody keeps an alert
   * on.
   *
   * IT WAS A LEFT JOIN **DRIVEN FROM THE CHAIN TABLE**, AND THAT IS THE DEFECT A8 IS ABOUT. A
   * tenant whose rows are gone contributes no group to the aggregate, so it produced no row here,
   * so nothing downstream could report on it: the state where every row a receipt claims is
   * off-site has vanished from this box was invisible to the one signal an operator trusts over a
   * new verdict. The clamp in `replicationLag` hid the arithmetic half and the join direction hid
   * the existence half.
   *
   * A FULL JOIN AND NOT THE OTHER LEFT JOIN, which corrects the invariant's own wording. Driving
   * from the replication table alone just moves the blind spot: a tenant with rows and no
   * checkpoint, which is every tenant before the first replication run, would then be the one that
   * disappears. A tenant present on EITHER side has to produce a row, and that is a full outer
   * join. `head_seq` comes back NULL for a wiped tenant rather than 0, because 0 is a number the
   * old shape already used for "has rows, none replicated".
   */
  async readReplicationPositions(): Promise<ReplicationPosition[]> {
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)
    // safe-sql: both tables are qualified via qualifyBackofficeTable; no interpolated input.
    // chain-read: aggregate
    const res = await client.rawQuery(
      `SELECT COALESCE(h.tenant_id, c.tenant_id) AS tenant_id, h.head_seq, ` +
        `COALESCE(c.last_replicated_seq, 0) AS replicated_seq ` +
        `FROM (SELECT tenant_id, MAX(seq) AS head_seq FROM ${this.#table} GROUP BY tenant_id) h ` +
        `FULL JOIN ${this.#replicationTable} c ON c.tenant_id = h.tenant_id`
    )
    return rowsOf(res).map((row) => ({
      tenantId: String(row.tenant_id),
      headSeq: row.head_seq === null || row.head_seq === undefined ? null : Number(row.head_seq),
      replicatedSeq: Number(row.replicated_seq ?? 0),
    }))
  }

  /** Build the shared filter clauses + `?` bindings used by both `query` and `exportStream`. */
  #filterClauses(filter: AiAuditQueryFilter): { clauses: string[]; bindings: unknown[] } {
    const clauses: string[] = []
    const bindings: unknown[] = []
    if (filter.tenantId !== undefined) {
      clauses.push('tenant_id = ?')
      bindings.push(filter.tenantId)
    }
    // A malformed op/outcome is dropped, never concatenated: the union is closed.
    if (filter.op !== undefined && OP_VALUES.has(filter.op)) {
      clauses.push('op = ?')
      bindings.push(filter.op)
    }
    if (filter.outcome !== undefined && OUTCOME_VALUES.has(filter.outcome)) {
      clauses.push('outcome = ?')
      bindings.push(filter.outcome)
    }
    if (filter.principalHash !== undefined) {
      clauses.push('principal_hash = ?')
      bindings.push(filter.principalHash)
    }
    if (filter.from !== undefined) {
      clauses.push('occurred_at >= ?')
      bindings.push(filter.from)
    }
    if (filter.to !== undefined) {
      clauses.push('occurred_at <= ?')
      bindings.push(filter.to)
    }
    // A non-integer is dropped rather than bound: `seq > NaN` matches nothing in
    // Postgres, so binding it would turn a caller's bug into "the tenant has no rows
    // to replicate", which is the one wrong answer this filter must never give.
    if (typeof filter.fromSeq === 'number' && Number.isInteger(filter.fromSeq)) {
      clauses.push('seq > ?')
      bindings.push(filter.fromSeq)
    }
    return { clauses, bindings }
  }
}
