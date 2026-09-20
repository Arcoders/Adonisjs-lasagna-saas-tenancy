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
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { declareCorpus, HISTORICAL } from './corpus.mjs'

const corpus = declareCorpus({
  script: 'abi-supply.mjs',
  kind: HISTORICAL,
  output: '_evidence/abi-supply.json',
  reads: ['packages/core'],
})

const CORE = 'packages/core'
const pkg = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8'))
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

// `--print` re-derives the census without touching the committed one, which is what makes
// the number falsifiable rather than merely protected.
if (corpus.write !== false) writeFileSync('design/sol-build/_evidence/abi-supply.json', JSON.stringify(supply, null, 1))

const demand = JSON.parse(readFileSync('design/sol-build/_evidence/abi-demand.json', 'utf8'))
const demandBySub = new Map()
for (const r of demand) {
  const k = r.subpath === '.' ? '.' : r.subpath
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
