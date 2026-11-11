import type { CapabilityRequirement } from '../plugin/capability_requirement.js'

/**
 * MTR-05: what an absent meter means, declared where the contract is and not where the engine is.
 *
 * ## The posture is fail-closed and the cost is one-directional
 *
 * A consumer that cannot resolve this capability refuses the work. `14-metering.md` states the
 * price in those words and asks that it be stated so it can be disagreed with: **a host that
 * installs `ai` without `quotas` gets refusals rather than free inference.** The opposite posture
 * turns a missing npm package into unbounded provider spend, and between a misconfigured host that
 * gets 503s and a misconfigured host that gets a bill, the operator would rather have the first.
 * That is a judgement about which failure is recoverable, not a measurement.
 *
 * ## Why the declaration is sol's rather than each consumer's
 *
 * `02-boundary.md`'s BND-03 asks that a satellite's absence have ONE declared posture, and the
 * failure it is named after is each satellite deciding for itself: `ai` refusing, `billing`
 * carrying on, and `conto` reconciling against a counter that was never read. The requirement is a
 * constant here, so the three of them resolve the same capability through the same posture and a
 * disagreement is not expressible.
 *
 * It also has to be here for a reason that is structural rather than tidy, and the requirement's
 * own docblock carries it: a posture stored on the PROVIDER's provision cannot be read when the
 * provider is the thing that is missing.
 *
 * ## What no type here can force
 *
 * A consumer that resolves the engine some other way, by importing the satellite's package and
 * asking the container for its class, never touches this constant. That is exactly what the AI
 * satellite did until MTR-05, and it is not a hole a declaration can close: nothing stops a
 * package importing another package. What closes it for the consumers in this repository is that
 * their seam is now `MeteringRail` and their resolution is this requirement, and what holds it for
 * the next one is review.
 */
export const METERING_CAPABILITY = {
  name: 'metering',
  whenAbsent: 'fail-closed',
  // `as const satisfies` and not an annotation, because the two do different things here and only
  // one of them works. An annotation widens `whenAbsent` to `FailurePolicy`, which lands every
  // caller on `requireCapability`'s open-posture overload and hands it an `undefined` that the
  // declared posture has already ruled out. `satisfies` checks the shape against the contract while
  // the literals survive, so the refusal is in the RETURN TYPE at every call site.
} as const satisfies CapabilityRequirement<'metering'>
