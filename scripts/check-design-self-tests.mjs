#!/usr/bin/env node
/**
 * Every self-test the `design/` bundles ship is RUN, and its suite is required to have run.
 *
 * ## THE HOLE THIS CLOSES, AND IT IS THE SECOND HALF OF A FINDING ALREADY WRITTEN DOWN
 *
 * The wave 8 close measured that nothing in the cadence runs a guard's own `--self-test`, and
 * `check-record-closing-round.mjs` had then been failing 29 of its 37 cases for three days with its
 * real run green throughout. `scripts/check.mjs --guard-self-tests` answers that for the guard
 * register. It cannot answer it for `design/`, by construction and not by omission: it walks
 * `guards.register.mjs`, whose rows are files in `scripts/`, so no design bundle's suite is reached
 * by any command this repository runs.
 *
 * **MEASURED 2026-12-11 AND THIS IS WHY THE GATE EXISTS.** Running the design suites by hand found
 * `build-carry-manifest.mjs --self-test` failing 2 of 139, and both failures were of the same shape
 * the wave 8 close named: a case reading real committed data and asserting a number a later wave
 * moved. One pinned `anchor-debt.json` at a floor of 28 paths while that ledger only SHRINKS, so it
 * went red precisely BECAUSE the anchor work progressed. The other held `ABI_RIGOR_SURFACE` equal to
 * the rigor globs of `eslint.config.js`, whose subject is every package's `src` and not sol's alone,
 * so the AI satellite's `src/runtime/` read as drift.
 *
 * ## AND EIGHT SUITES HAD NEVER BEEN SPAWNED BY ANYTHING AT ALL
 *
 * The first pass at this measurement ran seventeen modules, chosen by reading the documents. A scan
 * for the modules that actually READ the flag returns twenty five, so eight carried a `--self-test`
 * that nothing had ever run: `carry-apply.mjs`, `satellite-carry-apply.mjs`,
 * `check-generators-honour-check.mjs`, `ai-carry-apply.mjs`, `ai-carry-census.mjs`, `ai-move.mjs`,
 * `ai-renames.mjs` and one under `_evidence/`. All seven of the first group passed, which is the
 * good outcome and not the interesting one: the point is that nothing could have told anybody if
 * they had not. So the subject here is DERIVED by scanning for the flag rather than listed from the
 * documents, which is the mistake `check-tick-fanout-derived.mjs` was found making in wave 9, where
 * a rule's real corpus was a list of seven named files it never opened.
 *
 * ## WHAT IS DELIBERATELY NOT SPAWNED, AND THE LEAK THAT FORCED THE RULE
 *
 * A module under `design/sol-build/_evidence/` is NOT spawned, and the exclusion is derived from the
 * path rather than written as a name. Those are mutation campaigns, run by hand against a corpus,
 * and `mutate-provenance.mjs` is the one that reads the flag. Spawning it cost a damaged tree the
 * hour this gate was written: its `--self-test` plants into the REAL tracked
 * `design/sol-build/check-evidence-corpus.mjs`, it ran past 420 seconds, and when it was stopped it
 * had left rule 12's comparison replaced by `if (false)`, so the rule that pins every census to the
 * instrument that produced it was disabled in the worktree with every gate that reads the tree
 * green. That is the rule about a planting gate and an edit not overlapping, met from the one side
 * nobody had met it from: a planting campaign spawned BY a gate. They are reported here, by name and
 * with their count, so the exclusion is visible rather than silent.
 *
 * ## AN EXIT CODE IS NOT A SUITE, WHICH THIS BUNDLE HAS PAID FOR TWICE
 *
 * Rules 11 and 13 of `check-evidence-corpus.mjs` took "the source contains the string `--self-test`"
 * plus "the child exited 0" as proof a suite had run, and a closing round deleted a module's whole
 * `if (import.meta.main)` block and watched every gate stay green. So rule 3 here reads each run's
 * OUTPUT and requires at least the declared floor of case evidence. The shapes differ across the
 * bundles, deliberately not normalised, so the counter takes the larger of the case verdict lines it
 * can see and any number a summary line declares.
 *
 * ## WHAT THIS GATE DOES NOT HOLD, said plainly
 *
 * The floors are a ratchet in one direction only: a suite that SHRINKS below its floor is red, and a
 * suite that grows is green without the floor moving, so the numbers here go stale upward and the
 * register row carries no promise that they are today's. That is a weaker mechanism than the stamp
 * `check-api-report.mjs` writes, and it is weaker on purpose, because a stamp per design module is a
 * second ledger to keep and the defect it would catch is a suite quietly losing cases, which the
 * floor already catches.
 *
 * Wave 10. Ships `--self-test`.
 */

import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = resolve(import.meta.dirname, '..')

/**
 * A module READS the flag when it branches on it, and merely MENTIONING it is the false green this
 * predicate exists to refuse: twenty three files under `design/` name `--self-test` in prose or in a
 * repair recipe, and spawning one of those would exit 0 having run nothing.
 */
const READS_FLAG =
  /argv(?:\.includes\(|\[)\s*['"]--self-test['"]|includes\(['"]--self-test['"]\)/

/** Derived, not listed: a campaign lives under the fence and is run by hand against a corpus. */
export const isCampaign = (path) => path.replace(/\\/g, '/').includes('/_evidence/')

/**
 * The declared census, with each row's floor MEASURED on 2026-12-11 rather than copied from a
 * document: `CLAUDE.md` carried three of these numbers wrong at the time this landed, which is the
 * reason a row's hand-written count is read for its argument and the suite is run for its number.
 */
export const DESIGN_SUITES = [
  { file: 'design/check-inputs-adjudicated.mjs', floor: 24 },
  { file: 'design/ai-rebuild/ai-carry-apply.mjs', floor: 61 },
  { file: 'design/ai-rebuild/ai-carry-census.mjs', floor: 17 },
  { file: 'design/ai-rebuild/ai-move.mjs', floor: 55 },
  { file: 'design/ai-rebuild/ai-renames.mjs', floor: 10 },
  { file: 'design/ai-rebuild/build-location-anchors.mjs', floor: 47 },
  { file: 'design/ai-rebuild/build-wave0-census.mjs', floor: 25 },
  { file: 'design/sol-build/build-abi-partition.mjs', floor: 11 },
  { file: 'design/sol-build/build-carry-manifest.mjs', floor: 139 },
  { file: 'design/sol-build/build-demand-coverage.mjs', floor: 20 },
  { file: 'design/sol-build/build-invariants.mjs', floor: 12 },
  { file: 'design/sol-build/carry-apply.mjs', floor: 21 },
  { file: 'design/sol-build/carry-readers.mjs', floor: 40 },
  { file: 'design/sol-build/check-anchors.mjs', floor: 46 },
  { file: 'design/sol-build/check-crossrefs.mjs', floor: 29 },
  { file: 'design/sol-build/check-evidence-corpus.mjs', floor: 59 },
  { file: 'design/sol-build/check-generators-honour-check.mjs', floor: 17 },
  { file: 'design/sol-build/check-invariant-ids.mjs', floor: 13 },
  { file: 'design/sol-build/check-isthmus-pillar.mjs', floor: 18 },
  { file: 'design/sol-build/check-readme-counts.mjs', floor: 15 },
  { file: 'design/sol-build/check-record-closing-round.mjs', floor: 40 },
  { file: 'design/sol-build/demand-readers.mjs', floor: 34 },
  { file: 'design/sol-build/satellite-carry-apply.mjs', floor: 22 },
  { file: 'design/sol-build/take-census.mjs', floor: 66 },
]

/** Every `.mjs` under a directory, skipping nothing, because the subject is the whole bundle. */
export function walkMjs(dir, read = readdirSync, stat = statSync, out = []) {
  for (const name of read(dir)) {
    const p = join(dir, name)
    if (stat(p).isDirectory()) {
      if (name === 'node_modules' || name === '.git') continue
      walkMjs(p, read, stat, out)
    } else if (name.endsWith('.mjs')) out.push(p)
  }
  return out
}

/** The modules that read the flag, split into the ones this gate runs and the campaigns it reports. */
export function discover(files, readText) {
  const suites = []
  const campaigns = []
  for (const file of files) {
    if (!READS_FLAG.test(readText(file))) continue
    const rel = file.replace(/\\/g, '/').replace(/^.*?(design\/)/, '$1')
    ;(isCampaign(rel) ? campaigns : suites).push(rel)
  }
  return { suites: suites.sort(), campaigns: campaigns.sort() }
}

/**
 * Rule 1, both directions. A module that GAINS a self-test has to be declared, so the subject cannot
 * grow in silence, and a declared module that stopped reading the flag or was deleted is red, which
 * is the direction a scan alone cannot see.
 */
export function censusViolations(discovered, declared) {
  const v = []
  const declaredFiles = declared.map((r) => r.file)
  for (const file of discovered) {
    if (!declaredFiles.includes(file)) {
      v.push(
        `rule 1, \`${file}\` reads --self-test and no row here declares it, so its suite is run by ` +
          'nothing. Add a row with a floor measured by running it, which is how the eight suites ' +
          'nobody had ever spawned were found'
      )
    }
  }
  for (const file of declaredFiles) {
    if (!discovered.includes(file)) {
      v.push(
        `rule 1, \`${file}\` is declared here and does not read --self-test today. Either the suite ` +
          'was removed, which is the deletion a closing round of 2026-09-28 watched pass every ' +
          'gate, or the module moved and this row moves with it'
      )
    }
  }
  return v
}

/**
 * Rule 3's counter. The bundles print their suites in five different shapes and normalising them
 * would be an edit to fourteen files to serve this gate, so the counter reads all of them and takes
 * the larger of what it can see: the case verdict lines, and any count a summary line declares.
 */
export function countCases(text) {
  const lines = String(text).split('\n')
  const verdicts = lines.filter((l) => /^(ok|FALLA|FAIL|no ok)\b/i.test(l.trim())).length
  let declared = 0
  const patterns = [
    /(\d+)\s*\/\s*\d+\s+cases?\s+passed/gi,
    /\((\d+)\s+casos?\)/gi,
    /:\s*(\d+)\s+case\(s\)/gi,
    /:\s*(\d+)\s+cases?\b/gi,
    /casos:\s*(\d+)/gi,
  ]
  for (const re of patterns) {
    for (const m of String(text).matchAll(re)) declared = Math.max(declared, Number(m[1]))
  }
  return Math.max(verdicts, declared)
}

/** Rules 2 and 3 over one run's result. */
export function runViolations(row, result) {
  const v = []
  if (result.code !== 0) {
    v.push(
      `rule 2, \`${row.file} --self-test\` exited ${result.code}. A design bundle's suite is red and ` +
        'no command in this repository was running it, which is the whole subject of this gate'
    )
    return v
  }
  const cases = countCases(result.out)
  if (cases < row.floor) {
    v.push(
      `rule 3, \`${row.file} --self-test\` exited 0 and its output shows ${cases} case(s) against a ` +
        `declared floor of ${row.floor}. An exit code is not a suite: rules 11 and 13 of ` +
        'check-evidence-corpus.mjs read a child exit as proof a suite had run, and a closing round ' +
        "deleted a module's whole `if (import.meta.main)` block with every gate green"
    )
  }
  return v
}

const spawnSuite = (file) => {
  try {
    const out = execFileSync(process.execPath, [join(ROOT, file), '--self-test'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    })
    return { code: 0, out }
  } catch (error) {
    return { code: error.status ?? -1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }
  }
}

function selfTest() {
  let failures = 0
  let cases = 0
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures++
    console.log(`${ok ? 'ok   ' : 'FALLA'} ${label}${detail ? `  (${detail})` : ''}`)
  }

  // Rule 1, both directions, over patched data.
  const declared = [{ file: 'design/a.mjs', floor: 3 }]
  say('1  un modulo descubierto que ninguna fila declara es rojo', censusViolations(['design/a.mjs', 'design/b.mjs'], declared).length === 1)
  say('2  una fila cuyo modulo ya no lee el flag es rojo', censusViolations([], declared).length === 1)
  say('3  mutante nulo: el conjunto exacto en los dos sentidos pasa', censusViolations(['design/a.mjs'], declared).length === 0)
  say('4  el mensaje de la direccion que falta nombra el fichero', censusViolations(['design/z.mjs'], declared).some((m) => m.includes('design/z.mjs')))

  // The campaign split is derived from the path, never from a name.
  say('5  un modulo bajo _evidence/ es campana y no suite', isCampaign('design/sol-build/_evidence/x/mutate-provenance.mjs'))
  say('6  un modulo fuera de _evidence/ no es campana', !isCampaign('design/sol-build/take-census.mjs'))
  const fakeFiles = ['design/g.mjs', 'design/_evidence/m.mjs', 'design/prose.mjs']
  const fakeRead = (f) =>
    f.endsWith('prose.mjs')
      ? '// run it with --self-test when you change it'
      : "if (process.argv.includes('--self-test')) selfTest()"
  const found = discover(fakeFiles, fakeRead)
  say('7  el descubrimiento separa suite de campana', found.suites.length === 1 && found.campaigns.length === 1, JSON.stringify(found))
  say('8  un fichero que solo MENCIONA el flag no es sujeto, que es el falso verde de rule 11', !found.suites.includes('design/prose.mjs') && !found.campaigns.includes('design/prose.mjs'))

  // Rule 3's counter over the five real output shapes, each copied from a real run.
  say('9  cuenta "OK (139 casos)"', countCases('build-carry-manifest --self-test: OK (139 casos)') === 139)
  say('10 cuenta "25/25 cases passed"', countCases('build-wave0-census self-test: 25/25 cases passed') === 25)
  say('11 cuenta "22 case(s), 0 failure(s)"', countCases('satellite-carry-apply --self-test: 22 case(s), 0 failure(s)') === 22)
  say('12 cuenta "self-test: 21 cases"', countCases('carry-apply self-test: 21 cases') === 21)
  say('13 cuenta "casos: 14   fallos: 0"', countCases('casos: 14   fallos: 0') === 14)
  say('14 cuenta lineas de veredicto cuando no hay resumen', countCases('ok    uno\nok    dos\nFALLA tres\nalgo mas') === 3)
  say('15 toma el MAYOR de lineas y resumen, no el primero que encuentra', countCases('ok  a\nok  b\nOK (9 casos)') === 9)
  say('16 una salida sin nada que contar da cero, que es el sujeto de rule 3', countCases('listo') === 0)

  // Rules 2 and 3.
  const row = { file: 'design/x.mjs', floor: 5 }
  say('17 un exit distinto de 0 es rojo y lo dice', runViolations(row, { code: 1, out: '' }).some((m) => m.includes('rule 2')))
  say('18 exit 0 con casos POR DEBAJO del suelo es rojo, que es "un exit no es una suite"', runViolations(row, { code: 0, out: 'OK (4 casos)' }).some((m) => m.includes('rule 3')))
  say('19 exit 0 justo EN el suelo pasa', runViolations(row, { code: 0, out: 'OK (5 casos)' }).length === 0)
  say('20 exit 0 por encima del suelo pasa, porque el ratchet solo mira hacia abajo', runViolations(row, { code: 0, out: 'OK (500 casos)' }).length === 0)
  say('21 exit 0 con salida VACIA es rojo, que es el caso que un exit code no distingue', runViolations(row, { code: 0, out: '' }).some((m) => m.includes('rule 3')))
  say('22 un exit distinto de 0 no se juzga tambien por el suelo, para que el mensaje sea uno', runViolations(row, { code: 2, out: '' }).length === 1)

  // THE LAST CASE IS THE REAL TREE, which is the only one that can tell this gate has a subject.
  if (existsSync(join(ROOT, 'design'))) {
    const real = discover(walkMjs(join(ROOT, 'design')), (f) => readFileSync(f, 'utf8'))
    say(
      '23 el arbol real: el censo declarado es exactamente lo que el escaneo encuentra',
      censusViolations(real.suites, DESIGN_SUITES).length === 0,
      `${real.suites.length} suite(s), ${real.campaigns.length} campana(s)`
    )
    say('24 el arbol real tiene al menos una campana, asi que la exclusion tiene sujeto', real.campaigns.length > 0)
  }

  console.log(
    `\ncheck-design-self-tests --self-test: ${failures === 0 ? 'OK' : 'FALLA'} (${cases} caso(s), ${failures} fallo(s))`
  )
  process.exit(failures === 0 ? 0 : 1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()

  const { suites, campaigns } = discover(walkMjs(join(ROOT, 'design')), (f) => readFileSync(f, 'utf8'))
  const violations = censusViolations(suites, DESIGN_SUITES)

  let totalCases = 0
  for (const row of DESIGN_SUITES) {
    if (!existsSync(join(ROOT, row.file))) continue
    const result = spawnSuite(row.file)
    const v = runViolations(row, result)
    violations.push(...v)
    const cases = countCases(result.out)
    totalCases += cases
    console.log(`  ${v.length === 0 ? 'ok  ' : 'RED '} ${row.file}  ${cases} case(s), floor ${row.floor}`)
  }

  for (const c of campaigns) {
    console.log(`  not spawned  ${c}  (a campaign under the fence: it plants into the real tree)`)
  }

  if (violations.length > 0) {
    console.error(`\ncheck-design-self-tests: ${violations.length} violation(s):`)
    for (const v of violations) console.error(`  - ${v}`)
    process.exit(1)
  }

  console.log(
    `\ncheck-design-self-tests: OK (${DESIGN_SUITES.length} design suite(s) run, ${totalCases} case(s) ` +
      `over their declared floors, ${campaigns.length} campaign(s) reported and not spawned)`
  )
}
