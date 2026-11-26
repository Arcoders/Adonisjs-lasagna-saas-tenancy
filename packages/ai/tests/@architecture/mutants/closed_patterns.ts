/**
 * The closed-pattern ledger: the AI rebuild's mutant corpus, and the measurement that bounds it.
 *
 * `18-verification.md` section 4 specifies this and section 7 item 3 puts it in wave 0 "before any
 * rebuild code moves", with the argument that decides its shape: "a corpus written after the rebuild
 * can only ever confirm the rebuild". Criterion 2 is then measured off it continuously rather than
 * asserted at the end.
 *
 * ## The measurement that bounds it, and it bounds it hard
 *
 * **A mutant can only be written for a pattern whose defect is CLOSED, and 179 of the 183 are open.**
 * That is not a scheduling preference, it falls out of two of the protocol's own five rules. Rule 1
 * requires the anchor to match the real file exactly once today. Rule 3 requires the mutation to
 * change the file. For an open defect the file already contains the defect, so an edit at that site
 * is either the same code spelled differently, which is a NULL mutant wearing a mutant's name, or a
 * guess at what the repair will look like, which cannot match anything today and fails rule 1. The
 * only site where both rules can be met is one where the repair has landed: there the anchor is the
 * repaired code and the replacement is the defect, which is precisely what the `closed` rows of
 * `design/ai-rebuild/round1-anchors.json` hand over.
 *
 * So section 7 item 3 is **partially unachievable as specified**, and the honest corpus today is four
 * mutants rather than a hundred: the four locations the anchor census found closed, all four closed
 * by Fase B rather than by any rail. `packages/ai/mutant-coverage.debt.json` carries the other 95
 * patterns as a ceiling that only shrinks, with the rule that a rail landing a repair writes its
 * pattern's mutant IN the commit that repairs it. That is the same ordering wave 1 already states for
 * itself, "the corpus is re-anchored IN the commits that move the files, not after them, because
 * between the two the corpus is inert while still reporting itself as a corpus".
 *
 * Writing the other 95 now would produce exactly the artefact this bundle is made of: 95 entries that
 * look like evidence, every one of them either a null mutant or a fabrication, in the instrument whose
 * whole purpose is to stop that. "A pattern invented to look productive is equally loud" is the
 * protocol's own phrasing, one level up from where it meant it.
 *
 * ## What `caughtBy` is allowed to say
 *
 * `none` is deliberate and load-bearing: the mutant is still anchor-checked on every run and still
 * counted, and its presence is what turns today's debt into a number that must reach zero. A named
 * guard is never written from a reading. `scripts/check-ai-mutants.mjs` plants every mutant against
 * EVERY exported auditor in `scripts/` and holds the result both ways, so a named guard that stops
 * catching is red and a `none` that something has started catching is red too. Section 8's honesty
 * bound is the reason: every "this spec stays green with the defect planted" claim in the bundle was
 * read from source during the design pass and none was verified by planting.
 *
 * ## Where the locations and anchors come from
 *
 * Both are derived from `round1-anchors.json`, and that matters because of what the commit before
 * this one measured: 60 of the 183 locations no longer named the code they were measured on. A corpus
 * whose anchors came off today's line numbers would have been anchored on the wrong constructs,
 * correct by construction and wrong in fact, which rule 1 cannot see.
 *
 * ## The tier holds no spec, and that is not an oversight
 *
 * Section 2 puts an `ai_mutant_corpus.spec.ts` driver in this directory. Measured:
 * `packages/ai/bin/test.ts` passes `architectureTiers: ['boundaries', 'contracts']`, so a spec here
 * is collected by NOTHING and would have read green forever having run none of its cases, which is
 * the inert corpus this instrument exists to prevent, landing inside the instrument. The runner is
 * the guard in the register instead, which the cadence pays for on every run, and sol's own taxonomy
 * already says this tier "holds no spec and is not run by any suite".
 *
 * Modes B and C are absent for a measured reason too: both need a shadow tree plus a build, and
 * `packages/ai` has no runnable integration tier in this repository, which the carry recorded. Mode A
 * is the bulk by design and the only mode the exported auditors can serve.
 */

/**
 * A rail's invariant id, as `COVERAGE.md` spells it. The conformance rail's are `K1` to `K7`.
 *
 * THE PARENTHESISED TAIL IS NOT DECORATION AND THE TYPE HAD TO ADMIT IT, which D11-I1 earned.
 * `COVERAGE.md` spells three patterns with a qualifier, `D11-I1 (+ D11-I4 co-requisite)`,
 * `D6-I7 (referenced, not duplicated)` and `D7-I6 (vocabulary from D7-I2)`, and rule 7 of
 * `check-ai-mutants.mjs` holds the corpus keys against that table in both directions. So a corpus
 * key is whatever the coverage table says, qualifier included, and a type that admitted only the
 * bare form would have forced either a key the rule cannot match or a rule that normalises a
 * spelling nobody else normalises. The two that remain are the first qualified keys to gain a
 * mutant; the other two owe one still.
 */
export type PatternId = `D${number}-I${number}` | `K${number}` | `D${number}-I${number} (${string})`

/** What catches a mutant, named and never guessed. See the docblock on `caughtBy`. */
export type GuardRef =
  | { readonly kind: 'scanner'; readonly script: string; readonly auditor: string }
  | { readonly kind: 'none'; readonly ticket: string }

/**
 * A (real file, anchor, edit) triple, applied at test time.
 *
 * There is no `skip`, `pending`, `todo` or `only` field, and the omission is the mechanism: retiring
 * a mutant is a deletion, and deleting the last mutant of a pattern is a compile error against
 * {@link MUTANTS}. A silently skipped mutant is the exact inert guard this corpus exists to prevent,
 * so the ability to express one is removed rather than policed.
 */
export interface Mutant {
  readonly id: `mut.ai_${string}`
  readonly pattern: PatternId
  /** Repo-relative path of the REAL file, as the anchor census spells it. */
  readonly location: string
  /** Must match that file EXACTLY ONCE with comments stripped. Today's repaired code. */
  readonly anchor: string
  /** What the anchor becomes: the defect. Asserted different from the anchor. */
  readonly replacement: string
  readonly caughtBy: GuardRef
  /** At least 60 characters, asserted. The floor the no-silent-guard allowlist already imposes. */
  readonly why: string
  readonly severity: 'critical' | 'high' | 'medium' | 'low'
  readonly reviewed: `${number}-${number}-${number}`
  /** The commit that closed this location, from the anchor census. A mutant needs a closed site. */
  readonly closedBy: string
}

/**
 * A semantically irrelevant edit every auditor must leave alone.
 *
 * Without these the whole corpus passes against an auditor that returns a problem for every input,
 * which is the empty-grep rule turned on the protocol itself. **The edit of a null arm has to be as
 * WIDE as its sentence.** An arm claiming to rename a local and renaming one of its occurrences is a
 * `ReferenceError` measuring the negation of its own claim, which has happened three times in two
 * days in this repository, most recently in the campaign over the anchor census.
 */
export interface NullMutant {
  readonly id: `nul.ai_${string}`
  readonly location: string
  readonly anchor: string
  readonly replacement: string
  readonly why: string
}

import { D1_MUTANTS } from './corpus/d1.mutants.js'
import { D3_MUTANTS } from './corpus/d3.mutants.js'
import { D4_MUTANTS } from './corpus/d4.mutants.js'
import { D5_MUTANTS } from './corpus/d5.mutants.js'
import { D4_I1_MUTANTS } from './corpus/d4_i1.mutants.js'
import { D4_I7_MUTANTS } from './corpus/d4_i7.mutants.js'
import { D4_I9_MUTANTS } from './corpus/d4_i9.mutants.js'
import { D6_MUTANTS } from './corpus/d6.mutants.js'
import { D7_MUTANTS } from './corpus/d7.mutants.js'
import { D8_MUTANTS } from './corpus/d8.mutants.js'
import { D10_MUTANTS } from './corpus/d10.mutants.js'
import { D11_MUTANTS } from './corpus/d11.mutants.js'
import { D12_MUTANTS } from './corpus/d12.mutants.js'
import { D13_MUTANTS } from './corpus/d13.mutants.js'
import { D2_MUTANTS } from './corpus/d2.mutants.js'
import { D9_MUTANTS } from './corpus/d9.mutants.js'
import { AI_NULL_MUTANTS } from './corpus/nulls.js'

/**
 * The corpus, one key per pattern and one file per RAIL rather than per cluster.
 *
 * Section 2 says "about sixteen files, one per cluster", and the clusters cannot carry it: measured
 * against `clusters.json`, the sixteen cover 82 of the 249 confirmed finding ids and ten ids sit in
 * more than one cluster, so they partition nothing and a location could be claimed twice, which
 * criterion 2 forbids in those words. The rails do partition, 97 patterns over thirteen of them, and
 * a file per rail keeps the property the clusters were chosen for: a fix lands next to its mutant in
 * the same diff. Only rails with mutants get a file.
 */
export const MUTANTS = {
  ...D1_MUTANTS,
  ...D2_MUTANTS,
  ...D3_MUTANTS,
  ...D4_MUTANTS,
  ...D4_I1_MUTANTS,
  ...D4_I7_MUTANTS,
  ...D4_I9_MUTANTS,
  ...D5_MUTANTS,
  ...D6_MUTANTS,
  ...D7_MUTANTS,
  ...D8_MUTANTS,
  ...D10_MUTANTS,
  ...D11_MUTANTS,
  ...D12_MUTANTS,
  ...D13_MUTANTS,
  ...D9_MUTANTS,
} as const satisfies Readonly<Record<PatternId, readonly [Mutant, ...Mutant[]]>>

/** Every pattern this corpus carries, with at least one mutant each by the type above. */
export type ClosedPatternId = keyof typeof MUTANTS

/** The null arms, held against every auditor the corpus names. */
export const NULL_MUTANTS: readonly NullMutant[] = AI_NULL_MUTANTS
