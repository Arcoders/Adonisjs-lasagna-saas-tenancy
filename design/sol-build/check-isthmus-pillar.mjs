/**
 * Checks that an Isthmus row names its plane once. The id prefix, the `pillar` field and the second
 * segment of the `event` string are three spellings of one fact, and this gate is what stops them
 * disagreeing until the type in `GRD-05` exists to stop it at the row.
 *
 * WHY THIS EXISTS, MEASURED AT `d0d3cab`, BEFORE THIS GATE AND ITS INVARIANT WERE WRITTEN.
 * `09-isthmus.md` credited the `pillar` field with distinguishing the four tenant-plane seals from
 * the guards. The token occurred exactly twice in the sol bundle: once inside the sample row and once
 * in that sentence. No invariant read it, nothing derived from it, and no gate failed when it was
 * wrong. That is the test `ANC-05` applied when it refused a hand-set severity, and a field that
 * fails it is decoration. The counts in this paragraph are pinned to that commit deliberately: the
 * commit that adds `GRD-05` raises them by writing about the field, which is exactly the way a
 * measurement quoted in prose goes stale.
 *
 * IT IS NOT DECORATION, WHICH IS WHY `GRD-05` DERIVES IT RATHER THAN DELETING IT. The value is the
 * second segment of the event taxonomy `isthmus:<pillar>:<class>:<outcome>`, and it is also a member
 * of the payload every host receives on `IsthmusGuardTripped`, recorded at
 * `design/conto-rebuild-handoff/context-packs/adonis.md`:958-960 against
 * `packages/core/src/types/isthmus.ts:42-53`. A seal written with a guard plane therefore arrives
 * under `isthmus:guard:` and carries a wrong `pillar` to every subscriber, silently, in both
 * directions. A published field is derived, not deleted.
 *
 * WHAT THIS GATE CAN SEE, AND WHAT IT DELIBERATELY DOES NOT. Its subject is the design tree: every
 * row this repository writes out in prose or in a fenced example, plus every id and event string the
 * documents name. It does NOT scan a source tree. An earlier draft did, and the rules were
 * unreachable, because the walker collected only `.md` files so no `.ts` file could ever enter them.
 * Two of its self-test cases therefore watched a state production could not enter, which is the
 * reachability failure `CLAUDE.md` names, shipped inside the gate written to demonstrate the
 * opposite. Making them reachable would have been worse: the rule forbidding a written `pillar` key
 * fires on `readonly pillar: 'guard'`, which is the narrowing three satellite bundles are instructed
 * to write, and the rule forbidding a written event fires on `defineIsthmusRow`'s own assembly site,
 * which is the choke `GRD-05` mandates. The row shape belongs to the compiler in the wave that lands
 * the row type, and `GRD-05`'s `*Guard.*` says so.
 *
 * THE THREE RULES, and the different failure each catches.
 *
 *  1. AGREEMENT. Within one row, the id prefix, the written `pillar` and the event's second segment
 *     name the same plane. Catches the edit that changes one line of a twelve-field literal and
 *     leaves the other two spellings behind, which is the failure no reviewer reliably sees.
 *  2. VOCABULARY. A plane written as a `pillar` value or as an event segment is a member of
 *     `PILLARS`, and an id prefix that is ONE EDIT from a member is reported as a probable typo.
 *     The near-miss rule is narrow on purpose: a backticked `<word>.<word>` token is indistinguishable
 *     from ordinary prose, so reporting every non-member prefix would flag `billing_subscriptions.
 *     tenant_id` and every filename in the bundle. `seals.` and `guardz.` are caught; an arbitrary
 *     fourth plane invented from scratch is NOT, and that bound is real rather than rhetorical.
 *  3. COVERAGE. Every plane the sol bundle names in an id has at least one ROW somewhere that writes
 *     its triple out. Catches the state this bundle was in from the commit that wrote this gate until
 *     2026-09-15, where a plane existed as a claim and had never been written down, so rules 1 and 2
 *     passed over it by never seeing it. It closed on that date the way the paragraph below asks: the
 *     four seal rows and the audit row were copied from the real registry into `09-isthmus.md`
 *     section 1a, and a reader can diff them against `registry.ts` lines 368 to 447 at `e861abd`.
 *
 * WHY RULE 2's NEAR-MISS HALF GUARDS RULE 3. `named` is built from id tokens whose prefix is a plane.
 * Mistype `seal.` as `seals.` throughout the bundle and the plane stops being named, so rule 3's
 * designed red disappears and the run goes green on a bundle that got worse. The near-miss rule is
 * what keeps that from being silent.
 *
 * WHY RULE 3 EXISTS AT ALL, AND WHAT IT CANNOT DO. Rules 1 and 2 are conditional: they fire only on a
 * row somebody wrote. A plane named in prose and never spelled out is invisible to both, and their
 * green is then a measurement of what is absent rather than of what is right. Rule 3 makes that
 * absence an outcome. Its own weakness is named here rather than found later: the cheapest way to
 * turn it green is to paste a plausible seal row into a document, and nothing here can check such a
 * row against the registry in the monorepo sol replaces. The commit that closes it has to read the
 * real registry, and no instrument here forces that.
 *
 * WHY ONLY A ROW COUNTS AS WRITTEN. An `isthmus:seal:` token loose in prose is somebody DISCUSSING
 * the taxonomy. Counting it closed this rule the first time `09-isthmus.md` argued about seal
 * subscriptions in its own open decisions, and a coverage rule satisfied by a sentence about coverage
 * is the false green this bundle is named after. Found by running it, not by reading it.
 *
 * WHY ROW RECOGNITION IS A HEURISTIC AND SAYS SO. Markdown has no grammar for a registry row. A row
 * here is an `id:` key plus the `pillar:` and `event:` keys that sit with it, from the id's own line
 * until brace depth closes the object or the next `id:` opens another. Nested objects are tracked, so
 * an expanded `evidence: { ... }` between the keys does not end the row early. A row spelled a fourth
 * way is INVISIBLE to this gate rather than red, which is the false-green family this bundle exists
 * to kill, named here so the next reader knows the bound rather than inferring it from a green run.
 *
 * Run:  node design/sol-build/check-isthmus-pillar.mjs
 * Test: node design/sol-build/check-isthmus-pillar.mjs --self-test
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DESIGN = 'design'
const SOL = 'design/sol-build'

/**
 * The closed plane vocabulary. Three members. `09-isthmus.md` names guards, seals and
 * `audit.scope_bypass`, and `adonis.md`:348 says a satellite "has no seal or audit pillar entries",
 * which is the sentence that makes the third member real rather than inferred.
 */
export const PILLARS = ['guard', 'seal', 'audit']

/**
 * Directories the subject scan does not enter, each for its own reason. `_evidence` measures the old
 * monorepo and is a record rather than a statement. An `analysis/` document quotes a PROPOSED row in
 * order to argue against it, and a quoted row is not a claim about the shape.
 */
export const SKIP_DIRS = ['node_modules', '.git', 'analysis', '_evidence', '_inputs']

/** A backticked dotted token. The suffix needs an underscore so `guard.ts` is not read as an id. */
export const DOTTED_TOKEN = /`([a-z][a-z0-9_]*)\.([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g

/** The keys of a row literal. */
export const ID_KEY = /\bid:\s*['"]([a-z][a-z0-9_]*)\.([a-z][a-z0-9_]*)['"]/
export const PILLAR_KEY = /\bpillar:\s*['"]([a-z][a-z0-9_]*)['"]/
export const EVENT_KEY = /\bevent:\s*['"`]isthmus:([^:'"`]+):/

/** A bare event string anywhere in prose, for the vocabulary rule. */
export const EVENT_TOKEN = /isthmus:([A-Za-z0-9_<>${}\\.-]+):/g

/** A template segment is somebody describing the shape, not writing a plane. */
export function isTemplate(seg) {
  return /[<>${}\\]/.test(seg)
}

/** Levenshtein, bounded use: only ever called on two short lowercase words. */
export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
  }
  return d[a.length][b.length]
}

/** A prefix that is not a plane but is one edit from one, which is a typo rather than a new word. */
export function nearMiss(prefix) {
  if (PILLARS.includes(prefix)) return null
  for (const p of PILLARS) if (editDistance(prefix, p) === 1) return p
  return null
}

/**
 * Every row a document writes out, as `{ doc, line, id, plane, pillar, event }`.
 *
 * Scanning starts at the id's OWN line so a row written on one line is seen, and ends when brace
 * depth closes the object or another `id:` opens the next row. Both bounds were defects found by
 * review: starting at the next line made a one-line row report nothing, and breaking on any indented
 * `}` ended the row at the first nested object.
 */
export function readRows(doc, text) {
  const lines = text.split('\n')
  const rows = []
  for (let i = 0; i < lines.length; i++) {
    const m = ID_KEY.exec(lines[i])
    if (!m) continue
    const row = { doc, line: i + 1, id: m[1] + '.' + m[2], plane: m[1], pillar: null, event: null }
    let depth = 0
    for (let j = i; j < lines.length; j++) {
      if (j > i && ID_KEY.test(lines[j])) break
      const p = PILLAR_KEY.exec(lines[j])
      if (p && row.pillar === null) row.pillar = p[1]
      const e = EVENT_KEY.exec(lines[j])
      if (e && row.event === null) row.event = e[1]
      depth += (lines[j].match(/\{/g) || []).length - (lines[j].match(/\}/g) || []).length
      if (j > i && depth < 0) break
    }
    rows.push(row)
  }
  return rows
}

/** Every dotted token and every event plane a document names. */
export function readTokens(doc, text) {
  const ids = []
  const suspects = []
  const events = []
  for (const m of text.matchAll(DOTTED_TOKEN)) {
    if (PILLARS.includes(m[1])) ids.push({ doc, plane: m[1], id: m[1] + '.' + m[2] })
    else {
      const near = nearMiss(m[1])
      if (near) suspects.push({ doc, prefix: m[1], near, id: m[1] + '.' + m[2] })
    }
  }
  for (const m of text.matchAll(EVENT_TOKEN)) {
    if (!isTemplate(m[1])) events.push({ doc, plane: m[1] })
  }
  return { ids, suspects, events }
}

/**
 * The gate. Pure over its inputs so `--self-test` plants each violation against a patched input
 * rather than against the filesystem. `VRF-02`'s subject is a test-only branch in shipped source and
 * a pure `validate()` has none, so a Map fixture satisfies it rather than evading it.
 *
 * `docs` is a Map of path to text across the design tree. `solDocs` is the subset the coverage rule
 * quantifies over, because a plane is sol's to answer for only if a sol document names it.
 */
export function validate({ docs, solDocs }) {
  const v = []
  const rows = []
  const ids = []
  const suspects = []
  const events = []

  // @sol-invariant GRD-05 scan
  for (const [doc, text] of docs) {
    rows.push(...readRows(doc, text))
    const t = readTokens(doc, text)
    ids.push(...t.ids)
    suspects.push(...t.suspects)
    events.push(...t.events)
  }

  // Rule 1: agreement. The three spellings of one row name one plane.
  for (const r of rows) {
    const at = `${r.doc}:${r.line}`
    if (r.pillar !== null && r.pillar !== r.plane) {
      v.push(`${at}: ${r.id} names a pillar its id does not, pillar: '${r.pillar}'`)
    }
    if (r.event !== null && !isTemplate(r.event) && r.event !== r.plane) {
      v.push(`${at}: ${r.id} names a pillar its id does not, event: 'isthmus:${r.event}:'`)
    }
  }

  // Rule 2: vocabulary, over written planes and over near-miss id prefixes.
  for (const r of rows) {
    if (r.pillar !== null && !PILLARS.includes(r.pillar)) {
      v.push(`${r.doc}:${r.line}: pillar '${r.pillar}' is not a member of PILLARS`)
    }
  }
  for (const e of events) {
    if (!PILLARS.includes(e.plane)) {
      v.push(`${e.doc}: event plane '${e.plane}' is not a member of PILLARS`)
    }
  }
  for (const s of suspects) {
    v.push(`${s.doc}: '${s.id}' has a prefix that is not a member of PILLARS and is one edit from '${s.near}'`)
  }

  // Rule 3: coverage. A plane sol names in an id is a plane somebody has written a row for. Only a
  // ROW counts as written; a loose event token in prose is discussion, not a row.
  const named = new Set()
  for (const [doc, text] of solDocs) {
    for (const t of readTokens(doc, text).ids) named.add(t.plane)
  }
  const written = new Set(rows.filter((r) => r.event !== null && !isTemplate(r.event)).map((r) => r.event))
  for (const p of PILLARS) {
    if (named.has(p) && !written.has(p)) {
      v.push(`plane '${p}' is named by an id in the sol bundle and no row anywhere writes its triple`)
    }
  }
  // @sol-invariant-end GRD-05

  return {
    violations: v,
    rows: rows.length,
    ids: ids.length,
    planesNamed: [...named].sort(),
    planesWritten: [...written].sort(),
  }
}

function selfTest() {
  // `stable.md` covers both planes and is never patched, so a case that breaks the row in `a.md`
  // exercises rule 1 or rule 2 alone. Without it every such patch also removes the guard plane's only
  // written row and rule 3 fires too, which is the gate behaving correctly and the test measuring two
  // things at once. Four cases were written that way first and all four were the expectation's fault.
  const base = {
    docs: new Map([
      [
        'stable.md',
        "id: 'guard.resolver_chain',\n  pillar: 'guard',\n  event: 'isthmus:guard:resolver:rejected',\n\n" +
          "id: 'seal.scope_required',\n  pillar: 'seal',\n  event: 'isthmus:seal:scope:tripped',\n",
      ],
      ['a.md', "id: 'guard.tenant_identifier',\n  pillar: 'guard',\n  event: 'isthmus:guard:identifier:rejected',\n"],
      ['sol.md', 'The guard `guard.tenant_identifier` and the seal `seal.scope_required`.'],
    ]),
    solDocs: new Map([['sol.md', 'The guard `guard.tenant_identifier` and the seal `seal.scope_required`.']]),
  }
  // `solDocs` is a SUBSET of `docs` in production, so the fixture keeps `sol.md` in both and `patch`
  // writes it to both. Keeping them disjoint made the near-miss case pass zero tokens to the rule
  // that was supposed to catch them, which is a fixture measuring itself.
  const patch = (fn) => {
    const d = new Map(base.docs)
    const s = new Map(base.solDocs)
    const both = (k, txt) => { d.set(k, txt); if (s.has(k) || k === 'sol.md') s.set(k, txt) }
    fn(d, s, both)
    return { docs: d, solDocs: s }
  }
  const row = (id, pillar, event) => `id: '${id}',\n  pillar: '${pillar}',\n  event: 'isthmus:${event}:x:y',\n`
  const cases = [
    ['a bundle whose planes agree and are covered passes', base, 0],
    ['a pillar that contradicts its id fails', patch((d) => d.set('a.md', row('guard.t', 'seal', 'guard'))), 1],
    ['an event plane that contradicts its id fails', patch((d) => d.set('a.md', row('guard.t', 'guard', 'seal'))), 1],
    ['both spellings contradicting the id fail twice', patch((d) => d.set('a.md', row('guard.t', 'seal', 'audit'))), 2],
    ['a pillar outside the vocabulary fails', patch((d) => d.set('a.md', row('guard.t', 'guards', 'guard'))), 2],
    ['an event plane outside the vocabulary fails', patch((d) => d.set('a.md', row('guard.t', 'guard', 'guards'))), 2],
    ['a plane sol names with no row anywhere fails', patch((d) => d.delete('stable.md')), 1],
    [
      'a plane written but never named by sol does not fail',
      patch((d, s) => s.set('sol.md', 'Only the guard `guard.tenant_identifier` is named here.')),
      0,
    ],
    [
      'prose mentioning an event plane does not satisfy coverage for it',
      patch((d) => {
        d.delete('stable.md')
        d.set('prose.md', 'A host could subscribe on `isthmus:seal:` rather than on the whole id.')
      }),
      1,
    ],
    // Found by review. Each of these returned zero before the bound it tests was repaired.
    [
      'a row written on one line is seen',
      patch((d) => d.set('a.md', "{ id: 'guard.t', pillar: 'seal', event: 'isthmus:audit:x:y' }\n")),
      2,
    ],
    [
      'a nested object between the keys does not end the row early',
      patch((d) =>
        d.set(
          'a.md',
          "id: 'guard.t',\n  evidence: {\n    kind: 'inherent-risk',\n    ref: 'x',\n  },\n  pillar: 'seal',\n  event: 'isthmus:audit:x:y',\n"
        )
      ),
      2,
    ],
    [
      'a mistyped plane prefix is reported, and does not silently erase the plane it named',
      patch((d, s, both) => both('sol.md', 'The seal `seals.scope_required` and the guard `guard.tenant_identifier`.')),
      1,
    ],
    // Null mutants. Each is a change the invariant deliberately claims nothing about.
    ['null mutant: a different outcome segment stays green', patch((d) => d.set('a.md', "id: 'guard.t',\n  pillar: 'guard',\n  event: 'isthmus:guard:x:refused',\n")), 0],
    ['null mutant: a different class segment stays green', patch((d) => d.set('a.md', row('guard.t', 'guard', 'guard'))), 0],
    [
      'null mutant: a template event segment is a shape and not a plane',
      patch((d) => d.set('a.md', "id: 'guard.t',\n  pillar: 'guard',\n  event: 'isthmus:${pillar}:x:y',\n")),
      0,
    ],
    ['null mutant: a filename shaped like an id is not an id', patch((d, s) => s.set('c.md', 'The file `guard.ts` and `audit.mjs`.')), 0],
    [
      'null mutant: an unrelated dotted token is not a near miss',
      patch((d, s) => s.set('c.md', 'The column `billing_subscriptions.tenant_id` and `check_anchors.mjs_file`.')),
      0,
    ],
    ['null mutant: reordering the fields of a row stays green', patch((d) => d.set('a.md', "id: 'guard.t',\n  event: 'isthmus:guard:x:y',\n  pillar: 'guard',\n")), 0],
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

function walk(root, out) {
  for (const e of readdirSync(root)) {
    if (SKIP_DIRS.includes(e)) continue
    const p = join(root, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (e.endsWith('.md')) out.set(p.split('\\').join('/'), readFileSync(p, 'utf8'))
  }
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
  const docs = new Map()
  walk(DESIGN, docs)
  const solDocs = new Map([...docs].filter(([p]) => p.startsWith(SOL + '/') && /\/\d\d-[a-z0-9-]+\.md$/.test(p)))

  const r = validate({ docs, solDocs })
  console.log(
    `filas leidas: ${r.rows}   ids: ${r.ids}   planos nombrados: ${r.planesNamed.join(', ')}   ` +
      `planos escritos: ${r.planesWritten.join(', ') || 'ninguno'}`
  )
  for (const x of r.violations) console.log(`VIOLACION  ${x}`)
  process.exitCode = r.violations.length > 0 ? 1 : 0
}
}
