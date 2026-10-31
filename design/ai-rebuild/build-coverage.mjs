#!/usr/bin/env node
/**
 * Generates COVERAGE.md from the vendored ledger and the per-domain design analyses.
 *
 * The bundle's central claim is that all 183 confirmed locations are accounted for. A
 * hand-written table making that claim would drift the first time an invariant moved,
 * which is the failure mode this whole bundle is about, so the table is generated and
 * the generator asserts the claim in both directions:
 *
 *   - every location in round1-locations.json is claimed exactly once
 *   - no coverage row names an anchor that is not in the ledger
 *
 * Either violation exits non-zero and prints what broke. Run it with --check to verify
 * without writing, which is what a CI step would call.
 *
 * The analyses live outside the repo (they are a design artifact, not source), so the
 * path is an argument with a default. When they are gone the generator says so and
 * refuses rather than emitting an empty table, because a coverage report over nothing
 * read is worse than no report.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DOMAIN_DOC } from './rails.mjs'
import { join, dirname } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const LEDGER = join(HERE, 'round1-locations.json')
const OUT = join(HERE, 'COVERAGE.md')
// The analyses are vendored beside this script so the bundle is self-contained: the
// generators must keep working on a fresh clone, and losing the out-of-repo scratch
// directory must not lose the source of twelve unwritten documents. The external path
// stays as a fallback for a working session that has newer files there.
const VENDORED = join(HERE, 'analysis')
const EXTERNAL = join(
  process.env.USERPROFILE ?? process.env.HOME ?? '',
  '.claude/plans/redteam-r1-artifacts/design-analysis'
)
const DEFAULT_ANALYSES = existsSync(VENDORED) ? VENDORED : EXTERNAL

// Guarded so that importing this file does nothing. It exports no helper today, and the guard is
// here anyway because the property this repository wants is uniform: a module that runs a gate, or
// rewrites a generated table, merely because something imported it is one `--record` away from
// writing a ledger nobody asked it to touch. check-generators-honour-check.mjs rule 2 enforces it
// by importing every module and asserting the import prints nothing and writes nothing.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
const args = process.argv.slice(2)
const explicitDir = args.find((a) => !a.startsWith('--'))
const analysesDir = explicitDir ?? DEFAULT_ANALYSES
// Writing is only ever done from the canonical analyses directory. Pointing the
// generator at a copy is a verification run, so a scratch directory can never
// overwrite the committed table with content nobody reviewed.
const checkOnly = args.includes('--check') || explicitDir !== undefined

// The rail map moved to rails.mjs when build-crosswalk.mjs needed the same pairing.
// A second copy would let the coverage table and the crosswalk disagree about which
// document owns a rail, each green against its own copy.

/**
 * The house style forbids the em-dash as a separator and forbids arrows in prose. This
 * text is lifted from the design analyses, which do not follow that rule, so normalise on
 * the way out rather than sweeping the generated file afterwards. A sweep fixes today; the
 * generator fixes every regeneration.
 */
function houseVoice(s) {
  return s
    .replace(/\s+[—–]\s+/g, ', ')
    .replace(/[—–]/g, ', ')
    .replace(/\s*(?:→|=>|->|⇒)\s*/g, ' to ')
}

function fail(message, details = []) {
  console.error(`build-coverage: FAILED\n  ${message}`)
  for (const d of details) console.error(`    ${d}`)
  process.exit(1)
}

if (!existsSync(LEDGER)) fail(`the vendored ledger is missing at ${LEDGER}`)
if (!existsSync(analysesDir)) {
  fail(
    `the design analyses are not at ${analysesDir}`,
    ['Pass the directory as the first argument.', 'Refusing to emit a coverage table over nothing read.']
  )
}

const locations = JSON.parse(readFileSync(LEDGER, 'utf8'))
const expected = new Map(locations.map((l) => [`${l.file}:${l.line}`, l]))

// A domain can have three files: the first-pass analysis, the adversarial review, and the
// repaired final. The review carries no coverage table. The final supersedes the analysis,
// so read exactly one file per domain and prefer the final, otherwise the same locations
// are claimed twice and the run fails on its own bookkeeping rather than on real drift.
const candidates = readdirSync(analysesDir).filter(
  (f) => f.endsWith('.md') && !f.includes('refutation')
)
const perDomain = new Map()
for (const f of candidates) {
  const domain = f.replace(/(-final)?\.md$/, '')
  const isFinal = f.endsWith('-final.md')
  const held = perDomain.get(domain)
  if (!held || (isFinal && !held.isFinal)) perDomain.set(domain, { file: f, isFinal })
}
const files = [...perDomain.values()].map((v) => v.file).sort()
const repaired = [...perDomain.values()].filter((v) => v.isFinal).length
if (files.length === 0) fail(`no analyses found in ${analysesDir}`)

/** Strip markdown emphasis and the package prefix so a row matches the ledger key. */
const norm = (s) => s.replace(/[`*]/g, '').trim()

const claims = new Map() // ledger key -> { domain, invariant, note }
const orphanRows = []

for (const file of files) {
  const domain = file.replace('.md', '')
  const md = readFileSync(join(analysesDir, file), 'utf8')
  const section = md.split(/^## Location coverage/m)[1]
  if (!section) fail(`${file} has no "Location coverage" section`)

  for (const line of section.split(/^## /m)[0].split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|') || /^\|\s*-+/.test(trimmed)) continue
    const cells = trimmed.split('|').map((c) => norm(c))
    if (cells.length < 4) continue
    const loc = cells[1]
    if (!loc || /^location/i.test(loc)) continue

    const key = expected.has(loc) ? loc : [...expected.keys()].find((k) => k.endsWith(loc))
    if (!key) {
      orphanRows.push(`${file}: ${loc}`)
      continue
    }
    if (claims.has(key)) {
      fail(`${key} is claimed twice`, [
        `first by ${claims.get(key).domain}`,
        `again by ${domain}`,
        'A location counted under two invariants inflates closure.',
      ])
    }
    claims.set(key, { domain, invariant: cells[2], note: cells[3] ?? '' })
  }
}

const unclaimed = [...expected.keys()].filter((k) => !claims.has(k))
if (unclaimed.length > 0) {
  fail(
    `${unclaimed.length} of ${expected.size} confirmed locations are claimed by no invariant`,
    unclaimed.map((k) => `${k}  [${expected.get(k).severity}]`)
  )
}
if (orphanRows.length > 0) {
  fail(
    `${orphanRows.length} coverage rows name an anchor that is not in the ledger`,
    orphanRows
  )
}

const RANK = { critical: 0, high: 1, medium: 2, low: 3 }
const rows = [...claims.entries()].sort((a, b) => {
  const sa = expected.get(a[0]).severity
  const sb = expected.get(b[0]).severity
  return RANK[sa] - RANK[sb] || a[0].localeCompare(b[0])
})

const bySeverity = {}
for (const l of locations) bySeverity[l.severity] = (bySeverity[l.severity] ?? 0) + 1

const byDomain = {}
for (const [, c] of claims) {
  const key = c.domain.split('-')[0]
  byDomain[key] = (byDomain[key] ?? 0) + 1
}

const out = []
out.push('# Coverage: every confirmed location, and the invariant that closes it')
out.push('')
out.push('**Generated by `build-coverage.mjs`. Do not edit by hand.**')
out.push('')
out.push('This table is the bundle\'s falsifiable claim. The generator refuses to emit it unless')
out.push('every location in `round1-locations.json` is claimed exactly once and no row names an')
out.push('anchor the ledger does not contain, so a missing location is a failed build rather than')
out.push('a shorter table. Run `node design/ai-rebuild/build-coverage.mjs --check` to verify.')
out.push('')
out.push('A location appearing here means an invariant claims it, not that the defect is fixed.')
out.push('The mutant corpus in `18-verification.md` is what converts a claim into evidence.')
out.push('')
out.push(`## Totals`)
out.push('')
out.push(`${expected.size} confirmed locations: ` +
  `${bySeverity.critical ?? 0} critical, ${bySeverity.high ?? 0} high, ` +
  `${bySeverity.medium ?? 0} medium, ${bySeverity.low ?? 0} low. ` +
  `All ${claims.size} claimed, none twice.`)
out.push('')
// The trailing clause is about a remainder, so it may only be emitted while a remainder
// exists. With every domain repaired it asserted something of the empty set that the rest of
// the bundle flatly denies, which is a small instance of the thing this bundle is about: a
// sentence that was true when it was written and that nothing re-read when its premise moved.
out.push(
  repaired === files.length
    ? `All ${files.length} domains have been through the adversarial review and the repair pass.`
    : `${repaired} of ${files.length} domains have been through the adversarial review and the ` +
      `repair pass; the rest are still first-pass invariants whose mechanisms have not been contested.`
)
out.push('')
out.push('| Domain | Topic doc | Locations |')
out.push('|---|---|---|')
for (const key of Object.keys(byDomain).sort((a, b) => +a.slice(1) - +b.slice(1))) {
  out.push(`| ${key} | \`${DOMAIN_DOC[key] ?? 'unassigned'}\` | ${byDomain[key]} |`)
}
out.push('')
out.push('## Every location, most severe first')
out.push('')
out.push('| Severity | Location | Invariant | Topic doc | Residue |')
out.push('|---|---|---|---|---|')
for (const [key, c] of rows) {
  const sev = expected.get(key).severity
  const doc = DOMAIN_DOC[c.domain.split('-')[0]] ?? ''
  const short = key.replace(/^packages\/ai\//, '')
  const note = houseVoice(c.note.replace(/\|/g, '/')).slice(0, 200)
  out.push(`| ${sev} | \`${short}\` | ${houseVoice(c.invariant)} | \`${doc}\` | ${note} |`)
}
out.push('')

const text = out.join('\n')

if (checkOnly) {
  if (!existsSync(OUT)) fail('COVERAGE.md does not exist; run without --check to generate it')
  if (readFileSync(OUT, 'utf8') !== text) {
    fail('COVERAGE.md is out of date', ['Run: node design/ai-rebuild/build-coverage.mjs'])
  }
  console.log(`build-coverage: OK (${claims.size} locations, all claimed exactly once)`)
} else {
  writeFileSync(OUT, text)
  console.log(`build-coverage: wrote COVERAGE.md (${claims.size} locations, all claimed exactly once)`)
}
}
