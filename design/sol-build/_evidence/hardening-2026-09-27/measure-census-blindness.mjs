// Measures, over the frozen tree's declared roots, every shape of demand on core that
// `abi-demand.mjs`'s matcher cannot see. Read-only.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'

const ROOT = process.argv[2]
const CORE = '@adonisjs-lasagna/saas-tenancy'
const posix = (p) => p.split(sep).join('/')
const files = []
function walk(dir) {
  let entries
  try { entries = readdirSync(dir) } catch { return }
  for (const e of entries) {
    if (['node_modules', 'build', '.git', 'coverage', 'tmp'].includes(e)) continue
    const p = join(dir, e)
    let s; try { s = statSync(p) } catch { continue }
    if (s.isDirectory()) walk(p)
    else if (/\.ts$/.test(e)) files.push(p)
  }
}
for (const pkg of readdirSync(join(ROOT, 'packages'))) {
  if (pkg === 'core' || pkg === 'README.md') continue
  walk(join(ROOT, 'packages', pkg))
}
for (const r of ['examples/api', 'apps/rental', 'benchmarks']) walk(join(ROOT, r))

// The committed matcher, verbatim.
const CURRENT = /^[ \t]*import\s+(type\s+)?([^'"`]*?)\s*from\s*'(@adonisjs-lasagna\/saas-tenancy[^']*)'/gm

const buckets = {
  dynamic: [], namespace: [], sideEffect: [], reexport: [], deepRelative: [], requireCall: [], codeString: [],
}
let currentSites = 0
for (const f of files) {
  const src = readFileSync(f, 'utf8')
  const rel = posix(f).slice(posix(ROOT).length + 1)
  CURRENT.lastIndex = 0
  let m
  while ((m = CURRENT.exec(src))) currentSites++

  // 1. dynamic import of core
  for (const d of src.matchAll(/import\s*\(\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]\s*\)/g)) {
    buckets.dynamic.push({ rel, subpath: d[1].slice(CORE.length) || '.' })
  }
  // 2. namespace import of core (what the current clause parser drops on the floor)
  for (const d of src.matchAll(/^[ \t]*import\s+(?:type\s+)?\*\s+as\s+([A-Za-z_$][\w$]*)\s*from\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/gm)) {
    buckets.namespace.push({ rel, as: d[1], subpath: d[2].slice(CORE.length) || '.' })
  }
  // 3. side-effect-only import
  for (const d of src.matchAll(/^[ \t]*import\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/gm)) {
    buckets.sideEffect.push({ rel, subpath: d[1].slice(CORE.length) || '.' })
  }
  // 4. re-export from core
  for (const d of src.matchAll(/^[ \t]*export\s+(?:type\s+)?(?:\*|\{[\s\S]*?\})\s*(?:as\s+[A-Za-z_$][\w$]*\s*)?from\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/gm)) {
    buckets.reexport.push({ rel, subpath: d[1].slice(CORE.length) || '.' })
  }
  // 5. deep relative import reaching into the core package tree
  for (const d of src.matchAll(/from\s*['"](\.\.[^'"]*(?:packages\/core|saas-tenancy)\/[^'"]*)['"]/g)) {
    buckets.deepRelative.push({ rel, spec: d[1] })
  }
  for (const d of src.matchAll(/import\s*\(\s*['"](\.\.[^'"]*(?:packages\/core|saas-tenancy)\/[^'"]*)['"]\s*\)/g)) {
    buckets.deepRelative.push({ rel, spec: d[1], dyn: true })
  }
  // 6. require of core
  for (const d of src.matchAll(/require\s*\(\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]\s*\)/g)) {
    buckets.requireCall.push({ rel, subpath: d[1].slice(CORE.length) || '.' })
  }
  // 7. an E_ code string compared or asserted
  for (const d of src.matchAll(/['"](E_[A-Z0-9_]{4,})['"]/g)) {
    buckets.codeString.push({ rel, code: d[1] })
  }
}

console.log(`ficheros .ts caminados: ${files.length}`)
console.log(`sitios que el matcher ACTUAL ve: ${currentSites}`)
for (const [k, v] of Object.entries(buckets)) {
  if (k === 'codeString') continue
  const prod = v.filter((r) => !/\/tests?\//.test(r.rel))
  console.log(`\n### ${k}: ${v.length} sitios (${prod.length} en produccion)`)
  const seen = new Set()
  for (const r of v) {
    const key = `${r.rel}|${r.subpath ?? r.spec}`
    if (seen.has(key)) continue
    seen.add(key)
    console.log(`  ${/\/tests?\//.test(r.rel) ? 'T' : 'P'} ${r.rel}  ->  ${r.subpath ?? r.spec}${r.as ? ` (as ${r.as})` : ''}${r.dyn ? ' [dyn]' : ''}`)
  }
}
const codes = new Map()
for (const r of buckets.codeString) {
  if (!codes.has(r.code)) codes.set(r.code, new Set())
  codes.get(r.code).add(r.rel)
}
console.log(`\n### codeString: ${codes.size} codigos distintos en ${buckets.codeString.length} sitios`)
