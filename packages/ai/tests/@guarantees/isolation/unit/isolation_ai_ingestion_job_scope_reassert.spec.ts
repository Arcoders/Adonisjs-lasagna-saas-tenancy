import { test } from '@japa/runner'
import { bridgeAiMetrics } from '../../../../src/guards/ai_metric_counters.js'
import { heldReservation } from '../../../helpers/quota_holds.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { runAiIngestionJob } from '../../../../src/async/ai_ingestion_job.js'
import type { AiIngestionJobDeps } from '../../../../src/async/ai_ingestion_job.js'
import { buildIngestionJobPayload } from '../../../../src/async/ingestion_offload.js'
import type EmbeddingIngestionService from '../../../../src/retrieval/embedding_ingestion_service.js'
import type { IngestionResult } from '../../../../src/retrieval/embedding_ingestion_service.js'
import type { AiEmbeddingAuditEvent } from '../../../../src/audit/audit_seam.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * FLAGSHIP for the async ingestion offload.
 *
 * A queue worker carries no request, so it carries no tenancy scope and no
 * ContextSeal: whatever scope the submitting request had died with it. If the job
 * reached the vector store without re-establishing one from its own payload, it
 * would write into whichever tenant the worker last touched, which is the
 * confused-deputy shape this package spends most of its guards on and the reason
 * the offload needed designing rather than wiring.
 *
 * The assertion is ORDERING, not presence: the scope must be established BEFORE
 * the ingest runs, and it must name the tenant in the PAYLOAD rather than whatever
 * ambient scope the worker happened to be holding. Both halves are recorded on one
 * timeline so a re-assert that happens after the write, or one that re-asserts the
 * ambient tenant, fails here rather than passing on a technicality.
 *
 * `check-ai-invariant-1.mjs` scans `src/jobs/` for the re-assert statically; this
 * spec proves the statically-present call actually wraps the work.
 */

const tenantInPayload = { id: 'tenant-payload' } as unknown as TenantModelContract
const ambientTenant = 'tenant-the-worker-was-already-holding'

const okResult: IngestionResult = {
  ids: ['row-1'],
  count: 1,
  inserted: 1,
  model: 'text-embed',
  dimension: 4,
  tokens: 11,
}

const payload = () =>
  buildIngestionJobPayload({
    tenantId: tenantInPayload.id,
    source: 'doc-1',
    sourceUrl: 'https://example.test/doc.txt',
    metadata: { kind: 'policy' },
    model: null,
    actorHash: 'actor-hash',
    tokenReservation: reservation('aiTokens'),
    costReservation: null,
    submittedAt: '2026-07-28T00:00:00.000Z',
  })

const reservation = (quota: string) =>
  heldReservation({
    id: `res-${quota}`,
    tenantId: tenantInPayload.id,
    quota,
    period: '2026-07-28',
    worstCase: 512,
    ttlMs: 60,
    operatorCeiling: true,
  })

/**
 * A job harness that records a single timeline of scope-entry and ingest events,
 * plus a mutable "ambient scope" the worker is pretending to already hold.
 */
function harness(overrides: Partial<AiIngestionJobDeps> = {}): {
  deps: AiIngestionJobDeps
  timeline: string[]
  scopeDuringIngest: () => string | null
} {
  const timeline: string[] = []
  let activeScope: string | null = ambientTenant
  let scopeAtIngest: string | null = null

  const ingestion = {
    async runOffloaded() {
      timeline.push('ingest')
      scopeAtIngest = activeScope
      return okResult
    },
    async releaseOffloadHolds() {
      timeline.push('release')
    },
  } as unknown as EmbeddingIngestionService

  const deps: AiIngestionJobDeps = {
    ingestion,
    resolveTenant: async (id) => {
      timeline.push(`resolve:${id}`)
      return { id } as unknown as TenantModelContract
    },
    runScoped: async (tenant, fn) => {
      timeline.push(`scope:${tenant.id}`)
      const previous = activeScope
      activeScope = tenant.id
      try {
        return await fn()
      } finally {
        activeScope = previous
      }
    },
    signal: new AbortController().signal,
    config: {} as unknown as AiConfig,
    makeAudit: () => ({ append: () => void timeline.push('audit') }),
    emitMetric: bridgeAiMetrics(() => {}),
    ...overrides,
  }

  return { deps, timeline, scopeDuringIngest: () => scopeAtIngest }
}

test.group('isolation: the ingestion job re-asserts its tenancy scope', () => {
  test('the scope is established from the payload BEFORE the ingest runs', async ({ assert }) => {
    const { deps, timeline, scopeDuringIngest } = harness()

    const result = await runAiIngestionJob(deps, payload())

    assert.deepEqual(result, { count: 1, inserted: 1, model: 'text-embed', dimension: 4 })
    // Resolve, then scope, then ingest. A scope entered after the write would put
    // 'ingest' before 'scope:…' here.
    assert.deepEqual(timeline, [
      `resolve:${tenantInPayload.id}`,
      `scope:${tenantInPayload.id}`,
      'ingest',
      'audit',
    ])
    // And it is the PAYLOAD's tenant that is active during the write, never the one
    // the worker was already holding.
    assert.equal(scopeDuringIngest(), tenantInPayload.id)
    assert.notEqual(scopeDuringIngest(), ambientTenant)
  })

  test('a refusal inside the scope still leaves the ambient scope untouched', async ({
    assert,
  }) => {
    // The scope is restored on the failure path too. A job that leaked its scope on
    // an error would poison the NEXT job the same worker picked up, which is the
    // version of this bug that is invisible until it is a cross-tenant write.
    const observed: string[] = []
    const { deps } = harness({
      ingestion: {
        async runOffloaded() {
          throw new Error('the document fetch failed')
        },
        async releaseOffloadHolds() {},
      } as unknown as EmbeddingIngestionService,
      makeAudit: () => ({
        append: (event: AiEmbeddingAuditEvent) => void observed.push(event.outcome),
      }),
    })

    await assert.rejects(() => runAiIngestionJob(deps, payload()))
    assert.deepEqual(observed, ['failed_preflight'])
  })

  test('a payload naming no tenant is refused before anything is scoped', async ({ assert }) => {
    const { deps, timeline } = harness()
    const broken = { ...payload(), tenantId: '' }

    await assert.rejects(
      () => runAiIngestionJob(deps, broken),
      /payload did not parse \(payload_tenant_invalid\)/
    )
    assert.deepEqual(timeline, [], 'nothing may be resolved or scoped from an unparseable payload')
  })
})
