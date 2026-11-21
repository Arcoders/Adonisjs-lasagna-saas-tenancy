import { test } from '@japa/runner'
import AiCompanionBus from '../../../../src/companion/companion_bus.js'
import { companionPubSub } from '../../../../src/runtime/redis_seam.js'
import { FakeCompanionRedis, FakeCompanionConnection } from '../../../helpers/companion_doubles.js'

/**
 * P6's mutant (c), and the reason it is worth a file of its own.
 *
 * `14-companion.md` observes that the unit tier was "structurally incapable of exhibiting this
 * class", and it was right for a reason that had nothing to do with the bus. `FakeCompanionRedis`
 * offered a THREE-argument `subscribe` and called `options?.onSubscription?.(set.size)`, so every
 * unit bus spec in the package observed a `subscribed` outcome that production could not produce.
 * The real `RedisManager.subscribe(channel, handler)` takes two arguments and drops a third in
 * silence; the landing callbacks live on `AbstractConnection`. So the double was not merely
 * inaccurate, it was modelling the repaired world while production was broken, and no spec
 * anywhere could tell.
 *
 * A two-parameter function is assignable to the seam's three-parameter signature, and the seam's
 * third parameter is optional besides, so the compiler cannot tell these two objects apart. The
 * only thing that can is a double that models BOTH, which is what the split is for, and this file
 * is what stops the split being quietly undone. The arity assertion is safe here for exactly the
 * one reason it was refused at boot, where reading `subscribe.length` off `@adonisjs/redis` would
 * have refused every companion process the day upstream wrote `options = {}`: this function is
 * ours.
 *
 * WHAT THIS DOES NOT ASSERT, and the omission is deliberate rather than an oversight. The
 * end-to-end negative, a bus bound to the manager reporting `lost`, costs
 * `AI_COMPANION_SUBSCRIBE_TIMEOUT_MS`, which is five seconds of every suite run, and the brand
 * makes that binding a compile error anyway. The pair below is the same fact measured one layer
 * down and instantly: the manager drops the third argument, the connection honours it. P6's real
 * residue, a `.connection()` whose `subscribe` takes three arguments and ignores the third, is
 * visible only against a live server and is known-uncaught.
 */

/** Let the queued microtask that models the round trip's continuation run. */
async function settle(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

test.group('the companion bus double matches its production binding', () => {
  test('the manager double takes two arguments, as RedisManager.subscribe does', ({ assert }) => {
    assert.equal(
      FakeCompanionRedis.prototype.subscribe.length,
      2,
      'the manager double must take the arity the real manager takes; a third parameter here is ' +
        'the double modelling a landing report production cannot send'
    )
  })

  test('the connection double takes three, as AbstractConnection.subscribe does', ({ assert }) => {
    assert.equal(
      FakeCompanionConnection.prototype.subscribe.length,
      3,
      'the connection double must be able to receive the landing callbacks, or the hop buys nothing'
    )
  })

  test('the manager SILENTLY drops a third argument, which is the defect itself', async ({
    assert,
  }) => {
    const manager = new FakeCompanionRedis()
    let landed: number | null = null
    let failed = false

    // Called the way the bus calls it, past the arity, which is what the compiler permits and
    // what production did for the whole life of this feature.
    const asThreeArg = manager.subscribe as unknown as (
      channel: string,
      handler: (message: string) => void,
      options: { onSubscription(count: number): void; onError(error: unknown): void }
    ) => void
    asThreeArg.call(manager, 'ai:cmp:spec:drops', () => {}, {
      onSubscription: (count) => {
        landed = count
      },
      onError: () => {
        failed = true
      },
    })
    await settle()

    assert.isNull(
      landed,
      'the manager double reported a landing. The real manager cannot, so a double that does ' +
        'makes every bus spec observe an outcome production is incapable of producing'
    )
    assert.isFalse(failed, 'nor does it report an error; it drops the argument in silence')
    // Anti-vacuity: the handler still LANDS, which is why delivery worked throughout and why
    // nothing but the outcome metric could ever have noticed.
    assert.equal(
      manager.handlers.get('ai:cmp:spec:drops')?.size,
      1,
      'the handler should still be registered; if it is not, this case is passing for the wrong ' +
        'reason and says nothing about the dropped argument'
    )
  })

  test('the connection HONOURS it, so the hop is what buys the landing report', async ({
    assert,
  }) => {
    const manager = new FakeCompanionRedis()
    const connection = manager.connection()
    let landed: number | null = null

    connection.subscribe('ai:cmp:spec:honours', () => {}, {
      onSubscription: (count) => {
        landed = count
      },
      onError: () => {},
    })
    await settle()

    assert.equal(landed, 1, 'the connection did not report its landing, so the hop bought nothing')
  })

  test('a bus minted through the hop reports subscribed', async ({ assert }) => {
    const manager = new FakeCompanionRedis()
    const outcomes: string[] = []
    const bus = new AiCompanionBus({
      redis: async () => companionPubSub(manager),
      emitMetric: (_tenantId, outcome) => outcomes.push(outcome),
    })
    const channel = 'ai:cmp:spec:minted'

    const attachment = await bus.attach({ channel, tenantId: 't1', listener: () => {} })
    await bus.settled(channel)

    assert.deepEqual(
      outcomes,
      ['subscribed'],
      'the bus did not report a landed subscription through the mint, which is the whole ' +
        'behavioural claim P6 makes'
    )
    assert.isTrue(bus.attached(channel), 'the bus does not believe it is attached')

    attachment.release()
    await bus.settled(channel)
  })

  test('and the published message still reaches a listener subscribed through the hop', async ({
    assert,
  }) => {
    const manager = new FakeCompanionRedis()
    const bus = new AiCompanionBus({ redis: async () => companionPubSub(manager) })
    const channel = 'ai:cmp:spec:delivers'
    const seen: string[] = []

    const attachment = await bus.attach({
      channel,
      tenantId: 't1',
      listener: (message) => seen.push(message),
    })
    await bus.settled(channel)

    // The manager and the connection share one handler map, which is what the real pair does:
    // one multiplexed subscriber connection behind a manager that forwards. A split that did not
    // share it would pass every assertion above and deliver nothing.
    await manager.publish(channel, 'hello')
    assert.deepEqual(seen, ['hello'], 'a listener subscribed through the hop did not receive')

    attachment.release()
    await bus.settled(channel)
  })
})
