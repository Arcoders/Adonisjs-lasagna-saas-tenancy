import { capabilityById, type CapabilityId, type DecidedCapabilityId } from './capabilities.js'
import { CAPABILITY_DECIDERS } from './deciders.js'
import type { ReportPosture } from './types.js'

/**
 * The attestation half of the split: what this pipeline can EVIDENCE about its own
 * posture, with no citation attached.
 *
 * These are the facts a generated compliance control reports. Keeping them free of
 * any regulation name is the entire point of the wave: the same attestation feeds a
 * privacy statute, a security framework and next year's amendment, because the
 * citation arrives from host data and joins to the attestation at boot.
 *
 * Three outcomes, and the middle one is the one that matters. `satisfied` means this
 * library decided it and can show the config that proves it. `action-needed` means
 * this library decided it and it is not met. `info` means this library cannot decide
 * it at all, and the descriptor's `hostResponsibility` then names whose job it is.
 * An obligation that lands on `info` is not a failure of the report; it is the report
 * refusing to claim credit for something it did not do.
 *
 * THIS MODULE NO LONGER DECIDES ANYTHING. It used to carry a `decide` switch with ten
 * arms, three of which (`audit.chain`, `output.dlp`, `input.classifier`) duplicated the
 * evaluator's enforcement logic for the same id. Every verdict now comes from
 * {@link CAPABILITY_DECIDERS}, which both this path and the gate call, so the report and
 * the refusal cannot disagree about one requirement. What is left here is the mapping
 * from a verdict to the three words a report speaks, which is a rendering decision and
 * belongs on this side.
 *
 * The two deleted exports are worth naming for anybody looking for them. `PROBE` was a
 * posture whose values were irrelevant, used to discover which ids the switch had an arm
 * for by calling it; `ATTESTED_CAPABILITIES` was the list that discovery produced, read
 * by nothing but a guard and its spec. Both existed because the set of decided ids was
 * implicit in a switch statement. It is now a `Record` keyed by a closed union, so the
 * set is `Object.keys` of the table and the discovery trick has nothing left to discover.
 */

export interface CapabilityAttestation {
  readonly status: 'satisfied' | 'action-needed' | 'info'
  readonly evidence: string
  readonly hostResponsibility: string
}

/** The fallback responsibility line for a capability whose descriptor names none. */
const OPERATOR_OWNS =
  'Keep the profile that cites this capability current; this library enforces the mechanism, never lawfulness.'

/**
 * Whether the shared table has a judge for this id.
 *
 * A runtime membership test that narrows, so the lookup below needs no cast. It reads
 * the table rather than a second list of ids, which is the one way this cannot drift
 * from what is actually callable.
 */
function isDecided(id: CapabilityId): id is DecidedCapabilityId {
  return Object.hasOwn(CAPABILITY_DECIDERS, id)
}

/**
 * Attest one capability against the deploy posture.
 *
 * The id is a {@link CapabilityId} and no longer a bare `string`. That narrowing is the
 * point of the signature change: the caller used to pass
 * `resolved?.id ?? requirement.capability`, so an id this library does not publish
 * arrived here and was answered with an `info` line that reads like a considered
 * verdict. An unpublished id is now the caller's problem to report, and
 * `generated_controls.ts` renders it as `action-needed` naming the unknown capability.
 *
 * `params` is new and is what makes a params-directed capability decidable from a
 * report at all. The report physically could not see `requirement.params` before, so a
 * control requiring `detectors: ['jwt']` was reported satisfied by a deployment running
 * only `pan-luhn`: the arm checked that SOME detector was on. No additive change could
 * have fixed that, which is why the signature moves.
 *
 * Still total over its input: an id with no decider is the host's to evidence, and says
 * so with the descriptor's own sentence.
 */
export function attestCapability(
  id: CapabilityId,
  params: Readonly<Record<string, unknown>>,
  posture: ReportPosture
): CapabilityAttestation {
  const descriptor = capabilityById(id)
  if (!descriptor) {
    // Unreachable through the type, and kept because the type is erased at runtime and
    // this module is reached by a fuzz test. An honest `info` beats a throw on a path
    // whose job is to report.
    return {
      status: 'info',
      evidence: `Capability ${id} is not published by this library's manifest, so nothing is attested for it.`,
      hostResponsibility: OPERATOR_OWNS,
    }
  }
  const responsibility = descriptor.hostResponsibility ?? OPERATOR_OWNS
  // A capability this library does not decide. Its evidence lives outside the pipeline,
  // so the report carries the descriptor's own description and names whose job it is,
  // which is what `decidedBy: 'host'` means on the descriptor.
  //
  // Narrowed by a predicate rather than by a cast. The cast reads identically and is
  // strictly worse: it would stand in front of a check the compiler is willing to make,
  // and it would keep compiling on the day an id leaves the table.
  if (!isDecided(descriptor.id)) {
    return { status: 'info', evidence: descriptor.describe, hostResponsibility: responsibility }
  }
  // `facts` is null because a report is not an egress, and the report-only half IS
  // available here, which is the asymmetry the decider signature exists to carry.
  const verdict = CAPABILITY_DECIDERS[descriptor.id](params, posture, null, posture)
  switch (verdict.kind) {
    case 'holds':
      return { status: 'satisfied', evidence: verdict.evidence, hostResponsibility: responsibility }
    case 'refused':
      return {
        status: 'action-needed',
        evidence: verdict.evidence,
        hostResponsibility: responsibility,
      }
    case 'undecidable':
      // Fail-honest: this library reached no verdict, so the report says what it could
      // not see and names the owner. Rendering this as `action-needed` would report a
      // finding nobody established, and as `satisfied` would claim credit for it.
      return { status: 'info', evidence: verdict.evidence, hostResponsibility: responsibility }
  }
}
