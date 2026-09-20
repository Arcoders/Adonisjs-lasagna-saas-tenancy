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
 * WHAT IT CHECKS, AND WHY THE LAST RULE IS THE ONE THAT MATTERS. Rules 1 to 5 read source: a
 * scanner declares itself, its kind is one of the three, a corpus reader names its roots and
 * asserts a floor, a historical one names the committed file that IS its answer. Rule 6 RUNS each
 * one with no corpus and asserts the refusal, because a scan proves what a call site says and
 * never what it means: a declaration with the call commented out passes every source rule and
 * changes nothing about what happens when a person types the command.
 *
 * WHAT IT CANNOT TELL. Whether a corpus someone names is the right one, and whether a measurement
 * committed beside a scanner was ever produced by it. The dated subdirectories are out of subject
 * on purpose: they are runs, not scanners, and each belongs to the record that cites it.
 *
 * Run:    node design/sol-build/check-evidence-corpus.mjs
 * Test:   node design/sol-build/check-evidence-corpus.mjs --self-test
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync, statSync } from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const HERE = dirname(fileURLToPath(import.meta.url))
const EVIDENCE = join(HERE, '_evidence')
const KINDS = ['CORPUS', 'COMMITTED', 'HISTORICAL']
const REFUSED = 2
const NO_SUBJECT = 3

/** The scanners this gate is about: `.mjs` files directly in `_evidence/`, never the module itself. */
export function scanners(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.mjs') && e.name !== 'corpus.mjs')
    .map((e) => e.name)
    .sort()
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
  const output = /output:\s*'([^']+)'/.exec(body)
  return {
    script: script?.[1],
    kind: kind?.[1],
    reads: reads ? [...reads[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : undefined,
    output: output?.[1],
    imports: /from '\.\/corpus\.mjs'/.test(source),
    floors: (source.match(/assertWalked\(/g) ?? []).length,
  }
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

  if (d.kind === 'HISTORICAL') {
    if (!d.output) v.push(`${name}: declares HISTORICAL and names no committed output to read instead`)
    else if (!bundleHas(d.output)) v.push(`${name}: declares output ${d.output}, which is not in this bundle`)
  }

  if (d.kind === 'COMMITTED' && d.reads && d.reads.length > 0) {
    v.push(`${name}: declares COMMITTED and also names corpus roots, which is two answers to one question`)
  }
  return v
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
export function floorIsReal(dir, name, reads, cwd) {
  const corpus = mkdtempSync(join(tmpdir(), 'evidence-empty-corpus-'))
  try {
    for (const root of reads) {
      const at = join(corpus, root)
      // A declared root can be a file (`eslint.config.js`), and an empty file is the empty case
      // for it exactly as an empty directory is for a tree.
      if (/\.[a-z]+$/.test(root)) {
        mkdirSync(dirname(at), { recursive: true })
        writeFileSync(at, '')
      } else {
        mkdirSync(at, { recursive: true })
      }
    }
    let status
    const env = { ...process.env }
    delete env.SOL_EVIDENCE_CORPUS
    try {
      execFileSync(process.execPath, [join(dir, name), '--corpus', corpus], {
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

/** The whole judgement for one `_evidence/` directory, run from `cwd` (the repository root). */
export function inspect(dir, { run = true, cwd = join(dir, '..', '..', '..') } = {}) {
  const names = scanners(dir)
  const violations = []
  if (names.length === 0) {
    return { violations: [`${dir}: holds no scanner, so this gate checked nothing`], scanners: 0, ran: 0 }
  }
  const bundleHas = (rel) => existsSync(join(dir, basename(rel)))
  let ran = 0
  for (const name of names) {
    const source = readFileSync(join(dir, name), 'utf8')
    const found = lint(name, source, bundleHas)
    violations.push(...found)
    if (!run || found.length > 0) continue
    const declared = declarationOf(source)
    const failed = behaviour(dir, name, declared?.kind, cwd)
    ran++
    if (failed) violations.push(failed)
    if (declared?.kind === 'CORPUS' && (declared.reads ?? []).length > 0) {
      const inert = floorIsReal(dir, name, declared.reads, cwd)
      if (inert) violations.push(inert)
    }
  }
  return { violations, scanners: names.length, ran }
}

/**
 * Every file under a tree, with its size, at any depth.
 *
 * The first version listed the top-level `.json` of `_evidence/` only, which the closing round of
 * 2026-09-20 walked straight past: a planted scanner declaring `COMMITTED` rewrote
 * `_evidence/wave-0-baseline/closing-round.json` and `DEMAND-COVERAGE.md` and the gate exited 0.
 * A tripwire that covers one directory level is a tripwire around one directory level.
 */
function fingerprint(dir) {
  const out = []
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name)
      if (entry.isDirectory()) walk(full)
      else out.push(`${full.slice(dir.length)}:${statSync(full).size}`)
    }
  }
  if (existsSync(dir)) walk(dir)
  return out.sort().join('|')
}

function selfTest() {
  const failures = []
  const root = mkdtempSync(join(tmpdir(), 'check-evidence-corpus-'))
  const say = (label, ok) => {
    if (!ok) failures.push(label)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}`)
  }

  const make = (name, mutate) => {
    const dir = join(root, name, 'design', 'sol-build', '_evidence')
    cpSync(EVIDENCE, dir, { recursive: true })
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

  rmSync(root, { recursive: true, force: true })

  if (failures.length > 0) {
    console.error(`\ncheck-evidence-corpus --self-test: FALLA (${failures.length} de 12)`)
    process.exit(1)
  }
  console.log('\ncheck-evidence-corpus --self-test: OK (12 casos)')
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
    const before = fingerprint(bundleCopy)
    const r = inspect(evidenceCopy, { cwd: scratch })
    const after = fingerprint(bundleCopy)
    const realAfter = fingerprint(HERE)
    rmSync(scratch, { recursive: true, force: true })

    console.log(`scanners: ${r.scanners}   ejecutados sin corpus: ${r.ran}`)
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
