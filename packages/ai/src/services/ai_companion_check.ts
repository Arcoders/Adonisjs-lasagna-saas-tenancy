import type { DoctorCheck, DiagnosisIssue } from '@adonisjs-lasagna/saas-tenancy/services'
import type { AiConfig } from '../define_config.js'
import { aiCompanionGateRisk } from '../routes/mount_gate.js'

/**
 * The `ai_companion_gate` doctor check: what authorizes the one AI route that runs
 * without a principal, and how much a leaked pairing token could do.
 *
 * It speaks with the mount warning's voice for the posture question (both read
 * {@link aiCompanionGateRisk}) and then adds the two bounds an operator actually
 * asks about after an incident: how long a token is spendable, and how big a payload
 * an anonymous caller may hand the deployment. Config is read through the injected
 * getter at RUN time, so the check reports the live values and unit-tests without an
 * app.
 *
 * What it deliberately does NOT check is whether this process's pub/sub subscriber
 * is attached. `tenant:doctor` runs in an ace process whose companion bus has never
 * subscribed to anything, so that check would be structurally green here while every
 * serving pod was degraded. The signal for that is a metric every pod exports,
 * `ai_companion_bus`, and it is in the runbook rather than in a check.
 */
export function aiCompanionCheck(getAiConfig: () => AiConfig | undefined): DoctorCheck {
  return {
    name: 'ai_companion_gate',
    description:
      'Reports the companion handoff posture: the authorizeHandoff gate, the acknowledged ' +
      'token-only opt-out, and the bounds a pairing token is spent under.',

    run(): DiagnosisIssue[] {
      const ai = getAiConfig()
      const companion = ai?.companion
      if (!companion || companion.enabled !== true) return []

      const issues: DiagnosisIssue[] = []
      const risk = aiCompanionGateRisk(ai)
      if (risk !== null) {
        issues.push({
          code:
            companion.acknowledgeNoCompanionGate === true
              ? 'ai_companion_gate_acknowledged'
              : 'ai_companion_gate_missing',
          severity: companion.acknowledgeNoCompanionGate === true ? 'info' : 'warn',
          message: risk,
        })
      }

      // Two numbers rather than a verdict on them. Both are inside bounds the boot
      // validation already enforced, so there is nothing here to fail; what an
      // operator wants at 3am is to read the values without going to find the config
      // file, because "how long was that token good for" is the first question after
      // a token turns up somewhere it should not have.
      if (companion.tokenTtlMs !== undefined || companion.payloadMaxBytes !== undefined) {
        issues.push({
          code: 'ai_companion_bounds',
          severity: 'info',
          message:
            'multitenancy/ai: the companion handoff accepts a pairing token for ' +
            `${companion.tokenTtlMs ?? 'the default'} ms and a payload of up to ` +
            `${companion.payloadMaxBytes ?? 'the default'} bytes. A token is single-use and ` +
            'burned before the payload is written.',
        })
      }

      return issues
    },
  }
}
