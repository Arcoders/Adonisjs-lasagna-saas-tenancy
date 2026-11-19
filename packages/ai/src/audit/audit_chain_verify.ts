import {
  auditChecksum,
  rowFromDb,
  type AiAuditCheckpoint,
  type AiAuditRow,
} from './ai_audit_writer.js'
import {
  isAnchored,
  reconcile,
  type AnchorEvidence,
  type AnchorReconciliation,
  type AnchorSet,
  type ChainWalk,
} from './audit_anchor.js'
import type { ChainRow } from './audit_chain_read.js'

/**
 * The fold that walks the chain, in a module that HOLDS NO DATABASE CLIENT.
 *
 * ## Two invariants meet here and each closes half of one defect
 *
 * A2 is that the `intact` verdict can only be minted from persisted anchors: this fold cannot
 * produce one, because `AnchorReconciliation` carries a `unique symbol` written only in
 * `audit_anchor.ts`, whose own producer reads the two checkpoint tables. The anchor the review
 * demonstrated, synthesized from this fold's own `prevTenant`, `prevSeq` and `prevChecksum`, is not
 * assignable to that type, and the cast that would rescue it is banned by a scan.
 *
 * A3 is that the unbounded read cannot be written here: this module imports no `AuditDb`, takes a
 * page SOURCE rather than a connection, and therefore **writing a SELECT in it is not a lint
 * failure, it is a compile error, because there is nothing to call `rawQuery` on**. That is the
 * difference between bounding one query and removing the address at which an unbounded one can be
 * written: the previous repair would have added a LIMIT to the one SELECT somebody had noticed, and
 * `exportStream` beside it was already a correct keyset pager, so the package knew how and did it in
 * one of the two places.
 *
 * ## Why `{ ok: true, checked }` stops compiling
 *
 * Producing `intact` requires a reconciliation, whose only producer takes an `AnchorSet`, whose only
 * producer reads the checkpoint tables, and this module can construct neither and holds no client to
 * read them from. **It is not a mechanism against a deployment that has never archived or
 * replicated**: there the honest answer is `unanchored`, which is what the type forces the code to
 * say instead of `ok: true`.
 */

/**
 * Where a chain first fails.
 *
 * The first three are the interior walk's and shipped. `missing_head` is A2's, and it is the one no
 * per-row fold can produce: an anchor's row is not there. `anchor_mismatch` is its sibling and was
 * added when the reconciliation stopped trusting the seed, because once the anchor's own row is
 * read its stored checksum can DISAGREE with the mark, which is a rewrite at the anchor point
 * rather than a missing row, and an operator does something different about it.
 */
export interface AiAuditVerifyBreak {
  readonly tenantId: string
  readonly seq: number
  readonly reason: 'gap' | 'prev_link' | 'checksum' | 'missing_head' | 'anchor_mismatch'
}

/**
 * The three verdicts, as VALUES.
 *
 * The command reports through a `Record` over this array, so a fourth verdict does not compile until
 * it has an exit code and an operator line. A `switch` would have absorbed one in a `default:` arm,
 * and `model_router.ts` is the in-tree example of the same choice.
 */
export const AI_AUDIT_VERDICTS = ['intact', 'unanchored', 'broken'] as const

export type AiAuditVerdict = (typeof AI_AUDIT_VERDICTS)[number]

/**
 * What a verify answers. A three-member union and never a boolean.
 *
 * `ok: boolean` is what made the defect expressible, and an additive `anchor?: ...` field would have
 * left `{ ok: true, checked }` constructible, which is the exact line the defect lives on.
 */
export type AiAuditVerifyResult =
  | {
      readonly verdict: 'intact'
      readonly checked: number
      readonly reconciliation: AnchorReconciliation
      readonly walked: WalkedHeads
    }
  | { readonly verdict: 'unanchored'; readonly checked: number; readonly walked: WalkedHeads }
  | { readonly verdict: 'broken'; readonly checked: number; readonly break: AiAuditVerifyBreak }

/**
 * The verified head of each tenant the walk actually reached, carried by the two CLEAN arms only.
 *
 * It is what lets a clean verify write its own anchor, which is the third anchor source and the
 * user's decision of 2026-11-18. The `broken` arm deliberately does not carry it: anchoring a chain
 * that just failed to reconcile would record the tampered state as the point to measure the next
 * verify against, which is the two-step erasure the checkpoint's monotonicity exists to refuse one
 * layer down.
 */
export type WalkedHeads = ReadonlyMap<string, { readonly seq: number; readonly checksum: string }>

/** Optional per-tenant seeds, so an incremental verify folds from a checkpoint. */
export interface ChainVerifyOptions {
  readonly seedFor?: (tenantId: string) => AiAuditCheckpoint | undefined
}

/**
 * Walk the pages and reconcile the result against the anchors.
 *
 * The walk itself is the one that shipped, line for line, and that is deliberate: it was never the
 * part that was wrong. What changed is what it is ALLOWED TO CONCLUDE. It records the highest
 * contiguous verified seq per tenant and hands that to `reconcile`, which iterates the ANCHORS.
 */
export async function verifyChain(
  pages: AsyncIterable<ChainRow[]>,
  anchors: AnchorSet,
  evidence: AnchorEvidence,
  opts?: ChainVerifyOptions
): Promise<AiAuditVerifyResult> {
  let prevTenant: string | undefined
  let prevSeq = 0
  let prevChecksum: string | null = null
  let seedSeq = 0
  let checked = 0
  const headByTenant = new Map<string, number>()
  const walked = new Map<string, { seq: number; checksum: string }>()

  for await (const page of pages) {
    for (const dbRow of page) {
      const tid = String(dbRow.tenant_id)
      const seq = Number(dbRow.seq)
      if (tid !== prevTenant) {
        prevTenant = tid
        // Reset the fold at each tenant boundary, seeding from a checkpoint when one exists: the
        // incremental walk verifies only seq > checkpoint.seq.
        const seed = opts?.seedFor?.(tid)
        prevSeq = seed ? seed.seq : 0
        prevChecksum = seed ? seed.checksum : null
        seedSeq = seed ? seed.seq : 0
        // THE SEED IS NOT RECORDED AS A VERIFIED HEAD, and the first version of this fold did
        // exactly that. It reads as the obvious optimisation, since the seed was written by a run
        // that walked the rows below it, and it is CIRCULAR: the seed and the anchor are the same
        // row of the same table, so an anchor at seq 100 over a chain truncated to 40 certified
        // itself and the verdict came back `intact`. A failing witness measured it. What proves the
        // chain reaches an anchor is a direct point read of the anchor's own row, which the caller
        // supplies as `AnchorEvidence`, and that is strictly stronger because it compares the
        // stored CHECKSUM rather than only a number.
      }
      // Skip rows already covered by this tenant's checkpoint. Rows are seq-ascending within a
      // tenant, so this only ever drops the leading pre-checkpoint rows; the single-tenant path
      // already filtered them in SQL, so this is a no-op there.
      if (seq <= seedSeq) continue
      if (seq !== prevSeq + 1) {
        return { verdict: 'broken', checked, break: { tenantId: tid, seq, reason: 'gap' } }
      }
      const storedPrev = (dbRow.prev_checksum ?? null) as string | null
      if (storedPrev !== prevChecksum) {
        return { verdict: 'broken', checked, break: { tenantId: tid, seq, reason: 'prev_link' } }
      }
      const recomputed = auditChecksum(rowFromDb(dbRow), seq, storedPrev)
      if (recomputed !== String(dbRow.checksum)) {
        return { verdict: 'broken', checked, break: { tenantId: tid, seq, reason: 'checksum' } }
      }
      prevSeq = seq
      prevChecksum = String(dbRow.checksum)
      headByTenant.set(tid, seq)
      walked.set(tid, { seq, checksum: String(dbRow.checksum) })
      checked++
    }
  }

  // AN EMPTY ANCHOR SET IS `unanchored` AND ZERO ROWS IS NEVER `intact`. Both fall out of the same
  // reading: with nothing persisted outside the walked store there is nothing to walk toward, so
  // the honest answer is that this deployment cannot tell, not that it is fine.
  if (!isAnchored(anchors)) return { verdict: 'unanchored', checked, walked }

  const walk: ChainWalk = { headByTenant }
  const reconciled = reconcile(anchors, walk, evidence)
  if (!reconciled.ok) {
    return {
      verdict: 'broken',
      checked,
      break: {
        tenantId: reconciled.mismatch.tenantId,
        seq: reconciled.mismatch.seq,
        reason: reconciled.mismatch.reason,
      },
    }
  }
  return { verdict: 'intact', checked, reconciliation: reconciled.reconciliation, walked }
}

/**
 * The row shape the fold reads back, re-exported so a caller re-walking an EXPORT rather than the
 * database can use the same fold.
 *
 * It is here rather than in the writer because of what the review measured about the first design:
 * branding the audit row would have made `rowFromDb` a second minter, and normalizing a row read
 * back from the database would truncate a stored value at verify time and MASK the very divergence
 * the invariant exists to catch. The brand moved off the row and onto the bound value, which is why
 * four signatures stay exactly as they are.
 */
export type { AiAuditRow }
