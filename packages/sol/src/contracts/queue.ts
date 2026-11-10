/**
 * CTR-02's queue contract: what sol promises about per-tenant job dispatch, and it imports NOTHING.
 *
 * The third file in `src/contracts/`, after the tracer and the breaker, and the one whose library
 * reached furthest into the package. `bullmq` was named by one module, but its `Queue` type crossed
 * the boundary in three places: `getOrCreate` returned one, `dispatch` took its `JobsOptions`, and
 * `withTempQueue` HANDED one to its caller, which the doctor's queue check then drove directly.
 *
 * `withTempQueue` IS THE INTERESTING ONE AND IT IS GONE, replaced by {@link TenantQueue.inspect}.
 * Its shape was "here is the library's handle, do what you like with it, I will close it after", and
 * a seam like that cannot be put behind a contract at all: whatever the caller does with the handle
 * is part of the surface. So the honest move was to measure what the one caller actually did with it
 * and name that. The doctor's check asked for job counts and, when any job was active, the first
 * fifty active jobs, from which it read exactly three fields per job: `id`, `timestamp` and
 * `processedOn`. That is {@link TenantQueueInspection}, and the library's handle no longer leaves the
 * adapter. The result is narrower than what it replaces, which is the point: a caller can no longer
 * reach a bullmq method nobody designed for, and the one method it did reach is named here.
 *
 * WHAT CHANGED SHAPE BECAUSE THE IMPORT IS LAZY. Creating a queue needs the library in hand, so
 * every member that creates became `async`: `dispatch` already was, and `warm` (which replaces
 * `getOrCreate`, used by the install job purely to pre-open a handle and whose return value both
 * call sites discarded) is now one too. `queueNameFor` and `openHandleCount` stay synchronous,
 * because the first is a config read and a prefix and the second counts a map, and neither needs the
 * library to answer.
 *
 * WHY THE JOB OPTIONS ARE SOL'S OWN AND DELIBERATELY SMALL. `JobsOptions` is a wide bullmq type and
 * exactly one call site in this package passes any of it, the scheduler, which passes `jobId` and
 * `delay`. {@link TenantJobOptions} carries those two plus `attempts` and `priority`, which are the
 * two a host would reach for next and which the adapter already knows how to set. Anything else a
 * host wants is a widening of this interface with a reason, which is the trade CTR-02 is for: the
 * alternative is republishing a third party's option bag and inheriting every field it ever adds.
 */

/** Default fan-out width when collecting stats for an explicit tenant list. */
export const DEFAULT_STATS_CONCURRENCY = 10

/** How many active jobs {@link TenantQueue.inspect} returns unless asked for a different number. */
export const DEFAULT_ACTIVE_JOB_LIMIT = 50

/**
 * A snapshot of job counts for one tenant's queue.
 *
 * The five states are the ones the engine underneath reports and the ones the Prometheus renderer
 * and the doctor already read. It moved here from the queue service unchanged, so the metrics
 * snapshot and the scrape are untouched by this contract: what changed is that the fields come from
 * a type this package declares.
 */
export interface TenantQueueStats {
  tenantId: string
  queueName: string
  waiting: number
  active: number
  completed: number
  failed: number
  delayed: number
}

/**
 * The three things sol promises about one job in flight, and no more.
 *
 * Measured rather than chosen: the only consumer of the old handle read `id`, `timestamp` and
 * `processedOn` and nothing else. `processedOn` is `null` until a worker picks the job up, which is
 * the distinction stall detection turns on, so it is nullable here rather than optional: "not picked
 * up yet" is a state and not a missing field.
 */
export interface TenantJobSnapshot {
  /** The engine's own job id. Absent when the engine did not assign one. */
  id: string | undefined
  /** When the job was enqueued, in epoch milliseconds. */
  timestamp: number
  /** When a worker picked it up, or `null` while it is still waiting. */
  processedOn: number | null
}

/**
 * What one inspection of a tenant's queue answers.
 *
 * The counts always. The active jobs only when something is active, which is the shape the doctor's
 * check already had and the reason it is one call rather than two: asking for the jobs costs a round
 * trip that is pure waste on the overwhelming majority of tenants, whose queues are idle.
 */
export interface TenantQueueInspection {
  stats: TenantQueueStats
  activeJobs: readonly TenantJobSnapshot[]
}

/** What a caller may say about a job it dispatches. Sol's own, and small on purpose. */
export interface TenantJobOptions {
  /** A caller-chosen id, which is how the scheduler makes a tick idempotent. */
  jobId?: string
  /** Milliseconds to hold the job before a worker may take it. */
  delay?: number
  /** Retry budget for this job, overriding the configured default. */
  attempts?: number
  /** Relative priority, where a lower number is taken first. */
  priority?: number
}

/**
 * Sol's per-tenant job queue.
 *
 * ITS FAIL POSTURE IS THE ONLY ONE IN SECTION 4 THAT IS FAIL-CLOSED, and the contract is written so
 * that posture has somewhere to live. Without the peer every member that needs the engine REFUSES
 * with a message naming the install, rather than resolving and dropping the work, because a job that
 * was never enqueued and reported as enqueued is the failure this whole contract exists to prevent.
 * `closeAll` is the single exception and it is not a hole: with no engine nothing was ever opened, so
 * there is nothing to close, and refusing there would turn a missing optional peer into a process
 * that cannot shut down cleanly.
 */
export interface TenantQueue {
  /** Enqueue a job for one tenant. Refuses rather than dropping it when the engine is absent. */
  dispatch<T extends Record<string, unknown>>(
    tenantId: string,
    jobName: string,
    payload: T,
    opts?: TenantJobOptions
  ): Promise<void>

  /**
   * Open this tenant's dispatch handle ahead of its first job.
   *
   * It replaces `getOrCreate`, whose return value both call sites discarded: the install job calls
   * it so the first real dispatch does not pay the connection, which is the whole of what it was for.
   */
  warm(tenantId: string): Promise<void>

  /** The queue name for a tenant. A config read and a prefix, so it needs no engine. */
  queueNameFor(tenantId: string): string

  /** Job counts for one tenant, through a short-lived handle. */
  getStats(tenantId: string): Promise<TenantQueueStats>

  /**
   * Job counts for an explicit set of tenants, in bounded-concurrency batches.
   *
   * Prefer this over {@link TenantQueue.getAllStats} when the tenant list is in hand, because it reflects ALL
   * tenants rather than the ones this process happened to dispatch to. Peak open connections never
   * exceed `concurrency` regardless of list size.
   */
  statsForTenants(tenantIds: string[], concurrency?: number): Promise<TenantQueueStats[]>

  /**
   * Job counts for the queues this process currently holds open.
   *
   * Cheap, because it opens nothing, and per-process, so it covers only tenants this instance has
   * dispatched to. {@link TenantQueue.statsForTenants} is the full view.
   */
  getAllStats(): Promise<TenantQueueStats[]>

  /**
   * Counts plus the active jobs, through one short-lived handle.
   *
   * This is what `withTempQueue` became. The jobs are fetched only when the counts say something is
   * active, and at most `activeLimit` of them.
   */
  inspect(tenantId: string, options?: { activeLimit?: number }): Promise<TenantQueueInspection>

  /** How many persistent dispatch handles this process holds open. Bounded by the configured cap. */
  readonly openHandleCount: number

  /**
   * Close every persistent handle this process holds, without destroying any queue.
   *
   * Non-destructive by design, unlike {@link TenantQueue.destroy}: a queued job must survive a graceful restart,
   * so this drops the in-process connection and never the durable queue.
   */
  closeAll(): Promise<void>

  /** Destroy a tenant's queue and its durable keys. The uninstall job calls this. */
  destroy(tenantId: string): Promise<void>
}
