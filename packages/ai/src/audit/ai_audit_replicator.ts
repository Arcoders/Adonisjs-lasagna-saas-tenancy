import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import {
  AI_AUDIT_REPLICATION_TIMEOUT_MS,
  DEFAULT_AI_AUDIT_REPLICATION_BATCH_SIZE,
} from '../config/constants.js'
import { buildReplicationBatch, replicationStanding, validateReceipt } from './audit_replication.js'
import { planCheckpointAdvance } from './checkpoint_advance.js'
import type AiAuditReader from './ai_audit_reader.js'
import type { ReplicationPosition } from './audit_replication.js'
import type { AiAuditReplicationSink } from './audit_seam.js'

/**
 * The off-site replication engine: read the next unreplicated range, hand it to the
 * host's sink, and advance the mark ONLY on a confirmed receipt.
 *
 * ## The ordering is the entire feature
 *
 * Sink first, checkpoint second, always. A checkpoint written before the sink confirmed
 * would claim rows are off-box that may never have left, and that lie is permanent:
 * the next run resumes from the number this row holds, so the unsent rows are never
 * looked at again. A gap created this way is invisible precisely to the mechanism meant
 * to catch gaps.
 *
 * The inverse risk is real and deliberately accepted. A sink that wrote the batch but
 * whose receipt was lost (a socket dropped after the PUT landed) leaves the checkpoint
 * behind, and the next run sends that range again. A duplicate off-site batch is
 * harmless — same bytes, same range, and the copy verifies identically. A gap is not.
 * When only one of the two can be avoided, this replicates twice rather than never.
 *
 * ## Why a failure stops the tenant rather than skipping ahead
 *
 * On a failed batch the run abandons THAT TENANT immediately instead of trying the next
 * range. The checkpoint is a single high-water mark, not a set of confirmed ranges, so
 * a later range confirmed over a failed one would advance the mark straight past the
 * hole and record that the missing rows are off-site. The mark can only mean what it
 * says while every seq below it has actually landed.
 *
 * ## Never on the request path
 *
 * Nothing here is reachable from an HTTP request, and that is a design position rather
 * than an accident of where the code sits. Replicating on every audit write would turn
 * an object-store blip into a 503 on every AI call, which is availability damage for
 * zero integrity gain: the chain has already committed durably by then. There is no
 * synchronous mode and there will not be one.
 */

export interface AiAuditReplicatorDeps {
  readonly reader: AiAuditReader
  /**
   * The host's destination. Absent leaves every run a no-op that SAYS it is one: an
   * operator who scheduled the cron before wiring the sink should learn that from the
   * command rather than from an audit years later.
   */
  readonly sink: AiAuditReplicationSink | undefined
  /** Per-batch deadline. Defaults to {@link AI_AUDIT_REPLICATION_TIMEOUT_MS}. */
  readonly timeoutMs?: number
  /** Rows per batch. Defaults to the export-coupled {@link DEFAULT_AI_AUDIT_REPLICATION_BATCH_SIZE}. */
  readonly batchSize?: number
}

/** What one tenant's run did, whether or not it finished. */
export interface TenantReplicationResult {
  readonly tenantId: string
  readonly batches: number
  readonly rows: number
  /** Highest seq now confirmed off-site (the checkpoint's value after the run). */
  readonly replicatedSeq: number
  /** The receipt for the last confirmed batch, or null when nothing was confirmed. */
  readonly receipt: string | null
  /** Null on success. A human sentence naming what stopped the run, otherwise. */
  readonly failure: string | null
}

export default class AiAuditReplicator {
  constructor(private readonly deps: AiAuditReplicatorDeps) {}

  /** Whether a destination is wired at all, which is what the doctor and the report ask. */
  get configured(): boolean {
    return typeof this.deps.sink === 'function'
  }

  /** Every tenant's committed head against its replicated mark. */
  async positions(): Promise<ReplicationPosition[]> {
    return this.deps.reader.readReplicationPositions()
  }

  /**
   * Replicate one tenant's unconfirmed rows, oldest first, stopping at the first batch
   * that does not land.
   *
   * Resumes on `seq`, never on a timestamp: two rows can share an `occurred_at` to the
   * microsecond, so a time-based resume either re-sends or SKIPS one, and a skipped row
   * is the permanent gap this whole mechanism exists to prevent.
   */
  async replicateTenant(tenantId: string): Promise<TenantReplicationResult> {
    const sink = this.deps.sink
    if (!sink) {
      return {
        tenantId,
        batches: 0,
        rows: 0,
        replicatedSeq: 0,
        receipt: null,
        failure: 'no replication sink is configured (config.ai.audit.replication.sink)',
      }
    }

    const checkpoint = await this.deps.reader.readReplicationCheckpoint(tenantId)
    let replicatedSeq = checkpoint?.seq ?? 0
    let receipt = checkpoint?.receipt ?? null
    let batches = 0
    let rows = 0

    const stream = this.deps.reader.exportStream(
      { tenantId, fromSeq: replicatedSeq },
      this.deps.batchSize ?? DEFAULT_AI_AUDIT_REPLICATION_BATCH_SIZE
    )

    for await (const entries of stream) {
      let built
      try {
        built = buildReplicationBatch(tenantId, entries)
      } catch (error) {
        return this.#failed(
          tenantId,
          batches,
          rows,
          replicatedSeq,
          receipt,
          (error as Error).message
        )
      }
      if (!built) break

      let returned: unknown
      try {
        returned = await this.#callSink(sink, built.batch)
      } catch (error) {
        return this.#failed(
          tenantId,
          batches,
          rows,
          replicatedSeq,
          receipt,
          `the sink refused seq ${built.batch.fromSeq}-${built.batch.toSeq}: ${(error as Error)?.message ?? 'unknown'}`
        )
      }

      const verdict = validateReceipt(returned)
      if (!verdict.ok) {
        // A malformed receipt is a failure, not an advance under a blank one. Storing an
        // empty receipt would make exactly the claim this feature exists to support,
        // with none of the evidence behind it.
        return this.#failed(
          tenantId,
          batches,
          rows,
          replicatedSeq,
          receipt,
          `the sink accepted seq ${built.batch.fromSeq}-${built.batch.toSeq} but ${verdict.reason}`
        )
      }

      // Confirmed. Only now does the mark move, and only forward: the plan is what carries the
      // payload, so a batch whose `toSeq` is not above the stored mark cannot be written at all.
      // That is not hypothetical here even though the stream resumes from the mark: two
      // concurrent runs of this command both resume from the same number, and the second one to
      // finish would otherwise reset the mark to its own smaller `toSeq`.
      const plan = planCheckpointAdvance(
        { seq: replicatedSeq },
        { seq: built.batch.toSeq, checksum: built.batch.headChecksum }
      )
      if (plan.kind !== 'advance') {
        return this.#failed(
          tenantId,
          batches,
          rows,
          replicatedSeq,
          receipt,
          `the sink confirmed seq ${built.batch.fromSeq}-${built.batch.toSeq} under a usable ` +
            `receipt, and the replication mark already stands at seq ${plan.at}, so it was left ` +
            `alone: advancing would have moved it to ${plan.proposed}. The batch is off-site and ` +
            `nothing is lost; the next run resumes from the mark.`
        )
      }
      const wrote = await this.deps.reader.advanceReplicationCheckpoint(
        tenantId,
        plan.advance,
        verdict.receipt
      )
      if (wrote !== 'written') {
        // The batch IS off-site, so this is not a sink failure, and reporting it as success would
        // be the lie the retention mark's own defect was: the next run re-sends the same range,
        // which is harmless, and an operator reading `failure` learns the mark is behind the copy.
        return this.#failed(
          tenantId,
          batches,
          rows,
          replicatedSeq,
          receipt,
          `the sink confirmed seq ${built.batch.fromSeq}-${built.batch.toSeq} under receipt ` +
            `${verdict.receipt} but the replication mark was ${wrote} rather than written, so ` +
            `this run cannot claim those rows are recorded off-site. The batch landed; re-run to ` +
            `advance the mark.`
        )
      }
      replicatedSeq = built.batch.toSeq
      receipt = verdict.receipt
      batches++
      rows += built.rowCount
    }

    return { tenantId, batches, rows, replicatedSeq, receipt, failure: null }
  }

  /**
   * Bound one sink call.
   *
   * A sink is host code reaching an object store over a network, so its realistic bad
   * day is HANGING rather than throwing. An unbounded await there is a cron that
   * silently stops replicating while every gauge still reads healthy, which is the
   * worst of the available failure shapes: no rows land and nothing says so.
   *
   * The timer is cleared on both paths. A run that replicates a thousand batches would
   * otherwise hold a thousand live timers and keep the process alive past its own work.
   */
  async #callSink(
    sink: AiAuditReplicationSink,
    batch: Parameters<AiAuditReplicationSink>[0]
  ): Promise<unknown> {
    const timeoutMs = this.deps.timeoutMs ?? AI_AUDIT_REPLICATION_TIMEOUT_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        sink(batch),
        new Promise((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error(`the sink did not answer within ${timeoutMs}ms`)),
            timeoutMs
          )
        }),
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  /** Trip the guard and report the stop, in one place so no failure branch can forget one. */
  #failed(
    tenantId: string,
    batches: number,
    rows: number,
    replicatedSeq: number,
    receipt: string | null,
    failure: string
  ): TenantReplicationResult {
    emitAiGuardEvent('guard.ai_audit_replication_failed', {
      tenantId,
      // The reason is this package's own sentence, never the sink's raw error object:
      // a host destination's error can carry a bucket name, a URL or a credential
      // fragment, and a guard event is a place none of those may reach.
      metadata: { reason: 'batch_unconfirmed', replicatedSeq },
    })
    return { tenantId, batches, rows, replicatedSeq, receipt, failure }
  }
}

/** Re-exported so a caller reporting a run does not also have to import the pure module. */
export { replicationStanding }
