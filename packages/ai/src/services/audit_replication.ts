import { auditEntryToRecord, toNdjsonLine } from '../utils/ai_audit_export.js'
import { MAX_AI_AUDIT_RECEIPT_LENGTH } from '../config/constants.js'
import type { AiAuditEntry } from './ai_audit_writer.js'
import type { AiAuditReplicationBatch } from '../gateway/audit_seam.js'

/**
 * Off-site audit replication, as pure logic.
 *
 * ## What this buys, stated before what it costs
 *
 * The audit chain is hash-linked and the database triggers refuse
 * UPDATE/DELETE/TRUNCATE for every role. What they cannot refuse is a SUPERUSER
 * dropping the triggers, or the table, or the box. Up to now the honest answer to
 * "what happens then" was "the operator's external anchor, if they wired one", which
 * is detection at best and nothing at worst.
 *
 * Replication changes what can be STATED, not what can be prevented. After a run, the
 * checkpoint says: every row of this tenant up to seq N exists off this box under
 * receipt R, and its chain head was checksum C. That is the sentence an auditor asks
 * for, and it is one a loose file export cannot produce.
 *
 * ## Byte-identical, and why that is load-bearing rather than tidy
 *
 * The bytes handed to the sink are exactly what `tenant:ai:audit:export --format=ndjson`
 * writes over the same range, trailing newline included, produced by calling the SAME
 * two functions the export command calls. So the off-site copy re-walks under the
 * existing `tenant:ai:audit:verify` discipline: recompute each row's checksum, link
 * through the exported `prevChecksum`, needing nothing live.
 *
 * If replication invented its own serialization, the off-site copy would be a second
 * format that has to be trusted on its own terms, and "verify the off-site copy the
 * same way" would silently stop being true the first time either side changed. That is
 * also why the batch size is coupled to the export's by a pinned constant rather than
 * chosen here.
 *
 * ## What is deliberately not decided here
 *
 * Nothing in this module talks to a database, a clock, or a sink. It turns entries into
 * a batch, judges a receipt, and does lag arithmetic. The ordering that actually
 * matters (call the sink, THEN advance the checkpoint, never the reverse) lives in the
 * command, where the failure branches are visible.
 */

/** The batch, plus the rows it was built from, so a caller can report a count. */
export interface BuiltReplicationBatch {
  readonly batch: AiAuditReplicationBatch
  readonly rowCount: number
}

/**
 * Assemble one contiguous batch from chain-ordered entries of a SINGLE tenant.
 *
 * Returns null for an empty range, which is the ordinary "nothing new since the last
 * run" case and not a failure. Throws only for input that means the caller's query was
 * wrong (mixed tenants, or rows out of chain order): both would produce a batch whose
 * `fromSeq`/`toSeq` describe a range the `ndjson` does not actually contain, and a
 * checkpoint advanced on that basis would claim rows are off-site that never were.
 */
export function buildReplicationBatch(
  tenantId: string,
  entries: readonly AiAuditEntry[]
): BuiltReplicationBatch | null {
  if (entries.length === 0) return null

  let previousSeq = -1
  let ndjson = ''
  for (const entry of entries) {
    if (entry.tenantId !== tenantId) {
      throw new Error(
        `Refusing to build a replication batch: it mixes tenants (expected ${tenantId}, saw ${entry.tenantId}).`
      )
    }
    if (entry.seq <= previousSeq) {
      throw new Error(
        `Refusing to build a replication batch: rows are not in chain order (seq ${entry.seq} followed ${previousSeq}).`
      )
    }
    previousSeq = entry.seq
    // The export command's exact two calls, in its exact order, with its exact
    // terminator. Anything else here and "byte-identical" becomes a claim rather than
    // a property.
    ndjson += `${toNdjsonLine(auditEntryToRecord(entry))}\n`
  }

  const first = entries[0]!
  const last = entries[entries.length - 1]!
  return {
    batch: {
      tenantId,
      fromSeq: first.seq,
      toSeq: last.seq,
      headChecksum: last.checksum,
      ndjson,
    },
    rowCount: entries.length,
  }
}

export type ReceiptVerdict =
  | { readonly ok: true; readonly receipt: string }
  | { readonly ok: false; readonly reason: string }

/**
 * Judge what the sink returned.
 *
 * A receipt is host-shaped and is NEVER parsed: an S3 version id, a ledger digest and
 * a URL have nothing in common, and a library that guessed at their structure would
 * reject working destinations for no reason. So the only questions asked are the ones
 * that decide whether the value can be stored and later shown to an auditor: is there
 * one, is it a string, and is it bounded.
 *
 * The bound is not fussiness. This value is persisted, and an unbounded string from an
 * external system is how a checkpoint table becomes somewhere to put a megabyte.
 *
 * A malformed receipt is a FAILURE, never a silent advance under a blank receipt. A
 * checkpoint whose receipt is empty makes exactly the claim the feature exists to
 * support ("these rows are off-box") with none of the evidence.
 */
export function validateReceipt(value: unknown): ReceiptVerdict {
  const receipt = (value as { receipt?: unknown } | null | undefined)?.receipt
  if (typeof receipt !== 'string') {
    return { ok: false, reason: 'the sink returned no receipt string' }
  }
  const trimmed = receipt.trim()
  if (trimmed.length === 0) {
    return { ok: false, reason: 'the sink returned an empty receipt' }
  }
  if (trimmed.length > MAX_AI_AUDIT_RECEIPT_LENGTH) {
    return {
      ok: false,
      reason: `the receipt is longer than ${MAX_AI_AUDIT_RECEIPT_LENGTH} characters`,
    }
  }
  return { ok: true, receipt: trimmed }
}

/** One tenant's replication position, as the gauge and the doctor check read it. */
export interface ReplicationPosition {
  readonly tenantId: string
  /** Highest committed `seq` in the chain, or 0 when the tenant has no rows. */
  readonly headSeq: number
  /** Highest `seq` confirmed off-site, or 0 when nothing has replicated. */
  readonly replicatedSeq: number
}

/**
 * Rows committed but not yet confirmed off-site. Never negative: a replicated mark
 * ahead of the head means rows were replicated and then removed from this box, which
 * is a strange state but not NEGATIVE lag, and reporting it as such would make a gauge
 * that is supposed to say "how exposed am I" say something meaningless.
 */
export function replicationLag(position: ReplicationPosition): number {
  return Math.max(0, position.headSeq - position.replicatedSeq)
}

/**
 * The fleet's worst lag, which is what the gauge exports.
 *
 * Per-tenant lag is deliberately NOT exported: a scrape must never fan out per tenant,
 * and the alert an operator actually wants is "is anything falling behind", which the
 * maximum answers exactly. The per-tenant breakdown is a `tenant:doctor` question, and
 * the doctor check answers it there.
 */
export function worstReplicationLag(positions: readonly ReplicationPosition[]): number {
  let worst = 0
  for (const position of positions) {
    const lag = replicationLag(position)
    if (lag > worst) worst = lag
  }
  return worst
}

/** How many tenants have anything unreplicated at all, the gauge's companion signal. */
export function laggingTenantCount(positions: readonly ReplicationPosition[]): number {
  return positions.filter((position) => replicationLag(position) > 0).length
}
