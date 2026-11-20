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
import { heldReservation } from '../../../helpers/quota_holds.js'

/**
 * A CANCELLED RUN IS NOT A COMPLETED ONE, which is D9-I6 and which nothing in this suite could say.
 *
 * THE DEFECT, in the terms the run reported it in. The run carried `stopped: string | null`, three
 * outcomes in two values, and the arm that skips the remaining documents READ `deps.signal.aborted`
 * without ever assigning the field. So a run revoked after item 1 of 3 skipped items 2 and 3,
 * correctly, and then reached the run-level emit with `stopped === null` and sent
 * `ai_batch_job_completed`. An operator watching `ai_ingestion_total{outcome="batch_completed"}` saw
 * a successful batch that had fetched nothing, embedded nothing and stored nothing. The run-level
 * constants' own docblock presents the pair as partitioning a finished run's outcomes, so the
 * counter was not merely imprecise, it contradicted its own contract.
 *
 * THE SPEC HAS TO ABORT MID-RUN AND NOT BEFORE IT, which is the one thing about this file that is a
 * design decision rather than a transcription. `TenantLivenessWatcher.acquire` mints a fresh
 * `AbortController` on every call and only `revoke()` aborts it, so a signal that is already aborted
 * when the job starts is a state production cannot reach: a case built that way would be green over
 * a scenario nobody runs, which is the reachability trap `CLAUDE.md` names and which this rail's own
 * epoch read-back fell into. The signal here is aborted from inside the first document's work, which
 * is where a revocation actually arrives.
 *
 * WHAT THE OLD SUITE SAW AND WHY IT WAS NOT ENOUGH. `behavior_batch_job_partial_failure.spec.ts` has
 * a cancellation case, and it asserts the per-item skips and the released holds, which were always
 * right. It asserts nothing about the run-level series, and that is the only thing the defect
 * touched.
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

/**
 * A run whose signal is revoked from inside the document at `abortAfterIndex`, or never.
 *
 * `outcomes` is one entry per item, `null` to succeed and an AI code to throw, which is the shape
 * the sibling harness already uses.
 */
function harness(outcomes: (string | null)[], abortAfterIndex: number | null) {
  const controller = new AbortController()
  const ran: string[] = []
  const metrics: string[] = []

  const ingestion = {
    async runOffloaded(
      _tenant: TenantModelContract,
      request: { source: string },
      _holds: OffloadHolds
    ) {
      ran.push(request.source)
      const index = Number(request.source.split('-')[1])
      // The revocation lands DURING this document's work, which is where a liveness watcher's
      // `revoke()` actually arrives: after the item that is running, before the next one is reached.
      if (abortAfterIndex === index) controller.abort()
      const code = outcomes[index]
      if (code) throw new AIException(code as never, `synthetic ${code}`)
      return { ids: ['r'], count: 1, inserted: 1, model: 'text-embed', dimension: 8, tokens: 42 }
    },
    async releaseOffloadHolds() {},
  } as unknown as EmbeddingIngestionService

  const deps: AiBatchJobDeps = {
    ingestion,
    resolveTenant: async () => TENANT,
    runScoped: (_tenant, fn) => fn(),
    signal: controller.signal,
    config: undefined,
    policyEngine: undefined,
    makeAudit: () => ({
      append: (_event: AiEmbeddingAuditEvent) => {},
    }),
    // N7. A plain arrow is not assignable to a branded emitter, which is the mechanism: the
    // only route to one is the minter whose body owns the catch. The fixture gets its emitter the
    // same way production does, so a double cannot be in a state the wiring cannot be in.
    emitMetric: bridgeAiMetrics((_tenantId: string, name: string) => metrics.push(name)),
    reportProgress: () => {},
  }

  return { deps, ran, metrics }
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

test.group('behavior: a cancelled batch run reports being cancelled', () => {
  test('A RUN REVOKED AFTER ITEM 1 OF 3 EMITS ABORTED AND NOT COMPLETED', async ({ assert }) => {
    const h = harness([null, null, null], 0)
    const result = await runAiBatchJob(h.deps, payloadFor(3))

    // The three assertions the design asks for, and the middle one is the discriminating one: with
    // the defect present this run emitted `ai_batch_job_completed`.
    assert.include(h.metrics, 'ai_batch_job_aborted')
    assert.notInclude(h.metrics, 'ai_batch_job_completed')
    assert.equal(
      h.metrics.filter((name) => name === 'ai_batch_item_skipped').length,
      2,
      'the two documents after the revocation are skipped, which was always right'
    )

    // And the report agrees with the counter, which is the property the run-level series claims.
    assert.equal(result.completed, 1)
    assert.equal(result.skipped, 2)
    assert.deepEqual(h.ran, ['doc-0'], 'nothing after the revocation was dialed')
  })

  test('a run that walked every document still emits completed, which is the null arm', async ({
    assert,
  }) => {
    const h = harness([null, null, null], null)
    await runAiBatchJob(h.deps, payloadFor(3))

    assert.include(h.metrics, 'ai_batch_job_completed')
    assert.notInclude(h.metrics, 'ai_batch_job_aborted')
    assert.notInclude(h.metrics, 'ai_batch_job_failed')
  })

  test('a run stopped by a code emits failed, and a later revocation does not take it', async ({
    assert,
  }) => {
    // The precedence arm, and it is a real decision rather than an accident of order: the run ended
    // because of `over_budget`, which is the thing an operator has to act on, and a revocation that
    // arrives afterwards must not relabel it as somebody cancelling a healthy job.
    //
    // THE FIRST VERSION OF THIS CASE USED `doc_fetch_blocked` AND WAS WRONG ABOUT THE PRODUCT, not
    // about the code: that code is a per-item failure the batch CONTINUES past, so the run really
    // did end by cancellation and the assertion was asking for the wrong answer. `BATCH_STOP_CODES`
    // is the twelve-member set that actually stops a run, and a case about precedence has to draw
    // from it or it is a case about something else.
    const h = harness([null, 'over_budget', null], 1)
    await runAiBatchJob(h.deps, payloadFor(3))

    assert.include(h.metrics, 'ai_batch_job_failed')
    assert.notInclude(h.metrics, 'ai_batch_job_aborted')
    assert.notInclude(h.metrics, 'ai_batch_job_completed')
  })

  test('exactly one run-level series is emitted, whatever the ending', async ({ assert }) => {
    // The partition itself. Three endings, one emit each, which is what the `Record` over the closed
    // array buys and what the old pair could not state: its two series were selected by a ternary
    // over a nullable that could not tell three things apart.
    const runLevel = ['ai_batch_job_completed', 'ai_batch_job_failed', 'ai_batch_job_aborted']
    for (const [label, h] of [
      ['walked', harness([null, null], null)],
      ['stopped', harness([null, 'over_budget'], null)],
      ['cancelled', harness([null, null], 0)],
    ] as const) {
      await runAiBatchJob(h.deps, payloadFor(2))
      const emitted = h.metrics.filter((name) => runLevel.includes(name))
      assert.lengthOf(emitted, 1, `${label} emitted ${emitted.join(', ')}`)
    }
  })
})
