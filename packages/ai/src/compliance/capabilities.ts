/**
 * The capability manifest: what this pipeline can actually decide, and what it can
 * only report.
 *
 * The whole wave rests on splitting two things that used to live in one object and
 * whose rates of change differ by orders of magnitude. **Attestation** is what the
 * pipeline can decide and evidence; it inspects live config and request facts, so it
 * is genuinely code, and it is small, closed and stable. **Citation** is which
 * regulation, which article, which threshold, in force from when; it is pure data,
 * open and unbounded, and it changes with the world rather than with this library.
 *
 * So the library publishes stable machine-readable ids for every control point it
 * enforces and every posture it attests to, and the host supplies the regulations.
 * The vocabulary here is legitimately closed because it enumerates the decisions the
 * pipeline makes. A new regulation almost never invents a new KIND of decision; it
 * re-weights existing ones, which is why a country can be added as configuration.
 *
 * Two properties make a profile written today still work in ten years:
 *
 *  - Ids are additive-only. Published once, never repurposed, never deleted, only
 *    deprecated with an alias to their successor.
 *  - {@link AI_CAPABILITY_MANIFEST_VERSION} makes library-versus-profile skew explicit
 *    and directional: an older profile keeps working, a newer one is refused rather
 *    than partially enforced.
 *
 * The honest bound, stated where the vocabulary is defined rather than buried in a
 * doc: an obligation that requires something the pipeline cannot decide has no
 * capability to bind to, and boot says so instead of pretending. A genuinely novel
 * class of regulatory control therefore does need a library release. That is what
 * bounds "no code changes" truthfully.
 */

/** Every capability id this library publishes. Additive-only across versions. */
export const AI_CAPABILITY_IDS = [
  'egress.provider.allowlist',
  'egress.provider.local_only',
  'egress.classification.max',
  'egress.model.tier',
  'egress.model.pinned',
  'egress.model.capability',
  'egress.industry.restricted',
  'egress.algorithm.registered',
  'retention.max_age',
  'erasure.principal',
  'erasure.tenant',
  'erasure.source',
  'audit.chain',
  'audit.replication.offsite',
  'telemetry.content_free',
  'output.dlp',
  'extraction.body.dlp',
  'input.classifier',
  'training.optout',
  'disclosure.ai_interaction',
  'disclosure.watermark',
  'provenance.sources',
  'explicability.required',
] as const

export type CapabilityId = (typeof AI_CAPABILITY_IDS)[number]

/**
 * The manifest version a profile is authored against. Bumped when what a profile may
 * AUTHOR changes, never when a capability changes meaning (which is forbidden).
 *
 * v2 adds `extraction.body.dlp`. v3 adds the `action` parameter to `output.dlp`.
 *
 * The rule used to read "when a capability is added or deprecated", and v3 is why it is
 * stated the other way round. A new parameter adds no capability and is still a bump:
 * a profile authored against v3 can require that a DLP match be blocked, and a library
 * publishing v2 would read that profile, ignore the parameter it does not know, and
 * enforce the weaker requirement while reporting the obligation satisfied. That is
 * exactly the skew `validate_config.ts:438` refuses a forward-authored profile over, and
 * the refusal is only available if the number moves. The complement held on the same
 * test and did not move it: D7-I3 added a required `decidedBy` to every descriptor and
 * left the version at 2, because that field is read by this library deciding who judges
 * a capability and a profile cannot write it.
 */
export const AI_CAPABILITY_MANIFEST_VERSION = 3

/** The parameter types an obligation may pass to a capability. Deliberately few. */
export type CapabilityParamType = 'string' | 'string-list' | 'positive-int'

/** One named parameter a capability accepts, validated at boot against this shape. */
export interface CapabilityParam {
  readonly type: CapabilityParamType
  readonly required: boolean
  /** What the parameter means, dumped by `tenant:ai:compliance:capabilities`. */
  readonly describe: string
}

/** The parameter shape an obligation may pass. An empty record means the capability takes none. */
export type CapabilityParamSpec = Readonly<Record<string, CapabilityParam>>

/**
 * What every descriptor carries, whoever decides it.
 *
 * `kind` and `decidedBy` live on the arms below rather than here, because the two
 * fields constrain each other and an interface cannot say so.
 */
export interface CapabilityDescriptorBase {
  /** The module that decides this capability. Scanned by `check-ai-invariant-12`. */
  readonly boundAt: string
  readonly params: CapabilityParamSpec
  /** Human-readable, dumped by the capabilities command so a profile author never reads source. */
  readonly describe: string
  readonly since: number
  /** Set when superseded. Deployed profiles keep working through the alias. */
  readonly deprecated?: { readonly since: number; readonly supersededBy: CapabilityId }
}

/**
 * One capability, as a union over who decides it rather than as a flat record with two
 * independent flags.
 *
 * `kind` says what a verdict DOES. `enforce` gates a request: a failing requirement
 * refuses the egress before any spend. `attest` reports posture into the generated
 * compliance matrix and never gates. The distinction is load-bearing rather than
 * cosmetic: a capability advertised as `enforce` that nothing actually checks is worse
 * than no capability at all, because an operator reads the matrix and believes a
 * control is live. `check-ai-invariant-12` exists to make that impossible.
 *
 * `decidedBy` says WHO reaches the verdict, and it is the field that stops one
 * requirement having two judges. `library` means an entry in
 * {@link import('./deciders.js').CAPABILITY_DECIDERS} answers it from config and
 * request facts, and that table is this descriptor's `boundAt`. `host` means the
 * evidence lives outside this pipeline entirely, so the report says so and names whose
 * job it is.
 *
 * Three arms and not four, which is the whole point of writing it this way:
 *
 *  - An `enforce` capability is always `library`. A gate that refuses traffic on a fact
 *    only the operator can establish is a gate that cannot run, so `decidedBy: 'host'`
 *    on an `enforce` descriptor has NO SPELLING. That is the reviewer's one-line bypass
 *    made inexpressible rather than forbidden in prose: there is no declared complement
 *    to append an id to, and the field that would absorb it is constrained by the
 *    `kind` the descriptor already carries.
 *  - An `attest` capability the library decides carries an optional responsibility
 *    line, since the verdict already rests on config this library read.
 *  - An `attest` capability the HOST decides must carry `hostResponsibility`, because a
 *    line item that names no owner is the quiet disappearance this field exists to
 *    prevent.
 *
 * The honest limit, stated here rather than in a document: an `attest` capability the
 * library COULD decide can still be filed `decidedBy: 'host'`. Nothing types that shut.
 * What it costs is a `hostResponsibility` sentence naming whose job it is, which is a
 * reviewable false statement rather than a silent list append;
 * `10-compliance-erasure.md` section 7 carries it as known-uncaught.
 */
export type CapabilityDescriptor =
  | (CapabilityDescriptorBase & {
      readonly id: EnforceCapabilityId
      readonly kind: 'enforce'
      readonly decidedBy: 'library'
      readonly hostResponsibility?: string
    })
  | (CapabilityDescriptorBase & {
      readonly id: AttestedLibraryCapabilityId
      readonly kind: 'attest'
      readonly decidedBy: 'library'
      readonly hostResponsibility?: string
    })
  | (CapabilityDescriptorBase & {
      readonly id: HostEvidencedCapabilityId
      readonly kind: 'attest'
      readonly decidedBy: 'host'
      /**
       * What the OPERATOR still has to do. Required on this arm, because this is the
       * arm where the library reaches no verdict at all.
       */
      readonly hostResponsibility: string
    })

/** No parameters. Named so the manifest reads as data rather than as punctuation. */
const NONE: CapabilityParamSpec = {}

/**
 * The manifest itself.
 *
 * The axes are harvested from a reference implementation that had the right
 * dimensions and the wrong home for them: region rules, data classification,
 * industry, model tier, explicability, algorithm registration and watermarking are
 * all genuinely useful, and every one of them belongs in host data keyed by a
 * capability id rather than in a hardcoded `buildRegionRules()` switch that needs a
 * release every time a government moves.
 *
 * Note which ids are `attest` and why. `egress.classification.max` and
 * `egress.industry.restricted` depend on a classification of the request's data that
 * only the host can make; `disclosure.watermark` and `egress.algorithm.registered`
 * are the capability shapes behind deep-synthesis and algorithm-registration regimes,
 * expressed without this library ever knowing which country wrote them, but the
 * evidence for both lives outside the pipeline. Publishing them as `enforce` would be
 * theater. Publishing them as `attest` puts them in the report with the operator's
 * name on them, which is the useful and truthful thing.
 */
export const AI_CAPABILITY_MANIFEST: readonly CapabilityDescriptor[] = [
  {
    id: 'egress.provider.allowlist',
    kind: 'enforce',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: {
      providers: {
        type: 'string-list',
        required: true,
        describe: 'Provider names this obligation permits an egress to reach.',
      },
    },
    describe: 'The selected chat provider must be named in the obligation list.',
    since: 1,
  },
  {
    id: 'egress.provider.local_only',
    kind: 'enforce',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: 'The effective endpoint must be loopback, so no prompt or document leaves the host.',
    since: 1,
  },
  {
    id: 'egress.classification.max',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: {
      level: {
        type: 'string',
        required: true,
        describe: 'The highest data classification permitted to reach a model.',
      },
    },
    describe: 'Caps the data classification permitted to egress.',
    hostResponsibility:
      'This library never sees a classification for the request payload, so it cannot decide this. ' +
      'Classify upstream and refuse in authorizeAIAccess (or a route middleware) before the request reaches the gateway.',
    since: 1,
  },
  {
    id: 'egress.model.tier',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: {
      tiers: {
        type: 'string-list',
        required: true,
        describe: 'Model tiers this obligation permits.',
      },
    },
    describe: 'Restricts egress to models of a named tier.',
    hostResponsibility:
      'Tier is a vendor-and-contract notion with no machine-readable source, so pin the concrete ' +
      'model names you consider in-tier with egress.model.pinned, which IS enforced.',
    since: 1,
  },
  {
    id: 'egress.model.pinned',
    kind: 'enforce',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: {
      models: {
        type: 'string-list',
        required: true,
        describe: 'Model identifiers this obligation permits.',
      },
    },
    describe: 'The requested model must be named in the obligation list.',
    since: 1,
  },
  {
    id: 'egress.model.capability',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: {
      capabilities: {
        type: 'string-list',
        required: true,
        describe: 'Model capability classes the obligation requires.',
      },
    },
    describe: 'Requires a model capability class rather than a model name.',
    hostResponsibility:
      'No vendor publishes a machine-readable capability class, so map your classes to concrete ' +
      'model names yourself and express the result with egress.model.pinned.',
    since: 1,
  },
  {
    id: 'egress.industry.restricted',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: {
      industries: {
        type: 'string-list',
        required: true,
        describe: 'Industry codes the obligation restricts.',
      },
    },
    describe: 'Marks an egress as industry-restricted.',
    hostResponsibility:
      "A tenant's industry is host data this library never reads. Resolve it yourself and select " +
      'the applicable profile with it, which is exactly what applicableProfiles is for.',
    since: 1,
  },
  {
    id: 'egress.algorithm.registered',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: {
      registry: {
        type: 'string',
        required: true,
        describe: 'The registry the algorithm is filed with.',
      },
      reference: { type: 'string', required: true, describe: 'The filing reference.' },
    },
    describe: 'Records that the deployed algorithm is filed with a supervisory registry.',
    hostResponsibility:
      'Filing is an act performed outside any software. Record the reference here so it appears in the ' +
      'report, and keep the filing itself current.',
    since: 1,
  },
  {
    id: 'retention.max_age',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: {
      days: {
        type: 'positive-int',
        required: true,
        describe: 'Maximum age, in days, that AI-derived data may be retained.',
      },
    },
    describe: 'Records a maximum retention age for AI-derived data.',
    hostResponsibility:
      "Reported, never enforced. Deleting a controller's data on a schedule is a controller decision, " +
      'so drive tenant:ai:purge from your own retention job.',
    since: 1,
  },
  {
    id: 'erasure.principal',
    kind: 'attest',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: "A single end user's AI data can be erased on request.",
    since: 1,
  },
  {
    id: 'erasure.tenant',
    kind: 'attest',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: "An entire tenant's AI data can be erased on request.",
    since: 1,
  },
  {
    id: 'erasure.source',
    kind: 'attest',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: 'A single ingested document can be erased on request.',
    since: 1,
  },
  {
    id: 'audit.chain',
    kind: 'enforce',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: 'Every AI operation is recorded on a hash-linked append-only chain.',
    since: 1,
  },
  {
    id: 'audit.replication.offsite',
    kind: 'attest',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: 'Committed audit rows are fanned out to an operator-owned destination.',
    hostResponsibility:
      'Register at least one audit destination, and satisfy yourself that it is write-once where the ' +
      'obligation requires it. This library can see that a destination exists, not that it is immutable.',
    since: 1,
  },
  {
    id: 'telemetry.content_free',
    kind: 'attest',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe:
      'No prompt, completion, retrieved document or tool argument reaches a metric, label or span attribute.',
    since: 1,
  },
  {
    id: 'output.dlp',
    kind: 'enforce',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: {
      detectors: {
        type: 'string-list',
        required: false,
        describe:
          'Detector names that must be enabled. Omit to require only that output inspection is on.',
      },
      action: {
        type: 'string',
        required: false,
        describe:
          "What a match must do: 'mask', 'block' or 'observe'. Compared for equality with " +
          "the deployment's effective `config.ai.outputDlp.onMatch`, because masking and " +
          'blocking are different promises rather than two degrees of one, so an obligation ' +
          'that would accept either has to name one. Omit to require only that inspection ' +
          'is on, which is what every v2 profile requiring this capability already means.',
      },
    },
    describe:
      'Model output is inspected by the named built-in detectors before it ships, and a ' +
      'match takes the named action. TWO CARRIERS, named because they are not one: the ' +
      'streamed answer, whose payload is a fragment’s `data`, and a structured ' +
      'extraction’s answer, whose payload is the forced tool call’s arguments and ' +
      'whose `data` is empty. Until X1 every output control measured `data`, so an ' +
      'extraction was inspected by nothing at all while this sentence read as covering ' +
      'it, and a host hook that REWROTE a payload changed nothing that shipped. The ' +
      'extraction carrier is subject to `extraction.body.dlp`, which is what decides ' +
      'whether the detectors run over it.',
    since: 1,
  },
  {
    id: 'extraction.body.dlp',
    kind: 'enforce',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: {
      mode: {
        type: 'string',
        required: true,
        describe:
          "'exempt' requires that the detectors leave an extraction body alone, which is this " +
          "library's default; 'inspected' requires that they run over it too. Both directions " +
          'are writable on purpose, so a profile can demand the posture or forbid it.',
      },
    },
    describe:
      'Pins whether output inspection applies to the body of a structured extraction, as opposed ' +
      'to a streamed completion.',
    since: 2,
  },
  {
    id: 'input.classifier',
    kind: 'enforce',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: 'A semantic classifier inspects request input before any spend.',
    since: 1,
  },
  {
    id: 'training.optout',
    kind: 'attest',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: "A residency posture is wired, pinning where a tenant's prompts may egress.",
    hostResponsibility:
      'Whether a vendor trains on your traffic is a contract term, not something a request can observe. ' +
      'Hold the no-train commitment in your vendor agreement and pin the posture here.',
    since: 1,
  },
  {
    id: 'disclosure.ai_interaction',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: NONE,
    describe: 'The end user is told they are interacting with an AI system.',
    hostResponsibility:
      'Disclosure happens in your interface, which this library does not render. Surface it there.',
    since: 1,
  },
  {
    id: 'disclosure.watermark',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: NONE,
    describe: 'Generated content carries a machine-detectable marker.',
    hostResponsibility:
      'Watermarking is a property of the generating model and of your rendering pipeline. This library ' +
      'streams text through unaltered and cannot add one.',
    since: 1,
  },
  {
    id: 'provenance.sources',
    kind: 'attest',
    decidedBy: 'library',
    boundAt: 'src/compliance/deciders.ts',
    params: NONE,
    describe: 'A retrieval-grounded answer reports which sources it drew on.',
    since: 1,
  },
  {
    id: 'explicability.required',
    kind: 'attest',
    decidedBy: 'host',
    boundAt: 'src/compliance/attest.ts',
    params: NONE,
    describe: 'A decision reached with AI assistance can be explained to its subject.',
    hostResponsibility:
      'Explicability is a property of how your product uses an answer, not of the answer. The audit chain ' +
      'gives you what was asked, of which model, when and under which policy; the explanation is yours.',
    since: 1,
  },
]

/** Manifest entries by id, built once. */
const BY_ID: ReadonlyMap<CapabilityId, CapabilityDescriptor> = new Map(
  AI_CAPABILITY_MANIFEST.map((d) => [d.id, d])
)

/** The descriptor for an id, or undefined when the id is not published. */
export function capabilityById(id: string): CapabilityDescriptor | undefined {
  return BY_ID.get(id as CapabilityId)
}

/** The subset an obligation can actually be gated on. Narrowed for the evaluator's dispatch table. */
export type EnforceCapabilityId = Extract<
  CapabilityId,
  | 'egress.provider.allowlist'
  | 'egress.provider.local_only'
  | 'egress.model.pinned'
  | 'audit.chain'
  | 'output.dlp'
  | 'extraction.body.dlp'
  | 'input.classifier'
>

/**
 * The `attest` capabilities this library decides from config it can read.
 *
 * Written out by hand in the same shape as {@link EnforceCapabilityId}, rather than
 * derived from the manifest, for the reason that shape exists at all:
 * `AI_CAPABILITY_MANIFEST` is `readonly CapabilityDescriptor[]` and not `as const`, so
 * no type can be projected out of its data. The union between the manifest and the
 * decider table is therefore closed by a source scan rather than by the compiler, which
 * `check-ai-invariant-12` rule 3 is, and which `10-compliance-erasure.md` section 7
 * names as the type change least certain to land cleanly.
 */
export type AttestedLibraryCapabilityId = Extract<
  CapabilityId,
  | 'audit.replication.offsite'
  | 'training.optout'
  | 'telemetry.content_free'
  | 'erasure.tenant'
  | 'erasure.principal'
  | 'erasure.source'
  | 'provenance.sources'
>

/**
 * Every id with an entry in {@link import('./deciders.js').CAPABILITY_DECIDERS}.
 *
 * One table keyed by this union is what makes "one requirement, one judge" structural:
 * adding an id here without writing its decider is a missing-key compile error, and
 * writing a decider for an id absent from here is an excess-property one.
 */
export type DecidedCapabilityId = EnforceCapabilityId | AttestedLibraryCapabilityId

/**
 * Every id whose evidence lives outside this pipeline.
 *
 * Derived rather than listed, so the three arms of {@link CapabilityDescriptor}
 * PARTITION the published ids instead of overlapping. That is what makes the reviewer's
 * escape a compile error rather than a scan finding: filing a decided id as
 * `decidedBy: 'host'` puts it on an arm whose `id` this type excludes, and filing a
 * host-evidenced id as `decidedBy: 'library'` puts it on an arm whose `id` is one of the
 * two unions above.
 *
 * `10-compliance-erasure.md` G3 assigns that job to `check-ai-invariant-12` rule 3,
 * on the measurement that `AI_CAPABILITY_MANIFEST` is not `as const` so no type can be
 * projected out of its data. That measurement is right and the conclusion was too weak:
 * the union does not have to be projected OUT of the manifest, it can constrain the
 * manifest instead, and then the compiler refuses what the design expected a source scan
 * to find. The scan is kept and generalised anyway, for the residue the compiler cannot
 * see: a cast or a suppression comment in the manifest, which a plain-node guard reading
 * the shipped data still catches.
 */
export type HostEvidencedCapabilityId = Exclude<CapabilityId, DecidedCapabilityId>

/**
 * Resolve a possibly-deprecated id to the one that is decided today, following the
 * `supersededBy` alias.
 *
 * Bounded rather than a bare `while`: an alias cycle introduced by a bad edit would
 * otherwise hang boot instead of failing it, and boot hanging is the one failure mode
 * an operator cannot diagnose from a log line.
 */
export function resolveCapabilityId(id: string):
  | {
      readonly id: CapabilityId
      readonly viaAlias: boolean
      /**
       * The descriptor the id resolved to. Returned because this function already holds
       * it: a caller that dispatches on `kind` would otherwise look the same id up a
       * second time and get a `| undefined` it has to branch on, where the branch cannot
       * be taken and so cannot be tested.
       */
      readonly descriptor: CapabilityDescriptor
    }
  | undefined {
  let current = capabilityById(id)
  if (!current) return undefined
  let viaAlias = false
  for (let hops = 0; hops < AI_CAPABILITY_MANIFEST.length; hops++) {
    if (!current.deprecated) return { id: current.id, viaAlias, descriptor: current }
    const next = capabilityById(current.deprecated.supersededBy)
    if (!next) return undefined
    current = next
    viaAlias = true
  }
  return undefined
}
