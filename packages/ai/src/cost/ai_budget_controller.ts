import type { HttpContext } from '@adonisjs/core/http'
import { authorizeAiAccess, resolveRequestTenant } from '../access/access_gate.js'
import { readCostBudget, resolveCostSettings, type CostBudgetQuota } from './cost_gate.js'
import type { AiConfig } from '../config/define_config.js'

export interface AiBudgetControllerDeps {
  /** The quota read seam (satisfied by core's `QuotaService`). */
  quota: CostBudgetQuota
  config: AiConfig | undefined
}

/**
 * `GET /ai/budget`: what this tenant has spent against its currency budget.
 *
 * A budget you cannot inspect is a budget you cannot trust. Without this endpoint the only
 * way to answer "how much have we spent today" is to reconstruct it from metrics or from
 * the audit rows, which is work an operator should not have to do and which a TENANT
 * cannot do at all. The numbers here are the same ones the reserve rail enforces on, read
 * from the same keys, so the answer cannot drift from the enforcement.
 *
 * It sits behind the same membership gate as every other AI route: spend is commercially
 * sensitive, and this is one tenant's spend, so "may use AI" is the right bar and
 * cross-tenant reads are impossible by construction (the tenant comes from the request,
 * never from a parameter).
 *
 * Read-only and free: no reservation, no provider call, no rate-limit hit. It is the one
 * AI route that costs nothing, deliberately, so a client can poll it to pace itself
 * without the act of checking becoming part of the problem.
 */
export default class AiBudgetController {
  constructor(private readonly deps: AiBudgetControllerDeps) {}

  async show(ctx: HttpContext): Promise<void> {
    const tenant = await resolveRequestTenant(ctx)
    await authorizeAiAccess(ctx, tenant, this.deps.config)

    const settings = resolveCostSettings(this.deps.config?.cost)
    if (!settings.enabled) {
      // Not an error and not an empty budget: the governor is simply not configured, and
      // saying so is more useful than returning zeros a client would read as "no money
      // left". 404 matches the disabled-audit route's posture on the same question.
      ctx.response.notFound({ error: 'ai_cost_not_configured' })
      return
    }

    const snapshot = await readCostBudget(this.deps.quota, tenant, settings)
    if (snapshot === null) {
      // The quota backend did not answer. Reporting a stale or invented number here would
      // be worse than admitting we cannot see it right now.
      ctx.response.status(503).send({ error: 'rate_limit_unavailable' })
      return
    }

    ctx.response.ok({
      limit: snapshot.limit,
      spent: snapshot.spent,
      remaining: snapshot.remaining,
      currency: snapshot.currency,
      softThreshold: snapshot.softThreshold,
    })
  }
}
