import { test } from '@japa/runner'
import {
  AI_PURGE_LEASE_SCRIPTS,
  createAiPurgeLeaseSeam,
} from '../../../../src/compliance/purge_lease.js'
import { virtualClockRedis } from '../../../helpers/purge_lease_doubles.js'

/**
 * A purge lease is released by its OWNER and by nobody else.
 *
 * THE DEFECT, in the order it happens. The lock was `SET key '1' NX PX 600000`, so the
 * stored value was the constant `'1'` and carried no notion of who held it, and release
 * was `del(key)` by NAME. Then:
 *
 *   1. Purge A acquires the lease for tenant T.
 *   2. A's erasure outlives ten minutes, which `vector_store_service.ts` calls resumable
 *      and uncapped overall, so the key expires while A is still running.
 *   3. Purge B acquires the same lease, legitimately, because the key is gone.
 *   4. A finishes and calls `del(key)`, deleting B's lease.
 *
 * The TTL alone already broke exclusivity at step 2. What the unconditional delete adds is
 * that the breakage is silent and repeatable: a third purge now acquires while B is still
 * running, and so on. **The shipped double could not show any of this**, because its `set`
 * ignored `PX`: with a lease that never expires, step 2 never happens and the whole chain
 * is unreachable. That is why the lock spec was green.
 *
 * The clock here is virtual and the spec advances it by hand, so step 2 is a decision
 * rather than a ten-minute sleep.
 */

test.group('security: a purge lease is owner-scoped', () => {
  test('a lapsed holder cannot delete its successor lease', async ({ assert }) => {
    let now = 1_000
    const redis = virtualClockRedis(() => now)
    const seam = createAiPurgeLeaseSeam({
      getRedis: async () => redis,
      keyPrefix: 'ai:purge:lock',
      ttlMs: 10_000,
      renewIntervalMs: 1_000_000, // No renewal in this test: step 2 is the point.
    })

    const a = await seam.acquire('tenant-t')
    assert.equal(a.kind, 'acquired')

    // A second acquisition while A holds it is refused, which is the property worth
    // keeping and the one a naive repair breaks.
    const blocked = await seam.acquire('tenant-t')
    assert.equal(blocked.kind, 'held')

    // Step 2: A is still running and the lease lapses.
    now += 20_000

    const b = await seam.acquire('tenant-t')
    assert.equal(b.kind, 'acquired')
    const bKey = redis.store.get('ai:purge:lock:tenant-t')
    assert.exists(bKey, 'B holds the lease')

    // Step 4: A finishes and releases. B's lease MUST still be there.
    if (a.kind === 'acquired') await a.lease.release()
    assert.deepEqual(
      redis.store.get('ai:purge:lock:tenant-t'),
      bKey,
      "A released after lapsing and deleted B's lease"
    )

    // And B can still release its own.
    if (b.kind === 'acquired') await b.lease.release()
    assert.isUndefined(redis.store.get('ai:purge:lock:tenant-t'))
  })

  test('the mutant, an unconditional delete, is caught by this spec', async ({ assert }) => {
    // The same sequence with the double's `eval` made unconditional, which is what
    // `redis.del(key)` by a non-holder amounted to. This is the plant, run here so the
    // assertion above is known to be able to fail rather than assumed to be.
    let now = 1_000
    const redis = virtualClockRedis(() => now)
    redis.unconditionalDel = true
    const seam = createAiPurgeLeaseSeam({
      getRedis: async () => redis,
      keyPrefix: 'ai:purge:lock',
      ttlMs: 10_000,
      renewIntervalMs: 1_000_000,
    })

    const a = await seam.acquire('tenant-t')
    now += 20_000
    const b = await seam.acquire('tenant-t')
    assert.equal(b.kind, 'acquired')
    if (a.kind === 'acquired') await a.lease.release()
    // With the comparison gone, B's lease is destroyed by A's release.
    assert.isUndefined(
      redis.store.get('ai:purge:lock:tenant-t'),
      'the plant did not reproduce the defect, so the assertion above proves nothing'
    )
  })

  test('both scripts compare before they act', ({ assert }) => {
    // Held as text as well as behaviourally, because the behavioural half runs against a
    // double that recognises the scripts by shape: if the script changed to something the
    // double does not recognise, the double would take its mutant arm and the spec above
    // would fail for the wrong reason. This says what the scripts must contain.
    assert.match(AI_PURGE_LEASE_SCRIPTS.release, /get.*KEYS\[1\].*==.*ARGV\[1\]/s)
    assert.match(AI_PURGE_LEASE_SCRIPTS.release, /del/)
    assert.match(AI_PURGE_LEASE_SCRIPTS.renew, /get.*KEYS\[1\].*==.*ARGV\[1\]/s)
    assert.match(AI_PURGE_LEASE_SCRIPTS.renew, /pexpire/)
  })

  test('a renewal keeps the lease alive past its ttl, and only for its owner', async ({
    assert,
  }) => {
    let now = 1_000
    const redis = virtualClockRedis(() => now)
    const ticks: Array<() => void> = []
    const seam = createAiPurgeLeaseSeam({
      getRedis: async () => redis,
      keyPrefix: 'ai:purge:lock',
      ttlMs: 10_000,
      renewIntervalMs: 2_000,
      // The timer is a seam so the renewal is driven rather than waited for.
      setInterval: ((fn: () => void) => {
        ticks.push(fn)
        return { unref() {} } as unknown as NodeJS.Timeout
      }) as unknown as typeof setInterval,
      clearInterval: (() => {}) as unknown as typeof clearInterval,
    })

    const a = await seam.acquire('tenant-t')
    assert.equal(a.kind, 'acquired')

    // Advance most of the way, renew, and advance again: without the renewal the lease
    // would be gone by now.
    now += 8_000
    for (const tick of ticks) tick()
    await Promise.resolve()
    await Promise.resolve()
    now += 8_000
    const stillHeld = await seam.acquire('tenant-t')
    assert.equal(stillHeld.kind, 'held', 'the renewal did not extend the lease')

    // A foreign token cannot renew: the renew script compares too, so a lapsed holder
    // cannot resurrect a lease that now belongs to somebody else.
    const foreign = await redis.eval(
      AI_PURGE_LEASE_SCRIPTS.renew,
      1,
      'ai:purge:lock:tenant-t',
      'not-the-token',
      10_000
    )
    assert.equal(foreign, 0)
  })

  test('an unreachable Redis is `unavailable` and never `held`', async ({ assert }) => {
    // The distinction the erasure path depends on. `held` means somebody else is recording
    // this erasure; `unavailable` means nobody can say, and the caller must then record it
    // rather than assume a duplicate. Collapsing the two would make a Redis outage look
    // like a concurrent purge and silently drop the audit row.
    const seam = createAiPurgeLeaseSeam({
      getRedis: async () => {
        throw new Error('redis down')
      },
      keyPrefix: 'ai:purge:lock',
      ttlMs: 10_000,
      renewIntervalMs: 1_000,
    })
    const acquisition = await seam.acquire('tenant-t')
    assert.equal(acquisition.kind, 'unavailable')
    if (acquisition.kind === 'unavailable') assert.equal(acquisition.code, 'redis_unreachable')
  })
})
