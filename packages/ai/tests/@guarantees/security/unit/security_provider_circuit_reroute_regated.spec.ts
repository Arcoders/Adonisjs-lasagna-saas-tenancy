import { admissionFor } from '../../../../src/egress/provider_circuit.js'
import { test } from '@japa/runner'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  type AiIdempotencyStore,
} from '../../../../src/async/idempotency.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import ProviderCircuit, {
  resolveProviderCircuitSettings,
  type ProviderCircuitKey,
} from '../../../../src/egress/provider_circuit.js'
import { FakeQuota, makeService, fakeTenant } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import type { AiConfig, RerouteResolver } from '../../../../src/config/define_config.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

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
    getShared: noSharedTier,
    setShared: noSharedWrite,
    hasSharedTier: claimsSharedTier,
    async set(tenantId, key, value) {
      data.set(`${tenantId}|${key}`, value)
    },
  }
}

/** A circuit already open on the primary provider, driven there through its error arm. */
function circuitOpenOnPrimary(options: {
  reroute: boolean
  rerouteResolver?: RerouteResolver | undefined
}): ProviderCircuit {
  const circuit = new ProviderCircuit({
    settings: {
      ...resolveProviderCircuitSettings(undefined),
      volumeThreshold: 2,
      errorRateThreshold: 0.5,
      reroute: options.reroute,
      rerouteResolver: options.rerouteResolver,
    },
  })
  circuit.record(admissionFor(KEY_A, { holdsProbe: false }), {
    kind: 'failure',
    ttfbMs: 5,
    code: 'provider_unavailable',
  })
  circuit.record(admissionFor(KEY_A, { holdsProbe: false }), {
    kind: 'failure',
    ttfbMs: 5,
    code: 'provider_unavailable',
  })
  return circuit
}

function build(options: {
  reroute: boolean
  rerouteResolver?: RerouteResolver | undefined
  config?: Partial<AiConfig>
}) {
  const quota = new FakeQuota()
  const circuit = circuitOpenOnPrimary(options)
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
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    // R6 (D13-I6). REWRITTEN IN PLACE, WITH THE REASON, BECAUSE THIS SPEC PINNED THE DEFECT.
    //
    // It asserted `instanceOf(thrown, AIException)` with `aiCode === 'residency_denied'`, which
    // pinned the escape as INTENDED behaviour, while
    // `behavior_chat_controller_preflight_statuses.spec.ts` pinned a rendered body for refusals a
    // client cannot tell apart from this one. Two specs asserting contradictory renderings of two
    // indistinguishable refusals IS the defect R6 names, and `17-chat-retrieval.md`'s fix order
    // requires this rewrite to carry its own record rather than arrive inside a diff.
    //
    // What is unchanged: the 403, that the primary is never dialled, and that the candidate is
    // never dialled either. What changed: the refusal is RENDERED by `renderAiRefusal`, the one
    // terminus the other three operations already used, and it writes the `failed_preflight`
    // attribution row that this path previously wrote nowhere. The escape was undocumented and
    // the status is identical, since `AIException` was carrying `STATUS_BY_CODE` into the
    // framework renderer; what a client receives is now the shape every other endpoint sends.
    assert.equal(responseFacade.sentStatus, 403)
    assert.deepEqual(responseFacade.sentBody, { error: 'residency_denied' })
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

test.group('security: the deployment may re-route, this tenant has to agree to it', () => {
  // The flag alone used to be the whole test, which made re-routing a property of the
  // BOX rather than of the contract. Every tenant on a deployment with it on could be
  // moved to a second vendor, including the ones pinned to one by an agreement that
  // exists in a PDF and nowhere the request path can see.

  test('a tenant whose resolver says no is not moved, however open the circuit is', async ({
    assert,
  }) => {
    const { controller, primary, secondary } = build({
      reroute: true,
      rerouteResolver: () => false,
      config: { residency: () => ({ allowedProviders: ['claude', 'deepseek'] }) },
    })
    const { ctx, responseFacade: res } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.equal(
      res.sentStatus,
      503,
      'declining to move is not declining to serve: the breaker answers'
    )
    assert.equal((res.sentBody as { error: string }).error, 'provider_circuit_open')
    assert.lengthOf(primary.calls, 0)
    assert.lengthOf(secondary.calls, 0, 'consent was withheld, so the second vendor never sees it')
  })

  test('a tenant whose resolver says yes is moved, same as before the hook existed', async ({
    assert,
  }) => {
    const { controller, secondary } = build({
      reroute: true,
      rerouteResolver: () => true,
      config: { residency: () => ({ allowedProviders: ['claude', 'deepseek'] }) },
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.lengthOf(secondary.calls, 1)
  })

  test('the tenant is the one asked, by identity', async ({ assert }) => {
    // A resolver that cannot tell which tenant it is answering about is a resolver
    // that can only answer for the deployment, which is the switch that already exists.
    const seen: string[] = []
    const { controller } = build({
      reroute: true,
      rerouteResolver: (tenant) => {
        seen.push(tenant.id)
        return true
      },
      config: { residency: () => ({ allowedProviders: ['claude', 'deepseek'] }) },
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.deepEqual(seen, [fakeTenant.id])
  })

  test('a resolver that throws refuses to move rather than assuming yes', async ({ assert }) => {
    // Fail-closed, in the direction that matters. A broken consent lookup must not
    // read as "move their data": it reads as "leave it where the contract put it",
    // and the outage gets reported as an outage.
    const { controller, secondary } = build({
      reroute: true,
      rerouteResolver: () => {
        throw new Error('consent store is down')
      },
      config: { residency: () => ({ allowedProviders: ['claude', 'deepseek'] }) },
    })
    const { ctx, responseFacade: res } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.equal(res.sentStatus, 503)
    assert.lengthOf(secondary.calls, 0)
  })

  test('an absent resolver keeps a deployment behaving exactly as it did', async ({ assert }) => {
    // The compatibility promise. A deployment running with the flag on today must not
    // change behaviour on the morning it upgrades, or the hook is a breaking change
    // dressed as a feature.
    const { controller, secondary } = build({
      reroute: true,
      config: { residency: () => ({ allowedProviders: ['claude', 'deepseek'] }) },
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.lengthOf(secondary.calls, 1)
  })

  test('with the deployment switch off, the resolver is never even called', async ({ assert }) => {
    // What makes "the resolver can only narrow" true by construction rather than by
    // everybody remembering to write the `&&`.
    let asked = 0
    const { controller, secondary } = build({
      reroute: false,
      rerouteResolver: () => {
        asked += 1
        return true
      },
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.equal(
      asked,
      0,
      'a tenant cannot consent their way onto a deployment that never opted in'
    )
    assert.lengthOf(secondary.calls, 0)
  })

  test('a request that NAMED a model is not re-routed without a catalog to say it exists', async ({
    assert,
  }) => {
    // A model name belongs to the provider that serves it. Carrying the client's
    // requested name across to a second vendor sends that vendor a name it has never
    // heard of: the request that was supposed to survive one provider being down fails
    // at the second one instead, and the failure is recorded against THAT provider's
    // circuit as though it were unhealthy too. One outage becomes two.
    //
    // With no catalog, nothing in this deployment can say whether the second provider
    // serves that model, so the honest move is not to guess. The breaker answers about
    // the provider that is actually down.
    const { controller, primary, secondary } = build({
      reroute: true,
      config: { residency: () => ({ allowedProviders: ['claude', 'deepseek'] }) },
    })
    const { ctx, responseFacade: res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { ...body, model: 'claude-opus-4-8' },
    })

    await controller.chat(ctx)

    assert.equal(res.sentStatus, 503)
    assert.lengthOf(primary.calls, 0)
    assert.lengthOf(
      secondary.calls,
      0,
      "a second vendor must never be handed the first one's model name"
    )
  })

  test('with a catalog, the destination AND the model both come from it', async ({ assert }) => {
    // What §C.4 asked for: the alternative comes out of the catalog by capability
    // rather than off a static walk down `allowedProviders`. It matters for more than
    // tidiness. The static walk answered with a provider and left the model alone, so
    // the model dialed at the second vendor was whatever the first one's default or
    // the client's request said. Here the catalog names both, and the entry that was
    // filtered for capability is the entry that runs.
    const { controller, secondary } = build({
      reroute: true,
      rerouteResolver: () => true,
      config: {
        residency: () => ({ allowedProviders: ['claude', 'deepseek'] }),
        models: {
          catalog: {
            resolve: () => ({
              models: [
                { id: 'claude-a', provider: 'claude', capabilities: [], status: 'active' },
                { id: 'deepseek-b', provider: 'deepseek', capabilities: [], status: 'active' },
              ],
            }),
          },
        },
      } as unknown as Partial<AiConfig>,
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.lengthOf(secondary.calls, 1)
    assert.equal(
      secondary.calls[0]!.request.model,
      'deepseek-b',
      "the second vendor is dialed with ITS model, not the first one's"
    )
  })

  test('the chosen row\u2019s own output ceiling is what the second vendor is asked for', async ({
    assert,
  }) => {
    // W7, and this harness is the only place in the suite where the whole path is observable:
    // the catalog names the destination, the controller dials it, and the mock records the
    // request it was handed.
    //
    // THE DEFECT WAS A FIELD WITH NO READER, which is the R4 shape this rebuild is named after.
    // `maxOutputTokens` was documented ("a request asking for more is bounded to it"), validated
    // at admission as a positive integer, carried on the admitted row, and read by nobody on the
    // way to the wire. `RouteChoice` carried the whole entry and the re-route helper dropped it,
    // returning a provider and a model id, so a tenant routed to a 4k model under a 32k ask
    // reserved and dialled for 32k.
    const { controller, secondary } = build({
      reroute: true,
      rerouteResolver: () => true,
      config: {
        residency: () => ({ allowedProviders: ['claude', 'deepseek'] }),
        // The deployment ceiling is generous, so the only thing that can lower the ask is the
        // row's own bound. Without it the clamp would be indistinguishable from `ai.maxTokens`.
        maxTokens: 32_000,
        models: {
          catalog: {
            resolve: () => ({
              models: [
                { id: 'claude-a', provider: 'claude', capabilities: [], status: 'active' },
                {
                  id: 'deepseek-b',
                  provider: 'deepseek',
                  capabilities: [],
                  status: 'active',
                  maxOutputTokens: 4_096,
                },
              ],
            }),
          },
        },
      } as unknown as Partial<AiConfig>,
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { ...body, maxTokens: 32_000 },
    })

    await controller.chat(ctx)

    assert.lengthOf(secondary.calls, 1)
    assert.equal(
      secondary.calls[0]!.request.maxTokens,
      4_096,
      'the ask is clamped to what the chosen row declares, not to the deployment ceiling'
    )
  })

  test('a row that declares no ceiling leaves the ask where the deployment put it', async ({
    assert,
  }) => {
    // The other direction, and the one that stops the clamp from becoming an invented bound: a
    // row declaring nothing is a host that has not said anything about this model’s output, and
    // "I do not know" must not be folded into a number. Same rule the router’s `context`
    // criterion follows about the input window.
    const { controller, secondary } = build({
      reroute: true,
      rerouteResolver: () => true,
      config: {
        residency: () => ({ allowedProviders: ['claude', 'deepseek'] }),
        maxTokens: 32_000,
        models: {
          catalog: {
            resolve: () => ({
              models: [
                { id: 'claude-a', provider: 'claude', capabilities: [], status: 'active' },
                { id: 'deepseek-b', provider: 'deepseek', capabilities: [], status: 'active' },
              ],
            }),
          },
        },
      } as unknown as Partial<AiConfig>,
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { ...body, maxTokens: 32_000 },
    })

    await controller.chat(ctx)

    assert.lengthOf(secondary.calls, 1)
    assert.equal(secondary.calls[0]!.request.maxTokens, 32_000)
  })

  test('with a catalog that offers nowhere else to go, it stays put', async ({ assert }) => {
    // The catalog is the authority on both paths. One that names only the provider
    // that is down is a catalog saying there is no alternative, and inventing one from
    // the allow-list behind its back would put the two sources of truth in conflict.
    const { controller, secondary } = build({
      reroute: true,
      rerouteResolver: () => true,
      config: {
        residency: () => ({ allowedProviders: ['claude', 'deepseek'] }),
        models: {
          catalog: {
            resolve: () => ({
              models: [{ id: 'claude-a', provider: 'claude', capabilities: [], status: 'active' }],
            }),
          },
        },
      } as unknown as Partial<AiConfig>,
    })
    const { ctx, responseFacade: res } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.equal(res.sentStatus, 503)
    assert.lengthOf(secondary.calls, 0)
  })

  test('a catalog resolver that is also down does not turn an outage into something else', async ({
    assert,
  }) => {
    // This runs BECAUSE a provider is already down. A catalog resolver that has fallen
    // over too must not convert an outage the breaker knows how to report, with a
    // Retry-After the client can act on, into a refusal about a resolver the client
    // has no way to do anything about.
    const { controller, secondary } = build({
      reroute: true,
      rerouteResolver: () => true,
      config: {
        residency: () => ({ allowedProviders: ['claude', 'deepseek'] }),
        models: {
          catalog: {
            resolve: () => {
              throw new Error('catalog store unreachable')
            },
          },
        },
      } as unknown as Partial<AiConfig>,
    })
    const { ctx, responseFacade: res } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.equal(res.sentStatus, 503)
    assert.equal((res.sentBody as { error: string }).error, 'provider_circuit_open')
    assert.lengthOf(secondary.calls, 0)
  })

  test('a healthy provider never asks for consent at all', async ({ assert }) => {
    // Health first, consent second. A normal request must not pay for a lookup in
    // somebody's database to answer a question it never asks.
    let asked = 0
    const quota = new FakeQuota()
    const circuit = new ProviderCircuit({
      settings: {
        ...resolveProviderCircuitSettings(undefined),
        reroute: true,
        rerouteResolver: () => {
          asked += 1
          return true
        },
      },
    })
    const { svc } = makeService(quota, undefined, circuit)
    const primary = new MockAIProvider({
      name: 'claude',
      contractVersion: 2,
      keyFingerprint: KEY_A.keyFingerprint,
      fragments: [{ data: 'from-claude', tokens: 1 }],
    })
    const registry = new AIProviderRegistry()
    registry.register(primary, { activate: true })
    const controller = new AiChatController({
      stream: svc,
      registry,
      idempotency: new AiIdempotencyService({
        store: mapStore(),
        macKey: deriveAiIdempotencyMacKey('test-app-key'),
      }),
      liveness: new TenantLivenessWatcher(),
      circuit,
      config: {
        allowedProviders: ['claude'],
        defaultProvider: 'claude',
        authorizeAIAccess: () => true,
      } as AiConfig,
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body })

    await controller.chat(ctx)

    assert.lengthOf(primary.calls, 1)
    assert.equal(asked, 0)
  })
})
