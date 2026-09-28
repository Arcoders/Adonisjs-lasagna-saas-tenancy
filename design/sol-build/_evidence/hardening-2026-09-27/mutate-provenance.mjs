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
    from: "    for (const m of code.matchAll(/(?:^|\\n)\\s*(?:import|export)\\s[^'\";]*?from\\s*['\"](\\.[^'\"]+)['\"]/g)) specs.add(m[1])",
    to: "    void code",
    expect: ['19', '19b'],
  },
  {
    label: 'the instrument reader stops stripping comments, so a docblock becomes an import',
    file: TAKE,
    from: '    const code = stripComments(source)',
    to: '    const code = source',
    // Caught by 19e and NOT by 19d, and the distinction is the finding: 19d passes a stub with no comment
    // in it, so it exercises the walk and never the stripping. 19e was written on 2026-09-27 because this
    // mutant was planted and the whole suite stayed green.
    expect: ['19e'],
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
const restore = () => {
  for (const f of FILES) writeFileSync(f, originals.get(f))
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
    writeFileSync(m.file, src.replace(m.from, m.to))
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
