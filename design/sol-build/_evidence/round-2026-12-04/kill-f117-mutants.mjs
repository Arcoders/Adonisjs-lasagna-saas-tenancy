#!/usr/bin/env node
/**
 * The mutant campaign for F117, the last of the four escapes from `15-egress.md`'s taxonomy.
 *
 * THE ORACLE HERE IS A GUARD AND NOT THE SUITE, which is the one thing that makes this campaign
 * different from its three siblings in this directory. F117's repair is a published vocabulary plus
 * a choke, and the vocabulary alone forces nothing: the two call sites in the satellite that
 * compared `res.status < 200 || res.status >= 300` were CORRECT, and the next one written by hand
 * would be correct too, right up to the first author who writes `>= 400` and silently reclassifies
 * every 3xx. So what has to be watched failing is `scripts/check-egress-http-class.mjs`, and a
 * campaign over the sol suite would report nothing for any of the four mutants below.
 *
 * It is the same division of labour as the round of 2026-10-31's three campaigns, which are over
 * gates rather than over the package, and unlike those this one plants in the TREE rather than in a
 * scratch copy, because the gate's own corpus is `git ls-files` over this repository: a scratch
 * tree is not a git repository with these files tracked, so the gate would judge nothing there,
 * which is its own rule 4 and the reason the posture row says `tree`.
 *
 * ## WHY THE FOURTH MUTANT IS THE ONE WORTH READING
 *
 * Mutants 1 to 3 restore shapes that were really there or that a reviewer would write. The fourth
 * takes 429 OUT of the classifier and watches the gate's rule 1b go quiet about a caller comparing
 * against it, which is the assertion that the forbidden set is DERIVED from the classifier rather
 * than listed in the gate. A gate with a hand-written pair of boundary statuses would stay red on
 * that caller while the class it named no longer existed, and nothing would say so.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-f117-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-f117-mutants.mjs --dry-run
 * One:      node design/sol-build/_evidence/round-2026-12-04/kill-f117-mutants.mjs --only 3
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

const F = {
  classifier: 'packages/sol/src/egress/http_class.ts',
  provider: 'packages/ai/src/egress/providers/base_provider.ts',
  outcome: 'packages/ai/src/egress/egress_outcome.ts',
}

/**
 * Each mutant: the file, the exact substring to replace, the replacement, and what must catch it.
 *
 * `expect` is the rule whose message has to name the violation, read off the gate's own output,
 * because a mutant that dies by a different rule than the one it is about is section E item 11 of
 * the wave 8 record: three died by the wrong oracle and one was reported alive by a stale label.
 */
const MUTANTS = [
  {
    n: 1,
    what: "F117 as it shipped: the band comparison back in the provider",
    file: F.provider,
    from: "    if (egressHttpClassOf(res.status) !== 'ok') {",
    to: '    if (res.status < 200 || res.status >= 300) { // plant F117 mutant 1',
    expect: 'rule 1',
    why: 'this is the line that was there, and it was correct: the mutant is not a bug, it is the SHAPE that has no choke behind it. A second author writing `>= 400` instead reclassifies every 3xx, and nothing in the type system or the suite would say so',
  },
  {
    n: 2,
    what: 'a class the vocabulary names that no arm can reach',
    file: F.classifier,
    from: "export const EGRESS_HTTP_CLASSES = ['ok', 'timeout', 'rate_limited', 'client', 'server'] as const",
    to: "export const EGRESS_HTTP_CLASSES = ['ok', 'timeout', 'rate_limited', 'client', 'server', 'redirect'] as const // plant F117 mutant 2",
    expect: 'rule 2',
    why: "the function's last arm takes everything the earlier ones did not, so a sixth word is unreachable and the compiler is content: every consumer's total `Record` would grow a row for a class no status can produce. It is also the sixth member the user's decision of 2026-12-04 forbids, so this mutant is the decision held by a gate rather than by a sentence",
  },
  {
    n: 3,
    what: 'the satellite keeping a second copy of the vocabulary',
    file: F.outcome,
    from: "export { EGRESS_HTTP_CLASSES, egressHttpClassOf, type EgressHttpClass }",
    to: "export const EGRESS_HTTP_CLASSES = ['ok', 'timeout', 'rate_limited', 'client', 'server'] as const // plant F117 mutant 3",
    expect: 'rule 3',
    why: 'two vocabularies over one axis is the state F117 closed, and a second copy is one commit away at all times: the words are five short strings and re-declaring them is less typing than importing them. The gate holds the SHAPE, an array containing every class the kernel publishes, rather than the filename',
  },
  {
    n: 4,
    what: 'a single-status class removed, to watch the forbidden set follow it',
    file: F.classifier,
    from: "  if (status === 429) return 'rate_limited'",
    to: '  // plant F117 mutant 4',
    expect: 'rule 2',
    why: "the forbidden-equality set is read off the classifier's own arms, and this mutant watches the half of that the TREE can show: the class becomes unreachable and rule 2 says so. The other half, that a caller comparing against 429 stops being a violation when 429 stops being a class, is held by the gate's own fixture case `the boundary set follows the classifier rather than a list in this file`, because no module in this workspace compares against 429 and a mutant cannot watch a rule go quiet about a line that does not exist. Said here rather than claimed: the first version of this note asserted both halves from one run",
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.classifier,
    from: "/** Which class a destination's answer belongs to, as the element type of the array above. */",
    to: '/** plant F117 null mutant. The element type of the array above. */',
    expect: null,
    why: 'a campaign where everything is red proves nothing. This one must leave the gate GREEN, so it is watched answering over an edit that changes no behaviour',
  },
]

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

function apply(rel, from, to) {
  const text = read(rel)
  const occurrences = text.split(from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  // Replace by FUNCTION: a `$` in the replacement of `String.replace` is a pattern and not text.
  write(rel, text.replace(from, () => to))
  return { ok: true }
}

/** Run the gate and report whether it refused, and with which rules. */
function runGate() {
  const out = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check-egress-http-class.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const rules = [...text.matchAll(/VIOLATION {2}(rule \d[ab]?)/g)].map((m) => m[1])
  return { status: out.status, red: out.status === 1, rules, text }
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
  console.error('kill-f117-mutants: the campaign has drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-f117-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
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
  console.error('kill-f117-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

// The gate must be GREEN before anything is planted, or every verdict below is about somebody
// else's edit. This is the baseline the three sibling campaigns get from the suite's floor.
const baseline = runGate()
if (baseline.red) {
  console.error('kill-f117-mutants: the gate is already red on a clean tree, so nothing is planted:')
  console.error(baseline.text.trim())
  process.exit(1)
}

const findings = []
let alive = 0
console.log(
  `kill-f117-mutants: ${selected.length} mutant(s), oracle = scripts/check-egress-http-class.mjs`
)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const verdict = runGate()
  restoreAll()

  if (m.expect === null) {
    const ok = !verdict.red
    console.log(`  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (exit ${verdict.status}) ${m.what}`)
    if (!ok) {
      findings.push(`the null mutant turned the gate red, so this campaign proves nothing`)
    }
    continue
  }

  if (!verdict.red) {
    alive += 1
    console.log(`  ALIVE mutant ${m.n}  (exit ${verdict.status}) ${m.what}`)
    findings.push(`mutant ${m.n} SURVIVED: ${m.what}. Expected ${m.expect} to report it`)
    continue
  }
  const byIts = verdict.rules.includes(m.expect)
  console.log(
    `  dead  mutant ${m.n}  (${verdict.rules.join(', ') || 'no rule named'}; ${byIts ? 'by its own rule' : 'NOT by its own rule'}) ${m.what}`
  )
  if (!byIts) {
    findings.push(
      `mutant ${m.n} died, but NOT by the rule it names (${m.expect}). Rules reported: ${verdict.rules.join(', ') || 'none'}`
    )
  }
}

restoreAll()
console.log(`kill-f117-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
