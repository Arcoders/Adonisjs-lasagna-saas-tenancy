import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import {
  COMPANION_APP_KEY,
  COMPANION_TENANT,
  attachContext,
  companionConfig,
  companionHarness,
  openCompanionSession,
} from '../../../helpers/companion_doubles.js'
import { companionLeaseKey } from '../../../../src/companion/companion_session.js'
import {
  deriveAiCompanionMacKey,
  companionUserMac,
} from '../../../../src/companion/companion_token.js'

/**
 * An attach this service refuses costs it nothing, which is `14-companion.md`'s P3 read from the
 * side an operator feels.
 *
 * THE ORDER WAS THE DEFECT AND THE IDENTITY WAS THE REASON IT COULD NOT BE FIXED. The cap's ZSET
 * member was the session id, and a session id exists only after `#openOrResume` has returned, so
 * the admission could not be taken until the session record and its pairing token had already
 * been written. An attach refused as over the cap therefore left two Redis keys behind, one of
 * them a live write capability for a stream that would never exist, and a client retrying a 429
 * minted a fresh pair every time. Both are gone because a stream has its own id now, minted before
 * anything is written, so the admission comes first and `AiCompanionSessionStore.open` takes a
 * lease it cannot be called without.
 *
 * WHAT THIS FILE CAN AND CANNOT SEE, in those words. It counts keys on the fake Redis, so it
 * observes the ABSENCE of the two writes, which is the property. It cannot observe that the lease
 * belonged to this attach rather than to another of the same principal: a brand carries
 * provenance of derivation and not of intent, which `companion_lease.ts` records as known-uncaught.
 */

const MAC_KEY = deriveAiCompanionMacKey(COMPANION_APP_KEY)
const OWNER = companionUserMac(MAC_KEY, COMPANION_TENANT.id, 'person-1')

test.group('security: an attach this service refuses writes nothing', () => {
  test('an at-cap attach leaves the store exactly as it found it', async ({ assert }) => {
    // A cap of one, filled by a session the harness opens through the real flow. The second
    // attach is the one under test: it is refused, and the only honest cost of a refusal is the
    // cap read itself.
    const harness = companionHarness({
      config: companionConfig({
        companion: { enabled: true, acknowledgeNoCompanionGate: true, maxStreamsPerUser: 1 },
      }),
    })
    await openCompanionSession(harness, { holdLease: true })

    const before = harness.redis.values.size
    const keysBefore = [...harness.redis.values.keys()]
    const fake = attachContext()
    await harness.controller.attach(fake.ctx as HttpContext)

    assert.equal(fake.responseFacade.sentStatus, 429, 'an attach over the cap is refused')
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_too_many_streams' })
    assert.equal(
      harness.redis.values.size,
      before,
      'a refused attach wrote a session record or a pairing token, which is the defect itself'
    )
    assert.deepEqual(
      [...harness.redis.values.keys()],
      keysBefore,
      'the set of string keys moved, so something was written and something else expired'
    )
  })

  test('a resume that refuses gives the slot back rather than holding it for a window', async ({
    assert,
  }) => {
    // THE LIABILITY THE NEW ORDER CREATES, which no document named and which is the reason the
    // attach carries a `try` around `#openOrResume`. Taking the admission FIRST means a resume
    // that refuses throws with a slot already held: the ZSET member's score would hold it for a
    // whole lease window, and the runner's own `finally`, which is what normally releases it, is
    // never reached because there is no stream. A desktop retrying a handle whose session has
    // expired would lock a real principal out of their own cap, three attempts at a time, for a
    // reason nothing in the deployment could explain.
    //
    // Driven through the route rather than against the limiter, because the window only exists on
    // the path between the two, and asserted on the lease SET rather than on a count the limiter
    // reports, since what would leak is a member nobody removed.
    const harness = companionHarness()
    const leaseKey = companionLeaseKey(COMPANION_TENANT.id, OWNER)

    for (let attempt = 0; attempt < 3; attempt++) {
      const fake = attachContext({ handle: `not-a-real-handle.${'a'.repeat(64)}` })
      await harness.controller.attach(fake.ctx as HttpContext)
      assert.equal(fake.responseFacade.sentStatus, 400, 'a handle that does not verify is refused')
      assert.equal(
        harness.redis.sets.get(leaseKey)?.size ?? 0,
        0,
        'the refused resume kept the slot it had taken, which is the leak the try/catch closes'
      )
    }
  })

  test('the slot it did not get is not charged to it either', async ({ assert }) => {
    // The refusal path removes its own member before returning, which is what stops a client
    // retrying a 429 from ratcheting its own count up until the lease window passes. Asserted
    // here as well as in the cap's own unit spec because this is the route a client drives.
    const harness = companionHarness({
      config: companionConfig({
        companion: { enabled: true, acknowledgeNoCompanionGate: true, maxStreamsPerUser: 1 },
      }),
    })
    await openCompanionSession(harness, { holdLease: true })
    const leaseKey = companionLeaseKey(COMPANION_TENANT.id, OWNER)
    const held = harness.redis.sets.get(leaseKey)?.size ?? 0

    for (let attempt = 0; attempt < 3; attempt++) {
      const fake = attachContext()
      await harness.controller.attach(fake.ctx as HttpContext)
      assert.equal(fake.responseFacade.sentStatus, 429)
    }

    assert.equal(
      harness.redis.sets.get(leaseKey)?.size ?? 0,
      held,
      'three refused attempts left three members behind, so the cap ratchets against its own user'
    )
  })
})
