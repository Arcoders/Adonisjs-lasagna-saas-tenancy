import { test } from '@japa/runner'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  AI_GUARD_REGISTRY,
  type AiGuardReasonOf,
  type AiGuardReasons,
} from '../../../src/guards/ai_guard_registry.js'

/**
 * Every guard declares what its `metadata.reason` may say, and the declaration narrows the emit.
 *
 * The witness for B5 of `13-config-boot.md`, first half. Before it, a reason was free-form
 * metadata: 102 `emitAiGuardEvent(` call sites over 63 ids, nothing enumerating a word, nothing
 * comparing a word against its guard, and the only assertion on a reason anywhere in this suite a
 * 64-character length bound. `operation_skiped` was a reason, and so was another guard's.
 *
 * ## THE COMPILE-FORCED HALF IS THE TYPE ALIASES, AND THEY ARE THE POINT
 *
 * `npm run typecheck` is the oracle for the narrowing, not a test body, because what the narrowing
 * refuses is source that does not compile and a spec cannot run source that does not compile. The
 * four aliases below fail the typecheck if any arm of {@link AiGuardReasons} stops resolving the
 * way its docblock says. All three mutants were watched red against the real tree and restored by
 * the inverse edit:
 *
 *  1. `reason: 'middleware_missng'` at `boot/mount_gate.ts` gave TS2820 naming the ten words and
 *     suggesting the right one.
 *  2. `reason: 'blocked'` added to `guard.ai_injection_detected`, declared `kind: 'none'`, gave
 *     TS2322.
 *  3. Deleting the `reasons` row from `guard.ai_audit_unanchored` gave TS2741 at the entry plus two
 *     consequential errors at `AiGuardReasonOf` and at the `satisfies`.
 *
 * ## THE BODY CARRIES THE HALF NO TYPE CAN SEE, AND IT IS THE ANTI-INERT ARM
 *
 * The compiler holds that no site emits a word outside its guard's list. Nothing holds the other
 * direction, and that is the direction a word list rots in: delete the last emit site of
 * `operations_not_a_list` and the registry keeps advertising a reason the package can no longer
 * produce, which is an operator's runbook pointing at a branch that is gone. So every declared word
 * must appear as a literal somewhere under `src/`.
 *
 * DECLARED CRUDE, in those words. It is a text search over the whole of `src/` and not a read of
 * the emit sites, because five of this package's guards reach `emitAiGuardEvent` through a local
 * helper whose narrowed parameter is where the word is written, so a rule scoped to
 * `emitAiGuardEvent(` arguments would report nine real words of
 * `guard.ai_companion_payload_rejected` as missing. What it catches is a word with no spelling left
 * in the package; what it cannot catch is a word spelled only in a comment or in a dead branch.
 */

const SRC = fileURLToPath(new URL('../../../src/', import.meta.url))

type AssertTrue<T extends true> = T
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/** `closed` resolves to exactly the declared words. */
export type ClosedReasonsNarrow = AssertTrue<
  Equals<AiGuardReasonOf<'guard.ai_tool_budget_exhausted'>, 'max_rounds' | 'max_calls'>
>

/**
 * `none` resolves to `never`, which is what makes passing any reason a compile error.
 *
 * IT NAMED `guard.ai_injection_detected` FOR ONE COMMIT AND B4 MOVED IT, which this alias caught by
 * going red: that guard carries a closed vocabulary now, because its two arms used to be told apart
 * by a field being absent. `guard.ai_tool_unknown` is a genuine silent guard, passing only the tool
 * name, and it is one of 38.
 */
export type NoReasonIsNever = AssertTrue<Equals<AiGuardReasonOf<'guard.ai_tool_unknown'>, never>>

/** `derived` declines to narrow, and says so as a type rather than in prose. */
export type DerivedReasonIsString = AssertTrue<
  Equals<AiGuardReasonOf<'guard.ai_image_refused'>, string>
>

/** `free` declines too, for a different reason its own row carries. */
export type FreeReasonIsString = AssertTrue<
  Equals<AiGuardReasonOf<'guard.ai_residency_denied'>, string>
>

/**
 * The registry's own module, which the corpus below must NOT contain.
 *
 * THE FIRST VERSION OF THIS RULE WAS INERT AND A PLANT IS WHAT SAID SO. It searched the whole of
 * `src/` for the declared word, and `ai_guard_registry.ts` lives under `src/`, so every word
 * matched its own declaration and the rule answered OK for anything. Planting `'max_minutes'` into
 * `guard.ai_tool_budget_exhausted` left all three cases green. A rule whose corpus contains its
 * own subject is not a rule, which is the third time a reader of mine has reported green over
 * nothing in this repository.
 */
const REGISTRY_MODULE = 'guards/ai_guard_registry.ts'

/**
 * Every `.ts` file under `src/` EXCEPT the registry itself, so a module cannot arrive unread and
 * the declaration cannot be its own witness.
 */
function sources(): string[] {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((rel) => rel.split('\\').join('/'))
    .filter((rel) => rel.endsWith('.ts') && rel !== REGISTRY_MODULE)
  // The exclusion is held rather than assumed: a rename of the registry would silently put it back
  // in the corpus and make this rule inert again in exactly the way it already was once.
  if (
    files.length ===
    readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((rel) => rel.endsWith('.ts'))
      .length
  ) {
    throw new Error(
      `${REGISTRY_MODULE} is not in the tree under this name, so it was never excluded and this ` +
        'rule is reading its own subject again. Re-point REGISTRY_MODULE.'
    )
  }
  return files.map((rel) => readFileSync(SRC + rel, 'utf8'))
}

test.group('every AI guard declares what its reason may say', () => {
  test('the reasons field is on every entry and its kind is one of the four', ({ assert }) => {
    const kinds = new Set<AiGuardReasons['kind']>()
    for (const entry of AI_GUARD_REGISTRY) {
      assert.isObject(entry.reasons, `${entry.id} has no reasons`)
      assert.oneOf(entry.reasons.kind, ['closed', 'derived', 'free', 'none'], entry.id)
      kinds.add(entry.reasons.kind)
    }
    // All four arms are inhabited. An arm nobody uses is an arm nobody has had to argue for, and
    // the first version of this field had three because the 39 silent guards had not been measured.
    assert.deepEqual([...kinds].sort(), ['closed', 'derived', 'free', 'none'])
  })

  test('a closed entry carries a non-empty word list and a derived one names its owner', ({
    assert,
  }) => {
    for (const entry of AI_GUARD_REGISTRY) {
      const reasons: AiGuardReasons = entry.reasons
      if (reasons.kind === 'closed') {
        assert.isAbove(reasons.words.length, 0, `${entry.id} declares an empty closed list`)
        assert.deepEqual(
          [...new Set(reasons.words)].length,
          reasons.words.length,
          `${entry.id} repeats a word`
        )
      }
      if (reasons.kind === 'derived') {
        assert.isAbove(reasons.from.length, 0, `${entry.id} is derived from nothing`)
        assert.isAbove(reasons.why.trim().length, 40, `${entry.id} has no readable why`)
      }
      if (reasons.kind === 'free') {
        assert.isAbove(reasons.why.trim().length, 40, `${entry.id} has no readable why`)
      }
    }
  })

  test('every declared word is still spelled somewhere under src/', ({ assert }) => {
    const text = sources().join('\n')
    // Count before believing the green: a readdir that stopped recursing would make the search
    // pass over nothing while reading as though it held the tree.
    assert.isAbove(text.length, 500_000, 'the source read came back too small to be the package')

    const declared = AI_GUARD_REGISTRY.flatMap((entry) =>
      entry.reasons.kind === 'closed'
        ? entry.reasons.words.map((word) => ({ id: entry.id, word }))
        : []
    )
    // The same floor, applied to the subject rather than to the corpus. Fifteen guards declare
    // words today and the arithmetic below is what would notice if the flatMap started answering
    // nothing because the `kind` spelling drifted.
    assert.isAbove(declared.length, 50, 'no closed words found at all')

    const missing = declared.filter(({ word }) => !text.includes(`'${word}'`))
    assert.deepEqual(missing, [], 'declared reasons with no spelling left in src/')
  })
})
