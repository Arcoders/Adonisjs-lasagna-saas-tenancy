import type { JobsOptions, Queue, QueueOptions } from 'bullmq'
import { getConfig } from '../config.js'
import ConnectionLru from '../isolation/unpublished/connection_lru.js'
import {
  DEFAULT_ACTIVE_JOB_LIMIT,
  DEFAULT_STATS_CONCURRENCY,
  type TenantJobOptions,
  type TenantJobSnapshot,
  type TenantQueue,
  type TenantQueueInspection,
  type TenantQueueStats,
} from '../contracts/queue.js'

/**
 * CTR-02's queue adapter, and the only file in this package that names `bullmq`.
 *
 * The import at the top is `import type` for the same reason the breaker's is: a value import would
 * be a runtime edge in this module's body, so a host without the peer would fail to LOAD this file
 * and the `.catch(() => null)` below would never run. `import type` is erased, so what reaches the
 * build is the dynamic import alone.
 *
 * THE ENGINE IS `Queue`, A NAMED EXPORT, which is worth stating because the other two adapters take
 * a default. `import('bullmq').then((m) => m.Queue)` is the whole difference, and getting it wrong
 * gives `undefined` rather than an error, so the loader checks what it got before memoising it: a
 * memoised `undefined` would make every dispatch refuse on a host where the package is installed and
 * fine.
 *
 * FAIL-CLOSED, which is section 4's posture for this contract and the only fail-closed row in it.
 * Without the peer every member that needs the engine refuses with a message naming the install.
 * That is argued rather than conventional: a tracer that loses a span harms no data and a cache that
 * loses a layer serves a stale read, but a job that was never enqueued and reported as enqueued is
 * work the system believes it has done. `closeAll` is the one member that resolves anyway, because
 * with no engine nothing was ever opened and refusing there would turn a missing optional peer into
 * a process that cannot shut down cleanly.
 */

/** What a refusal says, so a host reads the fix rather than a module resolution error. */
const MISSING_PEER =
  '@adonisjs-lasagna/sol: the tenant job queue needs the optional peer `bullmq`, which is not ' +
  'installed. Run `npm i bullmq` to enable per-tenant job dispatch, or stop calling the queue. ' +
  'This refuses rather than resolving because a job reported as enqueued and never enqueued is ' +
  'work the system believes it has done.'

/** The seams a spec injects. The library loader is how a case reaches the fail-closed posture. */
export interface QueueSeams {
  /** Current epoch milliseconds, for the handle LRU's grace window. */
  now?: () => number
  /** Resolves bullmq's `Queue` constructor, or null when the peer is not installed. */
  loadLibrary?: () => Promise<typeof Queue | null>
  /** Builds one engine handle. A case substitutes an in-memory stand-in here. */
  createQueue?: (name: string, options: QueueOptions) => Queue
  /** The logger, or null when the app has not booted. */
  getLogger?: () => Promise<{
    debug: (...args: any[]) => void
    info: (...args: any[]) => void
    warn: (...args: any[]) => void
  } | null>
}

// Lazy logger so importing this adapter never triggers `@adonisjs/core`'s top-level
// `await app.booted(...)` outside an Ignitor, which throws. Same pattern the breaker's adapter and
// `ConnectionLru` use, and it is what keeps this module importable from a unit test.
const lazyLogger = () =>
  import('@adonisjs/core/services/logger').then((m) => m.default).catch(() => null)

/**
 * The lazy import, memoised so a process resolves the engine once.
 *
 * The memo holds the PROMISE, so two tenants whose first dispatch races share one import. A rejected
 * import resolves to null through the `.catch` and that null is memoised too, because retrying a
 * missing package per dispatch would turn an absent peer into a module resolution on the hot path.
 * What is NOT memoised is a resolution that produced no `Queue`: that is a broken install rather
 * than an absent one, and pinning it would refuse every dispatch for the life of the process.
 */
let libraryPromise: Promise<typeof Queue | null> | null = null

function loadBullmq(): Promise<typeof Queue | null> {
  libraryPromise ??= import('bullmq').then((m) => m.Queue ?? null).catch(() => null)
  return libraryPromise
}

/** Forget the memoised import. For a case that needs the resolution to happen again. */
export function resetQueueLibraryMemoForTesting(): void {
  libraryPromise = null
}

class BullmqQueue implements TenantQueue {
  readonly #queues = new Map<string, Queue>()
  readonly #now: () => number
  readonly #loadLibrary: () => Promise<typeof Queue | null>
  readonly #createQueue: ((name: string, options: QueueOptions) => Queue) | undefined
  readonly #getLogger: QueueSeams['getLogger']

  // Bounds the persistent dispatch-path handle map. Each handle owns an ioredis connection, so
  // without this an app or worker that dispatches to many distinct tenants over its lifetime would
  // accumulate one open connection per tenant for ever; the read-only inspection paths already dodge
  // that by using short-lived handles. In-use-aware, mirroring the connection LRU: an idle handle is
  // closed when over cap, and a handle touched within the grace window is never evicted, so an
  // in-flight dispatch is never severed.
  readonly #lru: ConnectionLru

  constructor(seams: QueueSeams = {}) {
    this.#now = seams.now ?? (() => Date.now())
    this.#loadLibrary = seams.loadLibrary ?? loadBullmq
    this.#createQueue = seams.createQueue
    this.#getLogger = seams.getLogger ?? lazyLogger

    this.#lru = new ConnectionLru({
      label: 'TenantQueue',
      // A queue handle owns an IOREDIS connection and no database connection, so this pool is
      // bounded by `queue.maxOpenQueues` alone and takes no part in the PostgreSQL process budget.
      // Finding 8 of the round of 2026-11-06: until the option existed, every handle here was
      // counted against the server's `max_connections` and, once the ceiling began driving
      // eviction, a PostgreSQL condition closed Redis handles while discarding the grace window,
      // which is exactly what the in-use-aware promise above says never happens to a live dispatch.
      resource: 'redis',
      cap: () => getConfig().queue.maxOpenQueues,
      graceMs: () => getConfig().queue.queueIdleGraceMs,
      release: async (tenantId) => {
        // Delete synchronously, before the await, so a concurrent dispatch for the same tenant
        // re-creates a fresh handle instead of being handed the one that is closing. The close
        // drains in the background.
        const queue = this.#queues.get(tenantId)
        if (!queue) return
        this.#queues.delete(tenantId)
        await queue.close()
      },
      now: () => this.#now(),
    })
  }

  /** The engine, or a refusal. Every member that needs a handle goes through here. */
  async #engine(): Promise<typeof Queue> {
    const Library = await this.#loadLibrary()
    if (Library === null) throw new Error(MISSING_PEER)
    return Library
  }

  #connection() {
    const { redis: conn } = getConfig().queue
    return {
      host: conn.host,
      port: conn.port,
      username: conn.username ?? undefined,
      password: conn.password ?? undefined,
      db: conn.db ?? 0,
    }
  }

  async #build(name: string, options: QueueOptions): Promise<Queue> {
    if (this.#createQueue) return this.#createQueue(name, options)
    const Library = await this.#engine()
    return new Library(name, options)
  }

  queueNameFor(tenantId: string): string {
    return `${getConfig().queue.tenantQueuePrefix}${tenantId}`
  }

  get openHandleCount(): number {
    return this.#queues.size
  }

  /** The persistent dispatch handle for a tenant, created on first use. */
  async #handleFor(tenantId: string): Promise<Queue> {
    const existing = this.#queues.get(tenantId)
    if (existing) {
      this.#lru.touch(tenantId)
      return existing
    }

    const { attempts } = getConfig().queue
    const queue = await this.#build(this.queueNameFor(tenantId), {
      connection: this.#connection(),
      defaultJobOptions: {
        attempts,
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    })

    // The build above awaits the library, which is a yield, so a second dispatch for the same tenant
    // may have installed a handle while this one was loading. Keep the first and close this one, or
    // the loser's ioredis connection is leaked with nothing holding a reference to close it. The
    // breaker's adapter carries the same guard for the same reason and its mutant is M5 there.
    const raced = this.#queues.get(tenantId)
    if (raced) {
      await queue.close().catch(() => {})
      this.#lru.touch(tenantId)
      return raced
    }

    void this.#getLogger?.().then((l) =>
      l?.debug({ tenantId, queueName: this.queueNameFor(tenantId) }, 'Tenant queue created')
    )
    this.#queues.set(tenantId, queue)
    this.#lru.touch(tenantId)
    // Reclaim an idle handle if this push put us over the cap. Fire-and-forget and in-use-aware: it
    // never closes a handle dispatched to within the grace window.
    this.#lru.evictIfNeeded()
    return queue
  }

  /**
   * Run `fn` against a SHORT-LIVED handle and close it afterwards.
   *
   * Every read-only inspection goes through here: a persistent handle per inspected tenant leaks one
   * ioredis connection per call on the doctor, admin and metrics paths, which are polled, and
   * eventually exhausts Redis `maxclients`. It is PRIVATE now, where the carried service published
   * it, because what it handed a caller was the engine's own object.
   */
  async #withTempQueue<T>(tenantId: string, fn: (queue: Queue) => Promise<T>): Promise<T> {
    const queue = await this.#build(this.queueNameFor(tenantId), {
      connection: this.#connection(),
    })
    try {
      return await fn(queue)
    } finally {
      await queue.close().catch(() => {})
    }
  }

  async #countsFor(tenantId: string, queue: Queue): Promise<TenantQueueStats> {
    const counts = await queue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed')
    return {
      tenantId,
      queueName: this.queueNameFor(tenantId),
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      completed: counts.completed ?? 0,
      failed: counts.failed ?? 0,
      delayed: counts.delayed ?? 0,
    }
  }

  async dispatch<T extends Record<string, unknown>>(
    tenantId: string,
    jobName: string,
    payload: T,
    opts?: TenantJobOptions
  ): Promise<void> {
    const queue = await this.#handleFor(tenantId)
    // The translation is explicit and total over `TenantJobOptions`, so a field added to the
    // contract fails to compile here until it is mapped, rather than being silently dropped on the
    // way to the engine. Spreading the caller's object instead would pass through anything, which is
    // how a third party's option bag re-enters a surface that just removed it.
    const engineOptions: JobsOptions = {}
    if (opts?.jobId !== undefined) engineOptions.jobId = opts.jobId
    if (opts?.delay !== undefined) engineOptions.delay = opts.delay
    if (opts?.attempts !== undefined) engineOptions.attempts = opts.attempts
    if (opts?.priority !== undefined) engineOptions.priority = opts.priority
    await queue.add(jobName, payload, engineOptions)
  }

  async warm(tenantId: string): Promise<void> {
    await this.#handleFor(tenantId)
  }

  async getStats(tenantId: string): Promise<TenantQueueStats> {
    return this.#withTempQueue(tenantId, (queue) => this.#countsFor(tenantId, queue))
  }

  async statsForTenants(
    tenantIds: string[],
    concurrency: number = DEFAULT_STATS_CONCURRENCY
  ): Promise<TenantQueueStats[]> {
    const width = Math.max(1, concurrency)
    const results: TenantQueueStats[] = new Array(tenantIds.length)
    for (let i = 0; i < tenantIds.length; i += width) {
      const batch = tenantIds.slice(i, i + width)
      const stats = await Promise.all(batch.map((id) => this.getStats(id)))
      for (let j = 0; j < batch.length; j++) results[i + j] = stats[j]!
    }
    return results
  }

  async getAllStats(): Promise<TenantQueueStats[]> {
    const results: TenantQueueStats[] = []
    for (const [tenantId, queue] of this.#queues) {
      results.push(await this.#countsFor(tenantId, queue))
    }
    return results
  }

  async inspect(
    tenantId: string,
    options?: { activeLimit?: number }
  ): Promise<TenantQueueInspection> {
    const limit = options?.activeLimit ?? DEFAULT_ACTIVE_JOB_LIMIT
    return this.#withTempQueue(tenantId, async (queue) => {
      const stats = await this.#countsFor(tenantId, queue)
      // The second round trip is paid only when something is active, which is the shape the doctor's
      // check already had: the overwhelming majority of tenants have idle queues, and asking each of
      // them for a job list is pure waste on a path that is polled.
      const jobs = stats.active > 0 ? await queue.getActive(0, Math.max(0, limit - 1)) : []
      const activeJobs: TenantJobSnapshot[] = jobs.map((job) => ({
        id: job.id,
        timestamp: job.timestamp,
        processedOn: job.processedOn ?? null,
      }))
      return { stats, activeJobs }
    })
  }

  async closeAll(): Promise<void> {
    // No refusal here, and the contract says why: with no engine nothing was ever opened, so there
    // is nothing to close and a throw would make a missing optional peer into a dirty shutdown.
    const open = [...this.#queues.entries()]
    this.#queues.clear()
    for (const [tenantId] of open) this.#lru.delete(tenantId)
    // Concurrent, and per-handle errors are swallowed: one handle failing to close must not strand
    // the others' sockets open, which is exactly the shutdown hang this exists to prevent.
    await Promise.all(open.map(([, queue]) => queue.close().catch(() => {})))
  }

  async destroy(tenantId: string): Promise<void> {
    // Destroy UNCONDITIONALLY, never depending on whether this process's map happens to hold the
    // handle. The worker running an uninstall may have restarted since install created it, so a
    // map-only destroy would silently orphan the tenant's durable keys, and a queued job could later
    // run against a dropped schema.
    const queue = this.#queues.get(tenantId) ?? (await this.#handleFor(tenantId))
    const logger = await this.#getLogger?.()
    try {
      await queue.obliterate({ force: true })
      logger?.info({ tenantId }, 'Tenant queue destroyed')
    } catch (error) {
      logger?.warn({ tenantId, error: (error as Error).message }, 'Failed to destroy tenant queue')
    } finally {
      // Close in the finally: if the obliterate throws, the handle and its ioredis connection must
      // still be released, because the map delete below drops the only reference to it.
      await queue.close().catch(() => {})
      this.#queues.delete(tenantId)
      // Keep the LRU bookkeeping in step so the slot is freed and a later re-create is not shadowed
      // by a stale entry.
      this.#lru.delete(tenantId)
    }
  }
}

/**
 * Build a queue. The published binding calls this once with no seams; a case calls it per test.
 *
 * It returns the interface and not the class, so the only way to reach the implementation from
 * outside this module is through CTR-02's contract, which keeps `BullmqQueue` unexported: ABI-08
 * would otherwise have a declaration in `src/adapters/`, a directory `24-layout.md` gives no owning
 * entry.
 */
export function createQueue(seams: QueueSeams = {}): TenantQueue {
  return new BullmqQueue(seams)
}
