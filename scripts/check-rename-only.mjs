#!/usr/bin/env node
/**
 * Wave 1's move commits carry no logic change, proved rather than promised.
 *
 * `02-module-map.md` section 5 answers the one real objection to moving before rebuilding. The
 * objection is that 165 file moves produce a diff nobody can review, and the answer is not "we will
 * be careful": it is this gate. A reviewer does not read 165 moves. A machine proves that every
 * touched source file is either a rename git itself detected or a file whose every change sits
 * inside a string literal, and review is then spent on the manifest, which is one table.
 * **Nothing equivalent can be written for a move fused into the rebuild**, where a moved line and a
 * rewritten line are indistinguishable by construction.
 *
 * WHY A STRING-LITERAL TEST AND NOT A LINE PATTERN. Section 5 words the check as "every non-rename
 * changed line matches an import-specifier pattern". A pattern over lines is a weaker claim than it
 * reads: it says the changed lines LOOK like imports, not that nothing else changed on them. The
 * test here is the one `check-ai-carried-diff.mjs` rule 5 already uses on the carry, and it is
 * reused rather than rewritten, because a second weaker reader beside a tested one is the worst
 * finding this repository has recorded. Blank every quoted literal in both bodies and demand the
 * rest be equal. A changed specifier passes. A changed path literal passes. A changed identifier,
 * number, operator or COMMENT does not, and that last one matters: the first batch rewrote a path
 * inside a guidance message, and a comment carrying a path would have slipped a prose edit into a
 * commit claiming it carried none.
 *
 * AND THE REFLOW THAT CHANGE FORCES, which the second batch measured and the first did not. A
 * specifier of a different length moves a clause across Prettier's print width, so eighteen imports
 * split or joined and gained or lost a trailing comma. That is the formatter answering the rename,
 * not a logic change riding along, and `reflowed` erases exactly those two degrees of freedom and
 * nothing else. sol's own carry gate reached the same conclusion first, in `judgeMechanical`'s
 * `formatting` reason.
 *
 * WHAT MAKES THE MAP ANSWERABLE. `design/ai-rebuild/ai-renames.json` is read by four instruments to
 * reconcile a frozen path with this tree, so a fabricated row is not a cosmetic error: it would
 * point an anchor at an unrelated file, where exactly-once matching finds its one hit on the wrong
 * construct and reports green. That is the failure the anchor census closed one level down, and it
 * would be reopened by a map nobody checks. Rule 4 is the answer: every row has to be a rename GIT
 * detected in wave 1's range, and every rename git detected has to have a row. The map cannot say
 * more than the commits did.
 *
 * THE ANTI-INERT COUNTER IS RULE 6 AND IT IS NOT DECORATION. A gate over a commit range goes green
 * when the range is empty, and this repository has watched that happen: a guard printing nothing and
 * exiting 0 over a subject it never walked. So the row count and the detected-rename count are both
 * printed, and a map with rows over a range with no renames is RED rather than quiet.
 *
 * WHAT THIS CANNOT DO. It cannot tell whether a file's new home is the right one; that judgement is
 * the manifest's and a reviewer's. It cannot see a change made in the same commit to a file outside
 * `packages/ai`, which is why the instruments and documents the move touches are reviewed as
 * ordinary diffs. And its range is DECLARED rather than derived, so closing wave 1 means setting
 * {@link WAVE1_HEAD} in the commit that ends it, in a diff a reviewer reads.
 *
 * Run:  node scripts/check-rename-only.mjs
 *       node scripts/check-rename-only.mjs --staged     (before the move commit exists)
 *       node scripts/check-rename-only.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { reflowed } from './check-ai-carried-diff.mjs'
import { readRenames } from '../design/ai-rebuild/ai-renames.mjs'

const ROOT = resolve(import.meta.dirname, '..')

/** The commit wave 1's move starts from. `bc03576` closed wave 0 of the AI bundle. */
export const WAVE1_BASE = 'bc03576'

/**
 * The commit wave 1's move ends at, or `null` while it is still landing.
 *
 * `null` means HEAD, which is right exactly while every commit after the base is a move. The commit
 * that lands the manifest and the layering spec is NOT a move, and it re-keys specs away from path
 * literals, so it must set this to the fourth move commit first. Leaving it `null` past that point
 * would make this gate refuse the very work the move exists to enable, which is the honest failure
 * mode for a declared range and the reason it is declared rather than guessed.
 */
export const WAVE1_HEAD = null

/** The only tree the move touches. */
const SUBJECT = 'packages/ai'

const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })

/**
 * Rule 1: every row's old path is gone and its new path is there.
 *
 * Both halves, because a row naming a file that still exists at BOTH ends is a copy rather than a
 * move, and every consumer of the map would then read a stale body with no sign of it.
 */
export function checkEndpoints(rows, exists) {
  const violations = []
  for (const [from, to] of Object.entries(rows)) {
    if (exists(from)) violations.push(`${from}: the map says it moved and something is still there`)
    if (!exists(to)) violations.push(`${to}: the map lands it there and nothing exists at that path`)
  }
  return violations
}

/** Rule 2: no row's destination is another row's source, so a lookup never has to become a walk. */
export function checkNoChain(rows) {
  const violations = []
  const sources = new Set(Object.keys(rows))
  for (const [from, to] of Object.entries(rows)) {
    if (sources.has(to)) violations.push(`${from} -> ${to}: the destination is itself a source, so a file moved twice`)
  }
  return violations
}

/** Rule 3: two files never land on one path, which would make the inverse lookup a lie. */
export function checkInjective(rows) {
  const violations = []
  const seen = new Map()
  for (const [from, to] of Object.entries(rows)) {
    if (seen.has(to)) violations.push(`${to}: both ${seen.get(to)} and ${from} claim to land here`)
    else seen.set(to, from)
  }
  return violations
}

/** Rule 4: the map and git's own rename detection agree, in both directions. */
export function checkAgainstGit(rows, detected) {
  const violations = []
  for (const [from, to] of Object.entries(rows)) {
    if (detected.get(from) === undefined) violations.push(`${from}: the map has a row and no commit in the range renamed it`)
    else if (detected.get(from) !== to) violations.push(`${from}: the map lands it at ${to} and the commits land it at ${detected.get(from)}`)
  }
  for (const [from, to] of detected) {
    if (rows[from] === undefined) violations.push(`${from} -> ${to}: a commit renamed it and the map has no row`)
  }
  return violations
}

/**
 * Rule 5: every modified source file changed only inside string literals.
 *
 * A file that git reported as a rename is still read here, because `-M` reports a rename at any
 * similarity above its threshold and a renamed file may also have been edited. The two questions are
 * independent and both are asked.
 */
export function checkLiteralOnly(changes) {
  const violations = []
  for (const { path, before, after } of changes) {
    if (reflowed(before) !== reflowed(after)) {
      violations.push(`${path}: it changed outside a string literal, so this is not a rename`)
    }
  }
  return violations
}

/* ------------------------------------------------------------------ the run */

/**
 * What this run judges.
 *
 * `--staged` compares the base to the INDEX and not to HEAD, which is the whole range and not the
 * uncommitted tail of it. Comparing to HEAD was the first shape and it was wrong in a way that only
 * shows from the second batch onward: the map carries every row wave 1 has written so far, so rule 4
 * read 25 rows against the 13 renames sitting in the index and called the other twelve fabricated.
 * The map is cumulative, so the range it is judged against has to be cumulative too.
 */
function rangeOf(staged) {
  if (staged) return { label: `${WAVE1_BASE}..the index`, args: ['--cached', WAVE1_BASE] }
  const head = WAVE1_HEAD ?? 'HEAD'
  return { label: `${WAVE1_BASE}..${head}`, args: [`${WAVE1_BASE}..${head}`] }
}

function detectedRenames(args) {
  const out = git('diff', '-M', '--diff-filter=R', '--name-status', ...args, '--', SUBJECT)
  const found = new Map()
  for (const line of out.split('\n')) {
    const parts = line.split('\t')
    if (parts.length === 3 && parts[0].startsWith('R')) found.set(parts[1], parts[2])
  }
  return found
}

function modifiedSources(args, staged) {
  const out = git('diff', '-M', '--diff-filter=MR', '--name-status', ...args, '--', SUBJECT)
  const changes = []
  for (const line of out.split('\n')) {
    const parts = line.split('\t')
    if (parts.length < 2) continue
    const [status, a, b] = parts
    const before = a
    const after = parts.length === 3 ? b : a
    if (!after.endsWith('.ts') && !after.endsWith('.mts')) continue
    // A RENAMED FILE IS READ TOO. `-M` reports a rename at any similarity above its threshold, so a
    // file can be both renamed and edited and still come back as `R099`. Whether it moved and
    // whether its content changed are two questions, and skipping the second for anything git
    // called a rename would leave the move's largest files judged by a similarity heuristic.
    const baseRef = WAVE1_BASE
    let beforeText
    try {
      beforeText = git('show', `${baseRef}:${before}`)
    } catch {
      continue
    }
    let afterText
    try {
      afterText = staged
        ? execFileSync('git', ['-C', ROOT, 'show', `:${after}`], { encoding: 'utf8', maxBuffer: 1 << 28 })
        : git('show', `${WAVE1_HEAD ?? 'HEAD'}:${after}`)
    } catch {
      continue
    }
    changes.push({ path: after, before: beforeText, after: afterText })
  }
  return changes
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()

  const staged = argv.includes('--staged')
  const { label, args } = rangeOf(staged)
  const rows = readRenames(ROOT)
  const rowCount = Object.keys(rows).length

  const detected = detectedRenames(args)
  const changes = modifiedSources(args, staged)

  console.log(`check-rename-only: judging ${label}`)
  console.log(`  rename map rows: ${rowCount}`)
  console.log(`  renames git detected in the range: ${detected.size}`)
  console.log(`  modified source files read: ${changes.length}`)

  const r1 = checkEndpoints(rows, (p) => existsSync(join(ROOT, p)))
  const r2 = checkNoChain(rows)
  const r3 = checkInjective(rows)
  const r4 = checkAgainstGit(rows, detected)
  const r5 = checkLiteralOnly(changes)

  // Rule 6, the anti-inert counter. A range with no renames and a map with rows means this gate is
  // reading a different history from the one the map was written against, and the green it would
  // otherwise print is the loudest kind of nothing.
  const r6 =
    rowCount > 0 && detected.size === 0
      ? [`the map carries ${rowCount} row(s) and ${label} shows no rename at all, so this gate walked nothing`]
      : []

  const groups = [
    ['rule 1: every mapped file left its old path and arrived at its new one', r1],
    ['rule 2: no file moved twice', r2],
    ['rule 3: no two files land on one path', r3],
    ['rule 4: the map is what the commits did, both ways', r4],
    ['rule 5: every modified source changed only inside a string literal', r5],
    ['rule 6: the range this gate judged actually holds the move', r6],
  ]

  let failed = 0
  for (const [title, violations] of groups) {
    if (violations.length === 0) continue
    failed += violations.length
    console.error(`\n${title}: ${violations.length} violation(s)`)
    for (const violation of violations.slice(0, 20)) console.error(`  - ${violation}`)
    if (violations.length > 20) console.error(`  ... and ${violations.length - 20} more`)
  }

  if (failed > 0) return 1
  console.log(`check-rename-only: OK, ${rowCount} rename(s) and ${changes.length} re-pointed file(s) carry no logic change`)
  return 0
}

/* ------------------------------------------------------------------ self-test */

function selfTest() {
  let ran = 0
  let failed = 0
  const ok = (name, condition) => {
    ran += 1
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${name}`)
    }
  }
  const red = (name, violations, needle) => {
    ran += 1
    const hit = violations.length > 0 && violations.some((v) => v.includes(needle))
    if (!hit) {
      failed += 1
      console.error(`  FAIL ${name} (expected a violation naming ${JSON.stringify(needle)}, got ${JSON.stringify(violations)})`)
    }
  }

  const rows = { 'packages/ai/src/isthmus/a.ts': 'packages/ai/src/guards/a.ts' }
  const gone = (p) => p === 'packages/ai/src/guards/a.ts'

  ok('rule 1 is clean when the file left and arrived', checkEndpoints(rows, gone).length === 0)
  red('rule 1 is red when the old path still holds a file', checkEndpoints(rows, () => true), 'still there')
  red('rule 1 is red when nothing arrived', checkEndpoints(rows, () => false), 'nothing exists')

  ok('rule 2 is clean over a flat map', checkNoChain(rows).length === 0)
  red(
    'rule 2 is red over a chain, which is a file moved twice',
    checkNoChain({ 'a.ts': 'b.ts', 'b.ts': 'c.ts' }),
    'moved twice'
  )

  ok('rule 3 is clean when every landing is distinct', checkInjective(rows).length === 0)
  red('rule 3 is red when two files land on one path', checkInjective({ 'a.ts': 'z.ts', 'b.ts': 'z.ts' }), 'both')

  const detected = new Map([['packages/ai/src/isthmus/a.ts', 'packages/ai/src/guards/a.ts']])
  ok('rule 4 is clean when the map is what git saw', checkAgainstGit(rows, detected).length === 0)
  red('rule 4 is red over a row no commit produced', checkAgainstGit({ 'x.ts': 'y.ts' }, new Map()), 'no commit in the range')
  red('rule 4 is red over a rename the map omits', checkAgainstGit({}, detected), 'the map has no row')
  red(
    'rule 4 is red when the two disagree about the destination',
    checkAgainstGit({ 'packages/ai/src/isthmus/a.ts': 'packages/ai/src/elsewhere/a.ts' }, detected),
    'the commits land it at'
  )

  // Rule 5 is the one that decides whether the commit is a move, so its cases are the ones worth
  // reading. The first four pass because every difference sits inside quotes.
  ok(
    'rule 5 admits a changed relative specifier',
    checkLiteralOnly([{ path: 'a.ts', before: `import x from '../isthmus/a.js'`, after: `import x from '../guards/a.js'` }]).length === 0
  )
  ok(
    'rule 5 admits a changed path literal',
    checkLiteralOnly([{ path: 'a.ts', before: `const P = 'src/isthmus/a.ts'`, after: `const P = 'src/guards/a.ts'` }]).length === 0
  )
  ok(
    'rule 5 admits a double-quoted specifier',
    checkLiteralOnly([{ path: 'a.ts', before: `import x from "../isthmus/a.js"`, after: `import x from "../guards/a.js"` }]).length === 0
  )
  ok('rule 5 admits an untouched file', checkLiteralOnly([{ path: 'a.ts', before: 'const a = 1', after: 'const a = 1' }]).length === 0)
  red(
    'rule 5 is RED over a changed identifier, which is the whole point',
    checkLiteralOnly([{ path: 'a.ts', before: `const a = 1`, after: `const b = 1` }]),
    'outside a string literal'
  )
  red(
    'rule 5 is RED over a changed comment, because a path in prose is not a specifier',
    checkLiteralOnly([{ path: 'a.ts', before: `// see src/isthmus/a.ts`, after: `// see src/guards/a.ts` }]),
    'outside a string literal'
  )
  red(
    'rule 5 is RED over a deleted line that sits beside a changed specifier',
    checkLiteralOnly([
      { path: 'a.ts', before: `import x from '../isthmus/a.js'\nconst keep = 1\n`, after: `import x from '../guards/a.js'\n` },
    ]),
    'outside a string literal'
  )
  red(
    'rule 5 is RED over a changed number, which a line pattern over imports would never have seen',
    checkLiteralOnly([{ path: 'a.ts', before: `const limit = 10`, after: `const limit = 99` }]),
    'outside a string literal'
  )
  // The reflow cases. A specifier of a different length moves a clause across the print width, so
  // Prettier splits or joins it and the trailing comma comes or goes with it.
  ok(
    'rule 5 admits a clause Prettier JOINED because the specifier got shorter',
    checkLiteralOnly([
      {
        path: 'a.ts',
        before: `import {\n  A,\n  B,\n} from '../a_long_directory/x.js'\n`,
        after: `import { A, B } from '../x/x.js'\n`,
      },
    ]).length === 0
  )
  ok(
    'rule 5 admits a clause Prettier SPLIT because the specifier got longer',
    checkLiteralOnly([
      { path: 'a.ts', before: `import { A, B } from '../x/x.js'\n`, after: `import {\n  A,\n  B,\n} from '../a_long_directory/x.js'\n` },
    ]).length === 0
  )
  red(
    'rule 5 is STILL RED when a binding disappears inside a reflowed clause',
    checkLiteralOnly([
      { path: 'a.ts', before: `import {\n  A,\n  B,\n} from '../x/x.js'\n`, after: `import { A } from '../y/x.js'\n` },
    ]),
    'outside a string literal'
  )
  red(
    'rule 5 is STILL RED when a binding is RENAMED inside a reflowed clause',
    checkLiteralOnly([
      { path: 'a.ts', before: `import {\n  A,\n  B,\n} from '../x/x.js'\n`, after: `import { A, C } from '../y/x.js'\n` },
    ]),
    'outside a string literal'
  )

  console.log(`check-rename-only --self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
