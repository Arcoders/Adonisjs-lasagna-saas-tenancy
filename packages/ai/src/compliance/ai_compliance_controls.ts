import type { ReplicationStanding } from '../audit/audit_replication.js'
import type { ComplianceControl } from '@adonisjs-lasagna/compliance'
import type { MultitenancyConfigWithAi } from '../config/define_config.js'
import { attestCapability } from './attest.js'
import { reportPosture } from './posture.js'
import type { CapabilityId } from './capabilities.js'
import type { DestinationReading, ReplicationReading, UnlookedReading } from './readings.js'

/**
 * The AI posture controls, surfaced by `tenant:compliance:report` the same way the
 * kernel controls are (satellites `register()` into the shared
 * `ComplianceReportService`). Registered in `AiProvider.boot()` only when `config.ai`
 * is present, so `detect()` can assume the AI block exists.
 *
 * ## Why these carry no framework tokens any more
 *
 * They used to hardcode their own citations, which fused two things whose rates of
 * change differ by orders of magnitude: what this pipeline can evidence (rarely
 * changes, genuinely code) and which regulation says so (changes with the world, pure
 * data). That fusion is why adding a country used to mean editing TypeScript and
 * cutting a release, and it is the thing this wave takes apart.
 *
 * So each of these is now a pure ATTESTATION: it reports posture and cites nothing.
 * The citations arrive from host-authored regulatory profiles and are joined to these
 * same attestations to GENERATE one control per obligation, which is what
 * `--framework=<x>` filters on. A deployment that configures no profile still sees
 * every one of these under the default report, exactly as before; it just no longer
 * gets a citation this library invented on its behalf.
 *
 * The evidence itself lives in `compliance/attest.ts` and is read from there rather
 * than restated here, so the generated matrix and this report can never disagree about
 * what the same posture means.
 */

/** Read the AI block off the compliance context's config (typed via the satellite augmentation). */
function ai(config: unknown): MultitenancyConfigWithAi['ai'] {
  return (config as MultitenancyConfigWithAi).ai
}

/**
 * What the three capability controls say about the two facts they do not cite.
 *
 * These sentences are printed, not discarded: the decider renders an `undecidable`
 * verdict as `info` carrying the reading's own `detail`, so this is the text an auditor
 * meets in the report. It is deficient on purpose and visibly so, which is what a report
 * that did not look is supposed to read like.
 */
const NOT_LOOKED_UP_HERE =
  'This control did not look up whether a host audit destination is registered, because it ' +
  'cites no obligation that depends on one'

const NOT_MEASURED_HERE =
  'It did not measure how far off-site replication stands either, for the same reason'

/**
 * Take a reading, and degrade to `unlooked` when the lookup itself fails.
 *
 * The catch is HERE rather than inside the mint, which is the division `readings.ts`
 * argues for: a minter that swallowed its own error would hand back an
 * assertion-shaped value for a read that never happened, and the free member exists so
 * the site that knows which lookup failed can say so in one line. The failure sentence
 * is printed by the report, so it names the subject rather than the exception.
 */
async function readOrUnlooked<T extends DestinationReading | ReplicationReading>(
  read: () => Promise<T>,
  failure: string
): Promise<T | UnlookedReading> {
  try {
    return await read()
  } catch {
    return { kind: 'unlooked', detail: failure }
  }
}

/**
 * Build a control that reports exactly one capability's attestation.
 *
 * The two off-site facts need a container lookup, and these three controls do not cite
 * the capability that reads them, so they say they did not look. That is one word
 * different from what they used to say and it is the whole of D7-I1's first clause:
 * `offsiteReplication: false` is a CLAIM about the deployment, written by a module that
 * never resolved the registry, and it made every attestation this package produced read
 * "no confirmed off-site copy" whatever the host had registered. `unlooked` is free to
 * write for exactly this case, and the generated controls, which DO cite
 * `audit.replication.offsite`, mint the real readings.
 */
function attestationControl(
  id: string,
  title: string,
  capability: CapabilityId,
  extra?: { readonly hostResponsibility?: string }
): ComplianceControl {
  return {
    id,
    title,
    frameworks: [],
    detect({ config }) {
      // No params: these three controls cite no obligation, so there is no requirement
      // to carry parameters. An empty record is the honest argument rather than a
      // default hidden in the callee.
      const attestation = attestCapability(
        capability,
        {},
        reportPosture(ai(config), {
          offsiteReplication: { kind: 'unlooked', detail: NOT_LOOKED_UP_HERE },
          replication: { kind: 'unlooked', detail: NOT_MEASURED_HERE },
        })
      )
      return {
        // An unmet posture is a FINDING only when something required it. These three
        // controls cite nothing, so an unconfigured optional feature reports as
        // information rather than as work outstanding. The generated controls, which
        // exist precisely because an obligation demanded the capability, keep the
        // `action-needed` the attestation gave them.
        status: attestation.status === 'action-needed' ? 'info' : attestation.status,
        evidence: attestation.evidence,
        hostResponsibility: extra?.hostResponsibility ?? attestation.hostResponsibility,
      }
    },
  }
}

/** Is per-tenant data residency / no-train configured? */
export const aiDataResidencyControl: ComplianceControl = attestationControl(
  'ai-data-residency',
  'AI data residency & no-train',
  'training.optout',
  {
    hostResponsibility:
      'Residency is enforced by provider identity, not endpoint geography, so place any BYOK baseUrl ' +
      'in-region yourself. Whether a vendor trains on your traffic stays a contract term.',
  }
)

/** Is a right-to-erasure path available for AI data? */
export const aiRightToErasureControl: ComplianceControl = attestationControl(
  'ai-right-to-erasure',
  'AI right-to-erasure (purge)',
  'erasure.principal',
  {
    hostResponsibility:
      'Wire your data-subject-request workflow to `tenant:ai:purge --principal <id>`, and keep ' +
      'resolvePrincipal STABLE: erasure keys to the principal id as it was at ingest (the actor hash is ' +
      'one-way, and the companion-session MAC is derived from the same value).',
  }
)

/**
 * Retention transparency: embeddings survive `tenant:gdpr:anonymize` by design, so
 * this control is INFO, never "satisfied erasure". It exists so an operator is not
 * misled into thinking anonymize cleared the corpus.
 *
 * Written out rather than derived from a capability, because the fact it reports is
 * the ABSENCE of an erasure the operator might assume happened, and no capability
 * attests to an absence.
 */
/**
 * Where the audit chain physically lives, and what can be stated about it.
 *
 * It carries NO framework token, exactly like the two above and for the same reason
 * Wave 11 exists: this library states what its pipeline can evidence, and which
 * regulation demands it is host data. A host profile citing `audit.replication.offsite`
 * generates the cited control from this same attestation, so the two can never
 * disagree about what one posture means.
 *
 * Unlike its siblings this one needs TWO lookups neither the request path nor a bare
 * process can do, which is why it resolves its own posture instead of using
 * `attestationControl`: whether any audit destination is registered (a container
 * resolution) and how far off-site replication stands (a query). Both are injected so the
 * control stays testable without an app, and a failure to take either degrades to "I did
 * not look" rather than to "nothing is off-site": a compliance report that quietly
 * reports no off-site copy because a lookup failed is worse than one that says it could
 * not tell.
 *
 * ONE OF THE TWO USED TO BE A LITERAL, which is D7-I1's own location. This control wrote
 * `offsiteReplication: false` into the posture it built, so the strongest arm the decider
 * had was unreachable on every deployment and every attestation read "no confirmed
 * off-site copy" whatever the host had registered. The sentence above was true of the
 * standing and false of the destination for as long as both sat on the same line.
 */
export function aiAuditReplicationControl(deps: {
  readonly readDestinations: () => Promise<DestinationReading>
  readonly readReplication: () => Promise<ReplicationReading>
}): ComplianceControl {
  return {
    id: 'ai-audit-offsite-replication',
    title: 'AI audit off-site replication',
    frameworks: [],
    async detect({ config }) {
      // Both readings are taken HERE and were half-taken before: the standing was read and
      // the destination was the literal `false` this control had no business asserting, so
      // a host with a registered destination was attested as having none. A failed lookup
      // degrades to `unlooked`, which the decider answers `undecidable` and the report
      // renders as the sentence below rather than as an absence.
      const [destinations, replication] = await Promise.all([
        readOrUnlooked(deps.readDestinations, 'the audit destination registry could not be read'),
        readOrUnlooked(deps.readReplication, 'the off-site replication marks could not be read'),
      ])
      // The softening below asks one question, "was anything measured", and that is one
      // boolean rather than the four-member reading D7-I2 owns. It is spelled against the
      // standing for that reason: the two readings that collapse into this `null`, nobody
      // looked and no sink is wired, are still one value here, which is what the open row
      // at this line records.
      const standing: ReplicationStanding | null =
        replication.kind === 'measured' ? replication.standing : null
      const attestation = attestCapability(
        'audit.replication.offsite',
        {},
        reportPosture(ai(config), {
          offsiteReplication: destinations,
          replication,
        })
      )
      return {
        // A configured-but-lagging deployment DOES keep `action-needed` here, unlike the
        // sibling controls that soften it to info. The difference is that the host asked
        // for this guarantee by wiring a sink, so unconfirmed rows are outstanding work
        // rather than an optional feature nobody turned on.
        status:
          attestation.status === 'action-needed' && standing === null ? 'info' : attestation.status,
        evidence: attestation.evidence,
        hostResponsibility:
          'Schedule `tenant:ai:audit:replicate` and alert on its exit code. This library can see ' +
          'that rows landed and a receipt came back; that the destination is genuinely write-once ' +
          'is yours to assure, and rows written since the last run are not off-site yet.',
      }
    },
  }
}

export const aiEmbeddingRetentionControl: ComplianceControl = {
  id: 'ai-embedding-retention',
  title: 'AI embedding retention after anonymize',
  frameworks: [],
  detect() {
    return {
      status: 'info',
      evidence:
        'AI embeddings are physically tenant-isolated, but their `content` is the ingested text. ' +
        'Anonymizing a tenant erases host-model personal data only; it does NOT delete embeddings, so a ' +
        'tenant/user/document corpus is retained until explicitly purged.',
      hostResponsibility:
        'Include AI embeddings in your erasure runbook: run `tenant:ai:purge` (or deleteBySource for one ' +
        'document) to remove a corpus that anonymize leaves in place.',
    }
  },
}
