import { test } from '@japa/runner'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import {
  aiCompanionGateRisk,
  aiMembershipGateRisk,
  assertCompanionMountAllowed,
  assertAiExtractReviewEvidenced,
  assertAiMountAllowed,
  isAbsentAiMiddleware,
  judgeAiMount,
  parseAiMiddleware,
  type AiRouteOperation,
} from '../../../../src/boot/mount_gate.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type {
  AICompanionConfig,
  AIExtractConfig,
  AiConfig,
} from '../../../../src/config/define_config.js'
import type { AIExtractReviewRule } from '../../../../src/config/review_rule.js'

/**
 * The mount matrix, on the pure gate (the boot-unsafe `routes.ts` wrapper only adds
 * the router calls): every refusal names its reason in the `guard.ai_route_mount`
 * emission, the empty-array middleware trap is closed, and the acknowledged posture
 * mounts WITH a warning, never silently.
 */

const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

function aiWithCompanion(companion: AICompanionConfig): AiConfig {
  return aiWith({ companion })
}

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
    // B6's public-surface half. `false` is NOT absent, and the whole reason the parse is published
    // beside the boolean is that these two answers are different facts: a host pre-checking a
    // malformed chain used to read "absent" and go looking for the field they had already set.
    assert.isFalse(isAbsentAiMiddleware(false))
    assert.deepEqual(parseAiMiddleware(false), { ok: false, reason: 'not_an_entry' })
    assert.deepEqual(parseAiMiddleware(undefined), { ok: false, reason: 'absent' })
  })

  test('parseAiMiddleware admits the three entry shapes and nothing else', ({ assert }) => {
    const fn = (): void => {}
    const named = { handle: (): void => {} }
    // A single entry is normalised to a chain, so the sink below has one type and not two.
    assert.deepEqual(parseAiMiddleware('auth'), { ok: true, chain: ['auth'] })
    assert.deepEqual(parseAiMiddleware(fn), { ok: true, chain: [fn] })
    assert.deepEqual(parseAiMiddleware(named), { ok: true, chain: [named] })
    assert.deepEqual(parseAiMiddleware(['auth', fn, named]), {
      ok: true,
      chain: ['auth', fn, named],
    })

    // THE SHIPPED ENUMERATION ADMITTED EVERY ONE OF THESE, which is what makes this a mutant and
    // not a restatement: the predicate it replaces listed the values it thought were bad, over a
    // type owned by somebody else, so anything it had not thought of reached `group.use`.
    for (const bad of [false, 0, {}, [false], [undefined], [null], [''], [{}], ['auth', false]]) {
      assert.deepEqual(
        parseAiMiddleware(bad),
        { ok: false, reason: 'not_an_entry' },
        `should be malformed: ${JSON.stringify(bad)}`
      )
    }
  })

  test('a malformed middleware chain refuses to mount (reason middleware_invalid)', async ({
    assert,
  }) => {
    const bad = [false, 0, {}, [false], [undefined], [null], ['']]
    for (const middleware of bad) {
      assert.throws(
        () => assertAiMountAllowed({ middleware: middleware as never }, aiWith()),
        /is not a middleware chain/
      )
    }
    await settle()
    assert.lengthOf(captured, bad.length)
    for (const payload of captured) {
      assert.equal(payload.id, 'guard.ai_route_mount')
      assert.equal(payload.metadata.reason, 'middleware_invalid')
    }
  })

  test('and the same chain on the companion handoff refuses too', async ({ assert }) => {
    // THE CASE THAT WAS RED ON THE SHIPPED TREE. The companion route is the one this package
    // mounts with no principal on it, and its chain went through the same predicate, so every
    // value above mounted an unauthenticated, body-carrying route behind a chain the router
    // either skips or cannot run.
    const bad = [false, 0, {}, [false], [undefined], [null], ['']]
    for (const handoffMiddleware of bad) {
      assert.throws(
        () =>
          assertCompanionMountAllowed(
            {
              middleware: ['tenantGuard'],
              companion: { handoffMiddleware: handoffMiddleware as never },
            },
            aiWithCompanion({ enabled: true, acknowledgeNoCompanionGate: true })
          ),
        /is not a middleware chain/
      )
    }
    await settle()
    assert.lengthOf(captured, bad.length)
    for (const payload of captured) {
      assert.equal(payload.metadata.reason, 'companion_middleware_invalid')
    }
  })

  test('a walk that registered nothing refuses, naming what it skipped', async ({ assert }) => {
    // B5's zero-route end state, and the shape round 1 filed: `multitenancyAiRoutes` mounted a
    // group with zero routes, in silence, when the only named operation was condition-gated off.
    // The host gets a pile of 404s and nothing to explain them.
    assert.throws(
      () =>
        judgeAiMount(
          { registered: [], skipped: [{ operation: 'extract', reason: 'extract_no_schemas' }] },
          new Set<AiRouteOperation>(['extract'])
        ),
      /registered no routes at all/
    )
    await settle()
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.id, 'guard.ai_route_mount')
    assert.equal(captured[0]!.metadata.reason, 'operations_none_registered')
    // The payload names the operation, which is the diagnostic the refusal exists to carry: the
    // refusal is useless if the operator cannot tell WHICH operation declined and why.
    assert.equal(captured[0]!.metadata.skipped, 'extract')
  })

  test('the refusal takes precedence over the per-operation notice', async ({ assert }) => {
    // One event per boot outcome and not two. A boot about to die should not emit a permissive
    // notice about the same operation it is refusing over; `guard.ai_route_mount` already carries
    // the whole story in its payload.
    assert.throws(
      () =>
        judgeAiMount(
          { registered: [], skipped: [{ operation: 'extract', reason: 'extract_no_schemas' }] },
          new Set<AiRouteOperation>(['extract'])
        ),
      /registered no routes at all/
    )
    await settle()
    assert.lengthOf(captured, 1)
    assert.notEqual(captured[0]!.id, 'guard.ai_route_mount_incomplete')
  })

  test('a named operation that skipped warns once and emits once', async ({ assert }) => {
    const { warnings } = judgeAiMount(
      { registered: ['/chat'], skipped: [{ operation: 'extract', reason: 'extract_no_schemas' }] },
      new Set<AiRouteOperation>(['chat', 'extract'])
    )
    assert.lengthOf(warnings, 1)
    assert.match(warnings[0]!, /`extract` operation was named/)
    await settle()
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.id, 'guard.ai_route_mount_incomplete')
    assert.equal(captured[0]!.metadata.reason, 'operation_skipped')
    assert.equal(captured[0]!.metadata.operation, 'extract')
    assert.equal(captured[0]!.metadata.cause, 'extract_no_schemas')
  })

  test('a skip the host never asked for is silent, which is B5 null mutant', async ({ assert }) => {
    // THE NULL MUTANT, AND IT IS THE REASON `named` EXISTS AT ALL. A host that passes no
    // `operations` gets every operation this version knows about, so a skip there is this package
    // declining to mount a feature the deployment has no opinion on. Warning about it would fire
    // the diagnostic at every such host, which is exactly the noise that gets guards disabled, and
    // before B5 the walk could not tell the two apart: `resolveAiRouteOperations` returned a bare
    // Set, so "the host named this" was not a value anybody could read.
    const { warnings } = judgeAiMount(
      {
        registered: ['/chat'],
        skipped: [
          { operation: 'extract', reason: 'extract_no_schemas' },
          { operation: 'companion', reason: 'companion_disabled' },
        ],
      },
      'all'
    )
    assert.lengthOf(warnings, 0)
    await settle()
    assert.lengthOf(captured, 0, 'a defaulted skip must emit nothing')
  })

  test('and a named operation that registered something is silent too', async ({ assert }) => {
    const { warnings } = judgeAiMount(
      { registered: ['/chat', '/budget'], skipped: [] },
      new Set<AiRouteOperation>(['chat', 'budget'])
    )
    assert.lengthOf(warnings, 0)
    await settle()
    assert.lengthOf(captured, 0)
  })

  test('an admitted mount hands back the parsed chain, which is what reaches group.use', ({
    assert,
  }) => {
    // The half that makes the refusals worth having: `routes.ts` passes THIS value to
    // `group.use`, so the sink no longer accepts `unknown`. A single entry arrives as a chain.
    const single = assertAiMountAllowed(
      { middleware: 'tenantGuard' },
      aiWith({ authorizeAIAccess: () => true })
    )
    assert.deepEqual(single.chain, ['tenantGuard'])
    const many = assertAiMountAllowed(
      { middleware: ['tenantGuard', 'auth'] },
      aiWith({ authorizeAIAccess: () => true })
    )
    assert.deepEqual(many.chain, ['tenantGuard', 'auth'])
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
    // `{ chain }` and no `warning`, since B6 widened the return to carry the parsed chain. The
    // assertion is on the absence of a warning rather than on the whole object, because this case
    // is about the posture being silent and `deepEqual(result, {})` made it also a pin on the
    // return's shape, which is how it came to be the one case B6 reddened.
    assert.deepEqual(result.chain, ['auth'])
    assert.isUndefined(result.warning)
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
        () => assertAiExtractReviewEvidenced({ ai: aiWithReview([OVER_LIMIT]), appKey }),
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

  test('the companion mount refuses without a chain for the phone', async ({ assert }) => {
    // The one route in this package an anonymous caller can reach. Mounting it with
    // nothing in front of it is not a posture a deployment should be able to reach by
    // leaving a field out, and the chain is also where the parser body limit lives:
    // the controller refuses an over-length payload, but only after the parser has
    // already read every byte of it.
    for (const companion of [undefined, { handoffMiddleware: [] }]) {
      assert.throws(
        () =>
          assertCompanionMountAllowed(
            { middleware: ['tenantGuard'], ...(companion ? { companion } : {}) },
            aiWithCompanion({ enabled: true, acknowledgeNoCompanionGate: true })
          ),
        /companion\.handoffMiddleware/
      )
    }
    await settle()
    assert.lengthOf(captured, 2)
    for (const payload of captured) {
      assert.equal(payload.metadata.reason, 'companion_middleware_missing')
    }
  })

  test('and refuses a token-only posture nobody wrote down', async ({ assert }) => {
    assert.throws(
      () =>
        assertCompanionMountAllowed(
          { middleware: ['tenantGuard'], companion: { handoffMiddleware: ['raw'] } },
          aiWithCompanion({ enabled: true })
        ),
      /without a handoff gate/
    )
    await settle()
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.metadata.reason, 'companion_no_gate')
  })

  test('an acknowledged token-only posture mounts, with a warning', async ({ assert }) => {
    const acknowledged = assertCompanionMountAllowed(
      { middleware: ['tenantGuard'], companion: { handoffMiddleware: ['raw'] } },
      aiWithCompanion({ enabled: true, acknowledgeNoCompanionGate: true })
    )
    assert.match(acknowledged.warning!, /authorized by the pairing token alone/)

    // A wired hook mounts silently, which is the point of the distinction: the
    // warning exists to keep an ACCEPTED risk visible, not to nag a correct config.
    const wired = assertCompanionMountAllowed(
      { middleware: ['tenantGuard'], companion: { handoffMiddleware: ['raw'] } },
      aiWithCompanion({ enabled: true, authorizeHandoff: () => true })
    )
    assert.isUndefined(wired.warning)
    await settle()
    assert.lengthOf(captured, 0, 'a permitted posture must not emit')
  })

  test('aiCompanionGateRisk is silent for a deployment that never turned it on', ({ assert }) => {
    // ANTI-INERT. The whole feature is off by default, and a risk sentence about a
    // route that is not mounted is the noise that gets a doctor check ignored.
    assert.isNull(aiCompanionGateRisk(undefined))
    assert.isNull(aiCompanionGateRisk(aiWith()))
    assert.isNull(aiCompanionGateRisk(aiWithCompanion({ enabled: false })))
    assert.isNull(
      aiCompanionGateRisk(aiWithCompanion({ enabled: true, authorizeHandoff: () => true }))
    )
    assert.match(
      aiCompanionGateRisk(aiWithCompanion({ enabled: true, acknowledgeNoCompanionGate: true }))!,
      /pairing token alone/
    )
    assert.match(aiCompanionGateRisk(aiWithCompanion({ enabled: true }))!, /refuses\s+to mount/)
  })
})
