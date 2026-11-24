import { test } from '@japa/runner'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import type RetrievalService from '../../../../src/retrieval/retrieval_service.js'
import type { RetrievalResult } from '../../../../src/retrieval/retrieval_service.js'
import type {
  AiRetrievalAuditEvent,
  AiRetrievalAuditSink,
} from '../../../../src/audit/audit_seam.js'
import { FakeQuota, makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AIMessage, AIProviderContract } from '../../../../src/config/ai_provider_contract.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * RAG into /ai/chat: a `retrieve` ask embeds the query, searches under
 * the document ACL, and folds the fenced matches into the context as a user turn
 * right before the question, then streams as usual. Non-RAG chat is untouched;
 * asking to retrieve with embeddings unconfigured is a 400.
 */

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

function fakeRetrieval(
  // R2. `dialed: true` on every fixture, because a fake that omits it is a fake asserting
  // something the service cannot return. The only fixture meaning "no provider ran" goes
  // through the REAL service, in `security_retrieval_zero_source_row.spec.ts`.
  result: RetrievalResult = { dialed: true, matches: [], model: 'text-embed', tokens: 3 }
): {
  service: RetrievalService
  box: { calls: number }
} {
  const box = { calls: 0 }
  const service = {
    providerFingerprint: 'fp',
    async retrieve() {
      box.calls += 1
      return result
    },
  } as unknown as RetrievalService
  return { service, box }
}

function capturingRetrievalAudit(): {
  sink: AiRetrievalAuditSink
  events: AiRetrievalAuditEvent[]
} {
  const events: AiRetrievalAuditEvent[] = []
  return { sink: { append: (e) => void events.push(e) }, events }
}

function build(opts: {
  retrieval?: RetrievalService
  config?: Partial<AiConfig>
  audit?: AiRetrievalAuditSink
}) {
  const { svc } = makeService(new FakeQuota())
  const { provider, seen } = capturingProvider()
  const registry = new AIProviderRegistry()
  registry.register(provider, { activate: true })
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
    retrieval: opts.retrieval,
    retrievalAudit: opts.audit,
    config: {
      allowedProviders: ['claude'],
      authorizeAIAccess: () => true,
      // These specs exercise the RAG flow, not the fail-closed ACL posture
      // (proven in security_retrieval_failclosed_default.spec.ts); acknowledge the
      // unscoped default so scope resolution reaches the retrieval service.
      acknowledgeUnscopedRetrieval: true,
      ...opts.config,
    } as AiConfig,
  })
  return { controller, seen }
}

test.group('chat RAG flow', () => {
  test('folds retrieved matches into a user turn right before the question', async ({ assert }) => {
    const { service } = fakeRetrieval({
      matches: [
        {
          id: 'd1',
          source: 'policy.md',
          contentHash: 'h1',
          content: 'REFUNDS ARE 30 DAYS',
          metadata: {},
          distance: 0.1,
        },
      ],
      dialed: true,
      model: 'text-embed',
      tokens: 4,
    })
    const audit = capturingRetrievalAudit()
    const { controller, seen } = build({ retrieval: service, audit: audit.sink })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: {
        messages: [
          { role: 'system', content: 'You are helpful' },
          { role: 'user', content: 'what is the refund policy?' },
        ],
        retrieve: { query: 'refunds' },
      },
    })

    await controller.chat(ctx)

    assert.lengthOf(seen, 1, 'the provider was called once')
    const messages = seen[0]!
    assert.lengthOf(messages, 3, 'system + retrieved block + user question')
    assert.equal(messages[0]!.role, 'system')
    assert.equal(messages[1]!.role, 'user', 'the retrieved block is a user turn')
    assert.include(messages[1]!.content, 'REFUNDS ARE 30 DAYS')
    assert.match(messages[1]!.content, /<retrieved_context index="1">/)
    assert.equal(messages[2]!.content, 'what is the refund policy?', 'the question stays last')

    // The RAG query embed is its own remote egress, so it carries its own
    // intent/settled pair on the retrieval seam.
    assert.deepEqual(
      audit.events.map((event) => event.outcome),
      ['intent', 'completed']
    )
    assert.equal(audit.events[1]!.matchCount, 1)
    assert.equal(audit.events[0]!.matchCount, 0, 'nothing is matched yet at intent time')
  })

  test('no retrieve field: messages pass through unchanged and retrieval is never called', async ({
    assert,
  }) => {
    const { service, box } = fakeRetrieval()
    const { controller, seen } = build({ retrieval: service })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'plain question' }] },
    })

    await controller.chat(ctx)

    assert.deepEqual(seen[0], [{ role: 'user', content: 'plain question' }])
    assert.equal(box.calls, 0)
  })

  test('a retrieve request with embeddings unconfigured is a 400 before any stream', async ({
    assert,
  }) => {
    // No retrieval service injected (mirrors the route not resolving it when
    // config.ai.embedding is absent).
    const { controller, seen } = build({})
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }], retrieve: { query: 'x' } },
    })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.lengthOf(seen, 0, 'the provider is never reached')
  })

  test('no matches: the messages are unchanged (nothing to inject)', async ({ assert }) => {
    const { service } = fakeRetrieval({
      dialed: true,
      matches: [],
      model: 'text-embed',
      tokens: 2,
    })
    const { controller, seen } = build({ retrieval: service })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }], retrieve: { query: 'x' } },
    })

    await controller.chat(ctx)
    assert.deepEqual(seen[0], [{ role: 'user', content: 'q' }])
  })
})

test.group('chat RAG provenance: the sources frame on the wire', () => {
  const retrieved = (source: string, contentHash: string) => ({
    id: 'd1',
    source,
    contentHash,
    content: 'REFUNDS ARE 30 DAYS',
    metadata: {},
    distance: 0.1,
  })

  test('a RAG turn emits one sources frame BEFORE the first token', async ({ assert }) => {
    const { service } = fakeRetrieval({
      dialed: true,
      matches: [retrieved('policy.md', 'a'.repeat(64)), retrieved('faq.md', 'b'.repeat(64))],
      model: 'text-embed',
      tokens: 3,
    })
    const { controller } = build({ retrieval: service })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }], retrieve: { query: 'x' } },
    })

    await controller.chat(ctx)

    const sourcesAt = res.output.indexOf('event: sources')
    const answerAt = res.output.indexOf('data: answer')
    assert.isAbove(sourcesAt, -1, 'the frame is written')
    assert.isBelow(sourcesAt, answerAt, 'and it lands ahead of the model text')
    assert.include(res.output, '"retrieved":2')
    assert.include(res.output, '"source":"policy.md"')
    assert.notInclude(res.output, 'REFUNDS ARE 30 DAYS', 'provenance never carries the content')
  })

  test('a non-RAG chat emits no sources frame at all', async ({ assert }) => {
    const { controller } = build({})
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
    })

    await controller.chat(ctx)
    assert.notInclude(res.output, 'event: sources')
  })

  test('a RAG turn that matched nothing emits no sources frame', async ({ assert }) => {
    const { service } = fakeRetrieval({
      dialed: true,
      matches: [],
      model: 'text-embed',
      tokens: 2,
    })
    const { controller } = build({ retrieval: service })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }], retrieve: { query: 'x' } },
    })

    await controller.chat(ctx)
    assert.notInclude(res.output, 'event: sources')
  })

  test('the frame is written exactly once, whatever the fragment count', async ({ assert }) => {
    const { service } = fakeRetrieval({
      dialed: true,
      matches: [retrieved('policy.md', 'h')],
      model: 'text-embed',
      tokens: 3,
    })
    const { controller } = build({ retrieval: service })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }], retrieve: { query: 'x' } },
    })

    await controller.chat(ctx)
    assert.lengthOf(res.output.split('event: sources'), 2, 'one occurrence, so one frame')
  })
})
