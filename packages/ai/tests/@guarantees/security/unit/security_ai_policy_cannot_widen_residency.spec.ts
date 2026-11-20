import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { enforceChatResidency } from '../../../../src/egress/residency_gate.js'
import { seamScope } from '../../../helpers/host_seam_scope.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import { evaluateEgress } from '../../../../src/compliance/evaluate.js'
import { policyDigest } from '../../../../src/compliance/profile_digest.js'
import type { PolicyResolution, RequestPolicy } from '../../../../src/compliance/policy_engine.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { DeployPosture, EgressFacts, Obligation } from '../../../../src/compliance/types.js'

/**
 * THE FLAGSHIP GUARANTEE of the regulatory-policy engine.
 *
 * Adding a second policy engine over the same egress is the moment a reviewer has to
 * ask whether the first one still means anything. The answer has to be a law, not a
 * convention:
 *
 * > No profile can ever ADMIT an egress the residency posture refused.
 * > `final = residencyAllowed && complianceAllowed`. Never `||`.
 *
 * A property test rather than a handful of cases, because the failure this guards
 * against is not one someone writes deliberately. It is the shape a refactor produces
 * when the two passes get rearranged and somebody swaps an early return for a
 * condition. Enumerating postures and profiles and asserting the implication over
 * every pair is what makes that rearrangement fail here instead of in production.
 */

const tenant = { id: 'tenant-policy' } as unknown as TenantModelContract

const cfg = (over: Partial<AiConfig>): AiConfig =>
  ({ allowedProviders: ['claude', 'deepseek'], ...over }) as AiConfig

/** Wrap obligations into the resolution shape the gate consumes. */
function resolutionOf(
  obligations: readonly Obligation[],
  now = new Date('2026-07-01')
): PolicyResolution {
  const policy: RequestPolicy = {
    obligations,
    digest: policyDigest(obligations),
    evaluatedAt: now,
    evaluate: (facts: EgressFacts, posture: DeployPosture) =>
      evaluateEgress({ facts, posture }, obligations, now),
  }
  return { ok: true, policy }
}

function obligation(over: Partial<Obligation> & Pick<Obligation, 'id' | 'requires'>): Obligation {
  return {
    framework: 'test',
    citation: 'a1',
    title: 'test obligation',
    ...over,
  } as Obligation
}

/** Every residency posture worth generating, paired with what it does to each provider. */
const POSTURES: readonly { label: string; residency: AiConfig['residency'] }[] = [
  { label: 'none', residency: undefined },
  { label: 'local-only', residency: () => ({ mode: 'local-only' }) },
  { label: 'allow-claude', residency: () => ({ allowedProviders: ['claude'] }) },
  { label: 'allow-deepseek', residency: () => ({ allowedProviders: ['deepseek'] }) },
  { label: 'allow-none', residency: () => ({ allowedProviders: [] }) },
  {
    label: 'throwing',
    residency: () => {
      throw new Error('boom')
    },
  },
  { label: 'malformed', residency: () => ({ nonsense: true }) as never },
]

/** Profiles ranging from the most permissive expressible to the most restrictive. */
const PROFILES: readonly { label: string; obligations: readonly Obligation[] }[] = [
  { label: 'empty', obligations: [] },
  {
    label: 'permits-both',
    obligations: [
      obligation({
        id: 'permits-both',
        requires: [
          {
            capability: 'egress.provider.allowlist',
            params: { providers: ['claude', 'deepseek'] },
          },
        ],
      }),
    ],
  },
  {
    label: 'attest-only',
    obligations: [
      obligation({ id: 'attest-only', requires: [{ capability: 'disclosure.ai_interaction' }] }),
    ],
  },
  {
    label: 'advisory-refuses-nothing',
    obligations: [
      obligation({
        id: 'advisory',
        severity: 'advisory',
        requires: [{ capability: 'egress.provider.local_only' }],
      }),
    ],
  },
  {
    label: 'restrictive',
    obligations: [
      obligation({ id: 'restrictive', requires: [{ capability: 'egress.provider.local_only' }] }),
    ],
  },
]

const PROVIDERS = ['claude', 'deepseek'] as const

/** Loopback for claude, public for deepseek, so the local-only axis has both answers. */
const AI_BASE = {
  claude: { apiKey: 'k', baseUrl: 'http://127.0.0.1:8080' },
  deepseek: { apiKey: 'k' },
}

/** An absent resolver is an ABSENT key, not a key holding undefined (exactOptionalPropertyTypes). */
function withResidency(residency: AiConfig['residency']): Partial<AiConfig> {
  return residency === undefined ? {} : { residency }
}

async function residencyOnlyAllows(
  residency: AiConfig['residency'],
  provider: string
): Promise<boolean> {
  try {
    await enforceChatResidency(
      seamScope(),
      tenant,
      provider,
      cfg({ ...AI_BASE, ...withResidency(residency) })
    )
    return true
  } catch (error) {
    if (error instanceof AIException && error.aiCode === 'residency_denied') return false
    throw error
  }
}

async function bothAllow(
  residency: AiConfig['residency'],
  provider: string,
  obligations: readonly Obligation[]
): Promise<boolean> {
  const ai = cfg({
    ...AI_BASE,
    ...withResidency(residency),
    // The policy pass is inert without a configured compliance block, so the
    // combined run has to carry one for this test to be testing anything.
    compliance: { profiles: [], applicableProfiles: () => [] },
  })
  try {
    await enforceChatResidency(
      seamScope(),
      tenant,
      provider,
      ai,
      resolutionOf(obligations),
      'model-x'
    )
    return true
  } catch (error) {
    if (error instanceof AIException && error.aiCode === 'residency_denied') return false
    throw error
  }
}

test.group('security: a regulatory profile can never widen residency', (group) => {
  group.each.setup(() => {
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async () => {})
  })
  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('no posture/profile/provider triple lets policy admit what residency refused', async ({
    assert,
  }) => {
    let checked = 0
    let refusedByResidency = 0
    for (const posture of POSTURES) {
      for (const provider of PROVIDERS) {
        const residencyAllows = await residencyOnlyAllows(posture.residency, provider)
        if (!residencyAllows) refusedByResidency++
        for (const profile of PROFILES) {
          const combined = await bothAllow(posture.residency, provider, profile.obligations)
          checked++
          if (!residencyAllows) {
            assert.isFalse(
              combined,
              `posture=${posture.label} provider=${provider} profile=${profile.label}: residency ` +
                'refused this egress and the combined gate admitted it'
            )
          }
          // The other direction of the same law: the combined verdict is exactly the
          // conjunction, so policy can only ever narrow.
          assert.isFalse(combined && !residencyAllows, 'combined allowed where residency did not')
        }
      }
    }
    // A property test that exercised only permissive inputs would pass vacuously.
    assert.isAbove(checked, 60, 'the generated matrix should be non-trivial')
    assert.isAbove(refusedByResidency, 0, 'some posture/provider pair must actually be refused')
  })

  test('a restrictive profile narrows an egress residency would have allowed', async ({
    assert,
  }) => {
    const restrictive = PROFILES.find((p) => p.label === 'restrictive')!
    assert.isTrue(await residencyOnlyAllows(undefined, 'deepseek'))
    assert.isFalse(await bothAllow(undefined, 'deepseek', restrictive.obligations))
  })

  test('an advisory obligation reports but never refuses', async ({ assert }) => {
    const advisory = PROFILES.find((p) => p.label === 'advisory-refuses-nothing')!
    assert.isTrue(await bothAllow(undefined, 'deepseek', advisory.obligations))
  })

  test('the policy pass stays inert without config.ai.compliance', async ({ assert }) => {
    const restrictive = PROFILES.find((p) => p.label === 'restrictive')!
    // Same refusing profile, but no compliance block: byte-for-byte the old behavior.
    await enforceChatResidency(
      seamScope(),
      tenant,
      'deepseek',
      cfg({ ...AI_BASE }),
      resolutionOf(restrictive.obligations),
      'model-x'
    )
    assert.isTrue(true)
  })
})
