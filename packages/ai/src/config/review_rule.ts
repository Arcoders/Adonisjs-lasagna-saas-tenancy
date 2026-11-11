/**
 * The host seam that says an extracted answer needs a person to agree before it ships.
 *
 * The two seams next door answer decidable questions about the answer itself: does the
 * identifier exist, do the lines add up. This one answers a question about the
 * DEPLOYMENT'S appetite. Nothing is wrong with an invoice for two hundred thousand;
 * it is simply not a number this business posts without somebody looking, and no
 * amount of validation will ever say so. That is why it is a rule and not a check, and
 * why the satellite still does not learn what a total is: it learns how to hold an
 * answer, put a host-written sentence in front of a person, and release the answer
 * unchanged when they agree.
 *
 * `when` returns TRUE to mean "this one needs a human". It reads the right way round
 * on purpose. Folding this into the cross-field rules would have made a host write
 * `total <= 10000` to mean "review above ten thousand", and a rule whose sense is
 * inverted at the call site is one somebody eventually gets backwards. The two also
 * must not share a deadline: a cross-field rule that hangs would otherwise decide the
 * verdict for a review rule, and vice versa, and those two failures point at different
 * people.
 *
 * `summarize` is MANDATORY, and it is mandatory for the same reason a tool's
 * `summarizeArgs` is. The sentence a person reads before agreeing is the whole control.
 * If the model could author it, an instruction hidden in a document could author its
 * own approval prompt, and human review would become a rubber stamp with extra steps.
 * So the sentence is host code on the host's side of the boundary, and a summarizer
 * that throws or returns nothing refuses the extraction rather than showing somebody a
 * blank they might wave through.
 */

/** The contract version this seam is at. A host declares it to opt into the compat check. */
export const EXTRACT_REVIEW_CONTRACT_VERSION = 1

/** What a review rule is given besides the object itself. */
export interface AIExtractReviewContext {
  /** The tenant this extraction ran for. */
  readonly tenantId: string
  /** The extraction schema, by name, so one rule can serve several. */
  readonly schemaName: string
  /**
   * The composed abort. It fires on the review deadline and on client disconnect. A
   * rule that only reads the object can ignore it; one that consults a limit stored
   * somewhere should pass it down, because a query nobody cancelled outlives the
   * request.
   */
  readonly signal: AbortSignal
}

/**
 * The rule. `true` means this answer needs a person.
 *
 * The object handed over is the VALIDATED answer, and it is this package's own
 * structure, so mutating it changes nothing anybody reads. A rule is a question, not
 * an edit.
 */
export type AIExtractReviewCheck = (
  value: Record<string, unknown>,
  context: AIExtractReviewContext
) => boolean | Promise<boolean>

/**
 * The one line a person reads before agreeing, rendered by the host from the answer.
 *
 * Synchronous on purpose: it runs after the decision is already made, it must not add
 * a second place a request can hang, and a summary that needed to go and look
 * something up would be describing something other than the answer in front of it.
 * Bounded by the same ceiling a tool's argument summary is, and a throw or an empty
 * string refuses the extraction.
 */
export type AIExtractReviewSummary = (
  value: Record<string, unknown>,
  context: AIExtractReviewContext
) => string

/** One host rule about which answers a person has to see. */
export interface AIExtractReviewRule {
  /**
   * Stable id for this rule, in the host's own vocabulary. It is what the challenge
   * names, what the guard metadata carries and what the audit row records, so it
   * should read like something an operator can act on: `total-over-approval-limit`,
   * not `rule2`.
   */
  readonly name: string
  /** Does this answer need a person? See {@link AIExtractReviewCheck}. */
  readonly when: AIExtractReviewCheck
  /** The sentence they read before agreeing. See {@link AIExtractReviewSummary}. */
  readonly summarize: AIExtractReviewSummary
  /**
   * Which extraction schemas this rule applies to. Absent means every one of them.
   * Naming a schema this deployment has not declared aborts the boot, because a rule
   * pointed at a schema that does not exist never runs and never says it did not.
   */
  readonly schemas?: readonly string[]
  /**
   * The revision of this contract the rule was written against, when it says.
   * Optional; a version newer than {@link EXTRACT_REVIEW_CONTRACT_VERSION} aborts the
   * boot rather than running half a seam.
   */
  readonly contractVersion?: number
}
