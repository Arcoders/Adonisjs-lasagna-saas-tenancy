import { test } from '@japa/runner'
import AiCompanionSessionStore, {
  companionSessionKey,
  companionTokenKey,
  companionTombstoneKey,
} from '../../../../src/companion/companion_session.js'
import { parseCompanionSession } from '../../../../src/companion/companion_envelope.js'
import type { AiRedisCompanion } from '../../../../src/runtime/redis_seam.js'
import { companionLeaseFor } from '../../../helpers/companion_doubles.js'

/**
 * The single-use fence, and the ordering around it.
 *
 * The pairing token reaches the phone inside a URL and will be written down
 * somewhere. Everything that makes that acceptable is in this file: the claim is one
 * atomic DEL whose removed count exactly one caller can observe, and it runs BEFORE
 * the payload is written, so a copy lifted from a log cannot overwrite a scan that
 * already landed. The worst a replay achieves is burning a token whose write then
 * fails, which costs a re-pair rather than a wrong document in somebody's session.
 */

/** A Redis double with real key expiry and a DEL that returns a removed COUNT. */
class FakeRedis {
  readonly values = new Map<string, string>()
  readonly expiries = new Map<string, number>()
  readonly published: { channel: string; message: string }[] = []
  now = 1_000_000
  /** Commands seen, in order, so the ordering of the burn can be asserted. */
  readonly log: string[] = []

  #reap(): void {
    for (const [key, deadline] of this.expiries) {
      if (deadline <= this.now) {
        this.expiries.delete(key)
        this.values.delete(key)
      }
    }
  }

  async get(key: string): Promise<string | null> {
    this.#reap()
    this.log.push(`get:${key}`)
    return this.values.get(key) ?? null
  }

  async set(key: string, value: string, ...args: Array<string | number>): Promise<'OK' | null> {
    this.#reap()
    this.log.push(`set:${key}`)
    if (args.includes('NX') && this.values.has(key)) return null
    this.values.set(key, value)
    const px = args.indexOf('PX')
    if (px >= 0) this.expiries.set(key, this.now + Number(args[px + 1]))
    return 'OK'
  }

  async del(...keys: string[]): Promise<number> {
    this.#reap()
    this.log.push(`del:${keys.join(',')}`)
    let removed = 0
    for (const key of keys) {
      if (this.values.delete(key)) removed += 1
      this.expiries.delete(key)
    }
    return removed
  }

  async publish(channel: string, message: string): Promise<number> {
    this.published.push({ channel, message })
    return 1
  }

  /**
   * The lease ZSET, which this double needed once `store.open` started demanding a lease.
   *
   * SEPARATE FROM `values` ON PURPOSE, which is the same split `companion_doubles.ts` keeps: the
   * cases below count string keys to prove what a write did, and folding sorted sets into that map
   * would make a lease look like a session record. The three commands are the ones
   * `AiCompanionLimiter` issues and nothing more.
   */
  readonly sets = new Map<string, Map<string, number>>()

  pipeline(): {
    zremrangebyscore(key: string, min: string | number, max: string | number): unknown
    zadd(key: string, score: string | number, member: string): unknown
    zcard(key: string): unknown
    pexpire(key: string, ms: number): unknown
    exec(): Promise<Array<[Error | null, unknown]> | null>
  } {
    const results: Array<[Error | null, unknown]> = []
    const self = this
    const chain = {
      zremrangebyscore(key: string, _min: string | number, max: string | number) {
        const set = self.sets.get(key)
        if (set) for (const [member, score] of set) if (score <= Number(max)) set.delete(member)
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
      pexpire(_key: string, _ms: number) {
        results.push([null, 1])
        return chain
      },
      exec: async () => results,
    }
    return chain
  }

  async zrem(key: string, member: string): Promise<number> {
    return this.sets.get(key)?.delete(member) ? 1 : 0
  }

  ttlOf(key: string): number | undefined {
    const deadline = this.expiries.get(key)
    return deadline === undefined ? undefined : deadline - this.now
  }
}

const TENANT = 't1'
const SESSION = 'ses-1'
const TOKEN_MAC = 'd'.repeat(64)
const OWNER = 'f'.repeat(64)
const SESSION_TTL = 300_000
const TOKEN_TTL = 120_000

function makeStore(redis: FakeRedis) {
  return new AiCompanionSessionStore({
    redis: async () => redis as unknown as AiRedisCompanion,
    now: () => redis.now,
  })
}

const PAYLOAD = {
  mediaType: 'image/png',
  data: 'aGVsbG8=',
  byteLength: 5,
  receivedAt: 1_000_100,
}

/**
 * Open the session these cases burn a token for.
 *
 * It takes the redis the store was built on, because the lease comes from a REAL acquire over that
 * same double: P3 of `14-companion.md` makes the admission a precondition of the write, and a
 * typed-out lease would launder exactly the proof the signature asks for.
 */
async function openOne(store: AiCompanionSessionStore, redis: FakeRedis) {
  return store.open({
    tenantId: TENANT,
    sessionId: SESSION,
    tokenMac: TOKEN_MAC,
    owner: OWNER,
    principalHash: 'a'.repeat(64),
    sessionTtlMs: SESSION_TTL,
    tokenTtlMs: TOKEN_TTL,
    lease: await companionLeaseFor(async () => redis as unknown as AiRedisCompanion, {
      tenantId: TENANT,
      userMac: OWNER,
    }),
  })
}

test.group('security: a companion pairing token is spendable exactly once', () => {
  test('the first claim wins and every later one loses', async ({ assert }) => {
    const redis = new FakeRedis()
    const store = makeStore(redis)
    await openOne(store, redis)

    const claim = () =>
      store.claimToken({ tenantId: TENANT, sessionId: SESSION, tokenMac: TOKEN_MAC })
    assert.isTrue(await claim(), 'the phone spends it')
    assert.isFalse(await claim(), 'a replay from a log finds a key that is already gone')
    assert.isFalse(await claim())
  })

  test('two racing claims: exactly one is told it won', async ({ assert }) => {
    // The removed count is a compare-and-swap rather than a comparison somebody has
    // to remember to make. Redis is single-threaded, so of N concurrent DELs on one
    // key exactly one reports 1 — which is the whole reason the fence is a DEL and
    // not a GET followed by a decision.
    const redis = new FakeRedis()
    const store = makeStore(redis)
    await openOne(store, redis)

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        store.claimToken({ tenantId: TENANT, sessionId: SESSION, tokenMac: TOKEN_MAC })
      )
    )
    assert.equal(results.filter(Boolean).length, 1)
  })

  test('a token minted for one session cannot be spent on another', async ({ assert }) => {
    // Structural, not a comparison: the session id is part of the KEY, so a token
    // presented against a different session addresses a key that never existed.
    const redis = new FakeRedis()
    const store = makeStore(redis)
    await openOne(store, redis)
    assert.isFalse(
      await store.claimToken({ tenantId: TENANT, sessionId: 'other', tokenMac: TOKEN_MAC })
    )
    assert.isFalse(
      await store.claimToken({ tenantId: 't2', sessionId: SESSION, tokenMac: TOKEN_MAC })
    )
    assert.isTrue(
      await store.claimToken({ tenantId: TENANT, sessionId: SESSION, tokenMac: TOKEN_MAC }),
      'and the real one still works afterwards'
    )
  })

  test('the token dies before the session does', async ({ assert }) => {
    const redis = new FakeRedis()
    const store = makeStore(redis)
    await openOne(store, redis)
    assert.equal(redis.ttlOf(companionTokenKey(TENANT, SESSION, TOKEN_MAC)), TOKEN_TTL)
    assert.equal(redis.ttlOf(companionSessionKey(TENANT, SESSION)), SESSION_TTL)

    redis.now += TOKEN_TTL + 1
    assert.isFalse(
      await store.claimToken({ tenantId: TENANT, sessionId: SESSION, tokenMac: TOKEN_MAC }),
      'an expired token is spent on nothing'
    )
    assert.isDefined(
      await store.read({ tenantId: TENANT, sessionId: SESSION }),
      'while the session it named is still open'
    )
  })

  test('the session record is written before the token exists', async ({ assert }) => {
    // A token that addresses a session which has not been written yet is a credential
    // a fast phone can spend on nothing, and the phone would be told the session is
    // unknown for a pairing the desk had just shown it.
    const redis = new FakeRedis()
    await openOne(makeStore(redis), redis)
    const sessionAt = redis.log.indexOf(`set:${companionSessionKey(TENANT, SESSION)}`)
    const tokenAt = redis.log.indexOf(`set:${companionTokenKey(TENANT, SESSION, TOKEN_MAC)}`)
    assert.isAbove(tokenAt, sessionAt)
  })

  test('a payload extends nothing: the session keeps its own deadline', async ({ assert }) => {
    // The TTL on the write is the session's REMAINING life, computed from its
    // absolute expiry. A duration would push the deadline out every time a phone
    // posted, which is how a five-minute promise quietly becomes an hour.
    const redis = new FakeRedis()
    const store = makeStore(redis)
    await openOne(store, redis)
    redis.now += 100_000

    assert.equal(
      await store.attachPayload({ tenantId: TENANT, sessionId: SESSION, payload: PAYLOAD }),
      'written'
    )
    assert.equal(
      redis.ttlOf(companionSessionKey(TENANT, SESSION)),
      SESSION_TTL - 100_000,
      'the write inherits what was left, not a fresh window'
    )
    const record = parseCompanionSession(redis.values.get(companionSessionKey(TENANT, SESSION))!)
    assert.equal(record!.rev, 1, 'and the revision moves, which is what the client dedupes on')
    assert.equal(record!.payload?.mediaType, 'image/png')
  })

  test('a session that has expired takes no payload', async ({ assert }) => {
    const redis = new FakeRedis()
    const store = makeStore(redis)
    await openOne(store, redis)
    redis.now += SESSION_TTL + 1
    assert.equal(
      await store.attachPayload({ tenantId: TENANT, sessionId: SESSION, payload: PAYLOAD }),
      'no_session'
    )
  })

  test('an erased session is not re-populated by a handoff already in flight', async ({
    assert,
  }) => {
    // SCAN has no snapshot isolation, so a purge and a handoff can interleave: the
    // purge deletes the record, the in-flight write puts it back, and the document
    // lives out its TTL with nobody able to tell it had been erased. The high-water
    // mark is what closes that, and it is the shape conversation memory already uses.
    const redis = new FakeRedis()
    const store = makeStore(redis)
    await openOne(store, redis)
    await redis.set(companionTombstoneKey(TENANT), String(redis.now + 1), 'PX', SESSION_TTL)

    assert.equal(
      await store.attachPayload({ tenantId: TENANT, sessionId: SESSION, payload: PAYLOAD }),
      'tombstoned'
    )
    const record = parseCompanionSession(redis.values.get(companionSessionKey(TENANT, SESSION))!)
    assert.isNull(record!.payload, 'nothing was written')
  })

  test('a user-scoped erasure stops that user, and only that user', async ({ assert }) => {
    // ANTI-INERT for the case above: a tombstone check that matched everything would
    // pass it while breaking every legitimate handoff in the tenant.
    const redis = new FakeRedis()
    const store = makeStore(redis)
    await openOne(store, redis)
    await redis.set(
      companionTombstoneKey(TENANT, 'b'.repeat(64)),
      String(redis.now + 1),
      'PX',
      SESSION_TTL
    )
    assert.equal(
      await store.attachPayload({ tenantId: TENANT, sessionId: SESSION, payload: PAYLOAD }),
      'written',
      "another principal's erasure must not drop this session's payload"
    )
  })

  test('the three read states are three answers', async ({ assert }) => {
    // undefined: no session. null: this build cannot read the one that is there.
    // A record: it is readable. Collapsing the first two would tell somebody their
    // document is gone when it is merely on the other pod mid-rollout.
    const redis = new FakeRedis()
    const store = makeStore(redis)
    assert.isUndefined(await store.read({ tenantId: TENANT, sessionId: 'nope' }))

    await openOne(store, redis)
    assert.isNotNull(await store.read({ tenantId: TENANT, sessionId: SESSION }))

    redis.values.set(companionSessionKey(TENANT, SESSION), JSON.stringify({ v: 99 }))
    assert.isNull(
      await store.read({ tenantId: TENANT, sessionId: SESSION }),
      'a version this build cannot read is not the same as an absent session'
    )
  })
})
