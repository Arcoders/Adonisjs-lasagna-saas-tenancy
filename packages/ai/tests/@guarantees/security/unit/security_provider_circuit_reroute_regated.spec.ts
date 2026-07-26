import { test } from '@japa/runner'
import AiChatController from '../../../../src/gateway/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/services/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/services/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  type AiIdempotencyStore,
} from '../../../../src/gateway/idempotency.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import ProviderCircuit, {
  resolveProviderCircuitSettings,
  type ProviderCircuitKey,
} from '../../../../src/services/provider_circuit.js'
import { FakeQuota, makeService, fakeTenant } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import AIException from '../../../../src/exceptions/ai_exception.js'
import type { AiConfig } from '../../../../src/define_config.js'

/**
 * Re-routing around an open circuit, and the rule that makes it safe to have at all.
 *
 * A bare retry against a second provider looks like resilience and is a residency bypass.
 * The tenant's posture, the provider allow-list and every other gate were evaluated
 * against the provider that was SELECTED, so silently trying somewhere else would put
 * that tenant's prompt at a second vendor precisely when the first one was having a bad
 * day, which is the worst possible moment for it to be a surprise.
 *
 * So the feature is off by default, and when it is on the candidate re-enters the entire
 * gate chain from the top. A residency posture that names one provider refuses the
 * re-route with its own 403 rather than being quietly widened. That refusal looks like a
 * regression until you notice it is the point: the operator who wants both has to say so
 * in both places.
 */

const KEY_A: ProviderCircuitKey = { provider: 'claude', keyFingerprint: 'claude-key' }

function mapStore(): AiIdempotencyStore {
  const data = new Map<string, string>()
  return {
    async get(tenantId, key) {
      return data.get(`${tenantId}|${key}`)
    },
    async set(tenantId, key, value) {
      data.set(`${tenantId}|${key}`, value)
    },
  }
}

/** A circuit already open on the primary provider, driven there through its error arm. */
function circuitOpenOnPrimary(reroute: boolean): ProviderCircuit {
  const circuit = new ProviderCircuit({
    settings: {
      ...resolveProviderCircuitSettings(undefined),
      volumeThreshold: 2,
      errorRateThreshold: 0.5,
      reroute,
    },
  })
  circuit.record(KEY_A, { kind: 'failure', ttfbMs: 5, code: 'provider_unavailable' })
  circuit.record(KEY_A, { kind: 'failure', ttfbMs: 5, code: 'provider_unavailable' })
  return circuit
}

function build(options: { reroute: boolean; config?: Partial<AiConfig> }) {
  const quota = new FakeQuota()
  const circuit = circuitOpenOnPrimary(options.reroute)
  const { svc } = makeService(quota, undefined, circuit)

  const primary = new MockAIProvider({
    name: 'claude',
    contractVersion: 2,
    keyFingerprint: KEY_A.keyFingerprint,
    fragments: [{ data: 'from-claude', tokens: 1 }],
  })
  const secondary = new MockAIProvider({
    name: 'deepseek',
    contractVersion: 2,
    keyFingerprint: 'deepseek-key',
    fragments: [{ data: 'from-deepseek', tokens: 1 }],
  })
  const registry = new AIProviderRegistry()
  registry.register(primary, { activate: true })
  registry.register(secondary)

  const config = {
    allowedProviders: ['claude', 'deepseek'],
    defaultProvider: 'claude',
    authorizeAIAccess: () => true,
    ...options.config,
  } as AiConfig

  const controller = new AiChatController({
    stream: svc,
    registry,
    idempotency: new AiIdempotencyService({
      store: mapStore(),
      macKey: deriveAiIdempotencyMacKey('test-app-key'),
    }),
    liveness: new TenantLivenessWatcher(),
    circuit,
    config,
  })

  return { controller, primary, secondary, quota, circuit }
}

const body = { messages: [{ role: 'user', content: 'hola' }] }

test.group('security: re-routing around an open circuit is gated, never a bare retry', () => {
  test('with re-routing OFF, an open circuit refuses rather than trying another provider', async ({
    assert,
  }) => {
    const { controller, primary, secondary } = build({ reroute: false })
    const { ctx, responseFacade: res } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.equal(res.sentStatus, 503)
    assert.equal((res.sentBody as { error: string }).error, 'provider_circuit_open')
    assert.lengthOf(primary.calls, 0)
    assert.lengthOf(secondary.calls, 0, 'the default must never be a silent second vendor')
  })

  test('the refusal carries a Retry-After the client can actually use', async ({ assert }) => {
    const { controller } = build({ reroute: false })
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    const retryAfter = Number(responseFacade.sentHeaders['retry-after'])
    assert.isAbove(retryAfter, 0)
    assert.isAtMost(retryAfter, 30, 'it must reflect the open window, not a made-up number')
  })

  test('with re-routing ON and residency permitting both, the candidate serves the request', async ({
    assert,
  }) => {
    const { controller, primary, secondary } = build({
      reroute: true,
      config: { residency: () => ({ allowedProviders: ['claude', 'deepseek'] }) },
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.lengthOf(primary.calls, 0, 'the open circuit still refuses the primary')
    assert.lengthOf(secondary.calls, 1)
  })

  test('with re-routing ON but residency naming ONE provider, the re-route is refused 403', async ({
    assert,
  }) => {
    // The flagship of this spec. The candidate re-enters residency and is denied, so the
    // request fails loudly instead of quietly shipping the prompt somewhere the tenant
    // never agreed to. It propagates as the gate's own typed 403 exactly like a denial on
    // the primary would, because it IS the same gate on the same request.
    const { controller, primary, secondary } = build({
      reroute: true,
      config: { residency: () => ({ allowedProviders: ['claude'] }) },
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body })

    let thrown: unknown
    try {
      await controller.chat(ctx)
    } catch (error) {
      thrown = error
    }

    assert.instanceOf(thrown, AIException)
    assert.equal((thrown as AIException).aiCode, 'residency_denied')
    assert.equal((thrown as AIException).httpStatus, 403)
    assert.lengthOf(primary.calls, 0)
    assert.lengthOf(secondary.calls, 0, 'a re-route must never outrun the residency posture')
  })

  test('a candidate outside the allow-list is never considered, re-routing or not', async ({
    assert,
  }) => {
    // Default-deny still applies to the candidate: being registered is not permission.
    const { controller, secondary } = build({
      reroute: true,
      config: { allowedProviders: ['claude'] },
    })
    const { ctx, responseFacade: res } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.equal(res.sentStatus, 503)
    assert.lengthOf(secondary.calls, 0)
  })
})
