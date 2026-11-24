import { test } from '@japa/runner'
import AiRetrieveController from '../../../../src/retrieval/ai_retrieve_controller.js'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import type RetrievalService from '../../../../src/retrieval/retrieval_service.js'
import type AiRateLimiter from '../../../../src/cost/ai_rate_limiter.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { FakeQuota, makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AIMessage, AIProviderContract } from '../../../../src/config/ai_provider_contract.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The fail-closed retrieval default, mirroring the mount gate.
 * With embeddings configured but NO `retrievalFilter` wired and NO
 * `acknowledgeUnscopedRetrieval`, BOTH retrieval entry points refuse with a 403
 * `retrieval_denied` and a `guard.ai_retrieval_denied` `{reason:
 * 'unscoped_unacknowledged'}` trip, before any reservation or query embed: a host
 * that never made the scoping decision cannot silently serve the whole corpus.
 */

const UNSCOPED = { allowedProviders: ['claude'], authorizeAIAccess: () => true } as AiConfig

function retrievalSpy(): { service: RetrievalService; state: { calls: number } } {
  const state = { calls: 0 }
  const service = {
    providerFingerprint: 'fp',
    async retrieve() {
      state.calls += 1
      return { dialed: true, matches: [], model: 'm', tokens: 0 }
    },
  } as unknown as RetrievalService
  return { service, state }
}

function countingRateLimiter(): { rateLimiter: AiRateLimiter; state: { calls: number } } {
  const state = { calls: 0 }
  const rateLimiter = {
    async check() {
      state.calls += 1
    },
  } as unknown as AiRateLimiter
  return { rateLimiter, state }
}

function capturingProvider(): { provider: AIProviderContract; seen: AIMessage[][] } {
  const seen: AIMessage[][] = []
  const provider: AIProviderContract = {
    name: 'claude',
    contractVersion: 2,
    capabilities: { streaming: true },
    async verifyConfig() {},
    async *stream(request) {
      seen.push(request.messages.map((m) => ({ ...m })))
      yield { data: 'answer', tokens: 1 }
    },
  }
  return { provider, seen }
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

test.group('retrieval fail-closed default', (group) => {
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

  test('/ai/retrieve refuses (403 retrieval_denied) and spends nothing', async ({ assert }) => {
    const { service, state } = retrievalSpy()
    const controller = new AiRetrieveController({
      retrieval: service,
      liveness: new TenantLivenessWatcher(),
      config: UNSCOPED,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { query: 'refund policy' },
      auth: { user: { id: 'u1' } },
    })

    await controller.retrieve(ctx)
    await settle()

    // The refusal is the gate chain's to answer with, so it is read off the response
    // rather than caught: same code, same pinned 403, and now also an audit row.
    assert.equal(responseFacade.sentStatus, 403)
    assert.deepEqual(responseFacade.sentBody, { error: 'retrieval_denied' })
    assert.equal(state.calls, 0, 'a refused retrieval never reaches the reserve/embed machine')
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.id, 'guard.ai_retrieval_denied')
    assert.equal(captured[0]!.metadata.reason, 'unscoped_unacknowledged')
  })

  test('RAG-in-chat refuses (403 retrieval_denied) before the provider is reached', async ({
    assert,
  }) => {
    const { svc } = makeService(new FakeQuota())
    const { provider, seen } = capturingProvider()
    const registry = new AIProviderRegistry()
    registry.register(provider, { activate: true })
    const { service, state } = retrievalSpy()
    const controller = new AiChatController({
      stream: svc,
      registry,
      idempotency: new AiIdempotencyService({
        store: {
          async get() {},
          getShared: noSharedTier,
          setShared: noSharedWrite,
          hasSharedTier: claimsSharedTier,
          async set() {},
        },
        macKey: deriveAiIdempotencyMacKey('test-app-key'),
      }),
      liveness: new TenantLivenessWatcher(),
      circuit: testCircuit(),
      retrieval: service,
      config: UNSCOPED,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }], retrieve: { query: 'x' } },
    })

    await controller.chat(ctx)
    await settle()

    assert.equal(responseFacade.sentStatus, 403)
    assert.deepEqual(responseFacade.sentBody, { error: 'retrieval_denied' })
    assert.lengthOf(seen, 0, 'the provider is never reached')
    assert.equal(state.calls, 0, 'the retrieval service is never called')
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.id, 'guard.ai_retrieval_denied')
    assert.equal(captured[0]!.metadata.reason, 'unscoped_unacknowledged')
  })

  test('the rate-limit hit is spent only AFTER the ACL passes (refused = 0, acknowledged = 1)', async ({
    assert,
  }) => {
    const makeChat = (config: AiConfig, rateLimiter: AiRateLimiter) => {
      const { svc } = makeService(new FakeQuota())
      const { provider } = capturingProvider()
      const registry = new AIProviderRegistry()
      registry.register(provider, { activate: true })
      const { service } = retrievalSpy()
      return new AiChatController({
        stream: svc,
        registry,
        idempotency: new AiIdempotencyService({
          store: {
            async get() {},
            getShared: noSharedTier,
            setShared: noSharedWrite,
            hasSharedTier: claimsSharedTier,
            async set() {},
          },
          macKey: deriveAiIdempotencyMacKey('test-app-key'),
        }),
        liveness: new TenantLivenessWatcher(),
        circuit: testCircuit(),
        retrieval: service,
        rateLimiter,
        config,
      })
    }
    const ragBody = { messages: [{ role: 'user', content: 'q' }], retrieve: { query: 'x' } }

    // Refused by the fail-closed default: the limiter is never reached (the bug this
    // guards against was the chat path consuming a hit before the ACL 403).
    const refused = countingRateLimiter()
    const denied = fakeHttpContext({ tenant: fakeTenant, body: ragBody })
    await makeChat(UNSCOPED, refused.rateLimiter).chat(denied.ctx)
    await settle()
    assert.equal(denied.responseFacade.sentStatus, 403)
    assert.equal(refused.state.calls, 0, 'a refused RAG-chat must not burn a rate-limit hit')

    // Acknowledged: the ACL passes, so the limiter IS consulted (control).
    const allowed = countingRateLimiter()
    const ok = fakeHttpContext({ tenant: fakeTenant, body: ragBody })
    await makeChat(
      { ...UNSCOPED, acknowledgeUnscopedRetrieval: true } as AiConfig,
      allowed.rateLimiter
    ).chat(ok.ctx)
    await settle()
    assert.equal(allowed.state.calls, 1, 'once the ACL passes, the rate limiter is consulted')
  })
})
