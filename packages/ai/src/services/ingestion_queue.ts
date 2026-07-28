import { emitAiGuardEvent } from '../isthmus/ai_guard_audit.js'
import AIException from '../exceptions/ai_exception.js'
import { AI_INGESTION_JOB_NAME } from '../constants.js'
import { mapIngestionJobState, type AiIngestionJobPayload } from './ingestion_offload.js'
import type { IngestionJobState } from './ingestion_offload.js'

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
}

/** What `GET /ai/embed/jobs/:id` answers with. Never carries a raw failure message. */
export interface IngestionJobStatus {
  readonly id: string
  readonly state: IngestionJobState
  /** Attempts BullMQ has already made, so a client can see a job being retried. */
  readonly attempts: number
  /** The ingest result, present only once the job completed. */
  readonly result: IngestionJobResult | null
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
    try {
      await this.deps.queue.dispatch(
        payload.tenantId,
        AI_INGESTION_JOB_NAME,
        payload as unknown as Record<string, unknown>,
        { jobId }
      )
    } catch (error) {
      emitAiGuardEvent('guard.ai_ingestion_queue_unavailable', {
        tenantId: payload.tenantId,
        metadata: { reason: 'dispatch_failed' },
      })
      throw new AIException(
        'ingestion_queue_unavailable',
        'Refusing the ingest: it could not be queued, and running it inline would break the contract the async endpoint promised.',
        { cause: error }
      )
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
