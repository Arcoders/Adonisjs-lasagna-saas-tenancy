#!/usr/bin/env node
/**
 * The mutant campaign for BGD-01, the entry kind reaching all three sinks.
 *
 * ## WHAT WAS ALREADY TRUE, WHICH IS MOST OF THIS INVARIANT
 *
 * Two of the three sinks carried the kind before wave 9 touched anything, because LIF-02 and LIF-04
 * needed it: the refusal event's metadata and the tenant log bindings. The SPAN did not, with
 * `options.entry` two statements below the `withSpan` call, so a trace said which tenant was active
 * and not which of the four doors opened it. That is the whole code change, one attribute, and the
 * rest of this campaign is about the sinks that were already right STAYING right, because nothing
 * in the type system notices an object literal losing a key.
 *
 * ## THE DIVISION BETWEEN THE GATE AND THE SUITE IS THE POINT, NOT A CONVENIENCE
 *
 * Mutant 1 is the defect as it shipped and its oracle is the GATE, because the span cannot be
 * driven from the unit tier: `runWithTenant` opens a tenant connection and needs a booted
 * application. A first draft of the spec asserted the span by calling `tracer.withSpan` with the
 * attributes written out in the test, and that witness was INERT: it asserted the tracer publishes
 * what it is handed and would have stayed green with the attribute deleted from the real call site,
 * which is the one thing it existed to catch. So the span is held statically and the spec holds the
 * sinks it can actually reach.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-bgd01-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-bgd01-mutants.mjs --dry-run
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
  span: 'packages/sol/src/tenancy.ts',
  refusal: 'packages/sol/src/scope/active_tenant_scope.ts',
  vocabulary: 'packages/sol/src/types/scope.ts',
  log: 'packages/sol/src/observability/tenant_log_context.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: 'THE DEFECT AS IT SHIPPED: the span without the entry kind',
    file: F.span,
    from: "{ 'tenant.id': tenant.id, 'tenant.entry': options.entry }",
    to: "{ 'tenant.id': tenant.id } /* plant BGD-01 mutant 1 */",
    oracle: 'gate',
    caught: 'the gate reports that the tenancy.run span does not name the entry kind',
    why: 'the tree as it was until 2026-12-05. A trace carried the tenant and not the door, so the four callers this invariant exists to separate were indistinguishable in the sink an operator reaches for FIRST. ITS ORACLE IS THE GATE because the unit tier cannot drive this call site, and the inert spec that pretended to is described in this file header',
  },
  {
    n: 2,
    what: 'the refusal event losing the kind',
    file: F.refusal,
    from: '      metadata: {\n        entry,',
    to: '      metadata: {\n        // plant BGD-01 mutant 2',
    oracle: 'spec',
    caught: 'every one of the four kinds arrives as itself',
    why: 'the sink the invariant names in its own statement, and the one no compiler watches: deleting a key from an object literal compiles cleanly. An operator paged by a refusal could not tell a scheduled tick from an inbound request, and the two are acted on differently, one being a deploy\'s problem and the other a caller\'s',
  },
  {
    n: 3,
    what: 'the log bindings losing the kind',
    file: F.log,
    from: '      tenantEntry: scope.entry,',
    to: '      // plant BGD-01 mutant 3',
    oracle: 'gate',
    caught: 'the gate reports that the tenant log bindings do not carry the entry kind',
    why: 'the third sink, where every log line of a job and of a request would read the same. Its oracle is the gate rather than the suite, and that is a DECLARED hole rather than a preference: no spec in this package drives the log context, which needs the async-local store populated by a real scope entry. The gate reads the bindings literal',
  },
  {
    n: 4,
    what: 'a hand-written ScopeEntryKind union beside the array',
    file: F.vocabulary,
    from: 'export type ScopeEntryKind = (typeof SCOPE_ENTRY_KINDS)[number]',
    to: "export type ScopeEntryKind = 'request' | 'job' | 'command' | 'tick' // plant BGD-01 mutant 4",
    oracle: 'gate',
    caught: 'the gate reports that ScopeEntryKind is not derived from SCOPE_ENTRY_KINDS',
    why: 'the drift this bundle has shipped more than once, and it is INVISIBLE to both the compiler and the suite at the moment it is written, because the union and the array agree on the day of the edit. It only bites later, when a fifth kind joins one and not the other, and by then the diff that caused it is months old',
  },
  {
    n: 5,
    what: 'a FIFTH kind added to the vocabulary with no row anywhere',
    file: F.vocabulary,
    from: "export const SCOPE_ENTRY_KINDS = ['request', 'job', 'command', 'tick'] as const",
    to: "export const SCOPE_ENTRY_KINDS = ['request', 'job', 'command', 'tick', 'webhook'] as const // plant BGD-01 mutant 5",
    oracle: 'gate',
    caught: 'the gate reports a kind beyond the four',
    why: "the direction the invariant's own Mechanism field asks for, a `Record` over the closed array wherever a transport maps a disposition. A fifth kind SHOULD be a compile error at those Records, and the thing worth proving is that it is noticed at all rather than compiling into a vocabulary nothing else knows about",
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.vocabulary,
    from: 'export type ScopeEntryKind = (typeof SCOPE_ENTRY_KINDS)[number]\n',
    to: 'export type ScopeEntryKind = (typeof SCOPE_ENTRY_KINDS)[number] // plant BGD-01 null mutant\n',
    oracle: 'spec',
    why: 'a campaign where everything is red proves nothing. The suite and the gate must both stay green over an edit that changes no behaviour',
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

function runGate() {
  const out = spawnSync(
    process.execPath,
    [join(ROOT, 'scripts', 'check-entry-kind-reaches-sinks.mjs')],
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
  console.error('kill-bgd01-mutants: drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-bgd01-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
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
  console.error('kill-bgd01-mutants: restored after an uncaught error')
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
  `kill-bgd01-mutants: ${selected.length} mutant(s), oracles = the sol suite and check-entry-kind-reaches-sinks`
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
  `kill-bgd01-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
