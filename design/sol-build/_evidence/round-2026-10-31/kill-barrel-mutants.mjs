#!/usr/bin/env node
/**
 * The mutant campaign over `scripts/check-barrel-covers-modules.mjs`, MFT-07's scan.
 *
 * WHY IT IS COMMITTED. The gate's own 62 cases are an exit code until something has broken the gate
 * and watched them notice. This bundle has the measurement that makes that worth the minutes: the
 * first pass of the campaign over the carried-diff gate left five mutants alive and all five were
 * cases that COULD NOT FAIL rather than rules the gate lacked. A suite is not a guard until a
 * campaign has tried to get past it.
 *
 * WHAT IT DOES. It assembles a scratch root holding the gate, the two modules it imports, a junction
 * to the repository's `node_modules` so `typescript` resolves, and a junction to `packages/sol` so the
 * two cases that judge the real package judge the real package. It then plants one edit per mutant in
 * the copied gate, runs that copy's `--self-test` and requires a non-zero exit. The null mutant, the
 * unchanged copy, must stay green: a campaign where everything is red proves nothing. Nothing is
 * written inside the repository.
 *
 * This is not a scanner and declares no corpus. It measures the repository it sits in.
 *
 * Run:  node design/sol-build/_evidence/round-2026-10-31/kill-barrel-mutants.mjs
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard of this shape reads false and the script exits 0 having examined nothing, which is how all 33
// of them were silent no-ops while `engines.node` still said `>=24.0.0`. A floor that is not read is
// not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..', '..', '..')
const GATE = 'scripts/check-barrel-covers-modules.mjs'

/**
 * Each mutant is one edit a maintainer could plausibly make, with the case that must catch it. A
 * mutant whose `find` is absent from the source is a campaign that stopped matching the gate, which
 * is reported rather than counted as a kill.
 */
const MUTANTS = [
  // --- rule 1, coverage ---------------------------------------------------------------------
  { id: 'M1', rule: 1, what: 'a module with no line is never reported', find: '        if (covered.has(rel)) continue', replace: '        if (true) continue', caught: 'a module with no line is red' },
  { id: 'M2', rule: 1, what: 'the barrel is read as a module of its own directory', find: '        if (rel === norm(entry.source)) continue', replace: '        void 0', caught: 'the null mutant is green' },
  { id: 'M3', rule: 1, what: 'a module re-exported twice passes', find: '      if (covered.has(target)) {', replace: '      if (false) {', caught: 'a module re-exported twice is red' },
  { id: 'M4', rule: 1, what: 'a barrel the exports map names and the disk lacks passes', find: '    if (!existsSync(abs(entry.source))) {', replace: '    if (false) {', caught: 'a barrel the exports map names and the disk lacks is red' },
  { id: 'M5', rule: 1, what: 'an entry with no owned directory passes', find: '    if (entry.dirs.length === 0) {', replace: '    if (false) {', caught: 'an entry the owner map gives no directory is red' },
  { id: 'M6', rule: 1, what: 'an exports key with no runtime target is skipped in silence', find: "    if (entry.kind === 'none') {", replace: '    if (false) {', caught: 'an exports key with no runtime target is red' },

  // --- rule 2, the form of a barrel ---------------------------------------------------------
  { id: 'M7', rule: 2, what: 'everything a barrel carries besides its lines is ignored', find: '    for (const other of shape.others) {', replace: '    for (const other of []) {', caught: 'a named re-export, an import and a declaration in a barrel' },
  { id: 'M8', rule: 2, what: 'a named export clause is read as a star line', find: '      !st.exportClause &&', replace: '      true &&', caught: 'a named re-export in a barrel is red' },
  { id: 'M9', rule: 2, what: 'a type-only star is read as a star line, so the runtime half is dropped in silence', find: '      !st.isTypeOnly &&', replace: '      true &&', caught: 'export type * from is red' },

  // --- rule 3, reach ------------------------------------------------------------------------
  { id: 'M10', rule: 3, what: 'a line may reach any directory, owned or not', find: '      if (!entry.dirs.includes(holder)) {', replace: '      if (false) {', caught: 'a line into a directory the entry does not own, and one into an unpublished subdirectory' },
  { id: 'M11', rule: 3, what: 'a line resolving to nothing passes', find: '      if (!existsSync(abs(target))) {', replace: '      if (false) {', caught: 'a line resolving to nothing is red' },
  { id: 'M12', rule: 3, what: 'a specifier with no .js extension passes', find: "      if (!line.specifier.endsWith('.js')) {", replace: '      if (false) {', caught: 'a line with no .js extension is red' },
  { id: 'M13', rule: 3, what: 'a bare specifier is resolved as if it were relative', find: '      if (!/^\\.\\.?\\//.test(line.specifier)) {', replace: '      if (false) {', caught: 'a bare specifier in a barrel is red' },
  { id: 'M14', rule: 3, what: 'the whole subtree counts as the directory, so a line into unpublished/ passes', find: '      const holder = posix.dirname(target)', replace: '      const holder = entry.dirs.find((d) => target.startsWith(`${d}/`)) ?? posix.dirname(target)', caught: 'a line into an unpublished subdirectory is red' },

  // --- rule 4, publishes something, which is finding 2 ---------------------------------------
  { id: 'M15', rule: 4, what: 'what a re-exported module publishes is never read', find: '      if (!starPublishes(readFileSync(abs(target), ', replace: '      if (false && !starPublishes(readFileSync(abs(target), ', caught: 'a default-only module with a line publishes nothing and is red' },
  { id: 'M16', rule: 4, what: 'a default binding counts as published', find: '    if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) continue', replace: '    void 0', caught: 'a default-only module with a line publishes nothing and is red' },
  { id: 'M17', rule: 4, what: 'an export default of a local binding counts as published', find: '    if (ts.isExportAssignment(st)) continue', replace: '    if (ts.isExportAssignment(st)) return true', caught: 'the const-then-default form is red too' },
  { id: 'M18', rule: 4, what: 'export { X as default } from counts as a named export', find: "      if ((st.exportClause.elements ?? []).some((el) => el.name.text !== 'default')) return true", replace: '      if ((st.exportClause.elements ?? []).length > 0) return true', caught: 'starPublishes: export { X as default } from publishes nothing' },

  // --- rule 5, module entries ----------------------------------------------------------------
  { id: 'M19', rule: 5, what: 'a barrel inside a module entry directory passes', find: '        if (!existsSync(abs(at))) continue', replace: '        if (true) continue', caught: 'a barrel inside a module entry directory is red' },
  { id: 'M20', rule: 5, what: 'every entry is read as a barrel entry, so a module entry owes coverage', find: "      kind: basename(module) === 'index' ? 'barrel' : 'module',", replace: "      kind: 'barrel',", caught: 'the null mutant is green, and the real package' },

  // --- rule 6, the owned directories, in both directions ------------------------------------
  { id: 'M21', rule: 6, what: 'an owned directory the disk does not have is skipped in silence', find: '      if (existsSync(abs(d))) continue', replace: '      if (true) continue', caught: 'an owned directory that does not exist and is not declared is red' },
  { id: 'M22', rule: 6, what: 'a declared directory that exists is accepted, so the list stops shrinking', find: '    if (existsSync(abs(d))) {', replace: '    if (false) {', caught: 'a declared directory that exists is red' },
  { id: 'M23', rule: 6, what: 'a declaration no entry owns is accepted', find: '    if (!ownedEverywhere.has(d)) {', replace: '    if (false) {', caught: 'a declared directory no entry owns is red' },
  { id: 'M24', rule: 6, what: 'a declaration with no reason is accepted', find: "    if (typeof why !== 'string' || why.trim().length < 20) {", replace: '    if (false) {', caught: 'a declaration with no reason is refused' },
  { id: 'M25', rule: 6, what: 'the debt file may carry a field nothing reads', find: "    if (!['_', 'pendingDirectories'].includes(k)) {", replace: '    if (false) {', caught: 'a debt file carrying a field nothing reads is refused' },

  // --- the wiring ---------------------------------------------------------------------------
  { id: 'M26', rule: 'exit', what: 'the gate prints its violations and exits 0', find: "    console.error(`check-barrel-covers-modules: ${violations.length} violation(s) over ${judged} package(s)`)\n    process.exit(1)", replace: "    console.error(`check-barrel-covers-modules: ${violations.length} violation(s) over ${judged} package(s)`)", caught: 'every planted defect, the real package included' },
  { id: 'M27', rule: 'exit', what: 'a run that judged no package reports success', find: '  if (judged === 0) {', replace: '  if (false) {', caught: 'a package with no owner map fails rather than passing over nothing' },
  { id: 'M28', rule: 'exit', what: 'an owner map present and unreadable becomes "not judged"', find: '    if (state.error) {', replace: '    if (false) {', caught: 'an owner map present and unreadable is a refusal with exit 2' },
  { id: 'M29', rule: 'exit', what: 'an argument the run does not take is ignored', find: '  if (chosen.error) {', replace: '  if (false) {', caught: 'an argument this run does not take is refused with exit 2' },
]

/**
 * Ask whether every mutant still names code that is there, and write nothing.
 *
 * `scripts/check-mutant-campaigns.mjs` runs this in the per-item line, and that is the whole reason
 * the branch exists: a mutant whose `find` string has moved prints a clean campaign over a target
 * that is no longer in the file, which is what ISO-07 did to five anchors in one commit on
 * 2026-11-02 with every gate green. The flag was invented on 2026-11-03 for the campaigns written
 * that week and never retroported here, so this campaign was one of three that nothing could ask.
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

/** The scratch root: the gate, what it imports, and junctions for node_modules and packages/sol. */
function assemble() {
  const root = mkdtempSync(join(tmpdir(), 'barrel-mutants-'))
  for (const relative of [GATE, 'scripts/abi-judgement.mjs', 'scripts/check-api-entry-coverage.mjs']) {
    mkdirSync(dirname(join(root, relative)), { recursive: true })
    copyFileSync(join(ROOT, relative), join(root, relative))
  }
  // A junction rather than a copy, for two different reasons. `node_modules` is where `typescript`
  // resolves from, and copying it is minutes. `packages/sol` is the subject of two cases, and a copy
  // of 300 modules would be a second tree that can drift from the one under review. The gate only
  // reads, so a junction is safe, and a junction needs no administrator on Windows.
  mkdirSync(join(root, 'packages'), { recursive: true })
  symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'junction')
  symlinkSync(join(ROOT, 'packages', 'sol'), join(root, 'packages', 'sol'), 'junction')
  return root
}

/** Run the copied gate's own self-test and read what a maintainer would read. */
function runSuite(root) {
  try {
    const out = execFileSync(process.execPath, [join(root, GATE), '--self-test'], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env },
    })
    return { code: 0, out }
  } catch (e) {
    return { code: typeof e.status === 'number' ? e.status : 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

function main() {
  const root = assemble()
  const original = readFileSync(join(ROOT, GATE), 'utf8')
  const gateAt = join(root, GATE)
  const alive = []
  const unmatched = []
  let killed = 0
  try {
    writeFileSync(gateAt, original)
    const nullRun = runSuite(root)
    if (nullRun.code !== 0) {
      console.error('the null mutant is RED, so this campaign measures nothing. Fix the suite first.')
      console.error(nullRun.out.slice(-2000))
      process.exit(1)
    }
    const cases = /self-test: (\d+) cases/.exec(nullRun.out)?.[1] ?? '?'
    console.log(`null mutant: green over ${cases} cases`)

    for (const m of MUTANTS) {
      if (!original.includes(m.find)) {
        unmatched.push(m)
        console.log(`${m.id}  UNMATCHED  rule ${m.rule}: ${m.what}`)
        continue
      }
      const count = original.split(m.find).length - 1
      writeFileSync(gateAt, original.replace(m.find, m.replace))
      const r = runSuite(root)
      if (r.code === 0) {
        alive.push(m)
        console.log(`${m.id}  ALIVE      rule ${m.rule}: ${m.what}`)
      } else {
        killed++
        const first = /^FAIL (.*)$/m.exec(r.out)?.[1] ?? r.out.split('\n').find((l) => l.startsWith('FAIL')) ?? '(no FAIL line)'
        console.log(`${m.id}  killed     rule ${m.rule}: ${m.what}${count > 1 ? ` [${count} sites, first patched]` : ''}`)
        console.log(`          first case to notice: ${first.slice(0, 160)}`)
      }
    }
    writeFileSync(gateAt, original)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }

  console.log(`\n${killed} killed, ${alive.length} alive, ${unmatched.length} unmatched, of ${MUTANTS.length} mutants`)
  if (unmatched.length > 0) {
    console.error('A mutant whose edit is not in the gate is a campaign that stopped matching it:')
    for (const m of unmatched) console.error(`  - ${m.id}: ${m.find}`)
  }
  if (alive.length > 0) {
    console.error('Mutants alive, each one a rule the suite does not reach:')
    for (const m of alive) console.error(`  - ${m.id} rule ${m.rule}: ${m.what} (expected to be caught by: ${m.caught})`)
  }
  if (alive.length > 0 || unmatched.length > 0) process.exit(1)
}

main()
