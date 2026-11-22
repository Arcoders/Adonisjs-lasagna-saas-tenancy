import { AI_DERIVATION_TRACE_MAX_CHARS, AI_DERIVATION_TRACE_VERSION } from '../config/constants.js'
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

/** One identifier the answer carried and whether the host found it. */
export interface DerivationReference {
  readonly path: string
  readonly kind: string
  readonly resolved: boolean
}

/** The whole trace, as it is persisted. */
export interface DerivationTrace {
  /** Its own version, so a reader in five years knows which shape it is holding. */
  readonly v: number
  readonly fields: readonly DerivationField[]
  readonly rules: readonly DerivationRule[]
  readonly references: readonly DerivationReference[]
  /** The review rules that fired, by name. Never the sentence they rendered. */
  readonly review: readonly string[]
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
  readonly references: readonly DerivationReference[]
  readonly review: readonly string[]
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
    references: input.references.map((reference) => ({
      path: reference.path,
      kind: reference.kind,
      resolved: reference.resolved,
    })),
    review: [...input.review],
  }

  if (
    trace.fields.length === 0 &&
    trace.rules.length === 0 &&
    trace.references.length === 0 &&
    trace.review.length === 0
  ) {
    return null
  }

  const serialized = JSON.stringify(trace)
  return serialized.length > AI_DERIVATION_TRACE_MAX_CHARS ? null : serialized
}
