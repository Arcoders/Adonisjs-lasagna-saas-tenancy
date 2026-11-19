import { qualifyBackofficeTable } from '@adonisjs-lasagna/sol/isolation'
import { AI_AUDIT_TABLE, DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE } from '../config/constants.js'
import { AI_AUDIT_COLUMNS, type AuditDb } from './ai_audit_writer.js'

/**
 * The ONE place a row of the audit chain is read in pages.
 *
 * ## What was wrong, and "add a LIMIT to verify" was the wrong repair
 *
 * `AiAuditWriter.verify` issued `SELECT <26 columns> FROM ai_audit_logs ORDER BY tenant_id, seq`
 * with no bound at all and buffered the answer, and three commands reach it:
 * `tenant:ai:audit:verify`, `tenant:ai:audit:archive` and the compliance service's chain check. The
 * obvious fix bounds that one SELECT and leaves the NEXT unbounded row-yielding read free to be
 * written, which is how this one arrived: `exportStream` beside it was already a correct keyset
 * pager, so the package knew how and did it in one of the two places.
 *
 * So the repair is an address rather than a clause. Every paged read of the chain lives here, at
 * {@link DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE}, and the three reads that must NOT be paged declare
 * what they are instead: `ai_audit_check.ts`'s `to_regclass` probe is an `existence` read and the
 * two head-versus-mark queries are `aggregate` reads. `scripts/check-ai-chain-read-kinds.mjs` holds
 * the declaration, and the compile-forced half is that the fold which verifies the chain now lives
 * in a module with no database client in it: writing a SELECT there is not a lint failure, it is a
 * type error, because there is nothing to call `rawQuery` on.
 *
 * Fail-closed on resources: a page boundary means the fold makes progress and cannot exhaust memory
 * before reporting.
 */

/** The injected tenancy pair every chain read takes, which is the reader's own. */
export interface ChainReadDeps {
  getDb: () => Promise<AuditDb>
  connectionName: string
  schemaName: string
}

/** One page's worth of driver-typed rows, in chain order. */
export type ChainRow = Record<string, unknown>

/** The `?`-bound filter fragments a caller has already assembled. */
export interface ChainClauses {
  readonly clauses: readonly string[]
  readonly bindings: readonly unknown[]
}

function rowsOf(res: unknown): ChainRow[] {
  if (Array.isArray(res)) return res as ChainRow[]
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as ChainRow[]) : []
}

function whereOf(clauses: readonly string[]): string {
  return clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
}

/**
 * One page of the chain by OFFSET, which is what an HTTP page is.
 *
 * The OFFSET cost is real and is bounded by `MAX_AI_AUDIT_PAGE` at the caller rather than here: a
 * page number past the ceiling is a clamped read, which is the posture the reader argues for its
 * own `clampInt`. Keyset paging is the right shape for a SWEEP and the wrong shape for "give me
 * page 7", because a caller who can only ask for the next page cannot ask for page 7 at all.
 */
export async function readChainPage(
  deps: ChainReadDeps,
  filter: ChainClauses & { readonly limit: number; readonly offset: number }
): Promise<ChainRow[]> {
  const client = (await deps.getDb()).connection(deps.connectionName)
  const chainTable = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)
  // chain-read: paged (the HTTP page, bounded by the caller's clamped limit and offset)
  // The marker sits on the line ABOVE the call and says everything on it: the census reads a
  // three-line window ending one line past the call, so a second comment line between the two
  // pushes the first out of it, which is how this comment came to be one line.
  // safe-sql: the column list is a module constant, the table is qualified via qualifyBackofficeTable, and every filter plus LIMIT/OFFSET is a ? bind.
  const res = await client.rawQuery(
    `SELECT ${AI_AUDIT_COLUMNS.join(', ')} FROM ${chainTable} ${whereOf(filter.clauses)} ` +
      `ORDER BY tenant_id ASC, seq ASC LIMIT ? OFFSET ?`,
    [...filter.bindings, filter.limit, filter.offset]
  )
  return rowsOf(res)
}

/**
 * The stored checksum of ONE row, by `(tenant_id, seq)`, or null when there is no such row.
 *
 * ## Why this read has to exist, and it is a correction to the design
 *
 * The reconciliation needs to know that the chain REACHES each anchor, and the walk cannot tell it:
 * a seeded verify is bounded `seq > checkpoint.seq` in SQL precisely so the read costs the tail
 * rather than all history, so it never sees the anchor's own row. Seeding the walk's head from the
 * checkpoint instead is CIRCULAR, which a failing witness measured: the seed and the anchor are the
 * same row of the same table, so an anchor at seq 100 over a chain truncated to 40 would certify
 * itself and the verdict came back `intact`. That is the exact false green A2 exists to end,
 * reintroduced by the incremental optimisation.
 *
 * So the anchor's row is read directly, once per anchored tenant, and its stored checksum is
 * compared with the one the anchor carries. That is strictly stronger than "the walk got past seq
 * N": it also catches a row REWRITTEN at the anchor point, which the mark alone cannot see.
 *
 * It is a point lookup on the `(tenant_id, seq)` unique index, not a paged read: one row, one
 * tenant, no column list.
 */
export async function readChainRowAt(
  deps: ChainReadDeps,
  tenantId: string,
  seq: number
): Promise<{ readonly checksum: string } | null> {
  const client = (await deps.getDb()).connection(deps.connectionName)
  const chainTable = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)
  // chain-read: point (one row on the (tenant_id, seq) unique index, no column list)
  // safe-sql: the table is qualified via qualifyBackofficeTable; both values are ? binds.
  const res = await client.rawQuery(
    `SELECT checksum FROM ${chainTable} WHERE tenant_id = ? AND seq = ? LIMIT 1`,
    [tenantId, seq]
  )
  const row = rowsOf(res)[0]
  return row ? { checksum: String(row.checksum) } : null
}

/**
 * Every row the filter admits, in `(tenant_id, seq)` order, in keyset pages.
 *
 * Chain order is load-bearing rather than tidy: only in `(tenant_id, seq)` order is the stream
 * self-verifiable by an external re-walk, which is what makes an export a thing an auditor can
 * check and a replicated batch a thing this package can re-verify without the database.
 *
 * The cursor is strictly after the last row emitted, so no row is sent twice and none is skipped;
 * `OFFSET` would pay O(n) per page and would also shift under a concurrent append, which on an
 * append-only table is not hypothetical.
 */
export async function* chainKeysetPages(
  deps: ChainReadDeps,
  filter: ChainClauses,
  batchSize: number = DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE
): AsyncGenerator<ChainRow[]> {
  const client = (await deps.getDb()).connection(deps.connectionName)
  const chainTable = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)

  let lastTenant: string | null = null
  let lastSeq = 0
  for (;;) {
    const clauses = [...filter.clauses]
    const bindings = [...filter.bindings]
    if (lastTenant !== null) {
      clauses.push('(tenant_id, seq) > (?, ?)')
      bindings.push(lastTenant, lastSeq)
    }
    // chain-read: paged (the keyset sweep every row-yielding consumer goes through)
    // safe-sql: the column list is a module constant, the table is qualified, and every filter plus the keyset cursor and LIMIT are ? binds.
    const res = await client.rawQuery(
      `SELECT ${AI_AUDIT_COLUMNS.join(', ')} FROM ${chainTable} ${whereOf(clauses)} ` +
        `ORDER BY tenant_id ASC, seq ASC LIMIT ?`,
      [...bindings, batchSize]
    )
    const rows = rowsOf(res)
    if (rows.length === 0) return
    yield rows
    const last = rows[rows.length - 1]!
    lastTenant = String(last.tenant_id)
    lastSeq = Number(last.seq)
    if (rows.length < batchSize) return
  }
}
