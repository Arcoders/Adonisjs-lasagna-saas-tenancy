import { createHash } from 'node:crypto'
import { assertSafeIdentifier } from '@adonisjs-lasagna/sol/sdk'
import {
  AI_COMPANION_CHANNEL_PREFIX,
  AI_COMPANION_LEASE_KEY_PREFIX,
  AI_COMPANION_SESSION_KEY_PREFIX,
  AI_COMPANION_TOKEN_KEY_PREFIX,
  AI_COMPANION_TOMBSTONE_KEY_PREFIX,
  AI_RESILIENCE_DEPENDENCY_REDIS,
  AI_RESILIENCE_OP_COMPANION_READ,
  AI_RESILIENCE_OP_COMPANION_WRITE,
  MAX_AI_COMPANION_SESSION_TTL_MS,
} from '../config/constants.js'
import {
  COMPANION_ENVELOPE_VERSION,
  parseCompanionSession,
  serializeCompanionSession,
  type CompanionPayload,
  type CompanionSessionRecord,
} from './companion_envelope.js'
import type { CompanionLease } from './companion_lease.js'
import AIException from '../runtime/ai_exception.js'
import type { AiRedisCompanion } from '../runtime/redis_seam.js'
import { blocksWrite, erasureMarksOf } from '../compliance/erasure_boundary.js'
import {
  deletedCountOf,
  scanDelete,
  withDeletedCount,
  type RedisKeyFilter,
} from '../runtime/redis_keyspace.js'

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

/**
 * The session family of one tenant, as a `SCAN MATCH` glob.
 *
 * The tenant id is asserted rather than trusted, and that is the one line here that
 * matters: a glob is the only place in this module where an identifier stops being a
 * key segment and becomes a PATTERN. An id carrying `*` would widen the match past
 * its own tenant, which in a delete is a cross-tenant erasure, so the assertion sits
 * in the builder where nobody can route around it rather than at each call site where
 * somebody eventually forgets.
 */
export function companionSessionScanPattern(tenantId: string): string {
  assertSafeIdentifier(tenantId, 'tenant id')
  return `${AI_COMPANION_SESSION_KEY_PREFIX}:${tenantId}:*`
}

/**
 * Every key family a TENANT-scoped erasure sweeps, as globs.
 *
 * Three, not four, and the missing one is deliberate: the tombstone family is armed by
 * the purge itself and must survive it. A convenient-looking `ai:cmp:*:<tenant>:*`
 * would have covered all four in one pattern and quietly deleted the high-water mark
 * the sweep depends on, leaving in-flight writes free to land behind it.
 *
 * Listing the families instead of globbing the discriminator also means adding a fifth
 * family is a decision somebody makes here, in a function whose whole subject is what
 * gets erased, rather than something a wildcard silently absorbs or silently misses.
 */
export function companionTenantScanPatterns(tenantId: string): readonly string[] {
  assertSafeIdentifier(tenantId, 'tenant id')
  return [
    `${AI_COMPANION_SESSION_KEY_PREFIX}:${tenantId}:*`,
    `${AI_COMPANION_TOKEN_KEY_PREFIX}:${tenantId}:*`,
    `${AI_COMPANION_LEASE_KEY_PREFIX}:${tenantId}:*`,
  ]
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
   *
   * AND NOT AT ALL UNTIL A SLOT IS HELD, which is the second claim of
   * `14-companion.md`'s P3 and the reason this signature takes a lease it never reads.
   * These two writes used to happen BEFORE the stream cap was consulted, because the
   * cap's ZSET member was the session id this method returns a record for, so an
   * attach refused as over the cap had already cost a session record and a live
   * pairing token for a stream that would never exist. The lease is unproducible
   * until `AiCompanionLimiter.acquire` has admitted the attach, so the ordering is a
   * fact the compiler holds rather than the position of two statements in a caller.
   *
   * What it does NOT prove is which attach the lease was for: see
   * `companion_lease.ts`, which records that residual as known-uncaught.
   */
  async open(options: {
    readonly tenantId: string
    readonly sessionId: string
    readonly tokenMac: string
    readonly owner: string
    readonly principalHash: string | null
    readonly sessionTtlMs: number
    readonly tokenTtlMs: number
    /** Proof that a slot was held before this write. Deliberately unread. */
    readonly lease: CompanionLease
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
    const written = await this.#run(
      options.tenantId,
      AI_RESILIENCE_OP_COMPANION_WRITE,
      async () => {
        const redis = await this.#deps.redis()
        return redis.set(
          companionSessionKey(options.tenantId, options.sessionId),
          serializeCompanionSession(next),
          'PX',
          remainingMs,
          // XX: update only. This whole method is a read-modify-write, and an erasure
          // that lands between the read above and this line would otherwise be undone
          // by it. The record would come back, payload and all, and live out the rest
          // of its TTL with nobody able to see it had been erased. The tombstone cannot
          // close that particular window, because the tombstone is read up there with
          // the record, before the delete happens. `XX` closes it at the only moment
          // that can decide it, which is the write itself, and it costs one flag.
          'XX'
        )
      }
    )
    // The key was gone by the time the write went out: expired, or erased under us.
    // Either way there is no session left to attach to, which is what the phone is told.
    if (written === null) return 'no_session'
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
   * Erase every companion key a tenant owns. Returns how many keys went.
   *
   * Tombstone first, then the sweep, and the order is the whole point. A big tenant's
   * sweep is not instantaneous, and for as long as it runs a phone can still post to a
   * session the sweep has not reached yet; the high-water mark is what makes that write
   * land as `tombstoned` instead of quietly re-filling a record about to be deleted.
   * (The narrower window, an attach that already read its record before the mark was
   * written, is closed by the `XX` on that write, not here. Two windows, two
   * mechanisms, neither one sufficient alone.)
   *
   * The mark is armed for the CEILING session lifetime rather than the configured one,
   * because a purge does not know what TTL each live session was opened under and the
   * ceiling is the only value that covers all of them. It costs one short-lived key.
   */
  async purgeTenant(options: { readonly tenantId: string }): Promise<number> {
    const { tenantId } = options
    // The patterns are built FIRST because building them is what validates the tenant
    // id. Arming the mark before that would leave a key behind under whatever string
    // the caller passed, on a purge that then refused to run at all.
    const patterns = companionTenantScanPatterns(tenantId)
    await this.#writeTombstone(tenantId)
    return this.#sweep(tenantId, patterns)
  }

  /**
   * Erase one principal's companion sessions within a tenant (right to erasure).
   *
   * The session family is keyed by session id with the owner inside the record, so
   * this is a SCAN plus one MGET per page rather than a pattern delete. That cost is
   * structural, not an oversight: the phone knows a tenant, a session id and a token,
   * and could never construct a key that carried the owner.
   *
   * A record is this principal's if EITHER identifier matches, and carrying two is
   * worth the line it costs. `owner` is a MAC over (tenant, principal) keyed by the
   * app key, which is what makes it safe to use as a key segment; `principalHash` is a
   * plain SHA-256, which is what makes it survive an app-key rotation. Matching on the
   * MAC alone would silently miss every session opened before a rotation, and matching
   * on the hash alone would tie the erasure to a value the audit trail chose for other
   * reasons. Either one on its own is a right-to-erasure with a hole in it.
   *
   * A stored record this build cannot parse FAILS the step rather than being skipped
   * or deleted. Skipping it would under-erase and still report `ok`; deleting it would
   * destroy a third party's live session on the strength of a record we admittedly
   * could not read. Failing is the only answer that is neither, and it is a rolling
   * deploy that causes it, so the retry an operator runs after the rollout succeeds.
   * The sweep still finishes first, so the failure is reported alongside a true count
   * of what was erased rather than instead of it.
   *
   * Two things are deliberately NOT erased here, both stated so an auditor reads a
   * decision rather than a gap:
   *
   *  - The pairing tokens of the matched sessions. A token record is the value `'1'`
   *    under a key made of a random session id and a MAC of a random nonce: it names
   *    nobody, it links to nobody once the record holding the owner is gone, and it
   *    expires within the token TTL, which is minutes. It is erased at tenant scope,
   *    where the pattern reaches it for free.
   *  - Any lease held under a PREVIOUS app key, for the same rotation reason as above.
   *    A lease is a sorted set of session ids under a MAC, it holds no content, and it
   *    expires within one lease window.
   *
   * Deleting the lease does hand that principal their concurrency slots back while any
   * stream of theirs is still live, so for up to one heartbeat they could open more
   * streams than the cap allows. That is accepted rather than overlooked: the lease is
   * a key made of their MAC, so leaving it would be leaving user-linked data behind,
   * and the next refresh re-stamps the live streams and closes the gap on its own.
   */
  async purgeUser(options: {
    readonly tenantId: string
    readonly owner: string
    readonly principalHash: string | null
  }): Promise<number> {
    const { tenantId, owner, principalHash } = options
    const pattern = companionSessionScanPattern(tenantId)
    await this.#writeTombstone(tenantId, owner)
    // Recorded rather than thrown, and the difference matters. A throw from inside the
    // predicate would travel out through the resilience runner, which treats any throw
    // from the work it wraps as the DEPENDENCY failing: the refusal would arrive as
    // `companion_unavailable` and would count against the Redis breaker, so a rolling
    // deploy would read as an outage and could trip a circuit on a store that is fine.
    // Finishing the sweep first is also strictly better for the person asking: every
    // record we CAN attribute is erased before the operator is told to retry.
    let unreadable = false
    const sessions = await this.#sweep(tenantId, [pattern], (_, raw) => {
      // Gone between the SCAN and the MGET: a TTL expired, so there is nothing left to
      // erase and nothing to report. Not the unreadable case.
      if (raw === null) return false
      const record = parseCompanionSession(raw)
      if (record === null) {
        unreadable = true
        return false
      }
      // The null guard is the difference between a second matcher and a bug: a
      // record with no principal recorded would otherwise match every purge whose
      // caller had no principal either.
      if (record.owner === owner) return true
      return principalHash !== null && record.principalHash === principalHash
    })
    if (unreadable) {
      throw withDeletedCount(
        new AIException(
          'companion_payload_unreadable',
          'A stored companion session was written by a build this one cannot read, so its ' +
            'owner could not be established. Nothing was erased for it; retry once the ' +
            'rollout has finished.'
        ),
        sessions
      )
    }
    // The lease delete is the one step outside the sweep, so it has to carry the
    // sessions already removed out with it by hand. Without this, a Redis that died
    // between the two would report a purge that deleted nothing when it had in fact
    // erased every session record.
    try {
      const leases = await this.#run(tenantId, AI_RESILIENCE_OP_COMPANION_WRITE, async () => {
        const redis = await this.#deps.redis()
        return redis.del(companionLeaseKey(tenantId, owner))
      })
      return sessions + leases
    } catch (error) {
      throw withDeletedCount(error, sessions + deletedCountOf(error))
    }
  }

  /**
   * Run one or more prefix-correct sweeps, reporting the total removed.
   *
   * The partial count is threaded by hand across patterns because it has to survive
   * two hops: `scanDelete` stamps what it managed to delete onto the raw error, and
   * `#run` then wraps that error in the typed refusal every store failure comes out
   * as. Without the re-stamp, a tenant purge that swept sessions and then failed on
   * tokens would report zero, and an operator would read a partial erasure as one that
   * never started.
   */
  async #sweep(
    tenantId: string,
    patterns: readonly string[],
    keep?: RedisKeyFilter
  ): Promise<number> {
    let deleted = 0
    for (const pattern of patterns) {
      try {
        deleted += await this.#run(tenantId, AI_RESILIENCE_OP_COMPANION_WRITE, async () => {
          const redis = await this.#deps.redis()
          return keep ? scanDelete({ redis, pattern, keep }) : scanDelete({ redis, pattern })
        })
      } catch (error) {
        throw withDeletedCount(error, deleted + deletedCountOf(error))
      }
    }
    return deleted
  }

  /**
   * Stamp an erasure high-water mark, tenant-wide or for one owner.
   *
   * Fail-closed by riding through `#run`: a purge that could not arm the guard is
   * reported as failed rather than proceeding to delete with the door open behind it.
   */
  async #writeTombstone(tenantId: string, owner?: string): Promise<void> {
    await this.#run(tenantId, AI_RESILIENCE_OP_COMPANION_WRITE, async () => {
      const redis = await this.#deps.redis()
      await redis.set(
        companionTombstoneKey(tenantId, owner),
        String(this.#now()),
        'PX',
        MAX_AI_COMPANION_SESSION_TTL_MS
      )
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
    // R10 (D13-I10). THE DECISION MOVED OUT, AND THIS SITE HAD THE TIE RIGHT ALREADY: the loop it
    // replaces compared `record.openedAt <= at`, which drops, while the memory twin compared
    // `stamp > turnStartedAt`, which writes. What this site had WRONG is the other half: a mark
    // that is present and not a safe integer was SKIPPED, so a corrupted erasure mark read as "no
    // erasure" and the handoff proceeded. `blocksWrite` drops on `unreadable`.
    return blocksWrite(erasureMarksOf(marks), record.openedAt)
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
