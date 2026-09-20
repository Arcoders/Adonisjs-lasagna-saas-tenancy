/**
 * Every production entry into a tenant scope, split by whether it passes
 * through the lifecycle floor.
 *
 * `tenantLifecycleDisposition` is the exhaustive, compile-time-pinned
 * classifier. Its own docblock calls it "the single, compile-time-exhaustive
 * classifier for the REQUEST-PATH lifecycle floor" and names its three sites.
 * This counts everything that opens a tenant scope and does not.
 *
 * A docblock mentioning `tenancy.run(` is not a call. Only lines where the
 * text appears outside a comment count.
 *
 * Run: node design/sol-build/_evidence/background-floor.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { declareCorpus, assertWalked, CORPUS } from './corpus.mjs'

declareCorpus({
  script: 'background-floor.mjs',
  kind: CORPUS,
  reads: ['packages', 'examples/api', 'apps/rental'],
})

const posix = (p) => p.split(sep).join('/')

function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (['node_modules', 'build', '.git', 'coverage'].includes(e)) continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.ts$/.test(e)) out.push(posix(p))
  }
  return out
}

const files = [...walk('packages'), ...walk('examples/api'), ...walk('apps/rental')].filter(
  (f) => !/\/tests?\//.test(f)
)
assertWalked(files.length, 'production source files', 'background-floor.mjs')

const CALL = /(?:^|[^.\w])tenancy\.run\s*\(/
const RUN_FOR_REQUEST = /(?:^|[^.\w])tenancy\.runForRequest\s*\(/
const FLOOR = /tenantLifecycleDisposition\s*\(/

const calls = []
const floors = []
for (const f of files) {
  const lines = readFileSync(f, 'utf8').split('\n')
  let inBlockComment = false
  lines.forEach((line, i) => {
    const trimmed = line.trim()
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false
      return
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true
      return
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return
    const code = line.replace(/\/\/.*$/, '')
    if (CALL.test(code) || RUN_FOR_REQUEST.test(code)) {
      calls.push({ file: f, line: i + 1, request: RUN_FOR_REQUEST.test(code) })
    }
    if (FLOOR.test(code)) floors.push({ file: f, line: i + 1 })
  })
}

const kindOf = (f) => {
  if (/\/(jobs|listeners)\//.test(f)) return 'job or listener'
  if (/\/commands\//.test(f)) return 'ace command'
  if (/\/middleware\//.test(f)) return 'http middleware'
  if (/\/controllers\//.test(f)) return 'http controller'
  if (/\/extensions\//.test(f)) return 'http macro'
  return 'service or other'
}

const byKind = new Map()
for (const c of calls) {
  const k = kindOf(c.file)
  if (!byKind.has(k)) byKind.set(k, [])
  byKind.get(k).push(c)
}

// The corpus floor above answers "did I read any files"; this one answers "did I measure
// anything", and only the second is what a reader takes from the numbers below. Both are here
// because a corpus of TypeScript files with no scope entry in it prints the same zeroes as a
// corpus that was never walked, which is finding 1 of the closing round of 2026-09-20.
assertWalked(calls.length, `scope entries in ${files.length} production source files`, 'background-floor.mjs')

console.log(`llamadas reales a tenancy.run / runForRequest: ${calls.length}`)
console.log(`lectores del clasificador de ciclo de vida: ${floors.length}\n`)
console.log('tipo de entrada          llamadas')
for (const [k, list] of [...byKind].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`${(k + ' '.repeat(24)).slice(0, 24)} ${String(list.length).padStart(8)}`)
}

console.log('\nlos tres lectores del clasificador:')
for (const f of floors) console.log(`  ${f.file}:${f.line}`)

console.log('\nentradas de fondo (job, listener o comando) que abren scope:')
for (const c of calls.filter((x) => /job or listener|ace command/.test(kindOf(x.file)))) {
  console.log(`  ${c.file}:${c.line}`)
}
