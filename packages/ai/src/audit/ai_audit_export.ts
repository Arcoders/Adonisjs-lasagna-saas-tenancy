import type { AiAuditEntry } from './ai_audit_writer.js'

/**
 * The flat, serialization-ready shape of one exported AI audit row.
 * Every field is a string / number / boolean / null so the NDJSON and CSV emitters
 * share one record type. It carries the three chain fields (`seq`, `checksum`,
 * `prevChecksum`) so an EXTERNAL verifier can re-walk the file with no live database:
 * recompute `canonicalAuditFields`/`auditChecksum` per row and link through the exported
 * `prevChecksum`. No prompt/response/query/document/tool text is ever present (it is not
 * on the entry); `principalHash`/`sourceHash` are one-way SHA-256.
 */
export interface AiAuditExportRecord {
  id: string
  tenantId: string
  seq: number
  checksum: string
  prevChecksum: string | null
  op: string
  outcome: string
  reason: string | null
  principalHash: string | null
  sourceHash: string | null
  provider: string | null
  model: string | null
  tokens: number
  fragments: number
  embeddingsCount: number
  dimension: number
  matchCount: number
  idempotentReplay: boolean
  occurredAt: string
  /**
   * Which canonical field set this row's checksum covers. Load-bearing for the
   * external re-walk: without it the verifier would have to guess when the
   * deploy happened, and a file spanning the cutover could not be verified at all.
   */
  fieldsVersion: number
  /**
   * Which derivation produced `principalHash`, and load-bearing for the same reason
   * `fieldsVersion` is: canonical fields v4 covers it, so an external re-walk that did not carry
   * it would recompute a different checksum for every row written after A7. It is also the only
   * thing that stops an auditor reading two digests of ONE person as two people.
   */
  hashVersion: number
  modelVersion: string | null
  latencyMs: number | null
  estimatedCostMicros: number | null
  actualCostMicros: number | null
  policyDigest: string | null
  /**
   * The derivation trace, as the JSON string it is persisted as.
   *
   * Present for the same reason `fieldsVersion` is: canonical fields v3 covers it, so
   * a verifier that did not receive it could not re-walk a v3 row at all. Exporting it
   * costs nothing in confidentiality, because it is structurally unable to carry a
   * value; withholding it would cost the file its verifiability.
   */
  derivation: string | null
}

/** Stable column order, shared by the CSV header and every CSV row. */
export const AI_AUDIT_EXPORT_COLUMNS = [
  'id',
  'tenantId',
  'seq',
  'checksum',
  'prevChecksum',
  'op',
  'outcome',
  'reason',
  'principalHash',
  'sourceHash',
  'provider',
  'model',
  'tokens',
  'fragments',
  'embeddingsCount',
  'dimension',
  'matchCount',
  'idempotentReplay',
  'occurredAt',
  // Appended, never interleaved: a consumer's column offsets stay valid across the
  // v2 bump, so an existing CSV pipeline keeps parsing rather than silently
  // shifting every field one to the right.
  'fieldsVersion',
  'hashVersion',
  'modelVersion',
  'latencyMs',
  'estimatedCostMicros',
  'actualCostMicros',
  'policyDigest',
  // Appended for the v3 bump, on the same rule the v2 columns follow: a consumer's
  // column offsets stay valid, so an existing CSV pipeline keeps parsing.
  'derivation',
] as const satisfies ReadonlyArray<keyof AiAuditExportRecord>

/** Project a persisted entry onto the flat export record. Pure, so it unit-tests without a db. */
export function auditEntryToRecord(entry: AiAuditEntry): AiAuditExportRecord {
  return {
    id: entry.id,
    tenantId: entry.tenantId,
    seq: entry.seq,
    checksum: entry.checksum,
    prevChecksum: entry.prevChecksum,
    op: entry.op,
    outcome: entry.outcome,
    reason: entry.reason,
    principalHash: entry.principalHash,
    sourceHash: entry.sourceHash,
    provider: entry.provider,
    model: entry.model,
    tokens: entry.tokens,
    fragments: entry.fragments,
    embeddingsCount: entry.embeddingsCount,
    dimension: entry.dimension,
    matchCount: entry.matchCount,
    idempotentReplay: entry.idempotentReplay,
    occurredAt: entry.occurredAt,
    fieldsVersion: entry.fieldsVersion,
    hashVersion: entry.hashVersion,
    modelVersion: entry.modelVersion,
    latencyMs: entry.latencyMs,
    estimatedCostMicros: entry.estimatedCostMicros,
    actualCostMicros: entry.actualCostMicros,
    policyDigest: entry.policyDigest,
    derivation: entry.derivation,
  }
}

/** One NDJSON line: a single JSON object, streamable and re-walkable line by line. */
export function toNdjsonLine(record: AiAuditExportRecord): string {
  return JSON.stringify(record)
}

/**
 * RFC 4180 quoting PLUS CSV formula-injection neutralization, reused verbatim from
 * core's audit export (`audit_export.ts`). A spreadsheet executes any cell that begins
 * with `=`, `+`, `-`, `@`, or a leading tab/CR, so a value planted in an audited field
 * (reason, provider, model) could run a formula on the analyst's machine when they open
 * the forensic export. Prefix an apostrophe so the cell is literal text, then RFC-4180 quote.
 */
function escapeCsv(value: string | null): string {
  if (value == null) return ''
  const cell = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  if (/[",\r\n]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`
  }
  return cell
}

/** Coerce a record value to the string an escaper/emitter sees (numbers/booleans stringified). */
function stringifyCell(value: string | number | boolean | null): string | null {
  if (value === null) return null
  if (typeof value === 'string') return value
  return String(value)
}

export function csvHeader(): string {
  return AI_AUDIT_EXPORT_COLUMNS.join(',')
}

export function toCsvRow(record: AiAuditExportRecord): string {
  return AI_AUDIT_EXPORT_COLUMNS.map((col) => escapeCsv(stringifyCell(record[col]))).join(',')
}
