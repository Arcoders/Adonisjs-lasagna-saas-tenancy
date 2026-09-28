// Prototype of the repaired demand reader, run against the frozen tree, so the new census can be
// measured BEFORE anything committed is touched. Read-only.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'

const ROOT = process.argv[2]
const CORE = '@adonisjs-lasagna/saas-tenancy'
const posix = (p) => p.split(sep).join('/')

// A comment stripper, for the reason carry-readers.mjs argues: the bound that lets a specifier cross a
// newline is the statement's own punctuation, and an apostrophe inside a comment is a quote character
// to a regular expression.
export function stripComments(src) {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++
      i += 2
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c
      out += c
      i++
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { out += src[i]; i++ }
        if (i < n) { out += src[i]; i++ }
      }
      out += q
      i++
      continue
    }
    out += c
    i++
  }
  return out
}

function symbolsFromClause(clause, typeOnly) {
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
  return syms
}

const rows = []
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

const pkgOf = (rel) => {
  if (rel.startsWith('packages/')) return rel.split('/')[1]
  if (rel.startsWith('examples/api')) return 'examples/api'
  if (rel.startsWith('apps/rental')) return 'apps/rental'
  return 'benchmarks'
}

for (const f of files) {
  const raw = readFileSync(f, 'utf8')
  const src = stripComments(raw)
  const rel = posix(f).slice(posix(ROOT).length + 1)
  const pkg = pkgOf(rel)
  const isTest = /\/tests?\//.test(rel)
  const add = (o) => rows.push({ pkg, file: rel, isTest, ...o })

  // 1. static import, and a namespace import is a MODULE demand rather than a dropped row.
  for (const m of src.matchAll(/^[ \t]*import\s+(type\s+)?([^'"`;]*?)\s*from\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/gm)) {
    const clause = m[2].trim()
    const typeOnly = Boolean(m[1])
    const subpath = m[3].slice(CORE.length) || '.'
    if (/^\*\s+as\s+/.test(clause)) { add({ demand: 'module', subpath, via: 'namespace', typeOnly }); continue }
    for (const s of symbolsFromClause(clause, typeOnly)) {
      add({ demand: 'symbol', symbol: s.name, subpath, via: 'static', typeOnly: s.type })
    }
  }
  // 2. side-effect import: the module itself is the demand.
  for (const m of src.matchAll(/^[ \t]*import\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/gm)) {
    add({ demand: 'module', subpath: m[1].slice(CORE.length) || '.', via: 'sideEffect', typeOnly: false })
  }
  // 3. re-export.
  for (const m of src.matchAll(/^[ \t]*export\s+(type\s+)?(\*|\{[\s\S]*?\})\s*(?:as\s+([A-Za-z_$][\w$]*)\s*)?from\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/gm)) {
    const typeOnly = Boolean(m[1])
    const subpath = m[4].slice(CORE.length) || '.'
    if (m[2] === '*') { add({ demand: 'module', subpath, via: 'reexport', typeOnly }); continue }
    for (const s of symbolsFromClause(m[2], typeOnly)) {
      add({ demand: 'symbol', symbol: s.name, subpath, via: 'reexport', typeOnly: s.type })
    }
  }
  // 4. dynamic import. Symbols come from a destructuring on the left, or from member accesses on the
  //    binding the module is given; where neither names one, the demand is on the module.
  for (const m of src.matchAll(/import\s*\(\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]\s*\)/g)) {
    const subpath = m[1].slice(CORE.length) || '.'
    const before = src.slice(Math.max(0, m.index - 200), m.index)
    const after = src.slice(m.index + m[0].length, m.index + m[0].length + 400)
    const names = new Set()
    const destructured = before.match(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:await\s+)?$/)
    if (destructured) for (const s of symbolsFromClause(`{${destructured[1]}}`, false)) names.add(s.name)
    // `.then((m) => ... m.X ...)` and `(await import(...)) as { X?: ... }`
    const thenArrow = after.match(/^\s*\)?\s*\.then\s*\(\s*\(?\s*([A-Za-z_$][\w$]*)\s*\)?\s*=>([\s\S]{0,200})/)
    if (thenArrow) {
      const [, bind, body] = thenArrow
      for (const a of body.matchAll(new RegExp(`\\b${bind}\\.([A-Za-z_$][\\w$]*)`, 'g'))) names.add(a[1])
    }
    // `(await import(...)) as { X?: ... }`. PARENTHESISED GROUPS ARE STRIPPED FIRST, because a
    // property whose type is a function carries its own parameter names and `name:` matches those
    // too: `{ createResolverStateBaseline?: (app: unknown) => ... }` recorded `app` as demand on core,
    // which is AdonisJS's container and not a symbol this package publishes at all.
    const cast = after.match(/^\s*\)?\s*as\s*\{([\s\S]*?)\}\s*(?:;|\n)/)
    if (cast) {
      const flat = cast[1].replace(/\([^()]*\)/g, '')
      for (const a of flat.matchAll(/([A-Za-z_$][\w$]*)\s*\??\s*:/g)) names.add(a[1])
    }
    // `const ns = await import(...)` then `ns.X`. BOUNDED to the next 400 characters rather than the
    // rest of the file: unbounded, this collected `app` from packages/sso, which is AdonisJS's own
    // container import and not demand on core at all. A reader that over-collects is as wrong as one
    // that under-collects, and this census is being repaired for under-collecting.
    const nsBind = before.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\(?\s*(?:await\s+)?$/)
    if (nsBind) {
      for (const a of after.matchAll(new RegExp(`\\b${nsBind[1]}\\.([A-Za-z_$][\\w$]*)`, 'g'))) names.add(a[1])
    }
    if (names.size === 0) add({ demand: 'module', subpath, via: 'dynamic', typeOnly: false })
    else for (const nm of names) add({ demand: 'symbol', symbol: nm, subpath, via: 'dynamic', typeOnly: false })
  }
  // 5. a deep relative import into the BUILT package, which the exports map blocks and which reaches
  //    an emitted file by path.
  //    THEY ARE `export ... from` AND NOT `import`, which the first version of this reader missed, and
  //    the clause is looked for BEFORE the `from` keyword because that is where the slice ends. Most
  //    of them re-export a DEFAULT binding under a name, so what they demand of the frozen file is its
  //    default export, which is MFT-07's subject exactly.
  const deep = /(?:^|\n)[ \t]*(import|export)\s+(type\s+)?([^'"`;]*?)\s*from\s*['"]((?:\.\.\/)+packages\/core\/build\/([^'"]+))['"]/g
  for (const m of src.matchAll(deep)) {
    const emitted = m[5].replace(/\.js$/, '.ts')
    const clause = m[3].trim()
    const typeOnly = Boolean(m[2])
    const via = m[1] === 'export' ? 'deepReexport' : 'deep'
    if (clause === '*') { add({ demand: 'module', path: emitted, via, typeOnly }); continue }
    const syms = []
    const braced = clause.match(/\{([\s\S]*)\}/)
    // A BARE DEFAULT IMPORT DEMANDS THE DEFAULT, and reading it as nothing is how
    // `import IsolationDriverRegistry from '.../registry.js'` in benchmarks/src/harness/provision.ts
    // read as a module with no symbol. It is the same `default:` the static path already records.
    if (!braced) {
      const def = clause.match(/^([A-Za-z_$][\w$]*)\s*(,|$)/)
      if (def) syms.push({ name: `default:${def[1]}`, type: typeOnly })
    }
    if (braced) {
      for (let part of braced[1].split(',')) {
        part = part.trim()
        if (!part) continue
        const isType = /^type\s+/.test(part)
        part = part.replace(/^type\s+/, '')
        const local = part.split(/\s+as\s+/)[0].trim()
        const alias = (part.split(/\s+as\s+/)[1] ?? '').trim()
        // `export { default as Foo } from` demands the module's DEFAULT export.
        if (local === 'default') syms.push({ name: `default:${alias || 'default'}`, type: typeOnly || isType })
        else if (local) syms.push({ name: local, type: typeOnly || isType })
      }
    }
    if (syms.length === 0) add({ demand: 'module', path: emitted, via, typeOnly })
    else for (const s of syms) add({ demand: 'symbol', symbol: s.name, path: emitted, via, typeOnly: s.type })
  }
}

// ---- the measurement
const old = JSON.parse(readFileSync('design/sol-build/_evidence/abi-demand.json', 'utf8'))
const oldSyms = new Set(old.filter((r) => !r.isTest).map((r) => r.symbol))
const newSyms = new Set(rows.filter((r) => !r.isTest && r.demand === 'symbol').map((r) => r.symbol))

console.log(`ficheros: ${files.length}`)
console.log(`filas viejas: ${old.length}   filas nuevas: ${rows.length}`)
console.log(`  por via:`)
const byVia = new Map()
for (const r of rows) {
  const k = `${r.via}/${r.demand}`
  byVia.set(k, (byVia.get(k) ?? 0) + 1)
}
for (const [k, n] of [...byVia].sort((a, b) => b[1] - a[1])) console.log(`    ${k.padEnd(20)} ${n}`)

console.log(`\nsimbolos de produccion: viejos ${oldSyms.size}  nuevos ${newSyms.size}`)
const gained = [...newSyms].filter((s) => !oldSyms.has(s)).sort()
const lost = [...oldSyms].filter((s) => !newSyms.has(s)).sort()
console.log(`\nSIMBOLOS NUEVOS (${gained.length}):`)
for (const s of gained) {
  const where = rows.filter((r) => r.symbol === s && !r.isTest)
  console.log(`  ${s}  <- ${[...new Set(where.map((r) => r.via + ' ' + (r.subpath ?? r.path)))].join(', ')}`)
}
console.log(`\nSIMBOLOS PERDIDOS (${lost.length}): ${lost.join(', ') || 'ninguno'}`)

const modRows = rows.filter((r) => r.demand === 'module')
console.log(`\nFILAS DE MODULO (${modRows.length}):`)
const byMod = new Map()
for (const r of modRows) {
  const k = `${r.via} ${r.subpath ?? r.path}`
  if (!byMod.has(k)) byMod.set(k, new Set())
  byMod.get(k).add(r.file)
}
for (const [k, fs] of [...byMod].sort()) console.log(`  ${k.padEnd(46)} ${fs.size} fichero(s)`)

// Deep-class symbols: are they already demanded elsewhere?
const deepSyms = new Set(rows.filter((r) => r.via === 'deep' && r.demand === 'symbol').map((r) => r.symbol))
const deepOnly = [...deepSyms].filter((s) => !rows.some((r) => r.symbol === s && r.via !== 'deep'))
console.log(`\nsimbolos de la clase DEEP: ${deepSyms.size}, de los que SOLO llegan por ahi: ${deepOnly.length}`)
console.log(`  ${deepOnly.sort().join(', ') || 'ninguno'}`)
