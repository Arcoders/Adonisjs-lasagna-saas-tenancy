import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { AiConfig } from '../config/define_config.js'
import type { ModelCatalogEntry } from '../config/model_catalog.js'
import { resolveModelCatalog, resolveModelCatalogSettings } from '../egress/model_catalog.js'
import { jobHostSeamScope } from '../runtime/host_seam.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

export interface AiModelSunsetCheckDeps {
  /** The live `ai` config, read at run time so the check reports the current posture. */
  getAiConfig: () => AiConfig | undefined
  /** Today in UTC, as `YYYY-MM-DD`. Injected so a diagnosis is reproducible against an instant. */
  today?: () => string
}

/**
 * The `ai_model_sunset` doctor check: models announced to disappear, while the window is still
 * open and doing something about it is still free.
 *
 * W8 of `design/ai-rebuild/05-egress.md`, and the state it reports is one the package HIDES on
 * purpose everywhere else. `effectiveStatus` answers `'active'` for a `sunset` entry dated in the
 * future, which is right for every filter and for the comparator: that is the whole point of
 * announcing one, since the operator is supposed to get a window rather than a model disappearing
 * on the morning the vendor turns it off. But nothing read the window, so the masked state was
 * spelled exactly like an ordinary active model, and the window passed in silence until the date
 * arrived and the deprecation guard started firing on live traffic.
 *
 * ## Why a check and a counter rather than a guard
 *
 * `ai_guard_registry.ts` refused a per-request guard here and that refusal is right: it would cry
 * on every request for as long as the window lasts, which trains an operator to ignore it. The
 * counter says it once per routed request and this check says it on demand, with the date.
 *
 * ## What it cannot see, in those words
 *
 * A catalog is resolved PER TENANT, so this check can only report the tenants in scope for the run.
 * A deployment whose sunset model is declared only for a tenant nobody passed `--tenant` for is
 * invisible to it, and that is why it says how many tenants it read rather than returning an empty
 * list: **a diagnosis silent about a population reads exactly like one that found nothing wrong
 * with it**, which is the sentence this whole invariant exists to stop being true.
 */
export function aiModelSunsetCheck(deps: AiModelSunsetCheckDeps): AiDoctorCheck {
  return {
    name: 'ai_model_sunset',
    description:
      'Reports catalog models whose announced end date has not arrived yet, which every filter ' +
      'and the router read as active, so the window an operator was given is visible while it is ' +
      'still open.',

    async run(ctx): Promise<DiagnosisIssue[]> {
      const ai = deps.getAiConfig()
      const models = ai?.models
      if (models === undefined) return []

      const today = (deps.today ?? (() => new Date().toISOString().slice(0, 10)))()
      const issues: DiagnosisIssue[] = []

      // ZERO TENANTS IN SCOPE IS NOT A CLEAN RUN. The loop below would iterate nothing and this
      // check would answer `[]`, which in a doctor report is the shape of "I looked and found
      // nothing". It is also the state a `--tenant` filter that matches nothing produces, which is
      // exactly when an operator is least able to tell the two apart.
      if (ctx.tenants.length === 0) {
        return [
          {
            code: 'ai_model_sunset_unread',
            severity: 'info',
            message:
              'No tenant was in scope, so no model catalog was read and no announced sunset could ' +
              'be reported. This is not a clean result: run `node ace tenant:doctor ' +
              '--check=ai_model_sunset` without a tenant filter.',
            scope: 'platform',
          },
        ]
      }

      let read = 0
      for (const tenant of ctx.tenants) {
        if (tenant.isDeleted || tenant.status !== 'active') continue
        const catalog = await resolveModelCatalog({
          tenant,
          models,
          settings: resolveModelCatalogSettings(models),
          // A job-shaped scope, because a doctor run has no request to disconnect from. The
          // catalog's own `resolverTimeoutMs` still bounds the read, which is the half that
          // matters here.
          signal: jobHostSeamScope(new AbortController().signal).signal,
        })
        if (!catalog.ok) {
          issues.push({
            code: 'ai_model_sunset_unread',
            severity: 'warn',
            tenantId: tenant.id,
            message:
              `The model catalog for tenant "${tenant.name}" could not be read ` +
              `(${catalog.reason}), so an announced sunset in it would not be reported.`,
          })
          continue
        }
        read += 1
        for (const entry of catalog.models.filter((row) => isAnnounced(row, today))) {
          issues.push({
            code: 'ai_model_sunset_announced',
            severity: 'warn',
            tenantId: tenant.id,
            message:
              `Model "${entry.id}" on provider "${entry.provider}" is announced to retire on ` +
              `${entry.statusOn ?? 'an unstated date'} and is still being routed to, because a ` +
              'future-dated sunset reads as active everywhere else.',
            meta: { model: entry.id, provider: entry.provider, retiresOn: entry.statusOn ?? '' },
          })
        }
      }

      if (read === 0 && issues.length === 0) {
        // Every tenant in scope was skipped or unreadable, which is again not a clean run.
        return [
          {
            code: 'ai_model_sunset_unread',
            severity: 'info',
            message:
              `No catalog was read across ${ctx.tenants.length} tenant(s) in scope, so no ` +
              'announced sunset could be reported.',
            scope: 'platform',
          },
        ]
      }

      return issues
    },
  }
}

/** A sunset announced for a date that has NOT arrived, which is the state nothing else can see. */
function isAnnounced(entry: ModelCatalogEntry, today: string): boolean {
  return entry.status === 'sunset' && entry.statusOn !== undefined && entry.statusOn > today
}
