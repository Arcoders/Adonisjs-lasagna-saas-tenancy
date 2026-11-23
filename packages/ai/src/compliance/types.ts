import type { DestinationReading, ReplicationReading } from './readings.js'
import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AiDlpAction } from '../config/constants.js'
import type { CapabilityId } from './capabilities.js'

/**
 * The host-owned half of the policy engine: regulations as effective-dated data.
 *
 * Everything in this file is authored by the operator, never by this library. A
 * compliance team adds a country, a norm, or next year's amendment by editing
 * configuration, and gets it enforced and reported without waiting for a release.
 */

/** One requirement an obligation places on the pipeline, keyed by a published capability id. */
export interface ObligationRequirement {
  readonly capability: CapabilityId
  readonly params?: Readonly<Record<string, unknown>>
}

/**
 * One rule from one regulation, in force over a half-open window.
 *
 * Effective dating is what lets a rule change mid-year without a deploy: close the
 * old entry with `effectiveUntil`, open the new one with `effectiveFrom`, and both
 * live side by side in the same profile. It is also what makes a progressively
 * applied statute expressible at all.
 */
export interface Obligation {
  /** Host-authored and unique within its profile. */
  readonly id: string
  /** Feeds core's `<framework>:<ref>` token, so it is a free string this library never interprets. */
  readonly framework: string
  /** The article, section or control reference within that framework. */
  readonly citation: string
  readonly title: string
  readonly requires: readonly ObligationRequirement[]
  /** ISO date. Absent means in force from the beginning of time. */
  readonly effectiveFrom?: string
  /** ISO date, exclusive. Absent means in force indefinitely. */
  readonly effectiveUntil?: string
  /**
   * `mandatory` (the default) gates the request. `advisory` is evaluated and reported
   * but never refuses, which is how a rule that is coming into force is rehearsed
   * against real traffic before its date arrives.
   */
  readonly severity?: 'mandatory' | 'advisory'
}

export interface RegulatoryProfile {
  readonly id: string
  /**
   * The manifest version this profile was authored against. A profile authored
   * against a NEWER manifest than the running library is refused at boot, because
   * this library cannot enforce what it does not have; an older one is accepted.
   */
  readonly manifestVersion: number
  readonly obligations: readonly Obligation[]
}

/**
 * Which profiles apply to a tenant.
 *
 * This subsumes a jurisdiction resolver, deliberately. The tenant-to-jurisdiction
 * mapping belongs to the host (a billing address, not a request IP), and modelling it
 * as a plain callback keeps this library from ever holding an opinion about where a
 * company is.
 *
 * It runs on the hot path of every chat, embed and retrieve, so it is memoized per
 * request and runs under a deadline. Fail-closed, exactly like the residency
 * resolver: a throw, a malformed return, or an unknown profile id refuses the egress.
 *
 * `ctx` is NULL when the egress is not a request: the async ingestion job re-runs
 * this gate in a queue worker, where no request exists. A resolver that reads a
 * header must therefore say what it does without one, and the type makes it say
 * so at compile time rather than by throwing (which is fail-closed, so it would
 * refuse every queued ingest) or by silently governing background work under
 * different rules than the same work run inline. The tenant is always present,
 * and mapping a tenant to a jurisdiction is the intended shape of this callback.
 */
export type ApplicableProfilesResolver = (
  tenant: TenantModelContract,
  ctx: HttpContext | null
) => readonly string[] | Promise<readonly string[]>

export interface AIComplianceConfig {
  readonly profiles: readonly RegulatoryProfile[]
  readonly applicableProfiles: ApplicableProfilesResolver
  /** Clock seam, so effective-date evaluation is deterministic and testable. */
  readonly now?: () => Date
  /**
   * Deadline in ms for {@link applicableProfiles}. Default 2000. A host resolver that
   * hangs degrades to a fail-closed refusal rather than to a stuck request, which is
   * the difference between a policy engine and a latency incident.
   */
  readonly resolverTimeoutMs?: number
}

/**
 * Who an operator-driven erasure is attributed to.
 *
 * Three members, because the question has three answers and the shipped code had two.
 * `safeOsUser()` returned `string | null` out of an empty `catch`, so "the operator
 * passed `--actor alice`", "nobody passed one and the OS says `alice`" and "nobody
 * passed one and the OS user cannot be read" collapsed into one nullable string. The
 * first two are different provenance for an audit row and the third is not a name at
 * all, which is the R6 shape this rebuild is named after, sitting in the attribution of
 * a right-to-erasure.
 *
 * The `unavailable` arm WARNS, emits `guard.ai_purge_unattributed` and PROCEEDS, by the
 * user's decision of 2026-11-18 and against the first recommendation of refusing: a
 * lawful Article 17 erasure must not be blocked because a container has no OS username.
 * `config.ai.acknowledgeUnattributedPurge` silences the warning for a deployment where
 * that is simply true, and the guard fires either way so the posture is never invisible.
 *
 * It is a VALUE and not an interface with optional fields, so a store cannot read a name
 * off the arm that has none.
 */
export type ActorAttribution =
  /** `--actor` was passed. The operator named themselves. */
  | { readonly kind: 'explicit'; readonly id: string }
  /** No `--actor`, and the OS user is readable. Weaker provenance, and distinguishable. */
  | { readonly kind: 'os-user'; readonly id: string }
  /** No `--actor` and the OS user cannot be read. Carries WHY, never a name. */
  | { readonly kind: 'unavailable'; readonly code: 'os_user_unreadable' | 'os_user_empty' }

/** Why one requirement of one obligation refused. */
export interface ComplianceRefusal {
  readonly obligationId: string
  readonly capability: CapabilityId
  readonly reason: string
}

export interface ComplianceDecision {
  readonly allowed: boolean
  readonly refusedBy: readonly ComplianceRefusal[]
  /**
   * What an ADVISORY obligation would have refused, had it been mandatory. Empty for
   * mandatory obligations, whose refusals are in {@link refusedBy}.
   *
   * `allowed` is computed from `refusedBy` alone, so this field cannot change an
   * enforcement outcome by any route: an advisory obligation that must never refuse
   * still never refuses. What it buys is the thing an advisory severity exists for and
   * did not deliver. A rule with a future date is supposed to be rehearsed against real
   * traffic before it bites, and the evaluator used to `continue` past advisory
   * obligations without running a single decider, so "rehearsed" meant "listed in
   * `evaluated` and judged by nothing". An operator could not learn what the rule would
   * do until the day it started doing it.
   */
  readonly wouldRefuseBy: readonly ComplianceRefusal[]
  /** Every obligation evaluated, for the explanation and the audit trail. */
  readonly evaluated: readonly string[]
}

/**
 * The request facts an egress is judged against. Everything here is something the
 * pipeline actually knows at the gate, which is why the enforced capabilities are the
 * ones they are.
 */
export interface EgressFacts {
  readonly egress: 'chat' | 'embedding'
  readonly provider: string
  /** The model asked for. `null` on the embedding path, where the backend is deploy-global. */
  readonly model: string | null
  readonly endpointIsLoopback: boolean
}

/**
 * What output inspection is doing on this deployment: whether it runs, and what a match
 * does when it fires.
 *
 * It was `readonly string[]`, the configured detector names, and a list answers one of
 * those two questions. `onMatch: 'observe'` counts matches and ships every one of them
 * to the client, and against a detector list it is indistinguishable from `'block'`: a
 * profile could require that output be inspected and could not require that a match be
 * stopped, so the strongest obligation expressible was satisfied by a deployment that
 * enforces nothing. That is the collapse toward the flattering answer this invariant is
 * about, and no additive change reaches it, because the fact that was missing is not a
 * stricter reading of the list.
 *
 * ## TWO MEMBERS, WHERE `10-compliance-erasure.md` G2 WRITES ONE PAIR
 *
 * G2 spells this `{ detectors: readonly string[]; action: AiDlpAction | 'off' }`, and
 * the divergence is a measurement rather than a preference. That pair makes every value
 * carry an action, including the ones where nothing is inspected and there is no action
 * to carry, which is why G2 has to put `'off'` inside a vocabulary of actions where it
 * is not one. Two members mean a reader branches on ONE discriminant instead of
 * correlating two fields, and `{ kind: 'off', action: 'block' }`, a posture claiming
 * matches are blocked where nothing is inspected, has no spelling.
 *
 * **WHAT IT DOES NOT BUY, measured by planting it rather than reasoned about.** An empty
 * detector list under `kind: 'on'` is still writable: the comment on `detectors` below
 * says never empty and the compiler does not. So the gain here is one bad state removed
 * and a second one left, and what holds the second is a witness rather than a type,
 * `security_output_dlp_action_is_attested.spec.ts`'s no-detector case together with the
 * posture the hardened preset is read whole against. The corpus carries that plant as
 * this pattern's second mutant for exactly that reason. An earlier version of this
 * docblock claimed the state was unrepresentable, which was the flattering reading of
 * its own change.
 *
 * Derived from `config.ai` and from the same resolver the gate applies
 * (`runtime/dlp_action.ts`), so the action attested here is the action enforced.
 */
export type OutputDlpPosture =
  /** No detector is configured. Output is bounded in size and is not inspected. */
  | { readonly kind: 'off' }
  /** At least one detector runs, and `action` is what a match does. */
  | {
      readonly kind: 'on'
      /** The configured detector names, never empty on this arm. */
      readonly detectors: readonly string[]
      /** The effective action, with the host's absent `onMatch` already resolved. */
      readonly action: AiDlpAction
    }

/**
 * The deploy posture an egress is judged against, derived from `config.ai` alone.
 *
 * Posture facts are enforced at REQUEST time rather than only asserted at boot. A
 * boot-only assertion looks equivalent and is not: an obligation whose
 * `effectiveFrom` falls after the process started would never be checked, and a
 * long-lived process is exactly where that happens.
 */
export interface DeployPosture {
  readonly auditChain: boolean
  /**
   * What output inspection is doing here, which is two questions and used to be one
   * list. See {@link OutputDlpPosture}.
   */
  readonly outputDlp: OutputDlpPosture
  readonly inputClassifier: boolean
  readonly residencyPinned: boolean
  readonly embeddingsConfigured: boolean
  /**
   * Whether the output DLP detectors also inspect an extraction body
   * (`config.ai.extract.inspectBody`). Default false: a tenant declared the schema,
   * so masking the fields it asked for is a contradiction rather than a defense, and
   * what is given back instead is an audit note of field names and confidence that
   * structurally cannot carry values.
   *
   * A deployment posture like {@link auditChain}, not a per-request fact, so a
   * profile that requires the opposite refuses every egress rather than only the
   * extractions. That is the same shape and the same reasoning: a deployment whose
   * posture the profile forbids is non-compliant while it is up, not while it is
   * extracting.
   */
  readonly extractionBodyInspected: boolean
}

/**
 * The posture a REPORT is built from: everything the request path knows, plus the
 * facts that need a container lookup and so are not available synchronously on the
 * hot path.
 *
 * The split is deliberate rather than tidy-minded. If `offsiteReplication` sat on
 * {@link DeployPosture} it would have to be filled with `false` at request time, and a
 * field that is false because nobody looked is indistinguishable from a field that is
 * false because the thing is missing. Separating the two shapes means no enforced
 * capability can ever be decided against a fact the gate did not actually check.
 */
/**
 * The half of a report posture that is NOT available on the request path.
 *
 * Named and factored out rather than inlined, because a decider is reached from both
 * paths and has to be handed what each one actually knows. The gate passes `null` here
 * and the capability that reads it answers `undecidable`, which is the whole reason
 * these two fields are not simply filled with `false` at request time. See
 * {@link ReportPosture} for why that distinction is load-bearing.
 */
export interface ReportOnlyPosture {
  /**
   * Whether at least one host audit DESTINATION is registered: the best-effort,
   * fire-and-forget fan-out that runs after each row commits.
   *
   * IT WAS A `boolean` AND THREE CONTROLS WROTE `false` INTO IT. `ai_compliance_controls.ts`
   * hardcoded the literal rather than resolving the registry a few lines of wiring away, so
   * every attestation this package produced read "no confirmed off-site copy" whatever the
   * deployment had registered. A reading cannot be written by a module that did not look:
   * `registered` and `none` are minted by `readAuditDestinations`, and a control that cannot
   * afford the lookup says `unlooked` in a sentence the report prints. See
   * {@link import('./readings.js').DestinationReading}.
   */
  readonly offsiteReplication: DestinationReading
  /**
   * Where the off-site copy stands, as a READING around D7-I2's `ReplicationStanding`.
   *
   * Kept SEPARATE from {@link offsiteReplication} rather than folded into it, because
   * the two facts support different sentences and conflating them would overstate the
   * weaker one. A registered destination means rows were handed to something,
   * best-effort, with no receipt and no record of how far it got. A `current` standing means
   * every committed row is confirmed elsewhere under a stored receipt AND no mark sits above its
   * chain head, which is the claim an auditor can actually rest on. Neither is the other.
   *
   * IT WAS A NUMBER, AND THE NUMBER COULD NOT REFUSE THE ONE STATE AN ATTESTATION MUST. A lag of
   * 0 was produced both by "everything is confirmed off-site" and, through
   * `Math.max(0, headSeq - replicatedSeq)`, by "rows a receipt claims are off-site are GONE from
   * this database", and the decider read 0 as the strongest sentence in the matrix. A
   * closed union makes the third state a member the decider has to answer, which is the whole of
   * A8 arriving one layer up from where it was filed.
   *
   * IT WAS THEN `ReplicationStanding | null`, AND THE `null` WAS FREE TO WRITE. D7-I1 wraps it
   * in a reading whose one asserting member is minted by `readReplicationStanding`, so
   * `{ kind: 'current' }`, the strongest sentence in the matrix, is no longer the cheapest value
   * in the file to produce. What the reading does NOT do is split the absence: "no sink is
   * configured", "the read failed" and "nobody looked" are one member with three sentences,
   * which is D7-I2's four-member reading and the row still open at
   * `ai_compliance_controls.ts:149`.
   */
  readonly replication: ReplicationReading
}

export interface ReportPosture extends DeployPosture, ReportOnlyPosture {}

/** Everything {@link import('./evaluate.js').evaluateEgress} judges. */
export interface EgressEvaluationInput {
  readonly facts: EgressFacts
  readonly posture: DeployPosture
}
