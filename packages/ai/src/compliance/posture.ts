import type { ReplicationStanding } from '../audit/audit_replication.js'
import type { AiConfig } from '../config/define_config.js'
import { resolveDlpAction } from '../runtime/dlp_action.js'
import type { DeployPosture, OutputDlpPosture, ReportPosture } from './types.js'

/**
 * Read what output inspection is doing off `config.ai.outputDlp`.
 *
 * The detector list decides which arm, because an empty list is what the gate itself
 * reads as "no inspector at all" (`extraction/output_gate.ts` composes nothing when
 * `detectors.length === 0`), so `kind: 'off'` here and an uninspected stream there are
 * the same condition rather than two readings of it. `onMatch` is then resolved by the
 * gate's own resolver, which is why that function lives in `runtime/`: an action
 * attested from a second copy of the default would be true by coincidence.
 *
 * A host who writes `onMatch` and no detector gets `'off'`, and that is the honest
 * answer rather than a lost field: nothing inspects, so nothing acts.
 */
function outputDlpPosture(ai: AiConfig | undefined): OutputDlpPosture {
  const detectors = ai?.outputDlp?.detectors ?? []
  if (detectors.length === 0) return { kind: 'off' }
  return { kind: 'on', detectors, action: resolveDlpAction(ai?.outputDlp?.onMatch) }
}

/**
 * Read the deploy posture off `config.ai`.
 *
 * Every field here is decided from configuration alone, synchronously, with no I/O.
 * That is what lets the enforced posture capabilities run on the request path at all:
 * a posture requirement that needed a database round trip would be a latency tax on
 * every chat, and one that needed the container would not be reachable from the gate.
 *
 * Evaluating posture per request rather than once at boot is not redundancy. An
 * obligation whose `effectiveFrom` falls after the process started would never be
 * checked by a boot-time assertion, and a process that has been up for six weeks is
 * exactly where that happens.
 */
export function deployPosture(ai: AiConfig | undefined): DeployPosture {
  return {
    auditChain: ai?.audit?.enabled !== false,
    outputDlp: outputDlpPosture(ai),
    inputClassifier: typeof ai?.injection?.classifier === 'function',
    residencyPinned: typeof ai?.residency === 'function',
    embeddingsConfigured: ai?.embedding !== undefined,
    // Absent reads as the documented default (exempt), which is the same answer an
    // explicit `false` gives. Deliberately not "extraction is not configured, so the
    // question does not arise": a profile is asking what this deployment WOULD do,
    // and the honest answer is the posture it would run under.
    extractionBodyInspected: ai?.extract?.inspectBody === true,
  }
}

/**
 * The posture a compliance report is built from: the request-path facts plus the ones
 * that need a container lookup, which the report path can afford and the gate cannot.
 */
export function reportPosture(
  ai: AiConfig | undefined,
  extras: {
    readonly offsiteReplication: boolean
    /** Where the off-site copy stands, or null when no replication sink is wired. Defaults to null. */
    readonly replicationStanding?: ReplicationStanding | null
  }
): ReportPosture {
  return {
    ...deployPosture(ai),
    offsiteReplication: extras.offsiteReplication,
    // Defaulted rather than required, so the three attestation controls that do not
    // depend on it stay one-liners. `null` is the correct default for a caller that
    // did not look: it reads as "not measured", never as "measured, and up to date".
    replicationStanding: extras.replicationStanding ?? null,
  }
}
