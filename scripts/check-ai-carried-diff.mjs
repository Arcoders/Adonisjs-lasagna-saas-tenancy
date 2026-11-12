#!/usr/bin/env node
/**
 * The AI satellite's carry, held rather than merely reversible.
 *
 * WHY THIS GATE EXISTS AT ALL, and the reason is a measurement and not a principle. The kernel's own
 * carry landed 279 files and its gate landed two commits later, and in between the closing round of
 * `WAVE-2-2026-10-31-the-carry.md` changed a carried security guard so that `isSafeIdentifier` accepted
 * any string, with every gate in the repository green. That is its finding 3. A carried body that
 * nothing holds is a body anybody may rewrite under the word `carried`, so this gate lands BEFORE the
 * bytes it judges, and its first state is RED over 522 unrowed files, which the guard register declares.
 *
 * RULE 1 IS THE REVERSAL AND EVERY OTHER RULE SERVES IT. For each ledger row it takes the landed body,
 * replaces each recorded rewrite's new text with its old text, hashes the result as a git blob and
 * demands `frozenBlob` back. A row that lists an edit it did not make is red, a row that made an edit it
 * did not list is red, and a body edited by a hand with no row is red. The judgement of correctness
 * stays with the blob id and with git, which is the same posture `scripts/check-carried-diff.mjs` takes
 * over the kernel.
 *
 * RULE 5 JUDGES THE VERDICT WORD RATHER THAN ACCEPTING IT. A `carried` row's rewrites must differ only
 * inside a module specifier string, which this gate decides by replacing every string literal with a
 * placeholder and comparing what is left. A `rewritten` row must carry a reason from a closed
 * vocabulary, AND its rewrites must actually reach past a specifier: a row that calls itself `rewritten`
 * while changing nothing but a specifier is red too, because a vocabulary where the cautious word is
 * always safe is a vocabulary that counts nothing. The words are what make the two classes countable;
 * rule 1 is what makes them true.
 *
 * RULE 6 IS THE ONE THAT CATCHES AN INVENTED PAIR. A pair whose new text does not occur in the landed
 * body describes a replacement that never happened, and a pair whose old text does not occur in the
 * reversed body describes one that cannot be undone. Either way rule 1 would usually be red as well, and
 * rule 6 is what says WHICH pair is wrong instead of printing a hash that does not match.
 *
 * RULE 6 IS READ ALONG THE REVERSAL AND NOT AGAINST THE RAW LANDED BODY, which wave 1 of the AI
 * bundle's move forced and which is a correction to this rule rather than to that move. Reading each
 * pair against the landed body assumes the pairs are independent, and `reverse`'s own comment says in
 * so many words that they are not: it runs them LAST FIRST precisely because one pair's `to` can sit
 * inside another's. The move made that ordinary instead of rare. `src/async/index.ts` is the measured
 * case: the carry added a block of re-exports, and the move then re-pointed a specifier INSIDE that
 * added block, so the carry's pair no longer occurs in the landed body as one contiguous string while
 * the reversal still produces the frozen blob exactly. Rule 1 was green and rule 6 reported two
 * failures, which is the second time this rule has invented one.
 *
 * WHAT IT COST TO KEEP THE SECOND ARM HONEST. The old arm asked whether a pair's `from` turns up in
 * the fully reversed body. Walked along the reversal that question answers itself, because the pair
 * has just inserted that text, so keeping it would have left a case that cannot fail sitting in a
 * suite counting cases. It is replaced by the one thing the old shape never asked: a pair whose two
 * sides are EQUAL records an edit that never happened, and rule 1 cannot see it because reversing it
 * is a no-op. A null pair in a ledger of 569 is exactly the inert evidence this bundle is about.
 *
 * RULE 6 DOES NOT FORBID A NEW TEXT THAT OCCURS TWICE, and the version of it that did was wrong. It
 * read like the strong form of the same idea, that a replacement the body carries twice would be undone
 * in both places, and it reported two real files on its first run. Both were correct: `define_config.ts`
 * carries a `declare module` and an `import` of the same entry, so the re-pointed specifier is there
 * twice and reversing both is exactly right. The lesson is the one this repository keeps paying for in
 * the other direction. RULE 1 IS THE CONTROL. Rule 6 exists to name which pair is at fault once rule 1
 * is red, and a diagnostic that invents failures of its own is worse than no diagnostic. What stays is
 * the one case that is always wrong on its own terms: an empty replacement.
 *
 * WHAT RULE 7 CANNOT TELL, in the words this bundle asks for. With no frozen tree a body, its
 * `frozenBlob` and the census row can all be rewritten together, which is three coordinated edits across
 * two committed artefacts, every one of them a diff a reviewer reads. That is weaker than the frozen
 * monorepo and this file does not pretend otherwise: pass `--corpus` and the report says which of the
 * two roots it ran against. It is the same footing `invariant-bodies.hash.json`,
 * `census-derivations.json` and `check-isthmus-pillar.mjs` already stand on.
 *
 * THE LANDED BODIES COME FROM GIT WHERE A LATER WAVE DECLARES AN EDIT. The rails of
 * `PLAN-2026-11-11-dag-parallel-execution.md` edit these files by design, and a repair is not a defect.
 * A row named in `ai-wave-edits.json` is reversed against `git show <landedCommit>:<path>` instead of the
 * tree, and a declaration whose tree body still equals the landed one is red, so a declaration left
 * behind by a reverted edit does not sit there licensing the next one. Where that history is unreachable
 * this gate REFUSES with exit 2 rather than printing a rule it did not run.
 *
 * Run:   node scripts/check-ai-carried-diff.mjs [--corpus <dir of the repository at e861abd>]
 *        `--corpus` also reads from SOL_FROZEN_CORPUS, and it widens rule 7.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { blobId } from '../design/sol-build/carry-apply.mjs'
import { readRenames, todayPath } from '../design/ai-rebuild/ai-renames.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const CENSUS = 'design/ai-rebuild/ai-carry-census.json'
const LEDGER = 'design/ai-rebuild/ai-carry-ledger.json'
const WAVE_EDITS = 'design/ai-rebuild/ai-wave-edits.json'
const FROZEN_COMMIT = 'e861abd'
const DESTINATION_ROOT = 'packages/ai'

/** The reasons a `rewritten` row may give. A word outside this list is not a reason anybody can read. */
export const REWRITE_REASONS = [
  'entry-split',
  'wave-6-rename',
  'test-kit-home',
  'absent-optional-peer',
  'integration-harness-absent',
  'package-identity',
  'engine-floor',
  'kernel-api-drift',
  'docs-tier-absent',
  'demo-app-absent',
  'forgotten-export',
]

/**
 * The reasons whose whole subject IS the specifier, and which the unearned arm therefore exempts.
 *
 * MEASURED, AND IT CORRECTS THIS GATE RATHER THAN THE LEDGER. Rule 5's second arm asks whether the
 * word `rewritten` does any work, by demanding the row reach past a specifier. For most of the
 * vocabulary that is exactly right: `kernel-api-drift` and `forgotten-export` change code. But
 * `entry-split` says the import now comes from a DIFFERENT published entry, and which entry an
 * import names lives entirely inside the specifier string, so such a row is specifier-only by
 * construction. Five rows claim it. Two of them passed the arm only because Prettier happened to
 * re-wrap their clause when the new specifier changed length, which is to say the arm was being
 * satisfied by whitespace, and wave 1's move made that visible by erasing the reflow.
 *
 * WHAT THIS GIVES UP, said plainly. For these reasons the gate can no longer tell `rewritten` from
 * `carried` mechanically, because the difference is whether a specifier moved WITHIN the package or
 * ACROSS a published entry boundary, and nothing in the pair records which. That is a judgement a
 * reviewer makes from the reason word. The alternative was re-verdicting two rows the carry
 * measured, on the strength of a formatter, which would have moved a count rather than corrected a
 * rule.
 */
export const SPECIFIER_REASONS = ['entry-split', 'package-identity', 'test-kit-home']

/** Replace every string literal with a placeholder, so two texts compare past their specifiers. */
export const blankSpecifiers = (text) =>
  text.replace(/(['"])[^'"\n]*\1/g, (m) => `${m[0]}SPECIFIER${m[0]}`)

/**
 * The same text with its literals blanked, the reflow a specifier change forces erased, and nothing
 * else touched.
 *
 * WHY A REFLOW HAS TO BE ADMITTED, and it is sol's finding before it is this bundle's.
 * `check-carried-diff.mjs`'s `judgeMechanical` already carries the sentence: `formatting` admits "a
 * trailing comma the formatter drops, which Prettier 3.8.4 does when a move shortens a specifier
 * enough to join a multi-line clause into one line". Wave 1's second batch is that sentence at
 * scale. `'../types/model_catalog.js'` to `'../config/model_catalog.js'` is one character longer and
 * pushes a clause past the print width, so Prettier splits it; elsewhere a shorter specifier joins
 * one. Eighteen lines across the batch, and the formatting change is CAUSED by the specifier change
 * rather than smuggled in beside it.
 *
 * WHAT IT DELIBERATELY DOES NOT ERASE. Comments survive, because they are not whitespace and not a
 * literal, and that is load-bearing: the mover's first version rewrote a path inside a comment and
 * this is one of the two things that would catch it. Identifiers, numbers, keywords and operators
 * all survive. What goes is whitespace runs and a trailing comma before a closer, which are the two
 * degrees of freedom Prettier has when it re-wraps a clause whose length changed.
 *
 * The alternative was moving fifteen rows from `carried` to `rewritten`, which would have been a
 * false record: those bodies were not rewritten, they were re-wrapped by a formatter, and the
 * vocabulary is what makes the two classes countable.
 */
export const reflowed = (text) =>
  blankSpecifiers(text)
    .replace(/,(\s*[}\])])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()

/** Is every pair's change confined to a string literal, and to the reflow that change forces? */
export function specifierOnly(pairs) {
  return pairs.every(([from, to]) => reflowed(from) === reflowed(to))
}

/**
 * The body a row's rewrites, reversed, produce from the landed body.
 *
 * A pair whose new text is EMPTY is skipped rather than applied, and rule 6 is what reports it. This is
 * not tidiness: `''` splits a string into its characters, so reversing a deletion by replacement
 * inserts the deleted text between every character of the file and rule 1 then prints a hash nobody can
 * read. The carry's own first hand map contained exactly that pair, to delete a line that a const
 * import replaced, and this is what it cost. A deletion is expressed by giving the pair enough
 * surrounding context that the new text is not empty.
 */
export function reverse(landed, rewrites) {
  let out = landed
  // LAST PAIR FIRST, because undoing a composition runs it backwards. The pairs are not independent:
  // the AI's own `package.json` carries a specifier swap the router made AND a hand-written block that
  // ADDS devDependencies naming the new specifier, so undoing the swap first rewrote text the block's
  // own pair then failed to find, and rule 1 printed two hashes with no hint of why. Undone backwards
  // the block goes first, taking its added lines with it, and the swap then has exactly the one
  // occurrence it started from.
  //
  // This is not a proof that every composition inverts, and it is not meant to be one. Where it does
  // not, rule 1 is RED and the pairs have to be restructured, which is the right place for that work
  // to surface.
  for (let i = rewrites.length - 1; i >= 0; i -= 1) {
    const [from, to] = rewrites[i]
    if (to === '') continue
    out = out.split(to).join(from)
  }
  return out
}

/** Is this row's body a GENERATED artefact, held by the tool that generates it rather than by rule 1? */
export const isRegenerated = (row) => row.verdict === 'regenerated'

/** The one shape a `regenerated` row may have: an api-extractor golden under `etc/`. */
export const GENERATED_PATH = /^etc\/[A-Za-z0-9_.-]+\.api\.md$/

/**
 * Rule 1: every row's landed body, reversed, is the frozen body.
 *
 * A `regenerated` row is SKIPPED, and the reason is that rule 1 would be the wrong question. An
 * api-extractor golden is not source: it is the output of running the extractor over the built
 * package, so the landed body is not the frozen body plus a list of edits and no list of edits could
 * make it one. Storing both texts as a pair was the first shape tried and it put 170 KB of generated
 * markdown into this ledger to assert something that is false by construction.
 *
 * What holds them instead is STRONGER than a reversal. `scripts/check-api-report.mjs` re-runs
 * api-extractor on every pass and refuses when a committed golden differs from a fresh extraction by
 * one character, so a hand edit to a golden is red there rather than here. The frozen blob stays in
 * the row, so the baseline the carry started from is still recorded and still diffable; what the row
 * stops claiming is that the two are the same file.
 */
export function checkReversal(ledger, bodyOf) {
  const violations = []
  for (const [path, row] of Object.entries(ledger)) {
    if (isRegenerated(row)) continue
    const landed = bodyOf(path)
    if (landed === null) {
      violations.push(`${path}: the ledger names it and no body was readable at ${row.to}`)
      continue
    }
    const back = blobId(Buffer.from(reverse(landed, row.rewrites), 'latin1'))
    if (back !== row.frozenBlob) {
      violations.push(
        `${path}: reversing ${row.rewrites.length} rewrite(s) gives ${back} and the row records ${row.frozenBlob}`
      )
    }
  }
  return violations
}

/** Rule 2: the census and the ledger name the same files, in both directions. */
export function checkCoverage(census, ledger) {
  const violations = []
  const rowed = new Set(Object.keys(ledger))
  const unrowed = Object.keys(census.files).filter((p) => !rowed.has(p))
  for (const path of unrowed)
    violations.push(`${path}: the census carries it and no ledger row lands it`)
  for (const path of rowed) {
    if (census.files[path] === undefined)
      violations.push(`${path}: a ledger row lands it and the census has no such file`)
  }
  return { violations, unrowed: unrowed.length }
}

/** Rule 3: a row's recorded frozen blob is the census's. */
export function checkBlobs(census, ledger) {
  const violations = []
  for (const [path, row] of Object.entries(ledger)) {
    const inCensus = census.files[path]
    if (inCensus === undefined) continue
    if (inCensus.blob !== row.frozenBlob) {
      violations.push(
        `${path}: the row records ${row.frozenBlob} and the census says ${inCensus.blob}`
      )
    }
  }
  return violations
}

/** Rule 4: every row's destination is derived from its own key and is a file that exists. */
export function checkDestinations(ledger, exists) {
  const violations = []
  for (const [path, row] of Object.entries(ledger)) {
    const expected = `${DESTINATION_ROOT}/${path}`
    if (row.to !== expected)
      violations.push(`${path}: the row lands at ${row.to} and its key says ${expected}`)
    else if (!exists(row.to)) violations.push(`${path}: nothing exists at ${row.to}`)
  }
  return violations
}

/** Rule 5: the verdict word is judged against the rewrites it describes. */
export function checkVerdicts(ledger) {
  const violations = []
  for (const [path, row] of Object.entries(ledger)) {
    const only = specifierOnly(row.rewrites)
    if (row.verdict === 'carried') {
      if (!only) violations.push(`${path}: it is carried and a rewrite reaches past a specifier`)
      if (row.why !== undefined)
        violations.push(`${path}: it is carried and carries a reason, which only a rewrite needs`)
    } else if (row.verdict === 'rewritten') {
      const reasonsAboutTheSpecifier = (Array.isArray(row.why) ? row.why : [row.why]).every((r) =>
        SPECIFIER_REASONS.includes(r)
      )
      if (only && !reasonsAboutTheSpecifier) {
        violations.push(
          `${path}: it is rewritten and every rewrite is specifier only, so the word is unearned`
        )
      }
      // A file may be rewritten for more than one reason, and the provider is: its call sites move for
      // a rename AND its optional peer is a package this repository does not have. Folding two classes
      // into one word to keep the field a string would have made the counts lie about which is which.
      const reasons = Array.isArray(row.why) ? row.why : [row.why]
      if (reasons.length === 0 || !reasons.every((r) => REWRITE_REASONS.includes(r))) {
        violations.push(
          `${path}: its reason is ${JSON.stringify(row.why)} and the vocabulary is ${REWRITE_REASONS.join(', ')}`
        )
      }
    } else if (row.verdict === 'regenerated') {
      if (!GENERATED_PATH.test(path)) {
        violations.push(
          `${path}: it is regenerated, and the only generated artefact this carry has is an ` +
            `api-extractor golden under etc/. A source file does not get to opt out of rule 1`
        )
      }
      if (row.rewrites.length !== 0) {
        violations.push(
          `${path}: it is regenerated and lists ${row.rewrites.length} rewrite(s), which nothing reverses`
        )
      }
      if (row.why !== 'regenerated-golden') {
        violations.push(
          `${path}: its reason is ${JSON.stringify(row.why)} and a regenerated row's reason is regenerated-golden`
        )
      }
    } else {
      violations.push(
        `${path}: its verdict is ${JSON.stringify(row.verdict)} and the words are carried, rewritten and regenerated`
      )
    }
  }
  return violations
}

/**
 * Rule 6: every pair describes a replacement that is there to undo.
 *
 * IT SKIPS A DECLARED ROW, and the reason is a measurement rather than caution. D1-I1's first run
 * reported three files whose pairs were all true, and chasing it found that for a row some later
 * node has declared there is NO body where every pair holds:
 *
 *   - At `landedCommit`, which is `70cd53a` and the end of the carry, wave 1's move pairs are
 *     absent, because wave 1 APPENDED them to 175 ledger rows afterwards. Measured on
 *     `src/providers/claude_provider.ts`: that body carries `'../define_config.js'` once and the
 *     pair's post-move text zero times.
 *   - In the TREE, the pairs a declared edit destroyed are absent, which is what declaring the row
 *     exists to permit. Reading the tree instead turned this rule red over 24 pairs across ten
 *     files, every one of them a row node B1 had already declared.
 *
 * The body those pairs describe is the state between the declaring edit and the one before it, which
 * is a different commit for every row and no longer reachable from one name. Rule 1 is unaffected
 * because `reverse` walks past a pair it cannot find, which is the tolerance this rule deliberately
 * does not have, and because for a declared row rule 1 reverses the landed body, where every
 * CARRY-era pair is still exercised.
 *
 * So what goes unchecked here is narrower than it looks: the move pairs wave 1 appended to rows a
 * later node declared. Those are the subject of `check-rename-only.mjs`, which proves over its closed
 * `bc03576..d9fb2ca` range that every one of wave 1's 452 re-points carries no change outside a
 * string literal. A gate holding what another gate already holds is the redundant device this
 * bundle punishes; a gate reporting a true pair as an invention is worse.
 */
export function checkPairs(ledger, bodyOf, declared = new Set()) {
  const violations = []
  for (const [path, row] of Object.entries(ledger)) {
    if (isRegenerated(row) || declared.has(path)) continue
    const landed = bodyOf(path)
    if (landed === null) continue
    // WALKED THE WAY `reverse` WALKS IT, last pair first, and the reason is in the docblock above.
    // Reading every pair against the RAW landed body assumes the pairs are independent, which
    // `reverse`'s own comment says they are not.
    let current = landed
    for (let i = row.rewrites.length - 1; i >= 0; i -= 1) {
      const [from, to] = row.rewrites[i]
      if (to === '') {
        violations.push(
          `${path}: a rewrite replaces with the empty string, which is a deletion and has no anchor to reverse`
        )
        continue
      }
      if (from === to) {
        violations.push(
          `${path}: a rewrite replaces text with itself, which records an edit that never happened`
        )
        continue
      }
      // EITHER THE PAIR APPLIES, OR ITS EFFECT IS ALREADY THERE. The second arm is not slack: four
      // rows carry a narrow pair that a broader one earlier in the reversal already performs, for
      // instance `src/async/index.ts` recording both the whole `import { tenancy } from '...'` line
      // and the bare specifier inside it. Those pairs are redundant rather than false, the carry
      // wrote them that way, and rule 1 is green over every one. Demanding that each pair still find
      // its own text would turn a true record red for being said twice.
      if (!current.includes(to)) {
        if (!current.includes(from)) {
          violations.push(
            `${path}: a rewrite replaces with text the body does not carry at its turn in the reversal`
          )
        }
        continue
      }
      current = current.split(to).join(from)
    }
  }
  return violations
}

/** Rule 7: the census is what the frozen tree holds, in both directions. */
export function checkCensusAgainstFrozen(census, frozen) {
  const violations = []
  for (const [path, row] of Object.entries(census.files)) {
    const there = frozen.get(path)
    if (there === undefined)
      violations.push(`${path}: the census carries it and ${FROZEN_COMMIT} does not`)
    else if (there !== row.blob)
      violations.push(`${path}: the census says ${row.blob} and ${FROZEN_COMMIT} says ${there}`)
  }
  for (const path of frozen.keys()) {
    if (census.files[path] === undefined)
      violations.push(`${path}: ${FROZEN_COMMIT} carries it and the census does not`)
  }
  return violations
}

/** The `path -> blob` map of a `git ls-tree -r` run, keyed inside the package. */
/**
 * A ledger key as the blob map of a landed commit spells it.
 *
 * `onDisk` takes a REPO-relative path and `blobsFrom` keys PACKAGE-relative ones, so the prefix goes
 * on for the rename and comes back off for the lookup. Getting that wrong answered null for every
 * pinned row and rule 8 reported both bodies unreadable, which is the right report for the wrong
 * reason, so it has cases of its own.
 */
export function landedKey(path, onDisk, prefix = DESTINATION_ROOT) {
  return onDisk(`${prefix}/${path}`).slice(prefix.length + 1)
}

export function blobsFrom(lsTree, prefix = DESTINATION_ROOT) {
  const out = new Map()
  for (const line of lsTree.split('\n')) {
    if (line.trim() === '') continue
    const parsed = /^\d{6} blob ([0-9a-f]{40})\t(.+)$/.exec(line)
    if (parsed === null) continue
    const [, blob, path] = parsed
    if (path.startsWith(`${prefix}/`)) out.set(path.slice(prefix.length + 1), blob)
  }
  return out
}

/** A declaration of a later wave's edits, or `null` where none is committed. */
export function readDeclaration(root = ROOT) {
  const at = join(root, WAVE_EDITS)
  if (!existsSync(at)) return null
  const parsed = JSON.parse(readFileSync(at, 'utf8'))
  if (!/^[0-9a-f]{40}$/.test(String(parsed.landedCommit ?? ''))) {
    throw new Error(
      `${WAVE_EDITS}: landedCommit is ${JSON.stringify(parsed.landedCommit)} and it must be a full 40-character commit id`
    )
  }
  // A ROW MAY OVERRIDE IT, and the override is validated as strictly as the document's. A short sha
  // or a typo would otherwise fall through to the document's pin and read as a row that simply did
  // not override, which is the silent-fallback shape this file is full of refusals about.
  for (const [path, row] of Object.entries(parsed.edits ?? {})) {
    if (row?.landedCommit === undefined) continue
    if (!/^[0-9a-f]{40}$/.test(String(row.landedCommit))) {
      throw new Error(
        `${WAVE_EDITS}: ${path} pins landedCommit ${JSON.stringify(row.landedCommit)} and a row's own pin ` +
          'must be a full 40-character commit id too'
      )
    }
  }
  return parsed
}

/** Rule 8: a declared edit changed something, and an undeclared one is rule 1's business. */
export function checkDeclarations(declaration, treeOf, landedOf) {
  if (declaration === null) return []
  const violations = []
  for (const path of Object.keys(declaration.edits ?? {})) {
    const row = declaration.edits[path]
    if (typeof row?.why !== 'string' || row.why.trim() === '') {
      violations.push(`${path}: it declares a later edit and gives no reason`)
    }
    const tree = treeOf(path)
    const landed = landedOf(path)
    if (tree === null || landed === null) {
      violations.push(`${path}: it declares a later edit and one of its two bodies was unreadable`)
    } else if (tree === landed) {
      violations.push(
        `${path}: it declares a later edit and the tree still holds the body the carry landed`
      )
    }
  }
  return violations
}

const selfGit = (...args) =>
  execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })

function corpusFrom(argv, env = process.env) {
  const at = argv.indexOf('--corpus')
  const fromArgv = at === -1 ? undefined : argv[at + 1]?.trim()
  if (fromArgv) return resolve(fromArgv)
  const fromEnv = env.SOL_FROZEN_CORPUS?.trim()
  return fromEnv ? resolve(fromEnv) : null
}

function main(argv) {
  const censusAt = join(ROOT, CENSUS)
  const ledgerAt = join(ROOT, LEDGER)
  if (!existsSync(censusAt)) {
    console.error(`check-ai-carried-diff: ${CENSUS} is missing, so there is no subject to judge.`)
    process.exit(2)
  }
  const census = JSON.parse(readFileSync(censusAt, 'utf8'))
  const ledger = existsSync(ledgerAt) ? JSON.parse(readFileSync(ledgerAt, 'utf8')) : {}

  let declaration
  try {
    declaration = readDeclaration()
  } catch (error) {
    console.error(`check-ai-carried-diff: ${error.message}`)
    process.exit(2)
  }

  /**
   * The blob map of one commit, cached, because a row may name its own.
   *
   * A ROW NAMES ITS OWN `landedCommit` WHEN THE DOCUMENT'S IS NOT THE BODY ITS EDIT STARTED FROM,
   * and D1-I1 is what measured the need. The document pins `70cd53a`, the end of the carry, and
   * that was the right body until wave 1 APPENDED its move pairs to 175 ledger rows. Reversing
   * those extra pairs against a pre-move body is a no-op for most rows and is not for
   * `src/index.ts`, whose 72 pairs reverse to `6e691e01` from the `70cd53a` body and to the frozen
   * `3961d96e` from wave 1's end. So one name cannot serve both: the 37 rows node B1 declared ran
   * BEFORE the move and their edit started from `70cd53a`, while a row declared now starts from
   * `c680201`, and advancing the document's pin would make rule 8 compare every old row against a
   * body that already contains its edit and call the absence of a change a violation.
   */
  const treeCache = new Map()
  const treeAt = (commit) => {
    if (treeCache.has(commit)) return treeCache.get(commit)
    let tree
    try {
      tree = blobsFrom(selfGit('ls-tree', '-r', commit, DESTINATION_ROOT))
    } catch {
      console.error(
        `check-ai-carried-diff: this repository does not hold the landed commit ${commit} that ` +
          `${WAVE_EDITS} pins, so the bodies the carry landed cannot be read.`
      )
      process.exit(2)
    }
    treeCache.set(commit, tree)
    return tree
  }

  /**
   * The commit a row's landed body should be read at, and the key to read it under.
   *
   * The key is tried BOTH ways, frozen and renamed, because whether a commit predates wave 1 is not
   * something this gate can know from a sha and guessing it is how a lookup silently answers null.
   * A pre-move tree holds the frozen key, a post-move tree holds today's, and no tree holds both.
   */
  const landedAt = (path) => {
    const row = declaration?.edits?.[path]
    const commit =
      typeof row?.landedCommit === 'string' ? row.landedCommit : declaration?.landedCommit
    if (commit === undefined) return null
    const tree = treeAt(commit)
    const renamed = landedKey(path, onDisk)
    return tree.get(renamed) ?? tree.get(path) ?? null
  }

  const declared = new Set(Object.keys(declaration?.edits ?? {}))

  // THE LEDGER SPELLS A PATH THE WAY THE CARRY SPELLED IT, and wave 1 of the rebuild moves the
  // files underneath it. Rule 4 DERIVES a destination from the census key, so a moved file is red
  // there by construction and no edit to `to` could clear it: the row would then disagree with its
  // own key. The map is what reconciles the two, and it is read here rather than inside the rules so
  // that every rule stays a pure function of what it is handed, which is what lets the self-test
  // drive them with fixtures and no disk.
  const renames = readRenames(ROOT)
  const onDisk = (relative) => todayPath(relative, renames)
  const readLatin1 = (relative) => {
    const at = join(ROOT, onDisk(relative))
    return existsSync(at) ? readFileSync(at).toString('latin1') : null
  }
  const landedBody = (path) => {
    const blob = landedAt(path)
    if (blob === null) return null
    return execFileSync('git', ['-C', ROOT, 'cat-file', 'blob', blob], {
      maxBuffer: 1 << 28,
    }).toString('latin1')
  }
  // A declared row is reversed against the body the carry LANDED and not the tree's, which is what lets
  // a rail edit these files without turning the whole carry red.
  const bodyOf = (path) =>
    declared.has(path) ? landedBody(path) : readLatin1(`${DESTINATION_ROOT}/${path}`)

  const r1 = checkReversal(ledger, bodyOf)
  const { violations: r2, unrowed } = checkCoverage(census, ledger)
  const r3 = checkBlobs(census, ledger)
  const r4 = checkDestinations(ledger, (p) => existsSync(join(ROOT, onDisk(p))))
  const r5 = checkVerdicts(ledger)
  const r6 = checkPairs(ledger, bodyOf, declared)
  const r8 = checkDeclarations(
    declaration,
    (p) => readLatin1(`${DESTINATION_ROOT}/${p}`),
    landedBody
  )

  const corpus = corpusFrom(argv)
  let r7 = []
  let seventh =
    'NOT RUN, because no --corpus was given and the frozen monorepo is the only root that answers it'
  if (corpus !== null) {
    if (!existsSync(join(corpus, '.git'))) {
      console.error(
        `check-ai-carried-diff: ${corpus} is not a git repository, so it cannot be the frozen corpus.`
      )
      process.exit(2)
    }
    const frozen = blobsFrom(
      execFileSync('git', ['-C', corpus, 'ls-tree', '-r', FROZEN_COMMIT, DESTINATION_ROOT], {
        encoding: 'utf8',
        maxBuffer: 1 << 28,
      })
    )
    if (frozen.size === 0) {
      console.error(
        `check-ai-carried-diff: ${FROZEN_COMMIT}:${DESTINATION_ROOT} is empty in ${corpus}.`
      )
      process.exit(2)
    }
    r7 = checkCensusAgainstFrozen(census, frozen)
    seventh = `${frozen.size} file(s) of ${FROZEN_COMMIT} in ${corpus}, held both ways`
  }

  const verdicts = {}
  for (const row of Object.values(ledger)) verdicts[row.verdict] = (verdicts[row.verdict] ?? 0) + 1
  const rules = [
    ['rule 1: every landed body reverses to its frozen blob', r1],
    ['rule 2: the census and the ledger name the same files', r2],
    ['rule 3: every row records the blob the census holds', r3],
    ['rule 4: every destination is derived and exists', r4],
    ['rule 5: every verdict word is earned', r5],
    ['rule 6: every rewrite describes a replacement that is there', r6],
    ['rule 7: the census is the frozen tree', r7],
    ['rule 8: every declared later edit changed something', r8],
  ]

  console.log(
    `check-ai-carried-diff: ${Object.keys(census.files).length} file(s) in the census, ${Object.keys(ledger).length} ` +
      `landed, ${unrowed} unrowed`
  )
  console.log(
    `  verdicts: ${
      Object.entries(verdicts)
        .map(([v, n]) => `${v} ${n}`)
        .join(', ') || 'none'
    }`
  )
  console.log(`  rule 7: ${seventh}`)
  if (declaration !== null) {
    const pinned = Object.values(declaration.edits ?? {}).filter(
      (row) => typeof row?.landedCommit === 'string'
    ).length
    console.log(
      `  rule 8: ${declared.size} row(s) declare a later edit, against ${declaration.landedCommit.slice(0, 7)} ` +
        `(${pinned} pin a commit of their own)`
    )
  }

  let failed = 0
  for (const [label, violations] of rules) {
    if (violations.length === 0) continue
    failed += 1
    console.error(`\n${label}: ${violations.length} violation(s)`)
    for (const v of violations.slice(0, 25)) console.error(`  - ${v}`)
    if (violations.length > 25) console.error(`  ... and ${violations.length - 25} more`)
  }
  if (failed > 0) process.exit(1)
  console.log('  every rule clean')
}

function selfTest() {
  let cases = 0
  let failures = 0
  const ok = (label, condition) => {
    cases += 1
    if (!condition) {
      failures += 1
      console.error(`  FAIL ${label}`)
    }
  }
  const red = (label, violations, fragment) => {
    cases += 1
    if (violations.length === 0) {
      failures += 1
      console.error(`  FAIL ${label}: nothing was reported`)
    } else if (!violations.some((v) => v.includes(fragment))) {
      failures += 1
      console.error(`  FAIL ${label}: ${violations.join(' | ')}`)
    }
  }

  const FROZEN = "import { A } from 'old'\nconst x = 1\n"
  const LANDED = "import { A } from 'new'\nconst x = 1\n"
  const BLOB = blobId(Buffer.from(FROZEN, 'latin1'))
  const pair = [["import { A } from 'old'", "import { A } from 'new'"]]
  const row = { to: 'packages/ai/src/a.ts', frozenBlob: BLOB, verdict: 'carried', rewrites: pair }
  const ledger = { 'src/a.ts': row }
  const census = { files: { 'src/a.ts': { blob: BLOB, bytes: FROZEN.length } } }
  const body = (p) => (p === 'src/a.ts' ? LANDED : null)

  ok('rule 1 is clean over a row that reverses', checkReversal(ledger, body).length === 0)
  red(
    'rule 1 is red when the landed body carries an edit no pair lists',
    checkReversal(ledger, () => `${LANDED}// a hand was here\n`),
    'gives'
  )
  red(
    'rule 1 is red when a pair is removed',
    checkReversal({ 'src/a.ts': { ...row, rewrites: [] } }, body),
    'gives'
  )
  red(
    'rule 1 is red when the recorded blob is wrong',
    checkReversal({ 'src/a.ts': { ...row, frozenBlob: 'f'.repeat(40) } }, body),
    'records'
  )
  red(
    'rule 1 is red when nothing is readable at the destination',
    checkReversal(ledger, () => null),
    'no body was readable'
  )
  ok(
    'rule 1 reverses a split, where one statement became two',
    checkReversal(
      {
        'src/b.ts': {
          to: 'packages/ai/src/b.ts',
          frozenBlob: blobId(Buffer.from("import { A, B } from 'old'\n", 'latin1')),
          verdict: 'rewritten',
          why: 'entry-split',
          rewrites: [
            ["import { A, B } from 'old'", "import { A } from 'one'\nimport { B } from 'two'"],
          ],
        },
      },
      () => "import { A } from 'one'\nimport { B } from 'two'\n"
    ).length === 0
  )
  ok(
    'rule 1 reverses a body carrying a NUL byte',
    checkReversal(
      {
        'src/n.ts': {
          to: 'packages/ai/src/n.ts',
          frozenBlob: blobId(Buffer.from("import { A } from 'old'\n\u0000\n", 'latin1')),
          verdict: 'carried',
          rewrites: pair,
        },
      },
      () => "import { A } from 'new'\n\u0000\n"
    ).length === 0
  )

  ok('rule 2 is clean when the two agree', checkCoverage(census, ledger).violations.length === 0)
  ok(
    'rule 2 counts the unrowed',
    checkCoverage({ files: { ...census.files, 'src/z.ts': { blob: 'z' } } }, ledger).unrowed === 1
  )
  red(
    'rule 2 is red over a census file no row lands',
    checkCoverage({ files: { ...census.files, 'src/z.ts': { blob: 'z' } } }, ledger).violations,
    'no ledger row lands it'
  )
  red(
    'rule 2 is red over a row the census does not carry',
    checkCoverage(census, { ...ledger, 'src/ghost.ts': row }).violations,
    'the census has no such file'
  )
  red(
    'rule 2 is red over an empty ledger, which is the carry not yet taken',
    checkCoverage(census, {}).violations,
    'no ledger row'
  )

  ok('rule 3 is clean when the blobs agree', checkBlobs(census, ledger).length === 0)
  red(
    'rule 3 is red when a row disagrees with the census',
    checkBlobs(census, { 'src/a.ts': { ...row, frozenBlob: 'a'.repeat(40) } }),
    'the census says'
  )

  ok(
    'rule 4 is clean over a derived destination that exists',
    checkDestinations(ledger, () => true).length === 0
  )
  red(
    'rule 4 is red over a destination the key does not derive',
    checkDestinations({ 'src/a.ts': { ...row, to: 'packages/ai/src/elsewhere.ts' } }, () => true),
    'its key says'
  )
  red(
    'rule 4 is red over a destination that does not exist',
    checkDestinations(ledger, () => false),
    'nothing exists at'
  )

  ok(
    'rule 5 admits a carried row whose rewrites are specifier only',
    checkVerdicts(ledger).length === 0
  )
  red(
    'rule 5 refuses a carried row that reaches past a specifier',
    checkVerdicts({ 'src/a.ts': { ...row, rewrites: [['a', 'b']] } }),
    'reaches past a specifier'
  )
  red(
    'rule 5 refuses a carried row that carries a reason',
    checkVerdicts({ 'src/a.ts': { ...row, why: 'entry-split' } }),
    'only a rewrite needs'
  )
  red(
    'rule 5 refuses a rewritten row whose rewrites are specifier only, so the cautious word is not free',
    checkVerdicts({ 'src/a.ts': { ...row, verdict: 'rewritten', why: 'kernel-api-drift' } }),
    'the word is unearned'
  )
  ok(
    'rule 5 EXEMPTS a reason whose whole subject is the specifier, because no pair records which entry it names',
    checkVerdicts({ 'src/a.ts': { ...row, verdict: 'rewritten', why: 'entry-split' } }).length === 0
  )
  red(
    'the exemption is per reason and not per row: one non-specifier reason brings the arm back',
    checkVerdicts({
      'src/a.ts': { ...row, verdict: 'rewritten', why: ['entry-split', 'kernel-api-drift'] },
    }),
    'the word is unearned'
  )
  red(
    'rule 5 refuses a reason outside the vocabulary',
    checkVerdicts({
      'src/a.ts': { ...row, verdict: 'rewritten', why: 'because', rewrites: [['a', 'b']] },
    }),
    'the vocabulary is'
  )
  red(
    'rule 5 refuses a rewritten row with no reason at all',
    checkVerdicts({ 'src/a.ts': { ...row, verdict: 'rewritten', rewrites: [['a', 'b']] } }),
    'the vocabulary is'
  )
  ok(
    'rule 5 admits two reasons on one row, because a file can move for two classes at once',
    checkVerdicts({
      'src/a.ts': {
        ...row,
        verdict: 'rewritten',
        why: ['wave-6-rename', 'absent-optional-peer'],
        rewrites: [['a', 'b']],
      },
    }).length === 0
  )
  red(
    'rule 5 refuses a list of reasons with a word outside the vocabulary',
    checkVerdicts({
      'src/a.ts': {
        ...row,
        verdict: 'rewritten',
        why: ['wave-6-rename', 'because'],
        rewrites: [['a', 'b']],
      },
    }),
    'the vocabulary is'
  )
  red(
    'rule 5 refuses an empty list of reasons, which is a reason field with nothing in it',
    checkVerdicts({
      'src/a.ts': { ...row, verdict: 'rewritten', why: [], rewrites: [['a', 'b']] },
    }),
    'the vocabulary is'
  )
  red(
    'rule 5 refuses a fourth verdict word',
    checkVerdicts({ 'src/a.ts': { ...row, verdict: 'departs' } }),
    'the words are carried, rewritten and regenerated'
  )
  const gen = {
    to: 'packages/ai/etc/x.api.md',
    frozenBlob: BLOB,
    verdict: 'regenerated',
    why: 'regenerated-golden',
    rewrites: [],
  }
  ok(
    'rule 5 admits a regenerated golden under etc/',
    checkVerdicts({ 'etc/x.api.md': gen }).length === 0
  )
  red(
    'rule 5 refuses a regenerated row that is not a golden, so source cannot opt out of rule 1',
    checkVerdicts({ 'src/a.ts': { ...gen, to: 'packages/ai/src/a.ts' } }),
    'A source file does not get to opt out'
  )
  red(
    'rule 5 refuses a regenerated row that lists rewrites, which nothing reverses',
    checkVerdicts({ 'etc/x.api.md': { ...gen, rewrites: [['a', 'b']] } }),
    'which nothing reverses'
  )
  red(
    'rule 5 refuses a regenerated row with another reason',
    checkVerdicts({ 'etc/x.api.md': { ...gen, why: 'entry-split' } }),
    "a regenerated row's reason is regenerated-golden"
  )
  ok(
    'rule 1 SKIPS a regenerated row, because its body is an extraction and not the frozen body plus edits',
    checkReversal({ 'etc/x.api.md': gen }, () => 'anything at all').length === 0
  )
  ok(
    'rule 6 skips a regenerated row too',
    checkPairs({ 'etc/x.api.md': gen }, () => 'anything').length === 0
  )

  ok(
    'rule 6 is clean when both texts are where they should be',
    checkPairs(ledger, body).length === 0
  )
  red(
    'rule 6 is red over a pair whose new text is not in the landed body',
    checkPairs(
      {
        'src/a.ts': {
          ...row,
          rewrites: [["import { A } from 'old'", "import { A } from 'invented'"]],
        },
      },
      body
    ),
    'does not carry'
  )
  red(
    'rule 6 is red over a deletion, whose empty replacement has no anchor',
    checkPairs({ 'src/a.ts': { ...row, rewrites: [['const gone = 1\n', '']] } }, body),
    'has no anchor to reverse'
  )
  ok(
    'rule 6 ADMITS a new text the landed body carries twice, because reversing both is right where both came from the same text',
    checkPairs(
      {
        'src/t.ts': {
          to: 'packages/ai/src/t.ts',
          frozenBlob: blobId(
            Buffer.from("declare module 'old'\nimport { A } from 'old'\n", 'latin1')
          ),
          verdict: 'carried',
          rewrites: [["'old'", "'new'"]],
        },
      },
      () => "declare module 'new'\nimport { A } from 'new'\n"
    ).length === 0
  )
  ok(
    'rule 6 ADMITS a pair whose new text sits inside another pair, because the reversal undoes them backwards',
    checkPairs(
      {
        'src/t.ts': {
          to: 'packages/ai/src/t.ts',
          frozenBlob: 'unused by rule 6',
          verdict: 'rewritten',
          reason: 'entry-split',
          // The move's pair is LAST, so the reversal applies it FIRST and hands the carry's pair
          // back the exact text it was written against. This is `src/async/index.ts`.
          rewrites: [
            ['} from "./a.js"', '} from "./a.js"\nexport type { E } from "../old/e.js"'],
            ['"../old/e.js"', '"../runtime/e.js"'],
          ],
        },
      },
      () => '} from "./a.js"\nexport type { E } from "../runtime/e.js"\n'
    ).length === 0
  )

  // The skip, in both directions, because a skip that is always on checks nothing. The row's pair
  // names text the body does not carry, which is the shape D1-I1 met: with the path declared the
  // rule is silent, and with the same path undeclared it is the invention report it always was.
  const unfindable = {
    'src/d.ts': {
      to: 'packages/ai/src/d.ts',
      frozenBlob: 'unused by rule 6',
      verdict: 'carried',
      rewrites: [["from '../old/x.js'", "from '../moved/x.js'"]],
    },
  }
  // The key transform a pinned row's lookup goes through, which answered null for all eleven rows on
  // its first run because the prefix was not put on before the rename.
  const movedOnDisk = (repoRelative) =>
    repoRelative === 'packages/ai/src/index.ts' ? 'packages/ai/src/boot/index.ts' : repoRelative
  ok(
    'landedKey renames through a repo-relative path and answers a package-relative one',
    landedKey('src/index.ts', movedOnDisk) === 'src/boot/index.ts'
  )
  ok(
    'landedKey leaves a path the map does not rename alone',
    landedKey('src/other.ts', movedOnDisk) === 'src/other.ts'
  )

  ok(
    'rule 6 SKIPS a row a later node declared, whose pairs describe a body no name reaches',
    checkPairs(unfindable, () => 'nothing like either text', new Set(['src/d.ts'])).length === 0
  )
  ok(
    'rule 6 still reports the same row when nothing declares it',
    checkPairs(unfindable, () => 'nothing like either text', new Set()).length === 1
  )
  red(
    'rule 6 is red over a NULL pair, which rule 1 cannot see because reversing it changes nothing',
    checkPairs(
      {
        'src/a.ts': { ...row, rewrites: [["import { A } from 'old'", "import { A } from 'old'"]] },
      },
      body
    ),
    'replaces text with itself'
  )
  ok(
    'a deletion is skipped by the reversal rather than exploding it, so rule 1 prints a hash and not a novel',
    reverse('abc', [['gone', '']]) === 'abc'
  )

  const frozen = new Map([['src/a.ts', BLOB]])
  ok(
    'rule 7 is clean when the census is the tree',
    checkCensusAgainstFrozen(census, frozen).length === 0
  )
  red(
    'rule 7 is red over a census row the frozen tree lacks',
    checkCensusAgainstFrozen({ files: { ...census.files, 'src/z.ts': { blob: 'z' } } }, frozen),
    `${FROZEN_COMMIT} does not`
  )
  red(
    'rule 7 is red over a frozen file the census lacks',
    checkCensusAgainstFrozen(census, new Map([...frozen, ['src/z.ts', 'z']])),
    'the census does not'
  )
  red(
    'rule 7 is red over a blob the two disagree on',
    checkCensusAgainstFrozen({ files: { 'src/a.ts': { blob: 'a'.repeat(40) } } }, frozen),
    'says'
  )

  const tree = blobsFrom(`100644 blob ${'d'.repeat(40)}\tpackages/ai/src/a.ts\n`)
  ok(
    'a blob listing is keyed inside the package',
    tree.get('src/a.ts') === 'd'.repeat(40) && tree.size === 1
  )
  ok(
    'a listing outside the package contributes nothing',
    blobsFrom(`100644 blob ${'d'.repeat(40)}\tpackages/sol/src/a.ts\n`).size === 0
  )
  ok(
    'a tree entry is not a blob',
    blobsFrom(`040000 tree ${'d'.repeat(40)}\tpackages/ai/src\n`).size === 0
  )

  ok(
    'rule 8 over no declaration is clean',
    checkDeclarations(
      null,
      () => 'x',
      () => 'y'
    ).length === 0
  )
  ok(
    'rule 8 admits a declared row whose tree body moved',
    checkDeclarations(
      { edits: { 'src/a.ts': { why: 'D1' } } },
      () => 'changed',
      () => 'landed'
    ).length === 0
  )
  red(
    'rule 8 refuses a declaration the tree does not need',
    checkDeclarations(
      { edits: { 'src/a.ts': { why: 'D1' } } },
      () => 'same',
      () => 'same'
    ),
    'still holds the body the carry landed'
  )
  red(
    'rule 8 refuses a declared row with no reason',
    checkDeclarations(
      { edits: { 'src/a.ts': {} } },
      () => 'changed',
      () => 'landed'
    ),
    'gives no reason'
  )

  ok(
    'a specifier only pair blanks to the same text',
    blankSpecifiers("from 'a'") === blankSpecifiers("from 'b'")
  )
  ok(
    'a change outside a string does not blank away',
    blankSpecifiers("a from 'x'") !== blankSpecifiers("b from 'x'")
  )
  ok('an empty rewrite list is specifier only', specifierOnly([]))
  ok('a reversal with no pairs is the identity', reverse('abc', []) === 'abc')
  ok('a reversal replaces every occurrence', reverse('aXbXc', [['Y', 'X']]) === 'aYbYc')
  // The composition case, in the shape the real package.json hit: pair 1 swaps a name, pair 2 adds a
  // line that uses the NEW name. Undone in record order the swap eats the added line's name and the
  // second reversal finds nothing; undone backwards both invert.
  ok(
    "a later pair that introduces an earlier pair's new text still inverts",
    reverse('"sol": "1"\n"sol": "*"\n', [
      ['"old": "1"', '"sol": "1"'],
      ['"old": "1"\n', '"sol": "1"\n"sol": "*"\n'],
    ]) === '"old": "1"\n'
  )

  console.log(`check-ai-carried-diff --self-test: ${cases} case(s), ${failures} failure(s)`)
  if (failures > 0) process.exit(1)
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard that tests it is a silent no-op, and a run that examined nothing exits 0.
if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
