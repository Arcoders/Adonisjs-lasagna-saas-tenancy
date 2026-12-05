#!/usr/bin/env node
/**
 * The mutant campaign for EGR-06, the bare-import gate, and its oracle is the gate itself.
 *
 * THE SUBJECT. "Can a unit runner import this" is a question the demand ledger asks four times and
 * no mechanism has ever answered. `scripts/check-entry-bare-import.mjs` answers it for every key of
 * sol's `exports` map at once, by IMPORTING each one in a fresh Node process with no application
 * and no container. On the day it landed it was red on two of the nineteen, `/health` and `/jobs`,
 * both for the same cause: a module whose top level imports an AdonisJS service whose OWN top level
 * awaits `app.booted`.
 *
 * ## THE THREE MUTANTS ARE THE INVARIANT'S OWN, AND THE SECOND ONE CORRECTS IT
 *
 * EGR-06's mutant field names three: an eager service import added to a barrel, a top-level await
 * on a promise nothing settles, and a null arm that loads the same service lazily inside a function.
 * The first and the third are planted here as written. **The second is planted in the shape that
 * actually hangs**, because the shape the invariant describes does not: measured on Node 24.15.0, a
 * plain unsettled top-level await is DETECTED, warned about and exited 13, so it is red on the exit
 * code and names its own cause. Holding the event loop open with a timer first is what makes the
 * deadline branch reachable, and both mutants are kept because the pair is the measurement.
 *
 * ## THE GATE IS THE ORACLE AND THE PLANT IS IN A BARREL
 *
 * Every mutant edits a published barrel and then runs the gate, because that is the whole causal
 * chain under test: a source edit, a build, and a child process that either imports or does not.
 * **The build is part of the plant**, which is what makes this campaign slower than its siblings and
 * also what makes it honest: the gate judges `build/`, so a campaign that edited `src` and skipped
 * the build would plant nothing and report four kills.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-egr06-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-egr06-mutants.mjs --dry-run
 * One:      node design/sol-build/_evidence/round-2026-12-04/kill-egr06-mutants.mjs --only 2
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
  sdk: 'packages/sol/src/sdk/index.ts',
  health: 'packages/sol/src/health/routes.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: "EGR-06's first mutant: an eager service import at a barrel's top level",
    file: F.sdk,
    from: "export * from './api_version.js'",
    to: "import '@adonisjs/core/services/logger' // plant EGR-06 mutant 1\nexport * from './api_version.js'",
    expect: './sdk',
    outcome: 'threw',
    why: 'the invariant names this one by hand, with `@adonisjs/redis/services/main`; the logger service is the same shape and is already a dependency here, so the plant needs no install. It is the defect `/jobs` and `/health` actually had, moved to the entry a unit runner reaches for first',
  },
  {
    n: 2,
    what: 'a top level that holds the loop open and never settles, which is the deadline',
    file: F.sdk,
    from: "export * from './assert_never.js'",
    to:
      'const keep = setInterval(() => {}, 1000) // plant EGR-06 mutant 2\n' +
      'await new Promise(() => {})\n' +
      'export const planted = keep\n' +
      "export * from './assert_never.js'",
    expect: './sdk',
    outcome: 'deadline',
    why: 'the outcome a gate specified as "fails on a throw" would HANG on. The timer is load-bearing: without it node detects the unsettled await and exits 13, which is mutant 3',
  },
  {
    n: 3,
    what: 'the shape the invariant predicted, which is red by EXIT CODE and not by deadline',
    file: F.sdk,
    from: "export * from './brands.js'",
    to:
      'await new Promise(() => {}) // plant EGR-06 mutant 3\n' + "export * from './brands.js'",
    expect: './sdk',
    outcome: 'threw',
    why: "EGR-06's second mutant as written. It is still red, which is why the invariant's verdict survives, and it is red for a better reason than a deadline: node names the cause, `an unsettled top-level await`, and the gate carries that sentence into the message",
  },
  {
    n: 4,
    what: 'the router service back at the top of the health routes module',
    file: F.health,
    from: "import HealthController from './unpublished/health_controller.js'",
    to:
      "import '@adonisjs/core/services/router' // plant EGR-06 mutant 4\n" +
      "import HealthController from './unpublished/health_controller.js'",
    expect: './health',
    outcome: 'threw',
    why: 'the regression this invariant exists to catch, in the exact file it was found in. The seam makes the import unnecessary and nothing but this gate makes it stay unnecessary',
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: the same service loaded LAZILY, which must stay green',
    file: F.sdk,
    from: "export * from './concurrency.js'",
    to:
      'async function plantedLazyLoad() { await import("@adonisjs/core/services/logger") } // plant EGR-06 null mutant\n' +
      'void plantedLazyLoad\n' +
      "export * from './concurrency.js'",
    expect: null,
    outcome: null,
    why: "EGR-06's own null mutant, and it is the one that says what the gate is NOT for: a lazily loaded dependency is exactly the shape that makes an entry bare-safe, so this parses, does not execute at import time, and has to stay green",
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

/** Rebuild, because the gate judges `build/` and a plant in `src` reaches it no other way. */
function rebuild() {
  const out = spawnSync('npm', ['run', 'build:all'], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
    timeout: 600_000,
  })
  return out.status === 0
}

function runGate() {
  const out = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check-entry-bare-import.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 900_000,
  })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  return {
    red: out.status === 1,
    status: out.status,
    // The per-entry lines the gate prints for anything that is not green: `  threw    ./health  ...`
    rows: [...text.matchAll(/^ {2}(threw|deadline) +(\S+)/gm)].map((m) => ({
      outcome: m[1],
      key: m[2],
    })),
    text,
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
  console.error('kill-egr06-mutants: the campaign has drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-egr06-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
  )
  process.exit(0)
}

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
let restoredOnce = false
const restoreAll = () => {
  for (const [rel, text] of originals) write(rel, text)
}
/**
 * Restore AND rebuild on the way out.
 *
 * The rebuild matters more here than in any sibling campaign: an interrupted run that restored the
 * source and left a mutated `build/` would leave every later gate, suite and spec in this tree
 * reading a barrel that throws, and the source would look innocent. `exit` handlers cannot await,
 * so the synchronous spawn is deliberate.
 */
const restoreAndRebuild = () => {
  restoreAll()
  if (!restoredOnce) {
    restoredOnce = true
    spawnSync('npm', ['run', 'build:all'], { cwd: ROOT, shell: true, timeout: 600_000 })
  }
}
process.on('exit', restoreAndRebuild)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restoreAndRebuild()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restoreAndRebuild()
  console.error('kill-egr06-mutants: restored and rebuilt after an uncaught error')
  console.error(error)
  process.exit(1)
})

const baseline = runGate()
if (baseline.red) {
  console.error('kill-egr06-mutants: the gate is already red on a clean tree, so nothing is planted:')
  console.error(baseline.text.trim())
  process.exit(1)
}

const findings = []
let alive = 0
console.log(`kill-egr06-mutants: ${selected.length} mutant(s), oracle = scripts/check-entry-bare-import.mjs`)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  if (!rebuild()) {
    // A plant that does not compile is not a mutant, it is a typo, and reporting it as a kill is
    // how a campaign comes to measure `tsc`.
    findings.push(`mutant ${m.n}: the workspace did not build with it planted, so it measures nothing`)
    restoreAll()
    rebuild()
    continue
  }
  const verdict = runGate()
  restoreAll()
  rebuild()

  if (m.expect === null) {
    const ok = !verdict.red
    console.log(`  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (exit ${verdict.status}) ${m.what}`)
    if (!ok) {
      findings.push(
        `the null mutant turned the gate red (${verdict.rows.map((r) => `${r.outcome} ${r.key}`).join(', ')}), so a lazily loaded dependency is being reported as an eager one`
      )
    }
    continue
  }

  if (!verdict.red) {
    alive += 1
    console.log(`  ALIVE mutant ${m.n}  (exit ${verdict.status}) ${m.what}`)
    findings.push(`mutant ${m.n} SURVIVED: ${m.what}`)
    continue
  }
  // A mutant dies by ITS entry AND ITS outcome, which is this campaign's version of "by its own
  // case": the gate has three verdicts and reporting the wrong one is a defect in the gate.
  const hit = verdict.rows.find((r) => r.key === m.expect)
  const byIts = hit !== undefined && hit.outcome === m.outcome
  console.log(
    `  dead  mutant ${m.n}  (${verdict.rows.map((r) => `${r.outcome} ${r.key}`).join(', ') || 'no row'}; ${byIts ? 'by its own entry and outcome' : 'NOT by its own entry and outcome'}) ${m.what}`
  )
  if (!byIts) {
    findings.push(
      `mutant ${m.n} died, but the gate reported ${hit === undefined ? `nothing for ${m.expect}` : `${hit.outcome} rather than ${m.outcome}`}`
    )
  }
}

restoreAll()
rebuild()
console.log(`kill-egr06-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
