#!/usr/bin/env node
/**
 * The mutant campaign for `scripts/check-satellite-carried-diff.mjs`, wave 10's instrument.
 *
 * ## WHY THIS CAMPAIGN IS THE WHOLE EVIDENCE FOR THAT GATE, AND NOT A SUPPLEMENT TO IT
 *
 * The gate landed green on its first real run, which is the state this repository distrusts most.
 * Its 75 self-test cases prove its PREDICATE against planted fixtures, and wave 9 measured in
 * `check-tick-fanout-derived.mjs` what that is worth on its own: rule 3 of that gate was INERT
 * because its real corpus was a list of seven files it never opened, while the self-test case for
 * that exact violation passed throughout. A self-test hands `validate` whatever corpus it likes. So
 * the only thing that can show this gate's rules are REACHABLE is an edit to the real tree.
 *
 * ## MUTANT 3 IS THE ONE THAT MATTERS, AND IT IS HERE BECAUSE OF THAT FINDING
 *
 * Rule 5 is the gate's one expensive rule today, and it asks whether the destination package
 * declares a name. The cheap way to write it is to read the files the ledger names. Mutant 3 adds a
 * dropped name back in a FILE THE LEDGER HAS NEVER HEARD OF, `packages/quotas/src/legacy_keys.ts`,
 * which is exactly how a name comes back in practice: somebody needs `tenantKeyPattern`, does not
 * find it, and writes it somewhere new. If rule 5's corpus were a list, this mutant would live and
 * the gate would keep printing that seven censuses were held. It is the sibling of mutant 2, which
 * makes the same edit inside a file the ledger does name, and the pair is what distinguishes a
 * corpus that walks the tree from one that reads a list.
 *
 * ## WHY THE ORACLE IS ASSERTED BY ITS VIOLATION TEXT AND NOT BY REDNESS
 *
 * Every mutant here reddens the same single gate, so `status !== 0` would say nothing about WHICH
 * rule killed it. Wave 8's finding was that three mutants died by `tsc` or by a spec reading
 * imports while the mutant changed a call, and one was reported alive because the test its label
 * named had been renamed: read the label before the oracle. So each mutant declares the substring
 * its own rule prints, the run asserts that substring, and the other rules that fired are REPORTED
 * beside it. A mutant that reddens four rules is not a cleaner kill than one that reddens its own;
 * it is a kill whose cause has to be read.
 *
 * ## MUTANTS 9 TO 11 ARRIVED WITH THE LAYOUT, AND MUTANT 9 IS WHAT RULE 3 WAS WORTH ALONE
 *
 * `DECISION-2026-12-06-satellite-layout.md` decides where each of the 62 rows lands INSIDE its
 * package, and rule 9 derives that destination instead of reading it off the row. Mutant 9 is the
 * measurement of the hole it closes: it moves a landed row to another path that EXISTS inside the
 * same package, so rule 3's two questions, presence and package, are both satisfied, and rule 5
 * reads the package's whole tree rather than that file, so it is green too. Before rule 9 the layout
 * could have been contradicted by any row with no red run anywhere, which is prose standing in for a
 * control. Mutants 10 and 11 hold the declared divergence from both sides, deleted on the one row
 * entitled to it and invented on a row that is not.
 *
 * ## MUTANTS 14 TO 16 ARRIVED WITH THE CENSUS'S BLIND SPOT, WHICH WAS A SHIPPED DEFECT
 *
 * Rule 7 used to filter the name `default` out of the frozen declarations before holding a census
 * complete against them. One clause, and the cost was measured on 2026-12-06: FOUR censuses in this
 * tree read `dropped: []` while three of their modules had dropped the default binding, which is the
 * one name every frozen consumer of those services imports. The ledger said nothing had been lost
 * about the only loss that stopped a row from carrying, and the four pending rows that import those
 * services by default could not have been carried at all.
 *
 * Mutant 14 is the one to read, because it is the LOCATOR mutant. Rule 5 judges the default binding
 * against the row's own landed module and never against the package, and the two readings are
 * indistinguishable until this edit: `packages/compliance` declares a `default` in
 * `src/events/tenant_anonymized.ts`, so a package-wide answer stays yes for every module in the
 * package once any one of them carries one. That is wave 9's "a counter is not a locator" arriving
 * here. Mutant 15 is rule 7's half, the census losing the name again, and it needs the corpus.
 * Mutant 16 is the null arm that keeps the rule about the FROZEN declaration rather than about any
 * default anywhere, which a cruder version would have been.
 *
 * ## MUTANTS 22 TO 25 BELONG TO TWO OTHER GATES, AND THAT IS THE USER'S STANDING INSTRUCTION
 *
 * Wave 10's four backoffice models widened the SUBJECT of ISO-01's scan and of ISO-02's emit rules
 * rather than giving either a new predicate, which is the kind of change a self-test cannot speak
 * to at all: `check-tick-fanout-derived.mjs` passed every case for the violation its real corpus
 * could not reach. Mutant 23 is the one that would have lived the day before: rule 3 is the oldest
 * rule in that scan, the control for "the model nobody registered", and it judged `packages/sol`
 * alone while no register row passes an argument to any guard, so a satellite model with no
 * registration was unjudged by the only thing that looks for one. Mutant 22 is rule 5, which had
 * never run anywhere, because the predicate was written years before any package could be its
 * subject. Mutants 24 and 25 are one defect read from both sides of the partition between the two
 * gates, the shadow spelling of `tenantColumn` in a satellite's source and in the artefact a host
 * installs, and 25 exists because that artefact was outside the emit root until the same commit.
 *
 * ## WHAT HAS NO MUTANT HERE, NAMED RATHER THAN LEFT OUT
 *
 * Nothing, as of 2026-12-07, and this paragraph used to say rules 1 and 6 had no subject at all.
 * The first applied row closed rule 1's half with mutant 12, and mutant 13 proves rule 6's predicate
 * on the one carried row that exists.
 *
 * What is WEAKER than the rest is mutant 25, and the weakness is stated rather than hidden: its
 * oracle reads a build artefact, so a tree that has not been built reports it SKIPPED. That is the
 * same posture as mutants 4 and 15 without a corpus and rests on the same sentence, that an oracle
 * which was not consulted is not an oracle that passed. Run the campaign after `build:all` and all
 * 25 are live.
 *
 * ## AND THE PARAGRAPH THAT STOOD HERE WAS OUTLIVED BY THE SAME DAY, WHICH IS WHY MUTANT 17 EXISTS
 *
 * It said no row in this tree had a pair whose specifier actually moved, so rule 6 reached an
 * invented pair and never a real one. `src/commands/tenant_compliance_report.ts` landed hours later
 * with two moving specifiers and a house-voice repair inside a string literal, and writing the
 * mutant for it found that rule 6 was missing a form: a pair whose replacement is NOWHERE in the
 * landed body passed every rule, because reversing an absent replacement is a no-op and leaves the
 * body closer to frozen. That is mutant 17, the clause landed with it, and the lesson is the one
 * this campaign was built on from the other side: the self-test proves the predicate, and only an
 * edit to the real tree finds the form nobody wrote a predicate for.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-06/kill-satellite-carry-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-06/kill-satellite-carry-mutants.mjs --dry-run
 * One:      ... --only 3
 * Rule 7:   ... --corpus 'C:\multitenancy-package'
 */
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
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
const GATE = 'check-satellite-carried-diff.mjs'
const OTHER = 'check-satellite-contract-debt.mjs'

/**
 * The oracle for the manifest mutants, and the reason a mutant may name its own.
 *
 * Wave 10's four stub rows gave `scripts/check-satellite-migrations.mjs` a second subject on
 * 2026-12-06, the two `lasagnaSatellite` keys a host reaches a satellite's artefacts through, and
 * the rules behind them were watched failing by a plant run from a scratchpad. A plant watched once
 * is a plant nobody will run again, which is what a campaign is for, and the user's standing
 * instruction for this wave sends every new rule's mutant HERE rather than to a campaign of its
 * own. So a mutant carries an `oracle` when the rule it falsifies is not the carry gate's, and the
 * reports name the oracle that judged rather than assuming one.
 */
const MIGRATIONS = 'check-satellite-migrations.mjs'

/**
 * The two oracles wave 10's four model rows brought in, on 2026-12-07.
 *
 * ISO-01's scan judged `packages/sol` alone until that day, because no other package declared a
 * model, and ISO-02's emit rules read `build/src/models` of that one package. Both were widened by
 * the commit that landed `metrics`'s three backoffice models and `quotas`'s one, and both widenings
 * are SUBJECT changes rather than new predicates, which is exactly the kind a self-test cannot
 * prove: `check-tick-fanout-derived.mjs` passed every case for the violation its real corpus could
 * not reach. So mutants 22 to 25 edit the landed models and the artefact they compile to.
 */
const MODELS = 'check-model-declarations.mjs'
const EMITTED = 'check-emitted-statics.mjs'

/**
 * AND `rules none` IS CORRECT FOR THAT ORACLE RATHER THAN A MISSING READING. `rulesFired` reads
 * `rule N:` out of the oracle's own output, which is how the carry gate reports, and
 * `check-satellite-migrations.mjs` numbers nothing: it prints one sentence per problem, keyed by the
 * package. So for mutants 18 to 21 the line says `rules none` and the death is proved by the
 * `expect` string being present in that output, which is the stronger half of the test in every
 * case and the only half here.
 */

const F = {
  ledger: 'design/sol-build/satellite-carry-ledger.json',
  // The three manifests, which mutants 18 to 21 edit. They are in this map and not beside it so
  // `restoreAll` covers them: a campaign that mutates a package.json and dies without restoring it
  // leaves a published package pointing at the wrong artefacts, which is worse than any mutant.
  metricsPkg: 'packages/metrics/package.json',
  quotasPkg: 'packages/quotas/package.json',
  compliancePkg: 'packages/compliance/package.json',
  metrics: 'packages/metrics/src/metrics_service.ts',
  keys: 'packages/quotas/src/keys.ts',
  rollup: 'packages/metrics/src/rollup.ts',
  compliance: 'packages/compliance/src/compliance_report_service.ts',
  command: 'packages/compliance/src/commands/tenant_compliance_report.ts',
  metricsModel: 'packages/metrics/src/models/tenant_metric.ts',
  plansModel: 'packages/quotas/src/models/tenant_plan.ts',
}

/**
 * Mutant 25's target, which is a BUILD ARTEFACT and therefore not in {@link F}.
 *
 * It is kept out of that map on purpose. `F`'s entries are read once at startup so `restoreAll`
 * can put every one of them back, and `build/` is generated: on a tree that has not been built the
 * read would throw and the whole campaign would refuse over a file no mutant needs. So this one
 * carries `needsBuild` and is skipped when the artefact is absent, in the same posture as the two
 * mutants that need the frozen corpus, and for the same reason: an oracle that was not consulted is
 * not an oracle that passed.
 */
const BUILT_MODEL = 'packages/metrics/build/src/models/tenant_metric.js'

/** The mutant that ADDS a file, so it is removed rather than restored. */
const NEW_FILE = 'packages/quotas/src/legacy_keys.ts'

const MUTANTS = [
  {
    n: 22,
    what: "a satellite model declaring the central plane, which is ISO-01's rule 5",
    file: F.metricsModel,
    oracle: MODELS,
    from: 'export default class TenantMetric extends TenantBackofficeModel {',
    to: "export default class TenantMetric extends TenantBackofficeModel {\n  static plane = 'central' as const // plant mutant 22",
    expect: "declares `plane = 'central'`",
    why: "RULE 5 HAD NEVER RUN ANYWHERE, which is the reason this mutant is first of the four. `06-isolation.md`'s ISO-01 states it and the scan printed NOT RUN with a wave number beside it for as long as sol was the only package with a model, so the predicate was written and the subject did not exist. The edit is a plausible one rather than a contrived one: a satellite author who wants a fleet-wide table reaches for the plane whose name says deployment, and what it buys is a relation in the schema and on the connection sol's own session ledger owns, where no satellite migration runs and no policy of this bundle reaches it. Nothing else in the tree notices: the class still compiles, `registerModel` accepts `{ plane: 'central' }` as one of the three arms of `PlaneDeclaredModel`, and the suite is green",
  },
  {
    n: 23,
    what: "a landed satellite model with its `registerModel` statement removed",
    file: F.plansModel,
    oracle: MODELS,
    from: 'registerModel(TenantPlan)\n',
    to: '',
    expect: 'never reaches `registerModel`',
    why: "THE REACHABILITY TEST FOR THE WIDENED SUBJECT, and it is the mutant that would have lived on 2026-12-06. Rule 3 is the oldest rule in that scan and the one `06-isolation.md` calls the control for \"the model nobody registered\", and until this commit it judged `packages/sol` alone while no row in `scripts/guards.register.mjs` passes an argument to any guard: so a satellite model with no registration was unjudged by the only thing that looks. Removing the statement is also the exact state the four frozen bodies arrived in, since none of them reached the choke in the old core either. The compiler says nothing, because the constraint is checked AT that call and there is no call",
  },
  {
    n: 24,
    what: "the shadow spelling of `tenantColumn` in a satellite model's source",
    file: F.metricsModel,
    oracle: MODELS,
    from: "  static tenantColumn = 'tenant_id'",
    to: '  static tenantColumn: string // plant mutant 24',
    expect: 'and no `tenantColumn`',
    why: "the mutant ISO-01 and ISO-02 PARTITION, taken from ISO-01's side. `tsc` exits 0 on this with the same diagnostics at the same places, which the step 0c probe of 2026-09-15 observed, and the class emits `static tenantColumn;`, so the value is `undefined` while the type still says `string` and ISO-05 derives a filter with no column, which is the whole shared relation handed to one tenant. In SOURCE it is rule 6a that sees it, because a valueless static is no literal and the axis then has no column beside it; in the ARTEFACT it is mutant 25 and the other gate. The model spec reads the value too and goes red on its own assertion, which is a third layer and not this oracle's",
  },
  {
    n: 25,
    what: "the same shadow in the artefact a host installs, outside the old emit root",
    file: BUILT_MODEL,
    oracle: EMITTED,
    needsBuild: true,
    from: "static tenantColumn = 'tenant_id';",
    to: 'static tenantColumn;',
    expect: '`static tenantColumn;` is emitted',
    why: "ISO-02's half of the partition, and the measurement behind a repair in the same commit. That gate's emit root was `build/src/models` and the one model in this repository that declares this static compiles to `build/src/audit/`, so the shadow was planted into the compiled audit model and BOTH gates exited 0: rule 4's whole subject was unreachable on the only model that had it. The root is `build/src` now and the emit half reads every workspace package, which is what makes a satellite's artefact judged at all. It needs a build for the reason the corpus mutants need a corpus, and is reported SKIPPED rather than alive without one",
  },
  {
    n: 18,
    what: 'the stubs directory a manifest points at, dropped from the published files array',
    file: F.metricsPkg,
    oracle: MIGRATIONS,
    from: `    "stubs",
    "!build/**/*.map",`,
    to: `    "!build/**/*.map",`,
    expect: 'does not ship "stubs"',
    why: "THE ONE A REPOSITORY CANNOT FEEL, which is why it is first of the four. Every path stays exactly where it is in the worktree, every other gate is green, the stubs still render and still compile, and the package a host installs has no stubs/ in it at all, so publishSatellite finds an empty directory and the configure run reports success. The edit is also the likeliest of the four in practice: a files array is edited when somebody adds an entry point, not when somebody adds a stub. AND ITS ANCHOR MOVED TWICE ON 2026-12-10, WHICH IS WHY THE ANCHOR IS NARROW NOW RATHER THAN RE-PINNED. The prediction in that last sentence arrived the same day it was written: the publish-readiness pass added `!build/**/*.map` to this array to keep the sourcemaps out of the tarball, the anchored text stopped existing, and the campaign reported this mutant MISSING rather than alive. It was re-pinned to the whole array, and then the SAME pass added `CHANGELOG.md` to the same array a few commits later and broke it again. A whole-array anchor breaks on every edit to the array, and this target is JSON, so the rule about putting the mutant's number in a comment cannot be followed here at all. So the anchor is now the two lines that have to change and nothing else, `\"stubs\",` plus the line below it, which is unique in both directions and survives any entry added elsewhere in the array. Both times it was the full cadence after the last edit that caught it and no narrow gate",
  },
  {
    n: 19,
    what: 'the migrations key removed while the stubs stay in the package',
    file: F.quotasPkg,
    oracle: MIGRATIONS,
    from: `    "migrations": "stubs/migrations",
`,
    to: '',
    expect: 'declares no migrations key',
    why: "the silent direction, and the only one of the four that no rule ABOUT a declared key could reach: with the key gone there is nothing to judge, so the artefact is in the package and the manifest says nothing about it. That is the state the compliance satellite's ./commands entry was in from 65f7d94 until 2026-12-06. The rule therefore reads the DISK for the conventional directory rather than the manifest, which is the only way the absence is visible at all",
  },
  {
    n: 20,
    what: 'the commands key removed from a package that publishes a ./commands entry',
    file: F.compliancePkg,
    oracle: MIGRATIONS,
    from: `    "provider": "@adonisjs-lasagna/compliance/provider",
    "commands": "@adonisjs-lasagna/compliance/commands"`,
    to: '    "provider": "@adonisjs-lasagna/compliance/provider"',
    expect: 'declares no commands subpath',
    why: "the defect this rule was written from, reproduced exactly. The entry, its api-extractor config, its golden, its loader and its commands.json all stay: what goes is the one line that tells sol's configure to write the loader into a host's adonisrc.ts, so every gate about the ENTRY is green and no command a host can run reaches the package. It sat in the tree for six commits",
  },
  {
    n: 21,
    what: 'the commands key pointed at a subpath the package does not publish',
    file: F.compliancePkg,
    oracle: MIGRATIONS,
    from: '    "commands": "@adonisjs-lasagna/compliance/commands"',
    to: '    "commands": "@adonisjs-lasagna/compliance/ace"',
    expect: 'publishes no "./ace" entry',
    why: "the other direction of the same rule, and it is not symmetry for its own sake: a key naming a subpath the exports map does not carry writes a specifier into the host's adonisrc.ts that fails to resolve at its first ace run, which is a boot failure in the host rather than a missing feature. A rule that only asked whether the key EXISTS would read this as wired",
  },
  {
    n: 1,
    what: 'a name the census KEEPS, renamed in the satellite',
    file: F.metrics,
    from: 'export function assertMetricName(name: string): void {',
    to: 'export function assertMetricNameChecked(name: string): void { // plant mutant 1',
    expect: 'keeps assertMetricName and the metrics package declares no such name',
    why: "the edit that makes a census stale in the direction nobody watches. `src/services/metrics_validation.ts` is a reimplemented row whose census says both assertions landed, and a rename here is an ordinary refactor: the two call sites move with it, the package compiles, every spec passes, and the row now claims a name the package does not have. Before this gate nothing read the claim at all, so the row would have gone on saying the frozen module's subject was answered by a name that no longer existed",
  },
  {
    n: 2,
    what: 'a name the census DROPS, written back into a file the ledger names',
    file: F.keys,
    from: 'export const ROLLING_TTL_SECONDS = 60 * 60 * 48',
    to:
      '/** plant mutant 2 */\nexport function tenantKeyPattern(tenantId: string): string {\n' +
      '  return `quota:${tenantId}:*`\n}\n\n' +
      'export const ROLLING_TTL_SECONDS = 60 * 60 * 48',
    expect: 'drops tenantKeyPattern and the quotas package declares it, so the census is stale',
    why: "the other direction, and the row this one falsifies argues itself: `tenantKeyPattern` is dropped BECAUSE its only caller is the frozen `reset()` at `src/services/quota_service.ts:732`, which did not land. Writing the glob back without the sweep is how a scan over a tenant's keyspace arrives with nobody having read the isolation rules, and the ledger row is the only place that argument is written down. The gate is what makes the argument load-bearing instead of prose",
  },
  {
    n: 3,
    what: 'the same dropped name, written back in a file the ledger has NEVER heard of',
    file: NEW_FILE,
    create:
      '/**\n * plant mutant 3: a module the ledger does not name, declaring a name a census dropped.\n */\n' +
      'export function tenantKeyPattern(tenantId: string): string {\n' +
      '  return `quota:${tenantId}:*`\n}\n',
    expect: 'drops tenantKeyPattern and the quotas package declares it, so the census is stale',
    why: "THE MUTANT THIS CAMPAIGN EXISTS FOR. Rule 5's corpus has to be the package's whole tree and not the files the ledger names, and the two readings are indistinguishable until this edit. It is also the realistic one: a name comes back in a NEW module far more often than in the one it left, because whoever needs it did not find it and wrote it where they were working. Wave 9's `check-tick-fanout-derived.mjs` had precisely this hole, its self-test green over it, and the mutant that found it is the one that added a consumer in a new module",
  },
  {
    n: 4,
    what: 'a ledger key renamed off the departs set',
    file: F.ledger,
    from: '  "src/rollup.ts": {',
    to: '  "src/rollup_moved.ts": {',
    expect: 'src/rollup.ts departs and no ledger row names it',
    why: 'rule 2 in both directions from one edit, which is why this is the shape to plant: the row stops covering the departs row it was written for AND starts naming a file the manifest does not send away. A gate holding only the first direction would pass a ledger that had quietly grown rows for files nobody decided about, which is how the kernel carry census came to be wrong about thirteen files',
  },
  {
    n: 5,
    what: 'a landed row put back to pending',
    file: F.ledger,
    from: '    "frozenBlob": "20d7dad8f985b368e005be34f34dca0e761e378f",\n    "verdict": "reimplemented",',
    to: '    "verdict": "pending",',
    expect: 'rule 8',
    why: "the ratchet. A row that has landed cannot go back, because `pending` is the one verdict that claims nothing and is therefore the one a tired hand reaches for when a row stops being convenient. `PENDING_CEILING` is a number in the gate's own source that a landing commit lowers, so this edit has to argue with a constant rather than with a reviewer's memory. It reddens rules 3 and 4 as well, since the row keeps a destination and a census it is no longer entitled to, and the run reports that rather than hiding it",
  },
  {
    n: 6,
    what: "a row landing its file in another satellite's package",
    file: F.ledger,
    from: '    "to": "packages/compliance/src/types.ts",',
    to: '    "to": "packages/metrics/src/types.ts",',
    expect: 'which is another package',
    why: 'the manifest names the destination PACKAGE for every departing file and the ledger names the destination PATH, and nothing but rule 3 holds the two together. Both files exist, so a check for presence alone passes this; what fails it is the row being read against the column that decided where the file goes. Seven satellites and 62 rows is where this mistake becomes cheap to make and expensive to find',
  },
  {
    n: 7,
    what: 'a frozenBlob with one hex digit changed',
    file: F.ledger,
    from: '"frozenBlob": "65dec88e12372e1028eb16af2a15e3c0f739bfee"',
    to: '"frozenBlob": "65dec88e12372e1028eb16af2a15e3c0f739bfef"',
    expect: 'rule 7',
    needsCorpus: true,
    why: "the anchor to the frozen tree, and the one mutant here that a bare run cannot kill. Without `--corpus` rule 7 prints NOT RUN, so this edit is invisible, which is the honest cost of a baseline that lives outside the repository and is why the gate says which root it ran against. The campaign reports this mutant as SKIPPED rather than alive when it has no corpus, because an oracle that was not consulted is not an oracle that passed",
  },
  {
    n: 8,
    what: 'a comment added to a satellite source, which changes no declaration',
    file: F.metrics,
    from: 'export function assertMetricValue(value: number): void {',
    to: '// plant null mutant 8\nexport function assertMetricValue(value: number): void {',
    nullArm: true,
    why: 'a campaign where everything is red proves nothing. The gate reads declarations through `declaredNames`, which strips comments, so this edit must leave it green. It also guards the direction mutant 1 cannot: a rule that went red on any edit to a satellite source would be a rule about files changing rather than about names, and it would be reverted within a week',
  },
  {
    n: 9,
    what: "a landed row moved to another EXISTING path inside its own package",
    file: F.ledger,
    from: '    "to": "packages/quotas/src/keys.ts",',
    to: '    "to": "packages/quotas/src/types.ts",',
    expect: 'the layout puts it at packages/quotas/src/keys.ts',
    why: "THE MUTANT RULE 9 EXISTS FOR, and the one that shows what rule 3 is worth on its own. Both paths exist, both are inside the package the manifest names, and the name census reads the package's whole tree rather than this file, so rules 3 and 5 are both GREEN over it. Until 2026-12-06 that was the whole of the gate's opinion about a destination, which means the layout of `DECISION-2026-12-06-satellite-layout.md` could have been contradicted by any row without a red run anywhere: prose standing in for a control, in a repository named after that shape",
  },
  {
    n: 10,
    what: "the declared divergence deleted from the one row that has one",
    file: F.ledger,
    from: '    "layoutWhy": "The layout puts this at `src/metrics_validation.ts`',
    to: '    "layoutWhyPlant10": "The layout puts this at `src/metrics_validation.ts`',
    expect: 'src/services/metrics_validation.ts lands at packages/metrics/src/metrics_service.ts and the layout puts it at',
    why: "the declaration is load-bearing or it is decoration, and this is the edit that tells the two apart. `src/services/metrics_validation.ts` is the one row of the 62 whose subject was ABSORBED into another module, which no rule over a path can derive, so without its reason the row reads exactly like a row that landed in the wrong place. Renaming the key rather than deleting the value is deliberate: a plant with an empty replacement cannot be located to restore, which is the deletion-mutant trap `CLAUDE.md` carries",
  },
  {
    n: 11,
    what: 'an exception declared on a row the layout already agrees with',
    file: F.ledger,
    from: '  "src/services/quota_service.ts": {\n    "to": "packages/quotas/src/quota_service.ts",',
    to:
      '  "src/services/quota_service.ts": {\n    "to": "packages/quotas/src/quota_service.ts",\n' +
      '    "layoutWhy": "plant mutant 11: a reason long enough to clear the floor, on a row that lands exactly where the five placement rules already put it.",',
    expect: 'records a divergence that does not exist',
    why: "rule 6 of this gate applied to a different artefact, and the reason it is a violation rather than harmless noise is the reader. An invented pair makes rule 1 green while recording nothing; an invented exception makes rule 9 green while telling a reader there is an argument here to weigh, so the next person to touch `quota_service.ts` goes looking for a divergence that does not exist. A vocabulary where the cautious annotation is always safe is the same failure as a verdict vocabulary where the cautious word is free, which is rule 5's own argument",
  },
  {
    n: 12,
    what: 'a DOCBLOCK word changed in the one carried body, which no other control in this repository can see',
    file: F.rollup,
    from: ' * Pure helpers for the monthly metrics rollup. Dependency-free (luxon only) so',
    to: ' * Pure helpers for the monthly metrics rollup. It depends on luxon alone, so', // plant mutant 12
    expect: 'src/rollup.ts reverses to',
    why: "RULE 1's FIRST REAL SUBJECT, and the edit is chosen so that the gate is the ONLY thing in the way. `packages/metrics/src/rollup.ts` landed byte-identical on 2026-12-06 as this wave's first applied row, and this plant is the likeliest hand edit a carried body will ever meet: somebody tidies a parenthetical into the house voice. No spec reads a comment, the typecheck is indifferent, the module is published by no barrel so no golden moves, and `declaredNames` strips comments so rule 5 cannot see it either. The frozen anchor would simply be gone. Read it beside null mutant 8, which makes the SAME kind of edit to `metrics_service.ts` and must stay GREEN: that row is `reimplemented` and has no frozen body to hold. The pair is what the two verdict words actually mean, measured rather than argued",
  },
  {
    n: 13,
    what: 'an INVENTED pair on the carried row, equal on both sides',
    file: F.ledger,
    // THE ANCHOR CARRIES ITS ROW'S KEY, and it did not until 2026-12-06, when this campaign's own
    // occurrence check refused the plant: `    "rewrites": []` was unique while `src/rollup.ts` was
    // the only `carried` row with no pairs, and the three compliance controls landed hours later
    // with one of them recording none either. The campaign reported "2 occurrence(s) of its target"
    // and planted nothing, which is the one direction this file had to get right, because a plant
    // anchored on an ambiguous string edits whichever occurrence comes first and then reports a
    // kill for the wrong row. The row key makes it unique for as long as there is one
    // `src/rollup.ts`, which is for ever.
    from: `  "src/rollup.ts": {
    "to": "packages/metrics/src/rollup.ts",
    "frozenBlob": "db260abbef4c2e2e1a75c5e50a5faf942e1e9ba1",
    "verdict": "carried",
    "rewrites": []`,
    to: `  "src/rollup.ts": {
    "to": "packages/metrics/src/rollup.ts",
    "frozenBlob": "db260abbef4c2e2e1a75c5e50a5faf942e1e9ba1",
    "verdict": "carried",
    "rewrites": [["'./plant-mutant-13.js'", "'./plant-mutant-13.js'"]]`,
    expect: 'pair 0 has equal sides, so it records an edit that never happened',
    why: "rule 6 with a landed row underneath it at last, and the reason it needs its own rule is that EVERY OTHER RULE IS GREEN OVER THIS EDIT. Reversing a pair whose sides are equal is a no-op, so rule 1 still reaches the frozen blob; blanking the strings leaves both sides identical, so rule 4 still reads the row as carried; and the replacement is 24 characters against a 4518-character body, so the restatement clause does not fire either. What the pair does is tell a reader that an edit was made and reversed, which is a claim nothing but this rule can contradict. It is deliberately NOT a rule-6 kill with a specifier that moved, because this tree has no such row yet: the first row whose specifier moves is what gives rule 6 a subject in the wider sense, and this mutant proves the predicate is reachable on the row that exists",
  },
  {
    n: 14,
    what: 'the default binding removed from a landed module whose census KEEPS it',
    file: F.compliance,
    from: 'export default ComplianceReportService',
    to: '// plant mutant 14: export default ComplianceReportService',
    expect:
      'keeps the default binding and packages/compliance/src/compliance_report_service.ts declares none',
    why: "THE LOCATOR MUTANT, and the one that says what rule 5's package-wide set is worth on this one name. `packages/compliance` declares a `default` in `src/events/tenant_anonymized.ts`, so the question `does the package declare default` answers YES however many modules have dropped theirs: the cheap reading of this rule is green over this edit and over the real defect it reproduces, which three services had SHIPPED. Rule 5 therefore reads the row's own `to` instead, and the edit is the likeliest one in practice, since a default binding with no local caller reads exactly like surface nobody asked for. What makes it load-bearing is `src/commands/tenant_compliance_report.ts`, a pending row whose frozen body imports this module by default and which cannot be carried without it",
  },
  {
    n: 15,
    what: 'the default binding dropped from a census while the module still declares one',
    file: F.ledger,
    from: '        "ComplianceReportService",\n        "default"',
    to: '        "ComplianceReportService"',
    expect: 'declares default in the frozen tree and the census neither keeps nor drops it',
    needsCorpus: true,
    why: "rule 7's half of the same hole, and it is the EXACT state this tree was in until 2026-12-06: the frozen file declares a default binding, the census neither keeps nor drops it, and a filter on the name made that unsayable. Removing one census entry is how the state comes back, because `default` is the entry a hand leaves out first, being the one that is not an identifier and reads like noise beside real names. It needs the corpus for rule 7's reason rather than its own, and the campaign reports it SKIPPED rather than alive without one, since an oracle that was not consulted did not pass",
  },
  {
    n: 16,
    what: 'a default binding ADDED to a module whose frozen body never declared one',
    file: F.keys,
    from: 'export const DEFAULT_RESERVATION_TTL_MS = 120_000',
    to:
      'export const DEFAULT_RESERVATION_TTL_MS = 120_000\n\n' +
      '// plant null mutant 16\nexport default amtKey',
    nullArm: true,
    why: "the null arm that keeps rules 5 and 7 about the FROZEN declaration and not about default bindings in general. `src/services/quota/keys.ts` is a reimplemented row whose frozen body declares no default, so its census names none and neither rule has anything to say when the landed module grows one: rule 5's branch runs only on a census that mentions the name, and rule 7 compares against what the frozen file declared. A version that went red here would be a rule about new surface rather than about a census, and it would refuse an ordinary addition to a satellite module. Read it beside mutant 14, which is the same edit in the opposite direction on a row that DOES claim the name",
  },
  {
    n: 17,
    what: "the house-voice repair REVERTED in the landed body, with its pair left on the row",
    file: F.command,
    from: "'deploys the software. This report shows the controls Lasagna gives you evidence for.'",
    to: "'deploys the software \u2014 this report shows the controls Lasagna gives you evidence for.'", // plant mutant 17
    expect: 'the landed body does not contain',
    why: "THE MUTANT THAT FOUND A HOLE RATHER THAN CONFIRMING A RULE, and it is here because `src/commands/tenant_compliance_report.ts` is the first row in this tree with pairs that actually moved. Rule 6 had three forms of an invented pair and not the fourth: a pair whose replacement is NOWHERE in the landed body. Written as a rule-6 kill, this plant first came back GREEN on the whole gate. Reversing an absent replacement is a no-op, so the body is then CLOSER to the frozen bytes and rule 1 reaches the blob; the em dash is back in a tracked file and nothing in `scripts/` scans `packages/` for one; the row goes on claiming a repair that is no longer there. The kernel's `check-carried-diff.mjs` never had the hole, since it consumes pairs in site order and reports the first it cannot find, so this is one carry gate shipping without a control its sibling already had. The clause landed with this mutant, which is the ordering `CLAUDE.md` asks for in the other direction too: a guard nobody has watched fail is not a guard",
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
  // on 2026-12-04 a trailing ``$` `` inserted the first 9026 characters of a file into itself. Every
  // mutant here whose replacement contains `${` would hit that, and three of them do.
  write(m.file, text.replace(m.from, () => m.to))
  return { ok: true }
}

const corpus = (() => {
  const i = process.argv.indexOf('--corpus')
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]
  return process.env.SOL_FROZEN_CORPUS ?? null
})()

function runGate(script) {
  const args = [join(ROOT, 'scripts', script)]
  if (script === GATE && corpus) args.push('--corpus', corpus)
  const out = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
  return { red: out.status !== 0, text: `${out.stdout ?? ''}${out.stderr ?? ''}` }
}

/** Which of the gate's rules reported anything, so a wider death is read rather than assumed. */
const rulesFired = (text) =>
  [...new Set([...text.matchAll(/rule (\d+):/g)].map((m) => Number(m[1])))].sort((a, b) => a - b)

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

/** Whether a `needsBuild` mutant's artefact is there to be planted in. */
const built = (m) => !m.needsBuild || existsSync(join(ROOT, m.file))

const missing = []
for (const m of MUTANTS) {
  if (m.create !== undefined) {
    if (existsSync(join(ROOT, m.file)))
      missing.push(`mutant ${m.n}: ${m.file} already exists, so its plant would overwrite a real file`)
    continue
  }
  // A mutant whose artefact is not built cannot have its target counted, and refusing the whole
  // campaign over a generated file would make a bare tree unable to run any of the other 24. It is
  // reported as skipped below, where the reason is printed.
  if (!built(m)) continue
  const text = read(m.file)
  const n = text.split(m.from).length - 1
  if (n !== 1) missing.push(`mutant ${m.n}: ${n} occurrence(s) of its target in ${m.file}`)
}
if (missing.length > 0) {
  console.error('kill-satellite-carry-mutants: drifted off the code it names, nothing planted:')
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-satellite-carry-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present across ${Object.keys(F).length} file(s) plus one creation`
  )
  process.exit(0)
}

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
// The build artefact joins the restore map only when it is there, so `restoreAll` covers it on a
// built tree and never writes a generated file into a tree that has none.
if (existsSync(join(ROOT, BUILT_MODEL))) originals.set(BUILT_MODEL, read(BUILT_MODEL))
const restoreAll = () => {
  for (const [rel, text] of originals) write(rel, text)
  // The created module is removed rather than restored: a plant that ADDS a file leaves one behind,
  // and a leftover module under a published package is a defect every later run would carry.
  if (existsSync(join(ROOT, NEW_FILE))) unlinkSync(join(ROOT, NEW_FILE))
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
  console.error('kill-satellite-carry-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

const findings = []
let alive = 0
let skipped = 0
console.log(
  `kill-satellite-carry-mutants: ${selected.length} mutant(s), default oracle = ${GATE}${corpus ? ` with --corpus ${corpus}` : ' with NO corpus, so rule 7 is NOT RUN'}, second opinion = ${OTHER}, and ${selected.filter((m) => m.oracle).length} mutant(s) naming their own oracle`
)
for (const m of selected) {
  if (m.needsCorpus && !corpus) {
    skipped += 1
    console.log(`  skip  mutant ${m.n}  its rule needs the frozen corpus and none was given: ${m.what}`)
    continue
  }
  if (!built(m)) {
    skipped += 1
    console.log(
      `  skip  mutant ${m.n}  its oracle reads ${m.file}, which this tree has not built. ` +
        `Run \`npm run build:all\` first: ${m.what}`
    )
    continue
  }
  const applied = apply(m)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }

  const oracle = m.oracle ?? GATE
  const gate = runGate(oracle)
  const other = runGate(OTHER)
  restoreAll()
  const fired = rulesFired(gate.text)

  if (m.nullArm) {
    const ok = !gate.red && !other.red
    console.log(
      `  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (${oracle} ${gate.red ? `RED, rules ${fired.join(', ')}` : 'green'}; ${OTHER} ${other.red ? 'RED' : 'green'}) ${m.what}`
    )
    if (!ok)
      findings.push(
        `the null mutant went red (${oracle} ${gate.red ? `red on rules ${fired.join(', ')}` : 'green'}; ${OTHER} ${other.red ? 'red' : 'green'})`
      )
    continue
  }

  const named = gate.text.includes(m.expect)
  const ok = gate.red && named
  console.log(
    `  ${ok ? 'dead ' : 'ALIVE'} mutant ${m.n}  (${oracle} ${gate.red ? 'red' : 'GREEN'}, rules ${fired.join(', ') || 'none'}; ${OTHER} ${other.red ? 'red too' : 'green'}) ${m.what}`
  )
  if (!gate.red) {
    alive += 1
    findings.push(`mutant ${m.n} SURVIVED ${oracle}: ${m.what}. Expected "${m.expect}"`)
  } else if (!named) {
    alive += 1
    findings.push(
      `mutant ${m.n} reddened ${oracle} but NOT by its own rule: expected "${m.expect}", rules that fired were ${fired.join(', ') || 'none'}. A death by a wider rule is not this mutant's evidence`
    )
  }
  if (other.red)
    findings.push(`mutant ${m.n} reddened ${OTHER} as well, so its death is not necessarily this gate's: ${m.what}`)
}

restoreAll()
console.log(
  `kill-satellite-carry-mutants: ${selected.length} mutant(s), ${alive} alive, ${skipped} skipped, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
