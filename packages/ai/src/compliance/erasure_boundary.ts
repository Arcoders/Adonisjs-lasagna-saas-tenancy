/**
 * R10 (D13-I10). One module reads the erasure marks and decides, the tie drops, and an unreadable
 * mark drops.
 *
 * ## THE PACKAGE ALREADY CONTAINED THE CORRECT ANSWER AND DID NOT USE IT
 *
 * `companion_session.ts` compared `record.openedAt <= at`, so a tie DROPS the write, with the
 * argument written above it. `conversation_memory_service.ts` compared `stamp > turnStartedAt`, so
 * a tie WRITES. The same control, correct at one site and inverted at the other, twenty files
 * apart, with the reasoning for the correct direction written down at the correct one. Changing
 * `>` to `>=` is the patch; deleting one of the two implementations is the fix.
 *
 * ## ONE CLAUSE OF THE FILED FINDING IS WITHDRAWN AND THE CASE BESIDE IT IS WHAT REPLACES IT
 *
 * The finding says "a missing mark is `null`, never `0`". That closes nothing reachable, for an
 * arithmetic reason both the panel and the review confirmed: `Math.max(0, 0) > turnStartedAt` is
 * false for any `Date.now()` stamp and stays false under `>=`, so absence encoded as zero never
 * admitted a write it should have dropped.
 *
 * What IS reachable is one step past where the review stopped: a PRESENT BUT UNPARSEABLE mark.
 * `toMillis` answered 0 for that too, so a corrupted erasure mark read as "no erasure" and the
 * write proceeded, which is an erasure boundary failing open on a value that EXISTS. The companion
 * twin failed open the same way, by skipping any mark that is not a safe integer. The three-member
 * parse is what closes it, and it is why `absent` and `unreadable` must not share an encoding.
 *
 * ## THE BRAND, AND WHY IT SITS ON THE MARKS
 *
 * {@link ErasureMarks} is nominal through a private field on an unexported class, so a pair of
 * strings read at a call site is not assignable to {@link blocksWrite} and `blocksWrite` is the
 * only comparison in the package. {@link readErasureMarks} performs the READ as well, so the
 * posture stops being a property of a `try` block at each call site: there is one read and one
 * decision, and neither can be reached with unbranded data.
 *
 * The brand is a private field rather than a `declare const` symbol for the reason this rail paid
 * for once: R3's first mint wrote such a symbol as a runtime key, which typechecks and throws a
 * `ReferenceError` on the first request.
 *
 * ## FAIL POSTURE: CLOSED IN THREE PLACES
 *
 * Two clocks taken by two processes with no ordering relation cannot prove that a tie means
 * "after", so on an erasure path the unprovable case drops, which is the direction the companion
 * twin already chose. An unreadable mark drops. And a failed READ drops: at the memory site that
 * was already true and deliberate, and carrying the read into this module makes it true for a
 * third consumer too.
 *
 * ## WHAT IS NOT CLOSED, in those words, and R10 labels it an honest weak mechanism
 *
 * `scripts/check-ai-erasure-boundary.mjs` matches two named key builders. A third erasure family
 * with its own key name is invisible to it. That is the honest limit and a known-uncaught row.
 */

/** How one mark reads. Three members, because absent and unreadable are different facts. */
export type ErasureMark =
  | { readonly kind: 'absent' }
  | { readonly kind: 'at'; readonly ms: number }
  | { readonly kind: 'unreadable' }

/**
 * Parse one stored mark.
 *
 * `null` and `undefined` are `absent`, which is what a store answers for a key that is not there.
 * Anything present that is not a safe integer of milliseconds is `unreadable`, and that is the
 * member the shipped code did not have: both sites folded it into absence and proceeded.
 */
export function parseErasureMark(value: unknown): ErasureMark {
  if (value === null || value === undefined) return { kind: 'absent' }
  if (typeof value !== 'string') return { kind: 'unreadable' }
  if (value.length === 0) return { kind: 'unreadable' }
  const ms = Number(value)
  if (!Number.isSafeInteger(ms) || ms < 0) return { kind: 'unreadable' }
  return { kind: 'at', ms }
}

/** The marks one erasure boundary read, and nothing a call site can assemble. */
class ReadErasureMarks {
  /** The field that makes this type nominal. A pair of strings is not assignable to it. */
  #marks: readonly ErasureMark[]

  constructor(marks: readonly ErasureMark[]) {
    this.#marks = marks
  }

  /** Read by {@link blocksWrite} alone. */
  get marks(): readonly ErasureMark[] {
    return this.#marks
  }
}

/** What {@link readErasureMarks} answers. Minted nowhere else. */
export type ErasureMarks = ReadErasureMarks

/**
 * Read the marks and classify every one of them, with the read's own failure folded in.
 *
 * `read` answers the stored values in whatever order the caller asked for them; order does not
 * matter, because {@link blocksWrite} is a disjunction. A read that THROWS becomes one
 * `unreadable` mark rather than an exception, which is what makes the fail-closed posture a
 * property of this function instead of of a `try` block at each call site. The memory site already
 * dropped on a failed read and said so in those words; the companion site dropped too, through its
 * own refusal wrapper. Carrying it here makes it true for a third consumer without that consumer
 * having to remember.
 */
export async function readErasureMarks(
  read: () => Promise<readonly unknown[]>
): Promise<ErasureMarks> {
  try {
    const values = await read()
    return new ReadErasureMarks(values.map(parseErasureMark))
  } catch {
    return new ReadErasureMarks([{ kind: 'unreadable' }])
  }
}

/** The marks a caller already classified, for a consumer that owns its own read refusal. */
export function erasureMarksOf(values: readonly unknown[]): ErasureMarks {
  return new ReadErasureMarks(values.map(parseErasureMark))
}

/**
 * Whether these marks block a write that started at `startedAt`.
 *
 * THE TIE DROPS, which is the whole invariant: `ms >= startedAt`. Two clocks taken by two
 * processes with no ordering relation cannot prove a tie means "after", and on an erasure path the
 * unprovable case has to drop. `companion_session.ts` already chose that direction and wrote the
 * argument down; `conversation_memory_service.ts` chose the other one.
 *
 * An `unreadable` mark blocks too. A corrupted erasure mark is a mark that EXISTS, and reading it
 * as "no erasure" is the fail-open the three-member parse was added for.
 */
export function blocksWrite(marks: ErasureMarks, startedAt: number): boolean {
  return marks.marks.some(
    (mark) => mark.kind === 'unreadable' || (mark.kind === 'at' && mark.ms >= startedAt)
  )
}
