#!/usr/bin/env node
/**
 * The mutant campaign for BGD-03 and BGD-04, the two invariants whose statements were already true.
 *
 * ## WHY ONE CAMPAIGN FOR TWO INVARIANTS, AND WHY EVERY ORACLE HERE IS A GATE
 *
 * Both of these invariants landed with no code change to the behaviour they govern, because the
 * behaviour was already right: `TenantSchedule` has never had a width, `runTick` has always been
 * serial and dispatch-only, and `bullmq` has always been named by one module behind an
 * `import type` and a dynamic `import()`. What neither had was anything holding it there, and the
 * edits that break them are all one-token edits that COMPILE AND SHIP: a field added to an
 * interface, a `connect(` inside a loop, the word `type` dropped from an import.
 *
 * So there is no spec oracle to be had, and not for want of trying. A spec for BGD-03's rule 1
 * would assert that an interface has no member, which TypeScript answers at compile time and `tsx`
 * does not check; a spec for BGD-04's rule 2 would have to observe a module's import being eager,
 * which means importing it in a process without the optional peer installed, which is EGR-06's
 * harness and not a unit case. Both are declaration-shaped, and a declaration is not a behaviour.
 * The null arm is therefore the one place the suite is consulted, and it is consulted to prove that
 * the suite is not what is being measured.
 *
 * ## THE MUTANT THAT MATTERS MOST IS NUMBER 6
 *
 * It is not either invariant's: it reproduces the FALSE CLAIM this pass found, the semaphore's
 * comment asserting that the bulk paths' combined connections can never exceed the budget "even
 * when a caller fans work out without its own clamp". Four call sites, three consumption shapes,
 * one of them permit-less. Mutant 6 adds a fifth call site and watches rule 3 refuse it, which is
 * the only thing that keeps the corrected paragraph from going stale the way the one it replaced
 * did.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-bgd03-bgd04-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-bgd03-bgd04-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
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
  schedule: 'packages/sol/src/plugin/schedule.ts',
  scheduler: 'packages/sol/src/jobs/unpublished/tenant_scheduler_service.ts',
  budget: 'packages/sol/src/isolation/unpublished/operational_budget.ts',
  adapter: 'packages/sol/src/adapters/queue_bullmq.ts',
  contract: 'packages/sol/src/contracts/queue.ts',
  observability: 'packages/sol/src/observability/queue.ts',
}

/** A mutant that adds a whole FILE, which rule 3's both-directions half needs. */
const NEW_READER = 'packages/sol/src/isolation/unpublished/burst_pool.ts'

const TICK = 'check-tick-fanout-derived.mjs'
const LAZY = 'check-queue-stays-lazy.mjs'

const MUTANTS = [
  {
    n: 1,
    what: 'a `concurrency` width on TenantSchedule, which is the invariant\'s own Mutant field',
    file: F.schedule,
    from: '  readonly kind: \'schedule\'',
    to: "  readonly kind: 'schedule'\n  readonly concurrency?: number // plant BGD-03 mutant 1",
    gate: TICK,
    caught: 'the gate reports that TenantSchedule declares a width',
    why: "the edit BGD-03 exists to refuse, and it is the one somebody writes in good faith: a plugin author with a thousand tenants asks for a fan-out knob, the field is optional, every existing host keeps working, and now two numbers have to agree. Note what the plant does NOT need: no code reads the field, which is the point, because a published knob nothing honours is the R4 shape and a published knob something honours is the collision",
  },
  {
    n: 2,
    what: 'a connection opened inside the tick\'s fan-out',
    file: F.scheduler,
    from: '            await queue.dispatch(',
    to: '            await admitTenantScope({ tenant, entry: \'tick\', accepts: [\'serve\'] }) /* plant BGD-03 mutant 2 */\n            await queue.dispatch(',
    gate: TICK,
    caught: 'the gate reports a connection-opening call inside runTick',
    why: 'the edit that would give BGD-03 a subject again. `repo.each` awaits each callback, so the width stays one and this would not exhaust anything today; what it does is move the per-tenant connection from the worker, where the host owns the concurrency, into the tick, where nothing derives a width at all. The invariant would then be unsatisfied and nothing else in the tree would say so',
  },
  {
    n: 3,
    what: 'the budget clamp reading the hard-ceiling field instead of the one answer',
    file: F.budget,
    from: '  const ceiling = connectionCeiling()',
    to: '  const ceiling = iso?.maxTenantConnectionsHardCeiling // plant BGD-03 mutant 3',
    gate: TICK,
    caught: 'the gate reports that the clamp stopped going through connectionCeiling()',
    why: "the drift F88's derivation exists to prevent, and it is invisible in every other way: the field IS what the ceiling comes from on a host that configured one, so this reads identically on most hosts and silently stops following the derived share on exactly the host the derivation was built for. The module's own comment argues the indirection in place; this is what makes the comment a control",
  },
  {
    n: 4,
    what: 'THE ONE-TOKEN EDIT: the adapter imports bullmq as a value',
    file: F.adapter,
    from: "import type { JobsOptions, Queue, QueueOptions } from 'bullmq'",
    to: "import { JobsOptions, Queue, QueueOptions } from 'bullmq' // plant BGD-04 mutant 4",
    gate: LAZY,
    caught: 'the gate reports a value import of the library at the top of the adapter',
    why: 'one word, and the optional peer becomes required. A host that dispatches no per-tenant jobs does not install `bullmq`, and this edit turns the published queue binding into a module that throws on import, taking its whole entry with it, which is EGR-06 in this wave and the class the `.catch(() => null)` below exists to keep out. It typechecks, it passes every test on a machine where the peer IS installed, and it is the single most likely edit to this file',
  },
  {
    n: 5,
    what: 'the contract module naming the library, which is CTR-02\'s split collapsing',
    file: F.contract,
    // Anchored on the module's own first SENTENCE and not on `/**`, which occurs 25 times in this
    // file. The campaign refused to plant and named the mutant, which is the posture a drifted
    // needle should have.
    from: " * CTR-02's queue contract: what sol promises about per-tenant job dispatch, and it imports NOTHING.",
    to:
      " * CTR-02's queue contract: what sol promises about per-tenant job dispatch, and it imports NOTHING.\n" +
      " */\nimport type { JobsOptions } from 'bullmq' // plant BGD-04 mutant 5\n/**",
    gate: LAZY,
    caught: "the gate reports an import in the contract module and names CTR-02's empty graph",
    why: "the other direction, and the one BGD-04's own Mutant field names. The contract exists so a host can typecheck against the queue with no peer installed, so ANY import here is the violation and not only this one; the rule is about the empty graph rather than about the library, which is why a sol-internal import is red too",
  },
  {
    n: 6,
    what: 'A FIFTH CALL SITE of the operational budget, undeclared',
    file: NEW_READER,
    create:
      "import { resolveOperationalConnectionBudget } from './operational_budget.js'\n" +
      '\n' +
      '// plant BGD-03 mutant 6: a new bulk path that reads the budget as a local width, which is\n' +
      "// the shape the semaphore's old comment said could not hold a second share.\n" +
      'export const burstWidth = () => resolveOperationalConnectionBudget()\n',
    gate: TICK,
    caught: 'the gate reports an undeclared consumer of the operational budget',
    why: "NOT either invariant's mutant, and the most valuable one here. This pass found the semaphore's comment claiming the bulk paths' COMBINED connections can never exceed the budget even without a caller's own clamp; there are three consumption shapes over four call sites and the warm pool's is a permit-less width, so two of them hold twice the budget. The comment now says what it holds, and this plant is what keeps a fifth call site from arriving and making the corrected paragraph stale the same way",
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.schedule,
    from: "  readonly kind: 'schedule'",
    to: "  readonly kind: 'schedule' // plant BGD-03 null mutant",
    gate: TICK,
    nullArm: true,
    why: 'a campaign where everything is red proves nothing. Both gates and the suite must stay green over an edit that changes no behaviour, and the suite is consulted HERE and nowhere else in this campaign, which is the honest way to say that the suite is not an oracle for a declaration',
  },
]

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

function apply(m) {
  if (m.create !== undefined) {
    if (existsSync(join(ROOT, m.file))) {
      return { ok: false, detail: `${m.file} already exists, refusing to overwrite it` }
    }
    write(m.file, m.create)
    return { ok: true }
  }
  const text = read(m.file)
  const occurrences = text.split(m.from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  // Replaced by FUNCTION, never by a replacement string: a `$` in the replacement is a pattern, and
  // on 2026-12-04 a trailing ``$` `` inserted the first 9026 characters of a file into itself.
  write(m.file, text.replace(m.from, () => m.to))
  return { ok: true }
}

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

function runGate(script) {
  const out = spawnSync(process.execPath, [join(ROOT, 'scripts', script)], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  })
  return { red: out.status !== 0, text: `${out.stdout ?? ''}${out.stderr ?? ''}` }
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

const missing = []
for (const m of MUTANTS) {
  if (m.create !== undefined) {
    if (existsSync(join(ROOT, m.file))) {
      missing.push(`mutant ${m.n}: ${m.file} already exists, so its plant would overwrite a real file`)
    }
    continue
  }
  const text = read(m.file)
  const n = text.split(m.from).length - 1
  if (n !== 1) missing.push(`mutant ${m.n}: ${n} occurrence(s) of its target in ${m.file}`)
}
if (missing.length > 0) {
  console.error('kill-bgd03-bgd04-mutants: drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-bgd03-bgd04-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s) plus one creation`
  )
  process.exit(0)
}

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
const restoreAll = () => {
  for (const [rel, text] of originals) write(rel, text)
  // The created file is removed rather than restored: a plant that ADDS a file leaves one behind,
  // and a leftover module under `src` is a defect every later run in this campaign would carry.
  if (existsSync(join(ROOT, NEW_READER))) unlinkSync(join(ROOT, NEW_READER))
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
  console.error('kill-bgd03-bgd04-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

/** The suite's declared floor, by name, so a sixth failure is a finding and not a shrug. */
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
  `kill-bgd03-bgd04-mutants: ${selected.length} mutant(s), oracles = ${TICK}, ${LAZY} and the sol suite on the null arm`
)
for (const m of selected) {
  const applied = apply(m)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }

  if (m.nullArm) {
    const tick = runGate(TICK)
    const lazy = runGate(LAZY)
    const specs = runSpecs()
    restoreAll()
    const ok = !tick.red && !lazy.red && specs.ran && !specs.killed
    console.log(
      `  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (${TICK} ${tick.red ? 'RED' : 'green'}; ${LAZY} ${lazy.red ? 'RED' : 'green'}; specs ${specs.detail}) ${m.what}`
    )
    if (!ok) {
      const unexpected = specs.names.filter((n) => !ORIGINAL_FLOOR.includes(n))
      findings.push(
        `the null mutant went red (${TICK} ${tick.red ? 'red' : 'green'}; ${LAZY} ${lazy.red ? 'red' : 'green'}; specs ${specs.detail}). ` +
          `Beyond the floor: ${unexpected.join(' | ') || '(none, so the floor itself moved)'}`
      )
    }
    continue
  }

  const gate = runGate(m.gate)
  // THE OTHER GATE IS RUN TOO, and its verdict is reported rather than asserted. A mutant that
  // reddens BOTH gates died by something wider than its own rule, which is the "read the label
  // before the oracle" finding of wave 8 applied to a campaign with two of them.
  const otherName = m.gate === TICK ? LAZY : TICK
  const other = runGate(otherName)
  restoreAll()

  const ok = gate.red
  console.log(
    `  ${ok ? 'dead ' : 'ALIVE'} mutant ${m.n}  (${m.gate} ${ok ? 'red' : 'GREEN'}; ${otherName} ${other.red ? 'red too' : 'green'}) ${m.what}`
  )
  if (!ok) {
    alive += 1
    findings.push(`mutant ${m.n} SURVIVED ${m.gate}: ${m.what}. Expected "${m.caught}"`)
  } else if (other.red) {
    findings.push(
      `mutant ${m.n} reddened BOTH gates, so its death is not necessarily its own rule's: ${m.what}`
    )
  }
}

restoreAll()
console.log(
  `kill-bgd03-bgd04-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
