#!/usr/bin/env node
/**
 * check-traceability.mjs — the gate over this design bundle's coverage claim.
 *
 * This bundle was split out of two Spanish plan files totalling 3.051 lines. A sentence
 * saying "nothing was lost" is worth nothing, so TRACEABILITY.md states the claim as five
 * tables and this script measures them:
 *
 *   1. the line ranges TILE both sources exactly — no gap, no overlap
 *   2. every document the ledger names exists on disk
 *   2b. every document is either claimed by a range or declared derived — never neither, never both
 *   3. every load-bearing identifier survived, in the doc the ledger assigns it
 *   4. every pinned count equals the rows of the table it counts
 *
 * Check 4 is the mechanism of packages/ai/tests/@architecture/docs/ai_doc_counts_documented.spec.ts,
 * which exists in this repo because an invariant table drifted for a whole wave and no gate
 * could see it.
 *
 * It prints how much it walked. A gate that cannot say how much it looked at cannot say it
 * looked: an empty run reads exactly like a clean one otherwise.
 *
 * Sources: --sources=<dir>, or CONTO_DESIGN_SOURCES, else ~/.claude/plans. If they cannot be
 * read this FAILS rather than skipping — a coverage check that cannot see the source cannot
 * claim coverage.
 */

import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const HERE = dirname(fileURLToPath(import.meta.url))
const LEDGER = join(HERE, 'TRACEABILITY.md')

const SOURCE_FILES = {
  P1: 'el-satelite-billing-quiero-peppy-lemon.md',
  P2: 'okay-cerrar-los-puntos-vast-popcorn.md',
}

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
const argv = process.argv.slice(2)
const has = (flag) => argv.includes(flag)
const valueOf = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : undefined
}

/* ------------------------------------------------------------------ parsing */

/** The text between the start and end markers for one id. */
function blockOf(text, id) {
  const start = text.indexOf(`<!-- count:${id} start -->`)
  const end = text.indexOf(`<!-- count:${id} end -->`)
  if (start === -1 || end === -1 || end < start) return null
  return text.slice(start, end)
}

const isTableLine = (l) => l.trim().startsWith('|')
const isSeparator = (l) => /^\|[\s:|-]+\|\s*$/.test(l.trim())

/**
 * Data rows of every markdown table in a block: table lines, minus separators, minus the
 * header line sitting directly above each separator. Handles several sub-tables in one
 * block unchanged, which is what makes the 37 catastrophes count across their six.
 */
function dataRows(block) {
  const lines = block.split('\n')
  const skip = new Set()
  lines.forEach((l, i) => {
    if (isSeparator(l)) {
      skip.add(i)
      if (i > 0 && isTableLine(lines[i - 1])) skip.add(i - 1)
    }
  })
  return lines
    .map((l, i) => ({ l, i }))
    .filter(({ l, i }) => isTableLine(l) && !skip.has(i))
    .map(({ l }) => l)
}

/** Split a row into trimmed cells, honouring an escaped pipe as content. */
function cells(row) {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|\s*$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim())
}

const backticked = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1])
const firstBackticked = (cell) => backticked(cell)[0]

/* ------------------------------------------------------------------- checks */

function parseLedger(ledgerText) {
  const need = (id) => {
    const b = blockOf(ledgerText, id)
    if (!b) throw new Error(`TRACEABILITY.md has no ${id} marker block`)
    return b
  }

  const documents = dataRows(need('documents'))
    .map((r) => firstBackticked(cells(r)[0]))
    .filter(Boolean)

  const coverage = dataRows(need('coverage')).map((r) => {
    const c = cells(r)
    const [from, to] = c[1].split(/[–-]/).map((n) => Number.parseInt(n.trim(), 10))
    return { source: c[0], from, to, doc: firstBackticked(c[2]), what: c[3] }
  })

  const identifiers = dataRows(need('identifiers')).flatMap((r) => {
    const c = cells(r)
    const doc = firstBackticked(c[2])
    return backticked(c[1]).map((id) => ({ id, doc, family: c[0] }))
  })

  const derived = dataRows(need('derived'))
    .map((r) => firstBackticked(cells(r)[0]))
    .filter(Boolean)

  const counts = dataRows(need('counts')).map((r) => {
    const c = cells(r)
    return {
      id: firstBackticked(c[0]),
      what: c[1],
      expected: Number.parseInt(c[2], 10),
      doc: firstBackticked(c[3]),
      kind: firstBackticked(c[4]),
    }
  })

  return { documents, coverage, identifiers, counts, derived }
}

/** Check 1: the ranges tile each source exactly. */
function checkTiling(coverage, sourceLines, fail) {
  let walked = 0
  for (const [key, total] of Object.entries(sourceLines)) {
    const ranges = coverage.filter((r) => r.source === key).sort((a, b) => a.from - b.from)
    if (ranges.length === 0) {
      fail(`coverage: no ranges claim ${key} at all`)
      continue
    }
    if (ranges[0].from !== 1) fail(`coverage: ${key} starts at line ${ranges[0].from}, not 1`)
    for (let i = 1; i < ranges.length; i++) {
      const prev = ranges[i - 1]
      const cur = ranges[i]
      if (cur.from === prev.to + 1) continue
      if (cur.from <= prev.to) {
        const upto = Math.min(prev.to, cur.to)
        fail(`coverage: ${key} overlap — ${prev.from}-${prev.to} and ${cur.from}-${cur.to} both claim ${cur.from}-${upto}`)
      } else {
        fail(`coverage: ${key} gap — nothing claims lines ${prev.to + 1}-${cur.from - 1} (after "${prev.what}")`)
      }
    }
    const last = ranges[ranges.length - 1]
    if (last.to !== total) {
      fail(`coverage: ${key} ends at line ${last.to} but the file has ${total} lines`)
    }
    walked += Math.min(last.to, total)
  }
  return walked
}

/**
 * Check 2b: every document is either CLAIMED by a source range or DECLARED derived.
 *
 * A cross-cutting view that carries no split material is legitimate, but it has to say so:
 * a doc that is neither claimed nor declared is an orphan, and an orphan is exactly how
 * material enters a corpus that nothing measures. Declaring one that also claims a range is
 * the opposite error and equally wrong: it cannot be both.
 */
function checkProvenance(documents, coverage, derived, fail) {
  const claimed = new Set(coverage.map((r) => r.doc))
  const declared = new Set(derived)
  for (const doc of documents) {
    const isClaimed = claimed.has(doc)
    const isDerived = declared.has(doc)
    if (!isClaimed && !isDerived) {
      fail(`provenance: ${doc} is an orphan — it claims no source range and is not declared derived`)
    } else if (isClaimed && isDerived) {
      fail(`provenance: ${doc} both claims a source range and is declared derived; it cannot be both`)
    }
  }
  for (const doc of derived) {
    if (!documents.includes(doc)) {
      fail(`provenance: ${doc} is declared derived but is not in the documents table`)
    }
  }
  return documents.length
}

/** Check 2: every document exists. */
function checkDocuments(documents, fail) {
  for (const doc of documents) {
    if (!existsSync(join(HERE, doc))) fail(`document missing: ${doc}`)
  }
  return documents.length
}

/** Check 3: every identifier appears in the doc the ledger assigns it. */
function checkIdentifiers(identifiers, docText, fail) {
  for (const { id, doc, family } of identifiers) {
    const text = docText(doc)
    if (text === null) {
      fail(`identifier ${id}: target doc ${doc} does not exist`)
      continue
    }
    const re = new RegExp(`\\b${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
    if (!re.test(text)) fail(`identifier ${id} (${family}) is absent from ${doc}`)
  }
  return identifiers.length
}

/** Check 4: every pinned count equals what its block actually holds. */
function checkCounts(counts, docText, fail) {
  for (const { id, expected, doc, kind, what } of counts) {
    const text = docText(doc)
    if (text === null) {
      fail(`count ${id}: target doc ${doc} does not exist`)
      continue
    }
    const block = blockOf(text, id)
    if (!block) {
      fail(`count ${id}: ${doc} has no ${id} marker block`)
      continue
    }
    let actual
    if (kind === 'item-range') {
      // Counts NUMBERING COVERAGE, not rows: a row may carry one item (`14`) or a
      // range (`14–21`). This is what lets a section reference 37 catastrophes that
      // are enumerated elsewhere instead of duplicating them into a second table
      // that would drift. Sub-items (`11b`) fold onto their number.
      const seen = new Set()
      for (const row of dataRows(block)) {
        const first = cells(row)[0].replace(/[`*]/g, '').trim()
        const m = /^(\d+)[a-z]?(?:\s*[–-]\s*(\d+)[a-z]?)?$/.exec(first)
        if (!m) continue
        const lo = Number.parseInt(m[1], 10)
        const hi = m[2] ? Number.parseInt(m[2], 10) : lo
        for (let n = lo; n <= hi; n++) seen.add(n)
      }
      const missing = []
      for (let n = 1; n <= expected; n++) if (!seen.has(n)) missing.push(n)
      const extra = [...seen].filter((n) => n > expected)
      if (missing.length) fail(`count ${id} (${what}) in ${doc}: items not covered — ${missing.join(', ')}`)
      if (extra.length) fail(`count ${id} (${what}) in ${doc}: items beyond ${expected} — ${extra.join(', ')}`)
      continue
    }
    if (kind === 'table-row') actual = dataRows(block).length
    else if (kind === 'heading') actual = (block.match(/^### /gm) || []).length
    else if (kind === 'stub-name') actual = (block.match(/`(?:\d{4}|<ts>)_[a-z0-9_]+`/g) || []).length
    else {
      fail(`count ${id}: unknown kind "${kind}"`)
      continue
    }
    if (actual !== expected) {
      fail(`count ${id} (${what}) in ${doc}: ledger says ${expected}, block holds ${actual}`)
    }
  }
  return counts.length
}

/* ------------------------------------------------- the capability graph */

/**
 * The capability model claims to be a DAG with declared dependencies. A markdown table
 * cannot claim that — it has to be walked. This walks it: every edge names a declared
 * capability, the topological sort completes, there is exactly one root, every documented
 * host profile is transitively closed, and every published file count equals the sum over
 * its closed set.
 *
 * It is deliberately the bundle-level twin of `check-conto-capability-graph.mjs`, which
 * wave 0 builds over the real `Record<ContoCapability, CapabilitySpec>`. This one proves
 * the documentation is coherent; that one will prove the code is.
 */
function checkCapabilityGraph(text, fail) {
  const lines = text.split('\n')
  const rowsUnder = (header) => {
    const i = lines.findIndex((l) => l.startsWith(header))
    if (i < 0) return []
    const out = []
    for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j++) out.push(lines[j])
    return out
  }

  const requires = new Map()
  const ownStubs = new Map()
  for (const row of rowsUnder('| Capability | Requires')) {
    const cells = row.split('|').map((c) => c.trim())
    const name = (cells[1] || '').replace(/`/g, '')
    if (!/^\w+$/.test(name)) continue
    requires.set(name, [...(cells[2] || '').matchAll(/`(\w+)`/g)].map((m) => m[1]))
    const own = (cells[4] || '').match(/^\d+/)
    ownStubs.set(name, own ? Number(own[0]) : 0)
  }

  // Anti-inert floor: a graph check that parsed nothing has not checked a graph.
  if (requires.size === 0) {
    fail('capability graph: no capabilities parsed — a gate that walks nothing proves nothing')
    return { capabilities: 0, edges: 0 }
  }

  let edges = 0
  for (const [cap, deps] of requires) {
    for (const d of deps) {
      edges++
      if (!requires.has(d)) {
        fail(`capability graph: ${cap} requires "${d}", which is not a declared capability`)
      }
    }
  }

  const temp = new Set()
  const perm = new Set()
  const visit = (n, path) => {
    if (perm.has(n)) return
    if (temp.has(n)) {
      fail(`capability graph: cycle ${[...path, n].join(' -> ')}`)
      return
    }
    temp.add(n)
    for (const d of requires.get(n) || []) visit(d, [...path, n])
    temp.delete(n)
    perm.add(n)
  }
  for (const cap of requires.keys()) visit(cap, [])

  const roots = [...requires].filter(([, d]) => d.length === 0).map(([c]) => c)
  if (roots.length !== 1) {
    fail(
      `capability graph: expected exactly one root, found ${roots.length}` +
        ` (${roots.join(', ') || 'none'}) — a second root installs against an empty schema`
    )
  }

  const closure = (c) => {
    const seen = new Set()
    const stack = [...(requires.get(c) || [])]
    while (stack.length) {
      const x = stack.pop()
      if (seen.has(x)) continue
      seen.add(x)
      stack.push(...(requires.get(x) || []))
    }
    return seen
  }

  const baseline = Number((text.match(/on top of today's (\d+)/) || [])[1])
  if (!Number.isFinite(baseline)) {
    fail("capability graph: the inventory does not state today's stub count")
  }

  // Profiles are cumulative in the document: each row adds to the one above it.
  const selection = new Set()
  let profiles = 0
  for (const row of rowsUnder('| Host profile | Capabilities')) {
    const cells = row.split('|').map((c) => c.trim())
    const capsCell = cells[2] || ''
    if (/\ball\b/.test(capsCell)) {
      for (const c of requires.keys()) selection.add(c)
    } else {
      for (const m of capsCell.matchAll(/`([^`]+)`/g)) {
        for (const tok of m[1].split(/\s+/)) {
          const n = tok.replace(/^\+/, '')
          if (requires.has(n)) selection.add(n)
        }
      }
    }
    if (selection.size === 0) continue
    profiles++
    const name = (cells[1] || '').replace(/\*/g, '').split('\u2014')[0].trim()
    for (const c of selection) {
      for (const need of closure(c)) {
        if (!selection.has(need)) {
          fail(
            `capability graph: profile "${name}" selects ${c} without ${need};` +
              ' the set is not transitively closed'
          )
        }
      }
    }
    const declared = Number(((cells[3] || '').match(/\d+/) || [])[0])
    if (Number.isFinite(declared) && Number.isFinite(baseline)) {
      let computed = baseline
      for (const c of selection) computed += ownStubs.get(c) || 0
      if (declared !== computed) {
        fail(
          `capability graph: profile "${name}" declares ${declared} files,` +
            ` its closed set holds ${computed}`
        )
      }
    }
  }
  if (profiles === 0) fail('capability graph: no host profiles parsed')

  return { capabilities: requires.size, edges }
}

/* --------------------------------------------------------------- self-test */

/**
 * The control fixture. A gate with a broken rule goes green over a file nobody read, so the
 * gate has to be shown failing on planted defects before its green means anything.
 */
/** Minimal two-table document the capability-graph control fixtures are built from. */
const CAP_FIXTURE = (capRows, profileRows) =>
  [
    '| Capability | Requires | Own tables | Own stubs | Public entry |',
    '|---|---|---|---|---|',
    capRows,
    '',
    "Totals, on top of today's 6.",
    '',
    '| Host profile | Capabilities | Files in `database/migrations` |',
    '|---|---|---|',
    profileRows,
    '',
  ].join('\n')

function selfTest() {
  const cases = [
    {
      name: 'a gap in the tiling is caught',
      run: (fail) =>
        checkTiling(
          [
            { source: 'P1', from: 1, to: 10, doc: 'a.md', what: 'first' },
            { source: 'P1', from: 21, to: 30, doc: 'b.md', what: 'second' },
          ],
          { P1: 30 },
          fail
        ),
      expect: /gap — nothing claims lines 11-20/,
    },
    {
      name: 'an overlap in the tiling is caught',
      run: (fail) =>
        checkTiling(
          [
            { source: 'P1', from: 1, to: 20, doc: 'a.md', what: 'first' },
            { source: 'P1', from: 15, to: 30, doc: 'b.md', what: 'second' },
          ],
          { P1: 30 },
          fail
        ),
      expect: /overlap/,
    },
    {
      name: 'a tiling that stops short of the file end is caught',
      run: (fail) =>
        checkTiling([{ source: 'P1', from: 1, to: 30, doc: 'a.md', what: 'only' }], { P1: 99 }, fail),
      expect: /ends at line 30 but the file has 99/,
    },
    {
      name: 'a dropped identifier is caught',
      run: (fail) =>
        checkIdentifiers(
          [{ id: 'S14', doc: 'x.md', family: 'Schema defects' }],
          () => 'this document mentions S13 and S15 but not the one between them',
          fail
        ),
      expect: /S14 .* is absent from x\.md/,
    },
    {
      name: 'a short id is not satisfied by a longer one containing it',
      run: (fail) =>
        checkIdentifiers(
          [{ id: 'C1', doc: 'x.md', family: 'Structural corrections' }],
          () => 'only C13 and C18 appear here, never the bare token',
          fail
        ),
      expect: /C1 .* is absent/,
    },
    {
      name: 'a drifted count is caught',
      run: (fail) =>
        checkCounts(
          [{ id: 'demo', expected: 3, doc: 'x.md', kind: 'table-row', what: 'rows' }],
          () => '<!-- count:demo start -->\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n<!-- count:demo end -->',
          fail
        ),
      expect: /ledger says 3, block holds 2/,
    },
    {
      name: 'a missing count block is caught',
      run: (fail) =>
        checkCounts(
          [{ id: 'demo', expected: 3, doc: 'x.md', kind: 'table-row', what: 'rows' }],
          () => 'a document with no markers at all',
          fail
        ),
      expect: /has no demo marker block/,
    },
    {
      name: 'a hole in the item numbering is caught, even when the row count looks right',
      run: (fail) =>
        checkCounts(
          [{ id: 'demo', expected: 8, doc: 'x.md', kind: 'item-range', what: 'items' }],
          () =>
            `<!-- count:demo start -->
| # | w |
|---|---|
| 1–4 | a |
| 6–8 | b |
<!-- count:demo end -->`,
          fail
        ),
      expect: /items not covered — 5/,
    },
    {
      name: 'a range covering the numbering is accepted, sub-items folded',
      run: (fail) =>
        checkCounts(
          [{ id: 'demo', expected: 8, doc: 'x.md', kind: 'item-range', what: 'items' }],
          () =>
            `<!-- count:demo start -->
| # | w |
|---|---|
| 1–4 | a |
| 5b | b |
| 5–8 | c |
<!-- count:demo end -->`,
          fail
        ),
      expect: null,
    },
    {
      name: 'an orphan document is caught',
      run: (fail) =>
        checkProvenance(['a.md', 'orphan.md'], [{ source: 'P1', from: 1, to: 9, doc: 'a.md', what: 'x' }], [], fail),
      expect: /orphan\.md is an orphan/,
    },
    {
      name: 'a document both claimed and declared derived is caught',
      run: (fail) =>
        checkProvenance(['a.md'], [{ source: 'P1', from: 1, to: 9, doc: 'a.md', what: 'x' }], ['a.md'], fail),
      expect: /cannot be both/,
    },
    {
      name: 'a missing red-team round id is caught, and RT does not collide with R',
      run: (fail) =>
        checkIdentifiers(
          [
            { id: 'RT3', doc: 'x.md', family: 'Red-team rounds' },
            { id: 'R3', doc: 'x.md', family: 'Risks' },
          ],
          () => 'this document lists R3 among the risks but never names the third round',
          fail
        ),
      expect: /RT3 .* is absent/,
    },
    {
      name: 'sub-tables in one block count together, headers excluded',
      run: (fail) =>
        checkCounts(
          [{ id: 'demo', expected: 4, doc: 'x.md', kind: 'table-row', what: 'rows' }],
          () =>
            '<!-- count:demo start -->\n**A**\n\n| h | h |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n\n**B**\n\n| h | h |\n|---|---|\n| 5 | 6 |\n| 7 | 8 |\n<!-- count:demo end -->',
          fail
        ),
      expect: null,
    },
    {
      name: 'a cycle in the capability graph is caught',
      run: (fail) =>
        checkCapabilityGraph(
          CAP_FIXTURE('| `a` | `b` | x | 1 | `.` |\n| `b` | `a` | x | 1 | `.` |', '| **P** | `a` `b` | **8** |'),
          fail
        ),
      expect: /cycle/,
    },
    {
      name: 'a host profile that is not transitively closed is caught',
      run: (fail) =>
        checkCapabilityGraph(
          CAP_FIXTURE('| `a` | \u2014 | x | 1 | `.` |\n| `b` | `a` | x | 2 | `.` |', '| **P** | `b` | **8** |'),
          fail
        ),
      expect: /not transitively closed/,
    },
    {
      name: 'a profile whose file count disagrees with its closed set is caught',
      run: (fail) =>
        checkCapabilityGraph(
          CAP_FIXTURE('| `a` | \u2014 | x | 1 | `.` |\n| `b` | `a` | x | 2 | `.` |', '| **P** | `a` `b` | **99** |'),
          fail
        ),
      expect: /declares 99 files, its closed set holds 9/,
    },
  ]

  let bad = 0
  for (const c of cases) {
    const errors = []
    c.run((m) => errors.push(m))
    const joined = errors.join(' ; ')
    const ok = c.expect ? c.expect.test(joined) : errors.length === 0
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${c.name}`)
    if (!ok) {
      bad++
      console.log(`        expected ${c.expect || 'no error'}, got: ${joined || '(none)'}`)
    }
  }
  console.log(`\nself-test: ${cases.length - bad}/${cases.length} controls behaved as specified`)
  return bad === 0
}

/* -------------------------------------------------------------------- main */

function main() {
  if (has('--self-test')) {
    console.log('check-traceability --self-test (every control MUST be caught)\n')
    process.exit(selfTest() ? 0 : 1)
  }

  const errors = []
  const fail = (m) => errors.push(m)

  if (!existsSync(LEDGER)) {
    console.error('FAIL: TRACEABILITY.md not found next to the script')
    process.exit(1)
  }

  let ledger
  try {
    ledger = parseLedger(readFileSync(LEDGER, 'utf8'))
  } catch (e) {
    console.error(`FAIL: ${e.message}`)
    process.exit(1)
  }

  const sourcesDir =
    valueOf('sources') || process.env.CONTO_DESIGN_SOURCES || join(homedir(), '.claude', 'plans')
  const sourceLines = {}
  for (const [key, name] of Object.entries(SOURCE_FILES)) {
    const path = join(sourcesDir, name)
    if (!existsSync(path)) {
      // A REFUSAL WITH EXIT 2 AND NOT A VIOLATION WITH EXIT 1, decided 2026-11-03. The sentence below
      // was already right and the exit code contradicted it: "cannot see the source" came back as the
      // same code as "saw the sources and the coverage is missing", so a reader of the code alone
      // could not tell a gate that did not run from a gate that found something, which is the R6 shape
      // this repository is named after. Exit 2 is what every refusing scanner under
      // `design/sol-build/_evidence/` already uses for the same state.
      //
      // WHAT THIS GATE WANTS DOES NOT EXIST ANY MORE, which is the measurement behind the change
      // rather than a guess. `CLAUDE.md` said the file existed under a `.SUPERSEDED.md` name and that
      // deciding which was canonical was the user's call; on 2026-11-03 a search of the whole of
      // `~/.claude` found NEITHER name, so there is no canonical file to choose and the question had no
      // answer. Conto and billing are deferred by the user's decision of 2026-10-31, so this gate's
      // subject is outside the publish scope, and it is left NOT GREEN on purpose: the right way back
      // is a source somebody can read, not a source somebody invents. Do not make this green by
      // writing a stand-in plan, for the reason `check-isthmus-pillar.mjs` gives about copied rows.
      console.error(`REFUSING: source ${key} not readable at ${path}`)
      console.error('       A coverage check that cannot see the source cannot claim coverage.')
      console.error('       This is a refusal and not a coverage failure: nothing was judged.')
      console.error('       Pass --sources=<dir> or set CONTO_DESIGN_SOURCES.')
      process.exit(2)
    }
    const lines = readFileSync(path, 'utf8').split('\n')
    if (lines[lines.length - 1] === '') lines.pop()
    sourceLines[key] = lines.length
  }

  const cache = new Map()
  const docText = (doc) => {
    if (!cache.has(doc)) {
      const p = join(HERE, doc)
      cache.set(doc, existsSync(p) ? readFileSync(p, 'utf8') : null)
    }
    return cache.get(doc)
  }

  const walkedLines = checkTiling(ledger.coverage, sourceLines, fail)
  const walkedDocs = checkDocuments(ledger.documents, fail)
  checkProvenance(ledger.documents, ledger.coverage, ledger.derived, fail)
  const walkedIds = checkIdentifiers(ledger.identifiers, docText, fail)
  const walkedCounts = checkCounts(ledger.counts, docText, fail)
  const graph = checkCapabilityGraph(docText('11-migrations.md') ?? '', fail)

  const present = ledger.documents.filter((d) => existsSync(join(HERE, d))).length
  const onDisk = readdirSync(HERE).length
  const p1Ranges = ledger.coverage.filter((r) => r.source === 'P1').length
  const p2Ranges = ledger.coverage.filter((r) => r.source === 'P2').length

  console.log('check-traceability')
  console.log(`  sources     ${sourcesDir}`)
  console.log(`  P1          ${sourceLines.P1} lines, ${p1Ranges} ranges`)
  console.log(`  P2          ${sourceLines.P2} lines, ${p2Ranges} ranges`)
  console.log(
    `  walked      ${walkedLines} source lines · ${walkedIds} ids · ${walkedCounts} pinned counts · ${walkedDocs} documents (${ledger.derived.length} derived)`
  )
  console.log(`  on disk     ${present}/${walkedDocs} claimed documents present, ${onDisk} files in the folder`)
  console.log(
    `  graph       ${graph.capabilities} capabilities · ${graph.edges} edges · acyclic, one root, every profile closed`
  )

  if (has('--coverage')) {
    console.log('')
    for (const key of Object.keys(sourceLines)) {
      const claimed = ledger.coverage
        .filter((r) => r.source === key)
        .reduce((n, r) => n + (r.to - r.from + 1), 0)
      console.log(`  ${key} ${claimed}/${sourceLines[key]} lines claimed`)
    }
  }

  if (errors.length === 0) {
    console.log('\nPASS — the ledger, the tree and both sources agree.')
    process.exit(0)
  }

  console.log(`\nFAIL — ${errors.length} problem${errors.length === 1 ? '' : 's'}:\n`)
  for (const e of errors) console.log(`  · ${e}`)
  process.exit(1)
}

main()
}
