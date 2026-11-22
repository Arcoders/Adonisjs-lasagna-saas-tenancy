import { test } from '@japa/runner'
import { applyPayload, measure } from '../../../../src/stream/fragment_pipeline.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import AiExtractController from '../../../../src/extraction/ai_extract_controller.js'
import type AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import type StreamExtensionService from '../../../../src/stream/stream_extension.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService from '../../../../src/async/idempotency.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type {
  AIProviderContract,
  AIStreamRequest,
  StreamFragment,
} from '../../../../src/config/ai_provider_contract.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * Registering a provider is wiring. Allow-listing it is permission. The router has to
 * ask both.
 *
 * The gap this closes was invisible from the built-in providers, and that is exactly
 * why it survived: `registerBuiltinProviders` registers them FROM
 * `config.ai.allowedProviders`, so for `claude`, `deepseek` and `kimi` the two
 * questions have the same answer and a filter that only asked the first one looked
 * complete. A host that brings its own adapter registers it directly, and for that one
 * they come apart completely.
 *
 * At which point a catalog row was the whole of what it took: name the provider in
 * `config.ai.models` and a tenant's document went to it. Chat refused this at the
 * tenant selection and had refused it since the beginning; extraction, which reaches
 * its provider through the router instead, did not. The guard that says this cannot
 * happen (`guard.ai_provider_allowlist`, severity high, "adding a provider must never
 * auto-expose it") was never emitted, because nothing ever asked.
 */

const INVOICE = {
  name: 'invoice',
  description: 'A supplier invoice',
  schema: {
    type: 'object',
    properties: { number: { type: 'string' } },
    required: ['number'],
  },
}

/** A provider the host registered itself. Registered, and nowhere near the allow-list. */
function byokProvider(): { provider: AIProviderContract; requests: AIStreamRequest[] } {
  const requests: AIStreamRequest[] = []
  const provider = {
    name: 'acme',
    defaultModel: 'acme-1',
    capabilities: { streaming: true, tools: true, vision: false },
    async verifyConfig() {},
    async *stream(request: AIStreamRequest): AsyncIterable<StreamFragment> {
      requests.push(request)
      yield {
        data: '',
        tokens: 0,
        event: 'tool_call',
        toolCall: { id: 'call_1', name: 'invoice', arguments: '{"number":"F-1"}' },
      }
      yield { data: '', tokens: 7, event: 'usage' }
    },
  } as unknown as AIProviderContract
  return { provider, requests }
}

/** The spine, reduced to what a one-shot needs: run the producer, count what it emitted. */
function fakeSpine(): StreamExtensionService {
  return {
    async stream(
      _target: unknown,
      produce: (signal: AbortSignal) => AsyncIterable<StreamFragment>,
      // THE REAL OPTION TYPE, not a shape written out by hand. X1 changed the gate to
      // take a `MeasuredFragment`, and this double kept compiling against a signature
      // that no longer exists until it failed at RUNTIME on `measured.payload`: a
      // double that re-declares what it doubles cannot be told that it changed, which
      // is the complaint the extract controller's own spec already carries about its
      // spine double. Second instance, found by this rail.
      options: Pick<StreamExtensionOptions, 'validateFragment'>
    ) {
      let tokens = 0
      let fragments = 0
      for await (const fragment of produce(new AbortController().signal)) {
        const measured = options.validateFragment(measure(fragment))
        const admitted = measured === null ? null : applyPayload(measured)
        if (admitted === null) continue
        tokens += admitted.tokens
        fragments += 1
      }
      return {
        outcome: 'completed' as const,
        tokensSettled: tokens,
        fragments,
        lastEventId: undefined,
        modelVersion: 'acme-1-v1',
      }
    },
  } as unknown as StreamExtensionService
}

function build(options: { allowedProviders: readonly string[]; catalogProvider: string }) {
  const { provider, requests } = byokProvider()
  const controller = new AiExtractController({
    stream: fakeSpine(),
    registry: {
      forTenant: () => provider,
      // Registered. This is the host having wired its own adapter, which is a
      // supported thing to do and is not the same sentence as allowing it.
      has: (name: string) => name === 'acme',
      get: (name: string) => (name === 'acme' ? provider : undefined),
    } as unknown as AIProviderRegistry,
    idempotency: new AiIdempotencyService({
      store: {
        get: async () => undefined,
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        set: async () => {},
      },
      macKey: Buffer.alloc(32, 7),
    }),
    liveness: new TenantLivenessWatcher(),
    config: {
      allowedProviders: options.allowedProviders,
      authorizeAIAccess: () => true,
      extract: { schemas: { invoice: INVOICE } },
      models: {
        catalog: {
          resolve: () => ({
            models: [
              {
                id: 'acme-1',
                provider: options.catalogProvider,
                capabilities: ['tools'],
                status: 'active',
              },
            ],
          }),
        },
        tasks: { invoice_extraction: { requires: ['tools'] } },
      },
    } as unknown as AiConfig,
  })
  return { controller, requests }
}

function extractCtx() {
  return fakeHttpContext({
    tenant: fakeTenant,
    body: { schema: 'invoice', text: 'FACTURE', task: 'invoice_extraction' },
    auth: { user: { id: 'u1' } },
  })
}

test.group('security: a catalog row is not permission to dial a provider', (group) => {
  const captured: { id: string; tenantId: string }[] = []
  /** The dispatcher is async, so an emission needs one turn of the loop to land. */
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

  group.each.setup(() => {
    captured.length = 0
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload as unknown as { id: string; tenantId: string })
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('a registered but un-allow-listed provider is refused 403, and nothing is dialed', async ({
    assert,
  }) => {
    const { controller, requests } = build({
      allowedProviders: ['claude'],
      catalogProvider: 'acme',
    })
    const { ctx, responseFacade } = extractCtx()

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 403)
    assert.deepEqual(responseFacade.sentBody, { error: 'provider_not_allowed' })
    assert.lengthOf(requests, 0, 'the document must not reach a provider nobody opted into')
  })

  test('and the guard that exists to say so is the one that fires', async ({ assert }) => {
    // 403 without the event would leave the counter reading zero on the exact
    // condition it counts, which is how a control becomes decoration.
    const { controller } = build({ allowedProviders: ['claude'], catalogProvider: 'acme' })
    const { ctx } = extractCtx()

    await controller.extract(ctx)
    await settle()

    const trips = captured.filter((event) => event.id === 'guard.ai_provider_allowlist')
    assert.lengthOf(trips, 1, 'exactly one event: the deny site is shared, not duplicated')
    assert.equal(trips[0]!.tenantId, fakeTenant.id)
  })

  test('the same catalog with the provider allow-listed runs normally', async ({ assert }) => {
    // The other half of the assertion. Without it this spec would pass just as well
    // over a router that refused everything.
    const { controller, requests } = build({
      allowedProviders: ['claude', 'acme'],
      catalogProvider: 'acme',
    })
    const { ctx, responseFacade } = extractCtx()

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.lengthOf(requests, 1)
    assert.equal(requests[0]!.model, 'acme-1', 'and it is dialed with the model the catalog named')
  })

  test('no guard fires on the request that was allowed', async ({ assert }) => {
    const { controller } = build({ allowedProviders: ['claude', 'acme'], catalogProvider: 'acme' })
    const { ctx } = extractCtx()

    await controller.extract(ctx)
    await settle()

    assert.lengthOf(
      captured.filter((event) => event.id === 'guard.ai_provider_allowlist'),
      0
    )
  })
})
