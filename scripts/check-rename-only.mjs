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
 * The commit wave 1's move ends at.
 *
 * It was `null`, meaning HEAD, for the five commits during which every commit after the base was a
 * move. `d9fb2ca` is the last of them, the one that moved `boot/` and the published entry files, and
 * the commit that set this constant is the manifest, which is NOT a move: it adds
 * `src/module_graph.ts` and the layering spec and re-keys three specs away from path literals.
 * Leaving it `null` past that point would have made this gate refuse the very work the move exists
 * to enable, which is the honest failure mode for a declared range and the reason it is declared
 * rather than guessed.
 *
 * The range is therefore closed: `bc03576..d9fb2ca` is five commits, 154 renames and 452 re-pointed
 * files, and it never grows again. A later wave that moves a file opens its own range.
 */
export const WAVE1_HEAD = 'd9fb2ca'

/** The only tree the move touches. */
const SUBJECT = 'packages/ai'

/**
 * The files whose change in wave 1 is NOT confined to a literal, each with the reason.
 *
 * WHY THIS EXISTS AT ALL, and it is a measurement rather than an escape hatch. Three sites in the
 * package classify a module by a DIRECTORY PREFIX rather than by a path:
 * `ai_route_module_budget.spec.ts` asks `path.startsWith('src/services/')` and
 * `path.startsWith('src/routes/operations/')`, and `check-ai-invariant-13.mjs` asks
 * `normalized.includes('/src/gateway/')`. The rails commit empties all three directories, so those
 * tests stop matching anything. A prefix cannot be re-pointed the way a path can, because the files
 * SCATTER: `gateway/`'s 48 files land in eleven different modules, so there is no new prefix to
 * write.
 *
 * THE INVARIANT-13 CASE IS THE REASON THIS IS NOT DEFERRED. Its loop `continue`s on any file
 * outside `/src/gateway/`, so with that directory gone the scan reads every file, skips every file,
 * and reports no violation. Green over zero subjects, with no refusal, which is the failure this
 * repository is named after. `02-module-map.md` section 4 already assigns this work, "widen the
 * gate-chain rule from four controller literals to every file in a rail module that handles a
 * request", and the prefix dying is what makes it due now rather than with the manifest.
 *
 * HOW THIS STAYS HONEST. A declared file that turns out to be literal-only after all is RED, so the
 * list only holds rows that are doing work, which is the shape `invariant-debt.json` and
 * `mutant-coverage.debt.json` already have. The reason carries the same 60-character floor the
 * protocol puts on a mutant's `why`. And the count is printed on every run, so a list that grows is
 * visible rather than discovered.
 */
export const LOGIC_EXCEPTIONS = {
  'packages/ai/tests/@architecture/boundaries/ai_route_module_budget.spec.ts':
    'it classifies a module by the prefixes `src/services/` and `src/routes/operations/`, and the rails commit empties both, so the classification is re-keyed to the rail set that `02-module-map.md` section 4 names',
  'packages/ai/tests/@architecture/boundaries/ai_invariant_13_output_validated.spec.ts':
    'its eight fixture cases now pass an explicit empty out-of-scope list, because that list is held in both directions inside the auditor and a three-fixture call would otherwise report every real row as stale',
  'packages/ai/tests/@architecture/boundaries/ai_no_baked_regulations.spec.ts':
    'its `scan` helper takes the not-the-engine rows, because wave 1 moved the purge command inside `src/compliance/` and rule 2 would otherwise claim it before rule 3 allowlist is reached',
  'packages/ai/src/diagnostics/ai_budget_check.ts':
    'a comment naming the service provider at its old home, `providers/ai_provider.ts`, which the boot commit moves into `src/boot/`. The mover leaves comments alone on purpose, so a stale one is fixed by a hand that read it',
  'packages/ai/src/diagnostics/ai_cost_budget_check.ts':
    'the same comment as its sibling check, naming the service provider at the package root it leaves in the boot commit, and the same reason for the hand rather than the mover',
}

/**
 * Three guards under `scripts/` were re-keyed in the same wave and are NOT declared above, because
 * rule 5's subject is `packages/ai` and a row for a path this gate never reads would be a
 * declaration that licenses nothing. `check-ai-invariant-1.mjs` moved from a job DIRECTORY to the
 * `_job.ts` filename shape, after refusing with "the directory probably moved";
 * `check-ai-invariant-13.mjs` restated the subject boundary its own spec words as "a parse outside
 * the gateway is not this scan's business"; and `check-ai-no-baked-regulations.mjs` narrowed its
 * engine prefix, because the move slid the compliance service and two ace commands inside it and
 * rule 2 then read `redis.set(key, '1', 'NX', 'PX', ttl)` as two jurisdictions. Each is an ordinary
 * diff a reviewer reads, which is what the docblock above says this gate cannot do for them.
 */

/** The floor the protocol puts on a mutant's `why`, applied to an exception's reason. */
const REASON_FLOOR = 60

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
export function checkLiteralOnly(changes, exceptions = {}) {
  const violations = []
  for (const { path, before, after } of changes) {
    const declared = exceptions[path]
    const literalOnly = reflowed(before) === reflowed(after)
    if (literalOnly) {
      // A declaration that is not needed is a violation, so the list cannot accumulate rows that
      // license nothing. Same footing as a declared invariant gap that has since been filled.
      if (declared !== undefined) {
        violations.push(`${path}: it is declared as changing outside a literal and it does not, so delete the row`)
      }
      continue
    }
    if (declared === undefined) {
      violations.push(`${path}: it changed outside a string literal, so this is not a rename`)
    } else if (typeof declared !== 'string' || declared.trim().length < REASON_FLOOR) {
      violations.push(`${path}: its exception reason is shorter than ${REASON_FLOOR} characters, which is not a reason`)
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
  console.log(`  files declared as changing outside a literal: ${Object.keys(LOGIC_EXCEPTIONS).length}`)

  const r1 = checkEndpoints(rows, (p) => existsSync(join(ROOT, p)))
  const r2 = checkNoChain(rows)
  const r3 = checkInjective(rows)
  const r4 = checkAgainstGit(rows, detected)
  const r5 = checkLiteralOnly(changes, LOGIC_EXCEPTIONS)
  // A declaration for a path this gate never reads licenses nothing, and a list that can hold one
  // is a list that drifts into an exemption nobody granted.
  for (const path of Object.keys(LOGIC_EXCEPTIONS)) {
    if (!path.startsWith(`${SUBJECT}/`)) {
      r5.push(`${path}: it is declared as changing outside a literal and is not under ${SUBJECT}/, so this gate never reads it`)
    }
  }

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
  // The declared exceptions, which exist because three sites classify by a directory PREFIX and the
  // rails commit empties all three directories.
  const reason = 'a'.repeat(REASON_FLOOR + 1)
  ok(
    'rule 5 admits a declared logic change',
    checkLiteralOnly([{ path: 'a.ts', before: 'const a = 1', after: 'const b = 1' }], { 'a.ts': reason }).length === 0
  )
  red(
    'a declared file that is literal-only after all is RED, so the list cannot hold rows that license nothing',
    checkLiteralOnly([{ path: 'a.ts', before: `import x from './a.js'`, after: `import x from './b.js'` }], { 'a.ts': reason }),
    'delete the row'
  )
  red(
    'a declared reason under the floor is not a reason',
    checkLiteralOnly([{ path: 'a.ts', before: 'const a = 1', after: 'const b = 1' }], { 'a.ts': 'because' }),
    'not a reason'
  )
  ok(
    'every committed exception carries a reason over the floor',
    Object.values(LOGIC_EXCEPTIONS).every((r) => typeof r === 'string' && r.trim().length >= REASON_FLOOR)
  )

  console.log(`check-rename-only --self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
