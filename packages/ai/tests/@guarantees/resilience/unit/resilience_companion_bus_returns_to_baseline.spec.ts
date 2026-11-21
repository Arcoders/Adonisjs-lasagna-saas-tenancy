import { test } from '@japa/runner'
import AiCompanionBus from '../../../../src/companion/companion_bus.js'
import {
  companionPubSub,
  type AiRedisCompanion,
  type CompanionRedis,
} from '../../../../src/runtime/redis_seam.js'

/**
 * The failure mode that takes a Redis down, pinned against a double that behaves the
 * way the real framework connection does rather than the way one would like it to.
 *
 * `@adonisjs/redis` registers a subscribe handler inside the `.then()` of the round
 * trip, so a stream that ends before its SUBSCRIBE lands can issue its UNSUBSCRIBE
 * first and then have the late continuation re-insert the handler. This double
 * reproduces exactly that: a settable delay on SUBSCRIBE, per-channel handler sets,
 * and the same "only unsubscribe when the set empties" rule.
 *
 * The assertions are about what returns to baseline, because a leak here is not a
 * crash. It is a channel this pod stays subscribed to forever, feeding a fan-out
 * nobody is listening to, and the only way to see it is to count.
 */

/** A connection double with the framework's OWN bookkeeping, including its race. */
class FakeConnection {
  readonly handlers = new Map<string, Set<(message: string) => void>>()
  readonly commands: string[] = []
  /** How long a SUBSCRIBE takes to land. Set it above the stream's life to force the race. */
  subscribeDelay = 0
  /** Make the SUBSCRIBE round trip fail, the way a connection in the wrong state does. */
  failSubscribe = false

  subscribe(
    channel: string,
    handler: (message: string) => void,
    options?: { onSubscription?: (count: number) => void; onError?: (error: unknown) => void }
  ): void {
    this.commands.push(`subscribe:${channel}`)
    const land = () => {
      if (this.failSubscribe) {
        options?.onError?.(new Error('subscriber connection is not ready'))
        return
      }
      // The framework's ordering: the handler is registered only now.
      const set = this.handlers.get(channel)
      if (set) set.add(handler)
      else this.handlers.set(channel, new Set([handler]))
      options?.onSubscription?.(this.handlers.size)
    }
    if (this.subscribeDelay === 0) land()
    else setTimeout(land, this.subscribeDelay)
  }

  async unsubscribe(channel: string, handler?: (message: string) => void): Promise<unknown> {
    this.commands.push(`unsubscribe:${channel}`)
    if (handler) {
      const set = this.handlers.get(channel)
      if (set) set.delete(handler)
      if (set && set.size !== 0) return undefined
    }
    this.handlers.delete(channel)
    return undefined
  }

  async publish(channel: string, message: string): Promise<number> {
    const set = this.handlers.get(channel)
    if (!set) return 0
    for (const handler of [...set]) handler(message)
    return set.size
  }

  /** Channels this connection believes it is subscribed to. The baseline that must return. */
  get liveChannels(): number {
    return this.handlers.size
  }
}

function makeBus(connection: FakeConnection, metrics: string[] = []) {
  return new AiCompanionBus({
    redis: async () =>
      companionPubSub({ connection: () => connection as unknown as AiRedisCompanion }),
    emitMetric: (_tenantId, outcome) => metrics.push(outcome),
  })
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

test.group('resilience: the companion bus returns to baseline', () => {
  test('fifty streams open and close, and nothing is left subscribed', async ({ assert }) => {
    const connection = new FakeConnection()
    const bus = makeBus(connection)

    for (let i = 0; i < 50; i++) {
      const attachment = await bus.attach({
        channel: `ai:cmp:ch:t1:s${i}`,
        tenantId: 't1',
        listener: () => {},
      })
      attachment.release()
      await bus.settled(`ai:cmp:ch:t1:s${i}`)
    }

    assert.equal(bus.channelCount, 0, 'the bus holds no channel')
    assert.equal(connection.liveChannels, 0, 'and neither does the connection')
  })

  test('a stream that dies before its SUBSCRIBE lands leaves nothing behind', async ({
    assert,
  }) => {
    // The race, which is the normal weather here: a phone on a tunnel and a desktop
    // that reloads. Naively, the UNSUBSCRIBE goes out first, the late continuation
    // re-inserts the handler, and that entry is permanent because the refcount is
    // already zero and no later release will ever look at it again.
    const connection = new FakeConnection()
    connection.subscribeDelay = 20
    const bus = makeBus(connection)

    for (let i = 0; i < 25; i++) {
      const channel = `ai:cmp:ch:t1:race${i}`
      const attachment = await bus.attach({ channel, tenantId: 't1', listener: () => {} })
      attachment.release() // before the 20ms subscribe has landed
    }
    await sleep(80)
    for (let i = 0; i < 25; i++) await bus.settled(`ai:cmp:ch:t1:race${i}`)
    await sleep(20)

    assert.equal(bus.channelCount, 0)
    assert.equal(
      connection.liveChannels,
      0,
      'a handler registered by a late continuation is still a subscription nobody wanted'
    )
  })

  test('a re-attach during teardown ends up subscribed, not silently deaf', async ({ assert }) => {
    // The other half of the same race, and the one that costs a user their scan
    // rather than costing the pod a socket: a reconnect fast enough to overlap its
    // own teardown must not have its SUBSCRIBE cancelled by the UNSUBSCRIBE it
    // raced. One command sequence per channel NAME is what orders them.
    const connection = new FakeConnection()
    connection.subscribeDelay = 10
    const bus = makeBus(connection)
    const channel = 'ai:cmp:ch:t1:reconnect'

    const first = await bus.attach({ channel, tenantId: 't1', listener: () => {} })
    first.release()
    const received: string[] = []
    const second = await bus.attach({
      channel,
      tenantId: 't1',
      listener: (message) => received.push(message),
    })
    await sleep(60)
    await bus.settled(channel)

    assert.equal(connection.liveChannels, 1, 'the reconnected stream is subscribed')
    await connection.publish(channel, 'payload')
    assert.deepEqual(received, ['payload'], 'and it hears what is published')

    second.release()
    await bus.settled(channel)
    await sleep(20)
    assert.equal(connection.liveChannels, 0)
    assert.equal(bus.channelCount, 0)
  })

  test('two streams on one session share a subscription and neither cuts the other off', async ({
    assert,
  }) => {
    // A user with the page open twice. Releasing one must not deafen the other: the
    // framework's own unsubscribe drops EVERY handler on a channel when it is
    // called without one, which is why the bus refcounts rather than forwarding.
    const connection = new FakeConnection()
    const bus = makeBus(connection)
    const channel = 'ai:cmp:ch:t1:shared'
    const a: string[] = []
    const b: string[] = []

    const first = await bus.attach({ channel, tenantId: 't1', listener: (m) => a.push(m) })
    const second = await bus.attach({ channel, tenantId: 't1', listener: (m) => b.push(m) })
    assert.equal(connection.commands.filter((c) => c.startsWith('subscribe:')).length, 1)

    first.release()
    await bus.settled(channel)
    await connection.publish(channel, 'still here')
    assert.deepEqual(a, [], 'the released listener is deaf immediately')
    assert.deepEqual(b, ['still here'], 'the surviving one is not')

    second.release()
    await bus.settled(channel)
    assert.equal(connection.liveChannels, 0)
  })

  test('release is idempotent and never throws, whatever the connection does', async ({
    assert,
  }) => {
    // It is called from a stream's finally, on every path including the ones that
    // are already unwinding a throw. A release that can throw there replaces the
    // real error with its own and skips whatever cleanup came after it.
    const connection = new FakeConnection()
    const bus = makeBus(connection)
    connection.unsubscribe = async () => {
      throw new Error('redis went away mid-teardown')
    }
    const attachment = await bus.attach({
      channel: 'ai:cmp:ch:t1:boom',
      tenantId: 't1',
      listener: () => {},
    })

    assert.doesNotThrow(() => attachment.release())
    assert.doesNotThrow(() => attachment.release())
    assert.doesNotThrow(() => attachment.release())
    await bus.settled('ai:cmp:ch:t1:boom')
    assert.equal(bus.channelCount, 0, 'a failed unsubscribe still frees the entry to be retried')
  })

  test('a subscribe that never lands is counted, not raised', async ({ assert }) => {
    // Correctness never depends on the channel: the stream reconciles from the
    // record on its own heartbeat. So a lost subscription is latency, and the only
    // thing that must not happen is for it to be invisible.
    const connection = new FakeConnection()
    connection.failSubscribe = true
    const metrics: string[] = []
    const bus = makeBus(connection, metrics)

    const attachment = await bus.attach({
      channel: 'ai:cmp:ch:t1:lost',
      tenantId: 't1',
      listener: () => {},
    })
    await bus.settled('ai:cmp:ch:t1:lost')

    assert.include(metrics, 'lost')
    assert.isFalse(bus.attached('ai:cmp:ch:t1:lost'))
    attachment.release()
  })

  test('a payload the reconcile read delivered is counted as such', async ({ assert }) => {
    const metrics: string[] = []
    const bus = makeBus(new FakeConnection(), metrics)
    bus.reconciled('t1')
    assert.deepEqual(metrics, ['reconciled'])
  })
})
