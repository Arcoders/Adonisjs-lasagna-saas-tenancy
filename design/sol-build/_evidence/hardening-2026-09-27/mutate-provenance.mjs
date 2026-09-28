#!/usr/bin/env node
/**
 * Plants one defect at a time into the census provenance arrangement and asserts the relevant suite goes
 * RED, then restores. A guard nobody has watched fail is not a guard, and this file is the watching.
 *
 * WHY EACH MUTANT IS HERE. Every one is a defect that either shipped in the first version of this work
 * and was found by the closing round of 2026-09-27, or is the branch a lens proved was reachable. The
 * two that matter most are the instrument closure (a digest over the scanner's file alone missed both
 * `_evidence/corpus.mjs`, which renders every census, and `../carry-readers.mjs`, whose readers one
 * census is a function of) and the argv guard on `carry-readers.mjs` (without it, importing that module
 * in a process whose argv carried `--self-test` ran its suite and exited, so the fence's own 59 cases
 * reported success having never run).
 *
 * THE FENCE'S SUITE IS SLOW, about three minutes, because it spawns twelve scanners plus two sibling
 * self-tests per run. Mutants are grouped by the suite that judges them so a run costs what it must and
 * no more.
 *
 * Run: node design/sol-build/_evidence/hardening-2026-09-27/mutate-provenance.mjs [--fast]
 *      --fast runs only the mutants judged by take-census's own suite.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const TAKE = 'design/sol-build/take-census.mjs'
const FENCE = 'design/sol-build/check-evidence-corpus.mjs'
const READERS = 'design/sol-build/carry-readers.mjs'
const FILES = [TAKE, FENCE, READERS]

/** Judged by `take-census.mjs --self-test`, which is fast. */
const FAST = [
  {
    label: 'adoption stops requiring that the census still reproduces',
    file: TAKE,
    from: "    if (run.status !== 0 || !identico) {",
    to: "    if (false) {",
    // A CRASH IS THE CORRECT MANIFESTATION HERE, and the assertion says so rather than naming a case.
    // The guard being removed is the one that checks the IDENTICO match is non-null, so the next line
    // dereferences null and the suite dies. Red is red; what this mutant cannot show is a NAMED case,
    // because no case can run past the throw.
    expectRed: true,
  },
  {
    label: 'adoption also writes the census, so it stops being non-destructive',
    file: TAKE,
    from: "    writeLedger(cwd, ledger.doc)\n    return { ok: true, act: 'adoption'",
    to: "    writeFileSync(resolve(cwd, BUNDLE, identico[1]), '[]')\n    writeLedger(cwd, ledger.doc)\n    return { ok: true, act: 'adoption'",
    expect: ['20'],
  },
  {
    label: 'an unreadable ledger is treated as an empty one',
    file: TAKE,
    from: "    return { ok: false, reason: `${LEDGER} does not parse",
    to: "    return { ok: true, doc: { censuses: {} }, reason: `${LEDGER} does not parse",
    expect: ['22', '22b'],
  },
  {
    label: 'the row shape check admits a missing digest, which reads as a moved instrument',
    file: TAKE,
    from: "    if (!SHA.test(row[field] ?? '')) {",
    to: "    if (false) {",
    expect: ['23e', '23f'],
  },
  {
    label: 'a null row is no longer guarded, so it throws instead of refusing',
    file: TAKE,
    from: "  if (row === null || typeof row !== 'object' || Array.isArray(row)) {",
    to: "  if (false) {",
    // Same shape: the guard IS the null check, so removing it throws inside `rowOf` at the first case
    // that passes null, and the suite dies before printing a label.
    expectRed: true,
  },
  {
    label: 'the tool stops checking that it writes into its own tree',
    file: TAKE,
    from: "  if (resolve(cwd, BUNDLE) !== resolve(own)) {",
    to: "  if (false) {",
    expect: ['24'],
  },
  {
    label: 'the instrument stops following the modules the scanner imports',
    file: TAKE,
    from: "    const specs = new Set(allSpecifiers(source).filter((s) => s.startsWith('.')))",
    to: '    const specs = new Set()',
    expect: ['19', '19b', '19f', '19g', '19h'],
  },
  {
    // THE CLOSURE READER LIVES IN carry-readers.mjs SINCE 2026-09-28, because the one that lived here was
    // strictly weaker than it and missed two supported import forms. Planting in the real reader is what
    // proves the census-level cases are wired to it rather than to a copy.
    label: 'the shared reader stops stripping comments, so a docblock becomes an import',
    file: READERS,
    // THE ANCHOR CARRIES THE SIGNATURE, because the bare line is not unique: all three readers in that
    // file open with it, and without the signature this mutant edited `reExports` and then reported that
    // the census suite had missed a stripper nobody had removed.
    from: 'export function allSpecifiers(source) {\n  const clean = stripComments(source)',
    to: 'export function allSpecifiers(source) {\n  const clean = source',
    expect: ['19e'],
  },
  {
    label: 'the shared reader stops seeing a bare side-effect import, which is the hole of 2026-09-28',
    file: READERS,
    from: "  for (const m of clean.matchAll(/(?:^|\\n)\\s*import\\s*['\"]([^'\"]+)['\"]/g)) out.add(m[1])",
    to: '  void 0',
    expect: ['19f'],
  },
  {
    label: 'the shared reader stops seeing a dynamic import, the other half of that hole',
    file: READERS,
    from: "  for (const m of clean.matchAll(/\\bimport\\s*\\(\\s*['\"]([^'\"]+)['\"]\\s*\\)/g)) out.add(m[1])",
    to: '  void 0',
    expect: ['19g'],
  },
  {
    // ADOPTION BUILDS THE ROW FROM THE FILE, NOT FROM WHAT THE CHILD PRINTED, since 2026-09-28. Two
    // lenses reached the old shape independently: one extra console.log and the act wrote a row pinning
    // bytes nobody had read.
    label: 'adoption stops comparing what the child printed with the census on disk',
    file: TAKE,
    from: '    if (sha !== identico[3] || bytes.length !== Number(identico[2])) {',
    to: '    if (false) {',
    // NOT the line that builds the row. With this comparison in place, building the row from the printed
    // digest is equivalent code and that mutant was green for the right reason; the guard is the
    // comparison, so the guard is what gets removed.
    expect: ['20f'],
  },
  {
    label: 'a row whose instrument is malformed stops being shape-checked, so the gate throws',
    file: TAKE,
    from: '  if (!Array.isArray(row.instrument)) {',
    to: '  if (false) {',
    // A CRASH IS THE CORRECT MANIFESTATION, as for the other null guards here: the guard is what stops the
    // loop below iterating something that is not an array, so removing it throws rather than failing a
    // named case. That the gate CRASHES instead of reporting is the whole reason the guard exists.
    expectRed: true,
  },
  {
    label: 'a field rule 12 checks loses its repair, so a red cannot be cleared',
    file: TAKE,
    from: '      already.row.census_bytes === bytes.length &&\n      already.row.scanner === name',
    to: '      true',
    expect: ['20c'],
  },
  {
    label: 'a birth stops replacing the stale row of a census that was deleted',
    file: TAKE,
    from: '  const stale = existing[census] !== undefined',
    to: '  const stale = existing[census] !== undefined\n  if (stale) return { ok: false, reason: "refused" }',
    expect: ['21'],
  },
]

/** Judged by `check-evidence-corpus.mjs --self-test`, which is slow. */
const SLOW = [
  {
    label: 'rule 12 wired back after the continue, where no cheap case reaches it',
    file: FENCE,
    from: "    const declared = declarationOf(source)\n\n    // RULE 12, HERE AND NOT BESIDE THE CENSUS FLOOR",
    to: "    const declared = declarationOf(source)\n    if (!run) continue\n\n    // RULE 12, HERE AND NOT BESIDE THE CENSUS FLOOR",
    expect: ['12', '12b', '12c'],
  },
  {
    label: 'rule 12 stops comparing the instrument digest',
    file: FENCE,
    from: '  if (row.instrument_sha256 !== instrument.digest) {',
    to: '  if (false) {',
    expect: ['12', '12b', '12c'],
  },
  {
    label: 'rule 12 stops comparing the census bytes',
    file: FENCE,
    from: '  if (row.census_sha256 !== censusSha) {',
    to: '  if (false) {',
    expect: ['12d'],
  },
  {
    label: "rule 12 stops reading the row's scanner name",
    file: FENCE,
    from: '  if (row.scanner !== name) {',
    to: '  if (false) {',
    expect: ['12i'],
  },
  {
    label: 'rule 12 stops reading the row byte count',
    file: FENCE,
    from: '  if (row.census_bytes !== censusBytes) {',
    to: '  if (false) {',
    expect: ['12j'],
  },
  {
    label: 'rule 13 stops watching the writer',
    file: FENCE,
    from: '    if (failed) violations.push(failed)\n    else writerTested = true',
    to: '    void failed',
    // NOT 13c, and the distinction is worth keeping: 13c deletes the writer entirely, which trips a
    // different branch that this mutant leaves intact, so it correctly stays green. What catches this one
    // is 13 and 13b, plus the null mutant 12z, which asserts the real tree reports its writer tested.
    expect: ['13', '13b', '12z'],
  },
  {
    // THE SILENT GREEN. Without the guard, importing carry-readers.mjs in a process whose argv carries
    // `--self-test` runs its suite and exits 0, so the fence reports success having run nothing. The
    // assertion is not on a case label: it is that the suite printed a verdict at all.
    label: "carry-readers loses its import.meta.main guard, so the fence's suite exits 0 having run nothing",
    file: READERS,
    from: "if (import.meta.main && process.argv.includes('--self-test')) {",
    to: "if (process.argv.includes('--self-test')) {",
    expectNoVerdict: true,
  },
]

const originals = new Map(FILES.map((f) => [f, readFileSync(f, 'utf8')]))

/**
 * Puts back exactly what this script planted, and REFUSES if the file on disk is not that.
 *
 * WHY, MEASURED ON 2026-09-28 BY LOSING WORK TO IT. This script is a writer: it captures three files at
 * start and writes them back at the end. A run takes about twenty minutes because seven of its mutants
 * are judged by a suite that spawns twelve scanners, and during one of those runs the tree was edited.
 * The restore then put the twenty-minute-old capture over four edits, and the only reason it was noticed
 * is that the digests were compared by hand afterwards. A blind restore is an overwrite wearing the word
 * "restore", which is the same shape this whole commit is about one level down: a write that reports
 * success while destroying a measurement.
 *
 * So the file has to hold what this script last wrote to it. If it does not, somebody else did, and the
 * right answer is to stop and say which file rather than to guess whose bytes matter more.
 */
const planted = new Map()
const restore = () => {
  const foreign = []
  for (const f of FILES) {
    const expected = planted.get(f)
    if (expected !== undefined && readFileSync(f, 'utf8') !== expected) foreign.push(f)
  }
  if (foreign.length > 0) {
    console.error(
      `\n${foreign.join(', ')} changed while this run held ${foreign.length === 1 ? 'it' : 'them'}, so what ` +
        `is on disk is not what this script planted and restoring would overwrite somebody else's work. ` +
        `Nothing is written. The captured originals are the ones from the start of this run; recover from ` +
        `git, or re-run this script when the tree is still.`
    )
    process.exit(2)
  }
  for (const f of FILES) writeFileSync(f, originals.get(f))
  planted.clear()
}

function run(script) {
  try {
    return { status: 0, out: execFileSync(process.execPath, [script, '--self-test'], { encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }) }
  } catch (e) {
    return { status: e.status ?? -1, out: (e.stdout ?? '') + (e.stderr ?? '') }
  }
}

const VERDICT = { [TAKE]: /take-census --self-test:/, [FENCE]: /check-evidence-corpus --self-test:/ }

function judge(mutants, script, label) {
  console.log(`\n=== ${label} (${mutants.length} mutantes, juez: ${script}) ===`)
  const base = run(script)
  if (base.status !== 0 || !VERDICT[script].test(base.out)) {
    console.error(`mutante nulo ROJO o sin veredicto, asi que nada de lo de abajo significa algo`)
    return mutants.length
  }
  console.log(`mutante nulo: VERDE, y la corrida imprimio su veredicto`)

  let alive = 0
  for (const m of mutants) {
    const src = originals.get(m.file)
    if (!src.includes(m.from)) {
      console.log(`SIN PLANTAR  ${m.label}  (el texto ancla no esta)`)
      alive++
      continue
    }
    const mutated = src.replace(m.from, m.to)
    writeFileSync(m.file, mutated)
    planted.set(m.file, mutated)
    const r = run(script)
    restore()

    if (m.expectRed) {
      const ok = r.status !== 0
      console.log(`${ok ? 'ok  ' : 'FALLA'}  ${m.label}`)
      console.log(`        salio ${r.status} (un guard de nulidad quitado solo puede manifestarse como excepcion)`)
      if (!ok) alive++
      continue
    }

    if (m.expectNoVerdict) {
      const printed = VERDICT[script].test(r.out)
      const ok = !printed
      console.log(`${ok ? 'ok  ' : 'FALLA'}  ${m.label}`)
      console.log(`        salio ${r.status}, imprimio veredicto: ${printed ? 'SI (el mutante vive)' : 'NO (visible)'}`)
      if (!ok) alive++
      continue
    }

    const failed = [...r.out.matchAll(/^FALLA\s+(\S+)/gm)].map((x) => x[1])
    const caught = m.expect.every((e) => failed.includes(e))
    const ok = r.status !== 0 && caught
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${m.label}`)
    console.log(`        salio ${r.status}, casos rojos: ${failed.join(', ') || 'ninguno'} (esperaba ${m.expect.join(', ')})`)
    if (!ok) alive++
  }
  return alive
}

const fastOnly = process.argv.includes('--fast')
let alive = judge(FAST, TAKE, 'la herramienta')
if (!fastOnly) alive += judge(SLOW, FENCE, 'la valla')

restore()
const after = run(TAKE)
console.log(`\nrestaurado: ${after.status === 0 ? 'VERDE' : 'ROJO'}`)
if (alive > 0 || after.status !== 0) {
  console.error(`\n${alive} mutantes vivos`)
  process.exit(1)
}
console.log(`\ntodos los mutantes muertos (${fastOnly ? FAST.length : FAST.length + SLOW.length})`)
