import { companionLeaseKey } from './companion_session.js'
import type { CompanionResilienceRun } from './companion_session.js'
import { mintCompanionLease } from './companion_lease.js'
import type { CompanionLease } from './companion_lease.js'
import type { CompanionStreamId } from './companion_token.js'
import type { AiRedisCompanion } from '../runtime/redis_seam.js'
import AIException from '../runtime/ai_exception.js'
import {
  AI_RESILIENCE_DEPENDENCY_REDIS,
  AI_RESILIENCE_OP_COMPANION_READ,
  AI_RESILIENCE_OP_COMPANION_WRITE,
} from '../config/constants.js'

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
 * So the count lives in Redis as a sorted set of leases: member is the STREAM's own
 * id, score is when that lease dies. It is the same pipeline shape the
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
 * AND THE MEMBER IS THE STREAM AND NOT THE SESSION, which is round 1's finding at
 * this file and not a rewording. The member used to be `opened.sessionId`, and a
 * session id is a RESUMABLE handle: the desktop re-presents it after a reconnect, so
 * two concurrent attaches presenting one handle wrote one member and counted as one
 * stream. A cap published, configured and reported as a cap on streams was a cap on
 * sessions. The dependency also ran the wrong way: the member existed only after the
 * session record had been written, so the admission could not be taken before the
 * write it was meant to prevent, which is why `14-companion.md`'s P3 calls fixing the
 * ordering alone impossible rather than merely harder.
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
  /**
   * The same policy runner the session store takes, for the same reason.
   *
   * The cap is a Redis op on the request path, so an outage has to reach the client
   * as the refusal the rest of this feature uses. Without it the raw connection error
   * escapes, and the gate chain re-throws a non-`AIException` untouched on purpose: a
   * bug is not a refusal. One Redis going away would then answer a retryable 503 on
   * the phone's side of the pairing and a 500 on the desktop's.
   *
   * Note what it must NOT collapse to. An unreadable count is read as being at the
   * cap below, and that is right for a count the backend answered oddly. It is wrong
   * for a backend that is gone: "close a tab and try again" is advice that cannot
   * work, and it hides an outage behind a number the operator will go looking for.
   */
  readonly runResilient?: (<T>(options: CompanionResilienceRun<T>) => Promise<T>) | undefined
  readonly now?: (() => number) | undefined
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
    /**
     * This attach's own identity, minted by `mintCompanionStreamId` and nothing else.
     *
     * It is a `CompanionStreamId` and not a string, so the session id this parameter
     * used to be named after no longer fits and the rename is not a spelling choice:
     * every call site that fed `sessionId` fails to resolve rather than carrying the
     * conflation forward silently, which is the mechanism and not its cost.
     */
    readonly streamId: CompanionStreamId
    readonly cap: number
    readonly leaseTtlMs: number
  }): Promise<CompanionAdmission> {
    const key = companionLeaseKey(options.tenantId, options.userMac)
    const live = await this.#stamp(options.tenantId, key, options.streamId, options.leaseTtlMs)

    if (live > options.cap) {
      await this.#drop(options.tenantId, key, options.streamId)
      return { ok: false, live, cap: options.cap }
    }

    let released = false
    return {
      ok: true,
      live,
      // THE ONLY PLACE A LEASE COMES FROM, which is what makes the session store's
      // parameter proof-carrying: `mintCompanionLease` is reachable from here and
      // the cast inside it is the brand's one residue. See `companion_lease.ts`.
      lease: mintCompanionLease({
        refresh: async () => {
          if (released) return
          await this.#stamp(options.tenantId, key, options.streamId, options.leaseTtlMs)
        },
        release: async () => {
          if (released) return
          released = true
          await this.#drop(options.tenantId, key, options.streamId)
        },
      }),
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
  async #stamp(
    tenantId: string,
    key: string,
    streamId: CompanionStreamId,
    leaseTtlMs: number
  ): Promise<number> {
    const now = this.#deps.now?.() ?? Date.now()
    const results = await this.#run(tenantId, AI_RESILIENCE_OP_COMPANION_WRITE, async () => {
      const redis = await this.#deps.redis()
      return redis
        .pipeline()
        .zremrangebyscore(key, '-inf', now)
        .zadd(key, now + leaseTtlMs, streamId)
        .zcard(key)
        .pexpire(key, leaseTtlMs)
        .exec()
    })

    // `exec` RESOLVES on a backend fault and reports per-command tuples, so a count
    // is only believable when the pipeline really answered. An unreadable answer is
    // treated as "at the cap": this is a fail-closed control, and admitting an
    // unbounded number of sockets because a count could not be read is the one
    // outcome it exists to prevent. A pipeline that REJECTED never reaches here; that
    // is not an odd answer, it is no backend, and it left through `#run` as its own
    // refusal rather than as a lie about how many streams somebody holds.
    const card = results?.[2]
    if (!card || card[0] !== null || typeof card[1] !== 'number') return Number.POSITIVE_INFINITY
    return card[1]
  }

  /**
   * Take this stream out of the set, on a refusal or on a release.
   *
   * On the refusal path it is what stops a retried 429 from ratcheting the count. On
   * the release path it gives the slot back before the TTL would have, and its caller
   * is a teardown that swallows: an outage there costs one lease window, because the
   * score expires whether or not anybody removed the member.
   */
  async #drop(tenantId: string, key: string, streamId: CompanionStreamId): Promise<void> {
    await this.#run(tenantId, AI_RESILIENCE_OP_COMPANION_READ, async () => {
      const redis = await this.#deps.redis()
      return redis.zrem(key, streamId)
    })
  }

  /**
   * One Redis touch, under the host's policy, ending in a refusal the gate renders.
   *
   * The same shape the session store uses, including re-throwing an `AIException`
   * that already came out typed: a fail-closed fallback raises the code itself, and
   * wrapping it again would bury the original cause under an identical second layer.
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
        'The companion stream cap cannot be read. Nothing was admitted; try again.',
        { cause: error }
      )
    }
  }
}
