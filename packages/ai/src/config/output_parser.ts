/**
 * The host seam that validates a structured answer the shipped subset checker
 * cannot express.
 *
 * The subset is deliberately small (types, required, enum, lengths, ranges,
 * items) and fail-closed: a keyword it does not implement throws rather than
 * being ignored, because a schema half-enforced is worse than one not enforced,
 * which at least nobody believes. That leaves real schemas out — a discriminated
 * union of document families, a field whose validity depends on another field —
 * and this is where they go. It is the output mirror of a tool's `parseInput`,
 * and it supersedes the subset checker for exactly the same reason: a host that
 * has a validator has one, and running ours as well would mean the host's schema
 * has to also be expressible in a subset it chose not to use.
 *
 * One thing it does NOT supersede, and cannot: the exactness rule. By the time a
 * parser is handed the value, `JSON.parse` has already turned `1234.10` into a
 * float and the cent is gone; no validator can get it back. So a field marked
 * `x-exact` is checked against the raw parsed value before any parser runs, and
 * that check is not optional.
 *
 * Versioned and run with a deadline, like every host callback this package
 * executes.
 */

/** The contract version this seam is at. A host declares it to opt into the compat check. */
export const OUTPUT_PARSER_CONTRACT_VERSION = 1

/** What the parser is asked to validate. Named options, so a field can be added later. */
export interface OutputParseRequest {
  /**
   * The model's answer, JSON-parsed and rebuilt with `__proto__`, `constructor`
   * and `prototype` dropped at every level. Untrusted in every other respect:
   * the shape is whatever the model wrote.
   */
  readonly value: unknown
  /** The extraction schema this answer was asked for, by name. */
  readonly schemaName: string
  /**
   * The composed abort. It fires on the parse deadline and on client disconnect,
   * and a parser doing anything that can notice should stop when it does.
   */
  readonly signal: AbortSignal
}

/**
 * The seam itself.
 *
 * Throwing is how a parser refuses, and refusing is what it is for: the value
 * goes back to the model with the reason, up to the configured number of
 * re-asks. Returning a half-built object instead of throwing is the one failure
 * mode that defeats the whole rail, because a half-built object looks like an
 * answer.
 *
 * A return of `undefined` or `null` means "accepted as it stands", matching
 * `parseInput`. Anything else it returns becomes the answer, re-sanitized on the
 * way through.
 */
export interface OutputParser {
  /**
   * The contract version this parser was built against. Absent registers with a
   * one-time "unversioned" reading, never a failure; newer than this satellite
   * implements aborts the boot.
   */
  readonly contractVersion?: number | undefined
  parse(request: OutputParseRequest): unknown | Promise<unknown>
}
