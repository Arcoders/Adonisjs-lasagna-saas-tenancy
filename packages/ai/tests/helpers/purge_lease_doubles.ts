import type { AiRedisLock } from '../../src/runtime/redis_seam.js'
import type {
  AiPurgeLease,
  AiPurgeLeaseAcquisition,
  AiPurgeLeaseSeam,
} from '../../src/compliance/purge_lease.js'

/**
 * Doubles for the purge lease, and one of them exists because the SHIPPED double could not
 * fail.
 *
 * `behavior_ai_compliance_service.spec.ts` kept a Redis fake whose `set` ignored `PX`
 * entirely and whose `del` removed unconditionally from a `Set`. Neither of the two
 * defects G7 repairs can be exhibited against that: a TTL that is never honoured means a
 * lease never lapses, so a successor never exists for a lapsed holder to delete, so the
 * release-by-name bug has no way to show itself. That is why the lock spec was green over
 * both of them for the whole life of the code.
 *
 * {@link virtualClockRedis} is the fake that CAN fail: it honours `PX` against a clock the
 * spec advances by hand, and it runs the two Lua scripts the lease uses by matching their
 * shape rather than by interpreting Lua, so a script that stopped comparing before acting
 * would stop passing.
 */

/** A lease seam that always acquires, for a spec that is not about the lease. */
export function leaseAlwaysAcquires(): AiPurgeLeaseSeam & { releases: number } {
  const seam = {
    releases: 0,
    async acquire(): Promise<AiPurgeLeaseAcquisition> {
      const lease: AiPurgeLease = {
        async release() {
          seam.releases += 1
        },
      }
      return { kind: 'acquired', lease }
    },
  }
  return seam
}

/** A lease seam that reports another run already recording, so emission must be `deduped`. */
export function leaseAlwaysHeld(): AiPurgeLeaseSeam {
  return {
    async acquire(): Promise<AiPurgeLeaseAcquisition> {
      return { kind: 'held' }
    },
  }
}

/** A lease seam that cannot reach Redis. The erasure must still run AND still record. */
export function leaseUnavailable(): AiPurgeLeaseSeam {
  return {
    async acquire(): Promise<AiPurgeLeaseAcquisition> {
      return { kind: 'unavailable', code: 'redis_unreachable' }
    },
  }
}

/** The scripts the lease is allowed to run, recognised by shape. */
const COMPARES_BEFORE_DELETE = /get.*KEYS\[1\].*==.*ARGV\[1\].*del/s
const COMPARES_BEFORE_RENEW = /get.*KEYS\[1\].*==.*ARGV\[1\].*pexpire/s

/**
 * A Redis double that honours `PX` on a virtual clock and runs the lease's two scripts.
 *
 * `now()` is supplied by the spec, so expiry is a decision the test makes rather than a
 * sleep it waits for. `eval` recognises the compare-and-delete and compare-and-renew by
 * shape: a script that dropped the comparison would fall through to the final branch and
 * the spec would see the key survive, which is what makes the plant in
 * `security_purge_lease_is_owner_scoped.spec.ts` observable at all.
 */
export function virtualClockRedis(now: () => number): AiRedisLock & {
  readonly store: Map<string, { value: string; expiresAt: number }>
  unconditionalDel: boolean
} {
  const store = new Map<string, { value: string; expiresAt: number }>()
  const live = (key: string) => {
    const row = store.get(key)
    if (row === undefined) return undefined
    if (row.expiresAt <= now()) {
      store.delete(key)
      return undefined
    }
    return row
  }
  const fake = {
    store,
    /** Set by the mutant spec to make `eval` delete without comparing. */
    unconditionalDel: false,
    async set(key: string, value: string, ...args: Array<string | number>): Promise<'OK' | null> {
      const nx = args.some((a) => String(a).toUpperCase() === 'NX')
      const pxAt = args.findIndex((a) => String(a).toUpperCase() === 'PX')
      const ttl = pxAt === -1 ? Number.POSITIVE_INFINITY : Number(args[pxAt + 1])
      if (nx && live(key) !== undefined) return null
      store.set(key, { value, expiresAt: now() + ttl })
      return 'OK'
    },
    async eval(
      script: string,
      _numkeys: number,
      ...args: Array<string | number>
    ): Promise<unknown> {
      const key = String(args[0])
      const token = String(args[1])
      const row = live(key)
      if (COMPARES_BEFORE_DELETE.test(script) && !fake.unconditionalDel) {
        if (row?.value !== token) return 0
        store.delete(key)
        return 1
      }
      if (COMPARES_BEFORE_RENEW.test(script)) {
        if (row?.value !== token) return 0
        store.set(key, { value: row.value, expiresAt: now() + Number(args[2]) })
        return 1
      }
      // The mutant's arm: a script that does not compare deletes whatever is there.
      store.delete(key)
      return 1
    },
    async del(key: string): Promise<unknown> {
      store.delete(key)
      return 1
    },
  }
  return fake
}
