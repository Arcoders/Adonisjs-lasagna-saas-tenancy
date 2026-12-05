#!/usr/bin/env node
/**
 * The mutant campaign for F99, the third of the four escapes from `15-egress.md`'s failure taxonomy.
 *
 * WHY IT IS COMMITTED, AND WHY FROM THE FIRST FIX COMMIT RATHER THAN AT THE WAVE'S CLOSE. Section F
 * of `WAVE-8-2026-12-04-the-audit-floor.md` names this exact gap as that wave's weak point in its own
 * words: sixty-five plants counted in nine commit messages, "todas aplicadas, vistas, restauradas y
 * vistas otra vez, y NINGUNA esta en el arbol", so for those sixty-five measurements the evidence is
 * a commit message, `CAMPAIGN_FLOOR` stayed at 22 and no gate noticed. Wave 5 committed 38 and wave 8
 * committed none. The cheapest way to repeat wave 8's mistake is to promise the campaign at the close
 * and not reach the close, so this one lands with the repair it measures and the floor rises in the
 * same diff.
 *
 * THE SUBJECT. `classifyTransportFailure` used to return `{ code: 'network_error', retryable: true,
 * kind: 'transient' }` for every socket-level failure that was neither an abort nor a TLS rejection,
 * so a dead port, a resolver that could not answer and a connection torn down mid-body were one
 * incident with one message and three different remedies. The repair is a closed
 * `TRANSPORT_FAILURE_REASONS` array, a total `Record` of verdicts over it, a map from Node's codes to
 * reasons, and a NAMED `network_unclassified` arm for the codes sol does not know.
 *
 * THE ORACLE IS THE SPEC AND IT IS NAMED PER MUTANT. `tests/@guarantees/behavior/unit/
 * transport_failure_taxonomy.spec.ts`, read off the runner's own
 * `sol test harness: N tests, P passed, F failed` line rather than off japa's error blocks, because
 * that printer crashes after four or five blocks on this tree and counting the survivors answered
 * five over a run with seventeen failures. The floor is the suite's declared five.
 *
 * WHY `tsc` IS NOT AN ORACLE HERE, which is a finding rather than an omission. Every mutant below is
 * type-correct on purpose. The total `Record` over the reasons is a real compile-time control and the
 * compiler holds it, but it holds only "every reason has a verdict": it cannot see a reason whose
 * verdict is WRONG, a map row that points at the wrong reason, or a fall-through that folds an
 * unknown code into a known one. Those are the three shapes F99 was, so a campaign leaning on `tsc`
 * would have reported kills for a control that was never under test. Section E item 11 of the wave 8
 * record is the measurement behind that sentence: three of its mutants died by the wrong oracle, two
 * producing TypeScript that does not compile.
 *
 * This is not a scanner and declares no corpus. It measures the repository it sits in.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-f99-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-f99-mutants.mjs --dry-run
 * One:      node design/sol-build/_evidence/round-2026-12-04/kill-f99-mutants.mjs --only 3
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it every guard of this shape reads
// false and exits 0 having examined nothing, which is how all 33 of them were silent no-ops while
// `engines.node` still said `>=24.0.0`. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = { fetch: 'packages/sol/src/egress/safe_fetch.ts' }

/**
 * Each mutant: the file, the exact substring to replace, the replacement, and what must catch it.
 *
 * A `from` that is absent is a campaign that has stopped measuring the code it names, which this
 * file treats as a FAILURE and not as a skip. Every replacement carries the mutant's own number in a
 * comment, because a mutant written `to: ''` applies and cannot be located to restore, so the defect
 * stays in the tree and every later run in the campaign carries a red that is not its own: that is
 * section E item 11 of the wave 8 record, paid once already.
 */
/**
 * THREE OF THESE NEEDLES MOVED ON 2026-12-04 AND THE CAMPAIGN IS WHAT SAID SO. The `kind` repair
 * split `classifyTransportFailure`'s body into `reasonOfAny`, so that it could walk a `cause`
 * chain for F38, and mutants 2, 3 and 4 named lines that the split had renamed: the dry run
 * reported `0 occurrence(s)` for each and planted nothing. That is the rule this file treats as a
 * failure rather than a skip, arriving a second time within a day, and the defects themselves are
 * unchanged: the honest arm folded into a real reason, the aggregate arm deleted, and the agreement
 * relaxed to take-the-first. A re-pointed needle over the same defect is a campaign kept alive; a
 * skipped mutant would have been a campaign that measures nothing while reading green.
 */
const MUTANTS = [
  {
    n: 1,
    what: 'the shipped collapse restored: every socket code answers one reason',
    file: F.fetch,
    from: '  return SOCKET_CODE_REASONS[err.code]',
    to: "  return 'network_unclassified' // plant F99 mutant 1",
    caught: 'every reason F99 names is distinct from every other',
    why: 'this IS the defect as it shipped, one word for a dead port, broken DNS and a mid-body reset. The per-code `kind` and `retryable` assertions all stay green against it, which is why the distinctness case is written pairwise',
  },
  {
    n: 2,
    what: 'the honest arm folded into a recognised reason',
    file: F.fetch,
    from: "  const code = reasonOfAny(err) ?? 'network_unclassified'",
    to: "  const code = reasonOfAny(err) ?? 'connection_refused' // plant F99 mutant 2",
    caught: 'a code sol does not recognise is network_unclassified and not a guess',
    why: 'R6 in one token: an absence reported as a measurement. Node\'s codes are an open set somebody else owns, so the hole has to have a name, and this mutant gives it the name of a real failure instead',
  },
  {
    n: 3,
    what: 'the aggregate arm deleted, which is every dual-stack host',
    file: F.fetch,
    from: '  if (Array.isArray(shape.errors)) {',
    to: '  if (false && Array.isArray(shape.errors)) { // plant F99 mutant 3',
    caught: 'an aggregate whose inner errors agree takes their reason',
    why: "Node's Happy-Eyeballs dial rejects with an `AggregateError` whose own `code` is undefined, so without this arm the commonest multi-address failure there is reads `network_unclassified`. The first version of the repair had exactly this hole",
  },
  {
    n: 4,
    what: 'the aggregate agreement relaxed to "take the first"',
    file: F.fetch,
    from: '    if (inner.size === 1) return [...inner][0]',
    to: '    if (inner.size >= 1) return [...inner][0] // plant F99 mutant 4',
    caught: 'an aggregate whose inner errors disagree is unclassified, not the first one',
    why: 'an aggregate of a refusal and a timeout is neither of them, and picking the first makes the answer depend on DNS resolution order, which is a diagnosis that changes between runs on one host',
  },
  {
    n: 5,
    what: 'one verdict row changed, which the compiler cannot see',
    file: F.fetch,
    // THE QUOTES CAME OFF THIS KEY AFTER THE FIRST RUN OF THIS CAMPAIGN, which is worth the comment
    // because it is how a campaign goes quietly stale. `eslint --fix` applied prettier's
    // `quoteProps: as-needed` to the verdict map, so `'dns_failure':` became `dns_failure:` and this
    // needle matched zero times. The campaign refused to plant anything and said so, which is the
    // rule that exists for it; a campaign without that rule would have reported a skip.
    //
    // AND THEN THE MUTANT'S OWN DEFECT BECAME UNSPELLABLE, one commit later, which is the better
    // reason it moved. This row used to be `{ retryable: ..., kind: ... }`, two answers over one
    // axis, and the mutant flipped the boolean while leaving the kind correct. The `kind` repair
    // derives `retryable` from the kind through `SAFE_FETCH_KIND_RETRYABLE`, so there is no column
    // left to contradict and the planted state cannot be constructed. What survives is the
    // argument, and it applies to the row as it is now: the total `Record` holds that every reason
    // HAS a kind and never that the kind is right. So the mutant points at the kind instead, and
    // the retry projection has a mutant of its own in `kill-f38-f97-kind-mutants.mjs`. A mutant
    // whose defect a repair deleted is retired with its reason rather than kept to preserve a
    // count.
    from: "  dns_failure: 'transient',",
    to: "  dns_failure: 'aborted', // plant F99 mutant 5",
    caught: 'every reason that used to collapse keeps kind transient and retryable true',
    why: 'the total `Record` is a real control and it holds only that every reason HAS a verdict. A row with the wrong verdict compiles, and this mutant is why the no-behaviour-change case is asserted rather than described',
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.fetch,
    from: '/** Why a dial did not produce a response, as the element type of',
    to: '/** plant F99 null mutant. Why a dial did not produce a response, as the element type of',
    caught: null,
    why: 'a campaign where everything is red proves nothing. This one must stay GREEN, so the suite is watched answering the floor over an edit that changes no behaviour',
  },
]

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

/**
 * Apply one mutant, replacing by FUNCTION.
 *
 * A `$` in the replacement of `String.replace` is a PATTERN and not text: on 2026-12-04 a replacement
 * ending in a dollar-backtick meant "the portion before the match" and the engine inserted the first
 * 9026 characters of `worm_append.ts` into `worm_append.ts`. A function's return is used literally.
 */
function apply(rel, from, to) {
  const text = read(rel)
  const occurrences = text.split(from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  write(rel, text.replace(from, () => to))
  return { ok: true }
}

/**
 * Whether the suite's failure count rose above the declared floor, read off the runner's own tally.
 *
 * It parses `sol test harness: N tests, P passed, F failed`, printed from `.finally` after the
 * reporter and therefore after the printer crash. A run with no tally means the suite did not run,
 * which is reported rather than counted as a kill.
 */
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
    return { ran: false, killed: false, failed: null, names: [], detail: 'the runner printed no tally, so the suite did not run' }
  }
  const failed = Number(tally[3])
  const names = [...text.matchAll(/sol failing test: (.+)/g)].map((m) => m[1].trim())
  return {
    ran: true,
    killed: failed > SPEC_FAILURE_FLOOR,
    failed,
    names,
    detail: `${failed} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
  }
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

// Every target is checked BEFORE anything is planted, so a campaign that has drifted off its code
// reports that and edits nothing.
const missing = []
for (const m of MUTANTS) {
  const text = read(m.file)
  const n = text.split(m.from).length - 1
  if (n !== 1) missing.push(`mutant ${m.n}: ${n} occurrence(s) of its target in ${m.file}`)
}
if (missing.length > 0) {
  console.error('kill-f99-mutants: the campaign has drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-f99-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present in ${F.fetch}`
  )
  process.exit(0)
}

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
const restoreAll = () => {
  for (const [rel, text] of originals) write(rel, text)
}
/**
 * Restore on the way out, however we leave.
 *
 * `exit` alone is not enough and `check-mutant-campaigns.mjs` rule 4 is what says so: a campaign
 * interrupted at the keyboard leaves its planted defect in the tree, and the next thing anybody runs
 * comes back red over a mutant rather than over their own work. That is the sibling of this
 * repository's rule about never putting a campaign behind a `timeout`, which leaves mutants ALIVE
 * while everything reads green.
 */
process.on('exit', restoreAll)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restoreAll()
    process.exit(130)
  })
}
// An uncaught throw does not run `exit` handlers before Node prints the stack and leaves, and a
// campaign that dies mid-plant is the worst case: the defect stays and the next run is red over
// somebody else's mutant. `check-mutant-campaigns.mjs` rule 4 requires this handler by name.
process.on('uncaughtException', (error) => {
  restoreAll()
  console.error('kill-f99-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

/** The five names the suite fails by declaration, so a death by one of those alone is not a kill. */
const ORIGINAL_FLOOR = [
  'it registers when the application cannot',
  'the two answers come from the application root and from nothing else',
  'a hoisted application that can resolve the legacy kernel is refused at register()',
  'an ISOLATED application that can resolve it is refused too',
  'an application without it registers cleanly, under either layout',
]

const findings = []
let alive = 0
console.log(`kill-f99-mutants: ${selected.length} mutant(s), oracle = the sol suite`)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const verdict = runSpecs()
  restoreAll()

  if (m.caught === null) {
    // The null mutant must stay GREEN.
    const ok = verdict.ran && !verdict.killed
    console.log(`  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (${verdict.detail}) ${m.what}`)
    if (!ok) findings.push(`the null mutant went red (${verdict.detail}), so this campaign proves nothing`)
    continue
  }

  if (!verdict.ran) {
    findings.push(`mutant ${m.n}: ${verdict.detail}`)
    continue
  }
  if (!verdict.killed) {
    alive += 1
    console.log(`  ALIVE mutant ${m.n}  (${verdict.detail}) ${m.what}`)
    findings.push(`mutant ${m.n} SURVIVED: ${m.what}. Expected to be caught by "${m.caught}"`)
    continue
  }
  // A mutant dies by ITS oracle or it is a finding. Section E item 11 of the wave 8 record: three
  // mutants died by the wrong oracle and one was reported alive by a stale LABEL, so the name is
  // read before the outcome is believed.
  const byIts = verdict.names.some((n) => n === m.caught)
  console.log(
    `  dead  mutant ${m.n}  (${verdict.detail}; ${byIts ? 'by its own case' : 'NOT by its own case'}) ${m.what}`
  )
  if (!byIts) {
    findings.push(
      `mutant ${m.n} died, but NOT by the case it names ("${m.caught}"). It failed: ${verdict.names.filter((n) => !ORIGINAL_FLOOR.includes(n)).join(' | ') || '(only the floor)'}`
    )
  }
}

restoreAll()
console.log(
  `kill-f99-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
