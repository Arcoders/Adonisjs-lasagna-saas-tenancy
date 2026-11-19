import { test } from '@japa/runner'
import { heldReservation } from '../../../helpers/quota_holds.js'
import AiEmbedController from '../../../../src/retrieval/ai_embed_controller.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIngestionQueue from '../../../../src/async/ingestion_queue.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type EmbeddingIngestionService from '../../../../src/retrieval/embedding_ingestion_service.js'
import type {
  IngestionResult,
  OffloadHolds,
} from '../../../../src/retrieval/embedding_ingestion_service.js'
import type {
  AiEmbeddingAuditEvent,
  AiEmbeddingAuditSink,
} from '../../../../src/audit/audit_seam.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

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
  tokenReservation: heldReservation({
    id: 'res-tokens',
    tenantId: fakeTenant.id,
    period: '2026-07-28',
    worstCase: 512,
    ttlMs: 60,
    operatorCeiling: true,
  }),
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

/**
 * Q7's witness, and the gap it closes was a real one rather than a hypothetical.
 *
 * `submit` dispatched whatever it was handed with no size check at all: the ceiling lived on the
 * BATCH payload shape and was applied from the controller, so a single ingest carrying a long
 * `sourceUrl` and a generous metadata object went to Redis unexamined. These cases drive the
 * SINGLE-ingest path, which is the one that had nothing, and they assert the class of the refusal
 * as well as the fact of it: an over-large payload is the caller's error, so it is a 400 naming the
 * ceiling, and not the `ingestion_queue_unavailable` 503 the dispatch catch produces, which would
 * invite a retry that cannot succeed.
 */
test.group('behavior: one serialized ceiling at the dispatch site', () => {
  const payload = (sourceUrl: string): never =>
    ({
      v: 1,
      tenantId: 'tenant-a',
      source: 'doc',
      sourceUrl,
      tokenReservation: heldReservation({ quota: 'aiTokens' }),
      costReservation: null,
      model: null,
      actorHash: null,
      submittedAt: new Date().toISOString(),
    }) as never

  test('a single-ingest payload over the ceiling is refused 400, not 503', async ({ assert }) => {
    const timeline: string[] = []
    const queue = fakeQueue({ timeline })

    try {
      await queue.submit(payload('https://example.test/'.padEnd(600_000, 'a')), 'job-1')
      assert.fail('an over-large payload must not reach the queue rail')
    } catch (error) {
      assert.instanceOf(error, AIException)
      assert.equal((error as AIException).aiCode, 'invalid_request')
      assert.equal((error as AIException).httpStatus, 400)
      assert.match((error as AIException).message, /queue ceiling is 524288/)
    }

    assert.deepEqual(timeline, [], 'nothing was dispatched')
  })

  test('an ordinary single-ingest payload still dispatches', async ({ assert }) => {
    // The other direction, so the case above cannot be satisfied by refusing everything.
    const timeline: string[] = []
    const queue = fakeQueue({ timeline })
    await queue.submit(payload('https://example.test/doc.txt'), 'job-2')
    assert.deepEqual(timeline, ['dispatch'])
  })

  test('a BATCH payload over the ceiling is refused by the same dispatch, also 400', async ({
    assert,
  }) => {
    // The batch had a ceiling and it was the controller's. This asserts the behaviour survived the
    // move, and survived it with the better error class: it used to be a 400 from the controller
    // and is now a 400 from the one place that writes to Redis.
    const timeline: string[] = []
    const queue = fakeQueue({ timeline })

    try {
      await queue.submitBatch(payload('https://example.test/'.padEnd(600_000, 'b')), 'job-3')
      assert.fail('an over-large batch must not reach the queue rail')
    } catch (error) {
      assert.equal((error as AIException).aiCode, 'invalid_request')
    }

    assert.deepEqual(timeline, [])
  })
})

/** A queue rail that either accepts a dispatch or throws, and answers status reads. */
function fakeQueue(options: {
  timeline: string[]
  dispatchThrows?: boolean
  job?: {
    state: string
    returnvalue?: unknown
    attemptsMade?: number
    progress?: unknown
  } | null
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
                  progress: options.job!.progress,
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

    // Answered, like every other body-shape refusal in this controller: the shared
    // gate chain maps a typed refusal onto its pinned status and its code, so the
    // client reads the same `{ error }` shape here as it does from chat.
    await controller({ ingestion: service, queue }).embed(ctx)
    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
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
      // Null on a single ingest, and null rather than absent: a client polling one
      // route for both kinds of job reads "there is no report" the same way every
      // time, instead of having to tell an absent key from an empty one.
      progress: null,
      batch: null,
    })
  })

  test('a running batch reports its counts and nothing else', async ({ assert }) => {
    const { service, timeline } = fakeIngestion()
    const queue = fakeQueue({
      timeline,
      job: {
        state: 'active',
        attemptsMade: 1,
        // Whatever the worker last published. Read defensively, because it is
        // whatever SOME build wrote into Redis and a client is about to be handed it.
        progress: {
          total: 4,
          completed: 2,
          failed: 1,
          skipped: 0,
          sourceUrl: 'https://docs.example.test/3.pdf',
        },
      },
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      params: { id: JOB_ID },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, queue }).jobStatus(ctx)

    const body = responseFacade.sentBody as Record<string, unknown>
    assert.deepEqual(body.progress, { total: 4, completed: 2, failed: 1, skipped: 0 })
    // Only the four counts survive, so a future job that publishes something richer
    // cannot leak it through this route by accident.
    assert.notInclude(JSON.stringify(body), 'docs.example.test')
  })

  test('a half-written progress value reads as no progress at all', async ({ assert }) => {
    // All-or-nothing rather than field-by-field defaults: a partial object would
    // read as authoritative counts that are simply wrong, which is worse for the
    // operator watching it than an honest null.
    for (const progress of [{ total: 4 }, { total: 4, completed: 'two' }, 'running', 7, null]) {
      const { service, timeline } = fakeIngestion()
      const queue = fakeQueue({ timeline, job: { state: 'active', progress } })
      const { ctx, responseFacade } = fakeHttpContext({
        tenant: fakeTenant,
        params: { id: JOB_ID },
        auth: { user: { id: 'u1' } },
      })

      await controller({ ingestion: service, queue }).jobStatus(ctx)

      const body = responseFacade.sentBody as Record<string, unknown>
      assert.isNull(body.progress, `${JSON.stringify(progress)} should read as null`)
    }
  })

  test('a finished batch reports per item, by index and never by URL', async ({ assert }) => {
    const { service, timeline } = fakeIngestion()
    const queue = fakeQueue({
      timeline,
      job: {
        state: 'completed',
        attemptsMade: 1,
        returnvalue: {
          total: 3,
          completed: 1,
          failed: 1,
          skipped: 1,
          count: 1,
          inserted: 1,
          model: 'text-embed',
          dimension: 4,
          items: [
            {
              index: 0,
              outcome: 'completed',
              reason: null,
              inserted: 1,
              sourceUrl: 'https://docs.example.test/0.pdf',
            },
            { index: 1, outcome: 'failed', reason: 'doc_fetch_blocked', inserted: 0 },
            { index: 2, outcome: 'skipped', reason: 'over_budget', inserted: 0 },
            { index: 3, outcome: 'exploded', reason: null, inserted: 0 },
          ],
        },
      },
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      params: { id: JOB_ID },
      auth: { user: { id: 'u1' } },
    })

    await controller({ ingestion: service, queue }).jobStatus(ctx)

    const body = responseFacade.sentBody as Record<string, unknown>
    // The aggregate fields still narrow, so a client that only knows the single
    // ingest's shape reads sensible numbers off a batch.
    assert.deepEqual(body.result, { count: 1, inserted: 1, model: 'text-embed', dimension: 4 })
    const batch = body.batch as { items: unknown[]; total: number }
    assert.equal(batch.total, 3)
    // Rebuilt field by field: the extra key on item 0 is dropped and the item with
    // an outcome that is not one of the three is not reported at all.
    assert.lengthOf(batch.items, 3)
    assert.notInclude(JSON.stringify(batch), 'docs.example.test')
    assert.notInclude(JSON.stringify(batch), 'exploded')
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
