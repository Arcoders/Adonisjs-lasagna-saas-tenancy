import { AI_CAPABILITY_MANIFEST, capabilityById, type CapabilityId } from './capabilities.js'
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
 */

export interface CapabilityAttestation {
  readonly status: 'satisfied' | 'action-needed' | 'info'
  readonly evidence: string
  readonly hostResponsibility: string
}

/** The fallback responsibility line for a capability whose descriptor names none. */
const OPERATOR_OWNS =
  'Keep the profile that cites this capability current; this library enforces the mechanism, never lawfulness.'

/** Decide one capability against the deploy posture. Total: an unknown id yields an honest `info`. */
export function attestCapability(id: string, posture: ReportPosture): CapabilityAttestation {
  const descriptor = capabilityById(id)
  if (!descriptor) {
    return {
      status: 'info',
      evidence: `Capability ${id} is not published by this library's manifest, so nothing is attested for it.`,
      hostResponsibility: OPERATOR_OWNS,
    }
  }
  const responsibility = descriptor.hostResponsibility ?? OPERATOR_OWNS
  const decided = decide(descriptor.id, posture)
  if (!decided) {
    return { status: 'info', evidence: descriptor.describe, hostResponsibility: responsibility }
  }
  return { ...decided, hostResponsibility: responsibility }
}

/**
 * The posture facts this library can actually read, and nothing else. A capability
 * absent from this table is one whose evidence lives outside the pipeline, and it
 * lands on `info` above rather than being guessed at here.
 */
function decide(
  id: CapabilityId,
  posture: ReportPosture
): Omit<CapabilityAttestation, 'hostResponsibility'> | undefined {
  switch (id) {
    case 'audit.chain':
      return posture.auditChain
        ? {
            status: 'satisfied',
            evidence:
              'Every AI operation is appended to a hash-linked chain in the backoffice schema, ' +
              'fail-closed: a chain write that cannot commit refuses the request rather than losing the record.',
          }
        : {
            status: 'action-needed',
            evidence: 'config.ai.audit.enabled is false, so no AI operation is recorded.',
          }
    case 'audit.replication.offsite':
      // Three states, not two, and the middle one is the point of Wave 14. A registered
      // destination means rows were handed to something best-effort with no receipt; a
      // lag of 0 means every committed row is confirmed elsewhere under a stored
      // receipt. Reporting both as a flat "satisfied" would let the weaker posture
      // borrow the stronger one's sentence, which is exactly what an attestation must
      // never do.
      if (posture.replicationLag === 0) {
        return {
          status: 'satisfied',
          evidence:
            'Every committed audit row is confirmed off-site by tenant:ai:audit:replicate, in ' +
            'chain order and byte-identical to the export, under a receipt stored with the ' +
            'high-water mark. The off-site copy re-verifies under the same chain walk.',
        }
      }
      if (typeof posture.replicationLag === 'number') {
        return {
          status: 'action-needed',
          evidence:
            `A replication sink is configured but ${posture.replicationLag} row(s) are not ` +
            'confirmed off-site, so those rows exist only in this database. The replication run ' +
            'is either failing or not scheduled often enough.',
        }
      }
      return posture.offsiteReplication
        ? {
            status: 'satisfied',
            evidence:
              'At least one audit destination is registered, so each committed row is fanned out ' +
              'to an operator-owned sink after the canonical commit. Best-effort and unreceipted: ' +
              'it does not record how far it got, so it cannot state which rows are off-box. ' +
              'config.ai.audit.replication.sink plus tenant:ai:audit:replicate can.',
          }
        : {
            status: 'action-needed',
            evidence:
              'No audit destination is registered and no replication sink is configured, so the ' +
              'chain exists only in this database.',
          }
    case 'output.dlp':
      return posture.outputDlpDetectors.length > 0
        ? {
            status: 'satisfied',
            evidence: `Output inspection runs across the fragment seam with detectors: ${posture.outputDlpDetectors.join(', ')}.`,
          }
        : {
            status: 'action-needed',
            evidence:
              'config.ai.outputDlp names no detector, so output is bounded in size but not inspected.',
          }
    case 'input.classifier':
      return posture.inputClassifier
        ? {
            status: 'satisfied',
            evidence:
              'A host classifier inspects request input before any spend. It is defence in depth: ' +
              'the structural role separation and the tenant-pure context remain the isolation control.',
          }
        : {
            status: 'action-needed',
            evidence:
              'No input classifier is wired, so only the structural boundary constrains request input.',
          }
    case 'training.optout':
      return posture.residencyPinned
        ? {
            status: 'satisfied',
            evidence:
              'A per-tenant residency posture is wired and enforced before any spend, pinning which ' +
              'providers and embedding backends a tenant may reach.',
          }
        : {
            status: 'action-needed',
            evidence:
              'config.ai.residency is not set, so egress is constrained only by the deploy-wide provider allow-list.',
          }
    case 'telemetry.content_free':
      return {
        status: 'satisfied',
        evidence:
          'Span names, span attribute keys and metric names are drawn from closed vocabularies declared in ' +
          'this package, and a structural guard rejects any addition outside them, so no prompt, completion, ' +
          'retrieved document or tool argument can reach telemetry.',
      }
    case 'erasure.tenant':
      return {
        status: 'satisfied',
        evidence:
          'tenant:ai:purge --tenant erases conversation memory, companion device sessions, the response ' +
          'cache and embeddings for a tenant, and an auto-purge clears the Redis-resident data (memory, ' +
          'companion sessions and the cache epoch) when a tenant is destroyed or anonymized.',
      }
    case 'erasure.principal':
      return {
        status: 'satisfied',
        evidence:
          "tenant:ai:purge --principal erases one end user's memory sessions, their companion device " +
          'sessions and the embeddings they ingested.',
      }
    case 'erasure.source':
      return posture.embeddingsConfigured
        ? {
            status: 'satisfied',
            evidence:
              'tenant:ai:purge --source erases one ingested document from the corpus without touching the rest.',
          }
        : {
            status: 'info',
            evidence:
              'No embedding backend is configured, so there is no ingested corpus to erase from.',
          }
    case 'provenance.sources':
      return posture.embeddingsConfigured
        ? {
            status: 'satisfied',
            evidence:
              'A retrieval-grounded answer emits a bounded, content-free provenance frame naming the sources ' +
              'it drew on, ahead of the first model fragment.',
          }
        : {
            status: 'info',
            evidence: 'No embedding backend is configured, so no answer is retrieval-grounded.',
          }
    default:
      return undefined
  }
}

/**
 * A posture used only to discover which ids {@link decide} has an arm for. Its values
 * are irrelevant: every arm returns something for every posture, so what is being
 * detected is the presence of the arm, not the answer it gives.
 */
const PROBE: ReportPosture = {
  auditChain: true,
  outputDlpDetectors: [],
  inputClassifier: false,
  offsiteReplication: false,
  replicationLag: null,
  residencyPinned: false,
  embeddingsConfigured: false,
  extractionBodyInspected: false,
}

/** Every capability this module decides, for the invariant guard and its spec. */
export const ATTESTED_CAPABILITIES: readonly CapabilityId[] = AI_CAPABILITY_MANIFEST.filter(
  (d) => decide(d.id, PROBE) !== undefined
).map((d) => d.id)
