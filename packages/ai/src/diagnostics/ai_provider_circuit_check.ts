import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { AiConfig } from '../config/define_config.js'
import type { ProviderCircuitSample } from '../egress/provider_circuit.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

export interface AiProviderCircuitCheckDeps {
  /** The live `ai` config, read at run time so the check reports the current posture. */
  getAiConfig: () => AiConfig | undefined
  /** The circuit's credential-free view. Injected, so this unit-tests without an app. */
  snapshot: () => readonly ProviderCircuitSample[]
}

/**
 * The `ai_provider_circuit` doctor check: what the satellite's own breaker over provider
 * egress currently believes, and whether it is switched on at all.
 *
 * Worth its own check because the posture is invisible everywhere else. The breaker is a
 * process-local thing that only speaks when it refuses, so an operator who turned it off
 * (or whose re-route flag is quietly widening where prompts go) has nothing to look at
 * until an incident. This turns both into a line in `tenant:doctor`.
 *
 * Nothing here is an `error`. An open circuit is the mechanism working, not a platform
 * fault, and reporting it as an error would fail `/admin/health/report` with a 503 every
 * time a vendor had a bad ten minutes, which is precisely the availability damage the
 * breaker exists to avoid. It reports `warn` for an open circuit and `info` for the rest.
 *
 * The samples carry the opaque `ctok_` circuit tag, never a key fingerprint, so a doctor
 * report that gets pasted into a ticket is not a list of the credentials this box holds.
 */
export function aiProviderCircuitCheck(deps: AiProviderCircuitCheckDeps): AiDoctorCheck {
  return {
    name: 'ai_provider_circuit',
    description:
      "Reports the satellite's own provider-health breaker: whether it is enabled, whether " +
      'opt-in re-routing is on, and which credential circuits are currently open or probing.',

    async run(): Promise<DiagnosisIssue[]> {
      const ai = deps.getAiConfig()
      if (!ai) return []

      const issues: DiagnosisIssue[] = []

      if (ai.providerCircuit?.enabled === false) {
        issues.push({
          code: 'ai_provider_circuit_disabled',
          severity: 'warn',
          message:
            'config.ai.providerCircuit.enabled is false, so a failing or stalled provider is ' +
            'dialed on every request and each attempt still costs a reservation and a ' +
            'rate-limit hit. The volume threshold already makes a false trip on low traffic ' +
            'structurally impossible, so leaving it on is the cheaper posture.',
        })
      }

      if (ai.providerCircuit?.reroute === true) {
        const perTenant = ai.providerCircuit.rerouteResolver !== undefined
        issues.push({
          code: 'ai_provider_circuit_reroute_enabled',
          severity: 'info',
          message:
            'config.ai.providerCircuit.reroute is on: an open circuit may send a request to a ' +
            'second allow-listed provider. The candidate re-enters the whole gate chain, so a ' +
            'residency posture is never widened by a re-route. Without config.ai.models that ' +
            'refusal is a loud 403 on the request; with a model catalog the posture filters the ' +
            'candidates instead, so a posture that leaves nowhere to go shows up as an ordinary ' +
            '503 outage rather than a 403. Widen config.ai.residency if that is not what you ' +
            'want. ' +
            (perTenant
              ? 'config.ai.providerCircuit.rerouteResolver is wired, so each tenant is asked ' +
                'first and one that answers no (or does not answer) is never moved.'
              : 'No rerouteResolver is wired, so EVERY tenant may be moved to a second ' +
                'provider. If some of them are contractually pinned to one vendor, wire ' +
                'config.ai.providerCircuit.rerouteResolver and answer false for those.'),
        })
      } else if (ai.providerCircuit?.rerouteResolver !== undefined) {
        // A resolver with the deployment switch off is inert, and inert in the safe
        // direction: nothing is ever re-routed. Reported anyway, because the operator
        // who wrote it believes re-routing is governed per tenant, and what is
        // actually happening is that it never happens. Both of those are defensible
        // postures and only one of them is the one they think they have.
        issues.push({
          code: 'ai_provider_circuit_reroute_resolver_inert',
          severity: 'info',
          message:
            'config.ai.providerCircuit.rerouteResolver is wired but reroute is off, so it is ' +
            'never called and no request is ever re-routed. That is the safe direction, not a ' +
            'fault: set reroute to true if you meant the resolver to be the thing deciding.',
        })
      }

      let samples: readonly ProviderCircuitSample[]
      try {
        samples = deps.snapshot()
      } catch (error) {
        return [
          ...issues,
          {
            code: 'ai_provider_circuit_unreadable',
            severity: 'warn',
            message: `could not read the provider-circuit state: ${(error as Error).message}`,
          },
        ]
      }

      for (const sample of samples) {
        if (sample.state === 'closed') continue
        issues.push({
          code:
            sample.state === 'open' ? 'ai_provider_circuit_open' : 'ai_provider_circuit_half_open',
          severity: 'warn',
          message:
            sample.state === 'open'
              ? `the circuit for provider "${sample.provider}" (${sample.circuitId}) is OPEN; ` +
                `requests on that credential are refused 503 for about ` +
                `${Math.ceil((sample.retryAfterMs ?? 0) / 1000)}s more`
              : `the circuit for provider "${sample.provider}" (${sample.circuitId}) is ` +
                'HALF-OPEN and admitting one probe; the next observed outcome closes it or ' +
                'opens it again',
          meta: {
            provider: sample.provider,
            circuitId: sample.circuitId,
            observations: sample.observations,
            failures: sample.failures,
            slow: sample.slow,
          },
        })
      }

      return issues
    },
  }
}
