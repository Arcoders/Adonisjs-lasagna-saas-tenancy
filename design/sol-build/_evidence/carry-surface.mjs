/**
 * The carriable surface of the package sol replaces: one row per file wave 2 has to decide about.
 *
 * WHY IT EXISTS. `DECISION-2026-09-19-greenfield-execution.md` section E requires a second
 * generated table before wave 2, one row per source file of the frozen tree carrying its
 * destination under `packages/sol`, its entry point or the word unpublished, and one of carried,
 * rewritten or dropped. `build-carry-manifest.mjs` renders that table and it reads this census.
 * The split is the constraint `check-generators-honour-check.mjs` imposes rather than a preference:
 * that gate runs every generator with no arguments in a scratch tree holding `design/` and
 * `scripts/` and nothing else, and fails one that writes nothing, so a generator cannot walk a
 * corpus. What walks the corpus is this file, once, and what the generator reads is the committed
 * answer.
 *
 * THE SUBJECT IS WIDER THAN `src/`, and that is a decision the user took on 2026-09-20 against the
 * record that fixed it narrower. Section E says "one row per source file of the frozen `src/`
 * tree", and the closing round of that same record found the hole in its own finding 2: the two
 * artefacts that decide what a host's database becomes, `configure.ts` and the nineteen templates
 * under `stubs/`, are outside `src/` and the record contains no occurrence of either word. A
 * manifest blind to them carries a kernel whose install step and whose migrations were never
 * placed. So the subject is every file under `src/`, every file under `stubs/`, and the two at the
 * package root that the published surface reaches: `configure.ts`, which `src/index.ts` re-exports
 * on its line 160, and `index.ts`.
 *
 * TWO REACHABILITY QUESTIONS, AND CONFLATING THEM IS THE R6 THIS BUNDLE IS NAMED AFTER. "Which
 * entry publishes this file" and "does anything need this file" are different questions with
 * different answers, and a manifest that asks only the first calls 120 files unpublished and gives
 * a reader no way to tell an internal implementation file from dead code. So each row carries
 * both: `publishedBy` is the set of entry points whose re-export chain reaches the file, and
 * `imports` is the number of entry points whose whole static module graph reaches it. Measured
 * against `e861abd` the two disagree by a wide margin, 227 files published against 301 imported,
 * and the difference is exactly the class a carry must not drop by accident. This paragraph read
 * 226 and 288 until 2026-09-22, and the census it sat beside said 227 on the day it was written:
 * the first number was a docblock disagreeing with its own measurement, and the second is what the
 * repair below moved.
 *
 * AND THE FIRST VERSION OF THIS SCAN WAS WRONG ABOUT THIRTEEN FILES, WHICH IS WHY THE READERS LEFT.
 * The census committed on 2026-09-21 called 21 files reached by nothing at all and thirteen of them
 * are reached. Three causes, each a class rather than a case: a specifier expression that could not
 * cross a newline, so a multi-line import block was invisible and
 * `src/services/isolation/rls_boot_probe.ts` read as dead while `providers/installers/isolation_wiring.ts`
 * imports three symbols from it across five lines; no dynamic specifier read at all, so
 * `src/providers/shutdown_handles.ts` and `shutdown_caches.ts`, which are the provider's entire
 * shutdown path, read as dead; and a named file treated as a leaf, so the support modules of six ace
 * commands read as dead. They live in `../carry-readers.mjs` now, where a mutant can break one and a
 * run goes red. Eight files are reached by nothing after the repair, and `namedReach` below is the
 * third door made visible rather than folded into the second.
 *
 * AND A THIRD KIND OF REACH THAT NEITHER SEES, WHICH THIS FILE GOT WRONG ONCE. Some files are
 * reached by NAME rather than by an import edge, and a closure that walks imports reports every one
 * of them as dead. Thirty-seven files under `src/commands/` have no static import edge into them at
 * all and are nonetheless shipped, because `src/commands/main.ts` loads them with `await import()`
 * from paths listed in `src/commands/commands.json`. The nineteen templates under `stubs/` are the
 * same shape one level further out: `configure.ts` publishes them into a host application by
 * writing their names, so nothing imports one and dropping them takes the install step's output
 * with it. The first version of this scan counted only the commands and called all nineteen stubs
 * orphans, which is the R6 three paragraphs above, committed by the file arguing against it.
 *
 * `namedBy` is that reach, and its rule is exact so a reader can disagree with it: a file under
 * `src/commands/` is named by `src/commands/commands.json` when the manifest lists its compiled
 * path, and a file under `stubs/` is named by `configure.ts` when its path or its bare name appears
 * there as a single-quoted literal. What the second rule cannot see is a name assembled from parts
 * that are not the name, and on this corpus it finds seventeen of the nineteen. The two it does not
 * find, `migrations/create_worm_ledger_table.stub` and
 * `migrations/widen_tenant_audit_logs_actor_id_to_text.stub`, are named by nothing anywhere in the
 * package that ships them, which was checked by hand against the whole frozen tree and is a finding
 * about that tree rather than a limit of this rule.
 *
 * WHY THE DIGEST IS TAKEN OVER NORMALISED LINE ENDINGS. Seventy of the 346 TypeScript files carry
 * CRLF against the `* text=auto eol=lf` both trees declare, so a digest over the bytes on disk
 * changes with the machine that checked out the corpus, and the verdict "carried byte-identical"
 * would then mean different things to two reviewers. The digest here is over the content with CRLF
 * folded to LF, which is the comparison wave 2's `git diff --no-index` makes, and `crlf` records
 * separately which files would need the fold.
 *
 * WHAT IT CANNOT TELL. Where any of these files should land, whether any of them should land at
 * all, and whether a file nothing imports is dead or merely waiting for a consumer that was never
 * written. Those are the decisions the manifest's map holds, and this census is the subject they
 * are taken over.
 *
 * Run: node design/sol-build/_evidence/carry-surface.mjs --corpus <dir> --print
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve, sep } from 'node:path'
import { declareCorpus, assertWalked, HISTORICAL, FROZEN_AT } from './corpus.mjs'
import { allSpecifiers, declaredNames, reExports, defaultReExports } from '../carry-readers.mjs'

const corpus = declareCorpus({
  script: 'carry-surface.mjs',
  kind: HISTORICAL,
  output: '_evidence/carry-surface.json',
  space: 1,
  // The manifest is a ROOT and not a thing the body checks, which is the repair of the masked
  // floor below. The fence resolves it before the scan runs, so a corpus without one is a
  // refusal that names the file rather than a second floor inside this script.
  reads: ['packages/core', 'packages/core/package.json'],
  // The smallest corpus this scan can walk, which rule 9 of `check-evidence-corpus.mjs` builds so
  // the `--print` run reaches the choke in `corpus.mjs` rather than stopping at a floor.
  fixture: 'carry-surface.fixture.json',
})

const CORE = 'packages/core'
const posix = (p) => p.split(sep).join('/')
const rel = (abs) => posix(abs).slice(posix(resolve(CORE)).length + 1)

/** Every file under a directory, at any depth, as a path relative to the package. */
function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else acc.push(rel(resolve(p)))
  }
  return acc
}

/**
 * The subject, by a stated rule rather than by a list.
 *
 * A list would be an opt-in default: a file added to `src/` after the list was typed is outside
 * every rule below and nothing says so. The two root files are named because the package root also
 * holds a manifest, four api-extractor configs and a licence, none of which a carry decides about:
 * wave 1 already wrote sol's own.
 */
const ROOT_FILES = ['configure.ts', 'index.ts']
const subject = [
  ...walk(join(CORE, 'src')),
  ...walk(join(CORE, 'stubs')),
  ...ROOT_FILES.filter((f) => existsSync(join(CORE, f))),
].sort()

// THE SUBJECT FLOOR, and there is exactly ONE, which the closing round of 2026-09-21 is the
// reason for. This file first carried two, on the file count and on the entry count, with the
// file one in front and a comment arguing that the ordering kept them from masking each other.
// It does not, and the round planted the proof: replace this call's argument with a constant,
// which is the mutant rule 4 of `check-evidence-corpus.mjs` cannot see because it counts
// `assertWalked(` as a token, and rule 7 STILL passes, because over an empty corpus the second
// floor answers with the same exit code and the rule reads only the code. Two floors in one
// scanner are indistinguishable to the one rule that drives them, so the real floor could be
// replaced by a constant with every gate green. That is the defect `abi-supply.mjs` documents
// having removed, committed again by the file citing it.
assertWalked(subject.length, `carriable files under ${CORE}`, 'carry-surface.mjs')

// The manifest is declared above, so the fence has already refused a corpus without one. An
// unparseable or exports-less one is not an empty subject: it is a package that publishes
// nothing, every row then says so, and the census differs from the committed one, which is a
// measured answer rather than a zero nobody measured.
const manifestPath = join(CORE, 'package.json')
let pkg = {}
try {
  pkg = JSON.parse(readFileSync(manifestPath, 'utf8'))
} catch {
  pkg = {}
}
const exportsMap = pkg.exports ?? {}

/** An exports-map target (`./build/src/x.js`) back to its source file, or null. */
function toSource(target) {
  const r = target.replace(/^\.\//, '').replace(/^build\//, '').replace(/\.js$/, '.ts')
  return existsSync(join(CORE, r)) ? r : null
}

/** A relative specifier from one file to another, resolved the way the compiler resolves it. */
function resolveRelative(fromRel, spec) {
  if (!spec.startsWith('.')) return null
  const base = dirname(join(CORE, fromRel))
  const direct = resolve(base, spec.replace(/\.js$/, '.ts'))
  if (existsSync(direct)) return rel(direct)
  const barrel = resolve(base, spec.replace(/\.js$/, ''), 'index.ts')
  if (existsSync(barrel)) return rel(barrel)
  const bare = resolve(base, `${spec}.ts`)
  if (existsSync(bare)) return rel(bare)
  return null
}

const sourceOf = new Map()
function read(fileRel) {
  if (!sourceOf.has(fileRel)) sourceOf.set(fileRel, readFileSync(join(CORE, fileRel), 'utf8'))
  return sourceOf.get(fileRel)
}

// THE THREE READERS LIVE IN `../carry-readers.mjs` SINCE 2026-09-22, and the move is a repair.
// The closing round of 2026-09-21 took the `export` keyword off them here, correctly: nothing can
// import this module, because its body calls `declareCorpus` at the top and that chdirs or exits,
// so an export from here is a surface that looks tested and is reached by nobody. What that left
// standing is worse than what it removed, three regular expressions deciding the reach column of
// 368 rows with no way to plant a defect in one and watch a run go red, and the census they
// produced was wrong for thirteen files. `take-census.mjs` is the precedent: a piece of the
// arrangement moves out of this directory so that it can be tested, and what stays here is the
// walk. That module carries the measurement of what was wrong and 33 self-test cases over it.

/** A breadth-first closure from one file over one kind of edge, as a Map of file to chain length. */
function closure(start, edgesOf) {
  const depth = new Map([[start, 0]])
  const queue = [start]
  while (queue.length > 0) {
    const cur = queue.shift()
    for (const spec of edgesOf(read(cur))) {
      const next = resolveRelative(cur, spec)
      if (next && !depth.has(next)) {
        depth.set(next, depth.get(cur) + 1)
        queue.push(next)
      }
    }
  }
  return depth
}

const entries = {}
for (const [key, target] of Object.entries(exportsMap)) {
  const t = typeof target === 'string' ? target : (target.import ?? target.default ?? target.types)
  entries[key] = toSource(typeof t === 'string' ? t : String(t))
}

const publishedBy = new Map()
const minDepth = new Map()
const importedBy = new Map()
for (const [key, start] of Object.entries(entries)) {
  if (!start) continue
  for (const [file, depth] of closure(start, reExports)) {
    if (!publishedBy.has(file)) publishedBy.set(file, new Set())
    publishedBy.get(file).add(key)
    minDepth.set(file, Math.min(minDepth.get(file) ?? depth, depth))
  }
  for (const file of closure(start, allSpecifiers).keys()) {
    importedBy.set(file, (importedBy.get(file) ?? 0) + 1)
  }
}

/**
 * Every file some other file reaches by NAME, mapped to the file that names it.
 *
 * The commands are read from the manifest rather than from the source of `main.ts`, because the
 * paths are data there and a scan of the loader would find one template string. They are compiler
 * output, `./commands/x.js` against the build directory, so they come back to `src/commands/x.ts`.
 *
 * The stubs are read from `configure.ts`, which is where a template's name is written down. The
 * rule is a match against single-quoted literals and it is stated in this file's docblock together
 * with what it cannot see.
 */
const namedBy = new Map()
const commandsManifest = join(CORE, 'src/commands/commands.json')
if (existsSync(commandsManifest)) {
  const raw = readFileSync(commandsManifest, 'utf8')
  for (const m of raw.matchAll(/"([^"]*?\/?[\w.-]+)\.js"/g)) {
    const candidate = `src/commands/${m[1].split('/').pop()}.ts`
    if (existsSync(join(CORE, candidate))) namedBy.set(candidate, 'src/commands/commands.json')
  }
}
const configurePath = join(CORE, 'configure.ts')
if (existsSync(configurePath)) {
  const literals = new Set([...readFileSync(configurePath, 'utf8').matchAll(/'([^'\n]+)'/g)].map((m) => m[1]))
  for (const path of subject) {
    if (!path.startsWith('stubs/')) continue
    const rel = path.slice('stubs/'.length)
    const bare = rel.replace(/\.stub$/, '').split('/').pop()
    if (literals.has(rel) || literals.has(bare)) namedBy.set(path, 'configure.ts')
  }
}

/**
 * Every file the module graph of a NAMED root reaches, mapped to the roots that reach it.
 *
 * A NAMED FILE WAS A LEAF UNTIL 2026-09-22, AND THAT IS THE THIRD CAUSE OF THE THIRTEEN. The
 * paragraph above about a third kind of reach stops one edge short of its own argument: the
 * thirty-seven modules `commands.json` names were marked `namedBy` and their imports were never
 * walked, so a module that exists only because `tenant_doctor.ts` imports it was reached by nothing
 * at all. That is the same conflation one level down, and it reads as dead code to anybody taking a
 * verdict from this column. Six ace commands carry support modules in that position.
 *
 * It is a SEPARATE field from `imports` rather than added to it, because the two answer different
 * questions and one number for both is the R6 this file's own docblock is about: `imports` counts
 * the entry points whose graph reaches a file, and a file reached only from a command is reached
 * through a door the exports map does not open.
 */
const namedReach = new Map()
for (const root of namedBy.keys()) {
  if (!/\.(ts|tsx|js|mjs|cjs)$/.test(root)) continue
  for (const file of closure(root, allSpecifiers).keys()) {
    if (file === root) continue
    if (!namedReach.has(file)) namedReach.set(file, new Set())
    namedReach.get(file).add(root)
  }
}

const TEXT = /\.(ts|tsx|js|mjs|cjs|json|stub|md|txt|sql|yaml|yml)$/

const files = subject.map((path) => {
  const bytes = readFileSync(join(CORE, path))
  const text = bytes.toString('utf8')
  const normalised = text.replace(/\r\n/g, '\n')
  const published = [...(publishedBy.get(path) ?? [])].sort()
  return {
    path,
    bytes: bytes.length,
    newlines: normalised.split('\n').length - 1,
    sha256: createHash('sha256').update(normalised, 'utf8').digest('hex'),
    crlf: text.includes('\r\n'),
    publishedBy: published,
    depth: published.length > 0 ? minDepth.get(path) : null,
    imports: importedBy.get(path) ?? 0,
    // THE EDGES THEMSELVES, added 2026-09-29, because a count of entries that reach a file says
    // nothing about what the file reaches, and that is what decides whether a carried file can land
    // unchanged. `build-carry-manifest.mjs` holds a `carried` row against it: a file that imports a
    // module that departs cannot land byte for byte, since the import has nowhere to point, and until
    // this field existed that verdict was a free column, which a panel of 2026-09-25 measured by
    // swapping every `carried` and `rewritten` label and watching the generator report nothing. Read
    // with `allSpecifiers`, so a dynamic import counts, which is the class `plugin_data_change.ts`
    // belongs to: its dynamic import of the metrics service, at its line 126, names a module that
    // leaves. Said in words on purpose: a specifier written out in this comment was read as one by the
    // closure reader that pins this instrument, and reported as a module that resolves to nothing.
    localImports: /\.(ts|tsx|js|mjs|cjs)$/.test(path)
      ? [...new Set(allSpecifiers(text).map((s) => resolveRelative(path, s)).filter(Boolean))].sort()
      : [],
    // AND THE RE-EXPORTS APART, added the same day by the closing round of the carry rows. A published
    // module that re-exports another module publishes that module's names from its own entry, which is
    // how `built_in_checks.ts` would have republished thirteen doctor checks the rows withdraw, and one
    // that forwards a default can publish two bindings of one name beside the barrel, which node refuses.
    // `build-carry-manifest.mjs` holds a published row against both.
    reExports: /\.(ts|tsx|js|mjs|cjs)$/.test(path)
      ? [...new Set(reExports(text).map((s) => resolveRelative(path, s)).filter(Boolean))].sort()
      : [],
    reExportsDefault: /\.(ts|tsx|js|mjs|cjs)$/.test(path)
      ? [...new Set(defaultReExports(text).map((s) => resolveRelative(path, s)).filter(Boolean))].sort()
      : [],
    namedBy: namedBy.get(path) ?? null,
    namedReach: [...(namedReach.get(path) ?? [])].sort(),
    declares: TEXT.test(path) && /\.(ts|tsx|js|mjs|cjs)$/.test(path) ? declaredNames(text) : [],
  }
})

// The census is handed to the fence, which serialises, hashes and compares. See `corpus.mjs`'s
// `publish`: no scanner in this directory writes.
// `frozenAt` is the BUNDLE's constant and not a literal typed here, because this scan cannot
// verify which commit it is looking at and a per-scanner literal would be a claim each file
// makes on its own. What makes the label falsifiable is not the field: it is that `--print`
// against any other tree reports DIFIERE in one command.
corpus.publish({ frozenAt: FROZEN_AT, package: CORE, entries, files })

const published = files.filter((f) => f.publishedBy.length > 0)
const chained = files.filter(
  (f) => f.publishedBy.length === 0 && f.imports === 0 && f.namedBy === null && f.namedReach.length > 0
)
const orphans = files.filter(
  (f) => f.publishedBy.length === 0 && f.imports === 0 && f.namedBy === null && f.namedReach.length === 0
)
console.log(
  `ficheros acarreables: ${files.length}   publicados: ${published.length}   ` +
    `sin publicar: ${files.length - published.length}`
)
console.log(
  `por mas de una entrada: ${published.filter((f) => f.publishedBy.length > 1).length}   ` +
    `solo por cadena >= 2: ${published.filter((f) => f.depth >= 2).length}   ` +
    `alcanzados solo por su nombre: ${files.filter((f) => f.namedBy !== null && f.publishedBy.length === 0 && f.imports === 0).length}`
)
console.log(
  `entradas: ${Object.keys(entries).length}   solo por la cadena de un fichero nombrado: ${chained.length}   ` +
    `ni publicados ni importados ni nombrados: ${orphans.length}   ` +
    `con CRLF: ${files.filter((f) => f.crlf).length}`
)
console.log(
  `bytes: ${files.reduce((a, f) => a + f.bytes, 0)}   ` +
    `lineas: ${files.reduce((a, f) => a + f.newlines, 0)}`
)
