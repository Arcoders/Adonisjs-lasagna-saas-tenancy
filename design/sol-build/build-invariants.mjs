/**
 * Generates INVARIANTS.md: every invariant in the bundle, where it lives to the line, which fields
 * the section template requires that it carries, and which it does not.
 *
 * This parses the invariant BLOCKS, not the document names. The AI bundle's crosswalk gate exists
 * because a coverage table that maps a claim to a document *name* never notices that the document
 * lost the claim: two documents there had dropped an entire invariant while the table stayed green.
 *
 * WHAT THIS FILE GOT WRONG FOR ITS FIRST 114 ROWS, AND HOW. The previous version reported
 * `Complete: yes` for all 114, and two of its five checks were satisfied by the wrong field. Its
 * mutant test matched the Mutant label OR the "Additive or breaking" label, and its posture test
 * matched the "Fail posture" label OR that same "Additive or breaking" label, so a block carrying
 * only the additive verdict scored a mutant and a posture it did not have. Measured against the
 * blocks: six invariants had no Mutant field at all and two had no Fail posture field, and every one
 * of them read complete. Its inexpressibility test alternated on "becomes inexpressible" and on the
 * prefix "Why this", "Why it" or "Why the", so any field opening "Why the ..." satisfied it,
 * including "Why the ordering matters". And the Guard field is the seventh field of the section
 * template and was never checked at all: 50 blocks lack it.
 *
 * That is the same inert-guard shape this bundle exists to delete, committed by the bundle's own
 * instrument, and it is why every field here now has one regex that tests that field and nothing
 * else.
 *
 * THE DEBT IS NAMED, NOT COUNTED. `invariant-debt.json` lists, by ID, every block that is missing a
 * required field today. A block missing a field it is not listed for fails the run, so a new
 * invariant cannot be written incomplete. A block listed for a field it now carries ALSO fails, so
 * the list cannot go stale and cannot be a place to park a swap: closing a debt means deleting its
 * line. A count would have let one invariant lose its mutant while another gained one, with the
 * total unmoved.
 *
 * Run:  node design/sol-build/build-invariants.mjs
 * Test: node design/sol-build/build-invariants.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'design/sol-build'
const DEBT = 'design/sol-build/invariant-debt.json'
const FAMILIES = 'design/invariant-families.json'

/** An invariant opening. The same shape the other three gates parse, so the four cannot disagree. */
export const OPENER = /^\*\*([A-Z]{3}-\d{2})\.\s+([^*]+?)\*\*/gm

/**
 * The fields the section template in `00-foundation.md` requires of every invariant, each with one
 * regex that tests that field and nothing else.
 *
 * `deferrable` marks the fields that describe the MECHANISM. An invariant recorded on one surface
 * and mechanised on another writes `*Mechanism.* See `<doc>.md``, and the fields that belong with
 * the mechanism travel with it. `check-crossrefs.mjs` then requires the target to answer by name
 * with an `*Answers.*` line, so a deferral is a pointer that has been followed rather than a pointer
 * somebody has to follow and hope. `altitude` and `verdict` are not deferrable: what an invariant
 * replaces, and whether it breaks callers, are facts about this invariant wherever its mechanism
 * lives.
 */
export const FIELDS = [
  { name: 'altitude', re: /^\*Altitude\.\*/m, deferrable: false },
  { name: 'mechanism', re: /^\*Mechanism\.\*/m, deferrable: false },
  {
    name: 'inexpressible',
    // Either the pattern has no spelling, or the block says out loud that the mechanism only makes
    // the bug less likely. `00-foundation.md` requires the second to be said in those words, so
    // saying it satisfies the field. A silent absence is neither and stays red.
    re: /^\*(?:Why [^*]*inexpressible|Why this is [^*]*(?:weak|partial)|Why it holds|Honest limit)[^*]*\.\*/m,
    deferrable: true,
  },
  { name: 'posture', re: /^\*Fail posture\.\*/m, deferrable: true },
  { name: 'mutant', re: /^\*Mutant\.\*/m, deferrable: true },
  { name: 'guard', re: /^\*Guard\.\*/m, deferrable: true },
  { name: 'verdict', re: /^\*Additive or breaking\.\*/m, deferrable: false },
]

/** A mechanism deferred to another document in this bundle. */
export const DEFER = /^\*Mechanism\.\*\s*See `(\d\d-[a-z0-9-]+\.md)`/m

/** Where the invariant's mechanism lives once there is code. `23-invariant-anchors.md` owns this. */
export const ANCHORS = /^\*Anchors\.\*/m

/** Every invariant block, with the line its opener sits on, which is the address a reader needs. */
export function parse(docs) {
  const blocks = []
  for (const [doc, text] of docs) {
    const opens = [...text.matchAll(OPENER)]
    for (let i = 0; i < opens.length; i++) {
      const start = opens[i].index
      const end = i + 1 < opens.length ? opens[i + 1].index : text.length
      const body = text.slice(start, end)
      blocks.push({
        id: opens[i][1],
        doc,
        line: text.slice(0, start).split('\n').length,
        statement: opens[i][2].trim().replace(/\s+/g, ' '),
        deferred: DEFER.test(body),
        anchored: ANCHORS.test(body),
        missing: FIELDS.filter((f) => !f.re.test(body) && !(f.deferrable && DEFER.test(body))).map((f) => f.name),
        verdict: /^\*Additive or breaking\.\*\s*\*{0,2}(Breaking|breaking)/m.test(body)
          ? 'breaking'
          : /^\*Additive or breaking\.\*\s*\*{0,2}(Additive|additive)/m.test(body)
            ? 'additive'
            : /^\*Additive or breaking\.\*\s*\*{0,2}Neither/m.test(body)
              ? 'neither'
              : '?',
        posture: (() => {
          const closed = /[Ff]ail-closed/.test(body)
          const open = /[Ff]ail-open/.test(body)
          return closed && open ? 'both' : closed ? 'closed' : open ? 'open' : 'other'
        })(),
      })
    }
  }
  return blocks
}

/**
 * The gate. Pure over its inputs so `--self-test` plants each violation against a patched input
 * rather than against the filesystem, which is `19-verification.md`'s VRF-02.
 */
export function validate({ blocks, debt }) {
  const v = []
  const byId = new Map(blocks.map((b) => [b.id, b]))
  const owed = debt.missingFields ?? {}

  // @sol-invariant ANC-03 scan
  for (const f of FIELDS) {
    const listed = new Set(owed[f.name] ?? [])
    for (const id of listed) {
      if (!byId.has(id)) v.push(`invariant-debt.json lists ${id} under ${f.name}, and no such invariant exists`)
      else if (!byId.get(id).missing.includes(f.name)) {
        v.push(`invariant-debt.json still lists ${id} under ${f.name}, which it now carries. Delete the line`)
      }
    }
    for (const b of blocks) {
      if (b.missing.includes(f.name) && !listed.has(b.id)) {
        v.push(`${b.doc}:${b.line}  ${b.id} has no ${f.name}, and is not declared debt`)
      }
    }
  }

  // @sol-invariant-end ANC-03

  // @sol-invariant ANC-07 scan
  const anchored = blocks.filter((b) => b.anchored).length
  const floor = debt.anchorFloor
  if (typeof floor !== 'number') v.push('invariant-debt.json declares no anchorFloor')
  else if (anchored < floor) {
    v.push(`${anchored} invariants declare anchors, below the floor of ${floor}. A floor never falls`)
  }
  // @sol-invariant-end ANC-07
  return { violations: v, anchored, floor }
}

function render(blocks, families, r) {
  const byFam = new Map()
  for (const b of blocks) {
    const fam = b.id.slice(0, 3)
    if (!byFam.has(fam)) byFam.set(fam, [])
    byFam.get(fam).push(b)
  }
  const breaking = blocks.filter((b) => b.verdict === 'breaking')
  const L = []
  L.push('# INVARIANTS: every claim the bundle makes, where it lives, and what it is missing')
  L.push('')
  L.push('**Generated by `build-invariants.mjs`. Do not edit by hand.**')
  L.push('')
  L.push(`${blocks.length} invariants in ${byFam.size} families across ${new Set(blocks.map((b) => b.doc)).size} documents. ${breaking.length} are breaking.`)
  L.push('')
  L.push('An ID is `<FAMILY>-<NN>`. The family is claimed once in `design/invariant-families.json` and')
  L.push('is unique across the whole repository, so the bare ID is an address: `grep -rn ISO-09 design/`')
  L.push('finds the block and every reference to it, and `grep -r ISO- design/` finds the domain.')
  L.push('')
  L.push('The Complete column checks the BODY of each block against the section template in')
  L.push('`00-foundation.md`, with one regex per field that tests that field and nothing else. A')
  L.push('document can lose an invariant, or an invariant can lose its mutant, without any table that')
  L.push('keys on document names noticing.')
  L.push('')
  L.push('## Where each family lives')
  L.push('')
  L.push('| Family | Domain | Document | Count | Breaking | Anchored |')
  L.push('|---|---|---|---|---|---|')
  for (const f of families) {
    const rows = byFam.get(f.code) ?? []
    if (rows.length === 0) continue
    L.push(
      `| \`${f.code}\` | ${f.domain} | \`${f.document}\` | ${rows.length} | ${rows.filter((b) => b.verdict === 'breaking').length} | ${rows.filter((b) => b.anchored).length} |`
    )
  }
  L.push('')
  L.push('## The ledger')
  L.push('')
  L.push('| ID | Where | Statement | Change | Posture | Complete |')
  L.push('|---|---|---|---|---|---|')
  for (const b of blocks) {
    const complete = b.missing.length === 0 ? (b.deferred ? 'deferred' : 'yes') : '**no: ' + b.missing.join(', ') + '**'
    L.push(`| \`${b.id}\` | \`${b.doc}:${b.line}\` | ${b.statement} | ${b.verdict} | ${b.posture} | ${complete} |`)
  }
  L.push('')
  L.push('## Breaking changes, which is the migration')
  L.push('')
  for (const b of breaking) L.push(`- \`${b.id}\` (\`${b.doc}:${b.line}\`): ${b.statement}`)
  L.push('')
  L.push('## The debt')
  L.push('')
  L.push('Fields the section template requires that a block does not carry. Every entry is declared by')
  L.push('ID in `invariant-debt.json`; an undeclared gap fails the run, and a declared gap that has')
  L.push('since been filled fails the run too, so this list can only shrink.')
  L.push('')
  L.push('| Field | Owed by |')
  L.push('|---|---|')
  for (const f of FIELDS) {
    const ids = blocks.filter((b) => b.missing.includes(f.name)).map((b) => '`' + b.id + '`')
    if (ids.length) L.push(`| ${f.name} | **${ids.length}**: ${ids.join(', ')} |`)
  }
  L.push('')
  L.push(`Anchors declared: **${r.anchored}** of ${blocks.length}, against a floor of ${r.floor} that never falls.`)
  L.push('`23-invariant-anchors.md` owns what an anchor is and when an invariant must carry one.')
  L.push('')
  return L.join('\n')
}

function selfTest() {
  const full = [
    '**AAA-01. A claim.**',
    '',
    '*Altitude.* x',
    '*Mechanism.* x',
    '*Why the pattern becomes inexpressible.* x',
    '*Fail posture.* Fail-closed.',
    '*Mutant.* x',
    '*Guard.* x',
    '*Additive or breaking.* Additive.',
    '',
  ].join('\n')
  const mk = (text) => parse(new Map([['a.md', text]]))
  const debt = { missingFields: {}, anchorFloor: 0 }
  const cases = [
    ['a complete block passes', { blocks: mk(full), debt }, 0],
    ['a block with no mutant fails', { blocks: mk(full.replace('*Mutant.* x\n', '')), debt }, 1],
    [
      'the additive verdict does NOT satisfy the mutant, which is the old bug',
      { blocks: mk(full.replace('*Mutant.* x\n', '')), debt },
      1,
    ],
    ['a block with no posture fails', { blocks: mk(full.replace('*Fail posture.* Fail-closed.\n', '')), debt }, 1],
    ['a block with no guard fails', { blocks: mk(full.replace('*Guard.* x\n', '')), debt }, 1],
    [
      '"Why the ordering matters" does NOT satisfy inexpressibility',
      { blocks: mk(full.replace('*Why the pattern becomes inexpressible.* x', '*Why the ordering matters.* x')), debt },
      1,
    ],
    [
      'an honest weakness DOES satisfy inexpressibility',
      { blocks: mk(full.replace('*Why the pattern becomes inexpressible.* x', '*Why this is honestly weak.* x')), debt },
      0,
    ],
    [
      'a declared debt passes',
      { blocks: mk(full.replace('*Guard.* x\n', '')), debt: { missingFields: { guard: ['AAA-01'] }, anchorFloor: 0 } },
      0,
    ],
    [
      'a debt that has been paid fails until the line is deleted',
      { blocks: mk(full), debt: { missingFields: { guard: ['AAA-01'] }, anchorFloor: 0 } },
      1,
    ],
    [
      'a debt for an invariant that does not exist fails',
      { blocks: mk(full), debt: { missingFields: { guard: ['ZZZ-99'] }, anchorFloor: 0 } },
      1,
    ],
    [
      'a deferred mechanism excuses the mechanism fields and not the verdict',
      {
        blocks: mk(
          ['**AAA-01. A claim.**', '', '*Altitude.* x', '*Mechanism.* See `10-platform.md`', ''].join('\n')
        ),
        debt,
      },
      1,
    ],
    [
      'the anchor floor never falls',
      { blocks: mk(full), debt: { missingFields: {}, anchorFloor: 1 } },
      1,
    ],
  ]
  let bad = 0
  for (const [name, input, want] of cases) {
    const { violations } = validate(input)
    const ok = violations.length === want
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${name}  (violaciones: ${violations.length}, esperadas: ${want})`)
    if (!ok) for (const x of violations) console.log(`        ${x}`)
  }
  process.exitCode = bad > 0 ? 1 : 0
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
if (process.argv.includes('--self-test')) {
  selfTest()
} else {
  const docs = new Map(
    readdirSync(DIR)
      .filter((f) => /^\d\d-.*\.md$/.test(f))
      .sort()
      .map((f) => [f, readFileSync(join(DIR, f), 'utf8')])
  )
  const debt = JSON.parse(readFileSync(DEBT, 'utf8'))
  const families = JSON.parse(readFileSync(FAMILIES, 'utf8')).families
  const blocks = parse(docs)
  const r = validate({ blocks, debt })
  // `--check` compares and never writes. It used to write unconditionally and never read the flag,
  // so the command `CLAUDE.md` documents as a read-only gate regenerated the very file it was meant
  // to verify, and could not fail on drift. A gate that repairs its subject before judging it is not
  // a gate, and this one had been green since it was written for that reason rather than any other.
  const rendered = render(blocks, families, r)
  const out = join(DIR, 'INVARIANTS.md')
  if (process.argv.includes('--check')) {
    const current = existsSync(out) ? readFileSync(out, 'utf8') : ''
    if (current !== rendered) {
      r.violations.push('INVARIANTS.md does not match its sources. Regenerate it without --check.')
    }
  } else {
    writeFileSync(out, rendered)
  }

  const breaking = blocks.filter((b) => b.verdict === 'breaking').length
  console.log(
    `invariantes: ${blocks.length}   rompedores: ${breaking}   con ancla: ${r.anchored}/${blocks.length} (suelo ${r.floor})`
  )
  for (const f of FIELDS) {
    const n = blocks.filter((b) => b.missing.includes(f.name)).length
    if (n) console.log(`  deuda declarada: ${String(n).padStart(3)}  sin ${f.name}`)
  }
  for (const x of r.violations) console.log(`VIOLACION  ${x}`)
  process.exitCode = r.violations.length > 0 ? 1 : 0
}
}
