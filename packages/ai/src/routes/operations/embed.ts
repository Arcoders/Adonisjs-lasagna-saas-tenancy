import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import { MetricsService } from '@adonisjs-lasagna/saas-tenancy/services'
import { bridgeAiMetrics } from '../../isthmus/ai_metric_counters.js'
import AiEmbedController from '../../gateway/ai_embed_controller.js'
import AiPolicyEngine from '../../compliance/policy_engine.js'
import EmbeddingIngestionService from '../../services/embedding_ingestion_service.js'
import AiIngestionQueue from '../../services/ingestion_queue.js'
import TenantLivenessWatcher from '../../services/tenant_liveness_watcher.js'
import AiRateLimiter from '../../services/ai_rate_limiter.js'
import { PgEmbeddingAuditSink } from '../../gateway/audit_sinks.js'
import type { MultitenancyConfigWithAi } from '../../define_config.js'

/**
 * `POST /ai/embed` and `GET /ai/embed/jobs/:id`: ingesting into the tenant vector
 * store, and reading back one offloaded ingest.
 *
 * Both live in one module because they are one controller with one wiring: the write
 * path and the status read must agree on the offload's configuration, and two copies
 * of that list would eventually not. That was already true when they shared a builder
 * closure in `routes.ts`; splitting them across two lazily-loaded modules would have
 * reintroduced the second copy to save nothing, since a host that mounts `embed` gets
 * both routes anyway.
 *
 * Boot-unsafe BY DESIGN, like every module under `routes/operations/`: reached
 * through the dynamic import in `routes.ts`, never from a unit spec.
 */
async function buildController(): Promise<AiEmbedController> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const metrics = await app.container.make(MetricsService)
  return new AiEmbedController({
    ingestion: await app.container.make(EmbeddingIngestionService),
    liveness: await app.container.make(TenantLivenessWatcher),
    rateLimiter: await app.container.make(AiRateLimiter),
    audit:
      aiConfig?.audit?.enabled !== false
        ? await app.container.make(PgEmbeddingAuditSink)
        : undefined,
    policyEngine: aiConfig?.compliance ? await app.container.make(AiPolicyEngine) : undefined,
    // Resolved only when the host turned the offload on, for the same reason the
    // cost-budget seam is: a deployment that never queues an ingest should not
    // hold a queue handle to prove it.
    ingestionQueue: aiConfig?.embedding?.ingestion?.enabled
      ? await app.container.make(AiIngestionQueue)
      : undefined,
    emitMetric: bridgeAiMetrics((tenantId, name, value) =>
      metrics.emitMetric(tenantId, name, value)
    ),
    config: aiConfig,
  })
}

/** The write path: a document in, embeddings in this tenant's vector store. */
export async function embed(ctx: HttpContext): Promise<void> {
  return (await buildController()).embed(ctx)
}

/**
 * The async offload's read side. Mounted whenever `embed` is (unlike `/budget`) and
 * answering 404 when the offload is off: the id in the path is a client's own job id,
 * so an unmounted route and a disabled feature would be the same 404 to it anyway, and
 * one route that can always be called is easier to reason about than one whose
 * existence depends on config.
 */
export async function jobStatus(ctx: HttpContext): Promise<void> {
  return (await buildController()).jobStatus(ctx)
}
