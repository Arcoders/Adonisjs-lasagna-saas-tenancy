import { test } from '@japa/runner'
import { bridgeAiMetrics } from '../../../../src/guards/ai_metric_counters.js'
import { runAiBatchJob, type AiBatchJobDeps } from '../../../../src/async/ai_batch_job.js'
import { buildBatchJobPayload, type AiBatchJobItem } from '../../../../src/async/batch_offload.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import type { AiEmbeddingAuditEvent } from '../../../../src/audit/audit_seam.js'
import type { OffloadHolds } from '../../../../src/retrieval/embedding_ingestion_service.js'
import type EmbeddingIngestionService from '../../../../src/retrieval/embedding_ingestion_service.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { QuotaReservation } from '@adonisjs-lasagna/sol/metering'
import { heldReservation, heldId } from '../../../helpers/quota_holds.js'

/**
 * A batch's whole reason to exist is that one bad document does not cost you the
 * other forty-nine, and its whole danger is that a retry re-pays for the ones that
 * already worked. Both are checked here.
 */

const TENANT_ID = 'aa1e2f3c-0000-4000-8000-000000000001'
const TENANT = { id: TENANT_ID } as unknown as TenantModelContract

function reservation(id: string): QuotaReservation {
  return heldReservation({ id, tenantId: TENANT_ID })
}

function items(count: number): AiBatchJobItem[] {
  return Array.from({ length: count }, (_, i) => ({
    source: `doc-${i}`,
    sourceUrl: `https://docs.example.test/${i}.txt`,
    metadata: {},
    tokenReservation: reservation(`tok-${i}`),
    costReservation: reservation(`cost-${i}`),
  }))
}

interface Harness {
  deps: AiBatchJobDeps
  ran: string[]
  released: string[]
  audited: AiEmbeddingAuditEvent[]
  progress: { total: number; completed: number; failed: number; skipped: number }[]
  metrics: string[]
}

/**
 * @param outcomes one entry per item: `null` to succeed, an AI code to throw.
 */
function harness(
  outcomes: (string | null)[],
  overrides: {
    auditThrowsOnIndex?: number
    residencyThrows?: unknown
    signal?: AbortSignal
  } = {}
): Harness {
  const ran: string[] = []
  const released: string[] = []
  const audited: AiEmbeddingAuditEvent[] = []
  const progress: Harness['progress'] = []
  const metrics: string[] = []
  let seen = 0

  const ingestion = {
    async runOffloaded(
      _tenant: TenantModelContract,
      request: { source: string },
      _holds: OffloadHolds
    ) {
      ran.push(request.source)
      const index = Number(request.source.split('-')[1])
      const code = outcomes[index]
      if (code) throw new AIException(code as never, `synthetic ${code}`)
      return { ids: ['r'], count: 1, inserted: 1, model: 'text-embed', dimension: 8, tokens: 42 }
    },
    async releaseOffloadHolds(holds: OffloadHolds) {
      released.push(heldId(holds.tokenReservation))
    },
  } as unknown as EmbeddingIngestionService

  const deps: AiBatchJobDeps = {
    ingestion,
    resolveTenant: async () => TENANT,
    runScoped: (_tenant, fn) => fn(),
    signal: overrides.signal ?? new AbortController().signal,
    config: undefined,
    policyEngine: overrides.residencyThrows
      ? ({
          forTenant: async () => {
            throw overrides.residencyThrows
          },
        } as never)
      : undefined,
    makeAudit: () => ({
      append: (event: AiEmbeddingAuditEvent) => {
        audited.push(event)
        if (overrides.auditThrowsOnIndex === seen++) {
          throw new AIException('audit_write_failed', 'synthetic audit outage')
        }
      },
    }),
    // N7. A plain arrow is not assignable to a branded emitter, which is the mechanism: the
    // only route to one is the minter whose body owns the catch. The fixture gets its emitter the
    // same way production does, so a double cannot be in a state the wiring cannot be in.
    emitMetric: bridgeAiMetrics((_tenantId: string, name: string) => metrics.push(name)),
    reportProgress: (snapshot) => {
      progress.push({ ...snapshot })
    },
  }

  return { deps, ran, released, audited, progress, metrics }
}

function payloadFor(count: number) {
  return buildBatchJobPayload({
    tenantId: TENANT_ID,
    items: items(count),
    model: null,
    actorHash: 'actor-hash',
    submittedAt: '2026-08-30T10:00:00.000Z',
  })
}

test.group('batch job: one bad document does not cost you the batch', () => {
  test('a per-item failure is a line in the report and the run continues', async ({ assert }) => {
    const h = harness([null, 'doc_fetch_blocked', null])
    const result = await runAiBatchJob(h.deps, payloadFor(3))

    assert.deepEqual(h.ran, ['doc-0', 'doc-1', 'doc-2'])
    assert.equal(result.total, 3)
    assert.equal(result.completed, 2)
    assert.equal(result.failed, 1)
    assert.equal(result.skipped, 0)
    assert.equal(result.items[1]!.outcome, 'failed')
    assert.equal(result.items[1]!.reason, 'doc_fetch_blocked')
    // The aggregates only count what actually landed.
    assert.equal(result.inserted, 2)
    assert.equal(result.model, 'text-embed')
  })

  test('the report never echoes a URL back', async ({ assert }) => {
    // The submitter already has the list it sent, and the status route is readable
    // by anyone holding a job id: echoing would make it a URL inventory.
    const h = harness([null, 'doc_fetch_blocked'])
    const result = await runAiBatchJob(h.deps, payloadFor(2))
    assert.notInclude(JSON.stringify(result), 'docs.example.test')
    assert.notInclude(JSON.stringify(result), 'synthetic')
    assert.deepEqual(
      result.items.map((item) => item.index),
      [0, 1]
    )
  })

  test('a failed item still gets its audit row, so its intent row closes', async ({ assert }) => {
    const h = harness([null, 'doc_fetch_blocked'])
    await runAiBatchJob(h.deps, payloadFor(2))
    const outcomes = h.audited.map((row) => row.outcome)
    assert.deepEqual(outcomes, ['completed', 'failed_preflight'])
    // Per DOCUMENT, which is the whole reason a batch item carries its own source.
    assert.notEqual(h.audited[0]!.sourceHash, h.audited[1]!.sourceHash)
  })
})

test.group('batch job: a shared failure stops the run', () => {
  test('the remaining documents are skipped and their holds given back', async ({ assert }) => {
    const h = harness([null, 'provider_circuit_open', null, null])
    const result = await runAiBatchJob(h.deps, payloadFor(4))

    // Never dialed. Continuing would be three more calls into a breaker that has
    // already said no.
    assert.deepEqual(h.ran, ['doc-0', 'doc-1'])
    assert.equal(result.skipped, 2)
    assert.equal(result.items[2]!.outcome, 'skipped')
    assert.equal(result.items[2]!.reason, 'provider_circuit_open')
    // Their reservations were never entered into a run that owns the release, so
    // the job has to give them back or they sit for the whole TTL.
    assert.deepEqual(h.released, ['tok-2', 'tok-3'])
    // And their intent rows still get closed. An intent with nothing closing it is
    // how the chain says "a worker died holding this", which is the wrong thing to
    // say about a document nobody touched.
    assert.deepEqual(
      h.audited.map((row) => row.outcome),
      ['completed', 'failed_preflight', 'failed_preflight', 'failed_preflight']
    )
  })

  test('skipped is not a kind of failed', async ({ assert }) => {
    // The difference is what tells an operator whether to resubmit one document or
    // the whole batch.
    const h = harness([null, 'over_budget', null])
    const result = await runAiBatchJob(h.deps, payloadFor(3))
    assert.equal(result.failed, 1)
    assert.equal(result.skipped, 1)
    assert.include(h.metrics, 'ai_batch_item_skipped')
    assert.include(h.metrics, 'ai_batch_item_failed')
  })

  test('a stopped run reports the batch as failed, a clean run as completed', async ({
    assert,
  }) => {
    const stopped = harness([null, 'over_budget'])
    await runAiBatchJob(stopped.deps, payloadFor(2))
    assert.include(stopped.metrics, 'ai_batch_job_failed')

    const clean = harness([null, 'doc_fetch_blocked'])
    await runAiBatchJob(clean.deps, payloadFor(2))
    // One document failed and the run itself did not: a batch that walked its
    // whole list is a completed batch, whatever the list turned out to hold.
    assert.include(clean.metrics, 'ai_batch_job_completed')
    assert.notInclude(clean.metrics, 'ai_batch_job_failed')
  })
})

test.group('batch job: it reports instead of throwing', () => {
  test('a run that got halfway RESOLVES, because a throw would be a retry', async ({ assert }) => {
    // The money rule. A finished item has already settled and released its own
    // reservation pair, so a BullMQ retry would re-fetch that document, re-dial the
    // provider (which charges) and settle against a reservation that is gone. The
    // provider gets paid twice and the budget hears about it once.
    const h = harness([null, 'vector_store_unavailable', null])
    const result = await runAiBatchJob(h.deps, payloadFor(3))
    assert.equal(result.completed, 1)
    assert.equal(result.failed, 1)
  })

  test('every document failing is still a completed job', async ({ assert }) => {
    // Fifty 404s do not become fifty 404s on a retry, and an automatic retry would
    // pay for the attempt again. Resubmitting is the client's priced decision.
    const h = harness(['doc_fetch_blocked', 'doc_fetch_blocked'])
    const result = await runAiBatchJob(h.deps, payloadFor(2))
    assert.equal(result.failed, 2)
    assert.equal(result.completed, 0)
  })

  test('a refusal before any document runs gives back EVERY hold and reports', async ({
    assert,
  }) => {
    const h = harness([null, null, null], {
      residencyThrows: new AIException('residency_denied', 'local-only'),
    })
    const result = await runAiBatchJob(h.deps, payloadFor(3))

    assert.deepEqual(h.ran, [])
    assert.equal(result.skipped, 3)
    assert.deepEqual(h.released, ['tok-0', 'tok-1', 'tok-2'])
    assert.equal(result.items[0]!.reason, 'residency_denied')
    // Reported rather than thrown: throwing is safe on the FIRST failure and
    // unsafe on the retry, which would run three documents against reservations
    // that no longer exist and meter none of it.
    assert.equal(result.total, 3)
  })

  test('an unparseable payload throws, because nothing ran and nothing was released', async ({
    assert,
  }) => {
    const h = harness([])
    await assert.rejects(() => runAiBatchJob(h.deps, { v: 99, tenantId: TENANT_ID }))
  })
})

test.group('batch job: the audit chain still fails closed', () => {
  test('rows that landed are reported as landed, and the run stops', async ({ assert }) => {
    // The honest reading of a completed embed whose audit row would not write: the
    // rows exist, so calling the item failed is the opposite lie to calling it
    // clean. What the batch must not do is embed MORE documents unattributably.
    const h = harness([null, null, null], { auditThrowsOnIndex: 0 })
    const result = await runAiBatchJob(h.deps, payloadFor(3))

    assert.deepEqual(h.ran, ['doc-0'])
    assert.equal(result.items[0]!.outcome, 'completed')
    assert.equal(result.items[0]!.reason, 'audit_write_failed')
    assert.equal(result.skipped, 2)
    assert.deepEqual(h.released, ['tok-1', 'tok-2'])
    // And nothing further is written, because the chain is what is down: the one
    // append that was attempted is the one that threw. Re-auditing would only
    // fail again and double-trip the guard the writer already tripped.
    assert.lengthOf(h.audited, 1)
  })
})

test.group('batch job: progress', () => {
  test('the total is published before the first document is fetched', async ({ assert }) => {
    const h = harness([null, null])
    await runAiBatchJob(h.deps, payloadFor(2))
    assert.deepEqual(h.progress[0], { total: 2, completed: 0, failed: 0, skipped: 0 })
  })

  test('every item advances it, and the counts always sum to what is done', async ({ assert }) => {
    const h = harness([null, 'doc_fetch_blocked', 'over_budget', null])
    await runAiBatchJob(h.deps, payloadFor(4))

    assert.lengthOf(h.progress, 5)
    for (const snapshot of h.progress) {
      assert.equal(snapshot.total, 4)
      assert.isAtMost(snapshot.completed + snapshot.failed + snapshot.skipped, 4)
    }
    assert.deepEqual(h.progress.at(-1), { total: 4, completed: 1, failed: 2, skipped: 1 })
  })

  test('a progress write that fails does not fail the document it described', async ({
    assert,
  }) => {
    // Telemetry never fails the work it describes.
    const h = harness([null, null])
    const deps: AiBatchJobDeps = {
      ...h.deps,
      reportProgress: () => {
        throw new Error('redis is having a day')
      },
    }
    const result = await runAiBatchJob(deps, payloadFor(2))
    assert.equal(result.completed, 2)
  })
})

test.group('batch job: an aborted run', () => {
  test('an already-aborted signal skips everything and releases everything', async ({ assert }) => {
    const controller = new AbortController()
    controller.abort()
    const h = harness([null, null], { signal: controller.signal })
    const result = await runAiBatchJob(h.deps, payloadFor(2))

    assert.deepEqual(h.ran, [])
    assert.equal(result.skipped, 2)
    assert.equal(result.items[0]!.reason, 'request_aborted')
    assert.deepEqual(h.released, ['tok-0', 'tok-1'])
  })
})
