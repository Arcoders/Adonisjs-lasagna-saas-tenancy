import type { DoctorCheck, DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { AiConfig } from '../config/define_config.js'

/**
 * The `ai_idempotency_shared_tier` doctor check: whether this deployment can tell a durable
 * idempotency write from a local one, and whether an operator has said it does not need to.
 *
 * It exists because D9-I1 changed a posture rather than adding a feature. Until it landed, a
 * fail-closed write resolved whether or not the shared layer took the bytes: the kernel's cache
 * swallows a remote fault when it has a local layer to fall back on, so a host with Redis down went
 * on handing out holds that lived in one process and a GDPR purge certified itself against this
 * process's own memory. Both are now detected and refused, and the refusal lands on deployments that
 * were previously being quietly lied to. `ai.acknowledgeSinglePodIdempotency` is the hatch
 * `00-foundation.md`'s seventh discipline rule asks for, and this check is the other half of it:
 * without one, the first operator to meet the new posture discovers it in production and reaches for
 * the nearest config field, which is how a fail-closed default becomes fail-open by accident.
 *
 * Two postures, and the silent one is the default:
 *
 *  - Unacknowledged: healthy and silent. This is the right state for every multi-pod deployment,
 *    and saying so on every diagnosis run would train an operator to skim.
 *  - Acknowledged: an `info` issue naming exactly what the acknowledgement admits and what it does
 *    not, so an accepted posture stays on the radar without failing a diagnosis run. `info` and not
 *    `warn`, because a genuine single-pod deployment has made a true statement and a warning about a
 *    true statement is noise of the kind that gets a check disabled.
 *
 * **HONEST LIMIT, and it is the whole of what this check cannot do.** It reports CONFIG and never
 * reality. It cannot count the pods, it cannot reach Redis, and it cannot tell a single-pod host
 * from a four-pod host whose operator set the flag to make a 503 go away. The thing that would catch
 * the second is a write whose tier is read, which is exactly what the rail landed and what runs on
 * every purge; this check's job is only that the admission is visible before an auditor asks. A
 * check that pretended to verify the claim would be worse than this one, because an operator would
 * believe it.
 */
export function aiIdempotencySharedTierCheck(getAiConfig: () => AiConfig | undefined): DoctorCheck {
  return {
    name: 'ai_idempotency_shared_tier',
    description:
      'Reports whether config.ai.acknowledgeSinglePodIdempotency is set, which accepts a durable ' +
      'idempotency write that reached only this process.',

    run(): DiagnosisIssue[] {
      if (getAiConfig()?.acknowledgeSinglePodIdempotency !== true) return []
      return [
        {
          code: 'ai_idempotency_single_pod_acknowledged',
          severity: 'info',
          message:
            'config.ai.acknowledgeSinglePodIdempotency is set, so a durable idempotency write that ' +
            "the shared cache layer refused is accepted as durable, on the deployment's own word " +
            'that it runs one process. A write the store cannot account for at all is still ' +
            'refused, and so is an unconfirmable response-cache purge. If this deployment has more ' +
            'than one process serving a tenant, unset this: a hold or a purged epoch kept locally ' +
            'is invisible to the others, which is the defect the setting admits.',
        },
      ]
    },
  }
}
