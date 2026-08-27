import { companionLeaseKey } from './companion_session.js'
import type { AiRedisCompanion } from './redis_seam.js'

/**
 * How many companion streams one principal may hold at once, counted across every
 * replica rather than within one pod.
 *
 * The package already has a concurrency rail, and it does not fit: the liveness
 * watcher counts every kind of stream per TENANT, its map is keyed by tenant id
 * alone, and its own docblock says in writing that it is per-process. A cap of two
 * enforced per pod is a cap of eight in a four-replica deployment, which is not a
 * cap, it is a number in a document.
 *
 * So the count lives in Redis as a sorted set of leases: member is the stream's
 * session id, score is when that lease dies. It is the same pipeline shape the
 * kernel's own rate limiter uses, which is a reviewed idiom rather than an invented
 * one, and it buys three properties the in-process map cannot:
 *
 * ADD-THEN-CHECK, never check-then-add. The pipeline is not a Lua script, so two
 * replicas can interleave; adding first and removing on refusal can only ever
 * over-REFUSE, while checking first can over-ADMIT. For a control whose job is to
 * bound sockets, refusing one stream that would have fit is the safe direction and a
 * 429 the client retries.
 *
 * SELF-HEALING. A pod killed outright leaves leases nobody will remove, and they
 * expire by score within one lease window rather than wedging a user's slot until a
 * human intervenes.
 *
 * AND THE KEY'S OWN TTL IS RE-ARMED ON EVERY REFRESH, which is the whole reason
 * `refresh` issues the same four commands as `acquire` rather than a lone ZADD.
 * `ZADD` against an existing key leaves that key's expiry exactly where it was, so a
 * lease refreshed only by ZADD lets Redis drop the entire set while every stream in
 * it is still live. The cap would then silently stop existing one lease window after
 * the last acquire, and a client following the reconnect guidance would drive the
 * cycle: two extra streams admitted per window, thirteen concurrent against a cap of
 * two before the first session even expired, with the guard never once tripping.
 */

export interface CompanionLimiterDeps {
  readonly redis: () => Promise<AiRedisCompanion>
  readonly now?: (() => number) | undefined
}

/** A held lease. `refresh` re-arms it; `release` gives the slot back immediately. */
export interface CompanionLease {
  refresh(): Promise<void>
  release(): Promise<void>
}

/** What an admission decided, and how many were live when it decided. */
export type CompanionAdmission =
  | { readonly ok: true; readonly lease: CompanionLease; readonly live: number }
  | { readonly ok: false; readonly live: number; readonly cap: number }

export default class AiCompanionLimiter {
  readonly #deps: CompanionLimiterDeps

  constructor(deps: CompanionLimiterDeps) {
    this.#deps = deps
  }

  /**
   * Take a slot for one stream, or refuse.
   *
   * On refusal the member is removed again before returning, so a refused attempt
   * never counts against the next one. That matters more than it reads: without it a
   * client retrying a 429 would ratchet its own count upward until the lease window
   * passed, and the retry advice in the error would be actively wrong.
   */
  async acquire(options: {
    readonly tenantId: string
    readonly userMac: string
    readonly sessionId: string
    readonly cap: number
    readonly leaseTtlMs: number
  }): Promise<CompanionAdmission> {
    const key = companionLeaseKey(options.tenantId, options.userMac)
    const live = await this.#stamp(key, options.sessionId, options.leaseTtlMs)

    if (live > options.cap) {
      const redis = await this.#deps.redis()
      await redis.zrem(key, options.sessionId)
      return { ok: false, live, cap: options.cap }
    }

    let released = false
    return {
      ok: true,
      live,
      lease: {
        refresh: async () => {
          if (released) return
          await this.#stamp(key, options.sessionId, options.leaseTtlMs)
        },
        release: async () => {
          if (released) return
          released = true
          const redis = await this.#deps.redis()
          await redis.zrem(key, options.sessionId)
        },
      },
    }
  }

  /**
   * The one pipeline both acquire and refresh issue: drop what has expired, stamp
   * this stream, count what is left, and re-arm the key.
   *
   * Written once precisely so the two cannot drift, because the way they drift is
   * for the refresh to lose the PEXPIRE and for the cap to disappear silently a
   * lease window later.
   */
  async #stamp(key: string, sessionId: string, leaseTtlMs: number): Promise<number> {
    const now = this.#deps.now?.() ?? Date.now()
    const redis = await this.#deps.redis()
    const results = await redis
      .pipeline()
      .zremrangebyscore(key, '-inf', now)
      .zadd(key, now + leaseTtlMs, sessionId)
      .zcard(key)
      .pexpire(key, leaseTtlMs)
      .exec()

    // `exec` RESOLVES on a backend fault and reports per-command tuples, so a count
    // is only believable when the pipeline really answered. An unreadable answer is
    // treated as "at the cap": this is a fail-closed control, and admitting an
    // unbounded number of sockets because a count could not be read is the one
    // outcome it exists to prevent.
    const card = results?.[2]
    if (!card || card[0] !== null || typeof card[1] !== 'number') return Number.POSITIVE_INFINITY
    return card[1]
  }
}
