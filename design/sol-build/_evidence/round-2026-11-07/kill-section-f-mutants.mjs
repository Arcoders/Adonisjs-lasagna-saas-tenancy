/**
 * Section F's campaign: does anything notice when either of its two open items reopens?
 *
 * TWO SUBJECTS, BECAUSE SECTION F NAMED TWO. M1 to M13 are the residual `ready` window, and M14 to
 * M16 are root 14's orphaned-schema outcome, which that section recorded as having no behavioural
 * witness at all. One campaign per pass is this bundle's shape, and
 * `kill-iso09-iso15-mutants.mjs` is the precedent for one covering two subjects.
 *
 * WHAT THE FIRST SUBJECT IS. Section F of `WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md`
 * declared the window open and named the shape that closes it. The shape is now taken: the
 * verification is armed in provider `start`, which is the last phase before the listen, opened in
 * `ready` when ISO-06's choke returns, closed by any boot refusal, and waited for by every driver's
 * `connect`. That is four call sites in four files, and every one of them is the kind of line that
 * leaves with the suite at its exact declared floor. Rules 8 and 9 of `check-rls-probe-choke.mjs`
 * were each written after exactly that happened to exactly that kind of line.
 *
 * IT IS THE ISO-17 CAMPAIGN'S RUNNER WITH A DIFFERENT CORPUS, so the five lessons already paid for
 * are inherited rather than re-learned: each mutant declares its oracle; every mutant is shown to all
 * three oracles always; the spec oracle reads the runner's own tally and never the surviving error
 * blocks; `--dry-run` exists because this runner is top level and importing the module RUNS it; and a
 * mutant killed by an oracle other than the one it declares is a FINDING and not a pass.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol.
 *   spec       `npm test` in packages/sol. Two files carry this mechanism:
 *              `isolation_verification_gate.spec.ts` drives the gate and the drivers, and
 *              `base_models.spec.ts` is the one fixture in the package that drives the `ready` phase,
 *              which is where the opening half lives.
 *   self-test  `scripts/check-rls-probe-choke.mjs`, both its 113 cases and its real run. Rules 10 to
 *              12 are the source half: a fourth driver written without the wait is red there and
 *              nowhere else, which is M4 below and the reason those rules exist at all.
 *
 * WHAT NO ORACLE HERE CAN SEE, named rather than implied. Nothing in this package opens a socket, so
 * the window itself, a real request arriving between a real listen and a real verification, is not
 * reproduced: what is reproduced is the state machine the request meets. The two lenses of the round
 * of 2026-11-07 that measured the window did it against the real `@adonisjs/application`, and that
 * measurement is in the record rather than in a test here. The other residual is a driver a HOST
 * writes in its own package, which no rule in this repository reaches.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-07/kill-section-f-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-07/kill-section-f-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  gate: 'packages/sol/src/isolation/unpublished/isolation_verification_gate.ts',
  pooled: 'packages/sol/src/isolation/unpublished/pooled_pg_driver.ts',
  rowscope: 'packages/sol/src/isolation/unpublished/rowscope_pg_driver.ts',
  sqlite: 'packages/sol/src/isolation/unpublished/sqlite_memory_driver.ts',
  wiring: 'packages/sol/src/boot/isolation_wiring.ts',
  refusal: 'packages/sol/src/boot/unpublished/boot_refusal.ts',
  provider: 'packages/sol/src/providers/sol_provider.ts',
  report: 'packages/sol/src/isolation/unpublished/orphaned_schema_report.ts',
}

const MUTANTS = [
  // ---- The wait, which is what makes the gate a gate rather than a record ------------------------
  {
    n: 1,
    mustKill: 'spec',
    what: 'the wait deleted from the pooled driver, so schema-pg and database-pg serve unverified',
    file: F.pooled,
    from: '    await assertIsolationVerified()\n\n    // LIF-02:',
    to: '    // LIF-02:',
    why: 'the window restored in full for this package\'s two headline topologies. A request arriving between the listen and the verification resolves a tenant connection and reads a relation whose policies nobody has checked, which is the state ISO-06 exists to make impossible and which every gate in this repository was green over before rule 10',
  },
  {
    n: 2,
    mustKill: 'spec',
    what: 'the wait moved below the cached-connection return, which is the placement that looks right',
    file: F.pooled,
    from: '    await assertIsolationVerified()\n\n    // LIF-02:',
    to: '    // LIF-02:',
    extra: [
      {
        file: F.pooled,
        from: '    // Admission control, in two INDEPENDENT tiers:',
        to: '    await assertIsolationVerified()\n\n    // Admission control, in two INDEPENDENT tiers:',
      },
    ],
    why: '`retryDerivedConnectionCeiling()` sits exactly there, so copying its position is the mistake a reader is most likely to make, and the two are not the same kind of thing: the ceiling retry is work for the NEXT caller and a wait is about THIS caller\'s own read. Below the early return the gate holds only the first connection of a cold process and is open for every tenant whose pool entry survived an earlier request',
  },
  {
    n: 3,
    mustKill: 'spec',
    what: 'the wait deleted from the row-scoping driver, which is the driver with the most to lose',
    file: F.rowscope,
    from: '    await assertIsolationVerified()\n    const { db } = await lucid()',
    to: '    const { db } = await lucid()',
    why: 'this driver hands back the SHARED central connection, so what separates one tenant\'s rows from another\'s is entirely the row-security policies the verification checks. An unverified read here is not a read against the wrong schema, it is a read with no mechanism behind it at all',
  },
  {
    n: 4,
    mustKill: 'self-test',
    what: 'the wait deleted from the sqlite driver, which no spec in this package covers',
    file: F.sqlite,
    from: '    await assertIsolationVerified()\n    const tenant = scope.tenant',
    to: '    const tenant = scope.tenant',
    why: 'THE MUTANT THAT JUSTIFIES RULE 10. This driver is the test driver, so nothing in the suite is poorer for its wait being gone, and a fourth driver somebody adds tomorrow is in exactly that position: covered by no spec and shipped to hosts. If this one lives, rule 10 is decoration and the gate\'s uniformity across drivers is an intention rather than a mechanism',
  },

  // ---- The arming and the opening, which are a pair ----------------------------------------------
  {
    n: 5,
    mustKill: 'spec',
    what: 'the arming deleted, so the gate is unarmed and an unarmed gate is open by design',
    file: F.wiring,
    from: '    armIsolationVerification()',
    to: '    // armIsolationVerification()',
    why: 'the quietest of the eleven. Every driver still carries its wait, every spec that drives a driver directly still passes, the typecheck is clean, and the window is back in full: `assertIsolationVerified` resolves immediately when nothing armed it, which is a deliberate property and the weak half of the mechanism its own docblock declares',
  },
  {
    n: 6,
    mustKill: 'spec',
    what: 'the arming moved from start into ready, so it arms after the window',
    file: F.wiring,
    from: '    armIsolationVerification()',
    to: '    // moved',
    extra: [
      {
        file: F.wiring,
        from: '    recordIsolationVerified()',
        to: '    armIsolationVerification()\n    recordIsolationVerified()',
      },
    ],
    why: 'the half-repair. `ready` runs after the listen, so arming there closes nothing: every request that arrives in the window finds the gate unarmed and open, and the arming is then a line that reads as the mechanism while doing none of its work. It is the same class as root 10 of the round of 2026-11-07, where two installs sat in a phase that ran after the listen',
  },
  {
    n: 7,
    mustKill: 'spec',
    what: 'the opening deleted, so every tenant connection waits until the process shuts down',
    file: F.wiring,
    from: '    recordIsolationVerified()',
    to: '    // recordIsolationVerified()',
    why: 'the other direction, and it fails CLOSED, which is why it is here rather than assumed harmless: a host whose verification passes still serves nothing, because nothing ever opens the gate. A mechanism that hangs a healthy host is not safe by virtue of being fail-closed, and the only thing that would have caught it is a case that drives the `ready` phase',
  },

  // ---- The closing half, and its order --------------------------------------------------------------
  {
    n: 8,
    mustKill: 'spec',
    what: 'the refusal deleted from the boot-refusal path',
    file: F.refusal,
    from: '  refuseIsolationVerification(error)',
    to: '  // refuseIsolationVerification(error)',
    why: 'a refused boot then leaves every waiting request holding a promise nothing settles, which is worse than the window it replaced: the window served a wrong answer and this hangs. `terminate()` closes the server, `server.close()` waits for what is in flight, and the waiters are in flight for ever',
  },
  {
    n: 9,
    mustKill: 'spec',
    what: 'the refusal moved below the socket close, which hangs the teardown it is part of',
    file: F.refusal,
    from: '  refuseIsolationVerification(error)\n\n  // Best effort',
    to: '  // Best effort',
    extra: [
      {
        file: F.refusal,
        from: '  terminator.exit(1)\n}',
        to: '  refuseIsolationVerification(error)\n  terminator.exit(1)\n}',
      },
    ],
    why: 'the ORDER is the mechanism and this is the mutant a reviewer would wave through, because closing the gate just before the exit reads as tidier. It is not: the `await terminator.terminate(app)` above it is where the socket closes, and that await is the one that never returns while a request is blocked on an unsettled gate',
  },
  {
    n: 10,
    mustKill: 'spec',
    what: 'the refusal deleted from the provider shutdown, which is the hang nobody else closes',
    file: F.provider,
    // THE TARGET IS THE WRAPPED FORM, which is what the formatter produced and what the tree now
    // holds: prettier broke this call over three lines, the dry run went red on the same run that
    // formatted it, and that is the whole reason a dry run exists in this gate.
    from: "    refuseIsolationVerification(\n      new Error('the application terminated before sol verified isolation')\n    )",
    to: '    // moved',
    why: 'the one remaining shape in which a waiter holds a promise for ever: `start` armed, `ready` never reached the choke, and no boot refusal ran either, which is what happens when `app.start()`\'s own callback throws on the way to listening. NOTE, AND IT IS DECLARED RATHER THAN HIDDEN: no rule of `check-rls-probe-choke.mjs` reads this call site, so the spec is the only thing holding it. Rule 12 holds the boot-refusal half and stops there',
  },
  {
    n: 11,
    mustKill: 'spec',
    what: 'a refusal overwrites a verified gate, so a graceful teardown refuses live connections',
    file: F.gate,
    from: "  if (current?.kind === 'verified') return",
    to: '  if (false) return',
    why: 'the mutant in the other direction of M8. Every healthy process ends by terminating, so with this one every shutdown closes the gate and the connections a graceful teardown is still finishing are refused with a 500 that names a verification which actually passed. A guard that fires on the way down is how a clean deploy starts looking like an incident',
  },
  {
    n: 12,
    mustKill: 'spec',
    what: 'the wait resolves while the verification is still pending',
    file: F.gate,
    from: "  if (current.kind === 'refused') throw refusalOf(current.reason)\n  try {",
    to: "  if (current.kind === 'refused') throw refusalOf(current.reason)\n  if (current.kind === 'pending') return\n  try {",
    why: 'the gate reduced to a refusal-only check: it still refuses a host whose verification FAILED and no longer waits for one that has not finished, which is the entire window. It is the shape an optimisation would take, since the wait is the only thing in `connect` that can make a request slower, and it leaves every call site, every import and every rule of the source gate exactly as they were',
  },
  {
    n: 13,
    mustKill: 'spec',
    what: "the rejection's no-op handler removed, so a refusal with no waiter is an unhandled rejection",
    file: F.gate,
    from: '  void settled.catch(() => {})',
    to: '  // void settled.catch(() => {})',
    why: 'the common case is a refusal with NO waiter, since a boot usually refuses with no request in the window at all, and Node takes the process down on an unhandled rejection with an error that names the gate rather than the boot refusal. So the mutant replaces an operator reading "sol refused because invoices carries no policy" with a stack about a promise, in the one moment the message matters',
  },

  // ---- Root 14: the orphaned-schema outcome, which section F recorded as having no witness --------
  {
    n: 14,
    mustKill: 'spec',
    what: 'the flag an operator filters on removed, so the outcome reads as a generic failure',
    file: F.report,
    from: '    log: { tenantId: tenant.id, error, orphanSchema: true },',
    to: '    log: { tenantId: tenant.id, error },',
    why: '`orphanSchema: true` is the whole difference between "a schema outlived its tenant and can be reclaimed now" and "an uninstall failed". Without it the ordering chosen by finding 2 of the round of 2026-11-06 rests on a report that does not distinguish the state it was chosen for, which is the defect root 14 found in the first place, restored one field at a time',
  },
  {
    n: 15,
    mustKill: 'spec',
    what: 'the reclaim command dropped from the message, so the diagnostic is unactionable',
    file: F.report,
    from: '      `outage. Reclaim it with: ${ORPHAN_RECLAIM_COMMAND}`,',
    to: '      `outage.`,',
    why: 'the actionable half, and the reason the whole report exists rather than a log line: without the command an operator waits out the retention window for a schema that could have been reclaimed immediately. A diagnostic that reports a state nobody can act on is `01-diagnosis.md`\'s R4 wearing a log level',
  },
  {
    n: 16,
    mustKill: 'spec',
    what: 'the cause read off `.message` rather than stringified, so a non-Error cause reports undefined',
    file: F.report,
    from: '  const error = dropError instanceof Error ? dropError.message : String(dropError)',
    to: '  const error = (dropError as Error).message',
    why: 'knex and Lucid both reject with values that are not always `Error`, and a driver may throw anything. This mutant makes the report say `undefined` as the cause of a state the operator has to act on, which is R6 in one expression: "I do not know" rendered in the same field as a real answer',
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
 * worth paying a second run for. Anything higher is a real kill and anything at or below the floor is
 * a life, and in both cases one run answers.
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

function runSelfTests() {
  for (const name of ['check-rls-probe-choke.mjs']) {
    const scan = join('scripts', name)
    const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
    if (suite.status !== 0) return { killed: true, detail: `${name} --self-test failed` }
    const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
    if (real.status !== 0) return { killed: true, detail: `${name} went red` }
  }
  return { killed: false, detail: 'the gate is green' }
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
 * which sends `SIGTERM`, and nothing was listening: five live mutations in four files sat behind a
 * green cadence. `SIGHUP` joins them because a run started from a shell that goes away gets that one,
 * and `uncaughtException` because an oracle that throws mid-campaign leaves the same mess as a kill.
 * It cannot cover `SIGKILL`, which no process can, so the rule a reader should take from this block is
 * the one the tree cannot enforce: never put a campaign behind a timeout, and if one is interrupted,
 * read the diff before trusting any gate.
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
 * campaign, and because it is the cheap answer to "does this campaign still measure the code it
 * names", which is the question nothing in `npm run check` asks of a campaign's targets.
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
console.log(`ready-window campaign: ${selected.length} mutant(s), three oracles\n`)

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
  const gate = runSelfTests()
  if (gate.killed) {
    killers.push('self-test')
    details.push(gate.detail)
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
