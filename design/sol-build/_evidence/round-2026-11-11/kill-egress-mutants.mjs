/**
 * `15-egress.md`'s byte ceiling: does anything notice when the bound comes off, or moves to the
 * wrong side of the buffer?
 *
 * THIS DIRECTORY NAMES NO ROUND THAT WAS SAT. The round-and-record loop was closed by the user's
 * decision of 2026-11-07, "no mas rondas", so node B2 of
 * `PLAN-2026-11-11-dag-parallel-execution.md` has no lens. The `round-` prefix is the layout rule 1
 * of `check-mutant-campaigns.mjs` discovers campaigns by, and nothing more. A dead mutant is the
 * strongest substitute available: a green spec proves a mechanism works today and a dead mutant
 * proves the spec would NOTICE if it stopped.
 *
 * WHY THIS CAMPAIGN IS MOSTLY ABOUT ONE ASSERTION. EGR-01's third mutant field is unusually
 * specific and it is the reason this file exists: "remove the counter from the transport's data loop
 * and keep `readBounded` intact. The two existing mutants stay green, because the helper still
 * refuses, and only the byte-count spec goes red, which is the observation that the caller-side
 * layer alone was never a memory ceiling." So most of what is planted here is designed to be
 * invisible to a refusal test, and the oracle that catches it is one assertion about how many bytes
 * a real listener managed to write.
 *
 * THE MEASUREMENT THAT CALIBRATED IT, taken on 2026-11-11 against a 256 MiB body. With the counter
 * in the data loop the server managed 2_883_584 bytes and the call refused. With it removed the
 * server wrote all 268_435_456 and the call RETURNED, because the client had buffered a quarter of
 * a gigabyte: the ledger's F7 reproduced. The 2.75 MiB that remain are the kernel send buffer plus
 * Node's high-water mark, they do not grow with the body, and they were never in the client's heap.
 *
 * THE THREE ORACLES
 *   tsc      `npm run typecheck`, in the package the mutant edits and in `packages/ai`, which is
 *            where a required option's absence lands as five compile errors.
 *   sol      `npm test` in `packages/sol`, against a declared floor of FIVE. The suite exits 1 on
 *            every run because of that floor, so the exit code is not the signal and the tally is.
 *   scan     `scripts/check-bounded-reads.mjs`, EGR-01's own scan, which is the only oracle that
 *            sees a buffered read reappear while every ceiling stays in place.
 *
 * ONE NULL ARM AND ONE DECLARED RESIDUE, and the difference is the point. M8 must change nothing
 * and a kill on it is a finding. M3 is a REAL defect that nothing in any tier here can see, carried
 * with `expect: 'alive'` because that is the only shape the harness has for it; its row says so in
 * those words, because a hole filed as a property is how a campaign comes to overstate itself.
 *
 * THE RUN OF 2026-11-11 CAME BACK DIRTY WITH FOUR, and three were this file rather than the code:
 * M2 survived because its spec slept for a fixed 150ms and sampled a number still growing, M7 was
 * declared against the suite while its own last sentence said the compiler would take it, and M9
 * was a null arm whose edit was narrower than its sentence, so it measured that sentence's
 * negation. That last one is M12 of the metering campaign repeated, which is why it is written here
 * as well as there.
 *
 * A CAMPAIGN THAT ONLY PLANTS FAILURES cannot tell a suite that works from a suite that is red
 * at everything, which is what M8 is for.
 *
 * WHAT NO ORACLE HERE CAN SEE.
 *   1. THE TRUSTED-HOST ROUTE. It needs a listener with a certificate on an allowlisted hostname,
 *      which is the `@integration` tier sol does not have, and `EGR-01|spec` in `anchor-debt.json`
 *      says so. The loopback hatch exercises the same non-pinned machinery, so what is missing is
 *      the TLS wiring rather than the ceiling's logic.
 *   2. A SATELLITE KEYING A TOTAL MAP ON THE FAILURE UNION. EGR-02's whole argument is about an
 *      ordering: today no such map exists, which is why the member is free to add now. M7 plants
 *      the only half of that claim this tree can hold.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-11/kill-egress-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-11/kill-egress-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const SOL_FAILURE_FLOOR = 5

const F = {
  fetch: 'packages/sol/src/egress/safe_fetch.ts',
  scan: 'scripts/check-bounded-reads.mjs',
  spec: 'packages/sol/tests/@guarantees/security/unit/safe_fetch_ceiling.spec.ts',
  embed: 'packages/ai/src/egress/providers/openai_compatible_embedding_provider.ts',
}

const MUTANTS = [
  {
    n: 1,
    mustKill: 'sol',
    what: "THE COUNTER REMOVED FROM THE DATA LOOP, which is EGR-01's own third mutant",
    file: F.fetch,
    from: '          if (seen > opts.maxBytes) {',
    to: '          if (false as boolean) {',
    why: "the mutant the invariant asks for in those words, and the one the byte-count assertion exists for. `readBounded` is untouched, so a caller that buffers still refuses and every refusal test stays green; what changes is that the transport reads the WHOLE body first. Measured: the client buffers 256 MiB and the call returns. That is the ledger's F7, the critical row on this surface, and the only thing that sees it is the count of what the server managed to write",
  },
  {
    n: 2,
    mustKill: 'sol',
    what: 'the socket left alive past the ceiling, so the refusal arrives and the transfer does not stop',
    file: F.fetch,
    from: '            res.destroy()',
    to: '            // the socket is left to finish',
    why: "half a ceiling, and the half that is easy to lose in a refactor. The promise still rejects with `too-large`, so a caller sees exactly the right error, and the socket keeps delivering a body nobody will read: the bytes are off the heap because `chunks` was released, and the connection and the sender's bandwidth are not. The byte count is what notices, which is the same oracle as M1 measuring a different half of the same line",
  },
  {
    n: 3,
    expect: 'alive',
    what: 'DECLARED RESIDUE, not a null arm: the partial body kept instead of released',
    file: F.fetch,
    from: '            chunks.length = 0',
    to: '            // the chunks are left where they are',
    why: "IT SURVIVED, IT WAS DECLARED AS A KILL, AND THE DECLARATION WAS WRONG RATHER THAN THE LINE. `chunks.length = 0` releases the bytes already read at the moment of the refusal; without it they stay referenced by the data handler's closure until the promise settles and the handler is collected, so a ceiling of a gigabyte holds a gigabyte during the refusal, which is a ceiling that costs what it refuses. Nothing in any tier this repository has can see that: the reference is about to be collected anyway, the only honest oracle is a heap snapshot, and a spec that asserted on one would fail on a garbage collector's schedule rather than on a defect. So this row is a DECLARATION and not a guard. `expect: 'alive'` is the only shape the harness has for 'this is real and nothing watches it', and calling it a null arm without saying so is how a hole comes to read as a property. The line stays because it is right, and what holds it is review",
  },
  {
    n: 4,
    mustKill: 'tsc',
    what: 'the ceiling made optional again, which is the optionality construct going',
    file: F.fetch,
    from: '  maxBytes: number',
    to: '  maxBytes?: number',
    why: "EGR-01's corrected mechanism is `00-foundation.md`'s optionality construct: 'a call without a ceiling does not compile'. Optional, the field is a number a caller may forget, and `00-foundation.md`'s own name for that state is 'I did not think about how big this could be' having a spelling. The typecheck in `packages/ai` is what fires, because `opts.maxBytes` stops being a `number` at the three places the transport reads it",
  },
  {
    n: 5,
    mustKill: 'sol',
    what: 'the streaming branch handed out unwrapped, so the option is honoured on one mode and not another',
    file: F.fetch,
    from: `          resolve(
            boundedBody(
              new Response(Readable.toWeb(res) as ReadableStream, { status, headers: outHeaders }),
              opts.maxBytes
            )
          )`,
    to: `          resolve(
            new Response(Readable.toWeb(res) as ReadableStream, { status, headers: outHeaders })
          )`,
    why: "F38's shape on this exact seam, which `15-egress.md` names: a required option read on two modes and ignored on two. The buffered path still refuses, the required field is still required, and a streaming caller gets an unbounded body. The invariant is explicit that this is what the second wrapper exists for, 'so that a required option is not read on two modes and ignored on two'",
  },
  {
    n: 6,
    mustKill: 'scan',
    what: 'the buffered read put back, with every ceiling left in place',
    file: F.embed,
    from: '    const bounded = await readBounded(res, embeddingsResponseCeiling(request.input.length))\n    return parseOpenAiEmbeddings(JSON.parse(bounded), model)',
    to: '    return parseOpenAiEmbeddings(await res.json(), model)',
    why: "the line this scan found on its first run over the real workspace, restored. Nothing else changes: the dial still carries a ceiling, the transport still counts, and the typecheck and the suite are both silent, because the body IS bounded. What the scan buys is the two things its docblock claims and no more: a reader's own ceiling can be tighter than the dial's, and `readBounded` would otherwise be a helper nobody calls, which is the R4 shape",
  },
  {
    n: 7,
    mustKill: 'tsc',
    what: "the fifth failure kind removed from the array, which is EGR-02's subject",
    file: F.fetch,
    from: "  'too-large',\n] as const",
    to: '] as const',
    why: "EGR-02 is an ordering constraint rather than a fix: the union is published, rails are being written against it, and a member added after they ship turns their exhaustive maps red in packages that were correct when written. THIS ROW WAS DECLARED AGAINST THE SUITE AND ITS OWN LAST SENTENCE SAID OTHERWISE, which the run then settled: removing the member breaks the three throw sites that name it, so `tsc` takes it before any suite runs, and the spec's handler `Record` never gets to fire. The declaration moved rather than the mutant, and what it now records is the stronger property: the member cannot leave the array and leave a compiling program",
  },
  {
    n: 8,
    expect: 'alive',
    what: 'NULL ARM: the running total read through a differently named local',
    file: F.fetch,
    from: '        let seen = 0\n        let refused = false',
    to: '        let counted = 0\n        let seen = counted\n        let refused = false',
    why: "the same arithmetic through one more binding, which must change nothing. If it DIED, the suites would be pinning the shape of an expression rather than the bound it enforces, and every kill above would be worth less than it looks",
  },
  {
    n: 9,
    expect: 'alive',
    what: 'NULL ARM: a sixth failure kind added to the array AND to the one map over it',
    file: F.fetch,
    from: "  'too-large',\n] as const",
    to: "  'too-large',\n  'planted',\n] as const",
    extra: [
      {
        file: F.spec,
        from: "      'too-large': 'raise the ceiling or ask for less',",
        to: "      'too-large': 'raise the ceiling or ask for less',\n      'planted': 'a sixth kind, added with its arm',",
      },
      {
        file: F.spec,
        from: '    assert.lengthOf(SAFE_FETCH_FAILURE_KINDS, 5)',
        to: '    assert.lengthOf(SAFE_FETCH_FAILURE_KINDS, 6)',
      },
    ],
    why: "EGR-02's claim is that a member costs ONE LINE while no consumer keys a total map on the union, and the first version of this arm planted only the array, so it died at the `tsc` of the spec's own handler `Record` and proved the opposite of its sentence. THAT IS THE SAME MISTAKE M12 OF THE METERING CAMPAIGN MADE, two days' work apart: an arm whose edit is narrower than its description measures the description's negation. It now adds the member, its arm in the one map that exists, and the count the spec pins, which is the whole of what 'one line' costs here. M7 and this one plant the same anchor in opposite directions, which is what makes the pair worth having",
  },
]

/**
 * The edits one mutant makes, in order.
 *
 * Most are one replacement in the mutant's own file. M9 needs more: EGR-02's claim is about what a
 * new member COSTS, so an arm that plants the member without its handler arm measures the cost of
 * forgetting the arm, which is the opposite of the claim. `extra` carries the rest, each with its
 * own file.
 */
function editsOf(mutant) {
  return [{ file: mutant.file, from: mutant.from, to: mutant.to }, ...(mutant.extra ?? [])]
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8')
}
function write(rel, text) {
  writeFileSync(join(ROOT, rel), text)
}

function typecheckFails(pkg) {
  const out = spawnSync('npm', ['run', 'typecheck', '--silent'], {
    cwd: join(ROOT, 'packages', pkg),
    encoding: 'utf8',
    shell: true,
  })
  return out.status !== 0
}

/** Every package whose typecheck can see a mutation of this file. */
function reach(file) {
  if (file === F.fetch) return ['sol', 'ai']
  if (file === F.embed) return ['ai']
  return []
}

function runTsc(file) {
  const red = reach(file).filter(typecheckFails)
  return {
    killed: red.length > 0,
    detail: red.length ? `typecheck red in ${red.join(', ')}` : 'typecheck clean',
  }
}

/**
 * The suite oracle against sol's declared floor of five.
 *
 * The exit code is NOT the signal: the suite exits 1 on every run including a clean one, and a
 * probe written in the pass of 2026-11-05 read that code as a kill and reported green over three
 * real holes. A build is required first, because the ceiling spec drives a real listener through
 * the compiled transport.
 */
function runSol() {
  const built = spawnSync('npm', ['run', 'build', '--silent'], {
    cwd: join(ROOT, 'packages', 'sol'),
    encoding: 'utf8',
    shell: true,
  })
  if (built.status !== 0) return { killed: true, detail: 'sol does not build' }
  const out = spawnSync('npm', ['test', '--silent'], {
    cwd: join(ROOT, 'packages', 'sol'),
    encoding: 'utf8',
    shell: true,
  })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const line = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  if (line === null) return { killed: true, detail: 'the runner printed no tally' }
  const failed = Number(line[3])
  return { killed: failed > SOL_FAILURE_FLOOR, detail: `sol: ${failed} failed against a floor of ${SOL_FAILURE_FLOOR}` }
}

/**
 * EGR-01's scan, spawned directly with no shell between.
 *
 * A pipe would hand back the pipe's own exit code, which is finding 7 of the wave 4 record and the
 * incident of 2026-11-08 in one. It needs no build, because the gate reads sources.
 */
function runScan() {
  const scan = spawnSync(process.execPath, [join('scripts', 'check-bounded-reads.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return {
    killed: scan.status !== 0,
    detail: scan.status === 0 ? 'every read is bounded' : 'check-bounded-reads went red',
  }
}

/**
 * The dry run: does every edit still name code that is there?
 *
 * It plants nothing. `check-mutant-campaigns.mjs` reads this branch off the parse tree before it
 * will spawn this file at all, because a campaign that ignored the flag would plant nine mutants
 * across two packages inside a guard register run and leave them there.
 */
if (process.argv.includes('--dry-run')) {
  let missing = 0
  for (const mutant of MUTANTS) {
    for (const edit of editsOf(mutant)) {
      if (!read(edit.file).includes(edit.from)) {
        console.log(`MISSING  M${mutant.n}  ${edit.file}  ${JSON.stringify(edit.from.slice(0, 70))}`)
        missing += 1
      }
    }
  }
  console.log(
    missing === 0
      ? `dry run: all ${MUTANTS.length} mutant(s) still name code that is there`
      : `dry run: ${missing} target(s) absent, so the campaign has stopped measuring what it names`
  )
  process.exit(missing === 0 ? 0 : 1)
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
 * listening: five live mutations in four files sat behind a green cadence.
 */
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restore()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restore()
  console.error(error)
  process.exit(1)
})

const results = []
console.log(`egress campaign: ${selected.length} mutant(s), three oracles, one null arm and one declared residue\n`)

for (const mutant of selected) {
  let applicable = true
  for (const edit of editsOf(mutant)) {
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
  const tsc = runTsc(mutant.file)
  if (tsc.killed) {
    killers.push('tsc')
    details.push(tsc.detail)
  }
  // A package whose typecheck is red cannot build or run its suite, and a tally that never printed
  // would read as a kill by the wrong oracle.
  if (!tsc.killed) {
    const sol = runSol()
    if (sol.killed) {
      killers.push('sol')
      details.push(sol.detail)
    }
    const scan = runScan()
    if (scan.killed) {
      killers.push('scan')
      details.push(scan.detail)
    }
  }

  restore()

  const detail = `${killers.length === 0 ? 'nothing fired' : killers.join(' + ')}: ${details.join('; ')}`
  const verdict =
    mutant.expect === 'alive'
      ? killers.length === 0
        ? 'survived (null arm)'
        : `NULL ARM DIED (${killers.join(' + ')})`
      : killers.length === 0
        ? 'ALIVE'
        : killers.includes(mutant.mustKill)
          ? 'killed'
          : `KILLED WITHOUT ITS OWN ORACLE (${killers.join(' + ')}, needs ${mutant.mustKill})`
  results.push({ ...mutant, verdict, killers, detail })
  console.log(`  M${mutant.n}  ${verdict.padEnd(44)} ${mutant.what}  [${detail}]`)
}

// The tree is restored, and the build in it is whatever the last mutant left behind, so it is
// rebuilt before the run ends. A campaign that leaves a mutated build directory behind is a
// campaign whose next reader runs the cadence against bytes nobody wrote.
spawnSync('npm', ['run', 'build', '--silent'], {
  cwd: join(ROOT, 'packages', 'sol'),
  encoding: 'utf8',
  shell: true,
})

const alive = results.filter((r) => r.verdict === 'ALIVE')
const wrong = results.filter((r) => r.verdict.startsWith('KILLED WITHOUT'))
const nullDied = results.filter((r) => r.verdict.startsWith('NULL ARM DIED'))
const stale = results.filter((r) => r.verdict === 'NO LONGER APPLICABLE')

console.log(
  `\negress campaign: ${results.length} judged, ${alive.length} alive, ${wrong.length} killed by the wrong oracle, ` +
    `${nullDied.length} null arm(s) died, ${stale.length} no longer applicable`
)
for (const r of [...alive, ...wrong, ...nullDied]) {
  console.log(`\nM${r.n}  ${r.verdict}\n  ${r.what}\n  ${r.why}`)
}
process.exit(alive.length + wrong.length + nullDied.length + stale.length === 0 ? 0 : 1)
