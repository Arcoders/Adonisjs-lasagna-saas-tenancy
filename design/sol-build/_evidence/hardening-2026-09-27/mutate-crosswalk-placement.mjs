#!/usr/bin/env node
/**
 * Plants the two defects the placement rules of `build-crosswalk.mjs` exist to catch, and asserts the run
 * goes red for each. Both rules landed on 2026-09-28, when re-deriving the demand census against a
 * repaired reader made twenty-one symbols visible that no placement map had ever seen.
 *
 * WHY THE FIRST RULE. Before it, a symbol placed by nothing was printed on a summary line and the run
 * exited 0. That is how a number stays where nobody reads it, which this bundle has measured twice, and
 * with twenty-one of them arriving at once it stopped being hypothetical.
 *
 * WHY THE SECOND. `WITHHELD` is a declared list with a reason per row, in the shape `anchor-debt.json`
 * and `invariant-debt.json` already use: it fails when a row stops applying, so publishing a withheld
 * symbol means deleting its line and the list can only shrink. Without it a decision about a symbol
 * nobody demands any more would sit in the table forever.
 *
 * Run: node design/sol-build/_evidence/hardening-2026-09-27/mutate-crosswalk-placement.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const FILE = 'design/sol-build/build-crosswalk.mjs'

const MUTANTS = [
  {
    label: 'a placed symbol loses its row, so something is placed by nothing',
    from: "  TenantGuardMiddleware: '/middleware',\n",
    to: '',
    expect: /symbols are placed by nothing/,
  },
  {
    label: 'a withheld row that no longer applies, so the list could stop shrinking',
    from: '  DEFAULT_EVICTION_GRACE_MS: BENCH,\n',
    to: '  DEFAULT_EVICTION_GRACE_MS: BENCH,\n  ASymbolNobodyDemands: BENCH,\n',
    expect: /WITHHELD declares/,
  },
]

const original = readFileSync(FILE, 'utf8')
const run = () => {
  try {
    return { status: 0, out: execFileSync(process.execPath, [FILE, '--check'], { encoding: 'utf8', stdio: 'pipe' }) }
  } catch (e) {
    return { status: e.status ?? -1, out: (e.stdout ?? '') + (e.stderr ?? '') }
  }
}

const base = run()
console.log(`mutante nulo: ${base.status === 0 ? 'VERDE' : 'ROJO'}`)
if (base.status !== 0) {
  console.error('la corrida sin tocar no esta verde, asi que nada de lo de abajo significa algo')
  console.error(base.out.trim().split('\n').slice(-3).join('\n'))
  process.exit(1)
}

let alive = 0
for (const m of MUTANTS) {
  if (!original.includes(m.from)) {
    console.log(`SIN PLANTAR  ${m.label}  (el texto ancla no esta)`)
    alive++
    continue
  }
  writeFileSync(FILE, original.replace(m.from, m.to))
  const r = run()
  writeFileSync(FILE, original)
  const ok = r.status !== 0 && m.expect.test(r.out)
  console.log(`${ok ? 'ok  ' : 'FALLA'}  ${m.label}`)
  console.log(`        salio ${r.status}${ok ? '' : `: ${r.out.trim().split('\n').slice(-2).join(' ')}`}`)
  if (!ok) alive++
}

writeFileSync(FILE, original)
const after = run()
console.log(`\nrestaurado: ${after.status === 0 ? 'VERDE' : 'ROJO'}`)
if (alive > 0 || after.status !== 0) {
  console.error(`\n${alive} mutantes vivos`)
  process.exit(1)
}
console.log(`\nlos ${MUTANTS.length} mutantes muertos`)
