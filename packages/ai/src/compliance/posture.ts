import type { AiConfig } from '../config/define_config.js'
import type { DeployPosture, ReportPosture } from './types.js'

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
    outputDlpDetectors: ai?.outputDlp?.detectors ?? [],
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
    /** Unconfirmed rows, or null when no replication sink is wired. Defaults to null. */
    readonly replicationLag?: number | null
  }
): ReportPosture {
  return {
    ...deployPosture(ai),
    offsiteReplication: extras.offsiteReplication,
    // Defaulted rather than required, so the three attestation controls that do not
    // depend on it stay one-liners. `null` is the correct default for a caller that
    // did not look: it reads as "not measured", never as "measured, and up to date".
    replicationLag: extras.replicationLag ?? null,
  }
}
