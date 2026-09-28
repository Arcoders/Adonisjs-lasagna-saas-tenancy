/**
 * Symbol-level census of what every consumer imports from core.
 * Reads source, not the golden: the golden covers 4 of core's 20 entry points,
 * so the golden cannot answer this question.
 *
 * Only real import STATEMENTS count. An `import ... from '...'` inside a
 * backtick fixture (four crypto architectural specs build synthetic source that
 * way) is not an import, and counting it inflates the demand set with a subpath
 * that is never resolved.
 *
 * Run: node design/sol-build/_evidence/abi-demand.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { declareCorpus, assertWalked, HISTORICAL } from './corpus.mjs'
// The readers, outside this file because a module that calls declareCorpus at the top cannot be
// imported, so a matcher living here is a matcher no test can reach. See demand-readers.mjs; rule 11 of
// check-evidence-corpus.mjs runs its self-test.
import { demandIn } from '../demand-readers.mjs'

const corpus = declareCorpus({
  script: 'abi-demand.mjs',
  kind: HISTORICAL,
  output: '_evidence/abi-demand.json',
  space: 1,
  reads: ['packages', 'examples/api', 'apps/rental', 'benchmarks'],
  // The smallest corpus this scan can actually walk, so rule 9 of `check-evidence-corpus.mjs` can
  // spawn the `--print` path and watch it reach the choke. Rule 7 uses the EMPTY corpus and asks a
  // different question, whether the floor below is real; over an empty corpus this scan never gets
  // as far as publishing anything, so one fixture cannot answer both.
  fixture: 'abi-demand.fixture.json',
})

const rows = []

const posix = (p) => p.split(sep).join('/')

function walk(dir, pkg) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const e of entries) {
    if (['node_modules', 'build', '.git', 'coverage', 'tmp'].includes(e)) continue
    const p = join(dir, e)
    const s = statSync(p)
    if (s.isDirectory()) walk(p, pkg)
    else if (/\.ts$/.test(e)) scan(p, pkg)
  }
}

function scan(file, pkg) {
  const isTest = /\/tests?\//.test(posix(file))
  for (const row of demandIn(readFileSync(file, 'utf8'))) {
    rows.push({ pkg, file: posix(file), ...row, isTest })
  }
}

for (const pkg of readdirSync('packages')) {
  if (pkg === 'core' || pkg === 'README.md') continue
  walk(join('packages', pkg), pkg)
}
walk('examples/api', 'examples/api')
walk('apps/rental', 'apps/rental')
walk('benchmarks', 'benchmarks')

// The subject floor, and it is ONE on purpose. A second floor on the files the walk visited would
// fire FIRST over the empty corpus rule 7 builds, and rule 7 is the only thing that ever plants a
// constant into this line. A floor that is masked by another floor is a floor nobody has watched,
// which is the defect this repair is about, one level in.
assertWalked(rows.length, 'import sites of @adonisjs-lasagna/saas-tenancy across the declared roots', 'abi-demand.mjs')

// The census is handed to the fence, which never writes it. See `corpus.mjs`'s `publish`: until
// 2026-09-20 this line was `if (corpus.write !== false) writeFileSync(...)`, a guard on a flag that
// could not be true on any reachable run, in two of the three scripts that carried the contract.
corpus.publish(rows)

/**
 * Where a row's demand is addressed: an exports-map subpath, or an emitted file a deep relative import
 * reaches by path. They are printed apart because they are different questions, and a deep import exists
 * precisely BECAUSE the exports map blocks the subpath, so printing one under the other would report an
 * entry that does not exist.
 */
const addressOf = (r) => (r.subpath !== undefined ? r.subpath : `(deep) ${r.path}`)

/**
 * The table a person reads, and the two columns are not one.
 *
 * A MODULE ROW IS NOT A SYMBOL. Until 2026-09-28 this function keyed every row by `r.symbol`, and once
 * the readers began recording demand on a module with no name to bind, those rows all collapsed into one
 * entry keyed `undefined` and the table reported `/commands` as having one symbol. That is an absence
 * folded into the same representation as a real answer, in the printed half of the very census being
 * repaired for it. They are counted in their own column.
 */
function report(label, set) {
  const byAddr = new Map()
  for (const r of set) {
    const addr = addressOf(r)
    if (!byAddr.has(addr)) byAddr.set(addr, { syms: new Map(), modules: 0, pkgs: new Set() })
    const e = byAddr.get(addr)
    e.pkgs.add(r.pkg)
    if (r.demand === 'module') {
      e.modules++
      continue
    }
    if (!e.syms.has(r.symbol)) e.syms.set(r.symbol, { n: 0, value: 0 })
    const s = e.syms.get(r.symbol)
    s.n++
    if (!r.typeOnly) s.value++
  }
  console.log(`\n### ${label}`)
  console.log('direccion              símbolos  imports  de-valor  módulo  paquetes')
  for (const [addr, e] of [...byAddr].sort((a, b) => b[1].syms.size - a[1].syms.size)) {
    const n = [...e.syms.values()].reduce((a, s) => a + s.n, 0)
    const v = [...e.syms.values()].filter((s) => s.value > 0).length
    console.log(
      `${(addr + ' '.repeat(22)).slice(0, 22)} ${String(e.syms.size).padStart(7)} ${String(n).padStart(8)} ` +
        `${String(v).padStart(9)} ${String(e.modules).padStart(7)}  ${e.pkgs.size}`
    )
  }
  const symbolRows = set.filter((r) => r.demand === 'symbol')
  const moduleRows = set.filter((r) => r.demand === 'module')
  console.log(
    `TOTAL ${label}: ${new Set(symbolRows.map((r) => addressOf(r) + '#' + r.symbol)).size} símbolos en ` +
      `${symbolRows.length} sitios, más ${moduleRows.length} sitios que demandan un módulo sin nombrar símbolo`
  )
}

report('PRODUCCIÓN (src)', rows.filter((r) => !r.isTest))
report('TODO (src + tests)', rows)
