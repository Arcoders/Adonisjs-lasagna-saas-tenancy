#!/usr/bin/env node
/**
 * The mutant campaign for HLT-01 and HLT-03, the readiness status and its two consumers.
 *
 * THE SUBJECT. `readiness()` had `total === 0 ||` in the arm that answers `ok`, so an application
 * that registered no checks, or whose registration failed at boot, served 200 from `/readyz` and a
 * load balancer routed traffic to it. The doctor's aggregate had the same shape, answering `ok`
 * over zero executed checks. One vocabulary with an `unconfigured` member closes both, and two
 * total `Record`s over it replace a hand-written HTTP comparison and seven hand-written exit codes.
 *
 * ## THE FIRST MUTANT IS THE DEFECT AS IT SHIPPED, AND IT HAD NO WITNESS EITHER WAY
 *
 * HLT-01's verdict says the deliverable is DELETING a passing spec, and the spec it means was never
 * carried into this tree: wave 2's carry subject was `src`, `configure.ts` and `stubs/`. So before
 * this wave the defect had no spec pinning it and no spec refusing it, and mutant 1 is what makes
 * the new case a witness rather than a description.
 *
 * ## WHAT IS DECLARED NOT PLANTED, with the reason and what stands in its place
 *
 * Reverting one of the seven exit codes to `totals.error > 0 ? 1 : 0` compiles and no spec in this
 * repository can see it: an ace command resolves its services from the container, so driving one
 * needs a booted application and this tier has none. `scripts/check-health-exit-codes.mjs` is what
 * stands in its place, and mutant 5 below plants that shape against THAT gate instead.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-hlt01-hlt03-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-hlt01-hlt03-mutants.mjs --dry-run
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
  service: 'packages/sol/src/health/health_service.ts',
  doctor: 'packages/sol/src/health/doctor_service.ts',
  types: 'packages/sol/src/health/types.ts',
  command: 'packages/sol/src/commands/plugin_doctor.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: 'HLT-01 as it shipped: an empty registry folded into ok',
    file: F.service,
    from: "      total === 0\n        ? 'unconfigured'",
    to: "      false // plant HLT-01 mutant 1\n        ? 'unconfigured'",
    oracle: 'spec',
    caught: 'an EMPTY registry is unconfigured and never ok',
    why: 'the defect, and the one this document calls the hardest kind of change to get through review because closing it meant deleting a PASSING spec. That spec was never carried into this tree, so this plant is the only thing that makes the new case a witness',
  },
  {
    n: 2,
    what: 'the same defect in the doctor, which no document names',
    file: F.doctor,
    from: "      reports.length === 0\n        ? 'unconfigured'",
    to: "      false // plant HLT-01 mutant 2\n        ? 'unconfigured'",
    oracle: 'spec',
    caught: 'a doctor run that executed NOTHING is unconfigured',
    why: "the doctor's aggregate answered `ok` over zero executed checks, on the surface whose own spec calls that shape false-green and closed it once already. `--check=` naming a filter that matches no registered check is how an operator reaches it",
  },
  {
    n: 3,
    what: 'the probe answering 200 for a status that means nothing ran',
    file: F.types,
    from: '  unconfigured: 503,\n  fail: 503,\n}',
    to: '  unconfigured: 200, // plant HLT-01 mutant 3\n  fail: 503,\n}',
    oracle: 'spec',
    caught: 'the probe answers 503 for it, which is the fail-closed direction',
    why: 'the `Record` is a real control and it holds only that every status HAS a number: a row with the reassuring number compiles, and it is the whole defect restored one layer out, where a load balancer reads it',
  },
  {
    n: 4,
    what: 'a run that could not measure exiting zero',
    file: F.types,
    from: '  unconfigured: 1,\n  fail: 1,\n}',
    to: '  unconfigured: 0, // plant HLT-01 mutant 4\n  fail: 1,\n}',
    oracle: 'spec',
    caught: 'a run that could not measure exits NON-ZERO, which is HLT-03 in one line',
    why: "HLT-03's statement in one row: `unconfigured` and `could-not-check` are non-zero, because for a CI gate non-zero is fail-closed and a green build over an unmeasured system is the shape this document's own sharpest sentence is about",
  },
  {
    n: 5,
    what: 'one of the seven hand-written exit codes restored',
    file: F.command,
    from: '      this.exitCode = HEALTH_EXIT_CODE[report.status]',
    to: '      this.exitCode = report.totals.error > 0 ? 1 : 0 // plant HLT-03 mutant 5',
    oracle: 'gate',
    why: 'the shape HLT-03 deleted at seven sites, and it is planted against the GATE because no spec can reach it: an ace command resolves its services from the container and this tier has no application. It compiles, it looks like arithmetic, and it is a second mapping from a verdict to a number',
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.types,
    from: '/** What a health or diagnosis run concluded, as the element type of {@link HEALTH_STATUSES}. */',
    to: '/** plant HLT-01 null mutant. The element type of the array above. */',
    oracle: 'both',
    why: 'a campaign where everything is red proves nothing. The suite must stay at its floor and the gate must stay silent over an edit that changes no behaviour',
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

function runGate() {
  const out = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check-health-exit-codes.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 300_000,
  })
  return { red: out.status === 1 }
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
  console.error('kill-hlt01-hlt03-mutants: drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-hlt01-hlt03-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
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
  console.error('kill-hlt01-hlt03-mutants: restored after an uncaught error')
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
  `kill-hlt01-hlt03-mutants: ${selected.length} mutant(s), oracles = the sol suite and check-health-exit-codes.mjs`
)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const gate = m.oracle === 'spec' ? null : runGate()
  const specs = m.oracle === 'gate' ? null : runSpecs()
  restoreAll()

  if (m.n === 0) {
    const gateOk = gate !== null && !gate.red
    const specOk = specs !== null && specs.ran && !specs.killed
    const ok = gateOk && specOk
    console.log(
      `  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (gate ${gateOk ? 'green' : 'RED'}, specs ${specs?.detail ?? 'not run'}) ${m.what}`
    )
    if (!ok) findings.push('the null mutant was not green in both oracles')
    continue
  }

  if (m.oracle === 'gate') {
    const ok = gate.red
    console.log(`  ${ok ? 'dead ' : 'ALIVE'} mutant ${m.n}  (gate ${ok ? 'red' : 'GREEN'}) ${m.what}`)
    if (!ok) {
      alive += 1
      findings.push(`mutant ${m.n} SURVIVED the gate: ${m.what}`)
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
  `kill-hlt01-hlt03-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
