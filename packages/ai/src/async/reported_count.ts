/**
 * `ReportedCount`: a count a status endpoint may hand a client, and the one place it can come from.
 *
 * N8's mechanism, and the brand idiom is the kernel's own, copied from its `sdk/brands.ts` along
 * with the single-sanctioned-assertion rule. The brand symbol is NOT exported, so outside this
 * module the key cannot be named and `total: v.total` does not compile.
 *
 * THE DEFECT WAS A READER THAT REBUILT A PAYLOAD FIELD BY FIELD AND THEN PASSED ONE THROUGH.
 * `readBatch` sends `total: v.total` through a bare `typeof` gate while its three siblings go
 * through `countOf`, and the same looseness sits at `readResult` and in the item loop. At least six
 * fields across three readers in one file are the same omission, with the correct reader thirty
 * lines away, which is what makes this a type rather than six patches: a per-field `typeof` leaves
 * the seventh field free to be added loose next month, and the brand makes the loose spelling not
 * compile.
 *
 * **THE REACH IS HONESTLY NARROW AND IS NOT OVERSTATED.** No HTTP input produces a bad count:
 * `summarizeBatch` always writes `total: items.length`, and BullMQ's JSON round trip turns `NaN` and
 * `Infinity` into `null`, which the `typeof` gate already catches. What passes unnarrowed is a
 * negative or non-integer from a hand-edited key or a different build of this package, which is
 * exactly the threat model the field-by-field narrowing around it was written against.
 *
 * WHAT THE BRAND DOES NOT CLOSE, in the review's own terms. It forces PROVENANCE, that the value
 * came from {@link countOf}; integrality is a property of that function's body, which is why the
 * predicate was tightened in its own commit with its own cases BEFORE this type was allowed to mean
 * it. And the scan constrains construction rather than behaviour, so a `Math.floor` reintroduced
 * inside `countOf` itself is invisible to it: the known price of the `check-ai-invariant-14` idiom.
 */

declare const REPORTED_COUNT: unique symbol

/**
 * A whole, non-negative number that came from {@link countOf}.
 *
 * It is assignable TO `number`, so every consumer and `JSON.stringify` are unaffected and a client's
 * JSON is byte-identical. What it refuses is the other direction: a raw `number` is not a
 * `ReportedCount`, so a reader cannot pass a field straight through.
 */
export type ReportedCount = number & { readonly [REPORTED_COUNT]: 'ReportedCount' }

/**
 * The one sanctioned assertion site: a whole non-negative number, or a substituted zero.
 *
 * `Number.isInteger` AND NOT `Number.isFinite`, which was tightened on its own ahead of this type
 * for a reason worth repeating here: the predicate admitted `1.5` and returned it unchanged, so a
 * brand applied on top would have certified a predicate that is false, and no spec asserting
 * integrality could have discriminated anything. The predicate has to be true before a type is
 * allowed to mean it.
 *
 * `Number.isInteger` already implies finite and already refuses `NaN`, so the old `isFinite` clause
 * is subsumed rather than dropped.
 *
 * FAIL-OPEN TOWARD ZERO, deliberately, and not toward `readProgress`'s all-or-nothing `null`,
 * because the two readers answer different questions: a missing progress object is honestly "no
 * progress yet", while a missing batch summary would drop the `items` list a client needs to know
 * which of its fifty documents to resubmit.
 */
export function countOf(value: unknown): ReportedCount {
  const whole = typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
  return whole as ReportedCount
}
