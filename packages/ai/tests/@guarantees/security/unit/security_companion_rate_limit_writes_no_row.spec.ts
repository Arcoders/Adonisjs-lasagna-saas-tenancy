import { test } from '@japa/runner'
import AiRateLimiter, { resolveAiRateLimitPolicies } from '../../../../src/cost/ai_rate_limiter.js'
import { aiCompanionPayloadMetric } from '../../../../src/config/constants.js'
import {
  FakeCompanionRedis,
  PNG_BASE64,
  companionHarness,
  handoffContext,
  openCompanionSession,
  settleTurns,
} from '../../../helpers/companion_doubles.js'

/**
 * A flood on the anonymous handoff costs this deployment nothing, and that property is now a
 * table entry rather than the position of a `return`.
 *
 * WHY THIS FILE EXISTS WHEN A CASE ALREADY ASSERTED IT. `security_companion_handoff_is_bounded`
 * asserts no `handoff` audit row on a limited request, and it was green for a reason that had
 * nothing to do with anybody deciding it: the rate-limit refusal was caught by its own `try` and
 * `return`ed four lines before the block that writes the row. Any tidy merging the two `try`
 * blocks, which is exactly what unifying the exits is, would have routed it into the audit writer
 * and turned the limiter into the database-write amplifier it exists to prevent. The property
 * survives because `COMPANION_REFUSAL_DISPOSITION` puts `rate_limited` in `'render+count'`, and
 * what this file asserts is the TABLE: that the one merged exit still writes nothing for it.
 *
 * It is the witness for mutant (a) of D8-I4. Point `rate_limited` at `'render+count+audit'` and
 * every case here goes red; nothing else in the suite does.
 *
 * `rate_limit_unavailable` gets its own case for a reason the codes' own statuses carry: it is a
 * 503 and `rate_limited` is a 429, so they are different incidents to an operator, and a limiter
 * backend that is DOWN is the state in which a per-refusal row would be written at the full rate
 * of incoming traffic with nothing holding it back. The amplifier is worse on that arm, not
 * better, which is why both are in the same zone.
 */

/**
 * A real limiter over a consumer that refuses everything. The key shape is not the subject here.
 *
 * IT REFUSES THROUGH A CONFIGURED BOUND NOW, which is P1 changing what this fixture can say. It
 * used to pass `policy: { limit: 0 }`, and a limit of zero is no longer expressible: the companion
 * ops read their policies from `resolveCompanionSettings`, whose clamp refuses anything below one,
 * because a bound of zero means a route nobody can use. So the bound is one and the consumer
 * answers two, which refuses on the first request and does it through exactly the path a real
 * deployment takes. The refusal lands on the TENANT bucket, since the handoff consults that one
 * first.
 */
function limiterThatRefuses(): AiRateLimiter {
  return new AiRateLimiter({
    consume: async () => ({ count: 2 }),
    policies: resolveAiRateLimitPolicies({
      companion: { handoffPerMinute: 1, handoffPerTenantPerMinute: 1 },
    }),
  })
}

/** A real limiter whose backend is not answering, which is the 503 arm. */
function limiterThatIsDown(): AiRateLimiter {
  return new AiRateLimiter({
    consume: async () => {
      throw new Error('the rate limiter backend is not answering')
    },
    policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 5, windowSeconds: 60 } }),
  })
}

test.group('security: a rate-limited handoff writes no audit row', () => {
  test('the refusal renders, counts, and appends nothing', async ({ assert }) => {
    const harness = companionHarness({ rateLimiter: limiterThatRefuses() })
    const opened = await openCompanionSession(harness)
    const before = harness.audit.rows.length

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)
    await settleTurns()

    assert.equal(fake.responseFacade.sentStatus, 429)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'rate_limited' })
    // The counter MOVES. That is the middle zone's whole reason for existing: with two zones
    // this refusal had to choose between the signal an operator watches and the write
    // amplifier, and the review measured that choice as worse than either.
    assert.include(
      harness.metrics.map((metric) => metric.name),
      aiCompanionPayloadMetric('refused'),
      'the refusal is counted; what it must not do is write'
    )
    assert.lengthOf(
      harness.audit.rows.filter((row) => row.stage === 'handoff'),
      0,
      'a row per refused request turns the limiter into an amplifier for database writes, ' +
        'which is the exact harm bounding this endpoint exists to prevent'
    )
    assert.equal(harness.audit.rows.length, before, 'and no row of any other stage either')
  })

  test('a limiter whose backend is down writes no row either', async ({ assert }) => {
    // THE OUTAGE ARRIVES AFTER A SESSION EXISTS, and that sequencing is P3 rather than a
    // convenience. The attach is rate bounded too now, and its limiter is fail-closed, so a
    // process whose limiter backend is down cannot open a companion session at all: this case
    // opens one over a healthy limiter on the SAME Redis and then hands the handoff a controller
    // whose limiter is down, which is what a real outage looks like from the phone's side.
    const redis = new FakeCompanionRedis()
    const opened = await openCompanionSession(companionHarness({ redis }))
    const harness = companionHarness({ rateLimiter: limiterThatIsDown(), redis })

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)
    await settleTurns()

    assert.equal(fake.responseFacade.sentStatus, 503)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'rate_limit_unavailable' })
    assert.lengthOf(
      harness.audit.rows.filter((row) => row.stage === 'handoff'),
      0,
      'a backend outage is the state in which the amplifier runs at the full rate of traffic'
    )
  })

  test('and a handoff refused one step later DOES write its row', async ({ assert }) => {
    // The control, without which the two cases above pass over a controller that has stopped
    // auditing anything at all. Same route, same exit, one zone along.
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)

    const fake = handoffContext({
      token: 'aicp1.' + 'a'.repeat(64),
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)
    await settleTurns()

    assert.equal(fake.responseFacade.sentStatus, 403)
    const rows = harness.audit.rows.filter((row) => row.stage === 'handoff')
    assert.lengthOf(rows, 1)
    assert.deepInclude(rows[0]!, { outcome: 'failed_preflight', reason: 'companion_token_invalid' })
  })

  test('a deployment with no APP_KEY is counted and not audited', async ({ assert }) => {
    // The SECOND site of the same amplifier, found while the table was being written and not by
    // the round that specified it. `appKey` is `process.env.APP_KEY` read per request, the
    // handoff MACs the presented token inside the audited path, and this route is the only one
    // in the package an anonymous caller can reach. So a deployment in an APP_KEY rotation
    // window let an anonymous caller append to a hash-chained audit table at whatever rate it
    // liked, bounded only by a limiter whose default is `DISABLED_AI_RATE_LIMITER`. The row
    // carried no session, no principal and the same reason every time.
    const warm = companionHarness()
    const opened = await openCompanionSession(warm)
    const keyless = companionHarness({ appKey: undefined, redis: warm.redis })

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await keyless.controller.handoff(fake.ctx)
    await settleTurns()

    assert.equal(fake.responseFacade.sentStatus, 500)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'config_missing' })
    assert.include(
      keyless.metrics.map((metric) => metric.name),
      aiCompanionPayloadMetric('refused'),
      'an operator still sees every request being refused'
    )
    assert.lengthOf(
      keyless.audit.rows.filter((row) => row.stage === 'handoff'),
      0,
      'and the misconfiguration does not hand an anonymous caller the audit table'
    )
  })

  test('the limiter still runs before the token is claimed', async ({ assert }) => {
    // Unifying the exits moved the limiter's call INTO the block that burns the token, so the
    // ordering this route's whole security argument rests on is worth re-asserting from the
    // store's side rather than from the response's.
    const harness = companionHarness({ rateLimiter: limiterThatRefuses() })
    const opened = await openCompanionSession(harness)
    const before = harness.redis.values.size

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 429)
    assert.equal(
      harness.redis.values.size,
      before,
      'a rate-limited handoff must not have burned the token: a caller being refused could ' +
        'otherwise break every pairing in flight by flooding'
    )
  })
})
