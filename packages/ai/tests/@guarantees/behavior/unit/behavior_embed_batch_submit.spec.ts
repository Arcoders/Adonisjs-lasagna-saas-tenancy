import { test } from '@japa/runner'
import { heldReservation, heldId } from '../../../helpers/quota_holds.js'
import AiEmbedController from '../../../../src/gateway/ai_embed_controller.js'
import TenantLivenessWatcher from '../../../../src/services/tenant_liveness_watcher.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import AiIngestionQueue from '../../../../src/services/ingestion_queue.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type {
  AiEmbeddingAuditEvent,
  AiEmbeddingAuditSink,
} from '../../../../src/gateway/audit_seam.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type EmbeddingIngestionService from '../../../../src/services/embedding_ingestion_service.js'
import type { OffloadHolds } from '../../../../src/services/embedding_ingestion_service.js'
import type { AiBatchJobPayload } from '../../../../src/services/batch_offload.js'
import type { QuotaReservation } from '@adonisjs-lasagna/sol/metering'

/**
 * The submit half. Everything here is about the order money is committed in: the
 * 402 has to arrive instead of the 202, never after it, and a submit that does not
 * complete must not leave twenty-five documents' worth of a tenant's budget held
 * until a TTL expires.
 */

function configWith(ingestion: object | undefined, maxMetadataBytes?: number): AiConfig {
  return {
    allowedProviders: ['claude'],
    authorizeAIAccess: () => true,
    embedding: { authorizeIngestion: () => true, ingestion, maxMetadataBytes },
  } as unknown as AiConfig
}

const CONFIG = configWith({ enabled: true, maxDocuments: 3 })

function reservation(id: string): QuotaReservation {
  return heldReservation({ id, tenantId: fakeTenant.id, worstCase: 10 })
}

function fakeIngestion(options: { failReserveOn?: number } = {}): {
  service: EmbeddingIngestionService
  reserved: string[]
  released: string[]
} {
  const reserved: string[] = []
  const released: string[] = []
  const service = {
    providerFingerprint: 'fp-123',
    async reserveForOffload(): Promise<OffloadHolds> {
      const n = reserved.length
      if (options.failReserveOn === n) {
        throw new AIException('over_budget', 'the tenant is at its plan limit')
      }
      reserved.push(`tok-${n}`)
      return { tokenReservation: reservation(`tok-${n}`), costReservation: null }
    },
    async releaseOffloadHolds(holds: OffloadHolds) {
      released.push(heldId(holds.tokenReservation))
    },
  } as unknown as EmbeddingIngestionService
  return { service, reserved, released }
}

function fakeQueue(options: { dispatchThrows?: boolean } = {}): {
  queue: AiIngestionQueue
  dispatched: { jobName: string; payload: AiBatchJobPayload }[]
} {
  const dispatched: { jobName: string; payload: AiBatchJobPayload }[] = []
  const queue = new AiIngestionQueue({
    queue: {
      async dispatch(_tenantId, jobName, payload) {
        if (options.dispatchThrows) throw new Error('redis is down')
        dispatched.push({ jobName, payload: payload as unknown as AiBatchJobPayload })
      },
      async withTempQueue() {
        throw new Error('not used')
      },
    },
  })
  return { queue, dispatched }
}

function auditRecorder(): { sink: AiEmbeddingAuditSink; events: AiEmbeddingAuditEvent[] } {
  const events: AiEmbeddingAuditEvent[] = []
  return { sink: { append: (e) => void events.push(e) }, events }
}

const ITEMS = [
  { source: 'contract-1', sourceUrl: 'https://docs.example.test/1.pdf' },
  { source: 'contract-2', sourceUrl: 'https://docs.example.test/2.pdf' },
]

function build(
  overrides: {
    config?: AiConfig
    ingestion?: EmbeddingIngestionService
    queue?: AiIngestionQueue | undefined
    audit?: AiEmbeddingAuditSink
  } = {}
) {
  return new AiEmbedController({
    ingestion: overrides.ingestion ?? fakeIngestion().service,
    liveness: new TenantLivenessWatcher(),
    config: overrides.config ?? CONFIG,
    audit: overrides.audit,
    ingestionQueue: 'queue' in overrides ? overrides.queue : fakeQueue().queue,
    newJobId: () => '11111111-2222-4333-8444-555555555555',
  })
}

test.group('batch submit: the happy path', () => {
  test('a batch answers 202 with the job id and the count it accepted', async ({ assert }) => {
    const { queue, dispatched } = fakeQueue()
    const controller = build({ queue })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { items: ITEMS },
    })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 202)
    assert.deepEqual(responseFacade.sentBody, {
      jobId: '11111111-2222-4333-8444-555555555555',
      state: 'queued',
      total: 2,
    })
    // A SECOND job name, so a host worker dispatches on the name rather than
    // sniffing the payload's shape.
    assert.equal(dispatched[0]!.jobName, 'lasagna.ai.IngestBatch')
    assert.lengthOf(dispatched[0]!.payload.items, 2)
  })

  test('every document is reserved for BEFORE anything is queued', async ({ assert }) => {
    const { service, reserved } = fakeIngestion()
    const { queue, dispatched } = fakeQueue()
    const controller = build({ ingestion: service, queue })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body: { items: ITEMS } })

    await controller.embed(ctx)

    // Per item, not one hold for the batch: it is what lets the worker settle each
    // document as it finishes, so a worker that dies halfway is charged for half.
    assert.deepEqual(reserved, ['tok-0', 'tok-1'])
    assert.deepEqual(
      dispatched[0]!.payload.items.map((item) => heldId(item.tokenReservation)),
      ['tok-0', 'tok-1']
    )
  })

  test('one audit intent row per DOCUMENT, before the 202', async ({ assert }) => {
    const { sink, events } = auditRecorder()
    const controller = build({ audit: sink })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body: { items: ITEMS } })

    await controller.embed(ctx)

    assert.deepEqual(
      events.map((event) => event.outcome),
      ['intent', 'intent']
    )
    // Distinct hashes, so each row joins to the worker's completion row for that
    // document. One row for the batch would leave the worker's per-item rows with
    // nothing to close.
    assert.notEqual(events[0]!.sourceHash, events[1]!.sourceHash)
  })
})

test.group('batch submit: nothing is left held', () => {
  test('a budget refusal mid-list gives back what it already reserved', async ({ assert }) => {
    // The 402 arrives instead of the 202, and the first document's hold does not
    // sit on the tenant's budget until a TTL expires for a submit we know failed.
    const { service, released } = fakeIngestion({ failReserveOn: 1 })
    const controller = build({ ingestion: service })
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: { items: ITEMS } })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 402)
    assert.deepEqual(released, ['tok-0'])
  })

  test('a queue outage gives every hold back and refuses, never runs inline', async ({
    assert,
  }) => {
    const { service, released } = fakeIngestion()
    const { queue } = fakeQueue({ dispatchThrows: true })
    const controller = build({ ingestion: service, queue })
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: { items: ITEMS } })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'ingestion_queue_unavailable' })
    assert.deepEqual(released, ['tok-0', 'tok-1'])
  })

  test('an unwired queue is a 503, not a quiet decision to do it inline', async ({ assert }) => {
    // Twenty-five document fetches inside one request is precisely the deadline the
    // offload exists to remove, so a batch has no inline branch to fall back to.
    const controller = build({ queue: undefined })
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: { items: ITEMS } })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 503)
  })

  test('a refused submit closes every intent row it opened', async ({ assert }) => {
    const { service } = fakeIngestion({ failReserveOn: 0 })
    const { sink, events } = auditRecorder()
    const controller = build({ ingestion: service, audit: sink })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body: { items: ITEMS } })

    await controller.embed(ctx)

    // Two intents in, two failures out. N open intents closed by one row that names
    // no document is a chain an auditor cannot read.
    assert.deepEqual(
      events.map((event) => event.outcome),
      ['intent', 'intent', 'failed_preflight', 'failed_preflight']
    )
    assert.equal(events[2]!.sourceHash, events[0]!.sourceHash)
    assert.equal(events[3]!.sourceHash, events[1]!.sourceHash)
  })
})

test.group('batch submit: the three shapes are separated, not resolved', () => {
  test('a batch with inline input is refused rather than half-served', async ({ assert }) => {
    const controller = build()
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { items: ITEMS, input: ['some text'] },
    })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 400)
  })

  test('a batch with a top-level sourceUrl, or a top-level source, is refused', async ({
    assert,
  }) => {
    for (const extra of [{ sourceUrl: 'https://x.test/a' }, { source: 'the-batch' }]) {
      const controller = build()
      const { ctx, responseFacade } = fakeHttpContext({
        tenant: fakeTenant,
        body: { items: ITEMS, ...extra },
      })
      await controller.embed(ctx)
      assert.equal(responseFacade.sentStatus, 400, `${JSON.stringify(extra)} should be refused`)
    }
  })

  test('an item that tries to carry inline text is refused by name', async ({ assert }) => {
    // The key a caller is most likely to put here by mistake. Ignoring it would
    // embed whatever the URL served while they believed they sent their own text.
    const controller = build()
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { items: [{ ...ITEMS[0], input: ['inline'] }] },
    })

    await controller.embed(ctx)
    assert.equal(responseFacade.sentStatus, 400)
  })
})

test.group('batch submit: the bounds', () => {
  test('more documents than maxDocuments is refused before anything is reserved', async ({
    assert,
  }) => {
    const { service, reserved } = fakeIngestion()
    const controller = build({ ingestion: service })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: {
        items: Array.from({ length: 4 }, (_, i) => ({
          source: `d-${i}`,
          sourceUrl: `https://x.test/${i}`,
        })),
      },
    })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(reserved, [])
  })

  test('items that are each legal can still be a payload too big for the queue', async ({
    assert,
  }) => {
    // The reason the ceiling is checked on the ASSEMBLED payload. maxDocuments
    // bounds the count and maxMetadataBytes bounds one item; neither bounds their
    // product, and Redis takes a multi-megabyte job without complaining once.
    const { service, reserved, released } = fakeIngestion()
    const controller = build({
      ingestion: service,
      config: configWith({ enabled: true, maxDocuments: 3 }, 400_000),
    })
    const metadata = { note: 'x'.repeat(200_000) }
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: {
        items: Array.from({ length: 3 }, (_, i) => ({
          source: `d-${i}`,
          sourceUrl: `https://x.test/${i}`,
          metadata,
        })),
      },
    })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    // Refused after the reservations were placed, because the payload is not
    // assembled until they are attached to it. So they have to come back.
    assert.lengthOf(reserved, 3)
    assert.deepEqual(released, ['tok-0', 'tok-1', 'tok-2'])
  })

  test('a batch with the offload OFF names the setting instead of queuing nothing', async ({
    assert,
  }) => {
    const controller = build({ config: configWith(undefined) })
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: { items: ITEMS } })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 400)
  })

  test('an empty items array is refused, not treated as a single ingest', async ({ assert }) => {
    const controller = build()
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: { items: [] } })

    await controller.embed(ctx)
    assert.equal(responseFacade.sentStatus, 400)
  })
})
