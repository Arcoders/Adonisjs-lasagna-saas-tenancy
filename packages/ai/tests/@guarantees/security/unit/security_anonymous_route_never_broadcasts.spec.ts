import { test } from '@japa/runner'
import { ISTHMUS_BUDGETS } from '@adonisjs-lasagna/sol/sdk'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import AiRateLimiter, {
  DISABLED_AI_RATE_LIMITER,
  providerKeyFingerprint,
  resolveAiRateLimitPolicies,
} from '../../../../src/cost/ai_rate_limiter.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
  emitAiGuardEvent,
  insideAnonymousReach,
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

/**
 * A real limiter that refuses every request, which is what makes the guard trip.
 *
 * The bound is CONFIGURED rather than zero, because P1 made a zero bound inexpressible for the
 * companion ops: their policies come from `resolveCompanionSettings`, whose clamp refuses anything
 * below one. One, against a consumer that counts from two upward, refuses every request through the
 * path a real deployment takes.
 */
function limiterThatRefuses(): AiRateLimiter {
  let hits = 1
  return new AiRateLimiter({
    consume: async () => ({ count: ++hits }),
    // The BYOK half is here for the `chat` CONTROL below, and leaving it out is a trap worth
    // naming: with only the companion bounds set, `check({ op: 'chat' })` takes the early return
    // for an absent policy and never refuses, so the control would assert "an authenticated op is
    // as loud as ever" over a guard that never tripped. That is the exact shape this file's own
    // header says it exists to avoid.
    policies: resolveAiRateLimitPolicies({
      rateLimit: { limit: 1, windowSeconds: 60 },
      companion: { handoffPerMinute: 1, handoffPerTenantPerMinute: 1 },
    }),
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

  test('the same guard DOES broadcast for an authenticated operation', async ({ assert }) => {
    // THE CONTROL, and without it every assertion above would hold over a guard that had simply
    // stopped broadcasting everywhere. It drives `chat` rather than the handoff, and that is a
    // correction P2 forced: it used to drive the handoff outside an armed scope, and
    // `AI_RATE_LIMIT_OP_AUDIENCE` now computes `dispatch: false` for `companion_handoff` from a
    // total record, so that emission is suppressed scope or no scope. Two mechanisms agreeing
    // about one emission from opposite ends is the design, and the price is that neither can be
    // the other's control. `chat` is reached only behind the host's middleware chain, so it is
    // suppressed by exactly one of the two: K5's scope and nothing else.
    const limiter = limiterThatRefuses()
    await assert.rejects(() =>
      limiter.check({
        op: 'chat',
        tenantId: 't1',
        fingerprint: providerKeyFingerprint({ name: 'provider-key-1' }),
      })
    )
    await settleTurns()
    assert.lengthOf(captured, 1, 'outside an armed scope an authenticated op is as loud as ever')
    assert.equal(captured[0]!.id, 'guard.ai_rate_limited')

    // And inside one it is not, which is the half that says the scope and not the op is doing it.
    captured.length = 0
    await runAnonymouslyReachable(async () => {
      await limiter
        .check({
          op: 'chat',
          tenantId: 't1',
          fingerprint: providerKeyFingerprint({ name: 'provider-key-1' }),
        })
        .catch(() => {})
    })
    await settleTurns()
    assert.lengthOf(captured, 0, 'the same emission, the same op, inside an armed scope')
  })

  test('the scope ENDS at the fence, so a guard past it is loud again', async ({ assert }) => {
    // Not a residue and not a gap. Reaching past the fence costs a single-use token this package
    // minted and has not yet burned, so a post-fence trip is not floodable by an unauthenticated
    // caller, and suppressing it would cost alerting fidelity for nothing.
    //
    // OBSERVED THROUGH A CO-SEVERITY GUARD AND NOT THROUGH THE PAYLOAD GUARD, which is the second
    // correction P2 forced. `guard.ai_companion_payload_rejected` was the one post-fence emission
    // on this route and P2 gives it `dispatchPolicy: 'count-only'` in the registry, for a case
    // K5's rebuttal is silent about: a deployment whose `authorizeHandoff` denies broadly emits
    // one broadcast per LEGITIMATE phone, which needs no attacker at all. So the route no longer
    // has a post-fence guard that broadcasts, and asserting on one would have been asserting on a
    // guard two mechanisms suppress. What is left is the mechanism itself, driven through the real
    // controller: a SUCCESSFUL handoff crosses the fence, and an emission after it, inside the
    // same armed scope, gets through.
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })

    await runAnonymouslyReachable(async () => {
      assert.isTrue(insideAnonymousReach(), 'armed before the handoff runs')
      await harness.controller.handoff(fake.ctx)
      assert.isFalse(
        insideAnonymousReach(),
        'and disarmed by the burn, which is the only thing that mints the proof'
      )
      emitAiGuardEvent('guard.ai_rowscope_refused', { tenantId: 't1' })
    })
    await settleTurns()

    assert.equal(fake.responseFacade.sentStatus, 202, 'the handoff really did cross the fence')
    assert.lengthOf(captured, 1, 'a guard past the fence reaches the dispatch window')
    assert.equal(captured[0]!.id, 'guard.ai_rowscope_refused')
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
