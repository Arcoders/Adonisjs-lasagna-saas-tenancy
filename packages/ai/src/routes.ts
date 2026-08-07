import router from '@adonisjs/core/services/router'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import {
  MetricsService,
  QuotaService,
  TelemetryService,
} from '@adonisjs-lasagna/saas-tenancy/services'
import { bridgeAiMetrics } from './isthmus/ai_metric_counters.js'
import { assertAiMountAllowed, type MultitenancyAiRoutesOptions } from './routes/mount_gate.js'
import AiChatController from './gateway/ai_chat_controller.js'
import AiPolicyEngine from './compliance/policy_engine.js'
import AiEmbedController from './gateway/ai_embed_controller.js'
import AiExtractController from './gateway/ai_extract_controller.js'
import { hasExtractSchemas } from './gateway/extract_registry.js'
import AiRetrieveController from './gateway/ai_retrieve_controller.js'
import AiAuditController from './gateway/ai_audit_controller.js'
import AiBudgetController from './gateway/ai_budget_controller.js'
import AiAuditReader from './services/ai_audit_reader.js'
import StreamExtensionService from './gateway/stream_extension.js'
import AiIdempotencyService from './gateway/idempotency.js'
import EmbeddingIngestionService from './services/embedding_ingestion_service.js'
import AiIngestionQueue from './services/ingestion_queue.js'
import RetrievalService from './services/retrieval_service.js'
import AIProviderRegistry from './services/ai_provider_registry.js'
import ProviderCircuit from './services/provider_circuit.js'
import TenantLivenessWatcher from './services/tenant_liveness_watcher.js'
import AiRateLimiter from './services/ai_rate_limiter.js'
import ConversationMemoryService from './services/conversation_memory_service.js'
import ToolExecutorService from './services/tool_executor.js'
import {
  PgChatAuditSink,
  PgEmbeddingAuditSink,
  PgExtractionAuditSink,
  PgRetrievalAuditSink,
} from './gateway/audit_sinks.js'
import type { MultitenancyConfigWithAi } from './define_config.js'

/**
 * Mount the AI gateway routes. Call from `start/routes.ts`, AFTER the kernel
 * middleware is defined, passing your chain with TenantGuard first and your
 * auth middleware after it:
 *
 * @example
 *   // start/routes.ts
 *   import { multitenancyAiRoutes } from '@adonisjs-lasagna/ai'
 *   import { middleware } from '#start/kernel'
 *
 *   multitenancyAiRoutes({ middleware: [middleware.tenantGuard(), middleware.auth()] })
 *
 * Fail-closed: refuses to mount without a middleware chain, without
 * `config.ai`, or without a membership gate (`config.ai.authorizeAIAccess`)
 * unless the host explicitly sets `acknowledgeNoMembershipGate: true`, in
 * which case the acknowledged posture is logged and kept visible by the
 * `ai_membership_gate` doctor check. The controller re-runs the gate per
 * request, so a mis-ordered chain still cannot stream unauthorized.
 *
 * Endpoints (relative to the prefix, default `/ai`):
 *   POST /chat            SSE stream (`Idempotency-Key` and `Last-Event-ID` honoured)
 *   POST /embed           ingest embeddings into the tenant vector store (JSON; 202 + jobId
 *                         when `config.ai.embedding.ingestion.enabled` and the body names a sourceUrl)
 *   GET  /embed/jobs/:id  status of one offloaded ingest (404 when the offload is off)
 *   POST /retrieve        similarity search over the tenant vector store (JSON)
 *   POST /extract         a document in, a schema-validated object out (JSON;
 *                         `Idempotency-Key` honoured; mounted only when
 *                         `config.ai.extract.schemas` declares at least one)
 *   GET  /budget    this tenant's currency budget position (JSON, free, cost governor only)
 *
 * This module imports Adonis service singletons (router/app/logger), so it is
 * boot-unsafe BY DESIGN: import it from route files only, never from unit
 * specs (the pure mount logic lives in `routes/mount_gate.ts` for those).
 */
export function multitenancyAiRoutes(options: MultitenancyAiRoutesOptions): void {
  const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const { warning } = assertAiMountAllowed(options, ai)
  if (warning) logger.warn(warning)

  const prefix = options.prefix ?? '/ai'

  // Both embed routes are the same controller with the same wiring, so it is built
  // in one place: the write path and the status read must agree on the offload's
  // configuration, and two copies of this list would eventually not.
  const buildEmbedController = async (): Promise<AiEmbedController> => {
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

  const group = router.group(() => {
    router.post('/chat', async (ctx) => {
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
        costBudget: aiConfig?.cost ? await app.container.make(QuotaService) : undefined,
        // RAG is opt-in and only usable with embeddings configured; resolve the
        // retrieval service lazily so non-RAG chat is unaffected when they are off
        // (making RetrievalService unconditionally would throw config_missing).
        retrieval: aiConfig?.embedding ? await app.container.make(RetrievalService) : undefined,
        // The DB-backed audit sinks, on unless the host opted out; the
        // retrieval-audit sink follows the same lazy-embedding rule as `retrieval`.
        audit:
          aiConfig?.audit?.enabled !== false
            ? await app.container.make(PgChatAuditSink)
            : undefined,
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
        withSpan: (name, attrs, fn) => TelemetryService.withSpan(name, attrs, fn),
        config: aiConfig,
      })
      return controller.chat(ctx)
    })
    router.post('/embed', async (ctx) => {
      return (await buildEmbedController()).embed(ctx)
    })
    // The async offload's read side. Mounted unconditionally (unlike /budget) and
    // answering 404 when the offload is off: the id in the path is a client's own
    // job id, so an unmounted route and a disabled feature would be the same 404 to
    // it anyway, and one route that can always be called is easier to reason about
    // than one whose existence depends on config.
    router.get('/embed/jobs/:id', async (ctx) => {
      return (await buildEmbedController()).jobStatus(ctx)
    })
    router.post('/retrieve', async (ctx) => {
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
    })
    // Structured extraction. Mounted only when the host declared at least one schema,
    // for the same reason /budget is mounted only with a cost governor: a route whose
    // every answer is "no such schema" is worse than no route at all.
    if (hasExtractSchemas(ai?.extract)) {
      router.post('/extract', async (ctx) => {
        const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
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
          config: aiConfig,
        })
        return controller.extract(ctx)
      })
    }
    // The tenant's own view of its currency budget. Mounted only when the cost governor
    // is configured, for the same reason /ai/audit is mounted only when audit is on: a
    // route that exists solely to answer "not configured" is worse than no route.
    router.get('/budget', async (ctx) => {
      const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const controller = new AiBudgetController({
        quota: await app.container.make(QuotaService),
        config: aiConfig,
      })
      return controller.show(ctx)
    })
    // The audit read/query surface: admin-gated (default-deny via
    // config.ai.audit.authorizeAudit), tenant-scoped, SELECT-only. Mounted only when
    // audit is on (a disabled-audit host has no chain to read); the AiAuditReader is
    // registered only in that case, so guard the resolve.
    router.get('/audit', async (ctx) => {
      const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      // Audit disabled ⇒ there is no chain to read; the reader is not even registered.
      if (aiConfig?.audit?.enabled === false) {
        return ctx.response.notFound({ error: 'ai_audit_disabled' })
      }
      const controller = new AiAuditController({
        reader: await app.container.make(AiAuditReader),
        config: aiConfig,
      })
      return controller.list(ctx)
    })
  })
  if (prefix) group.prefix(prefix)
  ;(group as any).use(options.middleware)
}

export type {
  AiMiddlewareEntry,
  AiRouteMiddleware,
  MultitenancyAiRoutesOptions,
} from './routes/mount_gate.js'
