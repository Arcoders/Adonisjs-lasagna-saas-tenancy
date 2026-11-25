import type { CompiledExtractSchema } from '../extraction/extract_schema.js'
import { extractSchemaLeaves } from '../extraction/extract_audit.js'

/**
 * Scoring for the evaluation tier: how well did a model answer, measured against
 * documents whose right answer is already known.
 *
 * Why this exists at all, and why it is on the public surface rather than inside
 * the test tree. Production telemetry measures DRIFT, not quality: it can tell a
 * host that the answers changed, never that they were right, because nothing in a
 * live request knows the truth. The only thing that does is a corpus somebody
 * checked by hand. With the capability router above it, that same corpus answers
 * the question a published benchmark cannot: not "which model is best" but "which
 * model is best AT MY DOCUMENTS" — which is the only honest way to pick one, and
 * the only defence a host has when the shortlist triples.
 *
 * Three deliberate refusals, because each of them would otherwise inflate a score:
 *
 *  - **No taxonomy of ours.** `family` is whatever word the host groups documents
 *    by. The package never decides that invoices and contracts are different
 *    things; the host does, in its own vocabulary, in its own file.
 *  - **No fuzzy matching.** Two comparisons exist, `exact` and `normalized`, and
 *    normalization is trim + collapse + case-fold and nothing else. Anything
 *    softer is a guess about what counts as the same answer, and a guess in a
 *    scorer does not make the model better, it makes the number bigger.
 *  - **No score without a denominator.** Every ratio is `number | null`, and null
 *    means nothing was measured. A precision of 0 when there was nothing to be
 *    precise about reads exactly like a model that got everything wrong.
 *
 * Precision and recall are kept apart on purpose, at every level of aggregation.
 * They fail differently and they are fixed differently: a field the model left
 * null is a recall miss and points at the prompt or the document, while a field
 * it filled with something untrue is a precision miss and points at the model.
 * A single blended number hides which of the two you have.
 */

/** How one expected value is compared to what the model answered. */
export type EvalComparison = 'exact' | 'normalized'

/**
 * What happened at one occurrence of one declared field.
 *
 * `wrong` is deliberately its own outcome and is counted as BOTH a precision and
 * a recall failure: the model asserted something untrue (precision) and did not
 * produce the truth (recall). Folding it into either one alone would make one of
 * the two numbers flattering.
 */
export type EvalOutcome = 'hit' | 'miss' | 'wrong' | 'spurious' | 'absent'

/** One document's known-good answer, as the host writes it. */
export interface EvalExpectation {
  /** The host's own word for the group this document belongs to. Never ours. */
  readonly family: string
  /** Which declared extract schema this document is answered with. */
  readonly schema: string
  /** The correct answer, in the same shape an extraction returns. */
  readonly value: unknown
  /**
   * Per-path comparison, keyed by the index-free dotted path (`lines[].total`).
   * Absent means `exact`. A path marked `x-exact` in the schema may not appear
   * here as `normalized`, and saying so is an error rather than a silent
   * downgrade: that mark is a claim that a cent matters.
   */
  readonly comparisons?: Readonly<Record<string, EvalComparison>> | undefined
}

/** The five outcomes, counted. Every report level is one of these. */
export interface EvalCounts {
  /** Expected and answered, and they agree. */
  readonly hits: number
  /** Expected, and the model left it null or absent. A recall failure only. */
  readonly misses: number
  /** Expected and answered, and they disagree. Both a precision and recall failure. */
  readonly wrong: number
  /** Not expected, and the model answered anyway. A precision failure only. */
  readonly spurious: number
  /** Neither expected nor answered. Counted so a report can show what was in scope. */
  readonly absent: number
  /**
   * The subset of `wrong` on fields the schema marks `x-exact`.
   *
   * Its own axis because it has its own cause and its own cure. An amount off by
   * a cent and a field carrying the wrong company name are both `wrong`, but the
   * first is numeric drift through a float and the second is a comprehension
   * failure, and a report that shows only `wrong` sends you to re-write a prompt
   * when the actual bug is a `JSON.parse`.
   */
  readonly exactMismatches: number
}

/** One field occurrence, scored. Array elements carry their concrete index. */
export interface EvalFieldScore {
  /** The declared, index-free path. This is what aggregates and what a correction keys on. */
  readonly path: string
  /** The same location with concrete indices, for pointing a human at the document. */
  readonly at: string
  readonly outcome: EvalOutcome
  /** True when the schema marks this path `x-exact`. */
  readonly exact: boolean
  /**
   * The comparison actually APPLIED at this occurrence.
   *
   * K7 (D12-I7). Recorded rather than left re-derivable, because the resolution it comes out of is
   * now the only reader of `expected.comparisons`, and this is the bucket a reader could not see:
   * a key that landed on a declared leaf and was applied. The other two are
   * {@link EvalDocumentScore.foreignComparisons} and a refusal.
   */
  readonly comparison: EvalComparison
}

/** One document, scored. */
export interface EvalDocumentScore {
  /** Whatever the host calls this document. Echoed into the report, never parsed. */
  readonly document: string
  readonly family: string
  readonly schema: string
  readonly fields: readonly EvalFieldScore[]
  readonly counts: EvalCounts
  /**
   * Comparison overrides addressed at a root this schema does not declare at all.
   *
   * K7 (D12-I7), and this is the half the review forced. `EvalExpectation` is per document and
   * carries its own `schema` NAME, so a host holding one shared `comparisons` map across sibling
   * schemas is benign today and scores correctly today: throwing on that population would be a
   * required rewrite of the host's harness rather than an escape hatch. A key inside this schema's
   * own root namespace that matches no declared leaf is the one that is wrong, and that refuses. A
   * key from another namespace is merely unused HERE, so it is traced rather than refused.
   *
   * Empty for the ordinary case and never `undefined`: an absent field and a field carrying an
   * empty list would be one representation for two different facts.
   */
  readonly foreignComparisons: readonly string[]
}

/** Counts rolled up by family and by field, plus the documents that produced them. */
export interface EvalReport {
  readonly overall: EvalCounts
  /** By the host's family word, so a corpus can be read one document kind at a time. */
  readonly byFamily: ReadonlyMap<string, EvalCounts>
  /** By declared path, which is the view that says WHICH field a model is bad at. */
  readonly byPath: ReadonlyMap<string, EvalCounts>
  readonly documents: readonly EvalDocumentScore[]
}

const ZERO: EvalCounts = {
  hits: 0,
  misses: 0,
  wrong: 0,
  spurious: 0,
  absent: 0,
  exactMismatches: 0,
}

/**
 * Precision: of everything the model asserted, how much was true.
 *
 * Null when it asserted nothing. That is not a perfect score and not a zero; it
 * is the absence of a measurement, and the two must not be printed the same way.
 */
export function evalPrecision(counts: EvalCounts): number | null {
  const asserted = counts.hits + counts.wrong + counts.spurious
  return asserted === 0 ? null : counts.hits / asserted
}

/** Recall: of everything that was there to find, how much the model found. Null when nothing was. */
export function evalRecall(counts: EvalCounts): number | null {
  const present = counts.hits + counts.wrong + counts.misses
  return present === 0 ? null : counts.hits / present
}

/**
 * The harmonic mean, and null whenever either input is null.
 *
 * Offered because it is asked for, not because it should be read first: F1 is one
 * number over two failures that are fixed in different places, so it is a summary
 * of the report rather than the report.
 */
export function evalF1(counts: EvalCounts): number | null {
  const p = evalPrecision(counts)
  const r = evalRecall(counts)
  if (p === null || r === null) return null
  if (p + r === 0) return 0
  return (2 * p * r) / (p + r)
}

/**
 * Every comparison override, resolved once, with each key in exactly one of three buckets.
 *
 * K7 (D12-I7). `scoreExtraction` read `comparisons[leaf.path] ?? 'exact'` inside the leaf loop,
 * and the `??` is what made a mis-addressed override indistinguishable from an absent one: an
 * override aimed at `lines[0].amount` where the declared leaf is the index-free `lines[].amount`
 * was dropped in silence and the field scored `exact`, which on an amount is the comparison that
 * reports a changed figure as a match. The validation pass one loop above already walked every
 * entry and already held `schema.exactFields`, while the leaf set it needed was built one line
 * below it: two ends of one loop, and filing them as two patches would have produced a validation
 * pass that checks two of the three ways an override can be wrong.
 */
interface ResolvedComparisons {
  /** Keys naming a declared leaf of THIS schema, with the comparison to apply there. */
  readonly byLeaf: ReadonlyMap<string, EvalComparison>
  /**
   * Keys inside this schema's root namespace naming no declared leaf: a typo, or an index written
   * into a path the schema declares index-free. Refused, because the host meant this schema and
   * missed.
   */
  readonly misKeyed: readonly string[]
  /** Keys from another schema's namespace. Reported, being unused here rather than wrong. */
  readonly foreign: readonly string[]
  /**
   * Keys that DO name a declared leaf and contradict its `x-exact` mark.
   *
   * A second axis rather than a fourth bucket: these keys are addressed correctly and what is
   * wrong with them is the comparison. They are kept out of `byLeaf` all the same, so a caller
   * that forgot to refuse cannot apply one.
   */
  readonly contradictory: readonly string[]
}

/** The first path segment, up to the first `.` or `[`: the namespace a key is addressed into. */
function rootSegment(path: string): string {
  const at = path.search(/[.[]/)
  return at === -1 ? path : path.slice(0, at)
}

/**
 * Resolve the overrides against the schema in one pass, and be the only reader of them.
 *
 * A total function over a decidable three-way split, honestly rated and NOT a construct from the
 * foundation's catalogue: a key is `byLeaf` when it equals a declared leaf path, `misKeyed` when
 * its root segment equals the root segment of some declared leaf while the whole key matches none,
 * and `foreign` otherwise. The premise it rests on is that `extractSchemaLeaves` pushes exactly
 * the leaves and `compileExtractSchema` throws past `MAX_AI_EXTRACT_SCHEMA_DEPTH` rather than
 * truncating, so `exactFields` is a subset of the leaves rather than a set that may name something
 * the walk never reached.
 *
 * What this does not make impossible, in the invariant's own words: a future author can still
 * write `const { byLeaf } = resolveComparisons(...)` and drop the other two. What makes that
 * harder is that it is a destructure a reviewer can SEE, where the `??` it replaces was an absence
 * nobody could see.
 *
 * NOT EXPORTED, which narrows what K7 predicted ("additive to the module's exports") with the
 * reason the invariant itself gives. An exported resolver is a SECOND reader of
 * `expected.comparisons` carrying this package's blessing, and "one reader" is the whole
 * mechanism; a host wanting its corpus pre-flighted calls `scoreExtraction`, which refuses a
 * mis-key by throwing. The only names that move on the published surface are the two fields.
 */
function resolveComparisons(
  schema: CompiledExtractSchema,
  comparisons: Readonly<Record<string, EvalComparison>>
): ResolvedComparisons {
  const leaves = new Set(extractSchemaLeaves(schema).map((leaf) => leaf.path))
  const roots = new Set([...leaves].map(rootSegment))
  const exactPaths = new Set(schema.exactFields)

  const byLeaf = new Map<string, EvalComparison>()
  const misKeyed: string[] = []
  const foreign: string[] = []
  const contradictory: string[] = []

  for (const [path, comparison] of Object.entries(comparisons)) {
    if (!leaves.has(path)) {
      if (roots.has(rootSegment(path))) misKeyed.push(path)
      else foreign.push(path)
      continue
    }
    if (comparison === 'normalized' && exactPaths.has(path)) {
      contradictory.push(path)
      continue
    }
    byLeaf.set(path, comparison)
  }

  return { byLeaf, misKeyed, foreign, contradictory }
}

/**
 * Score one extraction against its expectation.
 *
 * The leaf paths come from `extractSchemaLeaves`, the same walk the audit row
 * uses, so a field is named identically in a score, in an audit row and in a
 * correction. Expected and actual are then descended TOGETHER and positionally:
 * an array is compared element by element up to the longer of the two, so a
 * missing third line item is three recall misses rather than one, and a
 * hallucinated fourth is a precision failure rather than nothing at all.
 */
export function scoreExtraction(input: {
  readonly document: string
  readonly schema: CompiledExtractSchema
  readonly expected: EvalExpectation
  readonly actual: unknown
}): EvalDocumentScore {
  const exactPaths = new Set(input.schema.exactFields)
  const resolved = resolveComparisons(input.schema, input.expected.comparisons ?? {})

  // The mark wins over the override, and this refusal already shipped: the type and the sentence
  // are unchanged, so a corpus that hits it reads what it read before.
  const [contradiction] = resolved.contradictory
  if (contradiction !== undefined) {
    throw new TypeError(
      `scoreExtraction: ${input.document} asks to compare ${contradiction} as 'normalized', but ` +
        `the schema marks it x-exact. That mark says a digit matters here, so folding case and ` +
        `whitespace would score a changed amount as a match. Remove the override or the mark.`
    )
  }

  // And the refusal it did not have, fail-closed for the same reason: an override the host wrote
  // and this scorer dropped produces a NUMBER, and a number nobody can tell is wrong is worse
  // than a refusal naming the key.
  if (resolved.misKeyed.length > 0) {
    throw new TypeError(
      `scoreExtraction: ${input.document} addresses ${resolved.misKeyed.join(', ')} at no ` +
        `declared leaf of the ${input.schema.name} schema while naming a root it does declare. ` +
        `An index written into a path the schema declares index-free (lines[0].x for lines[].x) ` +
        `and a typo in a leaf name both land here, and either was dropped in silence before, ` +
        `which scored the field 'exact' and reported a changed value as a match.`
    )
  }

  const fields: EvalFieldScore[] = []
  for (const leaf of extractSchemaLeaves(input.schema)) {
    const exact = exactPaths.has(leaf.path)
    const comparison: EvalComparison = exact ? 'exact' : (resolved.byLeaf.get(leaf.path) ?? 'exact')
    const found = occurrences(input.expected.value, input.actual, leaf.steps, '')
    for (const occurrence of found) {
      fields.push({
        path: leaf.path,
        at: occurrence.at,
        exact,
        comparison,
        outcome: compare(occurrence.expected, occurrence.actual, comparison),
      })
    }
  }

  return {
    document: input.document,
    family: input.expected.family,
    schema: input.expected.schema,
    fields,
    counts: countFields(fields),
    foreignComparisons: resolved.foreign,
  }
}

/** Roll a set of scored documents up into the report. */
export function aggregateEvalScores(scores: readonly EvalDocumentScore[]): EvalReport {
  const byFamily = new Map<string, EvalFieldScore[]>()
  const byPath = new Map<string, EvalFieldScore[]>()
  const all: EvalFieldScore[] = []

  for (const score of scores) {
    const family = byFamily.get(score.family) ?? []
    for (const field of score.fields) {
      family.push(field)
      all.push(field)
      const path = byPath.get(field.path) ?? []
      path.push(field)
      byPath.set(field.path, path)
    }
    byFamily.set(score.family, family)
  }

  return {
    overall: countFields(all),
    byFamily: new Map([...byFamily].map(([key, value]) => [key, countFields(value)])),
    byPath: new Map([...byPath].map(([key, value]) => [key, countFields(value)])),
    documents: scores,
  }
}

/** Tally outcomes. The only place a count is derived, so every level agrees by construction. */
export function countFields(fields: readonly EvalFieldScore[]): EvalCounts {
  const counts: { -readonly [K in keyof EvalCounts]: EvalCounts[K] } = { ...ZERO }
  for (const field of fields) {
    if (field.outcome === 'hit') counts.hits += 1
    else if (field.outcome === 'miss') counts.misses += 1
    else if (field.outcome === 'spurious') counts.spurious += 1
    else if (field.outcome === 'absent') counts.absent += 1
    else {
      counts.wrong += 1
      if (field.exact) counts.exactMismatches += 1
    }
  }
  return counts
}

/** One place a declared path resolves to in a pair of values. */
interface Occurrence {
  /** The path with concrete array indices filled in. */
  readonly at: string
  readonly expected: unknown
  readonly actual: unknown
}

/**
 * Descend expected and actual together along a leaf's steps.
 *
 * `at` is BUILT from the steps rather than patched into the declared name. The
 * declared name carries its `[]` placeholders in the middle (`lines[].label`), so
 * substituting an index by editing the string means finding an interior position,
 * and the first version of this function did it by trimming a trailing `[]` and
 * produced `lines[].label[0]`. The steps already know where each level is; the
 * name is a projection of them, not a thing to parse back.
 *
 * Arrays are walked to the longer of the two sides, with the short side yielding
 * `undefined`, which is what turns a length disagreement into per-element misses
 * and spurious answers instead of silence. A step that meets a non-object on
 * either side stops descending on THAT side only: a model that returned a string
 * where an object belongs has not answered the fields beneath it, and that is a
 * recall failure per field rather than one unreadable document.
 */
function occurrences(
  expected: unknown,
  actual: unknown,
  steps: readonly string[],
  at: string
): Occurrence[] {
  if (steps.length === 0) return [{ at, expected, actual }]

  const [step, ...rest] = steps
  if (step === '[]') {
    const expectedItems = Array.isArray(expected) ? expected : []
    const actualItems = Array.isArray(actual) ? actual : []
    const length = Math.max(expectedItems.length, actualItems.length)
    // Neither side has any element: the path still exists in the schema, so it is
    // reported once as unanswered-and-unexpected rather than vanishing from the
    // denominator. A field nobody looked at must not improve a score. Descending
    // with both sides undefined keeps the placeholder in the name, so it reads as
    // the declared path rather than as element zero of something.
    if (length === 0) return occurrences(undefined, undefined, rest, `${at}[]`)

    const out: Occurrence[] = []
    for (let index = 0; index < length; index += 1) {
      out.push(...occurrences(expectedItems[index], actualItems[index], rest, `${at}[${index}]`))
    }
    return out
  }

  const name = at === '' ? step! : `${at}.${step!}`
  return occurrences(property(expected, step!), property(actual, step!), rest, name)
}

/** Read `key` off a plain object; anything else has no property to read. */
function property(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return (value as Record<string, unknown>)[key]
}

/**
 * `null` is unanswered, exactly as the audit row reads it: a model writing null
 * is saying it did not find the field, which is the same fact as leaving it out.
 * An expectation of null likewise means "there is nothing here to find".
 */
function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null
}

/** The one comparison. Every outcome in the report comes from here. */
function compare(expected: unknown, actual: unknown, comparison: EvalComparison): EvalOutcome {
  const expectedPresent = isPresent(expected)
  const actualPresent = isPresent(actual)
  if (!expectedPresent && !actualPresent) return 'absent'
  if (!expectedPresent) return 'spurious'
  if (!actualPresent) return 'miss'
  return equals(expected, actual, comparison) ? 'hit' : 'wrong'
}

/**
 * Equality, with the type kept. `"1234.10"` and `1234.1` are NOT the same answer:
 * that is the entire reason `x-exact` asks for a string, and a scorer that
 * coerced them would report the cent intact after it had already been lost.
 */
function equals(expected: unknown, actual: unknown, comparison: EvalComparison): boolean {
  if (comparison === 'normalized' && typeof expected === 'string' && typeof actual === 'string') {
    return normalize(expected) === normalize(actual)
  }
  return JSON.stringify(expected) === JSON.stringify(actual)
}

/** Trim, collapse internal whitespace, case-fold. Nothing else, ever. */
function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}
