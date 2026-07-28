import { test } from '@japa/runner'
import AiEmbedController from '../../../../src/gateway/ai_embed_controller.js'
import TenantLivenessWatcher from '../../../../src/services/tenant_liveness_watcher.js'
import AiIngestionQueue from '../../../../src/services/ingestion_queue.js'
import AIException from '../../../../src/exceptions/ai_exception.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type EmbeddingIngestionService from '../../../../src/services/embedding_ingestion_service.js'
import type {
  IngestionResult,
  OffloadHolds,
} from '../../../../src/services/embedding_ingestion_service.js'
import type {
  AiEmbeddingAuditEvent,
  AiEmbeddingAuditSink,
} from '../../../../src/gateway/audit_seam.js'
import type { AiConfig } from '../../../../src/define_config.js'

/**
 * The offload's request-side lifecycle: what a submit answers, in what order it
 * spends, and what the status route will and will not tell a caller.
 *
 * The ordering assertions carry the weight. A 202 is a promise that the work will
 * be done, so the money has to be committed before it is made: reserving after the
 * enqueue would let a thousand jobs queue inside a budget that allows ten, each
 * one passing its own check on the way out. And the durable `intent` row has to be
 * written before anything is queued, for the same reason the inline path writes
 * one before its egress.
 */

const JOB_ID = '11111111-2222-4333-8444-555555555555'

const baseConfig = {
  allowedProviders: ['claude'],
  authorizeAIAccess: () => true,
  embedding: { authorizeIngestion: () => true, ingestion: { enabled: true } },
} as unknown as AiConfig

const inlineConfig = {
  allowedProviders: ['claude'],
  authorizeAIAccess: () => true,
  embedding: { authorizeIngestion: () => true },
} as unknown as AiConfig

const holds: OffloadHolds = {
  tokenReservation: {
    id: 'res-tokens',
    tenantId: fakeTenant.id,
    quota: 'aiTokens',
    day: '2026-07-28',
    worstCase: 512,
    ttl: 60,
    op: true,
  },
  costReservation: null,
}

const inlineResult: IngestionResult = {
  ids: ['id-1'],
  count: 1,
  inserted: 1,
  model: 'text-embed',
  dimension: 4,
  tokens: 9,
}

function auditRecorder(): { sink: AiEmbeddingAuditSink; events: AiEmbeddingAuditEvent[] } {
  const events: AiEmbeddingAuditEvent[] = []
  return { sink: { append: (e) => void events.push(e) }, events }
}

/** An ingestion service that records the offload calls made against it. */
function fakeIngestion(options: { reserveThrows?: AIException } = {}) {
  const timeline: string[] = []
  const service = {
    providerFingerprint: 'fp-123',
    async ingest() {
      timeline.push('inline-ingest')
      return inlineResult
    },
    async reserveForOffload() {
      timeline.push('reserve')
      if (options.reserveThrows) throw options.reserveThrows
      return holds
    },
    async releaseOffloadHolds() {
      timeline.push('release')
    },
  } as unknown as EmbeddingIngestionService
  return { service, timeline }
}

/** A queue rail that either accepts a dispatch or throws, and answers status reads. */
function fakeQueue(options: {
  timeline: string[]
  dispatchThrows?: boolean
  job?: { state: string; returnvalue?: unknown; attemptsMade?: number } | null
  statusThrows?: boolean
}): AiIngestionQueue {
  return new AiIngestionQueue({
    queue: {
      dispatch: async () => {
        options.timeline.push('dispatch')
        if (options.dispatchThrows) throw new Error('redis down')
      },
      withTempQueue: async (_tenantId, fn) => {
        if (options.statusThrows) throw new Error('redis down')
        return fn({
          getJob: async () =>
            options.job
              ? {
                  getState: async () => options.job!.state,
                  attemptsMade: options.job!.attemptsMade ?? 0,
                  returnvalue: options.job!.returnvalue,
                }
              : null,
        })
      },
    },
  })
}

function controller(deps: {
  ingestion: EmbeddingIngestionService
  queue?: AiIngestionQueue | undefined
  audit?: AiEmbeddingAuditSink
  config?: AiConfig
}): AiEmbedController {
  return new AiEmbedController({
    ingestion: deps.ingestion,
    liveness: new TenantLivenessWatcher(),
    config: deps.config ?? baseConfig,
    audit: deps.audit,
    ingestionQueue: deps.queue,
    newJobId: () => JOB_ID,
  })
}

test.group('behavior: the async ingestion offload submits', () => {
  test('a sourceUrl ingest answers 202 with a job id, and reserves before it enqueues', async ({
    assert,
  }) => {
    const { service, timeline } = fakeIngestion()
    const { sink, events } = auditRecorder()
    const queue = fakeQueue({ timeline })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'doc-1', sourceUrl: 'https://example.test/doc.txt' },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, queue, audit: sink }).embed(ctx)

    assert.equal(responseFacade.sentStatus, 202)
    assert.deepEqual(responseFacade.sentBody, { jobId: JOB_ID, state: 'queued' })
    assert.deepEqual(timeline, ['reserve', 'dispatch'])
    assert.notInclude(timeline, 'inline-ingest')
    // The durable intent row is written before anything is queued, exactly as the
    // inline path writes one before its egress. The job writes the matching
    // `completed` row, so the submit records only the intent.
    assert.deepEqual(
      events.map((e) => e.outcome),
      ['intent']
    )
  })

  test('a queue that will not take the job is a 503, and never runs inline', async ({ assert }) => {
    const { service, timeline } = fakeIngestion()
    const { sink, events } = auditRecorder()
    const queue = fakeQueue({ timeline, dispatchThrows: true })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'doc-1', sourceUrl: 'https://example.test/doc.txt' },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, queue, audit: sink }).embed(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'ingestion_queue_unavailable' })
    // Falling back inline would re-impose the very request deadline the offload
    // exists to remove, on the day the infrastructure is least healthy.
    assert.notInclude(timeline, 'inline-ingest')
    // And the holds go straight back rather than sitting until the reservation TTL:
    // the TTL is the backstop for a job that vanished, not an excuse for a submit we
    // know did not happen.
    assert.deepEqual(timeline, ['reserve', 'dispatch', 'release'])
    assert.deepEqual(
      events.map((e) => e.outcome),
      ['intent', 'failed_preflight']
    )
  })

  test('a refused reservation never reaches the queue', async ({ assert }) => {
    const { service, timeline } = fakeIngestion({
      reserveThrows: new AIException('over_budget', 'no budget left'),
    })
    const queue = fakeQueue({ timeline })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'doc-1', sourceUrl: 'https://example.test/doc.txt' },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, queue }).embed(ctx)

    // The 402 arrives INSTEAD of the 202, never after it: a job id is a promise the
    // work will happen, and it must not be handed to a tenant who cannot pay for it.
    assert.equal(responseFacade.sentStatus, 402)
    assert.deepEqual(timeline, ['reserve'])
  })

  test('a body carrying both a sourceUrl and inline input is refused, not half-ingested', async ({
    assert,
  }) => {
    const { service, timeline } = fakeIngestion()
    const queue = fakeQueue({ timeline })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: {
        source: 'doc-1',
        sourceUrl: 'https://example.test/doc.txt',
        input: ['an inline chunk'],
      },
      auth: { user: { id: 'u1' } },
    })

    // Thrown, like every other body-shape refusal in this controller: it happens
    // before the audit/liveness frame opens, so the host's exception handler renders
    // the AIException's own 400 rather than the controller writing a response.
    await assert.rejects(
      () => controller({ ingestion: service, queue }).embed(ctx),
      /a sourceUrl or an input array, not both/
    )
    assert.isUndefined(responseFacade.sentStatus)
    assert.deepEqual(timeline, [], 'a refused body costs nothing')
  })

  test('with the offload off, a sourceUrl ingest runs inline exactly as before', async ({
    assert,
  }) => {
    const { service, timeline } = fakeIngestion()
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'doc-1', sourceUrl: 'https://example.test/doc.txt', input: ['also inline'] },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, config: inlineConfig }).embed(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.deepEqual(timeline, ['inline-ingest'])
  })

  test('an unwired queue keeps the request inline even when the config says on', async ({
    assert,
  }) => {
    // An absent seam reads as "the offload is not available here". The alternative,
    // treating `enabled: true` as authoritative over an unwired queue, would turn a
    // wiring mistake into a 503 on every ingest.
    const { service, timeline } = fakeIngestion()
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'doc-1', sourceUrl: 'https://example.test/doc.txt' },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, queue: undefined }).embed(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.deepEqual(timeline, ['inline-ingest'])
  })
})

test.group('behavior: the async ingestion status route', () => {
  test('a completed job reports its counts, without the row ids', async ({ assert }) => {
    const { service, timeline } = fakeIngestion()
    const queue = fakeQueue({
      timeline,
      job: {
        state: 'completed',
        attemptsMade: 1,
        returnvalue: { count: 1, inserted: 1, model: 'text-embed', dimension: 4 },
      },
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      params: { id: JOB_ID },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, queue }).jobStatus(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.deepEqual(responseFacade.sentBody, {
      id: JOB_ID,
      state: 'completed',
      attempts: 1,
      result: { count: 1, inserted: 1, model: 'text-embed', dimension: 4 },
    })
  })

  test('BullMQ waiting states collapse to one client-visible "queued"', async ({ assert }) => {
    // The vocabulary is deliberately smaller than the backend's: `waiting` versus
    // `delayed` is not a distinction a client can act on, and exporting the backend's
    // own names would make the queue implementation part of the HTTP contract.
    for (const backendState of ['waiting', 'delayed', 'prioritized', 'waiting-children']) {
      const { service, timeline } = fakeIngestion()
      const queue = fakeQueue({ timeline, job: { state: backendState } })
      const { ctx, responseFacade } = fakeHttpContext({
        tenant: fakeTenant,
        params: { id: JOB_ID },
        auth: { user: { id: 'u1' } },
      })
      await controller({ ingestion: service, queue }).jobStatus(ctx)
      assert.deepEqual(
        (responseFacade.sentBody as { state: string }).state,
        'queued',
        `${backendState} should read as queued`
      )
    }
  })

  test('an unknown id, a malformed id and a disabled offload all answer the same 404', async ({
    assert,
  }) => {
    // Collapsing them is deliberate: telling "not yours" apart from "not here" is an
    // existence oracle over another tenant's job ids.
    const { service, timeline } = fakeIngestion()

    const unknown = fakeHttpContext({
      tenant: fakeTenant,
      params: { id: JOB_ID },
      auth: { user: { id: 'u1' } },
    })
    await controller({ ingestion: service, queue: fakeQueue({ timeline, job: null }) }).jobStatus(
      unknown.ctx
    )
    assert.equal(unknown.responseFacade.sentStatus, 404)

    const malformed = fakeHttpContext({
      tenant: fakeTenant,
      params: { id: 'not-a-uuid' },
      auth: { user: { id: 'u1' } },
    })
    await controller({ ingestion: service, queue: fakeQueue({ timeline }) }).jobStatus(
      malformed.ctx
    )
    assert.equal(malformed.responseFacade.sentStatus, 404)
    assert.deepEqual(
      malformed.responseFacade.sentBody,
      { error: 'ingestion_job_not_found' },
      'a malformed id is answered without a Redis round trip, and says nothing extra'
    )

    const disabled = fakeHttpContext({
      tenant: fakeTenant,
      params: { id: JOB_ID },
      auth: { user: { id: 'u1' } },
    })
    await controller({ ingestion: service, queue: undefined, config: inlineConfig }).jobStatus(
      disabled.ctx
    )
    assert.equal(disabled.responseFacade.sentStatus, 404)
  })

  test('a queue read outage is reported, never invented', async ({ assert }) => {
    const { service, timeline } = fakeIngestion()
    const queue = fakeQueue({ timeline, statusThrows: true })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      params: { id: JOB_ID },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, queue }).jobStatus(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'ingestion_queue_unavailable' })
  })
})
