#!/usr/bin/env node
/**
 * Every scanner in `_evidence/` declares what it reads, and refuses rather than reporting a zero.
 *
 * WHY THIS EXISTS, MEASURED. The twelve scanners in `design/sol-build/_evidence/` were written
 * against the monorepo sol replaces, frozen at `e861abd`. Run in this repository on 2026-09-20,
 * before wave 1 created anything, six threw `ENOENT` and six exited **zero**, four of those
 * printing `paquete: core` or a count of zero over a corpus they had never walked. `README.md`
 * section 4 warns about exactly that in prose, and prose is not a control: nothing opened those
 * files, and `CLAUDE.md`'s sentence that they are historical measurements rather than gates was
 * true and unenforced.
 *
 * AND THE COMMIT THAT CREATES `packages/` IS WHAT MAKES IT WORSE.
 * `DECISION-2026-09-19-greenfield-execution.md` section D measured that creating that directory
 * silences two of the six loud ones on its own, and wave 1 silences a third by creating a root
 * `eslint.config.js`, which `lint-scope-drift.mjs` reads. A script that throws is useless and
 * honest; a script that prints zeroes is useless and looks like a result.
 *
 * WHAT IT CHECKS, AND WHY THE RUNNING RULES ARE THE ONES THAT MATTER. Rules 1 to 5 read source: a
 * scanner declares itself, its kind is one of the three, a corpus reader names its roots and
 * asserts a floor, a historical one names the committed file that IS its answer, the tree it
 * measured and the smallest corpus it can walk. Rule 8 reads source too and is the cheap half of
 * the choke: no scanner in this directory imports a writer from `node:fs`, because a census hands
 * its value to `corpus.publish` and has no write of its own. Rules 6, 7 and 9 RUN each one, because
 * a scan proves what a call site says and never what it means: a declaration with the call
 * commented out passes every source rule and changes nothing about what happens when a person types
 * the command.
 *
 * AND RULE 9 IS HERE BECAUSE OF WHAT THE OTHER TWO RUNNING RULES HAVE IN COMMON. Rule 6 spawns with
 * no corpus and requires the fence's refusal; rule 7 spawns over an empty corpus and requires the
 * subject floor. Both watch a scanner being STOPPED. `--corpus <dir> --print` is the one path on
 * which a historical census is LET THROUGH, it was opened by the same closing round that built this
 * fence, and for a day nothing spawned it. On that path `abi-partition.mjs` overwrote its census in
 * whatever tree it was pointed at, `abi-supply.mjs` read a committed artefact out of the corpus the
 * chdir had moved it into, and `abi-demand.mjs` exited zero over a corpus of empty roots. An
 * admission nobody gates is the same shape as a control nobody reads, one level up, and this time
 * the control was the fence.
 *
 * WHAT IT CANNOT TELL. Whether a corpus someone names is the right one, and whether a measurement
 * committed beside a scanner was ever produced by it. The dated subdirectories are out of subject
 * on purpose: they are runs, not scanners, and each belongs to the record that cites it.
 *
 * Run:    node design/sol-build/check-evidence-corpus.mjs
 * Test:   node design/sol-build/check-evidence-corpus.mjs --self-test
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, dirname, basename, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
// The fence's own pure halves, imported so the self-test can plant their branches without a child
// process. `decide` has carried the comment "so the gate can plant every branch" since wave 1 and
// this gate imported nothing from it until 2026-09-20, which is how two refusals shipped unwatched.
import { decide, artefactOf, publish } from './_evidence/corpus.mjs'
// The provenance readers, imported from the module that owns the write rather than retyped, so the gate
// and the tool cannot disagree about what an instrument is or what a row must look like.
import { instrumentOf, readLedger, rowOf, digestOf } from './take-census.mjs'
import { allSpecifiers } from './carry-readers.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const EVIDENCE = join(HERE, '_evidence')
const KINDS = ['CORPUS', 'COMMITTED', 'HISTORICAL']
const REFUSED = 2
const NO_SUBJECT = 3
const DIVERGED = 4

/**
 * Every name `node:fs` and `node:fs/promises` export that can put bytes on disk.
 *
 * A closed list rather than a pattern, because a pattern over names is a guess and this is a
 * vocabulary somebody can read against the module's own documentation. `openSync` and `open` are in
 * it because a handle is a write waiting to happen, and `mkdirSync` because a scanner that creates
 * a directory in a corpus has already left a mark on a tree it was only supposed to read.
 */
const WRITERS = [
  'writeFileSync', 'writeFile', 'appendFileSync', 'appendFile', 'createWriteStream',
  'openSync', 'open', 'mkdirSync', 'mkdir', 'mkdtempSync', 'mkdtemp', 'rmSync', 'rm',
  'rmdirSync', 'rmdir', 'renameSync', 'rename', 'unlinkSync', 'unlink', 'cpSync', 'cp',
  'copyFileSync', 'copyFile', 'truncateSync', 'truncate', 'writevSync', 'writev',
  'ftruncateSync', 'ftruncate', 'utimesSync', 'utimes', 'chmodSync', 'chmod',
]

/**
 * The scanners this gate is about: JavaScript files directly in `_evidence/`, never the module
 * itself.
 *
 * All three extensions, because the subject used to be `.mjs` alone and renaming a census producer
 * to `.js` took it out of every rule at once while the printed count went quietly down by one.
 * Found by the closing round of 2026-09-20. The count is floored in the main entry for the same
 * reason: a smaller number in a summary line is not a decision anybody made.
 */
export function scanners(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.(mjs|cjs|js)$/.test(e.name) && e.name !== 'corpus.mjs')
    .map((e) => e.name)
    .sort()
}

/**
 * The declared floor on how many scanners this directory holds.
 *
 * It only shrinks, and lowering it is an edit a reviewer reads, which is the discipline
 * `invariant-debt.json` and `anchor-debt.json` already use here. Without it, every rule in this
 * gate reports success over a smaller subject than yesterday and the only trace is a number in a
 * summary line nobody diffs.
 */
export const SCANNER_FLOOR = 12

/**
 * How many committed censuses rule 12 must still hold.
 *
 * A DECLARED NUMBER and not a test for zero, for the reason {@link SCANNER_FLOOR} carries: the closing
 * round of 2026-09-27 rewrote one scanner's declaration from HISTORICAL to COMMITTED and watched this
 * subject fall from three to two with the run green and a 180 KB census left held by nothing. A set that
 * shrinks quietly is a rule that checks less and says so nowhere, so removing a census moves this number
 * in the same commit.
 */
export const PINNED_FLOOR = 3

/**
 * The declared floor on this gate's own self-test cases.
 *
 * Deriving the count from the run removed the disagreement between three hard-coded numbers and put
 * nothing in its place: with every case deleted the self-test printed `OK (0 casos)` and exited 0.
 * A derived number is honest about what ran and says nothing about what stopped running, so the
 * floor is the half that only shrinks by an edit a reviewer reads.
 */
export const CASE_FLOOR = 59

/**
 * A path a scanner DECLARED, resolved under the directory the gate is allowed to build in, or a
 * reason it is refused.
 *
 * WHY THIS EXISTS. Rules 7 and 9 create files and directories from strings a scanner wrote down: a
 * declared corpus root and a declared fixture key. Both were joined straight onto a temporary
 * directory. The closing round of 2026-09-20 declared `reads: ['../../../x']` and a fixture key that
 * climbed out of the corpus, and the gate happily truncated a file elsewhere on the drive and then
 * reported nothing, because its three fingerprints only ever look inside the corpus, the bundle and
 * the tree the children run in. A gate that builds a fixture from untrusted strings is a write
 * primitive, and this one is run by a person typing one command.
 */
/**
 * Build one declared root inside a corpus this gate owns.
 *
 * ONE function, because rules 7 and 9 each had their own and they disagreed. Rule 7 knew that a
 * declared root can be a FILE and created an empty one; rule 9 called `mkdirSync` on every root,
 * so the first scanner to declare a file root would have had a directory created where its
 * fixture then tried to write a file, and rule 9 would have died on EISDIR reporting nothing
 * about anybody. Found by the closing round of 2026-09-21, one commit before a scanner declared
 * one. An empty file is the empty case for a file exactly as an empty directory is for a tree.
 */
function makeRoot(corpus, root) {
  const at = join(corpus, root)
  if (/\.[a-z]+$/.test(root)) {
    mkdirSync(dirname(at), { recursive: true })
    if (!existsSync(at)) writeFileSync(at, '')
  } else {
    mkdirSync(at, { recursive: true })
  }
}

export function containedIn(base, rel) {
  const at = resolve(base, rel)
  const root = resolve(base)
  if (at !== root && !at.startsWith(root + sep)) {
    return `resolves to ${at}, which is outside the directory this gate builds in`
  }
  return undefined
}

/**
 * The declaration a scanner carries, read from source.
 *
 * Deliberately textual. Importing the module to read its declaration would RUN it, which is the
 * one thing a gate over these files must not do.
 */
export function declarationOf(source) {
  const call = /declareCorpus\(\s*\{([\s\S]*?)\}\s*\)/.exec(source)
  if (!call) return undefined
  const body = call[1]
  const script = /script:\s*'([^']+)'/.exec(body)
  const kind = /kind:\s*([A-Z]+)/.exec(body)
  const reads = /reads:\s*\[([^\]]*)\]/.exec(body)
  const artefacts = /artefacts:\s*\[([^\]]*)\]/.exec(body)
  const output = /output:\s*'([^']+)'/.exec(body)
  const fixture = /fixture:\s*'([^']+)'/.exec(body)
  return {
    script: script?.[1],
    kind: kind?.[1],
    reads: reads ? [...reads[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : undefined,
    artefacts: artefacts ? [...artefacts[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : undefined,
    output: output?.[1],
    fixture: fixture?.[1],
    imports: /from '\.\/corpus\.mjs'/.test(source),
    floors: (source.match(/assertWalked\(/g) ?? []).length,
    writers: writersIn(source),
  }
}

/**
 * The write entry points a module imports from `node:fs`, by name.
 *
 * Deliberately textual and deliberately narrow: it reads `import { ... } from 'node:fs'` clauses and
 * nothing else. What it CANNOT see is a dynamic `await import('node:fs')`, a namespace import used
 * as `fs.writeFileSync`, or a writer reached through another module, and rule 9 is what covers
 * those, by spawning the run and fingerprinting three trees around it. Saying which of the two rules
 * holds which half is the point of writing it down here rather than claiming the scan is complete.
 */
export function writersIn(source) {
  const found = new Set()
  // Both specifiers and both quote styles. The first version required `node:fs` and single quotes,
  // so `from 'fs'` and `from "node:fs"` walked past it; the closing round of 2026-09-20 planted
  // both and the gate stayed green.
  const FS = String.raw`['"](?:node:)?fs(?:/promises)?['"]`
  const named = new RegExp(String.raw`import\s*\{([^}]*)\}\s*from\s*${FS}`, 'g')
  let m
  while ((m = named.exec(source))) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0].trim()
      if (WRITERS.includes(name)) found.add(name)
    }
  }
  // A namespace or default binding of the module IS a writer, because every name in WRITERS is
  // reachable through it and no scan of member expressions would be a closed vocabulary. There is
  // no read-only way to bind the whole of node:fs, so naming the binding is the honest report.
  const whole = new RegExp(String.raw`import\s+(?:\*\s+as\s+)?([A-Za-z_$][\w$]*)\s*(?:,|\s+)?from\s*${FS}`, 'g')
  while ((m = whole.exec(source))) found.add(`the whole of node:fs as ${m[1]}`)
  return [...found].sort()
}

/** Rules 1 to 5, over one scanner's source. Pure, so the self-test plants each branch directly. */
export function lint(name, source, bundleHas) {
  const v = []
  const d = declarationOf(source)
  if (!d) {
    v.push(`${name}: calls no declareCorpus({ ... }), so nothing says what tree it measures`)
    return v
  }
  if (!d.imports) v.push(`${name}: names declareCorpus but does not import it from './corpus.mjs'`)
  if (d.script !== name) v.push(`${name}: declares script '${d.script}', which is not its own filename`)
  if (!KINDS.includes(d.kind)) v.push(`${name}: declares kind ${d.kind}, which is not one of ${KINDS.join(', ')}`)

  if (d.kind === 'CORPUS') {
    if (!d.reads || d.reads.length === 0) {
      v.push(`${name}: declares CORPUS and names no root, so the refusal cannot say what is missing`)
    }
    if (d.floors === 0) {
      v.push(
        `${name}: declares CORPUS and asserts no subject floor. A corpus root can exist and hold ` +
          `nothing the scan recognises, and then every number it prints is a zero it never measured`
      )
    }
  }

  // A declared path is resolved by its BASENAME below, so `../../../elsewhere/abi-demand.json` was
  // silently answered by `_evidence/abi-demand.json` and reported as present. A declaration that
  // says one thing and is checked as another is a declaration nobody is reading, so the two have to
  // be the same string. Found by the closing round of 2026-09-20.
  for (const [field, rel] of [['output', d.output], ['fixture', d.fixture]]) {
    if (rel && rel.replace(/^_evidence\//, '') !== basename(rel)) {
      v.push(
        `${name}: declares ${field} ${rel}, which is not a plain name inside _evidence/. It would be ` +
          `resolved by its basename, so the file checked is not the file declared`
      )
    }
  }

  if (d.kind === 'HISTORICAL') {
    if (!d.output) v.push(`${name}: declares HISTORICAL and names no committed output to read instead`)
    else if (!bundleHas(d.output)) v.push(`${name}: declares output ${d.output}, which is not in this bundle`)

    // WHAT DECIDES THE KIND IS THE INPUT, and until 2026-09-20 nothing said so. `abi-partition.mjs`
    // declared HISTORICAL, named no corpus root, and was a pure function of two committed censuses
    // and a hand-written map. Being called a measurement is what took its write away, and taking
    // the write away is what would have left a generated 25 KB file with nothing able to rewrite it
    // the first time a boundary decision moved. A census that measures no tree is a generator, and
    // that one is now `build-abi-partition.mjs`.
    if (!d.reads || d.reads.length === 0) {
      v.push(
        `${name}: declares HISTORICAL and names no corpus root. A historical census is the record of ` +
          `a MEASUREMENT, so it reads a tree; one that reads only committed artefacts is a derivation ` +
          `and belongs with the bundle's generators, where a --check can judge it`
      )
    }

    // The same floor a CORPUS scanner owes, for the same reason and against a sharper measurement:
    // pointed with --print at a corpus whose declared roots exist and are empty, `abi-demand.mjs`
    // exited ZERO printing a census of zeros, because rule 4 asked a floor of CORPUS only and rule 7
    // spawned CORPUS only. The one path on which a historical census is let through was the one path
    // with no floor under it.
    if (d.floors === 0) {
      v.push(
        `${name}: declares HISTORICAL and asserts no subject floor. Its --print run walks a corpus ` +
          `somebody names, and a corpus whose roots exist and hold nothing produces a census of zeros ` +
          `that exits 0 and reads as a re-derivation`
      )
    }

    if (!d.fixture) {
      v.push(
        `${name}: declares HISTORICAL and names no fixture. Rule 9 needs the smallest corpus this ` +
          `scan can actually walk, or its --print run stops at the subject floor and the choke that ` +
          `holds the write is never reached on this scanner`
      )
    } else if (!bundleHas(d.fixture)) {
      v.push(`${name}: declares fixture ${d.fixture}, which is not in this bundle`)
    }
  }

  if (d.kind === 'COMMITTED' && d.reads && d.reads.length > 0) {
    v.push(`${name}: declares COMMITTED and also names corpus roots, which is two answers to one question`)
  }
  return v
}

/**
 * Rule 8: a scanner in this directory imports no writer, because the write is not its to make.
 *
 * SEPARATE FROM `lint` ON PURPOSE, and the reason is a defect this rule nearly caused. `inspect`
 * skips spawning any scanner that carries a source violation, so folding this into rules 1 to 5
 * would have silenced self-test case 9, whose whole subject is a planted scanner that imports
 * `writeFileSync` and writes during a no-corpus run. The gate's only watch of its own write
 * tripwire would have gone green by never running the thing it watches. A violation here is
 * reported and changes nothing about whether the scanner is spawned.
 *
 * AND IT FOLLOWS THE SCANNER'S OWN SIBLINGS SINCE 2026-09-22, one level, because the arrangement
 * stopped being one file deep that day. `carry-surface.mjs` moved its three readers to
 * `../carry-readers.mjs` so a mutant could break one and a run could go red, which is the right
 * repair and it takes the subject of this rule out from under it: a writer imported by that module
 * is a writer the scanner reaches, and a source rule that reads one file would have reported a
 * clean scanner. One level is not transitivity and does not pretend to be; what covers the rest is
 * rule 9, which fingerprints the corpus and the tree around every spawn.
 *
 * WHAT IT CANNOT SEE is written in `writersIn`: a dynamic import, a namespace import, and now a
 * writer two modules away. Rule 9 is the half that covers those.
 */
export function noWriter(name, source, readModule = () => null) {
  const v = []
  const found = writersIn(source)
  const why =
    `A scanner in this directory has no write of its own: a census hands its value to ` +
    `corpus.publish, which serialises, hashes and compares against the committed file and never ` +
    `writes. Until 2026-09-20 this contract was three ifs in three files, one of them missing and ` +
    `the other two on a flag that could not be true`
  if (found.length > 0) {
    v.push(`${name}: imports ${found.join(', ')} from node:fs. ${why}`)
  }
  for (const spec of localImports(source)) {
    const sibling = readModule(spec)
    if (sibling === null) continue
    const inSibling = writersIn(sibling)
    if (inSibling.length > 0) {
      v.push(
        `${name}: imports ${spec}, which imports ${inSibling.join(', ')} from node:fs. ${why}. ` +
          `The write is reached through a module rather than named here, which is the shape this ` +
          `rule stopped being able to see the day a scanner grew a sibling`
      )
    }
  }
  return v
}

/**
 * Rule 11: a module a scanner imports from outside this directory carries a `--self-test`, and it
 * passes.
 *
 * WHY IT EXISTS THE DAY THE FIRST SIBLING DOES. Moving `carry-surface.mjs`'s three readers to
 * `../carry-readers.mjs` was a repair: inside the scanner they could not be imported, so no test
 * could reach them, and the census they produced was wrong about thirteen files for three years'
 * worth of reasons nobody could plant. Outside the scanner they are testable and they are also
 * outside every gate in this bundle, because nothing here enumerates `design/sol-build/*.mjs` and
 * `check-generators-honour-check.mjs` discovers generators by the name `build-`. A repair that
 * trades an untestable reader for an unwatched one has moved the problem, so the fence asks the
 * question instead: a module its scanners depend on is part of the arrangement and carries its own
 * planted defects.
 *
 * The rule is derived and not a list. A scanner with no sibling exercises it zero times and that is
 * not a violation; what is a violation is a sibling with no `--self-test`, or one whose run fails.
 */
/**
 * How many cases each module this directory depends on must be SEEN to run.
 *
 * A DECLARED NUMBER, because the closing round of 2026-09-28 measured what the absence of one costs.
 * The rule took "the source contains the string --self-test" plus "the child exited 0" as proof a suite
 * had run, and neither is evidence: deleting `take-census.mjs`'s whole `if (import.meta.main)` block
 * leaves a module that exits 0 for any argument, and three lenses reproduced every gate staying green
 * while the writer became a dead CLI whose 50 cases never ran. Each module prints its own count and this
 * is what that count is held against, so a suite that shrinks does so in a commit that says so.
 */
export const SIBLING_FLOORS = {
  '../carry-readers.mjs': 40,
  '../demand-readers.mjs': 34,
  '../take-census.mjs': 66,
}

/**
 * Runs a module this directory depends on, either as a program or as a DEPENDENCY.
 *
 * `cwd` IS THE SYSTEM TEMP DIRECTORY AND NOT THE REPOSITORY ROOT. Rule 13 spawned the writer with the
 * live repository as its working directory and no containment, so a relative write from inside that
 * suite landed in the real tree while this gate's tripwires, which cover the scratch copy and
 * `design/sol-build`, reported nothing. Every self-test here builds its own tree under `tmpdir()`, so
 * none of them needs the repository root to be anywhere in particular.
 */
function spawnSibling(target, args = ['--self-test'], asDependency = false) {
  let entry = target
  let scratch = null
  if (asDependency) {
    // A REAL ENTRY FILE RATHER THAN `-e`, because node parses what follows `-e` as its OWN options and
    // answered `bad option: --self-test`, which would have made this rule report every module as
    // hijacking its importer. The harness has to be a module the flag reaches as a script argument,
    // exactly as an ordinary importer would.
    scratch = mkdtempSync(join(tmpdir(), 'sibling-import-'))
    entry = join(scratch, 'harness.mjs')
    writeFileSync(entry, `import ${JSON.stringify(pathToFileURL(target).href)}\n`)
  }
  try {
    return { status: 0, out: execFileSync(process.execPath, [entry, ...args], { encoding: 'utf8', stdio: 'pipe', cwd: tmpdir() }) }
  } catch (e) {
    return { status: e.status ?? -1, out: (e.stdout ?? '') + (e.stderr ?? '') }
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true })
  }
}

export function siblingSelfTest(spec, at, spawn, floors = SIBLING_FLOORS) {
  const source = readFileSync(at, 'utf8')
  if (!source.includes('--self-test')) {
    return `${spec} is imported by a scanner in this directory and declares no --self-test. It holds ` +
      `logic the census depends on, and nothing in this bundle runs it: no gate enumerates ` +
      `design/sol-build/*.mjs and check-generators-honour-check.mjs discovers generators by name`
  }
  const { status, out } = spawn(at)
  if (status !== 0) {
    return `${spec}: its own --self-test fails, so the readers the census is built on are red. ${out.trim().split('\n').slice(-3).join(' ')}`
  }
  // AN EXIT CODE IS NOT A SUITE. The count the module printed is, and it is held against a declared
  // floor: a module whose entry block is gone prints nothing and exits 0, which is the state that read as
  // "escritor probado: si" over a writer running zero cases.
  const ran = /\bOK\s*\((\d+)\s+casos\)/.exec(out)
  const want = floors[spec]
  if (want === undefined) {
    return `${spec} is depended on by this directory and declares no case floor in SIBLING_FLOORS, so the ` +
      `number of its cases that ran is compared with nothing`
  }
  if (!ran) {
    return `${spec}: its --self-test exited 0 and printed no case count, so nothing says a single case ran. ` +
      `A module whose entry block is deleted exits 0 for every argument`
  }
  if (Number(ran[1]) < want) {
    return `${spec}: its --self-test ran ${ran[1]} cases, below the declared floor of ${want}. Deleting a case ` +
      `is removing a guard, so the floor moves in the commit that removes it`
  }
  // AND IT MUST BE SILENT WHEN IMPORTED. This is the class the `import.meta.main` guard closed in ONE
  // file on 2026-09-27, and a lens of the round after it pointed out that the class was still open for
  // every other module on this gate's import chain. It is not a hypothesis: without the guard,
  // `carry-readers.mjs` ran its whole suite and called `process.exit` inside any process whose argv
  // carried `--self-test`, and since this gate imports `take-census.mjs` which imports that module, this
  // gate's own 59 cases reported success having never run. A rule that trusts the next author to
  // remember the guard is prose. This imports the module as a DEPENDENCY, with the flag in argv, and
  // requires it to do nothing.
  const asDependency = spawn(at, ['--self-test'], true)
  if (asDependency.status !== 0 || asDependency.out.trim() !== '') {
    return `${spec}: importing it with --self-test in argv exits ${asDependency.status} and prints ` +
      `${JSON.stringify(asDependency.out.trim().slice(0, 80))}. A module on this gate's import chain that ` +
      `acts on process.argv at module scope hijacks whatever imports it, and that is how a 59-case suite ` +
      `once exited 0 having run none of them. Guard it with import.meta.main`
  }
  return null
}

/**
 * Rule 12: every committed census is pinned to the INSTRUMENT that produced it and to its own bytes.
 *
 * WHY IT EXISTS, AND IT IS A GUARANTEE THIS BUNDLE DID NOT HAVE. Nothing anywhere connected a scanner to
 * its census. `abi-demand.mjs` was edited on 2026-09-20 in the fence repair and no gate asked whether
 * the census committed on 2026-09-08 still reproduced under it; it did, and that was luck. The other
 * half is worse: a census is a file in a repository, and a hand edit to one was invisible to every rule
 * here. The floor beside this one asks whether the file parses and holds an entry, which an edited or a
 * stale census does.
 *
 * WHY THE SUBJECT IS A CLOSURE AND NOT A FILE. The first version hashed the scanner's own bytes and two
 * lenses of the closing round of 2026-09-27 broke it in opposite directions. `_evidence/corpus.mjs`
 * renders every census and is excluded from `scanners()`, so changing one function's indentation moved
 * all three committed censuses while this gate exited 0 and reported three pinned. And
 * `carry-surface.mjs` reaches three readers in `../carry-readers.mjs`, extracted on 2026-09-24 precisely
 * because the census they produced was wrong about thirteen files, so the one census whose instrument
 * has already been found wrong once was the one this rule could not hold. `instrumentOf` walks the
 * scanner's relative imports transitively, which is what makes the sentence below true.
 *
 * WHAT IT CANNOT TELL, and `census-derivations.json`'s header says it too: whether a census is RIGHT. It
 * pins bytes to a source closure. Whether that closure asks the right question is what a panel found out
 * about `abi-demand.mjs` by reading production sources, and no digest here would have reported it. Nor
 * does a moved digest mean the answer changed: a comment moves it. What answers that is `--print`.
 *
 * AND IT CANNOT TELL A RECORDED DIGEST FROM A TYPED ONE. This is the weak point of the whole
 * arrangement, named here rather than left for the next round to find: the ledger is a file in the
 * repository, so recomputing the digest by hand and typing it in clears this rule's red without any
 * scanner ever running, and on a machine without the frozen monorepo that is the ONLY route from red to
 * green. Raising the cost is all that was done about it: a row carries the whole module list, so a hand
 * edit has to be right about every module's hash as well, and a wrong one is caught the moment anybody
 * runs `--print` against the corpus. What makes the edit ANSWERABLE is that it is a diff a reviewer
 * reads, which is the same footing `invariant-bodies.hash.json` stands on and the same footing
 * `check-isthmus-pillar.mjs` states for its own rows. An honest weak mechanism is usable here; a
 * dishonest strong one is how the corpus this design replaces got where it is.
 */
export function censusPinned(name, census, instrument, censusSha, censusBytes, ledger) {
  if (!ledger.ok) return [`${name}: ${ledger.reason}, so ${census} is held by nothing`]
  const found = rowOf((ledger.doc.censuses ?? {})[census])
  if (found.absent) {
    return [
      `${name}: ${census} is committed and census-derivations.json has no row for it, so nothing records ` +
        `which instrument produced it. Adopt it, which writes the row and never the census: node ` +
        `design/sol-build/take-census.mjs ${name} --corpus <dir> --adopt`,
    ]
  }
  if (!found.ok) return [`${name}: ${census} is committed and ${found.reason}`]
  const row = found.row
  const v = []
  if (row.scanner !== name) {
    v.push(
      `${name}: census-derivations.json's row for ${census} names ${row.scanner} as its scanner, and this ` +
        `scanner declares that output. A row whose scanner nothing checks records a claim that cannot be ` +
        `contradicted`
    )
  }
  // THE ROW'S OWN TWO HALVES MUST AGREE. The digest is what the rule below compares and the module list
  // is what a reviewer reads, and nothing held them against each other, so the list was free-form: it
  // could name any modules at all while the digest beside it described others. Recomputing it here is
  // what makes the readable half load-bearing.
  const recomputed = digestOf(row.instrument)
  if (recomputed !== row.instrument_sha256) {
    v.push(
      `${name}: census-derivations.json's row for ${census} lists modules that digest to ` +
        `${recomputed.slice(0, 12)} and records instrument_sha256 ${String(row.instrument_sha256).slice(0, 12)}. ` +
        `The row disagrees with itself, so one of its two halves was written by something other than the ` +
        `tool and the list a reviewer reads describes a different instrument from the one the rule compares`
    )
  }
  if (row.instrument_sha256 !== instrument.digest) {
    // WHICH module moved, because a digest that moved says nothing a reader can act on, and the answer
    // is the difference between a repaired reader and a reflowed comment.
    const was = new Map((row.instrument ?? []).map((m) => [m.rel, m.sha256]))
    const moved = instrument.modules
      .filter((m) => was.get(m.rel) !== m.sha256)
      .map((m) => (was.has(m.rel) ? m.rel : `${m.rel} (new)`))
    const gone = [...was.keys()].filter((r) => !instrument.modules.some((m) => m.rel === r))
    v.push(
      `${name}: its instrument hashes to ${instrument.digest.slice(0, 12)} and census-derivations.json ` +
        `pins ${census} to ${String(row.instrument_sha256).slice(0, 12)}. Moved: ` +
        `${[...moved, ...gone.map((r) => `${r} (gone)`)].join(', ') || 'nothing this rule can name, so the row lists no modules'}. ` +
        `The source that produced the committed census is not the source that is here. If the answer ` +
        `really changed, replace the census, which is one diff: git rm design/sol-build/_evidence/${census} ` +
        `then node design/sol-build/take-census.mjs ${name} --corpus <dir>`
    )
  }
  if (row.census_sha256 !== censusSha) {
    v.push(
      `${name}: ${census} hashes to ${censusSha.slice(0, 12)} and census-derivations.json pins it to ` +
        `${String(row.census_sha256).slice(0, 12)}. A census is produced by a scanner, and the floor beside ` +
        `this rule cannot tell an edited measurement from a measured one`
    )
  }
  if (row.census_bytes !== censusBytes) {
    v.push(`${name}: ${census} is ${censusBytes} bytes and its row records ${row.census_bytes}`)
  }
  return v
}

/**
 * The modules a scanner imports by relative path, which rule 8 reads as well as the scanner.
 *
 * Bounded by `[^'";]` rather than by a newline, for the reason `carry-readers.mjs` carries at
 * length: a multi-line import block is the form this corpus writes and an expression that stops at
 * the first newline cannot see one.
 */
export function localImports(source) {
  // IT IS `allSpecifiers` NOW, for the reason `instrumentOf` learned on 2026-09-28 one level down: this
  // bundle ships one tested reader for this question and every hand-written second one has been weaker.
  // This one missed `export * from '../x.mjs'`, which `instrumentOf` catches, so a sibling could sit
  // INSIDE a census's pinned closure and never be reached by rule 11, which is the rule that requires a
  // sibling to carry a self-test; it also missed a bare side-effect import, so rule 8's writer scan never
  // opened such a module either. Both are the same defect wearing two rule numbers.
  return allSpecifiers(source).filter((s) => s.startsWith('.'))
}

/**
 * Rule 6: what the scanner DOES when nobody names a corpus.
 *
 * `cwd` is the REPOSITORY ROOT and not the scanner's own directory, because that is where a person
 * runs these (every docblock here says `node design/sol-build/_evidence/<name>.mjs`) and because a
 * COMMITTED scanner reads its input by a path relative to it. Running them from anywhere else
 * turns a legitimate pass into an ENOENT and this gate into a liar.
 */
export function behaviour(dir, name, kind, cwd) {
  let status
  // `SOL_EVIDENCE_CORPUS` in the ambient environment redirects the very rule this is, so the child
  // is given an environment with it removed. Measured: with it set, seven scanners reached their
  // subject floors instead of the fence's refusal and were counted as correct no-corpus refusals,
  // because both exit 2.
  const env = { ...process.env }
  delete env.SOL_EVIDENCE_CORPUS
  try {
    execFileSync(process.execPath, [join(dir, name)], { encoding: 'utf8', stdio: 'pipe', cwd, env })
    status = 0
  } catch (e) {
    status = e.status ?? -1
  }
  const want = kind === 'COMMITTED' ? 0 : REFUSED
  if (status === want) return undefined
  if (kind === 'COMMITTED') {
    return `${name}: declares COMMITTED but exits ${status} with no corpus named, so it does not read only committed artefacts`
  }
  if (status === NO_SUBJECT) {
    return (
      `${name}: declares ${kind} and reached its SUBJECT FLOOR with no corpus named, exit ` +
      `${NO_SUBJECT} rather than the fence's ${REFUSED}. It walked past its own declaration, which ` +
      `is what an inert declareCorpus looks like from outside`
    )
  }
  return (
    `${name}: declares ${kind} and exits ${status} with no corpus named, not ${REFUSED}. ` +
    (status === 0
      ? 'It reported a result over a tree it never measured, which is the whole subject of this gate'
      : 'A refusal has to be a refusal, not a crash: an ENOENT says nothing about what was needed')
  )
}

/**
 * Rule 7: what a CORPUS scanner does when the corpus EXISTS and is empty.
 *
 * Rule 4 counts `assertWalked(` textually and never reads its argument, so `assertWalked(1, ...)`
 * satisfies it in one token and the quiet zero is back with this gate and its own self-test green.
 * The closing round of 2026-09-20 planted exactly that on the one scanner the self-test never
 * touches. A source rule cannot fix a source rule: the floor is only real if a run can reach it.
 *
 * So the corpus is built here, with every root the scanner declared present and EMPTY, and the
 * scanner is required to answer `NO_SUBJECT`. A floor on a constant never does.
 */
export function floorIsReal(dir, name, reads, cwd, extraArgs = []) {
  const corpus = mkdtempSync(join(tmpdir(), 'evidence-empty-corpus-'))
  try {
    for (const root of reads) {
      // A declared root is a string the scanner wrote, so it is checked before it is built. One
      // that climbs out truncated a file elsewhere on the drive and returned no violation.
      const escapes = containedIn(corpus, root)
      if (escapes) return `${name}: declares the root ${root}, which ${escapes}`
      makeRoot(corpus, root)
    }
    let status
    const env = { ...process.env }
    delete env.SOL_EVIDENCE_CORPUS
    try {
      execFileSync(process.execPath, [join(dir, name), '--corpus', corpus, ...extraArgs], {
        encoding: 'utf8',
        stdio: 'pipe',
        cwd,
        env,
      })
      status = 0
    } catch (e) {
      status = e.status ?? -1
    }
    if (status === NO_SUBJECT) return undefined
    return (
      `${name}: over a corpus holding every root it declares and nothing else, it exits ${status} ` +
      `rather than ${NO_SUBJECT}. Its subject floor does not read what the scan measured, so the ` +
      `zero it would print is a zero it never measured`
    )
  } finally {
    rmSync(corpus, { recursive: true, force: true })
  }
}

/**
 * Rule 9: what a HISTORICAL scanner does on the one path where the fence LETS IT THROUGH.
 *
 * WHY IT EXISTS, AND IT IS THE FINDING OF 2026-09-20 RATHER THAN A RULE SOMEBODY WANTED. This gate
 * had two behavioural rules and both watched a scanner being STOPPED: rule 6 spawns with no corpus
 * and requires the fence's refusal, rule 7 spawns a CORPUS scanner over an empty corpus and requires
 * the floor. `--corpus <dir> --print` is the one path on which a historical census is admitted, it
 * was opened by the same closing round that built the fence, and nothing spawned it for a day. On
 * that unwatched path `abi-partition.mjs` wrote 24999 bytes over whatever stood in its output, which
 * a sentinel of 22 bytes proved, and `abi-demand.mjs` exited zero printing a census of zeros.
 *
 * THE FIXTURE IS THE SCANNER'S OWN, and that is what keeps this rule generic. A corpus of empty
 * roots stops every scan at its subject floor, so the choke in `corpus.mjs` would never be reached
 * and this rule would assert, twice, the thing rule 7 already asserts one spawn earlier. So each
 * HISTORICAL scanner declares the smallest corpus it can walk, the run reaches `publish`, and what
 * is required is the closed answer {@link DIVERGED}: the re-derivation ran and does not match the
 * committed census, which is the only honest outcome over a two-file fixture.
 *
 * THREE FINGERPRINTS, and they carry a content hash beside the modification time. The sibling gate
 * `check-generators-honour-check.mjs` reached that shape first and its `snapshot` says why: what is
 * being detected is a WRITE, not a change. The `fingerprint` here was path and SIZE until
 * 2026-09-20, which cannot see the write this rule exists for, because a census rewritten over an
 * identical committed census is 24999 bytes before and after. Reproduced both ways on that date:
 * with the census in place the bytes did not move and the modification time did.
 */
/**
 * The fixture corpus a HISTORICAL scanner declares, built and handed to `body`, then removed.
 *
 * Extracted on 2026-09-21 when rule 10 needed the same corpus rule 9 builds. Two copies of this
 * would have been two places for a containment check to be forgotten, and the containment here is
 * not decoration: the closing round of 2026-09-20 declared a root that climbed out of the
 * temporary directory and watched this gate truncate a file elsewhere on the drive.
 */
function withFixtureCorpus(dir, name, declared, body) {
  const corpus = mkdtempSync(join(tmpdir(), 'evidence-print-corpus-'))
  try {
    for (const root of declared.reads ?? []) {
      const escapes = containedIn(corpus, root)
      if (escapes) return [`${name}: declares the root ${root}, which ${escapes}`]
      makeRoot(corpus, root)
    }

    let fixture
    try {
      // A malformed fixture used to throw here and abandon every remaining rule mid-run, so one
      // scanner's bad JSON took the whole gate down and reported nothing about anybody.
      fixture = JSON.parse(readFileSync(join(dir, basename(declared.fixture)), 'utf8'))
    } catch (e) {
      return [`${name}: its fixture ${declared.fixture} could not be read as JSON: ${e.message}`]
    }
    for (const [rel, content] of Object.entries(fixture)) {
      if (rel === '_') continue
      const escapes = containedIn(corpus, rel)
      if (escapes) return [`${name}: its fixture names ${rel}, which ${escapes}`]
      // A fixture may not plant this bundle's own shape inside a corpus. That is not tidiness: the
      // defect rule 9 exists to catch is a scanner reading a committed artefact out of the corpus
      // the chdir moved it into, and it goes unnoticed in real life precisely because the frozen
      // monorepo carries an untracked copy of this bundle. A fixture that planted one would hand a
      // scanner the very file the choke exists to route, and the catch would depend on the
      // declaration of the thing being caught.
      if (resolve(corpus, rel).startsWith(resolve(corpus, 'design', 'sol-build') + sep)) {
        return [`${name}: its fixture names ${rel}, which plants a copy of this bundle inside the corpus`]
      }
      mkdirSync(dirname(join(corpus, rel)), { recursive: true })
      writeFileSync(join(corpus, rel), content)
    }
    return body(corpus)
  } finally {
    rmSync(corpus, { recursive: true, force: true })
  }
}

/** Spawn a scanner around two fingerprints, and report any tree it wrote to. */
function spawnWatched(dir, name, args, corpus, cwd, path) {
  // Two trees, not three. The bundle copy is a subtree of `cwd` at every call site, so walking it
  // separately hashed 298 files twice for a violation that can never fire on its own, and this
  // gate's wall clock is paid on every run of the cadence.
  const before = [fingerprint(corpus), fingerprint(cwd)]
  let status = 0
  let out = ''
  const env = { ...process.env }
  delete env.SOL_EVIDENCE_CORPUS
  try {
    out = execFileSync(process.execPath, [join(dir, name), ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
      cwd,
      env,
      maxBuffer: 256 * 1024 * 1024,
    })
  } catch (e) {
    status = e.status ?? -1
    out = (e.stdout ?? '') + (e.stderr ?? '')
  }
  const after = [fingerprint(corpus), fingerprint(cwd)]

  const wrote = []
  for (const [i, where] of ['the corpus', 'the tree it ran in'].entries()) {
    if (before[i] !== after[i]) {
      wrote.push(
        `${name}: its ${path} run WROTE somewhere under ${where}. That path re-derives a census ` +
          `and reports it; the committed file is the answer and nothing on this path may replace it`
      )
    }
  }
  return { status, out, wrote }
}

export function printIsClean(dir, name, declared, cwd) {
  return withFixtureCorpus(dir, name, declared, (corpus) => {
    const { status, out, wrote } = spawnWatched(dir, name, ['--corpus', corpus, '--print'], corpus, cwd, '--print')
    const v = [...wrote]

    // BOTH outcomes of the choke are legitimate and this rule accepts both, which the first draft
    // did not: it required DIVERGED, so a fixture that happened to reproduce the committed census
    // would have turned the gate red on a scanner that had done nothing wrong, and the message
    // would have called the correct answer a failure. What the rule is really asserting is that the
    // run REACHED the choke and came out through one of its two doors, so the `censo` line is the
    // subject and the exit code is read against it.
    const identical = status === 0 && /censo .*IDENTICO/.test(out)
    const differs = status === DIVERGED && /censo .*DIFIERE/.test(out)
    if (!identical && !differs) {
      // The message says what it SAW rather than what it guesses. A run can print the choke's line
      // and still end on another code, which is exactly what a scanner does when it publishes and
      // then crashes on a committed artefact the chdir moved under it, and a message that reported
      // "prints no censo line" there would send a reviewer looking in the wrong place.
      const saw = /censo .*(IDENTICO|DIFIERE)/.exec(out)
      v.push(
        `${name}: over the corpus it declares as its fixture, its --print run exits ${status} and ` +
          (saw
            ? `printed "${saw[0]}", so it reached the choke and then ended on a code that does not ` +
              `match it. 0 goes with IDENTICO and ${DIVERGED} with DIFIERE; anything after that line ` +
              `is work the run did beyond publishing`
            : `printed no "censo" line at all, so it never reached the choke in corpus.mjs. ` +
              `${REFUSED} is the fence and ${NO_SUBJECT} is an empty subject`)
      )
    }
    return v
  })
}

/**
 * Rule 10: what a HISTORICAL scanner does on the SECOND admission path, the one that takes a census
 * for the first time.
 *
 * WHY IT EXISTS, AND IT IS THE SAME FINDING AS RULE 9'S ONE DAY LATER. The fence gained `--emit` on
 * 2026-09-21 because it had covered a census's whole life except its beginning: every historical
 * run whose committed output was absent was refused, with a message about the working directory,
 * and there was no command that could produce a census that did not exist yet. Opening a second
 * way in is exactly what rule 9's own docblock says went wrong with the first one, where the door
 * `--print` opened went unspawned for a day and four defects lived behind it. So the door is
 * watched in the same commit that cuts it.
 *
 * WHAT IT ASSERTS is the refusal, because for every scanner in this directory the census exists:
 * that is what being committed means. A birth over a census that is already here is the overwrite
 * the whole fence exists to prevent, so the required answer is {@link REFUSED} with nothing written
 * anywhere. The admission half is driven by `take-census.mjs --self-test`, which plants a scanner
 * with no census and watches one being born, because there is no scanner here that has not got one.
 */
export function emitIsRefused(dir, name, declared, cwd) {
  return withFixtureCorpus(dir, name, declared, (corpus) => {
    const { status, out, wrote } = spawnWatched(
      dir,
      name,
      ['--corpus', corpus, '--print', '--emit'],
      corpus,
      cwd,
      '--emit'
    )
    const v = [...wrote]
    if (status !== REFUSED || !/born once/.test(out)) {
      v.push(
        `${name}: asked to take ${declared.output} for the first time over a census that is already ` +
          `here, it exits ${status} rather than ${REFUSED}. A census is born once, and a second ` +
          `birth is the overwrite this fence exists to prevent`
      )
    }
    return v
  })
}

/** The whole judgement for one `_evidence/` directory, run from `cwd` (the repository root). */
export function inspect(dir, { run = true, cwd = join(dir, '..', '..', '..') } = {}) {
  const names = scanners(dir)
  const violations = []
  if (names.length === 0) {
    return { violations: [`${dir}: holds no scanner, so this gate checked nothing`], scanners: 0, ran: 0 }
  }
  const bundleHas = (rel) => existsSync(join(dir, basename(rel)))
  const seenSiblings = new Set()
  let ran = 0
  let printed = 0
  // Rule 10 counts separately from rule 9. They share a condition and not a call, so one counter
  // for both would report a subject rule 10 no longer has.
  let emitted = 0
  // Rule 12 counts too, by the same argument, and its floor is a DECLARED NUMBER rather than a test for
  // zero. The closing round of 2026-09-27 reclassified one scanner out of HISTORICAL and watched the
  // subject fall from three censuses to two with no violation, which is the shape `SCANNER_FLOOR` already
  // exists to refuse one level up.
  let pinned = 0
  let writerTested = false
  const root = resolve(dir, '..', '..', '..')
  const ledger = readLedger(root)
  for (const name of names) {
    const source = readFileSync(join(dir, name), 'utf8')
    const found = lint(name, source, bundleHas)
    violations.push(...found)
    // Rule 8 is REPORTED here and deliberately does not join `found`, because `found` decides
    // whether the scanner is spawned below. See `noWriter`: gating on it would silence the one
    // self-test case that watches this gate's own write tripwire.
    violations.push(
      ...noWriter(name, source, (spec) => {
        const at = resolve(dir, spec)
        return existsSync(at) ? readFileSync(at, 'utf8') : null
      })
    )
    // Rule 11, over every sibling this scanner imports. Counted so the summary says how many
    // modules outside this directory the arrangement now depends on.
    for (const spec of localImports(source)) {
      const at = resolve(dir, spec)
      // Only modules OUTSIDE this directory. `./corpus.mjs` is the fence's own and rules 1 to 8
      // are its test; asking it for a `--self-test` would be this gate reporting itself.
      if (at.startsWith(dir + sep) || !existsSync(at) || seenSiblings.has(at)) continue
      seenSiblings.add(at)
      const failed = siblingSelfTest(spec, at, spawnSibling)
      if (failed) violations.push(failed)
    }

    const declared = declarationOf(source)

    // RULE 12, HERE AND NOT BESIDE THE CENSUS FLOOR. It was written next to that floor, which sits after
    // the `continue` below, so every `inspect(dir, { run: false })` in this file walked past it and all
    // four cases planting its defects reported green. It reads files and spawns nothing, which makes it a
    // source rule in the sense rules 1 to 8 are, and a source rule that runs only when the whole
    // directory is being spawned is one nothing cheap can watch.
    if (declared?.kind === 'HISTORICAL' && declared.output) {
      const censusAt = join(dir, basename(declared.output))
      if (existsSync(censusAt)) {
        pinned++
        const bytes = readFileSync(censusAt)
        violations.push(
          ...censusPinned(
            name,
            basename(declared.output),
            instrumentOf(name, resolve(dir, '..', '..', '..')),
            createHash('sha256').update(bytes).digest('hex'),
            bytes.length,
            ledger
          )
        )
      }
    }

    if (!run || found.length > 0) continue
    const failed = behaviour(dir, name, declared?.kind, cwd)
    ran++
    if (failed) violations.push(failed)
    const roots = declared?.reads ?? []
    if ((declared?.kind === 'CORPUS' || declared?.kind === 'HISTORICAL') && roots.length > 0) {
      // A HISTORICAL scanner is refused outright without `--print`, so without the flag this rule
      // would read the fence's refusal as the floor's failure and report the wrong thing.
      const extra = declared.kind === 'HISTORICAL' ? ['--print'] : []
      const inert = floorIsReal(dir, name, roots, cwd, extra)
      if (inert) violations.push(inert)
    }
    if (declared?.kind === 'HISTORICAL' && declared.fixture) {
      violations.push(...printIsClean(dir, name, declared, cwd))
      printed++
      violations.push(...emitIsRefused(dir, name, declared, cwd))
      emitted++
    }
    if (declared?.kind === 'HISTORICAL' && declared.output) {
      // The census itself, held against the collapse it exists to survive. Emptied to two bytes,
      // `abi-supply.json` left every gate in this bundle green, which the closing round of
      // 2026-09-20 measured. This is a floor and not a ledger: it cannot tell a right census from a
      // wrong one, only a census from nothing, and what pins the bytes is that they are committed.
      const at = join(dir, basename(declared.output))
      let entries = -1
      try {
        const parsed = JSON.parse(readFileSync(at, 'utf8'))
        entries = Array.isArray(parsed) ? parsed.length : Object.keys(parsed).length
      } catch {
        entries = -1
      }
      if (entries <= 0) {
        violations.push(
          `${name}: its committed answer ${declared.output} holds ${entries < 0 ? 'nothing this gate can parse' : 'no entry'}. ` +
            `That file IS the measurement, and a scan downstream reads an empty one as a finished migration`
        )
      }
    }
  }

  // RULE 12 READ THE LEDGER ONLY FROM THE SCANNERS INWARDS, so a row nothing points at was held by
  // nothing: a census that stopped being declared, a row for a file that never existed, or a row whose
  // scanner was renamed all sat there green, and the `corpus` field of such a row could name any tree at
  // all with no rule to say so. Walking it the other way costs one loop and closes the direction.
  if (ledger.ok) {
    const declared = new Set()
    for (const name of names) {
      const d = declarationOf(readFileSync(join(dir, name), 'utf8'))
      if (d?.kind === 'HISTORICAL' && d.output) declared.add(basename(d.output))
    }
    for (const census of Object.keys(ledger.doc.censuses ?? {})) {
      if (declared.has(census)) continue
      violations.push(
        `census-derivations.json holds a row for ${census}, which no scanner in this directory declares as ` +
          `its output. A row nothing points at is pinned by nothing and checked by nothing: either the ` +
          `census left and its row goes with it in that commit, or a scanner stopped declaring it`
      )
    }
  }

  // The fence module is not a scanner and is excluded from `scanners()`, but it is the file that
  // holds the choke: if IT imported a writer the whole arrangement is decoration.
  // RULE 13: the tool that WRITES this directory carries a self-test, and it passes.
  //
  // It exists because of the adversarial lens of 2026-09-27, which went looking for what enforced the
  // rule authorising the only writes in the arrangement and found nothing: `take-census.mjs` is not a
  // scanner, so `scanners()` skips it; no scanner imports it, so rule 11 never reaches it; and
  // `check-generators-honour-check.mjs` discovers generators by the `build-` prefix. Its self-test was
  // the whole enforcement and no register ran it, which is rule 11's argument with a different subject:
  // a module this directory depends on is part of the arrangement and carries its own planted defects.
  const writer = resolve(dir, '..', 'take-census.mjs')
  if (!existsSync(writer)) {
    violations.push(
      'design/sol-build/take-census.mjs is not here, and it is the only module that may write a census ' +
        'or a ledger row. Without it this directory has no way in, which is the hole --emit was cut to close'
    )
  } else {
    const failed = siblingSelfTest('../take-census.mjs', writer, spawnSibling)
    if (failed) violations.push(failed)
    else writerTested = true
  }

  const fence = join(dir, 'corpus.mjs')
  if (existsSync(fence)) violations.push(...noWriter('corpus.mjs', readFileSync(fence, 'utf8')))

  return { violations, scanners: names.length, ran, printed, emitted, pinned, writerTested, siblings: seenSiblings.size }
}

/**
 * Every file under a tree, at any depth, keyed by modification time AND content hash.
 *
 * The first version listed the top-level `.json` of `_evidence/` only, which the closing round of
 * 2026-09-20 walked straight past: a planted scanner declaring `COMMITTED` rewrote
 * `_evidence/wave-0-baseline/closing-round.json` and `DEMAND-COVERAGE.md` and the gate exited 0.
 * A tripwire that covers one directory level is a tripwire around one directory level.
 *
 * AND THE SECOND VERSION KEYED ON SIZE, which cannot see the write it exists for. The write this
 * whole repair is about is `abi-partition.mjs` putting its own 24999-byte census over an identical
 * committed 24999-byte file, and reproduced on 2026-09-20 the bytes did not move while the
 * modification time did. A size is not a content hash and a content hash is not a write: a census
 * script is idempotent, so re-deriving it over the real tree rewrites the same bytes and no hash
 * moves either. Both halves are here for that reason, which is the shape `snapshot` in
 * `check-generators-honour-check.mjs` reached first and argues in its own docblock.
 */
function fingerprint(dir) {
  const out = []
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name)
      if (entry.isDirectory()) walk(full)
      else {
        const h = createHash('sha256').update(readFileSync(full)).digest('hex')
        out.push(`${full.slice(dir.length)}:${statSync(full).mtimeMs}:${h}`)
      }
    }
  }
  if (existsSync(dir)) walk(dir)
  return out.sort().join('|')
}

function selfTest() {
  const failures = []
  const root = mkdtempSync(join(tmpdir(), 'check-evidence-corpus-'))
  // The count is DERIVED. It read `12 casos` while eleven `say` calls ran, in two hard-coded
  // literals, and `CLAUDE.md` and the wave-1 record repeated the wrong number with a third value
  // between them. A number typed beside a list is a number that disagrees with the list, and the
  // repair is the deletion of the literal rather than the installation of a better one: there is
  // nothing left here for a run to contradict.
  let cases = 0
  const say = (label, ok) => {
    cases++
    if (!ok) failures.push(label)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}`)
  }

  // The fixture carries the scanners AND the sibling modules they import, and the set is DERIVED
  // from those imports rather than listed here. A copy holding only `_evidence/` was faithful for
  // as long as no scanner imported anything outside it, and the day `carry-surface.mjs` moved its
  // readers to `../carry-readers.mjs` every spawn in this self-test died on ERR_MODULE_NOT_FOUND
  // and the null mutant went red for a reason that was the copy's rather than the gate's. A list
  // here would go stale the same way one commit later, which is what `check-anchors.mjs` and
  // `check-peer-ranges.mjs` both say in their own subjects: derive the expected set from the source
  // of truth, then fail on divergence.
  const make = (name, mutate) => {
    const dir = join(root, name, 'design', 'sol-build', '_evidence')
    cpSync(EVIDENCE, dir, { recursive: true })
    for (const scanner of readdirSync(EVIDENCE).filter((f) => f.endsWith('.mjs'))) {
      for (const spec of localImports(readFileSync(join(EVIDENCE, scanner), 'utf8'))) {
        const from = resolve(EVIDENCE, spec)
        if (from.startsWith(EVIDENCE + sep)) continue
        const to = resolve(dir, spec)
        if (existsSync(from) && !existsSync(to)) {
          mkdirSync(dirname(to), { recursive: true })
          cpSync(from, to)
        }
      }
    }
    // The provenance ledger and the WRITER live one level up and are part of the arrangement since
    // 2026-09-27, so the copy carries them or rules 12 and 13 report every census unpinned and the writer
    // untested in every case below, starting with the null mutant.
    for (const rel of ['census-derivations.json', 'take-census.mjs']) {
      const from = resolve(EVIDENCE, '..', rel)
      if (existsSync(from)) cpSync(from, resolve(dir, '..', rel))
    }
    mutate(dir)
    return dir
  }

  // The null mutant first: the real directory, copied and untouched, has to be green, or every
  // red below is the copy and not the rule.
  const clean = make('null', () => {})
  say('mutante nulo: el directorio real, copiado y sin tocar, pasa', inspect(clean).violations.length === 0)

  // 1. A scanner nobody declared. This is the shape every one of the twelve had yesterday.
  const c1 = make('undeclared', (d) => {
    writeFileSync(join(d, 'new-scan.mjs'), "import { readdirSync } from 'node:fs'\nconsole.log(readdirSync('packages').length)\n")
  })
  say('1  un scanner sin declaracion falla', inspect(c1, { run: false }).violations.some((v) => v.includes('new-scan.mjs')))

  // 2. A kind outside the closed set, which is how a fourth kind gets invented quietly.
  const c2 = make('kind', (d) => {
    const p = join(d, 'test-audit.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace('kind: CORPUS', 'kind: MAYBE'))
  })
  say('2  un kind fuera del conjunto cerrado falla', inspect(c2, { run: false }).violations.some((v) => v.includes('MAYBE')))

  // 3. A corpus reader that names no root: the refusal could not say what was missing.
  const c3 = make('noroots', (d) => {
    const p = join(d, 'test-audit.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace(/reads: \[[^\]]*\]/, 'reads: []'))
  })
  say('3  CORPUS sin raices declaradas falla', inspect(c3, { run: false }).violations.some((v) => v.includes('names no root')))

  // 4. A corpus reader with no subject floor: the corpus exists, holds nothing, prints zeroes.
  const c4 = make('nofloor', (d) => {
    const p = join(d, 'test-audit.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace(/^assertWalked\(.*$/m, '// floor removed'))
  })
  say('4  CORPUS sin suelo de sujeto falla', inspect(c4, { run: false }).violations.some((v) => v.includes('subject floor')))

  // 5. A historical scanner pointing at a file that is not here, so its answer is nowhere.
  const c5 = make('nooutput', (d) => {
    const p = join(d, 'abi-demand.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace("output: '_evidence/abi-demand.json'", "output: '_evidence/gone.json'"))
  })
  say('5  HISTORICAL cuyo output no existe falla', inspect(c5, { run: false }).violations.some((v) => v.includes('gone.json')))

  // 6. THE ONE A SOURCE SCAN PASSES, and it took three attempts to write honestly.
  //
  // The declaration stays readable and the CALL never happens, so every source rule above is
  // satisfied and the scanner walks whatever tree it is standing in. The first attempt renamed the
  // function, which the source rules reported as "no declaration": red for a reason that had
  // nothing to do with rule 6. The second disarmed `test-audit.mjs` and stayed green, and the
  // reason is worth keeping: its subject floor fired and it refused anyway, with exit 2, which is
  // the system working. So the case has to be a scanner whose roots DO exist in the tree it is
  // standing in, which is what this repository looks like the moment wave 1 creates `packages/`,
  // and it is the only shape in which an inert declaration reaches a printed zero.
  const c6 = make('declared-but-inert', (d) => {
    const p = join(d, 'test-audit.mjs')
    const src = readFileSync(p, 'utf8').replace(/^declareCorpus\(/m, "if (process.env.NEVER_SET === '1') declareCorpus(")
    writeFileSync(p, src)
  })
  const c6Root = join(c6, '..', '..', '..')
  // The corpus SATISFIES the scanner's own subject, so its floor passes and cannot stand in for the
  // fence. The first version of this case used the one scanner whose floor was on the walk rather
  // than on the subject, which meant the case went green the moment that floor was corrected: the
  // gate's only behavioural rule was alive because of a defect elsewhere. Found by the closing
  // round of 2026-09-20, which corrected the floor and watched this case fall over.
  mkdirSync(join(c6Root, 'packages', 'core', 'tests'), { recursive: true })
  writeFileSync(
    join(c6Root, 'packages', 'core', 'tests', 'planted.spec.ts'),
    "test('planted', ({ assert }) => { assert.equal(1, 1) })\n"
  )
  const r6 = inspect(c6, { cwd: c6Root })
  say(
    '6  declaracion intacta, llamada desarmada, corpus que satisface el sujeto: el scan la aprueba y la corrida no',
    r6.violations.some((v) => v.includes('test-audit.mjs') && v.includes('exits 0'))
  )

  // 6b. The same plant with the corpus ABSENT must NOT be what catches it, or the case above is
  // measuring the floor again. This is the null half of case 6.
  const c6b = make('declared-but-inert-no-corpus', (d) => {
    const p = join(d, 'test-audit.mjs')
    const src = readFileSync(p, 'utf8').replace(/^declareCorpus\(/m, "if (process.env.NEVER_SET === '1') declareCorpus(")
    writeFileSync(p, src)
  })
  const r6b = inspect(c6b, { cwd: join(c6b, '..', '..', '..') })
  say(
    '6b la misma planta SIN corpus tambien se caza, porque el suelo y la valla salen distinto',
    r6b.violations.some((v) => v.includes('test-audit.mjs') && v.includes('SUBJECT FLOOR'))
  )

  // 9. The tripwire, which had no case at all and which the closing round of 2026-09-20 was the
  // first thing ever to watch fire. A scanner that WRITES during the no-corpus run is a violation
  // whatever it declares, and `COMMITTED` was the kind that promised nothing about writing.
  const c9 = make('writes-on-a-no-corpus-run', (d) => {
    writeFileSync(
      join(d, 'zz-writer.mjs'),
      "import { writeFileSync } from 'node:fs'\n" +
        "import { declareCorpus, COMMITTED } from './corpus.mjs'\n\n" +
        "declareCorpus({ script: 'zz-writer.mjs', kind: COMMITTED })\n" +
        "writeFileSync('design/sol-build/_evidence/abi-demand.json', '[]')\n"
    )
  })
  const c9Root = join(c9, '..', '..', '..')
  const c9Bundle = join(c9, '..')
  const beforeC9 = fingerprint(c9Bundle)
  inspect(c9, { cwd: c9Root })
  say('9  un scanner que ESCRIBE en una corrida sin corpus cambia el bundle, y la huella lo ve', fingerprint(c9Bundle) !== beforeC9)

  // 7. A declaration naming another file, which is how a copied scanner inherits a wrong subject.
  const c7 = make('wrongname', (d) => {
    const p = join(d, 'test-audit.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace("script: 'test-audit.mjs'", "script: 'test-coverage-gap.mjs'"))
  })
  say('7  una declaracion que nombra otro fichero falla', inspect(c7, { run: false }).violations.some((v) => v.includes('not its own filename')))

  // 8. An empty directory has to be a violation and not a clean pass over nothing.
  const c8 = join(root, 'empty', 'design', 'sol-build', '_evidence')
  cpSync(EVIDENCE, c8, { recursive: true })
  for (const f of readdirSync(c8)) if (f.endsWith('.mjs')) rmSync(join(c8, f))
  say('8  un directorio sin scanners falla en vez de pasar sobre nada', inspect(c8).violations.length > 0)

  // 10. RULE 8, source. A scanner that imports a writer at all, with no call anywhere.
  const c10 = make('imports-a-writer', (d) => {
    const p = join(d, 'test-audit.mjs')
    const src = readFileSync(p, 'utf8').replace("from 'node:fs'", "from 'node:fs'\nimport { writeFileSync } from 'node:fs'")
    writeFileSync(p, src)
  })
  say(
    '10 un scanner que IMPORTA un escritor de node:fs falla, sin llamada ninguna',
    inspect(c10, { run: false }).violations.some((v) => v.includes('test-audit.mjs') && v.includes('writeFileSync'))
  )

  // 11. THE NULL HALF OF 10, and it is the case that keeps case 9 alive. `inspect` skips spawning a
  // scanner that carries a source violation, so if rule 8 joined rules 1 to 5 the planted writer of
  // case 9 would never run and the gate's only watch of its own tripwire would go green by never
  // firing. Asserted where it is decided, on the two functions, rather than through a second full
  // inspection that would spawn twelve children to prove one boolean.
  const plantedWriter = readFileSync(join(c10, 'test-audit.mjs'), 'utf8')
  say(
    '11 la regla 8 vive FUERA de lint, asi que no decide si el scanner se lanza y el caso 9 sigue vivo',
    lint('test-audit.mjs', plantedWriter, () => true).length === 0 &&
      noWriter('test-audit.mjs', plantedWriter).length === 1
  )

  // 12. The fence module itself. It is not a scanner, and it is the file that holds the choke.
  const c12 = make('fence-writes', (d) => {
    const p = join(d, 'corpus.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace("from 'node:fs'", "from 'node:fs'\nimport { writeFileSync } from 'node:fs'"))
  })
  say('12 un escritor importado en corpus.mjs, que no es un scanner, tambien falla', inspect(c12, { run: false }).violations.some((v) => v.includes('corpus.mjs')))

  // 13. What decides the kind is the INPUT. This is `abi-partition.mjs`'s shape before 2026-09-20.
  const c13 = make('historical-reads-nothing', (d) => {
    const p = join(d, 'abi-demand.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace(/reads: \[[^\]]*\],/, ''))
  })
  say('13 un HISTORICAL que no nombra raiz de corpus falla: no mide nada, es una derivacion', inspect(c13, { run: false }).violations.some((v) => v.includes('names no corpus root')))

  // 14. The floor rule 4 asked of CORPUS only, which is why the --print path had none under it.
  const c14 = make('historical-nofloor', (d) => {
    const p = join(d, 'abi-demand.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace(/^assertWalked\(.*$/m, '// floor removed'))
  })
  say('14 un HISTORICAL sin suelo de sujeto falla, igual que un CORPUS', inspect(c14, { run: false }).violations.some((v) => v.includes('abi-demand.mjs') && v.includes('subject floor')))

  // 15. Without a fixture the --print run stops at the floor and rule 9 never reaches the choke.
  const c15 = make('historical-nofixture', (d) => {
    const p = join(d, 'abi-supply.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace(/fixture: '[^']*',/, ''))
  })
  say('15 un HISTORICAL sin fixture falla, porque la regla 9 se quedaria en el suelo', inspect(c15, { run: false }).violations.some((v) => v.includes('abi-supply.mjs') && v.includes('names no fixture')))

  // 16. RULE 7 OVER A HISTORICAL SCANNER, which is the mutant rule 7 was written for and which
  // nothing had ever planted. Rule 4 counts `assertWalked(` as a token, so a constant satisfies it
  // in one edit; only a run over an empty corpus can tell the difference.
  const c16 = make('historical-constant-floor', (d) => {
    const p = join(d, 'abi-demand.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace(/^assertWalked\(rows\.length,/m, 'assertWalked(1,'))
  })
  const d16 = declarationOf(readFileSync(join(c16, 'abi-demand.mjs'), 'utf8'))
  say(
    '16 un suelo con una CONSTANTE en un HISTORICAL lo caza la regla 7, que es el mutante que nadie habia plantado',
    // The exit code is pinned, not merely the presence of a violation. With the constant in place
    // the walk finds nothing, the floor waves it through and the run reaches the choke, so it ends
    // DIVERGED instead of NO_SUBJECT. A case that only asserts "something went red" passes when the
    // plant breaks the fixture instead of the rule.
    (floorIsReal(c16, 'abi-demand.mjs', d16.reads, join(c16, '..', '..', '..'), ['--print']) ?? '').includes(
      `it exits ${DIVERGED} rather than ${NO_SUBJECT}`
    )
  )

  // 17. RULE 9, THE WRITE. This is D1 planted back: a census script that writes on the one path the
  // fence lets it through. The corpus fingerprint is what sees it.
  const c17 = make('print-writes', (d) => {
    const p = join(d, 'abi-demand.mjs')
    const src = readFileSync(p, 'utf8')
      .replace("from 'node:fs'", "from 'node:fs'\nimport { writeFileSync as planted } from 'node:fs'")
      .replace('corpus.publish(rows)', "planted('planted-census.json', JSON.stringify(rows))\ncorpus.publish(rows)")
    writeFileSync(p, src)
  })
  const d17 = declarationOf(readFileSync(join(c17, 'abi-demand.mjs'), 'utf8'))
  say(
    '17 una ESCRITURA en la corrida --print la caza la regla 9, que es el defecto de 2026-09-20 replantado',
    printIsClean(c17, 'abi-demand.mjs', d17, join(c17, '..', '..', '..')).some((v) => v.includes('WROTE'))
  )

  // 18. RULE 9, THE CHDIR'D READ. This is D5 planted back: a committed artefact reached by a bare
  // relative path, which resolves against the corpus once the fence has moved the process into it.
  const c18 = make('print-reads-the-corpus-copy', (d) => {
    const p = join(d, 'abi-supply.mjs')
    const src = readFileSync(p, 'utf8').replace(
      "corpus.artefact('design/sol-build/_evidence/abi-demand.json')",
      "'design/sol-build/_evidence/abi-demand.json'"
    )
    writeFileSync(p, src)
  })
  const d18 = declarationOf(readFileSync(join(c18, 'abi-supply.mjs'), 'utf8'))
  say(
    '18 un artefacto commiteado leido por ruta relativa pelada tras el chdir lo caza la regla 9',
    // Pinned to exit 1 AND to the fact that the choke was reached first, which is what tells this
    // apart from a scanner that never published at all. 1 is the raw ENOENT the bare path produces
    // once the fence has moved the process into a corpus carrying no copy of this bundle. Against
    // the one corpus anybody would really point it at, the frozen monorepo, that read SUCCEEDS on a
    // stray untracked copy, which is why this case builds a corpus that has none.
    printIsClean(c18, 'abi-supply.mjs', d18, join(c18, '..', '..', '..')).some(
      (v) => v.includes('exits 1 and') && v.includes('reached the choke and then ended on a code')
    )
  )

  // 18b. The null half of 17 and 18: the real scanners, unpatched, pass rule 9. Without it every red
  // above could be the fixture rather than the plant.
  const c18b = make('print-clean', () => {})
  const dDemand = declarationOf(readFileSync(join(c18b, 'abi-demand.mjs'), 'utf8'))
  const dSupply = declarationOf(readFileSync(join(c18b, 'abi-supply.mjs'), 'utf8'))
  const root18b = join(c18b, '..', '..', '..')
  say(
    '18b mutante nulo: los dos censos reales, sin tocar, pasan la regla 9 sobre su propio fixture',
    printIsClean(c18b, 'abi-demand.mjs', dDemand, root18b).length === 0 &&
      printIsClean(c18b, 'abi-supply.mjs', dSupply, root18b).length === 0
  )

  // 18c. RULE 10, THE SECOND ADMISSION PATH. `--emit` was cut into the fence on 2026-09-21 so a
  // census could be taken for the first time, and the lesson of the day before is that a door
  // nobody spawns is R4 with the fence itself as the control. Over every scanner here the census
  // exists, so the required answer is the refusal, and the mutant is the fence forgetting to give
  // it: with `emit && born` disarmed, a birth over a committed census runs the whole scan and
  // prints a second copy of a measurement somebody already took.
  const c18c = make('emit-over-a-census-that-exists', (d) => {
    const p = join(d, 'corpus.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace('if (emit && born) {', 'if (false) {'))
  })
  const d18c = declarationOf(readFileSync(join(c18c, 'abi-demand.mjs'), 'utf8'))
  say(
    '18c la regla 10 caza una valla que deja nacer un censo que ya existe, que seria sobrescribirlo',
    emitIsRefused(c18c, 'abi-demand.mjs', d18c, join(c18c, '..', '..', '..')).some((v) => v.includes('born once'))
  )

  // 18d. The null half. Without it the red above could be the copy rather than the plant, and it
  // is also the only assertion that the real fence refuses a birth it should refuse.
  const c18d = make('emit-clean', () => {})
  const root18d = join(c18d, '..', '..', '..')
  say(
    '18d mutante nulo: la valla real niega el parto sobre los dos censos commiteados y no escribe nada',
    emitIsRefused(c18d, 'abi-demand.mjs', declarationOf(readFileSync(join(c18d, 'abi-demand.mjs'), 'utf8')), root18d).length === 0 &&
      emitIsRefused(c18d, 'abi-supply.mjs', declarationOf(readFileSync(join(c18d, 'abi-supply.mjs'), 'utf8')), root18d).length === 0
  )

  // 19. RULE 8 OVER THE FORMS THE FIRST VERSION MISSED. It required `node:fs` and single quotes, so
  // `from 'fs'`, `from "node:fs"` and a namespace binding all walked past a rule whose whole job is
  // to see a writer. Planted and reported green by the closing round of 2026-09-20.
  const forms = [
    ["import { writeFileSync } from 'fs'", 'la especificacion sin node:'],
    ['import { writeFileSync } from "node:fs"', 'las comillas dobles'],
    ["import * as nodefs from 'node:fs'", 'el binding de namespace'],
    ["import fsdefault from 'node:fs'", 'el binding por defecto'],
    ["import { writeFileSync as put } from 'node:fs'", 'el renombrado'],
  ]
  say(
    '19 la regla 8 ve las cinco formas de importar un escritor, no solo la que el primer intento miraba',
    forms.every(([src]) => writersIn(src).length === 1)
  )
  say(
    '19b mutante nulo: importar solo lectores de node:fs no es una violacion',
    writersIn("import { readFileSync, existsSync } from 'node:fs'").length === 0
  )

  // 19x. RULE 11, DRIVEN THROUGH `inspect` AND NOT THROUGH ITS OWN FUNCTION. The closing round of
  // 2026-09-21 spent finding 6 on exactly this distinction: a self-test that calls the rule proves
  // the rule works and says nothing about the rule being reached, and deleting the call from
  // `inspect` left every gate green. So the fixture carries a sibling whose `--self-test` fails and
  // the assertion is on what `inspect` reports.
  const c11 = make('sibling-red', (d) => {
    writeFileSync(resolve(d, '..', 'carry-readers.mjs'), 'if (process.argv.includes("--self-test")) process.exit(1)\n')
  })
  const sawSibling = inspect(c11, { run: false }).violations.some((x) => x.includes('its own --self-test fails'))
  say('11 un hermano cuyo --self-test falla lo reporta inspect, no solo la funcion de la regla', sawSibling)
  const c11b = make('sibling-untested', (d) => {
    writeFileSync(resolve(d, '..', 'carry-readers.mjs'), 'export const x = 1\n')
  })
  say(
    '11b un hermano sin --self-test es una violacion, porque nada en el bundle lo correria',
    inspect(c11b, { run: false }).violations.some((x) => x.includes('declares no --self-test'))
  )
  say(
    '11c mutante nulo: el hermano real, copiado tal cual, no produce violacion de la regla 11',
    !inspect(make('sibling-ok', () => {}), { run: false }).violations.some((x) => x.includes('--self-test'))
  )

  // 12. RULES 12 AND 13, DRIVEN THROUGH `inspect` for the reason case 11 states: a self-test that calls
  // a rule proves the rule works and says nothing about the rule being reached, and the first version of
  // rule 12 was wired after a `continue` so all four of its cases reported green.
  //
  // Every plant below is a state this bundle has been in or could not have detected. The first is the one
  // the closing round of 2026-09-27 cared most about: the instrument is a CLOSURE, so moving a module the
  // scanner imports has to be red. Under a hash of the scanner's own file it was green, and the census
  // whose readers had already been found wrong once was the one the rule could not hold.
  const moveModule = (rel) => (d) => {
    const at = resolve(d, rel)
    writeFileSync(at, readFileSync(at, 'utf8') + '\n// el instrumento se movio\n')
  }
  const c12a = make('instrument-scanner-moved', moveModule('abi-demand.mjs'))
  say(
    '12 un escaner movido lo reporta inspect, y nombra el modulo que se movio',
    inspect(c12a, { run: false }).violations.some(
      (v) => v.includes('is not the source that is here') && v.includes('abi-demand.mjs')
    )
  )
  const c12b = make('instrument-renderer-moved', moveModule('corpus.mjs'))
  say(
    '12b mover el RENDERIZADOR es rojo, que es el caso que salia verde con un hash de un solo fichero',
    inspect(c12b, { run: false }).violations.some((v) => v.includes('corpus.mjs'))
  )
  const c12c = make('instrument-sibling-moved', moveModule('../carry-readers.mjs'))
  say(
    '12c mover el HERMANO es rojo, y es el censo cuyos lectores ya salieron mal una vez',
    inspect(c12c, { run: false }).violations.some((v) => v.includes('carry-readers.mjs'))
  )
  const c12d = make('census-edited', (d) => {
    const at = resolve(d, 'abi-demand.json')
    const rows = JSON.parse(readFileSync(at, 'utf8'))
    rows.push({ pkg: 'inventado', file: 'a.ts', subpath: '.', symbol: 'AMano', typeOnly: false, isTest: false })
    writeFileSync(at, JSON.stringify(rows, null, 1))
  })
  say(
    '12d un censo editado A MANO lo caza la regla 12, que es lo que el suelo de al lado no puede ver',
    inspect(c12d, { run: false }).violations.some((v) => v.includes('produced by a scanner'))
  )
  const editLedger = (fn) => (d) => {
    const at = resolve(d, '..', 'census-derivations.json')
    const doc = JSON.parse(readFileSync(at, 'utf8'))
    fn(doc)
    writeFileSync(at, JSON.stringify(doc, null, 2))
  }
  const c12e = make('ledger-no-row', editLedger((doc) => delete doc.censuses['abi-demand.json']))
  say(
    '12e un censo sin fila es una violacion, y nombra la adopcion como el acto que la escribe',
    inspect(c12e, { run: false }).violations.some((v) => v.includes('has no row for it') && v.includes('--adopt'))
  )
  // 12f and 12g. THE ROW'S SHAPE. An absent digest compared with `!==` reads as a moved instrument, which
  // is how the withdrawn `--rederive` admitted the destructive write it existed to refuse, and a null row
  // threw a TypeError out of this gate instead of reporting anything about anybody.
  const c12f = make('ledger-row-no-digest', editLedger((doc) => delete doc.censuses['abi-demand.json'].instrument_sha256))
  say(
    '12f una fila sin digest se reporta como malformada, no como instrumento movido',
    inspect(c12f, { run: false }).violations.some((v) => v.includes('64 hex characters'))
  )
  const c12g = make('ledger-row-null', editLedger((doc) => { doc.censuses['abi-demand.json'] = null }))
  let threw = false
  let sawNull = false
  try {
    sawNull = inspect(c12g, { run: false }).violations.some((v) => v.includes('is null'))
  } catch {
    threw = true
  }
  say('12g una fila null se reporta, en vez de tumbar el gate con un TypeError', sawNull && !threw)
  const c12h = make('ledger-broken', (d) => {
    writeFileSync(resolve(d, '..', 'census-derivations.json'), '{ "censuses": { <<<<<<< HEAD')
  })
  say(
    '12h un ledger que no parsea se reporta una vez por censo y no se trata como vacio',
    inspect(c12h, { run: false }).violations.some((v) => v.includes('does not parse'))
  )
  const c12i = make('ledger-wrong-scanner', editLedger((doc) => { doc.censuses['abi-demand.json'].scanner = 'abi-supply.mjs' }))
  say(
    '12i una fila que nombra otro escaner se reporta, asi que ese campo lo lee alguien',
    inspect(c12i, { run: false }).violations.some((v) => v.includes('names abi-supply.mjs as its scanner'))
  )
  const c12j = make('ledger-wrong-bytes', editLedger((doc) => { doc.censuses['abi-demand.json'].census_bytes = 7 }))
  say(
    '12j un census_bytes que no cuadra se reporta, asi que ese campo tambien lo lee alguien',
    inspect(c12j, { run: false }).violations.some((v) => /abi-demand\.json is \d+ bytes and its row records 7/.test(v))
  )
  // 12k. RULE 12'S SUBJECT CAN FALL WITHOUT REACHING ZERO, which is why its floor is a declared number.
  const c12k = make('historical-reclassified', (d) => {
    const at = resolve(d, 'abi-demand.mjs')
    writeFileSync(at, readFileSync(at, 'utf8').replace('kind: HISTORICAL', "kind: 'committed'"))
  })
  say(
    '12k reclasificar un escaner baja el sujeto de la regla 12 sin llegar a cero, y el suelo es un numero declarado',
    inspect(c12k, { run: false }).pinned === PINNED_FLOOR - 1 && PINNED_FLOOR === 3
  )
  // 13. THE WRITER. Its self-test was the whole enforcement of the rule authorising every write here and
  // no register ran it, which the adversarial lens of 2026-09-27 measured by replacing that rule with
  // `false` and watching every gate stay green.
  const c13a = make('writer-red', (d) => {
    writeFileSync(resolve(d, '..', 'take-census.mjs'), 'if (process.argv.includes("--self-test")) process.exit(1)\n')
  })
  say(
    '13 un escritor cuyo --self-test falla lo reporta inspect',
    inspect(c13a, { run: false }).violations.some((v) => v.includes('its own --self-test fails'))
  )
  const c13b = make('writer-untested', (d) => {
    writeFileSync(resolve(d, '..', 'take-census.mjs'), 'export const x = 1\n')
  })
  say(
    '13b un escritor sin --self-test es una violacion',
    inspect(c13b, { run: false }).violations.some((v) => v.includes('declares no --self-test'))
  )
  const c13c = make('writer-absent', (d) => { rmSync(resolve(d, '..', 'take-census.mjs')) })
  const r13c = inspect(c13c, { run: false })
  say(
    '13c sin escritor, el directorio no tiene puerta de entrada y se dice',
    r13c.violations.some((v) => v.includes('no way in')) && r13c.writerTested === false
  )
  say(
    '12z mutante nulo: el directorio real, con su ledger y su escritor, no produce violacion de 12 ni de 13',
    (() => {
      const r = inspect(make('provenance-ok', () => {}), { run: false })
      return r.pinned === 3 && r.writerTested === true &&
        !r.violations.some((v) => v.includes('census-derivations') || v.includes('take-census'))
    })()
  )

  // 19c. RULE 8 THROUGH A SIBLING. The day a scanner moved its readers into a module beside the
  // bundle, this rule's subject stopped being one file, and a source scan that read only the
  // scanner would have called it clean while the write sat one import away.
  const scannerWithSibling = "import { declareCorpus } from './corpus.mjs'\nimport { allSpecifiers } from '../carry-readers.mjs'\n"
  say(
    '19c la regla 8 ve un escritor importado a traves de un hermano del escaner',
    noWriter('x.mjs', scannerWithSibling, (spec) =>
      spec === '../carry-readers.mjs' ? "import { writeFileSync } from 'node:fs'" : null
    ).length === 1
  )
  say(
    '19d mutante nulo: el mismo hermano sin escritor no es una violacion',
    noWriter('x.mjs', scannerWithSibling, (spec) =>
      spec === '../carry-readers.mjs' ? "import { readFileSync } from 'node:fs'" : null
    ).length === 0
  )
  say(
    '19e los imports locales se leen aunque el bloque ocupe varias lineas',
    localImports("import {\n  a,\n  b,\n} from '../carry-readers.mjs'\n").includes('../carry-readers.mjs')
  )
  say(
    '19f un import de paquete no es un hermano y no se abre',
    localImports("import { x } from 'node:fs'\nimport { y } from '@scope/pkg'").length === 0
  )

  // 20. THE GATE'S OWN WRITE PRIMITIVE. Rules 7 and 9 build fixtures out of strings a scanner
  // declared, and both joined them straight onto a temporary directory. A root or a fixture key
  // that climbs out made the gate truncate a file elsewhere on the drive and report nothing, which
  // is worse than anything it was watching for, and it was found in the round that closed the
  // commit that added it.
  say(
    '20 una raiz declarada que se sale del corpus la caza la regla 7 en vez de construirla',
    (floorIsReal(EVIDENCE, 'abi-demand.mjs', ['../../escapes'], HERE) ?? '').includes('outside the directory')
  )
  const c20b = make('fixture-escapes', (d) => {
    writeFileSync(join(d, 'abi-demand.fixture.json'), JSON.stringify({ '../../escapes.txt': 'x' }))
  })
  const d20b = declarationOf(readFileSync(join(c20b, 'abi-demand.mjs'), 'utf8'))
  say(
    '20b una clave de fixture que se sale del corpus la caza la regla 9 en vez de escribirla',
    printIsClean(c20b, 'abi-demand.mjs', d20b, join(c20b, '..', '..', '..')).some((v) => v.includes('outside the directory'))
  )

  // 20c. A fixture may not plant a copy of this bundle inside the corpus, because that is exactly
  // the condition under which the defect rule 9 exists for goes unnoticed in real life.
  const c20c = make('fixture-plants-the-bundle', (d) => {
    writeFileSync(join(d, 'abi-supply.fixture.json'), JSON.stringify({ 'design/sol-build/_evidence/abi-demand.json': '[]' }))
  })
  const d20c = declarationOf(readFileSync(join(c20c, 'abi-supply.mjs'), 'utf8'))
  say(
    '20c un fixture que planta una copia de este bundle dentro del corpus se rechaza',
    printIsClean(c20c, 'abi-supply.mjs', d20c, join(c20c, '..', '..', '..')).some((v) => v.includes('plants a copy of this bundle'))
  )

  // 21. A malformed fixture used to throw and abandon every remaining rule mid-run.
  const c21 = make('fixture-malformed', (d) => {
    writeFileSync(join(d, 'abi-demand.fixture.json'), 'NOT JSON')
  })
  const d21 = declarationOf(readFileSync(join(c21, 'abi-demand.mjs'), 'utf8'))
  say(
    '21 un fixture ilegible es una violacion con nombre, no una excepcion que se lleva el resto de la corrida',
    printIsClean(c21, 'abi-demand.mjs', d21, join(c21, '..', '..', '..')).some((v) => v.includes('could not be read as JSON'))
  )

  // 22. THE CHOKE'S TWO BRANCHES, tested directly on the exported function. Rule 9 drives the
  // DIFIERE branch and by construction can never drive the other one, so `if (haveSha === sha)`
  // could be replaced by `if (false)` with all twenty-one cases and every gate green: every future
  // re-derivation would report a false divergence and the only place anyone would see it is a
  // frozen monorepo that exists on one machine and is in no CI job.
  const census = JSON.parse(readFileSync(join(EVIDENCE, 'abi-demand.json'), 'utf8'))
  const saidIt = []
  const realLog = console.log
  const keptExit = process.exitCode
  console.log = (s) => saidIt.push(String(s))
  try {
    publish({ script: 'x', output: '_evidence/abi-demand.json', space: 1 }, census)
    const identical = saidIt.some((s) => s.includes('IDENTICO')) && process.exitCode === keptExit
    saidIt.length = 0
    publish({ script: 'x', output: '_evidence/abi-demand.json', space: 1 }, census.slice(0, -1))
    const differs = saidIt.some((s) => s.includes('DIFIERE')) && process.exitCode === 4
    process.exitCode = keptExit
    console.log = realLog
    say('22 la rama IDENTICO del choke se afirma sobre el censo real, no solo la rama DIFIERE', identical)
    say('22b y un solo elemento de menos produce DIFIERE con codigo 4', differs)
  } finally {
    console.log = realLog
    process.exitCode = keptExit
  }

  // 23. THE TWO REFUSALS THE COMMIT ADDED FOR THE CHDIR'D READ. Both were unreachable from every
  // test: deleting either left the gate and all twenty-one cases green, so the sentence "a
  // committed artefact is reachable only by a declared name" was enforced by nothing.
  say(
    '23 un artefacto NO declarado se rechaza, que es la mitad que hace que declararlo signifique algo',
    artefactOf({ script: 'x.mjs', artefacts: [] }, 'design/sol-build/_evidence/abi-demand.json').ok === false
  )
  say(
    '23b y uno declarado que no esta en el arbol se rechaza antes del chdir, no despues',
    decide(
      { script: 'x.mjs', kind: 'historical', output: '_evidence/abi-demand.json', artefacts: ['nope.json'], reads: ['packages'] },
      '/corpus',
      (p) => !String(p).includes('nope.json'),
      true
    ).ok === false
  )

  // 25. A declared path checked by its basename. `output: '../../../x/abi-demand.json'` was answered
  // by `_evidence/abi-demand.json` and reported present, so the declaration and the check were two
  // different strings.
  const c25 = make('output-escapes-by-basename', (d) => {
    const p = join(d, 'abi-demand.mjs')
    writeFileSync(p, readFileSync(p, 'utf8').replace("output: '_evidence/abi-demand.json'", "output: '../../../elsewhere/abi-demand.json'"))
  })
  say(
    '25 un output o fixture declarado con ruta se rechaza, porque se resolveria por su basename',
    inspect(c25, { run: false }).violations.some((v) => v.includes('not a plain name inside _evidence/'))
  )

  // 23c. A FLAG THE SCANNER CANNOT HONOUR. Both census flags mean nothing to a CORPUS or a
  // COMMITTED scanner, and until 2026-09-21 they were accepted and ignored, so
  // `test-audit.mjs --corpus <dir> --print --emit` ran an ordinary scan and exited 0. Found by
  // the executor lens of that day's closing round, by typing it.
  const flagged = (kind, printOnly, emit) =>
    decide({ script: 'x.mjs', kind, reads: ['packages'] }, '/corpus', () => true, printOnly, emit)
  say('23c --print o --emit sobre un scanner que no es historical se rechazan en vez de ignorarse',
    flagged('corpus', true, false).ok === false &&
      flagged('corpus', false, true).ok === false &&
      flagged('committed', true, true).ok === false)
  say('23d mutante nulo: el mismo scanner sin esos flags se admite', flagged('corpus', false, false).ok === true)

  // 24. The derived count closed the disagreement and installed no floor, so a self-test with every
  // case deleted printed OK over nothing. Same shape as the main entry's floor on rule 9.
  //
  // IT RUNS LAST, and until 2026-09-21 it ran two cases from the end against a floor three below
  // the count. Both halves of that were slack: the floor left three cases deletable in silence, and
  // the case asserting the floor could not see the cases after itself. Here `cases` is every case
  // but this one, so the comparison is exact and a deleted case fails it.
  say('24 el propio contador de casos tiene suelo, asi que borrar casos no deja la corrida verde sobre nada', cases + 1 >= CASE_FLOOR)

  rmSync(root, { recursive: true, force: true })

  if (cases < CASE_FLOOR) {
    console.error(
      `\ncheck-evidence-corpus --self-test: ${cases} casos, por debajo del suelo declarado de ${CASE_FLOOR}. ` +
        'Un caso borrado es una regla que deja de estar vigilada, y el contador derivado no puede verlo por si solo'
    )
    process.exit(1)
  }

  if (failures.length > 0) {
    console.error(`\ncheck-evidence-corpus --self-test: FALLA (${failures.length} de ${cases})`)
    process.exit(1)
  }
  console.log(`\ncheck-evidence-corpus --self-test: OK (${cases} casos)`)
}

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
    // THE RUN HAPPENS IN A COPY, and that is not tidiness. Rule 6 spawns every scanner in this
    // directory, so this gate is itself an execution vector: the closing round of 2026-09-20
    // dropped in a scanner declaring `COMMITTED` that wrote `abi-demand.json`, and running the gate
    // took the census from 180 KB to two bytes. The gate reported it afterwards and could not
    // prevent it. In a copy it cannot happen at all, and the tripwire below becomes the proof that
    // nothing wrote rather than the only line of defence. `check-generators-honour-check.mjs`
    // reached the same shape for the same reason.
    const scratch = mkdtempSync(join(tmpdir(), 'check-evidence-corpus-run-'))
    const bundleCopy = join(scratch, 'design', 'sol-build')
    cpSync(join(HERE), bundleCopy, { recursive: true })
    const evidenceCopy = join(bundleCopy, '_evidence')

    const realBefore = fingerprint(HERE)
    // THE WHOLE SCRATCH ROOT, not the bundle copy inside it. Rules 6 and 7 spawn nine scanners this
    // tripwire never covered, because it walked `design/sol-build` alone: the closing round of
    // 2026-09-20 planted a write into `packages/sol/src` in a COMMITTED scanner, which takes no
    // chdir, and the gate reported nothing. A COMMITTED scanner runs with the working directory
    // this gate chose, so every relative write it makes lands somewhere under this root.
    const before = fingerprint(scratch)
    const r = inspect(evidenceCopy, { cwd: scratch })
    const after = fingerprint(scratch)
    const realAfter = fingerprint(HERE)
    rmSync(scratch, { recursive: true, force: true })

    console.log(
      `scanners: ${r.scanners} (suelo ${SCANNER_FLOOR})   ejecutados sin corpus: ${r.ran}   ` +
        `corridas --print: ${r.printed}   corridas --emit: ${r.emitted}   ` +
        `censos fijados: ${r.pinned} (suelo ${PINNED_FLOOR})   escritor probado: ${r.writerTested ? 'si' : 'NO'}   ` +
        `modulos hermanos con self-test: ${r.siblings}`
    )

    if (r.scanners < SCANNER_FLOOR) {
      r.violations.push(
        `this directory holds ${r.scanners} scanners, below the declared floor of ${SCANNER_FLOOR}. ` +
          'Every rule here reports success over whatever it finds, so a set that shrinks quietly is a ' +
          'gate that checks less and says so nowhere. Lower the floor in the same commit as the removal'
      )
    }

    // Rule 9's own subject floor. A rule that spawns nothing is green over nothing, which is the
    // twelfth form of inert guard and the thing this whole directory exists to refuse. The two
    // committed censuses under `_evidence/` are the measurements the bundle rests on, and a state
    // in which nothing re-derives them is the unfalsifiable position `corpus.mjs` argues against,
    // so reaching it has to be a deliberate edit here rather than a quiet zero.
    if (r.printed === 0) {
      r.violations.push(
        'no HISTORICAL scanner was exercised on the --print path, so rule 9 judged nothing. Either ' +
          'the censuses lost their producers, in which case nothing re-derives them, or this floor ' +
          'is out of date and the commit that emptied the set says so'
      )
    }
    // RULE 10 OWES THE SAME FLOOR, and without it the round of 2026-09-21 planted the deletion of
    // its call in `inspect` and every gate stayed green: the self-test drives `emitIsRefused`
    // directly, so it proves the rule works and says nothing about the rule being WIRED. A counter
    // nobody asserts is a number in a summary line, which is what this floor's sibling exists to
    // say about rule 9.
    if (r.emitted === 0) {
      r.violations.push(
        'no HISTORICAL scanner was exercised on the --emit path, so rule 10 judged nothing and the ' +
          'second way into this fence is admitted by a door nobody watches, which is the defect the ' +
          'repair of 2026-09-20 was about'
      )
    }
    // RULE 12 OWES A FLOOR, and it is a DECLARED NUMBER rather than a test for zero. The closing round of
    // 2026-09-27 rewrote one scanner's declaration from HISTORICAL to COMMITTED and watched this subject
    // fall from three censuses to two, green, with a 180 KB measurement left held by nothing. Zero is not
    // the only inert state a counter can reach.
    // IT BINDS IN BOTH DIRECTIONS, which it did not until 2026-09-28. As a one-sided floor it pinned only
    // the three censuses that existed when the literal was typed: a fourth could be born, live and be
    // dropped with the gate green throughout and the status line reading `censos fijados: 4 (suelo 3)`,
    // so the number that exists to make the subject visible was describing a subject nobody had declared.
    // This is the discipline `UNOWNED_CEILING` already carries and the reason it carries it.
    if (r.pinned !== PINNED_FLOOR) {
      r.violations.push(
        `rule 12 held ${r.pinned} committed censuses against census-derivations.json and PINNED_FLOOR ` +
          `declares ${PINNED_FLOOR}. ${
            r.pinned < PINNED_FLOOR
              ? 'A census lost its producer or a scanner stopped declaring HISTORICAL, so a committed measurement is pinned by nothing.'
              : 'A census was added without declaring it here, so the number that makes this rule’s subject visible describes a subject nobody wrote down.'
          } Move the number in the same commit`
      )
    }
    if (!r.writerTested) {
      r.violations.push(
        'rule 13 did not watch take-census.mjs pass its own self-test, so the rule authorising every write ' +
          'in this arrangement is enforced by nothing that runs'
      )
    }
    if (before !== after) {
      r.violations.push(
        'una corrida de este gate ESCRIBIO en el bundle, que es exactamente lo que la valla existe ' +
          'para impedir. Paso en una copia, asi que el arbol real esta intacto; la violacion es que ' +
          'un scanner escribio sin corpus'
      )
    }
    if (realBefore !== realAfter) {
      r.violations.push('el arbol REAL cambio durante esta corrida, que no deberia poder ocurrir')
    }
    for (const v of r.violations) console.log(`VIOLACION  ${v}`)
    process.exitCode = r.violations.length > 0 ? 1 : 0
  }
}
