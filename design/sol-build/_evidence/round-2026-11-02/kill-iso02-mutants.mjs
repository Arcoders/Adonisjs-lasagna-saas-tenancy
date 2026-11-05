#!/usr/bin/env node
/**
 * The mutant campaign for ISO-02 and for ISO-09's setter and brand, with THREE oracles and a verdict
 * naming which one killed each mutant.
 *
 * WHY THE ORACLE IS NAMED AND NOT JUST THE OUTCOME, which the ISO-01 campaign of 2026-11-02 is the
 * measured reason for. A campaign that reports "killed" over a run with three oracles cannot tell a
 * mutant killed by the control it is aimed at from one killed by an unrelated compile error, and the
 * second reads as success while the control stays unwitnessed. So each mutant below DECLARES which
 * oracle must kill it, and a mutant killed by a different one is reported as a FINDING rather than as
 * a kill. ISO-01's first run left three alive and all three were holes in its witnesses rather than in
 * its code; this file is written to find that class.
 *
 * EVERY MUTANT IS SHOWN TO ALL THREE ORACLES AND THE VERDICT IS OVER THE SET, which the first run of
 * this file is the reason for. It stopped at the first oracle that killed, and three mutants aimed at
 * `check-emitted-statics.mjs` were reported as mis-attributed because a SPEC saw them first: the
 * derivation spec asserts `Object.hasOwn(TenantBackofficeModel, name)` is false and that each
 * narrowed name still resolves to Lucid's own implementation, which is the dropped `declare` at
 * runtime. Two controls seeing one mutant is stronger than one, and a campaign that stops at the
 * first cannot say so. So `mustKill` is a membership test now, and the line prints every oracle that
 * fired.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol. The compile-time half of ISO-02.
 *   spec       `npm test` in packages/sol, counted off the runner's own tally rather than off the
 *              error blocks. That distinction is not cosmetic: japa's error printer crashes on this
 *              tree after four or five blocks, and counting the blocks that survive answers five over
 *              a run with seventeen failures, which is how twelve red tests survived a cadence. The
 *              runner now prints `sol test harness: N tests, P passed, F failed` from `.finally`,
 *              after the reporter, and this campaign reads that line.
 *   self-test  the gate's own planted-violation suite, for the mutants no spec and no compiler sees.
 *
 * THE BASELINE IS FIVE FAILURES AND THEY ARE DECLARED. `isolation_provider_wiring.spec.ts` carries
 * five wave-1 specs the user decided stay red; a mutant is killed by `spec` when the failure count
 * RISES above that floor, not when it is non-zero.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-02/kill-iso02-mutants.mjs [--only <n>]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

/**
 * A line break, named rather than written inline.
 *
 * Two mutants replace a two-LINE fragment, and writing the break as an escape inside a quoted string
 * in this file is how the first attempt at them produced a syntax error: the editing pass that wrote
 * them collapsed the escape into a real newline inside a single-quoted literal. A named constant
 * cannot be collapsed by anything.
 */
const NEWLINE = String.fromCharCode(10)

const F = {
  base: 'packages/sol/src/models/tenant_backoffice_model.ts',
  mixin: 'packages/sol/src/models/planes.ts',
  // MOVED OUT OF `unpublished/` ON 2026-11-05, which is a path change and not a subject change.
  // Finding 16's repair put the narrowing into `PerTenantBackofficePlane`'s declared return type, so
  // `NarrowedStatics` became reachable from a published signature of `/models` while living in a
  // directory no entry publishes, which is exactly what ABI-08 refuses. The array moved to the
  // published directory with it, because the type is derived from the array and a published type
  // naming an unpublished one is the same violation one step along. The mutants below read the same
  // twenty-two names in the same file.
  list: 'packages/sol/src/models/narrowed_statics.ts',
  body: 'packages/sol/src/models/unpublished/for_tenant.ts',
  column: 'packages/sol/src/models/tenant_column.ts',
  rowScope: 'packages/sol/src/isolation/row_scope.ts',
  guc: 'packages/sol/src/isolation/unpublished/row_scope_guc.ts',
  bound: 'packages/sol/src/isolation/unpublished/row_scope_bound.ts',
  mint: 'packages/sol/src/scope/scoped_transaction.ts',
  adapter: 'packages/sol/src/isolation/unpublished/tenant_adapter.ts',
  wiring: 'packages/sol/src/boot/isolation_wiring.ts',
  baseList: 'packages/sol/src/models/unpublished/base_models.ts',
}

/**
 * Every mutant: the file, the exact substring to replace, what to replace it with, and the ORACLE
 * that must kill it.
 *
 * A mutant whose `from` is not present is a campaign that stopped measuring the code it names, which
 * is the `no longer applicable` verdict ISO-01's campaign reported once and which this file treats as
 * a failure rather than a skip.
 */
const MUTANTS = [
  // ---- ISO-02, the narrowing and its emit twin -------------------------------------------------
  {
    n: 1,
    mustKill: 'self-test',
    what: 'the `declare` dropped from one narrowed line on the base class',
    file: F.base,
    from: '  declare static query: never',
    to: '  static query: never',
    why: 'the emit mutant ISO-02 names: tsc exits 0 with the same diagnostics and the emitted own static shadows the inherited method with undefined',
  },
  {
    n: 2,
    mustKill: 'self-test',
    what: 'the `declare` dropped from one narrowed line on the mixin form',
    file: F.mixin,
    from: '    declare static query: never',
    to: '    static query: never',
    why: 'the same mutant on the authoring form `03-abi.md` calls the default, which is the half a one-form scan would miss',
  },
  {
    n: 3,
    mustKill: 'self-test',
    what: 'a narrowed line removed from the base class while the array keeps the name',
    file: F.base,
    from: '  declare static truncate: never\n',
    to: '',
    why: "rule 3's first direction: a name in the list with no line leaves the static callable on that form",
  },
  {
    n: 4,
    mustKill: 'self-test',
    what: 'a name removed from the array while both forms keep their lines',
    file: F.list,
    from: "  'truncate',\n",
    to: '',
    why: "rule 3's other direction: a line with no name means the list and the lines disagree, and the list is what the scan reads",
  },
  {
    n: 5,
    mustKill: 'spec',
    what: 'a narrowed name that reaches a row dropped from the array AND from both forms',
    file: F.list,
    from: "  'createQuietly',\n",
    to: '',
    extra: [
      { file: F.base, from: '  declare static createQuietly: never\n', to: '' },
      { file: F.mixin, from: '    declare static createQuietly: never\n', to: '' },
    ],
    why: 'the derivation spec is what closes the list: a static of Lucid that reaches a row and is in none of the three classifications is a red spec naming it. This is one of the four that spec found on its first run',
  },
  {
    n: 6,
    mustKill: 'tsc',
    what: 'the narrowing of `query` removed from the array and from BOTH forms',
    file: F.list,
    from: "  'query',\n",
    to: '',
    extra: [
      { file: F.base, from: '  declare static query: never\n', to: '' },
      { file: F.mixin, from: '    declare static query: never\n', to: '' },
    ],
    why: "the compile-failure half of ISO-02, and the first version of this mutant did not measure it: it called the static through a CAST, which the narrowing cannot refuse and nothing in this design claims it can, so it was alive for the honest reason that it was not a mutant of this control. This one removes the narrowing consistently, so rule 3 of the scan is satisfied and the only thing left to notice is that `unscopedQuery`'s `@ts-expect-error` in `for_tenant_types.spec.ts` has become unused. A directive that stops being needed is the compiler saying the unscoped call now compiles, which is the claim under test",
  },

  // ---- ISO-02, the entry -----------------------------------------------------------------------
  {
    n: 7,
    mustKill: 'spec',
    what: 'the tenant filter removed from the builder',
    file: F.body,
    from: '  const builder = lucid.query({ client: bound.transaction }).where(column, scope.tenantId)',
    to: '  const builder = lucid.query({ client: bound.transaction })',
    why: 'the whole shared relation handed to one tenant, which is the defect ISO-02 exists for and the cheapest mutant to write',
  },
  {
    n: 8,
    mustKill: 'spec',
    what: "the tenant column hard-coded to 'tenant_id' instead of read from the model",
    file: F.body,
    from: '  const column = tenantColumnOf(lucid)',
    to: "  const column = 'tenant_id'",
    why: 'the shape ISO-01 is named after, one declaration over: a default that is right for most models and silently wrong for the one that renamed its column. A fixture declaring another column is what makes this killable at all',
  },
  {
    n: 9,
    mustKill: 'spec',
    what: 'the bound-against-scope tenant compare removed',
    file: F.body,
    from: '  if (bound.tenantId !== scope.tenantId) {',
    to: '  if (false) {',
    why: 'the one refusal no type can reach: two individually unforgeable brands naming two tenants',
  },
  {
    n: 10,
    mustKill: 'spec',
    what: 'the client replaced by the default routing, so the query leaves the bound transaction',
    file: F.body,
    from: '  const builder = lucid.query({ client: bound.transaction }).where(column, scope.tenantId)',
    to: '  const builder = lucid.query().where(column, scope.tenantId)',
    why: 'the setting is transaction-local, so a builder on any other client is one the policy answers with zero rows. The brand would say the precondition held and the query would not be where it held',
  },
  {
    n: 11,
    mustKill: 'spec',
    what: 'tenantColumnOf answers a default instead of refusing',
    file: F.column,
    from: '  if (typeof read === \'string\' && read.length > 0) return read',
    to: "  if (typeof read === 'string' && read.length > 0) return read\n  if (read === undefined) return 'tenant_id'",
    why: "the `declared ?? 'tenant'` of the old core, re-applied to the column. A model whose declaration is shadowed would get a filter built from a guess",
  },
  {
    n: 12,
    mustKill: 'spec',
    what: 'the primary-key lookups removed from the returned builder',
    file: F.body,
    from: '  return withPrimaryKeyLookups(builder, lucid)',
    to: '  return builder as never',
    why: "ISO-02's statement names `forTenant(scope).find(id)` and Lucid's builder has no `find`, which this change measured. Removing the pair makes the invariant's own example unreachable",
  },

  // ---- ISO-09, the setter and the brand ---------------------------------------------------------
  {
    n: 13,
    mustKill: 'spec',
    what: 'the setter replaced by a no-op',
    file: F.rowScope,
    // RE-POINTED 2026-11-03. The call moved to the record's own setter when ISO-05 and ISO-09's
    // `PLANE_ROW_SCOPE` landed in `4523f21`, and this target kept naming the direct
    // `setRowScopeGuc` call for three commits. Nothing in the guard register runs these campaigns
    // and this campaign had no `--dry-run` either, so it was the one of the seven where even the
    // cheap check was impossible: the break was invisible from both sides.
    from: "    await PLANE_ROW_SCOPE.backoffice.set(trx, scope.tenantId, guc)",
    to: "    await Promise.resolve()",
    why: "ISO-09's own Mutant field: the compiler stays green, the brand is minted, and the policy reads an unset setting. This is the mutant the spec exists for",
  },
  {
    n: 14,
    mustKill: 'spec',
    what: 'the brand minted BEFORE the setting is set',
    file: F.rowScope,
    // RE-POINTED 2026-11-03. The call moved to the record's own setter when ISO-05 and ISO-09's
    // `PLANE_ROW_SCOPE` landed in `4523f21`, and this target kept naming the direct
    // `setRowScopeGuc` call for three commits. Nothing in the guard register runs these campaigns
    // and this campaign had no `--dry-run` either, so it was the one of the seven where even the
    // cheap check was impossible: the break was invisible from both sides.
    from: "    await PLANE_ROW_SCOPE.backoffice.set(trx, scope.tenantId, guc)\n    return fn(mintRowScopeBound('backoffice', scope.tenantId, trx))",
    to: "    const bound = mintRowScopeBound('backoffice', scope.tenantId, trx)\n    const result = fn(bound)\n    await PLANE_ROW_SCOPE.backoffice.set(trx, scope.tenantId, guc)\n    return result",
    why: 'a brand that says the precondition holds before it does, which the engine answers with zero rows rather than an error',
  },
  {
    n: 15,
    mustKill: 'spec',
    what: "the tenant plane's setting name used for the shared plane",
    file: F.rowScope,
    from: '  const guc = options.gucName ?? DEFAULT_BACKOFFICE_RLS_GUC',
    to: '  const guc = options.gucName ?? DEFAULT_RLS_GUC',
    extra: [
      {
        file: F.rowScope,
        from: "import { DEFAULT_BACKOFFICE_RLS_GUC } from './rls.js'",
        to: "import { DEFAULT_BACKOFFICE_RLS_GUC, DEFAULT_RLS_GUC } from './rls.js'",
      },
    ],
    why: 'one name arming both policies, which is the conflation the record exists to prevent and which returns zero rows on whichever plane did not get its own',
  },
  {
    n: 16,
    mustKill: 'spec',
    what: 'is_local turned off, making the setting session-level',
    file: F.guc,
    // RE-POINTED 2026-11-03, when ISO-13's scan landed. The flag used to be the third BINDING and
    // this mutant flipped it there; `check-rls-scope-choke.mjs`'s rule 3 reported that spelling as
    // the frozen tree's own, so the setter now writes the literal into the SQL and the two bindings
    // are the name and the tenant id. The mutant is the same act against the new spelling, and it is
    // worth noting that it is now caught twice over: the spec still asserts the statement, and rule 3
    // refuses a third argument that is not the literal `true`, which this campaign's oracles do not
    // include and which is therefore a strengthening this line does not measure.
    from: "  await runner.rawQuery('select set_config(?, ?, true)', [guc, tenantId])",
    to: "  await runner.rawQuery('select set_config(?, ?, false)', [guc, tenantId])",
    why: 'a session GUC on a pooled connection outlives the request and is read by whichever tenant reuses the connection next, which is a cross-tenant read with no code change anywhere else',
  },
  {
    n: 17,
    mustKill: 'spec',
    what: 'the setting-name shape check removed',
    file: F.guc,
    from: '  if (!GUC_NAME.test(guc)) {',
    to: '  if (false) {',
    why: "`guard.rls_guc_name`'s whole subject: a malformed name makes the policy read an unset setting and return zero rows with no error",
  },
  {
    n: 18,
    mustKill: 'spec',
    what: 'a second mint site for the brand',
    file: F.column,
    from: 'export function tenantColumnOf(modelConstructor: LucidModel): string {',
    to: 'export function secondMintSite(): unknown {\n  return mintRowScopeBound(\'backoffice\', \'x\', undefined as never)\n}\n\nexport function tenantColumnOf(modelConstructor: LucidModel): string {',
    extra: [
      {
        file: F.column,
        from: "import { declaredTenantColumn } from './unpublished/isolation_kind.js'",
        to: "import { declaredTenantColumn } from './unpublished/isolation_kind.js'\nimport { mintRowScopeBound } from '../isolation/unpublished/row_scope_bound.js'",
      },
    ],
    why: "ISO-09's sixth construct, the setter as the single choke. A second mint is a value that says a precondition holds with nothing having established it",
  },
  {
    n: 19,
    mustKill: 'spec',
    what: 'the frozen brand made mutable',
    file: F.bound,
    from: '    Object.freeze(this)',
    to: '    void 0',
    why: 'the bound outlives the statement that built it, so a mutable tenantId on a value forTenant builds a predicate from is a filter its holder can rewrite',
  },

  // ---- SCP-04's compare, which ISO-02 corrected --------------------------------------------------
  {
    n: 20,
    mustKill: 'spec',
    what: "the mint's backoffice branch returning the tenant's connection",
    file: F.mint,
    from: "  if (scope.plane === 'backoffice') return getConfig().backofficeConnectionName",
    to: "  if (false) return getConfig().backofficeConnectionName",
    why: 'the defect this change found, restored: a shared-plane transaction opened on the tenant connection, where the relation is not',
  },
  {
    n: 21,
    mustKill: 'spec',
    what: "the compare's expected connection back to the driver's for both planes",
    file: F.adapter,
    from: "  if (plane === 'backoffice') return getConfig().backofficeConnectionName",
    to: "  if (false) return getConfig().backofficeConnectionName",
    why: 'the other half of the same defect: a correctly minted backoffice client refused, and the only client that could pass being one on the wrong connection',
  },
  {
    n: 22,
    mustKill: 'spec',
    what: 'the plane compare removed from the adapter',
    file: F.adapter,
    from: `  if (carried.plane !== plane) {`,
    to: '  if (carried.plane !== plane && Date.now() < 0) {',
    why: "ISO-02's refusal, which no other compare sees: both of a tenant's planes carry the same tenant and the same horizon",
  },
  {
    n: 23,
    mustKill: 'spec',
    what: 'scopeOfClient defaulting the plane instead of reading it',
    file: F.mint,
    from: "  if (plane !== 'tenant' && plane !== 'backoffice') return undefined",
    to: '  void plane',
    why: 'the R6 shape at the brand reader: a client whose brand carries no plane would be answered for, and the answer decides which connection the adapter expects',
  },

  // ---- the boot assignment the lost class exposed -------------------------------------------------
  {
    n: 24,
    mustKill: 'spec',
    what: 'a base class dropped from the list boot iterates',
    file: F.baseList,
    from: '  TenantBackofficeModel,\n',
    to: '',
    why: 'the defect verbatim: the class ISO-01 added and boot did not reach, which left its models with the wrong connection and with Lucid default adapter',
  },
  {
    n: 25,
    mustKill: 'spec',
    what: 'the adapter assignment loop reduced to one class',
    file: F.wiring,
    from: '      ;(model as unknown as { $adapter?: unknown }).$adapter = unifiedAdapter',
    to: '      void model',
    why: "a hand-written assignment again, in the shape the repaired one replaced. RE-POINTED 2026-11-05 for finding 15: the loop's subject widened from SOL_BASE_MODELS to every registered model, because a model composed the documented way extends no sol base class and so got neither this adapter nor its plane's connection. The mutant now removes the assignment from inside the loop rather than collapsing the loop, which is the same property on a subject one class wider",
  },
  {
    n: 26,
    mustKill: 'spec',
    what: 'the connection assignment deriving the wrong plane',
    file: F.wiring,
    from: [
      "      if (plane === 'backoffice') target.connection = config.backofficeConnectionName",
      "      else if (plane === 'central') target.connection = config.centralConnectionName",
    ].join(NEWLINE),
    to: [
      "      if (plane === 'backoffice') target.connection = config.centralConnectionName",
      "      else if (plane === 'central') target.connection = config.backofficeConnectionName",
    ].join(NEWLINE),
    why: 'the derivation being wrong rather than absent, which a loop makes possible and which only a per-plane assertion sees',
  },
]

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8')
}
function write(rel, text) {
  writeFileSync(join(ROOT, rel), text, 'utf8')
}

function runTsc() {
  const out = spawnSync('npm', ['run', 'typecheck', '--silent'], {
    cwd: PKG,
    encoding: 'utf8',
    shell: true,
  })
  return out.status !== 0
}

/**
 * Whether the suite's failure count rose above the declared floor, read off the runner's own tally.
 *
 * It parses `sol test harness: N tests, P passed, F failed`, which `runner_entries.ts` prints from
 * `.finally`, after the reporter and therefore after the printer crash. Reading the error blocks
 * instead is what answered five over a run with seventeen failures.
 */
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
  for (const gate of ['check-emitted-statics', 'check-model-declarations']) {
    const out = spawnSync(process.execPath, [join('scripts', `${gate}.mjs`), '--self-test'], {
      cwd: ROOT,
      encoding: 'utf8',
    })
    if (out.status !== 0) return { killed: true, detail: `${gate} --self-test failed` }
  }
  const run = spawnSync(process.execPath, [join('scripts', 'check-emitted-statics.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  if (run.status !== 0) return { killed: true, detail: 'check-emitted-statics went red' }
  const models = spawnSync(process.execPath, [join('scripts', 'check-model-declarations.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return {
    killed: models.status !== 0,
    detail: models.status !== 0 ? 'check-model-declarations went red' : 'both gates green',
  }
}

/** The build the emit rules read, rebuilt whenever a mutant could change it. */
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
 * `--dry-run` checks only that every mutation target is still present, and runs no oracle.
 *
 * ADDED 2026-11-03, AND THIS CAMPAIGN WAS THE ONE THAT DID NOT HAVE IT. The flag was invented for the
 * siblings written after this file, and `kill-iso05-mutants.mjs` records why: importing that module to
 * read its mutant list "started a 31-mutant run that had to be killed". The same reasoning applies
 * here and the flag was simply never backported, so `--dry-run` on this campaign was an argument
 * nothing read. What that cost was measured the hard way, by a run of
 * `timeout 240 node kill-iso02-mutants.mjs --dry-run` during ISO-13's commit: the flag was ignored,
 * the real campaign started, the timeout killed it mid-plant, and five mutants were left in the
 * working tree across four files. Every gate stayed green over them, because the files were not in
 * any gate's subject for the properties the mutants changed, and the suite's own count moved from five
 * failures to ten, which reads like the commit's own work on a tree that already has a declared floor.
 *
 * The expensive question stays the default, so nobody gets a dry run when they wanted a campaign.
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

/**
 * Restore on every signal a run of this file actually receives, and not on `SIGINT` alone.
 *
 * `SIGINT` is what a person typing ctrl-c sends. What killed the run of 2026-11-03 was a `timeout`,
 * which sends `SIGTERM`, and nothing here was listening: the handler that exists to keep the tree
 * clean was the one signal short of the signal that arrived. `SIGHUP` joins them because a run started
 * from a shell that goes away gets that one, and `uncaughtException` because an oracle that throws
 * mid-campaign leaves the same mess as a kill.
 *
 * It cannot cover `SIGKILL`, which no process can, and that is the honest residual: a campaign killed
 * with `-9` leaves the tree mutated and the only repair is `git diff`. So the rule a reader should
 * take from this block is the one the tree cannot enforce: never put a campaign behind a timeout, and
 * if one is interrupted, read the diff before trusting any gate.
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

const results = []
console.log(`ISO-02 and ISO-09 campaign: ${selected.length} mutant(s), three oracles\n`)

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

  // ALL THREE, ALWAYS. A campaign that stops at the first oracle to fire cannot tell one control
  // from two, and three of this file's own mutants were reported as mis-attributed on its first run
  // for exactly that reason: a spec saw the emit mutant before the gate was asked.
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

console.log(`\n${results.length} mutant(s): ${results.filter((r) => r.verdict === 'killed').length} killed by the named oracle, ${alive.length} alive, ${wrong.length} mis-attributed, ${stale.length} no longer applicable`)
for (const r of [...alive, ...wrong, ...stale]) {
  console.log(`\nFINDING  M${r.n}  ${r.verdict}\n  ${r.what}\n  why it matters: ${r.why}`)
}
process.exit(alive.length + wrong.length + stale.length === 0 ? 0 : 1)
