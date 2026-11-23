import { AI_DERIVATION_TRACE_MAX_CHARS, AI_DERIVATION_TRACE_VERSION } from '../config/constants.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type { ExtractedFieldNote } from './extract_audit.js'
import type { PredicateAnswer, PredicateOutcome } from './field_predicates.js'
import type { ResolvedReference } from './reference_gate.js'

/**
 * How an extracted object came to be what it is, in a form that cannot describe what
 * it says.
 *
 * The professional input this plan drew on proposed keeping the raw model output "for
 * forensics", and that is precisely the suggestion this module exists to refuse. A
 * trail that stores the answer is not an audit trail, it is a second copy of the
 * documents, inheriting every retention obligation the original has and none of its
 * access controls. What an auditor actually asks is answerable without it: which
 * fields were filled, how sure anything was, which rules were applied and which
 * identifiers were checked.
 *
 * The value-free property is structural rather than a rule somebody follows, exactly
 * as it is for the field notes next door:
 *
 *  - Every `path` comes from the HOST'S SCHEMA, walked before the document arrives.
 *  - Every rule `name` and every review `rule` comes from the host's own config.
 *  - Every `kind` is the host's word for what a marked field refers to.
 *  - Everything else is a boolean or a number.
 *
 * There is no field a tenant's data could travel in, and
 * `security_derivation_trace_value_free.spec.ts` fails the build if one is added.
 *
 * The review summaries are deliberately NOT here, and that is the one place where a
 * reader might expect them. A summary is host prose written about one specific
 * document, so `Invoice F-1 for 14500.00 needs approval` is exactly the kind of string
 * this trail must never keep. The rule NAME says which threshold was crossed, which is
 * the auditable fact; the sentence was for the person deciding, and it belongs to that
 * moment rather than to the record.
 */

/** Whether the gate did anything worth recording on its own. */
function spoke(output: DerivationOutput): boolean {
  return (
    output.redactions > 0 ||
    output.dlpBlocked ||
    output.diverged ||
    Object.keys(output.dlpMatches).length > 0
  )
}

/** A gate that did nothing, which is what a deployment with no detectors and no hook has. */
const EMPTY_OUTPUT: DerivationOutput = {
  redactions: 0,
  dlpMatches: {},
  dlpBlocked: false,
  diverged: false,
}

/**
 * The longest trace a deployment's own declarations can produce, in characters.
 *
 * AN EXACT UPPER BOUND AND NOT AN ESTIMATE, which is where this parts company with
 * the review that read it as one, and the reason is that every varying term is
 * either host-authored and known at boot or a bounded primitive. `fields` is one
 * entry per compiled LEAF, `rules` and `review` are one per declared rule,
 * `references` are capped by `settings.maxReferences`, and the only strings are
 * paths and names the host wrote. Nothing model-authored enters the trace at all,
 * which is the property the whole module exists for.
 *
 * So this is arithmetic over declarations rather than a serialized sample. It is
 * deliberately NOT `JSON.stringify` of a representative trace: a representative
 * trace is a guess about which paths are longest, and the wording "serialize a
 * representative trace" in the first design is what invited the estimate reading.
 *
 * It overcounts in one direction on purpose: `JSON.stringify` escapes a quote or a
 * backslash in a host-authored path to two characters, so each string is charged
 * twice its length plus its quotes and separator. A host whose paths contain no
 * quotes pays for an envelope it does not use, which is the correct direction for a
 * bound that refuses a boot.
 */
export function traceWorstCaseChars(input: {
  /** Leaf paths of every declared schema, longest first or in any order. */
  readonly fieldPaths: readonly string[]
  readonly ruleNames: readonly string[]
  readonly reviewRuleNames: readonly string[]
  /** `settings.maxReferences`: the most identifiers one answer may carry. */
  readonly maxReferences: number
  /** The longest `x-ref` kind any declared schema names. */
  readonly longestReferenceKind: number
}): number {
  // Each string is charged twice its length, for the worst case where every
  // character is one JSON escapes, plus the two quotes and a separator.
  const quoted = (length: number): number => length * 2 + 3
  const fields = input.fieldPaths.reduce(
    // `{"path":…,"answered":false,"confidence":-1.7976931348623157e+308}` and a comma.
    (total, path) => total + quoted(path.length) + 70,
    0
  )
  const rules = input.ruleNames.reduce(
    // `{"name":…,"onFail":"block","verdict":"no_answer"}` and a comma.
    (total, name) => total + quoted(name.length) + 52,
    0
  )
  const review = input.reviewRuleNames.reduce((total, name) => total + quoted(name.length) + 1, 0)
  // A reference is a path and a kind, and the path is a schema leaf, so it is
  // charged at the LONGEST leaf rather than at its own: which leaves carry `x-ref`
  // is host-authored, and charging each at the longest is the direction a boot
  // refusal has to err in.
  const longestPath = input.fieldPaths.reduce((longest, p) => Math.max(longest, p.length), 0)
  const references =
    input.maxReferences * (quoted(longestPath) + quoted(input.longestReferenceKind) + 40)
  // `{"v":N,"fields":[],"rules":[],"references":[],"review":[]}`.
  return 64 + fields + rules + review + references
}

/** One field of the declared schema and what became of it. */
export interface DerivationField {
  readonly path: string
  readonly answered: boolean
  readonly confidence: number | null
}

/** One cross-field rule that ran. */
export interface DerivationRule {
  readonly name: string
  readonly onFail: 'block' | 'warn'
  /**
   * What the rule said, and it FOLLOWS the field it is copied from rather than
   * flattening it back to a boolean here.
   *
   * This is the field the rename exists for. The trace is append-only and is what a
   * person reads when they are asked why an answer was let through, so recording
   * `held: false` for a rule that never answered put a statement in a durable
   * record that nobody had made: on an `onFail: 'warn'` rule the answer shipped
   * carrying it, and the rule's author would have read it as their comparison
   * having been evaluated and come out false.
   */
  readonly verdict: PredicateAnswer
}

/**
 * What the output gate did on the way out, as counts and booleans.
 *
 * X1's clause (c). These three figures were BUILT on every extraction and read by
 * nobody: `#fragmentGate` created a `RedactionStats`, an `OutputWindowStats` and a
 * `DlpStats` per call and dropped all three on the floor, which is the shape
 * `01-diagnosis.md` calls R4, a control that is resolved, validated, documented and
 * then read by no one. Sixty per cent of the old core's defects are that shape or
 * its sibling.
 *
 * They belong HERE and not on a new audit column, which is the cheaper answer and
 * also the truer one: the trace is already the record of how an answer came to be,
 * and "a detector matched twice and the host's hook masked one span" is exactly
 * that. It needs no migration and no change to a published sink, and it inherits
 * the property that makes this record safe to keep: every field is a count or a
 * boolean, so there is nothing a tenant's data could travel in. The detector NAMES
 * are the host's own vocabulary, on the same footing as a rule name.
 *
 * `diverged` is the one worth reading twice. It means an inspector rewrote part of
 * a window that had already gone to the socket, so the stream aborted rather than
 * deliver half a secret masked and half of it not. On a one-shot nothing has gone
 * to a socket, so it reports what the window would have refused.
 */
export interface DerivationOutput {
  /** Spans the host's `redactOutput` hook rewrote or refused. */
  readonly redactions: number
  /** Detector name to span count, for the detectors that fired. Host vocabulary. */
  readonly dlpMatches: Readonly<Record<string, number>>
  /** True when a match aborted the answer (`onMatch: 'block'`). */
  readonly dlpBlocked: boolean
  /** True when an inspector rewrote already-committed bytes. See the docblock. */
  readonly diverged: boolean
}

/** One identifier the answer carried and whether the host found it. */
export interface DerivationReference {
  readonly path: string
  readonly kind: string
  readonly resolved: boolean
  /**
   * How the entry was settled. X7(d), and it is why `resolved` alone was not enough.
   *
   * `resolved: false` could only ever have meant "the host said no", because a reference that
   * did not resolve refuses the whole answer and there is no trace to write. An identifier the
   * model answered EMPTY on an optional field settles without the host being asked at all, and
   * recording that as `resolved: false` would say the host denied something nobody asked it
   * about. A reader of this trace is a person being told why an answer shipped, so the
   * difference between "looked up and confirmed" and "left blank, never looked up" is the whole
   * value of the row.
   */
  readonly how: 'resolved' | 'present_empty'
}

/** Why a reference list is as long as it is. X7(d). See {@link ReferenceAccount}. */
export const REFERENCE_ACCOUNT_STATUSES = ['no_resolver', 'nothing_declared', 'checked'] as const

export type ReferenceAccountStatus = (typeof REFERENCE_ACCOUNT_STATUSES)[number]

/**
 * What the reference check did, with its reason REQUIRED at construction.
 *
 * X7(d). `#checkReferences` answered `readonly DerivationReference[]` and opened with
 * `if (resolver === undefined) return []`, so an empty list meant three unrelated things and
 * nothing downstream could tell them apart: this deployment wires no resolver at all, the schema
 * declares no `x-ref` field, or the check ran over references and settled every one. The first is
 * a deployment that has never looked anything up, which is the one a reader most wants to know
 * about, and it looked exactly like the third.
 *
 * `status` is what makes them distinct, and making it REQUIRED is the whole mechanism: `return []`
 * stops satisfying the return type, so each exit has to say which it is. There is deliberately no
 * brand, unlike `AdmittedTask`: the shape is produced in one method and read in one, so a brand
 * would be a device with no argument behind it. What the type buys is that a fourth exit cannot be
 * added without a word for it.
 *
 * It lives HERE rather than in `reference_gate.ts` because this module already imports that one,
 * and an account is a statement about the record this module owns.
 */
export interface ReferenceAccount {
  readonly status: ReferenceAccountStatus
  readonly references: readonly DerivationReference[]
}

/** The whole trace, as it is persisted. */
export interface DerivationTrace {
  /** Its own version, so a reader in five years knows which shape it is holding. */
  readonly v: number
  readonly fields: readonly DerivationField[]
  readonly rules: readonly DerivationRule[]
  /** Why {@link references} is as long as it is. X7(d). A word, never a count. */
  readonly referenceCheck: ReferenceAccountStatus
  readonly references: readonly DerivationReference[]
  /** The review rules that fired, by name. Never the sentence they rendered. */
  readonly review: readonly string[]
  /** What the output gate did on the way out. See {@link DerivationOutput}. */
  readonly output: DerivationOutput
}

/**
 * Build the trace and serialize it, or return null when there is nothing to say.
 *
 * Bounded, and the bound is a refusal rather than a truncation. Half a trace is worse
 * than none: it reads as a complete account of an extraction while silently omitting
 * the rule that mattered, and nobody reading it later can tell. A schema wide enough
 * to overrun this has an operator-visible answer (declare fewer fields, or accept that
 * this deployment does not keep per-field derivation), and a row that says `null` is
 * honest about having no account rather than confident about a partial one.
 */
export function buildDerivationTrace(input: {
  readonly fields: readonly ExtractedFieldNote[]
  readonly rules: readonly PredicateOutcome[]
  /**
   * The reference check and WHY its list is as long as it is. X7(d).
   *
   * It takes the whole {@link ReferenceAccount} rather than the array, because the status is
   * the half that was missing: an empty list used to mean "no resolver wired", "nothing
   * declared" or "checked and all settled", and the record said the same thing for all three.
   * Taking the array would leave the status produced and read by nobody, which is the R4 shape
   * this very invariant is about.
   */
  readonly references: ReferenceAccount
  readonly review: readonly string[]
  /**
   * What the gate did, which used to be built and dropped. Optional because this
   * function is pure and several specs call it bare; absent reads as a gate that
   * did nothing, which is the truthful default for a deployment with no detectors
   * and no hook.
   */
  readonly output?: DerivationOutput | undefined
  /**
   * Whose extraction this is, for the guard event when the trace is DROPPED.
   *
   * Optional, because this function is pure and several specs call it bare, and the
   * event carries the tenant only when a caller knew one. It is not written into the
   * trace: a tenant id is not part of how an answer came to be, and the row the
   * trace lands on already carries it.
   */
  readonly tenantId?: string | undefined
}): string | null {
  const trace: DerivationTrace = {
    v: AI_DERIVATION_TRACE_VERSION,
    // Copied field by field rather than spread, so a note that grows a value-carrying
    // property upstream does not silently arrive here. The spec pins the shape; this
    // is what makes the spec's job possible.
    fields: input.fields.map((note) => ({
      path: note.path,
      answered: note.answered,
      confidence: note.confidence,
    })),
    rules: input.rules.map((rule) => ({
      name: rule.name,
      onFail: rule.onFail,
      verdict: rule.verdict,
    })),
    // X7(d). The record says why the list below is as long as it is, which no reader could
    // work out from the list: a deployment that wires no resolver at all and one that
    // checked everything successfully both produced `[]`.
    referenceCheck: input.references.status,
    references: input.references.references.map((reference) => ({
      path: reference.path,
      kind: reference.kind,
      resolved: reference.resolved,
      // X7(d). Copied by name like every field above, which is the reason this list is
      // written out rather than spread: a property added upstream has to be admitted here
      // before it can reach a persisted record.
      how: reference.how,
    })),
    review: [...input.review],
    // Copied field by field like everything above it, and for the same reason: a
    // stats bag that grows a value-carrying property upstream does not silently
    // arrive here. `dlpMatches` is rebuilt from the Map rather than spread, because
    // a Map does not survive `JSON.stringify` and would have serialized as `{}`.
    output: input.output ?? EMPTY_OUTPUT,
  }

  if (
    trace.fields.length === 0 &&
    trace.rules.length === 0 &&
    trace.references.length === 0 &&
    trace.review.length === 0 &&
    // A gate that did nothing is nothing to say, so it must not on its own make an
    // otherwise-empty trace worth writing: that would turn `null`, which means "this
    // deployment keeps no per-field derivation", into a row for every extraction.
    // A gate that DID something is worth a row even with no rules declared.
    !spoke(trace.output)
  ) {
    return null
  }

  const serialized = JSON.stringify(trace)
  if (serialized.length <= AI_DERIVATION_TRACE_MAX_CHARS) return serialized

  // DROPPED, AND SAID OUT LOUD. The drop itself stays: an audit row has to exist and
  // refusing a request whose answer was computed and paid for is worse than losing
  // its explanation, which is the fail-OPEN posture `#saveDurable`'s own docblock
  // argues for one rail over. What was wrong was never the direction, it was the
  // silence. The one row anybody needed an explanation for was the one with none,
  // and nothing in the package could tell you it had happened.
  //
  // Boot refuses the configuration this is CERTAIN to happen on, through the
  // `derivation-trace` relation; this is the arm for the one where it merely can,
  // because a schema's leaf paths and a host's rule names are bounded at boot while
  // the number of references an answer carries is not.
  emitAiGuardEvent('guard.ai_derivation_trace_dropped', {
    ...(input.tenantId !== undefined ? { tenantId: input.tenantId } : {}),
    metadata: {
      chars: serialized.length,
      cap: AI_DERIVATION_TRACE_MAX_CHARS,
      fields: trace.fields.length,
      rules: trace.rules.length,
      references: trace.references.length,
    },
  })
  return null
}
