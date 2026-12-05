#!/usr/bin/env node
/**
 * The mutant campaign for EGR-07 and EGR-08, the advisory lock allocator.
 *
 * THE SUBJECT. Two scopes hashing to one key over-serialize, which is a latency event. The shape
 * this invariant is actually about is the INVERSE: two writers that must share a key deriving
 * different ones, which leaves a critical section unguarded while both sides believe it is held. The
 * allocator makes the first confined to one owner and the second a compile error, and the two
 * mutants below that answer to the SCAN are the two holes the compiler cannot see.
 *
 * ## TWO ORACLES, AND THE SPLIT IS THE INVARIANT'S OWN
 *
 * EGR-07 names four mutants and they do not answer to the same thing. A raw lock in a template
 * literal and a cast to the brand change no behaviour any spec can observe, and
 * `scripts/check-advisory-lock-choke.mjs` is their oracle. The transition's ORDER, the boot
 * assertion and the session release are behaviour, and the suite is theirs.
 *
 * ## WHAT IS NOT PLANTED, with its reason
 *
 * The `pg_locks` observation EGR-08's guard field describes is not a mutant: it is the acceptance
 * item that turns this design's central assumption, that PostgreSQL's single-key and two-key spaces
 * are disjoint, into a fact, and it needs a real engine rather than a plant. It is owed by the
 * integration tier and named in the record rather than counted here.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-egr07-egr08-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-egr07-egr08-mutants.mjs --dry-run
 * One:      node design/sol-build/_evidence/round-2026-12-04/kill-egr07-egr08-mutants.mjs --only 3
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  mint: 'packages/sol/src/sdk/advisory_lock_key.ts',
  choke: 'packages/sol/src/isolation/advisory_lock.ts',
  chain: 'packages/sol/src/audit/unpublished/chain_core.ts',
}

const MUTANTS = [
  {
    n: 1,
    what: "EGR-07's second mutant: core's own raw lock back in the chain writer",
    file: F.chain,
    from: '        const lock = await takeAdvisoryLock(trx, advisoryLockKey(',
    to:
      "        await trx.rawQuery('SELECT pg_try_advisory_xact_lock(1)') // plant EGR-07 mutant 1\n" +
      '        const lock = await takeAdvisoryLock(trx, advisoryLockKey(',
    oracle: 'scan',
    why: "the spelling the invariant names, `pg_try_advisory_xact_lock`, which the literal `pg_advisory` does not contain: a scan keyed on that literal stayed green on it and that is what made an earlier draft's guard inert. It changes no behaviour a spec can see, because the lock it takes is simply redundant",
  },
  {
    n: 2,
    what: "EGR-07's first mutant: a number cast into the brand",
    file: F.chain,
    from: '        const lock = await takeAdvisoryLock(trx, advisoryLockKey(',
    to:
      '        const planted = 0x4c41 as unknown as AdvisoryLockKey // plant EGR-07 mutant 2\n' +
      '        void planted\n' +
      '        const lock = await takeAdvisoryLock(trx, advisoryLockKey(',
    oracle: 'scan',
    why: 'a well formed key of the right magnitude and the wrong provenance. It is the hole neither the compiler nor rule 1 can see: the type is satisfied and no lock statement appears, which is why the brand spellings are a rule of their own',
  },
  {
    n: 3,
    what: 'the transition inverted: the legacy key taken SECOND',
    file: F.choke,
    from: '    await takeLegacy(client, options.legacy, ADVISORY_FUNCTIONS.transaction[options.contention])',
    to:
      '    // plant EGR-07 mutant 3: taken after the allocated key instead of before it\n' +
      '    const plantedLater = () =>\n' +
      '      takeLegacy(client, options.legacy, ADVISORY_FUNCTIONS.transaction[options.contention])',
    oracle: 'spec',
    caught: 'the legacy key is taken FIRST, so a rolling deploy still excludes itself',
    why: 'the order is the whole value of the carrier. Taken in this order a new node holds the new key and waits on the old one while an old node holding the old key waits on nothing, so both believe they hold the section: the exact state the transition exists to prevent, reachable only across a rolling deploy and invisible to every type',
  },
  {
    n: 4,
    what: "EGR-07's fourth mutant: two owners sharing a class",
    file: F.mint,
    from: '  ledger_reconcile: SOL_ADVISORY_CLASS_BAND.min + 0x02,',
    to: '  ledger_reconcile: SOL_ADVISORY_CLASS_BAND.min + 0x01, // plant EGR-07 mutant 4',
    oracle: 'spec',
    caught: 'NULL ARM: a satellite inside the band and off sol classes boots clean',
    why: "the total `Record` forces only that every owner HAS a class, so this compiles: the audit chain and the reconcile doctor would share one lock space and their scopes would over-serialise silently. It dies by the case that calls the boot assertion over the REAL table, which is the one case that would notice",
  },
  {
    n: 5,
    what: 'the session lock never released',
    file: F.choke,
    from: '    if (held) {',
    to: '    if (false && held) { // plant EGR-07 mutant 5',
    oracle: 'spec',
    caught: 'the session form RELEASES in a finally, even when the body throws',
    why: 'a session lock lives on the CONNECTION and the connection goes back to the pool, so a leak is a lock the next borrower cannot explain and cannot release. It is why the duration is in the choke at all rather than left to a caller',
  },
  {
    n: 6,
    what: "EGR-08's row ignored: the rendezvous emitting the two-key form",
    file: F.choke,
    from: '    const res = await client.rawQuery(row.statement)',
    to:
      "    const res = await client.rawQuery('SELECT pg_try_advisory_xact_lock(?, hashtext(?)) AS ok', [\n" +
      '      1,\n' +
      "      'lucid', // plant EGR-07 mutant 6\n" +
      '    ])',
    oracle: 'spec',
    caught: 'the rendezvous emits the row own statement, in the single-key space',
    why: "the shape that looks tidier and is worthless: a two-key form never contends with Lucid's single-key lock, so the doctor would always report acquired and reconciliation would run beside a migration with no observable difference from success. It is the reason the row carries the space as a discriminant",
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.mint,
    from: '/** An owner of part of the advisory key space, as the element type of the array above. */',
    to: '/** plant EGR-07 null mutant. The element type of the array above. */',
    oracle: 'both',
    why: 'a campaign where everything is red proves nothing. The scan must stay silent and the suite must stay at its floor over an edit that changes no behaviour',
  },
]

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

function apply(rel, from, to) {
  const text = read(rel)
  const occurrences = text.split(from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  write(rel, text.replace(from, () => to))
  return { ok: true }
}

function runScan() {
  const out = spawnSync(
    process.execPath,
    [join(ROOT, 'scripts', 'check-advisory-lock-choke.mjs')],
    { cwd: ROOT, encoding: 'utf8', timeout: 300_000 }
  )
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  return {
    red: out.status === 1,
    rules: [...text.matchAll(/VIOLATION {2}(rule \d)/g)].map((m) => m[1]),
  }
}

/**
 * Read the suite's output with an explicit buffer and a no-tally branch that SAYS what it saw.
 *
 * Both are corrections from EGR-05's campaign an hour earlier: a plant that names symbols its
 * module does not import throws at ESM load, the runner never reaches a summary, and a branch that
 * answers only "the runner printed no tally" sends the next reader to the likeliest cause rather
 * than the real one.
 */
function runSpecs() {
  const out = spawnSync('npm', ['test', '--silent'], {
    cwd: PKG,
    encoding: 'utf8',
    shell: true,
    maxBuffer: 1 << 28,
  })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  if (!tally) {
    return {
      ran: false,
      killed: false,
      names: [],
      detail:
        `the runner printed no tally (status ${out.status}, ${text.length} bytes, tail: ` +
        `${text.slice(-300).split('\n').join(' | ')})`,
    }
  }
  const failed = Number(tally[3])
  return {
    ran: true,
    killed: failed > SPEC_FAILURE_FLOOR,
    names: [...text.matchAll(/sol failing test: (.+)/g)].map((m) => m[1].trim()),
    detail: `${failed} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
  }
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

const missing = []
for (const m of MUTANTS) {
  const text = read(m.file)
  const n = text.split(m.from).length - 1
  if (n !== 1) missing.push(`mutant ${m.n}: ${n} occurrence(s) of its target in ${m.file}`)
}
if (missing.length > 0) {
  console.error(
    'kill-egr07-egr08-mutants: the campaign has drifted off the code it names, nothing planted:'
  )
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-egr07-egr08-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s)`
  )
  process.exit(0)
}

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
const restoreAll = () => {
  for (const [rel, text] of originals) write(rel, text)
}
process.on('exit', restoreAll)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restoreAll()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restoreAll()
  console.error('kill-egr07-egr08-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

const baseline = runScan()
if (baseline.red) {
  console.error('kill-egr07-egr08-mutants: the scan is already red on a clean tree, nothing planted')
  process.exit(1)
}

const ORIGINAL_FLOOR = [
  'it registers when the application cannot',
  'the two answers come from the application root and from nothing else',
  'a hoisted application that can resolve the legacy kernel is refused at register()',
  'an ISOLATED application that can resolve it is refused too',
  'an application without it registers cleanly, under either layout',
]

const findings = []
let alive = 0
console.log(
  `kill-egr07-egr08-mutants: ${selected.length} mutant(s), oracles = check-advisory-lock-choke.mjs and the sol suite`
)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const scan = m.oracle === 'spec' ? null : runScan()
  const specs = m.oracle === 'scan' ? null : runSpecs()
  restoreAll()

  if (m.n === 0) {
    const scanOk = scan !== null && !scan.red
    const specOk = specs !== null && specs.ran && !specs.killed
    const ok = scanOk && specOk
    console.log(
      `  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (scan ${scanOk ? 'green' : 'RED'}, specs ${specs?.detail ?? 'not run'}) ${m.what}`
    )
    if (!ok) findings.push(`the null mutant was not green in both oracles`)
    continue
  }

  if (m.oracle === 'scan') {
    const ok = scan.red
    console.log(
      `  ${ok ? 'dead ' : 'ALIVE'} mutant ${m.n}  (scan ${ok ? scan.rules.join(', ') : 'GREEN'}) ${m.what}`
    )
    if (!ok) {
      alive += 1
      findings.push(`mutant ${m.n} SURVIVED the scan: ${m.what}`)
    }
    continue
  }

  if (!specs.ran) {
    findings.push(`mutant ${m.n}: ${specs.detail}`)
    continue
  }
  if (!specs.killed) {
    alive += 1
    console.log(`  ALIVE mutant ${m.n}  (${specs.detail}) ${m.what}`)
    findings.push(`mutant ${m.n} SURVIVED: ${m.what}. Expected "${m.caught}"`)
    continue
  }
  const byIts = specs.names.some((n) => n === m.caught)
  console.log(
    `  dead  mutant ${m.n}  (${specs.detail}; ${byIts ? 'by its own case' : 'NOT by its own case'}) ${m.what}`
  )
  if (!byIts) {
    findings.push(
      `mutant ${m.n} died, but NOT by the case it names ("${m.caught}"). It failed: ${specs.names.filter((n) => !ORIGINAL_FLOOR.includes(n)).join(' | ') || '(only the floor)'}`
    )
  }
}

restoreAll()
console.log(
  `kill-egr07-egr08-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
