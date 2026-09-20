/**
 * The demand set, printed as the input to sol's entry-point design.
 *
 * Groups every symbol a production consumer imports from core by subpath, with
 * the consuming packages and the site count, so an entry point can be argued
 * from who needs it rather than from where the file happens to sit.
 *
 * Run: node design/sol-build/_evidence/abi-report.mjs [--all]
 */
import { readFileSync } from 'node:fs'
import { declareCorpus, COMMITTED } from './corpus.mjs'

declareCorpus({
  script: 'abi-report.mjs',
  kind: COMMITTED,
  artefacts: ['design/sol-build/_evidence/abi-demand.json'],
})

const rows = JSON.parse(readFileSync('design/sol-build/_evidence/abi-demand.json', 'utf8'))
const includeTests = process.argv.includes('--all')
const set = includeTests ? rows : rows.filter((r) => !r.isTest)

const bySub = new Map()
for (const r of set) {
  if (!bySub.has(r.subpath)) bySub.set(r.subpath, new Map())
  const m = bySub.get(r.subpath)
  const key = r.symbol
  if (!m.has(key)) m.set(key, { sites: 0, pkgs: new Set(), value: 0 })
  const e = m.get(key)
  e.sites++
  if (!r.typeOnly) e.value++
  e.pkgs.add(r.pkg)
}

const order = [...bySub.entries()].sort((a, b) => b[1].size - a[1].size)
for (const [sub, m] of order) {
  console.log(`\n## ${sub}  (${m.size} símbolos)`)
  const syms = [...m.entries()].sort((a, b) => b[1].sites - a[1].sites || a[0].localeCompare(b[0]))
  for (const [name, e] of syms) {
    const kind = e.value > 0 ? 'valor' : 'tipo '
    console.log(
      `  ${kind} ${(name + ' '.repeat(34)).slice(0, 34)} ${String(e.sites).padStart(3)} sitios  ${[...e.pkgs].sort().join(' ')}`
    )
  }
}
