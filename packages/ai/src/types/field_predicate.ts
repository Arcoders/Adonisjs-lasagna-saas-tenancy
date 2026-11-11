/**
 * The host seam that says whether an extracted object is internally consistent.
 *
 * Validation answers a different question from this one. A schema says the answer
 * has a `total` and three `lines`, each a string of the right shape; it cannot say
 * that the lines add up to the total, that the VAT matches the rate, or that the
 * delivery date is not before the order date. Those are the checks a human doing
 * this by hand performs first, and they are the ones that catch a model that read
 * a 3 as an 8: the shape survives, the arithmetic does not.
 *
 * The satellite does not know what a total is and never will. What it knows is how
 * to run somebody else's rule inside the gate: in declaration order, under one
 * deadline, failing closed when the rule blocks, and recording which rules ran so
 * the answer is not merely refused but explained.
 *
 * Same admission test as the reference resolver next door, and it passes for the
 * same reason: a predicate is DECIDABLE. The host either has a rule that holds or
 * one that does not. Scoring how likely an answer is to be hallucinated remains out
 * of scope on purpose.
 */

/** The contract version this seam is at. A host declares it to opt into the compat check. */
export const FIELD_PREDICATE_CONTRACT_VERSION = 1

/** What a predicate is given besides the object itself. */
export interface AIFieldPredicateContext {
  /** The tenant this extraction ran for. */
  readonly tenantId: string
  /** The extraction schema, by name, so one predicate can serve several. */
  readonly schemaName: string
  /**
   * The composed abort. It fires on the predicate deadline and on client
   * disconnect. A rule that only does arithmetic can ignore it; one that consults
   * anything should pass it down, because the deadline is enforced by racing it
   * either way and a query nobody cancelled outlives the request.
   */
  readonly signal: AbortSignal
}

/**
 * The rule itself. `true` holds, `false` does not.
 *
 * The object handed over is the VALIDATED answer, so a rule may read its declared
 * fields without checking they exist. It is a fresh structure this package owns, so
 * mutating it changes nothing anybody reads: a predicate is a question, not a
 * repair, and repairing an answer here would put the model's arithmetic and the
 * host's into one field with no record of which won.
 */
export type AIFieldPredicateCheck = (
  value: Record<string, unknown>,
  context: AIFieldPredicateContext
) => boolean | Promise<boolean>

/** One host rule over a whole extracted object. */
export interface AIFieldPredicate {
  /**
   * Stable id for this rule, in the host's own vocabulary. It is what the refusal
   * names, what the guard metadata carries and what the audit note records, so it
   * should read like something an operator can act on: `lines-sum-to-total`, not
   * `check3`.
   */
  readonly name: string
  /**
   * What a failing rule does. `block` refuses the whole extraction; `warn` lets the
   * answer through and records that the rule failed.
   *
   * Required rather than defaulted, and that is deliberate. A default would have to
   * be one of the two, and both are wrong to assume: defaulting to `warn` ships a
   * rule the author believed was enforced, and defaulting to `block` turns a rule
   * somebody added to observe into an outage. Writing it out costs one word and
   * removes the question.
   */
  readonly onFail: 'block' | 'warn'
  /**
   * Which extraction schemas this rule applies to. Absent means every one of them,
   * which is the right default for a rule like "no field may be the literal string
   * undefined" and the wrong one for anything arithmetic, so most hosts will name
   * theirs.
   */
  readonly schemas?: readonly string[]
  /** The rule. See {@link AIFieldPredicateCheck}. */
  readonly check: AIFieldPredicateCheck
  /**
   * The revision of this contract the rule was written against, when it says.
   * Optional; a version newer than {@link FIELD_PREDICATE_CONTRACT_VERSION} aborts
   * the boot rather than running half a seam.
   */
  readonly contractVersion?: number
}
