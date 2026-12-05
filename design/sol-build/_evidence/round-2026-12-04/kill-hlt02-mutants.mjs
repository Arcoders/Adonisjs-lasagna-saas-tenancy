#!/usr/bin/env node
/**
 * The mutant campaign for HLT-02, what a doctor check DID.
 *
 * THE SUBJECT, OBSERVED RATHER THAN ARGUED. A run with one registered check that THREW returned
 * `status: 'ok'` with every total at zero, and the only trace was an `error` string on the per-check
 * report that no aggregate read. A doctor that could not reach the database reported that nothing
 * was wrong with it, and the command exited 0. No document names that; what this one names is the
 * sentence it violates, "a doctor run that could not check nine things does not look like a clean
 * bill".
 *
 * ## THE FOUR MUTANTS ARE THE FOUR WAYS THE REPAIR COULD BE HOLLOW
 *
 * One restores the defect. One keeps the outcome and takes it out of the VERDICT, which is the shape
 * the shipped code already had: a line in a report that nothing aggregates. One folds the two
 * inconclusive states together, which loses the difference between "there is nothing here to check"
 * and "I could not read what is here". And one makes `not-applicable` degrade a run, which would
 * leave a host with no vector extension looking degraded for ever over a check that correctly had
 * nothing to say: the null arm of the repair rather than of the campaign.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-hlt02-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-hlt02-mutants.mjs --dry-run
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
  doctor: 'packages/sol/src/health/doctor_service.ts',
  types: 'packages/sol/src/health/types.ts',
  health: 'packages/sol/src/health/health_service.ts',
  defaults: 'packages/sol/src/health/unpublished/default_checks.ts',
  replica: 'packages/sol/src/health/unpublished/replica_lag_check.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: 'HLT-02 as it shipped: a throw sets a string and nothing aggregates it',
    file: F.doctor,
    // THE PLANT TOOK THREE TRIES AND THE CAMPAIGN'S OWN RULE IS WHAT FOUND THAT, which is worth more
    // than the mutant. Version one disabled the `instanceof` arm: a thrown error still reached the
    // else branch and still answered `could-not-check`, so the case this mutant NAMES stayed green
    // and it died by three OTHERS. Version two disabled both arms with a two-line replacement, and
    // the original `else` survived it, so the outcome was still set and the label was still wrong.
    // Reading the label before believing the kill is the rule, and it fired twice here.
    //
    // What SHIPPED is the outcome never leaving its `ran` default on a throw, with the error string
    // as the only trace, no total moving and the run returning `ok`. One assignment is the whole
    // difference, so one assignment is the plant.
    from: "          report.outcome = 'could-not-check'",
    to: "          report.outcome = 'ran' // plant HLT-02 mutant 1",
    oracle: 'spec',
    caught: 'a check that THREW is could-not-check, with the throw as the reason',
    why: 'the defect as it shipped: the outcome keeps its `ran` default, the error string is the only trace, no total moves and the run returns `ok`. A check that threw was indistinguishable from one that ran and found nothing',
  },
  {
    n: 2,
    what: 'the outcome kept and taken out of the VERDICT',
    file: F.doctor,
    from: '          : totals.tenantError > 0 || totals.couldNotCheck > 0',
    to: '          : totals.tenantError > 0 // plant HLT-02 mutant 2',
    oracle: 'spec',
    caught: 'a run where the only check could not look is NOT ok',
    why: 'THE SHARPEST OF THE FOUR, because it is the shape the shipped code already had: the report carries the fact, the renderer prints it, and the verdict and the exit code say `ok`. A control that is resolved, recorded and read by nobody is R4, and this mutant is that R4 restored one field later',
  },
  {
    n: 3,
    what: 'the two inconclusive states folded into one',
    file: F.doctor,
    from: [
      "        if (report.outcome === 'could-not-check') totals.couldNotCheck++",
      '        else totals.notApplicable++',
    ].join('\n'),
    to: '        totals.couldNotCheck++ // plant HLT-02 mutant 3',
    oracle: 'spec',
    caught: 'NOT APPLICABLE does not degrade a run, which is the null arm',
    why: '"there is nothing here to check" and "I could not read what is here" are two facts an operator acts on differently, and folding them makes every host without an optional extension look permanently degraded',
  },
  {
    n: 4,
    what: 'a label dropped from the reporter Record',
    file: F.types,
    from: "  'not-applicable': 'not applicable here',",
    to: "  'not-applicable': '', // plant HLT-02 mutant 4",
    oracle: 'spec',
    caught: 'the two states that are not `ran` announce themselves',
    why: "the `Record` is total and the compiler holds that every outcome HAS a label: what it cannot see is an EMPTY one, and a check whose line prints no label reads as a check that passed. That is why the case asserts the labels are non-empty rather than merely present",
  },
  {
    n: 5,
    what: 'the narrowing judged by Array.isArray instead of by the field',
    file: F.types,
    // THE FIRST PLANT WAS WRONG AND THE CAMPAIGN'S OWN RULE WOULD HAVE HIDDEN IT. It removed the
    // `typeof value !== 'object'` line, which makes the guard THROW on `undefined` rather than
    // misjudge it, so the defect arrived as a crash that the choke's catch turns into
    // `could-not-check`: the right answer by the wrong route, with the case green. The distinguishing
    // input is not `undefined` at all, it is an OBJECT that is not an inconclusive.
    from: '  const outcome = (value as { outcome?: unknown }).outcome',
    to: '  return !Array.isArray(value) // plant HLT-02 mutant 5\n  const outcome = (value as { outcome?: unknown }).outcome',
    oracle: 'spec',
    caught: 'a check that returns ONE issue instead of an array is a mistake, not an abstention',
    why: 'the same judgement from the other side, and the input that separates them is a check returning a bare issue object instead of a one-element array, which is an ordinary slip. Judged by shape it is filed as `not-applicable` with no outcome and no reason, so a real finding is DISCARDED and the run reads `ok`. Judged by the field it is not an abstention, the issue list is not iterable, and the choke reports that the check could not be read',
  },
  {
    n: 6,
    what: 'the RETURNED route left unnormalised, so only the throw works',
    file: F.doctor,
    from: '        if (isDoctorInconclusive(returned)) {',
    to: '        if (false && isDoctorInconclusive(returned)) { // plant HLT-02 mutant 6',
    oracle: 'spec',
    caught: 'a check can RETURN its abstention, which is the route that makes it discoverable',
    why: 'the widening without the choke that reads it. The signature would still ADVERTISE the two states, so a check author would write one and it would be processed as an issue list, which is worse than not offering the route at all',
  },
  {
    n: 7,
    what: 'a not-applicable check counted back into the denominator',
    file: F.health,
    from: "      (r) => CHECK_STATUS_ROLE[r.status] !== 'abstains'",
    to: '      () => true // plant HLT-02 mutant 7',
    oracle: 'spec',
    caught: 'a not-applicable check cannot manufacture an ok',
    why: 'THE DIRECTION NOBODY WOULD CHECK. With the abstention counted as registered-but-not-passed, a host that simply does not use an optional dependency reads `degraded` for ever, which is how an operator learns to stop reading the probe. The arithmetic has to exclude it from BOTH sides and this mutant only breaks one',
  },
  {
    n: 8,
    what: 'the readiness bridge flattening the abstention back to a pass',
    file: F.defaults,
    from: "      ? { status: 'not-applicable', durationMs: 0, meta: { why: returned.why } }",
    to: "      ? { status: 'pass', durationMs: 0, meta: { why: returned.why } } // plant HLT-02 mutant 8",
    oracle: 'spec',
    caught: 'the readiness bridge carries it across rather than flattening it to pass',
    why: 'the shipped defect restored one layer up from its root. This is the only site in the package that runs a doctor check OUTSIDE `DoctorService`, so it is the one place the normalisation choke cannot help, and it is where the false green reached `/readyz`',
  },
  {
    n: 9,
    what: 'THE SHIPPED DEFECT AT ITS ROOT: the empty list for the absent subject',
    file: F.replica,
    from: "      return {\n        outcome: 'not-applicable',\n        why: 'no read replicas are configured on this host',\n      }",
    to: '      return [] // plant HLT-02 mutant 9',
    oracle: 'spec',
    caught: 'with no replicas configured it RETURNS not-applicable, not an empty list',
    why: 'the line the invariant exists for, as it shipped, under a comment that said "No replicas configured, nothing to check; not an issue". The author saw the fact and had nowhere to put it. A mutant that restores the code AND loses the fact is the honest reproduction, because the comment was never the defect',
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.types,
    from: '/** What a check did, as the element type of {@link DOCTOR_OUTCOMES}. */',
    to: '/** plant HLT-02 null mutant. The element type of the array above. */',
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
  console.error('kill-hlt02-mutants: drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-hlt02-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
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
  console.error('kill-hlt02-mutants: restored after an uncaught error')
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
  `kill-hlt02-mutants: ${selected.length} mutant(s), oracle = the sol suite`
)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const specs = m.oracle === 'gate' ? null : runSpecs()
  restoreAll()

  if (m.n === 0) {
    // ONE ORACLE HERE, which is a correction: this file was adapted from a campaign with two, and
    // the null arm kept asking a gate that no longer runs, so it reported RED over a `null`.
    const ok = specs !== null && specs.ran && !specs.killed
    console.log(
      `  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (specs ${specs?.detail ?? 'not run'}) ${m.what}`
    )
    if (!ok) {
      // A RED NULL ARM HAS TO NAME ITS SIXTH FAILURE. This said only "the null mutant went red",
      // which is indistinguishable between the floor flake this repository has measured at about
      // one run in twelve and a real failure the edit introduced, and the cheap reading of the two
      // is the name. `summariseUnitRun` already collects them past the reporter that crashes.
      const unexpected = (specs?.names ?? []).filter((n) => !ORIGINAL_FLOOR.includes(n))
      findings.push(
        `the null mutant went red (${specs?.detail ?? 'not run'}). Beyond the floor: ` +
          `${unexpected.join(' | ') || '(none, so the floor itself moved)'}`
      )
    }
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
  `kill-hlt02-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
