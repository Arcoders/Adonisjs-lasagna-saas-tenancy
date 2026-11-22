/**
 * The pairs of numbers that have to relate, in one table instead of one `if`.
 *
 * ## The shape this exists for
 *
 * A host declares a quantity. A package constant caps something that quantity has
 * to fit inside. Neither number is wrong on its own, and the deployment is broken
 * from the moment it boots: the crossing is a fixed property of the configuration,
 * not a property of any request, so the first request to reach the limit is paid
 * for and then refused. One of these pairs was already checked at boot, the review
 * hold's, and it was checked in one `if` with its arithmetic inline; the other two
 * were checked nowhere and dropped their value silently at runtime.
 *
 * ## Why a table and not three `if`s
 *
 * Because the defect is the ABSENCE of the check, and an absence is invisible in a
 * file of `if`s. `check-ai-bound-relations.mjs` requires every `AI_*_MAX_BYTES` and
 * `AI_*_MAX_CHARS` constant in the package to appear here or to carry an
 * `@bound-unrelated` annotation with a reason, so the next ceiling somebody adds is
 * either related to something by name or declared not to be. That is the whole
 * mechanism; the arithmetic below is ordinary.
 *
 * ## What the relations can and cannot promise
 *
 * A relation is NECESSARY and not sufficient, and the reason is measurable rather
 * than hedged. `bytesPerChar` covers multi-byte text, which is what a document
 * actually contains; it does not cover JSON escaping, and the cache entry escapes
 * the answer TWICE, once into `body` and once when the entry itself is serialized.
 * Measured on the real envelope shape: a plain ASCII character costs 1.01 bytes, a
 * three-byte character 3.01, a quote or a backslash 4.01, and a control character
 * 7.01, because `\u0001` becomes six characters in `body` and seven once `body`'s
 * own backslash is escaped again. So an answer of nothing but control characters
 * crosses a relation that passed at boot.
 *
 * That is why every site that drops a value for size EMITS, and why the emission is
 * half of this mechanism rather than garnish. Boot refuses the configuration that
 * is certain to fail; the guard event is what makes the one that merely can fail
 * visible. The alternative, a multiplier of eight, would make the package's own
 * default extraction bound unbootable against its own idempotency cap, which is a
 * worse answer than a necessary condition plus an event.
 */
import {
  AI_DERIVATION_TRACE_MAX_CHARS,
  AI_CACHE_ENVELOPE_BYTES_PER_CHAR,
  AI_CACHE_ENVELOPE_HEADROOM_BYTES,
  AI_HOLD_ENVELOPE_BYTES_PER_CHAR,
  AI_HOLD_ENVELOPE_HEADROOM_BYTES,
  AI_IDEMPOTENCY_MAX_BYTES,
} from './constants.js'

/** How a host-declared quantity is measured against a package ceiling. */
export interface DerivedBoundRelation {
  /** Stable id, used by the boot refusal and by the scan's census. */
  readonly id: string
  /** The `config.ai` path a host sets. Named for the refusal message, not resolved here. */
  readonly configured: string
  /** The package constant the quantity has to fit inside, by name, for the scan. */
  readonly ceiling: string
  /** That constant's value. */
  readonly ceilingBytes: number
  /** Bytes the envelope spends whatever the payload is. */
  readonly headroomBytes: number
  /**
   * Bytes one character of payload may cost.
   *
   * Covers multi-byte text and NOT escaping, which is what makes every relation
   * here necessary rather than sufficient. See the module docblock for the measured
   * figures and why a sufficient multiplier was refused.
   */
  readonly bytesPerChar: number
  /** What breaks, in the voice the boot refusal speaks in. */
  readonly why: string
}

/**
 * How many characters of payload a relation admits.
 *
 * The one derivation, so the advertised ceiling and the boot refusal are the same
 * number by construction rather than by two authors agreeing. `MAX_AI_MAX_EXTRACT_CHARS`
 * is this function applied to the cache relation.
 */
export function admittedChars(relation: DerivedBoundRelation): number {
  return Math.floor((relation.ceilingBytes - relation.headroomBytes) / relation.bytesPerChar)
}

/** The relation an id names, or `undefined`. Total over the table by construction. */
export function relationById(id: string): DerivedBoundRelation | undefined {
  return AI_DERIVED_BOUND_RELATIONS.find((relation) => relation.id === id)
}

/**
 * Every pair this package knows has to relate.
 *
 * Three rows, and the first two look alike on purpose while being different
 * numbers. A REVIEW HOLD and a CACHED ANSWER both put an extraction into the
 * idempotency store, and they carry different envelopes: a hold carries the answer
 * and a challenge, a cache entry carries the answer plus the operation MAC, the
 * settled token figures and a status. Reusing the hold's pair for the cache was the
 * first design's actual error, and the number it would have produced is the one
 * worth recording: `(262144 - 4096) / 3` is 86,016 against an advertised 262,144, so
 * the package's own documented maximum was unreachable and nothing said so.
 */
export const AI_DERIVED_BOUND_RELATIONS: readonly DerivedBoundRelation[] = [
  {
    id: 'review-hold',
    configured: 'config.ai.extract.maxOutputChars',
    ceiling: 'AI_IDEMPOTENCY_MAX_BYTES',
    ceilingBytes: AI_IDEMPOTENCY_MAX_BYTES,
    headroomBytes: AI_HOLD_ENVELOPE_HEADROOM_BYTES,
    bytesPerChar: AI_HOLD_ENVELOPE_BYTES_PER_CHAR,
    why:
      'with review rules configured an answer has to fit the idempotency store to be held ' +
      'for a person, so an extraction at the limit is paid for and then refused with ' +
      'held_answer_too_large',
  },
  {
    id: 'answer-cache',
    configured: 'config.ai.extract.maxOutputChars',
    ceiling: 'AI_IDEMPOTENCY_MAX_BYTES',
    ceilingBytes: AI_IDEMPOTENCY_MAX_BYTES,
    headroomBytes: AI_CACHE_ENVELOPE_HEADROOM_BYTES,
    bytesPerChar: AI_CACHE_ENVELOPE_BYTES_PER_CHAR,
    why:
      'a 200 answer is cached so an Idempotency-Key replays it, and an entry over the store ' +
      'cap is DROPPED, so the retry a client was told it could make pays for the whole ' +
      'extraction a second time',
  },
  {
    id: 'derivation-trace',
    configured: 'config.ai.extract.schemas (its leaf count) and config.ai.extract.review',
    ceiling: 'AI_DERIVATION_TRACE_MAX_CHARS',
    ceilingBytes: AI_DERIVATION_TRACE_MAX_CHARS,
    // The trace holds no payload: every string in it is a host-authored path or rule
    // name, and the rest are bounded primitives. So the headroom is the structure and
    // the per-character cost is the JSON escaping of names, which is why this row's
    // own figure is computed from the compiled schema at boot rather than from a
    // configured character count. See `traceWorstCaseChars`.
    headroomBytes: 0,
    bytesPerChar: 1,
    why:
      'the derivation trace is what a person reads when they are asked why an answer shipped, ' +
      'and a trace over the cap is DISCARDED, so the one row that needed an explanation is the ' +
      'one with none',
  },
]
