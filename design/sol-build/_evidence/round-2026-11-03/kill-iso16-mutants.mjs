/**
 * ISO-16's campaign: does anything notice when the engine major stops being adjudicated?
 *
 * IT IS THE ISO-14 CAMPAIGN'S RUNNER WITH TWO ORACLES INSTEAD OF THREE, because ISO-16 lands no scan
 * of its own: its mechanism is a boot-time derivation and a total `Record`, so the compiler and the
 * suite are the whole jury. The five lessons the sister campaigns already paid for are inherited
 * rather than re-learned: each mutant declares its oracle; every mutant is shown to both oracles
 * always; the spec oracle reads the runner's own tally and never the surviving error blocks;
 * `--dry-run` exists because this runner is top level and importing the module RUNS it; and a mutant
 * killed by an oracle other than the one it declares is a FINDING and not a pass.
 *
 * THE TWO ORACLES
 *   tsc    `npm run typecheck` in packages/sol. ISO-16's adjudication is a discriminated union whose
 *          `false` arm carries no baseline, so code that reads one off an unadjudicated major does
 *          not compile. M4 is that mutant and the compiler is what must kill it.
 *   spec   `npm test` in packages/sol. The derivation, the refusal, the flag's third answer, the
 *          per-axis silence and the privilege count are pure functions of a number and two sets, so
 *          every one of them is a unit case with no database.
 *
 * WHAT NO ORACLE HERE CAN SEE, named rather than implied. That `has_table_privilege` really raises
 * `22023` on a privilege name PostgreSQL does not know is the fact the entire trial rests on, and it
 * was observed on a live cluster in September rather than in this tree. A stand-in that raised on
 * command would be a test of the stand-in, so the rejecting half of the trial has no witness here
 * and the accepting half is all the fixture can show. That is ISO-16's `spec` anchor, still declared
 * debt. The second thing no oracle sees is whether major 17's baseline is RIGHT: a baseline derived
 * from a vanilla cluster is a statement about that cluster, which is the honest weakness ISO-16
 * writes down about itself.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-03/kill-iso16-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-03/kill-iso16-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  baselines: 'packages/sol/src/isolation/engine_baselines.ts',
  verdict: 'packages/sol/src/isolation/unpublished/runtime_role_verdict.ts',
  probe: 'packages/sol/src/isolation/rls_boot_probe.ts',
}

const MUTANTS = [
  // ---- The derivation, which is the one number everything else hangs on -------------------------
  {
    n: 1,
    mustKill: 'spec',
    what: 'the major divided by the wrong power, so every cluster is an unadjudicated major',
    file: F.baselines,
    from: '  return Math.trunc(serverVersionNum / 10000)',
    to: '  return Math.trunc(serverVersionNum / 1000)',
    why: 'the arithmetic slip a reader cannot see by looking: 170003 becomes 170, which no baseline records, so EVERY host is refused and the repair an operator reaches for is the flag. The invariant then ships as a flag everybody sets, which is worse than not having it, because three axes go silent fleet-wide under a posture nobody chose',
  },
  {
    n: 2,
    mustKill: 'spec',
    what: 'an unrecorded major falls back to the 17 baseline instead of refusing',
    file: F.baselines,
    from: '    ? { adjudicated: false, major, serverVersionNum, recorded: RECORDED_MAJORS }',
    to: '    ? { adjudicated: true, major, serverVersionNum, baseline: ADJUDICATED_MAJORS[17] }',
    why: 'the exact mistake ISO-16 own block spends a paragraph refusing. A host on 16 is then compared against the 17 recorded sets, so pg_maintain is reported as VANISHED and the boot refuses under layer two posture, which names no flag at all: the version flag admits the read and hands the host straight to a refusal it cannot discharge. It is the kindest-looking mutant here and the one that bricks a host class',
  },

  // ---- The third answer, which is the half that makes the flag worth having ----------------------
  // M3 WAS THE PER-AXIS SILENCE GUARD AND IS WITHDRAWN AS EQUIVALENT, on the first run of this
  // campaign, 2026-11-03. The mutant removed `if (skipped.includes(axis)) return` from `say` and
  // NOTHING fired. It is not a hole in the witnesses: the only axes `skipped` names are the only axes
  // whose comparisons live inside the adjudicated branch, so the branch already prevents every call
  // the guard would have stopped, and no observable behaviour differs. The guard's own docblock
  // claimed two controls of which "neither alone is enough", and that claim was false; it is corrected
  // in place and now says the guard is reachable only by a future edit that writes a per-major axis's
  // comparison outside the branch. This is finding 6 of `WAVE-4-2026-11-03-the-engine-backstop.md`
  // happening a second time, which is what a campaign is for: my reasoning was wrong and the campaign
  // is what said so. The slot now carries the mutant that does bite.
  {
    n: 3,
    mustKill: 'tsc',
    what: "the recorded majors left as the record's string keys",
    file: F.baselines,
    from: '  .map((key) => Number(key))',
    to: '  .map((key) => key)',
    why: "the conversion a reader forgets because `Object.keys` over a numeric-keyed record LOOKS like it gives numbers. The refusal then lists `'17'` where an operator expects 17, and worse, `RECORDED_MAJORS` is what the unadjudicated arm carries as `readonly number[]`, so the union's own field is what refuses to compile: the type pins the shape of the answer a host reads, which is the same thing M4 shows from the other side",
  },
  {
    n: 4,
    mustKill: 'tsc',
    what: 'the per-major comparisons made unconditional',
    file: F.verdict,
    from: '  if (adjudication.adjudicated) {',
    to: '  if (true) {',
    why: 'the mutant that corrects the design upward, on the footing finding 7 of this wave record describes. EngineAdjudication false arm carries no baseline member at all, so reading one outside the narrowing does not compile: the type is what forbids comparing against a baseline that does not exist, and the branch is a consequence of it rather than the control',
  },
  {
    n: 5,
    mustKill: 'spec',
    what: 'the flag test inverted, so the flag refuses and its absence admits',
    file: F.verdict,
    from: '    config.isolation?.acknowledgeUnadjudicatedEngineVersion !== true',
    to: '    config.isolation?.acknowledgeUnadjudicatedEngineVersion === true',
    why: 'the one-character inversion that makes a deliberate acknowledgement the thing that stops the boot, and an unconfigured host the one that sails past with three axes silent and no line saying so. Both directions are wrong and only one of them is visible in a log',
  },
  {
    n: 6,
    mustKill: 'spec',
    what: 'the refusal removed, so an unadjudicated major boots with no flag',
    file: F.verdict,
    from: '    !adjudication.adjudicated &&',
    to: '    false &&',
    why: 'the whole invariant deleted at its choke. The host boots, the axes go silent because the branch still guards them, the lines still print, and nothing refuses: ISO-16 becomes a report rather than a fail-closed posture, which is the difference CFG-05 of 11-config-boot.md exists to keep',
  },
  {
    n: 7,
    mustKill: 'spec',
    what: 'the report says nothing on the major it has nothing to say about',
    file: F.verdict,
    from: '  if (adjudication.adjudicated) return []',
    to: '  if (!adjudication.adjudicated) return []',
    why: 'the silence made total. A host that set the flag then reads a clean report, so three of layer two six comparisons did not run and the only artefact saying so is the flag in its own config file. The ISO-16 sentence is that not comparing is a VALUE the projection carries, and this is that value thrown away',
  },
  {
    n: 8,
    mustKill: 'spec',
    what: 'the per-major axis list emptied, so nothing is per-major',
    file: F.baselines,
    from: "export const PER_MAJOR_AXES: readonly (keyof typeof RUNTIME_ROLE_SHAPE)[] = ['axis1', 'axis3']",
    to: 'export const PER_MAJOR_AXES: readonly (keyof typeof RUNTIME_ROLE_SHAPE)[] = []',
    why: 'the declaration that drives both the silence and the report, emptied. Every axis then compares on every major, which is mutant 2 reached from the other side, and the report stops naming any axis while still naming the flag',
  },

  // ---- The baseline own data ---------------------------------------------------------------------
  {
    n: 9,
    mustKill: 'spec',
    what: 'the major 17 pinned roles emptied, so axis 3 compares against nothing',
    file: F.baselines,
    from: '    pinnedRoles: PINNED_ROLES_17,',
    to: '    pinnedRoles: [],',
    why: 'the composition claim broken. Axis 3 then reports all fifteen pinned roles as unadjudicated on every correct 17 host, which is a gate that reddens on a clean cluster and therefore a gate somebody silences. It is also the mutant that asks whether the spec compares the baseline against the ISO-15 constants or against a second copy of the names',
  },
  {
    n: 10,
    mustKill: 'spec',
    what: 'the recorded privilege count lowered by one',
    file: F.baselines,
    from: '    tablePrivileges: 8,',
    to: '    tablePrivileges: 7,',
    why: 'the count that makes the trial falsifiable, set to the wrong number. A stock 17 cluster then reports a privilege difference on every boot, so the finding that exists to name a privilege PostgreSQL ADDED fires on the host that has exactly the vocabulary sol expects',
  },
  {
    n: 11,
    mustKill: 'spec',
    what: 'the count comparison made one-directional',
    file: F.verdict,
    from: '    if (facts.tablePrivilegesAccepted.length !== baseline.tablePrivileges) {',
    to: '    if (facts.tablePrivilegesAccepted.length > baseline.tablePrivileges) {',
    why: 'the direction a comparison never fails in, which is the same defect the ISO-15 layer two was built to remove and which this half would have reintroduced. A vocabulary that SHRANK is the interesting case: it means the engine stopped knowing a privilege name sol tries, so a read sol believes covers five privileges covers four and layer one is blind to the fifth',
  },

  // ---- The boot read, which is where the number comes from ---------------------------------------
  {
    n: 12,
    mustKill: 'spec',
    what: 'the version read hardcoded to an adjudicated major',
    file: F.probe,
    from: '    serverVersionNum,\n    tablePrivilegesAccepted,',
    to: '    serverVersionNum: 170003,\n    tablePrivilegesAccepted,',
    why: 'the fact read and then not carried, which is the R4 shape of 01-diagnosis.md applied to the only input ISO-16 has: the statement runs, the engine answers, and the number the verdict adjudicates is a literal. Every host then reads as adjudicated whatever it runs, and the refusal is unreachable',
  },
  {
    n: 13,
    mustKill: 'spec',
    what: 'the refusal on an unreadable version removed',
    file: F.probe,
    from: '  if (!Number.isInteger(serverVersionNum) || serverVersionNum <= 0) {',
    to: '  if (false) {',
    why: 'a read that will not answer treated as a cluster with no version. serverVersionNum is then NaN, majorOf gives NaN, the record lookup misses, and the host is told its major is unadjudicated and offered the flag: a connection problem wearing the costume of a version problem, and the flag then silences three axes for a reason that was never true',
  },
  {
    n: 14,
    mustKill: 'spec',
    what: 'the privilege trial accepts nothing because it asks the engine nothing',
    file: F.probe,
    from: '  for (const candidate of TABLE_PRIVILEGE_CANDIDATES) {',
    to: '  for (const candidate of []) {',
    why: 'the trial not run at all, so the accepted vocabulary is empty, the ledger read of layer one asks about no privilege whatsoever, and ledgerPrivilegesTheConnectionHolds answers clean on a role holding every privilege there is. It is the mutant that asks whether the trial feeds the read it was written for or only its own comparison',
  },
]

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8')
}
function write(rel, text) {
  writeFileSync(join(ROOT, rel), text)
}

function runTsc() {
  const out = spawnSync('npm', ['run', 'typecheck', '--silent'], {
    cwd: PKG,
    encoding: 'utf8',
    shell: true,
  })
  return out.status !== 0
}

/** One suite run, reduced to its own tally. See {@link runSpecs} for why it is called twice. */
function specTally() {
  const out = spawnSync('npm', ['test', '--silent'], { cwd: PKG, encoding: 'utf8', shell: true })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  return tally ? Number(tally[3]) : undefined
}

/**
 * The spec oracle, with the one re-run the measured flake buys.
 *
 * A tally of exactly `floor + 1` is the only value the flake can produce, so it is the only value
 * worth paying a second run for. Anything higher is a real kill and anything at or below the floor
 * is a life, and in both cases one run answers.
 */
function runSpecs() {
  const first = specTally()
  if (first === undefined) {
    return { killed: true, detail: 'the runner printed no tally, so the suite did not run' }
  }
  if (first !== SPEC_FAILURE_FLOOR + 1) {
    return {
      killed: first > SPEC_FAILURE_FLOOR,
      detail: `${first} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
    }
  }
  const second = specTally()
  if (second === undefined) {
    return { killed: true, detail: 'the re-run printed no tally, so the suite did not run' }
  }
  return {
    killed: second > SPEC_FAILURE_FLOOR,
    detail: `${first} then ${second} failed against a floor of ${SPEC_FAILURE_FLOOR}, so the re-run decided it`,
  }
}


const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
const restore = () => {
  for (const [rel, text] of originals) write(rel, text)
}

/**
 * Restore on every signal a run of this file actually receives, and not on `SIGINT` alone.
 *
 * `SIGINT` is what a person typing ctrl-c sends. What killed the run of 2026-11-03 was a `timeout`,
 * which sends `SIGTERM`, and nothing was listening: the handler that exists to keep the tree clean was
 * the one signal short of the signal that arrived, and it left five live mutations in four files with
 * every gate in the repository green. `SIGHUP` joins them because a run started from a shell that goes
 * away gets that one, and `uncaughtException` because an oracle that throws mid-campaign leaves the
 * same mess as a kill.
 *
 * WIDENED HERE ON 2026-11-03, AND THE REASON IS WHY THIS BLOCK IS LONG. The incident was repaired in
 * `kill-iso02-mutants.mjs` alone, which is where it happened, and the other six campaigns kept the
 * narrow handler: the same defect, unfixed, in six files, exactly as `--dry-run` was invented for the
 * later siblings and never retroported to the first. A repair applied only where the incident landed
 * is not a repair of the class.
 *
 * It cannot cover `SIGKILL`, which no process can, and that is the honest residual: a campaign killed
 * with `-9` leaves the tree mutated and the only repair is `git diff`. So the rule a reader should take
 * from this block is the one the tree cannot enforce: never put a campaign behind a timeout, and if one
 * is interrupted, read the diff before trusting any gate.
 */
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restore()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restore()
  console.error(`restored the tree after an uncaught error: ${error?.message ?? error}`)
  process.exit(1)
})

/**
 * `--dry-run` checks only that every mutation target is still present, and runs no oracle.
 *
 * It exists because this module's runner is TOP LEVEL, so anything that imports it runs the whole
 * campaign: on 2026-11-02 an attempt to read the ISO-05 mutant list by importing its file started a
 * 31-mutant run, and two such runs left two live mutations in the tree that a typecheck passed over,
 * because a changed literal is invisible to `tsc`. It is also the cheap answer to "does this
 * campaign still measure the code it names", which is the question nothing in `npm run check` asks:
 * ISO-07 moved code two campaigns named and left five dead anchors behind it with every gate green.
 */
if (process.argv.includes('--dry-run')) {
  let missing = 0
  for (const mutant of selected) {
    for (const edit of [{ file: mutant.file, from: mutant.from }, ...(mutant.extra ?? [])]) {
      if (!read(edit.file).includes(edit.from)) {
        console.log(`MISSING  M${mutant.n}  ${edit.file}  ${JSON.stringify(edit.from.slice(0, 70))}`)
        missing += 1
      }
    }
  }
  console.log(
    missing === 0
      ? `dry run: all ${selected.length} mutant(s) still name code that is there`
      : `dry run: ${missing} target(s) absent, so the campaign has stopped measuring what it names`
  )
  process.exit(missing === 0 ? 0 : 1)
}

const results = []
console.log(`ISO-16 campaign: ${selected.length} mutant(s), two oracles\n`)

for (const mutant of selected) {
  const edits = [{ file: mutant.file, from: mutant.from, to: mutant.to }, ...(mutant.extra ?? [])]
  let applicable = true
  for (const edit of edits) {
    const source = read(edit.file)
    if (!source.includes(edit.from)) {
      applicable = false
      break
    }
    write(edit.file, source.replace(edit.from, edit.to))
  }

  if (!applicable) {
    restore()
    results.push({ ...mutant, verdict: 'NO LONGER APPLICABLE' })
    console.log(`  M${mutant.n}  NO LONGER APPLICABLE  ${mutant.what}`)
    continue
  }

  const killers = []
  const details = []
  if (runTsc()) {
    killers.push('tsc')
    details.push('typecheck failed')
  }
  const spec = runSpecs()
  if (spec.killed) {
    killers.push('spec')
    details.push(spec.detail)
  }
  restore()

  const detail = `${killers.length === 0 ? 'nothing fired' : killers.join(' + ')}: ${details.join('; ')}`
  const verdict =
    killers.length === 0
      ? 'ALIVE'
      : killers.includes(mutant.mustKill)
        ? 'killed'
        : `KILLED WITHOUT ITS OWN ORACLE (${killers.join(' + ')}, needs ${mutant.mustKill})`
  results.push({ ...mutant, verdict, killers, detail })
  console.log(`  M${mutant.n}  ${verdict.padEnd(44)} ${mutant.what}${detail ? `  [${detail}]` : ''}`)
}

const alive = results.filter((r) => r.verdict === 'ALIVE')
const wrong = results.filter((r) => r.verdict.startsWith('KILLED WITHOUT'))
const stale = results.filter((r) => r.verdict === 'NO LONGER APPLICABLE')

console.log(
  `\n${results.length} mutant(s): ${results.filter((r) => r.verdict === 'killed').length} killed by the named oracle, ${alive.length} alive, ${wrong.length} mis-attributed, ${stale.length} no longer applicable`
)
for (const r of [...alive, ...wrong, ...stale]) {
  console.log(`\nFINDING  M${r.n}  ${r.verdict}\n  ${r.what}\n  why it matters: ${r.why}`)
}
process.exit(alive.length + wrong.length + stale.length === 0 ? 0 : 1)
