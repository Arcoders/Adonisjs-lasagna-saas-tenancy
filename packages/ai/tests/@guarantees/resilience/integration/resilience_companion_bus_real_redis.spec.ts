import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { randomUUID } from 'node:crypto'
import AiCompanionBus from '../../../../src/companion/companion_bus.js'
import AiCompanionLimiter from '../../../../src/companion/companion_limiter.js'
import { mintCompanionStreamId } from '../../../../src/companion/companion_token.js'
import { companionLeaseKey } from '../../../../src/companion/companion_session.js'
import {
  companionPubSub,
  type AiRedisCompanion,
  type CompanionRedis,
} from '../../../../src/runtime/redis_seam.js'

/**
 * The companion bus and the stream cap against the REAL `@adonisjs/redis` binding.
 *
 * The unit tier already proves both properties against doubles, and the doubles are
 * good ones: the bus double reproduces the framework's own subscribe race, the
 * limiter double runs on a clock the spec advances. Neither can see the two things
 * that only exist out here.
 *
 * The first is that `subscribe`, `unsubscribe` and `publish` are read off a value
 * this package never imports. The seam types them structurally, so a future
 * `@adonisjs/redis` that moved `subscribe` onto a connection object instead of the
 * manager compiles exactly as well as today and fails at the first pairing. The
 * second is the clock: a lease TTL that Redis is keeping is not a number the spec
 * chose, and a `PEXPIRE` that stopped being re-armed does not show up on a fake one.
 *
 * The assertions are deliberately read off the SERVER rather than off the bus. A
 * `PUBLISH` answers with how many clients received it, so "this pod is no longer
 * subscribed" is a number Redis produces, not a count of our own bookkeeping — and
 * bookkeeping that agreed with itself while the connection stayed subscribed is
 * exactly the leak being guarded against. Every case that asserts a zero asserts the
 * one first, because a bus that never subscribed at all would satisfy the zero.
 */

/** Unique per run, so a stale key or a parallel suite can never make this look clean. */
const RUN = randomUUID().replace(/-/g, '').slice(0, 12)
const TENANT = '33333333-3333-4333-8333-333333330001'

let ready = false

function channelOf(name: string): string {
  return `ai:cmp:spec:${RUN}:${name}`
}

async function redisOf(): Promise<CompanionRedis> {
  // The hop, exactly as the provider does it. Before this the bus was handed the
  // MANAGER, whose two-argument `subscribe` dropped the landing callbacks, so this
  // file's own outcome assertions could never have seen `subscribed`.
  return companionPubSub(await app.container.make('redis'))
}

/** The full binding, for the commands a spec may issue and the satellite's seam may not. */
async function rawRedis(): Promise<{
  pttl(key: string): Promise<number>
  zcard(key: string): Promise<number>
  del(...keys: string[]): Promise<number>
}> {
  return app.container.make('redis')
}

/**
 * Wait for a condition on the real clock, never by counting turns.
 *
 * A loop of `setImmediate` starves the timers phase, so a spec written that way
 * reports "it never happened" about work that was only waiting for a timer. Every
 * wait here is a real deadline against a real backend, which is what the tier is for.
 */
async function until(predicate: () => boolean | Promise<boolean>, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await new Promise<void>((resolve) => setTimeout(resolve, 10))
  }
  return predicate()
}

function newBus(): AiCompanionBus {
  return new AiCompanionBus({ redis: redisOf })
}

test.group('the companion bus returns to baseline on real Redis (integration)', (group) => {
  group.setup(async () => {
    try {
      const redis = (await app.container.make('redis')) as { ping: () => Promise<unknown> }
      await redis.ping()
      ready = true
    } catch {
      ready = false
    }
  })

  test('a listener really receives, and the server stops counting it once released', async ({
    assert,
  }) => {
    const bus = newBus()
    const redis = await redisOf()
    const channel = channelOf('round-trip')
    const seen: string[] = []

    const attachment = await bus.attach({
      channel,
      tenantId: TENANT,
      listener: (message) => seen.push(message),
    })
    await bus.settled(channel)

    // The half that makes the zero below mean something: the subscription exists on
    // the server, and the bytes actually arrive.
    assert.equal(await redis.publish(channel, 'first'), 1, 'the server sees one receiver')
    assert.isTrue(await until(() => seen.length === 1), 'the listener never received')
    assert.deepEqual(seen, ['first'])

    attachment.release()
    await bus.settled(channel)

    assert.equal(await redis.publish(channel, 'second'), 0, 'a receiver survived the release')
    assert.deepEqual(seen, ['first'], 'a released listener still received')
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('a landed subscription reports itself as landed', async ({ assert }) => {
    // P6's mutant (a), and the only thing in the repository that can see the residue the
    // brand cannot: a `.connection()` whose `subscribe` takes three arguments and ignores
    // the third passes every compile-time check here and reproduces the defect exactly.
    //
    // No existing case in this file reads an outcome. They assert `publish` counts and
    // listener delivery, and BOTH are unaffected by the defect, because the manager
    // forwards the handler correctly and drops only the landing callbacks. So the bus
    // reported `lost` on 100 per cent of subscriptions, `subscribed` was unreachable, and
    // every assertion in this file was green throughout.
    const outcomes: string[] = []
    const bus = new AiCompanionBus({
      redis: redisOf,
      emitMetric: (_tenantId, outcome) => outcomes.push(outcome),
    })
    const channel = channelOf('reports-landing')

    const attachment = await bus.attach({
      channel,
      tenantId: TENANT,
      listener: () => {},
    })
    await bus.settled(channel)

    assert.deepEqual(
      outcomes,
      ['subscribed'],
      'the bus did not report a landed subscription; a `lost` here means the object it ' +
        'subscribed through dropped the landing callbacks'
    )
    assert.isTrue(bus.attached(channel), 'the bus does not believe it is attached')

    attachment.release()
    await bus.settled(channel)
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('fifty streams open and close, and no channel is left with a receiver', async ({
    assert,
  }) => {
    const bus = newBus()
    const redis = await redisOf()
    const channels = Array.from({ length: 50 }, (_, i) => channelOf(`fifty-${i}`))

    const attachments = await Promise.all(
      channels.map((channel) => bus.attach({ channel, tenantId: TENANT, listener: () => {} }))
    )
    await Promise.all(channels.map((channel) => bus.settled(channel)))

    // Anti-vacuity, and it is not decoration: a bus that quietly failed to subscribe
    // fifty times would sail through the baseline assertion below.
    const whileOpen = await Promise.all(channels.map((c) => redis.publish(c, 'open')))
    assert.deepEqual(
      whileOpen.filter((count) => count !== 1),
      [],
      'a channel had no receiver while its stream was open'
    )

    for (const attachment of attachments) attachment.release()
    await Promise.all(channels.map((channel) => bus.settled(channel)))

    const afterClose = await Promise.all(channels.map((c) => redis.publish(c, 'closed')))
    assert.deepEqual(
      afterClose.filter((count) => count !== 0),
      [],
      'a channel still had a receiver after every stream closed'
    )
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('two streams on one session are ONE subscription, and one leaving keeps the other', async ({
    assert,
  }) => {
    const bus = newBus()
    const redis = await redisOf()
    const channel = channelOf('shared')
    const first: string[] = []
    const second: string[] = []

    const a = await bus.attach({
      channel,
      tenantId: TENANT,
      listener: (m) => first.push(m),
    })
    const b = await bus.attach({
      channel,
      tenantId: TENANT,
      listener: (m) => second.push(m),
    })
    await bus.settled(channel)

    // One connection, two listeners. The fan-out is this package's; the subscription
    // is the framework's, and there must only ever be one of it per channel.
    assert.equal(await redis.publish(channel, 'both'), 1, 'two listeners opened two subscriptions')
    assert.isTrue(await until(() => first.length === 1 && second.length === 1))

    a.release()
    await bus.settled(channel)

    assert.equal(await redis.publish(channel, 'one'), 1, 'releasing one deafened the other')
    assert.isTrue(await until(() => second.length === 2))
    assert.lengthOf(first, 1, 'a released listener kept receiving')

    b.release()
    await bus.settled(channel)
    assert.equal(await redis.publish(channel, 'none'), 0)
  }).skip(() => !ready, 'redis not available; runs in CI')
})

test.group('the companion stream cap on real Redis (integration)', (group) => {
  group.setup(async () => {
    try {
      const redis = (await app.container.make('redis')) as { ping: () => Promise<unknown> }
      await redis.ping()
      ready = true
    } catch {
      ready = false
    }
  })

  test('a lease nobody refreshes expires on Redis own clock and gives the slot back', async ({
    assert,
  }) => {
    const limiter = new AiCompanionLimiter({ redis: redisOf })
    const raw = await rawRedis()
    const userMac = `mac-${RUN}-expiry`
    const key = companionLeaseKey(TENANT, userMac)
    const lease = { tenantId: TENANT, userMac, cap: 1, leaseTtlMs: 400 }

    try {
      const first = await limiter.acquire({ ...lease, streamId: mintCompanionStreamId() })
      assert.isTrue(first.ok)

      const second = await limiter.acquire({ ...lease, streamId: mintCompanionStreamId() })
      assert.isFalse(second.ok, 'the cap admitted a second stream')

      // Waiting for the SERVER to drop it, on the server's clock. The unit spec can
      // only prove the ZREMRANGEBYSCORE arithmetic; this proves the score really is
      // in the units Redis is comparing against.
      const admitted = await until(async () => {
        const third = await limiter.acquire({ ...lease, streamId: mintCompanionStreamId() })
        if (third.ok) {
          await third.lease.release()
          return true
        }
        return false
      })
      assert.isTrue(admitted, 'the slot never came back after the lease window')
    } finally {
      await raw.del(key)
    }
  }).skip(() => !ready, 'redis not available; runs in CI')

  test('a refreshed lease keeps its own key alive, so the cap does not quietly stop existing', async ({
    assert,
  }) => {
    const limiter = new AiCompanionLimiter({ redis: redisOf })
    const raw = await rawRedis()
    const userMac = `mac-${RUN}-refresh`
    const key = companionLeaseKey(TENANT, userMac)
    const leaseTtlMs = 400

    try {
      const held = await limiter.acquire({
        tenantId: TENANT,
        userMac,
        streamId: mintCompanionStreamId(),
        cap: 1,
        leaseTtlMs,
      })
      assert.isTrue(held.ok)
      if (!held.ok) return

      // Heartbeat past the original window. `ZADD` against a live key leaves that
      // key's TTL exactly where it was, so a refresh that lost its `PEXPIRE` lets
      // Redis drop the whole set while the stream is still live — and the cap stops
      // existing one lease window after the last acquire, silently.
      const stopAt = Date.now() + leaseTtlMs * 2
      while (Date.now() < stopAt) {
        await held.lease.refresh()
        await new Promise<void>((resolve) => setTimeout(resolve, leaseTtlMs / 4))
      }

      assert.isAbove(await raw.pttl(key), 0, 'the lease key lost its TTL and would never expire')
      assert.equal(await raw.zcard(key), 1, 'the refreshed lease is no longer in the set')

      const refused = await limiter.acquire({
        tenantId: TENANT,
        userMac,
        streamId: mintCompanionStreamId(),
        cap: 1,
        leaseTtlMs,
      })
      assert.isFalse(refused.ok, 'the cap stopped counting a stream that is still refreshing')

      await held.lease.release()
      assert.equal(await raw.zcard(key), 0, 'release did not give the slot back')
    } finally {
      await raw.del(key)
    }
  }).skip(() => !ready, 'redis not available; runs in CI')
})
