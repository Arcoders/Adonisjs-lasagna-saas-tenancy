/**
 * What the markdown files of this bundle ARE, for the two gates that have to tell a record apart
 * from everything else.
 *
 * WHY IT IS ONE MODULE AND NOT TWO CONSTANTS. `check-record-closing-round.mjs` and
 * `design/check-inputs-adjudicated.mjs` each carried its own copy of this set, character for
 * character, and the two answer the same question for different reasons: the first decides which
 * files owe a behaviour-only closing round, the second decides which files can be cited as an
 * adjudication of an input. A generated table is neither, and the front door is neither. Two copies
 * of one vocabulary is the shape this bundle spends most of its gates on, and the cost was about to
 * come due: `CARRY-MANIFEST.md` is the fifth generated table, and a table added to one copy and not
 * the other is classified as a record by one gate and not by the other, so it is asked for a
 * closing round it cannot have while remaining a citable adjudication it must never be.
 *
 * THE SET IS BY EXCLUSION, WHICH IS THE DECISION UNDER IT. Every other markdown file in the bundle
 * is a record. The closing round over `check-record-closing-round.mjs` found that a record named
 * with its date last was invisible to a filename pattern and therefore owed nothing, so the pattern
 * was inverted: a new record owes a round by default and a new NON-record is an edit to this list,
 * where a reviewer sees it.
 */

/** The generated tables and the front door, which are not records and not numbered documents. */
export const NOT_A_RECORD = new Set([
  'README.md',
  'INVARIANTS.md',
  'DEMAND-COVERAGE.md',
  'CROSSWALK.md',
  'BUNDLE-IMPACT.md',
  'CARRY-MANIFEST.md',
  'COVERAGE.md',
  'FIXORDER.md',
])

/** A numbered topic document, which is the design rather than a ruling on anything. */
export const NUMBERED = /^\d\d-[a-z0-9-]+\.md$/
