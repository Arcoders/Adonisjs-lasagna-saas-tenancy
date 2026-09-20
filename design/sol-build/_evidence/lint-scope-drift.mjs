/**
 * The strictest two lint rules in this repo (`no-explicit-any`,
 * `no-non-null-assertion`) are not repo-wide. `eslint.config.js` enables them
 * for a HAND-WRITTEN list of files, described in its own comment as scoped to
 * "the `/plugin` public surface".
 *
 * A hand-written list is a control that stops covering what it claims the
 * moment someone adds a file to the surface it names. This measures the gap
 * between the list and the surface.
 *
 * Run: node design/sol-build/_evidence/lint-scope-drift.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { declareCorpus, assertWalked, CORPUS } from './corpus.mjs'

declareCorpus({
  script: 'lint-scope-drift.mjs',
  kind: CORPUS,
  reads: ['eslint.config.js', 'packages/core/src/sdk', 'packages/core/src/exceptions'],
})

const posix = (p) => p.split(sep).join('/')
const cfg = readFileSync('eslint.config.js', 'utf8')

// The file list is the `files: [...]` array in the block that turns the two
// rules on. Take the last `files:` array in the config.
const blocks = [...cfg.matchAll(/files:\s*\[([^\]]*)\]/g)]
// A config with no `files:` block at all is not a drift of zero: it is a config this scan cannot
// read. The last version indexed straight into an empty array and died on a TypeError, which reads
// as a crash rather than as a refusal, and a crash says nothing about what was needed. Found by
// `check-evidence-corpus.mjs`'s rule 7 on its first run, over a corpus holding an empty file.
assertWalked(blocks.length, 'files: blocks in eslint.config.js', 'lint-scope-drift.mjs')
const listed = new Set(
  [...blocks[blocks.length - 1][1].matchAll(/'([^']+)'/g)].map((m) => m[1])
)

/** Every file reachable from the `/plugin` and `/sdk` entry points. */
function tsFiles(dir) {
  const out = []
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out.push(...tsFiles(p))
    else if (/\.ts$/.test(e)) out.push(posix(p))
  }
  return out
}

const sdk = tsFiles('packages/core/src/sdk')
const exceptions = tsFiles('packages/core/src/exceptions')
assertWalked(listed.size, 'files named by the eslint rule block', 'lint-scope-drift.mjs')
// One floor per declared root, not a sum. A summed floor is met by either half alone, so an
// empty exceptions/ directory would pass behind a populated sdk/ and the drift number would be
// computed over half the surface it claims. The two siblings that walk several roots,
// command-coverage.mjs and test-coverage-gap.mjs, already floor each one separately.
assertWalked(sdk.length, 'files under packages/core/src/sdk', 'lint-scope-drift.mjs')
assertWalked(exceptions.length, 'files under packages/core/src/exceptions', 'lint-scope-drift.mjs')

const sdkUncovered = sdk.filter((f) => !listed.has(f))
const anyHits = []
const bangHits = []
for (const f of sdkUncovered) {
  const src = readFileSync(f, 'utf8')
  const lines = src.split('\n')
  lines.forEach((l, i) => {
    // Skip comment lines: a docblock mentioning `any` is not a use of `any`.
    const code = l.replace(/\/\/.*$/, '')
    if (/^\s*[*/]/.test(l)) return
    if (/(:|<|as)\s*any\b/.test(code)) anyHits.push(`${f}:${i + 1}`)
    if (/[A-Za-z_$\])]!\s*[.[(]/.test(code)) bangHits.push(`${f}:${i + 1}`)
  })
}

console.log(`ficheros en la lista de eslint: ${listed.size}`)
console.log(`ficheros en src/sdk/: ${sdk.length}`)
console.log(`ficheros en src/exceptions/: ${exceptions.length}`)
console.log(`\nsdk/ NO cubiertos por la regla: ${sdkUncovered.length}`)
for (const f of sdkUncovered) console.log(`  ${f}`)
console.log(`\nusos de \`any\` en los sdk/ no cubiertos: ${anyHits.length}`)
for (const h of anyHits.slice(0, 20)) console.log(`  ${h}`)
console.log(`\nasserciones non-null en los sdk/ no cubiertos: ${bangHits.length}`)
for (const h of bangHits.slice(0, 20)) console.log(`  ${h}`)

const listedMissing = [...listed].filter((f) => {
  try {
    statSync(f)
    return false
  } catch {
    return true
  }
})
console.log(`\nficheros listados que YA NO EXISTEN: ${listedMissing.length}`)
for (const f of listedMissing) console.log(`  ${f}`)
