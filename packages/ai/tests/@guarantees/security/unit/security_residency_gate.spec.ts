import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  enforceChatResidency,
  enforceEmbeddingResidency,
} from '../../../../src/egress/residency_gate.js'
import { seamScope } from '../../../helpers/host_seam_scope.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  snapshotAiGuardCounters,
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * The residency / no-train gate: request-time enforcement
 * on chat provider selection AND embedding egress, fail-closed on a bad resolver,
 * emitting `guard.ai_residency_denied`. `local-only` refuses any non-loopback
 * endpoint; an explicit `allowedProviders` posture narrows chat providers only.
 */

const tenant = { id: 'tenant-r' } as unknown as TenantModelContract
const cfg = (over: Partial<AiConfig>): AiConfig =>
  ({ allowedProviders: ['claude'], ...over }) as AiConfig

async function assertResidencyDenied(fn: () => Promise<void>) {
  let threw: unknown
  try {
    await fn()
  } catch (e) {
    threw = e
  }
  if (!(threw instanceof AIException) || threw.aiCode !== 'residency_denied') {
    throw new Error(`expected residency_denied, got ${String(threw)}`)
  }
}

test.group('security: residency gate', (group) => {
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

  test('local-only refuses a remote chat provider and emits the guard', async ({ assert }) => {
    const ai = cfg({ residency: () => ({ mode: 'local-only' }), claude: { apiKey: 'k' } })
    await assertResidencyDenied(() => enforceChatResidency(seamScope(), tenant, 'claude', ai))
    assert.include(
      snapshotAiGuardCounters().rejected.map((r) => r.id),
      'guard.ai_residency_denied'
    )
  })

  test('local-only allows a loopback chat provider', async ({ assert }) => {
    const ai = cfg({
      residency: () => ({ mode: 'local-only' }),
      claude: { apiKey: 'k', baseUrl: 'https://127.0.0.1:8443' },
    })
    await enforceChatResidency(seamScope(), tenant, 'claude', ai)
    assert.isEmpty(snapshotAiGuardCounters().rejected)
  })

  test('W2: local-only refuses an ATTACKER HOSTNAME that merely starts with 127.', async ({
    assert,
  }) => {
    // THE DEFECT, AND IT WAS ONE PREFIX TEST. The classifier this gate used ended in
    // `host.startsWith('127.')`, which is true of `127.0.0.1.attacker.example`. So a tenant
    // whose posture says its data must not leave the box had its prompts sent to whoever
    // registered that name, as long as they began it with four characters. A prefix test on a
    // HOSTNAME is not an address test: loopback is a fact about an address, and a name is a DNS
    // question the transport answers.
    const ai = cfg({
      residency: () => ({ mode: 'local-only' }),
      claude: { apiKey: 'k', baseUrl: 'https://127.0.0.1.attacker.example/v1' },
    })
    await assertResidencyDenied(() => enforceChatResidency(seamScope(), tenant, 'claude', ai))
    assert.include(
      snapshotAiGuardCounters().rejected.map((r) => r.id),
      'guard.ai_residency_denied'
    )
  })

  test('W2 ANTI-INERT: local-only refuses a PRIVATE address too, which is the widening', async ({
    assert,
  }) => {
    // The mandatory anti-inert mutant of W2, in its own words: re-point the loopback test at
    // `isInternalAddressLiteral` and the attacker-hostname case above still passes, because an
    // attacker hostname is not an internal literal either. What that widening would admit is
    // every RFC1918 endpoint under `local-only`, which is a different posture from the one the
    // tenant asked for: `10.0.0.5` is somebody else's box on the same network, and "my data
    // stays on this machine" is the claim being enforced.
    //
    // The kernel states this in `isLoopbackUrl`'s own docblock: private and cloud-metadata
    // ranges stay blocked. This case is what holds that sentence to it from here.
    for (const baseUrl of ['https://10.0.0.5/v1', 'https://192.168.1.10/v1']) {
      const ai = cfg({
        residency: () => ({ mode: 'local-only' }),
        claude: { apiKey: 'k', baseUrl },
      })
      await assertResidencyDenied(() => enforceChatResidency(seamScope(), tenant, 'claude', ai))
    }
    assert.isNotEmpty(snapshotAiGuardCounters().rejected)
  })
  test('an allowedProviders posture refuses a provider outside the list', async () => {
    const ai = cfg({ residency: () => ({ allowedProviders: ['claude'] }) })
    await enforceChatResidency(seamScope(), tenant, 'claude', ai) // in the list: allowed
    await assertResidencyDenied(() => enforceChatResidency(seamScope(), tenant, 'deepseek', ai))
  })

  test('a resolver that throws is fail-closed', async () => {
    const ai = cfg({
      residency: () => {
        throw new Error('residency backend down')
      },
    })
    await assertResidencyDenied(() => enforceChatResidency(seamScope(), tenant, 'claude', ai))
  })

  test('a malformed resolver return is fail-closed', async () => {
    const ai = cfg({ residency: () => 42 as never })
    await assertResidencyDenied(() => enforceChatResidency(seamScope(), tenant, 'claude', ai))
  })

  test('an absent residency resolver is unconstrained', async ({ assert }) => {
    await enforceChatResidency(seamScope(), tenant, 'claude', cfg({}))
    await enforceEmbeddingResidency(
      seamScope(),
      tenant,
      cfg({ embedding: { apiKey: 'k', baseUrl: 'https://api.x' } as never })
    )
    assert.isEmpty(snapshotAiGuardCounters().rejected)
  })

  test('local-only refuses a remote embedding backend', async () => {
    const ai = cfg({
      residency: () => ({ mode: 'local-only' }),
      embedding: { apiKey: 'k', baseUrl: 'https://api.openai.com/v1' } as never,
    })
    await assertResidencyDenied(() => enforceEmbeddingResidency(seamScope(), tenant, ai))
  })

  test('local-only allows a loopback embedding backend', async ({ assert }) => {
    const ai = cfg({
      residency: () => ({ mode: 'local-only' }),
      embedding: { apiKey: 'k', baseUrl: 'http://localhost:11434/v1' } as never,
    })
    await enforceEmbeddingResidency(seamScope(), tenant, ai)
    assert.isEmpty(snapshotAiGuardCounters().rejected)
  })

  test('an allowedProviders posture does not narrow the deploy-global embedding backend (honest limit)', async ({
    assert,
  }) => {
    const ai = cfg({
      residency: () => ({ allowedProviders: ['claude'] }),
      embedding: { apiKey: 'k', baseUrl: 'https://api.openai.com/v1' } as never,
    })
    await enforceEmbeddingResidency(seamScope(), tenant, ai)
    assert.isEmpty(snapshotAiGuardCounters().rejected)
  })
})
