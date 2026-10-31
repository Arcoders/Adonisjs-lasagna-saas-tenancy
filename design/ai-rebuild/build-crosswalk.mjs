#!/usr/bin/env node
/**
 * Generates CROSSWALK.md: every repaired analysis invariant, and the document invariant
 * that carries it.
 *
 * This gate exists because two defects got past the other two. `build-coverage.mjs` maps a
 * confirmed location to the NAME of the rail's document and never opens it, so a rail can
 * lose an invariant entirely and the coverage table stays green over the locations that
 * invariant was closing. That happened twice, in the two worked examples the other twelve
 * documents were written to imitate: `04-carrier.md` dropped D2-I3 and four locations with
 * it, and `08-cost-quota.md` shipped D5-I7 as a heading with no body. Both were found by a
 * reviewer reading, which is not a mechanism.
 *
 * Three checks, each a hard failure:
 *
 *   1. No raw control byte in any bundle file. This is first because it is the one that
 *      blinds the others: a single NUL made a 92 KB analysis "binary" to grep, so every
 *      shell check over that rail reported success having read nothing, and `grep -c` even
 *      returned a plausible count. An absence outranking real data is the failure class
 *      this whole bundle is about, and it was live inside the bundle.
 *   2. Every analysis invariant is carried by a document invariant. Pairing is positional
 *      by number, except where a document publishes an explicit crosswalk table, which is
 *      then the authority. `04-carrier.md` publishes one because a dropped invariant made
 *      its letters close up.
 *   3. No invariant heading has an empty body.
 *
 * What it does NOT check, and the residue is real: it compares that an invariant EXISTS,
 * never that the document's mutant reproduces the analysis's. The same reconciliation that
 * found the two dropped invariants also found `05-egress.md` shipping a mutant fed a SPACE
 * where its analysis specifies a NUL, which discriminates exactly what the assertion turns
 * on. A count-comparing gate stays green through that. Closing it needs a comparison of the
 * quoted literals inside each mutant block, which is decidable and is not written here.
 *
 * Run with --check to verify without writing, which is what a CI step would call. Passing a
 * directory makes the run verification-only, so a scratch copy can never overwrite the
 * committed table.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, dirname } from 'node:path'
import { DOMAIN_DOC } from './rails.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, 'CROSSWALK.md')
const VENDORED = join(HERE, 'analysis')
const EXTERNAL = join(
  process.env.USERPROFILE ?? process.env.HOME ?? '',
  '.claude/plans/redteam-r1-artifacts/design-analysis'
)
const DEFAULT_ANALYSES = existsSync(VENDORED) ? VENDORED : EXTERNAL

/** Recorded when the gate was written. A drop below either is a failed build, not a shorter table. */
const RAIL_FLOOR = 13
const INVARIANT_FLOOR = 100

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
const checkOnly = args.includes('--check') || explicitDir !== undefined

function fail(message, details = []) {
  console.error(`build-crosswalk: FAILED\n  ${message}`)
  for (const d of details) console.error(`    ${d}`)
  process.exit(1)
}

if (!existsSync(analysesDir)) fail(`the design analyses are not at ${analysesDir}`)

/** Strip markdown emphasis and code ticks so a table cell matches an id. */
const norm = (s) => s.replace(/[`*]/g, '').trim()

// ---------------------------------------------------------------------------
// Check 1: control bytes. Anything but tab, newline and carriage return.
// ---------------------------------------------------------------------------

const scanned = []
const controlHits = []
for (const dir of [HERE, analysesDir]) {
  for (const name of readdirSync(dir)) {
    if (!/\.(md|mjs|json)$/.test(name)) continue
    const path = join(dir, name)
    const bytes = readFileSync(path)
    scanned.push(path)
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i]
      if (b < 9 || (b > 13 && b < 32)) {
        controlHits.push(`${name}: byte 0x${b.toString(16).padStart(2, '0')} at offset ${i}`)
        break
      }
    }
  }
}
if (controlHits.length > 0) {
  fail(
    `${controlHits.length} file(s) carry a raw control byte`,
    [
      ...controlHits,
      'A control byte makes grep call the whole file binary: it prints "Binary file matches"',
      'and no lines, while grep -c still returns a count. Every text check over that file then',
      'reads green having examined nothing. Write the byte as its escape, for example \\u0000.',
    ]
  )
}

// ---------------------------------------------------------------------------
// Check 2 and 3: the crosswalk itself.
// ---------------------------------------------------------------------------

/** One file per domain, preferring the repaired final over the superseded first pass. */
const perDomain = new Map()
for (const f of readdirSync(analysesDir)) {
  if (!f.endsWith('.md') || f.includes('refutation')) continue
  const domain = f.replace(/(-final)?\.md$/, '').split('-')[0]
  const isFinal = f.endsWith('-final.md')
  const held = perDomain.get(domain)
  if (!held || (isFinal && !held.isFinal)) perDomain.set(domain, { file: f, isFinal })
}

const rails = []
const problems = []

for (const [domain, doc] of Object.entries(DOMAIN_DOC)) {
  const held = perDomain.get(domain)
  if (!held) {
    problems.push(`${domain}: no analysis file found in ${analysesDir}`)
    continue
  }
  const docPath = join(HERE, doc)
  if (!existsSync(docPath)) {
    problems.push(`${domain}: its document ${doc} does not exist`)
    continue
  }

  const analysisText = readFileSync(join(analysesDir, held.file), 'utf8')
  const analysisIds = [...analysisText.matchAll(/^### (D\d+)-I(\d+)\b/gm)].map((m) => ({
    id: `${m[1]}-I${m[2]}`,
    n: Number(m[2]),
  }))

  const docLines = readFileSync(docPath, 'utf8').split('\n')
  const docInvariants = []
  for (let i = 0; i < docLines.length; i++) {
    const m = /^### ([A-Z])(\d+)\./.exec(docLines[i])
    if (!m) continue
    // Check 3: the body must not be empty. A heading whose next non-blank line is
    // another heading is the shape 08-cost-quota.md shipped D5-I7 in.
    let j = i + 1
    while (j < docLines.length && docLines[j].trim() === '') j++
    const empty = j >= docLines.length || docLines[j].startsWith('#')
    docInvariants.push({ local: `${m[1]}${m[2]}`, letter: m[1], n: Number(m[2]), line: i + 1, empty })
  }

  for (const inv of docInvariants) {
    if (inv.empty) problems.push(`${doc}:${inv.line} invariant ${inv.local} has an empty body`)
  }

  // A published crosswalk table, when the document has one, is the authority: it exists
  // precisely where positional identity broke and renumbering would have cost more than
  // it bought.
  const published = new Map()
  for (const line of docLines) {
    const m = /^\|\s*([`*]*[A-Z]\d+[`*]*)\s*\|\s*([`*]*D\d+-I\d+[`*]*)\s*\|/.exec(line.trim())
    if (m) published.set(norm(m[2]), norm(m[1]))
  }

  const byLocal = new Map(docInvariants.map((d) => [d.local, d]))
  const rows = []
  for (const a of analysisIds) {
    let local = published.get(a.id)
    if (!local) {
      const positional = docInvariants.find((d) => d.n === a.n)
      local = positional ? positional.local : undefined
    }
    if (!local || !byLocal.has(local)) {
      problems.push(
        `${domain}: analysis invariant ${a.id} is carried by no invariant in ${doc}` +
          (local ? ` (the mapping names ${local}, which has no heading)` : '')
      )
      rows.push({ analysis: a.id, local: null })
      continue
    }
    rows.push({ analysis: a.id, local })
  }

  const claimed = new Set(rows.map((r) => r.local).filter(Boolean))
  for (const d of docInvariants) {
    if (!claimed.has(d.local)) {
      problems.push(`${doc}:${d.line} invariant ${d.local} maps to no analysis invariant`)
    }
  }

  if (analysisIds.length === 0) problems.push(`${domain}: its analysis declares no invariants`)
  if (docInvariants.length === 0) problems.push(`${doc}: it declares no invariants`)

  rails.push({
    domain,
    doc,
    file: held.file,
    analysisCount: analysisIds.length,
    docCount: docInvariants.length,
    pairing: published.size > 0 ? 'published table' : 'positional',
    rows,
  })
}

if (rails.length < RAIL_FLOOR) {
  problems.push(`only ${rails.length} rails crosswalked, floor is ${RAIL_FLOOR}`)
}
const totalAnalysis = rails.reduce((n, r) => n + r.analysisCount, 0)
if (totalAnalysis < INVARIANT_FLOOR) {
  problems.push(`only ${totalAnalysis} analysis invariants seen, floor is ${INVARIANT_FLOOR}`)
}

if (problems.length > 0) {
  fail(`${problems.length} crosswalk problem(s)`, problems)
}

// ---------------------------------------------------------------------------
// The table.
// ---------------------------------------------------------------------------

const out = []
out.push('# Crosswalk: every analysis invariant, and the document that carries it')
out.push('')
out.push('**Generated by `build-crosswalk.mjs`. Do not edit by hand.**')
out.push('')
out.push('`COVERAGE.md` proves every confirmed location is claimed by an invariant. It does that')
out.push('by rail, from the analyses, and it never opens the document, so a document can drop an')
out.push('invariant and leave its locations claimed by a name. This table closes that gap in the')
out.push('other direction: every invariant the repaired analysis declares is carried by a section')
out.push('of the topic document, and no invariant heading is empty. Run')
out.push('`node design/ai-rebuild/build-crosswalk.mjs --check` to verify.')
out.push('')
out.push('It also refuses to run at all if any bundle file carries a raw control byte, because')
out.push('one NUL byte makes grep call a file binary and report nothing while still returning a')
out.push('count, which is how a 92 KB analysis was read by nothing for a whole verification pass.')
out.push('')
out.push('`11-host-seams.md` is absent by design: it is the cross-rail enumeration and owns no')
out.push('domain, so its invariants name their source rail in their own headings.')
out.push('')
out.push('## Totals')
out.push('')
// The file count is deliberately not printed here. This table is itself one of the files
// the control-byte scan walks, so embedding the count would make the generator disagree
// with itself between the run that writes and the run that checks.
out.push(
  `${rails.length} rails, ${totalAnalysis} analysis invariants, all carried. ` +
    `Every markdown, script and JSON file in the bundle was scanned for control bytes and none was found.`
)
out.push('')
out.push('| Domain | Analysis | Document | Invariants | Pairing |')
out.push('|---|---|---|---|---|')
for (const r of rails.sort((a, b) => +a.domain.slice(1) - +b.domain.slice(1))) {
  out.push(
    `| ${r.domain} | \`${r.file}\` | \`${r.doc}\` | ${r.analysisCount} | ${r.pairing} |`
  )
}
out.push('')
out.push('## Every invariant')
out.push('')
out.push('| Analysis | Document | Carried as |')
out.push('|---|---|---|')
for (const r of rails) {
  for (const row of r.rows) {
    out.push(`| \`${row.analysis}\` | \`${r.doc}\` | ${row.local} |`)
  }
}
out.push('')

const text = out.join('\n')

if (checkOnly) {
  if (!existsSync(OUT)) fail('CROSSWALK.md does not exist; run without --check to generate it')
  if (readFileSync(OUT, 'utf8') !== text) {
    fail('CROSSWALK.md is out of date', ['Run: node design/ai-rebuild/build-crosswalk.mjs'])
  }
  console.log(`build-crosswalk: OK (${totalAnalysis} invariants across ${rails.length} rails, all carried)`)
} else {
  writeFileSync(OUT, text)
  console.log(
    `build-crosswalk: wrote CROSSWALK.md (${totalAnalysis} invariants across ${rails.length} rails, all carried)`
  )
}
}
