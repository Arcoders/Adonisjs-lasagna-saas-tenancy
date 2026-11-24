import { test } from '@japa/runner'
import AiRetrieveController from '../../../../src/retrieval/ai_retrieve_controller.js'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import RetrievalService from '../../../../src/retrieval/retrieval_service.js'
import type { RetrievalServiceDeps } from '../../../../src/retrieval/retrieval_service.js'
import VectorStoreService from '../../../../src/retrieval/vector_store_service.js'
import type {
  AiRetrievalAuditEvent,
  AiRetrievalAuditSink,
} from '../../../../src/audit/audit_seam.js'
import type { AIEmbeddingProviderContract } from '../../../../src/config/ai_embedding_contract.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AIProviderContract } from '../../../../src/config/ai_provider_contract.js'
import type { QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import { fakeVectorEnv } from '../../../helpers/fake_vector_db.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { FakeQuota, makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import { settledLike, heldReservation } from '../../../helpers/quota_holds.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * R2 (D13-I2). A retrieval that dialed NOTHING does not write a model name into the audit row.
 *
 * The defect, filed at `retrieval_service.ts:128`: a sources allow-list authorizing zero documents
 * can never match a row, so the service short-circuits without spending an embed, and the shipped
 * short-circuit returned `model: request.model ?? ''`. `RetrievalResult` had `model: string` and
 * `tokens: number` on one interface, so that arm HAD to invent both, and what it invented was the
 * client's asked-for name in a column whose own docblock reads "the effective embedding model the
 * provider reported, never the requested name". On an append-only trail, for ever.
 *
 * ## WHY THIS SPEC USES THE REAL SERVICE AND NOT A DOUBLE
 *
 * The short-circuit lives inside `RetrievalService.retrieve`, so every spec that hands a
 * controller a fake retrieval bypasses the subject entirely. Both cases below build the real
 * service over the fake vector environment and assert the provider was never dialed, which is the
 * half that proves the short-circuit is what produced the row.
 *
 * ## THE TWO SPELLINGS OF ONE DEFECT, which is why there are two cases
 *
 * On `/ai/retrieve` the client names the model, so the row recorded a CLIENT STRING. On the chat
 * RAG path `request.model` is undefined, so the row recorded `''`. The panel's narrowing matters
 * because the first reads as a client-controlled write and the second does not; both are an ACL
 * that authorized nothing, audited as a completed search against a model nobody ran.
 *
 * `null` is the value and not `''` or `0`, per the doctrine at `audit_seam.ts:75-78`: null means
 * "not metered" and zero means "metered, at nothing". An empty string and a zero reconcile
 * silently as facts in a spend report. A null cannot.
 */

const reservation = heldReservation({ id: 'r', tenantId: 'tenant-a' })

/** A finite length-8 vector matching the fake store's default dimension. */
const eightVec = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]

function realRetrieval(): { service: RetrievalService; dials: { n: number } } {
  const dials = { n: 0 }
  const env = fakeVectorEnv({ dimension: 8, searchHits: [] })
  const provider: AIEmbeddingProviderContract = {
    name: 'mock-embedding',
    capabilities: { embedding: true },
    async verifyConfig() {},
    async embed(req) {
      dials.n += 1
      return {
        embeddings: req.input.map(() => eightVec),
        model: 'eff-model',
        dimension: 8,
        tokens: 7,
      }
    },
  }
  const quota: RetrievalServiceDeps['quota'] = {
    async reserve(): Promise<QuotaReservation> {
      return reservation
    },
    async settle(r, used): Promise<SettleOutcome> {
      return settledLike(r, used)
    },
    async release() {
      return 0
    },
  }
  const service = new RetrievalService({
    store: new VectorStoreService(env.deps),
    provider,
    quota,
    circuit: testCircuit(),
    emitMetric: () => {},
    config: undefined,
    aiConfig: undefined,
  })
  return { service, dials }
}

function capturingAudit(): { sink: AiRetrievalAuditSink; events: AiRetrievalAuditEvent[] } {
  const events: AiRetrievalAuditEvent[] = []
  return { sink: { append: (event) => void events.push(event) }, events }
}

function streamingProvider(): AIProviderContract {
  return {
    name: 'claude',
    contractVersion: 2,
    capabilities: { streaming: true },
    async verifyConfig() {},
    async *stream() {
      yield { data: 'answer', tokens: 1 }
    },
  }
}

test.group('security | a retrieval that dialed nothing records no model', () => {
  test('/ai/retrieve: the completed row is model null, not the name the client asked for', async ({
    assert,
  }) => {
    const { service, dials } = realRetrieval()
    const audit = capturingAudit()
    const controller = new AiRetrieveController({
      retrieval: service,
      liveness: new TenantLivenessWatcher(),
      audit: audit.sink,
      config: {
        allowedProviders: ['claude'],
        authorizeAIAccess: () => true,
        retrieval: {
          // The zero-source ACL: authorized to read nothing, which is a legitimate verdict and
          // the one the short-circuit exists for.
          retrievalFilter: () => ({ kind: 'sources', sources: [] }),
        },
      } as AiConfig,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { query: 'refund policy', model: 'text-embedding-3-large' },
      auth: { user: { id: 'u1' } },
    })

    await controller.retrieve(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.equal(dials.n, 0, 'a scope that sees nothing costs nothing: no provider was dialed')
    const completed = audit.events.filter((event) => event.outcome === 'completed')
    assert.lengthOf(completed, 1)
    assert.isNull(
      completed[0]!.model,
      'the client asked for text-embedding-3-large and nothing ran, so the column that means ' +
        '"the model the provider reported" is null rather than the name the client typed'
    )
    assert.equal(completed[0]!.tokens, 0)
    assert.equal(completed[0]!.matchCount, 0)
    const intent = audit.events.filter((event) => event.outcome === 'intent')
    assert.equal(
      intent[0]!.model,
      'text-embedding-3-large',
      'the INTENT row still carries what was asked for, which is the one row that means that'
    )
  })

  test('the chat RAG path: the same arm, where the shipped value was an empty string', async ({
    assert,
  }) => {
    const { service, dials } = realRetrieval()
    const audit = capturingAudit()
    const { svc } = makeService(new FakeQuota())
    const registry = new AIProviderRegistry()
    registry.register(streamingProvider(), { activate: true })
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
      retrievalAudit: audit.sink,
      config: {
        allowedProviders: ['claude'],
        authorizeAIAccess: () => true,
        retrieval: {
          retrievalFilter: () => ({ kind: 'sources', sources: [] }),
        },
      } as AiConfig,
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: {
        messages: [{ role: 'user', content: 'what is the refund policy' }],
        retrieve: { query: 'refund policy' },
      },
    })

    await controller.chat(ctx)

    assert.equal(dials.n, 0, 'no provider was dialed on this path either')
    const completed = audit.events.filter((event) => event.outcome === 'completed')
    assert.lengthOf(completed, 1)
    assert.isNull(
      completed[0]!.model,
      'the chat RAG call passes no model at all, so the shipped value here was the empty string: ' +
        'the same defect in the other spelling, and `` reconciles as a fact while null cannot'
    )
    assert.equal(completed[0]!.tokens, 0)
  })
})
