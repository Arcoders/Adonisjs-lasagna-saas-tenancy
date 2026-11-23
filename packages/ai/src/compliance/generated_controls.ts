import type { ComplianceControl, ControlDetection } from '@adonisjs-lasagna/compliance'
import type { MultitenancyConfigWithAi } from '../config/define_config.js'
import { attestCapability } from './attest.js'
import { resolveCapabilityId } from './capabilities.js'
import { isInForce } from './evaluate.js'
import { policyDigest } from './profile_digest.js'
import { reportPosture } from './posture.js'
import type { DestinationReading, ReplicationReading } from './readings.js'
import type { AIComplianceConfig, Obligation } from './types.js'

/**
 * The compliance matrix as GENERATED output.
 *
 * Before this, three controls hardcoded their own citations, so adding a country meant
 * editing TypeScript and cutting a release. Now the citation arrives from host data
 * and the attestation comes from the library, and they are joined here: one control
 * per obligation, its `frameworks` token built from the obligation's own framework and
 * citation, its evidence assembled from what the pipeline can actually show.
 *
 * Two consequences worth stating plainly, because they are the payoff:
 *
 *  - `tenant:compliance:report --framework=<anything>` works the day a profile lands,
 *    with no library release. The kernel filters on the token prefix and its
 *    `frameworks` array was always an open set, so generated controls satisfy the
 *    existing contract exactly and no kernel code changes.
 *  - The matrix cannot drift from enforcement, because both read the same profile. A
 *    maintained table always drifts eventually; a generated one cannot.
 *
 * In-force status is decided at REPORT time rather than at boot. A control generated
 * from a snapshot taken at boot would keep reporting last month's answer on a process
 * that has been up for weeks, and an obligation whose start date passed in the
 * meantime would be invisible in exactly the report meant to catch it.
 */

export interface GeneratedControlDeps {
  readonly compliance: AIComplianceConfig
  /**
   * Whether an audit destination is registered, as a minted reading. Needs a container
   * lookup, so it is injected rather than read here; the report path can afford the
   * await, which is why this fact lives on the report posture and not on the request one.
   *
   * IT WAS `() => Promise<boolean>` AND THAT IS NOT A MECHANISM. `async () => false`
   * typechecks against it and is this repository's own house idiom, eight occurrences in
   * one golden spec, so the type the first design called a forcing function forced
   * nothing. A `DestinationReading` can only ASSERT through `readAuditDestinations`; a
   * caller that cannot look writes `unlooked` and the report prints its sentence.
   */
  readonly offsiteReplication: () => Promise<DestinationReading>
  /**
   * Where off-site replication stands, as a minted reading. Injected for the same reason
   * as {@link offsiteReplication}: it is a database fact, and the report path can afford
   * the await that the request path cannot.
   *
   * REQUIRED, where it used to be optional and default to `null`. An optional producer is
   * the absence conflated with a value one level up from the field: a caller that did not
   * pass one and a caller whose deployment has no sink produced the same posture, and the
   * caller that did not pass one is the case nobody meant.
   */
  readonly replication: () => Promise<ReplicationReading>
  readonly now?: () => Date
}

/** A stable control id for an obligation. Prefixed so a generated control is never mistaken for a kernel one. */
export function controlIdFor(obligation: Obligation): string {
  return `ai-policy:${obligation.id}`
}

/**
 * Build one control per obligation across every configured profile, plus the digest
 * control that says which policy the report was run against.
 *
 * Every profile is generated from, not only the ones some tenant currently selects:
 * the report is a statement about the deployment, and an obligation that no tenant
 * happens to match today is still part of the policy the operator is running.
 */
export function generateComplianceControls(deps: GeneratedControlDeps): ComplianceControl[] {
  const controls: ComplianceControl[] = []
  const seen = new Set<string>()
  for (const profile of deps.compliance.profiles) {
    for (const obligation of profile.obligations) {
      const id = controlIdFor(obligation)
      // Two profiles may legitimately cite the same obligation id. Registering both
      // would double it in the report, which reads as two findings for one rule.
      if (seen.has(id)) continue
      seen.add(id)
      controls.push(buildControl(obligation, deps))
    }
  }
  controls.push(buildDigestControl(deps))
  return controls
}

function nowOf(deps: GeneratedControlDeps): Date {
  const clock = deps.compliance.now ?? deps.now
  if (typeof clock !== 'function') return new Date()
  try {
    const value = clock()
    return value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date()
  } catch {
    return new Date()
  }
}

function buildControl(obligation: Obligation, deps: GeneratedControlDeps): ComplianceControl {
  return {
    id: controlIdFor(obligation),
    title: obligation.title,
    frameworks: [`${obligation.framework}:${obligation.citation}`],
    async detect({ config }): Promise<ControlDetection> {
      const ai = (config as MultitenancyConfigWithAi).ai
      const at = nowOf(deps)
      if (!isInForce(obligation, at)) {
        return {
          status: 'info',
          evidence: describeWindow(obligation, at),
          hostResponsibility:
            'Nothing is enforced for this obligation right now. Its in-force window is data you own, so ' +
            'check the dates rather than the code if that is a surprise.',
        }
      }
      const posture = reportPosture(ai, {
        offsiteReplication: await deps.offsiteReplication(),
        replication: await deps.replication(),
      })
      const parts = obligation.requires.map((requirement) => {
        const resolved = resolveCapabilityId(requirement.capability)
        // An id this library does not publish is a finding and not a verdict. It used to
        // be forwarded to `attestCapability` as a bare string via
        // `resolved?.id ?? requirement.capability`, which answered with an `info` line
        // reading "nothing is attested for it" in the same voice the report uses for a
        // capability it deliberately leaves to the operator. Those are different facts:
        // one is a division of labour, the other is a profile citing something that does
        // not exist. Boot refuses such a profile, so reaching this means boot was
        // bypassed, and the honest render is action-needed naming the id.
        if (!resolved) {
          return {
            requirement,
            attestation: {
              status: 'action-needed' as const,
              evidence:
                `This obligation cites ${requirement.capability}, which this library does not ` +
                `publish, so nothing enforces or evidences it. Boot refuses a profile containing ` +
                `an unknown capability id, so this profile reached the report another way.`,
              hostResponsibility:
                'Correct the capability id in the profile against tenant:ai:compliance:capabilities, ' +
                'which dumps every id this library publishes.',
            },
            alias: '',
          }
        }
        const attestation = attestCapability(resolved.id, requirement.params ?? {}, posture)
        const alias = resolved.viaAlias
          ? ` (cited as ${requirement.capability}, now decided as ${resolved.id})`
          : ''
        return { requirement, attestation, alias }
      })

      const evidence = parts
        .map((p) => `${p.requirement.capability}${p.alias}: ${p.attestation.evidence}`)
        .join(' ')
      const hostResponsibility = unique(
        parts
          .filter((p) => p.attestation.status !== 'satisfied')
          .map((p) => p.attestation.hostResponsibility)
      ).join(' ')

      // Advisory obligations are evaluated and reported but never refuse a request, so
      // an unmet requirement is information rather than a finding. Reporting one as
      // `action-needed` would put a rule nobody is enforcing yet on the same footing as
      // one that is refusing traffic right now.
      const worst = worstStatus(parts.map((p) => p.attestation.status))
      const status =
        obligation.severity === 'advisory' && worst === 'action-needed' ? 'info' : worst

      return {
        status,
        evidence: `${describeWindow(obligation, at)} ${evidence}`.trim(),
        hostResponsibility:
          hostResponsibility ||
          'This library enforces the mechanisms this obligation cites; whether they satisfy the regulation ' +
            'remains your determination, and the profile that cites them is yours to keep current.',
      }
    },
  }
}

/**
 * The control that records WHICH policy the report was run against.
 *
 * Without it a report is a set of claims with no version attached, and an auditor
 * reading it in three years cannot tell whether the profile has been edited since. The
 * digest covers the full obligation content rather than the ids, so a threshold that
 * moved shows up as a different hash.
 */
function buildDigestControl(deps: GeneratedControlDeps): ComplianceControl {
  return {
    id: 'ai-policy-digest',
    title: 'AI regulatory policy in force',
    // No framework token on purpose: this control is not a citation, it identifies the
    // policy the citations came from, so it belongs in every report and in no filter.
    frameworks: [],
    detect(): ControlDetection {
      const at = nowOf(deps)
      const inForce = deps.compliance.profiles
        .flatMap((p) => p.obligations)
        .filter((o) => isInForce(o, at))
      const digest = policyDigest(inForce)
      const profileIds = deps.compliance.profiles.map((p) => p.id).sort()
      return {
        status: 'info',
        evidence:
          `${inForce.length} obligation(s) in force at ${at.toISOString()} across profile(s) ` +
          `${profileIds.join(', ') || '(none)'}; policy digest ${digest ?? '(none)'}.`,
        hostResponsibility:
          'Keep this digest with the report. It is what proves years later which policy version was in ' +
          'force when the report was produced, and the audit chain stamps the same value per request.',
      }
    },
  }
}

/** A human sentence for an obligation's in-force window, so a report never makes the reader do date maths. */
function describeWindow(obligation: Obligation, at: Date): string {
  const from = obligation.effectiveFrom ? `from ${obligation.effectiveFrom}` : 'from inception'
  const until = obligation.effectiveUntil ? ` until ${obligation.effectiveUntil}` : ''
  const state = isInForce(obligation, at) ? 'In force' : 'Not in force'
  return `${state} (${from}${until}).`
}

/** action-needed beats info beats satisfied: a report must lead with what is not met. */
function worstStatus(statuses: readonly ControlDetection['status'][]): ControlDetection['status'] {
  if (statuses.includes('action-needed')) return 'action-needed'
  if (statuses.includes('info')) return 'info'
  return 'satisfied'
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)]
}
