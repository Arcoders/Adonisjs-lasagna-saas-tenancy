/**
 * What core PUBLISHES, per entry point, resolved through the barrels.
 *
 * Pairs with abi-demand.mjs. Supply minus demand is the dead public surface:
 * symbols sol does not have to carry. Demand minus supply is the forgotten
 * export class, where a consumer names a type no subpath exports.
 *
 * Barrels are followed one level of re-export at a time until fixpoint, so
 * `export * from` chains resolve. A symbol is attributed to every entry point
 * that reaches it, because that is what a consumer can actually write.
 *
 * Run: node design/sol-build/_evidence/abi-supply.mjs
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { declareCorpus, assertWalked, HISTORICAL } from './corpus.mjs'

const corpus = declareCorpus({
  script: 'abi-supply.mjs',
  kind: HISTORICAL,
  output: '_evidence/abi-supply.json',
  space: 1,
  reads: ['packages/core'],
  // Declared for the first time on 2026-09-20. This file has read it since it was written, by a
  // bare relative path on the line below the census, which is AFTER the fence has moved the process
  // into the corpus. See `corpus.mjs`'s REPO_ROOT.
  artefacts: ['design/sol-build/_evidence/abi-demand.json'],
  // The smallest corpus with a published surface to resolve, so rule 9 can spawn `--print` and
  // watch it reach the choke rather than stopping at the floor below.
  fixture: 'abi-supply.fixture.json',
})

const CORE = 'packages/core'
const manifest = join(CORE, 'package.json')
// ONE floor, and the first draft of this file had two. Over a corpus whose `packages/core` exists
// and holds nothing, an absent manifest used to die on a raw ENOENT with exit 1, which this bundle
// reads as a finding rather than as an empty subject; a floor on the manifest fixed that and then
// stood in front of the floor on the entry-point count, so the second one could be replaced by a
// constant with every gate green. That is the masked-floor defect this same commit documents
// avoiding in `abi-demand.mjs`, committed one file away, and the closing round of 2026-09-20 found
// it. Both emptiness conditions now arrive at the same assertion, which is the one rule 7 drives.
const pkg = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {}
assertWalked(Object.keys(pkg.exports ?? {}).length, 'entry points in packages/core/package.json', 'abi-supply.mjs')
const posix = (p) => p.split(sep).join('/')

/** Map an exports-map target (./build/src/x.js) back to its source file. */
function toSource(target) {
  const rel = target.replace(/^\.\//, '').replace(/^build\//, '').replace(/\.js$/, '.ts')
  const p = join(CORE, rel)
  return existsSync(p) ? p : null
}

function resolveRelative(fromFile, spec) {
  const p = resolve(dirname(fromFile), spec.replace(/\.js$/, '.ts'))
  if (existsSync(p)) return p
  const idx = resolve(dirname(fromFile), spec.replace(/\.js$/, ''), 'index.ts')
  return existsSync(idx) ? idx : null
}

/**
 * Collect every name a file exports, following relative re-exports.
 * Returns a Map of name to declaring file.
 */
function collect(file, seen = new Set()) {
  const out = new Map()
  if (!file || seen.has(file)) return out
  seen.add(file)
  const src = readFileSync(file, 'utf8')

  // export { a, b as c } from './x.js'   |   export { a, b }
  const named = /export\s+(type\s+)?\{([^}]*)\}(?:\s*from\s*'([^']+)')?/g
  let m
  while ((m = named.exec(src))) {
    for (let part of m[2].split(',')) {
      part = part.trim()
      if (!part) continue
      part = part.replace(/^type\s+/, '')
      const bits = part.split(/\s+as\s+/)
      const name = (bits[1] ?? bits[0]).trim()
      if (name && name !== 'default') out.set(name, posix(file))
    }
  }

  // export * from './x.js'
  const star = /export\s+\*\s+from\s+'([^']+)'/g
  while ((m = star.exec(src))) {
    if (!m[1].startsWith('.')) continue
    const next = resolveRelative(file, m[1])
    for (const [k, v] of collect(next, seen)) if (!out.has(k)) out.set(k, v)
  }

  // export const/function/class/interface/type/enum X
  const decl =
    /^export\s+(?:declare\s+)?(?:abstract\s+)?(const|let|var|function|async function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm
  while ((m = decl.exec(src))) out.set(m[2], posix(file))

  // export default class X / export default function X
  if (/^export\s+default\s/m.test(src)) out.set('default', posix(file))

  return out
}

const supply = {}
for (const [key, target] of Object.entries(pkg.exports)) {
  const t = typeof target === 'string' ? target : (target.import ?? target.default ?? target.types)
  const file = toSource(typeof t === 'string' ? t : String(t))
  if (!file) {
    supply[key] = { file: null, symbols: [] }
    continue
  }
  const names = collect(file)
  supply[key] = { file: posix(file), symbols: [...names.keys()].sort() }
}

// The census is handed to the fence, which never writes it. See `corpus.mjs`'s `publish`.
corpus.publish(supply)

// Through a DECLARED name, resolved against the repository root rather than against the corpus the
// fence has already moved this process into. By a bare relative path, this line read the corpus's
// own copy of the census, which the one corpus anybody points this at happens to carry.
const demand = JSON.parse(readFileSync(corpus.artefact('design/sol-build/_evidence/abi-demand.json'), 'utf8'))
const demandBySub = new Map()
for (const r of demand) {
  // TWO KINDS OF ROW SINCE 2026-09-28, and this scan is about NAMES. A module row records a consumer
  // that demands a subpath with no symbol to bind, which three hosts' `adonisrc.ts` do for `/commands`
  // and `/providers/multitenancy_provider`, and it carries no `symbol` key at all rather than a null.
  // This loop read `r.symbol.replace` and threw on the first such row: the census gained a shape and its
  // third consumer was not told. What a module row CANNOT do is make a published symbol look used, which
  // is the question below, so skipping it here is the whole of the correction.
  if (r.demand === 'module') continue
  // A deep relative import reaches an emitted file and has no subpath, because the exports map is what
  // blocks it. It demands a real name, so the name counts; it just belongs to no entry point.
  const k = r.subpath ?? '(deep)'
  if (!demandBySub.has(k)) demandBySub.set(k, new Set())
  demandBySub.get(k).add(r.symbol.replace(/^default:.*/, 'default'))
}

console.log('entry point               publica  se-usa  MUERTO  fichero')
let totalSupply = 0
let totalDead = 0
const deadRows = []
for (const [key, v] of Object.entries(supply)) {
  const sub = key === '.' ? '.' : key.slice(1)
  const used = demandBySub.get(sub) ?? new Set()
  const dead = v.symbols.filter((s) => !used.has(s))
  totalSupply += v.symbols.length
  totalDead += dead.length
  deadRows.push([key, dead])
  console.log(
    `${(key + ' '.repeat(25)).slice(0, 25)} ${String(v.symbols.length).padStart(7)} ${String(v.symbols.length - dead.length).padStart(7)} ${String(dead.length).padStart(7)}  ${v.file ?? '(no resuelto)'}`
  )
}
console.log(`\nTOTAL publicado: ${totalSupply}   nunca importado: ${totalDead}`)

// demand a supply cannot answer: the forgotten-export class
const supplyBySub = new Map(
  Object.entries(supply).map(([k, v]) => [k === '.' ? '.' : k.slice(1), new Set(v.symbols)])
)
const orphans = []
for (const [sub, names] of demandBySub) {
  const have = supplyBySub.get(sub)
  if (!have) {
    orphans.push([sub, [...names], 'SUBPATH NO EXPORTADO'])
    continue
  }
  const missing = [...names].filter((n) => !have.has(n))
  if (missing.length) orphans.push([sub, missing, 'símbolo no encontrado en el barrel'])
}
console.log('\n### Demanda que la oferta no contesta')
for (const [sub, names, why] of orphans) {
  console.log(`${sub}: ${names.length}, ${why}`)
  console.log(`   ${names.slice(0, 12).join(', ')}${names.length > 12 ? ' …' : ''}`)
}
