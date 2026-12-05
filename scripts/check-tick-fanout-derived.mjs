#!/usr/bin/env node
/**
 * BGD-03's guard: no independently configured fan-out, and the budget's readers are declared.
 *
 * ## THE INVARIANT'S NAMED SUBJECT DOES NOT EXIST, AND THAT IS THE MEASUREMENT THIS GATE RESTS ON
 *
 * BGD-03 says "the scheduler's per-tenant fan-out is bounded by a number computed from the
 * isolation driver's connection ceiling, not configured independently", and its altitude sentence
 * is "two numbers that must agree and are configured separately, which is the condition for them to
 * disagree". Measured on 2026-12-05, the scheduler tick has no such number and opens no such
 * connection:
 *
 *   - `TenantSchedule` declares NINE fields and not one of them is a width. There is nothing to
 *     configure independently, so the condition for the two numbers to disagree does not arise, and
 *     the block's `Additive or breaking` field, "breaking for a host that configured a fan-out", has
 *     no subject either.
 *   - `TenantSchedulerService.runTick` fans out through `repo.each`, awaiting each callback, so its
 *     width is ONE. Each iteration calls `queue.dispatch`, which enqueues; the per-tenant database
 *     connection is opened later by whichever worker claims the job, under the host's own
 *     `queue:work` concurrency, which is not sol's number to derive.
 *
 * So what this gate holds is the invariant's STATEMENT where it has a subject and the absence where
 * it does not, which is why rules 1 and 2 are the shape they are: not "the derivation is correct",
 * which the compiler and `resolveOperationalConnectionBudget` already handle, but "the tick has not
 * grown a width, and it has not started opening connections inside its own fan-out".
 *
 * ## THE DERIVATION THE INVARIANT ASKS FOR ALREADY EXISTS, FOR THE PATHS THAT DO OPEN CONNECTIONS
 *
 * `isolation/unpublished/operational_budget.ts` is it: the configured budget clamped through
 * `connectionCeiling()` rather than off `maxTenantConnectionsHardCeiling`, so the clamp follows the
 * one answer the process has about its ceiling, which that module's own comment argues. Rule 4
 * holds that indirection, because reading the field directly is the drift that makes a derived
 * ceiling a second opinion.
 *
 * **AND THE REASON RULE 3 EXISTS IS A CLAIM THAT WAS FALSE WHEN THIS GATE WAS WRITTEN.** The
 * semaphore's comment said the bulk paths' combined open connections "can never exceed the
 * operational budget, even when a caller fans work out without its own clamp", and named three
 * paths. There are three CONSUMPTION SHAPES over four call sites, and only one of them is the
 * process-wide bound: the migration runner takes a permit, the warm pool reads the number as a
 * local `mapWithConcurrency` width and takes no permit, and two commands clamp an operator's
 * `--concurrency` flag into `[1, budget]` whose units then take permits anyway. Two bounded
 * fan-outs with no permit between them hold twice the budget, which is the case the sentence said
 * could not arise. The repair was to say so in the module, because the absolute bound that does
 * hold for all three is `connect()`'s ceiling check; this rule is what stops a FOURTH call site
 * joining without that paragraph being revisited.
 *
 * ## THE RULES
 *
 *   1. `TenantSchedule` declares no width: no `concurrency`, `parallelism`, `fanOut`, `batchSize`,
 *      `maxConcurrent` or `workers` field. A host configuring a tick width independently is the
 *      thing BGD-03 forbids, and the type is where that is refused.
 *   2. `runTick` opens no tenant connection inside its fan-out. It may dispatch; it may not
 *      `connect(`, `admitTenantScope(`, `runWithTenant(` or `withTenantConnection(`.
 *   3. Every call site of `resolveOperationalConnectionBudget`, `runWithinOperationalBudget` and
 *      `resolveMigrationConcurrency` outside their own module is a declared row, with its
 *      consumption shape, held in BOTH directions: a new call site is red until it is declared,
 *      and a declared row whose call site is gone is red too.
 *   4. `resolveOperationalConnectionBudget` reaches the ceiling through `connectionCeiling()` and
 *      does not read `maxTenantConnectionsHardCeiling` itself.
 *   5. Anti-inert: the schedule interface, `runTick` and the budget module were each found.
 *
 * WHAT IT CANNOT DO. It cannot tell whether two permit-less fan-outs actually overlap at runtime,
 * which is a scheduling fact about call sites and is why the module states it in prose rather than
 * claiming it away. It also cannot see a width a host configures in ITS own code and passes to a
 * schedule's job, because that is the host's concurrency and not sol's.
 *
 * Run:        node scripts/check-tick-fanout-derived.mjs
 * Self-test:  node scripts/check-tick-fanout-derived.mjs --self-test
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'packages', 'sol', 'src')

const F = {
  schedule: 'packages/sol/src/plugin/schedule.ts',
  scheduler: 'packages/sol/src/jobs/unpublished/tenant_scheduler_service.ts',
  budget: 'packages/sol/src/isolation/unpublished/operational_budget.ts',
  runner: 'packages/sol/src/isolation/unpublished/tenant_migration_runner.ts',
  warm: 'packages/sol/src/isolation/unpublished/warm_pool_service.ts',
  migrations: 'packages/sol/src/commands/run_tenant_migrations.ts',
  heal: 'packages/sol/src/commands/tenant_heal.ts',
}

/** Field names that would be a tick width. Not a guess: these are the spellings a reviewer writes. */
export const WIDTH_FIELDS = [
  'concurrency',
  'parallelism',
  'fanOut',
  'fanout',
  'batchSize',
  'maxConcurrent',
  'workers',
]

/** Calls that open a tenant connection, none of which belongs inside the tick's fan-out. */
export const CONNECTION_CALLS = [
  'connect(',
  'admitTenantScope(',
  'runWithTenant(',
  'withTenantConnection(',
]

/**
 * Every call site of the budget outside its own module, with the SHAPE it consumes it in.
 *
 * The shape is the load-bearing column. A permit composes with every other permit; a width does
 * not, and the module docblock prices that difference. A row is a declaration that somebody read
 * the paragraph, which is the most a ledger can buy here.
 */
export const BUDGET_READERS = {
  'packages/sol/src/isolation/unpublished/tenant_migration_runner.ts': 'permit',
  'packages/sol/src/isolation/unpublished/warm_pool_service.ts': 'width',
  'packages/sol/src/commands/run_tenant_migrations.ts': 'flag-clamp',
  'packages/sol/src/commands/tenant_heal.ts': 'flag-clamp',
}

export const BUDGET_ENTRY_POINTS = [
  'resolveOperationalConnectionBudget',
  'runWithinOperationalBudget',
  'resolveMigrationConcurrency',
]

/** Comments blanked, strings kept: every subject here is an identifier. */
export function stripComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      for (let j = i; j < stop; j += 1) out += text[j] === '\n' ? '\n' : ' '
      i = stop
      continue
    }
    if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      for (let j = i; j < stop; j += 1) out += ' '
      i = stop
      continue
    }
    out += text[i]
    i += 1
  }
  return out
}

/** The body of `name`'s method, by brace matching from its signature. */
export function methodBody(text, name) {
  const at = text.indexOf(`${name}(`)
  if (at === -1) return null
  const open = text.indexOf('{', at)
  if (open === -1) return null
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}') {
      depth -= 1
      if (depth === 0) return text.slice(open, i + 1)
    }
  }
  return null
}

/**
 * Judge a corpus of `{ relativePath: source }`.
 *
 * Taking the corpus as data is what lets the self-test plant a width on an interface and a
 * connection call inside a tick without touching the tree.
 */
export function validate(corpus, readers = BUDGET_READERS) {
  const v = []
  const schedule = corpus[F.schedule]
  const scheduler = corpus[F.scheduler]
  const budget = corpus[F.budget]

  // Rule 5: anti-inert, first, so the rules below never pass over an absence.
  if (schedule === undefined || !/interface TenantSchedule\b/.test(stripComments(schedule))) {
    v.push(
      `no TenantSchedule interface was found in ${F.schedule}, so rule 1 examined nothing: the type was renamed or moved`
    )
  }
  if (budget === undefined || !/export function resolveOperationalConnectionBudget\b/.test(budget)) {
    v.push(
      `no resolveOperationalConnectionBudget was found in ${F.budget}, so rule 4 examined nothing`
    )
  }

  // Rule 1: the schedule declares no width.
  if (schedule !== undefined) {
    const text = stripComments(schedule)
    const body = text.slice(text.indexOf('interface TenantSchedule'))
    for (const field of WIDTH_FIELDS) {
      if (new RegExp(`readonly\\s+${field}\\??\\s*:`).test(body)) {
        v.push(
          `TenantSchedule declares a width, "${field}". BGD-03 forbids a tick fan-out configured independently of the connection ceiling, and a host that can set this is the two-numbers-that-must-agree shape the invariant exists to delete`
        )
      }
    }
  }

  // Rule 2: the tick's fan-out dispatches and does not connect.
  if (scheduler === undefined) {
    v.push(`${F.scheduler} is missing, so rule 2 examined nothing`)
  } else {
    const body = methodBody(stripComments(scheduler), 'runTick')
    if (body === null) {
      v.push(
        `no runTick body was found in ${F.scheduler}, so rule 2 examined nothing: the tick was renamed`
      )
    } else {
      if (!body.includes('dispatch(')) {
        v.push(
          `runTick does not dispatch. The tick's whole job is to enqueue per tenant, and a tick that stopped dispatching is either renamed or doing the work inline, which is the case rule 2 exists for`
        )
      }
      for (const call of CONNECTION_CALLS) {
        if (body.includes(call)) {
          v.push(
            `runTick calls ${call} inside its fan-out. The tick is dispatch-only by measurement: its width is ONE because repo.each awaits each callback, and the per-tenant connection belongs to the worker that claims the job, under the host's queue:work concurrency. A tick that opens connections needs a width derived from the ceiling, which is what BGD-03 asks for and what this tree does not have`
          )
        }
      }
    }
  }

  // Rule 3: the budget's call sites are declared, in both directions.
  const found = new Map()
  for (const [rel, raw] of Object.entries(corpus)) {
    if (rel === F.budget) continue
    const text = stripComments(raw)
    for (const entry of BUDGET_ENTRY_POINTS) {
      if (new RegExp(`\\b${entry}\\s*\\(`).test(text)) {
        if (!found.has(rel)) found.set(rel, [])
        found.get(rel).push(entry)
      }
    }
  }
  for (const [rel, entries] of found) {
    if (!(rel in readers)) {
      v.push(
        `${rel} consumes the operational budget (${entries.join(', ')}) and is not a declared reader. Declare it with its SHAPE, permit, width or flag-clamp, because only a permit composes with the other permits: read operational_budget.ts's docblock before adding the row, since a second width is a second share of the same number`
      )
    }
  }
  for (const rel of Object.keys(readers)) {
    if (!(rel in corpus)) continue
    if (!found.has(rel)) {
      v.push(
        `${rel} is declared a budget reader (${readers[rel]}) and consumes none of ${BUDGET_ENTRY_POINTS.join(', ')}. A declaration left behind by a deleted call site is how a ledger stops describing the tree`
      )
    }
  }

  // Rule 4: the clamp goes through the one answer about the ceiling.
  if (budget !== undefined) {
    const body = methodBody(stripComments(budget), 'resolveOperationalConnectionBudget')
    if (body === null) {
      v.push(`no resolveOperationalConnectionBudget body was found, so rule 4 examined nothing`)
    } else {
      if (!body.includes('connectionCeiling(')) {
        v.push(
          `resolveOperationalConnectionBudget does not call connectionCeiling(). It reaches the ceiling through that function and not off maxTenantConnectionsHardCeiling, so the clamp follows the one answer the process has; reading the field makes this a second opinion that is right only while the ceiling is configured rather than derived`
        )
      }
      if (body.includes('maxTenantConnectionsHardCeiling')) {
        v.push(
          `resolveOperationalConnectionBudget reads maxTenantConnectionsHardCeiling directly. That is the field the ceiling USED to come from, and the derivation of F88 made connectionCeiling() the authority`
        )
      }
    }
  }

  return { violations: v, readers: found.size, widthFields: WIDTH_FIELDS.length }
}

/** Every `.ts` file under `packages/sol/src`, as paths relative to the repository root. */
function sources(at = SRC, prefix = 'packages/sol/src') {
  const out = []
  for (const name of readdirSync(at)) {
    const full = join(at, name)
    if (statSync(full).isDirectory()) {
      out.push(...sources(full, `${prefix}/${name}`))
      continue
    }
    if (name.endsWith('.ts')) out.push(`${prefix}/${name}`)
  }
  return out
}

/**
 * The real corpus is THE WHOLE OF `src`, and it had to become that the hard way.
 *
 * **The first version read only the seven files `F` names, and mutant 6 of
 * `_evidence/round-2026-12-04/kill-bgd03-bgd04-mutants.mjs` SURVIVED against it.** That mutant adds
 * a fifth consumer of the operational budget in a NEW module, which is precisely rule 3's subject,
 * and the gate reported clean because it never opened the file. The self-test's own case for the
 * same violation passed the whole time, because a self-test hands `validate` a corpus containing
 * the plant while the real run built its corpus from a list of files somebody had already thought
 * of. A rule whose subject is "a new call site anywhere" cannot take its corpus from a fixed list,
 * and that is the difference between a rule being correct and a rule being reachable, which this
 * repository has now measured in a guard of its own three times.
 *
 * `F` still names the files rules 1, 2 and 4 need by identity; rule 3 walks everything.
 */
function realCorpus() {
  const corpus = {}
  for (const rel of sources()) {
    corpus[rel] = readFileSync(join(ROOT, rel)).toString('utf8')
  }
  for (const rel of Object.values(F)) {
    if (!(rel in corpus)) corpus[rel] = readFileSync(join(ROOT, rel)).toString('utf8')
  }
  return corpus
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok) => {
    cases += 1
    if (!ok) failures += 1
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}`)
  }

  const clean = {
    [F.schedule]: `export interface TenantSchedule {\n  readonly name: string\n  readonly cron?: string\n}\n`,
    [F.scheduler]: `class S {\n  async runTick(name) {\n    await repo.each(async (t) => {\n      await queue.dispatch(t.id, job, {}, {})\n    })\n    return { found: true }\n  }\n}\n`,
    [F.budget]: `export function resolveOperationalConnectionBudget() {\n  const ceiling = connectionCeiling()\n  return Math.max(1, ceiling ?? 4)\n}\n`,
    [F.runner]: `import { runWithinOperationalBudget } from './operational_budget.js'\nexport const run = () => runWithinOperationalBudget(async () => 1)\n`,
    [F.warm]: `import { resolveOperationalConnectionBudget } from './operational_budget.js'\nconst b = resolveOperationalConnectionBudget()\n`,
    [F.migrations]: `const c = resolveMigrationConcurrency(this.concurrency)\n`,
    [F.heal]: `const c = resolveMigrationConcurrency(this.concurrency)\n`,
  }

  say('the clean corpus is clean', validate(clean).violations.length === 0)
  say('it counts the four declared readers', validate(clean).readers === 4)

  // Rule 1.
  for (const field of ['concurrency', 'fanOut', 'batchSize', 'maxConcurrent']) {
    say(
      `a "${field}" field on TenantSchedule is red`,
      validate({
        ...clean,
        [F.schedule]: clean[F.schedule].replace(
          'readonly cron?: string',
          `readonly cron?: string\n  readonly ${field}?: number`
        ),
      }).violations.some((x) => x.includes(`declares a width, "${field}"`))
    )
  }
  say(
    'a width in a COMMENT on the interface is not a declaration',
    validate({
      ...clean,
      [F.schedule]: clean[F.schedule].replace(
        'readonly cron?: string',
        'readonly cron?: string\n  // readonly concurrency?: number'
      ),
    }).violations.length === 0
  )

  // Rule 2.
  for (const call of CONNECTION_CALLS) {
    say(
      `${call} inside runTick is red`,
      validate({
        ...clean,
        [F.scheduler]: clean[F.scheduler].replace(
          'await queue.dispatch(t.id, job, {}, {})',
          `await ${call})`
        ),
      }).violations.some((x) => x.includes(`runTick calls ${call}`))
    )
  }
  say(
    'a connection call OUTSIDE runTick is not rule 2s subject',
    validate({
      ...clean,
      [F.scheduler]: `const x = connect()\n${clean[F.scheduler]}`,
    }).violations.length === 0
  )
  say(
    'a runTick that stopped dispatching is red',
    validate({
      ...clean,
      [F.scheduler]: clean[F.scheduler].replace('await queue.dispatch(t.id, job, {}, {})', 'noop()'),
    }).violations.some((x) => x.includes('does not dispatch'))
  )
  say(
    'a renamed tick is red rather than silently clean, which is anti-inert',
    validate({ ...clean, [F.scheduler]: clean[F.scheduler].replace('runTick', 'runSchedule') })
      .violations.length > 0
  )

  // Rule 3, both directions.
  say(
    'a FIFTH call site is red until it is declared',
    validate({
      ...clean,
      'packages/sol/src/isolation/unpublished/new_pool.ts':
        'const b = resolveOperationalConnectionBudget()\n',
    }).violations.some((x) => x.includes('is not a declared reader'))
  )
  say(
    'a declared reader that stopped consuming the budget is red, which is the other direction',
    validate({ ...clean, [F.warm]: 'const b = 4\n' }).violations.some((x) =>
      x.includes('is declared a budget reader')
    )
  )
  say(
    'a mention in a comment is not a call site',
    validate({
      ...clean,
      'packages/sol/src/isolation/unpublished/process_connection_budget.ts':
        '// resolveOperationalConnectionBudget() takes the same clamp\n',
    }).violations.length === 0
  )

  // Rule 4.
  say(
    'a clamp that stops going through connectionCeiling() is red',
    validate({
      ...clean,
      [F.budget]: clean[F.budget].replace('connectionCeiling()', 'cfg.maxTenantConnections'),
    }).violations.some((x) => x.includes('does not call connectionCeiling()'))
  )
  say(
    'a clamp that reads the hard-ceiling field itself is red',
    validate({
      ...clean,
      [F.budget]: clean[F.budget].replace(
        'const ceiling = connectionCeiling()',
        'const ceiling = connectionCeiling() ?? cfg.maxTenantConnectionsHardCeiling'
      ),
    }).violations.some((x) => x.includes('reads maxTenantConnectionsHardCeiling directly'))
  )

  // Anti-inert.
  say(
    'a missing schedule interface is red',
    validate({ ...clean, [F.schedule]: 'export interface Other {}\n' }).violations.some((x) =>
      x.includes('no TenantSchedule interface')
    )
  )
  say(
    'a missing budget function is red',
    validate({ ...clean, [F.budget]: 'export const x = 1\n' }).violations.some((x) =>
      x.includes('no resolveOperationalConnectionBudget was found')
    )
  )

  // The real package, last, which is the case that answers about today's tree.
  const corpus = realCorpus()
  const real = validate(corpus)
  say('the real package is clean', real.violations.length === 0)
  for (const line of real.violations) console.log(`      ${line}`)
  // THE CASE MUTANT 6 WOULD HAVE NEEDED, and the reason it is phrased about the CORPUS rather than
  // about a violation: rule 3's own planted case above passed against the inert version, because a
  // self-test hands `validate` whatever corpus it likes. What was wrong was the subject the REAL
  // run assembles, so this asserts that subject directly.
  say(
    "rule 3's real subject is the whole of src and not the files F names",
    Object.keys(corpus).length > Object.keys(F).length * 10
  )
  say(
    'a module that is not in F is really in the corpus, read by path',
    'packages/sol/src/tenancy.ts' in corpus
  )

  console.log(`check-tick-fanout-derived --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest() ? 0 : 1)
  }
  const out = validate(realCorpus())
  for (const line of out.violations) console.error(`VIOLACION  ${line}`)
  if (out.violations.length === 0) {
    console.log(
      `check-tick-fanout-derived: no tick width over ${out.widthFields.length ?? WIDTH_FIELDS.length} forbidden spellings, the tick dispatches without connecting, and ${out.readers} declared budget reader(s)`
    )
    console.log(
      'check-tick-fanout-derived: the clamp reaches the ceiling through connectionCeiling(), which is the one answer the process has'
    )
  }
  process.exit(out.violations.length === 0 ? 0 : 1)
}
