import { test } from '@japa/runner'
import AiRateLimiter, { resolveAiRateLimitPolicies } from '../../../../src/cost/ai_rate_limiter.js'
import {
  AI_COMPANION_RATE_LIMIT_OP,
  AI_COMPANION_TENANT_RATE_LIMIT_OP,
} from '../../../../src/config/constants.js'
import { parseCompanionSession } from '../../../../src/companion/companion_envelope.js'
import { companionSessionKey } from '../../../../src/companion/companion_session.js'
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
 * A real limiter over a recording consumer. Real, because the key shape is half the property under
 * test: the bucket has to be one the anonymous caller cannot pick, and only `aiRateLimitKey`
 * decides what that string is.
 *
 * ITS COUNTER IS PER KEY NOW, which the old fixture got away with and this one cannot. There was
 * one bucket and one global `hits`, so a count and a per-key count were the same number. P1 makes
 * the handoff consult TWO buckets, the tenant's and the session's, and a global counter would
 * charge each one the other's traffic: the second `check` of a single request would see a count of
 * two. A `Map` keyed on the real key is what the sliding window actually is.
 */
function recordingLimiter(options: { perSession?: number; perTenant?: number } = {}) {
  const keys: string[] = []
  const hits = new Map<string, number>()
  const limiter = new AiRateLimiter({
    consume: async (args) => {
      keys.push(args.key)
      const next = (hits.get(args.key) ?? 0) + 1
      hits.set(args.key, next)
      return { count: next }
    },
    policies: resolveAiRateLimitPolicies({
      companion: {
        handoffPerMinute: options.perSession ?? 5,
        handoffPerTenantPerMinute: options.perTenant ?? 50,
      },
    }),
  })
  return { limiter, keys }
}

/**
 * A limiter that refuses the very first request, for the cases about ORDER rather than arithmetic.
 *
 * It cannot be spelled `limit: 0` any more, and that is P1 rather than an inconvenience: the
 * companion ops take their policies from `resolveCompanionSettings`, whose clamp refuses anything
 * below one, because a bound of zero is a route nobody can use. A bound of one against a consumer
 * that answers two refuses on the first request and does it through the path a real deployment
 * takes.
 */
function refusingLimiter() {
  const keys: string[] = []
  const limiter = new AiRateLimiter({
    consume: async (args) => {
      keys.push(args.key)
      return { count: 2 }
    },
    policies: resolveAiRateLimitPolicies({
      companion: { handoffPerMinute: 1, handoffPerTenantPerMinute: 1 },
    }),
  })
  return { limiter, keys }
}

test.group('security: the companion handoff is bounded before it is judged', () => {
  test('the rate limit is consulted before the token is ever claimed', async ({ assert }) => {
    // A limiter that refuses its first request is what puts the limit strictly ahead of
    // everything else in the sequence.
    const { limiter, keys } = refusingLimiter()
    const harness = companionHarness({ rateLimiter: limiter })

    const opened = await openCompanionSession(harness)
    // THE RECORDER SPANS TWO BOUNDED ROUTES SINCE P3, so it has to say which one it is reporting
    // on. Opening the session above is an ATTACH, and the attach has its own per-principal bucket
    // now, so the list below would otherwise carry `ext:ai:companion_attach:...` and the assertion
    // about which bucket the HANDOFF consults first would be reading another route's traffic.
    // Clearing is the whole fix: the attach's own ordering is asserted in
    // `security_companion_attach_is_rate_bounded.spec.ts`.
    keys.length = 0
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
    // THE ASSERTION THIS FILE USED TO MAKE HERE WAS THE INVERSE OF THE PROPERTY, and it is the
    // reason the whole group is rewritten rather than extended. It read the last consumed key and
    // asserted it contained `companion_handoff:<tenant>:<sessionId>`, under the message "the bucket
    // is keyed on tenant and session, neither of which the caller picks". The session id is read
    // straight off the `x-ai-companion-session` request header, so the caller picks it on every
    // request, and a spec that asserted otherwise was pinning the defect as the guarantee. What is
    // true is what is asserted now: the FIRST bucket consulted is keyed on a constant, so the
    // refusal happens before anything the caller can vary is consulted at all.
    assert.deepEqual(
      keys,
      [`ext:ai:${AI_COMPANION_TENANT_RATE_LIMIT_OP}:${COMPANION_TENANT.id}:tenant`],
      'the tenant-wide bucket is consulted first and carries nothing the caller supplies'
    )
    assert.notInclude(
      keys.join(' '),
      opened.sessionId,
      'and the refusal lands before the session-keyed bucket is reached'
    )
    // And no audit row for it, deliberately: a row per refused request would make the
    // limiter an amplifier for database writes, which is the harm it exists to stop.
    assert.lengthOf(
      harness.audit.rows.filter((row) => row.stage === 'handoff'),
      0
    )
  })

  test('rotating the session header does not escape the bound', async ({ assert }) => {
    // THE CASE P1 EXISTS FOR, and the one no spec in this package could have contained before it,
    // because there was no bound to escape: `handoffPerMinute` was resolved, clamped,
    // boot-validated and read by nobody, so every one of these requests was admitted however many
    // there were.
    //
    // Each request carries a FRESH RANDOM session id, which is what an attacker does for free: the
    // id arrives in a header, so under the old keying every request was a virgin bucket and the
    // configured rate was unreachable by construction rather than rarely. The tenant bucket is
    // keyed on a constant, so the (n + 1)th request is refused whatever the header says.
    const perTenant = 4
    const { limiter, keys } = recordingLimiter({ perTenant, perSession: 1 })
    const harness = companionHarness({ rateLimiter: limiter })

    const statuses: number[] = []
    for (let i = 0; i < perTenant + 1; i += 1) {
      const fake = handoffContext({
        token: 'aicp1.' + 'a'.repeat(64),
        // A fresh id of the shape this package mints, different every time.
        sessionId: `ses-rotated-${i}-${'0'.repeat(8)}`,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
      statuses.push(fake.responseFacade.sentStatus ?? 0)
    }

    assert.equal(
      statuses[perTenant],
      429,
      'the request past the tenant-wide bound is refused despite a session id nobody has used'
    )
    assert.deepEqual(
      statuses.slice(0, perTenant).filter((status) => status === 429),
      [],
      'and the ones inside the bound are not refused by the limiter'
    )

    // The bound that bit is the TENANT's, which is the half a status code cannot distinguish: a
    // per-session bound of one would also have produced a 429 on request two, and did not, because
    // every request addressed a different session bucket. The key list is what tells them apart.
    const tenantKey = `ext:ai:${AI_COMPANION_TENANT_RATE_LIMIT_OP}:${COMPANION_TENANT.id}:tenant`
    assert.equal(
      keys.filter((key) => key === tenantKey).length,
      perTenant + 1,
      'every request hit the one tenant bucket'
    )
    assert.equal(
      new Set(keys.filter((key) => key.includes(`:${AI_COMPANION_RATE_LIMIT_OP}:`))).size,
      perTenant,
      'while each reached a session bucket of its own, which is exactly why that one cannot bound it'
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
