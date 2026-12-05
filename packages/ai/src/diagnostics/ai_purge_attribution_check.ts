import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { AiConfig } from '../config/define_config.js'
import { readOsActor } from '../compliance/commands/purge_intent.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

/**
 * The `ai_purge_attribution` doctor check: whether an erasure run on this deployment can
 * be attributed to anybody.
 *
 * `tenant:ai:purge` attributes a right-to-erasure to `--actor`, falling back to the OS
 * username, and when neither is available it **warns and proceeds** rather than refusing,
 * by the user's decision of 2026-11-18: a lawful Article 17 request must not be blocked
 * because a container has no passwd entry. The cost of that decision is that a deployment
 * can accumulate erasure rows naming nobody, and an operator who has never run the
 * command has no way to discover it until an auditor asks.
 *
 * So the posture is reported BEFORE anybody runs a purge. The check reads the same
 * `readOsActor` the command does, so it cannot drift from what the command will actually
 * see, and it reads config at RUN time, so it reports the live posture and unit-tests
 * without an app.
 *
 * Three postures, mirroring `ai_membership_gate`:
 *
 *  - The OS user is readable: healthy and silent. An erasure gets at least `os-user`
 *    provenance even with no `--actor`.
 *  - Unreadable AND acknowledged: an `info` issue, so an accepted posture stays on the
 *    operator's radar without failing a diagnosis run.
 *  - Unreadable and NOT acknowledged: a `warn` issue naming the consequence.
 *
 * **Honest limit:** this reports what the OS says in the process running the diagnosis,
 * which for an ace command is the same process a purge would run in. It cannot speak for
 * a different container, and an operator who always passes `--actor` is unaffected either
 * way, which is why the unreadable-and-acknowledged case is `info` rather than silence.
 */
export function aiPurgeAttributionCheck(getAiConfig: () => AiConfig | undefined): AiDoctorCheck {
  return {
    name: 'ai_purge_attribution',
    description:
      'Reports whether tenant:ai:purge can attribute an erasure to an operator: a readable ' +
      'OS user, the acknowledged unattributed posture, or the unacknowledged one.',

    run(): DiagnosisIssue[] {
      const actor = readOsActor()
      if (actor.kind !== 'unavailable') return []

      const ai = getAiConfig()
      const detail =
        `The OS user cannot be read in this process (${actor.code}), so an erasure run here ` +
        'without --actor records no operator identity.'
      if (ai?.acknowledgeUnattributedPurge === true) {
        return [
          {
            code: 'ai_purge_attribution_acknowledged',
            severity: 'info',
            message:
              `${detail} config.ai.acknowledgeUnattributedPurge is set, so this is accepted and ` +
              'the purge will not warn. guard.ai_purge_unattributed still fires on every such run.',
          },
        ]
      }
      return [
        {
          code: 'ai_purge_attribution_unavailable',
          severity: 'warn',
          message:
            `${detail} Pass --actor <id> when erasing, or set ` +
            'config.ai.acknowledgeUnattributedPurge to true to accept unattributed rows. The ' +
            'erasure is never refused for this reason.',
        },
      ]
    },
  }
}
