#!/usr/bin/env node
/**
 * The guard register's runner: every guard this repository has, every guard it does not have yet,
 * and the wave that brings each missing one back. The rows are in `guards.register.mjs`.
 *
 * WHY THIS IS A REGISTER AND NOT A LIST, MEASURED. The monorepo sol replaces dispatches
 * `npm run check` over a hard-coded array of 66 filenames, each spawned inside a `try` whose
 * `catch` only counts a failure. Four independent readers of
 * `DECISION-2026-09-19-greenfield-execution.md` found the same consequence separately: an executor
 * who lands wave 1 and runs the per-item gate gets 61 module-not-found failures on the first item
 * of the first wave, and the only repair available on the spot is to DELETE the missing names.
 * After that the gate prints that all guards passed over a corpus that has lost the ones whose
 * declared subject is the code wave 2 is about to carry.
 *
 * WHAT THE CLOSING ROUND OF 2026-09-20 FOUND IN THE FIRST VERSION OF THIS, AND IT WAS THE SAME
 * DEFECT IN THREE PLACES.
 *   1. A guard left the running set with a ONE-WORD state change and a sentence, and both the run
 *      and this file's own self-test stayed green. `deferred` required only that the file exist.
 *      The demoted guard's stated reason was false and nothing read it. So `deferred` is gone:
 *      `cadence` runs here too and must pass, and `awaiting-subject` is RUN and pinned RED, which
 *      makes it a debt that can only shrink rather than a place to park a failure.
 *   2. A `tool` row was an unchecked way out for the same reason, so a `tool` row may not be named
 *      like a guard unless it is this runner itself.
 *   3. The self-test asserted `lint()` and `dispatch()` as functions and never spawned this script,
 *      so both non-zero exits could be deleted with all nine cases green. That is verbatim the
 *      defect wave 0's closing round removed from `check-api-entry-coverage.mjs` and
 *      `check-api-report.mjs`, reappearing in the file that runs them. Every case below that can
 *      spawn, spawns.
 *
 * WHAT IT STILL CANNOT TELL, and a maintainer will meet this. It judges a guard by its exit code,
 * so a guard rewritten to print its failure and exit 0, or truncated to an empty file, is counted
 * as passing. Nothing here can read a guard's meaning. What covers that is each guard's own
 * `--self-test`, which `node scripts/check.mjs --self-test` runs for every row that declares one,
 * and the rows that declare `selfTest: false` are the measured debt with the wave that pays it.
 *
 * Run:    node scripts/check.mjs
 * Test:   node scripts/check.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, existsSync, mkdtempSync, writeFileSync, copyFileSync, rmSync, mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { REGISTER, STATES, ACTIVE, CADENCE, AWAITING_SUBJECT, TOOL, AWAITED } from './guards.register.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

/** Every state that means "the file is here". */
const PRESENT_STATES = [ACTIVE, CADENCE, AWAITING_SUBJECT, TOOL]

/** States whose rows this runner spawns. */
const RUN_STATES = [ACTIVE, CADENCE, AWAITING_SUBJECT]

/**
 * A stamp a guard's own self-test writes, read as JSON, or an error. A row that names one says that
 * the guard refuses to run on a stamp its self-test did not write, and the register holds the stamp's
 * case count against the row's floor, because the guard itself can only compare the stamp with its own
 * current case list: a self-test that lost cases writes a smaller stamp that the guard then accepts.
 */
export function readStampIn(dir, file) {
  const at = join(dir, file)
  if (!existsSync(at)) return { error: `${file} does not exist` }
  try {
    return { value: JSON.parse(readFileSync(at, 'utf8')) }
  } catch (e) {
    return { error: `${file} is not JSON (${e.message})` }
  }
}

/** The rules over the register and the directory, pure so the self-test plants each branch. */
export function lint(register, present, readStamp = () => ({ error: 'no reader' })) {
  const v = []
  const seen = new Set()

  for (const row of register) {
    if (seen.has(row.file)) v.push(`${row.file}: appears twice in the register`)
    seen.add(row.file)

    if (row.stamp !== undefined || row.floor !== undefined) {
      if (typeof row.stamp !== 'string' || !Number.isInteger(row.floor) || row.floor < 1) {
        v.push(`${row.file}: a stamp and a floor are declared together or not at all, and the floor is a positive whole number of self-test cases`)
      } else {
        const s = readStamp(row.stamp)
        if (s.error) v.push(`${row.file}: names the stamp ${row.stamp}, and ${s.error}. Run its --self-test, which writes it on a full green run`)
        else if (typeof s.value?.cases !== 'number') v.push(`${row.file}: its stamp ${row.stamp} records no case count`)
        else if (s.value.cases < row.floor) {
          v.push(
            `${row.file}: its stamp records ${s.value.cases} self-test case(s), below the floor of ${row.floor} this register holds. ` +
              `A self-test that lost cases is a weaker guard, and the floor only rises`
          )
        }
      }
    }

    if (!STATES.includes(row.state)) {
      v.push(`${row.file}: state "${row.state}" is not one of ${STATES.join(', ')}`)
      continue
    }

    if (PRESENT_STATES.includes(row.state) && !present.has(row.file)) {
      v.push(
        `${row.file}: declared ${row.state} and is not in scripts/. A guard that vanished is not a ` +
          `guard that passed: give it an awaited row saying why it left and the wave that re-owns it`
      )
      continue
    }

    if (row.state === TOOL) {
      if (!row.why) v.push(`${row.file}: a tool row with no reason, which is the hand-maintained list again`)
      // A guard parked as a tool would never run and nothing else here would notice, so the one
      // shape that makes that possible is closed: a tool may not be named like a guard.
      if (/^check-/.test(row.file) && row.file !== 'check.mjs') {
        v.push(`${row.file}: named like a guard and declared a tool. A guard does not stop being one by being called something else`)
      }
      continue
    }

    if (row.state === ACTIVE || row.state === CADENCE) {
      if (row.selfTest !== true && row.selfTest !== false) {
        v.push(`${row.file}: ${row.state} and does not declare whether it ships a --self-test`)
      }
      if (row.selfTest === false) {
        if (row.wave === undefined) v.push(`${row.file}: declares no --self-test and names no wave that writes one`)
        if (!row.why) v.push(`${row.file}: declares no --self-test and gives no reason`)
      }
      if (row.state === CADENCE && !row.why) v.push(`${row.file}: cadence with no reason`)
      continue
    }

    if (row.state === AWAITING_SUBJECT) {
      if (row.wave === undefined) v.push(`${row.file}: awaiting a subject and names no wave that brings it`)
      if (!row.why) v.push(`${row.file}: awaiting a subject with no reason`)
      continue
    }

    if (row.state === AWAITED) {
      if (row.wave === undefined) v.push(`${row.file}: awaited and names no wave, so nobody owns bringing it back`)
      if (!row.why) v.push(`${row.file}: awaited with no reason, which is the hand-maintained list again`)
      if (present.has(row.file)) {
        v.push(
          `${row.file}: awaited by wave ${row.wave} and the file is HERE. Move it to active: this ` +
            `list only shrinks`
        )
      }
    }
  }

  for (const file of present) {
    if (!seen.has(file)) {
      v.push(
        `${file}: is in scripts/ and has no row in the register, so nothing says whether it runs. ` +
          `Add it as active, cadence, awaiting-subject or tool`
      )
    }
  }
  return v
}

/**
 * Every `.mjs` under a scripts directory, at any depth.
 *
 * Recursive because the flat version saw only the top level, so a guard in `scripts/guards/` was
 * invisible to the rule that every file here is declared, which the closing round of 2026-09-20
 * demonstrated by dropping one in.
 */
export function filesIn(dir, base = dir) {
  const out = new Set()
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      for (const nested of filesIn(full, base)) out.add(nested)
    } else if (entry.name.endsWith('.mjs')) {
      out.add(relative(base, full).split('\\').join('/'))
    }
  }
  return out
}

/**
 * Run every row that declares an expectation, and judge it against that expectation.
 *
 * An `awaiting-subject` row that starts PASSING is a failure here, and that is the point: the state
 * exists for a guard whose subject does not exist yet, so a pass means the subject arrived and the
 * row owes a promotion. Nothing about that is left to memory.
 */
export function dispatch(register, dir) {
  const failed = []
  let ran = 0
  for (const row of register) {
    if (!RUN_STATES.includes(row.state)) continue
    ran++
    let code = 0
    try {
      execFileSync(process.execPath, [join(dir, row.file)], { stdio: 'inherit' })
    } catch (error) {
      code = error.status ?? -1
    }
    if (row.state === AWAITING_SUBJECT) {
      if (code === 0) {
        failed.push(
          `${row.file}: declared awaiting-subject for wave ${row.wave} and it PASSES. Its subject ` +
            `has arrived: promote the row to active`
        )
      }
      continue
    }
    if (code !== 0) failed.push(`${row.file}: exited ${code}`)
  }
  return { failed, ran }
}

/** Run each guard's own `--self-test`, for the rows that declare one. */
export function selfTests(register, dir) {
  const failed = []
  let ran = 0
  for (const row of register) {
    if (row.selfTest !== true) continue
    ran++
    try {
      execFileSync(process.execPath, [join(dir, row.file), '--self-test'], { stdio: 'inherit' })
    } catch (error) {
      failed.push(`${row.file} --self-test: exited ${error.status ?? -1}`)
    }
  }
  return { failed, ran }
}

/** The register's stamp reader over a scripts directory. */
const stampsIn = (dir) => (file) => readStampIn(dir, file)

/** The register as a module a scratch copy can import, so a self-test case can patch the DATA. */
function registerModule(rows) {
  return (
    `export const ACTIVE = 'active'\nexport const CADENCE = 'cadence'\n` +
    `export const AWAITING_SUBJECT = 'awaiting-subject'\nexport const TOOL = 'tool'\n` +
    `export const AWAITED = 'awaited'\n` +
    `export const STATES = ${JSON.stringify(STATES)}\n` +
    `export const REGISTER = ${JSON.stringify(rows, null, 2)}\n`
  )
}

/**
 * A scratch `scripts/` holding this runner, a patched register and whatever guards the case plants.
 * Every case that can spawn spawns, because the run block is where both exits live.
 */
function scratch(rows, guards) {
  const root = mkdtempSync(join(tmpdir(), 'check-register-'))
  const dir = join(root, 'scripts')
  mkdirSync(dir, { recursive: true })
  copyFileSync(join(HERE, 'check.mjs'), join(dir, 'check.mjs'))
  writeFileSync(join(dir, 'guards.register.mjs'), registerModule(rows))
  for (const [name, source] of Object.entries(guards)) {
    const file = join(dir, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
  }
  return { root, dir }
}

/** Spawn a scratch runner and read what a person would read. */
function spawnRunner(dir, args = []) {
  try {
    const out = execFileSync(process.execPath, [join(dir, 'check.mjs'), ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    })
    return { code: 0, out }
  } catch (error) {
    return { code: error.status ?? -1, out: (error.stdout ?? '') + (error.stderr ?? '') }
  }
}

const GREEN_GUARD = "console.log('planted guard: OK')\n"
const RED_GUARD = "console.error('planted guard: FAIL')\nprocess.exit(1)\n"
const TOOL_FILE = "export const helper = () => 1\n"

function selfTest() {
  const failures = []
  let cases = 0
  const say = (label, ok) => {
    cases++
    if (!ok) failures.push(label)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}`)
  }

  const baseRows = [
    { file: 'check-green.mjs', state: ACTIVE, selfTest: false, wave: 2, why: 'a planted fixture' },
    { file: 'check.mjs', state: TOOL, why: 'the runner' },
    { file: 'guards.register.mjs', state: TOOL, why: 'the register' },
  ]
  const baseGuards = { 'check-green.mjs': GREEN_GUARD }

  say('mutante nulo: el registro real contra scripts/ real pasa', lint(REGISTER, filesIn(HERE), stampsIn(HERE)).length === 0)

  {
    const { root, dir } = scratch(baseRows, baseGuards)
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('mutante nulo, LANZADO: un registro coherente sale 0', r.code === 0 && r.out.includes('check: OK'))
  }

  {
    // The defect this file exists for: a guard that exits non-zero must fail the RUN, not be counted.
    const { root, dir } = scratch(baseRows, { 'check-green.mjs': RED_GUARD })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('1  una guarda activa que sale con error hace fallar la corrida LANZADA', r.code !== 0)
  }

  {
    // The demotion route. Moving a row out of `active` used to make its failure stop mattering.
    const rows = baseRows.map((r) => (r.file === 'check-green.mjs' ? { ...r, state: CADENCE, why: 'needs a build' } : r))
    const { root, dir } = scratch(rows, { 'check-green.mjs': RED_GUARD })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('2  degradar a cadence NO exime: la guarda roja sigue rompiendo la corrida', r.code !== 0)
  }

  {
    // The other half: a row pinned red that starts passing has to demand its own promotion.
    const rows = baseRows.map((r) =>
      r.file === 'check-green.mjs' ? { file: r.file, state: AWAITING_SUBJECT, wave: 2, why: 'its subject is wave 2' } : r
    )
    const { root, dir } = scratch(rows, baseGuards)
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('3  awaiting-subject que PASA exige promocion en vez de callar', r.code !== 0 && r.out.includes('promote'))
  }

  {
    const rows = baseRows.map((r) =>
      r.file === 'check-green.mjs' ? { file: r.file, state: AWAITING_SUBJECT, wave: 2, why: 'its subject is wave 2' } : r
    )
    const { root, dir } = scratch(rows, { 'check-green.mjs': RED_GUARD })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('3b awaiting-subject que sigue roja es la deuda declarada y pasa', r.code === 0)
  }

  {
    const { root, dir } = scratch(baseRows, { ...baseGuards, 'check-orphan.mjs': GREEN_GUARD })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('4  un fichero en scripts/ sin fila falla', r.code !== 0 && r.out.includes('check-orphan.mjs'))
  }

  {
    const { root, dir } = scratch(baseRows, { ...baseGuards, 'guards/check-nested.mjs': GREEN_GUARD })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('5  un fichero en un SUBDIRECTORIO de scripts/ tampoco se escapa', r.code !== 0 && r.out.includes('check-nested.mjs'))
  }

  {
    const rows = [...baseRows, { file: 'check-parked.mjs', state: TOOL, why: 'not really a tool' }]
    const { root, dir } = scratch(rows, { ...baseGuards, 'check-parked.mjs': RED_GUARD })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('6  una guarda aparcada como tool falla por su nombre', r.code !== 0 && r.out.includes('does not stop being one'))
  }

  {
    const rows = [...baseRows, { file: 'check-away.mjs', state: AWAITED, wave: 2, why: 'wave 2 brings it' }]
    const { root, dir } = scratch(rows, { ...baseGuards, 'check-away.mjs': GREEN_GUARD })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('7  una fila en espera cuyo fichero YA esta falla: la lista solo encoge', r.code !== 0 && r.out.includes('only shrinks'))
  }

  {
    const rows = baseRows.map((r) => (r.file === 'check-green.mjs' ? { ...r, selfTest: undefined } : r))
    const { root, dir } = scratch(rows, baseGuards)
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('8  una fila activa que no declara si tiene --self-test falla', r.code !== 0 && r.out.includes('--self-test'))
  }

  {
    const rows = baseRows.map((r) => (r.file === 'check-green.mjs' ? { ...r, selfTest: false, wave: undefined } : r))
    const { root, dir } = scratch(rows, baseGuards)
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('9  una deuda de --self-test sin ola que la pague falla', r.code !== 0)
  }

  {
    const rows = baseRows.map((r) => (r.file === 'check-green.mjs' ? { ...r, state: 'later' } : r))
    const { root, dir } = scratch(rows, baseGuards)
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('10 un estado fuera del conjunto cerrado falla', r.code !== 0 && r.out.includes('"later"'))
  }

  {
    const rows = [...baseRows, { file: 'check-selftest.mjs', state: ACTIVE, selfTest: true }]
    const guards = {
      ...baseGuards,
      'check-selftest.mjs': "if (process.argv.includes('--self-test')) process.exit(1)\nconsole.log('ok')\n",
    }
    const { root, dir } = scratch(rows, guards)
    // NOT `--self-test`: that is THIS runner's own suite, and spawning it from inside a case of
    // that suite recurses, fourteen scratch trees per level. The first version did exactly that and
    // took the shell down with it.
    const r = spawnRunner(dir, ['--guard-self-tests'])
    rmSync(root, { recursive: true, force: true })
    say('11 --guard-self-tests lanza el de cada guarda que lo declara, y su rojo cuenta', r.code !== 0)
  }

  {
    const rows = [...baseRows, { file: 'notes.mjs', state: TOOL, why: 'a helper' }]
    const { root, dir } = scratch(rows, { ...baseGuards, 'notes.mjs': TOOL_FILE })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('12 mutante nulo: un tool de verdad no se dispara y no rompe nada', r.code === 0)
  }

  // The floor a register row holds against the stamp its guard's self-test writes.
  const stamped = (floor, stamp) => [...baseRows, { file: 'check-stamped.mjs', state: ACTIVE, selfTest: false, wave: 2, why: 'a planted fixture', ...(floor === undefined ? {} : { floor }), ...(stamp === undefined ? {} : { stamp }) }]
  const stampFile = (cases) => ({ 'check-stamped.stamp.json': JSON.stringify({ cases }) })

  {
    const { root, dir } = scratch(stamped(10, 'check-stamped.stamp.json'), { ...baseGuards, 'check-stamped.mjs': GREEN_GUARD, ...stampFile(9) })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('13 un sello por debajo del suelo que el registro sostiene falla', r.code !== 0 && r.out.includes('below the floor of 10'))
  }

  {
    const { root, dir } = scratch(stamped(10, undefined), { ...baseGuards, 'check-stamped.mjs': GREEN_GUARD, ...stampFile(10) })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('14 un suelo sin sello nombrado falla', r.code !== 0 && r.out.includes('declared together or not at all'))
  }

  {
    const { root, dir } = scratch(stamped(10, 'check-stamped.stamp.json'), { ...baseGuards, 'check-stamped.mjs': GREEN_GUARD })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('15 un sello nombrado que no existe falla', r.code !== 0 && r.out.includes('check-stamped.stamp.json does not exist'))
  }

  {
    const { root, dir } = scratch(stamped(10, 'check-stamped.stamp.json'), { ...baseGuards, 'check-stamped.mjs': GREEN_GUARD, ...stampFile(10) })
    const r = spawnRunner(dir)
    rmSync(root, { recursive: true, force: true })
    say('16 mutante nulo: un sello en su suelo pasa', r.code === 0)
  }

  if (failures.length > 0) {
    console.error(`\ncheck --self-test: FALLA (${failures.length} de ${cases})`)
    process.exit(1)
  }
  console.log(`\ncheck --self-test: OK (${cases} casos)`)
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
  } else if (process.argv.includes('--guard-self-tests')) {
    const { failed, ran } = selfTests(REGISTER, HERE)
    if (failed.length > 0) {
      console.error('\ncheck --guard-self-tests: FALLA')
      for (const f of failed) console.error(`  - ${f}`)
      process.exit(1)
    }
    console.log(`\ncheck --guard-self-tests: OK (${ran} guarda(s) con suite propia)`)
  } else {
    const violations = lint(REGISTER, filesIn(HERE), stampsIn(HERE))
    if (violations.length > 0) {
      console.error('check: el registro de guardas y scripts/ no concuerdan.')
      for (const v of violations) console.error(`  - ${v}`)
      process.exit(1)
    }

    const { failed, ran } = dispatch(REGISTER, HERE)
    const awaited = REGISTER.filter((r) => r.state === AWAITED).length
    const pinned = REGISTER.filter((r) => r.state === AWAITING_SUBJECT).length
    const debt = REGISTER.filter((r) => r.selfTest === false).length
    if (failed.length > 0) {
      console.error(`\ncheck: FALLA - ${failed.length} guarda(s):`)
      for (const f of failed) console.error(`  - ${f}`)
      process.exit(1)
    }
    console.log(
      `\ncheck: OK - ${ran} guarda(s) ejecutada(s), ${pinned} de ellas rojas por deuda declarada. ` +
        `${awaited} en espera de la ola que trae su sujeto, ${debt} sin --self-test propio.`
    )
  }
}
