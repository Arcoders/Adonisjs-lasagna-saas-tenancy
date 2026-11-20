import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { evaluateEgress } from '../../../../src/compliance/evaluate.js'
import type { PolicyResolution } from '../../../../src/compliance/policy_engine.js'
import type { Obligation } from '../../../../src/compliance/types.js'
import { enforceChatResidency } from '../../../../src/egress/residency_gate.js'
import { seamScope } from '../../../helpers/host_seam_scope.js'
import {
  snapshotAiGuardCounters,
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'

/**
 * G4: an advisory obligation is EVALUATED, and what it would have refused reaches an
 * operator.
 *
 * The defect is an absence, which is why it needed a spec written from the outside rather
 * than an assertion added to an existing one. `evaluateEgress` skipped advisory
 * obligations with a bare `continue` before running a single decider, so a rule with a
 * future date was "rehearsed" only in the sense that its id appeared in `evaluated`. The
 * one fact the severity exists to produce, what the rule would do to real traffic, was the
 * one fact nothing computed, and an operator learned it on the day the rule started
 * biting.
 *
 * THE NEAREST EXISTING SPEC IS AN INERT GUARD HERE, which is worth naming so nobody reads
 * it as cover: `ai_generated_matrix_golden.spec.ts:174-184` asserts
 * `assert.equal(advisory.status, 'info')`, which is equally true when nothing was
 * evaluated at all, and it sits in the `docs` tier that `bin/test.ts` does not run.
 *
 * Every case below asserts `allowed === true` as well as the emission, because the whole
 * safety argument for running the advisory deciders is that the enforcement outcome cannot
 * move. A rehearsal that refused anything would be a worse defect than the one being
 * repaired.
 */

const tenant = { id: 'tenant-1' } as unknown as TenantModelContract

const AI = {
  allowedProviders: ['claude'],
  compliance: {},
} as unknown as AiConfig

const EVALUATED_AT = new Date('2026-06-01T00:00:00.000Z')

function resolutionFor(obligations: readonly Obligation[]): PolicyResolution {
  return {
    ok: true,
    policy: {
      obligations,
      digest: null,
      evaluatedAt: EVALUATED_AT,
      // The real evaluator, because the advisory arm is the subject.
      evaluate: (facts, posture) => evaluateEgress({ facts, posture }, obligations, EVALUATED_AT),
    },
  }
}

/** One obligation requiring a pinned model list, at the severity given. */
function modelPinning(severity: 'advisory' | 'mandatory', models: readonly string[]): Obligation {
  return {
    id: 'zz.art9.models',
    framework: 'zzlaw',
    citation: 'art9',
    title: 'Model pinning',
    severity,
    requires: [{ capability: 'egress.model.pinned', params: { models } }],
  }
}

/**
 * The rehearsal's counter value, or 0.
 *
 * The snapshot carries `{ guarded, rejected, dropped }` with arrays rather than a map
 * keyed by id, and the counted trips live under `rejected`. That name is the kernel's and
 * it reflects the very assumption this guard is the first to break, that every counted
 * trip is a refusal. Reading it is correct; the count is right and only the label is
 * inherited.
 */
function rehearsalCount(): number {
  const row = snapshotAiGuardCounters().rejected.find(
    (r) => r.id === 'guard.ai_advisory_would_refuse'
  )
  return row?.value ?? 0
}

/** Capture guard dispatches without booting an app. */
function captureGuards() {
  const seen: IsthmusGuardTrippedPayload[] = []
  __resetAiGuardCounters()
  __resetAiGuardRateLimit()
  __setAiGuardDispatcherForTests(async (payload) => {
    seen.push(payload)
  })
  return seen
}

test.group('behaviour: an advisory obligation is rehearsed, not skipped', (group) => {
  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('what an advisory obligation would refuse reaches an operator', async ({ assert }) => {
    const seen = captureGuards()
    // The deployment dials `model-b` while the advisory rule permits only `model-a`.
    await enforceChatResidency(
      seamScope(),
      tenant,
      'claude',
      AI,
      resolutionFor([modelPinning('advisory', ['model-a'])]),
      'model-b'
    )

    const rehearsals = seen.filter((p) => p.id === 'guard.ai_advisory_would_refuse')
    assert.lengthOf(rehearsals, 1)
    // The metadata names the obligation, the capability AND the reason, because an
    // operator reading one line has to know which rule, about what, and why.
    assert.equal(rehearsals[0]!.metadata.obligation, 'zz.art9.models')
    assert.equal(rehearsals[0]!.metadata.capability, 'egress.model.pinned')
    assert.equal(rehearsals[0]!.metadata.reason, 'model_not_permitted')
    assert.equal(rehearsals[0]!.tenantId, 'tenant-1')
    // And the counter, which is the half an operator can alert on.
    assert.equal(rehearsalCount(), 1)
  })

  test('the request is allowed anyway, which is what advisory means', async ({ assert }) => {
    captureGuards()
    // No throw. `enforceChatResidency` raises the 403 off `refusedBy`, and an advisory
    // verdict never lands there, so this resolving IS the assertion.
    await enforceChatResidency(
      seamScope(),
      tenant,
      'claude',
      AI,
      resolutionFor([modelPinning('advisory', ['model-a'])]),
      'model-b'
    )

    // Said twice on purpose: the decision itself, read directly, must still be allowed
    // with the would-be refusal present. The emission above could in principle coexist
    // with a refusal, and this is what rules that out.
    const decision = evaluateEgress(
      {
        facts: { egress: 'chat', provider: 'claude', model: 'model-b', endpointIsLoopback: false },
        posture: {
          auditChain: true,
          outputDlp: { kind: 'off' },
          inputClassifier: false,
          residencyPinned: false,
          embeddingsConfigured: false,
          extractionBodyInspected: false,
        },
      },
      [modelPinning('advisory', ['model-a'])],
      EVALUATED_AT
    )
    assert.isTrue(decision.allowed)
    assert.isEmpty(decision.refusedBy)
    assert.lengthOf(decision.wouldRefuseBy, 1)
    assert.equal(decision.wouldRefuseBy[0]!.reason, 'model_not_permitted')
  })

  test('an advisory obligation that holds rehearses nothing', async ({ assert }) => {
    // The other direction. Without it, a rehearsal that fired on every request carrying
    // any profile at all would pass the case above, and the guard would be noise rather
    // than information.
    const seen = captureGuards()
    await enforceChatResidency(
      seamScope(),
      tenant,
      'claude',
      AI,
      resolutionFor([modelPinning('advisory', ['model-b'])]),
      'model-b'
    )
    assert.isEmpty(seen.filter((p) => p.id === 'guard.ai_advisory_would_refuse'))
    assert.equal(rehearsalCount(), 0)
  })

  test('a MANDATORY obligation refuses and rehearses nothing', async ({ assert }) => {
    // The two lists are disjoint by severity, so a mandatory refusal must not also appear
    // as a rehearsal. Otherwise an operator alerting on the rehearsal counter would be
    // paged by every real refusal as well.
    const seen = captureGuards()
    await assert.rejects(
      () =>
        enforceChatResidency(
          seamScope(),
          tenant,
          'claude',
          AI,
          resolutionFor([modelPinning('mandatory', ['model-a'])]),
          'model-b'
        ),
      /does not permit this egress/
    )
    assert.isEmpty(seen.filter((p) => p.id === 'guard.ai_advisory_would_refuse'))
    assert.lengthOf(
      seen.filter((p) => p.id === 'guard.ai_residency_denied'),
      1
    )
  })

  test('an obligation that is not yet in force is neither refused nor rehearsed', async ({
    assert,
  }) => {
    // The in-force check runs one line BEFORE the severity split, so a future-dated rule
    // is not evaluated at all. That ordering is what makes a dated advisory rule a
    // rehearsal only once its window opens, and it is easy to break by moving the split.
    const seen = captureGuards()
    await enforceChatResidency(
      seamScope(),
      tenant,
      'claude',
      AI,
      resolutionFor([{ ...modelPinning('advisory', ['model-a']), effectiveFrom: '2099-01-01' }]),
      'model-b'
    )
    assert.isEmpty(seen.filter((p) => p.id === 'guard.ai_advisory_would_refuse'))
  })

  test('one would-be refusal is one event, however many candidates the router asked about', async ({
    assert,
  }) => {
    // The emission sits on the ENFORCEMENT path and the router's `judgeChatEgress` passes
    // no sink, so asking about a catalog cannot multiply the events. This is the same
    // property the judge/gate split already protects for `guard.ai_residency_denied`,
    // whose docblock says emitting per rejected candidate would turn one refused request
    // into a dozen guard events.
    const seen = captureGuards()
    const { judgeChatEgress } = await import('../../../../src/egress/residency_gate.js')
    const resolution = resolutionFor([modelPinning('advisory', ['model-a'])])
    for (const candidate of ['model-b', 'model-c', 'model-d']) {
      judgeChatEgress(undefined, AI, resolution, 'claude', candidate)
    }
    assert.isEmpty(
      seen.filter((p) => p.id === 'guard.ai_advisory_would_refuse'),
      'the router asked three times and must have emitted nothing'
    )

    // And one enforcement of the same request emits exactly once.
    await enforceChatResidency(seamScope(), tenant, 'claude', AI, resolution, 'model-b')
    assert.lengthOf(
      seen.filter((p) => p.id === 'guard.ai_advisory_would_refuse'),
      1
    )
  })
})
