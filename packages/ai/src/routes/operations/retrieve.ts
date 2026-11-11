import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import AiRetrieveController from '../../gateway/ai_retrieve_controller.js'
import AiPolicyEngine from '../../compliance/policy_engine.js'
import RetrievalService from '../../services/retrieval_service.js'
import TenantLivenessWatcher from '../../services/tenant_liveness_watcher.js'
import AiRateLimiter from '../../services/ai_rate_limiter.js'
import { PgRetrievalAuditSink } from '../../gateway/audit_sinks.js'
import type { MultitenancyConfigWithAi } from '../../config/define_config.js'

/**
 * `POST /ai/retrieve`: similarity search over the tenant vector store.
 *
 * Boot-unsafe BY DESIGN, like every module under `routes/operations/`: reached
 * through the dynamic import in `routes.ts`, never from a unit spec.
 */
export async function retrieve(ctx: HttpContext): Promise<void> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const controller = new AiRetrieveController({
    retrieval: await app.container.make(RetrievalService),
    liveness: await app.container.make(TenantLivenessWatcher),
    rateLimiter: await app.container.make(AiRateLimiter),
    audit:
      aiConfig?.audit?.enabled !== false
        ? await app.container.make(PgRetrievalAuditSink)
        : undefined,
    policyEngine: aiConfig?.compliance ? await app.container.make(AiPolicyEngine) : undefined,
    config: aiConfig,
  })
  return controller.retrieve(ctx)
}
