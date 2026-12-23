/**
 * Checks that every generator in this repository honours `--check`: that it compares without
 * writing, and that it reports a violation when its committed output has drifted.
 *
 * WHY THIS EXISTS, MEASURED. `CLAUDE.md` records that `build-invariants.mjs` and
 * `build-demand-coverage.mjs` "used to call `writeFileSync` unconditionally and never read the flag,
 * so the two commands documented above as read-only gates regenerated the very files they were meant
 * to verify and could not fail on drift", and that both were repaired. Two generators in the same
 * directory were never audited. On 2026-09-19 the closing round of
 * `DECISION-2026-09-19-greenfield-execution.md` found `build-crosswalk.mjs` by running it: it
 * contained no occurrence of `argv` at all, while `23-invariant-anchors.md` section 5 asserts
 * "`build-crosswalk.mjs --check`" **Met** among three gates. `build-bundle-impact.mjs` was the same.
 * So the repair of two was a repair of a value and not of a cause, and this is the cause: nothing
 * checked the checkers.
 *
 * WHY IT JUDGES BY RUNNING, AND WHY ITS FIRST VERSION WAS WRONG. A source scan proves that a file
 * mentions `--check`, never that passing the flag changes what it does, and all four of the forms
 * that pass a scan and fail in production are writable in ten lines: reading the flag and ignoring
 * the result, writing before the branch, writing in both branches, comparing and then writing
 * anyway. The first version of this gate still used a scan for one job, locating each generator's
 * output by matching a string literal inside `writeFileSync(`. Its own self-test killed it in one
 * run: every real generator here builds its path in a variable, `const out = join(DIR, ...)`, so the
 * locator found nothing and reported six fixtures identically. The locator is now a run as well. The
 * whole of `design/` is copied to a scratch directory, each generator is run there with no flag, and
 * the files it WROTE are its outputs, by definition rather than by reading. Content alone does not
 * show that, because a generator is idempotent, so the snapshot carries the modification time too.
 *
 * NOTHING IS WRITTEN IN THIS REPOSITORY. Every mutation and every run happens inside the copy, which
 * is removed afterwards, so this gate cannot leave a generated table drifted the way a restore that
 * fails halfway would.
 *
 * WHAT IT CANNOT TELL. Whether a generator's output is CORRECT: a generator whose renderer is wrong
 * passes here and its table is wrong in the same way before and after. And a generator that writes
 * nothing at all is reported rather than skipped, because a subject it cannot find is the twelfth
 * form of inert guard and not a pass.
 *
 * Run:    node design/sol-build/check-generators-honour-check.mjs
 * Test:   node design/sol-build/check-generators-honour-check.mjs --self-test
 */
import {
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  mkdirSync,
  rmSync,
  cpSync,
  statSync,
  lstatSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'

const ROOT = 'design'
/** The drift planted in a generated file, which `--check` must notice and must not repair. */
const MUTANT = '\n<!-- check-generators-honour-check: planted drift -->\n'
/** Directories inside the copy that no generator writes and that cost time to walk. */
const SKIP = new Set(['node_modules', '.git'])

/**
 * Every generator, found by name rather than from a list, so one added later is covered without an
 * edit here. A list would be the opt-in default `03-abi.md`'s ABI-01 exists to remove.
 */
export function generators(root = ROOT) {
  const out = []
  for (const bundle of readdirSync(root, { withFileTypes: true })) {
    if (!bundle.isDirectory() || SKIP.has(bundle.name)) continue
    const dir = join(root, bundle.name)
    for (const f of readdirSync(dir)) {
      if (/^build-[a-z0-9-]+\.mjs$/.test(f)) out.push(`${root}/${bundle.name}/${f}`)
    }
  }
  return out.sort()
}

/**
 * Every text file under a directory, as {relative path: "<mtimeMs>:<sha256>"}. The modification time
 * is in the key and the content hash alone is not, because a generator is idempotent: running it
 * over an up-to-date tree rewrites the same bytes and no hash moves. The first version of this
 * function compared hashes only and reported all seven real generators as writing nothing, which is
 * the discovery half of the same defect this gate exists to catch. What is being detected here is a
 * WRITE, not a change.
 */
export function snapshot(base, rel = '', acc = new Map()) {
  for (const e of readdirSync(join(base, rel), { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue
    const r = rel ? `${rel}/${e.name}` : e.name
    const abs = join(base, r)
    if (e.isDirectory()) snapshot(base, r, acc)
    else if (/\.(md|json)$/.test(e.name)) {
      const h = createHash('sha256').update(readFileSync(abs)).digest('hex')
      acc.set(r, `${statSync(abs).mtimeMs}:${h}`)
    }
  }
  return acc
}

/** Run a script in a working directory and return its exit code, never throwing. */
function run(script, args, cwd) {
  try {
    execFileSync(process.execPath, [script, ...args], { cwd, stdio: 'pipe' })
    return 0
  } catch (e) {
    return typeof e.status === 'number' ? e.status : 1
  }
}

/**
 * The generators that cannot write inside this gate's scratch tree, declared with the reason.
 *
 * All this gate hands a generator is a copy of `design/` and `scripts/`, so one whose subject is
 * somewhere else cannot write there however honest it is, and "writes nothing" would accuse it of the
 * defect this gate exists to catch. There are two such reasons and the map is named for neither of
 * them in particular: one generator's subject is the frozen monorepo, which is not in this repository
 * at all, and the other's is `packages/`, which the scratch tree does not copy.
 *
 * The declaration is held in BOTH directions below: a declared generator that writes anyway, or that
 * exits anything but 2, is a violation, so a row cannot rot into an exemption. Watching the refusal is
 * the stronger half rather than the weaker one, and it is rules 6, 7, 9 and 10 of
 * `check-evidence-corpus.mjs` applied here, where a declaration whose refusal is disarmed passes every
 * source rule and changes nothing.
 *
 * AND IT HAS ALREADY PAID FOR ITSELF ONCE. `build-wave0-census.mjs` was reported here on its first
 * run, and the cause was not the scratch tree: it walked `git ls-files` without the empty-corpus
 * refusal that `scripts/lib/tracked-files.mjs` exists to provide, so it was one `git ls-files`
 * behaviour away from writing a census of zeros in any tree with no `packages/`. The row below is for
 * the refusal it now has, and the defect was found by this gate rather than by reading.
 */
export const REFUSES_WITHOUT_ITS_SUBJECT = {
  'design/ai-rebuild/build-location-anchors.mjs':
    'derives the 183 confirmed locations’ anchors from the frozen tree at e861abd, so a bare run has ' +
    'no baseline at all. A drift measurement with no baseline reports every row as clean, which is the ' +
    'shape this bundle is named after, so it refuses with exit 2 rather than writing a census that ' +
    'measures nothing.',
  'design/ai-rebuild/build-wave0-census.mjs':
    'measures `packages/ai`, which this gate’s scratch tree does not copy, so its corpus is empty ' +
    'there. An empty corpus is the instrument’s subject missing rather than a measurement of zero, ' +
    'and the two must never produce the same file, so it refuses with exit 2.',
}

/**
 * The whole judgement for one generator inside a scratch tree, as a list of violations. Exported so
 * `--self-test` runs the real thing against planted fixtures rather than a paraphrase of it.
 *
 * `declared` is injected so the suite drives both arms of the corpus declaration without touching
 * the real map.
 */
export function probe(script, cwd, declared = REFUSES_WITHOUT_ITS_SUBJECT) {
  const v = []
  const before = snapshot(cwd)
  const bare = run(script, [], cwd)
  const after = snapshot(cwd)
  const targets = [...after.keys()].filter((k) => !before.has(k) || before.get(k) !== after.get(k))

  if (script in declared) {
    if (targets.length > 0) {
      v.push(
        `${script}: declared as unable to write in the scratch tree, and it WROTE ${targets.join(', ')}. ` +
          'Either the declaration is stale or the refusal is disarmed; both are worse than no row.'
      )
    } else if (bare !== 2) {
      v.push(
        `${script}: declared as refusing for want of its subject and exited ${bare}, not 2. ` +
          'Exit 0 is a generator reporting success over no subject, and exit 1 cannot be told from a ' +
          'real failure, which is why the posture is a specific code.'
      )
    }
    return v
  }

  if (targets.length === 0) {
    v.push(`${script}: writes nothing, so nothing here judges its --check`)
    return v
  }
  for (const rel of targets) {
    const abs = join(cwd, rel)
    const original = readFileSync(abs, 'utf8')
    writeFileSync(abs, original + MUTANT)
    const code = run(script, ['--check'], cwd)
    const now = readFileSync(abs, 'utf8')
    if (!now.endsWith(MUTANT)) {
      v.push(`${script}: --check WROTE ${rel}, so it repairs its subject before judging it`)
    } else if (code === 0) {
      v.push(`${script}: --check is green over a drifted ${rel}, so it cannot fail on drift`)
    }
    writeFileSync(abs, original)
  }
  return v
}

/**
 * Every `.mjs` under the roots this gate watches, whether or not it is a generator. The import rule
 * below applies to all of them.
 */
export function modules(roots = [ROOT, 'scripts']) {
  const out = []
  const walk = (dir) => {
    if (!existsSync(dir)) return
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(e.name) || e.name.startsWith('_evidence')) continue
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.mjs')) out.push(p.split('\\').join('/'))
    }
  }
  for (const r of roots) walk(r)
  return out.sort()
}

/**
 * Rule 2, and it is about every module here rather than about the generators. IMPORTING a gate must
 * do nothing: no output, no writes. Ten of this repository's thirteen exporting modules ran their
 * whole body on import, because each exports helpers for its own self-test and the body sat
 * unguarded below them. Importing `check-anchors.mjs` to reuse `parseDeclared` printed 72 lines of
 * that gate's own report, and a gate whose flags are read from `process.argv` at import time is one
 * `--record` away from rewriting a ledger nobody asked it to touch.
 *
 * Judged by running, not by scanning for `import.meta.main`: `rails.mjs` exports a constant, carries
 * no guard and needs none, and a scan would report it. What is being tested is whether the import
 * DOES anything.
 */
export function importIsSilent(file, cwd) {
  const url = pathToFileURL(resolve(cwd, file)).href
  const before = snapshot(cwd)
  let out = ''
  let code = 0
  try {
    out = execFileSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(url)})`], {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
    })
  } catch (e) {
    code = e.status ?? 1
    out = `${e.stdout || ''}${e.stderr || ''}`
  }
  const after = snapshot(cwd)
  const v = []
  if (code !== 0) v.push(`${file}: importing it exits ${code}`)
  if (out.trim().length) {
    v.push(`${file}: importing it prints ${out.trim().split('\n').length} line(s), so the module body runs on import`)
  }
  for (const [k, sig] of after) {
    if (before.get(k) !== sig) v.push(`${file}: importing it wrote ${k}`)
  }
  return v
}

/**
 * A scratch copy of the roots this gate reads. Both of them: the first version copied `design/`
 * only, so rule 2 imported every module under `scripts/` from a directory that did not contain it
 * and reported each one as a twenty line failure that was its own module-not-found stack.
 */
function scratch(name) {
  const dir = join(tmpdir(), name)
  discard(dir)
  mkdirSync(dir, { recursive: true })
  for (const r of [ROOT, 'scripts']) {
    if (existsSync(r)) cpSync(r, join(dir, r), { recursive: true })
  }
  linkPackages(PACKAGES, dir)
  return dir
}

/** The packages this repository installed, which the modules under `scripts/` import. */
const PACKAGES = 'node_modules'

/**
 * Give a scratch tree the packages the original has, as a link rather than a copy.
 *
 * WITHOUT IT THIS GATE WAS GREEN BY ACCIDENT, for as long as it has had a `scripts/` half. The copy
 * lives under the system's temporary directory and carries no `node_modules`, so a module importing
 * `typescript` resolved it by walking UP, and on the one machine that ran this the walk reached a
 * package somebody had installed in the home directory. The first CI run had no such package, and
 * reported most of `scripts/` as printing on import, which was their own resolution failure.
 */
function linkPackages(from, dir) {
  if (existsSync(from)) symlinkSync(resolve(from), join(dir, 'node_modules'), 'junction')
}

/**
 * Remove a scratch tree, and the link in it FIRST and by itself. A recursive delete that followed the
 * link would empty the repository's own `node_modules`, and a failure to unlink throws before the
 * recursive half is reached.
 */
function discard(dir) {
  const link = join(dir, 'node_modules')
  if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link)
  rmSync(dir, { recursive: true, force: true })
}

/**
 * Plants one compliant generator and four defective ones, each a form a source scan would pass, plus
 * one that writes nothing, and asserts this gate's verdict on each.
 */
function selfTest() {
  const dir = join(tmpdir(), 'sol-gen-check-selftest')
  discard(dir)
  mkdirSync(join(dir, 'design', 'fixture'), { recursive: true })
  const bodies = {
    good: `if (process.argv.includes('--check')) { if (!existsSync(OUT) || readFileSync(OUT,'utf8') !== rendered) process.exit(1) } else { writeFileSync(OUT, rendered) }`,
    ignores: `writeFileSync(OUT, rendered)`,
    'reads-then-writes': `const check = process.argv.includes('--check'); if (check) { /* compares nothing */ } writeFileSync(OUT, rendered)`,
    'writes-before-branch': `writeFileSync(OUT, rendered); if (process.argv.includes('--check')) process.exit(0)`,
    'compares-then-passes': `if (process.argv.includes('--check')) { readFileSync(OUT,'utf8'); process.exit(0) } else { writeFileSync(OUT, rendered) }`,
    'writes-nothing': `if (rendered === '') process.exit(0)`,
  }
  const expected = { good: 0, ignores: 1, 'reads-then-writes': 1, 'writes-before-branch': 1, 'compares-then-passes': 1, 'writes-nothing': 1 }
  let failed = 0
  for (const [mode, tail] of Object.entries(bodies)) {
    const script = `design/fixture/build-${mode}.mjs`
    writeFileSync(
      join(dir, script),
      `import { readFileSync, writeFileSync, existsSync } from 'node:fs'\nconst OUT = ['design','fixture','OUT-${mode}.md'].join('/')\nconst rendered = 'generated\\n'\n${tail}\n`
    )
    const v = probe(script, dir)
    const got = v.length ? 1 : 0
    const ok = got === expected[mode]
    if (!ok) failed++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${mode.padEnd(22)} ${expected[mode] ? 'violacion' : 'limpio'}: ${v[0] ? v[0].split(': ')[1] : 'limpio'}`)
  }
  // The corpus declaration's own cases, both arms. A declared generator is judged by its refusal,
  // so the suite plants a correct refusal, a refusal that passes instead, and one that writes
  // anyway. The third is the one that matters: a declaration cannot become an exemption.
  const corpusBodies = {
    'refuses-with-two': `process.exit(2)`,
    'refuses-with-zero': `process.exit(0)`,
    'declared-but-writes': `writeFileSync(OUT, rendered)`,
  }
  const expectCorpus = { 'refuses-with-two': 0, 'refuses-with-zero': 1, 'declared-but-writes': 1 }
  for (const [mode, tail] of Object.entries(corpusBodies)) {
    const script = `design/fixture/build-${mode}.mjs`
    writeFileSync(
      join(dir, script),
      `import { readFileSync, writeFileSync, existsSync } from 'node:fs'\nconst OUT = ['design','fixture','OUT-${mode}.md'].join('/')\nconst rendered = 'generated\\n'\n${tail}\n`
    )
    const v = probe(script, dir, { [script]: 'a planted declaration, for this suite only' })
    const got = v.length ? 1 : 0
    const ok = got === expectCorpus[mode]
    if (!ok) failed++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  corpus:${mode.padEnd(14)} ${expectCorpus[mode] ? 'violacion' : 'limpio'}: ${v[0] ? v[0].split(': ')[1] : 'limpio'}`)
  }
  // And the undeclared half must stay a violation, which is the case above under its own map: a
  // generator that writes nothing and declares nothing is still the defect this gate was built for.
  {
    const script = 'design/fixture/build-writes-nothing.mjs'
    const v = probe(script, dir, {})
    const ok = v.some((x) => x.includes('writes nothing'))
    if (!ok) failed++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  corpus:undeclared     violacion: ${v[0] ? v[0].split(': ')[1] : 'limpio'}`)
  }

  // Rule 2's own cases. A module that prints on import, one that writes on import, and two that do
  // neither: a guarded gate and a pure data module with no guard and no need of one.
  const imports = {
    'runs-on-import': "console.log('a gate report')\n",
    'writes-on-import': "import { writeFileSync } from 'node:fs'\nwriteFileSync('design/fixture/OUT-written.md', 'x')\n",
    'guarded': "export const helper = 1\nif (import.meta.main) { console.log('only when run') }\n",
    'pure-data-no-guard': 'export const TABLE = { a: 1 }\n',
  }
  const expectImport = { 'runs-on-import': 1, 'writes-on-import': 1, guarded: 0, 'pure-data-no-guard': 0 }
  for (const [name, body] of Object.entries(imports)) {
    const rel = `design/fixture/mod-${name}.mjs`
    writeFileSync(join(dir, rel), body)
    writeFileSync(join(dir, 'design', 'fixture', 'OUT-written.md'), 'before\n')
    const v = importIsSilent(rel, dir)
    const got = v.length ? 1 : 0
    const ok = got === expectImport[name]
    if (!ok) failed++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  import:${name.padEnd(15)} ${expectImport[name] ? 'violacion' : 'limpio'}: ${v[0] ? v[0].split(': ')[1] : 'limpio'}`)
  }

  // The packages a scratch tree is given, over a package that exists nowhere else, so no directory
  // above the temporary one can answer for the link the way one did until 2026-12-23.
  const packages = join(tmpdir(), 'sol-gen-check-selftest-packages')
  discard(packages)
  const installed = join(packages, 'installed')
  mkdirSync(join(installed, 'sol-gen-check-fixture'), { recursive: true })
  writeFileSync(join(installed, 'sol-gen-check-fixture', 'package.json'), '{ "main": "index.js" }\n')
  writeFileSync(join(installed, 'sol-gen-check-fixture', 'index.js'), 'module.exports = 1\n')
  const importer = 'design/fixture/mod-imports-a-package.mjs'
  writeFileSync(join(dir, importer), "import 'sol-gen-check-fixture'\n")
  const unlinked = importIsSilent(importer, dir)
  linkPackages(installed, dir)
  const linked = importIsSilent(importer, dir)
  discard(dir)
  const packageCases = [
    ['packages:unlinked', 'a module whose package the tree lacks is not silent', unlinked.length > 0],
    ['packages:linked', 'and is silent once the tree is given the packages', linked.length === 0],
    [
      'packages:discard',
      'and removing the tree leaves the packages it was linked to',
      !existsSync(dir) && existsSync(join(installed, 'sol-gen-check-fixture', 'index.js')),
    ],
  ]
  for (const [name, says, ok] of packageCases) {
    if (!ok) failed++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(22)} ${says}`)
  }
  discard(packages)

  console.log(
    `\ncasos: ${Object.keys(bodies).length + Object.keys(corpusBodies).length + 1 + Object.keys(imports).length + packageCases.length}` +
      `   fallos: ${failed}`
  )
  process.exit(failed ? 1 : 0)
}

// Guarded, because `probe` is exported and an unguarded module body means importing this gate to
// test one generator silently runs the whole ten second sweep first. Found by doing exactly that
// while proving the gate reachable against the two pre-fix generators.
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

  // Refused rather than judged, because without them every module importing one fails on import and
  // the run would accuse a hundred modules of a defect that is this machine's missing install.
  if (!existsSync(PACKAGES)) {
    console.error('check-generators-honour-check: there is no node_modules here, and the modules under scripts/ import from it. Run npm ci first.')
    process.exit(2)
  }

  const dir = scratch('sol-gen-check-run')
  const scripts = generators()
  const violations = []
  let outputs = 0
  let refusing = 0
  for (const s of scripts) {
    const v = probe(s, dir)
    violations.push(...v)
    if (s in REFUSES_WITHOUT_ITS_SUBJECT) refusing++
    else if (!v.some((x) => x.includes('writes nothing'))) outputs++
  }

  // A declared row naming no generator on disk is the other direction of the same rot.
  for (const s of Object.keys(REFUSES_WITHOUT_ITS_SUBJECT)) {
    if (!scripts.includes(s)) violations.push(`${s}: declared as refusing for want of its subject and is not a generator here`)
  }

  // Rule 2, over every module rather than over the generators, in the scratch copy so a module that
  // does write on import writes there.
  const mods = modules()
  for (const m of mods) violations.push(...importIsSilent(m, dir))

  discard(dir)

  console.log(
    `generadores: ${scripts.length}   con salida: ${outputs}   ` +
      `rechazan por falta de sujeto: ${refusing}   modulos importados: ${mods.length}`
  )
  for (const v of violations) console.log(`VIOLACION  ${v}`)
  if (violations.length) process.exit(1)
}
