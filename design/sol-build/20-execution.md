# 20 Execution: building sol in a new workspace root, and retiring the old one

Read this before writing code. It carries the waves, the orderings that cannot be reversed, the rule
that keeps two kernels from ever running in one process, and the condition under which the monorepo
sol replaces is declared retired.

> **Re-pointed 2026-09-19** (`DECISION-2026-09-19-greenfield-execution.md`). This document was written
> to build sol inside the monorepo it replaces, and sol is being built in a new repository instead.
> Read that record before acting on any wave here. It re-points waves 0, 1, 2, 11 and 12, renames the
> host in four of the fourteen orderings, and names two guards in this bundle that report a finished
> migration over a tree with no consumer in it. Where a sentence below names `packages/core`,
> `examples/api`, `apps/rental` or a sibling workspace, it names the frozen monorepo at
> `C:\multitenancy-package` and not this tree, unless the sentence says otherwise.

## 1. The shape of the build

Sol is the first package of a new workspace, `packages/sol`, published as `@adonisjs-lasagna/sol` at
`0.0.0`. **Re-pointed 2026-09-19**: the workspace root is built by wave 1 rather than inherited, and
core does not stay in the tree because it is never in it. The old monorepo stays at
`C:\multitenancy-package`, frozen at `e861abd`, and is the source the carry reads rather than a
sibling that builds.

The user's reason for building fresh rather than repairing was speed, and it buys more than that.
The extraction plan's riskiest wave was wave 5, four batches moving eight features out of core, with
seven Isthmus guards, nine models, fourteen commands and their migrations to relocate, plus a
23-guards-before-equals-23-after counting spec to prove nothing vanished. **Building sol fresh
deletes that wave.** There is no extraction, because the six departing features are simply never put
in. The guard-counting spec still gets written, and it counts across sol plus six satellites rather
than proving a move was lossless.

What building fresh does not delete is the consumer migration, and `04-crosswalk.md` measures it at
157 symbols across 579 sites in thirteen workspaces. **Re-pointed 2026-09-19**: those thirteen are
workspaces of the frozen monorepo and none of them is in this tree, so the migration becomes a carry
and a re-point in one commit per package rather than an edit in place. Three of the thirteen,
`examples/api`, `apps/rental` and `benchmarks`, are placed by no decision and are section J of
`DECISION-2026-09-19-greenfield-execution.md`.

## 2. The rule that matters more than the waves

**Sol and core may never both be loaded in one application.**

Both register a provider that binds container singletons, wires the three base-model connections and
attaches adapters to base classes. Two providers doing that in one process is not a conflict that
throws; it is a race in which the second registration wins for some singletons and the first wins for
others, decided by provider order. The symptoms would be intermittent cross-tenant routing, which is
the single worst failure this platform can have.

*Mechanism.* Sol's provider asserts at `register()` that `@adonisjs-lasagna/saas-tenancy` is not
resolvable, and refuses to boot if it is. **Re-pointed 2026-09-19**: the assertion is one-sided and
this document says so rather than promising a mirror it cannot land. Core receives no commit, because
the only core is the frozen tree at `e861abd`, so the mirror assertion is retired with it. The
detection is one-sided only in which message an operator reads, since sol's assertion is evaluated on
every boot whatever the install order; what is lost is the case where a host installs the frozen core
into an application that already runs sol and never boots sol again.

*Why this is not paranoia.* **Re-pointed 2026-09-19**: the window is not inside a monorepo, because
this tree never holds both. It is on the host. An application that has the frozen core installed and
adds sol has both in its dependency tree, and so does a carried satellite whose peer range still names
the old package, for the interval between the commit that carries it and the commit that re-points its
manifest. The failure is silent either way.

*Fail posture.* Fail-closed at boot, loudly, with the package name in the message.

*Mutant.* Install both in the fixture app: boot must throw. **Re-pointed 2026-09-19**: the fixture
application is the one wave 2 carries, and the frozen core is installed beside it from an `npm pack`
tarball of the frozen tree, since there is no sibling workspace to resolve and the package is on no
registry.

## 3. The waves

Each wave is an independent pull request, red first, gated per item by the package's unit suite plus
`npm run gate -- sol` plus `npm run check`, and per wave by `npm run build:all && npm run typecheck`
plus `npm run lint` plus `node scripts/check-docs-code.mjs`. **Re-pointed 2026-09-19**: every one of
those scripts is built or carried by wave 1, so no wave before wave 1 is gated by any of them, and
wave 0 is gated by its own `--self-test` alone.

### Wave 0: the instrument here, the baseline off the frozen tree

`03-abi.md`'s ABI-01 and ABI-02, landed in this root's `scripts/`, before `packages/sol` exists.

This is the wave most likely to be skipped and it is the one that must not be. **Re-pointed
2026-09-19**, and the ordering survives with a stronger argument than it had. The instrument is
written here because it exists nowhere: `check-api-entry-coverage.mjs` is absent from the frozen
root's `scripts/` as well as from this one, so it is a deliverable and not a carry. The baseline is
still read off core, because core is where the sixteen missing configs and the 49 committed warnings
are, and because under a carry the golden diff is the only artefact that can show the surface after
the rename is the surface intended rather than the surface that happened to compile, which
`03-abi.md` section 6 argues and which a carry with no rename tracking makes load bearing.

The capture writes nothing into the frozen tree. Its inputs were verified to exist: that package
declares twenty `exports` keys against four api-extractor configs and four goldens, its `build/`
holds 348 `.d.ts` files, and `@microsoft/api-extractor` is installed at the frozen root. So the
sixteen configs are written here and point at that build output, and the twenty goldens they produce
are committed here as a baseline artefact. They are never a gate in this repository, and sol's own
first run is green over a package with one entry point.

Deliverable: `scripts/check-api-entry-coverage.mjs` with `--self-test`, written against **nineteen**
entries rather than seventeen, per `DECISION-2026-09-19-greenfield-execution.md` section C, the
audit of 2026-09-14 and `03-abi.md` section 3, whose nineteenth row wave 1 added; `scripts/check-api-report.mjs` carried from the frozen root with ABI-02's warning
rule added in the same commit; the sixteen configs; and the twenty captured goldens with the 49
warnings visible in them.

### Wave 1: the root, and the skeleton

`packages/sol` at `0.0.0`, empty of behaviour and complete in machinery. This is the wave that proves
the platform's own onboarding path, which is the extraction plan's argument restated: if creating a
kernel package needs a step nobody wrote down, we find out here rather than in wave 10.

**Re-pointed 2026-09-19, and the wave stops being a registration.** Every slot a new workspace is
registered into is a slot this tree does not have, so each is created here with one row. The root
comes first, before the package: a `package.json` declaring `packages/*` with the scripts section 5's
cadence names, carried from the frozen root and reduced to one workspace, and beside it
`scripts/gate.mjs`, `scripts/check.mjs`, `scripts/check-docs-code.mjs` and
`scripts/check-lockfile-workspaces.mjs`, all carried. `gate.mjs` derives its dependents from the
workspace graph on every run, so it needs no edit to cover one package. The four registration places
become three, since a `build:all` chain with one entry is the chain: `build:sol` and its position, the
first lockfile via `npm install --package-lock-only --legacy-peer-deps`, `publish.yml` with one row,
and `docs/reference/stability.md` with one row.

**The wave carries a second package, and it is forced rather than chosen.** Rows 8, 9 and 10 of
`00-foundation.md` section 3 name `assertGuaranteeTree`, `baseline_guard.ts` and `spec_order.ts`, and
the first says sol inherits the guarantee tree on day one. All three are
`packages/satellite-test-kit/src/` files and none is in core, so `satellite-test-kit` is carried here
as this root's second package and its later migration becomes a rewiring for its other consumers.
Without it the per-item cadence has no suite runner and `19-verification.md` has no corpus harness.

**And the wave owes a fence the old plan never needed.** Ten scripts under `_evidence/` run in this
tree today: six throw on a missing `packages` directory and four already exit zero reporting
`paquete: core`. The commit that creates `packages/` makes the six quiet. Each is re-pointed at this
root's declared workspaces or made to refuse, and doing neither is the whole of
`DECISION-2026-09-19-greenfield-execution.md` section D's last paragraph.

The thirteen boxes the extraction plan's section 3.3 lists are re-derived from the frozen root
directly rather than from that input, which declares itself not adjudicated. Two of them are satellite
shapes that do not fit a kernel, and its box 1's peer dependency on core is struck, since sol is what
core was.

Sol declares its coverage floor on day one, measured from its first green run rather than
aspirational, which closes the gap where core is the only published package without one.
**Corrected 2026-09-20 by wave 1** (`WAVE-1-2026-09-20-root-and-skeleton.md`): this said
`minMergedCoverage`, and that field is read by `check-satellite-coverage.mjs` and
`check-satellite-graduation.mjs`, both of which skip a package with no `lasagnaSatellite` block and
enforce only on a `release candidate` or `stable` label. Sol is the kernel and is `experimental`, so
the field would have been declared on day one and read by nobody, which is `01-diagnosis.md`'s R4 in
the commit whose whole purpose is that R4 has no room to form. What wave 1 declares is the floor c8
enforces in process on every coverage run, in `packages/sol/.c8rc.json`, at the four numbers its
first green run measured. The MERGED floor is a unit plus integration number and wave 1 has one
tier, so it lands in wave 2 with the integration tier and with a reader that reaches the kernel.

### Wave 2: the kernel, carried across

Types, the three base models, the isolation drivers, `ConnectionLru`, scope activation, config and
boot, the Isthmus registry, the SDK and the plugin surface. Pure moves with renames, no behaviour
change, following `04-crosswalk.md`'s placement map.

**Re-pointed 2026-09-19, and a carry is not a move.** The source is the frozen tree at `e861abd` and
not a sibling directory, so the wave produces file additions and no renames, and the diff in which a
changed spec stands out as an anomaly does not exist. Three things follow, and they are the condition
of the wave rather than advice about it. Every file is carried byte-identical and the renames are
applied as a separate step. The wave's commit records a cross-repository diff against the frozen tree
with every surviving difference justified by the invariant that authorised it, so a spec that changes
without such a line is visible. And `04-crosswalk.md` is not the manifest this needs: it maps the 157
symbols a consumer imports, while 374 published symbols and every unexported module have no row, so
the file-level carry manifest of `DECISION-2026-09-19-greenfield-execution.md` section E lands before
this wave starts. **That number read 477 until 2026-09-21, and it was not inflated so much as
incommensurable**: core publishes 634 (entry, symbol) PAIRS over 531 distinct NAMES, because 94
symbols publish from more than one entry, and 634 minus the crosswalk's 157 subtracted a count of
names from a count of pairs. The honest figures are 374 names with no row, or 419 pairs, and neither
is 477. Re-derived from the committed censuses by `build-carry-manifest.mjs`'s own subject, and the
manifest it names is `CARRY-MANIFEST.md`, which is here with 368 rows and none of them decided.

The wave also lands `22-manifest.md`'s MFT-07 and MFT-08, which no wave named before 2026-09-19.
MFT-07 lands before the goldens, per that document's section 4.

**And it lands `02-boundary.md`'s BND-01, added 2026-09-24 by `DECISION-2026-09-24-carry-layout.md`.**
`BND-` appeared zero times in this document and zero times in `anchor-debt.json`, so the one rule that
would refuse a satellite module sitting inside sol was landed by no wave and could never go red, which
is `01-diagnosis.md`'s R4 shape reached from the design side. It lands here because this is the wave
that creates sol's directories, so `sol.membership.json` can be born with a row for every one of them
rather than in pieces, and because `24-layout.md` leans on it: that document's `src/<entry>/unpublished/`
directories are the three places most likely to become the next `/services`, and a membership row per
top-level module is what answers "which test does this pass" before the directory fills. Its two
anchors are declared debt for this wave.

The gate on this wave is unusual and it is the point: **the api-extractor goldens for sol's nineteen
entry points are generated here, and they are the specification.** Seventeen of `03-abi.md` section 3
plus `/commands` and `/providers/sol_provider`; this line said seventeen and eighteen until 2026-09-21,
when `build-carry-manifest.mjs` began reading the set out of the document that owns it. Every
later wave's diff is against these, and the frozen capture of wave 0 is what this generation is first
read against.

Nothing consumes sol yet. It builds, it typechecks, its suite is core's suite carried across with
every spec passing through discipline rule 9 and `19-verification.md`'s mutant corpus, and no
application imports it. The fixture application is carried in this wave and is what waves 3 and 4
boot, since the example and rental applications are not in this tree.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 26). "No behaviour change" above
has three named exceptions, the adapter's ledger rows `00-foundation.md` section 3 now lists against
the three-adapter model, and they are fixed in the move rather than carried, so the nineteen goldens
are generated over an adapter that does not carry them. F31: the connection decision reads the plane
marker, so a model that declares the marker without a `static connection` reaches the right driver.
F32: the request carries one authoritative "no tenant for this request" mark that routing honours,
instead of re-resolving the tenant from the raw request after the middleware decided central mode.
F94: the explicit-client path stops returning before the seal and acquires the audit emission its
sibling `unscoped()` already has; finding 2's brand and connection-name check complete it in wave 3.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 4) **and settled by the
roadmap's step 0c on 2026-09-15.** "The three base models" above move with their decision relocated:
the plane is a required `static plane` on every model, typed over `ISOLATION_PLANES`, set as a value
by the three base classes and by the three mixins `TenantPlane`, `BackofficePlane` and
`CentralPlane`, and forced at the registration choke, `registerModel`'s `PlaneDeclaredModel`
constraint or the discovery list's `satisfies`, because `abstract static` is not a spelling the
compiler has and no base class can force a static on a subclass. **Extended 2026-09-15**: a fourth
mixin, `PerTenantBackofficePlane`, and its base-class twin `TenantBackofficeModel`, per
`06-isolation.md` ISO-01's decision of the same date, set `plane`, `scope` and ISO-02's `declare
static` lines together, so this wave builds four of each and `03-abi.md`'s `/models` row lists them.
The adapter's `planeOf` is total
over the three planes and `undefined` and refuses the fourth. This wave's acceptance therefore gains
four items beside the goldens: a fixture model in the fixture app written
`class Customer extends compose(CustomerSchema, TenantPlane) {}` over a schema class that Lucid
22.4.2's `schema:generate` produced, which routes to the tenant schema; a fixture
`class NoPlane extends OrderSchema {}` whose registration fails with "Property 'plane' is missing in
type 'typeof NoPlane'"; the emit scan over the compiled models directory, whose subject is
`^\s*static (plane|scope)\s*;` beside ISO-02's narrowed statics, empty; and the discovery scan
finding both fixtures. One option is recorded here and not decided: `make:model` in Lucid 22.4.2
scaffolds `extends CustomerSchema` from a framework stub (`stubs/make/model/main.stub`), and
`@adonisjs/core` 7.5.0's `eject` command copies such a stub into the application for customisation,
so sol's configure step could eject and patch it to write
`extends compose(CustomerSchema, TenantPlane)` with a chosen plane, making the omission hard to
write. That is a codemod on a template the application then owns, not a Lucid configuration, because
`schemaGeneration` accepts `enabled`, `outputPath`, `rulesPaths` and `excludeTables` and nothing that
names a base class. The decision is the user's and belongs with `06-isolation.md`'s open decisions.

CFG-05's boot refusal lands here too, per `11-config-boot.md` section 4: a fourth declared behaviour
change beside the three routing fixes above, the client-trust resolver with neither a membership hook
nor `acknowledgeNoMembershipGate` refusing to boot in every environment (`AUDIT-2026-09-14.md`,
finding 3), declared in this wave so that it is not carried across as a move. The same wave lands the
rule `11-config-boot.md` section 1 states for the config-bounds choke, that every `throw` in a module
that emits an Isthmus event sits inside the function that emits (`F65`, `AUDIT-2026-09-14.md` finding
30), as one rule in the emission gate `09-isthmus.md` section 1 names, with its acceptance line in
`11-config-boot.md` section 5; added 2026-09-15, because the rule had a sentence and no owner.

**Added 2026-09-29 by `DECISION-2026-09-29-carry-rows.md`, which took the 368 rows of `CARRY-MANIFEST.md`.**
Seven things the rows decided are this wave's to carry out, and no row can hold any of them by itself.

1. **The carried-diff check.** The user decided on 2026-09-25 that `carried` keeps its name and gains a
   gate: a carried file's wave-2 body differs from its frozen body only in relative specifiers that
   resolve to the same declaration, and in the named export MFT-07 forces beside a default binding.
   Anything else makes the row `rewritten` with its reason. The check needs the carried tree, so it runs
   in this wave against the frozen bodies. Until then `build-carry-manifest.mjs` holds the half it can:
   every `rewritten` row names its reason from a closed vocabulary and every `carried` row names none, and
   a `carried` row whose file imports a module that departs is refused against the import edges the carry
   census records.
2. **The package name in string content.** Twelve landing files name `@adonisjs-lasagna/saas-tenancy` or
   `MultitenancyProvider` in code rather than in a comment: the two refusals a misconfigured host reads in
   `src/config.ts`, a `Symbol.for` key in `src/config_store.ts`, the `TENANT_REPOSITORY` value `/types`
   publishes, the provider and command strings `configure.ts` writes into a host's `adonisrc.ts`, and four
   templates among them. Those rows are `rewritten`. What closes the class is a scan in this wave, no live
   occurrence of either name under `packages/sol/` after the carry, because a rename applied to the files
   somebody listed is the shape this bundle exists to remove. **The scan exempts one file and its two
   specs by name**: `packages/sol/src/boot/single_kernel.ts`, which wave 1 committed, holds
   `LEGACY_KERNEL = '@adonisjs-lasagna/saas-tenancy'` because refusing to boot beside the old package is
   section 2's rule, and a scan written without the exemption is red on wave 1's own code, which the
   closing round of the rows measured.
3. **The metering contract.** The quota engine leaves with `quota_service.ts` by the user's decision of
   2026-09-25, and `QuotaReservation` with the parser MTR-02 writes is a new module in `src/metering/`,
   written to `14-metering.md`'s MTR-01, which has no row because the manifest is one row per frozen file.
4. **Two modules and their specs do not arrive.** `resolve_database.ts` and `tenant_worker_options.ts` are
   dropped by the user's decision of 2026-09-29, and the suite carried in this wave leaves out the specs
   that test them, so it does not arrive holding tests of code that did not. `tenant_job.ts` was dropped by
   the same decision and carried back unpublished the same day, because wave 9's `17-background.md` builds
   its open decision 3 on `TenantJob`; its spec arrives with it.
5. **The cross-entry class is admitted, not owed.** Decided 2026-10-01 by
   `DECISION-2026-10-01-cross-entry-class.md`: `03-abi.md`'s ABI-08 writes the pairs in which a published
   module names a type another entry publishes into `etc/sol.cross-entry.md`, 46 on the frozen
   declarations under the committed rows, and refuses by declaration, at every depth and in one run, the
   types no entry publishes, 25 declarations in rule 9's ten modules. The pin, the amended gate with its
   canary, stamp and self-test, and `packages/sol/entry-directories.json` land before the first golden
   run, and rule 9's remedy takes the closure to zero before the goldens are committed as the
   specification.
6. **The package ships what the carried code reads.** `packages/sol/package.json` builds with tsc alone and
   publishes `files: ["build"]`, so the built package has no `stubs/` and no `commands.json`: the frozen
   build copied the index by hand, and `commands/main.ts` reads it beside itself. And `configure.ts`
   computes its templates folder from its own module, one directory up, which was the package root while
   it compiled to `build/configure.js` and is `build/` once it lands in `src/`; its row says
   `string-paths`, and the rewrite climbs two. Nothing in the carried suite sees either: its configure
   spec mocks the template writer, and under tsx the source depth happens to be right. The check is a
   `node ace configure` against the built package in the fixture application.
7. **Four rewrites whose content the rows cannot hold.** `built_in_checks.ts` drops its fifteen
   `export { default as X } from` lines, because the barrel is what publishes: carried, they would publish
   thirteen checks the rows withdraw, and the one for `pgvectorExtensionCheck` makes node refuse the
   `/health` import as conflicting star exports, which tsc and api-extractor both pass. `queue_wiring.ts`
   registers `TenantSchedulerTickJob` by name, because the `/jobs` barrel it iterated no longer holds it,
   and a job the queue never registered fails every plugin schedule's tick. `shutdown_caches.ts` follows
   the seams of `tenancy.ts` and `active_driver.ts` wherever decision 4 of 2026-09-25 moves them, and
   since both assign module-private bindings, the state moves with the mutator. And the `declare module`
   augmentations of `router.ts` and `request.ts` move to a module `.` publishes, or `router.tenant()` and
   `request.tenant()` stop typechecking in every host. **Measured 2026-10-01** by
   `DECISION-2026-10-01-cross-entry-class.md`: without the move a host importing only `.` gets five
   TS2339, and moving the augmentations alone leaves `RouteScopeCallback` behind in an unpublished module.
   So both augmentations move with it into one module `.` owns, `src/http_augmentations.ts`, which imports
   `@adonisjs/core/http` itself or fails with TS2664, and the Router augmentation is spelled against
   `@adonisjs/core/http`, the peer sol declares, rather than `@adonisjs/http-server`, which an isolated
   install does not resolve. Each member is typed by a name `.` publishes, `RouteScopeCallback` among them,
   so a golden prints its type; those names need their rows in `03-abi.md` section 3 and ABI-04's
   consumer or reason. **Corrected 2026-10-06** by `WAVE-2-2026-10-06-the-instrument-before-the-carry.md`:
   a golden prints no member, so the members themselves are rows of `etc/sol.augmentations.md`, which the
   gate generates and diffs, and the frozen methods are written as properties typed by published
   call-signature aliases, which the record's closing round compiled in a host as call-equivalent. And the module that declares `TenantRequestMacroSpec` imports the new file with no
   clause, because `/plugin` reached the request augmentation in the frozen tree and under the committed
   rows, and without that import a program importing only `/plugin` loses `request.tenant()`. Two hosts,
   one importing only `.` and one only `/plugin`, typecheck both members with zero errors, and
   `03-abi.md`'s ABI-09 holds it.

**Added 2026-10-01 by `DECISION-2026-10-01-cross-entry-class.md`.** Five more things are this wave's, and
each lands before the first golden run.

8. **The ABI gates the decision adds or widens.** ABI-08 and ABI-09 in `check-api-report.mjs`, with their
   register row, floor and self-test cases; `packages/sol/entry-directories.json`, held against
   `24-layout.md` section 3; ABI-01's `types` twin clause in `check-api-entry-coverage.mjs`; and
   `@microsoft/api-extractor` pinned at exactly `7.59.1` in the root `package.json`, where it reads
   `^7.58.9` today. `packages/sol/package.json` declares `@types/luxon`, because ABI-03 keeps `luxon`'s
   `DateTime` in `TenantModelContract` and `luxon` ships no declarations, so a host without it reads every
   such field as `any`. Two messages of the committed gate are corrected in the same step: `disarmed()`
   says that a `default` override removes nothing the 7.59.1 defaults name and is refused as an intent,
   and a verify failure prints its warning count and its first ids rather than "extraction failed (0
   error(s))", which it prints today when only warnings failed it.
9. **The release-tag settings and the doc-comment repairs**, as `03-abi.md` section 9's decisions 4 and 5
   took them on 2026-10-01, before any verify run, because verify fails on all nineteen entries until they
   land: `ae-missing-release-tag` at `logLevel: none` in every config, and the broken links and doc
   comments repaired, except a link to a name another entry exports, which stays a link and which ABI-08
   admits. The `carried` rows the repair touches become `rewritten` in the same commit under a reason
   word added to `build-carry-manifest.mjs`'s vocabulary, because the carried-diff check of item 1 refuses
   them as `carried`.
10. **The fifty named exports**, re-derived from the rows rather than read from `24-layout.md` section 9,
    whose count until 2026-10-01 was the placed symbols alone.
11. **`definePlugin`'s return type is a declaration `/plugin` owns.** Every frozen satellite's provider is
    `export default definePlugin({...})` with its type inferred, and rule 9's remedy sends
    `SatelliteProviderConstructor` up to `/sdk`, so a satellite whose provider imports only `/plugin`
    fails declaration emit with TS2883, where the frozen `/plugin` re-exported the type and MFT-07 now
    forbids it. The facade returns an interface `/plugin` owns, whose instance type is a ledger row to
    `/sdk`, and a satellite fixture that imports only `/plugin` and writes its provider that way emits its
    declarations with zero errors.
12. **The order.** The pin; `packages/sol/entry-directories.json`; the gate; ABI-01's clause; the
    release-tag settings; the carry, with the fifty named exports, the `built_in_checks` rewrite, the
    doc-comment repairs and the Router move; then ABI-01; then the first golden run through `--update`;
    then rule 9's remedy to zero, whose whole closure the gate names in one run, with item 11's facade
    type; then the goldens and the ledger, committed.

**Landed 2026-10-06** by `WAVE-2-2026-10-06-the-instrument-before-the-carry.md`: the first five steps of
item 12's order, the pin, `packages/sol/entry-directories.json`, the gate with ABI-08 and ABI-09, ABI-01's
clause and the release-tag setting, with item 8's two corrected messages. The carry is the next step and
the rest of the order follows it. Two parts of item 8 do not land with them. `@types/luxon` is declared in
the commit that carries the first file naming `DateTime`, because declared before it `npm run knip:deps`
reports it as an unused dependency, measured the same day. And the owner map's `augmentations` table is
empty until the carry lands its augmentation files, which after item 7's move are two and not one:
`src/http_augmentations.ts`, holding the Router and request augmentations, and `src/types/contracts.ts`,
which augments `@adonisjs/core/types` and which no wave item named before this step. The row for each is
owed in the commit that carries it, since the gate refuses an augmentation with no row, and so is what
the record's closing round added for each such file: it imports the module it augments, its row names
every entry that reaches it and no other, and its members land in `etc/sol.augmentations.md` through
`--update`. The same round closed the shape of an `exports` entry, which sol's map already has.

**Landed 2026-10-31** by `WAVE-2-2026-10-31-the-carry.md`: the rest of item 12's order, which is the carry
itself with the fifty named exports, the doc-comment repairs of item 9 and the Router move of item 7, then
ABI-01 over the nineteen entries, then the first golden run through `--update`, then rule 9's remedy to
zero with item 11's facade type, with the goldens, the cross-entry ledger and the augmentations file
committed. 280 landing rows, 279 files, and the rows the carry measured are 190 `carried` and 90
`rewritten` where this document's predecessor predicted 231 and 49. **They are 186 and 94 since
2026-10-31**, when the thirty lint errors inside the ABI rigor glob were repaired as type design: nine
rows carry the eighteenth reason word, `abi-rigor`, four of them having been `carried`, and the four
ledger rows left with them. **Item 1's other half does not land
with it and neither does item 2**: the carried suite is owed, and the carried-diff gate this document's
item 1 names did not land with the carry either, which is what let the record's closing round rewrite a
carried security guard with every gate green. **The gate landed in the commit after that record**, as
`scripts/check-carried-diff.mjs` with 75 self-test cases, an `active` register row and a committed
campaign of 40 mutants, and section G of `WAVE-2-2026-10-31-the-carry.md` carries what it measured. So
item 1 is closed except for the suite, with one half of its rule 4 running everywhere against the carry
census and the other half, with rule 5, only where the frozen repository is reachable. **MFT-07's scan, which this document fixes BEFORE the goldens, did not land before them**: the
goldens were written without it and the round reproduced a module publishing nothing with the gate at
exit 0, so the ordering this section states was not the ordering executed. **The scan landed on
2026-10-31, after the goldens rather than before them**, as `scripts/check-barrel-covers-modules.mjs`
with an `active` register row, 62 self-test cases and a committed campaign of 29 mutants at
`_evidence/round-2026-10-31/kill-barrel-mutants.mjs`. It judges six rules, which are MFT-07's two plus
`24-layout.md` section 1's added rule on reach, finding 2's own measurement that a module named by a
line publishes something, section 2's reading that a module entry has no barrel, and a rule on an owned
directory the disk does not have, whose one declaration today is `src/contracts/` in
`packages/sol/entry-directories.debt.json`. The content it judges was clean when it landed, 124 lines
over 17 barrel entries, so what the late landing cost is nothing in this tree and the ordering for every
wave after it. Item 6's `configure --with=audit` and item 11's satellite fixture are both measured and both
hold, as measurements rather than as committed fixtures. **Finding 15 of that record landed the same
day**: `discoverSatellites` could not see a satellite whose `exports` map is the conditional shape
ABI-01 closes sol's own map to, because both of its resolution routes resolve a module specifier and
that shape answers neither, so `resolvePackageRoot` gains a third route that walks the host's
`node_modules` chain and reads the package directory. It is held by three committed fixtures under
`packages/sol/tests/fixtures/satellite_exports/` differing only in that map, seven cases over them,
and a nineteenth reason word, `exports-shape`, on the one row that pays for it.

### Wave 3: lifecycle

`07-lifecycle.md`, LIF-01 then LIF-02 and LIF-04 together, then LIF-03. The ordering inside is irreversible and
section 4 of that document argues why.

First wave with a behaviour change. Background work starts refusing suspended tenants.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, findings 2 and 5, roadmap step 3):
this wave also lands `08-scope.md`'s SCP-01 and SCP-04, in that order inside the wave. The
`AsyncLocalStorage` store becomes the branded `ActiveTenantScope` in the same commit as LIF-02, because
the brand is what the store holds and minting it twice is the defect `08-scope.md`'s section 4 warns
about. SCP-01's horizon lands with its enforcement point stated and built: the adapter's per-query
routing reads the scope back and compares the horizon there, not at entry. `scope.transaction` lands
with the adapter's explicit-client compare, so the wave's reviewable artefact grows a second half: a
transaction client that cannot cross scopes, beside the job that refuses a suspended tenant.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 26 and section K). The pool's
five ledger rows land in this wave as items, since `ConnectionLru` moved in wave 2 carrying them.
F85: the in-flight check becomes a tri-state, so "could not read the pool" is not "idle". F86: the
primary path consults the same pending-release check the clone path already does. F87: `connect()`
registers a lease the LRU honours, or `markUsed` becomes part of the satellite contract at the
raw-SQL seams, and the choice is written down. F88 and F89: the hard ceiling becomes one budget every
pool in the process shares, replica pool included, and eviction reclaims against whichever threshold
is binding. The ceiling itself stops being a configured number: it is derived at boot from the
server's reported `max_connections`, the configured node count and a reserved headroom, and a
configuration that cannot fit is refused, which is the derivation `11-config-boot.md` already asks
for on every other bound and the one number that decides whether schema-per-tenant scales. BGD-03's
fan-out cap in wave 9 reads the derived number rather than the configured one.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The wave also
lands `08-scope.md`'s SCP-05, after LIF-02, SCP-01 and SCP-04: `tenancy.runAsPlatform`, the session and
request brands, the grant registry, the two host hooks of the `platform` configuration block, sol's
central-plane migration for the session ledger, its closures and the open, close and is-open functions,
run on
the provisioning connection so the ledger is born owned by the role `06-isolation.md`'s ISO-15 checks a
wave later, a wave-3 `pg_has_role` read that the provisioning role is not a role the application serves
requests or jobs with and that no serving role is a member of it, so the ledger is born under a
non-serving owner and the eleventh ordering holds without the wave-4 owner read (panel 3, advocate-6), the
revoke command, `13-audit-worm.md`'s `PLATFORM_AUDIT_OUTCOMES` and its payload record
for the rows the session writes unchained until wave 8, `enterTenant` minting the scope with LIF-02's new
actor member and the adapter's per-statement session check, the request-path widening of
`seal.tenant_context`, `tenant_exec` entering through a ledgered system session, and
`check-platform-sessions.mjs` with its ledger. Corrected the same day after the review's second panel,
which found the first version of this paragraph landing the platform mints' admission and ISO-15's owner
read here, on machinery that lands in wave 4. The validated
report placed its `PlatformScope` in wave 2 in its section 3.5 and in wave 3 in its section 1.9, and
the review settled on wave 3, because the session's actor is a member of the brand this wave
introduces and a wave-2 golden would have frozen a session with nothing to attach to. The wave's
reviewable artefact grows a third half: an operator session refused for want of an authorizer, beside
the job that refuses a suspended tenant and the transaction that cannot cross scopes.

### Wave 4: the shared-plane boundary

`06-isolation.md`, ISO-01 then ISO-02 then ISO-03. Touches 117 call sites across seven packages, which is why it
lands before the consumer migration rather than during it: doing both to the same file in two
different waves means reading it twice and merging twice.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1 and roadmap step 4). The wave
also lands ISO-09's default install and ISO-12: sol's configure step puts the backoffice plane's
row-level-security migration into the plan of every host on a built-in PostgreSQL driver, `schema-pg`,
`database-pg` and `rowscope-pg`, without being asked,
a host that neither applied it nor set `acknowledgeNoBackofficeBackstop` refuses to boot naming both,
and `backoffice.table(trx, name)` becomes the one raw spelling for a shared-plane relation with the
relation hook covering `preload`. The choke was first planned as `backoffice.table(scope, name)`;
reconciled with `08-scope.md`'s SCP-04 on 2026-09-15, it takes the `ScopedTransaction` that
`scope.transaction(fn)` mints, which exposes its scope as `trx.scope`, so a raw read outside a
scope-minted transaction has no spelling at compile time. The raw-builder and preload specs
`18-testing.md` section 6 names are this wave's acceptance beside `06-isolation.md` section 5. The
default fails boots that pass today for a host with a declared per-tenant relation and no policy, which
is the point, and it lands here rather than later because wave 10's satellites write their first
backoffice migration against whatever posture this wave leaves.

**Added 2026-09-18 by the decision-10 panel** (`DECISION-2026-09-18-mint-and-read.md`). ISO-13's
central-plane migration, named below, also creates `sol_platform_designated_roles` and **seeds it, in
that same migration, with the role the configuration names for the application**, which section 4's
ordering 13 requires and which is the whole of the upgrade path: shipped empty the relation refuses
every cross-tenant read on every host with no flag to set, and seeded it reproduces the posture of the
boot before it. The relation is owned by the owner ISO-15 requires and granted to the provisioning
connection alone, so neither the runtime role nor a designated role can read it, widen it or empty it.

**Added 2026-09-18 by the referential-integrity pass** (`DECISION-2026-09-18-referential-integrity.md`).
The wave also lands ISO-17, whose boot read runs on the connection the application serves with and
needs no migration of sol's own: what it needs is to run before a satellite writes its first per-tenant
reference, which section 4's ordering 14 carries. It lands beside ISO-15 rather than after it because
both read the same catalog on the same connection at the same boot phase, and because ISO-15's own
subject grows in this pass by the definer functions a relation carries rather than declares, which is
one more column of a read it already issues. On a host whose per-tenant relations are all `unattributed`
or `shared-default` this wave lands ISO-17 with nothing to refuse, which is its verdict rather than a
surprise.
No configuration field lands with it in wave 3 or anywhere: the field this pass
first wrote was withdrawn by its own closing round, because SCP-04 refuses a platform brand whose client
is not on the backoffice connection. The renderer that grants the shared plane to the runtime role
grants it to every designated role in the same pass, since a designated role without the plane fails
with the same `42501` the clause raises.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The default
backstop lands with its one door, in the same change: `06-isolation.md`'s ISO-13, the platform read and
unattributed write policies rendered per relation from each model's `platformRead` and `tenantNull`
declarations, with a `FOR SELECT` tenant policy on the two chain tables, leaf policies on every partition
with grants on the parent only, ISO-13's own central-plane migration creating the check functions, the
two platform transaction mints at read committed with their brands and SCP-04's extension admitting them,
`acrossTenants` taking the platform read transaction under ISO-03's extension with the marker retired,
the second overload of `backoffice.table` looking names up in ISO-01's registry, the four new subjects of
`check-rls-scope-choke.mjs`, and `guard.rls_guc_name` comparing each relation's policies, its leaves and
the plane functions with the renderer's output. ISO-14 lands with ISO-01's extension, before the renderer
that is a `Record` over its meanings, and ISO-15's owner read lands with its flag and
`backstop_owner.spec.ts`, reading every serving connection. The review measured why the door cannot wait:
under the default policy alone, every read that carries no single tenant's claim returns zero rows, so a
host with one sweep would decline the backstop on its first boot
(`_evidence/review-2026-09-16/engine/RESULT.txt`, section O). The same change lands the engine half of
`13-audit-worm.md`'s WRM-11, with `IMMUTABLE_TABLES` moved ahead of WRM-05's reader: the runtime role's
write privileges on the two chain tables revoked explicitly, their append functions, the ledger writer's
definer tail read and chained append, since that writer already chains, their role-scoped insert policies,
the owner-scoped `FOR SELECT` policy the definer tail read needs so `FORCE` does not blind it (panel 3,
advocate-1), and the
boot check on privileges, because the default policy otherwise refuses every audit row written outside
its own tenant's claim from the first boot (section A of the same run). The wave's acceptance gains the
five fault-injection specs `18-testing.md` section 6 places here: `backstop_owner.spec.ts`,
`platform_read_engine.spec.ts`, `nullable_tenant_column.spec.ts`, `audit_append_engine.spec.ts` and
`platform_session_engine.spec.ts`.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 8 and roadmap steps 2 and 4) **and
by the step 0c probe of 2026-09-15.** Two more items are this wave's acceptance beside `06-isolation.md`
section 5. The emit fixture: the class that marks a per-tenant backoffice model is compiled under sol's
exact `compilerOptions`, and the emitted JavaScript for it and for a model extending it carries none of
ISO-02's eighteen narrowed names as an own static, which `check-emitted-statics.mjs` asserts over the
wave's build output and which its `--self-test` shows going red on the `declare`-less twin; the reason
is ISO-02's emit mutant, **Observed** in step 0c, where dropping `declare` leaves `tsc` green and makes
every query through the model throw, the sanctioned route included. The derivation spec:
`lucid_static_surface.spec.ts` classifies every own property of the installed `BaseModel` and every key
of `LucidModel` as narrowed, allowlisted with a reason, or a function intrinsic, and is red on a name in
none of the three, so a static a later Lucid adds is a failing spec in this wave's suite rather than a
callable hole. Roadmap step 2 names the same emit fixture for wave 2, where the base classes move; it is
one file, green there trivially until this wave writes the first `declare static` line, which is when
it starts measuring anything.

### Wave 5: the platform

`10-platform.md`, PLT-01 then PLT-02, with PLT-03 as PLT-01's acceptance test. Rewrites the 21 specs that call
`pluginScope.run`, and discipline rule 9 applies to every one of them.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 28). Lifecycle hooks and request
macros route through sol's invoker in this wave, which is what turns `10-platform.md` section 1's
withdrawn sentence about every plugin callback back into a true one. `HookRegistry.run` invokes each
hook through the invoker with a deadline, a signal and the registration label of the plugin that
supplied it, closing F26. A request macro's `spec.resolve` runs through the invoker, and the
in-flight promise is memoised before the `await` rather than the value after it, closing the
bounded-execution half of F81 and, in the same function, its double-execution half. CTR-05's seam
type is then on the path those two families take, which is the reachability its guard field rests on
after the correction. Middleware and capability callbacks, the two other seams the F81 row names as
unbounded, are not routed here and stay named as residue.

### Wave 6: the dependency contracts

`12-contracts.md`. Tracer, cache, queue and breaker behind sol's own interfaces, `dependencies: {}`,
and `luxon` as a required peer with the permanent argument recorded beside the declaration.

Lands after wave 2 because it changes what the goldens contain, and the goldens have to exist first
for that change to be visible. Lands before wave 10 because the six satellites are written against
whatever sol publishes.

The tracer decision from the audit's step 0b (`AUDIT-2026-09-14.md`, finding 10; `12-contracts.md`
CTR-02) applies in this wave: `TenantTracer` publishes on `node:diagnostics_channel` through a closed
`SOL_TRACE_CHANNELS` array, no file in sol imports `@opentelemetry/api`, the golden this wave
regenerates is checked for that identifier's absence, the bare-boot test runs with no OpenTelemetry
package installed at all, and the span-reaches-exporter spec installs the subscriber that bridges the
channels to the exporter, because `@adonisjs/otel` is announced to consume the channels and does not
yet. Section 6's row for this wave already reads "a golden containing no third-party identifier" and
needs no change.

### Wave 7: metering

`14-metering.md`, MTR-01 and MTR-03 together, then MTR-02, then MTR-04. MTR-06 lands **early, in wave 2**, out of order,
because every quota name minted before it is a name that silently means unlimited when misspelled,
and two satellites are about to mint several.

MTR-07 lands with MTR-06, in that same early wave 2 landing and for the same kind of reason, added by the audit
of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 24): `getUsage`'s return type is a member of the `/metering`
golden wave 2 generates, and a golden generated against `Promise<number>` freezes the ledger's one untouched
critical row as sol's specification. Finding 25 of the same audit splits MTR-06 between two owners. What lands
here is sol's half, the union with its `unknown-quota` member. The boot-time derivation of the valid quota names
from the plan definitions, and the scan that checks every name a consumer mints against them, are the quotas
satellite's work item, because `11-config-boot.md`'s CFG-03 leaves sol with no plan definitions to derive from.
That satellite has no design in this repository, so the work item is inherited by wave 10 with the satellite,
and it is named here so it is not lost between the two.

### Wave 8: audit and the chain

`13-audit-worm.md`. The audit floor stays in sol per `02-boundary.md` section 6, so this wave has no
extraction in it, and the `WormVerifyResult` change is breaking for `packages/crypto`, which already
consumes the writer.

The `scope:bypass` rename lands here, under `09-isthmus.md`'s section 7
decision 5 of 2026-09-15: `audit.scope_bypass`'s event becomes `isthmus:audit:scope:bypass`, spelled
as a literal until wave 10 derives it, and the stored `action` follows the event under that document's
decision 6. It lands in this wave rather than in wave 10 because WRM-04 rewrites `recordScopeBypass`
here, and the name it writes should be written once. **Corrected 2026-09-17**
(`HARDENING-2026-09-17-review-debt.md`): this item used to carry a one-release dual emission, a dated
alias entry and the deletion of that entry in the following release, and all three are withdrawn. The
legacy spelling had no dispatch site in the old tree, so there was nothing to carry, and the alias
would have made sol emit the legacy name as a new emission for one release.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`).
`13-audit-worm.md`'s WRM-10 lands inside WRM-02's part of this wave, beside WRM-08's breaking halves and
before WRM-03, since WRM-03 chains a table whose tenant is nullable, with its lock on the old writer's
single-key spelling until EGR-07 lands in wave 9 and `worm_chain_key.spec.ts` beside it; WRM-07's
platform member lands in WRM-07's own step, after WRM-01 and before WRM-03, the outcome array having
landed in wave 3; the audit log's half of WRM-11's writer, its definer tail read and chained append,
lands with WRM-03, the ledger's having landed in wave 4; and WRM-04's rewrite of `recordScopeBypass`
carries the dropped count its limiter used to swallow. SCP-05's audit rows, written since wave 3 through
the audit service, are chained from this wave on, and their chain starts at the migration like every
other, under `13-audit-worm.md` section 8's decision 3; the session ledger itself is not an audit table
and is not chained.

**RE-POINTED 2026-12-01 AT THE OPENING OF THE WAVE, and `13-audit-worm.md`'s section 5 carries the
reasoning for each.** Three things here are not what the paragraphs above imply. WRM-01's deletion
half travels to wave 10 with the satellites, by the user's decision of that day: the AI package's
chain is no longer the worse of the two implementations, so deleting it in this wave would delete the
better one, and what lands here is the scan with that chain as a declared row carrying its reason.
WRM-11's ledger half was placed in wave 4 and did not land there, so the clause above reading "the
ledger's having landed in wave 4" is false: `worm_ledger` has no definer function, no definer tail
read and no privilege revoke, and all three are this wave's rather than a closed wave's.
And the wave's first step is neither of those: the owner-scoped `INSERT` policy WRM-11's statement
names is rendered nowhere, so under the default install the engine refuses every append to both chain
tables, including the one sol's own append function performs as the owner, and that repair goes red
first against a real PostgreSQL before any invariant's step. This wave therefore also builds the
integration tier that can run it, because `guaranteeGlobs` returns `unit` alone,
`packages/sol/tests/@integration/` does not exist, and `runIntegrationSuite` is named in the present
tense by three carried helpers and written in no file.

### Wave 9: egress, health, background

`15-egress.md`, `16-health-doctor.md`, `17-background.md`. Three documents, one wave, because they
share no files and each is small.

`maxBytes` on the fetch options and the fifth failure kind land here, and both are additive to a
union two satellite rails compile total `Record`s against, so they are additive in form and breaking
in effect. This is the wave where the AI bundle's `05-egress.md` becomes buildable, since
`isLoopbackUrl` acquires a public home.

**Named 2026-10-01 by `DECISION-2026-10-01-cross-entry-class.md`, and owed before EGR-06 can be green.**
`15-egress.md`'s EGR-06 lands in this wave with `/commands` as its one exception, and four modules wave 2
carries into published entries throw in a bare Node process: `src/jobs/install_tenant.ts`,
`src/jobs/uninstall_tenant.ts`, `src/services/tenant_logger.ts` and `src/health/routes.ts` each import an
AdonisJS service module at their top, `@adonisjs/core/services/logger`, `/app` or `/router`, which
dereferences an application nothing booted and throws
`TypeError: Cannot read properties of undefined (reading 'booted')`, observed over the frozen package's
emitted JavaScript. So `/jobs`, `/observability` and `/health` are red the day the gate lands, seven waves
after the goldens become the specification. Either those modules reach their services lazily, which makes
their rows `rewritten`, or the gate names them as exceptions with a reason each, and the choice is this
wave's.

The health decision from the audit's step 0b (`16-health-doctor.md` section 7, decision 4) applies in
this wave: the check registry and runner are the framework's `HealthChecks` from `@adonisjs/core/health`,
sol keeps the readiness derivation whose closed status array carries `unconfigured`, HLT-01's spec
deletion lands in its own commit as before, and the two losses that decision names, per-check
criticality and per-check timeouts, are decided here against the golden rather than in the design.
The secrets decision (`15-egress.md` section 7, decision 8) needs no work in this wave: the envelope
stays and its review date is 2027-03-15.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 27). The ceiling lands in the
transport's data loop, not at the caller: `maxBytes` is required on the options and is counted where
the pinned transport reads its chunks, destroying the socket past the ceiling, with `readBounded` and
its scan as the second layer, as EGR-01 now states. So "additive in form" above is no longer true of
`maxBytes`; a required option breaks every caller, and EGR-01's verdict says so. The wave also carries
the four escapes from the failure taxonomy that the ledger anchors and `15-egress.md` section 1 names
open, F38, F97, F99 and F117, as items rather than inheritances. Whether F117's "the server answered
and said no" becomes a member of the union is decided before EGR-02's fifth member lands, because a
member added after the two total records compile turns them red a second time.

### Wave 10: the six satellites

`metrics`, `webhooks`, `branding`, `feature-flags`, `impersonation`, `compliance`, plus the `quotas`
engine as a seventh package.

Ordered by containment, following the extraction plan's own batching, which was right: metrics,
feature flags and branding first because they are self-contained and validate the recipe including
the first guard migration; webhooks and quotas next, with `billing.requires: ["quotas"]` resolved
against an external package and a spec that installs billing without quotas and checks the message;
impersonation and compliance last.

Audit is not in this list, and `02-boundary.md` section 6 says why.

**Added 2026-10-01 by `DECISION-2026-10-01-cross-entry-class.md`.** `03-abi.md`'s ABI-08 judges a package
only when it commits an owner map held against a layout table, and a package without one keeps
`ae-forgotten-export` in its report under ABI-02. So each satellite this wave lands, and each package wave
11 carries, either has no cross-entry reference and needs neither, or gains its `entry-directories.json`
and the layout table its design names in the commit that lands it, before its first golden.

**Added 2026-12-06, and it changes what this wave's first commit is.** The paragraphs above describe
a wave that starts from nothing, and it does not. Measured before any row moved: the three minimal
satellites of 2026-11-11 already answer seven of the 62 `departs` rows, `src/events/tenant_anonymized.ts`,
`src/services/compliance/compliance_report_service.ts`, `src/services/compliance/types.ts`,
`src/services/metrics_service.ts`, `src/services/metrics_validation.ts`, `src/services/quota/keys.ts`
and `src/services/quota_service.ts`, and until that date nothing anywhere recorded that they do.
`CARRY-MANIFEST.md` reads `departs` for all 62 and its verdicts never move again by design, which is
the right rule for the kernel's carry and leaves this wave with no instrument of its own: a row that
had moved read exactly like a row that had not. That is the pattern section A of
`WAVE-9-2026-12-05-the-egress-floor.md` found six times in sixteen invariants, reaching the wave its
own section G predicted it would, and the rule it gives is the one this wave runs on. Verify the tree
before carrying anything, and expect the gap to be the mechanism rather than the behaviour.

**Added 2026-12-06 by `DECISION-2026-12-06-satellite-layout.md`, and it is the second commit of this
wave rather than a row.** The paragraphs above order the packages and say nothing about where a file
lands inside one, which the kernel's carry could leave to `24-layout.md` and this wave cannot: a
frozen path moves to another package AND to another path within it, so the destination is a decision
per row in the way the user's decision of 2026-09-22 already settled for sol. That record decides all
62 rows as five placement rules under three decisions taken that day, and the rules are enforced by
rule 9 of `scripts/check-satellite-carried-diff.mjs`, which derives a destination rather than reading
one off the row. The paragraph above about `entry-directories.json` is NOT discharged by it and
remains due at the first new entry: ABI-08's layout table says which directory an entry owns, and
that record's says where a file goes.

So this wave's first commit is the instrument and not a row. `design/sol-build/satellite-carry-ledger.json`
carries one row per departing file and `scripts/check-satellite-carried-diff.mjs` holds it, with the
ordering argued where it is written: the kernel's carry landed its 279 files and its gate two commits
later, and in between a closing round rewrote a carried security guard so that `isSafeIdentifier`
accepted any string with every gate green. The ledger has a fourth verdict neither other carry needed,
`reimplemented`, because a body a hand wrote beside the frozen file is not a body an apply tool carried
and recording a hand-typed reversal for it would prove only that its author was consistent with
itself, which is `design/ai-rebuild/ai-carry-apply.mjs`'s own argument about the three rows it refused
to put in its ledger. The pending count is a ceiling in the gate's source that each landing commit
lowers, so it reaches zero exactly when this wave is done.

### Wave 11: the consumer migration

`04-crosswalk.md`'s ordering: `admin` first, then `benchmarks` and `satellite-template`, then
`crypto`, then the six satellites' own consumers, then `ai` and the two demo applications.

The rule is that `build-crosswalk.mjs` regenerates after every step and its unplaced count stays
zero. **Re-pointed 2026-09-19, and this rule measured nothing.** Run in a tree with no `packages`
directory at all it prints 157 symbols, 579 sites, thirteen packages and zero unplaced, because it
reads two committed JSON files and never the tree
(`_evidence/greenfield-2026-09-19/g1_crosswalk_reads_frozen_evidence.txt`). The unplaced count is a
completeness check on a hand-written placement map, which is worth keeping and is not migration
progress. The rule that measures progress is `abi-demand.mjs` re-run over this root's declared
workspaces after each step, which is wave 12's first condition promoted to this wave's rule; its four
hard-coded roots are re-pointed in wave 1. This wave also carries each workspace across from the
frozen tree and re-points it in the same commit, rather than editing a package already here.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). Two consumers
change shape here and not only imports. `admin` opens an operator session for its reads and its
mutations, its `resolveAdminActor` becomes sol's `platform.resolveOperator`, and a mutation stops being
recorded with a null actor. `reporting`, one of the nine satellites that declare a `lasagnaSatellite`
block (`_evidence/MEASUREMENTS.md:190`) and the existing home of cross-tenant analytics, reads through a
session's platform read transaction instead of `db.connection(backofficeConnectionName)`, declares
`reporting:read` by augmentation, and carries the four requirements `02-boundary.md` section 12's
decision 4 records, one of which, seconds-scale freshness, is new work rather than a migration. The
validated report proposed an eighth satellite and a wave of its own for analytics; neither is needed,
since the satellite exists.

### Wave 12: the retirement

**Re-pointed 2026-09-19.** Nothing is deleted, because nothing of core is ever in this tree. The old
monorepo is declared retired at `e861abd` when, and only when, all four hold:

1. `abi-demand.mjs`, with its roots re-pointed at this root's declared workspaces, reports a non-empty
   corpus and zero import sites in it resolving to `@adonisjs-lasagna/saas-tenancy`. The non-empty half
   is the re-point: a corpus of zero files also reports zero sites.
2. `build-bundle-impact.mjs` reports zero non-ambiguous mentions in the three design bundles, and the
   six ambiguous names have been read by a person.
3. The demo applications' end-to-end suites pass against sol, including the 263-test rental suite.
   **This condition names no suite that can be run here** until section J of
   `DECISION-2026-09-19-greenfield-execution.md` places `examples/api` and `apps/rental`.
4. `test:fault` runs green against sol.

The retirement is one commit in this tree, and it records the four conditions' evidence beside the
declaration. It removes nothing anywhere, which is weaker than a deletion and is said so plainly: no
gate in this repository can prove the frozen tree stopped being used.

## 4. The orderings that may not be reversed

Eight, each argued in its own document and collected here because a wave plan is where they get lost.
**Extended 2026-09-16** by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`): eleven, rows 9
to 11 below. **Twelve since 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`), **thirteen since
2026-09-18** (`DECISION-2026-09-18-mint-and-read.md`) and **fourteen the same day**
(`DECISION-2026-09-18-referential-integrity.md`). That the count read "eleven" over a table of
twelve rows for a day is the second half of this note and the reason it now names every pass: row 12 was
added without its count, no gate reaches a number in a numbered document, and the drift was found by
grepping the old count rather than by a run.

**Re-pointed 2026-09-19, and none of the fourteen is reversed.** Eleven survive with their subject
renamed from a sibling workspace to a carried one. Row 7 splits, because the nine satellites carried
across were each written at `e861abd` against an optional backstop and so have already missed it, and
each one's migrations, sweeps and tests are re-read against the default in the commit that carries it.
Rows 11 to 14 name the example and rental applications as the hosts that need the role bootstrap: that
subject becomes the fixture application wave 2 carries, and every carried satellite's integration tier,
all of which connect as one role today. `DECISION-2026-09-19-greenfield-execution.md` section G carries
the row-by-row reading.

| # | Ordering | Why reversing it is worse than slow |
|---|---|---|
| 1 | The instrument before any surface it measures | Wave 2 generates nineteen goldens. Without wave 0, there is no baseline and no way to tell an inherited leak from a new one. Two independent passes reached this ordering separately. |
| 2 | LIF-01 before LIF-02 | LIF-02 forces ten background sites to invent a transport mapping in one commit, under exactly the pressure that produced the gap. |
| 3 | ISO-01 before ISO-02 | `forTenant` needs the tenant column and the exempt set. Without ISO-01 that is eighteen guesses in the commit that breaks 117 sites. |
| 4 | PLT-01 before PLT-02 | Enforcing permissions against the inert predicate produces an inert enforcement that tests green, which is worse than the current state because it looks closed. |
| 5 | MTR-01 with MTR-03 | They touch the same nine sites. Split, the migration happens twice, and the intermediate state is the exact shape being removed. |
| 6 | MTR-06 before any new quota name | A misspelled name silently means unlimited. Two satellites are about to add names, and every one added before MTR-06 is a permanent trap. |
| 7 | The RLS default before the six satellites write their first backoffice migration | A satellite written against an optional backstop will assume it is absent, and write its policies, its sweeps and its tests on that assumption; once six of them have, the default is a breaking change to six packages instead of a wave item in one. `06-isolation.md`'s ISO-09 carries the default and section 4 of that document the argument. |
| 8 | The scope brand before `forTenant` and before `scope.transaction` | Both take it. Landing either first means inventing the brand in the wrong module and migrating it later, which `08-scope.md`'s section 4 already forbids for SCP-01, and a `forTenant` that accepts an unbranded client for one wave is the explicit-client route reopened under a new name. Added by the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, section O). |
| 9 | The platform read clause in the same change as the default backstop, never after it | Under the default policy alone every read that carries no single tenant's claim returns zero rows, observed; a host with one legitimate sweep meets that on its first boot and sets `acknowledgeNoBackofficeBackstop` to get the sweep back, and once hosts have, the default is the exception and re-enabling it is a breaking change to each of them. `06-isolation.md`'s ISO-13 carries the door and its section 4 the argument. Added 2026-09-16 by the cross-tenant review. |
| 10 | The session ledger before the platform read clause | ISO-13's check functions read the relations `08-scope.md`'s SCP-05 migration creates; a check function shipped first reads a relation that does not exist, and every platform read fails at the engine for a reason nobody designed. Added 2026-09-16 by the cross-tenant review, and corrected the same day, twice, as the functions' home settled on ISO-13's own migration. |
| 11 | The provisioning connection before sol's first migration on a host, and the owner read with the default backstop | Once sol's migrations have run as the role the application connects as, that role owns the ledger, the functions and the chain tables, and every privilege `06-isolation.md`'s ISO-15 and `13-audit-worm.md`'s WRM-11 revoke is void; moving ownership afterwards is a reassignment per object on every host, done by hand. So wave 3's migration already runs on the provisioning connection, and the read that refuses a runtime role owning or bypassing the backstop lands with the backstop in wave 4, where the flag it names ships. ISO-15 carries the read and its section 4 the argument. Added 2026-09-16 by the cross-tenant review, and corrected the same day after its second panel. **Extended 2026-09-17 by the third panel**: wave 3 also reads, with `pg_has_role`, that the provisioning role is disjoint from every serving role, so on a default host the ledger is born under a non-serving owner rather than the runtime role, which the full owner read cannot correct until wave 4; a host whose reference apps connect as one superuser role, such as the example and rental apps, is refused at wave 4 until it splits the provisioning role from the serving one, and that split is the wave-4 work the migration path names (panel 3, advocate-6). |
| 12 | The chain owner split before the chain tables exist on a host, and no flag after | Since 2026-09-17 `13-audit-worm.md`'s WRM-11 and `06-isolation.md`'s ISO-15 refuse a boot whose serving role owns a member of `IMMUTABLE_TABLES`, the SCP-05 ledger or its closures, with no flag to name, so the split is not a posture a host can decline and not one it can postpone. The order matters because the split is cheap before the tables exist and is a per-object reassignment afterwards: a provisioning role that is not a superuser, carrying `CREATEROLE` and `CREATE` on the database, creates the owner, creates the tables and the definer functions under it, grants the runtime role `EXECUTE` and `SELECT` and revokes its DML, all of it observed with no superuser at any step (`_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt`, E2-P1 to E2-P13). **Corrected the same day by that pass's closing round, and the correction is the whole of the ordering.** The measurement above provisioned from scratch, with the provisioning role created by the run's superuser, so it never exercised the path an already-deployed host takes, and on that path the split's first step is not the host's to perform. On PostgreSQL 16 and later the creator of a role becomes a member of it with admin option, and the grantor of that automatic grant is the cluster's bootstrap superuser: so a host whose only credential is its serving role, which is every host built the way the old tree builds one, becomes transitively a member of the chain owner by creating the provisioning role, ISO-15's transitive membership read then names it, and the serving role cannot revoke the automatic grant because revoking it needs `GRANTED BY` that superuser. Reassignment is refused for the same reason: `ALTER TABLE ... OWNER TO` requires the ability to act as both the old owner and the new one, and the provisioning role is a member of the new one only. So the ordering is: **one bootstrap action by a role that is not the serving role**, before sol's first migration on a new host and before the upgrade on an existing one, which creates the provisioning role and the chain owner, leaves the serving role a member of neither, and on an existing host reassigns every object sol already owns. A host that cannot arrange that sets `isolation.acknowledgeServingRoleOwnsAuditChain` and is listed by the doctor rather than not booting, which is `06-isolation.md`'s decision 13 as it now stands. The example and rental applications, which connect as one role, need that bootstrap before wave 4. Beside it, and in the same ordering because it has the same shape, `sol:audit:harden` runs before WRM-05's trigger-shape refusal lands: the refusal is on a state only the chain owner can change, and a host that already published the chain-table stubs never receives a regenerated one, so the command is the artefact that makes the refusal reachable and `isolation.acknowledgeUnhardenedAuditTriggers` is what a host sets until it has run it. Added 2026-09-17 by the hardening pass (`HARDENING-2026-09-17-review-debt.md`). |
| 13 | The designated set seeded before `06-isolation.md`'s ISO-13 clause reads it | Since 2026-09-18 ISO-13 admits a read across tenants only on a connection whose `session_user` the host designated, and the set it reads is a relation. Shipped empty, that clause refuses every cross-tenant read on every host, with no flag to set and nothing a host can do but downgrade: observed, with the relation empty, on both the serving and the designated connection (`_evidence/decision-10-2026-09-18/engine/f2_designated_set.txt`, F2-U1). The migration that creates the relation seeds it in the same migration and not in a later one, by opening each connection the application serves with and asking the engine `SELECT session_user`, one row per distinct answer, so the boot after the upgrade reproduces the posture of the boot before it (F2-U2). Seeding from the name the configuration carries instead was refuted by this pass's own closing round: an application authenticating through a connection string, a `PGUSER`, a pooler or a second credential for its jobs is seeded with a name matching no backend, boots clean and refuses every cross-tenant read at its first sweep (`_evidence/decision-10-2026-09-18/engine/f6_round_findings.txt`, F6-N1 to F6-N4). Narrowing afterwards is five steps and not two, and the order matters: create the designated role through ordering 12's bootstrap, grant it the shared plane, designate it, deploy the process that connects as it, and only then withdraw the old row, because a withdrawal takes effect at the next statement of a connection already open (F2-U4) and one performed before the deploy takes every cross-tenant read down in between. Reversing this is the shape that produced four of the six blocking findings of the closing round of 2026-09-17, a refusal on a state a real host cannot leave. Added 2026-09-18 by the decision-10 panel (`DECISION-2026-09-18-mint-and-read.md`). |
| 14 | `06-isolation.md`'s ISO-17 before a satellite's first per-tenant reference, and its repair staged before its refusal | A reference that names a parent by id alone is one line to write and a data question to repair: the constraint cannot be added at all while a row already crosses, `23503`, and the engine's own staged form is what makes the refusal reachable, `NOT VALID` to add it over the same data, still refusing the next crossing row, then `VALIDATE` after the host has repaired (observed, `_evidence/decision-17-2026-09-18/engine/g3_edges_and_staging.txt`, G3-L2 to G3-L7). So the order is: the derivation lands in wave 4, a satellite's per-tenant relations are written with the tenant column in their references from that wave on, and an existing host stages the constraint before the boot read refuses it. The staged migration is three steps and not two, which this pass's closing round measured: build the parent's unique index, add the composite reference `NOT VALID`, and DROP the old single-column reference, which the derivation keeps refusing until it is gone and which takes `ACCESS EXCLUSIVE` on both relations. A plain unique index is enough for a reference to name, so `CREATE UNIQUE INDEX CONCURRENTLY` needs no `ADD CONSTRAINT ... USING INDEX` after it; a cancelled concurrent build leaves an invalid index whose retry fails `42P07` and whose repair is a `DROP INDEX`; and the migration sets `lock_timeout` and retries, because one long reader in front of a three-millisecond exclusive step holds every statement behind it. The `NOT VALID` step is not the free one either: it takes a `ShareRowExclusiveLock` on the PARENT as well as on the relation being altered, so tenants writing the parent meet `55P03` for its duration, which is a second live relation the migration does not name (observed, `_evidence/decision-17-2026-09-18/engine/g8_closing_round.txt`, G8-II3 and G8-II4). The parent's `UNIQUE (tenant_column, id)` is the part that costs most: built inside `ALTER TABLE` it holds `ACCESS EXCLUSIVE` for the whole build, and a host that cannot take that outage builds it with `CREATE UNIQUE INDEX CONCURRENTLY` and attaches it with `ADD CONSTRAINT ... USING INDEX`, which needs a migration that does not run inside a transaction and is the reason this ordering names the migration's shape and not only its place. Reversing it, refusing before the staged path is documented, is the shape that produced four of the six blocking findings of the closing round of 2026-09-17. Added 2026-09-18 by the referential-integrity pass (`DECISION-2026-09-18-referential-integrity.md`). |

## 5. Cadence, and what to run when

Per item: the package's unit suite, `npm run gate -- sol`, `npm run check`, and the api-extractor
golden when the public surface moved.

Per wave: `npm run build:all && npm run typecheck`, `npm run lint`,
`node scripts/check-docs-code.mjs`, `node scripts/check-api-report.mjs`, `npm run knip:deps`.

Per wave with a behaviour change (3, 4, 5, 7, 8, 9, and since the audit of 2026-09-14 also 2, which
carries the three adapter routing fixes and CFG-05's refusal as declared exceptions to "no behaviour
change"): `npm run test:integration`, then
`cd examples/api && npx tsx ace.ts backoffice:setup && npx tsx ace.ts test e2e`.

**Re-pointed 2026-09-19.** Every script named in this section is built or carried by wave 1, and
until it is, no wave is gated by any of them. The second half of the behaviour-change line names an
application this tree does not contain: it becomes the fixture application wave 2 carries, booted
through its own `backoffice:setup`, and the example and rental applications return to this line only
if section J of `DECISION-2026-09-19-greenfield-execution.md` places them here. The per-wave line's
`node scripts/check-docs-code.mjs` presumes a `docs/` tree that wave 1 creates one row of.
**Corrected 2026-09-20 by wave 1**, which carried that script and ran it: the sentence went on to
say it would be "green over one row until there is prose to check", and it is not. The script
refuses, by design, when no fence imports `@adonisjs-lasagna/*`, in its own words "a broken
extractor, not a clean docs tree", and at `0.0.0` sol publishes one provider subpath and nothing a
fence can import. The refusal is right and weakening it would be closing a red gate by pruning its
corpus, so the script is carried, is listed in `scripts/check.mjs`'s register as deferred to wave 2,
and enters this line in the wave that gives it a surface to compile against.

Before wave 12: `npm run test:fault`.

**Environment notes, all previously paid for.** The `check` scans read lines, so run them after the
formatter. `git commit -m` with a PowerShell here-string does not commit; use `-F`. Run core's and a
satellite's suites in separate commands on Windows. The AI package's integration and chaos tiers drop
`backoffice` tables from the shared demo database, so re-run `backoffice:setup` after any table churn
or every route answers 503. Port 3333 is held by another project on this machine and AdonisJS falls
back to a random port silently, so read the banner.

## 6. What each wave leaves reviewable

Every wave ends with the repo green and something a person can look at.

| Wave | The artefact |
|---|---|
| 0 | Core's golden count goes from 4 to 20, and the first diff shows what sixteen entry points were publishing unwatched. |
| 1 | `packages/sol` builds, its suite runs, and `npm run check` passes with a package that does nothing. |
| 2 | Nineteen goldens. This is sol's specification and the largest single reviewable artefact in the programme. The cell read seventeen until 2026-09-24: the correction of 2026-09-21 reached this wave's body and not this table, and the number no gate reads is the one that stayed wrong. `build-carry-manifest.mjs` reads the set out of `03-abi.md` section 3 and its `ENTRY_FLOOR` is 19. |
| 3 | A job refusing a suspended tenant, with the Isthmus event. Extended 2026-09-16 by the cross-tenant review: an operator session refused for want of an authorizer. |
| 4 | 117 call sites carrying an explicit tenant, and a compile error where one is missing. Extended by the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, findings 1 and 8) on 2026-09-15: the backoffice backstop installed by default on a fresh host, a boot refusal on the host that declined it without the flag, and `check-emitted-statics.mjs` green over the wave's build output with its `--self-test` red on the `declare`-less twin. Extended 2026-09-16 by the cross-tenant review: a sweep reading every tenant inside a platform session and zero rows outside one, against a real PostgreSQL, an audit row with no tenant written through its append function on the same default host, and a boot refused because the application connects as the role that owns the session ledger. |
| 5 | The plugin doctor reporting red on a configuration it reports green on today. |
| 6 | `dependencies: {}` and a golden containing no third-party identifier. |
| 7 | `settle` returning a verdict, and the AI package's hand-rolled validator deleted. |
| 8 | One hash chain with a bounded verdict, consumed by crypto and audit. **Corrected 2026-12-01**: there is no `packages/crypto` in this repository, so the consumer is sol's own audit service, and the second half of the artefact is the first integration tier this tree has ever had, with the engine refusing an append before the wave's first commit and admitting it after. Extended 2026-09-16 by the cross-tenant review: a platform row and a tenant row each at `seq` 1 of their own chains, where the old constraint admitted two rows at one position. |
| 9 | The AI bundle's `05-egress.md` fix compiling for the first time. |
| 10 | Six satellites, and a `/services` entry point that no longer exists to shrink. |
| 11 | `abi-demand.mjs` reporting zero legacy imports. Extended 2026-09-16 by the cross-tenant review: every admin read and every report run leaving a platform session row, and no raw `db.connection` to the shared plane left in `reporting`. |
| 12 | The commit that deletes 35,447 lines. |

## 7. Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | A host loads sol and the frozen core in one process while its packages are carried across | medium | **critical** | Section 2's one-sided boot assertion in sol, landed in wave 1, evaluated on every boot whatever the install order. Re-pointed 2026-09-19: the mirror assertion in core is retired with the frozen tree, so the case sol cannot name is a host that installs core into an application already running sol and never boots sol again |
| R2 | ISO-02's mechanism does not survive Lucid's decorator machinery | medium | high | `19-verification.md`'s first item compiles a scratch model under sol's exact `compilerOptions` before wave 4 is planned. **Performed by the roadmap's step 0c on 2026-09-15**: eighteen `declare static <name>: never` on a class extending the real `BaseModel` of `@adonisjs/lucid` 22.4.2 compile under sol's flags, emit nothing and leave the runtime untouched, so the mechanism survives. Two amendments are recorded in `06-isolation.md`'s ISO-02 from the same run: the narrowing is type-level, with the adapter's seals as the runtime backstop for callers `tsc` never sees, and the per-name list is closed by a spec rather than by the compiler, because the twin without `declare` compiles identically and throws on every query, which is why wave 4 carries the emit scan |
| R3 | PLT-01 cannot thread a capability through `executeExtension` without changing its published signature | medium | high | Read it before wave 5 is planned; if it breaks, it becomes a crosswalk row rather than a surprise. **Resolved by the roadmap's step 0c on 2026-09-15**, by compile rather than by reading: a variant that mints the capability inside the closure the invoker already takes compiles with zero errors against the old core's `execute_extension.ts:69-72` imported unchanged, so no signature change is needed and no crosswalk row is forced by the machinery. PLT-01 and CTR-05 are two tokens in one statement at `authorizer_registry.ts:147` on two exports subpaths, `./plugin` and `./services`, so they are one break only if `12-contracts.md` section 8 decision 5 is taken as one object, which `10-platform.md` section 6 now records |
| R4 | A package is carried across before wave 4's shape is final and has to be read a second time | high | medium | Wave 4 lands before the first carry, and every carried consumer is written against its shape in the one read that brings it here. Re-pointed 2026-09-19: the collision is no longer two waves editing one file, because wave 11 is what creates the file |
| R5 | A guard disappears in wave 10 and nobody notices | medium | high | The counting spec, 23 before and 23 after, distributed across sol and six satellites |
| R6 | The two waiting bundles are executed against a surface that moved | medium | high | `04-crosswalk.md`'s XWK-03 gate, and the ordering in its section 9 item 1 |
| R7 | Coverage falls because the best-covered code left | high | medium | The aggregate lcov floor never moves; each package meets its own measured floor; no threshold is lowered in the whole programme |
| R8 | Sol's suite is core's suite carried across, so it tests the old guarantees | high | medium | Discipline rule 9 on every rewritten spec, `19-verification.md`'s corpus, and, since 2026-09-19, the byte-identical carry whose recorded cross-repository diff makes a changed spec visible, because a carry produces additions and no renames and the anomaly signal this row relied on does not exist without it |
| R9 | The demo database loses backoffice tables during wave 10 | high | low | Re-run `backoffice:setup` after each batch |

R8 deserves a note rather than a row. Wave 2 moves 335 specs, and every one of them can be adjusted
with the sentence "updated to reflect sol's behaviour". That sentence is available on every spec in
the programme and it is true often enough to be plausible. The mutant corpus is the only mechanism
that distinguishes a legitimate rewrite from a quiet retreat, which is why `19-verification.md` is
not optional and why discipline rule 8 makes a mutant the fifth step of adding a guard.

## 8. The honesty bound

- **The wave count is a plan, not an estimate.** No duration is given anywhere in this document,
  because none was measured and a fabricated one would be `feedback_plan_depth_expectations`'s
  "numbers that look measured".
- **Waves 5, 8 and 9 are planned against documents not yet written.** `12`, `13`, `15`, `16` and `17`
  are pending, so their internal orderings may add a seventh irreversible constraint. **Stale since
  the bundle completed, corrected 2026-09-15:** all five documents exist, and the audit's step 0b
  added the seventh and eighth orderings to section 4 from `06-isolation.md` and `08-scope.md` rather
  than from those five; the bullet is kept because it was the honest bound of the day it was written.
- **The claim that building fresh deletes the extraction wave is a judgement**, not a measurement. It
  assumes the six departing features can be written into satellites without first existing in sol,
  which is true for their code and not obviously true for their migrations: a host that already ran
  core's `create_tenant_metrics_table` needs the metrics satellite to recognise the legacy
  un-namespaced ledger name. `filterAlreadyPublished` already handles exactly that, which is why this
  is a judgement rather than a gap, and it is the first thing to check in wave 10.
- **Nothing here was run.** No wave was rehearsed, no gate was executed, and the four deletion
  conditions in section 3 are conditions rather than observations.
