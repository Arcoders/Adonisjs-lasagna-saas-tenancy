/**
 * Generates DEMAND-COVERAGE.md: each of the 68 rows in design/core-readiness/DEMANDS.md mapped to
 * the sol invariant that closes it, or marked open with a reason.
 *
 * WHY THIS EXISTS. The bundle's other generated table, CROSSWALK.md, is built from
 * `_evidence/abi-demand.json`, which is a scan of what consumers IMPORT FROM CORE TODAY. That input
 * is structurally blind to exactly one class of demand: "publish X, which is currently unreachable".
 * Twenty-four of the 68 rows carry status `absent` or `exists but is unreachable`, and every one of
 * them is invisible to the only coverage instrument the bundle had. Measured: of fifteen demanded
 * symbols spot-checked against CROSSWALK.md, thirteen have zero rows, including `isLoopbackUrl`,
 * `wormChecksum`, `probeRlsCatalog` and `stableStringify`.
 *
 * THE RULE THIS GATE KEEPS, AND THE ONE IT REFUSES TO KEEP. Conto's own `check-traceability.mjs`
 * asserts that a defect id appears in some document. Its audit found what that buys: "T11 is
 * 'traced' while being the one T-defect with no mechanism". Mention is not closure. So a demand here
 * is `closed` only when it names an invariant that EXISTS in the bundle, and a name that resolves to
 * nothing is a failure rather than a green row.
 *
 * IDs are bare because they are unique. They used to be qualified by document, because B1, B2 and B3
 * opened blocks in both 02-boundary.md and 17-background.md, and C1, C2 and C3 in both
 * 04-crosswalk.md and 11-config-boot.md, and a table keyed on the bare ID would have accepted the
 * wrong document's invariant as closure and never said so. That qualification was a workaround here,
 * at the one table that noticed; the 35 ambiguous references in the bundle's prose had none.
 * `design/invariant-families.json` removed the collision at its source and
 * `check-invariant-ids.mjs` keeps it removed.
 *
 * WHAT FAILS THE RUN. Structural violations only: a demand with no entry, an entry for a demand that
 * no longer exists, a `closed` verdict naming no invariant, any reference to an invariant the bundle
 * does not contain, an unknown verdict, a non-`closed` entry with no note, and an `absent` count
 * above the declared ceiling. An open demand is a FACT and does not fail the run; a demand that
 * quietly stopped being tracked does.
 *
 * THE OWNER AND THE CLOSER. Every row names a `surface`, `_surfaceOwner` names the document that must
 * adopt that surface, and every invariant a row cites lives in the document its family claims in
 * `design/invariant-families.json`. Those two documents can disagree, and the pre-implementation audit
 * of 2026-09-14 (finding 9) had to compute that they did on six rows, because DMD-04 checked that a
 * surface has an owner and never that the owner and the closer agree. So the rule: when NO invariant a
 * row cites lives in the row's owning document, the row carries `ownerMismatch` with a reason, or the
 * run fails. It has the shape of `invariant-debt.json`: an undeclared mismatch fails, a declared
 * mismatch that no longer exists fails, and an empty reason fails, so the list cannot hide what it
 * does not name and cannot keep what it no longer needs. It runs over every verdict that cites an
 * invariant, `declined` included, because the invariant a declined row cites is the one that names
 * the destination. What it cannot see, said plainly: whether the reason is true, whether the cited
 * invariant answers the demand, and a row that cites one invariant in the owning document beside
 * several elsewhere, which reads as agreement. A reference that resolves to no invariant is skipped
 * here because it is already a violation of its own, and a surface with no owner is skipped for the
 * same reason.
 *
 * Run:  node design/sol-build/build-demand-coverage.mjs
 * Test: node design/sol-build/build-demand-coverage.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'design/sol-build'
const DEMANDS = 'design/core-readiness/DEMANDS.md'
const FAMILIES = 'design/invariant-families.json'
const VERDICTS = ['closed', 'partial', 'absent', 'declined']

/**
 * Split a markdown table row on `|`, ignoring pipes inside backtick code spans.
 * DEMANDS.md carries cells like `string | undefined` and `'primary' | 'draining'`, and a naive
 * split shifts every later column. The first parse of this file did exactly that on eleven rows,
 * which is why the splitter is a function with a test rather than a `.split('|')` inline.
 */
export function splitRow(line) {
  const cells = []
  let cur = ''
  let tick = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    // A backslash escapes the next character wherever it appears. DEMANDS.md writes `\|` inside
    // code spans nine times (`caller_aborted \| seam_deadline`), and a pipe escaped OUTSIDE one is
    // legal markdown that this splitter must not treat as a column break either.
    if (ch === '\\' && i + 1 < line.length) {
      cur += ch + line[++i]
      continue
    }
    if (ch === '`') tick = !tick
    if (ch === '|' && !tick) {
      cells.push(cur)
      cur = ''
    } else cur += ch
  }
  cells.push(cur)
  return cells.slice(1, -1).map((s) => s.trim())
}

/**
 * Every demand id in the ledger, with its one-line ask, plus every row that did not yield the
 * ledger's seven columns. A malformed row is REPORTED rather than skipped: `continue` on a row the
 * parser could not read is how a demand leaves the table without anybody being told, which is the
 * failure this whole file exists to prevent, committed by the file itself.
 */
export function parseDemands(text) {
  const out = new Map()
  const malformed = []
  for (const line of text.split(/\r?\n/)) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue
    const cells = splitRow(line)
    if (cells.length !== 7) {
      malformed.push(`row starting "${line.slice(0, 40)}..." split into ${cells.length} cells, not 7`)
      continue
    }
    const id = Number(cells[0])
    out.set(id, {
      id,
      what: cells[1].replace(/\*\*/g, '').trim(),
      by: /AI \+ Conto/.test(cells[2]) ? 'AI + Conto' : /Conto/.test(cells[2]) ? 'Conto' : 'AI',
      blocks: /\[BLOCKS EXECUTION\]/.test(cells[1]),
      status: cells[4].replace(/\*\*/g, '').trim(),
    })
  }
  return { demands: out, malformed }
}

/**
 * Every invariant in the bundle, by ID. Same block regex build-invariants.mjs uses.
 *
 * The key used to be `<doc>#<ID>`, because invariant IDs were not unique: B1, B2 and B3 opened
 * blocks in both `02-boundary.md` and `17-background.md`, and C1, C2 and C3 in both
 * `04-crosswalk.md` and `11-config-boot.md`, so a table keyed on the bare ID accepted the wrong
 * document's invariant as closure. `design/invariant-families.json` removed the collision at its
 * source, and `check-invariant-ids.mjs` keeps it removed, so the qualifier is gone from the key.
 */
export function parseInvariants(docs) {
  const ids = new Set()
  for (const [, text] of docs) {
    for (const m of text.matchAll(/^\*\*([A-Z]{3}-\d{2})\.\s+([^*]+?)\*\*/gm)) ids.add(m[1])
  }
  return ids
}

/**
 * The gate. Pure over its four inputs so --self-test can plant each violation without touching the
 * filesystem, which is 19-verification.md's V2 applied to this script: a mutant is a patched input,
 * never a flag the production path reads.
 */
export function validate({ demandIds, invariantIds, map, malformed = [], familyDocs }) {
  const v = [...malformed.map((m) => `unreadable ledger row: ${m}`)]
  const entries = map.demands ?? {}
  for (const id of demandIds) {
    if (!(String(id) in entries)) v.push(`demand ${id} has no entry in the map`)
  }
  for (const key of Object.keys(entries)) {
    if (!demandIds.has(Number(key))) v.push(`map entry ${key} names a demand the ledger no longer has`)
  }
  for (const [key, e] of Object.entries(entries)) {
    if (!VERDICTS.includes(e.verdict)) {
      v.push(`demand ${key}: verdict "${e.verdict}" is not one of ${VERDICTS.join(', ')}`)
      continue
    }
    const refs = e.invariants ?? []
    for (const ref of refs) {
      if (!invariantIds.has(ref)) {
        v.push(`demand ${key}: names invariant ${ref}, which the bundle does not contain`)
      }
    }
    if (e.verdict === 'closed' && refs.length === 0) {
      v.push(`demand ${key}: closed by nothing. Mention is not closure`)
    }
    if (e.verdict !== 'closed' && !(e.note ?? '').trim()) {
      v.push(`demand ${key}: verdict "${e.verdict}" with no note saying what is left`)
    }
  }
  for (const [key, e] of Object.entries(entries)) {
    if (!e.surface) v.push(`demand ${key}: no surface, so nothing says which document must adopt it`)
    else if (map._surfaceOwner && !(e.surface in map._surfaceOwner)) {
      v.push(`demand ${key}: surface "${e.surface}" has no owning document in _surfaceOwner`)
    }
  }
  if (!(familyDocs instanceof Map)) {
    v.push('the family map was not supplied, so no owner could be compared with its closer')
  } else {
    for (const [key, e] of Object.entries(entries)) {
      if (!VERDICTS.includes(e.verdict)) continue
      const owner = (map._surfaceOwner ?? {})[e.surface]
      if (!owner) continue
      const cited = (e.invariants ?? []).filter((ref) => invariantIds.has(ref))
      const homes = []
      let unknown = false
      for (const ref of cited) {
        const family = ref.split('-')[0]
        const doc = familyDocs.get(family)
        if (doc) homes.push(doc)
        else {
          unknown = true
          v.push(`demand ${key}: invariant ${ref} belongs to family ${family}, which invariant-families.json does not claim`)
        }
      }
      if (unknown) continue
      const mismatch = homes.length > 0 && homes.every((doc) => doc !== owner)
      const declared = 'ownerMismatch' in e
      if (mismatch && !declared) {
        v.push(
          `demand ${key}: surface "${e.surface}" is owned by ${owner} and every cited invariant lives elsewhere ` +
            `(${[...new Set(homes)].join(', ')}). Declare ownerMismatch with a reason, or cite the owner's invariant`
        )
      } else if (mismatch && !String(e.ownerMismatch ?? '').trim()) {
        v.push(`demand ${key}: ownerMismatch is declared with no reason, which is a suppression nobody had to justify`)
      } else if (!mismatch && declared) {
        v.push(`demand ${key}: declares ownerMismatch, but the mismatch no longer exists. Remove the declaration`)
      }
    }
  }
  const absent = Object.values(entries).filter((e) => e.verdict === 'absent').length
  const ceiling = map.absentCeiling
  if (typeof ceiling !== 'number') v.push('the map declares no absentCeiling')
  else if (absent > ceiling) {
    v.push(`${absent} demands are absent, above the declared ceiling of ${ceiling}. Raise it on purpose or close one`)
  }
  return { violations: v, absent, ceiling }
}

function selfTest() {
  // QQQ-01 is in the invariant set and QQQ is in no family: the fixture for a families file that has
  // fallen behind the bundle. EGR-01 lives in a document that owns no surface of this fixture, which is
  // what the owner and closer cases plant.
  const base = {
    demandIds: new Set([1, 2]),
    invariantIds: new Set(['ABI-01', 'EGR-01', 'QQQ-01']),
    familyDocs: new Map([['ABI', '03-abi.md'], ['EGR', '15-egress.md']]),
    map: {
      absentCeiling: 1,
      _surfaceOwner: { abi: '03-abi.md' },
      demands: {
        1: { verdict: 'closed', invariants: ['ABI-01'], note: '', surface: 'abi' },
        2: { verdict: 'absent', invariants: [], note: 'nothing covers it', surface: 'abi' },
      },
    },
  }
  const clone = () => JSON.parse(JSON.stringify(base.map))
  const cases = [
    ['a clean map passes', base, 0],
    [
      'a dropped demand fails',
      { ...base, map: (() => { const m = clone(); delete m.demands['2']; return m })() },
      1,
    ],
    [
      'a stale entry fails',
      { ...base, map: (() => { const m = clone(); m.demands['99'] = { verdict: 'partial', invariants: [], note: 'x', surface: 'abi' }; return m })() },
      1,
    ],
    [
      'closure by a phantom invariant fails',
      { ...base, map: (() => { const m = clone(); m.demands['2'] = { verdict: 'closed', invariants: ['ZZZ-99'], note: '', surface: 'abi' }; return m })() },
      1,
    ],
    [
      'closure by nothing fails',
      { ...base, map: (() => { const m = clone(); m.demands['2'] = { verdict: 'closed', invariants: [], note: '', surface: 'abi' }; return m })() },
      1,
    ],
    [
      'an unknown verdict fails',
      { ...base, map: (() => { const m = clone(); m.demands['2'].verdict = 'probably'; return m })() },
      1,
    ],
    [
      'an open demand with no note fails',
      { ...base, map: (() => { const m = clone(); m.demands['2'].note = '   '; return m })() },
      1,
    ],
    [
      'an absent count over the ceiling fails',
      { ...base, map: (() => { const m = clone(); m.absentCeiling = 0; return m })() },
      1,
    ],
    [
      'a missing ceiling fails',
      { ...base, map: (() => { const m = clone(); delete m.absentCeiling; return m })() },
      1,
    ],
    [
      'an entry with no surface fails',
      { ...base, map: (() => { const m = clone(); delete m.demands['2'].surface; return m })() },
      1,
    ],
    [
      'a surface with no owning document fails',
      { ...base, map: (() => { const m = clone(); m.demands['2'].surface = 'nowhere'; return m })() },
      1,
    ],
    [
      'an unreadable ledger row fails rather than being skipped',
      { ...base, malformed: ['row starting "| 9 |..." split into 5 cells, not 7'] },
      1,
    ],
    [
      'an owner and closer mismatch nobody declared fails',
      { ...base, map: (() => { const m = clone(); m.demands['2'] = { verdict: 'partial', invariants: ['EGR-01'], note: 'x', surface: 'abi' }; return m })() },
      1,
    ],
    [
      'a declared mismatch that no longer exists fails',
      { ...base, map: (() => { const m = clone(); m.demands['1'].ownerMismatch = 'a reason that has outlived its mismatch'; return m })() },
      1,
    ],
    [
      'a declared mismatch with an empty reason fails',
      { ...base, map: (() => { const m = clone(); m.demands['2'] = { verdict: 'partial', invariants: ['EGR-01'], note: 'x', surface: 'abi', ownerMismatch: '   ' }; return m })() },
      1,
    ],
    [
      'null mutant: a declared mismatch with a reason passes',
      { ...base, map: (() => { const m = clone(); m.demands['2'] = { verdict: 'partial', invariants: ['EGR-01'], note: 'x', surface: 'abi', ownerMismatch: 'the vocabulary lives beside the fetch it cuts short' }; return m })() },
      0,
    ],
    // The rule is EVERY closer elsewhere, not SOME: a row with one closer at home and one abroad is
    // not a mismatch and owes no declaration. Without this case `every` mutates to `some` unseen,
    // which the panel of 2026-09-15 showed with every other case green.
    [
      'null mutant: one closer at home beside one elsewhere is not a mismatch',
      { ...base, map: (() => { const m = clone(); m.demands['2'] = { verdict: 'partial', invariants: ['ABI-01', 'EGR-01'], note: 'x', surface: 'abi' }; return m })() },
      0,
    ],
    [
      'an invariant whose family the families file does not claim fails',
      { ...base, map: (() => { const m = clone(); m.demands['2'] = { verdict: 'closed', invariants: ['QQQ-01'], note: '', surface: 'abi' }; return m })() },
      1,
    ],
    [
      'a missing family map fails once and stops',
      { ...base, familyDocs: undefined },
      1,
    ],
  ]
  let bad = 0
  for (const [name, input, expected] of cases) {
    const got = validate(input).violations.length
    // EXACT, not `>=`. A case that goes red for a reason other than the one it plants is a case
    // that stops testing its own rule the day an unrelated rule starts firing on the fixture,
    // which is what happened here the first time the surface rule landed.
    const ok = got === expected
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}  (violations: ${got})`)
  }
  // The splitter's own case, which is the bug this file was written after hitting.
  const cells = splitRow('| 13 | A `settle()` outcome that says `-1` \\| not `0` | AI | anchor | absent | 2 | Additive |')
  const ok = cells.length === 7
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'}  a pipe inside a code span does not shift the columns (cells: ${cells.length})`)
  process.exit(bad === 0 ? 0 : 1)
}

// Guarded, because this module exports helpers that its own self-test and other tools import, and
// an unguarded body means importing one gate silently runs a whole gate pass with whatever argv the
// importer happens to carry. Found on 2026-09-19 when a script that imported parseDeclared printed
// this gate's report instead of its own. The body below is unchanged and deliberately not
// re-indented, so the diff is this comment plus two lines.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
if (process.argv.includes('--self-test')) selfTest()

const { demands, malformed } = parseDemands(readFileSync(DEMANDS, 'utf8'))
const docs = readdirSync(DIR)
  .filter((f) => /^\d\d-.*\.md$/.test(f))
  .sort()
  .map((f) => [f, readFileSync(join(DIR, f), 'utf8')])
const invariantIds = parseInvariants(docs)
const map = JSON.parse(readFileSync(join(DIR, 'demand-coverage.map.json'), 'utf8'))
const familyDocs = new Map(
  JSON.parse(readFileSync(FAMILIES, 'utf8')).families.map((f) => [f.code, f.document])
)

const { violations, absent, ceiling } = validate({
  demandIds: new Set(demands.keys()),
  invariantIds,
  map,
  malformed,
  familyDocs,
})

const tally = { closed: 0, partial: 0, absent: 0, declined: 0 }
for (const e of Object.values(map.demands)) tally[e.verdict] = (tally[e.verdict] ?? 0) + 1

const MARK = { closed: 'closed', partial: '**partial**', absent: '**OPEN**', declined: 'declined' }
const lines = []
lines.push('# DEMAND COVERAGE: the 68 asks, and which sol invariant answers each')
lines.push('')
lines.push('**Generated by `build-demand-coverage.mjs`. Do not edit by hand.**')
lines.push('')
lines.push(
  `${demands.size} demands from \`design/core-readiness/DEMANDS.md\`. ` +
    `${tally.closed} closed, ${tally.partial} partial, ${tally.absent} open, ${tally.declined} declined.`
)
lines.push('')
lines.push('A demand is `closed` only when it names an invariant this bundle actually contains, by')
lines.push('document and ID. A name that resolves to nothing fails the run rather than passing as a')
lines.push('green row, which is the difference between this gate and one that checks a defect id was')
lines.push('mentioned somewhere.')
lines.push('')
lines.push('## The ledger')
lines.push('')
lines.push('| # | Demanded by | Ask | Ledger status | Verdict | Closed by |')
lines.push('|---|---|---|---|---|---|')
for (const id of [...demands.keys()].sort((a, b) => a - b)) {
  const d = demands.get(id)
  const e = map.demands[String(id)]
  const refs = (e.invariants ?? []).map((r) => `\`${r.replace('.md', '')}\``).join(', ')
  const ask = (d.blocks ? '**[BLOCKS]** ' : '') + d.what.replace(/^\[BLOCKS EXECUTION\]\s*/, '')
  lines.push(
    `| ${id} | ${d.by} | ${ask.slice(0, 150)} | ${d.status.slice(0, 60)} | ${MARK[e.verdict]} | ${refs || '-'} |`
  )
}
lines.push('')
lines.push('## The open ones, grouped by the surface that has to adopt them')
lines.push('')
lines.push('The grouping is derived from each entry\'s `surface` field and the `_surfaceOwner` map, so')
lines.push('the count in a document\'s prose cannot drift from the count in this table.')
lines.push('')
const bySurface = new Map()
for (const id of [...demands.keys()].sort((a, b) => a - b)) {
  const e = map.demands[String(id)]
  if (e.verdict !== 'absent') continue
  if (!bySurface.has(e.surface)) bySurface.set(e.surface, [])
  bySurface.get(e.surface).push(id)
}
const ordered = [...bySurface.entries()].sort((a, b) => b[1].length - a[1].length)
lines.push('| Surface | Open | Owning document | Rows |')
lines.push('|---|---|---|---|')
for (const [surface, ids] of ordered) {
  const owner = (map._surfaceOwner ?? {})[surface] ?? '**unowned**'
  lines.push(`| ${surface} | ${ids.length} | \`${owner}\` | ${ids.join(', ')} |`)
}
lines.push('')
for (const [surface, ids] of ordered) {
  lines.push(`### ${surface} (${ids.length})`)
  lines.push('')
  for (const id of ids) {
    lines.push(`**${id}. ${demands.get(id).what.slice(0, 120)}**`)
    lines.push('')
    lines.push(map.demands[String(id)].note)
    lines.push('')
  }
}
lines.push('## Partial, which is worse than open because it reads as covered')
lines.push('')
for (const id of [...demands.keys()].sort((a, b) => a - b)) {
  const e = map.demands[String(id)]
  if (e.verdict !== 'partial') continue
  lines.push(`- **${id}** (${(e.invariants ?? []).join(', ') || 'no invariant'}): ${e.note}`)
}
lines.push('')
lines.push('## Declined, with the destination')
lines.push('')
for (const id of [...demands.keys()].sort((a, b) => a - b)) {
  const e = map.demands[String(id)]
  if (e.verdict !== 'declined') continue
  lines.push(`- **${id}**: ${e.note}`)
}
lines.push('')
lines.push('## Owner and closer disagree, and the map says why')
lines.push('')
lines.push('A row lands here when no invariant it cites lives in the document that owns its surface. The')
lines.push('gate refuses an undeclared one and a declared one that has since been fixed, so this list is')
lines.push('complete and every entry was written on purpose. Whether the reason holds is a reading.')
lines.push('')
for (const id of [...demands.keys()].sort((a, b) => a - b)) {
  const e = map.demands[String(id)]
  if (!('ownerMismatch' in e)) continue
  const owner = (map._surfaceOwner ?? {})[e.surface]
  const homes = [...new Set((e.invariants ?? []).map((r) => familyDocs.get(r.split('-')[0])).filter(Boolean))]
  lines.push(
    `- **${id}** (${(e.invariants ?? []).join(', ')} in ${homes.map((d) => `\`${d}\``).join(', ')}; ` +
      `surface \`${e.surface}\` owned by \`${owner}\`): ${e.ownerMismatch}`
  )
}
lines.push('')
lines.push('## Closed rows that carry a note')
lines.push('')
lines.push('A closed row prints no note in the table above, and row 48 stayed PARTIAL for that reason alone:')
lines.push('its mode waited on a consumer, and a closed row would have hidden the contingency in the only table')
lines.push('anyone reads. It closed on 2026-11-20 when the consumer landed, and it is in the list below rather')
lines.push('than silent, which is what this section is for. The rows here are closed and carry a note anyway,')
lines.push('written when a verdict was re-read and kept or promoted, so the re-reading is a line a reviewer')
lines.push("reads rather than a field only the map's author sees.")
lines.push('')
for (const id of [...demands.keys()].sort((a, b) => a - b)) {
  const e = map.demands[String(id)]
  if (e.verdict !== 'closed' || !(e.note ?? '').trim()) continue
  lines.push(`- **${id}** (${(e.invariants ?? []).join(', ')}): ${e.note}`)
}
lines.push('')
// `--check` compares and never writes, for the reason build-invariants.mjs carries in full: writing
// unconditionally made the documented read-only gate regenerate its own subject before judging it.
const rendered = lines.join('\n')
const out = join(DIR, 'DEMAND-COVERAGE.md')
if (process.argv.includes('--check')) {
  const current = existsSync(out) ? readFileSync(out, 'utf8') : ''
  if (current !== rendered) {
    violations.push('DEMAND-COVERAGE.md does not match its sources. Regenerate it without --check.')
  }
} else {
  writeFileSync(out, rendered)
}

console.log(
  `demandas: ${demands.size}   cerradas: ${tally.closed}   parciales: ${tally.partial}   ` +
    `abiertas: ${tally.absent} (techo ${ceiling})   declinadas: ${tally.declined}`
)
console.log(`invariantes visibles en el bundle: ${invariantIds.size}`)
console.log(`desajustes declarados entre propietario y cerrador: ${Object.values(map.demands).filter((e) => 'ownerMismatch' in e).length}`)
for (const x of violations) console.log(`VIOLACION  ${x}`)
process.exitCode = violations.length > 0 ? 1 : 0
}
