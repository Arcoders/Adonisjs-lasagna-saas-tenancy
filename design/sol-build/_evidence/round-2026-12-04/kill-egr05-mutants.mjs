#!/usr/bin/env node
/**
 * The mutant campaign for EGR-05, one decimal grammar with a private mint.
 *
 * THE SUBJECT. The grammar shipped inside a satellite, on a subpath that package does not publish,
 * so a second consumer could not import it and the only move available was a second copy of the same
 * regular expression: two grammars for one thing, one character apart, on the path where money
 * enters. It is in `/sdk` now, branded, with the digit bound as a required argument, and the
 * satellite's own function is a wrapper over it.
 *
 * ## TWO ORACLES, ONE PER KIND OF MUTANT, AND THE DIVISION IS THE INVARIANT'S OWN
 *
 * EGR-05 names three mutants and they do not answer to the same thing. The first two are about
 * REACHING THE BRAND without running the grammar, a cast and a second type predicate, and neither
 * changes any behaviour at all: nothing in the suite can see them and
 * `scripts/check-no-exact-numeral-cast.mjs` is their oracle. The third is about the grammar itself,
 * relaxed to admit an exponent, which no scan can see and the table spec catches. A campaign with
 * one oracle would have reported two kills it had not earned.
 *
 * ## THE NULL MUTANT IS THE INVARIANT'S OWN TOO
 *
 * "the null mutant checks by writing `const amount: ExactNumeral | undefined = isExactNumeral(raw,
 * { maxDigits: 20 }) ? raw : undefined` and watching it stay green". It is the legitimate narrowing,
 * and a scan that went red on it would be a scan nobody could satisfy.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-egr05-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-egr05-mutants.mjs --dry-run
 * One:      node design/sol-build/_evidence/round-2026-12-04/kill-egr05-mutants.mjs --only 3
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  grammar: 'packages/sol/src/sdk/exact_numeral.ts',
  consumer: 'packages/sol/src/sdk/identifier.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: "EGR-05's first mutant: a cast to the brand outside the declaring module",
    file: F.consumer,
    from: 'const UUID_V4 =',
    to:
      "import { type ExactNumeral } from './exact_numeral.js'\n" +
      'const planted = String(1) as ExactNumeral // plant EGR-05 mutant 1\n' +
      'void planted\n' +
      'const UUID_V4 =',
    oracle: 'scan',
    why: 'the assertion that says "trust me" about a string nobody ran the grammar over. It changes no behaviour and no spec can see it, which is why the scan exists; the invariant also asks that it go red for the CAST and not for the identifier, which the null mutant is what checks',
  },
  {
    n: 2,
    what: "EGR-05's second mutant: a second type predicate, which is a legal mint",
    file: F.consumer,
    from: 'const UUID_V4 =',
    to:
      "import { type ExactNumeral } from './exact_numeral.js'\n" +
      'function isMyNumeral(s: string): s is ExactNumeral { return s.length > 0 } // plant EGR-05 mutant 2\n' +
      'void isMyNumeral\n' +
      'const UUID_V4 =',
    oracle: 'scan',
    why: 'the sharp one, in the invariant own words: a legal second mint that no cast scan sees and that reads like the real thing. It is why the forbidden set has three spellings rather than two',
  },
  {
    n: 3,
    what: 'the grammar relaxed to admit an exponent',
    file: F.grammar,
    from: 'const CANONICAL_DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$/',
    to: 'const CANONICAL_DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][-+]?[0-9]+)?$/ // plant EGR-05 mutant 3',
    oracle: 'spec',
    caught: 'every refused form is refused, as one table',
    why: 'the one mutant no scan can see. An exponent is the first thing anybody relaxes a decimal grammar for, because `1e3` looks like a number, and it is where precision goes to die: the table is what refuses it',
  },
  {
    n: 4,
    what: 'the ceiling clamping instead of throwing',
    file: F.grammar,
    from: '  if (maxDigits > MAX_EXACT_NUMERAL_DIGITS) {',
    to: '  if (false && maxDigits > MAX_EXACT_NUMERAL_DIGITS) { // plant EGR-05 mutant 4',
    oracle: 'spec',
    caught: 'a bound above the ceiling THROWS rather than clamping',
    why: "the fail posture: a clamped parse and an in-bound parse return the same answer for two different reasons, so a caller with a wrong idea about its own surface keeps it. Without the throw the `maxDigits` argument silently becomes advice",
  },
  {
    n: 0,
    what: "THE NULL MUTANT: the legitimate narrowing, which must stay green in BOTH oracles",
    file: F.consumer,
    from: 'const UUID_V4 =',
    // THE IMPORT IS PART OF THE PLANT, and leaving it out cost an hour of the wrong diagnosis. A
    // plant that names two symbols the module does not import throws at ESM load, the runner never
    // reaches a summary, and the campaign reported "the runner printed no tally", which reads as a
    // finding about the rule. It was a broken fixture: a plant that does not RUN is not a null arm.
    // The no-tally branch carries the exit status and the tail of the output now, so the next one is
    // diagnosed from the suite's own last words rather than guessed at.
    to:
      "import { isExactNumeral, type ExactNumeral } from './exact_numeral.js'\n" +
      'const plantedOk: ExactNumeral | undefined = isExactNumeral(String(1), { maxDigits: 20 })\n' +
      '  ? String(1)\n' +
      '  : undefined // plant EGR-05 null mutant\n' +
      'void plantedOk\n' +
      'const UUID_V4 =',
    oracle: 'both',
    why: "EGR-05's own null mutant. The scan must stay silent, because narrowing through the published predicate is the one legitimate way to obtain the brand, and the suite must stay at its floor",
  },
]

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

function apply(rel, from, to) {
  const text = read(rel)
  const occurrences = text.split(from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  write(rel, text.replace(from, () => to))
  return { ok: true }
}

function runScan() {
  const out = spawnSync(
    process.execPath,
    [join(ROOT, 'scripts', 'check-no-exact-numeral-cast.mjs')],
    { cwd: ROOT, encoding: 'utf8', timeout: 300_000 }
  )
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  return { red: out.status === 1, text }
}

/**
 * Read the suite's output with an explicit buffer, which is a PRECAUTION and not a measured defect.
 *
 * This note is the corrected version of one written on 2026-12-05 that claimed the opposite, and the
 * correction is the part worth keeping. EGR-05's null mutant reported "the runner printed no tally",
 * the obvious reading was `spawnSync`'s 1 MB default `maxBuffer` against a run whose five floor
 * failures each carry a stack, and that reading was WRONG: the real cause was a broken plant, one
 * that named two symbols its module did not import, so the runner threw at ESM load and never
 * reached a summary. The buffer had nothing to do with it, and the captured output was 15 KB.
 *
 * The explicit buffer stays, because the default cap is real and a planted run does print stacks,
 * and the honest statement is that no run here has been observed reaching it. What the hour
 * actually bought is the no-tally branch below: it carries the exit status and the tail of what it
 * captured, so the next one is diagnosed from the suite's own last words instead of from whichever
 * cause looks likeliest.
 */
function runSpecs() {
  const out = spawnSync('npm', ['test', '--silent'], {
    cwd: PKG,
    encoding: 'utf8',
    shell: true,
    maxBuffer: 1 << 28,
  })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  if (!tally) {
    return {
      ran: false,
      killed: false,
      names: [],
      // A NO-TALLY BRANCH THAT SAYS NOTHING IS A BRANCH THAT COSTS AN HOUR, which it did: the first
      // version answered "the runner printed no tally" and the obvious reading, a buffer cap, was
      // wrong. It carries the exit status and the tail of what it captured now, so the next reader
      // sees the suite's own last words instead of guessing at them.
      detail:
        `the runner printed no tally (status ${out.status}, ${text.length} bytes, tail: ` +
        `${text.slice(-300).split('\n').join(' | ')})`,
    }
  }
  const failed = Number(tally[3])
  return {
    ran: true,
    killed: failed > SPEC_FAILURE_FLOOR,
    names: [...text.matchAll(/sol failing test: (.+)/g)].map((m) => m[1].trim()),
    detail: `${failed} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
  }
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

const missing = []
for (const m of MUTANTS) {
  const text = read(m.file)
  const n = text.split(m.from).length - 1
  if (n !== 1) missing.push(`mutant ${m.n}: ${n} occurrence(s) of its target in ${m.file}`)
}
if (missing.length > 0) {
  console.error('kill-egr05-mutants: the campaign has drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-egr05-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
  )
  process.exit(0)
}

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
const restoreAll = () => {
  for (const [rel, text] of originals) write(rel, text)
}
process.on('exit', restoreAll)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restoreAll()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restoreAll()
  console.error('kill-egr05-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

const baseline = runScan()
if (baseline.red) {
  console.error('kill-egr05-mutants: the scan is already red on a clean tree, so nothing is planted:')
  console.error(baseline.text.trim())
  process.exit(1)
}

const ORIGINAL_FLOOR = [
  'it registers when the application cannot',
  'the two answers come from the application root and from nothing else',
  'a hoisted application that can resolve the legacy kernel is refused at register()',
  'an ISOLATED application that can resolve it is refused too',
  'an application without it registers cleanly, under either layout',
]

const findings = []
let alive = 0
console.log(
  `kill-egr05-mutants: ${selected.length} mutant(s), oracles = check-no-exact-numeral-cast.mjs and the sol suite`
)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const scan = m.oracle === 'spec' ? null : runScan()
  const specs = m.oracle === 'scan' ? null : runSpecs()
  restoreAll()

  if (m.n === 0) {
    const scanOk = scan !== null && !scan.red
    const specOk = specs !== null && specs.ran && !specs.killed
    const ok = scanOk && specOk
    console.log(
      `  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (scan ${scanOk ? 'green' : 'RED'}, specs ${specs?.detail ?? 'not run'}) ${m.what}`
    )
    if (!ok) {
      findings.push(
        `the null mutant was not green in both oracles (scan ${scanOk ? 'green' : 'red'}, specs ${specs?.detail ?? 'not run'}), so this campaign proves nothing`
      )
    }
    continue
  }

  if (m.oracle === 'scan') {
    const ok = scan.red
    console.log(`  ${ok ? 'dead ' : 'ALIVE'} mutant ${m.n}  (scan ${ok ? 'red' : 'GREEN'}) ${m.what}`)
    if (!ok) {
      alive += 1
      findings.push(`mutant ${m.n} SURVIVED the scan: ${m.what}`)
    }
    continue
  }

  if (!specs.ran) {
    findings.push(`mutant ${m.n}: ${specs.detail}`)
    continue
  }
  if (!specs.killed) {
    alive += 1
    console.log(`  ALIVE mutant ${m.n}  (${specs.detail}) ${m.what}`)
    findings.push(`mutant ${m.n} SURVIVED: ${m.what}. Expected "${m.caught}"`)
    continue
  }
  const byIts = specs.names.some((n) => n === m.caught)
  console.log(
    `  dead  mutant ${m.n}  (${specs.detail}; ${byIts ? 'by its own case' : 'NOT by its own case'}) ${m.what}`
  )
  if (!byIts) {
    findings.push(
      `mutant ${m.n} died, but NOT by the case it names ("${m.caught}"). It failed: ${specs.names.filter((n) => !ORIGINAL_FLOOR.includes(n)).join(' | ') || '(only the floor)'}`
    )
  }
}

restoreAll()
console.log(`kill-egr05-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
