#!/usr/bin/env node
/**
 * The kernel's suite exits 1 on every run, BY DESIGN, and this reads its floor BY NAME.
 *
 * ## WHY THIS EXISTS, MEASURED RATHER THAN ASSERTED
 *
 * Five of the sol suite's failures are deliberate, so the suite's exit code is 1 on a healthy tree.
 * `CLAUDE.md` has said for weeks that a floor is read by name and never by an exit code, and this
 * repository has paid for the other reading twice: a probe written in November took that code as a
 * kill signal, and `.github/workflows/ci.yml` took it as a verdict, so its `code` job failed at the
 * suite step and `npm run check`, the guard self-tests and `knip:deps` BELOW IT never ran at all.
 * The guard register was unreachable in CI on a healthy tree, which is worse than a missing gate: it
 * is a gate nobody could see was absent.
 *
 * So the local practice becomes a mechanism. The harness already prints every failing title as
 * `sol failing test: <title>`, which is what `summariseUnitRun` was repaired to do, and this script
 * holds those titles against `packages/sol/test-floor.json` in BOTH directions.
 *
 * ## WHAT IT JUDGES, AND WHAT IT DEFERS
 *
 * It judges the SUITE, by name, and nothing else. Five things make it red:
 *
 *   1. No `sol test harness:` line at all, which is a run that did not reach a clean end.
 *   2. A `sol failing hook:` line: a group or suite hook threw, which japa counts as no test, and
 *      no hook failure is in the floor.
 *   3. A failing title that is in neither the floor nor the flaky list. This is the direction
 *      everybody expects, and it also catches the harness's own diagnostic lines, which share the
 *      `sol failing test:` prefix and are not declared titles, so they can never pass unnoticed.
 *   4. A floor title that did NOT fail. The floor is a ratchet: a deliberate failure that starts
 *      passing has to leave the file, in the commit that makes it pass, or the next reader believes
 *      a guarantee is being watched that nothing watches.
 *   5. c8's own coverage refusal in the output, because `--script test:coverage` wraps the suite in
 *      a coverage floor and swallowing that would turn this reader into the thing it replaces.
 *
 * What it DEFERS is everything that is not the suite. If the floor is intact and the child still
 * exited non-zero for a reason this script cannot name, it says so and exits non-zero: an
 * unexplained failure is never folded into "the floor is intact", which is the absence conflated
 * with an answer that this whole repository is named after.
 *
 * ## THE FLAKY LIST IS A DECLARED GAP AND ONLY SHRINKS
 *
 * One test is a documented flake, measured at about one run in twelve over twelve runs at two
 * different commits. A flake is not a floor: it MAY fail, so a run where it fails is reported
 * loudly and is not red, and a run where it passes is not red either. Both halves are stated
 * because a list that admits a title silently is a list that grows.
 *
 * Run:  node scripts/check-sol-test-floor.mjs [--script <npm script, default `test`>]
 * Test: node scripts/check-sol-test-floor.mjs --self-test
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = resolve(import.meta.dirname, '..')
const FLOOR_FILE = 'packages/sol/test-floor.json'
const WORKSPACE = '@adonisjs-lasagna/sol'

/** c8's own refusal, which is not a suite failure and must never be folded into one. */
const COVERAGE_REFUSALS = ['does not meet global threshold', 'ERROR: Coverage for']

export function readFloor(root = ROOT) {
  const parsed = JSON.parse(readFileSync(join(root, FLOOR_FILE), 'utf8'))
  return { floor: parsed.floor ?? [], flaky: parsed.flaky ?? [] }
}

/**
 * The harness's three shapes, read as SETS rather than counted. A count cannot tell a sixth failure
 * from a floor title that stopped failing, and this repository has measured that a counter is not a
 * locator.
 */
export function readRun(output) {
  const lines = output.split('\n').map((l) => l.trimEnd())
  const tally = lines.find((l) => l.startsWith('sol test harness: '))
  const titles = lines
    .filter((l) => l.startsWith('sol failing test: '))
    .map((l) => l.slice('sol failing test: '.length))
  const hooks = lines
    .filter((l) => l.startsWith('sol failing hook: '))
    .map((l) => l.slice('sol failing hook: '.length))
  const coverage = lines.filter((l) => COVERAGE_REFUSALS.some((m) => l.includes(m)))
  return { tally, titles, hooks, coverage }
}

export function judge(run, declared) {
  const violations = []
  const floor = declared.floor.map((r) => r.title)
  const flaky = declared.flaky.map((r) => r.title)

  for (const row of [...declared.floor, ...declared.flaky])
    if (typeof row.because !== 'string' || row.because.length === 0)
      violations.push(
        `${FLOOR_FILE}: ${JSON.stringify(row.title)} is declared with no reason, and a declared failure with no reason is a failure nobody decided to keep`
      )

  if (run.tally === undefined) {
    violations.push(
      'the run printed no `sol test harness:` line, so it did not reach a clean end and there is no floor to read. Read the output above'
    )
    return violations
  }

  for (const hook of run.hooks)
    violations.push(
      `a group or suite hook threw, which japa counts as no test and the floor does not admit: ${hook}`
    )

  for (const title of run.titles)
    if (!floor.includes(title) && !flaky.includes(title))
      violations.push(
        `a failure the floor does not declare: ${JSON.stringify(title)}. Either it is a finding, or it belongs in ${FLOOR_FILE} with its reason`
      )

  for (const title of floor)
    if (!run.titles.includes(title))
      violations.push(
        `the floor declares ${JSON.stringify(title)} as a deliberate failure and it did NOT fail. Remove the row in the commit that made it pass; a floor that over-declares hides the guarantee it claims to watch`
      )

  for (const line of run.coverage)
    violations.push(`the coverage floor refused, which is not a suite failure: ${line.trim()}`)

  return violations
}

/**
 * Both streams, on EVERY exit code, which is the repair of 2026-12-12.
 *
 * The first version returned `execFileSync`'s value on the success path and merged `stdout` with
 * `stderr` only in the catch. `runner_entries.ts` prints the whole summary with `console.error`, so
 * the tally and every failing title are on STDERR, and the success path captured none of it. The
 * reader therefore only worked because the sol suite exits 1 on every run: the day the floor emptied
 * and the suite exited 0, this gate would have reported "the run printed no `sol test harness:`
 * line, so it did not reach a clean end", which is a refusal naming the wrong cause and sends its
 * reader to look for a crash that never happened. Nothing could catch it, because the self-test
 * judges text fixtures and never spawns, which is the inert half every gate here has to declare.
 *
 * `spawn` is injected so the merge has a predicate a case can read, and the real proof is a plant: a
 * script that prints a tally on stderr and exits 0.
 */
export function runSuite(script, spawn = spawnSync) {
  const run = spawn('npm', ['run', script, '--workspace', WORKSPACE], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    shell: true,
  })
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`
  if (run.error !== undefined && run.error !== null)
    return { code: 1, output: `${output}\nthe child could not be run: ${run.error.message}` }
  if (run.signal !== undefined && run.signal !== null)
    return { code: 1, output: `${output}\nthe child was killed by ${run.signal}` }
  return { code: run.status ?? 1, output }
}

function main(argv) {
  const at = argv.indexOf('--script')
  const script = at >= 0 && argv[at + 1] ? argv[at + 1] : 'test'
  const declared = readFloor()
  const { code, output } = runSuite(script)
  const run = readRun(output)
  const violations = judge(run, declared)

  if (violations.length > 0) {
    for (const v of violations) console.error(`  - ${v}`)
    console.error(`check-sol-test-floor: FAIL (${violations.length})`)
    process.exit(1)
  }

  const flakyHit = declared.flaky.filter((r) => run.titles.includes(r.title))
  for (const row of flakyHit)
    console.log(
      `check-sol-test-floor: the declared flake FAILED on this run and is admitted: ${row.title}. ${row.because}`
    )

  // The floor accounts for the suite's own non-zero exit and for nothing else. An exit code this
  // script cannot explain is reported rather than swallowed.
  const explained = run.titles.length > 0
  if (code !== 0 && !explained) {
    console.error(
      `check-sol-test-floor: the floor is intact and nothing failed, yet \`npm run ${script}\` exited ${code}. That is a failure channel this reader cannot see. Read the output above`
    )
    process.exit(1)
  }

  console.log(
    `check-sol-test-floor: OK (${run.tally.replace('sol test harness: ', '')} ${declared.floor.length} declared floor failure(s), all present by name, ${flakyHit.length} declared flake(s) seen, child exit ${code} accounted for by the floor)`
  )
}

function selfTest() {
  let cases = 0
  let failures = 0
  const declared = {
    floor: [
      { title: 'a deliberate one', because: 'it is deliberate' },
      { title: 'a second deliberate one', because: 'it is deliberate too' },
    ],
    flaky: [{ title: 'the documented flake', because: 'one run in twelve', rate: '1/12' }],
  }
  const harness = (n, f) => `sol test harness: ${n} tests, ${n - f} passed, ${f} failed.`
  const check = (label, output, decl, expected) => {
    cases += 1
    const got = judge(readRun(output), decl)
    const ok = expected === 0 ? got.length === 0 : got.length === expected
    if (!ok) {
      failures += 1
      console.error(`  FAIL  ${label}: expected ${expected} violation(s), got ${got.length}`)
      for (const v of got) console.error(`        ${v}`)
    } else console.log(`  ok    ${label}`)
  }

  const bothDeliberate = [
    harness(100, 2),
    'sol failing test: a deliberate one',
    'sol failing test: a second deliberate one',
  ].join('\n')

  check('the floor exactly, and nothing else', bothDeliberate, declared, 0)
  check(
    'the declared flake failing too is admitted',
    `${bothDeliberate}\nsol failing test: the documented flake`,
    declared,
    0
  )
  check(
    'the declared flake passing is admitted as well',
    bothDeliberate,
    declared,
    0
  )
  check(
    'a sixth failure nobody declared is red',
    `${bothDeliberate}\nsol failing test: something new broke`,
    declared,
    1
  )
  check(
    'a floor title that stopped failing is red, which is the ratchet',
    [harness(100, 1), 'sol failing test: a deliberate one'].join('\n'),
    declared,
    1
  )
  check('no harness line at all is red', 'some output with no tally', declared, 1)
  check(
    'a hook failure is red even with the floor intact',
    `${bothDeliberate}\nsol failing hook: tests/x.spec.ts raised 1 error(s) that japa counted as no test.`,
    declared,
    1
  )
  check(
    "the harness's own diagnostic line is not a declared title, so it is red",
    `${bothDeliberate}\nsol failing test: japa reports the run FAILED and nothing here is named.`,
    declared,
    1
  )
  check(
    'c8 refusing the coverage floor is red, with the suite floor intact',
    `${bothDeliberate}\nERROR: Coverage for lines (71.2%) does not meet global threshold (80%)`,
    declared,
    1
  )
  check(
    'a declared row with no reason is red, which is what makes the list a decision',
    bothDeliberate,
    { floor: [{ title: 'a deliberate one' }, declared.floor[1]], flaky: declared.flaky },
    1
  )
  check(
    'both directions at once are reported separately',
    [harness(100, 2), 'sol failing test: a deliberate one', 'sol failing test: brand new'].join('\n'),
    declared,
    2
  )

  // THE READER TAKES BOTH STREAMS ON EVERY EXIT CODE, which is the repair of 2026-12-12 and the one
  // thing the fixtures above cannot see, since they are text and this is a child process. The sol
  // harness prints its whole summary with `console.error`, so a reader that keeps only `stdout`
  // finds no tally at all and reports a clean run as one that never reached its end.
  const fakeSpawn = (result) => () => result
  const streamCases = [
    ['exit 0 with the tally on stderr is still read', { status: 0, stdout: '', stderr: bothDeliberate }],
    ['exit 1 with the tally on stderr is read too', { status: 1, stdout: '', stderr: bothDeliberate }],
    ['and a tally on stdout is not lost by the merge', { status: 1, stdout: bothDeliberate, stderr: '' }],
  ]
  for (const [label, result] of streamCases) {
    cases += 1
    const run = runSuite('test', fakeSpawn(result))
    const read = readRun(run.output)
    if (read.tally === undefined || read.titles.length !== 2) {
      failures += 1
      console.error(`  FAIL  ${label}: tally ${String(read.tally)}, ${read.titles.length} title(s)`)
    } else console.log(`  ok    ${label}`)
  }

  cases += 1
  const killed = runSuite('test', fakeSpawn({ status: null, signal: 'SIGTERM', stdout: '', stderr: '' }))
  if (killed.code === 1 && killed.output.includes('SIGTERM'))
    console.log('  ok    a child killed by a signal reports the signal rather than a status of null')
  else {
    failures += 1
    console.error(`  FAIL  a killed child: code ${killed.code}, output ${JSON.stringify(killed.output)}`)
  }

  // The real file, which is the case that matters: the rows exist and each carries a reason.
  cases += 1
  const real = readFloor()
  const bad = [...real.floor, ...real.flaky].filter(
    (r) => typeof r.because !== 'string' || r.because.length === 0
  )
  if (real.floor.length === 0 || bad.length > 0) {
    failures += 1
    console.error(
      `  FAIL  the committed ${FLOOR_FILE}: ${real.floor.length} floor row(s), ${bad.length} with no reason`
    )
  } else
    console.log(
      `  ok    the committed ${FLOOR_FILE} declares ${real.floor.length} floor row(s) and ${real.flaky.length} flake(s), every one with a reason`
    )

  console.log(`check-sol-test-floor --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  main(process.argv.slice(2))
}
