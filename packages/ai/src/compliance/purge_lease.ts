import { randomUUID } from 'node:crypto'
import type { AiRedisLock } from '../runtime/redis_seam.js'

/**
 * The purge lease: one mechanism, one job, and NOT the one the lock used to have.
 *
 * WHAT WENT WRONG, and it is one decision rather than two defects. A single boolean lock
 * carried two policies whose correct fail postures are OPPOSITE. Erasure must be
 * fail-open, because a Redis blip must never abandon a right-to-erasure. Once-per-erasure
 * emission must be fail-closed, because a duplicate audit row and a double-counted metric
 * are a record nobody can reconcile. The shipped code served the second badly and the
 * first catastrophically:
 *
 *   - `#run` early-returned on `lock === 'held'` with a FABRICATED step,
 *     `{ step: 'epoch', status: 'skipped', code: 'purge_in_progress' }`, and purged
 *     nothing. On the operator path that is a confusing no-op. On the lifecycle path it is
 *     permanent: by the time `autoPurge` runs the tenant schema is already dropped, so a
 *     per-tenant re-run has nothing left to re-run against, and the rows in the SHARED
 *     backoffice schema outlive the tenant forever.
 *   - Release was `del(key)` by NAME. A holder whose ten-minute lease had lapsed deleted
 *     whichever lease had replaced it. The TTL alone already broke exclusivity; the
 *     unconditional delete is what made the breakage silent and repeatable.
 *
 * WHAT THIS IS INSTEAD. The lease is consulted at exactly one place, whether to write the
 * `ai.purge` audit row and increment the purge counter. **No code between either entry
 * point and any delete reads it**, which is why "make `autoPurge` take the purge lock" is
 * not expressible rather than merely discouraged: there is no function between an entry
 * point and a delete that takes a tenant id and answers "you may not erase".
 *
 * Release is a method on a HANDLE that closes over its own token, and there is no
 * release-by-name anywhere, so `redis.del(leaseKey)` by a non-holder has nothing to call.
 *
 * TWO HONEST LIMITS, both deliberate:
 *
 *  - **Two concurrent sweeps can still run.** Every delete is idempotent and abandoning a
 *    non-retryable lifecycle erasure is strictly worse than redundant SCAN and DEL load.
 *    The named cost is that two concurrent operator purges both do the work instead of one
 *    printing "already running", which is an operator-facing change announced in the
 *    commit that lands it.
 *  - **Renewal reduces a lapse rather than eliminating one.** A stalled process still
 *    loses its lease. What it eliminates is a holder deleting a successor's lease.
 */

/** Compare-and-delete: remove the key only if it still holds our token. */
const RELEASE_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end"

/** Compare-and-renew: extend the key only if it still holds our token. */
const RENEW_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end"

/** A held lease. The token is private, so nothing outside can release by value either. */
export interface AiPurgeLease {
  /**
   * Stop renewing and remove the key IF it still holds this lease's token.
   *
   * Idempotent and never throws: a release that cannot reach Redis leaves a key that
   * self-expires, which costs one deduplicated audit row at worst and is why this is
   * best-effort by design rather than by neglect.
   */
  release(): Promise<void>
}

/** What an acquisition answers. `unavailable` carries WHY, and is not the same as `held`. */
export type AiPurgeLeaseAcquisition =
  | { readonly kind: 'acquired'; readonly lease: AiPurgeLease }
  | { readonly kind: 'held' }
  | { readonly kind: 'unavailable'; readonly code: 'redis_unreachable' }

/** The seam a caller consults. One method, so there is nothing else to reach for. */
export interface AiPurgeLeaseSeam {
  acquire(tenantId: string): Promise<AiPurgeLeaseAcquisition>
}

export interface AiPurgeLeaseDeps {
  readonly getRedis: () => Promise<AiRedisLock>
  readonly keyPrefix: string
  /**
   * Lease lifetime and renew interval, INJECTED rather than imported, and the reason is
   * the module graph rather than taste.
   *
   * `10-compliance-erasure.md` G7 says these two constants move to `config/constants.ts`
   * beside every other `DEFAULT_*`/`MAX_*` pair, and they did. What it does not say is
   * that this module cannot read them: `AI_MODULE_GRAPH` declares `config -> compliance`
   * and not the reverse, so importing them here would add the edge that closes the cycle
   * in a runtime graph wave 1 deliberately left acyclic. `boot/` imports both modules, so
   * the provider reads the constants and passes them, which also puts the defaulting next
   * to where a host override would be read.
   */
  readonly ttlMs: number
  readonly renewIntervalMs: number
  /** Timer seam, so the renewal is drivable on a virtual clock in a spec. */
  readonly setInterval?: typeof setInterval
  readonly clearInterval?: typeof clearInterval
  readonly warn?: (message: string) => void
}

/**
 * Build the seam.
 *
 * A factory rather than a class because the only state is per acquisition and lives in the
 * handle's closure: there is no instance for a second caller to reach the token through.
 */
export function createAiPurgeLeaseSeam(deps: AiPurgeLeaseDeps): AiPurgeLeaseSeam {
  const ttlMs = deps.ttlMs
  const renewMs = deps.renewIntervalMs
  const every = deps.setInterval ?? setInterval
  const stop = deps.clearInterval ?? clearInterval

  return {
    async acquire(tenantId: string): Promise<AiPurgeLeaseAcquisition> {
      const key = `${deps.keyPrefix}:${tenantId}`
      // The token is per ACQUISITION and never per tenant or per process: two purges of
      // one tenant in one process must not be able to release each other.
      const token = randomUUID()
      let redis: AiRedisLock
      try {
        redis = await deps.getRedis()
        // `PX ttl NX`, not `NX PX ttl`. Identical on the wire (the server takes SET's
        // options in any order) and the only one of the two ioredis declares, so the
        // old spelling could not be typechecked against the real client at all.
        const res = await redis.set(key, token, 'PX', ttlMs, 'NX')
        if (res !== 'OK') return { kind: 'held' }
      } catch {
        // Redis down. The caller proceeds with the erasure and writes its record
        // unguarded, because erasure is fail-open and emission is only fail-closed when
        // there is something to be closed against.
        deps.warn?.('[ai] purge lease unavailable; the erasure proceeds and records itself')
        return { kind: 'unavailable', code: 'redis_unreachable' }
      }

      let released = false
      const timer = every(() => {
        void (async () => {
          try {
            const live = await deps.getRedis()
            // Back to the FULL ttl, not to the renew interval: the interval is how often
            // the extension happens and the ttl is how long a lease survives without one.
            await live.eval(RENEW_SCRIPT, 1, key, token, ttlMs)
          } catch {
            // A missed renewal is a shorter lease and nothing else. The next purge may
            // write its own audit row, which is the declared cost.
          }
        })()
      }, renewMs)
      // A renew timer must never hold the process open: an ace command that finished its
      // erasure should exit, and a server should not carry a handle for a purge that ended.
      timer.unref?.()

      return {
        kind: 'acquired',
        lease: {
          async release(): Promise<void> {
            if (released) return
            released = true
            stop(timer)
            try {
              const live = await deps.getRedis()
              // COMPARE-AND-DELETE. This is the whole repair: the key goes only if it
              // still carries this acquisition's token, so a lapsed holder cannot delete
              // its successor's lease.
              await live.eval(RELEASE_SCRIPT, 1, key, token)
            } catch {
              // Best-effort: a key nobody released self-expires at the TTL.
            }
          },
        },
      }
    },
  }
}

/** Exported for the spec that asserts the scripts compare before they act. */
export const AI_PURGE_LEASE_SCRIPTS = { release: RELEASE_SCRIPT, renew: RENEW_SCRIPT } as const
