import { auditEntryToRecord, toNdjsonLine } from './ai_audit_export.js'
import { MAX_AI_AUDIT_RECEIPT_LENGTH } from '../config/constants.js'
import type { AiAuditEntry } from './ai_audit_writer.js'
import type { AiAuditReplicationBatch } from './audit_seam.js'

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
  /**
   * Highest committed `seq` in the chain, or NULL when the tenant has no chain rows at all.
   *
   * IT WAS `number`, DEFAULTED TO 0, AND THAT DEFAULT IS HALF THE DEFECT. Both readers drove
   * their join FROM the chain table, so a tenant whose rows are gone produced no row at all and
   * never reached this type; the other half of the conflation was that a tenant with rows but
   * none replicated and a tenant with no rows read the same here. `null` is "this box holds no
   * row of this tenant's chain", which after a replication run is the state the whole mechanism
   * exists to notice, and 0 no longer stands for it.
   */
  readonly headSeq: number | null
  /** Highest `seq` confirmed off-site, or 0 when nothing has replicated. */
  readonly replicatedSeq: number
}

/**
 * The three things a tenant's off-site copy can be, as VALUES.
 *
 * A closed array rather than a union written inline, because the doctor and the gauge both count
 * tenants per kind through a `Record` over it: a fourth state then does not compile until it has a
 * line and a counter, which is the half a widened string union leaves to a `default:` arm.
 */
export const REPLICATION_STANDING_KINDS = ['current', 'behind', 'above_head'] as const

export type ReplicationStandingKind = (typeof REPLICATION_STANDING_KINDS)[number]

/**
 * Where one tenant's off-site copy stands, as a closed union of OBJECTS.
 *
 * ## What the number could not say, and why that mattered more than it sounds
 *
 * `replicationLag` returned `Math.max(0, headSeq - replicatedSeq)` and argued the clamp in its own
 * docblock: a mark ahead of the head "is a strange state but not NEGATIVE lag". The reasoning is
 * right about arithmetic and wrong about what the number is for. Rows confirmed off-site and then
 * GONE from this box is exactly the state a tamper detector's strongest corroborating signal
 * should be shouting about, and the clamp turned it into the same zero that means "everything is
 * safely elsewhere". An operator whose verify says `broken` reads the doctor, sees "fully
 * replicated off-site", and believes the doctor.
 *
 * ## Why a union of objects rather than a widened string
 *
 * This repository enables no `strict-boolean-expressions`, so a widened truthy union keeps
 * compiling everywhere a number was used and becomes silently always-true, which is rule 11 of the
 * bundle's own foundation. Objects make the arithmetic that hid the state, `lag > worst` and
 * `Math.max(0, ...)`, fail to typecheck, so every call site has to decide what `above_head` means
 * for it instead of inheriting a clamp.
 */
export type ReplicationStanding =
  | { readonly kind: 'current' }
  | { readonly kind: 'behind'; readonly rows: number }
  | { readonly kind: 'above_head'; readonly excess: number }

/**
 * Judge one tenant's position.
 *
 * A null head with a replicated mark is the WIPED TENANT, and it is the case no per-row fold and no
 * chain-driven query can reach: every row the mark claims is off-site is missing here. It reports
 * `above_head` with the whole mark as the excess, because that is the number an operator needs
 * ("this many rows are only off-box"), and a null head with nothing replicated is `current`,
 * which is the honest reading of a tenant that has no rows and owes none.
 */
export function replicationStanding(position: ReplicationPosition): ReplicationStanding {
  const head = position.headSeq
  if (head === null) {
    return position.replicatedSeq > 0
      ? { kind: 'above_head', excess: position.replicatedSeq }
      : { kind: 'current' }
  }
  if (head > position.replicatedSeq) return { kind: 'behind', rows: head - position.replicatedSeq }
  if (head < position.replicatedSeq)
    return { kind: 'above_head', excess: position.replicatedSeq - head }
  return { kind: 'current' }
}

/**
 * How bad each standing is, as a total `Record` rather than a comparison written inline.
 *
 * `above_head` outranks `behind` deliberately: being behind means rows are not yet protected, which
 * is the ordinary state of any deployment between cron runs, while above-head means rows that WERE
 * protected are no longer here, which is either a tamper or a retention job nobody declared.
 */
const STANDING_SEVERITY: Record<ReplicationStandingKind, number> = {
  current: 0,
  behind: 1,
  above_head: 2,
}

/**
 * The fleet's worst standing, which is what the gauge and the doctor summarise.
 *
 * Per-tenant detail is deliberately NOT exported to a scrape: a scrape must never fan out per
 * tenant, and the alert an operator wants is "is anything wrong", which the worst answers exactly.
 * The per-tenant breakdown is a `tenant:doctor` question and the doctor answers it there.
 */
export function worstReplicationStanding(
  positions: readonly ReplicationPosition[]
): ReplicationStanding {
  let worst: ReplicationStanding = { kind: 'current' }
  for (const position of positions) {
    const standing = replicationStanding(position)
    if (STANDING_SEVERITY[standing.kind] > STANDING_SEVERITY[worst.kind]) worst = standing
    else if (
      STANDING_SEVERITY[standing.kind] === STANDING_SEVERITY[worst.kind] &&
      standing.kind !== 'current'
    ) {
      // Within one kind the bigger number wins, which is what the old `lag > worst` did for the
      // only kind it could express.
      const mine = standing.kind === 'behind' ? standing.rows : standing.excess
      const theirs =
        worst.kind === 'behind' ? worst.rows : worst.kind === 'above_head' ? worst.excess : 0
      if (mine > theirs) worst = standing
    }
  }
  return worst
}

/**
 * How many tenants sit in each standing, as a total `Record` over the closed vocabulary.
 *
 * This replaces `laggingTenantCount`, which answered one number for "anything unreplicated at
 * all" and therefore could not report the one state worth paging about separately from the one
 * every healthy deployment is in between cron runs.
 */
export function tenantsByStanding(
  positions: readonly ReplicationPosition[]
): Record<ReplicationStandingKind, number> {
  const counts: Record<ReplicationStandingKind, number> = { current: 0, behind: 0, above_head: 0 }
  for (const position of positions) counts[replicationStanding(position).kind] += 1
  return counts
}

/**
 * The rows a standing says are not protected, for the one consumer that must be a NUMBER: a
 * Prometheus gauge.
 *
 * It is deliberately not `replicationLag` under another name. `above_head` answers 0 here, because
 * no committed row of that tenant is unprotected, and the gauge carries a SEPARATE above-head
 * counter beside this one rather than folding the two into a single "how exposed am I" figure. One
 * number cannot carry two facts, which is what the clamp tried to make it do.
 */
export function unprotectedRows(standing: ReplicationStanding): number {
  return standing.kind === 'behind' ? standing.rows : 0
}
