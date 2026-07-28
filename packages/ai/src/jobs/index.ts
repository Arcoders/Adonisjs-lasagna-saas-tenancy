import app from '@adonisjs/core/services/app'
import { MetricsService, resolveTenantRepository } from '@adonisjs-lasagna/saas-tenancy/services'
import { tenancy } from '@adonisjs-lasagna/saas-tenancy'
import EmbeddingIngestionService from '../services/embedding_ingestion_service.js'
import TenantLivenessWatcher from '../services/tenant_liveness_watcher.js'
import AiPolicyEngine from '../compliance/policy_engine.js'
import AiAuditWriter from '../services/ai_audit_writer.js'
import { PgEmbeddingAuditSink } from '../gateway/audit_sinks.js'
import { noopEmbeddingAuditSink } from '../gateway/audit_seam.js'
import { bridgeAiMetrics } from '../isthmus/ai_metric_counters.js'
import { runAiIngestionJob, type AiIngestionJobResult } from './ai_ingestion_job.js'
import { AI_INGESTION_JOB_NAME } from '../constants.js'
import type { MultitenancyConfigWithAi } from '../define_config.js'

/**
 * The live wiring for the async ingestion offload's worker half.
 *
 * This package is dispatch-only, like the kernel: it never spawns a BullMQ
 * `Worker`, so the host owns the worker's lifecycle, concurrency and shutdown.
 * The host's per-tenant worker matches on {@link AI_INGESTION_JOB_NAME} and
 * hands the job's data here:
 *
 * @example
 *   import { Worker } from 'bullmq'
 *   import { buildTenantWorkerOptions } from '@adonisjs-lasagna/saas-tenancy'
 *   import { AI_INGESTION_JOB_NAME, processAiIngestionJob } from '@adonisjs-lasagna/ai/jobs'
 *
 *   const worker = new Worker(
 *     queueNameFor(tenantId),
 *     async (job) => {
 *       if (job.name === AI_INGESTION_JOB_NAME) return processAiIngestionJob(job.data)
 *       return myOwnJobs(job)
 *     },
 *     buildTenantWorkerOptions(tenantId)
 *   )
 *
 * Like `routes.ts`, this module imports Adonis service singletons and is
 * therefore boot-unsafe BY DESIGN: import it from a worker entry point, never
 * from a unit spec. The pure job logic lives in `ai_ingestion_job.ts` for those.
 */
export async function processAiIngestionJob(payload: unknown): Promise<AiIngestionJobResult> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const ingestion = await app.container.make(EmbeddingIngestionService)
  const metrics = await app.container.make(MetricsService)
  const liveness = await app.container.make(TenantLivenessWatcher)
  const policyEngine = aiConfig?.compliance ? await app.container.make(AiPolicyEngine) : undefined
  // The digest is per-job, so the sink is built per-job. There is no request for
  // the usual `policyDigestOf(HttpContext.get())` reader to read, and a row
  // claiming `policyDigest: null` while a policy really did govern the ingest
  // would be a false statement in an append-only chain.
  const writer = aiConfig?.audit?.enabled !== false ? await app.container.make(AiAuditWriter) : null

  // Acquired for the run, exactly as the controller acquires it for a request: a
  // tenant suspended or deleted while its job is mid-fetch aborts rather than
  // finishing an ingest into a schema that is going away.
  const tenantId = readTenantId(payload)
  const held = liveness.acquire(tenantId)
  try {
    return await runAiIngestionJob(
      {
        ingestion,
        resolveTenant: async (id) => (await resolveTenantRepository()).findByIdOrFail(id),
        runScoped: (tenant, fn) => tenancy.run(tenant, fn),
        signal: held.signal,
        config: aiConfig,
        policyEngine,
        makeAudit: (digest) =>
          writer ? new PgEmbeddingAuditSink(writer, () => digest) : noopEmbeddingAuditSink,
        emitMetric: bridgeAiMetrics((id, name, value) => metrics.emitMetric(id, name, value)),
      },
      payload
    )
  } finally {
    held.dispose()
  }
}

/**
 * The tenant id, read off the raw payload only to scope the liveness handle. The
 * REAL parse (and every refusal it can make) is the job's, so a malformed payload
 * simply gets an unscoped handle here and is rejected a moment later where the
 * rejection is auditable.
 */
function readTenantId(payload: unknown): string {
  const id = (payload as { tenantId?: unknown } | null)?.tenantId
  return typeof id === 'string' ? id : ''
}

export { AI_INGESTION_JOB_NAME } from '../constants.js'
export { runAiIngestionJob } from './ai_ingestion_job.js'
export type { AiIngestionJobDeps, AiIngestionJobResult } from './ai_ingestion_job.js'
