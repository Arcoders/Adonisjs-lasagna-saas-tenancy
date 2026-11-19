import type { ReplicationStanding } from '../audit/audit_replication.js'
import type { ComplianceControl } from '@adonisjs-lasagna/compliance'
import type { MultitenancyConfigWithAi } from '../config/define_config.js'
import { attestCapability } from './attest.js'
import { reportPosture } from './posture.js'
import type { CapabilityId } from './capabilities.js'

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
 * Build a control that reports exactly one capability's attestation.
 *
 * `offsiteReplication` is the one posture fact that needs a container lookup, and
 * these three controls do not depend on it, so it is reported as false rather than
 * plumbed. Stating that here beats leaving a reader to wonder: the generated controls,
 * which DO cite `audit.replication.offsite`, resolve it properly.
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
        reportPosture(ai(config), { offsiteReplication: false })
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
 * Unlike its siblings this one needs a database fact (how far behind replication is),
 * which is why it resolves its own posture instead of using `attestationControl`. The
 * lookup is injected so the control stays testable without an app, and a failure to
 * read it degrades to "not measured" rather than to "up to date": a compliance report
 * that quietly reports zero lag because a query failed is worse than one that says it
 * could not tell.
 */
export function aiAuditReplicationControl(
  readStanding: () => Promise<ReplicationStanding | null>
): ComplianceControl {
  return {
    id: 'ai-audit-offsite-replication',
    title: 'AI audit off-site replication',
    frameworks: [],
    async detect({ config }) {
      let standing: ReplicationStanding | null = null
      try {
        standing = await readStanding()
      } catch {
        /* not measured; the attestation reads that as "no confirmed off-site copy" */
      }
      const attestation = attestCapability(
        'audit.replication.offsite',
        {},
        reportPosture(ai(config), { offsiteReplication: false, replicationStanding: standing })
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
