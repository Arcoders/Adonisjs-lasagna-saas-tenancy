import { test } from '@japa/runner'
import AiRateLimiter from '../../../../src/services/ai_rate_limiter.js'
import { AI_COMPANION_RATE_LIMIT_OP } from '../../../../src/config/constants.js'
import { parseCompanionSession } from '../../../../src/gateway/companion_envelope.js'
import { companionSessionKey } from '../../../../src/services/companion_session.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import {
  COMPANION_TENANT,
  NOT_AN_IMAGE_BASE64,
  PNG_BASE64,
  companionConfig,
  companionHarness,
  handoffContext,
  openCompanionSession,
} from '../../../helpers/companion_doubles.js'

/**
 * The phone's handoff is the only route this package mounts that an anonymous
 * caller can reach, and this file is the sequence that makes that acceptable.
 *
 * Order is the whole subject. Three of the four properties below are about WHEN
 * something runs rather than whether it runs at all, and every one of them was a
 * finding against the first design:
 *
 * The rate limit runs before the token is judged, because the token-invalid guard is
 * the detection control the whole query-string-hop argument rests on, and an alarm an
 * anonymous caller can hold down permanently is not a detection control.
 *
 * The burn runs before the host's own hook, because a hook is a lookup the deployment
 * wrote, and running it for a caller who presented no valid capability hands that
 * caller an amplifier pointed at the deployment's own database.
 *
 * The bytes are read before the declared content type is believed, because a declared
 * type is whatever the client typed.
 */

/**
 * A real limiter over a recording consumer. Real, because the key shape is half the
 * property under test: the bucket has to be one the anonymous caller cannot pick,
 * and only `aiRateLimitKey` decides what that string is.
 */
function recordingLimiter(options: { limit?: number } = {}) {
  const keys: string[] = []
  let hits = 0
  const limiter = new AiRateLimiter({
    consume: async (args) => {
      keys.push(args.key)
      return { count: ++hits }
    },
    policy: { limit: options.limit ?? 5, windowSeconds: 60 },
  })
  return { limiter, keys }
}

test.group('security: the companion handoff is bounded before it is judged', () => {
  test('the rate limit is consulted before the token is ever claimed', async ({ assert }) => {
    // A limit of zero refuses the first hit, which is what puts the limiter strictly
    // ahead of everything else in the sequence.
    const { limiter, keys } = recordingLimiter({ limit: 0 })
    const harness = companionHarness({ rateLimiter: limiter })

    const opened = await openCompanionSession(harness)
    const before = harness.redis.values.size
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 429, 'a limited handoff is refused')
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'rate_limited' })
    // The token is still there. If the claim ran first, a caller being rate-limited
    // could still burn somebody's pairing token by flooding, which turns a bounded
    // nuisance into a way to break every pairing in flight.
    assert.equal(
      harness.redis.values.size,
      before,
      'a rate-limited handoff must not have burned the token'
    )
    assert.include(
      keys.at(-1) ?? '',
      `${AI_COMPANION_RATE_LIMIT_OP}:${COMPANION_TENANT.id}:${opened.sessionId}`,
      'the bucket is keyed on tenant and session, neither of which the caller picks'
    )
    // And no audit row for it, deliberately: a row per refused request would make the
    // limiter an amplifier for database writes, which is the harm it exists to stop.
    assert.lengthOf(
      harness.audit.rows.filter((row) => row.stage === 'handoff'),
      0
    )
  })

  test('a malformed header is refused without touching the store or the limiter', async ({
    assert,
  }) => {
    const { limiter, keys } = recordingLimiter()
    const harness = companionHarness({ rateLimiter: limiter })

    const fake = handoffContext({ token: 'not-a-companion-token', sessionId: 'ses', data: 'x' })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 403)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_token_invalid' })
    // The cheapest possible refusal, and deliberately not a guard trip: a header of
    // the wrong SHAPE is not "a token that did not resolve", and counting it would
    // let anyone raise the detection signal for free.
    assert.lengthOf(keys, 0, 'a malformed header costs no limiter round trip')
  })

  test('a session id carrying a key separator never reaches a key', async ({ assert }) => {
    // Every companion key is `prefix:tenant:session[:mac]`, colon-delimited. A caller
    // who could put a colon in the session id would be choosing which key family the
    // request addresses, which is the class of bug tenant segmentation exists to stop.
    // The bound also refuses an id longer than anything this package mints, so a long
    // string never reaches a MAC.
    const harness = companionHarness()
    for (const sessionId of ['ses:1', 'a'.repeat(65), 'ses 1', '../x']) {
      const fake = handoffContext({
        token: 'aicp1.' + 'a'.repeat(64),
        sessionId,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
      assert.equal(fake.responseFacade.sentStatus, 403, `should refuse: ${sessionId}`)
    }
    // The STORE is what proves it, not the status. A session id that got as far as the
    // token claim would be refused with the same 403 by the burn finding no key, so a
    // spec reading the status alone stays green with the character check deleted.
    assert.deepEqual(
      harness.redis.commands,
      [],
      'a session id that fails its shape must never reach a key'
    )
  })
})

test.group('security: a store that is not answering is a typed refusal', () => {
  test('a Redis outage during a handoff is companion_unavailable, never a 500', async ({
    assert,
  }) => {
    // The seam in front of the store throws two different things depending on which
    // runner is wired: the kernel's own DependencyUnavailableException under a
    // fail-closed policy, or the raw driver error through the local passthrough. The
    // store maps both, so a host never receives an exception the AI gate chain does
    // not know how to render.
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    harness.redis.down = true

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 503)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_unavailable' })
    // Retryable, and it means it: the token was never burned, so the same POST
    // succeeds once Redis comes back rather than costing the user a re-pair.
    harness.redis.down = false
    const retry = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(retry.ctx)
    assert.equal(retry.responseFacade.sentStatus, 202)
  })
})

test.group('security: the host hook runs after the fence, with the session in hand', () => {
  test('the hook is given the session it is being asked about, and only after the burn', async ({
    assert,
  }) => {
    const seen: { sessionId: string; principalHash: string | null; mediaType: string }[] = []
    const config = companionConfig({
      companion: {
        enabled: true,
        authorizeHandoff: (options) => {
          seen.push({
            sessionId: options.sessionId,
            principalHash: options.principalHash,
            mediaType: options.mediaType,
          })
          return true
        },
      },
    } as Partial<AiConfig>)
    const harness = companionHarness({ config })
    const opened = await openCompanionSession(harness)

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 202)
    assert.lengthOf(seen, 1, 'the hook ran exactly once')
    assert.equal(seen[0]!.sessionId, opened.sessionId)
    // The principal hash comes off the RECORD, which is only knowable because the
    // session was read first. The first design ran the hook before the read and
    // handed it a session id nobody had looked up, so a host could not authorize
    // against the owner even though the parameter name invited them to try.
    assert.isString(seen[0]!.principalHash)
    assert.equal(seen[0]!.mediaType, 'image/png', 'the hook sees the DETECTED type')
  })

  test('a hook that never answers is a deny, not a 500', async ({ assert }) => {
    const config = companionConfig({
      companion: {
        enabled: true,
        authorizeHandoff: () => new Promise<boolean>(() => {}),
      },
    } as Partial<AiConfig>)
    // The injected runner is what imposes the deadline in production; here it stands
    // in for one that has already expired, which is the state the controller has to
    // survive without turning a policy decision into a bug report.
    const harness = companionHarness({ config, runExtensionThrows: true })
    const opened = await openCompanionSession(harness)

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 403)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_denied' })
  })

  test('a hook that refuses leaves no payload on the session', async ({ assert }) => {
    const config = companionConfig({
      companion: { enabled: true, authorizeHandoff: () => false },
    } as Partial<AiConfig>)
    const harness = companionHarness({ config })
    const opened = await openCompanionSession(harness)

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    const stored = parseCompanionSession(
      harness.redis.values.get(companionSessionKey(COMPANION_TENANT.id, opened.sessionId)) ?? null
    )
    assert.isNotNull(stored)
    assert.isNull(stored!.payload, 'a refused handoff writes nothing')
    assert.equal(stored!.rev, 0)
  })
})

test.group('security: the bytes decide the media type, never the header', () => {
  test('what is stored is what the leading bytes are', async ({ assert }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
      contentType: 'application/json',
    })
    await harness.controller.handoff(fake.ctx)

    const stored = parseCompanionSession(
      harness.redis.values.get(companionSessionKey(COMPANION_TENANT.id, opened.sessionId)) ?? null
    )
    assert.equal(stored!.payload!.mediaType, 'image/png')
    assert.equal(stored!.rev, 1, 'a landed payload bumps the revision the client de-dupes on')
  })

  test('a session that merely expired is not counted as an erasure', async ({ assert }) => {
    // `tombstoned` is the one label on this family an auditor might act on: it says an
    // erasure had already swept the session. A handoff arriving after an ordinary TTL
    // expiry is a timed-out scan, not that, and it reaches the operator as `refused`
    // like every other refusal.
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    // Take the record out from under the write the way an expiry would, leaving the
    // token spendable so the handoff gets as far as the write.
    harness.redis.values.delete(companionSessionKey(COMPANION_TENANT.id, opened.sessionId))
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
      contentType: 'image/png',
    })
    await harness.controller.handoff(fake.ctx)

    const payloadMetrics = harness.metrics
      .filter((metric) => metric.name.startsWith('ai_companion_payloads_'))
      .map((metric) => metric.name)
    assert.notInclude(payloadMetrics, 'ai_companion_payloads_tombstoned')
    assert.include(payloadMetrics, 'ai_companion_payloads_refused')
  })

  test('a declared type that disagrees with the bytes is refused', async ({ assert }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
      contentType: 'image/jpeg',
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 415)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_payload_unsupported' })
  })

  test('bytes that match no signature are refused whatever the header says', async ({ assert }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: NOT_AN_IMAGE_BASE64,
      contentType: 'image/png',
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 415)
  })

  test('an over-length payload is refused on its declared length, before it is decoded', async ({
    assert,
  }) => {
    const harness = companionHarness({
      config: companionConfig({
        companion: { enabled: true, acknowledgeNoCompanionGate: true, payloadMaxBytes: 32 },
      } as Partial<AiConfig>),
    })
    const opened = await openCompanionSession(harness)
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 413)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_payload_too_large' })
  })

  test('an accepted-types list narrows what a detected format may be', async ({ assert }) => {
    const harness = companionHarness({
      config: companionConfig({
        companion: {
          enabled: true,
          acknowledgeNoCompanionGate: true,
          acceptedMediaTypes: ['image/jpeg'],
        },
      } as Partial<AiConfig>),
    })
    const opened = await openCompanionSession(harness)
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    // The bytes really are a PNG and a PNG really is a format this package can name.
    // What refuses it is the deployment's own list, which is the point of having one.
    assert.equal(fake.responseFacade.sentStatus, 415)
  })
})

test.group('security: every handoff leaves a row', () => {
  test('an accepted handoff and a refused one are two different rows', async ({ assert }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)

    const good = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(good.ctx)

    const replay = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(replay.ctx)

    const handoffRows = harness.audit.rows.filter((row) => row.stage === 'handoff')
    assert.lengthOf(handoffRows, 2)
    assert.deepInclude(handoffRows[0]!, {
      outcome: 'completed',
      reason: null,
      mediaType: 'image/png',
      rev: 1,
    })
    // The replay lost the burn, and the row says which refusal it was rather than
    // leaving an operator to infer it from a status code they cannot see later.
    assert.deepInclude(handoffRows[1]!, {
      outcome: 'failed_preflight',
      reason: 'companion_token_invalid',
    })
    // Both rows carry the same session hash, which is what lets the three stories of
    // one handoff be joined once the Redis state is gone.
    assert.equal(handoffRows[0]!.sessionHash, handoffRows[1]!.sessionHash)
    // And neither carries a principal: the phone has none, and inventing one would
    // attribute an anonymous request to a person.
    assert.isNull(handoffRows[0]!.principalHash)
  })
})
