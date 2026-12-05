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
import { AI_TOKENS_QUOTA } from '../config/constants.js'
import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

/** A budget posture: an issue naming the metering risk, or null when healthy. */
export interface AiBudgetPosture {
  code: string
  severity: 'info' | 'warn'
  message: string
}

function finiteNumber(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Assess whether the `aiTokens` quota is budgeted, from the STATIC config alone.
 * The kernel's reserve rail enforces iff the resolved per-tenant limit OR the
 * operator ceiling is finite (the inert-handle path in quota_service): with
 * neither, `reserve` returns an inert handle and the AI endpoint runs unmetered.
 *
 * This reads `plans.operatorCeiling` and the static `plans.definitions`. A host
 * that budgets `aiTokens` through a dynamic `getPlan` / `tenant_plans` store is
 * invisible to a static read, so that case is an `info`, never a `warn` (a hard
 * mount block would false-positive it). Returns null when the posture is healthy.
 */
export function aiTokensBudgetPosture(
  config: MultitenancyConfigWithAi | undefined
): AiBudgetPosture | null {
  if (!config?.ai) return null // no AI configured: nothing to meter

  const plans = config.plans
  if (finiteNumber(plans?.operatorCeiling?.[AI_TOKENS_QUOTA])) {
    return null // a fleet-wide operator ceiling meters every tenant: healthy
  }

  const definitions = plans?.definitions ?? {}
  const anyPlanBudgets = Object.values(definitions).some((definition) =>
    finiteNumber((definition as { limits?: Record<string, number> })?.limits?.[AI_TOKENS_QUOTA])
  )
  if (anyPlanBudgets) {
    return {
      code: 'ai_budget_no_operator_ceiling',
      severity: 'info',
      message:
        `config.plans budgets ${AI_TOKENS_QUOTA} per plan but sets no plans.operatorCeiling.${AI_TOKENS_QUOTA}; ` +
        `a plan without a ${AI_TOKENS_QUOTA} limit runs unmetered, and no fleet-wide ceiling guards denial of wallet`,
    }
  }

  if (config.ai.acknowledgeUnbudgetedAiTokens === true) {
    return {
      code: 'ai_budget_unbudgeted_acknowledged',
      severity: 'info',
      message: `acknowledged: ${AI_TOKENS_QUOTA} has no plan budget or operator ceiling, so the AI endpoint runs unmetered`,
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
      code: 'ai_budget_dynamic_plans',
      severity: 'info',
      message:
        `no static ${AI_TOKENS_QUOTA} plan budget or operator ceiling was found; if you budget it through a dynamic ` +
        `getPlan or tenant_plans this is expected, otherwise the AI endpoint runs unmetered`,
    }
  }

  return {
    code: 'ai_budget_unbudgeted',
    severity: 'warn',
    message:
      `${AI_TOKENS_QUOTA} has no per-plan budget and no plans.operatorCeiling.${AI_TOKENS_QUOTA}: the AI cost ` +
      `governor is inert and the endpoint runs unmetered (denial-of-wallet exposure). Budget it in config.plans ` +
      `or set config.ai.acknowledgeUnbudgetedAiTokens: true`,
  }
}

/**
 * The boot-time enforcement of the metering posture: a provably-unbudgeted,
 * unacknowledged, non-dynamic `aiTokens` quota is a FAIL-CLOSED boot abort, not a
 * warning that scrolls past. This is the same default-deny posture the membership
 * mount uses: an AI cost surface must not run unmetered unless the operator says so
 * IN WRITING (`config.ai.acknowledgeUnbudgetedAiTokens: true`, which downgrades the
 * posture to `info` and lets boot proceed). ONLY the `warn` severity aborts: the
 * dynamic-plan and operator-ceiling cases are `info` (a static read cannot see a
 * dynamic budget) and must never false-abort. Emits `guard.ai_config_invalid` before
 * throwing, so the abort rides the same operator-facing channel as a bad config shape.
 */
export function assertAiTokensBudgetOrAbort(config: MultitenancyConfigWithAi | undefined): void {
  const posture = aiTokensBudgetPosture(config)
  if (posture?.severity === 'warn') {
    emitAiGuardEvent('guard.ai_config_invalid', { metadata: { reason: posture.code } })
    throw new AIException('config_missing', `[ai] ${posture.message}`)
  }
}

/**
 * The `ai_budget` doctor check: surfaces the `aiTokens` cost-metering posture so
 * an unbudgeted (inert reserve) AI endpoint never runs silently unmetered. This
 * is the run-time-aware companion to the boot warning, both reading
 * {@link aiTokensBudgetPosture}. Config is read through the injected getter at
 * RUN time, so the check reports the live posture and unit-tests without an app.
 */
export function aiBudgetCheck(
  getConfig: () => MultitenancyConfigWithAi | undefined
): AiDoctorCheck {
  return {
    name: 'ai_budget',
    description:
      'Reports whether the AI aiTokens quota is budgeted (a per-plan limit or an operator ceiling); ' +
      'an unbudgeted quota leaves the AI endpoint unmetered, a denial-of-wallet exposure.',
    run(): DiagnosisIssue[] {
      const posture = aiTokensBudgetPosture(getConfig())
      return posture
        ? [{ code: posture.code, severity: posture.severity, message: posture.message }]
        : []
    },
  }
}
