import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { AiConfig } from '../config/define_config.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

/**
 * The `ai_idempotency_shared_tier` doctor check: where this deployment's durable AI answers live,
 * and whether that is a decision somebody made.
 *
 * It exists because D9-I1 changed a posture rather than adding a feature. Until it landed, a
 * fail-closed write resolved whether or not the shared layer took the bytes: the kernel's cache
 * swallows a remote fault when it has a local layer to fall back on, so a host with Redis down went
 * on handing out review holds that lived in one process and a GDPR purge certified itself against
 * this process's own memory. Both are detected now, and the detection has consequences an operator
 * has to be able to see before meeting them.
 *
 * WHAT THIS CHECK USED TO DO AND WHY IT WAS USELESS, which the closing round of 2026-11-20 measured
 * and which is the better half of this file. Its whole body was `if (hatch !== true) return []`: it
 * reported ONLY when the escape hatch was already set. Its own stated reason for existing was that
 * "the first operator to meet the new posture must not discover it in production and reach for the
 * nearest config field", and it was silent until after that operator had already found the field.
 * A check that speaks about a decision already taken and never about the one about to bite is the
 * eleventh way a guard goes inert, which is a list this repository keeps. The condition it needed was
 * the opposite one.
 *
 * SO IT REPORTS THE POSTURE AND NOT THE FLAG. Three states, each an `info` rather than a `warn`,
 * because none of them is a fault:
 *
 *  - **No shared tier in this process.** The cache peer is not installed, so a durable AI answer is
 *    kept in this process and nowhere else. That is sound on one pod, which is what such a host
 *    almost always is, and sol has already announced the cache degradation loudly; it is reported
 *    here because an operator who later adds a second pod needs to know this is what they are
 *    changing.
 *  - **A shared tier, and the single-pod hatch set.** The acknowledgement is in force: a write the
 *    shared layer refuses is accepted as durable on the deployment's own word.
 *  - **A shared tier and no hatch.** Silent. This is the right state for every multi-pod deployment
 *    and saying so on every run would train an operator to skim.
 *
 * **HONEST LIMIT, and it is the whole of what this cannot do.** The shared-tier question is answered
 * by the kernel and reports the peer's PRESENCE, never its reachability: a Redis that is down is a
 * present layer that cannot be reached, which is what the write's tier and the read's refusal are
 * for. And nothing here can count the pods, so it cannot tell a single-pod host from a four-pod host
 * whose operator set the flag to make a 503 go away. The thing that catches the second is a write
 * whose tier is read, which runs on every purge; this check's job is that the posture is visible
 * before an auditor asks. A check pretending to verify the claim would be worse, because an operator
 * would believe it.
 */
export function aiIdempotencySharedTierCheck(
  getAiConfig: () => AiConfig | undefined,
  hasSharedTier: () => Promise<boolean>
): AiDoctorCheck {
  return {
    name: 'ai_idempotency_shared_tier',
    description:
      'Reports where durable AI answers live on this deployment: a shared cache tier, this ' +
      'process alone for want of the cache peer, or this process alone by acknowledgement.',

    async run(): Promise<DiagnosisIssue[]> {
      // Asked FIRST, because the answer decides which of the three states this host is in, and the
      // flag alone cannot: a host with no shared tier needs no acknowledgement and the first
      // version of this check reported nothing to it at all.
      let shared: boolean
      try {
        shared = await hasSharedTier()
      } catch (error) {
        return [
          {
            code: 'ai_idempotency_shared_tier_unreadable',
            severity: 'warn',
            message:
              'Could not determine whether this process has a shared cache tier, so the posture ' +
              'of every durable AI answer on this host is unknown to this check ' +
              `(${error instanceof Error ? error.message : String(error)}). The idempotency seam ` +
              'asks the same question on every fail-closed write and read, so this is a diagnosis ' +
              'failure rather than a cache failure.',
          },
        ]
      }

      if (!shared) {
        return [
          {
            code: 'ai_idempotency_no_shared_tier',
            severity: 'info',
            message:
              'This process has no shared cache tier, because the optional `bentocache` peer is ' +
              'not installed or its configuration was refused. Durable AI answers, which is the ' +
              'review-hold keyspace behind a 428, are therefore kept in this process and nowhere ' +
              'else, and the AI response-cache purge rotates an epoch only this process can see. ' +
              'That is sound on a single-process deployment and is the posture this host already ' +
              'has for every other cache read. If a second process ever serves this tenant, ' +
              'install the peer: a hold or a purged epoch kept locally is invisible to it.',
          },
        ]
      }

      if (getAiConfig()?.acknowledgeSinglePodIdempotency !== true) return []
      return [
        {
          code: 'ai_idempotency_single_pod_acknowledged',
          severity: 'info',
          message:
            'config.ai.acknowledgeSinglePodIdempotency is set and this process HAS a shared cache ' +
            'tier, so a durable idempotency write that the shared layer refuses is accepted as ' +
            "durable on the deployment's own word that it runs one process. A write the store " +
            'cannot account for at all is still refused, and so is a response-cache purge whose ' +
            'rotation cannot be shown to have moved. If more than one process serves a tenant ' +
            'here, unset this: a hold or a purged epoch kept locally is invisible to the others, ' +
            'which is the defect the setting admits.',
        },
      ]
    },
  }
}
