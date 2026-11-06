/**
 * ISO-17's campaign: does anything notice when a reference stops being checked across tenants?
 *
 * IT IS THE ISO-14 CAMPAIGN'S RUNNER WITH A DIFFERENT CORPUS, so the five lessons already paid for
 * are inherited rather than re-learned: each mutant declares its oracle; every mutant is shown to all
 * three oracles always; the spec oracle reads the runner's own tally and never the surviving error
 * blocks; `--dry-run` exists because this runner is top level and importing the module RUNS it; and a
 * mutant killed by an oracle other than the one it declares is a FINDING and not a pass.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol.
 *   spec       `npm test` in packages/sol. Two groups carry this invariant: `tenant_keys.spec.ts`
 *              drives the decider, which is a pure function of rows, and the ISO-17 group of
 *              `isolation_backstop_wiring.spec.ts` drives the BOOT, which is where the refusal, the
 *              per-plane loop and the choice of subject live. The second group did not exist until
 *              2026-11-04 and the three mutants that needed it would all have lived.
 *   self-test  `scripts/check-tenant-keys.mjs`, which holds the carried statement against the
 *              evidence that measured it and the vocabulary against the statement in both directions.
 *
 * WHAT NO ORACLE HERE CAN SEE, named rather than implied, and for this invariant it is most of the
 * subject. ISO-17 is about the ENGINE: that PostgreSQL resolves a referential-integrity check with row
 * security bypassed, that a reference from one tenant's row to another's is ACCEPTED, that the same
 * reference to an id that exists for nobody is refused `23503` and is therefore an existence oracle
 * over another tenant's primary keys, and that under `ON DELETE CASCADE` the owner's delete destroys
 * the referencing row. All of that was observed from zero on 2026-09-18 against a live cluster and
 * none of it can be observed here. The fourteen planted shapes of `g6_mutants.mjs` run the query
 * against a real catalog and are ISO-17's `spec` anchor, still declared debt. So what this campaign
 * measures is the half that decides what the engine's answer MEANS, and the half it cannot reach is
 * the reason that anchor stays in `anchor-debt.json`.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-04/kill-iso17-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-04/kill-iso17-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  keys: 'packages/sol/src/isolation/tenant_keys.ts',
  probe: 'packages/sol/src/isolation/rls_boot_probe.ts',
  boot: 'packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts',
  gate: 'scripts/check-tenant-keys.mjs',
}

const MUTANTS = [
  // ---- The subject, which is the paragraph ISO-17 spends ----------------------------------------
  {
    n: 1,
    mustKill: 'spec',
    what: 'the subject becomes the set the applied backstop migration filtered',
    file: F.boot,
    from: '    const planes = [...new Set(scoped.map((relation) => relation.plane))]',
    to: '    const planes = [...new Set(relations.map((relation) => relation.plane))]',
    why: 'one identifier, and it is the conflation decision 13 spent a pass undoing. `relations` is `scoped` filtered by the armed planes, so under this mutant a host that set acknowledgeNoBackofficeBackstop stops having its referential integrity checked as well: it declined POLICIES and the boolean then waives a second guarantee nobody asked it about. It is the mutant a reviewer is least likely to see, because both identifiers are in scope and both read correctly',
  },
  {
    n: 2,
    mustKill: 'spec',
    what: 'the per-plane loop collapsed to one read with one schema',
    file: F.boot,
    from: '      const onPlane = scoped.filter((relation) => relation.plane === plane)\n      if (onPlane.length === 0) continue',
    to: '      const onPlane = scoped\n      if (onPlane.length === 0) continue',
    why: 'the statement resolves a declared relation name against a SCHEMA, so passing one plane schema with the other plane relations resolves every one of them to NULL, which the derivation REPORTS rather than refusing. That is this whole invariant answering green on a host that has the defect, and it is the same failure its own closing round measured about search_path',
  },

  // ---- The refusal --------------------------------------------------------------------------------
  {
    n: 3,
    mustKill: 'spec',
    what: 'nothing refuses, so every finding becomes a doctor line',
    file: F.boot,
    from: '    const refused = findings.filter((finding) => finding.refuses)',
    to: '    const refused = findings.filter(() => false)',
    why: 'ISO-17 reduced to a report. The host boots holding a reference the engine resolves across the tenant boundary, the line scrolls past in the boot log, and the existence oracle over another tenant primary keys is live. The difference between a report and a fail-closed posture is what CFG-05 exists to keep',
  },
  {
    n: 4,
    mustKill: 'spec',
    what: 'the reporting half removed, so fourteen kinds say nothing',
    file: F.boot,
    from: '    for (const finding of findings.filter((row) => !row.refuses)) {\n      warn(',
    to: '    for (const finding of []) {\n      warn(',
    why: 'the other direction of the same split. Fourteen of the sixteen kinds are lines on purpose, among them the surrogate key that is sequential rather than random, which ISO-17 calls the one fact that decides whether its worst unreachable hole is reachable at all. Silently dropping them is an absence wearing the clothes of a clean host. RE-POINTED 2026-11-04: the loop gained a filter when the ace-command deferral made a refusing finding able to reach it, and this campaign\'s own dry run is what reported the stale target in the same commit, which is the class it was written for',
  },

  // ---- The vocabulary and the verdict -------------------------------------------------------------
  {
    n: 5,
    mustKill: 'spec',
    what: 'an undeclared finding kind is tolerated instead of refused',
    file: F.keys,
    from: '    if (!Object.hasOwn(REFERENCE_FINDING_KINDS, kind)) {',
    to: '    if (false) {',
    why: 'the statement and the vocabulary are one declaration in two halves. A UNION ALL arm added to the query with no row in the record would then reach the boot with refuses undefined, print as a doctor line whatever it means, and a shape somebody added BECAUSE it was dangerous would report as an advisory',
  },
  {
    n: 6,
    mustKill: 'spec',
    what: 'the lookup uses `in`, so Object.prototype answers for a finding kind',
    file: F.keys,
    from: '    if (!Object.hasOwn(REFERENCE_FINDING_KINDS, kind)) {',
    to: "    if (!(kind in REFERENCE_FINDING_KINDS)) {",
    why: 'a derivation returning `constructor` or `toString` would then be accepted as a declared kind whose refuses field is a function, which is truthy, so an unknown finding would REFUSE the boot for an unreadable reason. It is the mutant that asks whether the guard reads the record own keys or whatever the prototype chain offers',
  },
  {
    n: 7,
    mustKill: 'self-test',
    what: 'the reference that does not carry the tenant column demoted to a doctor line',
    file: F.keys,
    from: "  'reference-without-tenant': {\n    refuses: true,",
    to: "  'reference-without-tenant': {\n    refuses: false,",
    why: 'the one-word edit that turns the invariant off while every name in it stays where it was. The gate rule 3 holds the refusing pair against the evidence own REFUSING list, so this is red there as well as in the suite, and the gate is the one that says WHY: the referential-integrity pass measured this shape refusing a boot',
  },
  {
    n: 8,
    mustKill: 'spec',
    what: 'the refusing set hardcoded instead of derived from the record',
    file: F.keys,
    from: 'export const REFUSING_FINDING_KINDS = Object.entries(REFERENCE_FINDING_KINDS)\n  .filter(([, entry]) => entry.refuses)',
    to: "export const REFUSING_FINDING_KINDS = Object.entries(REFERENCE_FINDING_KINDS)\n  .filter(([kind]) => kind === 'reference-without-tenant')",
    why: 'a second list beside the record, which is how two answers start disagreeing. Under this mutant the action that writes the tenant column is no longer named as refusing by anything that reads this export, while the record still says it refuses, so a reader of either one is told something true and something false',
  },

  // ---- The subject arrays -------------------------------------------------------------------------
  {
    n: 9,
    mustKill: 'spec',
    what: 'the tenant plane gets a meaning it has no declaration to give',
    file: F.keys,
    from: "    tenantNulls: relations.map((r) => (r.plane === 'backoffice' ? r.tenantNull : null)),",
    to: '    tenantNulls: relations.map((r) => r.tenantNull),',
    why: "ISO-14's meaning is a shared-plane declaration, because ISO-01 gives the tenant plane no scope axis at all. Under this mutant a tenant-plane relation arrives carrying whatever deriveScopedRelations defaulted it to, and the derivation reads that value to say what an action nulling the tenant column COSTS: a sentence about the shared plane, asserted of a plane that never made the declaration",
  },
  {
    n: 10,
    mustKill: 'spec',
    what: 'the column array filled with relation names',
    file: F.keys,
    from: '    tenantColumns: relations.map((r) => r.tenantColumn),',
    to: '    tenantColumns: relations.map((r) => r.relation),',
    why: 'the copy-paste slip two lines apart. Every key is then compared against a column no relation carries, so carries_tenant is false everywhere and the derivation reports every reference in the subject as crossing: a refusal on every correct host, which is a gate somebody silences rather than a gate that works',
  },

  // ---- The carried statement ----------------------------------------------------------------------
  {
    n: 11,
    mustKill: 'self-test',
    what: 'a clause of the carried query edited in place',
    file: F.probe,
    from: '   AND c.conparentid = 0',
    to: '   AND c.conparentid >= 0',
    why: 'a partition inherits its parent constraint as a row of its own, and the first version of this derivation judged the partitioned case as a plain one and named it once per partition. The gate rule 1 reverses the carried body against the evidence and reports the first differing line, which is what makes "carried verbatim" a control rather than a sentence in a docblock',
  },
  {
    n: 12,
    mustKill: 'self-test',
    what: 'the declared name resolved through search_path again',
    file: F.probe,
    // `?` and not `$1` since finding 1 of the round of 2026-11-06: the placeholder this statement
    // carried was PostgreSQL's and not knex's, so the body this mutant anchors on could not execute.
    from: "         to_regclass(CASE WHEN strpos(relname, '.') > 0 THEN relname ELSE (? || '.' || relname) END) AS relid,",
    to: '         to_regclass(relname) AS relid,',
    why: "the clause whose absence is this whole invariant answering silently green. ISO-15 empties search_path for the duration of its own axes, so an unqualified to_regclass there resolves every declared name to NULL and the derivation finds no relation to judge. It was measured on a live cluster as G8-GG1 and G8-GG2, and it is the reason the gate holds the body rather than trusting it",
  },
  {
    n: 13,
    mustKill: 'self-test',
    what: 'the gate stops comparing the carried body at all',
    file: F.gate,
    from: '  if (shipped.sql !== base.sql) {',
    to: '  if (false) {',
    why: 'the control that makes every mutant above this line visible, removed. It is in the campaign because a gate nobody has watched fail is not a gate, and this one guards a 197-line body that was broken and rewritten against a live cluster: with rule 1 off, mutants 11 and 12 go green',
  },

  // ---- The survivability of the refusal, added 2026-11-04 after the closing round ---------------
  //
  // THESE FOUR ARE NOT ONLY ISO-17'S, and the campaign's subject is wider than its name because the
  // mechanism is in this file. `06-isolation.md` specified two things that make ISO-17's refusal
  // survivable, the ace-command exemption and the decline flag, and the closing round of 2026-11-04
  // measured that NEITHER had landed: a fleet with one ordinary single-column foreign key could not
  // boot, could not migrate, and could not run the doctor. The same exemption repairs ISO-05's and
  // ISO-09's refusals, which the round found deadlocked identically, so a mutant here is watched by
  // the ISO-05 group of `isolation_backstop_wiring.spec.ts` as well as the ISO-17 one.
  {
    n: 14,
    mustKill: 'spec',
    what: 'the ace-command exemption is removed, so every refusal deadlocks again',
    file: F.boot,
    from: "  return environment === 'console'",
    to: '  return false',
    why: 'the defect the round of 2026-11-04 measured, restored in one token. Every boot refusal fires inside the `ace` command that applies its own repair, because AdonisJS boots the application before it constructs the migration runner. It is the second time this shape has shipped here: the hardening pass of 2026-09-17 found four of them and would have bricked four host classes',
  },
  {
    n: 15,
    mustKill: 'spec',
    what: 'the exemption widens from console to every environment',
    file: F.boot,
    from: "  return environment === 'console'",
    to: '  return true',
    why: 'the mutant in the OTHER direction, and the one worth most. Sol\'s own refusal specs run under the `test` environment, so an exemption one word wider leaves every one of them passing while asserting nothing. If this mutant lives, the suite has been disarmed and no other mutant in this campaign means anything either',
  },
  {
    n: 16,
    mustKill: 'spec',
    what: 'the decline flag is read as always set, so ISO-17 never refuses',
    file: F.boot,
    from: "    if (config.isolation?.acknowledgeUnkeyedTenantReferences === true) {",
    to: '    if (true) {',
    why: 'discipline rule 7 inverted: the flag exists so a host that cannot repair today declares it in writing, and a flag that reads as set for everybody is the posture with no declaration. The refusal is the whole of ISO-17 on a serving host',
  },
  {
    n: 17,
    mustKill: 'spec',
    what: 'the decline flag is ignored, so a host that declared the posture still cannot boot',
    file: F.boot,
    from: "    if (config.isolation?.acknowledgeUnkeyedTenantReferences === true) {",
    to: '    if (false) {',
    why: 'the half that makes the flag worth having rather than the half that makes it dangerous. With this mutant the flag is a field a host can set and nothing reads, which is the R4 shape `01-diagnosis.md` counts 39 times, and the deadlock the flag was specified to end is back for every host that cannot carry composite keys today',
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

function runSelfTests() {
  for (const name of ['check-tenant-keys.mjs']) {
    const scan = join('scripts', name)
    const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
    if (suite.status !== 0) return { killed: true, detail: `${name} --self-test failed` }
    const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
    if (real.status !== 0) return { killed: true, detail: `${name} went red` }
  }
  return { killed: false, detail: 'both gates are green' }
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
console.log(`ISO-17 campaign: ${selected.length} mutant(s), three oracles\n`)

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
