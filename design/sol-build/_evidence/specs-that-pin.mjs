/**
 * Specs that assert current behaviour a sol invariant is going to change.
 *
 * This is the sharpest risk in moving 335 specs. A spec that certifies a defect
 * does not look different from one that certifies a guarantee: both are green,
 * both are well written, both have a clear title. The health service's
 * "readiness with no checks returns ok" is the known example, and closing that
 * defect means DELETING a passing spec, which is the hardest change to get
 * through review.
 *
 * There is no way to find these mechanically with confidence. What this does is
 * surface the linguistic tells, so a human reads a shortlist of about forty
 * instead of 2,197 tests:
 *
 *   - a title or comment hedging about the present ("currently", "today",
 *     "for now", "at the moment")
 *   - an explicit acknowledgement of a weak posture ("documented trust
 *     boundary", "known limitation", "by design", "deliberately")
 *   - an assertion that something is NOT enforced, NOT checked, still allowed
 *   - a title naming a value this bundle's invariants change
 *
 * Every hit is a candidate for a human read, not a finding.
 *
 * Run: node design/sol-build/_evidence/specs-that-pin.mjs [package]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { declareCorpus, assertWalked, CORPUS } from './corpus.mjs'

declareCorpus({ script: 'specs-that-pin.mjs', kind: CORPUS, reads: ['packages'] })

const pkg = process.argv[2] ?? 'core'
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

/** Phrases that mark a spec as pinning a present state rather than a guarantee. */
const TELLS = [
  [/\b(currently|today|for now|at the moment|as of now)\b/i, 'hedges about the present'],
  [/documented (trust boundary|limitation|gap|behaviour|behavior)/i, 'documented weak posture'],
  [/\b(known limitation|by design|deliberately|on purpose|intentionally)\b/i, 'declares intent'],
  [/\b(is|are) (still )?(served|allowed|accepted|permitted)\b/i, 'asserts permissiveness'],
  [/\bnot (enforced|checked|validated|verified|gated)\b/i, 'asserts absence of a control'],
  [/\bwith no checks?\b/i, 'asserts a behaviour with nothing registered'],
  [/\breturns ok\b/i, 'asserts an ok on a path this bundle changes'],
  [/\bwithout (the |a )?\w+ (header|check|guard|scope)\b/i, 'asserts behaviour with a control absent'],
]

/** Symbols the 30 breaking invariants touch, so a spec naming one is in scope. */
const BREAKING_SUBJECTS = [
  'readiness',
  'readyz',
  'tenancy.run',
  'pluginScope',
  'untrustedActive',
  'QuotaReservation',
  'settle',
  'getLimit',
  'unscoped',
  'resolveTenantId',
  'WormVerifyResult',
  'verify(',
  'SafeFetchFailureKind',
  'DoctorCheck',
  'BackofficeBaseModel',
  'tenantLifecycleDisposition',
]

const files = walk(join('packages', pkg, 'tests'))
assertWalked(files.length, `spec files under packages/${pkg}/tests`, 'specs-that-pin.mjs')
const hits = []
for (const f of files) {
  const src = readFileSync(f, 'utf8')
  const lines = src.split('\n')
  lines.forEach((line, i) => {
    // Only test titles and group titles carry the tell in a way worth reading.
    const t = line.match(/(?<![.\w])test(?:\.group)?\s*\(\s*['"`]([^'"`]+)['"`]/)
    if (!t) return
    const title = t[1]
    const reasons = TELLS.filter(([re]) => re.test(title)).map(([, why]) => why)
    const subjects = BREAKING_SUBJECTS.filter((s) => src.includes(s))
    if (reasons.length === 0) return
    hits.push({ file: f, line: i + 1, title, reasons, subjects })
  })
}

// A hit whose file also names a symbol a breaking invariant touches is the
// shortlist inside the shortlist.
const inScope = hits.filter((h) => h.subjects.length > 0)

console.log(`paquete: ${pkg}`)
console.log(`ficheros spec: ${files.length}`)
console.log(`títulos con un indicio de fijar el presente: ${hits.length}`)
console.log(`de ellos, en un fichero que nombra un símbolo que rompe una invariante: ${inScope.length}`)
console.log()
console.log('LISTA PARA LEER A MANO, la de mayor riesgo primero:')
for (const h of inScope) {
  console.log(`\n  ${h.file}:${h.line}`)
  console.log(`    "${h.title}"`)
  console.log(`    indicio: ${h.reasons.join('; ')}`)
  console.log(`    símbolos afectados en el fichero: ${h.subjects.join(', ')}`)
}
console.log()
console.log(`--- los otros ${hits.length - inScope.length} indicios, menor prioridad:`)
for (const h of hits.filter((x) => x.subjects.length === 0)) {
  console.log(`  ${h.file}:${h.line}  "${h.title}"  (${h.reasons[0]})`)
}
