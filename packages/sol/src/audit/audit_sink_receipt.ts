import type { WormAnchor } from './worm_ledger_writer.js'

/**
 * WRM-06's answer: what an audit destination says happened to the row it was handed.
 *
 * WHAT THIS REPLACES, and the evidence is that two satellites rejected the published surface for the
 * same reason. `AuditLogDestination.write` returned `Promise<void> | void` under
 * `AUDIT_CONTRACT_VERSION` 1, so a sink that wrote nothing, a sink that was refused by its remote and
 * a sink that succeeded were one value, and the fan-out's only reading of the outcome was whether the
 * promise rejected. The AI package wrote `AiAuditReplicationSink` rather than use it and Conto copied
 * that; that is not two mistakes, it is one missing member on a return type, which is WRM-01's
 * altitude argument one surface over.
 *
 * THE REJECTION VOCABULARY IS A CLOSED ARRAY PUBLISHED BESIDE THE TYPE, per discipline rule 12, so a
 * host's own `Record<AuditSinkRejection, Handling>` is a compile error when a member arrives rather
 * than silently missing an arm. Four members and each is a different operational answer: the remote
 * could not be reached, the remote answered and refused, the credentials were refused, and the sink
 * returned something that is not a receipt at all. The fourth is not a value a sink can RETURN, and
 * that is deliberate: it is what this module's parser produces when a sink returns anything else, so
 * the fan-out has one vocabulary to report rather than a receipt union plus a separate "it was not a
 * receipt" path.
 *
 * `deferred` IS NOT A REJECTION AND THAT IS THE WHOLE REASON IT IS A MEMBER. A rate-limited remote
 * that says "come back in 30 seconds" has not refused the row, and reporting it as a rejection would
 * be two paths and one status again, which is the R6 shape this bundle counts 75 instances of. The
 * host's retry reads `retryAfterMs`; sol reports it and advances nothing.
 */
export const AUDIT_SINK_REJECTIONS = [
  'unreachable',
  'refused-by-remote',
  'unauthorized',
  'malformed-receipt',
] as const

/** Why a destination did not accept the row, over {@link AUDIT_SINK_REJECTIONS}. */
export type AuditSinkRejection = (typeof AUDIT_SINK_REJECTIONS)[number]

/**
 * What the remote calls the thing it stored, which is what an auditor reconciles against.
 *
 * IT IS STRUCTURAL AND THE INVARIANT SAYS SO. There is no brand and no private constructor, so
 * `return { kind: 'accepted', through: entry.anchor, remote: { id: 'noop' } }` compiles and sol
 * cannot tell it from the truth. What the receipt removes is the SILENT swallow; what catches a
 * lying sink is reconciliation against the remote, which this document does not specify. Saying that
 * here is the difference between an honest weak mechanism and a dishonest strong one.
 */
export interface RemoteAnchorRef {
  /** The remote's own id for the stored record. */
  readonly id: string
  /** When the remote says it stored it, ISO 8601, where the remote reports one. */
  readonly at?: string
}

/**
 * A destination's answer. `accepted` carries the chain position it covers, so a checkpoint cannot be
 * advanced by a caller holding only a rejection: the anchor is a field of the one member that means
 * the row is off the box.
 *
 * SOL ADVANCES NO ANCHOR TODAY AND THE FIELD IS STILL NOT DECORATION. Measured on 2026-12-02:
 * nothing in `packages/sol/src` holds a replication checkpoint, so `through`'s consumer is the host's
 * or a satellite's. What sol does with the member is refuse to read a non-`accepted` receipt as
 * success and report which one it got, which is the half that has a reader here. The alternative was
 * to leave the field out until sol had a checkpoint, and that would mean the surface breaks twice:
 * once for the receipt and once for the field a checkpoint needs.
 */
export type AuditSinkReceipt =
  | {
      readonly kind: 'accepted'
      readonly through: WormAnchor
      readonly remote: RemoteAnchorRef
    }
  | {
      readonly kind: 'rejected'
      readonly reason: AuditSinkRejection
    }
  | {
      readonly kind: 'deferred'
      readonly retryAfterMs: number
    }

/**
 * Read whatever a destination returned as a receipt, totally.
 *
 * WHY THIS EXISTS WHEN THE TYPE ALREADY SAYS `Promise<AuditSinkReceipt>`. Because a host may be plain
 * JavaScript. `assertRegistrable`'s checks are a name collision, a `typeof` and a contract version, so
 * a sink declaring version `2` and returning `undefined` registers, and the caller then reads
 * `receipt.kind` as `undefined`. A type is a control over hosts that type-check and nothing else, and
 * WRM-06's own field says this in those words, so the boundary gets a parser on the model
 * `14-metering.md`'s MTR-02 sets: an unreadable value becomes a NAMED answer rather than reaching a
 * `switch` that has no arm for it.
 *
 * IT VALIDATES EVERY WRITE AND NOT THE FIRST ONE, WHICH IS STRONGER THAN THE INVARIANT ASKS AND IS A
 * DECISION. WRM-06 says "the first write from each destination is therefore probed for a receipt
 * shape", which costs one `typeof` per destination rather than per row. The reason this does it every
 * time is the case a first-write probe cannot see: a sink that returns a well-formed receipt once and
 * garbage afterwards passes the probe and is then read as `undefined.kind` for the life of the
 * process, which is the exact silence the receipt exists to remove. The cost is a handful of property
 * reads on a path that already awaited a network write and is bounded by `executeExtension`'s
 * timeout, so the cheaper version buys nothing measurable and gives up the case that matters.
 *
 * AN `accepted` RECEIPT IS CHECKED DOWN TO ITS ANCHOR, because that is the member a checkpoint reads.
 * A receipt claiming `accepted` with no anchor, or an anchor missing its `seq`, is `malformed-receipt`
 * rather than an accepted row whose position nobody can use: folding it into success would reintroduce
 * the swallow one field in. What it does NOT check is whether the anchor is TRUE, which is the lying
 * sink above and is not something a parser can reach.
 */
export function parseAuditSinkReceipt(value: unknown): AuditSinkReceipt {
  const malformed: AuditSinkReceipt = { kind: 'rejected', reason: 'malformed-receipt' }
  if (value === null || typeof value !== 'object') return malformed
  const receipt = value as {
    kind?: unknown
    through?: unknown
    remote?: unknown
    reason?: unknown
    retryAfterMs?: unknown
  }

  if (receipt.kind === 'accepted') {
    const anchor = receipt.through as { chain?: unknown; seq?: unknown; checksum?: unknown } | null
    const remote = receipt.remote as { id?: unknown } | null
    if (anchor === null || typeof anchor !== 'object') return malformed
    if (typeof anchor.seq !== 'string' || typeof anchor.checksum !== 'string') return malformed
    if (anchor.chain === null || typeof anchor.chain !== 'object') return malformed
    if (remote === null || typeof remote !== 'object' || typeof remote.id !== 'string') {
      return malformed
    }
    return value as AuditSinkReceipt
  }

  if (receipt.kind === 'rejected') {
    return AUDIT_SINK_REJECTIONS.includes(receipt.reason as AuditSinkRejection)
      ? (value as AuditSinkReceipt)
      : malformed
  }

  if (receipt.kind === 'deferred') {
    return typeof receipt.retryAfterMs === 'number' && Number.isFinite(receipt.retryAfterMs)
      ? (value as AuditSinkReceipt)
      : malformed
  }

  return malformed
}
