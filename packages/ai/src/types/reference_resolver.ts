/**
 * The host seam that says whether a reference the model emitted actually exists.
 *
 * An extraction reads an identifier off a document: an invoice names a purchase
 * order, a claim names a policy, a booking names a vehicle. The model is good at
 * finding the string and has no way whatsoever to know whether the thing it names
 * is real. Left alone, a plausible identifier that belongs to nobody flows into a
 * host's system looking exactly like a correct one, and the failure surfaces
 * downstream where nothing remembers a model was involved.
 *
 * This is decidable, which is the whole reason it ships. It passes the same
 * admission test the five DLP detectors passed and PHI detection failed: the host
 * either has that row or does not. Scoring how likely an answer is to be
 * hallucinated is NOT decidable, was rejected on purpose, and stays rejected.
 *
 * The seam is deliberately per-reference rather than per-batch. The satellite owns
 * the fan-out, because the bounds that make this safe are the satellite's job: a
 * host handed the whole list would be the one deciding how much concurrency to
 * point at its own database, and the first person to write `Promise.all` there
 * turns one extraction into a burst against the repository.
 *
 * Versioned and run under a deadline, like every host callback this package runs.
 */

/**
 * The contract version this seam is at. A host declares it to opt into the compat
 * check, and `assertAiConfig` aborts the boot on a version newer than this one:
 * better not to start than to start reading half of a seam. It is declared as a
 * property on the resolver itself rather than as a config key, because the seam is
 * a bare function and inventing an object wrapper to carry one number would make
 * every host write more to say nothing.
 */
export const REFERENCE_RESOLVER_CONTRACT_VERSION = 1

/** One reference read out of a validated answer. */
export interface AIReference {
  /**
   * The dotted path in the DECLARED schema the value was read from, array levels
   * written `[]`. Host vocabulary, so it is safe to log and stable to switch on.
   */
  readonly path: string
  /**
   * What kind of thing this is, exactly as the schema's `x-ref` declared it. The
   * library never interprets it: it is how a host tells a purchase order from a
   * policy number without pattern-matching the path.
   */
  readonly kind: string
  /**
   * The value the model answered with. Untrusted: it is a string of the declared
   * length, and nothing else about it has been established.
   */
  readonly value: string
}

/** What a resolver is given besides the reference itself. */
export interface AIReferenceContext {
  /** The tenant this extraction ran for. A lookup that ignores it is a cross-tenant read. */
  readonly tenantId: string
  /** The extraction schema, by name, so one resolver can serve several. */
  readonly schemaName: string
  /**
   * The composed abort. It fires on the reference deadline and on client
   * disconnect. A resolver that queries a database should pass it down: the
   * deadline is enforced by racing it either way, but a query nobody cancelled
   * keeps running against the host's own pool long after the request is gone.
   */
  readonly signal: AbortSignal
}

/**
 * The seam itself: does this reference exist, for this tenant?
 *
 * `true` resolves it and `false` refuses it. Refusing is a typed refusal of the
 * whole extraction (`reference_unresolved`), never a footnote on an answer that
 * ships anyway, because an answer whose identifiers do not exist is not a
 * partially good answer, it is one nobody can act on.
 *
 * Throwing or overrunning the deadline is NOT a refusal of the reference. It is
 * the host's own rail failing, and it surfaces as `reference_check_unavailable`
 * (503, retryable) so an operator reading it goes looking at their lookup rather
 * than at the model. Both are fail-closed: neither one lets the answer through.
 */
export interface AIReferenceResolver {
  /** `true` if this tenant has the thing the reference names, `false` if it does not. */
  (reference: AIReference, context: AIReferenceContext): boolean | Promise<boolean>
  /**
   * The revision of this contract the resolver was written against, when it says.
   * Optional, and absent is the pre-versioning shape rather than an error; a
   * version NEWER than {@link REFERENCE_RESOLVER_CONTRACT_VERSION} aborts the boot.
   */
  contractVersion?: number
}
