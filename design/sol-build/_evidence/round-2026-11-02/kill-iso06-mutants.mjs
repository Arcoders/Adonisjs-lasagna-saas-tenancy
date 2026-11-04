#!/usr/bin/env node
/**
 * The mutant campaign for ISO-06, with THREE oracles and a verdict naming which one killed each
 * mutant.
 *
 * IT IS THE ISO-08 CAMPAIGN'S RUNNER WITH A DIFFERENT CORPUS, and the four lessons already paid for
 * are built into it: each mutant declares its oracle, because "killed" cannot otherwise tell a mutant
 * killed by its control from one killed by an unrelated compile error; every mutant is shown to all
 * three oracles always, because a campaign that stops at the first cannot say two controls saw it;
 * `--dry-run` exists because this runner is top level and importing the module RUNS it; and the
 * spec oracle reads the runner's own tally, never the surviving error blocks.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol. ISO-06's first construct is requiredness on the
 *              driver contract and its second is a `Record` over the closed driver tuple, so the
 *              vocabulary half of this invariant is the compiler's.
 *   spec       `npm test` in packages/sol. The trigger, the registration refusals and the pair are
 *              behaviour, and the decisive case is the POSITIVE one: ISO-06 says a spec that only
 *              asserts the probe throws "stays green in a build where nothing calls the probe, which
 *              is the state core is in".
 *   self-test  `scripts/check-rls-probe-choke.mjs`, its own suite and its run over the real package,
 *              for the call's position, its sole argument and the seam.
 *
 * ITS FIRST RUN LEFT ONE MUTANT ALIVE AND THAT IS WHY RULE 6 EXISTS. M10 replaces
 * `SchemaPgDriver.catalog` with `PG_CATALOG` in `DRIVER_CATALOG`, and all three oracles passed over
 * it: the value is identical, and so is the OBJECT, because a driver's declaration is that shared
 * const, so the reference-identity assertion written for exactly this could not see it. The repair is
 * a mechanism and not a sharper test, because the property ISO-06 states is about the source: rule 6
 * of `check-rls-probe-choke.mjs` requires every entry of the record to be a member access ending in
 * `.catalog`. The mutant's declared oracle moved with the repair.
 *
 * THE BASELINE IS FIVE FAILURES AND THEY ARE DECLARED. `isolation_provider_wiring.spec.ts` carries
 * five wave-1 specs the user decided stay red; a mutant is killed by `spec` when the failure count
 * RISES above that floor, never when it is merely non-zero.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-02/kill-iso06-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-02/kill-iso06-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  wiring: 'packages/sol/src/boot/isolation_wiring.ts',
  choke: 'packages/sol/src/isolation/isolation_preconditions.ts',
  verify: 'packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts',
  driver: 'packages/sol/src/isolation/driver.ts',
  contracts: 'packages/sol/src/types/contracts.ts',
  record: 'packages/sol/src/isolation/unpublished/driver_catalog.ts',
  validate: 'packages/sol/src/isolation/unpublished/validate_driver_protection.ts',
  registry: 'packages/sol/src/isolation/registry.ts',
  pooled: 'packages/sol/src/isolation/unpublished/pooled_pg_driver.ts',
  table: 'packages/sol/src/isolation/backoffice_table.ts',
}

const CALL = '    const preconditions = await assertIsolationPreconditions(protectedRelations)'

const MUTANTS = [
  // ---- The call's position and its argument, which are the scan's ------------------------------
  {
    n: 1,
    mustKill: 'self-test',
    what: "the call wrapped in the driver-name condition it replaced",
    file: F.wiring,
    from: CALL,
    to: "    if (choice === 'rowscope-pg')\n" + CALL,
    why: "the defect itself, restored. This is `isolation_wiring.ts:87-100` of the package sol replaces: for a `schema-pg` host, the headline topology, the probe never ran, so a host that applied the backoffice backstop and declared per-tenant models on the shared plane had neither half checked",
  },
  {
    n: 2,
    mustKill: 'self-test',
    what: 'the gate moved INTO the argument as a filter',
    file: F.wiring,
    from: 'assertIsolationPreconditions(protectedRelations)',
    to: 'assertIsolationPreconditions(protectedRelations.filter(Boolean))',
    why: "ISO-06's inexpressibility field names this as a bypass an earlier version of the block left open and declared closed: the call stays unconditional, singular and top-level while the subject shrinks. It is why the ARGUMENT is in the scan's subject",
  },
  {
    n: 3,
    mustKill: 'self-test',
    what: 'the gate moved into the argument as a ternary',
    file: F.wiring,
    from: 'assertIsolationPreconditions(protectedRelations)',
    to: "assertIsolationPreconditions(choice === 'rowscope-pg' ? protectedRelations : [])",
    why: 'the second of the two bypasses the block names, and the one that reads most like ordinary care. An empty array asserts nothing and the boot reports clean',
  },
  {
    n: 4,
    mustKill: 'self-test',
    what: 'the call deleted while the import stays',
    file: F.wiring,
    from: CALL,
    to: '    const preconditions = { warnings: [] as string[] }',
    why: "ISO-06's third mutant in its own words: 'delete the call from boot while leaving the import in place: the reachability spec goes red and the importer count does not move, which is why the scan reads the call'",
  },
  {
    n: 5,
    mustKill: 'self-test',
    what: 'the call wrapped in a try that swallows the refusal',
    file: F.wiring,
    from: CALL,
    to: '    let preconditions = { warnings: [] as string[] }\n    try {\n' + CALL.replace('    const preconditions =', '      preconditions =') + '\n    } catch {}',
    why: 'a boot refusal inside a bare catch is no refusal, and this is the shape that reads as defensive coding rather than as a removed control. The scan treats a try as nesting for exactly that reason',
  },
  {
    n: 6,
    mustKill: 'self-test',
    what: 'a second production caller of the choke',
    file: F.table,
    from: 'export function backofficeTable(',
    to: 'export async function alsoAsserts(r: never[]): Promise<void> {\n  const { assertIsolationPreconditions } = await import("./isolation_preconditions.js")\n  await assertIsolationPreconditions(r)\n}\n\nexport function backofficeTable(',
    why: 'a choke with two callers is two answers to whether the probe runs, and the second one is the one nobody reviews again',
  },
  {
    n: 7,
    mustKill: 'self-test',
    what: 'a production module setting the choke\'s test seam',
    file: F.table,
    from: 'export function backofficeTable(',
    to: 'export async function narrow(): Promise<void> {\n  const m = await import("./unpublished/isolation_precondition_seam.js")\n  m.__setIsolationPreconditionDepsForTests(undefined)\n}\n\nexport function backofficeTable(',
    why: "the door the choke's single argument opened one level out. A production module that sets the collaborators can hand the choke a `protection` that walls no plane, which arms no plane, probes no group and reports the boot clean, which is the bypass the sole argument exists to close",
  },

  // ---- The vocabulary and the record, which are the compiler's ---------------------------------
  {
    n: 8,
    mustKill: 'tsc',
    what: 'a fifth driver name added to the closed tuple with no driver behind it',
    file: F.contracts,
    from: "  'sqlite-memory',\n] as const",
    to: "  'sqlite-memory',\n  'pooled-pg',\n] as const",
    why: "ISO-06's stated purpose for `DRIVER_CATALOG`: 'a fifth built-in name added to the array with no driver behind it is a compile error'. `06-isolation.md` section 8 records that one input document says 'all five isolation drivers', so the fifth name arriving is a real prospect",
  },
  {
    n: 9,
    mustKill: 'tsc',
    what: 'the catalog member made optional on the contract',
    file: F.driver,
    from: '  readonly catalog: EngineCatalog\n',
    to: '  readonly catalog?: EngineCatalog\n',
    why: "requiredness IS the mechanism, and `FINDINGS.md` F66 records what the opposite choice cost once already: a driver that omitted the OPTIONAL `assertConnected` silently lost a fail-closed check. An optional member gives 'I did not decide' a spelling",
  },
  {
    n: 10,
    mustKill: 'self-test',
    what: 'the record written out by hand instead of read from the drivers',
    file: F.record,
    from: "  'schema-pg': SchemaPgDriver.catalog,",
    to: "  'schema-pg': PG_CATALOG,",
    extra: [
      {
        file: F.record,
        from: "import type { EngineCatalog } from '../engine_catalog.js'",
        to: "import { type EngineCatalog, PG_CATALOG } from '../engine_catalog.js'",
      },
    ],
    why: "ISO-06 requires the record to be assembled from the drivers' own declarations so it 'never becomes a second statement of what a driver already declares'. THIS MUTANT SURVIVED THIS CAMPAIGN'S FIRST RUN and the oracle named here is the correction: it produces the same VALUE today AND the same OBJECT, because a driver's declaration is the shared `PG_CATALOG` const, so the reference-identity assertion that was written for it could not tell the two apart and no runtime assertion can. The property is about the source, so rule 6 of `check-rls-probe-choke.mjs` is what holds it. A driver whose own answer later changed would otherwise leave the record saying the old one",
  },
  {
    n: 11,
    mustKill: 'spec',
    what: "the pooled pg family declaring it has no catalog",
    file: F.pooled,
    from: '  static readonly catalog: EngineCatalog = PG_CATALOG',
    to: "  static readonly catalog: EngineCatalog = { catalog: 'none', reason: 'no engine' }",
    why: 'the pair, from the side of a shipped driver: `schema-pg` walls the shared plane with a row predicate, so a driver that also says its engine cannot be questioned is refused at registration and the package becomes unbootable. The spec that asserts every shipped driver passes is what keeps the refusals from being tuned until only a stub does',
  },

  // ---- The registration checks -----------------------------------------------------------------
  {
    n: 12,
    mustKill: 'spec',
    what: 'the shape check never called at registration',
    file: F.registry,
    from: '    assertDriverCatalog(driver)',
    to: '    void assertDriverCatalog',
    why: 'requiredness on the contract reaches a TypeScript driver and nothing else. The registry takes a driver a host may have written in plain JavaScript, so the check at this choke is the only half that reaches it, which is the same reason v2 paired its bump with a presence check',
  },
  {
    n: 13,
    mustKill: 'spec',
    what: 'the pair refusal removed',
    file: F.validate,
    from: "  // THE PAIR, and it is the half neither member can state alone.\n  if (kind === 'none') {",
    to: "  // THE PAIR, and it is the half neither member can state alone.\n  if (kind === 'none' && walledPlanesAreFine()) {",
    why: "a plane walled by a row predicate whose engine cannot be questioned is the state where the wall reads identically whether its policy was installed or not. ISO-06 calls this pair unconfigurable and deleted the acknowledgement flag an earlier version gave it",
  },
  {
    n: 14,
    mustKill: 'spec',
    what: "the 'engine' arm admitted with no probe",
    file: F.validate,
    from: "    if (typeof (catalog as { probe?: unknown }).probe !== 'function') {",
    to: "    if (false) {",
    why: 'an engine that can be questioned needs the reader that questions it, and a driver declaring the arm without one crashes at the first boot that has a relation to ask about rather than at registration',
  },
  {
    n: 15,
    mustKill: 'spec',
    what: "the 'none' arm admitted with no reason",
    file: F.validate,
    from: "    if (typeof reason !== 'string' || reason.trim().length === 0) {\n      throw new Error(\n        `IsolationDriverRegistry: driver \"${name}\" declares { catalog: 'none' } with no reason. ` +",
    to: "    if (false) {\n      throw new Error(\n        `IsolationDriverRegistry: driver \"${name}\" declares { catalog: 'none' } with no reason. ` +",
    why: "the same asymmetry ISO-05 took on `protection`: 'engine' says what the reader is, and 'none' is the answer that needs a sentence, because `16-health-doctor.md`'s HLT-04 reads it out to an operator",
  },

  // ---- The trigger -----------------------------------------------------------------------------
  {
    n: 16,
    mustKill: 'spec',
    what: 'the verifier gated on the driver name again',
    file: F.verify,
    from: '  const rowScopePlanes = rowScopePlanesOf(protection)',
    to: "  const rowScopePlanes =\n    config.isolation?.driver === 'rowscope-pg' ? rowScopePlanesOf(protection) : []",
    why: 'THE DEFECT, moved one module deeper than the scan can see. This is what ISO-06 says the scan cannot reach and what the positive spec is for: under this mutant a `schema-pg` host arms no plane, probes nothing and boots clean, which is the state the carried package shipped',
  },
  {
    n: 17,
    mustKill: 'spec',
    what: 'the no-catalog refusal turned into a silent skip',
    file: F.verify,
    from: "    if (catalog.catalog === 'none') {\n      refuseOrDefer(",
    to: "    if (catalog.catalog === 'none') {\n      return { armedPlanes, relations, countByPlane: new Map(), unarmedPlanes }\n      refuseOrDefer(",
    why: 'a skip here reads at boot exactly like a plane with nothing to protect, which is the conflation this whole cluster is named after. The state is unreachable through the registry, which is precisely why nothing would notice if a path ever reached it. RE-POINTED 2026-11-04: the refusal routes through `refuseOrDefer` now, so that an `ace` command is not refused by a state whose repair is a migration, and the mutant still skips the whole branch rather than only its throw',
  },
  {
    n: 18,
    mustKill: 'spec',
    what: "sol's own probe called instead of the driver's declared reader",
    file: F.verify,
    from: '      const report = await catalog.probe(',
    to: '      const report = await probeRlsCatalog(',
    extra: [
      {
        file: F.verify,
        // RE-POINTED 2026-11-03 by ISO-13's commit, which added two names to this import and
        // reformatted it. The mutant's subject is unchanged, that the choke call `catalog.probe`
        // becomes a direct `probeRlsCatalog`, and this half is only the import that makes the
        // mutated body compile.
        from: "import {\n  assertPlaneFunctionsAgree,\n  assertRowScopeRlsPresent,\n  assertRowScopeTablesDeclared,\n  probePlaneFunctions,\n} from '../rls_boot_probe.js'",
        to: "import {\n  assertPlaneFunctionsAgree,\n  assertRowScopeRlsPresent,\n  assertRowScopeTablesDeclared,\n  probePlaneFunctions,\n  probeRlsCatalog,\n} from '../rls_boot_probe.js'",
      },
    ],
    why: 'behaviour is identical on every shipped driver, because all three pg drivers declare sol\'s own published probe as their reader, so no fixture built out of them can tell the two apart. What it breaks is the only case the member exists for: a host driver that brought its own reader has it ignored, silently. RE-POINTED BY ISO-07, which renamed the binding when the probe began returning a report: a mutant whose `from` is absent is a campaign that has stopped measuring what it names, so the anchor moves in the commit that moves the code and the mutation does not',
  },
  {
    n: 19,
    mustKill: 'spec',
    what: "ISO-05's recording dropped from the choke",
    file: F.choke,
    from: '  recordProtectedSet(backstop)',
    to: '  void backstop',
    why: 'the recording moved inside the choke on this change because ABI-08 refuses an unpublished result type reachable from a published signature, and a move is where a call gets lost. ISO-05\'s own reason for recording at boot is that the scrape and the doctor run later on a different stack',
  },
  {
    n: 20,
    mustKill: 'spec',
    what: 'the contract version left at the previous floor',
    file: F.driver,
    from: 'export const ISOLATION_CONTRACT_VERSION = 5',
    to: 'export const ISOLATION_CONTRACT_VERSION = 4',
    why: 'a required member added without a MAJOR bump lets a driver compiled against the older contract register and then be read for a member it does not have. v2 and v4 each paired their bump with a presence check for the same reason, and the version is what refuses the driver the presence check would otherwise have to describe',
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

function runSpecs() {
  const out = spawnSync('npm', ['test', '--silent'], { cwd: PKG, encoding: 'utf8', shell: true })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  if (!tally) return { killed: true, detail: 'the runner printed no tally, so the suite did not run' }
  const failed = Number(tally[3])
  return {
    killed: failed > SPEC_FAILURE_FLOOR,
    detail: `${failed} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
  }
}

function runSelfTests() {
  const scan = join('scripts', 'check-rls-probe-choke.mjs')
  const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
  if (suite.status !== 0) {
    return { killed: true, detail: 'check-rls-probe-choke --self-test failed' }
  }
  const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
  return {
    killed: real.status !== 0,
    detail: real.status !== 0 ? 'check-rls-probe-choke went red' : 'the gate is green',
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
 * because a changed literal is invisible to `tsc`.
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
console.log(`ISO-06 campaign: ${selected.length} mutant(s), three oracles\n`)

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
