import { resolveCapabilityId } from './capabilities.js'
import { CAPABILITY_DECIDERS } from './deciders.js'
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
  const wouldRefuseBy: ComplianceRefusal[] = []
  const evaluated: string[] = []

  for (const obligation of obligations) {
    if (!isInForce(obligation, now)) continue
    evaluated.push(obligation.id)
    // An advisory obligation is evaluated and reported, never enforced. It is how a
    // rule with a future date gets rehearsed against real traffic before it bites.
    //
    // THE DECIDERS RUN FOR IT NOW, and the `continue` that used to sit here is why they
    // did not. "Rehearsed" meant the id landed in `evaluated` and nothing was judged, so
    // the one thing an operator wanted from an advisory rule, what it WOULD refuse, was
    // the one thing the engine never computed. Its verdicts go to `wouldRefuseBy`, which
    // nothing on the enforcement path reads: `allowed` is computed from `refusedBy`
    // alone, so an advisory obligation still cannot refuse anything by any route, and
    // the enforcement outcome is byte-identical to what it was.
    const sink = obligation.severity === 'advisory' ? wouldRefuseBy : refusedBy
    for (const requirement of obligation.requires) {
      // Resolve the deprecation alias BEFORE dispatch, which makes this the fourth and
      // last consumer of `resolveCapabilityId`. A profile citing a superseded id used to
      // be looked up directly, so it found the deprecated descriptor and was decided
      // under the old id, or found nothing where the alias chain was the only route.
      // Resolving first means a deployed profile keeps being enforced through the alias,
      // which is the promise `deprecated.supersededBy` makes.
      const resolved = resolveCapabilityId(requirement.capability)
      // An unknown capability cannot be satisfied, and boot refuses profiles that
      // contain one. Refusing here too means a bypassed boot check degrades to a
      // denial rather than to an unenforced rule.
      if (!resolved) {
        sink.push({
          obligationId: obligation.id,
          capability: requirement.capability,
          reason: 'unknown_capability',
        })
        continue
      }
      const descriptor = resolved.descriptor
      if (descriptor.kind !== 'enforce') continue
      // No cast and no fallback. Narrowing on `kind` narrows the descriptor to the arm
      // whose `id` is an `EnforceCapabilityId`, and the table is keyed by a union that
      // contains it, so the lookup is total by the type rather than by an assertion
      // somebody has to be trusted about.
      const decide = CAPABILITY_DECIDERS[descriptor.id]
      const verdict = decide(requirement.params ?? {}, input.posture, input.facts, null)
      if (verdict.kind === 'refused') {
        sink.push({
          obligationId: obligation.id,
          capability: descriptor.id,
          reason: verdict.reason,
        })
      }
    }
  }

  // Both lists are sorted by the same comparator, for the same reason: the result has to
  // be stable under reordering of `obligations` so two audits of one request agree, and
  // the rehearsal emits one event per entry, so an unstable order would also reorder what
  // an operator sees between two identical requests.
  const byObligationThenCapability = (a: ComplianceRefusal, b: ComplianceRefusal) =>
    a.obligationId.localeCompare(b.obligationId) || a.capability.localeCompare(b.capability)
  refusedBy.sort(byObligationThenCapability)
  wouldRefuseBy.sort(byObligationThenCapability)
  evaluated.sort()

  // `allowed` reads `refusedBy` and nothing else. That is the whole safety argument for
  // running the advisory deciders at all.
  return {
    allowed: refusedBy.length === 0,
    refusedBy,
    wouldRefuseBy,
    evaluated: dedupe(evaluated),
  }
}

/** Sorted input, so a duplicate id can only sit next to its twin. */
function dedupe(sorted: readonly string[]): string[] {
  const out: string[] = []
  for (const value of sorted) {
    if (out[out.length - 1] !== value) out.push(value)
  }
  return out
}

/**
 * The enforce ids this module decides: none, now.
 *
 * `DECIDED_CAPABILITIES` moved to `deciders.ts` with the table it is derived from. It is
 * named here only so that a reader following an old import lands on the reason rather
 * than on an absence.
 */
