#!/usr/bin/env node
/**
 * The 183 confirmed locations are anchored by `file:line`, and a line number is not an anchor.
 *
 * `18-verification.md` section 7 item 1 says vendoring the 183 is **done**, and three documents
 * repeat it. It is done in the only sense a vendored file can be: the rows are here and
 * `build-coverage.mjs` holds every one of them against an invariant that claims it. What nothing
 * held is whether a row still names the code it was measured on, and measured on 2026-11-11 against
 * the frozen tree at `e861abd` the answer is that **60 of the 183 no longer do**. The carry rewrote
 * 38 files, `ai-wave-edits.json` declares 31 later edits, and the metering re-point of `c90ced5`
 * touched 16 AI sites; every one of those shifted the lines below it. Four of the five criticals are
 * in the drifted set.
 *
 * That is `01-diagnosis.md`'s R4 shape with the bundle's own work list as the subject: resolved,
 * validated, documented, and read by nobody in the one dimension that decides whether it is still
 * true. And it is about to get worse rather than better, because wave 1 moves all 165 files, which
 * is the same failure the bundle already names for its own mutant corpus: "any anchor quoting an
 * import specifier stops matching", so "a corpus carried across the move untouched is a corpus in
 * which nothing is plantable".
 *
 * WHY THIS LANDS BEFORE THE CORPUS AND NOT AFTER. Rule 1 of `18-verification.md` section 4 is
 * exactly-once anchoring, and it is what converts "the code moved" into a red run. But rule 1 can
 * only fire against an anchor somebody wrote, and an anchor written from TODAY's line at a drifted
 * location is a unique match on the wrong construct. Rule 1 cannot see that and never will: the
 * anchor would be correct by construction and wrong in fact. So the anchors are derived from the
 * tree the 183 were measured on, once, here, and a gate holds them afterwards.
 *
 * WHAT AN ANCHOR IS. The code text at the location, taken from the FROZEN file with comments
 * stripped, widened line by line until it occurs exactly once in today's file, also stripped. Both
 * sides go through `normalise`, which is one definition rather than two, because a comparison with a
 * stripper on one side only is the defect `check-mutant-campaigns.mjs` rule 2 was written for: a
 * docblock that mentions a symbol reads identically to code that uses it. Measured here, that is not
 * hypothetical in either direction: 7 of the 183 lines carry only a comment in the frozen tree, so
 * their `file:line` names the prose explaining the defect rather than the defect; and the retired
 * `isCarriedReservation` still appears twice in today's source, in the two docblocks that explain
 * what it was.
 *
 * TWO STATUSES, AND A SEPARATE FIELD FOR WHERE THE ANCHOR CAME FROM. The work list has exactly two
 * states, `open` and `closed`, because that is what a reader of the census needs; whether a human
 * chose the anchor is a different question and gets `anchorSource`. A `hand` row is a judgement a
 * reviewer should read, so it is counted separately and carries its reason.
 *
 * WHAT NEEDS A HAND AND WHY IT IS NOT GUESSED. Three derivations cannot be automatic:
 *
 *   - The anchor matches NOTHING. **This instrument cannot tell a repair from a failed derivation.**
 *     Measured: 4, and all four are Fase B's repairs (three are `isCarriedReservation`, retired by
 *     `ec2cc0f`; one is the embedding provider's unbounded `await res.json()`, bounded by `daf3c5e`).
 *     Verified with `git log -S` rather than read off a diff. A `closed` row names the commit.
 *   - The frozen line carries no code. Choosing the construct a prose line was pointing AT is a
 *     judgement, and a generator that guesses it would be inventing the subject of a mutant.
 *   - No widening is ever unique. Same reason.
 *
 * A BIRTH, NEVER AN OVERWRITE, which is `take-census.mjs`'s shape and for its reason. The output is
 * the subject every later mutant anchors to, so a command that can rewrite it in place makes the
 * drift this file exists to measure unmeasurable. `--check` re-derives and compares; a birth writes
 * only an absent file; replacing it is `git rm` plus a birth, one deletion and one creation in one
 * diff a reviewer reads.
 *
 * WHAT THIS CANNOT DO, said here rather than implied. It cannot tell whether an `open` anchor names
 * the construct the finding MEANT, only that it names the same text the finding was measured on. It
 * cannot check a hand row's reasoning at all, only that the row exists and that its claim about
 * today's tree holds. And it needs the frozen tree: with no `--corpus` there is no baseline, and a
 * drift measurement with no baseline reports every row as clean, so it REFUSES with exit 2 rather
 * than passing, which is `check-traceability.mjs`'s posture after 2026-11-03.
 *
 * Run:  node design/ai-rebuild/build-location-anchors.mjs --corpus 'C:\multitenancy-package'
 *       node design/ai-rebuild/build-location-anchors.mjs --check --corpus 'C:\multitenancy-package'
 *       node design/ai-rebuild/build-location-anchors.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { stripComments } from '../sol-build/carry-readers.mjs'
import { readRenames, todayPath } from './ai-renames.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..')

/** The tree the 183 were measured on. Not a default: the measurement means nothing against another. */
export const FROZEN_REF = 'e861abd'

const LOCATIONS = join(HERE, 'round1-locations.json')
const HAND = join(HERE, 'round1-anchor-hand.json')
const OUTPUT = join(HERE, 'round1-anchors.json')

/** How many extra lines a widening may take before the location is declared un-anchorable. */
const MAX_WIDEN = 6

/**
 * One definition of "the same code", used on the frozen side and on today's side.
 *
 * Comments become spaces of equal length rather than disappearing, which is `stripComments`'s own
 * contract and the reason it is reused rather than rewritten: every offset stays the offset in the
 * file. A line carrying only a comment therefore normalises to nothing, and a line with a trailing
 * comment keeps its code. Trailing whitespace goes, because that is what the comment left behind.
 * Interior whitespace does NOT: collapsing it would let a reformatted line match an anchor it is no
 * longer, and an anchor that matches a shape rather than a text cannot support rule 1's claim.
 */
export function normalise(source) {
  return stripComments(source)
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
}

/** Occurrences of `needle` in `haystack`, counted with overlap, because `split` lies on empty input. */
export function countOf(haystack, needle) {
  if (needle.length === 0) return 0
  let count = 0
  let at = 0
  for (;;) {
    at = haystack.indexOf(needle, at)
    if (at === -1) return count
    count += 1
    at += 1
  }
}

/**
 * The anchor for one location, derived from the frozen source and judged against today's.
 *
 * `kind` is the derivation's own verdict and not the row's status: `unique` is the only one that
 * becomes a row without a hand. `absent` means the text is gone, `prose` that the span carries no
 * code at all, `ambiguous` that no widening is ever unique.
 *
 * ## A CANDIDATE HAS TO IDENTIFY THE FROZEN CONSTRUCT BEFORE IT IS JUDGED AGAINST TODAY
 *
 * This loop used to widen only until the candidate was unique in TODAY'S file, and that is a
 * different question from "does this text name the construct the finding was measured on".
 * `08-cost-quota.md`'s Q1 is what measured the difference, and it is the same class this
 * instrument was built to close, arriving through a door nobody had tried: not a stale anchor, but
 * a derivation that NARROWS.
 *
 * `cost_gate.ts:359` is the worked case. Its frozen line is `return (`, which appears three times
 * in the frozen file, so the loop widened to two lines, took
 * `return (\n    perCall * calls +`, and that was right. Q1 then repaired that return into a
 * `wholeMicros(...)` call, which removed one of today's three matches; the next run found `return
 * (` unique in today's file at extra 0, accepted it, and pointed a high-severity row about
 * fractional micros at the `return (` inside `isModelPrice`, an unrelated predicate forty lines
 * away. Unique in today's tree, correct by construction, wrong in fact, and silent: the row would
 * have read `open` and MATCHING for ever, which is worse than red.
 *
 * So a candidate must occur exactly once in the FROZEN file as well. That is what makes it a name
 * for the construct rather than a string that happens to be rare right now, and it is the reason
 * the frozen side is counted at all: an ambiguous candidate carries no information about which of
 * its occurrences the line number meant.
 */
export function deriveAnchor(frozenSource, todaySource, line) {
  const frozenText = normalise(frozenSource)
  const frozen = frozenText.split('\n')
  const today = normalise(todaySource)

  // The location's OWN line decides whether there is anything to anchor. Widening exists for a line
  // of code that is not unique, never to reach past a line of prose into the next statement: that
  // would hand back a construct the finding was not measured on, with no sign that it had guessed.
  if ((frozen[line - 1] ?? '').trim().length === 0) return { kind: 'prose', anchor: '', lines: 0 }

  for (let extra = 0; extra <= MAX_WIDEN; extra += 1) {
    const candidate = frozen
      .slice(line - 1, line + extra)
      .join('\n')
      .trim()
    // Ambiguous where it came from is no anchor, whatever today's tree happens to hold.
    if (countOf(frozenText, candidate) !== 1) continue
    const hits = countOf(today, candidate)
    if (hits === 1) return { kind: 'unique', anchor: candidate, lines: extra + 1 }
    if (hits === 0) return { kind: 'absent', anchor: candidate, lines: extra + 1 }
  }
  return {
    kind: 'ambiguous',
    anchor: frozen
      .slice(line - 1, line + MAX_WIDEN)
      .join('\n')
      .trim(),
    lines: MAX_WIDEN + 1,
  }
}

/**
 * Derive every row. Pure given its two readers, so the self-test drives it with string fixtures and
 * no repository, which is the property `carry-readers.mjs` was moved out of `_evidence/` to get.
 */
export function derive(locations, readFrozen, readToday, hand) {
  const rows = []
  const problems = []

  for (const loc of locations) {
    const key = `${loc.file}:${loc.line}`
    const derived = deriveAnchor(readFrozen(loc.file), readToday(loc.file), loc.line)
    const declared = hand[key]

    if (derived.kind === 'unique') {
      // A HAND ROW OVER A CLEAN DERIVATION IS ADMITTED FOR EXACTLY ONE PURPOSE, and it took nine
      // instances to earn it. A repair that leaves its anchored line alone cannot close its row,
      // because rule 2 requires a closed row's anchor to match nothing, and until now it could not
      // say anything either: `reason` is a hand-row field and this branch refused every hand row,
      // so a cleanly-derived row whose defect was repaired in place read exactly like one nobody
      // had touched. That is `tool_input.ts:71`, `tool_executor.ts:332`, `:346`, `:351`, T7's two,
      // Q7's, Q1's `:353` and `:920`, and now `ai_audit_reader.ts:306`, all recorded as prose in
      // the gate's docblock because the census had no field for them.
      //
      // So `repairedBy` is a THIRD thing a row can say, and it is deliberately not a status:
      // the row stays `open`, its anchor still has to match exactly once, and the ratchet on
      // `closed` is untouched. What changes is that "repaired in place" becomes a counted,
      // commit-named fact a reader can total instead of a sentence somebody may not write. The
      // row may NOT carry an anchor of its own, because the derivation is clean and re-choosing
      // one here is how a census starts describing a tree it was not measured against.
      if (declared !== undefined) {
        if (declared.derivation !== 'unique' || declared.status !== 'open') {
          problems.push(
            `${key}: a hand row declares it and the anchor derives cleanly. The one admitted shape ` +
              `is { derivation: 'unique', status: 'open', repairedBy, reason }, for a defect ` +
              `repaired without its anchored line moving. Otherwise delete the row.`
          )
          continue
        }
        if (typeof declared.repairedBy !== 'string' || declared.repairedBy.length === 0) {
          problems.push(
            `${key}: a hand row over a clean derivation must name the commit that repaired the ` +
              `defect in \`repairedBy\`. Without it the row says nothing the derivation did not.`
          )
          continue
        }
        if (declared.anchor !== undefined) {
          problems.push(
            `${key}: a repaired-in-place row may not carry its own \`anchor\`: the derivation is ` +
              `clean, so the anchor is the tree's and re-choosing one here would describe a tree ` +
              `this row was never measured against.`
          )
          continue
        }
        rows.push({
          location: key,
          severity: loc.severity,
          status: 'open',
          anchorSource: 'derived',
          anchor: derived.anchor,
          lines: derived.lines,
          repairedBy: declared.repairedBy,
          reason: declared.reason,
        })
        continue
      }
      rows.push({
        location: key,
        severity: loc.severity,
        status: 'open',
        anchorSource: 'derived',
        anchor: derived.anchor,
        lines: derived.lines,
      })
      continue
    }

    if (declared === undefined) {
      problems.push(`${key}: derives as "${derived.kind}" and no hand row declares it.`)
      continue
    }
    if (declared.derivation !== derived.kind) {
      problems.push(
        `${key}: the hand row expects derivation "${declared.derivation}", the tree gives "${derived.kind}". ` +
          'The row was written against a different tree; re-read it rather than editing the word.'
      )
      continue
    }

    if (declared.status === 'closed') {
      if (typeof declared.closedBy !== 'string' || declared.closedBy.length === 0) {
        problems.push(`${key}: a closed row must name the commit that closed it in \`closedBy\`.`)
        continue
      }
      rows.push({
        location: key,
        severity: loc.severity,
        status: 'closed',
        anchorSource: 'hand',
        anchor: declared.anchor ?? derived.anchor,
        lines: (declared.anchor ?? derived.anchor).split('\n').length,
        closedBy: declared.closedBy,
        reason: declared.reason,
      })
      continue
    }

    // An open row declared by hand has to carry an anchor, and that anchor has to work: a hand row
    // is the one place a lie would survive the derivation, so it is held against the tree here.
    if (typeof declared.anchor !== 'string' || declared.anchor.trim().length === 0) {
      problems.push(`${key}: an open hand row must carry the \`anchor\` the hand chose.`)
      continue
    }
    const hits = countOf(normalise(readToday(loc.file)), declared.anchor)
    if (hits !== 1) {
      problems.push(
        `${key}: the hand-chosen anchor matches ${hits} time(s) in today's file, and rule 1 needs exactly one.`
      )
      continue
    }
    rows.push({
      location: key,
      severity: loc.severity,
      status: 'open',
      anchorSource: 'hand',
      anchor: declared.anchor,
      lines: declared.anchor.split('\n').length,
      // An open HAND row may also say it was repaired in place, which is `tool_executor.ts:346`
      // and `:351`'s shape: re-anchored by a later rail, defect still there in one case and
      // repaired in the other, and nothing in the census could tell those two apart.
      ...(typeof declared.repairedBy === 'string' && declared.repairedBy.length > 0
        ? { repairedBy: declared.repairedBy }
        : {}),
      reason: declared.reason,
    })
  }

  return { rows, problems }
}

/** The census header's counts, which are what a reader of the work list actually wants. */
export function tally(rows) {
  // `repaired` counts OPEN rows naming the commit that repaired them in place. It is not a fourth
  // status and it does not come out of `open`: the defect is gone and the anchored line is not, so
  // the row is still held against the tree exactly once. What the number buys is that "153 open"
  // stops being read as "153 defects left", which the closed ratchet's own docblock has had to say
  // in prose nine times.
  const counts = { total: rows.length, open: 0, closed: 0, byHand: 0, repaired: 0 }
  for (const row of rows) {
    counts[row.status] += 1
    if (row.anchorSource === 'hand') counts.byHand += 1
    if (typeof row.repairedBy === 'string' && row.repairedBy.length > 0) counts.repaired += 1
  }
  return counts
}

function frozenReader(corpus) {
  const cache = new Map()
  return (file) => {
    if (!cache.has(file)) {
      cache.set(
        file,
        execFileSync('git', ['show', `${FROZEN_REF}:${file}`], {
          cwd: corpus,
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
        })
      )
    }
    return cache.get(file)
  }
}

/**
 * Today's body for a frozen path, through the rename map.
 *
 * The map is applied HERE and not inside `derive`, which stays a pure function of its two readers
 * and keeps its self-test driving it with string fixtures and no repository. That is the same
 * property `carry-readers.mjs` was moved out of `_evidence/` to get, and it is why wave 1's move
 * changed no case in this file's suite.
 */
function todayReader(root, renames) {
  const cache = new Map()
  return (file) => {
    if (!cache.has(file)) cache.set(file, readFileSync(join(root, todayPath(file, renames)), 'utf8'))
    return cache.get(file)
  }
}

export function render(rows) {
  return (
    JSON.stringify(
      {
        _: [
          'The 183 confirmed locations, anchored by CODE TEXT rather than by line number.',
          `Derived once from ${FROZEN_REF} by build-location-anchors.mjs, whose docblock carries the`,
          'measurement that made it necessary. NEVER edited by hand: a row whose claim about the tree',
          'has changed is a red run of check-ai-location-anchors.mjs, and the way to move one is to',
          'repair the code or to declare it in round1-anchor-hand.json.',
        ],
        derivedBy: 'design/ai-rebuild/build-location-anchors.mjs',
        frozenRef: FROZEN_REF,
        counts: tally(rows),
        rows: [...rows].sort((a, b) => a.location.localeCompare(b.location)),
      },
      null,
      2
    ) + '\n'
  )
}

function main(argv) {
  const check = argv.includes('--check')
  const at = argv.indexOf('--corpus')
  const corpus = at === -1 ? undefined : argv[at + 1]

  if (corpus === undefined || corpus.length === 0) {
    console.error('build-location-anchors: REFUSING, no --corpus.')
    console.error('')
    console.error(`  The anchors are derived from the tree the 183 were measured on, ${FROZEN_REF}.`)
    console.error('  Without it there is no baseline, and a drift measurement with no baseline reports')
    console.error('  every row as clean. That is the shape this bundle is named after, so it refuses.')
    console.error('')
    console.error("  node design/ai-rebuild/build-location-anchors.mjs --corpus 'C:\\multitenancy-package'")
    return 2
  }

  const locations = JSON.parse(readFileSync(LOCATIONS, 'utf8'))
  const hand = existsSync(HAND) ? JSON.parse(readFileSync(HAND, 'utf8')).rows : {}
  const { rows, problems } = derive(locations, frozenReader(corpus), todayReader(ROOT, readRenames(ROOT)), hand)

  if (problems.length > 0) {
    console.error(`build-location-anchors: ${problems.length} location(s) need a hand row, or have a bad one.`)
    console.error('')
    console.error('  A location whose anchor matches nothing, or whose line carries only prose, is a')
    console.error('  judgement: this instrument cannot tell a repair that closed the defect from a')
    console.error(`  derivation that failed. Declare each one in round1-anchor-hand.json.`)
    console.error('')
    for (const problem of problems) console.error(`    ${problem}`)
    return 1
  }

  const rendered = render(rows)

  if (check) {
    if (!existsSync(OUTPUT)) {
      console.error('build-location-anchors --check: round1-anchors.json is absent. Run a birth first.')
      return 1
    }
    const committed = readFileSync(OUTPUT, 'utf8')
    if (committed !== rendered) {
      console.error('build-location-anchors --check: the committed anchors do not reproduce.')
      console.error('  Either the tree moved under a row, or the file was edited by hand.')
      console.error(`  derived now: ${JSON.stringify(tally(rows))}`)
      try {
        console.error(`  committed:   ${JSON.stringify(JSON.parse(committed).counts)}`)
      } catch {
        console.error('  committed:   unreadable as JSON')
      }
      return 1
    }
    console.log(`build-location-anchors: OK, ${rows.length} anchors reproduce ${JSON.stringify(tally(rows))}`)
    return 0
  }

  if (existsSync(OUTPUT)) {
    console.error('build-location-anchors: REFUSING to overwrite an existing census.')
    console.error('')
    console.error('  This file is the subject every later mutant anchors to. A command that can rewrite')
    console.error('  it in place makes the drift it measures unmeasurable, which is the third act')
    console.error('  `take-census.mjs` had and withdrew on 2026-09-27.')
    console.error('')
    console.error('  To replace it: `git rm` the file, then run a birth. One deletion and one creation,')
    console.error('  in one diff a reviewer reads.')
    return 1
  }

  writeFileSync(OUTPUT, rendered)
  console.log(`build-location-anchors: born, ${rows.length} anchors ${JSON.stringify(tally(rows))}`)
  return 0
}

/* ------------------------------------------------------------------ self-test */

/**
 * Planted cases over `derive` and its two readers, driven with string fixtures.
 *
 * The guard is `import.meta.main && --self-test` and not the flag alone, which is the lesson of
 * 2026-09-27: `carry-readers.mjs` guarded its suite on `process.argv` only, so the moment another
 * module imported it the importer's own `--self-test` ran this suite and printed success having run
 * none of its own cases.
 */
function selfTest() {
  let ran = 0
  let failed = 0
  const check = (name, condition) => {
    ran += 1
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${name}`)
    }
  }

  const loc = (file, line, severity = 'high') => ({ file, line, severity })
  const reader = (map) => (file) => {
    if (!(file in map)) throw new Error(`self-test: no fixture for ${file}`)
    return map[file]
  }

  // 1. The happy path: a unique code line derives an open row with no hand.
  {
    const frozen = { 'a.ts': 'const a = 1\nconst target = 2\nconst b = 3\n' }
    const today = { 'a.ts': 'const a = 1\nconst zzz = 9\nconst target = 2\n' }
    const { rows, problems } = derive([loc('a.ts', 2)], reader(frozen), reader(today), {})
    check('1 unique anchor derives', problems.length === 0 && rows.length === 1)
    check('1 anchor is the code text', rows[0]?.anchor === 'const target = 2')
    check('1 status is open, source derived', rows[0]?.status === 'open' && rows[0]?.anchorSource === 'derived')
    check('1 line drift does not matter', rows[0]?.lines === 1)
  }

  // 2. A comment-only line is prose and refuses rather than anchoring on the comment text.
  {
    const frozen = { 'a.ts': 'const a = 1\n// the defect is explained here\nconst b = 3\n' }
    const today = { 'a.ts': 'const a = 1\n// the defect is explained here\nconst b = 3\n' }
    const { rows, problems } = derive([loc('a.ts', 2)], reader(frozen), reader(today), {})
    check('2 prose refuses', rows.length === 0 && problems.length === 1)
    check('2 names the derivation', problems[0]?.includes('"prose"') === true)
  }

  // 3. The comment text itself is NOT an anchor, even when today's file still carries it.
  {
    const frozen = { 'a.ts': 'const target = 2 // explains target\n' }
    const today = { 'a.ts': '// explains target\nconst other = 5\n' }
    const { problems } = derive([loc('a.ts', 1)], reader(frozen), reader(today), {})
    check('3 code gone is absent even though the comment survives', problems[0]?.includes('"absent"') === true)
  }

  // 4. A closed row needs a commit, and gets one.
  {
    const frozen = { 'a.ts': 'const gone = 1\n' }
    const today = { 'a.ts': 'const other = 2\n' }
    const noCommit = { 'a.ts:1': { derivation: 'absent', status: 'closed', reason: 'r' } }
    check(
      '4 closed with no commit refuses',
      derive([loc('a.ts', 1)], reader(frozen), reader(today), noCommit).problems.length === 1
    )
    const withCommit = { 'a.ts:1': { derivation: 'absent', status: 'closed', closedBy: 'abc1234', reason: 'r' } }
    const ok = derive([loc('a.ts', 1)], reader(frozen), reader(today), withCommit)
    check('4 closed with a commit lands', ok.problems.length === 0 && ok.rows[0]?.status === 'closed')
    check('4 closed carries the commit', ok.rows[0]?.closedBy === 'abc1234')
  }

  // 5. A hand row whose derivation word disagrees with the tree refuses.
  {
    const frozen = { 'a.ts': 'const gone = 1\n' }
    const today = { 'a.ts': 'const other = 2\n' }
    const wrong = { 'a.ts:1': { derivation: 'prose', status: 'closed', closedBy: 'abc', reason: 'r' } }
    const out = derive([loc('a.ts', 1)], reader(frozen), reader(today), wrong)
    check('5 a stale derivation word refuses', out.problems.length === 1)
    check('5 names both words', out.problems[0]?.includes('"prose"') && out.problems[0]?.includes('"absent"'))
  }

  // 6. A hand-chosen OPEN anchor is held against the tree in both directions.
  {
    const frozen = { 'a.ts': '// prose\n' }
    const today = { 'a.ts': 'const chosen = 1\nconst chosen = 1\n' }
    const twice = { 'a.ts:1': { derivation: 'prose', status: 'open', anchor: 'const chosen = 1', reason: 'r' } }
    const out = derive([loc('a.ts', 1)], reader(frozen), reader(today), twice)
    check('6 a hand anchor matching twice refuses', out.problems.length === 1)
    check('6 reports the count', out.problems[0]?.includes('2 time(s)') === true)

    const once = { 'a.ts': 'const chosen = 1\n' }
    const good = derive([loc('a.ts', 1)], reader(frozen), reader(once), twice)
    check('6 a hand anchor matching once lands', good.problems.length === 0)
    check('6 and is marked by hand', good.rows[0]?.anchorSource === 'hand')

    const missing = { 'a.ts:1': { derivation: 'prose', status: 'open', reason: 'r' } }
    check(
      '6 an open hand row with no anchor refuses',
      derive([loc('a.ts', 1)], reader(frozen), reader(once), missing).problems.length === 1
    )
  }

  // 7. A hand row over a location that derives cleanly refuses, so the file only shrinks.
  {
    const frozen = { 'a.ts': 'const target = 2\n' }
    const today = { 'a.ts': 'const target = 2\n' }
    const stale = { 'a.ts:1': { derivation: 'absent', status: 'closed', closedBy: 'abc', reason: 'r' } }
    const out = derive([loc('a.ts', 1)], reader(frozen), reader(today), stale)
    check('7 a hand row that is no longer needed refuses', out.problems.length === 1)
    // IT ASSERTS THE DISTINCTIVE HALF OF THE MESSAGE, because the loose version let M18 of
    // `kill-location-anchor-mutants.mjs` live: disabling this refusal's condition drops the row
    // through to the `repairedBy` check below, whose message ALSO contains the word `repairedBy`,
    // so an assertion on that word was satisfied by the mutant it was meant to kill.
    check(
      '7 and names the one admitted shape',
      out.problems[0]?.includes('The one admitted shape') === true
    )

    // 7b. THE ONE ADMITTED SHAPE, which exists because nine repairs could not be recorded: a
    // cleanly-derived row whose defect was repaired without its anchored line moving.
    const repaired = {
      'a.ts:1': {
        derivation: 'unique',
        status: 'open',
        repairedBy: 'abc1234',
        reason: 'the defect is gone and the anchored line is not, which is what this field says',
      },
    }
    const kept = derive([loc('a.ts', 1)], reader(frozen), reader(today), repaired)
    check('7b a repaired-in-place row is admitted and stays open', kept.problems.length === 0)
    check('7b it keeps the DERIVED anchor', kept.rows[0]?.anchorSource === 'derived')
    check('7b and carries the commit', kept.rows[0]?.repairedBy === 'abc1234')
    check('7b the tally counts it apart from open', tally(kept.rows).repaired === 1)
    check('7b and does not take it out of open', tally(kept.rows).open === 1)
    check(
      '7b a repaired row with no commit refuses',
      derive([loc('a.ts', 1)], reader(frozen), reader(today), {
        'a.ts:1': { derivation: 'unique', status: 'open', reason: 'r' },
      }).problems[0]?.includes('repairedBy') === true
    )
    check(
      '7b a repaired row that re-chooses its own anchor refuses',
      derive([loc('a.ts', 1)], reader(frozen), reader(today), {
        'a.ts:1': { ...repaired['a.ts:1'], anchor: 'const target = 2' },
      }).problems[0]?.includes('may not carry its own') === true
    )
    check(
      '7b and a CLOSED row over a clean derivation still refuses, which rule 2 needs',
      derive([loc('a.ts', 1)], reader(frozen), reader(today), {
        'a.ts:1': { derivation: 'unique', status: 'closed', closedBy: 'abc1234', reason: 'r' },
      }).problems.length === 1
    )
  }

  // 8. Widening: a non-unique first line takes the next one.
  {
    const frozen = { 'a.ts': 'if (x) {\n  doTheThing()\n}\n' }
    const today = { 'a.ts': 'if (x) {\n  other()\n}\nif (x) {\n  doTheThing()\n}\n' }
    const { rows, problems } = derive([loc('a.ts', 1)], reader(frozen), reader(today), {})
    check('8 widens to become unique', problems.length === 0 && rows[0]?.lines === 2)
    check('8 the anchor spans two lines', rows[0]?.anchor === 'if (x) {\n  doTheThing()')
  }

  // 12. A candidate ambiguous in the FROZEN file is no anchor, however rare it is today.
  {
    // Q1's measured case, reduced. `return (` appears three times in the frozen file and the line
    // number cannot say which, so it names no construct; a tree that happens to hold one of them
    // must not make it an anchor, because the one it holds may be a different construct entirely,
    // which is what happened: a row about fractional micros derived onto `isModelPrice`.
    const frozen = { 'a.ts': 'return (\n  perCall * calls\n)\nreturn (\n  other\n)\n' }
    const today = { 'a.ts': 'return (\n  something + else\n)\n' }
    const { rows, problems } = derive([loc('a.ts', 1)], reader(frozen), reader(today), {})
    check('12 the ambiguous first line is skipped', rows.length === 0 && problems.length === 1)
    check('12 the verdict is absent, not unique', problems[0]?.includes('"absent"') === true)
  }

  // 13. The same shape, with the repair landing: once widened past the ambiguity it anchors.
  {
    const frozen = { 'a.ts': 'return (\n  perCall * calls\n)\nreturn (\n  other\n)\n' }
    const today = { 'a.ts': 'x\nreturn (\n  perCall * calls\n)\nreturn (\n  other\n)\n' }
    const { rows, problems } = derive([loc('a.ts', 1)], reader(frozen), reader(today), {})
    check('13 widening past the ambiguity anchors', problems.length === 0 && rows.length === 1)
    check('13 the anchor carries both lines', rows[0]?.anchor === 'return (\n  perCall * calls')
    check('13 and records its width', rows[0]?.lines === 2)
  }

  // 14. A line unique in the frozen file and gone from today is still `absent` at width one, which
  // is the arm the frozen count must not break: most closures are this shape.
  {
    const frozen = { 'a.ts': 'const divisor = Math.floor(p)\nconst b = 2\n' }
    const today = { 'a.ts': 'const divisor = Math.min(p)\nconst b = 2\n' }
    const { rows, problems } = derive([loc('a.ts', 1)], reader(frozen), reader(today), {})
    check('14 a repaired unique line is absent at width one', rows.length === 0 && problems.length === 1)
    check(
      '14 and a hand row closes it',
      derive([loc('a.ts', 1)], reader(frozen), reader(today), {
        'a.ts:1': { derivation: 'absent', status: 'closed', closedBy: 'abc1234', reason: 'r' },
      }).rows[0]?.status === 'closed'
    )
  }

  // 9. normalise: a trailing comment does not change the code, and a comment line empties.
  {
    // NOT `.trim()`ed, and the campaign is why: with a trim on this side the case passes whether or
    // not `normalise` strips the whitespace a replaced comment leaves behind, so M19 survived it.
    // The witness was wrong and the code was right, which is the direction to suspect first.
    check('9 trailing comment stripped', normalise('const a = 1 // why') === 'const a = 1')
    check('9 comment line empties', normalise('// all of it').trim() === '')
    check('9 a // inside a string survives', normalise("const u = 'https://x'").includes('https://x'))
    check('9 interior whitespace is kept', normalise('const  a   =  1').includes('const  a   =  1'))
  }

  // 10. countOf counts overlaps and refuses the empty needle.
  {
    check('10 empty needle is zero', countOf('aaa', '') === 0)
    check('10 overlapping matches count', countOf('aaaa', 'aa') === 3)
    check('10 absent is zero', countOf('abc', 'z') === 0)
  }

  // 11. tally reports the work list, not the derivation.
  {
    const counts = tally([
      { status: 'open', anchorSource: 'derived' },
      { status: 'open', anchorSource: 'hand' },
      { status: 'closed', anchorSource: 'hand' },
    ])
    check('11 tally counts open', counts.open === 2)
    check('11 tally counts closed', counts.closed === 1)
    check('11 tally counts hands', counts.byHand === 2)
    check('11 tally counts the total', counts.total === 3)
  }

  console.log(`build-location-anchors self-test: ${ran - failed}/${ran} cases passed`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main) {
  process.exit(process.argv.includes('--self-test') ? selfTest() : main(process.argv.slice(2)))
}
