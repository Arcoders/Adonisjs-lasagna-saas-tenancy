import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import AiRateLimiter, { resolveAiRateLimitPolicies } from '../../../../src/cost/ai_rate_limiter.js'
import { AI_COMPANION_ATTACH_RATE_LIMIT_OP } from '../../../../src/config/constants.js'
import {
  COMPANION_APP_KEY,
  COMPANION_TENANT,
  attachContext,
  companionConfig,
  companionHarness,
} from '../../../helpers/companion_doubles.js'
import {
  companionUserMac,
  deriveAiCompanionMacKey,
} from '../../../../src/companion/companion_token.js'

/**
 * The attach's own rate bound, which is the half of `14-companion.md`'s P3 that is a rate rather
 * than a type, and is declared an honest weak mechanism in those words.
 *
 * WHAT THE CAP CANNOT DO. `maxStreamsPerUser` counts streams a principal HOLDS, and the lease
 * comes back the instant a stream ends, so open-hang-up-open is never over the cap and is admitted
 * every time. Each admitted attach leaves a session record living out its own `sessionTtlMs`
 * whether anybody reads it or not. The cap bounds sockets; this bounds the rate records are
 * created at, and the two are not substitutes.
 *
 * THE BUCKET IS THE OTHER HALF OF THE PROPERTY, and it is why these cases drive a real
 * `AiRateLimiter` over a recording consumer rather than a stub. A bound is only a bound if its key
 * is one the caller cannot vary: the handoff's per-session bucket is keyed on a request header,
 * which is P1's own declared residue, and this one is keyed on a MAC over the tenant and the
 * principal computed from the host's APP_KEY. Only `aiRateLimitKey` and `principalFingerprint`
 * decide that string, so only a real limiter can be asked about it.
 */

const MAC_KEY = deriveAiCompanionMacKey(COMPANION_APP_KEY)
const OWNER = companionUserMac(MAC_KEY, COMPANION_TENANT.id, 'person-1')

/** A real limiter over a per-key recording consumer, bounded at `attachPerUserPerMinute`. */
function recordingLimiter(attachPerUserPerMinute: number) {
  const keys: string[] = []
  const hits = new Map<string, number>()
  const limiter = new AiRateLimiter({
    consume: async (args) => {
      keys.push(args.key)
      const next = (hits.get(args.key) ?? 0) + 1
      hits.set(args.key, next)
      return { count: next }
    },
    policies: resolveAiRateLimitPolicies({ companion: { attachPerUserPerMinute } }),
  })
  return { limiter, keys }
}

function harnessWith(limiter: AiRateLimiter) {
  return companionHarness({
    rateLimiter: limiter,
    config: companionConfig({
      companion: { enabled: true, acknowledgeNoCompanionGate: true, maxStreamsPerUser: 8 },
    }),
  })
}

test.group('security: the companion attach is rate bounded per principal', () => {
  test('the attach over the bound is refused, and the one at it is not', async ({ assert }) => {
    // A bound of two, so the third attach is the one over it. The cap is eight and every stream
    // here hangs up, so nothing in this case is refused by the cap: what refuses the third is the
    // rate.
    const { limiter } = recordingLimiter(2)
    const harness = harnessWith(limiter)

    for (const attempt of [1, 2]) {
      const fake = attachContext()
      const running = harness.controller.attach(fake.ctx as HttpContext)
      await new Promise<void>((resolve) => setImmediate(resolve))
      fake.rawRequest.emitClose()
      await running
      assert.equal(
        fake.responseFacade.sentStatus,
        undefined,
        `attach ${attempt} is within the bound and must stream rather than refuse`
      )
    }

    const over = attachContext()
    await harness.controller.attach(over.ctx as HttpContext)
    assert.equal(over.responseFacade.sentStatus, 429, 'the attach past the bound is not refused')
    assert.deepEqual(over.responseFacade.sentBody, { error: 'rate_limited' })
  })

  test('the bucket is keyed on a MAC the caller cannot produce', async ({ assert }) => {
    // THE WHOLE DIFFERENCE FROM THE HANDOFF'S PER-SESSION BUCKET. That one is keyed on the session
    // id presented in a header, so N rotations are N virgin buckets, which P1 records as the
    // residue it tolerates because the tenant-wide bucket is consulted first. There is no header
    // here: the key segment is `companionUserMac`, an HMAC over the tenant and the principal keyed
    // with the host's APP_KEY, so a caller can neither choose it nor compute it.
    const { limiter, keys } = recordingLimiter(50)
    const harness = harnessWith(limiter)

    const fake = attachContext()
    const running = harness.controller.attach(fake.ctx as HttpContext)
    await new Promise<void>((resolve) => setImmediate(resolve))
    fake.rawRequest.emitClose()
    await running

    assert.deepEqual(
      keys,
      [`ext:ai:${AI_COMPANION_ATTACH_RATE_LIMIT_OP}:${COMPANION_TENANT.id}:${OWNER}`],
      'the attach consulted a bucket that is not the per-principal one'
    )
  })

  test('the refusal happens before anything is written', async ({ assert }) => {
    // The bound is a gate-chain stage and the session write is inside `perform`, so a refused
    // attach costs no Redis key at all: not the record, not the pairing token, and not the cap
    // read either. A bound that let the write happen first would be an amplifier rather than a
    // bound, which is the same argument the handoff's own ordering rests on.
    const { limiter, keys } = recordingLimiter(1)
    const harness = harnessWith(limiter)
    const first = attachContext()
    const running = harness.controller.attach(first.ctx as HttpContext)
    await new Promise<void>((resolve) => setImmediate(resolve))
    first.rawRequest.emitClose()
    await running
    const before = harness.redis.values.size

    const refused = attachContext()
    await harness.controller.attach(refused.ctx as HttpContext)

    assert.equal(refused.responseFacade.sentStatus, 429)
    assert.equal(
      harness.redis.values.size,
      before,
      'a rate-limited attach wrote a session record or a token'
    )
    assert.equal(keys.length, 2, 'the bound was consulted once per attach and no more')
  })
})
