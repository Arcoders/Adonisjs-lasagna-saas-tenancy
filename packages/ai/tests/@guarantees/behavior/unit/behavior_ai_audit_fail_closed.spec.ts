import { test } from '@japa/runner'
import AiEmbedController from '../../../../src/retrieval/ai_embed_controller.js'
import AiRetrieveController from '../../../../src/retrieval/ai_retrieve_controller.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type EmbeddingIngestionService from '../../../../src/retrieval/embedding_ingestion_service.js'
import type RetrievalService from '../../../../src/retrieval/retrieval_service.js'
import type {
  AiEmbeddingAuditSink,
  AiRetrievalAuditSink,
} from '../../../../src/audit/audit_seam.js'

/** A sink standing in for the DB-backed writer during an audit-DB outage. */
function downAudit<T>(): T {
  return {
    async append() {
      throw new AIException(
        'audit_write_failed',
        'Refusing to complete the request: the AI audit row could not be written.'
      )
    },
  } as unknown as T
}

/**
 * A sink whose INTENT write lands and whose settled write fails, the shape that
 * isolates "a best-effort failure-audit must not mask the real error" from the
 * separate, fail-closed guarantee that no intent means no egress.
 */
function settleDownAudit<T>(): { sink: T; events: Array<{ outcome: string }> } {
  const events: Array<{ outcome: string }> = []
  const sink = {
    async append(event: { outcome: string }) {
      events.push(event)
      if (event.outcome === 'intent') return
      throw new AIException(
        'audit_write_failed',
        'Refusing to complete the request: the AI audit row could not be written.'
      )
    },
  } as unknown as T
  return { sink, events }
}

const embedConfig = {
  allowedProviders: ['claude'],
  authorizeAIAccess: () => true,
  embedding: { authorizeIngestion: () => true },
} as unknown as AiConfig

// Retrieval is fail-closed by default; acknowledge the tenant-wide posture so
// the request reaches the success path where the audit write matters.
const retrieveConfig = {
  allowedProviders: ['claude'],
  authorizeAIAccess: () => true,
  embedding: {},
  acknowledgeUnscopedRetrieval: true,
} as unknown as AiConfig

const okIngest = {
  providerFingerprint: 'fp',
  async ingest() {
    return { ids: ['i'], count: 1, inserted: 1, model: 'text-embed', dimension: 4, tokens: 9 }
  },
} as unknown as EmbeddingIngestionService

const okRetrieve = {
  providerFingerprint: 'fp',
  async retrieve() {
    // R2. `dialed: true`: this double stands in for a search that reached the provider, and
    // the `dialed: false` member exists only for the zero-source short-circuit inside the real
    // service. The cast below hides the shape from the compiler, so it is written out by hand.
    return {
      dialed: true,
      matches: [{ id: 'm', content: 'c', metadata: {}, distance: 0.1 }],
      model: 'text-embed',
      tokens: 3,
    }
  },
} as unknown as RetrievalService

test.group('behavior: AI audit fail-closed at the pre-response controllers', () => {
  test('an audit-write outage on a completed embed is a fail-closed 503, not a silent 200', async ({
    assert,
  }) => {
    const controller = new AiEmbedController({
      ingestion: okIngest,
      liveness: new TenantLivenessWatcher(),
      config: embedConfig,
      audit: downAudit<AiEmbeddingAuditSink>(),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'd', input: ['x'] },
      auth: { user: { id: 'u' } },
    })
    await controller.embed(ctx)
    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'audit_write_failed' })
  })

  test('an audit-write outage on a completed retrieve is a fail-closed 503', async ({ assert }) => {
    const controller = new AiRetrieveController({
      retrieval: okRetrieve,
      liveness: new TenantLivenessWatcher(),
      config: retrieveConfig,
      audit: downAudit<AiRetrievalAuditSink>(),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { query: 'q' },
      auth: { user: { id: 'u' } },
    })
    await controller.retrieve(ctx)
    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'audit_write_failed' })
  })

  test('a genuine ingest failure keeps its own status; the best-effort failure-audit never masks it', async ({
    assert,
  }) => {
    const overBudget = {
      providerFingerprint: 'fp',
      async ingest() {
        throw new AIException('over_budget', 'at the plan budget')
      },
    } as unknown as EmbeddingIngestionService
    // The intent lands (so the ingest actually runs) and everything after it
    // fails. Using a wholly-down sink here would prove nothing about masking: the
    // request would be refused before `ingest` was ever called.
    const { sink } = settleDownAudit<AiEmbeddingAuditSink>()
    const controller = new AiEmbedController({
      ingestion: overBudget,
      liveness: new TenantLivenessWatcher(),
      config: embedConfig,
      audit: sink,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'd', input: ['x'] },
    })
    await controller.embed(ctx)
    assert.equal(responseFacade.sentStatus, 402)
    assert.deepEqual(responseFacade.sentBody, { error: 'over_budget' })
  })

  test('no durable intent means no egress: an audit outage refuses BEFORE the embed runs', async ({
    assert,
  }) => {
    // The whole point of the pre-flight row. A process that dies between the
    // provider call and the settled write must still leave evidence the call
    // happened, which is only possible if the evidence is written first, which in
    // turn is only meaningful if failing to write it stops the call.
    let ingested = false
    const spyIngest = {
      providerFingerprint: 'fp',
      async ingest() {
        ingested = true
        return { ids: ['i'], count: 1, inserted: 1, model: 'text-embed', dimension: 4, tokens: 9 }
      },
    } as unknown as EmbeddingIngestionService
    const controller = new AiEmbedController({
      ingestion: spyIngest,
      liveness: new TenantLivenessWatcher(),
      config: embedConfig,
      audit: downAudit<AiEmbeddingAuditSink>(),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'd', input: ['x'] },
    })

    await controller.embed(ctx)

    assert.isFalse(ingested, 'the embedding egress must not run without a durable intent row')
    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'audit_write_failed' })
  })

  test('a retrieval with no durable intent never reaches the query embed', async ({ assert }) => {
    let retrieved = false
    const spyRetrieve = {
      providerFingerprint: 'fp',
      async retrieve() {
        retrieved = true
        return { dialed: true, matches: [], model: 'text-embed', tokens: 3 }
      },
    } as unknown as RetrievalService
    const controller = new AiRetrieveController({
      retrieval: spyRetrieve,
      liveness: new TenantLivenessWatcher(),
      config: retrieveConfig,
      audit: downAudit<AiRetrievalAuditSink>(),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { query: 'q' },
      auth: { user: { id: 'u' } },
    })

    await controller.retrieve(ctx)

    assert.isFalse(retrieved, 'the query embed must not run without a durable intent row')
    assert.equal(responseFacade.sentStatus, 503)
  })
})
