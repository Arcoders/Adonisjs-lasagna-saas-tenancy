#!/usr/bin/env node
/**
 * The mutant campaign for HLT-04, a check that has never run is visible, and so is every waiver.
 *
 * ## THIS INVARIANT IS HONESTLY WEAK AND THE CAMPAIGN HAS TO RESPECT THAT
 *
 * HLT-04's own field says it makes an omission VISIBLE and does not prevent one, so there is no
 * mutant here asserting that a registered check runs: nothing makes it, and a mutant whose oracle
 * does not exist is a ticket. What every mutant below breaks is a SILENCE, which is the whole claim.
 *
 * ## THE SUBJECT THE WAIVER HALF FOUND, MEASURED RATHER THAN ARGUED
 *
 * Seven acknowledgement flags exist in this tree and the type meant to hold them reached FOUR.
 * `AcknowledgementFlag` is `Extract<keyof MultitenancyConfig, ...>` and three flags live in the
 * `isolation` block, which `types/isolation_config.ts` states about itself: the flag "is therefore
 * NOT a member of `AcknowledgementFlag`, which reads top-level keys", two siblings are in the same
 * position, and the cost "is worth stating: the refusal names this key as a string, so nothing ties
 * the name to the field the way `keyof` ties the four top-level ones". Three of seven waivers a
 * host can set were outside the one mechanism meant to cover them, because `11-config-boot.md`
 * adjudicated their PLACEMENT against a top-level field budget. HLT-04's extension of 2026-09-17
 * asks for the derivation to follow the flags rather than the flags to follow the derivation, and
 * mutant 3 is that state restored.
 *
 * ## AND MUTANT 6 IS NOT HLT-04'S, WHICH IS WHY IT IS HERE
 *
 * It reproduces a defect found IN PASSING while this invariant landed: `tenant_doctor.ts`'s verdict
 * line was a chain of `===` that let `unconfigured` print a green OK, on the same run whose exit
 * code HLT-03 had just made 1. It is HLT-01's class surviving in a renderer that no `Record`
 * reached, and it belongs in this campaign because this commit is what repaired it.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-hlt04-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-hlt04-mutants.mjs --dry-run
 * One:      node design/sol-build/_evidence/round-2026-12-04/kill-hlt04-mutants.mjs --only 3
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
  health: 'packages/sol/src/health/health_service.ts',
  doctor: 'packages/sol/src/health/doctor_service.ts',
  config: 'packages/sol/src/types/config.ts',
  report: 'packages/sol/src/health/acknowledgement_report.ts',
  types: 'packages/sol/src/health/types.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: 'the never-run set stops being tracked, so an unprobed check is silent',
    file: F.health,
    from: '    this.#lastRunAt.delete(name)',
    to: '    void name // plant HLT-04 mutant 1',
    oracle: 'spec',
    caught: 'removing a check takes its timestamp with it',
    why: 'the timestamp outliving its check, so a re-registered check reads as one that has already run. That is the exact assumption HLT-04 replaces, reintroduced through the cheapest possible omission: not cleaning up',
  },
  {
    n: 2,
    what: 'the doctor stops subtracting, so a filtered run looks complete',
    file: F.doctor,
    from: '    const neverRan = [...this.#checks.keys()].filter((name) => !executed.has(name))',
    to: '    const neverRan = [] // plant HLT-04 mutant 2',
    oracle: 'spec',
    caught: 'the doctor names every registered check its run did not execute',
    why: '`--check=` produces this state on EVERY targeted run, so the empty array is not an edge case: it is what an operator sees most of the time, and it reads identically to a complete pass',
  },
  {
    n: 3,
    what: 'THE STATE HLT-04 FOUND: the isolation level dropped from the union',
    file: F.config,
    from: 'export type AnyAcknowledgementFlag = AcknowledgementFlag | IsolationAcknowledgementFlag',
    to: 'export type AnyAcknowledgementFlag = AcknowledgementFlag // plant HLT-04 mutant 3',
    oracle: 'gate',
    caught: 'the guard reports that one config level is outside the report key set',
    why: 'the tree as it was. Three of the seven waivers were unreachable from the type that ties a flag name to the config, and NOTHING went red: the table would simply have four rows, every spec about those four would pass, and a host running with its audit triggers unhardened would read a clean doctor report. ITS ORACLE IS THE GATE AND NOT THE SUITE, because dropping the union member makes the three extra rows a type error rather than a test failure, and `tsx` transpiles without checking types, so the suite cannot see it',
  },
  {
    n: 4,
    what: 'a waiver read by truthiness instead of by `=== true`',
    file: F.report,
    from: "    if (config[flag] === true) {",
    to: '    if (config[flag]) { // plant HLT-04 mutant 4',
    oracle: 'spec',
    caught: '`false` is NOT a waiver, and neither is a non-boolean',
    why: 'the laundering direction. A flag set to a non-boolean is a configuration MISTAKE, and reporting it as a waiver turns the mistake into a guarantee somebody is recorded as having deliberately given up, which is worse than either the mistake or the silence',
  },
  {
    n: 5,
    what: 'the waiver line says it is set and not what it costs',
    file: F.report,
    // ANCHORED ON THE VALUE AND NOT ON THE KEY, which this mutant paid for. The first needle quoted
    // the key as `'acknowledgeUnhardenedAuditTriggers':`, and `eslint --fix` applied prettier's
    // `quoteProps: as-needed` and unquoted all seven, so the needle matched nothing and the campaign
    // REFUSED to plant and said which mutant. A key's quoting belongs to the formatter; the text
    // inside a string literal does not, so the value is the part of the line a formatter cannot move.
    from: "'the audit chain is booted with its immutability triggers in whatever shape they were published in, which may not include ENABLE ALWAYS, so a replica session can rewrite a chained row'",
    to: "'set' /* plant HLT-04 mutant 5 */",
    oracle: 'spec',
    caught: 'every flag says what it WAIVES, not merely that it is set',
    why: 'the `Record` total and the lines useless, which is the shape a compiler cannot tell from the real thing. A report reading "acknowledgeUnhardenedAuditTriggers: set" gives an operator a key to go and search for, which is what they already had',
  },
  {
    n: 6,
    what: 'NOT HLT-04\'s: the verdict chain that printed unconfigured as a green OK',
    file: F.types,
    from: "  unconfigured: 'yellow',",
    to: "  unconfigured: 'green', // plant HLT-04 mutant 6",
    oracle: 'spec',
    caught: 'unconfigured is NOT green and NOT the same word as ok',
    why: 'the defect found IN PASSING while this invariant landed, reproduced through the table that replaced it. `tenant_doctor.ts` read `status === \'fail\' ? FAIL : status === \'degraded\' ? DEGRADED : OK`, so a run with no checks registered printed a green OK beside an exit code of 1. HLT-01 added the status and HLT-03 put both numeric mappings behind total `Record`s, and this chain survived both, because no `Record` reached a renderer',
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.report,
    from: '/** What an operator is told for each flag, and what it costs them. */',
    to: '/** plant HLT-04 null mutant. The per-flag line an operator reads. */',
    oracle: 'spec',
    why: 'a campaign where everything is red proves nothing. The suite must stay at its floor over an edit that changes no behaviour',
  },
]

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

function apply(rel, from, to) {
  const text = read(rel)
  const occurrences = text.split(from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  // Replace by FUNCTION: a `$` in a replacement is a pattern, and on 2026-12-04 a trailing "$`"
  // inserted 9026 characters of a file into itself during a campaign's own round trip.
  write(rel, text.replace(from, () => to))
  return { ok: true }
}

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

function runGate() {
  const out = spawnSync(
    process.execPath,
    [join(ROOT, 'scripts', 'check-acknowledgement-derivation.mjs')],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }
  )
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  return { red: out.status !== 0, text }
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
  console.error('kill-hlt04-mutants: drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-hlt04-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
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
  console.error('kill-hlt04-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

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
  `kill-hlt04-mutants: ${selected.length} mutant(s), oracles = the sol suite and check-acknowledgement-derivation`
)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const gate = m.oracle === 'gate' || m.n === 0 ? runGate() : null
  const specs = m.oracle === 'gate' ? null : runSpecs()
  restoreAll()

  if (m.n === 0) {
    // BOTH oracles on the null arm, because this campaign has two and a null mutant that only
    // asks one of them leaves the other free to be red for a reason nobody looked at.
    const ok = specs !== null && specs.ran && !specs.killed && gate !== null && !gate.red
    console.log(
      `  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (specs ${specs?.detail ?? 'not run'}; gate ${gate?.red ? 'RED' : 'green'}) ${m.what}`
    )
    if (!ok) {
      const unexpected = (specs?.names ?? []).filter((n) => !ORIGINAL_FLOOR.includes(n))
      findings.push(
        `the null mutant went red (specs ${specs?.detail ?? 'not run'}; gate ${gate?.red ? 'red' : 'green'}). ` +
          `Beyond the floor: ${unexpected.join(' | ') || '(none, so the floor itself moved)'}`
      )
    }
    continue
  }

  if (m.oracle === 'gate') {
    const ok = gate.red
    console.log(
      `  ${ok ? 'dead ' : 'ALIVE'} mutant ${m.n}  (gate ${ok ? 'red' : 'GREEN'}) ${m.what}`
    )
    if (!ok) {
      alive += 1
      findings.push(`mutant ${m.n} SURVIVED the gate: ${m.what}. Expected "${m.caught}"`)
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
console.log(
  `kill-hlt04-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
