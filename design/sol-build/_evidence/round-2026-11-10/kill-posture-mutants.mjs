/**
 * CTR-08's postures: does anything notice when the vocabulary opens, the switch goes, or a posture
 * is decided by an equality test again?
 *
 * THIS DIRECTORY NAMES NO ROUND THAT WAS SAT. The round-and-record loop was closed by the user's
 * decision of 2026-11-07, "no mas rondas", so wave 6 has no round and this pass has no lens. The
 * `round-` prefix is the layout rule 1 of `check-mutant-campaigns.mjs` discovers campaigns by, and
 * nothing more. What that decision costs is what section F of
 * `WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md` says it costs: these repairs rest on
 * their witnesses and not on a reader. A dead mutant is the strongest substitute available, because
 * a green spec proves a mechanism works today and a dead mutant proves the spec would NOTICE if it
 * stopped.
 *
 * WHY THIS CAMPAIGN IS LARGER THAN THE CHANGE LOOKS. CTR-08 reads like a widening and a rename: an
 * array of three where there was a union of two. What it actually does is turn every consumer that
 * BRANCHES on a posture from total into partial, and the invariant says so in its own honesty
 * bound: "until that switch is written the widening routes `fail-open-announced` down the
 * fail-closed arm silently, which is the R6 shape at the exact moment the block that introduces it
 * would be easiest to describe as costless." There were two such branches in this tree and the
 * document named one. So half the mutants below are not about the vocabulary at all; they are about
 * the two decisions that read it.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol.
 *   spec       `npm test` in packages/sol, against a declared floor of five. The mechanism lives in
 *              `tests/@guarantees/behavior/unit/posture_vocabulary.spec.ts`, and before this wave
 *              NOTHING under `tests/` asserted anything about either branch: no spec named
 *              `ResilienceService`, and none named the rate-limit middleware's policy or `failOpen`.
 *   scan       `scripts/check-closed-record-keys.mjs`, CTR-08's own gate. This is the oracle for the
 *              SHAPE rather than the behaviour, and the three mutants that need it alone are the
 *              argument for the gate existing: each leaves the typecheck clean and the suite at its
 *              exact floor.
 *
 * THE TWO NULL ARMS ARE MUTANTS HERE, which the breaker campaign had no need of. CTR-08 specifies
 * null arms for two of its clauses, and both are claims about what must STAY GREEN: a fourth member
 * added together with its switch arm, and the branded `(string & {})` opening. A campaign that only
 * plants failures cannot tell a gate that works from a gate that is red at everything, so M2 and M7
 * are expected to SURVIVE and a kill is the finding. `expect: 'alive'` is how they say so.
 *
 * WHAT NO ORACLE HERE CAN SEE.
 *   1. THE EVENT PAYLOAD. Both degradation emitters dispatch `DependencyDegraded` inside a `catch`
 *      so observability cannot break a request, and dispatching needs a booted app, which this
 *      package has no tier for. The middleware's one-line pass-through of the resolved posture into
 *      that payload is therefore carried by review. What the cases read instead is the
 *      `dependency.degraded` diagnostics channel, which works in a bare process.
 *   2. A REAL BOOT. The validator is exercised as a function. That a bad posture refuses an actual
 *      Ignitor rests on `foundationWiring.boot` calling it, which is three lines no case enters.
 *   3. A SATELLITE KEYING A MAP ON AN OPENED TYPE, which is the state rule 1 exists for and which
 *      this repository cannot construct, because it holds one package. M5 plants the opened
 *      vocabulary without a consumer, which is the honest half of that claim that fits in this tree.
 *
 * ONE PREDICTION OF CTR-08 IS REFUTED BY M3, and it is in the invariant's favour. Its fourth mutant
 * expects the bare `| string` opening of the posture alias to leave `tsc` GREEN while the scan goes
 * red. In a tree that already carries the closed switch, it does not: the opening collapses the
 * union to `string`, so `assertNever` in the default arm receives a `string` and stops typechecking,
 * and the compiler kills it alongside the scan. The scan's unique value is therefore in a package
 * with no switch over the vocabulary, which is what the block always said its subject was.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-10/kill-posture-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-10/kill-posture-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  contract: 'packages/sol/src/contracts/failure_policy.ts',
  resilience: 'packages/sol/src/observability/resilience.ts',
  middleware: 'packages/sol/src/middleware/rate_limit_middleware.ts',
  validator: 'packages/sol/src/boot/assert_config_vocabularies.ts',
  config: 'packages/sol/src/types/config.ts',
  registry: 'packages/sol/src/isolation/registry.ts',
}

const ARRAY_LINE =
  "export const FAILURE_POLICIES = ['fail-closed', 'fail-open', 'fail-open-announced'] as const"

const MUTANTS = [
  // ---- The array and its totality, which is CTR-08's own first mutant -------------------------
  {
    n: 1,
    mustKill: 'tsc',
    what: 'a fourth posture added to the array with nothing deciding what it means',
    file: F.contract,
    from: ARRAY_LINE,
    to: ARRAY_LINE.replace("'fail-open-announced'] as const", "'fail-open-announced', 'fail-eventually'] as const"),
    why: "CTR-08's `Mutant` field asks for exactly this and for a FOURTH member rather than `fail-open-announced`, because the third is in the shipping state from day one and a member that is already there cannot be planted. What goes red is `postureOf`'s `assertNever`, which receives `'fail-eventually'` instead of `never`. That is the whole claim of the switch: a posture nobody has decided about is a compile error at the decision and not a value that falls into whichever arm happens to be last",
  },
  {
    n: 2,
    expect: 'alive',
    what: 'NULL ARM: the fourth posture added together with its switch arm',
    file: F.contract,
    from: ARRAY_LINE,
    to: ARRAY_LINE.replace("'fail-open-announced'] as const", "'fail-open-announced', 'fail-eventually'] as const"),
    extra: [
      {
        file: F.resilience,
        from: "    case 'fail-open-announced':\n      return { recovers: true, mustAnnounce: true }",
        to: "    case 'fail-open-announced':\n      return { recovers: true, mustAnnounce: true }\n    case 'fail-eventually':\n      return { recovers: true, mustAnnounce: false }",
      },
      {
        file: F.middleware,
        from: "        case 'fail-open':\n        case 'fail-open-announced':\n          return next()",
        to: "        case 'fail-open':\n        case 'fail-open-announced':\n        case 'fail-eventually':\n          return next()",
      },
    ],
    why: "CTR-08's null arm, and the reason it is a mutant rather than a sentence: 'add the fourth together with its entries and its switch arm, and the build is green'. If this one DIED, the vocabulary would be unextendable, every oracle here would be red at everything, and M1's kill would mean nothing. It also proves the validator is not in the kill list for the right reason, which the invariant is explicit about: the accepted set is derived from the array, so it admits the new member with no edit at all",
  },

  // ---- The resilience carrier, which is the branch CTR-08 names ------------------------------
  {
    n: 3,
    mustKill: 'spec',
    what: 'the carried equality test back in place of the switch, so the announced posture 503s',
    file: F.resilience,
    from: `      const posture = postureOf(opts.policy)
      await this.#onDegraded(opts, err, posture.mustAnnounce)
      if (posture.recovers) {`,
    to: `      await this.#onDegraded(opts, err, opts.policy === 'fail-open-announced')
      if (opts.policy === 'fail-open') {`,
    why: "this is `services/resilience_service.ts` as the carry landed it, read against a three member vocabulary: `if (opts.policy === 'fail-open')` with a throw in the else arm. A host that configured availability with an announcement gets a 503 on every degradation of every dependency, and no type objects. The scan fires too, on both equality tests, which is the shape clause doing its job; the spec is the oracle that says what the shape COSTS",
  },
  {
    n: 4,
    mustKill: 'scan',
    what: 'a redundant equality test inside the switch arm, which changes nothing and is still the shape',
    file: F.resilience,
    from: "    case 'fail-open-announced':\n      return { recovers: true, mustAnnounce: true }",
    to: "    case 'fail-open-announced':\n      return { recovers: true, mustAnnounce: policy === 'fail-open-announced' }",
    why: "harmless by construction, since `policy` is that member inside that arm, so the typecheck is clean and the suite is at its exact floor. It is here to show the ratchet is a ratchet: CTR-08's equality clause refuses the SHAPE and not only the bug, because the shape is what reappears the day a fourth posture arrives and somebody reaches for the nearest edit. A rule that only fired on harmful instances would be a rule nobody could trust before the harm",
  },
  {
    n: 5,
    mustKill: 'scan',
    what: 'an exported vocabulary opened with a bare `string`, with no switch anywhere to notice',
    file: F.contract,
    from: 'export type FailurePolicy = (typeof FAILURE_POLICIES)[number]',
    to: "export type PlantedPosture = 'fail-closed' | 'fail-open' | string\n\nexport type FailurePolicy = (typeof FAILURE_POLICIES)[number]",
    why: "rule 1 with the compiler silent, which is the state the clause exists for and the one this repository cannot otherwise construct. Nothing branches on the planted alias, so `tsc` has nothing to say, and the union has collapsed to `string`: a satellite keying a `Record` on it would accept `{}` and a `switch` over it would have no remainder to check. CTR-08 re-planted its fourth mutant on this spelling after the audit of 2026-09-14 compiled the `(string & {})` version and found the compiler keeps a `Record` total under it",
  },
  {
    n: 6,
    mustKill: 'scan',
    what: 'the alias widened at a use site, which is CTR-08\'s fifth mutant',
    file: F.validator,
    from: 'export function assertConfigVocabularies(config: MultitenancyConfig): void {',
    to: 'export function plantedWiden(x: Array<FailurePolicy | string>): void {\n  void x\n}\n\nexport function assertConfigVocabularies(config: MultitenancyConfig): void {',
    why: "CTR-08 asks for `Array<FailurePolicy | string>` in a workspace signature and for the scan to go red naming the alias. This is rule 2 and not rule 1, and the distinction is the one the old core proves is worth drawing: an alias can be closed at its declaration and open at every call site, which is what `types/config.ts:449` and `services/isolation/registry.ts:58` did at `e861abd`. The typecheck is clean, because widening a parameter is not a type error",
  },
  {
    n: 7,
    expect: 'alive',
    what: 'NULL ARM: the same planted vocabulary opened with `(string & {})` instead',
    file: F.contract,
    from: 'export type FailurePolicy = (typeof FAILURE_POLICIES)[number]',
    to: "export type PlantedPosture = 'fail-closed' | 'fail-open' | (string & {})\n\nexport type FailurePolicy = (typeof FAILURE_POLICIES)[number]",
    why: "M5's null arm, and the measurement that reshaped this gate. The branded opening is deliberately NOT a scan hit: it keeps every `Record` total and costs only `switch` exhaustiveness, which the compiler reports itself because `assertNever` over `string & {}` does not typecheck. If this mutant DIED, the gate would be refusing the one spelling `00-foundation.md`'s discipline rule 12 recommends for a type that is open outward and closed inward, and the four-subject run the retargeted clause had in the old tree would have been four false positives",
  },

  // ---- The branch no document named -----------------------------------------------------------
  {
    n: 8,
    mustKill: 'spec',
    what: 'the middleware flattening the posture to a boolean again, so an announced host gets 503s',
    file: F.middleware,
    from: `      return getConfig().resilience?.redis?.rateLimit ?? 'fail-closed'
    } catch {
      return 'fail-closed'`,
    to: `      return getConfig().resilience?.redis?.rateLimit === 'fail-open' ? 'fail-open' : 'fail-closed'
    } catch {
      return 'fail-closed'`,
    why: "the second branch, and the one `12-contracts.md` does not mention: the carried body read `rateLimit === 'fail-open'` and returned a boolean. Against three members that equality answers FALSE for `fail-open-announced`, so the rate limiter refuses every request during a Redis outage on a host that asked it not to, and the `DependencyDegraded` payload says `fail-closed`, which is a false report of sol's own behaviour to the operator trying to understand the outage. This mutant keeps the switch intact, so what it proves is that the FLATTENING is the defect and not the branch shape",
  },
  {
    n: 9,
    mustKill: 'spec',
    what: 'the per-route override read as truthy, so an unset route ignores the configured posture',
    file: F.middleware,
    from: `      options.failOpen === undefined
        ? this.configuredPolicy()
        : options.failOpen
          ? 'fail-open'
          : 'fail-closed'`,
    to: `      options.failOpen ? 'fail-open' : 'fail-closed'`,
    why: "`undefined` and `false` are different answers and this mutant folds them together, which is `01-diagnosis.md`'s R6 shape in one ternary: every route that passes no `failOpen` at all is read as having chosen fail-closed, so `config.resilience.redis.rateLimit` is never consulted by anybody and a fleet-wide availability decision silently stops applying. The route that explicitly sets `false` is unaffected, which is why this is invisible to a reader checking the obvious case",
  },

  // ---- The announcement, which is what makes the third posture a posture ----------------------
  {
    n: 10,
    mustKill: 'spec',
    what: '`observe: false` silencing the announced posture too, which collapses three postures to two',
    file: F.resilience,
    from: 'if (!observe && !mustAnnounce) return',
    to: 'if (!observe) return',
    why: "with this mutant `fail-open-announced` and `fail-open` are the same thing on any host that set `observe: false`, and section 4's cache row is the one that pays: 'several pods without a bus serve stale reads, which is a correctness problem the operator must be told about, so the degradation is announced once and loudly'. The announcement IS the mechanism, so a flag that can turn it off makes the third posture a label. This is the half of CTR-08 that is a decision rather than a switch, and it is the half no document specified",
  },

  // ---- The derived validator, whose whole point is NOT being a second vocabulary --------------
  {
    n: 11,
    mustKill: 'spec',
    what: 'the accepted set hand-typed as two literals, which is the second vocabulary',
    file: F.validator,
    from: 'const ACCEPTED: readonly string[] = FAILURE_POLICIES',
    to: "const ACCEPTED: readonly string[] = ['fail-closed', 'fail-open']",
    why: "this is precisely what CTR-08's seventh construct forbids: 'config validation computes its accepted set from the array instead of comparing against two literals, so a value the array does not contain cannot be configured, and a member added to the array is accepted with no second edit to the validator'. With the set written down twice, every type in the package admits `fail-open-announced` and the boot refuses it, so the posture section 4 chose for the cache cannot be configured at all. An earlier revision of the invariant listed the validator's self test as going red when the array grows; that revision was describing this mutant",
  },
  {
    n: 12,
    mustKill: 'scan',
    what: 'the posture field list emptied, so a host can configure any string and boot clean',
    file: F.validator,
    from: "  {\n    path: 'resilience.redis.rateLimit',\n    read: (config) => config.resilience?.redis?.rateLimit,\n  },\n",
    to: '',
    why: "rule 4, which is beyond what CTR-08's text names and is here because nothing else would hold this list. The invariant specifies a validator with a derived accepted set and is silent about how it knows WHICH fields to check, and that list is a second vocabulary, of paths. Emptied, the validator iterates nothing and returns successfully, which is a guard reporting that it checked. The spec fires too, and the point of `mustKill: 'scan'` is that the gate catches the day the field is ADDED to the interface and forgotten here, which no spec would be written for",
  },

  // ---- The two carried widenings the gate found on its first run ------------------------------
  {
    n: 13,
    mustKill: 'scan',
    what: 'the driver registry widening restored, which is one of CTR-08\'s two observed old-core sites',
    file: F.registry,
    from: '  use(name: IsolationDriverName): this {',
    to: '  use(name: IsolationDriverName | string): this {',
    why: "this is not a hypothetical: it is how `services/isolation/registry.ts:58` reads at `e861abd`, carried into sol unchanged, and `check-closed-record-keys.mjs` found it on its first real run. The union admits nothing extra, because `IsolationDriverName` already carries `(string & {})`; what the bare `string` costs is the four built-in driver names as suggestions at every call site, so a typo is indistinguishable from a custom registration until the throw. The typecheck is clean and the suite is at its floor, which is why it survived the carry and three waves",
  },
  {
    n: 14,
    mustKill: 'scan',
    what: 'the resolver chain widening restored, which is the other observed site',
    file: F.config,
    from: 'resolverChain?: Array<TenantResolverStrategy | (string & {}) | TenantResolver>',
    to: 'resolverChain?: Array<TenantResolverStrategy | string | TenantResolver>',
    why: "`types/config.ts:449` at `e861abd`, also carried in unchanged. The field genuinely accepts a custom resolver's name, so the string member belongs there; branding it is what keeps the five built-in strategies visible while admitting the same values. On the one field where a typo is a resolver that silently never matches, a collapsed union hands the author nothing. CTR-08 wrote this site into its own mechanism field as Observed, and the gate's first run is what turned that observation into a repair",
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
 * The shape oracle: CTR-08's own gate, spawned directly with no shell between.
 *
 * A pipe would hand back the pipe's own exit code, which is finding 7 of the wave 4 record and the
 * incident of 2026-11-08 in one. This oracle needs no build, because the gate reads sources.
 */
function runScan() {
  const scan = spawnSync(process.execPath, [join('scripts', 'check-closed-record-keys.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return {
    killed: scan.status !== 0,
    detail: scan.status === 0 ? 'the shapes are unchanged' : 'check-closed-record-keys went red',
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
 * What killed the run of 2026-11-03 was a `timeout`, which sends `SIGTERM`, and nothing was
 * listening: five live mutations in four files sat behind a green cadence. `SIGHUP` joins them
 * because a run started from a shell that goes away gets that one, and `uncaughtException` because
 * an oracle that throws mid-campaign leaves the same mess as a kill. It cannot cover `SIGKILL`,
 * which no process can, so the rule a reader should take is the one the tree cannot enforce: never
 * put a campaign behind a timeout, and if one is interrupted, read the diff before trusting a gate.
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
console.log(`posture campaign: ${selected.length} mutant(s), three oracles, two null arms\n`)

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
  const scan = runScan()
  if (scan.killed) {
    killers.push('scan')
    details.push(scan.detail)
  }

  restore()

  const detail = `${killers.length === 0 ? 'nothing fired' : killers.join(' + ')}: ${details.join('; ')}`
  // A null arm asserts the opposite of a mutant: these two are claims about what must STAY GREEN,
  // so surviving is the pass and any kill is the finding.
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
  console.log(`  M${mutant.n}  ${verdict.padEnd(44)} ${mutant.what}${detail ? `  [${detail}]` : ''}`)
}

const alive = results.filter((r) => r.verdict === 'ALIVE')
const wrong = results.filter((r) => r.verdict.startsWith('KILLED WITHOUT'))
const nullDied = results.filter((r) => r.verdict.startsWith('NULL ARM DIED'))
const stale = results.filter((r) => r.verdict === 'NO LONGER APPLICABLE')

console.log(
  `\nposture campaign: ${results.length} judged, ${alive.length} alive, ${wrong.length} killed by the wrong oracle, ` +
    `${nullDied.length} null arm(s) died, ${stale.length} no longer applicable`
)
for (const r of [...alive, ...wrong, ...nullDied]) {
  console.log(`\nM${r.n}  ${r.verdict}\n  ${r.what}\n  ${r.why}`)
}
process.exit(alive.length + wrong.length + nullDied.length + stale.length === 0 ? 0 : 1)
