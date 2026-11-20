import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import AIException from '../runtime/ai_exception.js'
import {
  AI_BATCH_JOB_NAME,
  AI_INGESTION_JOB_NAME,
  AI_QUEUE_PAYLOAD_MAX_BYTES,
} from '../config/constants.js'
import { mapIngestionJobState, type AiIngestionJobPayload } from './ingestion_offload.js'
import type { IngestionJobState } from './ingestion_offload.js'
import type { AiBatchJobPayload, BatchItemReport, BatchProgress } from './batch_offload.js'

/**
 * The queue seam for the async ingestion offload: one dispatch site and one
 * status read, both scoped to a single tenant's own queue.
 *
 * Cross-tenant reads are closed STRUCTURALLY rather than by a filter. A job id
 * is only ever looked up inside `queueName(tenantId)`, which is the requesting
 * tenant's queue, so a caller presenting another tenant's job id gets a plain
 * not-found: there is no query that could reach the other queue, and therefore
 * no predicate to forget.
 *
 * The rail is injected rather than imported. Core's `TenantQueueService` lives
 * behind the eager `/services` barrel (which pulls in `@adonisjs/redis`), and a
 * value import of it here would make this module unloadable in a bare unit
 * runner. The narrow shape below is what this package actually uses.
 */

/** The slice of core's `TenantQueueService` the offload needs. */
export interface TenantQueueRail {
  dispatch(
    tenantId: string,
    jobName: string,
    payload: Record<string, unknown>,
    opts?: { jobId?: string }
  ): Promise<void>
  withTempQueue<T>(tenantId: string, fn: (queue: QueueHandle) => Promise<T>): Promise<T>
}

/** The slice of a BullMQ `Queue` the status read needs. */
export interface QueueHandle {
  getJob(jobId: string): Promise<QueuedJobHandle | undefined | null>
}

/** The slice of a BullMQ `Job` the status read needs. */
export interface QueuedJobHandle {
  getState(): Promise<string>
  readonly timestamp?: number | undefined
  readonly attemptsMade?: number | undefined
  readonly returnvalue?: unknown
  /** Whatever the running job last published. Narrowed before it is reported, like the return value. */
  readonly progress?: unknown
}

/** What `GET /ai/embed/jobs/:id` answers with. Never carries a raw failure message. */
export interface IngestionJobStatus {
  readonly id: string
  readonly state: IngestionJobState
  /** Attempts BullMQ has already made, so a client can see a job being retried. */
  readonly attempts: number
  /** The ingest result, present only once the job completed. */
  readonly result: IngestionJobResult | null
  /**
   * A running batch's counts, or null. The one thing a client can watch while a
   * long batch runs, and deliberately counts-only: it is read from what the job
   * published to Redis, so it carries no URL, no source name and no message.
   */
  readonly progress: BatchProgress | null
  /**
   * The per-item report of a FINISHED batch, or null. Null for a single ingest
   * and null while a batch is still running, which are both "there is no report
   * yet" rather than "the report is empty".
   */
  readonly batch: BatchSummary | null
}

/** The finished batch's per-item accounting, as the status route reports it. */
export interface BatchSummary {
  readonly total: number
  readonly completed: number
  readonly failed: number
  readonly skipped: number
  readonly items: readonly BatchItemReport[]
}

/** The completed job's reportable outcome, mirroring the inline 200 body. */
export interface IngestionJobResult {
  readonly count: number
  readonly inserted: number
  readonly model: string
  readonly dimension: number
}

export interface AiIngestionQueueDeps {
  readonly queue: TenantQueueRail
}

/**
 * The queue, or a refusal naming its absence.
 *
 * A batch has no inline branch to fall back to, so "nobody wired the queue" has
 * to become an answer rather than a `!`. It lives HERE, in the module that owns
 * the guard, rather than at the call site: the seam reporting its own absence
 * keeps one guard with one emit site, and it means the metadata can say `not_wired`
 * where a Redis outage says `dispatch_failed`. Those two look identical to a client
 * (503, retry) and could not be less alike to whoever is paged — one is a deploy
 * to fix and the other is an incident.
 */
export function requireIngestionQueue(
  queue: AiIngestionQueue | undefined,
  tenantId: string
): AiIngestionQueue {
  if (queue) return queue
  emitAiGuardEvent('guard.ai_ingestion_queue_unavailable', {
    tenantId,
    metadata: { reason: 'not_wired' },
  })
  throw new AIException(
    'ingestion_queue_unavailable',
    'Refusing the batch: config.ai.embedding.ingestion is on but no ingestion queue is wired, and running a batch inline would break the contract the async endpoint promised.'
  )
}

export default class AiIngestionQueue {
  constructor(private readonly deps: AiIngestionQueueDeps) {}

  /**
   * Enqueue a submitted ingest on the tenant's queue, FAIL-CLOSED.
   *
   * A queue outage refuses the request with a retryable 503 and never falls back
   * to running inline. Running inline after the endpoint's contract says the work
   * is async would re-introduce the exact request-path deadline the offload
   * exists to remove, on the day the infrastructure is least healthy, and the
   * client that asked for a job id would instead get a request that hangs for as
   * long as an arbitrary document takes to fetch and embed.
   */
  async submit(payload: AiIngestionJobPayload, jobId: string): Promise<void> {
    await this.#dispatchBounded(
      payload.tenantId,
      AI_INGESTION_JOB_NAME,
      payload,
      jobId,
      'Refusing the ingest: it could not be queued, and running it inline would break the contract the async endpoint promised.'
    )
  }

  /**
   * Enqueue a submitted BATCH, under its own job name and with the same
   * fail-closed posture as {@link submit}.
   *
   * A second name rather than a second shape under the ingest's: a host worker
   * dispatches on the name, and one name carrying two payloads would force the
   * parser to sniff which one it had. Sniffing is what the closed key set exists
   * to prevent.
   */
  async submitBatch(payload: AiBatchJobPayload, jobId: string): Promise<void> {
    await this.#dispatchBounded(
      payload.tenantId,
      AI_BATCH_JOB_NAME,
      payload,
      jobId,
      'Refusing the batch: it could not be queued, and running it inline would break the contract the async endpoint promised.'
    )
  }

  /**
   * THE one place in this package that writes to the queue rail.
   *
   * Q7 of `08-cost-quota.md`. Both submits route through here and the bound is on the ACT of
   * writing to a shared Redis rather than on a payload shape, which is the altitude the invariant
   * argues for: the ceiling used to be attached to the BATCH, so the single-ingest submit beside it
   * dispatched whatever it was handed with no size check at all, and `sourceUrl` has no length
   * bound. A field-level bound closes only the field somebody thought of; the next unbounded field
   * arrives with the next payload version.
   *
   * **AN OVER-LARGE PAYLOAD IS A 400 AND NOT THE 503 THE DISPATCH CATCH PRODUCES**, and the two
   * were one answer before: it is the caller's error, not an outage, and a 503 invites a retry that
   * cannot succeed. The refusal names the ceiling so the caller knows what to send instead.
   *
   * Refusing here still releases the holds, which is worth recording because it is not obvious:
   * both callers already wrap this call in a try or catch that gives them back, so the throw
   * unwinds through the same path a dispatch failure does.
   *
   * **Honest weak mechanism, in Q7's own words**: `scripts/check-ai-queue-dispatch-choke.mjs` is
   * file-bound, so it stops the dispatch escaping this module and does not stop a third method
   * inside this module being written around this one. It does stop what actually happened.
   */
  async #dispatchBounded(
    tenantId: string,
    jobName: string,
    payload: AiIngestionJobPayload | AiBatchJobPayload,
    jobId: string,
    outageMessage: string
  ): Promise<void> {
    const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8')
    if (bytes > AI_QUEUE_PAYLOAD_MAX_BYTES) {
      emitAiGuardEvent('guard.ai_ingestion_queue_unavailable', {
        tenantId,
        metadata: { reason: 'payload_too_large' },
      })
      throw new AIException(
        'invalid_request',
        `Refusing the job: its serialized payload is ${bytes} bytes and the queue ceiling is ` +
          `${AI_QUEUE_PAYLOAD_MAX_BYTES}. Send fewer documents, less metadata per document, or a ` +
          `shorter source url.`
      )
    }
    try {
      await this.deps.queue.dispatch(
        tenantId,
        jobName,
        payload as unknown as Record<string, unknown>,
        { jobId }
      )
    } catch (error) {
      emitAiGuardEvent('guard.ai_ingestion_queue_unavailable', {
        tenantId,
        metadata: { reason: 'dispatch_failed' },
      })
      throw new AIException('ingestion_queue_unavailable', outageMessage, { cause: error })
    }
  }

  /**
   * Read one job's status from the tenant's own queue.
   *
   * Best-effort by contract, and `null` covers three cases a client cannot tell
   * apart and should not be able to: never submitted, submitted by another
   * tenant, or evicted by the queue's `removeOnComplete` retention. Collapsing
   * them is deliberate — distinguishing "not yours" from "not here" is an
   * existence oracle over another tenant's job ids.
   */
  async status(tenantId: string, jobId: string): Promise<IngestionJobStatus | null> {
    const job = await this.deps.queue.withTempQueue(tenantId, (queue) => queue.getJob(jobId))
    if (!job) return null

    let state: string | undefined
    try {
      state = await job.getState()
    } catch {
      state = undefined
    }

    return {
      id: jobId,
      state: mapIngestionJobState(state),
      attempts: Number.isFinite(job.attemptsMade) ? Number(job.attemptsMade) : 0,
      result: readResult(job.returnvalue),
      progress: readProgress(job.progress),
      batch: readBatch(job.returnvalue),
    }
  }
}

/**
 * Narrow a job's return value to the reportable result.
 *
 * The returned `ids` are deliberately dropped: they are row identifiers whose
 * only use to a caller is a follow-up read that retrieval already serves by
 * `source`, and echoing them turns the status endpoint into a row-id enumerator
 * for anyone who ends up holding a job id.
 */
function readResult(value: unknown): IngestionJobResult | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  if (typeof v.count !== 'number' || typeof v.inserted !== 'number') return null
  return {
    count: v.count,
    inserted: v.inserted,
    model: typeof v.model === 'string' ? v.model : '',
    dimension: typeof v.dimension === 'number' ? v.dimension : 0,
  }
}

/**
 * Narrow a running job's published progress.
 *
 * Read defensively for the same reason the return value is: a progress value is
 * whatever some build wrote into Redis, and a client is about to be handed it.
 * Only the four counts survive, so a future job that publishes something richer
 * cannot leak it through this route by accident. All-or-nothing rather than
 * field-by-field defaults: a partial progress object reads as authoritative
 * counts that are simply wrong, which is worse than no progress at all.
 */
function readProgress(value: unknown): BatchProgress | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  const counts = [v.total, v.completed, v.failed, v.skipped]
  if (!counts.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) return null
  return {
    total: v.total as number,
    completed: v.completed as number,
    failed: v.failed as number,
    skipped: v.skipped as number,
  }
}

/**
 * Narrow a finished BATCH's per-item report.
 *
 * `items` is what a client needs to know which of its fifty documents to
 * resubmit, and it is rebuilt field by field rather than passed through, so the
 * only things that reach the client are an index, one of three outcomes and a
 * code. In particular no `sourceUrl` is echoed: the submitter already has the
 * list it sent, and anyone else holding the job id would be reading a URL
 * inventory off a status endpoint.
 *
 * Returns null for anything that is not a batch report, which is how a single
 * ingest's return value reads here.
 */
function readBatch(value: unknown): BatchSummary | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  if (!Array.isArray(v.items) || typeof v.total !== 'number') return null

  const items: BatchItemReport[] = []
  for (const entry of v.items) {
    if (typeof entry !== 'object' || entry === null) continue
    const item = entry as Record<string, unknown>
    const outcome = item.outcome
    if (outcome !== 'completed' && outcome !== 'failed' && outcome !== 'skipped') continue
    items.push({
      index: typeof item.index === 'number' ? item.index : -1,
      outcome,
      reason: typeof item.reason === 'string' ? item.reason : null,
      inserted: typeof item.inserted === 'number' ? item.inserted : 0,
    })
  }

  return {
    total: v.total,
    completed: countOf(v.completed),
    failed: countOf(v.failed),
    skipped: countOf(v.skipped),
    items,
  }
}

/**
 * The one narrowing a reported count goes through: a whole number, not negative, or a substituted 0.
 *
 * `Number.isInteger` AND NOT `Number.isFinite`, which is the repair and is D9-I8's prerequisite
 * rather than part of it. The predicate admitted `1.5` and returned it unchanged, so a count a
 * client was handed could be fractional, and the retraction worth recording is that the first
 * design's row claimed the predicate already required integrality: it did not, and no spec asserting
 * integrality over this function could have discriminated anything, so the spec would have been red
 * before the fix, after the fix and under the mutant alike. **The predicate has to be true before a
 * type is allowed to mean it**, which is why the tightening lands on its own with its own case ahead
 * of the branding that will certify it.
 *
 * The tightening is safe rather than merely desirable, measured: the only writers in this repository
 * are `summarizeBatch`'s `items.length` and the three item tallies it counts, all of them integers by
 * construction. What the change reaches is a value from a hand-edited Redis key or a different build,
 * which is exactly the threat model the narrowing around it was written against.
 *
 * `Number.isInteger` already implies finite and already refuses `NaN`, so the old `isFinite` clause
 * is subsumed rather than dropped.
 */
function countOf(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}
