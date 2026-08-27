import { test } from '@japa/runner'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/saas-tenancy/types'
import {
  aiMembershipGateRisk,
  assertAiExtractReviewEvidenced,
  assertAiMountAllowed,
  isAbsentAiMiddleware,
} from '../../../../src/routes/mount_gate.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/isthmus/ai_guard_audit.js'
import type { AIExtractConfig, AiConfig } from '../../../../src/define_config.js'
import type { AIExtractReviewRule } from '../../../../src/types/review_rule.js'

/**
 * The mount matrix, on the pure gate (the boot-unsafe `routes.ts` wrapper only adds
 * the router calls): every refusal names its reason in the `guard.ai_route_mount`
 * emission, the empty-array middleware trap is closed, and the acknowledged posture
 * mounts WITH a warning, never silently.
 */

const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

function aiWith(overrides: Partial<AiConfig> = {}): AiConfig {
  return { allowedProviders: ['claude'], ...overrides } as AiConfig
}

/** A review rule as a host writes one: a question and the sentence a person reads. */
const OVER_LIMIT: AIExtractReviewRule = {
  name: 'total-over-approval-limit',
  when: (value) => Number(value.total) > 10_000,
  summarize: (value) => `Invoice ${String(value.number)} needs approval`,
}

/** The smallest declaration that makes `/ai/extract` mountable at all. */
const SCHEMAS: NonNullable<AIExtractConfig['schemas']> = {
  invoice: {
    name: 'invoice',
    schema: { type: 'object', properties: { number: { type: 'string' } } },
  },
}

function aiWithReview(
  review: readonly AIExtractReviewRule[] | undefined,
  auditOn = true
): AiConfig {
  const extract: AIExtractConfig = {
    schemas: SCHEMAS,
    ...(review === undefined ? {} : { review }),
  }
  return aiWith({ extract, ...(auditOn ? {} : { audit: { enabled: false } }) })
}

test.group('AI mount gate', (group) => {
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

  test('isAbsentAiMiddleware closes every effectively-absent shape', ({ assert }) => {
    for (const absent of [undefined, null, '', []]) {
      assert.isTrue(isAbsentAiMiddleware(absent), `should be absent: ${JSON.stringify(absent)}`)
    }
    for (const present of ['auth', () => {}, [() => {}], { handle: () => {} }, ['auth']]) {
      assert.isFalse(isAbsentAiMiddleware(present))
    }
  })

  test('an absent middleware chain refuses to mount (reason middleware_missing)', async ({
    assert,
  }) => {
    for (const middleware of [undefined, null, '', []]) {
      assert.throws(
        () => assertAiMountAllowed({ middleware: middleware as never }, aiWith()),
        /Refusing to mount AI routes without a middleware chain/
      )
    }
    await settle()
    assert.lengthOf(captured, 4)
    for (const payload of captured) {
      assert.equal(payload.id, 'guard.ai_route_mount')
      assert.equal(payload.metadata.reason, 'middleware_missing')
    }
  })

  test('an absent config.ai refuses to mount (reason config_missing)', async ({ assert }) => {
    assert.throws(
      () => assertAiMountAllowed({ middleware: 'auth' }, undefined),
      /Refusing to mount AI routes: config\.ai is absent/
    )
    await settle()
    assert.equal(captured[0]?.metadata.reason, 'config_missing')
  })

  test('no membership gate and no acknowledgement refuses to mount', async ({ assert }) => {
    assert.throws(
      () => assertAiMountAllowed({ middleware: 'auth' }, aiWith()),
      /Refusing to mount AI routes without a membership gate/
    )
    await settle()
    assert.equal(captured[0]?.metadata.reason, 'no_membership_gate')
  })

  test('the acknowledged posture mounts WITH a warning, never silently', async ({ assert }) => {
    const { warning } = assertAiMountAllowed(
      { middleware: 'auth' },
      aiWith({ acknowledgeNoMembershipGate: true })
    )
    assert.isString(warning)
    assert.match(warning!, /WITHOUT a membership gate/)
    await settle()
    assert.lengthOf(captured, 0, 'an allowed mount must not emit')
  })

  test('a wired hook mounts clean: no warning, no emission', async ({ assert }) => {
    const result = assertAiMountAllowed(
      { middleware: ['auth'] },
      aiWith({ authorizeAIAccess: () => true })
    )
    assert.deepEqual(result, {})
    await settle()
    assert.lengthOf(captured, 0)
  })

  test('a review rule with the audit block off refuses the boot, not the hundredth answer', async ({
    assert,
  }) => {
    // The harm, stated as the deployment sees it: every extraction that fires the rule
    // runs the model, debits the quota, and is then refused with a retryable 503 that
    // will never succeed. `#audit()` is the no-op sink, so nothing is written down, and
    // the hold emits no guard event either. A conforming client retries and pays again,
    // forever, for a posture fixed at boot.
    assert.throws(
      () =>
        assertAiExtractReviewEvidenced({
          ai: aiWithReview([OVER_LIMIT], false),
          appKey: 'k'.repeat(32),
        }),
      /Refusing to mount \/ai\/extract/
    )
    await settle()
    assert.equal(captured[0]?.id, 'guard.ai_route_mount')
    assert.equal(captured[0]?.metadata.reason, 'review_without_audit')
  })

  test('a review rule with no APP_KEY refuses too, and says which half is missing', async ({
    assert,
  }) => {
    // The other half, and it has to be asked here because config cannot see it. Without
    // the key there is no token to mint; the failure and its cost are identical, so a
    // rule that only closed the audit half would leave the same hole open.
    for (const appKey of [undefined, '']) {
      assert.throws(
        () =>
          assertAiExtractReviewEvidenced({ ai: aiWithReview([OVER_LIMIT]), appKey }),
        /APP_KEY is absent/
      )
    }
    await settle()
    assert.lengthOf(captured, 2)
    for (const payload of captured) {
      assert.equal(payload.metadata.reason, 'review_without_app_key')
    }
  })

  test('the rule is silent for a deployment that declares no review at all', async ({ assert }) => {
    // ANTI-INERT, and the reason the check is scoped this narrowly: audit is a posture
    // a host may legitimately turn off, and refusing every such boot over a control it
    // never asked for is the noise that gets a guard disabled. An empty list is the
    // same statement as no list.
    for (const review of [undefined, []]) {
      assertAiExtractReviewEvidenced({ ai: aiWithReview(review, false), appKey: undefined })
    }
    // And a wired deployment passes with both halves present.
    assertAiExtractReviewEvidenced({ ai: aiWithReview([OVER_LIMIT]), appKey: 'k'.repeat(32) })
    await settle()
    assert.lengthOf(captured, 0, 'a posture that cannot reach the hold must not emit')
  })

  test('aiMembershipGateRisk speaks with one voice for the warning and the doctor check', ({
    assert,
  }) => {
    assert.isNull(aiMembershipGateRisk(undefined))
    assert.isNull(aiMembershipGateRisk(aiWith({ authorizeAIAccess: () => true })))
    assert.match(
      aiMembershipGateRisk(aiWith({ acknowledgeNoMembershipGate: true }))!,
      /WITHOUT a membership gate/
    )
    assert.match(aiMembershipGateRisk(aiWith())!, /refuse to mount/)
  })
})
