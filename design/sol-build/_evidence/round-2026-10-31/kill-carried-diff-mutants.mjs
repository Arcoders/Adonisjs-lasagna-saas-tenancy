#!/usr/bin/env node
/**
 * The mutant campaign over `scripts/check-carried-diff.mjs`, the carried-diff gate item 1 of
 * `20-execution.md`'s wave 2 fixes and section G of `WAVE-2-2026-10-31-the-carry.md` owed.
 *
 * WHY IT IS COMMITTED. The same round that owed the gate measured that six of twelve mutants of
 * `carry-apply.mjs` survived its 16-case self-test, and that one of the six corrupted 111 of the
 * carry's 280 outputs. A gate written to close that round's findings 3, 4 and 5 cannot be landed on
 * the word of its own exit code, so each rule of it is broken here on purpose and the suite is
 * required to notice. The null mutant, the unchanged copy, must stay green: a campaign where
 * everything is red proves nothing.
 *
 * WHAT IT DOES. It assembles a scratch root holding only what the gate reads, the two design modules
 * it imports, the ledger, the carry census, every landing destination and the declaration homes, with
 * a junction to the repository's `node_modules` so `typescript` resolves. It then plants one edit per
 * mutant in the copied gate, runs that copy's `--self-test` and asserts the exit code. Nothing is
 * written in the repository and no corpus is needed, because every rule has a pure form the suite
 * reaches with fixtures.
 *
 * This is not a scanner and declares no corpus. It measures the repository it sits in.
 *
 * Run:  node design/sol-build/_evidence/round-2026-10-31/kill-carried-diff-mutants.mjs
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..', '..', '..')
const GATE = 'scripts/check-carried-diff.mjs'

/**
 * Each mutant is one edit a maintainer could plausibly make, with the case that must catch it. A
 * mutant whose `find` is not in the source is a campaign that stopped matching the gate, which is
 * reported rather than counted as a kill.
 */
const MUTANTS = [
  // --- rule 1 -------------------------------------------------------------------------------
  { id: 'M1', rule: 1, what: 'the reversed blob is never compared with the row', find: 'if (got !== row.frozenBlob) {', replace: 'if (false) {', caught: 'a hand edit in the body, and a frozenBlob of forty zeros' },
  { id: 'M2', rule: 1, what: 'a recorded edit the file does not carry is not reported', find: 'if (k !== pairs.length) {', replace: 'if (false) {', caught: 'a recorded edit the file does not carry' },
  { id: 'M3', rule: 1, what: 'any tail is accepted as the appended named export', find: 'if (!body.endsWith(row.namedExport)) {', replace: 'if (false) {', caught: 'a recorded named export that is not the tail' },
  { id: 'M4', rule: 1, what: 'the cursor stops stitching the text between two edits', find: 'out += body.slice(cursor, site.start) + pairs[k][0]', replace: 'out += body.slice(0, site.start) + pairs[k][0]', caught: 'two edits reverse and the text between them survives' },
  { id: 'M5', rule: 1, what: 'a missing landing file is skipped instead of reported', find: "violations.push(`${frozen}: the ledger says it landed at ${row.to} and there is no file there`)", replace: 'void 0', caught: 'a missing landing file' },

  // --- rule 2 -------------------------------------------------------------------------------
  { id: 'M6', rule: 2, what: 'a ledger row whose verdict is no longer `carried` passes', find: 'if (!carried.has(frozen)) {', replace: 'if (false) {', caught: 'a ledger row re-verdicted to rewritten' },
  { id: 'M7', rule: 2, what: 'the backward direction is dropped, so a carried row needs no entry', find: '  for (const frozen of carried) {', replace: '  for (const frozen of []) {', caught: 'a carried row with no ledger entry' },
  { id: 'M8', rule: 2, what: "a ledger `to` disagreeing with the manifest passes", find: 'if (ledger[frozen].to !== row[0]) {', replace: 'if (false) {', caught: 'a ledger `to` disagreeing with the manifest' },

  // --- rule 3 -------------------------------------------------------------------------------
  { id: 'M9', rule: 3, what: 'every destination is taken as present', find: '    if (exists(row[0])) {', replace: '    if (true) {', caught: 'a deleted landing file' },
  { id: 'M10', rule: 3, what: 'a dropped or departing row is asked for a file it has none of', find: "r[2] === 'carried' || r[2] === 'rewritten')\n", replace: "true)\n", caught: 'a dropped and a departing row need no file' },

  // --- rule 4 -------------------------------------------------------------------------------
  { id: 'M11', rule: 4, what: 'the census digest is not compared', find: 'if (sha !== row.sha256) {', replace: 'if (false) {', caught: 'a body the census does not digest to' },
  { id: 'M12', rule: 4, what: 'a census measured at another commit is accepted', find: 'if (census.frozenAt !== FROZEN_COMMIT) {', replace: 'if (false) {', caught: 'a census measured at another commit' },
  { id: 'M13', rule: 4, what: 'the byte and newline counts are not compared', find: 'if (newlines !== row.newlines || onDisk !== row.bytes) {', replace: 'if (false) {', caught: 'a byte count the census disagrees with' },
  { id: 'M14', rule: 4, what: 'CRLF is not folded before digesting, so a CRLF frozen body never holds', find: "const normalised = back.replace(/\\r\\n/g, '\\n')", replace: 'const normalised = back', caught: 'a CRLF frozen body held through the fold' },
  { id: 'M15', rule: 4, what: 'the git blob id is not compared', find: 'if (real !== row.frozenBlob) {', replace: 'if (false) {', caught: 'a frozenBlob git disagrees with' },
  { id: 'M16', rule: 4, what: 'a ledger row the frozen tree has no file for passes', find: 'if (!real) {', replace: 'if (false && !real) {', caught: 'a row the frozen tree has no file for' },
  { id: 'M17', rule: 4, what: 'ls-tree lines are read without their type, so a tree id reads as a blob', find: '/^\\d+ blob ([0-9a-f]{40})\\t(.+)$/', replace: '/^\\d+ \\w+ ([0-9a-f]{40})\\t(.+)$/', caught: 'ls-tree is read by mode, type and tab, and a tree is not a blob' },

  // --- rule 5, the tokeniser ----------------------------------------------------------------
  { id: 'M18', rule: 5, what: 'JSDoc nodes are not dropped, so a doc comment is a code difference', find: '    if (isJsDocKind(node.kind)) return', replace: '    if (false) return', caught: 'a doc comment is dropped' },
  { id: 'M19', rule: 5, what: 'the specifier mapping is ignored, so every moved import reads as a change', find: '      if (site) {', replace: '      if (false) {', caught: 'a mapped specifier replaces the literal and nothing else' },
  { id: 'M20', rule: 5, what: 'every string literal is mapped, not only a specifier site', find: 'const site = sites.get(node.getStart(sf) + 1)', replace: 'const site = sites.get(node.getStart(sf) + 1) ?? { spec: node.getText(sf) }', caught: 'a string that is not a specifier is left alone' },

  // --- rule 5, the judgement ----------------------------------------------------------------
  { id: 'M21', rule: 5, what: 'no difference is ever unexplained', find: '    unexplained.push({', replace: '    if (false) unexplained.push({', caught: 'a flipped operator under doc-comment' },
  { id: 'M22', rule: 5, what: 'an inserted export keyword is admitted whatever the reasons say', find: 'if (admitsExport && inserted) {', replace: 'if (inserted) {', caught: 'the same insertion under doc-comment alone' },
  { id: 'M23', rule: 5, what: 'a dropped comma is admitted whatever the reasons say', find: 'if (admitsComma && dropped) {', replace: 'if (dropped) {', caught: 'a dropped comma under doc-comment alone' },
  { id: 'M24', rule: 5, what: 'the appended named export is stripped even when the frozen body had it', find: "if (frozenTokens.slice(-4).join('\\u0000') === tail.join('\\u0000')) return { tokens: treeTokens, appended: null }", replace: 'void 0', caught: 'a named export the frozen body already had is not stripped' },
  { id: 'M25', rule: 5, what: 'a tail that is not an export clause is taken for one', find: '  if (!shaped) return { tokens: treeTokens, appended: null }', replace: '  void shaped', caught: 'an export the tail does not carry is not invented' },
  { id: 'M26', rule: 5, what: 'a row that is not TypeScript is judged by the token stream anyway', find: "    if (!frozen.endsWith('.ts')) {", replace: '    if (false) {', caught: 'a mechanical row that is not TypeScript is red rather than judged' },

  // --- the mapper and the homes -------------------------------------------------------------
  { id: 'M27', rule: 'homes', what: 'the declaration homes are ignored by the mapper', find: '    const mapped = home ?? own', replace: '    const mapped = own', caught: 'a bound name with a home goes to the home' },
  { id: 'M28', rule: 'homes', what: 'the brace clause is read even when it belongs to an earlier statement', find: "  if (open < source.lastIndexOf('import', specStart)) return []", replace: '  void open', caught: 'a brace before the import statement binds nothing' },
  { id: 'M29', rule: 'homes', what: 'a home that declares nothing of the name passes', find: '      if (!homeNames.includes(name)) {', replace: '      if (false) {', caught: 'a home that does not declare the name' },
  { id: 'M30', rule: 'homes', what: 'an entry whose target still declares the name passes', find: '      if (ownNames !== null && ownNames.includes(name)) {', replace: '      if (false) {', caught: 'an entry whose target still declares the name' },
  { id: 'M31', rule: 'homes', what: 'a home may be hung on a row of any verdict', find: "    if (!row || row[2] !== 'rewritten') {", replace: '    if (false) {', caught: 'a target that is not a rewritten row' },
  { id: 'M32', rule: 'homes', what: 'a home that does not exist passes', find: '      if (homeNames === null) {', replace: '      if (false && homeNames === null) {', caught: 'a home that does not exist' },

  // --- rule 5, the re-derivation ------------------------------------------------------------
  { id: 'M35', rule: 5, what: 'the recorded pairs are never compared with the re-derived ones', find: "    if (recorded !== got) {", replace: '    if (false) {', caught: 'a recorded pair the mapping does not produce at all' },
  { id: 'M36', rule: 5, what: 'every row is skipped, so the re-derivation measures nothing', find: "    if (source === null || !frozen.endsWith('.ts')) continue", replace: '    if (true) continue', caught: 'and the pair is counted' },
  { id: 'M37', rule: 5, what: 'a specifier whose text does not change is recorded as an edit', find: '      if (!next || next === site.spec) continue', replace: '      if (!next) continue', caught: 'a specifier whose text does not change is not a recorded edit' },
  { id: 'M38', rule: 5, what: 'a bare specifier joins the re-derivation', find: "      if (!site.spec.startsWith('.')) continue", replace: '      if (false) continue', caught: 'a bare specifier is not re-derived' },

  // --- the wiring -----------------------------------------------------------------------------
  { id: 'M33', rule: 'exit', what: 'the gate prints its failures and exits 0', find: '    process.exit(1)\n  }\n  console.log(\'check-carried-diff: OK\')', replace: "  }\n  console.log('check-carried-diff: OK')", caught: 'the spawned cases over the real repository' },
  { id: 'M39', rule: 'exit', what: 'the environment variable is never read as a corpus', find: "?? (fromEnv || null)", replace: '?? null', caught: 'SOL_FROZEN_CORPUS is read as the corpus' },
  { id: 'M40', rule: 'exit', what: 'an all-whitespace environment variable is taken for a path', find: 'process.env.SOL_FROZEN_CORPUS?.trim()', replace: 'process.env.SOL_FROZEN_CORPUS', caught: 'an empty SOL_FROZEN_CORPUS is no corpus rather than a path' },
  { id: 'M34', rule: 'exit', what: 'a corpus that does not exist is accepted', find: '  if (corpus && !existsSync(corpus)) {', replace: '  if (false) {', caught: 'a corpus that does not exist is refused as missing' },

  // --- rule 6, added 2026-11-01 with the rule ------------------------------------------------
  // The rule exists because wave 3 edits carried bodies on purpose and 23 of the 186 ledgered rows
  // are in its subject set. M43 is the one to read: it makes rule 1 read the TREE for a declared row
  // instead of the landed body, which is the whole of the guarantee the user chose on 2026-11-01,
  // and exactly one case in the suite notices.
  { id: 'M41', rule: 6, what: 'an undeclared edit to a landed body passes', find: '    if (declared === null && onDisk !== atLanding) {', replace: '    if (false && declared === null && onDisk !== atLanding) {', caught: 'an undeclared edit, over both a carried and a rewritten row, and the spawned end-to-end case' },
  { id: 'M42', rule: 6, what: 'a declaration left behind by a reverted edit passes', find: '    if (declared !== null && onDisk === atLanding) {', replace: '    if (false && declared !== null && onDisk === atLanding) {', caught: 'a declaration over a body identical to the landed one, and its spawned case' },
  { id: 'M43', rule: 6, what: 'rule 1 reads the tree for a declared row, so a declaration stops holding anything', find: '    else if (!declared) value = read(destination)', replace: '    else if (true) value = read(destination)', caught: 'declaring it is green AND rule 1 still reverses all 186 from the landed body' },

  // --- the homes reader, added 2026-11-02 with wave 4's ISO-01 ---------------------------------
  // M43's subject MOVED when `readLanded` gained its first branch, and this campaign reported it as
  // "no longer applicable", which it calls a campaign that has stopped measuring the gate. The arm
  // M45 attacks is the one ISO-01 needed: a declaration home that is not a landing row has no frozen
  // path and therefore no wave-edits key, so without it the homes rule read the WORKING TREE for a
  // file the carry created and reported the tree's state as a fact about the carry.
  { id: 'M45', rule: 'homes', what: 'a declaration home that is not a landing row is judged against the tree again', find: '    if (!isRow) value = landed.has(destination) ?', replace: '    if (false) value = landed.has(destination) ?', caught: 'the two spawned cases that empty a non-row home and require the rule to hold' },
  { id: 'M44', rule: 6, what: 'a declaration keyed by anything at all is accepted', find: '    if (!landing.has(frozen)) {', replace: '    if (false) {', caught: 'a key spelled as a destination, and a declaration over a dropped or a departing row' },
]

/**
 * Ask whether every mutant still names code that is there, and write nothing.
 *
 * This campaign's own comments above M43 and M45 are the argument for the branch rather than a
 * decoration of it: M43's subject MOVED when `readLanded` gained its first branch, the campaign
 * reported it as no longer applicable, and the only thing that noticed was a person reading the
 * output. `scripts/check-mutant-campaigns.mjs` now asks every campaign this question in the per-item
 * line, so the next move is a red run rather than a line somebody reads.
 */
if (process.argv.includes('--dry-run')) {
  const gate = readFileSync(join(ROOT, GATE), 'utf8')
  let missing = 0
  for (const m of MUTANTS) {
    if (!gate.includes(m.find)) {
      console.log(`MISSING  ${m.id}  ${GATE}  ${JSON.stringify(m.find.slice(0, 70))}`)
      missing += 1
    }
  }
  console.log(
    missing === 0
      ? `dry run: all ${MUTANTS.length} mutant(s) still name code that is there`
      : `dry run: ${missing} target(s) absent, so the campaign has stopped measuring what it names`
  )
  process.exit(missing === 0 ? 0 : 1)
}

/** The scratch root: everything the gate reads, and a junction to node_modules so typescript resolves. */
function assemble(placement, homes, destinationRoot) {
  const root = mkdtempSync(join(tmpdir(), 'carried-diff-mutants-'))
  const take = (relative) => {
    const from = join(ROOT, relative)
    if (!existsSync(from)) return false
    mkdirSync(dirname(join(root, relative)), { recursive: true })
    copyFileSync(from, join(root, relative))
    return true
  }
  for (const relative of [
    GATE,
    'design/sol-build/build-carry-manifest.mjs',
    'design/sol-build/carry-apply.mjs',
    'design/sol-build/carry-readers.mjs',
    'design/sol-build/carry-ledger.json',
    'design/sol-build/_evidence/carry-surface.json',
  ]) {
    if (!take(relative)) throw new Error(`the campaign cannot assemble a root without ${relative}`)
  }
  let files = 0
  for (const row of Object.values(placement)) {
    if (row[2] !== 'carried' && row[2] !== 'rewritten') continue
    if (take(row[0])) files++
  }
  for (const names of Object.values(homes)) {
    for (const home of Object.values(names)) take(destinationRoot + home)
  }
  symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'junction')
  return { root, files }
}

/**
 * `SOL_LANDED_REPO` points the copied gate at the REAL repository for the landed state, which is the
 * one thing the scratch root cannot hold: rule 6 reads `git ls-tree` of the landed commit, and a
 * scratch directory is not a repository. Without it every mutant below would be killed by a refusal
 * with exit 2 rather than by a case, and the null mutant would be red, which this campaign's own
 * docblock says proves nothing.
 */
function run(root, args) {
  try {
    return {
      code: 0,
      out: execFileSync(process.execPath, [join(root, GATE), ...args], {
        encoding: 'utf8',
        stdio: 'pipe',
        env: { ...process.env, SOL_LANDED_REPO: ROOT },
      }),
    }
  } catch (error) {
    return { code: error.status ?? -1, out: (error.stdout ?? '') + (error.stderr ?? '') }
  }
}

const { PLACEMENT, DESTINATION_ROOT } = await import(`file://${join(ROOT, 'design/sol-build/build-carry-manifest.mjs').split('\\').join('/')}`)
const { DECLARATION_HOMES } = await import(`file://${join(ROOT, GATE).split('\\').join('/')}`)

const { root, files } = assemble(PLACEMENT, DECLARATION_HOMES, DESTINATION_ROOT)
const pristine = readFileSync(join(root, GATE), 'utf8')
console.log(`scratch root with ${files} landing file(s) and a node_modules junction: ${root}`)

let killed = 0
let survived = 0
let broken = 0
try {
  const nul = run(root, ['--self-test'])
  console.log(`null mutant (the unchanged copy): exit ${nul.code}  ${nul.out.trim().split('\n').slice(-1)[0]}`)
  if (nul.code !== 0) {
    console.error('the unchanged copy is RED, so nothing below means anything. Fix the assembly first.')
    console.error(nul.out.split('\n').slice(-12).join('\n'))
    process.exit(1)
  }

  for (const m of MUTANTS) {
    if (!pristine.includes(m.find)) {
      broken++
      console.log(`${m.id}  BROKEN CAMPAIGN  its edit is not in the gate any more: ${JSON.stringify(m.find.slice(0, 60))}`)
      continue
    }
    writeFileSync(join(root, GATE), pristine.replace(m.find, m.replace))
    const verdict = run(root, ['--self-test'])
    const first = (verdict.out.match(/^FAIL .*/m) ?? ['(no FAIL line)'])[0]
    if (verdict.code === 0) {
      survived++
      console.log(`${m.id}  SURVIVED  rule ${m.rule}: ${m.what}. The case that should have caught it is "${m.caught}"`)
    } else {
      killed++
      console.log(`${m.id}  killed    rule ${m.rule}: ${m.what}\n           ${first.slice(0, 150)}`)
    }
    writeFileSync(join(root, GATE), pristine)
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}

console.log(`\n${MUTANTS.length} mutant(s): ${killed} killed, ${survived} survived, ${broken} no longer applicable.`)
if (broken > 0) {
  console.error('A mutant whose edit is gone is a campaign that has stopped measuring the gate.')
  process.exit(1)
}
if (survived > 0) {
  console.error('A surviving mutant is a rule the suite does not hold. Add the case, do not delete the mutant.')
  process.exit(1)
}
