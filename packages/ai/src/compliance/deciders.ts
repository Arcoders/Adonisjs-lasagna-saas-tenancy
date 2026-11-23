import type { AiDlpAction } from '../config/constants.js'
import type { DecidedCapabilityId } from './capabilities.js'
import type { DeployPosture, EgressFacts, ReportOnlyPosture } from './types.js'

/**
 * One judge per requirement, for every capability this library decides at all.
 *
 * WHY THIS FILE EXISTS. Three capabilities used to be decided TWICE: `audit.chain`,
 * `output.dlp` and `input.classifier` each had an arm in the evaluator's enforcement
 * table and a second arm in `attest.ts`'s report switch. Two implementations of one
 * requirement is not a tidiness complaint. They can disagree, and when they do the gate
 * refuses traffic while the generated matrix reports the control satisfied, or the
 * reverse, and an operator has two documents that cannot both be true. The per-defect
 * fix was "add an arm for the one that is missing", which keeps the duplication and
 * grows it. One table answers the enforcement path and the report path from the same
 * code, so disagreement has no room to form.
 *
 * WHAT A VERDICT IS. Three members, because the honest answer to "does this hold" has
 * three values and not two. `holds` and `refused` are decisions this library reached and
 * can evidence. `undecidable` is this library saying it did not reach one, which is a
 * different claim from "no" and must never be rendered as one. The enforcement path
 * never sees `undecidable` from a capability it dispatches, since it only dispatches
 * `kind: 'enforce'` ids and every one of those is decidable from posture and request
 * facts; the report path sees it for exactly the capabilities whose evidence is absent
 * on a path with no request. Both paths get a sentence either way, which is what makes
 * the report able to say what it could not see.
 *
 * THE SIGNATURE DIVERGES FROM `10-compliance-erasure.md` G3 BY ONE PARAMETER, and the
 * reason is a measurement rather than a preference. G3 specifies
 * `(params, posture, facts: EgressFacts | null)`. There is no single `posture` type that
 * can serve both callers. `evaluateEgress` holds a {@link DeployPosture}, derived from
 * `config.ai` alone; the report holds a `ReportPosture`, which adds two fields that need
 * a container lookup. Typing the parameter as the wider shape would force the gate to
 * fabricate those two fields at request time, and `types.ts`'s own docblock forbids
 * exactly that in exactly those words: a field that is false because nobody looked is
 * indistinguishable from a field that is false because the thing is missing, which is
 * the R6 shape this whole rebuild is named after. So the report-only half arrives as its
 * own nullable parameter, symmetric to `facts`, and the one decider of the fourteen that
 * reads it has `undecidable` as a WRITTEN arm. The mechanism G3 chose for `facts` is the
 * mechanism, applied in the other direction; what changed is the arity, not the idea.
 *
 * Totality is a requirement rather than a nicety, carried over from the evaluator this
 * table absorbs. A throw here surfaces as a 500 on a path whose entire job is to refuse
 * cleanly, so every arm reads its parameters defensively and a requirement it cannot
 * make sense of REFUSES rather than passes.
 */

/** What one decider answers. `undecidable` is not a refusal and must never render as one. */
export type CapabilityVerdict =
  | { readonly kind: 'holds'; readonly evidence: string }
  | { readonly kind: 'refused'; readonly reason: string; readonly evidence: string }
  | { readonly kind: 'undecidable'; readonly evidence: string }

/**
 * One judge.
 *
 * `facts` is null off the request path, where no egress is being judged. `report` is
 * null ON the request path, where the two fields it carries have not been looked up. A
 * decider that needs either says `undecidable` in a written arm rather than guessing.
 */
export type Decider = (
  params: Readonly<Record<string, unknown>>,
  posture: DeployPosture,
  facts: EgressFacts | null,
  report: ReportOnlyPosture | null
) => CapabilityVerdict

/** Read a string list parameter, or undefined when it is absent or malformed. */
function stringList(params: Readonly<Record<string, unknown>>, key: string): string[] | undefined {
  const raw = params[key]
  if (!Array.isArray(raw)) return undefined
  if (!raw.every((v) => typeof v === 'string')) return undefined
  return raw as string[]
}

/**
 * What each DLP action actually promises, as the clause a verdict prints.
 *
 * A `Record` over the action vocabulary and not three inline strings, which is what G2
 * asks for when it keys the sentences on the closed array: a fourth member of
 * `AI_DLP_ACTIONS` is a missing-key compile error here, so it cannot arrive carrying a
 * sentence written for one of the other three. The keys are also the vocabulary AS A
 * VALUE, which is the one way this file can have it: `compliance/` may not import
 * `config/` for a value, and the compiler holds `Object.keys` of this table equal to
 * `AiDlpAction` in both directions, totally by the index signature and exclusively by
 * the excess-property check on the literal.
 *
 * The clauses say what the client receives, because that is what an obligation about
 * output is written about, and `observe` is the one worth spelling out: it is the member
 * a detector list could not distinguish from enforcement.
 */
const DLP_ACTION_EVIDENCE: Record<AiDlpAction, string> = {
  block: 'a match aborts the stream, so the matched text never reaches the client',
  mask:
    'a match is replaced with a fixed marker before the bytes ship, so the answer is ' +
    'delivered and the match is not',
  observe:
    'a match is counted and DELIVERED: nothing is withheld from the client, which is the ' +
    'documented rollout mode for measuring false positives before anything is enforced',
}

/** The sentence a decider gives when the request facts it needs are not on this path. */
const NO_REQUEST =
  'This capability is decided against the facts of one egress (its provider, model and endpoint), ' +
  'and a report is not an egress. It is enforced on every request instead, which is where those ' +
  'facts exist.'

/**
 * The table.
 *
 * Keyed by {@link DecidedCapabilityId} rather than by `string`, so adding an id to that
 * union without writing its decider is a missing-key compile error, and writing a
 * decider for an id the union does not carry is an excess-property one. The set equality
 * between these keys and the manifest ids carrying `decidedBy: 'library'` is held in both
 * directions by `check-ai-invariant-12` rule 3, by source scan, because `npm run check`
 * runs guards as plain node and `AI_CAPABILITY_MANIFEST` is not `as const`.
 */
export const CAPABILITY_DECIDERS: Record<DecidedCapabilityId, Decider> = {
  'egress.provider.allowlist': (params, _posture, facts) => {
    const providers = stringList(params, 'providers')
    if (!providers) {
      return {
        kind: 'refused',
        reason: 'malformed_providers',
        evidence: 'The obligation names no readable provider list, so no egress can satisfy it.',
      }
    }
    if (!facts) return { kind: 'undecidable', evidence: NO_REQUEST }
    return providers.includes(facts.provider)
      ? {
          kind: 'holds',
          evidence: `The selected provider ${facts.provider} is named in the obligation's list.`,
        }
      : {
          kind: 'refused',
          reason: 'provider_not_permitted',
          evidence: `The selected provider ${facts.provider} is not named in the obligation's list.`,
        }
  },

  'egress.provider.local_only': (_params, _posture, facts) => {
    if (!facts) return { kind: 'undecidable', evidence: NO_REQUEST }
    return facts.endpointIsLoopback
      ? {
          kind: 'holds',
          evidence: 'The effective endpoint is loopback, so no prompt or document leaves the host.',
        }
      : {
          kind: 'refused',
          reason: 'remote_endpoint',
          evidence: 'The effective endpoint is not loopback, so the egress leaves the host.',
        }
  },

  'egress.model.pinned': (params, _posture, facts) => {
    const models = stringList(params, 'models')
    if (!models) {
      return {
        kind: 'refused',
        reason: 'malformed_models',
        evidence: 'The obligation names no readable model list, so no egress can satisfy it.',
      }
    }
    if (!facts) return { kind: 'undecidable', evidence: NO_REQUEST }
    // An embedding egress carries no model, and a rule about which model may be used
    // cannot be satisfied by a request that names none. Refusing is the honest read:
    // the alternative is a profile that silently stops applying to half the traffic.
    if (facts.model === null) {
      return {
        kind: 'refused',
        reason: 'model_unknown',
        evidence:
          'This egress names no model, so a rule about which models are permitted cannot be ' +
          'satisfied by it.',
      }
    }
    return models.includes(facts.model)
      ? {
          kind: 'holds',
          evidence: `The requested model ${facts.model} is named in the obligation's list.`,
        }
      : {
          kind: 'refused',
          reason: 'model_not_permitted',
          evidence: `The requested model ${facts.model} is not named in the obligation's list.`,
        }
  },

  'audit.chain': (_params, posture) =>
    posture.auditChain
      ? {
          kind: 'holds',
          evidence:
            'Every AI operation is appended to a hash-linked chain in the backoffice schema, ' +
            'fail-closed: a chain write that cannot commit refuses the request rather than losing the record.',
        }
      : {
          kind: 'refused',
          reason: 'audit_chain_off',
          evidence: 'config.ai.audit.enabled is false, so no AI operation is recorded.',
        },

  'output.dlp': (params, posture) => {
    const dlp = posture.outputDlp
    if (dlp.kind === 'off') {
      return {
        kind: 'refused',
        reason: 'output_dlp_off',
        evidence:
          'config.ai.outputDlp names no detector, so output is bounded in size but not inspected.',
      }
    }
    const required = params.detectors === undefined ? [] : stringList(params, 'detectors')
    if (!required) {
      return {
        kind: 'refused',
        reason: 'malformed_detectors',
        evidence: 'The obligation names no readable detector list, so no posture can satisfy it.',
      }
    }
    const missing = required.filter((d) => !dlp.detectors.includes(d))
    if (missing.length > 0) {
      return {
        kind: 'refused',
        reason: 'output_dlp_detector_missing',
        evidence:
          `Output inspection runs with detectors: ${dlp.detectors.join(', ')}, but this obligation ` +
          `requires ${missing.join(', ')}, which ${missing.length === 1 ? 'is' : 'are'} not enabled.`,
      }
    }
    const action = params.action
    if (action !== undefined) {
      if (typeof action !== 'string' || !Object.hasOwn(DLP_ACTION_EVIDENCE, action)) {
        return {
          kind: 'refused',
          reason: 'malformed_action',
          evidence:
            `The obligation's action parameter is not one of ` +
            `${Object.keys(DLP_ACTION_EVIDENCE).join(', ')}, so no posture can satisfy it.`,
        }
      }
      // Equality, not a ranking, and the limit is real rather than an oversight. `mask`
      // and `block` are different promises and not two degrees of one: masking delivers
      // the answer without the match, blocking delivers no answer at all, so a rule
      // written for one is not satisfied by the other. An obligation that would accept
      // either has to name one today, which `capabilities.ts` says in the parameter's
      // own description. What this refuses is the case the parameter exists for:
      // `observe` reads as inspecting and ships every match to the client.
      if (action !== dlp.action) {
        return {
          kind: 'refused',
          reason: 'output_dlp_action_not_taken',
          evidence:
            `This obligation requires a match to ${action}, and config.ai.outputDlp.onMatch ` +
            `resolves to ${dlp.action}, where ${DLP_ACTION_EVIDENCE[dlp.action]}.`,
        }
      }
    }
    return {
      kind: 'holds',
      evidence:
        `Output inspection runs across the fragment seam with detectors: ` +
        `${dlp.detectors.join(', ')}, and ${DLP_ACTION_EVIDENCE[dlp.action]}.`,
    }
  },

  // The one capability whose two directions are both legitimate, so its parameter
  // says which. A profile requiring 'inspected' refuses every egress on a deployment
  // that exempts extraction bodies, exactly as requiring `audit.chain` refuses every
  // egress on a deployment with the chain off: the posture is a property of the
  // deployment, so it is non-compliant while it is up, not while it is extracting.
  'extraction.body.dlp': (params, posture) => {
    const mode = typeof params.mode === 'string' ? params.mode : undefined
    if (mode !== 'exempt' && mode !== 'inspected') {
      return {
        kind: 'refused',
        reason: 'malformed_mode',
        evidence:
          "The obligation's mode parameter is neither 'exempt' nor 'inspected', so no posture " +
          'can satisfy it.',
      }
    }
    const inspected = posture.extractionBodyInspected
    if (mode === 'inspected') {
      return inspected
        ? {
            kind: 'holds',
            evidence:
              'The output detectors run over the body of a structured extraction, which this ' +
              'obligation requires.',
          }
        : {
            kind: 'refused',
            reason: 'extraction_body_not_inspected',
            evidence:
              'No output detector runs over the body of a structured extraction, and this ' +
              'obligation requires that one does. Both halves are needed and either can be the ' +
              'missing one: config.ai.extract.inspectBody must be true, and ' +
              'config.ai.outputDlp.detectors must name at least one detector, because the gate ' +
              'composes no inspector for an empty list however the flag is set.',
          }
    }
    return inspected
      ? {
          kind: 'refused',
          reason: 'extraction_body_inspected',
          evidence:
            'config.ai.extract.inspectBody is true and output detectors are configured, so they ' +
            'run over an extraction body, and this obligation requires that they leave it alone.',
        }
      : {
          kind: 'holds',
          evidence:
            'The output detectors leave the body of a structured extraction alone, which this ' +
            'obligation requires.',
        }
  },

  'input.classifier': (_params, posture) =>
    posture.inputClassifier
      ? {
          kind: 'holds',
          evidence:
            'A host classifier inspects request input before any spend. It is defence in depth: ' +
            'the structural role separation and the tenant-pure context remain the isolation control.',
        }
      : {
          kind: 'refused',
          reason: 'input_classifier_off',
          evidence:
            'No input classifier is wired, so only the structural boundary constrains request input.',
        },

  // The only decider of the fourteen that reads the report-only half, which is why that
  // half is a parameter and why this arm is written rather than implied. Three states,
  // not two, and the middle one is the point: a registered destination means rows were
  // handed to something best-effort with no receipt; a lag of 0 means every committed
  // row is confirmed elsewhere under a stored receipt. Reporting both as a flat "holds"
  // would let the weaker posture borrow the stronger one's sentence, which is exactly
  // what an attestation must never do.
  'audit.replication.offsite': (_params, _posture, _facts, report) => {
    if (!report) {
      return {
        kind: 'undecidable',
        evidence:
          'Whether committed audit rows are confirmed off-site is a database fact that needs a ' +
          'container lookup, and it is not read on the request path. The report reads it.',
      }
    }
    // THE THIRD ARM IS WHY THIS IS A UNION AND NOT A NUMBER. `replicationLag === 0` used to be
    // the `holds` arm, and `Math.max(0, headSeq - replicatedSeq)` produced 0 for a mark ABOVE the
    // surviving head: rows a stored receipt claims are off-site, gone from this database. So the
    // strongest sentence in the matrix was reachable from the state the matrix most needs to
    // refuse. An attestation is a worse place for that than a gauge, because somebody signs it.
    //
    // AND BOTH FACTS ARE READINGS SINCE D7-I1, so this is the first version of this decider that
    // can tell "nothing is off-site" from "this report did not look". The order is unchanged: a
    // measured standing decides, and the best-effort fan-out is what answers when no sink is
    // configured.
    const replication = report.replication
    if (replication.kind === 'measured') {
      const standing = replication.standing
      switch (standing.kind) {
        case 'current':
          return {
            kind: 'holds',
            evidence:
              'Every committed audit row is confirmed off-site by tenant:ai:audit:replicate, in ' +
              'chain order and byte-identical to the export, under a receipt stored with the ' +
              'high-water mark, and no mark sits above its chain head. The off-site copy ' +
              're-verifies under the same chain walk.',
          }
        case 'behind':
          return {
            kind: 'refused',
            reason: 'audit_replication_behind',
            evidence:
              `A replication sink is configured but ${standing.rows} row(s) are not ` +
              'confirmed off-site, so those rows exist only in this database. The replication run ' +
              'is either failing or not scheduled often enough.',
          }
        case 'above_head':
          return {
            kind: 'refused',
            reason: 'audit_replication_above_head',
            evidence:
              `A replication mark stands ${standing.excess} row(s) ABOVE the surviving chain ` +
              'head, so rows confirmed off-site under a stored receipt are no longer in this ' +
              'database. This control cannot hold on a deployment that cannot show its own ' +
              'chain: the off-site copy is the evidence, and whether it is intact is a question ' +
              'for a re-walk of the exported segment rather than for this report.',
          }
      }
    }
    const destination = report.offsiteReplication
    if (destination.kind === 'registered') {
      return {
        kind: 'holds',
        evidence:
          `${destination.count} audit destination(s) are registered, so each committed row is ` +
          'fanned out to an operator-owned sink after the canonical commit. Best-effort and ' +
          'unreceipted: it does not record how far it got, so it cannot state which rows are ' +
          'off-box. config.ai.audit.replication.sink plus tenant:ai:audit:replicate can.',
      }
    }
    if (destination.kind === 'none') {
      return {
        kind: 'refused',
        reason: 'audit_replication_absent',
        evidence:
          'No audit destination is registered and no replication sink is configured, so the ' +
          'chain exists only in this database.',
      }
    }
    // FAIL-HONEST, AND IT IS THE ARM THE LITERAL `false` MADE UNREACHABLE. Neither fact was
    // looked up, so this report asserts neither: `undecidable` renders as `info` carrying the
    // detail the caller wrote, which is a true and visibly deficient sentence in a document
    // somebody signs. The shipped code said "no confirmed off-site copy" here, which is a claim
    // about the deployment that nobody had checked.
    return {
      kind: 'undecidable',
      evidence: `${destination.detail}. ${replication.detail}.`,
    }
  },

  'training.optout': (_params, posture) =>
    posture.residencyPinned
      ? {
          kind: 'holds',
          evidence:
            'A per-tenant residency posture is wired and enforced before any spend, pinning which ' +
            'providers and embedding backends a tenant may reach.',
        }
      : {
          kind: 'refused',
          reason: 'residency_not_pinned',
          evidence:
            'config.ai.residency is not set, so egress is constrained only by the deploy-wide provider allow-list.',
        },

  'telemetry.content_free': () => ({
    kind: 'holds',
    evidence:
      'Span names, span attribute keys and metric names are drawn from closed vocabularies declared in ' +
      'this package, and a structural guard rejects any addition outside them, so no prompt, completion, ' +
      'retrieved document or tool argument can reach telemetry.',
  }),

  'erasure.tenant': () => ({
    kind: 'holds',
    evidence:
      'tenant:ai:purge --tenant erases conversation memory, companion device sessions, the response ' +
      'cache and embeddings for a tenant, and an auto-purge clears the Redis-resident data (memory, ' +
      'companion sessions and the cache epoch) when a tenant is destroyed or anonymized.',
  }),

  'erasure.principal': () => ({
    kind: 'holds',
    evidence:
      "tenant:ai:purge --principal erases one end user's memory sessions, their companion device " +
      'sessions and the embeddings they ingested.',
  }),

  'erasure.source': (_params, posture) =>
    posture.embeddingsConfigured
      ? {
          kind: 'holds',
          evidence:
            'tenant:ai:purge --source erases one ingested document from the corpus without touching the rest.',
        }
      : {
          kind: 'undecidable',
          evidence:
            'No embedding backend is configured, so there is no ingested corpus to erase from.',
        },

  'provenance.sources': (_params, posture) =>
    posture.embeddingsConfigured
      ? {
          kind: 'holds',
          evidence:
            'A retrieval-grounded answer emits a bounded, content-free provenance frame naming the sources ' +
            'it drew on, ahead of the first model fragment.',
        }
      : {
          kind: 'undecidable',
          evidence: 'No embedding backend is configured, so no answer is retrieval-grounded.',
        },
}

/**
 * Every id this table decides, for `check-ai-invariant-12` and its spec.
 *
 * `Object.keys` over a `Record` keyed by a closed union, so it cannot drift from the
 * table it is derived from, only from the manifest, which is the drift rule 3 holds.
 */
export const DECIDED_CAPABILITIES: readonly DecidedCapabilityId[] = Object.keys(
  CAPABILITY_DECIDERS
) as DecidedCapabilityId[]
