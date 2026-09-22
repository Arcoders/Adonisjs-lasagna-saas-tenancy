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

const HERE = dirname(fileURLToPath(import.meta.url))
const BUNDLE = 'design/sol-build'
const EVIDENCE = `${BUNDLE}/_evidence`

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

/** The whole job for one scanner, as a verdict. Exported so the self-test runs the real thing. */
export function takeCensus(name, corpus, cwd = process.cwd()) {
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
  const run = spawn(named.rel, ['--corpus', corpus, '--print', '--emit'], cwd)
  const birth = parseBirth(run.out, run.status)
  if (!birth.ok) return { ok: false, reason: `${name}: ${birth.reason}\n${run.out.trim()}` }
  const target = targetOf(birth.output, existsSync, cwd)
  if (!target.ok) return { ok: false, reason: `${name}: ${target.reason}` }
  writeFileSync(target.path, birth.payload)
  return { ok: true, output: birth.output, bytes: birth.bytes, sha: birth.sha, path: target.path }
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

    const done = takeCensus('probe.mjs', corpusDir, dir)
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
    const escaped = takeCensus('escape.mjs', corpusDir, dir)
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
    say('16 sin corpus no hay censo, porque un censo es la medida de un arbol', !takeCensus('probe.mjs', undefined, dir).ok)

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
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  // The exit is OUTSIDE the try, because `process.exit` in a try skips its finally and the scratch
  // tree would survive every failing run.
  const FLOOR = 20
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
    const { corpus, name } = parseArgs(process.argv.slice(2))

    const done = takeCensus(name, corpus)
    if (!done.ok) {
      console.error(done.reason)
      process.exit(1)
    }
    console.log(`censo ${done.output}: ${done.bytes} bytes sha256:${done.sha}  ESCRITO`)
    console.log(
      `Commitealo en el mismo commit que el escaner. A partir de ahi el fichero ES la medicion, y ` +
        `node ${EVIDENCE}/${name} --corpus <dir> --print dice si todavia reproduce.`
    )
  }
}
