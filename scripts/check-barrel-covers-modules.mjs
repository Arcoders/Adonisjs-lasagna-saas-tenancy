#!/usr/bin/env node
/**
 * MFT-07's scan. `22-manifest.md`'s invariant names `check-barrel-covers-modules.mjs` as the thing
 * that makes its claim true, and until this file that name appeared in four committed documents, two
 * of them in the present tense, and nowhere on disk.
 *
 * WHY IT EXISTS, MEASURED RATHER THAN ARGUED. `20-execution.md`'s wave 2 fixes this scan BEFORE the
 * nineteen goldens, and the carry of 2026-10-31 wrote the goldens without it. Finding 2 of
 * `WAVE-2-2026-10-31-the-carry.md` reproduced what that costs: a default-only event module with an
 * `export *` line in its barrel, built, gives the ABI gate exit 0, appears in no golden, has zero
 * runtime keys and `npm run check` reports OK, because `export *` does not re-export a default
 * binding and nothing anywhere read a barrel against its directory. The module publishes nothing and
 * every gate agrees it is fine. That is the shape of demand 32, a symbol exported from its file and
 * reachable from nowhere, which this repository exists to make inexpressible.
 *
 * Today's content is clean: 124 lines over 17 barrel entries, every module covered and every line
 * publishing something. So this file changes no byte of sol and is not meant to. What it changes is
 * that the ordering becomes enforced rather than remembered, in the wave where the events and the
 * exceptions of waves 3 to 9 are still to be added.
 *
 * THE SIX RULES, and the second half of each is what a reviewer should read.
 *   1. COVERAGE. Every `.ts` module sitting directly in a directory a barrel entry owns appears in
 *      exactly one `export *` line of that entry's barrel. MFT-07's Statement. "Directly" is
 *      `24-layout.md` section 1's forced reading, not a preference: on the recursive reading the root
 *      entry `.` publishes the whole package and the nineteen entries collapse into one. A barrel the
 *      exports map names and the disk does not have is this rule too.
 *   2. FORM. A barrel carries `export * from './x.js'` lines and nothing else. MFT-07's Mechanism
 *      calls the alternative the conversion back to a hand list that a reviewer would otherwise
 *      regenerate the golden over. The `export { default as X } from` spelling is refused by name,
 *      because it is what the frozen `/events` and `/exceptions` barrels used for 38 of their lines
 *      and the user's decision of 2026-09-22 took the wide form with no exception.
 *   3. REACH. Every `export *` line resolves to a file that exists and sits directly in a directory
 *      that same entry owns. `24-layout.md` section 1 adds this rule to MFT-07 and says why: without
 *      it a barrel reaching a directory the scan does not read reopens demand 32's shape, and
 *      `src/<entry>/unpublished/` stops meaning anything, since a line into it would publish the very
 *      helper that moved there to avoid being published.
 *   4. PUBLISHES SOMETHING. A module a barrel line names declares at least one named export. This is
 *      finding 2 closed. Measured on 2026-09-22 over 36 default-only modules and again on 2026-10-01
 *      over 50, of which 34 export nothing else at all.
 *   5. MODULE ENTRIES HAVE NO BARREL. A directory owned by an entry whose exports target is a module
 *      rather than an `index.js` carries no `index.ts`. `24-layout.md` section 2 is what admits the
 *      two module entries, `./commands` and `./providers/sol_provider`, and its admission rests on
 *      there being no barrel: a barrel the exports map publishes nowhere is a door nothing reads.
 *   6. AN OWNED DIRECTORY EXISTS, OR ITS ABSENCE IS DECLARED. A directory the owner map gives an
 *      entry and the disk does not have is declared in `entry-directories.debt.json` with the reason,
 *      and a declared directory that exists is red, so the list only shrinks. One row today,
 *      `src/contracts/`, which `24-layout.md`'s table gives `/observability` with a file count of
 *      zero because CTR-02's interfaces arrive with `12-contracts.md` in wave 6. Without this rule a
 *      typo in a directory list drops a whole directory out of rule 1 in silence.
 *
 * WHAT IT CANNOT TELL. It reads source, so a `build/` that no longer follows `src/` is finding 13's
 * subject and not this gate's. It judges `export *` and not meaning: a module publishing a name no
 * host wants is ABI-04's, and a published surface that moved is the golden's. A nested star
 * re-export inside a judged module counts as publishing, since it forwards whatever its target
 * publishes, and where that target sits outside an owned directory this gate cannot see whether the
 * forwarding is empty. And it holds the owner map against the disk and never against
 * `24-layout.md`'s table, which is ABI-08's job in `abi-judgement.mjs` and is held there already, in
 * both directions per entry.
 *
 * ONE CLASS WILL MEET RULE 4 AND THE RULE IS RIGHT, so the repair is written here rather than left to
 * be rediscovered. A module whose whole content is a `declare module` augmentation publishes nothing by
 * nature, and inside an owned directory rule 1 requires a line for it and rule 4 then refuses it. The
 * repair is `24-layout.md` section 5's: a module that must not be published moves to
 * `src/<entry>/unpublished/`, which the entry does not own, and an augmentation reaches a host by being
 * in the program and through ABI-09's reach table in `entry-directories.json`, never through a barrel.
 * Sol's own two augmentation modules are not this class: `src/types/contracts.ts` and
 * `src/http_augmentations.ts` each declare real named exports beside their `declare module` block.
 *
 * WHY THE TWO READERS HERE ARE A PARSE, AND WHY NOT `declaredNames`. `carry-readers.mjs` ships a
 * tested `declaredNames`, and reusing a tested reader rather than writing a weaker second one is this
 * bundle's rule since 2026-09-28. It is the wrong reader for rule 4 rather than a cheaper one: it
 * answers which names a file DECLARES, so it returns the name of a default-only class and the word
 * `default`, and `export *` re-exports neither. It also rests on `stripComments`, whose
 * regex-literal defect finding 11 leaves unrepaired on purpose. Both readers below are
 * `ts.createSourceFile` plus a walk of the statements, which is the instrument the round of
 * 2026-10-31 settled on after a bare `ts.createScanner` read 27 of 42 mechanical rows as changed: a
 * parse is right about template literals, regex literals and comments, which are the three places a
 * scan is not.
 *
 * Run:   node scripts/check-barrel-covers-modules.mjs [--package <dir>]
 * Test:  node scripts/check-barrel-covers-modules.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { OWNER_MAP, modulePathOf, outPrefixOf, readOwnerMap } from './abi-judgement.mjs'
import { parseJsonc, subjects } from './check-api-entry-coverage.mjs'

const SELF = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(SELF), '..')

/** The debt file rule 6 reads, which sits beside the owner map it is debt against. */
export const DEBT = 'entry-directories.debt.json'

/** One path spelling, so a directory from the owner map and one from the disk compare. */
const norm = (d) => posix.normalize(String(d).replace(/\\/g, '/')).replace(/^\.\//, '').replace(/\/$/, '')

// ---------------------------------------------------------------------------------------------
// The two readers, both a parse.
// ---------------------------------------------------------------------------------------------

/** What a statement is, in the words the refusal prints. */
function describe(st) {
  if (ts.isImportDeclaration(st) || ts.isImportEqualsDeclaration(st)) return 'an import'
  if (ts.isExportAssignment(st)) return 'an export default'
  if (ts.isExportDeclaration(st)) {
    if (!st.exportClause) {
      return st.isTypeOnly
        ? 'an `export type * from`, which drops the runtime half of the module it names'
        : 'an `export *` with no module specifier'
    }
    if (ts.isNamespaceExport(st.exportClause)) {
      return 'an `export * as <name> from`, which publishes one namespace object and is therefore a name'
    }
    const elements = st.exportClause.elements ?? []
    if (elements.some((el) => el.propertyName?.text === 'default')) {
      return 'an `export { default as <name> } from`, the frozen spelling the decision of 2026-09-22 refused with no exception'
    }
    if (!st.moduleSpecifier) return 'a named export'
    return 'a named re-export, `export { <name> } from`'
  }
  const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) ?? [] : []
  if (mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return 'a declaration of its own'
  return 'a statement of its own'
}

/**
 * A barrel by parse: its `export *` lines with their line numbers, and everything else it carries.
 *
 * A line is an `export * from '<specifier>'` with no export clause and no `type` modifier. Every
 * other statement lands in `others`, which is rule 2, and a blank line and a comment are neither.
 */
export function barrelShape(text, file = 'index.ts') {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
  const lines = []
  const others = []
  for (const st of sf.statements) {
    if (
      ts.isExportDeclaration(st) &&
      !st.exportClause &&
      !st.isTypeOnly &&
      st.moduleSpecifier &&
      ts.isStringLiteral(st.moduleSpecifier)
    ) {
      lines.push({ specifier: st.moduleSpecifier.text, line: lineOf(st) })
      continue
    }
    others.push({ line: lineOf(st), what: describe(st) })
  }
  return { lines, others }
}

/**
 * Whether `export * from` this module publishes anything, by parse.
 *
 * A default binding is not re-exported by a star, and neither is `export { X as default } from`, so
 * both read as publishing nothing. A named re-export of a default, `export { default as X } from`,
 * publishes `X` and does. A nested star counts, because it forwards its target's names.
 */
export function starPublishes(text, file = 'module.ts') {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  for (const st of sf.statements) {
    if (ts.isExportDeclaration(st)) {
      if (!st.exportClause) return true
      if (ts.isNamespaceExport(st.exportClause)) return true
      if ((st.exportClause.elements ?? []).some((el) => el.name.text !== 'default')) return true
      continue
    }
    if (ts.isExportAssignment(st)) continue
    const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) ?? [] : []
    if (!mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue
    if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) continue
    return true
  }
  return false
}

// ---------------------------------------------------------------------------------------------
// Reading one package.
// ---------------------------------------------------------------------------------------------

/** The debt file, or an error. Absent is an empty declaration and never a reason to pass. */
export function readDebt(dir) {
  const at = join(dir, DEBT)
  if (!existsSync(at)) return { rows: new Map() }
  const parsed = parseJsonc(readFileSync(at, 'utf8'), at)
  if (parsed.error) return { error: parsed.error }
  const v = parsed.value
  const bad = (why) => ({ error: `${at}: ${why}` })
  if (!v || typeof v !== 'object' || Array.isArray(v)) return bad('is not an object')
  for (const k of Object.keys(v)) {
    if (!['_', 'pendingDirectories'].includes(k)) {
      return bad(`carries ${k}, which this gate does not read; a field nothing reads is a control nobody runs`)
    }
  }
  if (!v.pendingDirectories || typeof v.pendingDirectories !== 'object' || Array.isArray(v.pendingDirectories)) {
    return bad(
      'carries no pendingDirectories object of directory to the reason it is not here yet; write {} when none is pending, so the absence is a statement'
    )
  }
  const rows = new Map()
  for (const [d, why] of Object.entries(v.pendingDirectories)) {
    if (typeof why !== 'string' || why.trim().length < 20) {
      return bad(`gives ${d} no reason naming what lands there and when, which is the hand-maintained list again`)
    }
    rows.set(norm(d), why.trim())
  }
  return { rows }
}

/** Every `.ts` module sitting directly in a directory, with `.d.ts` left out: it emits nothing. */
function modulesDirectlyIn(abs) {
  if (!existsSync(abs)) return []
  return readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
    .map((e) => e.name)
    .sort()
}

/**
 * One package read into the shape the judgement needs: its entries with the runtime target each
 * publishes, in source space, and the directories the owner map gives each.
 */
export function readPackage(dir) {
  const manifest = join(dir, 'package.json')
  if (!existsSync(manifest)) return { skip: `${dir}: carries no package.json` }
  const parsed = parseJsonc(readFileSync(manifest, 'utf8'), manifest)
  if (parsed.error) return { error: parsed.error }
  const pkg = parsed.value
  const label = pkg.name || basename(dir)
  const owner = readOwnerMap(dir)
  if (owner.error) return { error: owner.error }
  if (!owner.present) {
    return {
      skip: `${label}: commits no ${OWNER_MAP}, so which directory each entry owns is unknown here and MFT-07 is not judged`,
    }
  }
  const debt = readDebt(dir)
  if (debt.error) return { error: debt.error }
  if (!pkg.exports || typeof pkg.exports !== 'object' || Array.isArray(pkg.exports)) {
    return { error: `${label}: commits an ${OWNER_MAP} and publishes no exports map, so the map's keys name nothing` }
  }

  const prefix = outPrefixOf(dir)
  const owned = new Map([...owner.map.entries].map(([k, dirs]) => [k, dirs.map(norm)]))
  const entries = []
  for (const [key, target] of Object.entries(pkg.exports)) {
    const runtime =
      typeof target === 'string' ? target : target && typeof target === 'object' ? target.import ?? target.default : undefined
    if (typeof runtime !== 'string') {
      entries.push({ key, kind: 'none', dirs: owned.get(key) ?? [] })
      continue
    }
    // A TARGET THAT IS NOT JAVASCRIPT IS NEITHER A BARREL NOR A MODULE, which is the widening of
    // 2026-12-10 and is a third verdict rather than a skip. The release pass published
    // `"./package.json": "./package.json"` in all five manifests, because
    // `require.resolve('<dep>/package.json')` throws ERR_PACKAGE_PATH_NOT_EXPORTED without it. This
    // gate's whole subject is MFT-07, whether a barrel covers the modules of a directory it owns, and
    // a JSON file has no modules, no barrel and no directory to own: it was being counted as a third
    // "module entry" of sol, which made rule 5 ask whether its directory carries an `index.ts` and
    // made the self-test's real-tree case read 3 where it says 2. `none` is the wrong home for it
    // too, because that verdict means the key names NO runtime target and this one names a real file
    // a consumer really reads.
    if (!/\.(?:js|mjs|cjs)$/.test(runtime)) {
      entries.push({ key, kind: 'not-a-module', dirs: owned.get(key) ?? [] })
      continue
    }
    const module = modulePathOf(runtime, prefix)
    entries.push({
      key,
      kind: basename(module) === 'index' ? 'barrel' : 'module',
      source: `${module}.ts`,
      dirs: owned.get(key) ?? [],
    })
  }
  return { label, dir, entries, owned, debt: debt.rows }
}

// ---------------------------------------------------------------------------------------------
// The judgement.
// ---------------------------------------------------------------------------------------------

/**
 * The six rules over one read package. Every message names the rule's number, so a failing run says
 * which half of MFT-07 it is rather than leaving a reader to infer it.
 */
export function judge(state) {
  const v = []
  const { label, dir } = state
  const counts = { barrels: 0, moduleEntries: 0, notModules: 0, lines: 0, modules: 0, pending: 0 }
  const abs = (rel) => join(dir, rel)

  // Rule 6 runs first, because rules 1 and 3 are written over the directories it decides exist.
  const ownedEverywhere = new Set([...state.owned.values()].flat())
  for (const [key, dirs] of state.owned) {
    for (const d of dirs) {
      if (existsSync(abs(d))) continue
      if (!state.debt.has(d)) {
        v.push(
          `${label}: rule 6: ${key} owns ${d}/, which does not exist, and ${DEBT} does not declare it. ` +
            `Declare it with the wave that lands its first file, or take the directory out of ${OWNER_MAP}: ` +
            `a directory nothing has and nothing declares drops out of rule 1 in silence`
        )
        continue
      }
      counts.pending++
    }
  }
  for (const d of state.debt.keys()) {
    if (!ownedEverywhere.has(d)) {
      v.push(`${label}: rule 6: ${DEBT} declares ${d}/ pending and no entry of ${OWNER_MAP} owns it, so the row holds nothing open`)
      continue
    }
    if (existsSync(abs(d))) {
      v.push(`${label}: rule 6: ${DEBT} declares ${d}/ pending and the directory exists. This list only shrinks: delete the row`)
    }
  }

  for (const entry of state.entries) {
    if (entry.kind === 'none') {
      v.push(`${label}: rule 1: exports key ${entry.key} names no runtime target, so neither its barrel nor its modules can be found`)
      continue
    }

    // Counted, so a key set aside here is visible in the closing line rather than disappearing.
    if (entry.kind === 'not-a-module') {
      counts.notModules++
      continue
    }

    if (entry.kind === 'module') {
      counts.moduleEntries++
      // Rule 5. What admits a module entry at all is that there is no barrel to forget a module.
      for (const d of entry.dirs) {
        const at = norm(`${d}/index.ts`)
        if (!existsSync(abs(at))) continue
        v.push(
          `${label}: rule 5: ${d}/ is owned by ${entry.key}, whose exports target is the module ${entry.source} and ` +
            `not a barrel, and the directory carries ${at}. The exports map publishes that barrel nowhere, so its ` +
            `lines are a door nothing reads: publish it as an entry of its own or delete it`
        )
      }
      continue
    }

    counts.barrels++
    if (!existsSync(abs(entry.source))) {
      v.push(`${label}: rule 1: ${entry.key} is a barrel entry and ${entry.source} does not exist, so nothing names the modules it publishes`)
      continue
    }
    if (entry.dirs.length === 0) {
      v.push(`${label}: rule 1: ${OWNER_MAP} gives ${entry.key} no directory, so its barrel is held against nothing`)
      continue
    }

    const shape = barrelShape(readFileSync(abs(entry.source), 'utf8'), entry.source)
    counts.lines += shape.lines.length

    // Rule 2.
    for (const other of shape.others) {
      v.push(
        `${label}: rule 2: ${entry.source}:${other.line} is ${other.what}. A published entry's barrel carries ` +
          `export * lines and nothing else, because a list of names is the hand list MFT-07 exists to remove`
      )
    }

    // Rule 3, which also builds the covered set rule 1 is judged against.
    const covered = new Map()
    for (const line of shape.lines) {
      const where = `${entry.source}:${line.line}`
      if (!/^\.\.?\//.test(line.specifier)) {
        v.push(`${label}: rule 3: ${where} re-exports ${line.specifier}, which is not a relative specifier, so it names no module of this package`)
        continue
      }
      if (!line.specifier.endsWith('.js')) {
        v.push(
          `${label}: rule 3: ${where} re-exports ${line.specifier}, whose specifier does not end in .js, which node ` +
            `cannot resolve in an ES module`
        )
        continue
      }
      const target = norm(posix.join(posix.dirname(norm(entry.source)), line.specifier).replace(/\.js$/, '.ts'))
      const holder = posix.dirname(target)
      if (!entry.dirs.includes(holder)) {
        v.push(
          `${label}: rule 3: ${where} re-exports ${line.specifier}, which is ${target}, and ${entry.key} owns ` +
            `${entry.dirs.map((d) => `${d}/`).join(', ')}. An entry's barrel names only modules sitting directly in a ` +
            `directory it owns, or publication stops being a property of where a file sits`
        )
        continue
      }
      if (!existsSync(abs(target))) {
        v.push(`${label}: rule 3: ${where} re-exports ${line.specifier}, which is ${target}, and that file does not exist`)
        continue
      }
      if (covered.has(target)) {
        v.push(`${label}: rule 1: ${entry.source} re-exports ${target} twice, at lines ${covered.get(target)} and ${line.line}`)
        continue
      }
      covered.set(target, line.line)

      // Rule 4.
      if (!starPublishes(readFileSync(abs(target), 'utf8'), target)) {
        v.push(
          `${label}: rule 4: ${target} is re-exported by ${entry.source}:${line.line} and declares no named export, so ` +
            `export * publishes nothing from it: a star does not re-export a default binding. Give it the named export ` +
            `the decision of 2026-09-22 requires, which is MFT-07's cost in files`
        )
      }
    }

    // Rule 1.
    for (const d of entry.dirs) {
      for (const name of modulesDirectlyIn(abs(d))) {
        const rel = norm(`${d}/${name}`)
        if (rel === norm(entry.source)) continue
        counts.modules++
        if (covered.has(rel)) continue
        v.push(
          `${label}: rule 1: ${rel} sits directly in ${d}/, which ${entry.key} owns, and ${entry.source} has no ` +
            `export * line for it. A module inside a published entry's directory is published or CI is red, and a ` +
            `module no line reaches produces no diff in any golden at all`
        )
      }
    }
  }

  return { violations: v, counts }
}

// ---------------------------------------------------------------------------------------------
// The run.
// ---------------------------------------------------------------------------------------------

/**
 * Judge every package named, or every workspace package. A package with no owner map is NOT judged
 * and says so by name, and a run that judged no package at all is a failure rather than a pass: a
 * gate reporting success over nothing is the shape this repository measures in its own history.
 */
export function main(argv) {
  const chosen = subjects(argv, ROOT)
  if (chosen.error) {
    console.error(`check-barrel-covers-modules: ${chosen.error}`)
    process.exit(2)
  }
  const violations = []
  const skipped = []
  let judged = 0
  for (const dir of chosen.dirs) {
    const state = readPackage(dir)
    if (state.error) {
      console.error(`check-barrel-covers-modules: ${state.error}`)
      process.exit(2)
    }
    if (state.skip) {
      skipped.push(state.skip)
      continue
    }
    judged++
    const { violations: found, counts } = judge(state)
    violations.push(...found)
    console.log(
      `${state.label}: ${counts.barrels} barrel entr${counts.barrels === 1 ? 'y' : 'ies'}, ${counts.moduleEntries} module ` +
        `entr${counts.moduleEntries === 1 ? 'y' : 'ies'}, ${counts.lines} export * line(s) over ${counts.modules} module(s)` +
        (counts.notModules > 0
          ? `, ${counts.notModules} entr${counts.notModules === 1 ? 'y' : 'ies'} whose target is not a module`
          : '') +
        `${counts.pending ? `, ${counts.pending} owned director${counts.pending === 1 ? 'y' : 'ies'} declared pending in ${DEBT}` : ''}`
    )
  }
  for (const s of skipped) console.log(`not judged: ${s}`)
  if (judged === 0) {
    console.error(
      `check-barrel-covers-modules: judged no package, so this run reports nothing about MFT-07. ` +
        `${chosen.dirs.length} director${chosen.dirs.length === 1 ? 'y' : 'ies'} were read and none commits an ${OWNER_MAP}`
    )
    process.exit(1)
  }
  if (violations.length > 0) {
    for (const line of violations) console.error(`MFT-07 ${line}`)
    console.error(`check-barrel-covers-modules: ${violations.length} violation(s) over ${judged} package(s)`)
    process.exit(1)
  }
  console.log(`check-barrel-covers-modules: MFT-07 holds over ${judged} package(s)`)
}

// ---------------------------------------------------------------------------------------------
// The self-test. Every rule is planted against a fixture package and watched going red, and every
// case that can spawn this script spawns it, because the exit codes live in the run block.
// ---------------------------------------------------------------------------------------------

/** Run this script as a child and return its exit code and combined output. */
function spawnSelf(args, cwd = ROOT) {
  try {
    const out = execFileSync(process.execPath, [SELF, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
    return { code: 0, out }
  } catch (e) {
    return { code: typeof e.status === 'number' ? e.status : 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

/**
 * A fixture package with three entries: a root barrel, a `/sdk` barrel and a `./commands` module
 * entry, which is the shape `24-layout.md` sections 1 and 2 describe. `mutate` receives the whole
 * state and edits it, so a case plants exactly one defect into an otherwise clean package.
 */
function fixture(root, name, mutate = () => {}) {
  const dir = join(root, name)
  const state = {
    pkg: {
      name: '@fx/thing',
      exports: {
        '.': { types: './build/src/index.d.ts', import: './build/src/index.js' },
        './sdk': { types: './build/src/sdk/index.d.ts', import: './build/src/sdk/index.js' },
        './commands': './build/src/commands/main.js',
      },
    },
    tsconfig: { compilerOptions: { outDir: 'build', rootDir: '.' } },
    owner: {
      layout: { document: '../../design/sol-build/24-layout.md', heading: '## 3. The directories' },
      entries: { '.': ['src'], './sdk': ['src/sdk'], './commands': ['src/commands'] },
      augmentations: {},
      optionalPeers: {},
    },
    debt: null,
    files: {
      'src/index.ts': "export * from './config.js'\n",
      'src/config.ts': 'export const config = 1\n',
      'src/sdk/index.ts': "export * from './a.js'\nexport * from './b.js'\n",
      'src/sdk/a.ts': 'export const a = 1\n',
      'src/sdk/b.ts': 'export class B {}\n',
      'src/commands/main.ts': 'export default class Main {}\n',
      'src/commands/beside.ts': 'export default class Beside {}\n',
    },
  }
  mutate(state)
  for (const [rel, text] of Object.entries(state.files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true })
    writeFileSync(join(dir, rel), text)
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(state.pkg, null, 2))
  writeFileSync(join(dir, 'tsconfig.build.json'), JSON.stringify(state.tsconfig, null, 2))
  if (state.owner) writeFileSync(join(dir, OWNER_MAP), JSON.stringify(state.owner, null, 2))
  if (state.debt) writeFileSync(join(dir, DEBT), JSON.stringify(state.debt, null, 2))
  return dir
}

function selfTest() {
  const failures = []
  // COUNTED, and the count is PRINTED, because the register holds a floor against it the way it does
  // for the ABI gate's stamp: an exit code is not a suite, and a suite that lost cases is a weaker
  // guard that still exits 0.
  let cases = 0
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${label}${detail ? `: ${detail}` : ''}`)
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : ` (${detail})`}`)
  }

  // The two readers, over the forms a line-wise scan is wrong about.
  const shape = barrelShape("export * from './a.js'\nexport { b } from './b.js'\nexport * as ns from './c.js'\n")
  say('barrelShape reads a star line', shape.lines.length === 1 && shape.lines[0].specifier === './a.js', JSON.stringify(shape.lines))
  say('barrelShape reports a named re-export and a namespace star as not lines', shape.others.length === 2, JSON.stringify(shape.others))
  say(
    'barrelShape reports the line number of each statement',
    shape.others[0].line === 2 && shape.others[1].line === 3,
    JSON.stringify(shape.others)
  )
  say(
    'a star line inside a doc comment is not a line',
    barrelShape("/** export * from './ghost.js' */\nexport * from './a.js'\n").lines.length === 1
  )
  say(
    'a star line inside a template literal is not a line',
    barrelShape("export const s = `\nexport * from './ghost.js'\n`\n").lines.length === 0
  )
  say(
    'a regex literal carrying a quote does not swallow the next line',
    barrelShape("export const r = /it's/\nexport * from './a.js'\n").lines.length === 1
  )
  say('a type-only star is not a line', barrelShape("export type * from './a.js'\n").lines.length === 0)
  say(
    'a type-only star is reported as dropping the runtime half',
    barrelShape("export type * from './a.js'\n").others[0].what.includes('runtime half')
  )
  say(
    'the default-as spelling is named in the words of the decision that refused it',
    barrelShape("export { default as X } from './a.js'\n").others[0].what.includes('2026-09-22')
  )

  say('starPublishes: a const export publishes', starPublishes('export const a = 1\n'))
  say('starPublishes: a type export publishes', starPublishes('export type A = string\n'))
  say('starPublishes: an interface publishes', starPublishes('export interface A { a: string }\n'))
  say('starPublishes: a default class does not', !starPublishes('export default class A {}\n'))
  say('starPublishes: a const then export default does not', !starPublishes('const a = 1\nexport default a\n'))
  say('starPublishes: a default function does not', !starPublishes('export default function a() {}\n'))
  say('starPublishes: a default export beside a named one does', starPublishes('export const a = 1\nexport default class B {}\n'))
  say('starPublishes: export { default as X } from publishes X', starPublishes("export { default as X } from './a.js'\n"))
  say('starPublishes: export { X as default } from publishes nothing', !starPublishes("export { X as default } from './a.js'\n"))
  say('starPublishes: a nested star forwards names', starPublishes("export * from './a.js'\n"))
  say('starPublishes: a local declaration nobody exports does not', !starPublishes('const a = 1\nclass B {}\n'))
  say(
    'starPublishes: a name in a doc comment does not',
    !starPublishes('/** export const Ghost = 1 */\nexport default class A {}\n')
  )
  say('starPublishes: a declare module augmentation with no export does not', !starPublishes("declare module 'x' { interface Y { a: 1 } }\n"))

  // The real package, and the rules against fixtures.
  const scratch = mkdtempSync(join(tmpdir(), 'barrel-selftest-'))
  try {
    const real = spawnSelf(['--package', 'packages/sol'])
    say('spawn: the real package is green today', real.code === 0 && real.out.includes('MFT-07 holds'), `${real.code} ${real.out.slice(-300)}`)
    say('spawn: and it reports the seventeen barrels and both module entries', real.out.includes('17 barrel entries, 2 module entries'), real.out.slice(0, 200))
    // The widening of 2026-12-10, measured on the real tree because that is where the entry is: sol
    // publishes `./package.json`, and this case is the one that would have read 3 module entries.
    say(
      'spawn: and the entry whose target is not a module is set aside and COUNTED, not read as a third module entry',
      real.out.includes('1 entry whose target is not a module'),
      real.out.slice(0, 200)
    )
    // Both directions over `judge`, so the branch cannot quietly swallow a real module entry.
    const notAModule = judge({
      label: 'fixture',
      dir: 'packages/fixture',
      entries: [{ key: './package.json', kind: 'not-a-module', dirs: [] }],
      owned: new Map(),
      debt: [],
    })
    say(
      'a not-a-module entry raises no violation of its own, and is counted',
      notAModule.violations.length === 0 && notAModule.counts.notModules === 1,
      JSON.stringify(notAModule)
    )
    const namesNothing = judge({
      label: 'fixture',
      dir: 'packages/fixture',
      entries: [{ key: './x', kind: 'none', dirs: [] }],
      owned: new Map(),
      debt: [],
    })
    say(
      'and a key that names NO runtime target is still rule 1, which is what the new verdict must not absorb',
      namesNothing.violations.some((p) => p.includes('names no runtime target')),
      JSON.stringify(namesNothing.violations)
    )

    const clean = fixture(scratch, 'clean')
    const nullRun = spawnSelf(['--package', clean])
    say('spawn: the null mutant is green', nullRun.code === 0 && nullRun.out.includes('MFT-07 holds'), `${nullRun.code} ${nullRun.out}`)
    say(
      'spawn: the null mutant counts both barrels, the module entry and its lines',
      nullRun.out.includes('2 barrel entries, 1 module entry, 3 export * line(s) over 3 module(s)'),
      nullRun.out
    )
    say(
      'spawn: a module beside a module entry is published by nothing and that is not a violation',
      nullRun.code === 0 && !nullRun.out.includes('beside.ts'),
      nullRun.out
    )

    /** Plant one defect, spawn, and assert the run is red with the rule and the subject named. */
    const red = (label, rule, needle, mutate) => {
      const dir = fixture(scratch, `m-${label.replace(/[^a-z0-9]+/gi, '-')}`, mutate)
      const r = spawnSelf(['--package', dir])
      say(
        `spawn: ${label}`,
        r.code === 1 && r.out.includes(`rule ${rule}`) && r.out.includes(needle),
        `${r.code} ${r.out.slice(-500)}`
      )
      return r
    }

    /**
     * A refusal is not a violation and does not print a rule number, which is the distinction the
     * first version of these three cases got wrong: they asked for `rule 6` in the output of a run
     * that had refused to read its input at all, so they failed over a gate behaving correctly.
     */
    const refused = (label, needle, mutate) => {
      const dir = fixture(scratch, `r-${label.replace(/[^a-z0-9]+/gi, '-')}`, mutate)
      const r = spawnSelf(['--package', dir])
      say(
        `spawn: ${label}`,
        r.code === 2 && r.out.includes(needle) && !/rule \d/.test(r.out),
        `${r.code} ${r.out.slice(-400)}`
      )
      return r
    }

    // Rule 1.
    red('a module with no line is red', 1, 'src/sdk/c.ts', (s) => {
      s.files['src/sdk/c.ts'] = 'export const c = 1\n'
    })
    red('a module the barrel forgot is named with its directory and its entry', 1, "which ./sdk owns", (s) => {
      s.files['src/sdk/c.ts'] = 'export const c = 1\n'
    })
    red('a module re-exported twice is red', 1, 'twice', (s) => {
      s.files['src/sdk/index.ts'] += "export * from './a.js'\n"
    })
    red('a barrel the exports map names and the disk lacks is red', 1, 'does not exist', (s) => {
      delete s.files['src/sdk/index.ts']
    })
    red('an exports key with no runtime target is red', 1, 'names no runtime target', (s) => {
      s.pkg.exports['./sdk'] = { types: './build/src/sdk/index.d.ts' }
    })
    red('an entry the owner map gives no directory is red', 1, 'held against nothing', (s) => {
      s.owner.entries['./sdk'] = ['src/sdk']
      s.pkg.exports['./other'] = './build/src/other/index.js'
      s.files['src/other/index.ts'] = ''
    })

    // Rule 2. Each is a spelling that would otherwise read as fine in review.
    red('a named re-export in a barrel is red', 2, 'named re-export', (s) => {
      s.files['src/sdk/index.ts'] += "export { a } from './a.js'\n"
    })
    red('the export { default as X } from spelling is red', 2, '2026-09-22', (s) => {
      s.files['src/sdk/index.ts'] += "export { default as M } from './d.js'\n"
      s.files['src/sdk/d.ts'] = 'export default class D {}\n'
    })
    red('export * as ns from is red', 2, 'namespace object', (s) => {
      s.files['src/sdk/index.ts'] += "export * as ns from './a.js'\n"
    })
    red('export type * from is red', 2, 'runtime half', (s) => {
      s.files['src/sdk/index.ts'] += "export type * from './a.js'\n"
    })
    red('an import in a barrel is red', 2, 'an import', (s) => {
      s.files['src/sdk/index.ts'] = "import './a.js'\n" + s.files['src/sdk/index.ts']
    })
    red('a declaration in a barrel is red', 2, 'a declaration of its own', (s) => {
      s.files['src/sdk/index.ts'] += 'export const extra = 1\n'
    })
    red('a named export with no module specifier is red', 2, 'a named export', (s) => {
      s.files['src/sdk/index.ts'] += 'const extra = 1\nexport { extra }\n'
    })

    // Rule 3.
    red('a line resolving to nothing is red', 3, 'does not exist', (s) => {
      s.files['src/sdk/index.ts'] += "export * from './ghost.js'\n"
    })
    red('a line into a directory the entry does not own is red', 3, 'src/other/x.ts', (s) => {
      s.files['src/sdk/index.ts'] += "export * from '../other/x.js'\n"
      s.files['src/other/x.ts'] = 'export const x = 1\n'
    })
    red('a line into an unpublished subdirectory is red', 3, 'src/sdk/unpublished/secret.ts', (s) => {
      s.files['src/sdk/index.ts'] += "export * from './unpublished/secret.js'\n"
      s.files['src/sdk/unpublished/secret.ts'] = 'export const secret = 1\n'
    })
    red('a line with no .js extension is red', 3, 'does not end in .js', (s) => {
      s.files['src/sdk/index.ts'] += "export * from './a'\n"
    })
    red('a bare specifier in a barrel is red', 3, 'not a relative specifier', (s) => {
      s.files['src/sdk/index.ts'] += "export * from 'node:fs'\n"
    })

    // Rule 4, which is finding 2 of the wave-2 record reproduced and then closed.
    const defaultOnly = red('a default-only module with a line publishes nothing and is red', 4, 'src/sdk/d.ts', (s) => {
      s.files['src/sdk/index.ts'] += "export * from './d.js'\n"
      s.files['src/sdk/d.ts'] = 'export default class D {}\n'
    })
    say(
      'spawn: and the message says a star does not re-export a default binding',
      defaultOnly.out.includes('does not re-export a default binding'),
      defaultOnly.out.slice(-300)
    )
    red('the const-then-default form is red too', 4, 'src/sdk/d.ts', (s) => {
      s.files['src/sdk/index.ts'] += "export * from './d.js'\n"
      s.files['src/sdk/d.ts'] = 'const d = 1\nexport default d\n'
    })
    red('an empty module with a line is red', 4, 'src/sdk/d.ts', (s) => {
      s.files['src/sdk/index.ts'] += "export * from './d.js'\n"
      s.files['src/sdk/d.ts'] = '// nothing here yet\n'
    })

    // Rule 5.
    red('a barrel inside a module entry directory is red', 5, 'door nothing reads', (s) => {
      s.files['src/commands/index.ts'] = "export * from './beside.js'\n"
    })

    // Rule 6, in both directions.
    red('an owned directory that does not exist and is not declared is red', 6, 'src/contracts/', (s) => {
      s.owner.entries['./sdk'] = ['src/sdk', 'src/contracts']
    })
    const declared = fixture(scratch, 'm-declared-pending', (s) => {
      s.owner.entries['./sdk'] = ['src/sdk', 'src/contracts']
      s.debt = { pendingDirectories: { 'src/contracts': 'CTR-02 interfaces land in wave 6 and no file is here yet' } }
    })
    const declaredRun = spawnSelf(['--package', declared])
    say(
      'spawn: a declared pending directory is green and the run says it is declared',
      declaredRun.code === 0 && declaredRun.out.includes('1 owned directory declared pending'),
      `${declaredRun.code} ${declaredRun.out}`
    )
    red('a declared directory that exists is red, because the list only shrinks', 6, 'only shrinks', (s) => {
      s.debt = { pendingDirectories: { 'src/sdk': 'a reason long enough to pass the shape rule here' } }
    })
    red('a declared directory no entry owns is red', 6, 'holds nothing open', (s) => {
      s.debt = { pendingDirectories: { 'src/elsewhere': 'a reason long enough to pass the shape rule here' } }
    })
    refused('a declaration with no reason is refused', 'no reason naming what lands there', (s) => {
      s.owner.entries['./sdk'] = ['src/sdk', 'src/contracts']
      s.debt = { pendingDirectories: { 'src/contracts': 'wave 6' } }
    })
    refused('a debt file carrying a field nothing reads is refused', 'nobody runs', (s) => {
      s.debt = { pendingDirectories: {}, exemptions: ['src/sdk'] }
    })
    refused('a debt file with no pendingDirectories object is refused', 'absence is a statement', (s) => {
      s.debt = { _: ['notes and nothing else'] }
    })

    // Refusals and arguments.
    const noMap = fixture(scratch, 'no-owner-map', (s) => {
      s.owner = null
    })
    const noMapRun = spawnSelf(['--package', noMap])
    say(
      'spawn: a package with no owner map is NOT judged, says so by name, and the run fails rather than passing over nothing',
      noMapRun.code === 1 && noMapRun.out.includes('not judged') && noMapRun.out.includes('judged no package'),
      `${noMapRun.code} ${noMapRun.out}`
    )
    const twoPackages = spawnSelf(['--package', noMap, '--package', clean])
    say(
      'spawn: and beside a judged package it is a note rather than a failure',
      twoPackages.code === 0 && twoPackages.out.includes('not judged') && twoPackages.out.includes('MFT-07 holds over 1 package'),
      `${twoPackages.code} ${twoPackages.out}`
    )
    const brokenMap = fixture(scratch, 'broken-owner-map', (s) => {
      s.owner.entries['./sdk'] = []
    })
    const brokenRun = spawnSelf(['--package', brokenMap])
    say(
      'spawn: an owner map present and unreadable is a refusal with exit 2, never not judged',
      brokenRun.code === 2 && brokenRun.out.includes('no directory list'),
      `${brokenRun.code} ${brokenRun.out}`
    )
    const equals = spawnSelf([`--package=${clean}`])
    say('spawn: the --package=<dir> form names a package rather than falling through', equals.code === 0 && equals.out.includes('@fx/thing'), `${equals.code} ${equals.out}`)
    const stray = spawnSelf(['--package', clean, '--update'])
    say('spawn: an argument this run does not take is refused with exit 2', stray.code === 2 && stray.out.includes('does not take'), `${stray.code} ${stray.out}`)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-barrel-covers-modules self-test: ${cases} cases`)
  if (failures.length > 0) {
    for (const f of failures) console.error('FAIL ' + f)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard of this shape reads false and the script exits 0 having examined nothing, which is how all 33
// of them were silent no-ops while `engines.node` still admitted `>=24.0.0`. A floor that is not read
// is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
