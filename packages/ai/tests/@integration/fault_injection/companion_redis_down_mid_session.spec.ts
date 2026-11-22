import { test } from '@japa/runner'
import { Buffer } from 'node:buffer'
import app from '@adonisjs/core/services/app'
import { randomUUID } from 'node:crypto'
import { ResilienceService } from '@adonisjs-lasagna/sol/observability'
import AiCompanionSessionStore, {
  companionLeaseKey,
  companionTokenKey,
} from '../../../src/companion/companion_session.js'
import AiCompanionLimiter from '../../../src/companion/companion_limiter.js'
import AIException from '../../../src/runtime/ai_exception.js'
import {
  companionUserMac,
  deriveAiCompanionMacKey,
  mintCompanionSession,
  mintCompanionStreamId,
} from '../../../src/companion/companion_token.js'
import type { AiRedisCompanion } from '../../../src/runtime/redis_seam.js'

/**
 * Fault-injection tier: what a companion session does when Redis stops answering
 * in the middle of it, through the REAL kernel `ResilienceService` and against REAL
 * Redis on the healthy side.
 *
 * The feature is entirely Redis-resident, so the outage question is not "does it
 * degrade gracefully" — there is nothing to degrade to. It is whether an outage
 * costs a RETRY or costs the scan. Those differ by one thing: whether the pairing
 * token survived. A store that burned the token and then failed to write has turned
 * a blip into "photograph it again with a new QR code", and the user cannot tell the
 * difference from a broken feature.
 *
 * So every case here is paired. The fault runs through a store whose connection
 * throws a real mid-flight connection error; the recovery runs through the real
 * binding, against the keys the first half left behind. A spec that only asserted
 * the throw would stay green for a store that burned everything on the way down.
 */

const RUN = randomUUID().replace(/-/g, '').slice(0, 12)
const TENANT = '44444444-4444-4444-8444-444444440001'
const MAC_KEY = deriveAiCompanionMacKey(`companion-fault-${RUN}`)
const PRINCIPAL = `principal-${RUN}`

let ready = false

/** A connection whose every command rejects the way a dropped socket does. */
const outageRedis = new Proxy(
  {},
  {
    get() {
      return () => {
        throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })
      }
    },
  }
) as AiRedisCompanion

/**
 * A connection that is UP and answering badly, which is not the same fault.
 *
 * ioredis resolves `pipeline().exec()` with per-command `[error, value]` tuples on a
 * backend fault rather than rejecting, so this is the shape the limiter's own
 * "treat an unreadable count as being at the cap" branch was written for.
 */
const brokenPipelineRedis = {
  pipeline() {
    const chain: Record<string, unknown> = {}
    for (const method of ['zremrangebyscore', 'zadd', 'zcard', 'pexpire'])
      chain[method] = () => chain
    chain.exec = async () => [
      [null, 1],
      [null, 1],
      [new Error('CLUSTERDOWN'), null],
      [null, 1],
    ]
    return chain
  },
  async zrem() {
    return 0
  },
} as unknown as AiRedisCompanion

async function realRedis(): Promise<AiRedisCompanion> {
  return app.container.make('redis')
}

/** The full binding, for the housekeeping commands the satellite's seam does not carry. */
async function rawRedis(): Promise<{
  exists(key: string): Promise<number>
  zcard(key: string): Promise<number>
  del(...keys: string[]): Promise<number>
}> {
  return app.container.make('redis')
}

/** The store as the provider wires it: fail-closed, through the real kernel service. */
function storeOn(redis: () => Promise<AiRedisCompanion>): AiCompanionSessionStore {
  const resilience = new ResilienceService()
  return new AiCompanionSessionStore({
    redis,
    runResilient: (options) =>
      resilience.run({
        ...options,
        policy: 'fail-closed',
        fallback: () => {
          throw new AIException(
            'companion_unavailable',
            'The companion session store is not answering.'
          )
        },
      }),
  })
}

/** The cap as the provider wires it: the same policy, on the same connection. */
function limiterOn(redis: () => Promise<AiRedisCompanion>): AiCompanionLimiter {
  const resilience = new ResilienceService()
  return new AiCompanionLimiter({
    redis,
    runResilient: (options) =>
      resilience.run({
        ...options,
        policy: 'fail-closed',
        fallback: () => {
          throw new AIException('companion_unavailable', 'The companion stream cap is unreadable.')
        },
      }),
  })
}

const healthy = () => storeOn(realRedis)
const down = () => storeOn(async () => outageRedis)

/**
 * Open a real session on real Redis and hand back everything the two sides hold.
 *
 * The lease is a real admission over the same server, because `open` takes one: P3 makes the
 * write unreachable before the cap has admitted the attach, and this tier is the one place in the
 * suite where both halves run against a real Redis.
 */
async function openReal(store: AiCompanionSessionStore) {
  const userMac = companionUserMac(MAC_KEY, TENANT, PRINCIPAL)
  const minted = mintCompanionSession(MAC_KEY, { tenantId: TENANT, userMac })
  const admission = await limiterOn(realRedis).acquire({
    tenantId: TENANT,
    userMac,
    streamId: mintCompanionStreamId(),
    cap: 8,
    leaseTtlMs: 60_000,
  })
  if (!admission.ok) throw new Error('the cap refused a lease at eight on an empty set')
  await store.open({
    tenantId: TENANT,
    sessionId: minted.sessionId,
    tokenMac: minted.tokenMac,
    owner: userMac,
    principalHash: null,
    sessionTtlMs: 60_000,
    tokenTtlMs: 30_000,
    lease: admission.lease,
  })
  return { ...minted, userMac }
}

/** Wait on the real clock. A loop of immediates starves the timers this tier depends on. */
async function until(predicate: () => boolean | Promise<boolean>, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await new Promise<void>((resolve) => setTimeout(resolve, 10))
  }
  return predicate()
}

test.group('a companion session survives Redis going away (fault injection)', (group) => {
  group.setup(async () => {
    try {
      const redis = (await app.container.make('redis')) as { ping: () => Promise<unknown> }
      await redis.ping()
      ready = true
    } catch {
      ready = false
    }
  })

  test('the phone gets a retryable refusal and its token is NOT burned', async ({ assert }) => {
    const store = healthy()
    const session = await openReal(store)
    const tokenKey = companionTokenKey(TENANT, session.sessionId, session.tokenMac)
    const raw = await rawRedis()

    try {
      // The outage arrives on the claim, which is the phone's first Redis op.
      await assert.rejects(
        () =>
          down().claimToken({
            tenantId: TENANT,
            sessionId: session.sessionId,
            tokenMac: session.tokenMac,
          }),
        /not answering/
      )

      // The whole point: nothing was spent. A store that burned first and wrote
      // second would leave this key gone and the user re-pairing.
      assert.equal(await raw.exists(tokenKey), 1, 'the outage burned the pairing token')

      // And the same POST works once the backend is back, exactly once.
      assert.isTrue(
        await store.claimToken({
          tenantId: TENANT,
          sessionId: session.sessionId,
          tokenMac: session.tokenMac,
        }),
        'the token could not be spent after recovery'
      )
      assert.isFalse(
        await store.claimToken({
          tenantId: TENANT,
          sessionId: session.sessionId,
          tokenMac: session.tokenMac,
        }),
        'the token was spendable twice'
      )
    } finally {
      await store.purgeTenant({ tenantId: TENANT })
    }
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('an outage is a typed refusal, never a kernel exception escaping the gate', async ({
    assert,
  }) => {
    // The desktop's reconcile read is the failing op on the other side. Whatever the
    // seam raised — the passthrough rethrows the raw store error while the kernel
    // service throws its own DependencyUnavailable — the gate must only ever see a
    // code it renders. A raw kernel exception here is a 500 on a live SSE.
    const error = await down()
      .read({ tenantId: TENANT, sessionId: randomUUID() })
      .then(
        () => null,
        (raised: unknown) => raised
      )

    assert.instanceOf(error, AIException)
    assert.equal((error as AIException).aiCode, 'companion_unavailable')
    assert.equal((error as AIException).httpStatus, 503)
    assert.isTrue((error as AIException).isRetryable(), 'an outage told the client not to retry')
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('a payload pub/sub never carried is still there for the reconcile read', async ({
    assert,
  }) => {
    // Delivery must not depend on the bus. If it does, a subscriber that quietly
    // detached is a lost document rather than a fifteen-second delay, and the
    // difference is invisible from inside one request.
    const store = healthy()
    const session = await openReal(store)

    try {
      const outcome = await store.attachPayload({
        tenantId: TENANT,
        sessionId: session.sessionId,
        payload: {
          mediaType: 'image/png',
          data: Buffer.from('not-a-real-png').toString('base64'),
          byteLength: 14,
          receivedAt: Date.now(),
        },
      })
      assert.equal(outcome, 'written')

      // No publish happened at all. A fresh read is the only path to the bytes.
      const record = await store.read({ tenantId: TENANT, sessionId: session.sessionId })
      assert.isNotNull(record)
      assert.isDefined(record)
      assert.equal(record?.payload?.mediaType, 'image/png')
      assert.equal(record?.rev, 1, 'the revision the client de-duplicates on did not move')
    } finally {
      await store.purgeTenant({ tenantId: TENANT })
    }
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('the cap answers an outage the same way the store does, not with a 500', async ({
    assert,
  }) => {
    // Both sides of one pairing read the same Redis. Before the cap was routed
    // through the policy seam, an outage came back a retryable 503 when the phone
    // posted and an unrendered 500 when the desktop attached a second later, because
    // the gate chain re-throws a non-AIException untouched on purpose.
    const broken = limiterOn(async () => outageRedis)
    const error = await broken
      .acquire({
        tenantId: TENANT,
        userMac: `mac-${RUN}-outage`,
        streamId: mintCompanionStreamId(),
        cap: 2,
        leaseTtlMs: 400,
      })
      .then(
        () => null,
        (raised: unknown) => raised
      )

    assert.instanceOf(error, AIException)
    assert.equal((error as AIException).aiCode, 'companion_unavailable')
    assert.equal((error as AIException).httpStatus, 503)
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('a pipeline that ANSWERED badly is still a cap refusal, not an outage', async ({
    assert,
  }) => {
    // The distinction the fix must not erase. `exec` RESOLVES on a backend fault and
    // reports per-command tuples, and an unreadable count there is read as being at
    // the cap: a fail-closed control must not admit an unbounded number of sockets
    // because it could not count. That is a different fact from no backend at all,
    // and the two carry different advice — "close a tab" versus "try again".
    const answeringBadly = limiterOn(async () => brokenPipelineRedis)
    const refused = await answeringBadly.acquire({
      tenantId: TENANT,
      userMac: `mac-${RUN}-badly`,
      streamId: mintCompanionStreamId(),
      cap: 2,
      leaseTtlMs: 400,
    })
    assert.isFalse(refused.ok, 'an unreadable count admitted a stream')
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('a lease whose release never landed still gives the slot back, on the TTL', async ({
    assert,
  }) => {
    // The teardown swallows each step, so an outage during a release leaves the
    // member in the ZSET. That is survivable ONLY because the key carries its own
    // PEXPIRE: the stream stops refreshing, the score passes, and the user's slot
    // comes back without anybody cleaning up. This asserts the fallback exists rather
    // than trusting that the release always runs.
    const real = limiterOn(realRedis)
    const broken = limiterOn(async () => outageRedis)
    const userMac = `mac-${RUN}-orphan`
    const key = companionLeaseKey(TENANT, userMac)
    const raw = await rawRedis()
    const lease = { tenantId: TENANT, userMac, cap: 1, leaseTtlMs: 400 }

    // ONE stream, retried on a dead connection, which is why its id is a local: the
    // second acquire is the same attach meeting the outage rather than a new one.
    const orphaned = mintCompanionStreamId()

    try {
      const held = await real.acquire({ ...lease, streamId: orphaned })
      assert.isTrue(held.ok)
      if (!held.ok) return

      // The release goes out on a dead connection, exactly as the runner's finally
      // would see it, and is swallowed the same way.
      const retried = await broken.acquire({ ...lease, cap: 8, streamId: orphaned }).then(
        () => 'admitted',
        () => 'refused'
      )
      assert.equal(retried, 'refused', 'a dead connection was read as a successful admission')
      assert.equal(await raw.zcard(key), 1, 'the orphaned lease is not where the fault left it')

      // Nobody refreshes it now. Redis reaps it on its own clock.
      const recovered = await until(async () => {
        const next = await real.acquire({ ...lease, streamId: mintCompanionStreamId() })
        if (next.ok) {
          await next.lease.release()
          return true
        }
        return false
      })
      assert.isTrue(recovered, 'an orphaned lease held the slot past its own TTL')
    } finally {
      await raw.del(key)
    }
  }).skip(() => !ready, 'redis not available; runs in CI')
})
