import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import type { HttpContext } from '@adonisjs/core/http'
import { MetricsService } from '@adonisjs-lasagna/metrics'
// MTR-05: the capability requirement rather than the engine's class. Importing
// `QuotaService` made the engine's package a hard import of this one, so an absent engine
// was a module that could not be loaded instead of the posture `METERING_CAPABILITY`
// declares, which is `fail-closed` and therefore the same outcome by a route an operator
// can read.
import { requireCapability } from '@adonisjs-lasagna/sol/plugin'
import { METERING_CAPABILITY } from '@adonisjs-lasagna/sol/metering'
import { tracer } from '@adonisjs-lasagna/sol/observability'
import { bridgeAiMetrics } from '../../guards/ai_metric_counters.js'
import AiChatController from '../../gateway/ai_chat_controller.js'
import AiPolicyEngine from '../../compliance/policy_engine.js'
import StreamExtensionService from '../../gateway/stream_extension.js'
import AiIdempotencyService from '../../gateway/idempotency.js'
import RetrievalService from '../../services/retrieval_service.js'
import AIProviderRegistry from '../../services/ai_provider_registry.js'
import ProviderCircuit from '../../services/provider_circuit.js'
import TenantLivenessWatcher from '../../services/tenant_liveness_watcher.js'
import AiRateLimiter from '../../services/ai_rate_limiter.js'
import ConversationMemoryService from '../../services/conversation_memory_service.js'
import ToolExecutorService from '../../services/tool_executor.js'
import { PgChatAuditSink, PgRetrievalAuditSink } from '../../gateway/audit_sinks.js'
import type { MultitenancyConfigWithAi } from '../../config/define_config.js'

/**
 * `POST /ai/chat`, and everything it takes to build one.
 *
 * The wiring lives here rather than in `routes.ts` so that mounting the route does
 * not mean loading it. This is by far the heaviest operation in the satellite (the
 * streaming spine, the tool loop, the gate chain, the provider registry), and a host
 * that mounts only `/ai/budget` has no business paying to parse any of it.
 *
 * Like `routes.ts`, this module imports Adonis service singletons and is therefore
 * boot-unsafe BY DESIGN: it is reached through the dynamic import in `routes.ts`,
 * which fires after the kernel exists, and never from a unit spec.
 */
export async function chat(ctx: HttpContext): Promise<void> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const metrics = await app.container.make(MetricsService)
  const controller = new AiChatController({
    stream: await app.container.make(StreamExtensionService),
    registry: await app.container.make(AIProviderRegistry),
    idempotency: await app.container.make(AiIdempotencyService),
    liveness: await app.container.make(TenantLivenessWatcher),
    circuit: await app.container.make(ProviderCircuit),
    rateLimiter: await app.container.make(AiRateLimiter),
    // The budget read seam behind X-Ai-Budget-Remaining. Resolved only when the
    // cost governor is configured, so a host without one pays no extra Redis read.
    costBudget: aiConfig?.cost ? await requireCapability(METERING_CAPABILITY) : undefined,
    // RAG is opt-in and only usable with embeddings configured; resolve the
    // retrieval service lazily so non-RAG chat is unaffected when they are off
    // (making RetrievalService unconditionally would throw config_missing).
    retrieval: aiConfig?.embedding ? await app.container.make(RetrievalService) : undefined,
    // The DB-backed audit sinks, on unless the host opted out; the
    // retrieval-audit sink follows the same lazy-embedding rule as `retrieval`.
    audit:
      aiConfig?.audit?.enabled !== false ? await app.container.make(PgChatAuditSink) : undefined,
    retrievalAudit:
      aiConfig?.embedding && aiConfig?.audit?.enabled !== false
        ? await app.container.make(PgRetrievalAuditSink)
        : undefined,
    // Conversation memory, resolved lazily like retrieval: only a
    // host that configured config.ai.memory pays for it (the service itself
    // no-ops via `.enabled` if a stale reference is ever passed).
    memory: aiConfig?.memory ? await app.container.make(ConversationMemoryService) : undefined,
    // The tool executor, resolved lazily like memory: only a host
    // that configured config.ai.tools pays for it; absent leaves chat tool-free
    // with zero overhead (the plain provider.stream closure runs unchanged).
    tools: aiConfig?.tools ? await app.container.make(ToolExecutorService) : undefined,
    // The regulatory-policy engine, resolved lazily like the rest: only a host that
    // configured config.ai.compliance pays for it, and its absence leaves every
    // egress governed by residency alone, exactly as before.
    policyEngine: aiConfig?.compliance ? await app.container.make(AiPolicyEngine) : undefined,
    // The tool loop's drop/telemetry log (a maxToolsPerRound drop is logged,
    // never silently capped). Routed to the app logger's warn.
    log: (message) => logger.warn(message),
    // Per-tenant metrics sink for `ai_output_redacted` (redactOutput) and the
    // tool loop's `ai_tool_budget_exhausted`, bridged onto the fleet counters
    // like every other AI sink so the two rails cannot drift apart.
    emitMetric: bridgeAiMetrics((tenantId, name, value) =>
      metrics.emitMetric(tenantId, name, value)
    ),
    // The root of the AI_SPAN taxonomy opens here, so the phases before the
    // first streamed byte are inside the trace rather than invisible prologue.
    // WITHDRAWN BY THE CARRY, and the reason is a closed vocabulary rather than an oversight.
    // The frozen line sent every AI span to the kernel tracer, which took a free string. Today
    // `tracer.withSpan` takes a `SolTraceChannel`, and that union is three KERNEL channels:
    // `tenancy.http.resolve`, `tenancy.run` and `extension.execute`. Every name in the AI's own
    // AI_SPAN taxonomy is outside it, so there is no channel to pass that would not be a lie
    // about which subsystem the span belongs to. sol publishes `registerSatelliteMetrics` for
    // the metrics half and nothing of that shape for traces, so the asymmetry is the finding.
    // The seam stays optional and unset, so the spans are absent rather than misfiled, and the
    // day sol takes a satellite trace channel this is one line.
    config: aiConfig,
  })
  return controller.chat(ctx)
}
