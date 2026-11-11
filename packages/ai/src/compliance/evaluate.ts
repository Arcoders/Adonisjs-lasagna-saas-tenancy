import { capabilityById, type EnforceCapabilityId } from './capabilities.js'
import type {
  ComplianceDecision,
  ComplianceRefusal,
  EgressEvaluationInput,
  Obligation,
} from './types.js'

/**
 * The policy evaluator: pure, total, deterministic, explainable.
 *
 * No inference, no model, no heuristics, no I/O and no clock of its own. A pure
 * function over typed data is what makes this property-testable, and it is what lets
 * an auditor reproduce any decision this engine ever made from the row that recorded
 * it. Everything time-dependent enters through the `now` argument.
 *
 * Composition is deny-biased intersection: allowed only when every in-force mandatory
 * obligation's every enforceable requirement holds.
 *
 * Totality is a requirement rather than a nicety. Obligation parameters are validated
 * at boot, but this function is also reached by a fuzz test and, more importantly, by
 * whatever a future refactor hands it. A throw here would surface as a 500 on a path
 * whose entire job is to refuse cleanly, so every arm reads its parameters
 * defensively and a requirement it cannot make sense of REFUSES rather than passes.
 */

/** A refusal reason, or null when the requirement holds. */
type Decider = (
  params: Readonly<Record<string, unknown>>,
  input: EgressEvaluationInput
) => string | null

/** Read a string list parameter, or undefined when it is absent or malformed. */
function stringList(params: Readonly<Record<string, unknown>>, key: string): string[] | undefined {
  const raw = params[key]
  if (!Array.isArray(raw)) return undefined
  if (!raw.every((v) => typeof v === 'string')) return undefined
  return raw as string[]
}

/**
 * The dispatch table. A `Record` keyed by the enforce-capability union rather than a
 * switch, so adding an `enforce` capability to the manifest without deciding it is a
 * compile error rather than a silently unenforced control.
 */
const DECIDERS: Record<EnforceCapabilityId, Decider> = {
  'egress.provider.allowlist': (params, input) => {
    const providers = stringList(params, 'providers')
    if (!providers) return 'malformed_providers'
    return providers.includes(input.facts.provider) ? null : 'provider_not_permitted'
  },
  'egress.provider.local_only': (_params, input) =>
    input.facts.endpointIsLoopback ? null : 'remote_endpoint',
  'egress.model.pinned': (params, input) => {
    const models = stringList(params, 'models')
    if (!models) return 'malformed_models'
    // An embedding egress carries no model, and a rule about which model may be used
    // cannot be satisfied by a request that names none. Refusing is the honest read:
    // the alternative is a profile that silently stops applying to half the traffic.
    if (input.facts.model === null) return 'model_unknown'
    return models.includes(input.facts.model) ? null : 'model_not_permitted'
  },
  'audit.chain': (_params, input) => (input.posture.auditChain ? null : 'audit_chain_off'),
  'output.dlp': (params, input) => {
    const enabled = input.posture.outputDlpDetectors
    if (enabled.length === 0) return 'output_dlp_off'
    const required = params.detectors === undefined ? [] : stringList(params, 'detectors')
    if (!required) return 'malformed_detectors'
    return required.every((d) => enabled.includes(d)) ? null : 'output_dlp_detector_missing'
  },
  // The one capability whose two directions are both legitimate, so its parameter
  // says which. A profile requiring 'inspected' refuses every egress on a deployment
  // that exempts extraction bodies, exactly as requiring `audit.chain` refuses every
  // egress on a deployment with the chain off: the posture is a property of the
  // deployment, so it is non-compliant while it is up, not while it is extracting.
  'extraction.body.dlp': (params, input) => {
    const mode = typeof params.mode === 'string' ? params.mode : undefined
    if (mode !== 'exempt' && mode !== 'inspected') return 'malformed_mode'
    const inspected = input.posture.extractionBodyInspected
    if (mode === 'inspected') return inspected ? null : 'extraction_body_not_inspected'
    return inspected ? 'extraction_body_inspected' : null
  },
  'input.classifier': (_params, input) =>
    input.posture.inputClassifier ? null : 'input_classifier_off',
}

/** Is an obligation in force at `now`? The window is half-open: `[from, until)`. */
export function isInForce(obligation: Obligation, now: Date): boolean {
  const at = now.getTime()
  if (!Number.isFinite(at)) return false
  if (obligation.effectiveFrom !== undefined) {
    const from = Date.parse(obligation.effectiveFrom)
    // An unparseable date is treated as not-yet-in-force rather than always-in-force.
    // Boot rejects those, so reaching this means something upstream was bypassed, and
    // the safe reading of a date nobody can parse is that the rule has not started.
    if (!Number.isFinite(from) || at < from) return false
  }
  if (obligation.effectiveUntil !== undefined) {
    const until = Date.parse(obligation.effectiveUntil)
    if (!Number.isFinite(until) || at >= until) return false
  }
  return true
}

/**
 * Judge one egress against a set of obligations.
 *
 * The result is stable under reordering of `obligations`: refusals are sorted, and so
 * is the evaluated list. That is not cosmetic either. It is what makes two audits of
 * the same request agree, and what makes the property test able to assert it.
 */
export function evaluateEgress(
  input: EgressEvaluationInput,
  obligations: readonly Obligation[],
  now: Date
): ComplianceDecision {
  const refusedBy: ComplianceRefusal[] = []
  const evaluated: string[] = []

  for (const obligation of obligations) {
    if (!isInForce(obligation, now)) continue
    evaluated.push(obligation.id)
    // An advisory obligation is evaluated and reported, never enforced. It is how a
    // rule with a future date gets rehearsed against real traffic before it bites.
    if (obligation.severity === 'advisory') continue
    for (const requirement of obligation.requires) {
      const descriptor = capabilityById(requirement.capability)
      // An unknown capability cannot be satisfied, and boot refuses profiles that
      // contain one. Refusing here too means a bypassed boot check degrades to a
      // denial rather than to an unenforced rule.
      if (!descriptor) {
        refusedBy.push({
          obligationId: obligation.id,
          capability: requirement.capability,
          reason: 'unknown_capability',
        })
        continue
      }
      if (descriptor.kind !== 'enforce') continue
      const decide = DECIDERS[descriptor.id as EnforceCapabilityId]
      const reason = decide(requirement.params ?? {}, input)
      if (reason !== null) {
        refusedBy.push({
          obligationId: obligation.id,
          capability: descriptor.id,
          reason,
        })
      }
    }
  }

  refusedBy.sort(
    (a, b) =>
      a.obligationId.localeCompare(b.obligationId) || a.capability.localeCompare(b.capability)
  )
  evaluated.sort()

  return { allowed: refusedBy.length === 0, refusedBy, evaluated: dedupe(evaluated) }
}

/** Sorted input, so a duplicate id can only sit next to its twin. */
function dedupe(sorted: readonly string[]): string[] {
  const out: string[] = []
  for (const value of sorted) {
    if (out[out.length - 1] !== value) out.push(value)
  }
  return out
}

/** The enforce ids this module decides. Read by `check-ai-invariant-12`, and by its spec. */
export const DECIDED_CAPABILITIES: readonly EnforceCapabilityId[] = Object.keys(
  DECIDERS
) as EnforceCapabilityId[]
