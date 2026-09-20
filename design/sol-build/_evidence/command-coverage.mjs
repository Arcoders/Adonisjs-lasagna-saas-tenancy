/**
 * Whether each ace command is exercised anywhere, checked by its ace SIGNATURE
 * rather than by its class.
 *
 * `test-coverage-gap.mjs` reports most of core's commands as unnamed by any
 * spec, and taken at face value that is a 20-file hole. It is not, and the
 * reason is recorded in CLAUDE.md: core's command unit specs are deliberately
 * metadata-only, because the command module graph eagerly imports a logger that
 * top-level-awaits `app.booted(...)` and throws outside an Ignitor. Execution
 * coverage lives in the demo app's e2e suite, which drives commands through
 * `ace` by their signature string (`tenant:heal`), never by importing the class.
 *
 * So the question "is this command covered" is answered by searching for the
 * signature, and any scan keyed on the class name answers a different question.
 *
 * Run: node design/sol-build/_evidence/command-coverage.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { declareCorpus, assertWalked, CORPUS } from './corpus.mjs'

declareCorpus({
  script: 'command-coverage.mjs',
  kind: CORPUS,
  reads: ['packages/core/tests', 'packages/core/src/commands', 'examples/api', 'apps/rental'],
})

const posix = (p) => p.split(sep).join('/')

function walk(dir, match, out = []) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const e of entries) {
    if (['node_modules', 'build', '.git', 'coverage'].includes(e)) continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, match, out)
    else if (match.test(e)) out.push(posix(p))
  }
  return out
}

const testFiles = [
  ...walk('packages/core/tests', /\.ts$/),
  ...walk('examples/api', /\.ts$/),
  ...walk('apps/rental', /\.ts$/),
]
const haystack = testFiles
  .map((f) => {
    try {
      return readFileSync(f, 'utf8')
    } catch {
      return ''
    }
  })
  .join('\n')

const commandFiles = walk('packages/core/src/commands', /\.ts$/)
assertWalked(testFiles.length, 'test files', 'command-coverage.mjs')
assertWalked(commandFiles.length, 'command files', 'command-coverage.mjs')
const rows = []
for (const f of commandFiles) {
  const src = readFileSync(f, 'utf8')
  const sig = src.match(/commandName\s*=\s*'([^']+)'/)?.[1]
  if (!sig) continue
  const cls = src.match(/export\s+default\s+class\s+([A-Za-z_$][\w$]*)/)?.[1] ?? ''
  rows.push({
    file: f,
    sig,
    cls,
    lines: src.split('\n').length,
    bySignature: haystack.includes(`'${sig}'`) || haystack.includes(`"${sig}"`) || haystack.includes(` ${sig}`),
    byClass: cls ? new RegExp(`\\b${cls}\\b`).test(haystack) : false,
  })
}

const uncovered = rows.filter((r) => !r.bySignature && !r.byClass)
const sigOnly = rows.filter((r) => r.bySignature && !r.byClass)

console.log(`comandos con commandName: ${rows.length}`)
console.log(`  hallados por su FIRMA ace: ${rows.filter((r) => r.bySignature).length}`)
console.log(`  hallados por su CLASE: ${rows.filter((r) => r.byClass).length}`)
console.log(`  sólo por la firma, invisibles a un escáner de clases: ${sigOnly.length}`)
console.log(`  NO hallados de ninguna forma: ${uncovered.length}`)
console.log()
if (uncovered.length) {
  console.log('sin cobertura por ninguna vía:')
  for (const r of uncovered.sort((a, b) => b.lines - a.lines)) {
    console.log(`  ${String(r.lines).padStart(4)} líneas  ${r.sig.padEnd(34)} ${r.file}`)
  }
}
