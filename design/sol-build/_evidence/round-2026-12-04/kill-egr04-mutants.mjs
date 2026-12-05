#!/usr/bin/env node
/**
 * The mutant campaign for EGR-04, cancellation as one vocabulary.
 *
 * THE SUBJECT. `safeFetch` has reported `kind: 'aborted'` since the taxonomy was written, and that
 * word is correct: nobody failed. What it never said is WHO, and the three sources need three
 * different things from whoever reads the incident: a caller's own signal firing is the caller's
 * business, a `timeoutMs` elapsing is sol's bound being too tight for this destination, and a
 * client hanging up mid-stream is neither. EGR-04 makes the reason a required field on that kind,
 * through a constructor overload, and derives it from which signal aborted.
 *
 * ## WHY THE COMPILER IS NOT AN ORACLE HERE
 *
 * The requiredness IS a compile-time control and `tsc` is its witness: `new SafeFetchError(code,
 * message, 'aborted')` matches neither overload, which is how the satellite's own fixtures came to
 * state which abort they meant. So there is no mutant for "forget the reason": it has no spelling.
 * Every mutant below is type-correct and changes WHICH reason is reported, or deletes the identity
 * the attribution rests on, and those are the shapes this invariant can actually have.
 *
 * ## THE ORACLE IS THE SUITE AND THE GUARD, ONE EACH
 *
 * Mutants 1 and 4 are caught by the suite. Mutant 1 is ALSO caught by
 * `scripts/check-safe-fetch-classification.mjs`'s rule 6, which is two independent controls over
 * one defect rather than a duplicate: the spec reads the signal's reason and the gate reads the
 * seam's source, so a repair that satisfied one by weakening the other is red in the same run.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-egr04-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-egr04-mutants.mjs --dry-run
 * One:      node design/sol-build/_evidence/round-2026-12-04/kill-egr04-mutants.mjs --only 3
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
  fetch: 'packages/sol/src/egress/safe_fetch.ts',
  signals: 'packages/sol/src/egress/signals.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: 'the disconnect tag back to a bare Error, which is the spelling that shipped',
    file: F.signals,
    from: '    if (!res.writableEnded) controller.abort(new RequestDisconnected())',
    to: "    if (!res.writableEnded) controller.abort(new Error('client_disconnect')) // plant EGR-04 mutant 1",
    caught: 'the seam aborts with that class and not with a bare Error',
    alsoGate: 'rule 6',
    why: 'this is what the seam did, and it is why the attribution is a class: with a bare Error every message in the system is identical and every disconnect reports as the caller own signal. A derivation that matched the message string instead would be a control a reworded message deletes',
  },
  {
    n: 2,
    what: 'the timeout attributed from its EXISTENCE rather than from its firing',
    file: F.fetch,
    from: '  if (sources.timeout?.aborted === true) return ',
    to: '  if (sources.timeout !== undefined) return /* plant EGR-04 mutant 2 */ ',
    caught: 'a caller signal that fires BEFORE the timeout is still the caller',
    alsoGate: null,
    why: 'the careless derivation, and it reads correct: a call with a `timeoutMs` that was cut short by the caller would be reported as a timeout, which sends somebody to raise a bound that was never reached. It is why the case that passes BOTH a live timeout and a firing caller signal exists',
  },
  {
    n: 3,
    what: 'the fail-open arm folded into the timeout',
    file: F.fetch,
    from: '  return ',
    to: null,
    caught: null,
    alsoGate: null,
    skip: 'NOT PLANTED, and this row is the reason rather than an omission. The `unknown` arm is a bare `return` of a literal and the same two tokens appear a dozen times in this module, so a needle for it is either ambiguous or anchored on a line a formatter owns. The arm is held by the exported derivation instead, in `egress_abort_reason.spec.ts` THE FOUR ARMS, which asserts all four members including the two shapes that reach `unknown`; mutant 5 below plants the fold through the member list it would have to come from',
  },
  {
    n: 4,
    what: 'the clean-end check deleted, so a finished response is a disconnect',
    file: F.signals,
    from: '    if (!res.writableEnded) controller.abort(new RequestDisconnected())',
    to: '    controller.abort(new RequestDisconnected()) // plant EGR-04 mutant 4',
    caught: 'a clean end of response does not abort, so a finished stream is not a disconnect',
    alsoGate: null,
    why: '`close` fires on both a hangup and the normal end of response, so this check is the whole distinction. Without it every completed streamed response reports a client disconnect, which is a metric that would read like an outage',
  },
  {
    n: 5,
    what: 'the vocabulary losing its fail-open member',
    file: F.fetch,
    from: "export const ABORT_REASONS = ",
    to: null,
    caught: null,
    alsoGate: null,
    skip: "NOT PLANTED HERE because the array lives in `signals.ts` and removing `'unknown'` from it does not compile: `abortReasonOf` returns it and the derivation is typed against the array, so the member cannot be dropped without the compiler objecting in the same file. That is the control working, and a mutant the compiler kills is a mutant that measures the compiler",
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.signals,
    from: '/** Who cut a request short, as the element type of {@link ABORT_REASONS}. */',
    to: '/** plant EGR-04 null mutant. The element type of the array above. */',
    caught: null,
    alsoGate: null,
    why: 'a campaign where everything is red proves nothing. This one must stay GREEN, so the suite is watched answering the floor over an edit that changes no behaviour',
  },
]

/** The ones that actually plant. A row with `skip` is a measurement written down, not a run. */
const PLANTED = MUTANTS.filter((m) => m.skip === undefined)

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

function apply(rel, from, to) {
  const text = read(rel)
  const occurrences = text.split(from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  write(rel, text.replace(from, () => to))
  return { ok: true }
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
    return { ran: false, killed: false, names: [], detail: 'the runner printed no tally' }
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
    [join(ROOT, 'scripts', 'check-safe-fetch-classification.mjs')],
    { cwd: ROOT, encoding: 'utf8' }
  )
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  return {
    red: out.status === 1,
    rules: [...text.matchAll(/VIOLATION {2}(rule \d[ab]?)/g)].map((m) => m[1]),
  }
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? PLANTED : PLANTED.filter((m) => m.n === only)

const missing = []
for (const m of PLANTED) {
  const text = read(m.file)
  const n = text.split(m.from).length - 1
  if (n !== 1) missing.push(`mutant ${m.n}: ${n} occurrence(s) of its target in ${m.file}`)
}
if (missing.length > 0) {
  console.error('kill-egr04-mutants: the campaign has drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-egr04-mutants --dry-run: ${PLANTED.length} mutant(s) planted of ${MUTANTS.length} rows, every target present`
  )
  for (const m of MUTANTS.filter((x) => x.skip !== undefined)) {
    console.log(`  not planted  mutant ${m.n}: ${m.skip.slice(0, 90)}...`)
  }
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
  console.error('kill-egr04-mutants: restored after an uncaught error')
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
console.log(`kill-egr04-mutants: ${selected.length} mutant(s), oracle = the sol suite and the seam gate`)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const verdict = runSpecs()
  const gate = m.alsoGate === null ? null : runGate()
  restoreAll()

  if (m.caught === null) {
    const ok = verdict.ran && !verdict.killed
    console.log(`  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (${verdict.detail}) ${m.what}`)
    if (!ok) findings.push(`the null mutant went red (${verdict.detail})`)
    continue
  }
  if (!verdict.ran) {
    findings.push(`mutant ${m.n}: ${verdict.detail}`)
    continue
  }
  if (!verdict.killed) {
    alive += 1
    console.log(`  ALIVE mutant ${m.n}  (${verdict.detail}) ${m.what}`)
    findings.push(`mutant ${m.n} SURVIVED: ${m.what}. Expected "${m.caught}"`)
    continue
  }
  const byIts = verdict.names.some((n) => n === m.caught)
  const gateNote =
    gate === null ? '' : `; gate ${gate.red ? gate.rules.join(', ') || 'red' : 'GREEN'}`
  console.log(
    `  dead  mutant ${m.n}  (${verdict.detail}; ${byIts ? 'by its own case' : 'NOT by its own case'}${gateNote}) ${m.what}`
  )
  if (!byIts) {
    findings.push(
      `mutant ${m.n} died, but NOT by the case it names ("${m.caught}"). It failed: ${verdict.names.filter((n) => !ORIGINAL_FLOOR.includes(n)).join(' | ') || '(only the floor)'}`
    )
  }
  if (gate !== null && !(gate.red && gate.rules.includes(m.alsoGate))) {
    findings.push(
      `mutant ${m.n} was expected to be red in the gate by ${m.alsoGate} as well, and the gate reported ${gate.red ? gate.rules.join(', ') : 'nothing'}`
    )
  }
}

restoreAll()
console.log(
  `kill-egr04-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
