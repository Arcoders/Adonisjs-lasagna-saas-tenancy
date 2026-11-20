/**
 * Host-authored text on its way into a message somebody reads.
 *
 * W5 of `design/ai-rebuild/05-egress.md`. Three copies of the same four-line truncation lived in
 * three modules, and the fourth place that needed it did not have one: `admitEntry` interpolated
 * `row.id` RAW into seven refusal messages, so a catalog row carrying a megabyte in its id put that
 * megabyte into the detail string of the refusal, which goes to an operator's log and, through
 * `model_catalog_invalid`, towards a caller.
 *
 * The ceiling is the caller's and not this module's, which is the one thing worth stating: a task
 * name, a model id and a guard payload are bounded for different reasons and by different numbers,
 * and folding them into one constant here would have been a single-sourcing that quietly changed
 * two of the three. What is shared is the TRUNCATION, including the ellipsis a reader looks for.
 */

/**
 * `value`, cut to `max` characters with a trailing ellipsis when it was longer.
 *
 * The ellipsis is what tells a reader the string was cut rather than short, which matters in a
 * refusal: "declares no provider" about a model whose id reads `gpt-4o` is a different sentence
 * from the same one about an id that merely starts that way.
 */
export function clipName(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}
