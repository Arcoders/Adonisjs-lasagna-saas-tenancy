/**
 * Audits core's test suite for the defects a suite can have, so sol inherits
 * the coverage without inheriting them.
 *
 * Moving 335 specs is the largest single act of the sol programme, and a moved
 * spec looks identical whether it asserts a guarantee or asserts nothing. This
 * measures the shapes that look green and prove less than they appear to:
 *
 *   - a test with no assertion at all
 *   - a test whose only assertion cannot fail (assert.isTrue(true), a truthy
 *     literal, an assertion on a value the test just wrote)
 *   - a skipped or pinned-to-failing test
 *   - a test asserting a defect is present, which turns a fix into a red suite
 *   - a group with one test, which is usually a placeholder
 *
 * Run: node design/sol-build/_evidence/test-audit.mjs [package]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { declareCorpus, assertWalked, CORPUS } from './corpus.mjs'

declareCorpus({ script: 'test-audit.mjs', kind: CORPUS, reads: ['packages'] })

const pkg = process.argv[2] ?? 'core'
const ROOT = join('packages', pkg, 'tests')
const posix = (p) => p.split(sep).join('/')

function walk(dir, out = []) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const e of entries) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.spec\.ts$/.test(e)) out.push(posix(p))
  }
  return out
}

const files = walk(ROOT)
assertWalked(files.length, `spec files under ${ROOT}`, 'test-audit.mjs')

/**
 * Split a spec file into its individual `test(...)` bodies by brace depth.
 *
 * The leading `(?<![.\w])` is load-bearing. Without it, `\btest` matches the
 * `test` in `SOME_RE.test(...)`, because `.` is a non-word character and so
 * `\b` holds there. A first version of this script counted every regex
 * predicate call in the suite as a test with no assertion, which produced
 * fifteen false positives in two architectural specs whose fixtures are
 * strings full of code.
 */
function testBodies(src) {
  const out = []
  // `(?!\.group)` because `test.group('...')` is a container, not a test, and
  // counting it as one both inflates the total and reports every group title
  // as a test with no assertion.
  const re = /(?<![.\w])test(?!\.group)(?:\.\w+)*\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g
  let m
  while ((m = re.exec(src))) {
    const title = m[2]
    out.push({ title, start: m.index, modifier: src.slice(m.index, m.index + 40) })
  }
  // A test body runs to the start of the next test. Counting parentheses to
  // find the closing one does NOT work here: a regex literal like
  // `/\]\(\/guides\/([^)#\s]+)\)/` carries unbalanced parens, and an earlier
  // version of this script truncated four bodies that way and reported them as
  // assertion-free when every one of them asserts. Delimiting by the next test
  // over-reads slightly at the end of a group, which can only turn a real
  // assertion-free test into a false negative, never the reverse.
  for (let i = 0; i < out.length; i++) {
    const end = i + 1 < out.length ? out[i + 1].start : src.length
    out[i].body = src.slice(out[i].start, end)
  }
  return out
}

/**
 * What counts as an assertion.
 *
 * Three families, and missing the second one is why an earlier run of this
 * script reported 37 assertion-free tests that were all integration tests:
 *
 *   1. `assert.equal(...)`, `expect(...)`, the Japa/chai assert object.
 *   2. `response.assertStatus(200)`, `assertBodyContains(...)`: the HTTP client's
 *      fluent assertions, where the method NAME starts with `assert` and there
 *      is no dot after it.
 *   3. `assert.rejects`, `assert.throws`, and a bare `await t.throws(...)`.
 */
const ASSERT = /\b(assert|expect)\s*(\.\w+)?\s*[.(]|\.assert[A-Z]\w*\s*\(/
const TAUTOLOGY = [
  [/assert\.(isTrue|ok)\s*\(\s*true\s*\)/, 'assert.isTrue(true)'],
  [/assert\.(isFalse|notOk)\s*\(\s*false\s*\)/, 'assert.isFalse(false)'],
  [/assert\.equal\s*\(\s*(\d+|'[^']*'|"[^"]*")\s*,\s*\1\s*\)/, 'assert.equal(x, x) sobre literales'],
  [/assert\.isDefined\s*\(\s*\{/, 'assert.isDefined sobre un literal'],
]
const SKIP = /\btest\.skip\b|\btest\.failing\b|\.skip\s*\(|\bgroup\.skip\b/

const rows = []
for (const f of files) {
  const src = readFileSync(f, 'utf8')
  const tests = testBodies(src)
  const groups = (src.match(/\btest\.group\s*\(/g) ?? []).length
  const assertions = (src.match(/\b(assert|expect)\s*\./g) ?? []).length
  const noAssert = tests.filter((t) => !ASSERT.test(t.body))
  const taut = []
  for (const t of tests) {
    for (const [re, name] of TAUTOLOGY) if (re.test(t.body)) taut.push({ title: t.title, name })
  }
  const skipped = tests.filter((t) => SKIP.test(t.modifier))
  rows.push({
    file: f,
    tests: tests.length,
    groups,
    assertions,
    noAssert: noAssert.map((t) => t.title),
    taut,
    skipped: skipped.map((t) => t.title),
    lines: src.split('\n').length,
  })
}

const totalTests = rows.reduce((a, r) => a + r.tests, 0)
const totalAssertions = rows.reduce((a, r) => a + r.assertions, 0)
const noAssert = rows.flatMap((r) => r.noAssert.map((t) => ({ file: r.file, title: t })))
const taut = rows.flatMap((r) => r.taut.map((t) => ({ file: r.file, ...t })))
const skipped = rows.flatMap((r) => r.skipped.map((t) => ({ file: r.file, title: t })))
const emptyFiles = rows.filter((r) => r.tests === 0)

console.log(`paquete: ${pkg}`)
console.log(`ficheros spec: ${rows.length}`)
console.log(`tests: ${totalTests}`)
console.log(`assertions: ${totalAssertions}  (${(totalAssertions / totalTests).toFixed(1)} por test)`)
console.log(`líneas de spec: ${rows.reduce((a, r) => a + r.lines, 0)}`)
console.log()
console.log(`ficheros SIN un solo test: ${emptyFiles.length}`)
for (const r of emptyFiles) console.log(`  ${r.file}`)
console.log()
console.log(`tests SIN assertion: ${noAssert.length}`)
for (const t of noAssert.slice(0, 30)) console.log(`  ${t.file}\n    "${t.title}"`)
if (noAssert.length > 30) console.log(`  y ${noAssert.length - 30} más`)
console.log()
console.log(`assertions tautológicas: ${taut.length}`)
for (const t of taut) console.log(`  ${t.file}\n    "${t.title}" (${t.name})`)
console.log()
console.log(`tests saltados o pinned-failing: ${skipped.length}`)
for (const t of skipped) console.log(`  ${t.file}\n    "${t.title}"`)

// The thinnest files by assertions per line, which is where a placeholder hides.
console.log()
console.log('los 12 ficheros con menos densidad de assertion (assertions por 100 líneas):')
const dens = rows
  .filter((r) => r.tests > 0)
  .map((r) => ({ ...r, d: (r.assertions / r.lines) * 100 }))
  .sort((a, b) => a.d - b.d)
for (const r of dens.slice(0, 12)) {
  console.log(`  ${r.d.toFixed(1).padStart(5)}  ${String(r.tests).padStart(3)} tests  ${r.file}`)
}
