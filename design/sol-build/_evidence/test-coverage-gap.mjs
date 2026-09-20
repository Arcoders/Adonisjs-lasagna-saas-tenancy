/**
 * Which source files no spec names, and how the suite is distributed across the
 * five guarantees.
 *
 * Core's suite is mechanically clean: `test-audit.mjs` finds no skipped tests,
 * no tautologies and no assertion-free tests. So sol cannot become more robust
 * by tidying tests. It has to become more robust by covering what is not
 * covered, and by not inheriting the specs that certify a defect.
 *
 * This measures the first half. A source file is "named" when some spec imports
 * it or mentions its module path or its default-exported symbol. That is a
 * weaker test than coverage instrumentation and it runs in two seconds without
 * a build, which is what makes it usable during a design pass. A file it
 * reports as unnamed is definitely uncovered; a file it reports as named may
 * still be barely tested.
 *
 * Run: node design/sol-build/_evidence/test-coverage-gap.mjs [package]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join, sep } from 'node:path'
import { declareCorpus, assertWalked, CORPUS } from './corpus.mjs'

declareCorpus({
  script: 'test-coverage-gap.mjs',
  kind: CORPUS,
  reads: ['packages', 'examples/api/tests', 'apps/rental/tests'],
})

const pkg = process.argv[2] ?? 'core'
const SRC = join('packages', pkg, 'src')
const TESTS = join('packages', pkg, 'tests')
const posix = (p) => p.split(sep).join('/')

function walk(dir, match, out = []) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const e of entries) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, match, out)
    else if (match.test(e)) out.push(posix(p))
  }
  return out
}

const srcFiles = walk(SRC, /\.ts$/).filter((f) => !/\/index\.ts$/.test(f))
const specFiles = walk(TESTS, /\.spec\.ts$/)
assertWalked(srcFiles.length, `source files under ${SRC}`, 'test-coverage-gap.mjs')
assertWalked(specFiles.length, `spec files under ${TESTS}`, 'test-coverage-gap.mjs')

/**
 * The demo applications' suites count too, and leaving them out is how this
 * script would invent a gap that does not exist.
 *
 * CLAUDE.md records that core's command unit specs are deliberately
 * metadata-only, because the command module graph eagerly imports a logger that
 * top-level-awaits `app.booted(...)` and therefore throws outside an Ignitor.
 * CLI execution coverage lives in `examples/api/tests/@integration/e2e/`
 * instead. A scan over `packages/core/tests` alone would report every ace
 * command as uncovered, which is false and would have sent a wave to write
 * tests that already exist somewhere else.
 */
const externalSpecs = [
  ...walk('examples/api/tests', /\.(spec|test)\.ts$/),
  ...walk('apps/rental/tests', /\.(spec|test)\.ts$/),
]
const allSpecText = [...specFiles, ...externalSpecs]
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n')

/** Symbols a source file exports, used as a second way to find it named. */
function exportedNames(src) {
  const names = new Set()
  for (const m of src.matchAll(
    /^export\s+(?:default\s+)?(?:abstract\s+)?(?:const|class|function|async function|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm
  )) {
    names.add(m[1])
  }
  for (const m of src.matchAll(/^export\s+default\s+class\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1])
  return [...names]
}

const rows = []
for (const f of srcFiles) {
  const stem = basename(f, '.ts')
  const modulePath = f.slice(SRC.length + 1).replace(/\.ts$/, '')
  const src = readFileSync(f, 'utf8')
  const names = exportedNames(src)

  const byPath = allSpecText.includes(`/${modulePath}.js`) || allSpecText.includes(`/${stem}.js`)
  const byName = names.some((n) => new RegExp(`\\b${n}\\b`).test(allSpecText))

  // An ace command is driven by its SIGNATURE, never by its class, so a
  // class-keyed scan reports every one of them as uncovered. Fifteen of core's
  // 37 commands are reachable only this way. See command-coverage.mjs.
  const sig = src.match(/commandName\s*=\s*'([^']+)'/)?.[1]
  const bySignature = Boolean(sig) && allSpecText.includes(sig)

  rows.push({
    file: f,
    stem,
    lines: src.split('\n').length,
    exports: names.length,
    named: byPath || byName || bySignature,
    byPath,
    byName,
    bySignature,
  })
}

const unnamed = rows.filter((r) => !r.named).sort((a, b) => b.lines - a.lines)
const total = rows.reduce((a, r) => a + r.lines, 0)
const uncoveredLines = unnamed.reduce((a, r) => a + r.lines, 0)

console.log(`paquete: ${pkg}`)
console.log(`ficheros src (sin barrels): ${rows.length}, ${total} líneas`)
console.log(`ficheros spec del paquete: ${specFiles.length}, más ${externalSpecs.length} de las apps demo`)
console.log()
console.log(
  `ficheros que NINGUNA spec nombra: ${unnamed.length} (${((unnamed.length / rows.length) * 100).toFixed(0)}%), ${uncoveredLines} líneas (${((uncoveredLines / total) * 100).toFixed(0)}%)`
)
console.log()
for (const r of unnamed.slice(0, 40)) {
  console.log(`  ${String(r.lines).padStart(4)} líneas  ${String(r.exports).padStart(2)} exports  ${r.file}`)
}
if (unnamed.length > 40) console.log(`  y ${unnamed.length - 40} más`)

// Distribution across guarantees, which says where the suite's attention went.
console.log()
console.log('distribución de specs por garantía y arnés:')
const dist = new Map()
for (const f of specFiles) {
  const m = f.match(/tests\/@guarantees\/([a-z]+)\/([a-z_]+)\//)
  const key = m ? `${m[1]}/${m[2]}` : f.includes('@architecture') ? '@architecture' : '@integration'
  dist.set(key, (dist.get(key) ?? 0) + 1)
}
for (const [k, n] of [...dist].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(n).padStart(4)}  ${k}`)
}
