import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'
import AiPolicyEngine, {
  DEFAULT_POLICY_RESOLVER_TIMEOUT_MS,
  policyDigestOf,
} from '../../../../src/compliance/policy_engine.js'
import { enforceChatResidency } from '../../../../src/egress/residency_gate.js'
import { seamScope } from '../../../helpers/host_seam_scope.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  snapshotAiGuardCounters,
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AIComplianceConfig, RegulatoryProfile } from '../../../../src/compliance/types.js'

/**
 * Every way the policy resolution can fail, and the single answer all of them get:
 * REFUSE.
 *
 * A throwing resolver, one that overruns its deadline, one returning a shape the
 * engine cannot read, and one naming a profile that does not exist all mean the same
 * thing, which is that nobody knows which rules govern this request. Shipping a prompt
 * to a model in that state is exactly the failure the engine exists to prevent, so
 * there is no "degrade to ungoverned" path and no third state to get wrong.
 *
 * The unknown-profile case is the one worth dwelling on. Skipping an id a resolver
 * typo'd looks harmless and reads as robustness; what it actually produces is a tenant
 * that is silently ungoverned and indistinguishable from one that is legitimately
 * unregulated.
 */

const tenant = { id: 'tenant-deny' } as unknown as TenantModelContract

/** A fake request object, which is all the engine's memo touches. */
function fakeCtx(): HttpContext {
  return { request: {} } as unknown as HttpContext
}

import { completedValue, fakeExtensionRun } from '../../../helpers/extension_run.js'

/** Pass-through runner: no deadline, so a test drives the failure explicitly. */
const passthrough: RunExtension = async (fn) =>
  completedValue(await fn(fakeExtensionRun(new AbortController().signal)))

class Overran extends Error {}

const PROFILE: RegulatoryProfile = {
  id: 'p1',
  manifestVersion: 1,
  obligations: [
    {
      id: 'p1.o1',
      framework: 'test',
      citation: 'a1',
      title: 'audit chain',
      requires: [{ capability: 'audit.chain' }],
    },
  ],
}

function engineWith(
  over: Partial<AIComplianceConfig>,
  runExtension: RunExtension = passthrough
): AiPolicyEngine {
  return new AiPolicyEngine({
    compliance: {
      profiles: [PROFILE],
      applicableProfiles: () => [],
      ...over,
    } as AIComplianceConfig,
    runExtension,
    isTimeoutError: (error) => error instanceof Overran,
  })
}

const cfg = (compliance: AIComplianceConfig): AiConfig =>
  ({ allowedProviders: ['claude'], claude: { apiKey: 'k' }, compliance }) as AiConfig

test.group('security: policy resolution is fail-closed', (group) => {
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

  test('a throwing resolver refuses', async ({ assert }) => {
    const engine = engineWith({
      applicableProfiles: () => {
        throw new Error('host bug')
      },
    })
    const resolution = await engine.forRequest(fakeCtx(), tenant)
    assert.isFalse(resolution.ok)
    assert.equal(resolution.ok ? '' : resolution.reason, 'policy_resolver_error')
  })

  test('a resolver that overruns its deadline refuses, distinguishably', async ({ assert }) => {
    const engine = engineWith({}, () => Promise.reject(new Overran()))
    const resolution = await engine.forRequest(fakeCtx(), tenant)
    assert.isFalse(resolution.ok)
    assert.equal(resolution.ok ? '' : resolution.reason, 'policy_resolver_timeout')
  })

  test('a malformed return refuses', async ({ assert }) => {
    for (const bad of [null, undefined, 'p1', 42, { 0: 'p1' }, ['p1', 7]]) {
      const engine = engineWith({ applicableProfiles: () => bad as never })
      const resolution = await engine.forRequest(fakeCtx(), tenant)
      assert.isFalse(resolution.ok, `expected refusal for ${JSON.stringify(bad)}`)
      assert.equal(resolution.ok ? '' : resolution.reason, 'policy_resolver_invalid')
    }
  })

  test('an unknown profile id refuses rather than being skipped', async ({ assert }) => {
    const engine = engineWith({ applicableProfiles: () => ['p1', 'typo'] })
    const resolution = await engine.forRequest(fakeCtx(), tenant)
    assert.isFalse(resolution.ok)
    assert.equal(resolution.ok ? '' : resolution.reason, 'policy_profile_unknown')
  })

  test('a failed resolution refuses the egress and emits the guard once', async ({ assert }) => {
    const compliance: AIComplianceConfig = {
      profiles: [PROFILE],
      applicableProfiles: () => {
        throw new Error('host bug')
      },
    }
    const engine = engineWith(compliance)
    const resolution = await engine.forRequest(fakeCtx(), tenant)
    let threw: unknown
    try {
      await enforceChatResidency(
        seamScope(),
        tenant,
        'claude',
        cfg(compliance),
        resolution,
        'model-x'
      )
    } catch (error) {
      threw = error
    }
    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'residency_denied')
    const rejected = snapshotAiGuardCounters().rejected.filter(
      (r) => r.id === 'guard.ai_residency_denied'
    )
    assert.isNotEmpty(rejected)
  })

  test('the refusing obligation id travels in the guard, not in the client error', async ({
    assert,
  }) => {
    const refusing: RegulatoryProfile = {
      id: 'p2',
      manifestVersion: 1,
      obligations: [
        {
          id: 'p2.local_only',
          framework: 'test',
          citation: 'a2',
          title: 'local only',
          requires: [{ capability: 'egress.provider.local_only' }],
        },
      ],
    }
    const compliance: AIComplianceConfig = {
      profiles: [refusing],
      applicableProfiles: () => ['p2'],
    }
    const engine = new AiPolicyEngine({ compliance, runExtension: passthrough })
    const resolution = await engine.forRequest(fakeCtx(), tenant)
    let threw: AIException | undefined
    try {
      await enforceChatResidency(
        seamScope(),
        tenant,
        'claude',
        cfg(compliance),
        resolution,
        'model-x'
      )
    } catch (error) {
      threw = error as AIException
    }
    assert.exists(threw)
    // No per-axis error code: a caller learns only that they were refused.
    assert.equal(threw!.aiCode, 'residency_denied')
    assert.notInclude(threw!.message, 'p2.local_only')
    const meta = snapshotAiGuardCounters().rejected.find(
      (r) => r.id === 'guard.ai_residency_denied'
    )
    assert.exists(meta)
  })

  test('the resolver runs once per request, even under concurrent egress checks', async ({
    assert,
  }) => {
    let calls = 0
    const engine = engineWith({
      applicableProfiles: async () => {
        calls++
        await new Promise((resolve) => setTimeout(resolve, 5))
        return ['p1']
      },
    })
    const ctx = fakeCtx()
    const [a, b, c] = await Promise.all([
      engine.forRequest(ctx, tenant),
      engine.forRequest(ctx, tenant),
      engine.forRequest(ctx, tenant),
    ])
    assert.equal(calls, 1, 'the memo must hold the in-flight promise, not only the settled value')
    assert.isTrue(a.ok)
    assert.deepEqual(a, b)
    assert.deepEqual(b, c)
  })

  test('the digest is readable synchronously once resolved, and null before', async ({
    assert,
  }) => {
    const engine = engineWith({ applicableProfiles: () => ['p1'] })
    const ctx = fakeCtx()
    assert.isNull(policyDigestOf(ctx), 'nothing resolved yet means nothing governed')
    await engine.forRequest(ctx, tenant)
    assert.isString(policyDigestOf(ctx))
    assert.isNull(policyDigestOf(null))
  })

  test('a failed resolution stamps no digest on the audit row', async ({ assert }) => {
    const engine = engineWith({
      applicableProfiles: () => {
        throw new Error('host bug')
      },
    })
    const ctx = fakeCtx()
    await engine.forRequest(ctx, tenant)
    assert.isNull(
      policyDigestOf(ctx),
      'a refused request was governed by nothing knowable, and the row must say so'
    )
  })

  test('the default resolver deadline is bounded and short', ({ assert }) => {
    assert.isAbove(DEFAULT_POLICY_RESOLVER_TIMEOUT_MS, 0)
    assert.isBelow(DEFAULT_POLICY_RESOLVER_TIMEOUT_MS, 10_000)
  })
})
