#!/usr/bin/env node
/**
 * Generates FIXORDER.md: every ordering constraint the design pass found, in one table.
 *
 * These are the constraints where landing the obvious fix first makes the system worse.
 * They are the reason this bundle is ordered rather than merely enumerated, and there are
 * far too many to hold in prose without drift, so the table is generated from the domain
 * finals and the generator asserts what it read.
 *
 * Anti-inert: it refuses to emit a table if any domain contributes no constraints, or if
 * the total drops below the floor recorded when the bundle was written. A constraint set
 * that silently shrinks reads exactly like a plan that got simpler.
 *
 * Run with --check to verify without writing.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, dirname } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, 'FIXORDER.md')
// Vendored beside this script so the bundle is self-contained on a fresh clone. See the
// same note in build-coverage.mjs.
const VENDORED = join(HERE, 'analysis')
const EXTERNAL = join(
  process.env.USERPROFILE ?? process.env.HOME ?? '',
  '.claude/plans/redteam-r1-artifacts/design-analysis'
)
const DEFAULT_ANALYSES = existsSync(VENDORED) ? VENDORED : EXTERNAL

/** Recorded when the bundle was written. A drop below this is a failed build, not a shorter table. */
const FLOOR = 100
const EXPECTED_DOMAINS = 13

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
  console.error(`build-fixorder: FAILED\n  ${message}`)
  for (const d of details) console.error(`    ${d}`)
  process.exit(1)
}

if (!existsSync(analysesDir)) fail(`the design analyses are not at ${analysesDir}`)

const finals = readdirSync(analysesDir).filter((f) => f.endsWith('-final.md')).sort()
if (finals.length === 0) fail(`no domain finals in ${analysesDir}`)

const strip = (s) => s.replace(/[`*]/g, '').trim()
const byDomain = new Map()
let total = 0
let crossDomain = 0

for (const file of finals) {
  const domain = file.match(/^D\d+/)[0]
  const md = readFileSync(join(analysesDir, file), 'utf8')
  const section = md.split(/^## Fix-order constraints/m)[1]
  if (!section) fail(`${file} has no "Fix-order constraints" section`)

  const rows = []
  for (const line of section.split(/^## /m)[0].split('\n')) {
    const t = line.trim()
    if (!t.startsWith('|') || /^\|\s*-+/.test(t)) continue
    const cells = t.split('|').map(strip)
    if (cells.length < 4) continue
    if (/^must land/i.test(cells[1])) continue // header
    const first = cells[1]
    const before = cells[2]
    const why = cells[3]
    if (!first && !before) continue
    // A constraint naming another domain's invariant is a cross-domain dependency and
    // is the class most likely to go stale, because the two were designed in parallel.
    const cross = /\bD\d+-I\d+/.test(first + ' ' + before) &&
      (first + ' ' + before).match(/\bD\d+/g)?.some((d) => d !== domain)
    if (cross) crossDomain += 1
    rows.push({ first, before, why, cross: Boolean(cross) })
    total += 1
  }
  if (rows.length === 0) fail(`${domain} contributes no fix-order constraints`, [
    'Every domain found at least one when the bundle was written.',
    'A domain with none is more likely a parse failure than a simple domain.',
  ])
  byDomain.set(domain, rows)
}

if (byDomain.size !== EXPECTED_DOMAINS) {
  fail(`read ${byDomain.size} domains, expected ${EXPECTED_DOMAINS}`)
}
if (total < FLOOR) {
  fail(`only ${total} constraints, floor is ${FLOOR}`, [
    'A constraint set that shrinks silently reads like a plan that got simpler.',
    'If constraints were genuinely retired, lower FLOOR in this script in the same commit.',
  ])
}

const order = [...byDomain.keys()].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))

const out = []
out.push('# Fix order: where landing the obvious fix first makes it worse')
out.push('')
out.push('**Generated by `build-fixorder.mjs`. Do not edit by hand.**')
out.push('')
out.push(`${total} ordering constraints across ${byDomain.size} rails, ${crossDomain} of them crossing`)
out.push('rail boundaries. None of these was visible to the finding-level panel, because that panel')
out.push('judges each finding alone. They are why this bundle is ordered rather than enumerated.')
out.push('')
out.push('A row marked CROSS names another rail\'s invariant. Those are the rows most likely to go')
out.push('stale, because the two rails were designed in parallel; `19-execution.md` records the four')
out.push('that had to be reconciled by hand and the two that were wrong.')
out.push('')
out.push(`The generator refuses to emit below ${FLOOR} constraints or with any rail contributing none.`)
out.push('')

for (const domain of order) {
  const rows = byDomain.get(domain)
  out.push(`## ${domain} (${rows.length})`)
  out.push('')
  out.push('| | Must land first | Before | Why the obvious order is worse |')
  out.push('|---|---|---|---|')
  for (const r of rows) {
    const mark = r.cross ? '**CROSS**' : ''
    const cell = (s) => houseVoice(s.replace(/\|/g, '/')).slice(0, 400)
    out.push(`| ${mark} | ${cell(r.first)} | ${cell(r.before)} | ${cell(r.why)} |`)
  }
  out.push('')
}

const text = out.join('\n')

if (checkOnly) {
  if (!existsSync(OUT)) fail('FIXORDER.md does not exist; run without --check to generate it')
  if (readFileSync(OUT, 'utf8') !== text) {
    fail('FIXORDER.md is out of date', ['Run: node design/ai-rebuild/build-fixorder.mjs'])
  }
  console.log(`build-fixorder: OK (${total} constraints, ${crossDomain} cross-rail)`)
} else {
  writeFileSync(OUT, text)
  console.log(`build-fixorder: wrote FIXORDER.md (${total} constraints, ${crossDomain} cross-rail)`)
}
}
