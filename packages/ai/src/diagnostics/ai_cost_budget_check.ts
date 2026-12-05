import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { MultitenancyConfigWithAi } from '../config/define_config.js'
// Imported for its side effect on the TYPE GRAPH and for nothing else: the quotas
// satellite augments sol's `SatelliteConfigRegistry` with the `plans` block, and that
// augmentation is what types the `config.plans` read below. It used to arrive by accident,
// because `src/boot/ai_provider.ts` imported `QuotaService` as a value; MTR-05 resolves the
// metering capability instead, so the augmentation now has to be asked for where it is used.
// A `plans` read with no augmentation does not compile, which is the property that makes
// this a control rather than a convention.
import type {} from '@adonisjs-lasagna/quotas'
import { AI_COST_QUOTA } from '../config/constants.js'
import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

/** A cost-governance posture: an issue naming the risk, or null when healthy. */
export interface AiCostBudgetPosture {
  code: string
  severity: 'info' | 'warn'
  message: string
}

function finiteNumber(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Assess the `aiCostMicros` metering posture from the STATIC config alone, exactly as
 * `aiTokensBudgetPosture` does for `aiTokens`, and for the same structural reason: the
 * kernel's reserve rail enforces only when a per-tenant limit OR an operator ceiling is
 * finite. With neither, `reserve` hands back an inert no-op handle and the currency
 * governor holds nothing.
 *
 * That case is worth its own check rather than folding into the token one. An operator who
 * has gone to the trouble of writing a price book has clearly decided to govern spend in
 * money; leaving the money quota unbudgeted means every one of those prices is being
 * computed, recorded, and then enforced against nothing. The per-request cap still applies,
 * so this is not the same as no protection, and the message says so instead of implying
 * the endpoint is wide open.
 *
 * A host budgeting through a dynamic `getPlan` / `tenant_plans` store is invisible to a
 * static read, so that is an `info` and never a `warn` (only `warn` aborts boot).
 * Returns null when the posture is healthy, or when the governor is not configured at all.
 */
export function aiCostBudgetPosture(
  config: MultitenancyConfigWithAi | undefined
): AiCostBudgetPosture | null {
  const cost = config?.ai?.cost
  if (!cost) return null // no cost governor configured: nothing to meter in currency

  const plans = config?.plans
  if (finiteNumber(plans?.operatorCeiling?.[AI_COST_QUOTA])) {
    return null // a fleet-wide operator ceiling meters every tenant: healthy
  }

  const definitions = plans?.definitions ?? {}
  const anyPlanBudgets = Object.values(definitions).some((definition) =>
    finiteNumber((definition as { limits?: Record<string, number> })?.limits?.[AI_COST_QUOTA])
  )
  if (anyPlanBudgets) {
    return {
      code: 'ai_cost_no_operator_ceiling',
      severity: 'info',
      message:
        `config.plans budgets ${AI_COST_QUOTA} per plan but sets no plans.operatorCeiling.${AI_COST_QUOTA}; ` +
        `a plan without a ${AI_COST_QUOTA} limit spends unbounded ${cost.currency}, and no fleet-wide ` +
        `ceiling guards denial of wallet across tenants`,
    }
  }

  if (cost.acknowledgeUnbudgeted === true) {
    return {
      code: 'ai_cost_unbudgeted_acknowledged',
      severity: 'info',
      message:
        `acknowledged: ${AI_COST_QUOTA} has no plan budget or operator ceiling, so the currency ` +
        `reserve is inert and config.ai.cost.maxRequestMicros is the only spend cap`,
    }
  }

  // `plans.storage` IS GONE AND THE DISJUNCT WENT WITH IT. The field offered an `'auto'` mode
  // documented as a boot probe for a `tenant_plans` table, and that table departs to the quotas
  // satellite with its probe, so a host could set it, typecheck clean, boot clean and get nothing.
  // `03-abi.md`'s carry DELETED `PlansConfig.storage` for exactly that, so the only signal left that
  // a host resolves plans dynamically is the `getPlan` hook. A host that used to say `storage` and
  // nothing else now reads as static here, which is a narrowing this row declares rather than hides.
  const dynamic = typeof plans?.getPlan === 'function'
  if (dynamic) {
    return {
      code: 'ai_cost_dynamic_plans',
      severity: 'info',
      message:
        `no static ${AI_COST_QUOTA} plan budget or operator ceiling was found; if you budget it through ` +
        `a dynamic getPlan or tenant_plans this is expected, otherwise the currency reserve is inert`,
    }
  }

  return {
    code: 'ai_cost_unbudgeted',
    severity: 'warn',
    message:
      `config.ai.cost is configured but ${AI_COST_QUOTA} has no per-plan budget and no ` +
      `plans.operatorCeiling.${AI_COST_QUOTA}: every request is priced and recorded, and then enforced ` +
      `against nothing. Budget it in config.plans (in micros of ${cost.currency}) or set ` +
      `config.ai.cost.acknowledgeUnbudgeted: true`,
  }
}

/**
 * The boot-time enforcement, mirroring `assertAiTokensBudgetOrAbort` exactly: a provably
 * unbudgeted, unacknowledged, non-dynamic currency quota is a fail-closed abort rather
 * than a warning that scrolls past. ONLY the `warn` severity aborts, so the dynamic-plan
 * and operator-ceiling cases (which a static read cannot see through) never false-abort.
 */
export function assertAiCostBudgetOrAbort(config: MultitenancyConfigWithAi | undefined): void {
  const posture = aiCostBudgetPosture(config)
  if (posture?.severity === 'warn') {
    emitAiGuardEvent('guard.ai_config_invalid', { metadata: { reason: posture.code } })
    throw new AIException('config_missing', `[ai] ${posture.message}`)
  }
}

/**
 * The `ai_cost_budget` doctor check: the live currency-governance posture, including the
 * per-request cap, which is the one spend control that keeps working when the quota is
 * unbudgeted and is therefore the thing an operator most wants to see the value of.
 */
export function aiCostBudgetCheck(
  getConfig: () => MultitenancyConfigWithAi | undefined
): AiDoctorCheck {
  return {
    name: 'ai_cost_budget',
    description:
      'Reports the currency cost governor: whether config.ai.cost is wired, whether the ' +
      'aiCostMicros quota is actually budgeted, and what per-request cap applies.',
    run(): DiagnosisIssue[] {
      const config = getConfig()
      const cost = config?.ai?.cost
      if (!cost) return []

      const issues: DiagnosisIssue[] = []
      const posture = aiCostBudgetPosture(config)
      if (posture) {
        issues.push({ code: posture.code, severity: posture.severity, message: posture.message })
      }

      if (cost.maxRequestMicros === undefined) {
        issues.push({
          code: 'ai_cost_no_request_cap',
          severity: 'info',
          message:
            'config.ai.cost.maxRequestMicros is unset, so no single request is capped and one ' +
            `request asking for a very large maxTokens can legitimately spend a whole day's ` +
            'budget. The per-tenant budget still stops it eventually; the cap is what stops it first.',
        })
      }

      return issues
    },
  }
}
