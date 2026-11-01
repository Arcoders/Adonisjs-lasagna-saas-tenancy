/**
 * Resolves every invariant anchor: the declaration in the design document against the marker in the
 * tree, in both directions, plus the pattern each anchor says its file must still contain.
 *
 * `23-invariant-anchors.md` carries the argument. The short version is that the other four gates in
 * this bundle check the design against itself, and none of them can see the failure that matters
 * most once code exists: an invariant whose mechanism was never built, or was built and then deleted
 * by a refactor whose diff never mentions the invariant. That is `01-diagnosis.md`'s R4 shape with a
 * five-year fuse, and it took 33 of the old core's 124 defects.
 *
 * THE SPAN IS DECLARED, NOT GUESSED. A marker opens with `@sol-invariant <ID> <kind>` and closes with
 * `@sol-invariant-end <ID>`. The closing marker is required, and this is the one place where being
 * explicit is worth two comment lines. The obvious alternative infers the end of the fragment from
 * blank lines and indentation, and it fails silently in exactly the wrong direction: a blank line
 * inside a `CREATE TRIGGER` ends the span early, the hash then covers the top half of the mechanism,
 * and the bottom half can be rewritten with the ledger green. A span that covers an indeterminate
 * part of a mechanism is worse than no span, because it reads as total coverage.
 *
 * THE PATTERN FAILS THE RUN AND THE HASH DOES NOT. The pattern fires only when the property the
 * invariant names has left the file, so it can stay switched on for years. A hash fires on
 * formatting, on renaming an unrelated local, and on fixing a typo inside the span, and
 * `check-crossrefs.mjs`'s docblock already wrote the law about rules like that: one that fired on
 * nine legitimate sites "would have been switched off in a week". So the hash is a review ledger
 * whose worst case is that somebody ignores a line of output, and the pattern is the control.
 *
 * Run:   node design/sol-build/check-anchors.mjs
 * Write: node design/sol-build/check-anchors.mjs --accept-review   (updates the hash ledger)
 * Test:  node design/sol-build/check-anchors.mjs --self-test
 */
import { readFileSync, readdirSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const DIR = 'design/sol-build'
const DEBT = 'design/sol-build/anchor-debt.json'
const LEDGER = 'design/sol-build/invariant-anchors.hash.json'

/**
 * The closed kind vocabulary, partitioned. The ten forcing members are `00-foundation.md`'s
 * catalogue of constructs that actually force something under sol's compiler settings, plus the two
 * that force before merge and at write time rather than at compile time. The three observing members
 * are real and necessary and are not enforcement: a spec is evidence the construct worked once.
 *
 * A breaking invariant must carry at least one forcing anchor. That rule is DERIVED from the block's
 * own `*Additive or breaking.*` field rather than from a hand-set severity, because a severity nobody
 * is forced to act on is a third unforced axis beside posture and breaking.
 */
export const ANCHOR_KINDS = {
  record: 'forcing',
  exhaustive: 'forcing',
  brand: 'forcing',
  result: 'forcing',
  rename: 'forcing',
  choke: 'forcing',
  derivation: 'forcing',
  optionality: 'forcing',
  scan: 'forcing',
  constraint: 'forcing',
  spec: 'observing',
  mutant: 'observing',
  runbook: 'observing',
}

/**
 * Where production code will live. Their absence is an OUTCOME, never a silent pass. An anchor
 * declared into one of these roots before the root exists is the state `00-foundation.md` section 7
 * describes, "the files and kinds that will carry the mechanism once there is code", and it is
 * reported as AWAITING with a count rather than as a violation. The first version of this gate
 * reported it as a file the scan did not reach, which made that sentence of the template unwritable
 * without a red run; found on 2026-09-15 by the first block that tried. Once the root exists, an
 * unresolved anchor under it is the designed-and-never-built failure it always was.
 */
export const SOURCE_ROOTS = ['src', 'packages', 'apps']
/**
 * The roots that exist, read through an injectable `exists` so the self-test can pin the detection
 * `main` relies on. A wiring that handed `validate()` an empty list would turn every designed anchor
 * into a permanent awaiting line, which is the silent pass the docblock above forbids, and no mutant
 * inside `validate()` can see it; found by the panel of 2026-09-15 with a staged tree.
 */
export const presentRoots = (exists = existsSync) => SOURCE_ROOTS.filter((r) => exists(r))
/**
 * Where this bundle's own gates live, which are the first files to carry anchors, plus the
 * repository's guard directory.
 *
 * `scripts` joined on 2026-11-01, and the reason is rule 6's. Eleven `scan` anchors named
 * `packages/sol/scripts/<guard>.mjs`, a directory `scripts/check.mjs` does not discover and
 * `scripts/guards.register.mjs` has no row for, so each one would have landed a guard that runs in no
 * gate and that nobody has watched fail. Re-pointing them to the register's own directory only means
 * something if the scan reaches it: an anchor under a root the walk never enters is reported as a
 * file the scan did not reach, which is the shape the awaiting branch exists to tell apart from a
 * real absence. A tool root is always present, so an unbuilt guard here stays declared debt and a
 * deleted one is a violation, which is what the eleven want.
 */
export const TOOL_ROOTS = ['design', 'scripts']

/**
 * Rule 6's two authorities, READ rather than copied, which is the whole of why the rule is worth
 * having. A second spelling of the test taxonomy inside this file would be the defect SCP-01's pass
 * found in `numeric_config_fields.ts`, a literal beside a comment claiming it mirrored a constant.
 *
 * `guarantees.ts` is the file `guarantee_tree.ts` refuses every other directory under `tests/` with,
 * so a spec anchored outside it names a path the layout guard would reject the day it arrived.
 * `guards.register.mjs` marks the directory `check.mjs` walks, and a guard outside it is in no gate.
 * Both are absent in this gate's own fixtures and in any tree before wave 1, and rule 6 then says
 * nothing: an authority that is not there contradicts nothing, and reporting it would turn the
 * design-only state into a red run, which is the mistake ANC-04's awaiting branch already paid for.
 */
export const TAXONOMY_FILE = 'packages/sol/tests/helpers/guarantees.ts'
const TAXONOMY_SETS = ['GUARANTEES', 'HARNESS_LEAVES', 'ARCHITECTURE_TIERS', 'INTEGRATION_TIERS', 'TOP_LEVEL_DIRS']
const REGISTER_FILE = 'guards.register.mjs'

/**
 * The taxonomy as five arrays, or null where the file the scan reached does not declare them.
 *
 * Line comments are stripped before the arrays are read, because the quoted words inside one would
 * otherwise be members. That direction is fail-OPEN, which is why the closing round of 2026-11-01
 * fixed it rather than disclosing it: a comment naming `'egress'` inside `GUARANTEES` would have
 * admitted the one anchor this rule was written to refuse.
 */
export function testTaxonomy(files) {
  const raw = files.get(TAXONOMY_FILE)
  if (!raw) return null
  const text = raw.replace(/^\s*\/\/.*$/gm, '')
  const out = {}
  for (const name of TAXONOMY_SETS) {
    const m = new RegExp('export const ' + name + ' = \\[([^\\]]*)\\]').exec(text)
    if (!m) return null
    out[name] = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
    if (out[name].length === 0) return null
  }
  return out
}

/** The directory the guard register governs, or null where no register was reached. */
export function registerDir(files) {
  for (const p of files.keys()) {
    if (p === REGISTER_FILE || p.endsWith('/' + REGISTER_FILE)) return p.slice(0, p.length - REGISTER_FILE.length - 1)
  }
  return null
}

/**
 * Why a path is not a place this repository admits, or null when it is.
 *
 * Total over the two subjects it knows and silent on everything else, which is deliberate: the rule
 * refuses a path the arrangement CONTRADICTS and never ranks one it has no opinion about, so a
 * future `src/` directory the layout document admits is not this rule's business.
 */
export function placeOf(path, { taxonomy, guardDir, kind }) {
  // THE KIND AND NOT THE SPELLING, which is finding 1 of this rule's own closing round. The first
  // version tested the path for `scripts/`, so it caught the eleven anchors it was written against
  // and nothing else: `packages/sol/bin/check-x.mjs` is the same defect under a name the regex does
  // not know. A `scan` is a guard by `23-invariant-anchors.md`'s own kind vocabulary, so the subject
  // is every scan outside this bundle's own gates, and the second test below is what is left of the
  // spelling, for a kind that is not a scan sitting in some other scripts directory.
  if (guardDir && !path.startsWith('design/')) {
    const outside = !path.startsWith(guardDir + '/')
    if (kind === 'scan' && outside) {
      return `is a scan outside ${guardDir}/, which is the directory the register governs, so nothing would run it`
    }
    if (outside && /(^|\/)scripts\//.test(path)) {
      return `names a guard directory other than ${guardDir}/, which is the one the register governs, so nothing would run it`
    }
  }
  const t = /^packages\/[^/]+\/tests\/(.+)$/.exec(path)
  if (!t || !taxonomy) return null
  const p = t[1].split('/')
  const top = p[0]
  if (!taxonomy.TOP_LEVEL_DIRS.includes(top)) {
    return `names "${top}/" under tests/, which is not one of ${taxonomy.TOP_LEVEL_DIRS.join(', ')}`
  }
  if (top === 'helpers' || top === 'fixtures') return null
  if (p.length < 3) return `names ${top}/ with no tier directory under it, and the tier is what selects the runner`
  if (top === '@guarantees') {
    if (!taxonomy.GUARANTEES.includes(p[1])) return `names "${p[1]}" as a guarantee, and the guarantees are ${taxonomy.GUARANTEES.join(', ')}`
    if (p.length < 4 || !taxonomy.HARNESS_LEAVES.includes(p[2])) {
      return `names "${p[2] ?? ''}" as a harness leaf under @guarantees/${p[1]}/, and the leaves are ${taxonomy.HARNESS_LEAVES.join(', ')}`
    }
    return null
  }
  if (top === '@architecture' && !taxonomy.ARCHITECTURE_TIERS.includes(p[1])) {
    return `names "${p[1]}" as an architecture tier, and the tiers are ${taxonomy.ARCHITECTURE_TIERS.join(', ')}`
  }
  if (top === '@integration' && !taxonomy.INTEGRATION_TIERS.includes(p[1])) {
    return `names "${p[1]}" as an integration tier, and the tiers are ${taxonomy.INTEGRATION_TIERS.join(', ')}`
  }
  return null
}

const OPENER = /^\*\*([A-Z]{3}-\d{2})\.\s+([^*]+?)\*\*/gm
const ANCHOR_FIELD = /^\*Anchors\.\*\s*$/m
const ANCHOR_LINE = /^- `([a-z]+)` `([^`]+)` must contain `([^`]+)`\s*$/
const VERDICT = /^\*Additive or breaking\.\*\s*\*{0,2}(Breaking|breaking)/m

export const MARK_OPEN = /@sol-invariant ([A-Z]{3}-\d{2}) ([a-z]+)/
export const MARK_END = /@sol-invariant-end ([A-Z]{3}-\d{2})/

/** Every anchor a design document declares, with the invariant that declares it. */
export function parseDeclared(docs) {
  const out = []
  const malformed = []
  for (const [doc, text] of docs) {
    const opens = [...text.matchAll(OPENER)]
    for (let i = 0; i < opens.length; i++) {
      const body = text.slice(opens[i].index, i + 1 < opens.length ? opens[i + 1].index : text.length)
      const id = opens[i][1]
      const breaking = VERDICT.test(body)
      const at = body.search(ANCHOR_FIELD)
      if (at === -1) continue
      const lines = body.slice(at).split('\n').slice(1)
      let seen = 0
      let broke = false
      for (const line of lines) {
        if (line.trim() === '') break
        const m = ANCHOR_LINE.exec(line)
        if (!m) {
          malformed.push(`${doc}: ${id} has an anchor line that does not parse: ${line.trim().slice(0, 70)}`)
          broke = true
          break
        }
        seen++
        out.push({ id, doc, breaking, kind: m[1], path: m[2], pattern: m[3] })
      }
      // One problem gets one message. A malformed line already said what is wrong, and adding "and
      // the field is empty" on top of it is the kind of double-reporting that trains people to skim.
      if (seen === 0 && !broke) malformed.push(`${doc}: ${id} declares an Anchors field with no anchors under it`)
    }
  }
  return { declared: out, malformed }
}

/** Every marker in a set of files, with its declared span. */
export function parseMarkers(files) {
  const out = []
  const unclosed = []
  for (const [path, text] of files) {
    const lines = text.split('\n')
    // An end marker whose opener is gone is a stale comment claiming an invariant lives here, which
    // is the same thing an orphan opener is and was missed on the first pass: deleting the opening
    // marker left the closing one behind, and only the DECLARED anchor noticed. Retire the invariant
    // as well and nothing would have.
    const opened = new Set()
    for (const line of lines) {
      const o = MARK_OPEN.exec(line)
      if (o) opened.add(o[1])
    }
    lines.forEach((line, i) => {
      const e = MARK_END.exec(line)
      if (e && !opened.has(e[1])) unclosed.push(`${path}:${i + 1}  ${e[1]} closes a marker that never opens`)
    })
    for (let i = 0; i < lines.length; i++) {
      const m = MARK_OPEN.exec(lines[i])
      if (!m) continue
      let end = -1
      for (let j = i + 1; j < lines.length; j++) {
        const e = MARK_END.exec(lines[j])
        if (e && e[1] === m[1]) { end = j; break }
      }
      if (end === -1) { unclosed.push(`${path}:${i + 1}  ${m[1]} ${m[2]} opens and never closes`); continue }
      out.push({
        id: m[1],
        kind: m[2],
        path,
        line: i + 1,
        hash: createHash('sha256').update(lines.slice(i + 1, end).join('\n')).digest('hex').slice(0, 16),
      })
    }
  }
  return { markers: out, unclosed }
}

/**
 * The gate. Pure over its inputs so `--self-test` plants each violation against a patched input
 * rather than against the filesystem, which is `19-verification.md`'s VRF-02.
 *
 * `files` is a Map of path to text, covering every file the scan reached.
 */
export function validate({ declared, malformed = [], files, ledger = {}, sourceRootsPresent, anchorDebt = {} }) {
  const v = [...malformed]
  const { markers, unclosed } = parseMarkers(files)
  v.push(...unclosed)
  // The roots that exist. `true` means all of them, which is what the self-test's fixtures assume.
  const present = sourceRootsPresent === true ? SOURCE_ROOTS : Array.isArray(sourceRootsPresent) ? sourceRootsPresent : []
  const awaiting = []
  const owed = anchorDebt.unbuilt ?? {}
  const debt = []
  const debtUsed = new Set()
  const awaitingKeys = new Set()

  const found = new Map(markers.map((m) => [m.id + '|' + m.kind + '|' + m.path, m]))
  const wanted = new Set(declared.map((d) => d.id + '|' + d.kind + '|' + d.path))

  // Rule 1: the kind is a member of the closed vocabulary.
  for (const d of declared) {
    if (!(d.kind in ANCHOR_KINDS)) v.push(`${d.id}: anchor kind "${d.kind}" is not a member of ANCHOR_KINDS`)
  }

  // @sol-invariant ANC-04 scan
  // Rule 2: declared minus found. An invariant designed and never built, or one a refactor deleted.
  for (const d of declared) {
    if (!(d.kind in ANCHOR_KINDS)) continue
    const debtKey = `${d.id}|${d.kind}|${d.path}`
    if (!files.has(d.path)) {
      // A file under a source root that does not exist yet is awaiting its tree, an outcome with a
      // count. A file under a root that exists, or under a tool root, is a violation: the scan
      // reached the root and the file is not there.
      const root = d.path.split('/')[0]
      if (SOURCE_ROOTS.includes(root) && !present.includes(root)) {
        awaiting.push(`${d.id}: ${d.kind} ${d.path} awaits the ${root}/ tree`)
        // An awaiting anchor is neither resolved nor debt, and a debt entry for one must not be
        // read as stale: before this line, every entry in the list was reported as "delete it" on
        // any tree without packages/, which is every tree until wave 1 lands.
        awaitingKeys.add(`${d.id}|${d.kind}|${d.path}`)
        continue
      }
      // Declared debt: the wave that fills this anchor is named, so the gate reports it instead of
      // failing. Without this the commit that creates packages/ turns every awaiting anchor into a
      // violation at once, 66 of them on the day wave 1 lands, and the gate stays red for eight
      // waves over work nobody can do yet. Widening the awaiting branch instead would make every
      // unbuilt mechanism permanently awaiting and kill the only rule that notices a deleted anchor.
      if (debtKey in owed) {
        debtUsed.add(debtKey)
        debt.push(`${d.id}: ${d.kind} ${d.path} is declared debt, no file yet, ${owed[debtKey]}`)
        continue
      }
      v.push(`${d.id}: anchor names ${d.path}, which the scan did not reach`)
      continue
    }

    // THE FILE CAN ARRIVE BEFORE ITS MECHANISM, and until 2026-09-24 this gate had no word for
    // that. Debt was keyed on the FILE being absent, so an anchor listed with its wave stopped
    // being debt the moment anything created the file, and two violations fired for a state the
    // ledger had already declared. That is not a corner: `20-execution.md`'s wave 2 carries 273
    // files across from the frozen tree and waves 3 to 9 harden them in place, so on the day of the
    // carry every anchor into a carried file would have gone red at once, over work whose own wave
    // is written beside it. The layout of `packages/sol/src` measured the consequence first and
    // reached for two provisional filenames to dodge it, one of which wave 9 would rename back; the
    // user took the root instead on 2026-09-24. A debt row now says "this anchor is not built yet"
    // rather than "this file is not here yet", which is what its wave always meant.
    const marked = found.has(debtKey)
    if (!marked && debtKey in owed) {
      debtUsed.add(debtKey)
      debt.push(`${d.id}: ${d.kind} ${d.path} is declared debt, file carried and marker pending, ${owed[debtKey]}`)
      continue
    }
    if (!marked) {
      v.push(`${d.id}: ${d.path} carries no "@sol-invariant ${d.id} ${d.kind}" marker`)
    }
    // Rule 3: the pattern. This is the control, and it fires only when the property has left. It is
    // asked only of an anchor whose marker is there, because a file whose mechanism a later wave
    // writes has neither, and reporting the pattern as missing there would name the wrong thing.
    if (!files.get(d.path).includes(d.pattern)) {
      v.push(`${d.id}: ${d.path} no longer contains \`${d.pattern}\``)
    }
  }

  // Rule 4: found minus declared. A marker left behind by a retired invariant still reads as
  // enforcement to the next person who opens the file.
  for (const m of markers) {
    if (!wanted.has(m.id + '|' + m.kind + '|' + m.path)) {
      v.push(`${m.path}:${m.line}  marker for ${m.id} ${m.kind} that no invariant declares`)
    }
  }

  // @sol-invariant-end ANC-04

  // @sol-invariant ANC-05 scan
  // Rule 5: a breaking invariant is not anchored only to a test.
  const byId = new Map()
  for (const d of declared) {
    if (!byId.has(d.id)) byId.set(d.id, [])
    byId.get(d.id).push(d)
  }
  for (const [id, list] of byId) {
    if (!list[0].breaking) continue
    if (!list.some((d) => ANCHOR_KINDS[d.kind] === 'forcing')) {
      v.push(`${id} is breaking and every anchor it carries is observing. A spec is not a mechanism`)
    }
  }

  // @sol-invariant-end ANC-05

  // @sol-invariant ANC-08 scan
  // Rule 6: the anchor names a place this repository admits. Measured on 2026-11-01, before the
  // rule existed: 20 of the 83 declared anchors named one it does not, and every one of them was
  // reported by rules 2 and 3 as ordinary debt, because a path that no runner reads and a path whose
  // wave has not come are the same absence to a gate that only asks whether the file is there. The
  // eleven guards would each have landed outside the register, and nine specs under a directory
  // `guarantee_tree.ts` refuses, which is a mechanism built and then run by nobody: R4 with the
  // anchor pointing at it.
  const taxonomy = testTaxonomy(files)
  const guardDir = registerDir(files)
  const placeSeen = new Set()
  for (const d of declared) {
    const key = `${d.id}|${d.kind}|${d.path}`
    if (placeSeen.has(key)) continue
    const why = placeOf(d.path, { taxonomy, guardDir, kind: d.kind })
    if (why) {
      placeSeen.add(key)
      v.push(`${d.id}: anchor ${why}`)
    }
  }
  // @sol-invariant-end ANC-08

  // @sol-invariant ANC-06 scan
  // The review ledger. Never a violation, by design.
  const review = []
  for (const m of markers) {
    const key = m.id + '|' + m.kind + '|' + m.path
    if (ledger[key] && ledger[key] !== m.hash) review.push(`${m.path}:${m.line}  ${m.id} ${m.kind} changed since it was last reviewed`)
    else if (!ledger[key]) review.push(`${m.path}:${m.line}  ${m.id} ${m.kind} has never been reviewed`)
  }
  // @sol-invariant-end ANC-06

  // The debt list only shrinks. An entry whose anchor now resolves, or that names an anchor no
  // document declares, is a violation, so closing a debt means deleting its line and a line cannot
  // be parked there for an anchor that was never designed.
  const declaredKeys = new Set(declared.map((d) => `${d.id}|${d.kind}|${d.path}`))
  for (const key of Object.keys(owed)) {
    if (!declaredKeys.has(key)) {
      v.push(`anchor-debt.json lists ${key}, and no document declares that anchor`)
    } else if (!debtUsed.has(key) && !awaitingKeys.has(key)) {
      v.push(`anchor-debt.json still lists ${key}, which the scan now reaches. Delete the line`)
    }
  }

  return { violations: v, markers, review, awaiting, debt, resolved: markers.length, declaredCount: declared.length, sourceRootsPresent: present }
}

/**
 * Directories the scan does not enter. `build`, `dist`, `coverage` and `temp` joined the list on
 * 2026-09-19, before wave 2 produces any of them: a compiled copy of an anchored source carries the
 * same `@sol-invariant` markers, and rule 4 would then report each one as a marker no invariant
 * declares, once per emitted file. Added by the closing round of wave 0.
 */
const NOT_WALKED = new Set(['node_modules', '.git', 'build', 'dist', 'coverage', 'temp'])

function walk(root, out) {
  if (!existsSync(root)) return
  for (const e of readdirSync(root)) {
    if (NOT_WALKED.has(e) || e.startsWith('_evidence')) continue
    const p = join(root, e).replace(/\\/g, '/')
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(mjs|js|ts|tsx|sql|stub)$/.test(e)) out.set(p, readFileSync(p, 'utf8'))
  }
}

function selfTest() {
  const doc = (anchors, verdict = 'Additive.') =>
    new Map([['a.md', `**AAA-01. A claim.**\n\n*Additive or breaking.* ${verdict}\n\n*Anchors.*\n${anchors}\n\n`]])
  const src = (text) => new Map([['x.ts', text]])
  const good = '- `choke` `x.ts` must contain `withRowScope`'
  // The fixtures build their markers by concatenation rather than writing them literally. A literal
  // marker in this file is a marker in a file the real scan reaches, so on the first production run
  // this self-test's own fixtures were reported as three orphan markers and an unclosed one. The
  // regexes under test are still the real ones; only the fixture text is assembled.
  const TAG = '@sol-' + 'invariant'
  const open = (id, kind) => `// ${TAG} ${id} ${kind}`
  const close = (id) => `// ${TAG}-end ${id}`
  const marked = [open('AAA-01', 'choke'), 'export function withRowScope() {}', close('AAA-01'), ''].join('\n')
  const run = (docs, files, ledger = {}, present = true, anchorDebt = {}) => {
    const { declared, malformed } = parseDeclared(docs)
    return validate({ declared, malformed, files, ledger, sourceRootsPresent: present, anchorDebt })
  }
  const future = '- `choke` `packages/sol/x.ts` must contain `withRowScope`'

  /**
   * Rule 6's fixture: the two authorities present in the scanned set, and the anchor under test
   * declared as debt so the only rule left that can speak is rule 6.
   */
  const taxonomy = (empty = false, comment = '') =>
    [
      `export const GUARANTEES = [${comment ? '\n' + comment + '\n' : ''}${empty ? '' : "'isolation', 'security'"}] as const`,
      `export const HARNESS_LEAVES = [${empty ? '' : "'unit', 'integration'"}] as const`,
      `export const ARCHITECTURE_TIERS = [${empty ? '' : "'boundaries', 'contracts'"}] as const`,
      `export const INTEGRATION_TIERS = [${empty ? '' : "'drivers', 'fault_injection'"}] as const`,
      `export const TOP_LEVEL_DIRS = [${empty ? '' : "'@guarantees', '@architecture', '@integration', 'helpers', 'fixtures'"}] as const`,
    ].join('\n')
  const place = (anchor, { empty = false, comment = '' } = {}) => {
    const m = ANCHOR_LINE.exec(anchor)
    const files = new Map([
      [TAXONOMY_FILE, taxonomy(empty, comment)],
      ['scripts/' + REGISTER_FILE, 'export const REGISTER = []\n'],
    ])
    return run(doc(anchor), files, {}, ['packages'], { unbuilt: { [`AAA-01|${m[1]}|${m[2]}`]: 'wave 9, with a document' } })
  }

  const cases = [
    ['an anchor under a source root that does not exist yet is awaiting, not a violation', () => run(doc(future), src(''), {}, []), 0],
    ['the same anchor once the root exists and the file is missing fails', () => run(doc(future), src(''), {}, ['packages']), 1],
    ['an anchor under a tool root that the scan did not reach fails whatever roots exist', () => run(doc('- `choke` `design/sol-build/missing.mjs` must contain `withRowScope`'), src(''), {}, []), 1],
    // The root is the anchor's own, not a fixed name: an anchor under src/ awaits src/, and the
    // presence of packages/ says nothing about it. The mutant that hardcodes 'packages' fails both.
    ['an anchor under src/ awaits its own root while packages/ exists', () => run(doc('- `choke` `src/x.ts` must contain `withRowScope`'), src(''), {}, ['packages']), 0],
    ['the same src/ anchor once src/ exists and the file is missing fails', () => run(doc('- `choke` `src/x.ts` must contain `withRowScope`'), src(''), {}, ['src']), 1],
    ['a resolved anchor passes', () => run(doc(good), src(marked)), 0],
    ['a declared anchor with no marker fails', () => run(doc(good), src('export function withRowScope() {}\n')), 1],
    ['an absent pattern fails', () => run(doc(good), src(marked.replace('withRowScope', 'withScope')), {}), 1],
    ['a marker no invariant declares fails', () => run(doc(good), src(marked + [open('AAA-02', 'spec'), close('AAA-02'), ''].join('\n'))), 1],
    ['an unclosed marker fails', () => run(doc(good), src([open('AAA-01', 'choke'), 'export function withRowScope() {}', ''].join('\n'))), 2],
    ['an end marker with no opener fails', () => run(doc(good), src([marked, close('AAA-09'), ''].join('\n'))), 1],
    ['an unknown kind fails', () => run(doc('- `magic` `x.ts` must contain `withRowScope`'), src(marked.replace('choke', 'magic'))), 1],
    ['a breaking invariant anchored only to a spec fails', () => run(doc('- `spec` `x.ts` must contain `withRowScope`', 'Breaking.'), src(marked.replace('choke', 'spec'))), 1],
    ['a breaking invariant with one forcing anchor passes', () => run(doc(good, 'Breaking.'), src(marked)), 0],
    ['an Anchors field with nothing under it fails', () => run(doc(''), src(marked)), 2],
    ['an anchor line that does not parse fails', () => run(doc('- choke x.ts contains withRowScope'), src(marked)), 2],
    ['a malformed line is reported once, not twice', () => run(doc('- choke x.ts contains withRowScope'), src('')), 1],
    ['a changed fragment is a report and not a violation', () => run(doc(good), src(marked), { 'AAA-01|choke|x.ts': 'deadbeefdeadbeef' }), 0],

    // RULE 6. Each case anchors into a path the fixtures do not carry and declares it as debt, so
    // rules 2 and 3 are silent and the count is rule 6's alone. The fixture taxonomy is a strict
    // SUBSET of the real `guarantees.ts`, which is what makes a case that passes by accidentally
    // agreeing with the shipped values impossible: `security` is a guarantee here and `behavior` is
    // not, `docs` is a real tier and is absent here.
    ['a spec in a tier the taxonomy admits passes', () => place('- `spec` `packages/sol/tests/@guarantees/isolation/unit/a.spec.ts` must contain `x`'), 0],
    ['a spec under a top-level directory the taxonomy refuses fails', () => place('- `spec` `packages/sol/tests/unit/scope/a.spec.ts` must contain `x`'), 1],
    ['a spec under a guarantee nobody declares fails', () => place('- `spec` `packages/sol/tests/@guarantees/egress/unit/a.spec.ts` must contain `x`'), 1],
    ['a spec under a guarantee with no harness leaf fails', () => place('- `spec` `packages/sol/tests/@guarantees/isolation/a.spec.ts` must contain `x`'), 1],
    ['a spec under @architecture with no tier fails', () => place('- `spec` `packages/sol/tests/@architecture/a.spec.ts` must contain `x`'), 1],
    ['a spec under an architecture tier nobody declares fails', () => place('- `spec` `packages/sol/tests/@architecture/mutants/a.mjs` must contain `x`'), 1],
    ['a spec under an integration tier nobody declares fails', () => place('- `spec` `packages/sol/tests/@integration/smoke/a.spec.ts` must contain `x`'), 1],
    ['a helper path needs no tier', () => place('- `spec` `packages/sol/tests/helpers/a.ts` must contain `x`'), 0],
    ['a guard outside the register directory fails', () => place('- `scan` `packages/sol/scripts/check-a.mjs` must contain `x`'), 1],
    ['the same guard inside the register directory passes', () => place('- `scan` `scripts/check-a.mjs` must contain `x`'), 0],
    // Finding 1 of the closing round: the subject is the KIND, so a guard parked in a directory with
    // no `scripts/` in its name is the same defect and was green under the first version of the rule.
    ['a scan in a directory that is not the register\'s fails whatever it is called', () => place('- `scan` `packages/sol/bin/check-a.mjs` must contain `x`'), 1],
    ['this bundle\'s own gates are scans and are not in the register', () => place('- `scan` `design/sol-build/check-a.mjs` must contain `x`'), 0],
    // And fail-open the other way: a quoted word inside a comment in the taxonomy file is not a
    // member, or a comment naming `egress` would admit the anchor the rule exists to refuse.
    [
      'a guarantee named only in a comment is not a member',
      () => place('- `spec` `packages/sol/tests/@guarantees/egress/unit/a.spec.ts` must contain `x`', { comment: "  // 'egress' was considered" }),
      1,
    ],
    // The authorities are read, never assumed. On a tree with no code both are absent, which is
    // every tree before wave 1 and every fixture above this block, and the rule then says nothing
    // rather than failing the design-only state.
    ['with no authority in the tree the rule says nothing', () => run(doc('- `spec` `packages/sol/tests/unit/a.spec.ts` must contain `x`'), src(''), {}, ['packages'], { unbuilt: { 'AAA-01|spec|packages/sol/tests/unit/a.spec.ts': 'wave 9' } }), 0],
    // An authority whose arrays are empty is not an authority: reading one would make every tests
    // path a violation, which is the R6 collapse of "nothing declared" into "nothing admitted".
    ['an empty taxonomy is not an authority', () => place('- `spec` `packages/sol/tests/unit/a.spec.ts` must contain `x`', { empty: true }), 0],
  ]
  let bad = 0
  for (const [name, fn, want] of cases) {
    const r = fn()
    const ok = r.violations.length === want
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${name}  (violaciones: ${r.violations.length}, esperadas: ${want})`)
    if (!ok) for (const x of r.violations) console.log(`        ${x}`)
  }
  const r = run(doc(good), src(marked), { 'AAA-01|choke|x.ts': 'deadbeefdeadbeef' })
  const ok = r.review.length === 1
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FALLA'}  el fragmento cambiado SI aparece en el informe  (informe: ${r.review.length})`)
  // The awaiting outcome is counted, not only tolerated: a run that reports zero violations and zero
  // awaiting anchors over a block that declares one is the silent pass the docblock forbids.
  const w = run(doc(future), src(''), {}, [])
  // The line carries the kind, or two anchors of different kinds on one file print one line twice.
  const okW = w.awaiting.length === 1 && w.awaiting[0].includes('AAA-01: choke packages/sol/x.ts')
  if (!okW) bad++
  console.log(`${okW ? 'ok  ' : 'FALLA'}  el ancla hacia un arbol ausente SI aparece como en espera, con su tipo  (en espera: ${w.awaiting.length})`)
  // The detection main() hands validate(): a present root is listed, an absent one is not.
  const seen = presentRoots((r) => r === 'packages')
  const okP = seen.length === 1 && seen[0] === 'packages'
  if (!okP) bad++
  console.log(`${okP ? 'ok  ' : 'FALLA'}  la deteccion de raices lista la raiz presente  (presentes: ${seen.join(',')})`)
  const none = presentRoots(() => false)
  const okN = none.length === 0
  if (!okN) bad++
  console.log(`${okN ? 'ok  ' : 'FALLA'}  la deteccion de raices no lista ninguna cuando ninguna existe  (presentes: ${none.length})`)

  // The declared-debt rules. `future` is an anchor into packages/ that no file satisfies; `present`
  // is the list of roots that exist, so `['packages']` is the state wave 1 creates.
  const KEY = 'AAA-01|choke|packages/sol/x.ts'
  const d1 = run(doc(future), src(''), {}, ['packages'], {})
  const okD1 = d1.violations.length === 1 && d1.violations[0].includes('which the scan did not reach') && d1.debt.length === 0
  if (!okD1) bad++
  console.log(`${okD1 ? 'ok  ' : 'FALLA'}  un ancla sin resolver que NO esta en la lista es violacion  (violaciones: ${d1.violations.length})`)

  const d2 = run(doc(future), src(''), {}, ['packages'], { unbuilt: { [KEY]: 'wave 4, with 06-isolation.md' } })
  const okD2 = d2.violations.length === 0 && d2.debt.length === 1 && d2.debt[0].includes('wave 4')
  if (!okD2) bad++
  console.log(`${okD2 ? 'ok  ' : 'FALLA'}  la misma ancla declarada como deuda se informa y no falla  (deuda: ${d2.debt.length})`)

  // The list only shrinks: an entry whose anchor now resolves has to be deleted.
  const d3 = run(doc(good), src(marked), {}, ['packages'], { unbuilt: { 'AAA-01|choke|x.ts': 'wave 4, with 06-isolation.md' } })
  const okD3 = d3.violations.some((x) => x.includes('which the scan now reaches. Delete the line'))
  if (!okD3) bad++
  console.log(`${okD3 ? 'ok  ' : 'FALLA'}  una entrada cuya ancla ya resuelve exige borrarse  (violaciones: ${d3.violations.length})`)

  // THE STATE THE CARRY CREATES: the file is here and its mechanism is not. `src('')` writes x.ts
  // with no marker and without the pattern, which is exactly a carried file whose hardening wave 4
  // has not written yet. Before 2026-09-24 this was two violations whatever the ledger said.
  const dc1 = run(doc(good), src(''), {}, ['packages'], { unbuilt: { 'AAA-01|choke|x.ts': 'wave 4, with 06-isolation.md' } })
  const okDC1 = dc1.violations.length === 0 && dc1.debt.length === 1 && dc1.debt[0].includes('marker pending')
  if (!okDC1) bad++
  console.log(
    `${okDC1 ? 'ok  ' : 'FALLA'}  un fichero acarreado sin su marca, declarado como deuda, se informa y no falla  ` +
      `(violaciones: ${dc1.violations.length}, deuda: ${dc1.debt.length})`
  )
  // The mutant of that permission, and it is the one that matters: the same file with no debt row
  // is still two violations, so declaring the wave is what buys the silence and nothing else.
  const dc2 = run(doc(good), src(''), {}, ['packages'], {})
  const okDC2 = dc2.violations.length === 2 && dc2.debt.length === 0
  if (!okDC2) bad++
  console.log(
    `${okDC2 ? 'ok  ' : 'FALLA'}  el mismo fichero sin fila de deuda sigue siendo dos violaciones  ` +
      `(violaciones: ${dc2.violations.length}, esperadas 2)`
  )
  // And the debt must not survive the mechanism landing: once the marker and the pattern are there,
  // the entry is stale and the line has to go, which is the rule that makes the list only shrink.
  const dc3 = run(doc(good), src(marked), {}, ['packages'], { unbuilt: { 'AAA-01|choke|x.ts': 'wave 4, with 06-isolation.md' } })
  const okDC3 = dc3.violations.some((x) => x.includes('Delete the line')) && dc3.debt.length === 0
  if (!okDC3) bad++
  console.log(
    `${okDC3 ? 'ok  ' : 'FALLA'}  cuando la marca aterriza, la fila de deuda se declara rancia  ` +
      `(violaciones: ${dc3.violations.length}, deuda: ${dc3.debt.length})`
  )
  // A marked anchor whose pattern has left is still the control firing, debt row or not: the debt
  // covers "not built yet", never "built and then broken".
  const dc4 = run(doc(good), src(marked.replace('withRowScope', 'withScope')), {}, ['packages'], { unbuilt: { 'AAA-01|choke|x.ts': 'wave 4' } })
  const okDC4 = dc4.violations.some((x) => x.includes('no longer contains'))
  if (!okDC4) bad++
  console.log(
    `${okDC4 ? 'ok  ' : 'FALLA'}  un ancla marcada cuyo patron se fue sigue fallando aunque haya fila de deuda  ` +
      `(violaciones: ${dc4.violations.length})`
  )

  const d4 = run(doc(good), src(marked), {}, ['packages'], { unbuilt: { 'ZZZ-99|choke|packages/sol/ghost.ts': 'wave 4' } })
  const okD4 = d4.violations.some((x) => x.includes('no document declares that anchor'))
  if (!okD4) bad++
  console.log(`${okD4 ? 'ok  ' : 'FALLA'}  una entrada que ningun documento declara es violacion  (violaciones: ${d4.violations.length})`)

  // The null mutant of d3, and the defect it was written for: with the root ABSENT the anchor is
  // awaiting, not resolved, so its debt entry must not read as stale. Before this case every entry
  // in the shipped list was reported as "delete it" on every tree without packages/.
  const d5 = run(doc(future), src(''), {}, [], { unbuilt: { [KEY]: 'wave 4, with 06-isolation.md' } })
  const okD5 = d5.violations.length === 0 && d5.awaiting.length === 1 && d5.debt.length === 0
  if (!okD5) bad++
  console.log(`${okD5 ? 'ok  ' : 'FALLA'}  con la raiz ausente la entrada de deuda NO se declara rancia  (violaciones: ${d5.violations.length})`)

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
    readdirSync(DIR).filter((f) => /^\d\d-.*\.md$/.test(f)).sort().map((f) => [f, readFileSync(join(DIR, f), 'utf8')])
  )
  const files = new Map()
  for (const r of [...TOOL_ROOTS, ...SOURCE_ROOTS]) walk(r, files)
  const sourceRootsPresent = presentRoots()
  const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')).hashes ?? {} : {}
  const { declared, malformed } = parseDeclared(docs)
  const anchorDebt = existsSync(DEBT) ? JSON.parse(readFileSync(DEBT, 'utf8')) : {}
  const r = validate({ declared, malformed, files, ledger, sourceRootsPresent, anchorDebt })

  if (process.argv.includes('--accept-review')) {
    const hashes = Object.fromEntries(r.markers.map((m) => [m.id + '|' + m.kind + '|' + m.path, m.hash]))
    writeFileSync(
      LEDGER,
      JSON.stringify(
        {
          _: [
            'The review ledger for invariant anchors. A changed hash means the fragment under a marker',
            'moved since somebody last looked at it, and it is REPORTED and never fails a run.',
            '23-invariant-anchors.md ANC-06 carries why: a hash that breaks the build fires on',
            'formatting and on renaming a local, and a gate that fires on legitimate edits is a gate',
            'that gets switched off. Regenerate with --accept-review after reviewing the report.',
          ],
          hashes,
        },
        null,
        2
      ) + '\n'
    )
    console.log(`libro de revision escrito: ${Object.keys(hashes).length} fragmentos`)
  }

  // "Nothing to check" and "everything checked" are the R6 collapse this bundle is named after, so
  // the absence of a source tree is reported as its own outcome and never as a green run.
  const where = sourceRootsPresent.length ? sourceRootsPresent.join(', ') : 'SIN ARBOL DE FUENTES'
  console.log(
    `anclas declaradas: ${r.declaredCount}   marcadores resueltos: ${r.resolved}   en espera de arbol: ${r.awaiting.length}   deuda declarada: ${r.debt.length}   arbol de produccion: ${where}`
  )
  for (const x of r.awaiting) console.log(`EN ESPERA  ${x}`)
  for (const x of r.debt) console.log(`DEUDA      ${x}`)
  for (const x of r.review) console.log(`REVISAR    ${x}`)
  for (const x of r.violations) console.log(`VIOLACION  ${x}`)
  process.exitCode = r.violations.length > 0 ? 1 : 0
}
}
