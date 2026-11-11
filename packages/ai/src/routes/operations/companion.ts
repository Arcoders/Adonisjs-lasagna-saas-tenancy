import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import { MetricsService } from '@adonisjs-lasagna/metrics'
import { executeExtension } from '@adonisjs-lasagna/sol/sdk'
import { bridgeAiMetrics } from '../../guards/ai_metric_counters.js'
import AiCompanionController from '../../gateway/ai_companion_controller.js'
import CompanionStreamRunner from '../../gateway/companion_stream.js'
import AiCompanionSessionStore from '../../services/companion_session.js'
import AiCompanionLimiter from '../../services/companion_limiter.js'
import AiCompanionBus from '../../services/companion_bus.js'
import AiPolicyEngine from '../../compliance/policy_engine.js'
import TenantLivenessWatcher from '../../services/tenant_liveness_watcher.js'
import AiRateLimiter from '../../services/ai_rate_limiter.js'
import { PgCompanionAuditSink } from '../../gateway/audit_sinks.js'
import type { MultitenancyConfigWithAi } from '../../config/define_config.js'

/**
 * `POST /ai/companion` and `POST /ai/companion/handoff`: the desktop's stream and
 * the phone's one write.
 *
 * Both in one module because they are one controller with one set of bounds, which
 * is the same reason the embed write and its job-status read share theirs. They are
 * mounted very differently, though, and `routes.ts` is where that lives: the desktop
 * route sits inside the guarded group like every other AI route, and the phone route
 * is declared outside it under the host's own `handoffMiddleware`.
 *
 * Boot-unsafe BY DESIGN, like every module under `routes/operations/`: reached
 * through the dynamic import in `routes.ts`, never from a unit spec.
 */
async function buildController(): Promise<AiCompanionController> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const metrics = await app.container.make(MetricsService)
  const emitMetric = bridgeAiMetrics((tenantId, name, value) =>
    metrics.emitMetric(tenantId, name, value)
  )
  const bus = await app.container.make(AiCompanionBus)
  return new AiCompanionController({
    store: await app.container.make(AiCompanionSessionStore),
    bus,
    limiter: await app.container.make(AiCompanionLimiter),
    runner: new CompanionStreamRunner({
      sessions: await app.container.make(AiCompanionSessionStore),
      bus,
      emitMetric,
    }),
    liveness: await app.container.make(TenantLivenessWatcher),
    rateLimiter: await app.container.make(AiRateLimiter),
    audit:
      aiConfig?.audit?.enabled !== false
        ? await app.container.make(PgCompanionAuditSink)
        : undefined,
    policyEngine: aiConfig?.compliance ? await app.container.make(AiPolicyEngine) : undefined,
    // The host hook runs under a deadline with an AbortSignal, the same runner every
    // other extension surface in this package uses. A hook that hangs would otherwise
    // hold a Redis subscriber and a lease slot for the whole session.
    runExtension: executeExtension,
    // Read at request time rather than captured at boot, so a rotation reaches the
    // next request instead of the next deploy.
    appKey: process.env.APP_KEY,
    emitMetric,
    config: aiConfig,
  })
}

/** The desktop's SSE stream. Authenticated, tenant-scoped, and it requires a principal. */
export async function attach(ctx: HttpContext): Promise<void> {
  return (await buildController()).attach(ctx)
}

/**
 * The phone's one write. The only route this package mounts that an anonymous caller
 * can reach, authenticated by a single-use pairing token and bounded by a rate limit
 * before anything else runs.
 */
export async function handoff(ctx: HttpContext): Promise<void> {
  return (await buildController()).handoff(ctx)
}
