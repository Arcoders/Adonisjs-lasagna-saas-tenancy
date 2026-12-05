#!/usr/bin/env node
/**
 * The mutant campaign for BGD-02, the permanence axis with one vocabulary and no per-code table.
 *
 * ## WHAT THIS CAMPAIGN MEASURES IS A REFUTATION, WHICH MAKES IT UNUSUAL
 *
 * BGD-02's *Mechanism* field asks that a refusal's permanence be derived from
 * `SOL_ERROR_META[code].permanence`, and `12-contracts.md`'s CTR-07 asks for `ERROR_PERMANENCE` as a
 * second `as const` array beside `SOL_ERROR_CODES`. **Both constructs were refuted by measurement on
 * 2026-12-05**, and mutant 1 is what makes the refutation falsifiable rather than a paragraph:
 * permanence comes from the TENANT'S STATE, assigned six times in `tenant_lifecycle_disposition.ts`
 * with all six carrying one code, so a per-code table has to collapse them. Mutant 1 plants that
 * collapse in the one direction a reader can check in a second, a `provisioning` tenant's job
 * dead-lettering, and the suite names the case.
 *
 * So mutants 2 and 3 are the SPECIFIED constructs planted as defects. That reads strangely and it is
 * deliberate: an invariant whose mechanism is wrong leaves a gate that has to hold the absence, and
 * an absence is exactly what rots quietly. A later wave reading only `17-background.md` would write
 * `ERROR_PERMANENCE` in good faith, and the thing worth proving is that doing so goes red with the
 * reason attached rather than landing a second copy of a two-member axis.
 *
 * ## THE DIVISION OF ORACLES
 *
 * One mutant is the suite's, four are the gate's, and that split is forced rather than chosen. The
 * suite can drive permanence end to end because `admitTenantScope` needs no connection, so mutant 1
 * dies by its own case. Mutants 2 to 5 are DECLARATIONS, and a second declaration is not a
 * behaviour: the tree keeps working perfectly with two copies of the axis, which is why it needs a
 * scan at all and why no spec can be its witness.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-bgd02-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-bgd02-mutants.mjs --dry-run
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
  disposition: 'packages/sol/src/middleware/unpublished/tenant_lifecycle_disposition.ts',
  codes: 'packages/sol/src/exceptions/error_codes.ts',
  job: 'packages/sol/src/jobs/unpublished/job_refusal.ts',
  vocabulary: 'packages/sol/src/types/lifecycle.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: "THE COLLAPSE A PER-CODE TABLE FORCES: a provisioning tenant's job becomes permanent",
    file: F.disposition,
    from: "    case 'provisioning':\n      return refuse('retryable', 'provisioning')",
    to: "    case 'provisioning':\n      return refuse('permanent', 'provisioning') // plant BGD-02 mutant 1",
    oracle: 'spec',
    caught: 'the refusal carries the permanence and the reason as fields',
    why: "the measurement that refutes this invariant's own mechanism, written out as a defect. All six refusing states carry one code, `E_TENANT_LIFECYCLE_REFUSED`, so `SOL_ERROR_META[code].permanence` has ONE answer to give and whichever it is, half the states get it wrong. This is the cheap half to see: a tenant still provisioning is a race that resolves itself in seconds, and dead-lettering its job on the first attempt loses work for a condition that was about to clear. The other half is `suspended` retrying for ever, which is a host configuration problem an operator has to be shown",
  },
  {
    n: 2,
    what: 'ERROR_PERMANENCE declared beside SOL_ERROR_CODES, which is what CTR-07 asks for',
    file: F.codes,
    from: 'export const SOL_ERROR_CODES = [',
    to: "export const ERROR_PERMANENCE = ['permanent', 'retryable'] as const // plant BGD-02 mutant 2\n\nexport const SOL_ERROR_CODES = [",
    oracle: 'gate',
    caught: 'the gate reports a second declaration of the axis and names ERROR_PERMANENCE',
    why: 'the construct two documents specify, planted exactly as they specify it, and it compiles, ships and breaks nothing on the day it lands. That is the whole problem: `REFUSAL_PERMANENCE` is published from `/types` with three total `Record`s reading it, so the second array starts as a harmless duplicate and becomes a fork the first time a member is added to one of them. A two-member vocabulary is the easiest kind to copy by accident and the hardest to notice having copied',
  },
  {
    n: 3,
    what: 'a SOL_ERROR_META table with a per-code permanence column',
    file: F.codes,
    from: 'export const SOL_ERROR = Object.freeze(',
    to:
      'export const SOL_ERROR_META = { E_TENANT_LIFECYCLE_REFUSED: { permanence: ' +
      "'permanent' } } as const // plant BGD-02 mutant 3\n\nexport const SOL_ERROR = Object.freeze(",
    oracle: 'gate',
    caught: 'the gate reports SOL_ERROR_META and carries the measurement that refuted it',
    why: 'the other specified construct, and note which permanence the plant chose: `permanent`, because that is the one a reader writes when they think of a lifecycle refusal, and it is wrong for three of the six states. The gate does not merely refuse the name, it prints why, which is the point of holding an absence in a scan rather than in a document nobody opens at the moment of writing the code',
  },
  {
    n: 4,
    what: 'the job transport stops keying on the axis',
    file: F.job,
    from: 'export const JOB_REFUSAL: Record<RefusalPermanence, JobRefusalOutcome> = {',
    to: 'export const JOB_REFUSAL: Record<string, JobRefusalOutcome> = {\n  // plant BGD-02 mutant 4',
    oracle: 'gate',
    caught: 'the gate reports two transports against a floor of three',
    why: "the reader that validates the column, deleted. `JOB_REFUSAL` is the one BGD-02 names by name as the worker's retry decision, and widening its key to `string` keeps every current row working while removing the compile error that a third permanence would otherwise cause. THE FIRST VERSION OF THE RULE WAS INERT AGAINST THIS EXACT EDIT: it asked for at least the two the design names while the tree had three, so this plant left two and passed",
  },
  {
    n: 5,
    what: 'the published vocabulary renamed in its home',
    file: F.vocabulary,
    from:
      "export const REFUSAL_PERMANENCE = ['permanent', 'retryable'] as const\n\n" +
      'export type RefusalPermanence = (typeof REFUSAL_PERMANENCE)[number]',
    to:
      "export const PERMANENCE_KINDS = ['permanent', 'retryable'] as const // plant BGD-02 mutant 5\n\n" +
      'export type RefusalPermanence = (typeof PERMANENCE_KINDS)[number]',
    oracle: 'gate',
    caught: 'the gate reports that the array in its home is not named REFUSAL_PERMANENCE',
    why: 'the anti-inert arm, and it is a real class rather than a contrivance: `REFUSAL_PERMANENCE` is published from `/types`, so renaming it is an ABI break, and a rule that located the axis by NAME would have gone quietly inert here instead of red. Its oracle is the gate deliberately: the rename leaves the importers without a binding, so the suite would die for a reason that is not this rule',
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.job,
    from: 'export const JOB_REFUSAL: Record<RefusalPermanence, JobRefusalOutcome> = {\n',
    to: 'export const JOB_REFUSAL: Record<RefusalPermanence, JobRefusalOutcome> = {\n  // plant BGD-02 null mutant\n',
    oracle: 'spec',
    why: 'a campaign where everything is red proves nothing. The suite and the gate must both stay green over an edit that changes no behaviour, and this one sits INSIDE the literal the gate counts, so it also demonstrates that the comment strip does not change the count',
  },
]

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

function apply(rel, from, to) {
  const text = read(rel)
  const occurrences = text.split(from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  // Replaced by FUNCTION, never by a replacement string: a `$` in the replacement is a pattern, and
  // on 2026-12-04 a trailing ``$` `` inserted the first 9026 characters of a file into itself.
  write(
    rel,
    text.replace(from, () => to)
  )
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
    [join(ROOT, 'scripts', 'check-one-permanence-vocabulary.mjs')],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }
  )
  return { red: out.status !== 0, text: `${out.stdout ?? ''}${out.stderr ?? ''}` }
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
  console.error('kill-bgd02-mutants: drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-bgd02-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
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
  console.error('kill-bgd02-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

/** The suite's declared floor, by name, so a sixth failure is a finding and not a shrug. */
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
  `kill-bgd02-mutants: ${selected.length} mutant(s), oracles = the sol suite and check-one-permanence-vocabulary`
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
  `kill-bgd02-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
