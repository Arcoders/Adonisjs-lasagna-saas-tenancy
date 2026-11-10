/**
 * CTR-02's breaker: does anything notice when the contract, the degraded mode or the boundary goes?
 *
 * THIS DIRECTORY NAMES NO ROUND THAT WAS SAT, and that is said here rather than left for somebody to
 * assume. The round-and-record loop was closed by the user's decision of 2026-11-07, "no mas
 * rondas", so wave 6 has no round and this pass has no lens. The `round-` prefix is the layout rule
 * 1 of `check-mutant-campaigns.mjs` discovers campaigns by, and nothing more. What that decision
 * costs is exactly what section F of
 * `WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md` says it costs: these repairs rest on
 * their witnesses and not on a reader. This campaign is the strongest substitute available, because
 * a spec that passes proves the mechanism works today and a dead mutant proves the spec would
 * NOTICE if it stopped.
 *
 * WHY IT EXISTS WHEN ITEM 1 OF THE SAME WAVE SHIPPED WITHOUT ONE. The tracer replaced a library with
 * a Node built-in and its spec drove the real channel, so the mechanism and the witness were the
 * same object. The breaker is a different kind of change: a 350-line carried service DELETED, nine
 * importers rewired, a container registration withdrawn, and a brand-new degraded code path whose
 * entire justification is that it trips. The degraded path in particular is one no host in this
 * repository can enter, because `opossum` is installed here, so without a mutant the only evidence
 * that its spec means anything is that it is green.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol.
 *   spec       `npm test` in packages/sol, against a declared floor of five. The mechanism lives in
 *              `tests/@guarantees/behavior/unit/breaker_contract.spec.ts`, which is the safety net
 *              section 5 of `12-contracts.md` asked for and could not have: the two files it names,
 *              `hardening/circuit_breaker*.spec.ts` and `satellite_db_down.spec.ts`, do not exist in
 *              this repository and nothing under `tests/` asserted anything about breaker behaviour
 *              before this wave.
 *   abi        `scripts/check-api-report.mjs`, `scripts/check-abi-foreign-types.mjs` and
 *              `scripts/check-barrel-covers-modules.mjs`. This is the oracle for the boundary rather
 *              than the behaviour, and it is the one CTR-02's own named mutant needs: returning an
 *              opossum type from a published method.
 *
 * WHAT NO ORACLE HERE CAN SEE, and the first one is a gap this wave leaves open on purpose.
 *   1. THE LAZY IMPORT HAS NO GUARD YET. Turning `import('opossum')` in the adapter into a static
 *      top-level import leaves tsc clean, the suite clean and every golden identical, because the
 *      package is installed on this machine and the type position is unchanged. What would catch it
 *      is CTR-01's `check-peer-ranges.mjs` and its undeclared-specifier rule, which item 3 of this
 *      wave writes and which `anchor-debt.json` still carries as debt. Until then the `.catch(() =>
 *      null)` of CTR-02's statement rests on review, and no mutant below claims otherwise.
 *   2. NO REAL DATABASE AND NO REAL OUTAGE. There is no integration or fault-injection tier in this
 *      package: the runner selects `@guarantees/**\/unit` and `@architecture/**` only, and
 *      `auditSuite` refuses a spec no run selects. So every probe here is a seam, and the assertion
 *      that a real driver's connect error is the error a circuit counts is not made anywhere.
 *   3. THE MARKER'S REDUNDANT HALVES, and this note grew after the first run rather than before it.
 *      The marker write inside `#onTransition` and the marker read at the head of `run` are both
 *      redundant with the circuit's own state WHILE the circuit is still in the map, because an open
 *      circuit of either kind already rejects `fire()` with `EOPENBREAKER` without touching the
 *      probe. They earn their place across EVICTION, which is why M6 is anchored on the eviction
 *      case and not on an ordinary one.
 *      `#ensureOpenMarker` is a third, defensive writer and it has NO witness here at all. Its
 *      mutant was M4 of the first run and it survived, correctly: `#onTransition` has already
 *      written the marker by the time anything is shed, so the state this writer exists for is
 *      "open circuit, no marker", which from this tier is unreachable. Under the fallback circuit
 *      the marker deadline and `openUntil` are computed from one `now()` call and expire together,
 *      and a circuit mid-trial is spared by the eviction loop; under the real library it needs
 *      opossum's own reset timer to disagree with the marker's deadline, which no case here can
 *      arrange. So the writer stays, because the window is real, and it is declared untested rather
 *      than defended by a mutant that cannot die.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-10/kill-breaker-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-10/kill-breaker-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  adapter: 'packages/sol/src/adapters/breaker_opossum.ts',
  contract: 'packages/sol/src/contracts/breaker.ts',
  binding: 'packages/sol/src/observability/breaker.ts',
  barrel: 'packages/sol/src/observability/index.ts',
  exporter: 'packages/sol/src/health/unpublished/metrics_exporter.ts',
}

const MUTANTS = [
  // ---- The degraded mode, which is the whole of the user's decision of 2026-11-10 ---------------
  {
    n: 1,
    mustKill: 'spec',
    what: 'the degraded trip removed, so a host without the peer has a breaker that cannot open',
    file: F.adapter,
    from: '        if (trialPending || consecutiveFailures >= tripAt) {',
    to: '        if (trialPending) {',
    why: "this is section 4's `TenantBreaker` row reverting to the state the carried body was actually in. That row says the protection survives the peer's absence because the markers are independent of opossum, and against the carried service that was FALSE: every marker was written by an opossum `'open'` event. With this mutant in place a host with no `opossum` installed fires a 5s `SELECT 1` on every request against a database that is never coming back, for ever, which is the cost the breaker exists to avoid",
  },
  {
    n: 2,
    mustKill: 'spec',
    what: 'a success stops resetting the consecutive counter, so scattered failures trip the circuit',
    file: F.adapter,
    from: "        successes++\n        consecutiveFailures = 0",
    to: '        successes++',
    why: "CONSECUTIVE is the whole word in this circuit's degradation: it trips on a run of failures because it has no rolling window to take a percentage of. Without the reset the counter is cumulative, so a tenant with one failure an hour and thousands of successes between them trips as surely as one that is actually down, and the breaker becomes a thing that opens eventually on every tenant. This mutant replaced the clamp mutant of the first run, which SURVIVED: the clamp to at least one was dead code, because the comparison sits in the `catch` after the increment, so zero and one are the same threshold. That survival is what deleted the clamp and corrected its docblock",
  },
  {
    n: 3,
    mustKill: 'spec',
    what: 'the probe ceiling removed from the degraded circuit, so a hanging probe blocks for ever',
    file: F.adapter,
    from: `        await Promise.race([
          probe(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Breaker probe timed out')), probeTimeoutMs)
            // The handle is unref()-ed for the reason \`shutdown_handles.ts\` records about this
            // service: it borrows the shared loop and must not be a handle the teardown drains.
            timer.unref?.()
          }),
        ])`,
    to: '        await probe()',
    why: "`PROBE_TIMEOUT_MS`'s own docblock calls itself the single value that decides how long a tenant request blocks on a dead database, and opossum enforces it through its `timeout` option. The degraded circuit has no library to enforce anything, so without this race the promise sol hands a middleware has no bound at all and a request waits on the driver's own connect timeout, which is a different number on every host and is not sol's to promise",
  },

  // ---- The markers, which only earn their place across an eviction ------------------------------
  {
    n: 4,
    mustKill: 'spec',
    what: 'eviction disabled, so the circuit map grows without any bound at all',
    file: F.adapter,
    from: `    const max = getConfig().circuitBreaker.maxTrackedCircuits
    if (this.#circuits.size < max) return`,
    to: `    const max = getConfig().circuitBreaker.maxTrackedCircuits
    if (max > 0) return`,
    why: "`circuitBreaker.maxTrackedCircuits` defaults to 5000 and is the only bound on this map, so with eviction disabled a fleet-wide outage holds one open circuit per tenant for as long as the process lives, each with its own rolling-stats intervals under the real library. This mutant replaced the marker-preservation mutant of the first run, which SURVIVED for a reason worth keeping: `#ensureOpenMarker` is a defensive SECOND writer, and `#onTransition` has already written the marker by the time anything is shed, so the state it exists for is unreachable from this tier. Note 3 below says what is left untested as a result",
  },
  {
    n: 6,
    mustKill: 'spec',
    what: "run stops reading the marker, so an evicted open tenant re-creates a CLOSED circuit",
    file: F.adapter,
    from: '    if (this.#markerOpen(tenantId)) throw openRejection()',
    to: '',
    why: "this is the read half of M4 and it fails in the same place: once the heavy circuit has been shed there is nothing left to answer, so `run` builds a FRESH circuit, which is closed by construction, and lets the probe through. Note 3 of this file's docblock is why this mutant is anchored on the eviction case and not on the ordinary one: while the circuit is still in the map, its own `fire()` already rejects without probing and this line is an optimisation rather than a control",
  },

  // ---- The create race, which concurrent traffic is the only thing that reaches -----------------
  {
    n: 5,
    mustKill: 'spec',
    what: 'the post-await re-read of the map removed, so racing probes build a circuit each',
    file: F.adapter,
    from: `    const raced = this.#circuits.get(tenantId)
    if (raced) {
      circuit.shutdown()
      return raced
    }
`,
    to: '',
    why: 'the library import is an await, and the map is read before it, so two probes for one tenant both find nothing and both proceed. Without the re-read each gets its own circuit with its own counters, the second overwrites the first in the map, and a tenant whose database dies under concurrent traffic accumulates one failure per circuit and never reaches a threshold. That is the defect that is invisible under serial traffic and certain under load, which is the traffic a breaker is for',
  },

  // ---- The classification the two middlewares depend on ------------------------------------------
  {
    n: 7,
    mustKill: 'spec',
    what: 'isOpenRejection always answers false, so an open breaker reads as a probe failure',
    file: F.adapter,
    from: "    return (err as { code?: unknown })?.code === 'EOPENBREAKER'",
    to: '    return false',
    why: "both middlewares branch on this to choose between `CircuitOpenException` and a dependency-unavailable mapping, so with this mutant a tripped tenant is reported to the caller as a fresh database failure on every request. The breaker still protects the database, and the operator loses the one signal that says why: the fast-fail is indistinguishable from the outage it exists to shield",
  },

  // ---- The R6 shape this wave removed from the operator's dashboard -----------------------------
  {
    n: 8,
    mustKill: 'tsc',
    what: 'the state gauge keyed by string again, which is how an unknown state reads as healthy',
    file: F.exporter,
    from: 'const CIRCUIT_STATE_VALUE: Record<CircuitState, number> = { CLOSED: 0, HALF_OPEN: 1, OPEN: 2 }',
    to: 'const CIRCUIT_STATE_VALUE: Record<string, number> = { CLOSED: 0, HALF_OPEN: 1, OPEN: 2 }',
    why: 'the carried renderer read this map through a `?? 0`, and `0` is the value of `CLOSED`, so a state the map did not know was scraped as a HEALTHY breaker: an absence folded into a real answer, on the operator dashboard, which is `01-diagnosis.md`\'s R6 shape exactly. The compiler is the control: under `noUncheckedIndexedAccess` a `Record<string, number>` index is possibly undefined, so the `??` cannot come back without the key type going with it',
  },

  // ---- The boundary, which is CTR-02's own named mutant ------------------------------------------
  {
    n: 9,
    mustKill: 'abi',
    what: "an opossum type on the published contract, which is the mutant CTR-02 names by name",
    file: F.contract,
    from: 'export interface TenantBreaker {',
    to: `import type OpossumCircuitBreaker from 'opossum'

export interface TenantBreaker {
  getCircuit(tenantId: string): OpossumCircuitBreaker
`,
    why: "CTR-02's `Mutant` field reads 'return an `opossum` `CircuitBreaker` from a published method: the scan goes red', and before this wave that sentence had no subject here at all: the service was declared under `src/observability/unpublished/`, so no golden ever carried an opossum identifier and `abi-foreign-types.json` had no row to empty. The published binding is what gave ABI-03 a subject for the breaker, and this mutant is the proof that it did",
  },
  {
    n: 10,
    mustKill: 'abi',
    what: 'the published binding dropped from the barrel, so the name a host imports is not published',
    file: F.barrel,
    from: "export * from './breaker.js'\n",
    to: '',
    why: "the spec imports the binding by path, so the behaviour stays green while the surface disappears: a host following the crosswalk's rename finds nothing to import. MFT-07's scan is the rule that sees it, because a module in a published entry's directory with no `export *` line is a violation, and the golden sees it too. This is the half of the three-file arrangement that a spec structurally cannot witness",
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

/** One suite run, reduced to its own tally. */
function specTally() {
  const out = spawnSync('npm', ['test', '--silent'], { cwd: PKG, encoding: 'utf8', shell: true })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  return tally ? Number(tally[3]) : undefined
}

/**
 * The spec oracle. The suite EXITS 1 on every run, because its floor is five deliberate failures,
 * so the exit code is not the signal and the tally is. A probe written in the pass of 2026-11-05
 * read that exit code as a kill and reported green over three real holes.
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

/**
 * The boundary oracle: the golden gate, ABI-03's scan and MFT-07's barrel scan.
 *
 * The golden gate needs the BUILD, because api-extractor reads the emitted declarations, so a build
 * runs first and a build that fails is itself a kill. Each child is spawned directly and its
 * `status` read, with no shell between them: a pipe would hand back the pipe's own exit code, which
 * is finding 7 of the wave 4 record and the incident of 2026-11-08 in one.
 */
function runAbi() {
  const build = spawnSync('npm', ['run', 'build', '--silent'], {
    cwd: PKG,
    encoding: 'utf8',
    shell: true,
  })
  if (build.status !== 0) return { killed: true, detail: 'the package no longer builds' }

  for (const name of [
    'check-api-report.mjs',
    'check-abi-foreign-types.mjs',
    'check-barrel-covers-modules.mjs',
  ]) {
    const scan = join('scripts', name)
    const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
    if (real.status !== 0) return { killed: true, detail: `${name} went red` }
  }
  return { killed: false, detail: 'the surface is unchanged' }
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
 * What killed the run of 2026-11-03 was a `timeout`, which sends `SIGTERM`, and nothing was
 * listening: five live mutations in four files sat behind a green cadence. `SIGHUP` joins them
 * because a run started from a shell that goes away gets that one, and `uncaughtException` because
 * an oracle that throws mid-campaign leaves the same mess as a kill. It cannot cover `SIGKILL`,
 * which no process can, so the rule a reader should take from this block is the one the tree cannot
 * enforce: never put a campaign behind a timeout, and if one is interrupted, read the diff before
 * trusting any gate. This campaign also rewrites the BUILD through its abi oracle, so an interrupted
 * run leaves `packages/sol/build` holding a mutant's declarations even once the sources are back.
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
console.log(`breaker campaign: ${selected.length} mutant(s), three oracles\n`)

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
  const abi = runAbi()
  if (abi.killed) {
    killers.push('abi')
    details.push(abi.detail)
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

// The abi oracle rebuilt the package against each mutant, so the build is left matching the restored
// sources rather than whichever mutant ran last.
spawnSync('npm', ['run', 'build', '--silent'], { cwd: PKG, encoding: 'utf8', shell: true })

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
