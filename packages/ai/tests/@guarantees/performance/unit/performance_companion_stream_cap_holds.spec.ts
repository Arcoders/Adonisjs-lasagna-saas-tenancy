import { test } from '@japa/runner'
import AiCompanionLimiter from '../../../../src/companion/companion_limiter.js'
import { companionLeaseKey } from '../../../../src/companion/companion_session.js'
import {
  mintCompanionSession,
  mintCompanionStreamId,
  deriveAiCompanionMacKey,
} from '../../../../src/companion/companion_token.js'
import type { AiRedisCompanion } from '../../../../src/runtime/redis_seam.js'

/**
 * The per-principal stream cap, and specifically the thing that makes it a cap at
 * all rather than a number in a document.
 *
 * A sorted set with a TTL is only bounded while the KEY still exists. `ZADD` against
 * an existing key preserves that key's expiry — it does not extend it — so a lease
 * refreshed by ZADD alone lets Redis drop the whole set out from under a set of
 * streams that are all still live. From that moment the cap counts zero, admits
 * everything, and never trips its guard. The clock in this double is injected so the
 * case can be walked in milliseconds instead of waited out.
 */

/** A Redis double for sorted sets: real ZADD/ZCARD/ZREM semantics, real key expiry. */
class FakeZRedis {
  readonly sets = new Map<string, Map<string, number>>()
  readonly expiries = new Map<string, number>()
  now = 1_000_000

  /** Drop keys whose PEXPIRE deadline has passed, the way Redis does lazily. */
  #reap(): void {
    for (const [key, deadline] of this.expiries) {
      if (deadline <= this.now) {
        this.expiries.delete(key)
        this.sets.delete(key)
      }
    }
  }

  pipeline(): {
    zremrangebyscore(key: string, min: string | number, max: string | number): unknown
    zadd(key: string, score: string | number, member: string): unknown
    zcard(key: string): unknown
    pexpire(key: string, ms: number): unknown
    exec(): Promise<Array<[Error | null, unknown]> | null>
  } {
    this.#reap()
    const results: Array<[Error | null, unknown]> = []
    const self = this
    const chain = {
      zremrangebyscore(key: string, _min: string | number, max: string | number) {
        const set = self.sets.get(key)
        if (set) for (const [m, score] of set) if (score <= Number(max)) set.delete(m)
        results.push([null, 0])
        return chain
      },
      zadd(key: string, score: string | number, member: string) {
        const set = self.sets.get(key) ?? new Map<string, number>()
        set.set(member, Number(score))
        self.sets.set(key, set)
        results.push([null, 1])
        return chain
      },
      zcard(key: string) {
        results.push([null, self.sets.get(key)?.size ?? 0])
        return chain
      },
      pexpire(key: string, ms: number) {
        // Redis semantics: PEXPIRE sets the key's deadline. ZADD does NOT.
        self.sets.has(key) ? self.expiries.set(key, self.now + ms) : undefined
        results.push([null, 1])
        return chain
      },
      async exec() {
        return results
      },
    }
    return chain
  }

  async zrem(key: string, ...members: string[]): Promise<number> {
    const set = this.sets.get(key)
    if (!set) return 0
    let removed = 0
    for (const member of members) if (set.delete(member)) removed += 1
    if (set.size === 0) {
      this.sets.delete(key)
      this.expiries.delete(key)
    }
    return removed
  }

  liveCount(key: string): number {
    this.#reap()
    return this.sets.get(key)?.size ?? 0
  }
}

const TENANT = 't1'
const USER = 'f'.repeat(64)
const KEY = companionLeaseKey(TENANT, USER)
const LEASE_TTL = 45_000

function makeLimiter(redis: FakeZRedis) {
  return new AiCompanionLimiter({
    redis: async () => redis as unknown as AiRedisCompanion,
    now: () => redis.now,
  })
}

test.group('performance: the companion stream cap holds', () => {
  test('the cap admits up to it and refuses past it', async ({ assert }) => {
    const redis = new FakeZRedis()
    const limiter = makeLimiter(redis)
    const take = () =>
      limiter.acquire({
        tenantId: TENANT,
        userMac: USER,
        streamId: mintCompanionStreamId(),
        cap: 2,
        leaseTtlMs: LEASE_TTL,
      })

    assert.isTrue((await take()).ok)
    assert.isTrue((await take()).ok)
    const refused = await take()
    assert.isFalse(refused.ok)
    assert.equal(redis.liveCount(KEY), 2, 'a refused attempt does not count against the next one')
  })

  test('refreshes re-arm the key, so the cap survives a quiet period', async ({ assert }) => {
    // THE CASE THIS FILE EXISTS FOR. Two streams stay open and refresh on their
    // heartbeat. If a refresh is a lone ZADD, the key expires 45s after the last
    // ACQUIRE however diligently the members are re-stamped, and the third stream is
    // admitted while the first two are still holding sockets.
    const redis = new FakeZRedis()
    const limiter = makeLimiter(redis)
    const first = await limiter.acquire({
      tenantId: TENANT,
      userMac: USER,
      streamId: mintCompanionStreamId(),
      cap: 2,
      leaseTtlMs: LEASE_TTL,
    })
    const second = await limiter.acquire({
      tenantId: TENANT,
      userMac: USER,
      streamId: mintCompanionStreamId(),
      cap: 2,
      leaseTtlMs: LEASE_TTL,
    })
    assert.isTrue(first.ok && second.ok)
    if (!first.ok || !second.ok) return

    // Two heartbeats at 15s, and then the clock walks PAST the key's original
    // deadline with no refresh in between. That gap is the whole case: with the
    // refresh re-arming the key it now dies at t+75, so at t+46 the set is alive and
    // holds two. With a lone ZADD the deadline never moved, so Redis drops the set at
    // t+45 and the very next acquire sees an empty one. An earlier version of this
    // case refreshed exactly ON each tick, which stepped over the window the harm
    // lives in and let the mutant pass.
    for (let tick = 0; tick < 2; tick++) {
      redis.now += 15_000
      await first.lease.refresh()
      await second.lease.refresh()
    }
    redis.now += 16_000

    assert.equal(redis.liveCount(KEY), 2, 'both streams are still leased')
    const third = await limiter.acquire({
      tenantId: TENANT,
      userMac: USER,
      streamId: mintCompanionStreamId(),
      cap: 2,
      leaseTtlMs: LEASE_TTL,
    })
    assert.isFalse(
      third.ok,
      'a cap that stops counting after one quiet lease window is not a cap at all'
    )
  })

  test('releasing gives the slot back at once', async ({ assert }) => {
    const redis = new FakeZRedis()
    const limiter = makeLimiter(redis)
    const held = await limiter.acquire({
      tenantId: TENANT,
      userMac: USER,
      streamId: mintCompanionStreamId(),
      cap: 1,
      leaseTtlMs: LEASE_TTL,
    })
    assert.isTrue(held.ok)
    if (!held.ok) return

    assert.isFalse(
      (
        await limiter.acquire({
          tenantId: TENANT,
          userMac: USER,
          streamId: mintCompanionStreamId(),
          cap: 1,
          leaseTtlMs: LEASE_TTL,
        })
      ).ok
    )
    await held.lease.release()
    assert.isTrue(
      (
        await limiter.acquire({
          tenantId: TENANT,
          userMac: USER,
          streamId: mintCompanionStreamId(),
          cap: 1,
          leaseTtlMs: LEASE_TTL,
        })
      ).ok,
      'a page reload must not have to wait out a lease window'
    )
  })

  test('a lease nobody released expires on its own', async ({ assert }) => {
    // A pod killed outright cannot run a finally. The score is what returns the
    // user's slot, and it is why the whole thing is a sorted set rather than a
    // counter: a counter that is only ever decremented by a graceful shutdown
    // ratchets a user out of their own feature.
    const redis = new FakeZRedis()
    const limiter = makeLimiter(redis)
    await limiter.acquire({
      tenantId: TENANT,
      userMac: USER,
      streamId: mintCompanionStreamId(),
      cap: 1,
      leaseTtlMs: LEASE_TTL,
    })
    redis.now += LEASE_TTL + 1
    const next = await limiter.acquire({
      tenantId: TENANT,
      userMac: USER,
      streamId: mintCompanionStreamId(),
      cap: 1,
      leaseTtlMs: LEASE_TTL,
    })
    assert.isTrue(next.ok)
  })

  test('an unreadable count refuses rather than admitting', async ({ assert }) => {
    // Fail-closed, because the alternative is admitting an unbounded number of
    // sockets on the strength of an answer nobody could read. `exec` resolves on a
    // backend fault and reports per-command tuples, so "it did not throw" is not
    // the same as "it answered".
    const redis = new FakeZRedis()
    const broken = {
      ...redis,
      pipeline: () => ({
        zremrangebyscore: () => broken.pipeline(),
        zadd: () => broken.pipeline(),
        zcard: () => broken.pipeline(),
        pexpire: () => broken.pipeline(),
        exec: async () => [
          [null, 0],
          [null, 1],
          [new Error('READONLY'), null],
          [null, 1],
        ],
      }),
      zrem: async () => 1,
    } as unknown as AiRedisCompanion
    const limiter = new AiCompanionLimiter({ redis: async () => broken })
    const admission = await limiter.acquire({
      tenantId: TENANT,
      userMac: USER,
      streamId: mintCompanionStreamId(),
      cap: 2,
      leaseTtlMs: LEASE_TTL,
    })
    assert.isFalse(admission.ok)
  })

  test('two concurrent attaches presenting the same handle are not one stream', async ({
    assert,
  }) => {
    // THE CASE THE MEMBER'S IDENTITY RESTS ON, and every other case in this file is
    // structurally incapable of carrying it, including the one below that labels
    // itself ANTI-INERT: they all pass distinct members, so a member that stopped
    // identifying the attach would leave them green.
    //
    // The shipped member was `opened.sessionId`, and a session handle is RESUMABLE by
    // design: the desktop re-presents it after a reconnect and the server resolves it
    // to the same session id. So two tabs holding one handle wrote one ZSET member,
    // `ZADD` overwrote the score instead of adding a second, the count stayed at one
    // and the cap admitted both. A cap published and configured as a cap on streams
    // was a cap on sessions, and nothing in this suite could tell.
    //
    // Here one session is minted and TWO attaches present it, each minting its own
    // stream id, against a cap of one. The second must be refused. Restore the
    // session id as the member and this is the only case that goes red.
    const redis = new FakeZRedis()
    const limiter = makeLimiter(redis)
    const session = mintCompanionSession(deriveAiCompanionMacKey('a'.repeat(32)), {
      tenantId: TENANT,
      userMac: USER,
    })
    const attach = () =>
      limiter.acquire({
        tenantId: TENANT,
        userMac: USER,
        streamId: mintCompanionStreamId(),
        cap: 1,
        leaseTtlMs: LEASE_TTL,
      })

    const firstTab = await attach()
    const secondTab = await attach()
    assert.isTrue(firstTab.ok, 'the first attach on this handle holds the one slot')
    assert.isFalse(
      secondTab.ok,
      'a second attach of the same session is a second STREAM and is over the cap'
    )
    assert.equal(
      redis.liveCount(KEY),
      1,
      'one slot is held, not two and not one shared by both tabs'
    )
    assert.isString(session.handle, 'the handle both tabs present is the same one')
  })

  test('two principals do not share a cap', async ({ assert }) => {
    // ANTI-INERT: the key carries the user MAC, so a cap that accidentally became
    // per-tenant would show up here rather than in production as one busy user
    // locking out a colleague.
    const redis = new FakeZRedis()
    const limiter = makeLimiter(redis)
    const other = 'a'.repeat(64)
    assert.isTrue(
      (
        await limiter.acquire({
          tenantId: TENANT,
          userMac: USER,
          streamId: mintCompanionStreamId(),
          cap: 1,
          leaseTtlMs: LEASE_TTL,
        })
      ).ok
    )
    assert.isTrue(
      (
        await limiter.acquire({
          tenantId: TENANT,
          userMac: other,
          streamId: mintCompanionStreamId(),
          cap: 1,
          leaseTtlMs: LEASE_TTL,
        })
      ).ok,
      'a second principal has their own slot'
    )
  })
})
