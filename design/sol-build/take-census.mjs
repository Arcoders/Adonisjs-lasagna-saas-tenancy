#!/usr/bin/env node
/**
 * Takes a census for the first time: the one write in the arrangement that produces the committed
 * measurements `_evidence/` holds.
 *
 * WHY IT IS A SEPARATE FILE AND NOT A BRANCH IN THE FENCE. `check-evidence-corpus.mjs`'s rule 8 is
 * applied to `_evidence/corpus.mjs` by name, on the argument that the module holding the choke may
 * not itself be able to write, or the choke is decoration. That is the right argument and this
 * tool exists so the repair of 2026-09-21 does not spend it. The fence renders the census, hashes
 * it and prints it between markers with the digest on the line above; this file captures those
 * bytes, checks them against the digest, and writes them once.
 *
 * WHY IT EXISTS AT ALL, MEASURED. Until 2026-09-21 the fence refused every historical run whose
 * committed output was absent, and it refused with a message about running from the repository
 * root. Standing in the repository root with a new scanner, that message was both the only answer
 * available and the wrong diagnosis: there was no command anywhere that could produce a census
 * that did not exist yet. The two censuses that do exist were committed on 2026-09-08, before the
 * fence, so nothing had ever needed one. An arrangement with no way in is one a person leaves by
 * hand, and by hand here means a throwaway script carrying a `writeFileSync`, which is the shape
 * rule 8 exists to keep out of that directory.
 *
 * WHAT IT REFUSES, AND EACH ONE IS A STATE THAT HAS ALREADY GONE WRONG SOMEWHERE IN THIS BUNDLE. A
 * scanner named with a path separator, because a name joined onto a directory is how the gate of
 * 2026-09-20 became a write primitive. A census whose declared output resolves outside
 * `_evidence/`, for the same reason and independently of what the fence already checked, because a
 * tool holding a write does not inherit somebody else's containment. A target that already exists,
 * because a census is born once and everything after that is a comparison. And bytes whose digest
 * does not match the one the fence printed, because the payload crosses a pipe and a pipe on a
 * machine with a different console encoding is not a byte channel.
 *
 * WHAT IT CANNOT TELL. Whether the census is RIGHT. It walks no tree and reads no source: it is a
 * courier between a scanner that measured and a file that will be committed, and what makes the
 * measurement trustworthy afterwards is that the bytes are in the repository and
 * `--corpus <dir> --print` re-derives them.
 *
 * Run:  node design/sol-build/take-census.mjs <scanner.mjs> --corpus <dir>
 * Test: node design/sol-build/take-census.mjs --self-test
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
// The fence's own vocabulary, imported rather than retyped so the two cannot drift apart.
import { BIRTH_OPEN, BIRTH_CLOSE, EMITTED, REFUSED } from './_evidence/corpus.mjs'
// One comment stripper for the bundle, from the module that argues at length why it is not tidiness.
import { stripComments } from './carry-readers.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const BUNDLE = 'design/sol-build'
const EVIDENCE = `${BUNDLE}/_evidence`

/**
 * The provenance ledger, and its path is a CONSTANT because the defect of 2026-09-20 was a name joined
 * onto a directory. This tool holds the only writes in the arrangement; neither path may be assembled
 * from anything a caller typed.
 */
const LEDGER = `${BUNDLE}/census-derivations.json`

/** A row's two digest fields are 64 hex characters or the row is malformed. */
const SHA = /^[0-9a-f]{64}$/

/**
 * A ledger row, or the reason these bytes are not one.
 *
 * SEPARATE FROM EVERY READER OF IT, and it exists because of the sharpest finding of the closing round
 * of 2026-09-27. The first version compared `row.scanner_sha256 === scannerSha` and read a MISSING
 * field as "the instrument moved", because `undefined !== sha`. So a row with the field deleted, or
 * holding a number, or holding null, admitted the write, and the gate beside it printed "The instrument
 * moved and the measurement did not" about an instrument that had not moved. That is an absence folded
 * into the same representation as a real answer, sitting on the one condition a whole safety argument
 * rested on, and a null row threw a TypeError out of both the tool and the gate rather than refusing.
 * A shape is checked once, here, and every caller gets a verdict instead of a field.
 */
export function rowOf(row) {
  if (row === undefined) return { ok: false, absent: true, reason: 'there is no row for it' }
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    return { ok: false, reason: `its row is ${row === null ? 'null' : Array.isArray(row) ? 'an array' : typeof row}, which is not a row` }
  }
  for (const field of ['instrument_sha256', 'census_sha256']) {
    if (!SHA.test(row[field] ?? '')) {
      return {
        ok: false,
        reason:
          `its row's ${field} is ${row[field] === undefined ? 'absent' : JSON.stringify(row[field])} rather than ` +
          `64 hex characters. A digest that is not a digest compares unequal to everything, so a missing ` +
          `field would read as a moved instrument and admit the write it exists to refuse`,
      }
    }
  }
  if (typeof row.scanner !== 'string' || row.scanner === '') {
    return { ok: false, reason: `its row names no scanner, so nothing ties it to an instrument` }
  }
  if (!Number.isInteger(row.census_bytes) || row.census_bytes <= 0) {
    return { ok: false, reason: `its row's census_bytes is ${JSON.stringify(row.census_bytes)} rather than a positive integer` }
  }
  return { ok: true, row }
}

/**
 * The ledger as a value, with a FAILURE THAT CANNOT BE MISTAKEN FOR AN EMPTY ONE.
 *
 * The first version returned `{ censuses: {}, unreadable: true }` and no caller read the tag, so an
 * unparseable ledger was treated as an empty one: a birth over it exited 0, reported success, dropped
 * every other census's row and the whole header, and committed the tool's own internal flag into the
 * artefact as data. Two lenses reached that independently, and a merge conflict is its ordinary cause,
 * because every write here rewrites the whole file. So the failure is returned as `ok: false` and there
 * is no `censuses` key to walk on that branch.
 */
export function readLedger(cwd = process.cwd(), read = readFileSync, exists = existsSync) {
  const at = resolve(cwd, LEDGER)
  if (!exists(at)) return { ok: true, absent: true, doc: { censuses: {} } }
  let doc
  try {
    doc = JSON.parse(read(at, 'utf8'))
  } catch (e) {
    return { ok: false, reason: `${LEDGER} does not parse (${e.message}), so what it records cannot be read` }
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return { ok: false, reason: `${LEDGER} does not hold an object` }
  }
  if (doc.censuses !== undefined && (typeof doc.censuses !== 'object' || doc.censuses === null || Array.isArray(doc.censuses))) {
    return { ok: false, reason: `${LEDGER} has a censuses key that is not an object` }
  }
  return { ok: true, doc: { ...doc, censuses: doc.censuses ?? {} } }
}

/** A scanner's name, which is a plain filename inside `_evidence/` and never a path. */
export function scannerOf(name) {
  if (typeof name !== 'string' || name === '') {
    return {
      ok: false,
      reason: 'no scanner was named. Run: node design/sol-build/take-census.mjs <scanner.mjs> --corpus <dir>',
    }
  }
  if (name.includes('/') || name.includes('\\') || name.includes('..')) {
    return {
      ok: false,
      reason:
        `${name} is not a plain filename. A scanner is named by its own name inside ${EVIDENCE}/, ` +
        `because a string carrying separators joined onto a directory is how a gate in this bundle ` +
        `became a write primitive on 2026-09-20`,
    }
  }
  if (!/\.(mjs|cjs|js)$/.test(name)) {
    return { ok: false, reason: `${name} is not a JavaScript file, so it is not a scanner of ${EVIDENCE}/` }
  }
  return { ok: true, rel: `${EVIDENCE}/${name}` }
}

/**
 * The birth a scanner printed, or the reason these bytes are not one.
 *
 * The closing marker is taken as the LAST occurrence and the digest is then checked against the
 * slice. Neither half is enough alone: a payload could in principle carry the marker text, and a
 * pipe could in principle change bytes the markers still surround. What makes the slice
 * trustworthy is that the scanner printed the length and the digest of what it rendered before it
 * printed the payload, so this function is checking somebody else's arithmetic rather than its own.
 */
export function parseBirth(stdout, status) {
  if (status !== EMITTED) {
    return {
      ok: false,
      reason:
        `the scanner exited ${status} rather than ${EMITTED}. ${REFUSED} is the fence refusing, and ` +
        `it refuses a birth when the census is already here. Its own message says which`,
    }
  }
  const header = /^censo\s+(\S+):\s+(\d+)\s+bytes\s+sha256:([0-9a-f]{64})\s+NACIENDO$/m.exec(stdout)
  if (!header) {
    return { ok: false, reason: 'the scanner printed no birth header, so nothing says which census these bytes are' }
  }
  const open = stdout.indexOf(`${BIRTH_OPEN}\n`)
  const close = stdout.lastIndexOf(`\n${BIRTH_CLOSE}`)
  if (open < 0 || close < 0 || close < open) {
    return {
      ok: false,
      reason: `the scanner printed a birth header and no payload between ${BIRTH_OPEN} and ${BIRTH_CLOSE}`,
    }
  }
  const payload = stdout.slice(open + BIRTH_OPEN.length + 1, close)
  const bytes = Buffer.byteLength(payload)
  const sha = createHash('sha256').update(payload).digest('hex')
  if (bytes !== Number(header[2]) || sha !== header[3]) {
    return {
      ok: false,
      reason:
        `the payload does not match the digest the scanner printed: ${bytes} bytes sha256:${sha} ` +
        `against ${header[2]} bytes sha256:${header[3]}. Something between the render and here ` +
        `changed the bytes`,
    }
  }
  return { ok: true, output: header[1], payload, bytes, sha }
}

/**
 * The INSTRUMENT that produced a census: the scanner plus every module it reaches by relative path,
 * transitively, each with the sha256 of its bytes, digested into one value.
 *
 * WHY IT IS A CLOSURE AND NOT A FILE, MEASURED BY THE CLOSING ROUND OF 2026-09-27. The first version
 * of this pinned the scanner's own bytes and called that "the instrument". Two lenses broke it
 * independently and in opposite directions.
 *
 * It MISSED the renderer. Every census here reaches `_evidence/corpus.mjs`, whose `publish` serialises
 * the value, and `corpus.mjs` is excluded from the fence's `scanners()` so no row named it. Changing
 * that one function's indentation moved all three committed censuses at once, `abi-demand` from 180187
 * bytes to 193207, `abi-supply` from 17782 to 19844 and `carry-surface` from 198724 to 224948, while
 * the gate exited 0 and printed that three censuses were pinned. A counter that says three while every
 * measurement the bundle rests on has stopped reproducing is the twelfth form of inert guard.
 *
 * It MISSED a sibling, and that one had already cost this bundle a census. `carry-surface.mjs` imports
 * three readers from `../carry-readers.mjs`, which were moved out of the scanner on 2026-09-24 exactly
 * because the census they produced was wrong about thirteen files. Repairing one of them really does
 * move the census, by 1593 bytes measured, and under a file-level hash the gate stayed green while the
 * tool refused the repair with the sentence "the instrument has not moved". That sentence was false,
 * and it refused the one act that would have recorded the repair.
 *
 * WHAT THIS HONESTLY IS, AND IT IS WEAKER THAN ITS NAME. A digest of source bytes, so a comment moves
 * it and a behaviour-preserving edit moves it. It answers "is this the same source that produced the
 * committed bytes", not "does this instrument still ask the same question", which no digest answers and
 * only a run against the corpus does. The second is what `--print` is for. Saying so here is the point:
 * the first version of this claimed the stronger reading in a docblock and three lenses spent their
 * time proving the claim rather than the mechanism.
 */
export function instrumentOf(name, cwd = process.cwd(), read = readFileSync, exists = existsSync) {
  const seen = new Map()
  const queue = [`${EVIDENCE}/${name}`]
  const missing = []
  while (queue.length > 0) {
    const rel = queue.shift()
    if (seen.has(rel)) continue
    const at = resolve(cwd, rel)
    if (!exists(at)) {
      missing.push(rel)
      continue
    }
    const source = read(at, 'utf8')
    seen.set(rel, createHash('sha256').update(source).digest('hex'))

    // COMMENTS ARE STRIPPED AND THE MATCH IS ANCHORED AT STATEMENT POSITION, and both halves were paid
    // for immediately. Unanchored, this read `await import('./shutdown_handles.js')` and
    // `import a from './a.js'` out of `carry-readers.mjs`'s own self-test FIXTURES, which are string
    // literals holding synthetic source, and reported two modules of the arrangement missing. A docblock
    // is the same hazard one step down, which is the reason `carry-readers.mjs` carries a stripper and
    // argues that it is not tidiness. Its stripper is imported rather than retyped so there is one
    // implementation and one set of planted defects.
    //
    // WHAT THIS DOES NOT FOLLOW, said plainly because a closure that quietly stops is worse than a
    // narrow one: a relative DYNAMIC import inside a scanner. Anchoring is what makes a fixture string
    // invisible, and a dynamic import legitimately sits mid-expression where no anchor reaches. No
    // scanner or sibling here has one; if one appears, its module is outside the digest and this comment
    // is the reason. `_evidence/corpus.mjs` and `../carry-readers.mjs`, the two that render and read for
    // every census, are both reached statically.
    const dir = rel.slice(0, rel.lastIndexOf('/'))
    const specs = new Set()
    const code = stripComments(source)
    for (const m of code.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'";]*?from\s*['"](\.[^'"]+)['"]/g)) specs.add(m[1])
    for (const spec of specs) {
      // Resolved as a POSIX path against the module's own directory, then kept relative to the
      // repository root, so the digest is a statement about this tree and not about one machine.
      const parts = `${dir}/${spec}`.split('/')
      const out = []
      for (const p of parts) {
        if (p === '.' || p === '') continue
        if (p === '..') out.pop()
        else out.push(p)
      }
      queue.push(out.join('/'))
    }
  }
  const modules = [...seen].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const digest = createHash('sha256').update(modules.map(([r, h]) => `${r}:${h}`).join('\n')).digest('hex')
  return { digest, modules: modules.map(([rel, sha256]) => ({ rel, sha256 })), missing: missing.sort() }
}

/** Where a declared output lands, or the reason it may not land there. */
export function targetOf(output, exists = existsSync, root = process.cwd()) {
  const at = resolve(root, BUNDLE, output)
  const inside = resolve(root, EVIDENCE)
  if (at !== inside && !at.startsWith(inside + sep)) {
    return { ok: false, reason: `${output} resolves to ${at}, which is outside ${EVIDENCE}/` }
  }
  if (exists(at)) {
    return {
      ok: false,
      reason:
        `${output} is already here. A census is born once, and after that the answer is the ` +
        `committed file: node ${EVIDENCE}/<scanner> --corpus <dir> --print re-derives it and says ` +
        `whether it still reproduces`,
    }
  }
  return { ok: true, path: at }
}

/**
 * The command line, as a value.
 *
 * EXPORTED BECAUSE IT WAS WRONG WHILE IT LIVED INSIDE `import.meta.main`, where no test
 * reaches. The index to skip is the corpus VALUE, and with no `--corpus` there is no such
 * index; written as `i !== flag + 1` it was `i !== 0`, so the scanner named first was skipped
 * and this tool answered "no scanner was named" to a command line that named one. A rule
 * inside an unguarded main block is a rule nothing can plant a mutant against, which is why
 * the repair is the extraction and not the arithmetic.
 */
export function parseArgs(args) {
  const flag = args.indexOf('--corpus')
  const valueAt = flag >= 0 ? flag + 1 : -1
  return {
    corpus: flag >= 0 ? args[flag + 1] : undefined,
    name: args.find((a, i) => !a.startsWith('--') && i !== valueAt),
    adopt: args.includes('--adopt'),
  }
}

/** Spawn a scanner and return what it printed with its exit code. Never throws. */
function spawn(rel, args, cwd) {
  const env = { ...process.env }
  delete env.SOL_EVIDENCE_CORPUS
  try {
    const out = execFileSync(process.execPath, [rel, ...args], {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
      maxBuffer: 256 * 1024 * 1024,
      env,
    })
    return { status: 0, out }
  } catch (e) {
    return { status: e.status ?? -1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

/**
 * The corpus's own identity, recorded because a census with no provenance is a number a reader cannot
 * re-derive.
 *
 * TAGGED AND NOT NULLABLE, and the DIRT IS RECORDED, which the closing round of 2026-09-27 measured as
 * a false statement rather than a missing one. The first version recorded `git rev-parse --short HEAD`
 * alone, and the frozen monorepo is dirty today: thirteen entries, three of them untracked `.ts`
 * migrations under `apps/rental/database/migrations/backoffice/`, and `apps/rental` is a declared read
 * root of `abi-demand.mjs`, which scans `.ts`. So the row said `e861abd` about a walk over a tree that
 * is not `e861abd`. Those three files import nothing from core today, so the census still reproduces
 * and the defect was latent, but the one committed record of WHICH tree a measurement describes could
 * be wrong. Recording the count makes it true.
 */
function corpusIdentity(corpus) {
  const git = (args) => execFileSync('git', ['-C', corpus, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  try {
    const ref = git(['rev-parse', '--short', 'HEAD']).trim()
    const dirty = git(['status', '--porcelain']).split('\n').filter((l) => l.trim() !== '').length
    return { ref, dirty }
  } catch {
    return { unknown: `the corpus at ${corpus} is not a git work tree` }
  }
}

/**
 * The whole job for one scanner, as a verdict. Exported so the self-test runs the real thing.
 *
 * TWO ACTS, AND NEITHER OF THEM CAN OVERWRITE A CENSUS. A birth writes a census that is absent, which
 * is the act this file was written for. An ADOPTION writes a ledger row for a census that is present,
 * and writes nothing else, ever: there is no `writeFileSync` for the census on that path.
 *
 * WHY THERE IS NO THIRD ACT, and this is the whole result of the closing round of 2026-09-27. A
 * `--rederive` that replaced a committed census was written, reviewed by three lenses and WITHDRAWN. It
 * failed on its own terms: the write set the ledger row from the scanner it had just hashed, so the
 * pre-condition it was admitted under had no post-condition left in the tree, and a committed
 * supersession was indistinguishable from the state the gate exists to forbid. Flipping one hex
 * character of an unpinned JSON file replaced a 180187 byte measurement with 140 bytes and left every
 * gate green with the scanner byte-identical to HEAD. The trust root of the overwrite was the one
 * artefact the gate could not check.
 *
 * SO REPLACING A CENSUS IS `git rm` AND THEN A BIRTH. That is not a workaround, it is the better
 * mechanism: the deletion and the creation are two lines of one diff, in the place where every other
 * decision in this bundle is reviewed, and no flag, no stray argument and no transient byte in a ledger
 * can reach a destructive write, because the tool holds none. "A census is born once" stays literally
 * true of everything this file does.
 */
export function takeCensus(name, corpus, cwd = process.cwd(), { adopt = false, own = HERE } = {}) {
  const named = scannerOf(name)
  if (!named.ok) return named
  if (typeof corpus !== 'string' || corpus === '') {
    return {
      ok: false,
      reason: 'no corpus was named. A census is a measurement of a tree, so the tree has to be named: --corpus <dir>',
    }
  }
  if (!existsSync(join(cwd, named.rel))) {
    return { ok: false, reason: `${named.rel} is not here. Run this from the repository root` }
  }

  // IS THIS TOOL'S OWN TREE THE TREE IT IS ABOUT TO WRITE INTO? The check above answers only "a bundle
  // is here", which is a check for A repository root and not for THIS one. Run from any tree carrying a
  // copy of the bundle, both writes landed in that tree and the run reported success while this
  // repository stayed untouched. The frozen corpus IS such a tree: it carries
  // `design/sol-build/_evidence/` with its own copies of these scanners. `_evidence/corpus.mjs` solved
  // the same problem with `REPO_ROOT` and records the day a scanner read the corpus's copy of the
  // bundle and "got away with it, because the two copies are byte-identical today by luck". `HERE` was
  // computed in this file and used only by the self-test.
  if (resolve(cwd, BUNDLE) !== resolve(own)) {
    return {
      ok: false,
      reason:
        `this tool lives in ${resolve(own)} and would write into ${resolve(cwd, BUNDLE)}. Those are two ` +
        `copies of the bundle, and a census belongs to the tree whose scanner measured it. Run it from ` +
        `the root of its own repository`,
    }
  }

  const ledger = readLedger(cwd)
  if (!ledger.ok) {
    return {
      ok: false,
      reason:
        `${name}: ${ledger.reason}. Nothing is written: every write here rewrites the whole ledger, so ` +
        `proceeding would replace what it could not read, which is how a birth came to destroy three ` +
        `rows and a header and report success`,
    }
  }
  const instrument = instrumentOf(name, cwd)
  if (instrument.missing.length > 0) {
    return {
      ok: false,
      reason: `${name}: reaches ${instrument.missing.join(', ')}, which is not here, so its instrument cannot be digested`,
    }
  }
  const existing = ledger.doc.censuses

  if (adopt) {
    // ADOPTION. It writes ONE row and never a census, and it is admitted only when the committed bytes
    // are what this instrument produces NOW, which the scanner itself answers on the read-only path. A
    // row asserted without that would be a pin on bytes nobody checked, and the whole point of the
    // ledger is that today's green means something.
    const run = spawn(named.rel, ['--corpus', corpus, '--print'], cwd)
    const identico = /^censo\s+(\S+):\s+(\d+)\s+bytes\s+sha256:([0-9a-f]{64})\s+IDENTICO$/m.exec(run.out)
    if (run.status !== 0 || !identico) {
      // THE CENSUS IS NAMED BY THE SCANNER AND NOT GUESSED FROM ITS FILENAME. This line read
      // `_evidence/${name.replace(/\.mjs$/, '.json')}`, which is a convention that happens to hold for all
      // three scanners here and is nowhere written down, so the refusal below would have named a file that
      // does not exist for any scanner that ever breaks it. `publish` prints `censo <output>:` on every
      // outcome, IDENTICO or DIFIERE, so the declaration is readable from the run that just happened.
      const named2 = /^censo\s+(\S+):/m.exec(run.out)
      const output = named2 ? named2[1] : `the census ${name} declares`
      return {
        ok: false,
        reason:
          `${name}: its committed census does not reproduce under this instrument, so there is nothing ` +
          `honest to adopt. A row would pin bytes that this scanner no longer produces. Replace the ` +
          `census instead, which is a deletion and a birth in one diff: git rm ${BUNDLE}/${output} ` +
          `then node ${BUNDLE}/take-census.mjs ${name} --corpus <dir>\n${run.out.trim().split('\n').slice(-3).join('\n')}`,
      }
    }
    const census = identico[1].slice(identico[1].lastIndexOf('/') + 1)
    const already = rowOf(existing[census])
    // ADOPTION ALSO RE-RECORDS A MOVED INSTRUMENT, and that is what makes rule 12's red clearable by an
    // act rather than by a hand. The state is ordinary: a docblock repair, a reflow, or the
    // `import.meta.main` guard this very commit added to `carry-readers.mjs`, which moved the carry
    // census's instrument without changing one byte of its answer. The closing round of 2026-09-27 named
    // the alternative as a state a contributor cannot leave.
    //
    // WHAT KEEPS IT FROM BEING A RUBBER STAMP is the check above, which has already run: the committed
    // census must reproduce under the instrument being recorded. So the only way to clear a moved
    // instrument is to DEMONSTRATE that the measurement still holds, which needs the corpus and is
    // exactly the evidence the red was asking for. An instrument that changed the answer cannot be
    // re-recorded at all, and its refusal names the deletion and the birth instead.
    if (already.ok && already.row.instrument_sha256 === instrument.digest && already.row.census_sha256 === identico[3]) {
      return {
        ok: false,
        reason:
          `${name}: ${LEDGER} already pins ${census} to this instrument, so there is nothing to record. ` +
          `What says whether it still reproduces is the run this act just made: node ${EVIDENCE}/${name} ` +
          `--corpus <dir> --print`,
      }
    }
    if (!already.ok && !already.absent) {
      return { ok: false, reason: `${name}: ${LEDGER} holds a row for ${census} and ${already.reason}. Repair that row's shape rather than recording over it` }
    }
    existing[census] = {
      scanner: name,
      instrument_sha256: instrument.digest,
      instrument: instrument.modules,
      census_sha256: identico[3],
      census_bytes: Number(identico[2]),
      corpus: corpusIdentity(corpus),
    }
    writeLedger(cwd, ledger.doc)
    return { ok: true, act: 'adoption', refreshed: already.ok, output: identico[1], bytes: Number(identico[2]), sha: identico[3], census }
  }

  const run = spawn(named.rel, ['--corpus', corpus, '--print', '--emit'], cwd)
  const birth = parseBirth(run.out, run.status)
  if (!birth.ok) return { ok: false, reason: `${name}: ${birth.reason}\n${run.out.trim()}` }
  const target = targetOf(birth.output, existsSync, cwd)
  if (!target.ok) return { ok: false, reason: `${name}: ${target.reason}` }
  const census = birth.output.slice(birth.output.lastIndexOf('/') + 1)

  // A ROW FOR A CENSUS THAT IS NOT THERE PINS NOTHING, so a birth replaces it rather than being refused
  // by it. The first version refused this, and the two refusals then pointed at each other: a birth was
  // told the ledger already pins the census and a supersession was told the census is not there, so a
  // `git rm` on a branch, a partial `git add` or a bad merge left a state no command could leave. The
  // superseded row is visible in the diff, which is where the history belongs.
  const stale = existing[census] !== undefined
  writeFileSync(target.path, birth.payload)
  existing[census] = {
    scanner: name,
    instrument_sha256: instrument.digest,
    instrument: instrument.modules,
    census_sha256: birth.sha,
    census_bytes: birth.bytes,
    corpus: corpusIdentity(corpus),
  }
  writeLedger(cwd, ledger.doc)
  return { ok: true, act: 'birth', replacedRow: stale, output: birth.output, bytes: birth.bytes, sha: birth.sha, path: target.path, census }
}

/** The ledger, rewritten whole with its rows in a stable order so a diff reads as a diff. */
function writeLedger(cwd, doc) {
  const ordered = Object.fromEntries(Object.keys(doc.censuses).sort().map((k) => [k, doc.censuses[k]]))
  writeFileSync(resolve(cwd, LEDGER), JSON.stringify({ ...doc, censuses: ordered }, null, 2) + '\n')
}

/** A scanner source that goes through the real fence, with whatever declaration a case needs. */
function probeSource(over = {}) {
  const decl = {
    script: "'probe.mjs'",
    kind: 'HISTORICAL',
    output: "'_evidence/probe.json'",
    space: '1',
    reads: "['seed']",
    fixture: "'probe.fixture.json'",
    ...over,
  }
  const fields = Object.entries(decl)
    .map(([k, v]) => `  ${k}: ${v},`)
    .join('\n')
  return `import { readdirSync } from 'node:fs'
import { declareCorpus, assertWalked, HISTORICAL } from './corpus.mjs'
const corpus = declareCorpus({
${fields}
})
console.log('argv: ' + process.argv.slice(2).join(' '))
const names = readdirSync('seed').sort()
assertWalked(names.length, 'files under seed', 'probe.mjs')
corpus.publish({ seen: names })
`
}

/**
 * Plants a scanner of its own and drives both halves: a census that is born, and every refusal.
 *
 * The fixture scanner is REAL, in the sense that it imports the same fence every scanner here
 * imports and goes through the same `declareCorpus` and the same `publish`. A paraphrase of the
 * fence would test this file against a model of the thing it talks to, and the defect that made
 * this file necessary was in the fence rather than in any scanner.
 */
function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), 'take-census-selftest-'))
  const failures = []
  let cases = 0
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures.push(label)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}${ok || !detail ? '' : `  (${detail})`}`)
  }
  try {
    // A tree shaped like the repository, so the scanner resolves `./corpus.mjs` and this tool
    // resolves `./_evidence/corpus.mjs`.
    mkdirSync(join(dir, EVIDENCE), { recursive: true })
    writeFileSync(join(dir, EVIDENCE, 'corpus.mjs'), readFileSync(join(HERE, '_evidence', 'corpus.mjs')))
    writeFileSync(join(dir, EVIDENCE, 'probe.mjs'), probeSource())

    const corpusDir = join(dir, 'corpus')
    mkdirSync(join(corpusDir, 'seed'), { recursive: true })
    writeFileSync(join(corpusDir, 'seed', 'a.txt'), 'a')
    writeFileSync(join(corpusDir, 'seed', 'b.txt'), 'b')

    const target = join(dir, EVIDENCE, 'probe.json')
    const rel = `${EVIDENCE}/probe.mjs`
    // The scratch tree's own bundle, because `takeCensus` refuses to write into a tree that is not the
    // one it lives in and the whole point of that rule is that the production call cannot opt out.
    const OWN = join(dir, BUNDLE)

    const born = spawn(rel, ['--corpus', corpusDir, '--print', '--emit'], dir)
    say('1 una corrida --emit sobre un censo que no existe llega al parto', born.status === EMITTED, `salio ${born.status}`)

    const plain = spawn(rel, ['--corpus', corpusDir, '--print'], dir)
    say(
      '2 sin --emit, un censo que no existe es una NEGATIVA que nombra el parto y no un diagnostico falso',
      plain.status === REFUSED && plain.out.includes('take-census.mjs') && !plain.out.includes('run it from there'),
      `salio ${plain.status}: ${plain.out.trim().slice(0, 90)}`
    )

    const parsed = parseBirth(born.out, born.status)
    say('3 la carga sale entre marcas y cuadra con el digest que la valla imprimio', parsed.ok, parsed.reason)

    const tampered = parseBirth(born.out.replace('"a.txt"', '"c.txt"'), born.status)
    say('4 una carga alterada en el tubo se rechaza por el digest', !tampered.ok && /does not match the digest/.test(tampered.reason))

    say('5 una corrida que no llego al parto no es un nacimiento', !parseBirth('nada', 0).ok)

    const done = takeCensus('probe.mjs', corpusDir, dir, { own: OWN })
    say('6 el censo se escribe una vez y en el sitio que el escaner declaro', done.ok && existsSync(target), done.reason)

    const again = spawn(rel, ['--corpus', corpusDir, '--print'], dir)
    say('7 lo escrito reproduce: la corrida --print dice IDENTICO y sale 0', again.status === 0 && /IDENTICO/.test(again.out), again.out.trim())

    const twice = spawn(rel, ['--corpus', corpusDir, '--print', '--emit'], dir)
    say('8 un segundo parto lo niega la valla, antes de que el escaneo corra', twice.status === REFUSED && /born once/.test(twice.out), `salio ${twice.status}`)

    // 9. THE TOOL'S OWN CONTAINMENT, over a scanner the fence LETS THROUGH. `../escape.json` is not
    // a census this bundle would accept, and the rule that says so lives in another gate; what is
    // being asserted here is that the file holding the write does not depend on that gate having
    // run. The fence admits this birth because nothing exists at the declared path.
    writeFileSync(join(dir, EVIDENCE, 'escape.mjs'), probeSource({ script: "'escape.mjs'", output: "'../escape.json'" }))
    const escaped = takeCensus('escape.mjs', corpusDir, dir, { own: OWN })
    say(
      '9 un censo cuya salida se sale de _evidence/ lo para ESTA herramienta, no la valla',
      !escaped.ok && /outside design\/sol-build\/_evidence/.test(escaped.reason) && !existsSync(join(dir, BUNDLE, '..', 'escape.json')),
      escaped.reason
    )

    say('10 un nombre con separador se rechaza', !scannerOf('../../etc/passwd.mjs').ok)
    say('11 un nombre vacio se rechaza', !scannerOf('').ok)
    say('12 un nombre que no es JavaScript se rechaza', !scannerOf('probe.json').ok)
    say('13 mutante nulo: un nombre llano de escaner se admite', scannerOf('probe.mjs').ok)

    say('14 una salida que ya existe la rechaza la regla, no el sistema de ficheros', !targetOf('_evidence/probe.json', () => true, dir).ok)
    say('15 mutante nulo: la salida declarada, sin fichero delante, se admite', targetOf('_evidence/probe.json', () => false, dir).ok)
    say('16 sin corpus no hay censo, porque un censo es la medida de un arbol', !takeCensus('probe.mjs', undefined, dir, { own: OWN }).ok)

    // 16b to 16d. THE COMMAND LINE ITSELF. Without `--corpus` the scanner named first was
    // skipped and the refusal said no scanner was named, which is a refusal reporting the wrong
    // cause inside the tool written because the fence did that. Found by the executor lens of
    // the closing round of 2026-09-21, and untestable until the parse came out of the main block.
    say('16b sin --corpus, el escaner nombrado primero SIGUE siendo el escaner',
      parseArgs(['probe.mjs']).name === 'probe.mjs' && parseArgs(['probe.mjs']).corpus === undefined)
    say('16c con --corpus delante, el valor del flag no se confunde con el escaner',
      parseArgs(['--corpus', '/tmp/x', 'probe.mjs']).name === 'probe.mjs' &&
        parseArgs(['--corpus', '/tmp/x', 'probe.mjs']).corpus === '/tmp/x')
    say('16d con --corpus detras, lo mismo',
      parseArgs(['probe.mjs', '--corpus', '/tmp/x']).name === 'probe.mjs' &&
        parseArgs(['probe.mjs', '--corpus', '/tmp/x']).corpus === '/tmp/x')

    // 17. THE FLAG IS CONSUMED. `withoutCorpusFlag` exists because `--corpus` left in place was
    // read as a package name by four scanners here on the first run against a real corpus, and a
    // second admission flag is a second chance at exactly that. The probe prints what reached it.
    say(
      '17 ni --print ni --emit llegan al argv del escaner, que es donde cuatro de ellos leen su argumento',
      /^argv:\s*$/m.test(born.out),
      (/^argv:.*$/m.exec(born.out) ?? ['sin linea argv'])[0]
    )

    // ---- THE PROVENANCE LEDGER. Every case below is a finding of the closing round of 2026-09-27.

    // 18. The birth wrote the row, which is the precondition for all of it.
    const led1 = readLedger(dir)
    const inst1 = instrumentOf('probe.mjs', dir)
    say(
      '18 el parto deja fila, y la fila fija el INSTRUMENTO y el censo',
      led1.ok && led1.doc.censuses['probe.json']?.instrument_sha256 === inst1.digest &&
        led1.doc.censuses['probe.json']?.census_sha256 === parsed.sha,
      JSON.stringify(led1.doc.censuses['probe.json'])
    )

    // 19. THE INSTRUMENT IS A CLOSURE. Both lenses that broke the first version broke it here: the
    // digest has to move when a module the scanner IMPORTS moves, because `corpus.mjs` renders every
    // census and `carry-readers.mjs` holds three readers a census is a function of.
    say(
      '19 el instrumento incluye los modulos que el escaner importa, no solo su propio fichero',
      inst1.modules.some((m) => m.rel.endsWith('/corpus.mjs')) && inst1.modules.length >= 2,
      inst1.modules.map((m) => m.rel).join(', ')
    )
    const corpusAt = join(dir, EVIDENCE, 'corpus.mjs')
    const corpusWas = readFileSync(corpusAt, 'utf8')
    writeFileSync(corpusAt, corpusWas + '\n// el renderizador se movio\n')
    const inst2 = instrumentOf('probe.mjs', dir)
    say(
      '19b mover el RENDERIZADOR mueve el digest, que es el caso que salia verde con un hash de un fichero',
      inst2.digest !== inst1.digest,
      `${inst1.digest.slice(0, 12)} -> ${inst2.digest.slice(0, 12)}`
    )
    writeFileSync(corpusAt, corpusWas)
    say('19c mutante nulo: restaurado, el digest vuelve al mismo valor', instrumentOf('probe.mjs', dir).digest === inst1.digest)
    say(
      '19d un modulo que el escaner alcanza y no esta se reporta en vez de digerirse como ausente',
      instrumentOf('probe.mjs', dir, () => "import { x } from './no-existe.mjs'\n", (p) => String(p).endsWith('probe.mjs')).missing.length === 1
    )
    // 19e. THE COMMENT STRIPPER, and it had no case at all until the mutation run of 2026-09-27 removed
    // the stripper and watched the whole suite stay green. Case 19d passes a stub with no comments in it,
    // so it tests the walk and not the stripping. The form that matters is a commented-out import block,
    // whose inner line really does begin at column zero and really does match the anchored expression; a
    // docblock line prefixed with an asterisk never could. This is why the first run of this reader
    // reported two modules of the arrangement missing: it read `carry-readers.mjs`'s own self-test
    // fixtures, which are strings holding synthetic source, as imports of that module.
    const commented = "/*\nimport ghost from './ghost.mjs'\n*/\nexport const x = 1\n"
    say(
      '19e un import dentro de un comentario NO se sigue, que es como dos modulos salieron ausentes',
      instrumentOf('probe.mjs', dir, () => commented, (p) => String(p).endsWith('probe.mjs')).missing.length === 0
    )

    // 20. ADOPTION: one row, no census, and only when the committed bytes reproduce. This is what
    // removes the hand-written ledger, which was the round's sharpest observation about the first
    // version: its three rows HAD to be typed by hand because no act could create them.
    const led2 = readLedger(dir)
    delete led2.doc.censuses['probe.json']
    writeFileSync(join(dir, LEDGER), JSON.stringify(led2.doc, null, 2) + '\n')
    const censusBefore = readFileSync(target, 'utf8')
    const adopted = takeCensus('probe.mjs', corpusDir, dir, { own: OWN, adopt: true })
    say(
      '20 la adopcion escribe la fila de un censo que ya esta, y no toca el censo',
      adopted.ok && adopted.act === 'adoption' && readFileSync(target, 'utf8') === censusBefore &&
        readLedger(dir).doc.censuses['probe.json']?.instrument_sha256 === inst1.digest,
      adopted.reason
    )
    say(
      '20b adoptar dos veces se niega, porque ya esta fijado',
      !takeCensus('probe.mjs', corpusDir, dir, { own: OWN, adopt: true }).ok
    )
    // 20c. THE HALF THAT MAKES ADOPTION HONEST. A row asserted over bytes the instrument no longer
    // produces would be a pin nobody checked, so the act is refused and it names the diff that fixes it.
    const led3 = readLedger(dir)
    delete led3.doc.censuses['probe.json']
    writeFileSync(join(dir, LEDGER), JSON.stringify(led3.doc, null, 2) + '\n')
    writeFileSync(target, JSON.stringify({ seen: ['a-mano.txt'] }, null, 1))
    const adoptStale = takeCensus('probe.mjs', corpusDir, dir, { own: OWN, adopt: true })
    say(
      '20d adoptar un censo que YA NO reproduce se niega, y nombra el git rm mas el parto',
      !adoptStale.ok && /does not reproduce/.test(adoptStale.reason) && /git rm/.test(adoptStale.reason),
      adoptStale.reason?.slice(0, 90)
    )
    writeFileSync(target, censusBefore)
    const readopted = takeCensus('probe.mjs', corpusDir, dir, { own: OWN, adopt: true })
    say('20e mutante nulo: restaurado el censo, la adopcion vuelve a admitirse', readopted.ok, readopted.reason)

    // 21. REPLACING A CENSUS IS A DELETION AND A BIRTH, which is the act that replaced `--rederive`.
    // The row for the deleted census pins nothing, so the birth rewrites it rather than being refused
    // by it, which is the deadlock the first version created in both directions.
    rmSync(target)
    const reborn = takeCensus('probe.mjs', corpusDir, dir, { own: OWN })
    say(
      '21 tras un git rm, el parto vuelve a admitirse y reescribe la fila que ya no fijaba nada',
      reborn.ok && reborn.act === 'birth' && reborn.replacedRow === true && existsSync(target),
      reborn.reason
    )

    // 22. THE LEDGER'S OWN FAILURES. An unparseable ledger stops every write, because a write here
    // rewrites the whole file: the first version treated it as empty, destroyed three rows and a header,
    // exited 0 and committed its own internal flag into the artefact as data.
    const ledgerAt = join(dir, LEDGER)
    const ledgerWas = readFileSync(ledgerAt, 'utf8')
    writeFileSync(ledgerAt, '{ "censuses": { <<<<<<< HEAD')
    const overBroken = takeCensus('probe.mjs', corpusDir, dir, { own: OWN, adopt: true })
    say(
      '22 un ledger que no parsea para el acto, en vez de tratarse como vacio',
      !overBroken.ok && /does not parse/.test(overBroken.reason) && readFileSync(ledgerAt, 'utf8') === '{ "censuses": { <<<<<<< HEAD',
      overBroken.reason?.slice(0, 80)
    )
    rmSync(target)
    const birthOverBroken = takeCensus('probe.mjs', corpusDir, dir, { own: OWN })
    say(
      '22b y tambien para un PARTO, que es como se perdieron tres filas y una cabecera',
      !birthOverBroken.ok && !existsSync(target),
      birthOverBroken.reason?.slice(0, 80)
    )
    writeFileSync(ledgerAt, ledgerWas)
    say('22c mutante nulo: restaurado el ledger, el parto se admite', takeCensus('probe.mjs', corpusDir, dir, { own: OWN }).ok)
    say('22d un ledger ausente no es un ledger ilegible', readLedger(dir, undefined, () => false).ok)
    say('22e un ledger que no es un objeto se rechaza', !readLedger(dir, () => '[]').ok)
    say('22f un censuses que no es un objeto se rechaza', !readLedger(dir, () => '{"censuses": 7}').ok)

    // 23. THE ROW'S SHAPE, checked once. An ABSENT digest compared with `!==` reads as a moved
    // instrument, which is how the first version admitted the destructive write it existed to refuse.
    const good = { scanner: 'probe.mjs', instrument_sha256: 'a'.repeat(64), census_sha256: 'b'.repeat(64), census_bytes: 12 }
    say('23 mutante nulo: una fila completa se admite', rowOf(good).ok)
    say('23b una fila ausente se distingue de una malformada', rowOf(undefined).absent === true && !rowOf(undefined).ok)
    say('23c una fila null se rechaza en vez de lanzar', !rowOf(null).ok && /null/.test(rowOf(null).reason))
    say('23d una fila que es un array se rechaza', !rowOf([]).ok)
    for (const field of ['instrument_sha256', 'census_sha256']) {
      const bad = { ...good }
      delete bad[field]
      say(`23e un ${field} ausente se rechaza, NO se lee como instrumento movido`, !rowOf(bad).ok)
      say(`23f un ${field} que es un numero se rechaza`, !rowOf({ ...good, [field]: 12345 }).ok)
    }
    say('23g una fila sin scanner se rechaza', !rowOf({ ...good, scanner: '' }).ok)
    say('23h un census_bytes que no es un entero positivo se rechaza', !rowOf({ ...good, census_bytes: 0 }).ok)

    // 24. THE TREE THIS TOOL WRITES INTO IS ITS OWN. Run from any tree carrying a copy of the bundle,
    // both writes landed in THAT tree and the run reported success. The frozen corpus is such a tree.
    const elsewhere = takeCensus('probe.mjs', corpusDir, dir, { own: join(dir, 'otra', BUNDLE) })
    say(
      '24 escribir en un arbol que no es el suyo se niega, que es lo que el corpus congelado permitia',
      !elsewhere.ok && /two \r?\ncopies|two copies/.test(elsewhere.reason.replace(/\s+/g, ' ')),
      elsewhere.reason?.slice(0, 90)
    )
    say('24b parseArgs lee --adopt', parseArgs(['probe.mjs', '--corpus', '/tmp/x', '--adopt']).adopt === true)
    say('24c mutante nulo: sin el flag, parseArgs no lo inventa', parseArgs(['probe.mjs', '--corpus', '/tmp/x']).adopt === false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  // The exit is OUTSIDE the try, because `process.exit` in a try skips its finally and the scratch
  // tree would survive every failing run.
  // EXACT, not a margin. At HEAD this was 20 against 20 calls; the first version of the provenance
  // work set 36 against 39 and the closing round of 2026-09-27 disabled three cases in silence. The
  // sibling gate's own case 24 docblock says that slack WAS the defect, so the floor is the count and
  // deleting any case is red.
  const FLOOR = 50
  if (cases < FLOOR) {
    console.error(`\ntake-census --self-test: ${cases} casos, por debajo del suelo declarado de ${FLOOR}`)
    process.exit(1)
  }
  if (failures.length > 0) {
    console.error(`\ntake-census --self-test: FALLA (${failures.length} de ${cases})`)
    process.exit(1)
  }
  console.log(`\ntake-census --self-test: OK (${cases} casos)`)
}

// Guarded, because `takeCensus` and its three rules are exported and this module holds the only
// write in the arrangement. `check-generators-honour-check.mjs` rule 2 imports every module under
// `design/` and `scripts/` and fails one that prints or writes on import.
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else {
    const { corpus, name, adopt } = parseArgs(process.argv.slice(2))

    const done = takeCensus(name, corpus, process.cwd(), { adopt })
    if (!done.ok) {
      console.error(done.reason)
      process.exit(1)
    }
    if (done.act === 'adoption') {
      console.log(`censo ${done.output}: ${done.bytes} bytes sha256:${done.sha}  YA ESTABA, REPRODUCE`)
      console.log(`ledger ${LEDGER}: fila ${done.census}  ESCRITA`)
      console.log(
        `El censo no se ha tocado. Commitea el ledger; a partir de ahi la regla 12 de ` +
          `check-evidence-corpus.mjs lo sujeta, y node ${EVIDENCE}/${name} --corpus <dir> --print dice si ` +
          `todavia reproduce.`
      )
    } else {
      console.log(`censo ${done.output}: ${done.bytes} bytes sha256:${done.sha}  ESCRITO`)
      console.log(`ledger ${LEDGER}: fila ${done.census}  ${done.replacedRow ? 'REESCRITA' : 'ESCRITA'}`)
      console.log(
        `Commitealo en el mismo commit que el escaner. A partir de ahi el fichero ES la medicion, y ` +
          `node ${EVIDENCE}/${name} --corpus <dir> --print dice si todavia reproduce.`
      )
    }
  }
}
