// Mutation test of check-crossrefs.mjs rule 4, added by the cross-tenant review of 2026-09-16 and
// rewritten the same day after panel 1 of that review found three gate mutants the first version let
// live (G1 to G3 below) and six document spellings the gate never read.
//
// Every mutant is planted in a COPY of the gate or of the bundle, never in the tree. The gate mutants
// in the first list must turn `--self-test` red. The rest are invisible to a self-test by
// construction, because they mutate `main`'s wiring or the documents, so they are planted against a
// staged copy of `design/` and the REAL run must go red, while the unmodified staged copy stays green.
//
//   node design/sol-build/_evidence/review-2026-09-16/mutate-check-crossrefs.mjs
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const GATE = 'design/sol-build/check-crossrefs.mjs'
const source = readFileSync(GATE, 'utf8')
let failed = 0

function run(cwd, file, args) {
  try {
    execFileSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
    return 0
  } catch (e) {
    return e.status
  }
}

function plant(name, find, replace, text = source) {
  if (text.split(find).length !== 2) throw new Error(`${name}: the anchor must occur exactly once: ${find}`)
  return text.split(find).join(replace)
}

function expect(name, code, wantRed) {
  const ok = wantRed ? code !== 0 : code === 0
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: exit ${code} (expected ${wantRed ? 'non-zero' : 'zero'})`)
}

const CHECK = 'if (atHome ? records.has(file) : pathExists(full)) continue'
const TOKEN = String.raw`([A-Z]+-\d{4}-\d{2}-\d{2}[A-Za-z0-9-]*)`
const SPANS = 'for (const s of text.matchAll(SPAN)) {'

// Gate mutants, against --self-test.
const dir = mkdtempSync(join(tmpdir(), 'xref-mut-'))
const selfTestMutants = [
  ['m1, rule 4 removed', plant('m1', CHECK, 'continue')],
  ['m2, rule 4 widened to sibling bundles', plant('m2', CHECK, 'if (atHome ? records.has(file) || siblingDocs.has(file) : pathExists(full)) continue')],
  ['G1, the suffix after the date dropped from the token', plant('G1', TOKEN, String.raw`([A-Z]+-\d{4}-\d{2}-\d{2})`)],
  ['G2, the token narrowed to the audit', plant('G2', TOKEN, String.raw`(AUDIT-\d{4}-\d{2}-\d{2}[A-Za-z0-9-]*)`)],
  ['G3, only the last span of a document read', plant('G3', SPANS, 'for (const s of [...text.matchAll(SPAN)].slice(-1)) {')],
  ['G3b, only the first span of a document read', plant('G3b', SPANS, 'for (const s of [...text.matchAll(SPAN)].slice(0, 1)) {')],
  ['G4, the evidence path check removed', plant('G4', 'if (e && !pathExists(', 'if (false && !pathExists(')],
  ["G5, a relative record path resolved from the repository root instead of from its file", plant('G5', "if (prefix.startsWith('.'))", 'if (false)')],
]
for (const [name, text] of selfTestMutants) {
  const file = join(dir, 'check-crossrefs.mjs')
  writeFileSync(file, text)
  expect(`self-test, ${name}`, run(dir, file, ['--self-test']), true)
}
writeFileSync(join(dir, 'check-crossrefs.mjs'), source)
expect('self-test, null mutant: the gate as written', run(dir, join(dir, 'check-crossrefs.mjs'), ['--self-test']), false)

// Wiring and document mutants, against the real run over a staged copy of design/.
const stage = mkdtempSync(join(tmpdir(), 'xref-stage-'))
cpSync('design', join(stage, 'design'), { recursive: true })
const stagedGate = join(stage, GATE)
expect('real run, null mutant: the unmodified staged copy', run(stage, stagedGate, []), false)

const wiringMutants = [
  ['m3, main hands validate() no records', 'readdirSync(DIR).filter((f) => RECORD_FILE.test(f))', '[].filter((f) => RECORD_FILE.test(f))'],
  ['G6, the subject narrowed back to the numbered documents', '  markdownUnder()\n    .sort()', '  markdownUnder()\n    .filter(isNumbered)\n    .sort()'],
]
for (const [name, find, replace] of wiringMutants) {
  writeFileSync(stagedGate, plant(name, find, replace))
  expect(`real run, ${name}`, run(stage, stagedGate, []), true)
  writeFileSync(stagedGate, source)
}

const documentMutants = [
  ['m4, a misspelt record in a numbered document', '08-scope.md', '`AUDIT-2026-09-14.md`', '`AUDIT-2026-09-41.md`'],
  ['D1, a misspelt record in the README', 'README.md', '`AUDIT-2026-09-14.md`', '`AUDIT-2026-09-41.md`'],
  ['D2, a misspelt record inside the review record itself', 'REVIEW-2026-09-16-cross-tenant.md', '`AUDIT-2026-09-14.md`', '`AUDIT-2026-09-41.md`'],
  ['D3, a misspelt suffixed record inside the audit record', 'AUDIT-2026-09-14.md', '`REVIEW-2026-09-16-cross-tenant.md`', '`REVIEW-2026-09-61-cross-tenant.md`'],
  ['D4, a misspelt relative record path in an evidence note', '_evidence/review-2026-09-16/README.md', '`../../REVIEW-2026-09-16-cross-tenant.md`', '`../../REVIEW-2026-09-61-cross-tenant.md`'],
  ['D5, a misspelt evidence path in a numbered document', '06-isolation.md', '`_evidence/review-2026-09-16/engine/RESULT.txt`', '`_evidence/review-2026-09-16/engine/RESULTS.txt`'],
  ['D6, a record cited with an anchor and a misspelt date', '08-scope.md', '`AUDIT-2026-09-14.md`', '`AUDIT-2026-09-41.md#section-o`'],
]
for (const [name, rel, find, replace] of documentMutants) {
  const path = join(stage, 'design/sol-build', rel)
  const original = readFileSync(path, 'utf8')
  if (!original.includes(find)) throw new Error(`${name}: ${rel} carries no ${find}`)
  writeFileSync(path, original.replace(find, replace))
  expect(`real run, ${name}`, run(stage, stagedGate, []), true)
  writeFileSync(path, original)
}
expect('real run, null mutant again after the document mutants were restored', run(stage, stagedGate, []), false)

rmSync(dir, { recursive: true, force: true })
rmSync(stage, { recursive: true, force: true })
console.log(failed === 0 ? 'RESULT: every mutant turned the gate red, and both null mutants stayed green' : `RESULT: ${failed} expectation(s) failed`)
process.exit(failed === 0 ? 0 : 1)
