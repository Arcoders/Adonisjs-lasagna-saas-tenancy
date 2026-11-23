import type { AiConfig } from '../config/define_config.js'
import { outputDlpEngaged, resolveDlpAction } from '../runtime/dlp_action.js'
import type { DestinationReading, ReplicationReading } from './readings.js'
import type { DeployPosture, OutputDlpPosture, ReportPosture } from './types.js'

/**
 * Read what output inspection is doing off `config.ai.outputDlp`.
 *
 * The detector list decides which arm, because an empty list is what the gate itself
 * reads as "no inspector at all", and `outputDlpEngaged` is where that decision
 * lives for both of them since D7-I1: `kind: 'off'` here and an uninspected stream
 * in `extraction/output_gate.ts` are now the same condition because they are the
 * same call, which is what the previous version of this sentence asserted in prose.
 * `onMatch` is then resolved by the gate's own resolver, which is why that function
 * lives in `runtime/`: an action attested from a second copy of the default would be
 * true by coincidence.
 *
 * A host who writes `onMatch` and no detector gets `'off'`, and that is the honest
 * answer rather than a lost field: nothing inspects, so nothing acts.
 */
function outputDlpPosture(ai: AiConfig | undefined): OutputDlpPosture {
  const detectors = ai?.outputDlp?.detectors ?? []
  if (!outputDlpEngaged(ai?.outputDlp)) return { kind: 'off' }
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
  const outputDlp = outputDlpPosture(ai)
  return {
    auditChain: ai?.audit?.enabled !== false,
    outputDlp,
    inputClassifier: typeof ai?.injection?.classifier === 'function',
    residencyPinned: typeof ai?.residency === 'function',
    embeddingsConfigured: ai?.embedding !== undefined,
    // THE CONJUNCTION, AND IT USED TO BE THE FLAG ALONE. `inspectBody === true` is the
    // host ASKING for the extraction body to be inspected; whether anything inspects it
    // is the sibling field above, and a deployment that set the flag with no detector
    // configured was attested as inspecting while the gate composed nothing. That is
    // `01-diagnosis.md` family C: an inert control reported to a regulator as a live one.
    //
    // Derived from the posture's own `outputDlp` rather than from a second read of the
    // detector list, so the two sentences this report prints about output inspection
    // cannot disagree with each other. Absent still reads as the documented default
    // (exempt), which is the same answer an explicit `false` gives: a profile is asking
    // what this deployment WOULD do, and the honest answer is the posture it would run
    // under.
    extractionBodyInspected: ai?.extract?.inspectBody === true && outputDlp.kind === 'on',
  }
}

/**
 * The posture a compliance report is built from: the request-path facts plus the ones
 * that need a container lookup, which the report path can afford and the gate cannot.
 *
 * BOTH LOOKED-UP FACTS ARE REQUIRED, which is the half of D7-I1 that sits in this
 * signature. `replicationStanding` was optional and defaulted to `null`, so a caller
 * that did not look produced the same value as a caller that looked and found no sink,
 * and `offsiteReplication` was a `boolean` three controls filled in with `false`
 * because they did not want to resolve a registry. A reading says which of those
 * happened and only a producer can say the deployment HAS or HAS NOT got a
 * destination; see `readings.ts` for why the `unlooked` member stays free.
 */
export function reportPosture(
  ai: AiConfig | undefined,
  looked: {
    readonly offsiteReplication: DestinationReading
    readonly replication: ReplicationReading
  }
): ReportPosture {
  return {
    ...deployPosture(ai),
    offsiteReplication: looked.offsiteReplication,
    replication: looked.replication,
  }
}
