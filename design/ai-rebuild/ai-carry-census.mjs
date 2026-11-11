#!/usr/bin/env node
/**
 * The census of the AI satellite's carriable surface, born once from the frozen monorepo.
 *
 * WHY A COMMITTED CENSUS AND NOT A LIVE READ. `scripts/check-ai-carried-diff.mjs` holds every landed
 * body against the blob id the carry recorded for it, and a self-reported hash beside the body it
 * describes is worth nothing on its own. The frozen tree at `e861abd` is the strong root, and it is a
 * second repository that a machine may not have. So the census is committed: it is the artefact that
 * says what the subject WAS, independent of the ledger the carry writes, and the gate holds the two
 * against each other in both directions. Where the frozen tree IS reachable the gate holds the census
 * against `git ls-tree` as well, and says in its report which of the two it ran.
 *
 * WHAT IT CANNOT TELL, and the rest of this repository says the same thing about its own ledgers. A
 * census recomputed by hand clears a red with no frozen tree in sight, and on a machine without the
 * monorepo that is the only route from red to green. What makes that answerable is that it is a diff a
 * reviewer reads, which is the footing `invariant-bodies.hash.json`, `census-derivations.json` and
 * `check-isthmus-pillar.mjs` already stand on.
 *
 * A CENSUS IS BORN ONCE. This instrument refuses to overwrite one, for the reason
 * `HARDENING-2026-09-27-census-provenance.md` records against the third act that `take-census.mjs`
 * briefly had: an overwrite in place leaves no postcondition in the tree, so a committed overwrite is
 * indistinguishable from the state the gate forbids. Replacing this census is `git rm` and a birth,
 * which is one deletion and one creation in one diff.
 *
 * THE SUBJECT IS EVERY FILE OF THE PACKAGE AND NOT ITS TypeScript. The measurement of 2026-11-11 that
 * this bundle's plan carries reads 481 `.ts` files, which is 165 under `src/`, 314 under `tests/` and 2
 * at the root. That count leaves out `bin/` and `tenant_migrations/`, which are six more `.ts` files,
 * and it leaves out the nine stubs, the seven goldens, the seven api-extractor configs and the rest of
 * the package's own paperwork. The carriable surface is 522 files, and a carry measured against 481
 * would have reported a finished job over a package missing its own test runners and the per-tenant
 * migrations its manifest declares.
 *
 * Run:  node design/ai-rebuild/ai-carry-census.mjs --corpus <dir of the repository at e861abd>
 */
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const OUT = join(import.meta.dirname, 'ai-carry-census.json')
const FROZEN_COMMIT = 'e861abd'
const FROZEN_PACKAGE = 'packages/ai'

/** The corpus directory, from `--corpus` or from `SOL_FROZEN_CORPUS`, where an empty value is no corpus. */
export function corpusFrom(argv, env = process.env) {
  const at = argv.indexOf('--corpus')
  const fromArgv = at === -1 ? undefined : argv[at + 1]?.trim()
  if (fromArgv) return resolve(fromArgv)
  const fromEnv = env.SOL_FROZEN_CORPUS?.trim()
  return fromEnv ? resolve(fromEnv) : null
}

/**
 * The `path -> {blob, bytes}` map of one commit's subtree, from `git ls-tree -r -l`. The long form is
 * what carries the byte count, and the count is a second fact about a body that a blob id alone does
 * not make readable: a reviewer comparing two censuses can see a file grow.
 */
export function censusFrom(lsTreeLong, packagePrefix = FROZEN_PACKAGE) {
  const files = {}
  for (const line of lsTreeLong.split('\n')) {
    if (line.trim() === '') continue
    const parsed = /^\d{6} blob ([0-9a-f]{40}) +(\d+)\t(.+)$/.exec(line)
    if (parsed === null) throw new Error(`a line of git ls-tree -r -l did not parse: ${JSON.stringify(line)}`)
    const [, blob, bytes, path] = parsed
    if (!path.startsWith(`${packagePrefix}/`)) throw new Error(`${path} is outside ${packagePrefix}`)
    files[path.slice(packagePrefix.length + 1)] = { blob, bytes: Number(bytes) }
  }
  return files
}

/** The census document, with its keys sorted so a diff of two births is readable. */
export function censusDocument(files, { commit, pkg = FROZEN_PACKAGE } = {}) {
  const sorted = {}
  for (const key of Object.keys(files).sort()) sorted[key] = files[key]
  return {
    frozenCommit: commit,
    frozenPackage: pkg,
    instrument: 'design/ai-rebuild/ai-carry-census.mjs',
    fileCount: Object.keys(sorted).length,
    files: sorted,
  }
}

function main(argv) {
  const corpus = corpusFrom(argv)
  if (corpus === null) {
    console.error('ai-carry-census: this instrument reads the frozen monorepo and has no corpus.')
    console.error('Run:  node design/ai-rebuild/ai-carry-census.mjs --corpus <dir of the repository at e861abd>')
    process.exit(2)
  }
  if (!existsSync(join(corpus, '.git'))) {
    console.error(`ai-carry-census: ${corpus} is not a git repository, so it cannot be the frozen corpus.`)
    process.exit(2)
  }
  if (existsSync(OUT)) {
    console.error(`ai-carry-census: ${OUT} exists, and a census is born once rather than overwritten.`)
    console.error('To replace it, git rm the file and run this again, so the deletion and the birth are one diff.')
    process.exit(2)
  }
  const lsTree = execFileSync(
    'git',
    ['-C', corpus, 'ls-tree', '-r', '-l', FROZEN_COMMIT, FROZEN_PACKAGE],
    { encoding: 'utf8', maxBuffer: 1 << 28 }
  )
  const files = censusFrom(lsTree)
  const count = Object.keys(files).length
  if (count === 0) {
    console.error(`ai-carry-census: ${FROZEN_COMMIT}:${FROZEN_PACKAGE} is empty in ${corpus}.`)
    process.exit(2)
  }
  writeFileSync(OUT, `${JSON.stringify(censusDocument(files, { commit: FROZEN_COMMIT }), null, 1)}\n`)
  console.log(`ai-carry-census: born with ${count} file(s) from ${FROZEN_COMMIT}:${FROZEN_PACKAGE} in ${corpus}`)
}

function selfTest() {
  let cases = 0
  let failures = 0
  const ok = (label, condition) => {
    cases += 1
    if (!condition) {
      failures += 1
      console.error(`  FAIL ${label}`)
    }
  }
  const threw = (label, fn, fragment) => {
    cases += 1
    try {
      fn()
      failures += 1
      console.error(`  FAIL ${label}: nothing was thrown`)
    } catch (error) {
      if (!String(error.message).includes(fragment)) {
        failures += 1
        console.error(`  FAIL ${label}: ${error.message}`)
      }
    }
  }

  const line = (blob, bytes, path) => `100644 blob ${blob} ${String(bytes).padStart(7)}\t${path}`
  const A = 'a'.repeat(40)
  const B = 'b'.repeat(40)

  const two = censusFrom([line(A, 10, 'packages/ai/src/a.ts'), line(B, 20, 'packages/ai/tests/b.ts')].join('\n'))
  ok('a long ls-tree yields one row per file, keyed inside the package', Object.keys(two).length === 2)
  ok('the blob id is read', two['src/a.ts'].blob === A)
  ok('the byte count is read as a number', two['tests/b.ts'].bytes === 20)
  ok('a trailing newline is not a row', censusFrom(`${line(A, 1, 'packages/ai/x.ts')}\n`)['x.ts'].blob === A)
  ok('an empty tree is an empty census and not a throw', Object.keys(censusFrom('')).length === 0)

  threw('a short form ls-tree line is refused', () => censusFrom(`100644 blob ${A}\tpackages/ai/x.ts`), 'did not parse')
  threw('a tree entry is refused', () => censusFrom(`040000 tree ${A}       0\tpackages/ai/src`), 'did not parse')
  threw('a path outside the package is refused', () => censusFrom(line(A, 1, 'packages/sol/x.ts')), 'is outside packages/ai')
  threw(
    'a path that merely starts with the package name is refused',
    () => censusFrom(line(A, 1, 'packages/aix/x.ts')),
    'is outside packages/ai'
  )

  const doc = censusDocument({ 'z.ts': { blob: B, bytes: 2 }, 'a.ts': { blob: A, bytes: 1 } }, { commit: 'deadbee' })
  ok('the document carries the commit it was born from', doc.frozenCommit === 'deadbee')
  ok('the document carries its own count', doc.fileCount === 2)
  ok('the keys are sorted so a diff of two births is readable', Object.keys(doc.files).join(',') === 'a.ts,z.ts')
  ok('the document names the instrument that wrote it', doc.instrument.endsWith('ai-carry-census.mjs'))

  ok('an absent corpus flag and an absent env is no corpus', corpusFrom([], {}) === null)
  ok('an empty corpus flag is no corpus', corpusFrom(['--corpus', '  '], {}) === null)
  ok(
    'an empty env corpus is no corpus and not a path of zero characters',
    corpusFrom([], { SOL_FROZEN_CORPUS: '  ' }) === null
  )
  ok('the flag wins over the environment', corpusFrom(['--corpus', '.'], { SOL_FROZEN_CORPUS: 'elsewhere' }) === resolve('.'))

  console.log(`ai-carry-census --self-test: ${cases} case(s), ${failures} failure(s)`)
  if (failures > 0) process.exit(1)
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard that tests it is a silent no-op, and a run that examined nothing exits 0.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
