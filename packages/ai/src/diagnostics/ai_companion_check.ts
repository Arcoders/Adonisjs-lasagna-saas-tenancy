import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { AiConfig } from '../config/define_config.js'
import { resolveCompanionSettings } from '../config/companion_settings.js'
import { aiCompanionGateRisk } from '../boot/mount_gate.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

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
export function aiCompanionCheck(getAiConfig: () => AiConfig | undefined): AiDoctorCheck {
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

      // The bounds a request will actually run under, read off the one resolver that decides
      // them, and UNCONDITIONAL. Both halves of that are repairs.
      //
      // It used to be gated on `tokenTtlMs !== undefined || payloadMaxBytes !== undefined` and to
      // interpolate `companion.tokenTtlMs ?? 'the default'`, so a deployment that configured
      // nothing got no row at all, and one that configured only the token TTL got a row reading
      // "a payload of up to the default bytes". The operator asking this question at 3am has an
      // incident in front of them and the phrase "the default" is the one answer that does not
      // help: the defaults are this package's, the ceilings clamp what a host wrote, and whether a
      // field was declared is not what anybody wants to know. A resolved deployment always has
      // numbers, so the row always has numbers.
      //
      // Reading `resolveCompanionSettings` is what makes that possible and it is the reason the
      // resolver is a leaf. This module may not value-import the controller, which is where the
      // function lived: that module pulls in the gate chain, the token mint, the image gate, the
      // audit seam, the session store and the rate limiter, and `diagnostics/` is permitted to
      // reach `config/` and `runtime/` only.
      // THE TWO RATE BOUNDS JOINED THIS MESSAGE WHEN P1 MADE THEM TRUE, which is the half P5
      // deliberately left out and the reason worth keeping. Until the limiter read them,
      // `handoffPerMinute` was resolved, clamped, boot-validated, published and read by nobody,
      // which is locations 118 and 132, so printing it would have told an operator reading this
      // row after an incident that a bound held when nothing enforced it. That is a worse answer
      // than the `'the default'` this row replaces. They are reported now because
      // `resolveAiRateLimitPolicies` turns both into real buckets.
      //
      // The two are named for what they key on, because an operator debugging a lockout has to
      // know which one bit: the per-tenant window is the one an anonymous flood runs into, and the
      // per-session window is keyed on a header and bounds one pairing's retries.
      //
      // AND THE ATTACH RATE JOINED THEM IN P3 FOR THE SAME REASON, which is the one number here
      // whose refusal lands on a real person rather than on a flood. A desktop that cannot reopen
      // its companion after a network blip is a support ticket that looks like nothing: the cap
      // and this rate are both refusals of the same route with different causes, and reading the
      // two side by side is the only way to tell "they hold too many" from "they opened too fast"
      // without a Redis session.
      const bounds = resolveCompanionSettings(companion, ai?.heartbeatMs)
      issues.push({
        code: 'ai_companion_bounds',
        severity: 'info',
        message:
          'multitenancy/ai: the companion handoff accepts a pairing token for ' +
          `${bounds.tokenTtlMs} ms and a payload of up to ${bounds.payloadMaxBytes} bytes, ` +
          `at up to ${bounds.handoffPerTenantPerMinute} handoffs per minute for the whole ` +
          `tenant and ${bounds.handoffPerMinute} per presented session, and one principal may ` +
          `hold ${bounds.maxStreamsPerUser} concurrent streams and open ` +
          `${bounds.attachPerUserPerMinute} per minute. A token is single-use and burned before ` +
          'the payload is written.',
      })

      return issues
    },
  }
}
