import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import AiExtractController from '../../gateway/ai_extract_controller.js'
import AiPolicyEngine from '../../compliance/policy_engine.js'
import StreamExtensionService from '../../gateway/stream_extension.js'
import AiIdempotencyService from '../../gateway/idempotency.js'
import AIProviderRegistry from '../../services/ai_provider_registry.js'
import ProviderCircuit from '../../services/provider_circuit.js'
import TenantLivenessWatcher from '../../services/tenant_liveness_watcher.js'
import AiRateLimiter from '../../services/ai_rate_limiter.js'
import { PgExtractionAuditSink } from '../../gateway/audit_sinks.js'
import AiActionLedger from '../../services/action_ledger.js'
import { deriveAiExtractConfirmationMacKey } from '../../gateway/tool_confirmation.js'
import type { MultitenancyConfigWithAi } from '../../define_config.js'

/**
 * `POST /ai/extract`: a document in, a schema-validated object out.
 *
 * Whether this route is mounted at all is decided in `routes.ts`, which needs only
 * the host's schema declarations to answer it; a deployment that declares none never
 * reaches this module.
 *
 * Boot-unsafe BY DESIGN, like every module under `routes/operations/`: reached
 * through the dynamic import in `routes.ts`, never from a unit spec.
 */
export async function extract(ctx: HttpContext): Promise<void> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  // Human review needs both halves or neither: a key to bind an approval with, and a
  // place to record that it was given. Tied to the audit switch for the same reason the
  // action-tool machinery is, because an approval nobody can evidence is not a control.
  // A deployment missing either one does not silently ship unreviewed answers: a rule
  // that fires refuses with tool_action_unavailable, which is fail-closed and says so.
  const appKey = process.env.APP_KEY
  const auditOn = aiConfig?.audit?.enabled !== false
  const reviewWired = auditOn && appKey !== undefined && appKey.length > 0
  const controller = new AiExtractController({
    stream: await app.container.make(StreamExtensionService),
    registry: await app.container.make(AIProviderRegistry),
    idempotency: await app.container.make(AiIdempotencyService),
    liveness: await app.container.make(TenantLivenessWatcher),
    rateLimiter: await app.container.make(AiRateLimiter),
    audit:
      aiConfig?.audit?.enabled !== false
        ? await app.container.make(PgExtractionAuditSink)
        : undefined,
    policyEngine: aiConfig?.compliance ? await app.container.make(AiPolicyEngine) : undefined,
    // The read-only half of the breaker, for the router's health filter. The
    // egress path still holds the real one and still refuses; this only decides
    // where to route, and must never claim a recovering provider's half-open probe.
    circuit: await app.container.make(ProviderCircuit),
    confirmationMacKey: reviewWired ? deriveAiExtractConfirmationMacKey(appKey) : undefined,
    actionLedger: reviewWired ? await app.container.make(AiActionLedger) : undefined,
    config: aiConfig,
  })
  return controller.extract(ctx)
}
