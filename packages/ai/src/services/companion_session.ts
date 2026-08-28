import { createHash } from 'node:crypto'
import {
  AI_COMPANION_CHANNEL_PREFIX,
  AI_COMPANION_LEASE_KEY_PREFIX,
  AI_COMPANION_SESSION_KEY_PREFIX,
  AI_COMPANION_TOKEN_KEY_PREFIX,
  AI_COMPANION_TOMBSTONE_KEY_PREFIX,
  AI_RESILIENCE_DEPENDENCY_REDIS,
  AI_RESILIENCE_OP_COMPANION_READ,
  AI_RESILIENCE_OP_COMPANION_WRITE,
} from '../constants.js'
import {
  COMPANION_ENVELOPE_VERSION,
  parseCompanionSession,
  serializeCompanionSession,
  type CompanionPayload,
  type CompanionSessionRecord,
} from '../gateway/companion_envelope.js'
import AIException from '../exceptions/ai_exception.js'
import type { AiRedisCompanion } from './redis_seam.js'

/**
 * Where a companion session lives, which is Redis and nothing else.
 *
 * No table, and the reason is not laziness: a session is a short-lived token and one
 * payload, so a table would buy durability nobody wants and owe a sweep of expired
 * rows that Redis already does by itself. Everything here dies on its own TTL, and
 * the longest any of it can live is the retention bound this package publishes.
 *
 * Four key families, every one of them tenant-segmented:
 *
 * - `ai:cmp:s:<tenant>:<sessionId>` — the versioned session record.
 * - `ai:cmp:t:<tenant>:<sessionId>:<tokenMac>` — the single-use pairing token.
 * - `ai:cmp:l:<tenant>:<userMac>` — a principal's live-stream leases (see the limiter).
 * - `ai:cmp:tomb:<tenant>[:<userMac>]` — the erasure high-water mark.
 *
 * The session is keyed by its id alone, with the owner INSIDE the record, and that
 * is forced rather than chosen: the phone knows a tenant, a session id and a token,
 * and can never know the owner MAC, so a key shaped `<userMac>:<sessionId>` would be
 * one the writer cannot construct. The cost is that a user-scoped erasure reads
 * records to match them instead of deleting a pattern, which is one SCAN and one
 * MGET over a family that is small and short-lived by construction.
 */

/** The narrow Redis surface a session store needs. Injected, never value-imported. */
export interface CompanionStoreDeps {
  readonly redis: () => Promise<AiRedisCompanion>
  /** The host's resilience policy runner, so an outage is a typed refusal rather than a raw throw. */
  readonly runResilient?: (<T>(options: CompanionResilienceRun<T>) => Promise<T>) | undefined
  readonly now?: (() => number) | undefined
}

/** What a resilient run needs. Structurally the kernel's, so no core import is needed. */
export interface CompanionResilienceRun<T> {
  readonly dependency: string
  readonly operation: string
  readonly tenantId: string
  readonly run: () => Promise<T>
}

/** The key builders, exported so the purge and the specs address the same strings. */
export function companionSessionKey(tenantId: string, sessionId: string): string {
  return `${AI_COMPANION_SESSION_KEY_PREFIX}:${tenantId}:${sessionId}`
}

export function companionTokenKey(tenantId: string, sessionId: string, tokenMac: string): string {
  return `${AI_COMPANION_TOKEN_KEY_PREFIX}:${tenantId}:${sessionId}:${tokenMac}`
}

export function companionLeaseKey(tenantId: string, userMac: string): string {
  return `${AI_COMPANION_LEASE_KEY_PREFIX}:${tenantId}:${userMac}`
}

export function companionChannel(tenantId: string, sessionId: string): string {
  return `${AI_COMPANION_CHANNEL_PREFIX}:${tenantId}:${sessionId}`
}

/**
 * The erasure high-water mark. Per tenant, or per user within a tenant.
 *
 * It exists because SCAN has no snapshot isolation: a handoff already in flight when
 * an erasure runs would re-populate a session the purge had just deleted, and it
 * would then live for its full TTL with nobody able to see it had been erased. So a
 * write compares its session's `openedAt` against this mark and drops silently if it
 * predates one, which is what `ConversationMemoryService.append` already does for
 * the same reason.
 */
export function companionTombstoneKey(tenantId: string, userMac?: string): string {
  return userMac === undefined
    ? `${AI_COMPANION_TOMBSTONE_KEY_PREFIX}:${tenantId}`
    : `${AI_COMPANION_TOMBSTONE_KEY_PREFIX}:${tenantId}:${userMac}`
}

/** Why a write did not land. Each one is a different answer to the client. */
export type CompanionWriteOutcome = 'written' | 'no_session' | 'unreadable' | 'tombstoned'

export default class AiCompanionSessionStore {
  readonly #deps: CompanionStoreDeps

  constructor(deps: CompanionStoreDeps) {
    this.#deps = deps
  }

  /**
   * Open a session: write the record and mint its token, in that order.
   *
   * The record first, because a token addressing a session that does not exist yet
   * is a credential a fast phone can spend on nothing. Both are fail-closed: a
   * desktop told its session is live when the write did not land would show a QR
   * that can never work.
   */
  async open(options: {
    readonly tenantId: string
    readonly sessionId: string
    readonly tokenMac: string
    readonly owner: string
    readonly principalHash: string | null
    readonly sessionTtlMs: number
    readonly tokenTtlMs: number
  }): Promise<CompanionSessionRecord> {
    const now = this.#now()
    const record: Omit<CompanionSessionRecord, 'v'> = {
      owner: options.owner,
      principalHash: options.principalHash,
      openedAt: now,
      expiresAt: now + options.sessionTtlMs,
      rev: 0,
      payload: null,
    }
    await this.#run(options.tenantId, AI_RESILIENCE_OP_COMPANION_WRITE, async () => {
      const redis = await this.#deps.redis()
      await redis.set(
        companionSessionKey(options.tenantId, options.sessionId),
        serializeCompanionSession(record),
        'PX',
        options.sessionTtlMs
      )
      await redis.set(
        companionTokenKey(options.tenantId, options.sessionId, options.tokenMac),
        '1',
        'PX',
        options.tokenTtlMs,
        'NX'
      )
    })
    return { ...record, v: COMPANION_ENVELOPE_VERSION }
  }

  /**
   * Read a session. `undefined` means there is none; `null` means this build cannot
   * read the one that is there.
   *
   * Three states rather than two, because they are three different answers: a
   * session that never existed or has expired is a 400 the client cannot retry out
   * of, while a record written by another build mid-rollout is a 503 that resolves
   * itself as the rollout finishes. Collapsing them would tell somebody their
   * document is gone when it is merely on the other pod.
   */
  async read(options: {
    readonly tenantId: string
    readonly sessionId: string
  }): Promise<CompanionSessionRecord | null | undefined> {
    const raw = await this.#run(options.tenantId, AI_RESILIENCE_OP_COMPANION_READ, async () => {
      const redis = await this.#deps.redis()
      return redis.get(companionSessionKey(options.tenantId, options.sessionId))
    })
    if (raw === null) return undefined
    return parseCompanionSession(raw)
  }

  /**
   * Spend a pairing token. Exactly one caller can ever observe `true`.
   *
   * One atomic DEL, and its removed count is the fence. Redis executes it
   * single-threaded, so of two racing phones exactly one is told it removed the key
   * — which is a compare-and-swap, not a comparison somebody has to remember to
   * make. It runs BEFORE the payload write, so a replay lifted from a log can never
   * overwrite a scan that already landed: the worst it can do is burn a token whose
   * write then fails, which costs a re-pair rather than a wrong document.
   */
  async claimToken(options: {
    readonly tenantId: string
    readonly sessionId: string
    readonly tokenMac: string
  }): Promise<boolean> {
    const removed = await this.#run(
      options.tenantId,
      AI_RESILIENCE_OP_COMPANION_WRITE,
      async () => {
        const redis = await this.#deps.redis()
        return redis.del(companionTokenKey(options.tenantId, options.sessionId, options.tokenMac))
      }
    )
    return removed === 1
  }

  /**
   * Attach the phone's payload to a session and announce it.
   *
   * Read, check, write, publish. The read is what makes the write refuse a session
   * that has been erased underneath it, and the publish is last because a channel
   * message is a latency optimisation: a desktop that never receives it still gets
   * the payload from its own reconcile read.
   *
   * The TTL is the session's REMAINING life, computed from its absolute `expiresAt`.
   * A duration would extend the session every time a phone posted, which is how a
   * five-minute promise quietly becomes an hour.
   */
  async attachPayload(options: {
    readonly tenantId: string
    readonly sessionId: string
    readonly payload: CompanionPayload
  }): Promise<CompanionWriteOutcome> {
    const record = await this.read(options)
    if (record === undefined) return 'no_session'
    if (record === null) return 'unreadable'

    const erased = await this.#erasedAfter(options.tenantId, record)
    if (erased) return 'tombstoned'

    const remainingMs = record.expiresAt - this.#now()
    if (remainingMs <= 0) return 'no_session'

    const next: Omit<CompanionSessionRecord, 'v'> = {
      owner: record.owner,
      principalHash: record.principalHash,
      openedAt: record.openedAt,
      expiresAt: record.expiresAt,
      rev: record.rev + 1,
      payload: options.payload,
    }
    await this.#run(options.tenantId, AI_RESILIENCE_OP_COMPANION_WRITE, async () => {
      const redis = await this.#deps.redis()
      await redis.set(
        companionSessionKey(options.tenantId, options.sessionId),
        serializeCompanionSession(next),
        'PX',
        remainingMs
      )
    })
    return 'written'
  }

  /** Erase one session outright. Used by the tenant and user purges. */
  async forget(options: {
    readonly tenantId: string
    readonly sessionId: string
  }): Promise<number> {
    return this.#run(options.tenantId, AI_RESILIENCE_OP_COMPANION_WRITE, async () => {
      const redis = await this.#deps.redis()
      return redis.del(companionSessionKey(options.tenantId, options.sessionId))
    })
  }

  /**
   * Whether this session predates an erasure. Fail-CLOSED: a tombstone read that
   * fails drops the write, because re-populating erased data is the one outcome a
   * right-to-erasure cannot tolerate being wrong about.
   */
  async #erasedAfter(tenantId: string, record: CompanionSessionRecord): Promise<boolean> {
    const marks = await this.#run(tenantId, AI_RESILIENCE_OP_COMPANION_READ, async () => {
      const redis = await this.#deps.redis()
      return Promise.all([
        redis.get(companionTombstoneKey(tenantId)),
        redis.get(companionTombstoneKey(tenantId, record.owner)),
      ])
    })
    for (const mark of marks) {
      if (mark === null) continue
      const at = Number.parseInt(mark, 10)
      if (Number.isSafeInteger(at) && record.openedAt <= at) return true
    }
    return false
  }

  /**
   * Every store operation goes through here, and every failure comes out as one
   * typed refusal.
   *
   * The mapping is not decoration. The injected runner is the kernel's
   * `ResilienceService.run` in production, which throws its own
   * `DependencyUnavailableException` on a fail-closed policy, and the local
   * passthrough default rethrows the raw driver error instead. Two different
   * exception types for one condition, neither of which the AI gate chain knows how
   * to render, so a Redis blip would reach a client as a 500 through one path and as
   * a kernel 503 through the other. Catching here and rethrowing `companion_unavailable`
   * is what makes the answer the same either way, and it is the belt-and-braces shape
   * the idempotency store already uses rather than trusting a seam's docblock.
   *
   * An `AIException` is passed through untouched, so a refusal a caller raised inside
   * a run keeps its own code.
   */
  async #run<T>(tenantId: string, operation: string, run: () => Promise<T>): Promise<T> {
    const runner = this.#deps.runResilient
    try {
      if (!runner) return await run()
      return await runner({ dependency: AI_RESILIENCE_DEPENDENCY_REDIS, operation, tenantId, run })
    } catch (error) {
      if (error instanceof AIException) throw error
      throw new AIException(
        'companion_unavailable',
        'The companion session store is not answering. Nothing was written; try again.',
        { cause: error }
      )
    }
  }

  #now(): number {
    return this.#deps.now?.() ?? Date.now()
  }
}

/** One-way hash of a session id, for the audit trail's neutral source column. */
export function companionSourceHash(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex')
}
