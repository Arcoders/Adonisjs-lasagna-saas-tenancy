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

const CORE = '@adonisjs-lasagna/saas-tenancy'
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
  const src = readFileSync(file, 'utf8')
  // The clause may span newlines (multi-line named imports are the norm here)
  // but may NOT contain a quote or backtick. That single restriction is what
  // keeps the match inside its own statement: to reach a later specifier the
  // lazy quantifier would have to cross the quotes of the one in between.
  //
  // It is also what excludes the fixture case. Four crypto architectural specs
  // build synthetic source as backticked lines, one of which imports
  // `@adonisjs-lasagna/saas-tenancy/crypto`, a subpath core does not export.
  // A spanning matcher counted 27 symbols from a path that resolves nowhere.
  const re = /^[ \t]*import\s+(type\s+)?([^'"`]*?)\s*from\s*'(@adonisjs-lasagna\/saas-tenancy[^']*)'/gm
  let m
  while ((m = re.exec(src))) {
    const clause = m[2].trim()
    const typeOnly = Boolean(m[1])
    const subpath = m[3].slice(CORE.length) || '.'
    const syms = []
    const braced = clause.match(/\{([\s\S]*)\}/)
    if (braced) {
      for (let part of braced[1].split(',')) {
        part = part.trim()
        if (!part) continue
        const isType = /^type\s+/.test(part)
        part = part.replace(/^type\s+/, '')
        const name = part.split(/\s+as\s+/)[0].trim()
        if (name) syms.push({ name, type: typeOnly || isType })
      }
    }
    const def = clause.match(/^([A-Za-z_$][\w$]*)\s*(,|$)/)
    if (def && !clause.startsWith('{')) syms.push({ name: `default:${def[1]}`, type: typeOnly })
    const isTest = /\/tests?\//.test(posix(file))
    for (const s of syms) {
      rows.push({ pkg, file: posix(file), subpath, symbol: s.name, typeOnly: s.type, isTest })
    }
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

function report(label, set) {
  const bySub = new Map()
  for (const r of set) {
    if (!bySub.has(r.subpath)) bySub.set(r.subpath, new Map())
    const m = bySub.get(r.subpath)
    if (!m.has(r.symbol)) m.set(r.symbol, { n: 0, pkgs: new Set(), value: 0 })
    const e = m.get(r.symbol)
    e.n++
    if (!r.typeOnly) e.value++
    e.pkgs.add(r.pkg)
  }
  console.log(`\n### ${label}`)
  console.log('subpath                símbolos  imports  de-valor  paquetes')
  for (const [sub, m] of [...bySub].sort((a, b) => b[1].size - a[1].size)) {
    const n = [...m.values()].reduce((a, e) => a + e.n, 0)
    const v = [...m.values()].filter((e) => e.value > 0).length
    const pkgs = new Set([...m.values()].flatMap((e) => [...e.pkgs]))
    console.log(
      `${(sub + ' '.repeat(22)).slice(0, 22)} ${String(m.size).padStart(7)} ${String(n).padStart(8)} ${String(v).padStart(9)}  ${pkgs.size}`
    )
  }
  console.log(
    `TOTAL ${label}: ${new Set(set.map((r) => r.subpath + '#' + r.symbol)).size} símbolos / ${set.length} sitios`
  )
}

report('PRODUCCIÓN (src)', rows.filter((r) => !r.isTest))
report('TODO (src + tests)', rows)
