#!/usr/bin/env node
/**
 * The mutant campaign for ISO-05 and for ISO-09's record, with THREE oracles and a verdict naming
 * which one killed each mutant.
 *
 * IT IS THE ISO-02 CAMPAIGN'S RUNNER WITH A DIFFERENT CORPUS, deliberately: the shape was paid for
 * twice already and both lessons are built into it. The ISO-01 campaign of 2026-11-02 found that a
 * campaign reporting "killed" over a run with three oracles cannot tell a mutant killed by the
 * control it is aimed at from one killed by an unrelated compile error, and the second reads as
 * success while the control stays unwitnessed; so each mutant DECLARES its oracle and a mutant killed
 * by a different one is a FINDING. The ISO-02 campaign then found that stopping at the first oracle to
 * fire cannot tell one control from two; so every mutant is shown to ALL THREE, always, and `mustKill`
 * is a membership test.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol. ISO-09's record is `as const satisfies` and
 *              `PlaneProtectionPolicy` is a conditional over `RowScopePlane`, so most of this
 *              invariant's mechanism is the compiler and most of these mutants are compile errors.
 *   spec       `npm test` in packages/sol, counted off the runner's OWN tally and never off the error
 *              blocks. That distinction is not cosmetic: japa's error printer crashes on this tree
 *              after four or five blocks and takes its own summary with it, so counting surviving
 *              blocks answers five over a run with seventeen failures, which is how twelve red tests
 *              survived a whole cadence on 2026-11-02.
 *   self-test  `scripts/check-model-declarations.mjs`, whose rule 6a and `deriveSourceRelations`
 *              ISO-05 armed, for the mutants no compiler and no spec sees.
 *
 * THE BASELINE IS FIVE FAILURES AND THEY ARE DECLARED. `isolation_provider_wiring.spec.ts` carries
 * five wave-1 specs the user decided stay red; a mutant is killed by `spec` when the failure count
 * RISES above that floor, never when it is merely non-zero.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-02/kill-iso05-mutants.mjs [--only <n>]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  record: 'packages/sol/src/isolation/plane_row_scope.ts',
  driver: 'packages/sol/src/isolation/driver.ts',
  planes: 'packages/sol/src/types/isolation_kind.ts',
  derive: 'packages/sol/src/isolation/unpublished/derive_protected_relations.ts',
  validate: 'packages/sol/src/isolation/unpublished/validate_driver_protection.ts',
  probe: 'packages/sol/src/isolation/rls_boot_probe.ts',
  verify: 'packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts',
  rowscope: 'packages/sol/src/isolation/unpublished/rowscope_pg_driver.ts',
  sqlite: 'packages/sol/src/isolation/unpublished/sqlite_memory_driver.ts',
  schemapg: 'packages/sol/src/isolation/unpublished/schema_pg_driver.ts',
  rls: 'packages/sol/src/isolation/rls.ts',
  registry: 'packages/sol/src/isolation/registry.ts',
  wiring: 'packages/sol/src/boot/isolation_wiring.ts',
  // ISO-06's choke, which is where the recording moved in `b811013`. M23 named `wiring` and went on
  // naming it for a whole commit afterwards: the mutant's target text no longer existed, so the
  // campaign reported nothing about ISO-05's observability half while printing a clean run. Nothing
  // in the guard register runs these campaigns, which is why the break was silent and why it was
  // found by a dry run in the next commit rather than by a gate.
  choke: 'packages/sol/src/isolation/isolation_preconditions.ts',
  report: 'packages/sol/src/isolation/unpublished/protected_set_report.ts',
  migrations: 'packages/sol/src/types/migration_id.ts',
  scan: 'scripts/check-model-declarations.mjs',
}

/**
 * Every mutant: the file, the exact substring to replace, what to replace it with, and the ORACLE
 * that must kill it.
 *
 * A mutant whose `from` is absent is a campaign that stopped measuring the code it names, which this
 * file reports as `NO LONGER APPLICABLE` and treats as a failure rather than a skip.
 */
const MUTANTS = [
  // ---- ISO-09's record, where the mechanism is the compiler -------------------------------------
  {
    n: 1,
    mustKill: 'tsc',
    what: 'a fourth plane added to ISOLATION_PLANES',
    file: F.planes,
    from: "export const ISOLATION_PLANES = ['tenant', 'backoffice', 'central'] as const",
    to: "export const ISOLATION_PLANES = ['tenant', 'backoffice', 'central', 'archive'] as const",
    why: "ISO-09's first mutant: the record is a Record over the closed array and every driver's `protection` is keyed on it, so a fourth plane must fail the record AND every driver in the same build",
  },
  {
    n: 2,
    mustKill: 'tsc',
    what: 'the central plane declared row-scope by a driver',
    file: F.sqlite,
    from: "    central: {\n      backstop: 'none',",
    to: "    central: {\n      backstop: 'row-scope',",
    why: "ISO-09's third mutant and the tie `06-isolation.md` section 4 calls a type that cannot be written half: the central plane's entry owns no setting, so a wall there would have no setting to read and no setter to run",
  },
  {
    n: 3,
    mustKill: 'tsc',
    what: "the backoffice entry's setter removed",
    file: F.record,
    from: "    set: (runner, tenantId, guc) => setRowScopeGuc(runner, 'backoffice', tenantId, guc),\n",
    to: '',
    why: "ISO-09's second mutant: a plane with a setting name and no way to set it is the state the whole invariant exists to make unspellable, and the record is what refuses it",
  },
  {
    n: 4,
    mustKill: 'tsc',
    what: "an `installedBy` naming a migration sol does not ship",
    file: F.record,
    from: "    installedBy: 'enable_rls_backoffice_isolation',",
    to: "    installedBy: 'enable_rls_backofice_isolation',",
    why: 'a typo here makes the applied-migration ledger be asked about a row that can never exist, so every host reads as not having applied the backstop and the refusal fires on an artefact of the spelling. `MigrationId` is closed against the stubs on disk for exactly this',
  },
  {
    n: 5,
    mustKill: 'tsc',
    what: 'a decline naming a flag the configuration does not carry',
    file: F.record,
    from: "    declinable: { flag: 'acknowledgeNoBackofficeBackstop' },",
    to: "    declinable: { flag: 'acknowledgeNoBackofficeWall' },",
    why: "ISO-09's extension in its own words: `AcknowledgementFlag` ties the record to the config type's keys so a flag the record names and the configuration does not carry is a compile error",
  },
  {
    n: 6,
    mustKill: 'spec',
    what: 'the tenant plane renamed to a setting no applied policy reads',
    file: F.record,
    from: "    guc: 'app.tenant_id',",
    to: "    guc: 'app.tenant',",
    why: 'the expensive silent failure: an already-applied policy still names the old setting, the setter now sets the new one, and every read on the plane returns zero rows fail-closed with no error. `plane_row_scope.spec.ts` asserts the two names literally because no type can',
  },
  {
    n: 7,
    mustKill: 'spec',
    what: 'DEFAULT_RLS_GUC declared as a literal again instead of read from the record',
    file: F.rls,
    from: 'export const DEFAULT_RLS_GUC = PLANE_ROW_SCOPE.tenant.guc',
    to: "export const DEFAULT_RLS_GUC = 'app.tenant_identifier'",
    why: 'the published name and the record would be two spellings of one fact, which is the state the invariant says the record replaced. The mutant gives them different values, because a literal that happens to agree is the shape a spec cannot see',
  },

  // ---- ISO-05's `protection` on the driver contract ----------------------------------------------
  {
    n: 8,
    mustKill: 'spec',
    what: '`protection` made optional on the contract and dropped from a driver',
    file: F.driver,
    from: '  readonly protection: DriverProtection',
    to: '  readonly protection?: DriverProtection',
    extra: [
      {
        file: F.schemapg,
        from: "  readonly protection: DriverProtection = {\n    tenant: { backstop: 'schema' },",
        to: "  readonly protectionDisabled: DriverProtection = {\n    tenant: { backstop: 'schema' },",
      },
    ],
    why: 'requiredness is what makes "I did not decide" unspellable, and `FINDINGS.md` F66 records what the opposite choice cost when `assertConnected` was optional: a driver that omitted it silently lost a fail-closed check. An optional member derives an empty protected set and every assertion downstream is vacuous',
  },
  {
    n: 9,
    mustKill: 'spec',
    what: 'the registration-time shape check removed from assertShape',
    file: F.registry,
    from: '    assertDriverProtection(driver)',
    to: '    void assertDriverProtection',
    why: 'the only half that reaches a driver a host registers as plain JavaScript, which a Record over sol\'s built-in names structurally cannot. The version comparison beside it says nothing about a driver declaring v4 and answering for two planes out of three',
  },
  {
    n: 10,
    mustKill: 'spec',
    what: "the `none` answer's reason accepted when blank",
    file: F.validate,
    from: "      if (typeof reason !== 'string' || reason.trim().length === 0) {",
    to: "      if (typeof reason !== 'string') {",
    why: "`none` is the one answer that owes a sentence, because the other three ARE the reason, and `16-health-doctor.md`'s HLT-04 reads it out to the operator. A presence check that accepts '' satisfies the key and says nothing",
  },
  {
    n: 11,
    mustKill: 'spec',
    what: 'the row-scope pairing dropped from the runtime check',
    file: F.validate,
    from: "      if (!PLANE_ROW_SCOPE[plane as Plane].rowScope) {",
    to: "      if (false && !PLANE_ROW_SCOPE[plane as Plane].rowScope) {",
    why: 'the runtime half of the type tie, which is the only one a JavaScript driver ever meets. A wall whose policy has no setting to read returns zero rows to every query',
  },

  // ---- ISO-05's derivation -----------------------------------------------------------------------
  {
    n: 12,
    mustKill: 'spec',
    what: 'the plane read off the static instead of through planeOf',
    file: F.derive,
    from: '    const plane: Plane = planeOf(model as unknown as LucidModel)\n    if (!planes.has(plane)) continue',
    to: '    const plane = model.plane as Plane\n    if (typeof plane !== \'string\' || !planes.has(plane)) continue',
    why: "discipline rule 3, and a mutant this repository has already watched survive: ISO-01's campaign found that reading the static raw rather than through `planeOf` passed every test because the adapter's ordinary routing path had no witness. Here it also turns a refusal into a SKIP, and a relation left out of the derived set is one the probe never asks about",
  },
  {
    n: 13,
    mustKill: 'spec',
    what: 'the platform axis stops excluding a shared-plane relation',
    file: F.derive,
    from: "    if (plane === 'backoffice' && model.scope !== 'per-tenant') continue",
    to: "    if (false) continue",
    why: "ISO-05's own null mutant inverted: a platform-scoped relation's rows belong to the deployment, so a policy keyed on the tenant setting returns zero rows for every read of it. It must not enter the subject and must not fail the boot",
  },
  {
    n: 14,
    mustKill: 'spec',
    what: "the tenant column hardwired to 'tenant_id'",
    file: F.derive,
    from: "      tenantColumn: plane === 'backoffice' ? tenantColumnOf(model) : tenantPlaneColumn,",
    to: "      tenantColumn: 'tenant_id',",
    why: "the exact mutant ISO-02's campaign found alive, which is why `FixtureInvoice` declares `owner_tenant_id` on purpose: a default right for most models and silently wrong for the one that renamed its column is the shape ISO-01 is named after",
  },
  {
    n: 15,
    mustKill: 'spec',
    what: 'an unreadable relation name skipped instead of refused',
    file: F.derive,
    from: "  if (typeof table !== 'string' || table.trim().length === 0) {",
    to: "  if (typeof table !== 'string' || table.trim().length === 0) {\n    return 'unknown_relation'\n  }\n  if (false) {",
    why: "the R6 conflation in one line: a relation left out of the derived set, or given a fabricated name, is one the probe never asks about, and the boot then reports protected over a subject one relation short. IT FABRICATES RATHER THAN SKIPPING because the first version replaced the guard with `if (false)`, which left `table` typed `unknown` at the return and was killed by `tsc` for a reason that was not the control, while the refusal itself had no behavioural witness at all",
  },
  {
    n: 16,
    mustKill: 'spec',
    what: 'the driver name compared instead of its protection record',
    file: F.derive,
    from: "    if (protection[plane].backstop !== 'row-scope') continue",
    to: "    if (plane !== 'tenant') continue",
    why: "ISO-06's rule applied in ISO-05's reader: the driver name enters sol's decisions only as the key that selects the driver, never as a literal at a call site, which is what lets a host's own driver answer the same question as a built-in one",
  },
  {
    n: 17,
    mustKill: 'spec',
    what: 'the ledger match widened from a suffix to a substring',
    file: F.derive,
    from: '    if (base === id || base.endsWith(`_${id}`)) return true',
    to: '    if (base.includes(id)) return true',
    why: 'the near miss a substring admits: a migration named `<digits>_<id>_v2` is a DIFFERENT migration, and reading it as the backstop reports a plane armed whose policies were never created',
  },
  {
    n: 18,
    mustKill: 'spec',
    what: 'the applied-migration filter returns the whole scoped set',
    file: F.derive,
    from: '  return scoped.filter((relation) => armed.has(relation.plane))',
    to: '  return scoped',
    why: "the distinction ISO-05 draws between the ledger and configuration: a host that configured the backstop and never ran the migration has policy-free relations, and a derivation that ignores the ledger reports them protected",
  },
  {
    n: 19,
    mustKill: 'spec',
    what: 'a failed ledger read answered as an empty ledger',
    file: F.derive,
    from: '  const exists = ((result.rows ?? result) as unknown[]).length > 0',
    to: '  const exists = true',
    extra: [
      {
        file: F.derive,
        from: '  const rows = await db\n    .connection(connectionName)\n    .rawQuery(`SELECT name FROM "${schema}".adonis_schema`)',
        to: '  let rows\n  try {\n    rows = await db.connection(connectionName).rawQuery(`SELECT name FROM "${schema}".adonis_schema`)\n  } catch {\n    return new Set()\n  }',
      },
    ],
    why: '"I could not ask the ledger" and "nothing is applied" are two states, and conflating them means a database the boot cannot reach reads as a host with no backstop. The pool item of wave 3 took the same decision one commit earlier with its `unreadable` member',
  },

  // ---- ISO-05's fail postures and its readers ----------------------------------------------------
  {
    n: 20,
    mustKill: 'spec',
    what: 'the wall-with-nothing-behind-it refusal made a no-op',
    file: F.probe,
    from: '  for (const plane of armedPlanes) {',
    to: '  for (const plane of []) {',
    why: "ISO-05's third fail state, kept as a total read over the derivation after the hardening of 2026-09-17 withdrew the re-scoping. Its subject is empty in this tree and it is still watched failing, which is the difference between defence in depth and decoration",
  },
  {
    n: 21,
    mustKill: 'spec',
    what: 'the refusal widened to planes nobody armed',
    file: F.probe,
    from: '    if (relations.some((relation) => relation.plane === plane)) continue',
    to: '    if (false) continue',
    extra: [
      {
        file: F.verify,
        from: '  assertRowScopeTablesDeclared(relations, armedPlanes)',
        to: '  assertRowScopeTablesDeclared(relations, rowScopePlanes)',
      },
    ],
    why: 'the other direction: a host under schema-pg that has not applied the shared plane\'s migration has no policies and no subject, and refusing there would refuse every host that declined the backstop, which is ISO-09\'s `installedBy` question and not this one',
  },
  {
    n: 22,
    mustKill: 'spec',
    what: 'the probe called once for a set spanning two schemas and two columns',
    file: F.verify,
    from: '      for (const group of groups.values()) {',
    to: '      for (const group of [[...groups.values()][0]].filter(Boolean)) {',
    why: '`probeRlsCatalog` takes ONE schema and ONE scope column, and neither is constant across a derived set: the shared plane lives in backofficeSchemaName while the tenant plane under rowscope-pg lives in centralSchemaName, and each shared-plane model declares its own column. RE-POINTED 2026-11-04: the loop became the `else` arm of the no-catalog branch when the ace-command deferral made that branch able to return rather than throw, so falling through to a probe that does not exist stopped being unreachable. This gate reported the stale target in the same commit as the change',
  },
  {
    n: 23,
    mustKill: 'spec',
    what: 'the per-plane count never recorded at boot',
    // RE-POINTED 2026-11-03, from `F.wiring` to the choke. The call this mutant deletes moved into
    // `assertIsolationPreconditions` when ISO-06 landed, for a reason ABI-08 forced: the choke used
    // to RETURN the whole backstop result, which is a type declared in `unpublished/` reachable from
    // a published signature, so the recording went inside and the boot stopped seeing the value.
    file: F.choke,
    // Two spaces and not four: in the choke the call sits at the function's body level, where in the
    // provider it sat inside a block. A mutant's `from` is matched exactly, so the indentation is
    // part of the target.
    from: '  recordProtectedSet(backstop)',
    to: '  void backstop',
    why: "ISO-05's observability half: an empty subject and a fully protected one are two observable states rather than one silence, and a recording nothing reads is the R4 shape this bundle counts 36 times",
  },
  {
    n: 24,
    mustKill: 'spec',
    what: 'the absent report rendered as a row of zeros',
    file: F.report,
    from: 'let report: readonly ProtectedPlaneStat[] | undefined',
    to: 'let report: readonly ProtectedPlaneStat[] | undefined = ISOLATION_PLANES.map((plane) => ({ plane, relations: 0, rowScope: false, armed: false }))',
    why: 'a scrape in a process that never booted sol has no answer, and three gauges reading zero publish "no relation is protected" as a measurement nobody made',
  },
  {
    n: 25,
    mustKill: 'spec',
    what: "teardown's empty derived set back to a silent early return",
    file: F.rowscope,
    from: '    if (relations.length === 0) {',
    to: '    if (relations.length === 0) return\n    if (false) {',
    why: 'the line this replaced: an unconfigured host destroyed a tenant, reported success and kept every row, so the absence of a subject MEANT "this tenant has no rows". It is a retention fault rather than an isolation one, and under `compliance` the more expensive of the two',
  },
  {
    n: 26,
    mustKill: 'spec',
    what: 'teardown filtered by the applied-migration ledger',
    file: F.rowscope,
    from: '    const relations = deriveScopedRelations(registeredModels(), this.protection, this.#scopeColumn)',
    to: '    const relations = deriveScopedRelations(registeredModels(), this.protection, this.#scopeColumn).filter(() => false)',
    why: "teardown reads the UNFILTERED set on purpose: whether the host armed row security has nothing to do with whether a destroyed tenant's rows exist, so a filter here means a host that never ran the migration silently retains every destroyed tenant's data. IT IS A `.filter` AND NOT AN EMPTY LITERAL because the first version assigned `[]`, which tsc typed `never[]` and refused at the first property read, so the mutant was killed without its own oracle and `destroy`'s body turned out to have no unit witness at all: the body resolves the real Lucid service, which a unit run has none of. `__setRowScopeLucidForTests` is what that finding bought",
  },

  // ---- the scan's half: rule 6a and the source derivation ---------------------------------------
  {
    n: 27,
    mustKill: 'self-test',
    what: "rule 6a's platform-with-a-column direction removed",
    file: F.scan,
    from: "      if (model.scope === 'platform' && model.tenantColumn !== undefined) {",
    to: "      if (false && model.scope === 'platform' && model.tenantColumn !== undefined) {",
    why: 'the direction that leaves a relation unprotected: a platform-scoped relation naming a tenant column is left OUT of the derived protected set while carrying tenant data',
  },
  {
    n: 28,
    mustKill: 'self-test',
    what: "rule 6a's per-tenant-without-a-column direction removed",
    file: F.scan,
    from: "      if (model.scope === 'per-tenant' && model.tenantColumn === undefined) {",
    to: "      if (false && model.scope === 'per-tenant' && model.tenantColumn === undefined) {",
    why: 'the other direction: a per-tenant shared-plane model with no column cannot be derived at all, and `tenantColumnOf` refuses it at its first `forTenant` rather than at CI time',
  },
  {
    n: 29,
    mustKill: 'self-test',
    what: 'the source derivation stops reading the tenantColumn static',
    file: F.scan,
    from: "    if (name !== 'plane' && name !== 'scope' && name !== 'tenantColumn') continue",
    to: "    if (name !== 'plane' && name !== 'scope') continue",
    why: 'rule 6a reads what this reader collects, so a reader that stops collecting the column makes both halves of that rule unreachable while every rule above it stays green',
  },
  {
    n: 30,
    mustKill: 'self-test',
    what: 'the source derivation admits platform-scoped relations',
    file: F.scan,
    from: "    else if (model.plane === 'backoffice' && model.scope === 'per-tenant') {\n      byPlane.backoffice.push(model.name)\n    }",
    to: "    else if (model.plane === 'backoffice') {\n      byPlane.backoffice.push(model.name)\n    }",
    why: "the source half of ISO-05's null mutant: the set the boot derivation is compared against must exclude a relation whose rows belong to the deployment, or the comparison reports drift that is the fixture doing its job",
  },
  {
    n: 31,
    mustKill: 'self-test',
    what: 'the source derivation admits the planted witnesses',
    file: F.scan,
    from: '    if (model.expected) continue\n    if (model.shadowed.length > 0) continue',
    to: '    if (false) continue',
    why: 'a source set carrying a model the boot derivation refuses makes the two-set comparison red on a clean tree forever, which is how a real disagreement becomes invisible',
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
  const suite = spawnSync(
    process.execPath,
    [join('scripts', 'check-model-declarations.mjs'), '--self-test'],
    { cwd: ROOT, encoding: 'utf8' }
  )
  if (suite.status !== 0) {
    return { killed: true, detail: 'check-model-declarations --self-test failed' }
  }
  const real = spawnSync(process.execPath, [join('scripts', 'check-model-declarations.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return {
    killed: real.status !== 0,
    detail: real.status !== 0 ? 'check-model-declarations went red' : 'the gate is green',
  }
}

/** The build the scan's emit rule reads, rebuilt whenever a mutant could change it. */
function rebuild() {
  spawnSync('npm', ['run', 'build', '--silent'], { cwd: PKG, encoding: 'utf8', shell: true })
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
 * campaign: an attempt to read the mutant list by importing the file started a 31-mutant run that had
 * to be killed. A flag is the honest way to ask the cheap question, and the expensive question stays
 * the default so nobody gets a dry run when they wanted a campaign.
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
console.log(`ISO-05 and ISO-09 campaign: ${selected.length} mutant(s), three oracles\n`)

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

  // ALL THREE, ALWAYS. Two controls seeing one mutant is stronger than one, and a campaign that
  // stops at the first cannot say so.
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
  rebuild()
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
  console.log(
    `  M${mutant.n}  ${verdict.padEnd(44)} ${mutant.what}${detail ? `  [${detail}]` : ''}`
  )
}

rebuild()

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
