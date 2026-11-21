import { test } from '@japa/runner'
import { ISTHMUS_BUDGETS } from '@adonisjs-lasagna/sol/sdk'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import AiRateLimiter, { DISABLED_AI_RATE_LIMITER } from '../../../../src/cost/ai_rate_limiter.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
  emitAiGuardEvent,
  runAnonymouslyReachable,
  snapshotAiGuardCounters,
} from '../../../../src/guards/ai_guard_audit.js'
import {
  PNG_BASE64,
  companionHarness,
  handoffContext,
  openCompanionSession,
  settleTurns,
} from '../../../helpers/companion_doubles.js'

/**
 * No guard tripped before the handoff's fence may broadcast, whichever guard it is.
 *
 * ROUND 1 LOCATION 220. The shipped arrangement classified ONE guard id `count-only` by hand,
 * `guard.ai_companion_token_invalid`, while `guard.ai_rate_limited` sat on the same anonymous
 * route broadcasting by default. The dispatch budget is shared per SEVERITY across the whole
 * satellite, so an anonymous caller flooding the handoff could spend the entire `warn` window and
 * every other `warn` guard on the pod would stop alerting for every tenant:
 * `guard.ai_output_dlp_blocked`, `guard.ai_tool_denied` and `guard.ai_rowscope_refused` among
 * them. That is the exact harm the token guard's own registry entry says count-only exists to
 * prevent, one guard along on the same route.
 *
 * THE DECISION MOVED TO THE MOUNT, which is K5, so this file does not flood a guard BY NAME. The
 * inert assertion it replaces does: `security_ai_guard_emission_matrix.spec.ts` floods
 * `guard.ai_companion_token_invalid` by its id and asserts nothing was captured, which stays green
 * with the defect present because the guard it names is the one that was already classified. Its
 * own comment diagnoses that failure one level up, that a guard taking its boundary from the
 * constant it is testing is not a guard, and then takes its boundary from a hand-typed id.
 *
 * `config.ai.rateLimit` BEING CONFIGURED IS A PRECONDITION AND NOT A DETAIL, and the last case is
 * what keeps it honest. With no policy, `DISABLED_AI_RATE_LIMITER` returns before it consumes
 * anything and emits nothing at all, so a spec written without a real limiter would assert "no
 * broadcast" over a guard that never tripped and would pass for the wrong reason for ever.
 */

/** A real limiter that refuses every request, which is what makes the guard trip. */
function limiterThatRefuses(): AiRateLimiter {
  let hits = 0
  return new AiRateLimiter({
    consume: async () => ({ count: ++hits }),
    policy: { limit: 0, windowSeconds: 60 },
  })
}

test.group('security: no guard before the handoff fence broadcasts', (group) => {
  let captured: IsthmusGuardTrippedPayload[] = []

  group.each.setup(() => {
    captured = []
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload)
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('a flood of rate-limit refusals never reaches the dispatch window', async ({ assert }) => {
    const harness = companionHarness({ rateLimiter: limiterThatRefuses() })
    const opened = await openCompanionSession(harness)
    const budget = ISTHMUS_BUDGETS.warn

    // One fixed session id, which is the shape the bucket is keyed on and therefore the
    // cheapest flood available to a caller who has seen one pairing URL.
    for (let i = 0; i < budget * 3; i += 1) {
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await runAnonymouslyReachable(() => harness.controller.handoff(fake.ctx))
    }
    await settleTurns()

    assert.lengthOf(captured, 0, 'the flood never reached the dispatch window at all')

    // The half that matters to everybody else: a co-severity guard still gets through, so the
    // window the flood would have spent is still there for the guards an operator alerts on.
    emitAiGuardEvent('guard.ai_rowscope_refused', { tenantId: 't1' })
    await settleTurns()
    assert.lengthOf(captured, 1, 'another warn guard still dispatches after the flood')
    assert.equal(captured[0]!.id, 'guard.ai_rowscope_refused')

    // And every trip is RECORDED, which is what the suppression costs nothing against. A guard
    // that neither broadcasts nor counts would be a control that does nothing.
    const snapshot = snapshotAiGuardCounters()
    assert.equal(
      snapshot.rejected.find((row) => row.id === 'guard.ai_rate_limited')?.value,
      budget * 3,
      'every refusal is on the counter even though none of them broadcast'
    )
    assert.deepEqual(snapshot.dropped, [], 'and none of them counts as a dropped dispatch')
  })

  test('the same guard DOES broadcast when no anonymous reach is armed', async ({ assert }) => {
    // The control, and without it every assertion above would hold over a guard that had simply
    // stopped broadcasting everywhere. `guard.ai_rate_limited` trips on six authenticated
    // operations too, and on those it is exactly as loud as it was.
    const harness = companionHarness({ rateLimiter: limiterThatRefuses() })
    const opened = await openCompanionSession(harness)

    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)
    await settleTurns()

    assert.lengthOf(captured, 1, 'outside an armed scope the guard is as loud as it ever was')
    assert.equal(captured[0]!.id, 'guard.ai_rate_limited')
  })

  test('a guard tripped AFTER the fence broadcasts, which is the design', async ({ assert }) => {
    // Not a residue and not a gap. Reaching past the fence costs a single-use token this package
    // minted and has not yet burned, so a post-fence trip is not floodable by an unauthenticated
    // caller, and suppressing it would cost alerting fidelity for nothing. The payload guard is
    // the one that proves the scope ENDS rather than covering the request.
    const harness = companionHarness({ rateLimiter: limiterThatRefuses() })
    const opened = await openCompanionSession(harness)

    const unlimited = companionHarness({ redis: harness.redis })
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      // Valid base64 of bytes that match no image signature, so the refusal happens in
      // `#admitPayload`, which is two steps past the token burn.
      data: Buffer.from('this is plain text, not an image').toString('base64'),
    })
    await runAnonymouslyReachable(() => unlimited.controller.handoff(fake.ctx))
    await settleTurns()

    assert.lengthOf(captured, 1, 'the scope ended at the fence, so this one is still loud')
    assert.equal(captured[0]!.id, 'guard.ai_companion_payload_rejected')
  })

  test('the disabled limiter emits nothing, which is why a real one is the precondition', async ({
    assert,
  }) => {
    // The case that stops this file passing for the wrong reason. `DISABLED_AI_RATE_LIMITER` has
    // no policy, so `check` returns before it consumes anything: a flood against it trips no
    // guard, and "nothing was captured" would be true of a controller with no suppression at all.
    assert.isFalse(
      DISABLED_AI_RATE_LIMITER.enabled,
      'the default limiter is unconfigured, which is what makes the assertion below vacuous'
    )

    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    for (let i = 0; i < 5; i += 1) {
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await runAnonymouslyReachable(() => harness.controller.handoff(fake.ctx))
    }
    await settleTurns()

    const snapshot = snapshotAiGuardCounters()
    assert.isUndefined(
      snapshot.rejected.find((row) => row.id === 'guard.ai_rate_limited'),
      'with no policy the limiter never trips, so a spec written without a real one asserts ' +
        'the absence of an event that was never going to happen'
    )
  })
})
