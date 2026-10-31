# 22 The manifest and the configure kit: the surface this bundle's index promised and never wrote

Eight of the twenty-nine open demands land here, more than on any other surface and more than a
quarter of everything still unrouted. They land here and not on `10-platform.md`, and the reason that
sentence has to be written down is the reason this document exists.

## 0. Why this document exists, and why it is numbered 22

`README.md` section 4 says `10-platform.md` carries "the manifest and the configure kit". The claim is
false, and it is false in the exact shape this bundle was assembled to eliminate: a control documented
as covering a surface it does not cover.

**Verified here, by grep over `design/sol-build/`.** The strings `migrationCapabilities`,
`formerPackageNames`, `resolveMigrationStubs`, `satelliteMigrationDirs`, `isStubPublished` and
`tenant_migrations` appear in no topic document of this bundle, only in the ledger
`21-demand-coverage.md`, in `demand-coverage.map.json`, and in the generated tables.
`SatelliteManifest` and `publishSatellite` appear additionally in `build-crosswalk.mjs`'s hand-written
`MAP`, which is a placement decision and not a design.

**The phrase "configure kit" appears four times in this bundle's markdown, and an earlier draft of
this section reported two.** The correction matters because both misses are load-bearing here.
`00-foundation.md:78` is the section 3 baseline ledger row for the satellite ABI, listing "`sdk/`,
manifest, contract versions, configure kit, migration alias map" among the controls that "carry
across to sol substantially unchanged", with the rule that "any document proposing to redesign one of
them owes an argument that names the defect". Section 2 below is that argument, and it names six
defects. `03-abi.md:73` is the entry-point table row placing the configure kit inside `/sdk` at 71
import sites, which is the row MFT-07 amends rather than creates. The other two hits are
`21-demand-coverage.md:69` and `README.md:70`, both of which are the claim this section is about.
Separately, `configure_kit.ts` as a filename appears twice: `00-foundation.md:173` names it among the
nine `src/sdk/` files outside the strict lint scope, and `04-crosswalk.md:17` cites
`buildMigrationAliasMap` as a rename precedent. Neither of those is this surface, and
`10-platform.md`'s body is the plugin containment chain and nothing else.

The second consequence is worse than the first. That eight demands had no owner was already recorded
in writing by `21-demand-coverage.md` section 2b. But **`10-platform.md`'s own honesty bound does not
declare the omission**: its section 6 covers link one's observation status, the severity judgement, PLT-01
not being compiled, and native addons, and says nothing about the manifest. A reader checking that
document the way `00-foundation.md` section 7 asks would find nothing missing. This bundle therefore
carries, in its front door and in one document's own bound, the R4 shape it exists to delete.

**The number 22 is arrival order, not reading order, and the choice is a cost argument and not a risk
argument.** The natural place is beside `10-platform.md`. Inserting there renumbers eleven documents
and roughly ninety cross-references. An earlier draft of this section argued that such a renumber
"would have been invisible to every gate", and **that claim was false against a gate committed in this
tree**. `build-invariants.mjs`'s `DEFER` regex does indeed match the shape `\d\d-[a-z-]+\.md` without
opening the file, which is where the claim came from. But `build-demand-coverage.mjs` resolves every
`<doc>#<ID>` reference in `demand-coverage.map.json` against the invariants the bundle actually
contains and pushes `demand <key>: names invariant <ref>, which the bundle does not contain` with a
non-zero exit. The map carries forty-three such references, thirty-four of them into documents 11
through 21, which is exactly the range the insertion renumbers. That renumber turns a committed gate
red on its first run.

So the honest statement is narrower and it survives. No committed gate resolves a reference written in
**prose** between documents, and `check-crossrefs.mjs`, written in this tree alongside this document,
is what changes that. The map's `<doc>#<ID>` references were already gated. A renumber is therefore
partly invisible and partly caught, which makes it ninety mechanical edits under two gates rather than
a silent hazard. Appending remains the right call, and the reason is cost alone. The risk half of the
old argument is withdrawn rather than softened, because a document that keeps a premise it has
measured false is doing the thing this bundle is about.

## 1. What already ships

More than the ledger's eight `absent` and `is wrong` statuses suggest, and one part of it is the best
precedent in the repository for what this document asks for.

- **`SatelliteManifest`** with `migrations` and `perTenantMigrations` at `sdk/manifest.ts:14`, read by
  `readSatelliteManifest` at `manifest.ts:319`, which validates the third-party `lasagnaSatellite`
  block a host's `package.json` carries. `CROSSWALK.md:43` records it as a published `/sdk` value with
  nine consumers, which section 3 treats as a fact about the surface rather than an implementation
  detail.
- **`buildMigrationAliasMap`**, fail-closed fleet-wide on a duplicate or chained alias: it refuses the
  whole map rather than skipping the bad row. `00-foundation.md` names it one of the four guards whose
  shape sol generalises.
- **`filterAlreadyPublished`**, which already recognises the legacy un-namespaced stub form. The idea
  that a thing can exist under two names during a transition is implemented once, correctly, for one
  case.
- **`resolveMigrationStubs`** at `configure.ts:174-187` with `SATELLITE_BUNDLES` and `OPT_IN_BUNDLES`
  at `configure.ts:88-187`. **This is the precedent that matters**: core already knows how to select
  which stubs to publish from a declared capability set. It knows it for its own bundles, internally.
  This line said "in a map sol empties when the six satellites leave" until 2026-09-29, and the maps are
  not emptied: `audit` stays in `SATELLITE_BUNDLES` and all three keys of `OPT_IN_BUNDLES` stay, so the
  selector still decides four of the ten templates sol ships, the audit table among them.
- **`check-migration-order.mjs`**, which ships `--self-test`, `ordinalProblems` and `orderProblems`.
  The guard is well built; section 2 is about the set it runs over, not what it does with that set.
- **`publishSatellite`** at `sdk/configure_kit.ts:453`, with basename-collision safety and a sorted
  publication order within one directory.

Every anchor above is a file in `packages/core` of the old repository, which sol replaces. None exists
in this tree.

## 2. The gap

Six failures, all **read** through the ledger's anchors rather than observed by this pass. The greps in
section 0 are the only observations in this document, and their subject is this repository's design
corpus.

**One: a manifest field the parser does not fold is inert whatever a satellite writes.** Core parses
`migrations` and `perTenantMigrations` and nothing else in that family, so a satellite declaring
`migrationCapabilities` declares it to a parser that drops the key. Two bundles ask for that field,
Conto's `11-migrations.md` section 2 and the AI rebuild's capability manifest, and the ledger requires
they resolve to **one** selection mechanism rather than two. The symmetrical half is worse and the
ledger states it: a field the parser does not know is never copied onto the object the publisher sees,
so silence is the whole response to a satellite that misspells a key.

**Two: the only lever a satellite has is cloning the manifest.** `packages/billing/configure.ts:78-82`
writes `{ ...manifest, migrations: 'stubs/migrations-fiscal' }` to reach a second channel. It works,
and it discards two things the publisher was doing: collision safety across channels, and any ordering
relationship between them. The satellite reached for the clone because there was nothing else to reach
for.

**Three: the per-tenant fold reads no configuration, and it has four callers.**
`sdk/configure_kit.ts:176-185`: `satelliteMigrationDirs` filters on `s.manifest.perTenantMigrations`
and nothing else. Its callers are `commands/tenant_migrate.ts:109`,
`commands/tenant_migrate_rollback.ts:107`, `services/tenant_healer.ts:260` and
`services/doctor/checks/migration_drift_check.ts:42`, all core-owned, so a satellite has no seam at
which to withhold its directory. **These four are run-time paths, not install-time paths**, which
matters to MFT-02's fail posture and is the reason the parse moves to boot. This is the demand whose
obvious fix is worse than the defect, and section 4 argues that.

**Four: `isStubPublished` answers a four-valued question with a boolean.**
`sdk/configure_kit.ts:317-321` matches `^\d+_(?:<slug>__)?<stub>\.ts$` against a single slug derived at
`:476` from `migrationSlug` at `:296`, and pushes a match onto `skipped` at `:484`. The exposure is
named in that function's own docblock at `:303-316`, a control that documented its hole and left it.
After a rename from billing to conto the single slug recognises nothing, so every stub republishes onto
a live table and the host learns about it as a `42P01` at the first money write. The ledger's warning
fixes the shape of the answer: **a widened regex is worse than the current skip**, because a skip
leaves a table alone and a false negative re-creates it.

**Five: order closure is scoped by a directory glob, and the blind spot is live.**
`scripts/check-migration-order.mjs:249-256` groups stubs by `byDir`, and `orderProblems` at `:116-135`
skips any reference whose creator is unknown to that scope, at `:128`. **The consequence is in the old
repository's tree**, not in this one:
`packages/billing/stubs/migrations-fiscal/0001_add_country_code_to_billing_customers.stub` alters a
table created by the sibling `packages/billing/stubs/migrations/0001_create_billing_customers_table.stub`,
and the guard reports nothing. On the per-tenant plane it is worse: `:228` matches `*.stub` under
`stubs/migrations*` only, so `packages/ai/tenant_migrations/*.ts` is outside every scope the guard
builds, and `scripts/check-satellite-migrations.mjs:37-70` covers the compile wiring and not the order.
**Per-tenant filenames are the `adonis_schema` ledger key**, so a wrong order there is a fact recorded
once per tenant rather than a file a host can fix in place.

**Six: an unknown prerequisite warns and installs.** `configure.ts:509-519`, the `else` branch is
`command.logger.warning('… requires unknown core feature "…", skipping that prerequisite')` and
publication proceeds. The satellite's hook cannot compensate: `printSatelliteManifest` at
`configure_kit.ts:557-564` logs the prerequisite and never resolves it. A satellite depending on a
capability the host lacks installs cleanly and fails at the first request that needs it.

**And a seventh, which is not a defect in core but a shape sol chooses now.** The rename surface:
`configure.ts:132-135` (`OFFICIAL_SATELLITE_ALIASES`), `src/commands/commands.json:483`, five guard
scripts each carrying their own copy of the satellite list (`check-satellite-config-wiring.mjs:17-24`,
`check-extension-contracts.mjs:35-37`, `check-peer-ranges.mjs:29`, `check-readme-counts.mjs:56-62`,
`check-satellite-graduation.mjs:118-121`), `docs/reference/stability.md:157`, and core's own tests and
fixture app, including `behavior_real_discovery.spec.ts:25,36,39,42`, which pins both
`billing.manifest.name === 'billing'` and `requires === ['quotas']`. The rename document counts
nineteen references, seventeen tombstones, two live; the lens counted **twenty-one references, nineteen
comments, two live** in `src` plus `configure.ts`, and found the class the rename document omits: **ten
more in the tests and fixture app, four of them live imports.** Core's integration tier boots that
fixture app, so a rename that misses it fails a boot rather than a spec. Sol performs no rename. What
it chooses is whether a satellite package name is ever a literal at a sol-owned site.

## 3. The invariants

**MFT-01. Migration directories reach a consumer only as a resolved plan, and there is exactly one resolver.**

*Statement.* No sol module receives a manifest and picks directories out of it. One function,
`MigrationPlan.resolve(manifest, intent)`, published as `resolveMigrationPlan`, turns a parsed manifest
plus the host's capability selection into a `MigrationPlan`, and the publisher, `tenant:migrate`,
`tenant:migrate:rollback`, `migration_drift_check` and `tenant_healer` all take a plan. The intent is
**host configuration, derived once at boot**, which is section 7's first decision folded in as settled
rather than left open, because MFT-01's own fix-order argument depends on there being exactly one of it.
Core has five sites computing directories, four of them through `satelliteMigrationDirs`, which reads
no configuration at all.

*Altitude.* Replaces the fix the demand invites, a capability condition inside `satelliteMigrationDirs`
with four callers still free to compute their own. Four per-call-site conditions become one resolution,
and the fifth caller somebody adds next year arrives holding a plan because there is nothing else to
hold.

*Mechanism.* `00-foundation.md`'s third construct, spelled the way the catalogue spells it: **a private
constructor**, not a private field. `MigrationPlan`'s constructor is `private`, so
`new MigrationPlan(dirsIComputedMyself)` does not compile in any consuming module and
`class Fake extends MigrationPlan {}` does not compile either. The only way to obtain an instance is
the static factory `MigrationPlan.resolve`, which is the resolver. A consumer holding a plan cannot
disagree with the resolver; the most it can do is re-run the resolver, which returns the same answer
for the same manifest and intent. Alongside it, the sixth construct: `check-migration-plan-choke.mjs`
asserts that the manifest's directory fields are read in exactly one module and that the host's
capability configuration is read in exactly one module, the boot derivation, so a second intent cannot
be assembled at a call site. The scan ships `--self-test` with a positive and a negative fixture, in the
shape `03-abi.md`'s ABI-01 uses, because a scan that has to distinguish `manifest.migrations` from any other
`.migrations` in the tree is exactly the kind of precision a self-test exists to pin.

*Why the pattern becomes inexpressible.* "Honoured by one caller and not the others" needs two
computations of the same thing, and there is one. A consumer cannot mint a plan of the right shape and
the wrong provenance, because the constructor is unreachable from its module, and it cannot mint a
second intent, because the scan fails when the configuration is read anywhere but the boot derivation.

*Fail posture.* Fail-closed at parse time. A selection naming a capability the manifest does not
declare, or a capability naming a channel it does not declare, refuses the whole resolution and names
both. It does not fall back to publishing everything, because a misspelled selection and an omitted one
must not produce the same result.

*Mutant.* Add a sixth consumer reading `manifest.perTenantMigrations` directly: the scan goes red. Call
`new MigrationPlan(...)` from a consuming module, or extend the class: compile error on the private
constructor. Read the host's capability configuration in a second module: the scan goes red. Null
mutant: a consumer taking a plan and calling `MigrationPlan.resolve` for its own reasons, which compiles
and scans green, and which is not a defect because it returns the same plan.

*Guard.* The scan is the live control, and every one of the five sites it covers is a production path:
`tenant:migrate` at each tenant install, `migration_drift_check` at each doctor run, `tenant_healer` on
quarantine recovery. A spec asserting the drift check and the migrator return identical lists is **worth
writing once and worthless afterwards**: once both call the same function it asserts that a function
equals itself, which is the second form of inert guard. Section 5 writes it red-first and deletes it.

*Additive or breaking.* Breaking at five call sites, all sol-owned, none published.

**MFT-02. The manifest's field set and its parser are one declaration, so a field nobody reads cannot be added and a key nobody declared cannot be ignored.**

*Statement.* `SatelliteManifest` is not an interface a developer edits plus a parser a developer
separately remembers to edit. One schema record carries a reader per field, the manifest type is derived
from that record, and `Record<(typeof MANIFEST_FIELDS)[number], FieldReader>` makes a field without a
reader a compile error. `MANIFEST_FIELDS` carries `migrations`, `perTenantMigrations`, `requires`,
**`migrationCapabilities` typed `Record<string, string[]>`**, mapping a capability name to the channel
directories it contributes, and **`formerPackageNames` typed `readonly string[]`**, which is demand 22's
field and section 7's third decision folded in as settled: the list lives on the manifest, and the
sol-owned alias map is derived from the manifests rather than written beside them. Core declares the
interface at `manifest.ts:14` and hand-validates at `manifest.ts:319`, in a file `00-foundation.md`
section 5 measures as carrying seven uses of `any` while parsing untrusted input outside the strict lint
scope.

*Altitude.* Replaces "add `migrationCapabilities` to the interface and remember to parse it", the act
core never performed for this family. Every field-shaped demand on this surface becomes one entry in a
record instead of one more hand-written branch beside seven casts.

*Mechanism.* `00-foundation.md`'s first construct, a `Record` keyed on a closed `as const` array, with
its seventh: the type is derived from the record rather than declared beside it, so the inconsistent
pair is unconfigurable because there is no second place to write it down. Discipline rule 12 is honoured
deliberately: the key is the closed array and never an exported open union, since a `Record` over an
open union accepts a missing member in silence. The same closed array gives the reader its **key
domain**, so an unknown key inside a third party's `lasagnaSatellite` block is a parse refusal naming
the key and the satellite, not a silently dropped one. That half costs nothing to add because the key
set is exactly `MANIFEST_FIELDS`, and without it the first defect in section 2 survives the invariant:
a satellite writing `migrationCapability` or `migration_capabilities` would get the pre-K2 behaviour,
silence, while now believing the surface is closed.

*Why the pattern becomes inexpressible.* A declared manifest field that no code reads is a compile error
rather than a silently dropped key, and there is no interface to add a field to, so the only way to
introduce one is to introduce its reader in the same expression. From the third party's side, a key that
is not a member of the closed array has no path through the reader at all: the reader enumerates its own
key domain rather than looking up the keys it happens to expect.

*Fail posture.* Fail-closed, **at boot rather than at run time**. The manifest is parsed once when the
application boots and every run-time consumer takes the already-parsed value, which is the same value
MFT-01's resolver reads. This placement is deliberate and it is the answer to a real hazard: section 2's
third defect names four **run-time** readers of a parsed manifest, `tenant:migrate`,
`tenant:migrate:rollback`, `tenant_healer` and `migration_drift_check`, and a stricter reader firing on
one of those would fail `tenant:migrate` for every tenant, fail the doctor's drift check, and fail
quarantine recovery in `tenant_healer`, which is the one path an operator runs when things are already
broken. Refusing at boot fails the application start instead, once, loudly, before an operator has begun
a recovery that cannot finish.

*Mutant.* Add an entry to the schema record with no reader: compile error. Give a reader the wrong
return type: compile error at the derived type's use site. Put an unknown key in a fixture's
`lasagnaSatellite` block: boot refuses, naming the key and the satellite. Null mutant: add a field with
a reader, and boot a fixture whose manifest carries only declared keys.

*Guard.* The compiler, plus `check-manifest-single-declaration.mjs`, **keyed on the property set and not
on the type name**. A redeclaration under the exact name `SatelliteManifest` in the module that exports
the derived type is already a duplicate-identifier compile error, so a scan for that string adds
nothing; the spelling a developer actually reaches for once the derived type owns the good name is
`SatelliteManifestShape` or `ParsedManifest`. The scan therefore fails when any interface or type
literal in sol declares two or more members of `MANIFEST_FIELDS`, with the schema module as the single
declared exception, and it ships `--self-test` with both fixtures. The reachable paths are the five in
MFT-01 plus every `configure` run, all of which consume the value this declaration produces.

*Additive or breaking.* Breaking inside sol for the parser and `printSatelliteManifest`, and **breaking
for a host** whose already-installed satellite carries a `lasagnaSatellite` key the new reader does not
declare: that application stops booting until the satellite is updated. Additive for satellite authors
writing new manifests, whose declared field set only grows.

**MFT-03. The publisher takes a declared intent, and neither the manifest nor the intent can be assembled by a caller.**

*Statement.* `publishSatellite(codemods, satellite, hostMigrationsDir, intent)` takes a fourth
parameter, **required**, typed
`{ kind: 'all' } | { kind: 'selected'; capabilities: readonly CapabilityName[] }`. `{ kind: 'all' }` is
demand 62's "publishes everything when none is passed", spelled as a choice rather than as an absence.
The parsed manifest is a class instance whose constructor is private and whose only factory is the
reader, so `{ ...manifest, migrations: 'stubs/migrations-fiscal' }` is not assignable to the parameter
type and the clone lever is gone. Core takes three parameters at `configure_kit.ts:453` and publishes
every `.stub` under `manifest.migrations` in `readdir().sort()` order, and one satellite already clones.

*Altitude.* Replaces one clone at `packages/billing/configure.ts:78-82` and forbids the five the six
extractions would otherwise write. It also restores what the clone gave up: with channels declared
rather than substituted, collision safety and inter-channel ordering apply across the whole selection
instead of within one directory.

*Mechanism.* Two constructs, and **the eighth is not one of them**. An earlier draft claimed
`exactOptionalPropertyTypes` on an optional fourth parameter, which forces nothing: that flag rewrites
`{ a?: T }` so `{ a: undefined }` is rejected, and it has never applied to `f(x?: T)`, where
`f(undefined)` is legal by design. Under the optional spelling, both
`publishSatellite(codemods, satellite, dir, undefined)` and the far likelier
`publishSatellite(codemods, satellite, dir, host.selection)`, where `host.selection` is
`CapabilitySelection | undefined` read from config, would have compiled and landed in the branch that
publishes every channel. So the parameter is required and its type does not admit `undefined`, which
`strict` alone enforces, and the two intents are `00-foundation.md`'s **fourth construct**, a result
object rather than a bare value, consumed inside the resolver through its **second**, a closed `switch`
plus `assertNever`. The clone half is the **third construct**, and its provenance rule is the load-bearing
part: `readSatelliteManifest` takes a package name and resolves the `package.json` path itself. It does
not take an object and it does not take a path. `CROSSWALK.md:43` records that reader as a published
`/sdk` value with nine consumers, so leaving it able to parse a caller-supplied literal would have left
the clone lever intact behind a private field, with MFT-02 making the parser more capable rather than less.

*Why the pattern becomes inexpressible.* A satellite cannot reach a channel by rewriting its own
manifest in memory: there is no constructor it can call, and the only reader takes a package name and
reads that package's own `package.json` from disk. What a satellite can still do is **declare** a second
channel in its own `package.json`, which is not the lever being closed, it is the mechanism replacing
it: a declared channel is one the publisher publishes, the order guard reads and the resolver can
condition. And the R6 collapse this surface would otherwise acquire, an empty selection quietly meaning
the same as no selection, has no spelling, because "no selection" is not a value: `{ kind: 'all' }` and
`{ kind: 'selected'; capabilities: [] }` are different members of a union the resolver exhausts.

*Fail posture.* Fail-closed on an intent naming an undeclared capability, refused by MFT-01's resolver
before any file is written.

*Mutant.* Call `publishSatellite` with a spread manifest: type error, the parameter type not being
producible by spreading. Call `readSatelliteManifest` with a hand-built object or with a path: type
error, the reader taking a package name. Forward a `CapabilitySelection | undefined` into the fourth
parameter: type error, the parameter being required. Publish with `{ kind: 'selected'; capabilities: [] }`
and assert only unconditioned channels reach disk; with `{ kind: 'all' }`, assert every channel does.
Null mutant: pass `{ kind: 'selected' }` naming a declared capability.

*Guard.* The compiler for the type-level halves, and the paired spec above, the only guard here that has
to separate two states a boolean would have merged. Its path is every `configure` run. The compile
mutants are observed as section 5 describes, by a typecheck over the patched scratch tree rather than by
VRF-02's spec runner.

*Additive or breaking.* Breaking. The fourth parameter is required, which is a deliberate departure
from the ledger's "additive, an optional fourth parameter": the optional spelling was measured above to
force nothing, and sol at `0.0.0` can pay for the required one. Breaking also for the one clone site,
which sol owns.

**MFT-04. Publication state is a verdict over a declared set of former names, and the symbol no longer has a boolean's name.**

*Statement.* `isStubPublished` does not exist in sol. `publicationVerdict` returns
`{ kind: 'published' } | { kind: 'published-under-former-name'; slug } | { kind: 'absent' } | { kind: 'ambiguous'; slugs }`
and matches only the manifest's declared `formerPackageNames`, MFT-02's field, plus the current slug. Core
returns a boolean from a single-slug regex at `configure_kit.ts:317-321`.

*Altitude.* Replaces the per-rename patch, and more importantly the fix the demand invites. The ledger is
explicit that widening the regex is worse than the current skip, because a skip leaves a live table alone
and a false negative re-creates it. The verdict makes those outcomes different values rather than the
same boolean, so there is no widening to be tempted by.

*Mechanism.* Three constructs, and the first of them is what makes the other two hold.
`00-foundation.md`'s **fifth**, renaming the symbol: a result object under a predicate's name is the one
shape where the migration is silent, because `if (isStubPublished(...))` carried across unchanged
compiles, is always truthy every branch returning an object, and classifies every stub as published, so
publication writes nothing and says nothing. Under the new name the old call site fails to resolve.
Then the **fourth**, a result object rather than a boolean, and the **second**, a closed `switch` plus
`assertNever`, so a fifth kind is a compile error at every consumer that has written one. The former-name
list is manifest data read through MFT-02's schema, so extending it is a manifest edit and not a regex edit.

*Why the pattern becomes inexpressible.* "The stub is missing" and "the stub is here under the old name"
cannot be one value, because they are different members of a union, and they cannot be collapsed back
into one by a truthiness test, because no call site spelled for a predicate resolves. And `ambiguous`,
where one stub matches under two declared slugs, has a name, where a widened regex would have resolved it
silently to whichever alternative matched first. What the compiler does **not** force is that a consumer
writes a `switch` at all: `assertNever` fires only inside one somebody chose to write, so exhaustion is
carried by the rename plus a scan, not by the type. `check-publication-verdict-exhaustive.mjs` fails when
a module calls `publicationVerdict` and contains no `assertNever`, and it ships `--self-test` with both
fixtures.

*Fail posture.* `ambiguous` is fail-closed: publication refuses and names both files.
`published-under-former-name` writes nothing and reports which slug matched, so an operator learns the
table exists under the old name rather than learning nothing.

*Mutant.* Place a stub under a declared former slug and assert the verdict is
`published-under-former-name` and no file is written. Then remove that name from the manifest and assert
the verdict becomes `absent` and a file **is** written, which is the defect. The second half is what
proves the boundary comes from the declared list rather than from the constant under test, which is the
fifth form of inert guard. Add a consuming module with no `assertNever`: the scan goes red. Null mutant:
a stub under the current slug yields `published`, nothing is written, and no operator message is
emitted, which is the ordinary state and the only case here that stays green.

*Guard.* The rename, the scan, and the paired spec in the integration tier against a temporary
directory. `filterAlreadyPublished` is a consumer of this verdict and not a second mechanism beside it:
its recognition of the legacy un-namespaced form folds into `formerPackageNames` as one more declared
entry, because two mechanisms for "the same thing under two names" is the duplication this invariant's
altitude argument is against. `00-foundation.md:78` lists that function among the ABI machinery carrying
across unchanged, and this is the argument that rule asks for.

*Reachability.* Exactly one production path enters `published-under-former-name`: a host that installed
the satellite under its old name and then runs `configure` under the new one. That path does not exist
until MFT-08 lands and exists permanently after. The state is unreachable today, no spec will wander into it,
and section 4 puts MFT-04 in the same change as MFT-08 for that reason.

*Additive or breaking.* Additive as a manifest field. Breaking for every consumer of the boolean,
`filterAlreadyPublished` among them, all sol-owned.

**MFT-05. The order guard compares the declared channel set against the disk, and fails on divergence in either direction.**

*Statement.* `check-migration-order.mjs` reads two sets. The first is the union of a satellite's declared
channels on a plane, taken from the same declaration MFT-01's resolver reads. The second is an enumeration of
the directories on disk that could hold migrations on that plane. Order and ordinal closure are computed
over the declared set; a directory present on disk and absent from the declared set is a failure in its
own right, being a directory nothing can publish; a declared channel with no directory is a failure the
other way. Core groups by `byDir` at `:249-256`, skips unknown creators at `:128`, and matches only
`*.stub` at `:228`, so the sibling channel is invisible to it and the per-tenant plane is outside every
scope it builds.

*Altitude.* Replaces "add the fiscal directory to the glob", which fixes the one live pair and leaves the
next sibling channel outside again. This is `00-foundation.md`'s named shape, shared by
`check-peer-ranges.mjs` and `buildMigrationAliasMap`: derive the expected set from the source of truth
and fail on divergence, rather than maintaining a second list of what to look at.

*Mechanism.* `00-foundation.md`'s seventh construct for the scope, plus the divergence comparison that
makes the derivation checkable. An earlier draft claimed the guard never reads a glob, and then required
it to detect an undeclared directory, which a guard whose only input is the declared set cannot do. The
honest form is the one above: **the glob survives as the second input and no longer as the scope**, and
it is deliberately wider than core's, covering `stubs/migrations*` and `tenant_migrations/*.ts` both,
because its job is now to find directories the declaration does not mention rather than to decide what
to check. What the guard actually reads is data, not a compiled value: `check-migration-order.mjs` is a
`.mjs` script and the compiler does not reach it, so it cannot hold a `MigrationPlan`, whose constructor
is private and whose module is TypeScript. It reads each `package.json`'s `lasagnaSatellite` block
directly and applies `MANIFEST_FIELDS`' own key rule to it, which is the same declaration the resolver
reads and not a second copy of it. That is the same accommodation MFT-08 makes for the five guard scripts,
and it is stated here rather than assumed.

*Why the pattern becomes inexpressible.* A satellite cannot own a migration channel the guard does not
see, because a channel it declares is in the first set and a directory it ships without declaring is in
the second, and both are failures. The per-tenant plane stops being a special case somebody had to
remember: it is a plane in the declaration, and a satellite carrying a per-tenant directory carries it
whether or not anyone thought about `.ts` against `.stub`.

*Fail posture.* CI failure, fail-closed. The guard already has the reporting shape in `orderProblems` and
`ordinalProblems`.

*Mutant.* The host-plane mutant does not have to be invented, because it exists in the old repository:
the fiscal stub altering a table created in the sibling channel, which the guard reports green there. It
is copied into `19-verification.md`'s corpus as a fixture, sol being greenfield. The per-tenant mutant is
planted: two per-tenant migrations in one satellite where the later ordinal creates the table the earlier
one alters. Ship a directory matching the wide glob that no manifest declares: red. Both assert red; the
same pairs in correct order, with every directory declared, are the null mutant.

*Guard.* The rewritten guard, with `--self-test` covering the derived scope, **and an empty-scope refusal
on the production path rather than only in the self-test**. A `--self-test` runs against planted
fixtures and proves the detector can detect; it never executes over the real corpus, so it cannot make a
real run fail when the real scope is empty. The guard therefore refuses when the derived channel union
is empty unless a declared expected count says zero, dated, naming the wave that raises it, in the same
shape `demand-coverage.map.json`'s `absentCeiling` already uses.

*Reachability.* Two statements, and the second is the one that matters here. The per-tenant plane is
entered on every `tenant:migrate`, and a per-tenant filename is the `adonis_schema` ledger key, which is
why the ledger scores this demand's blast radius at 2 rather than 1. But **the derived scope is empty in
this tree and stays empty until wave 10**. `20-execution.md:88` says of wave 2 that nothing consumes sol
yet and no application imports it, and `20-execution.md:140-143` puts the six satellites in wave 10, so
between the wave this guard lands in and wave 10 there is no manifest declaring a channel and the guard
would pass over nothing on every run. That is the eleventh form of inert guard on the invariant this
document would otherwise call its clearest, and the empty-scope refusal above is what arms it: until a
satellite declares a channel, the declared expected count is zero and dated, and it is a visible edit
rather than a silence. The fixture pair copied into the corpus is the only thing exercising the ordering
logic before wave 10.

*Additive or breaking.* Additive to the guard, which already ships the machinery. Breaking for any
satellite whose channels order badly today and pass, and the count of those is unmeasured.

**MFT-06. A prerequisite resolves against a closed core-feature vocabulary, and the answer is a result object.**

*Statement.* `requires: ['quotas']` resolves through a `Record` keyed on the closed `CORE_FEATURES` array
and total over it, whose values are
`{ kind: 'installed' } | { kind: 'known-not-installed' } | { kind: 'not-yet-answerable' }`. A name outside
the array does not typecheck in a first-party manifest and refuses the parse in a third-party one. Core
warns and proceeds at `configure.ts:509-519`.

*Altitude.* Replaces changing the `warning` to an `error`, which fixes that branch and leaves the
vocabulary open, so the next unknown name is a new unknown handled by the same new branch. The point is
that "unknown feature" stops being a case the code needs an opinion about.

*Mechanism.* `00-foundation.md`'s first construct for totality and its **fourth** for the presence
verdict, a result object rather than a boolean, consumed through the second, a closed `switch` plus
`assertNever`. An earlier draft said "a union with `assertNever` rather than a boolean", which is the
construct discipline rule 11 and section 5's closing sentence forbid a document from citing: there is no
`strict-boolean-expressions` rule anywhere in `eslint.config.js`, so a three-member string union leaves
`if (hasFeature)` compiling and silently always-true, and every prerequisite would then read as
satisfied with nothing printed at all, which is worse than the warn-and-proceed it replaces. The object
form makes the truthiness test a type error at the one consumer that replaces `configure.ts:509-519`,
and `assertNever` is the consumption rule rather than the forcing function. The type exported to
satellite authors is `(typeof CORE_FEATURES)[number]` and it is **closed**, a deliberate departure from
the open-outward rule. That rule exists so a member sol adds later reaches a host's default branch; here
there is no host branch to reach, because the whole question is whether sol has the feature and sol is
the only authority on that, so an open type would reintroduce the unknown case this invariant deletes.

*Why the pattern becomes inexpressible.* There is no unknown-feature branch to write, because the
resolver is total over the array and the array is what "a core feature" means. A manifest naming
something outside it fails the parse, so publication never begins and there is no half-installed
satellite to reason about. And the answer cannot be read as a boolean, because reading it as one does
not compile.

*Fail posture.* Fail-closed, non-zero exit, naming the satellite and the feature. This is the one
invariant here that is breaking for hosts.

*Mutant.* Three cases, and the first two are both positive. `requires: ['nonexistent']`: `configure`
exits non-zero. `requires: ['quotas']` with the quotas package absent: `configure` also exits non-zero,
**with a different message**, because "sol does not know this feature" and "sol knows it and you have
not installed it" are the two paths this guard exists to separate. Those two share a status, so **the
message text is the only discriminator and the spec asserting it is load-bearing rather than cosmetic**.
Add a member to `CORE_FEATURES` with no resolver entry: compile error. Test the verdict for truthiness:
compile error. Null mutant, stated separately because an earlier draft labelled the second positive case
as one: `requires: ['quotas']` with quotas installed exits zero and publishes.

*Guard.* The compiler for totality and for the truthiness test, a spec per exit path asserting the
distinct messages, and `20-execution.md`'s wave 10 already schedules the live case: a spec that installs
billing without quotas and checks the message.

*Reachability.* One first-party manifest carried `requires` in the old repository, pinned there by
`behavior_real_discovery.spec.ts:25,36,39,42`, and that file is not in this tree. In sol the
`known-not-installed` path needs an external `quotas` package, which `20-execution.md:147-148` places in
wave 10, so before that wave the only thing entering these branches is a fixture manifest. The reachable
population is one and grows by one per extraction, so this control is thinly exercised at first and the
fixture manifests are what keep it honest until wave 10.

*Additive or breaking.* Breaking.

**MFT-07. The configure kit is published because its modules are, and a module the barrel does not name is a CI failure.**

*Statement.* Every published entry re-exports whole modules rather than hand-listed names, and a scan
asserts that every `.ts` module under the entry's own directory appears in that entry's barrel.
**Extended 2026-09-24** by `DECISION-2026-09-24-carry-verdicts.md`, from `/sdk` to every published
entry, under the user's decision of 2026-09-22, and the widening resolves a contradiction rather than
extending a rule: this Statement said `/sdk` from the day it was written and the Mechanism below was
already written over "a published entry's directory", so the two halves of one invariant decided
different subjects and nothing reported it, because `check-barrel-covers-modules.mjs` did not exist
until 2026-10-31 and until then no gate in this repository read MFT-07 at all. The widened form is also what makes the carry
manifest's entry column derivable for the rows `CROSSWALK.md` does not decide, since the directory a
file lands in then decides which barrel must carry it. MFT-01's resolver and plan type,
`finalizeNewMigrations`, `snapshotMigrationDir` and `stubMigrationName` are reachable from `/sdk` and
appear in its golden. Two of demand 32's five names are not published from `/sdk`.
**`satelliteMigrationDirs` is deleted by MFT-01**, whose plan replaces it, and `resolveMigrationPlan` is the
name it resolves to. **`resolveMigrationStubs` is not deleted, and it is not a satellite's to call.** **Corrected
2026-09-29** by `DECISION-2026-09-29-carry-rows.md`: this Statement deleted it until then, as "a selector over `SATELLITE_BUNDLES`, a map sol empties when the
six satellites leave", and the premise was false, which the panel of 2026-09-25 found and the carry rows
measure: `audit` stays in that map and all three keys of `OPT_IN_BUNDLES` stay, so the selector decides
four of the ten templates sol ships, among them `create_tenant_audit_logs_table.stub`, the migration
`13-audit-worm.md`'s floor rests on, and it is how `node ace configure --with=audit` publishes that table.
Deleted on this Statement's word, sol's own configure command would have selected nothing for it. So it
stays inside `configure`, moving with the bundle tables into the half of that module that does not
publish when `configure.ts` splits, which is its row in `CARRY-MANIFEST.md`; a satellite's migrations reach
a host through MFT-01's plan and never through it. Core exports `satelliteMigrationDirs` at
`configure_kit.ts:176`, `finalizeNewMigrations` at `:392`, `snapshotMigrationDir` at `:342` and
`stubMigrationName` at `:354`, re-exports none at `sdk/index.ts:89-99`, and has none in
`etc/saas-tenancy.sdk.api.md`. `resolveMigrationStubs` is placed worse still, at `configure.ts:174-187`,
compiling to `./build/configure.js`, reachable only through the `adonisjs.configure` hook and absent from
the exports map entirely.

*Altitude.* Replaces adding five names to a barrel, which has to be done again for the sixth.
`03-abi.md`'s ABI-01 already makes the golden's subject the exports map; this puts the kit's contents inside
that subject rather than beside it.

*Mechanism.* `00-foundation.md`'s **sixth** construct, a single choke plus a source scan, and not the
seventh as an earlier draft claimed. Nothing here computes the barrel from the module set, so nothing is
derived: a set of `export *` lines is still a list, and the forgotten-export class still has a spelling,
which is to add `sdk/migration_plan.ts`, export `resolveMigrationPlan` from it, and not add
`export * from './migration_plan.js'` to `sdk/index.ts`. That symbol is then exported from its file and
reachable from nowhere, which is demand 32's exact shape, and the golden cannot see it, because a module
that reaches the golden through no line produces no diff at all. `check-barrel-covers-modules.mjs` is
what makes the claim true: it fails when a `.ts` module under a published entry's directory appears in no
`export *` line of that entry's barrel, and when a barrel carries a named export or an
`export { x } from`, which is the conversion back to a hand list that a reviewer would otherwise
regenerate the golden over. It ships `--self-test` with both fixtures. The cost is a discipline: a module
inside a published entry is entirely published, so a helper that must not be published moves to a module
the entry does not own.

**And `export *` does not re-export a default binding, which is what this rule costs the carry in
files.** Measured on 2026-09-22 against the committed census and `CROSSWALK.md`: 175 of the frozen
package's 368 files declare a default export, 135 placed symbols land at a sol entry, and **36 of
those 135 are exported only as a default binding**, among them all fourteen placed events, seven
exceptions, `InstallTenant`, `UninstallTenant`, `HookRegistry`, `AuditLogService`, `WormLedgerWriter`,
`TenantAuditLog`, `DoctorService` and `pgvectorExtensionCheck`. The frozen `/events` barrel writes 20
of its 31 lines as `export { default as X } from` and `/exceptions` writes 18, which is precisely the
spelling this scan fails, so those barrels cannot be carried and satisfy this rule at the same time.
The user took the wide form with no exception on 2026-09-22: each of those 36 modules gains a named
export in wave 2 and its barrel becomes `export *`. The cheaper option, an exception permitting
`export { default as X } from` for a default binding, was refused because it leaves two barrel forms
in one package and makes the second half of this scan unenforceable, which is the half that stops a
barrel from being converted back into a hand list. The count is 36 rather than the 35 an earlier pass
reported, and the difference is `pgvectorExtensionCheck`: it became attributable only when the census
learned to read `const X = ...` followed by `export default X`. **Measured again 2026-10-01** by
`DECISION-2026-10-01-cross-entry-class.md`, against the rows taken on 2026-09-29: the mechanism reaches
**50** modules and not 36, because it governs every module in an entry's directory and not only placed
symbols. The crosswalk places 40 default-only symbols at a sol entry and the three it renames land
unpublished, which is `24-layout.md` section 9's thirty-seven, and the rows add thirteen default-only
modules that land in an entry's directory with no crosswalk row: `configure`, `HealthService`,
`ExtensionRegistry` and the ten modules of the `PluginException` family. Thirty-four of the fifty export
nothing else, so under `export *` they would publish nothing at all.

*Why the pattern becomes inexpressible.* A module in the entry's directory is published or CI is red, so
"exported from the file and reachable from nowhere" has no spelling on this entry. It is worth saying
which way this runs against `03-abi.md`'s ABI-04, which fails CI when a published symbol has no importer and
no `@publishedFor` tag: `export *` publishes every symbol in its module, so an unconsumed helper does
not become invisible, it becomes an **ABI-04 failure**, and the cost lands on the `@publishedFor` tag or on
moving the helper out. That is a louder failure than an absence and it is the trade this invariant makes,
not an interaction it overlooked.

*Fail posture.* CI failure, from the scan for a missing module and from an api-extractor golden diff for
a changed surface.

*Mutant.* Add a module under `sdk/` and no `export *` line for it: the scan goes red. Put a named export
in the barrel: the scan goes red. Add a function to a `/sdk` module without regenerating the golden: the
diff goes red. Null mutant: add the module, add its line, regenerate.

*Guard.* The scan and the golden, and it is worth naming what the golden is not. It catches **change**,
not wrongness: it makes publishing something by accident visible in review. What makes failing to
publish something impossible is the scan, which the earlier draft attributed to the golden and which the
golden cannot do. Both paths are every CI run, so both are reachable by construction.

*Additive or breaking.* Additive.

**MFT-08. A satellite package name is a member of a declared set at every sol-owned site the compiler or the scan can reach.**

*Statement.* `OFFICIAL_SATELLITES` is a closed `as const` array of package names. It is the key of the
alias map, the input to the five guard scripts, and the domain over which every totality mechanism about
satellites is written. Parameters that mean "one of sol's own satellites" are typed
`(typeof OFFICIAL_SATELLITES)[number]`; parameters that mean "a satellite", which includes a third
party's, are typed `SatellitePackageName`, a branded string the manifest reader produces, because a
third-party package name is not a member of the closed array and typing every satellite parameter on
that array would make a third-party satellite unrepresentable in sol's own API, including at MFT-03's
publisher. That is `00-foundation.md`'s open outward, closed inward, applied here rather than departed
from: totality stays keyed on the array, and the surface stays open. Core spreads the array's job across
`configure.ts:132-135`, `commands.json:483`, five `.mjs` guards, one docs page, a fixture app and four
specs.

*Altitude.* Replaces the rename as an event with the rename as an edit to one array, and replaces what
makes a rename expensive, which is not the count of sites but that each site independently decided to
spell the name out. Twenty-one sites in core, plus the ten the ledger found that the rename document did
not know about, four of them live imports.

*Mechanism.* `00-foundation.md`'s **sixth** construct is the load-bearing one and the fifth and first are
partial. Renaming a member so an old call site fails to resolve works only where the name is a symbol,
and the type catches only a name that is **not** a member: a literal equal to a current member is
assignable to `(typeof OFFICIAL_SATELLITES)[number]` and compiles, so the compiler catches a stale
literal after a rename and never a fresh one, which is circular as a defence against writing literals in
the first place. The real control is therefore the scan, and its shape matters twice.
`check-no-satellite-name-literals.mjs` **imports `OFFICIAL_SATELLITES` and fails on a literal equal to a
member**, over the whole tree, with the array's own module as the single declared exception listed inside
the script. It does not key on the organisation prefix. A prefix scan would be red on day one against
scripts that must name the kernel's own package: `_evidence/abi-demand.mjs:16` is
`const CORE = '@adonisjs-lasagna/saas-tenancy'` and `build-crosswalk.mjs:222` builds
`` `@adonisjs-lasagna/${leaving}` ``, and `20-execution.md:165` makes the first load-bearing, since wave
12 deletes `packages/core` only when `abi-demand.mjs` reports zero import sites resolving to that name.
Keying on the members also makes the guard follow the array when a member is added, which a hand-written
pattern does not. The five `.mjs` guards take the same construct as the keying above, read from their
sources and not compiled, from the other side: the compiler does not reach them, so they import the array
rather than declaring a copy.

*Why this is honestly partial.* For a sol-owned site the compiler or the scan can reach, a satellite name
cannot be spelled except as a member, so a rename that misses such a site does not compile or goes red.
For one named class it does not: **a spec asserting on the name as data**, as
`behavior_real_discovery.spec.ts` does with `billing.manifest.name === 'billing'`, is a string comparison
no type reaches and, being a member literal, one the scan's exception boundary has to be careful about.
The mechanism there makes the bug **louder, not impossible**. The integration tier boots a fixture app,
and a stale name in a fixture that installs a satellite fails the boot rather than one assertion, which
is a real trigger and a good one. It is not a forcing construct, it is not in `00-foundation.md`'s
catalogue of eight, and this is why demand 68 is routed `partial` rather than `closed`.

*Fail posture.* Compile failure for a non-member at a typed parameter, CI failure for a literal anywhere
the scan reaches, a failed fixture-app boot for the spec residue.

*Mutant.* Write a satellite name that is not a member at a typed parameter: type error. Write a current
member as a literal anywhere in the tree outside the array's module: the scan goes red, and this is the
class the ledger found ten instances of. Rename a member of `OFFICIAL_SATELLITES` and run the suite
without touching the fixture app: the integration tier fails to boot, if and only if a fixture installs
a satellite package. Null mutant: rename a member and update the fixtures and the manifests.

*Guard.* The compiler for non-members, the scan for members, and the fixture-app boot for the data
residue, the last owned by `19-verification.md` as the only one of the three that is a behavioural claim.

*Reachability.* The compile-time and scan halves are live from wave 2, the wave section 4 argues for.
The boot half arms only when a fixture app actually installs a satellite package name. `20-execution.md`
says wave 2 moves core's suite, which in the old repository includes a fixture app naming billing, but
whether that fixture survives the move with a satellite installed is **unmeasured here**. If it does not,
the boot half of this guard is inert until wave 10 and the data residue is uncontrolled in the interval,
which is the same shape `06-isolation.md`'s ISO-04 records: a correct control whose predicate no production
call makes true. Either wave 2 carries a fixture that installs a satellite, or the interval is stated in
the wave's own notes as an uncovered residue. It is not decided here.

*Additive or breaking.* Breaking for the guard scripts and the fixture app. Inside sol it is neither in
practice, because sol is built with the array in place and never carries the literals; the cost is paid
only if this lands after wave 2, which section 4 argues against.

## 4. Fix order

**MFT-07 first, in wave 2, before anything else here.** `20-execution.md`'s wave 2 generates the nineteen
goldens and calls them the specification. If the barrel becomes module-scoped after they exist, MFT-01
through MFT-06 land as silent additions to an entry nobody is diffing yet. If it happens in wave 2, every
later invariant here arrives as a reviewed golden diff.

**MFT-02 before MFT-01, and before `migrationCapabilities` exists as a field.** The field is the demand and the
schema is the shape. Adding the field by hand first is one line, works, and leaves in place exactly the
defect the ledger recorded, so the next field on this surface, and demand 22's `formerPackageNames` is
the next field on this surface, can be declared and not read.

**MFT-01 before any capability condition is honoured anywhere, and this is the load-bearing ordering.** The
ledger's trap for demand 63 is the four callers. Suppose the condition lands in `tenant:migrate` and not
yet in `migration_drift_check`. The migrator now skips a per-tenant directory the doctor still expects,
so the doctor reports drift on every tenant of every host that used a selection. The operator's correct
response to reported drift is to run the migrator, and the migrator will not close it, because the two
controls disagree about what should be there. **That is worse than folding unconditionally**: today's
behaviour is one wrong answer given consistently, and the half-landed fix is a permanent contradiction
between two controls an operator has no reason to distrust. So the condition never lands at a call site.
It lands inside the resolver or it does not land.

**MFT-03 and MFT-05 after MFT-01, in either order**, both taking the plan as input and neither depending on the
other. An earlier draft said MFT-05 was the one to land early given a choice, "being a guard over content
that already exists". That reason is withdrawn: the content is in the old repository, and in this tree
MFT-05's derived scope is empty until wave 10, which its own reachability paragraph now records. Neither
ordering is preferred, and MFT-05's empty-scope refusal is what has to land with it whichever way it goes.

**MFT-06 with MFT-02**, since `requires` is a manifest field and its resolver is one more entry in the same schema
record. Landing it separately means editing the schema twice.

**MFT-04 in the same change as MFT-08, never after it.** MFT-04's `published-under-former-name` state is unreachable
until a rename happens. If MFT-08 lands first there is a window in which a host who installed under the old
name runs `configure` under the new one, the verdict recognises nothing, and the publisher writes a
create-table stub over a live table. The ledger says how that window ends: a `42P01` at the first money
write. It has no safe width, so the two land together and the spec that constructs the former-name state
is written in that same change.

**And MFT-08 in wave 2 rather than wave 10.** Wave 2 is where the SDK moves with renames and nothing consumes
sol yet; wave 10 is where the six satellites land and where each of the five guard scripts would
otherwise be written carrying its own copy of the list. In wave 2 it is one array. In wave 10 it is one
array plus a refactor of five scripts that were correct when they were written.

**And the two edits to `demand-coverage.map.json` land in the same change as the invariants that account
for them, never later.** Section 5 names them. Landing an invariant without them leaves the generated
table naming the wrong owner and the ratchet licensing eight demands nobody has closed.

## 5. Acceptance

- **Red first, MFT-01:** a satellite declares a per-tenant directory under a capability the host has not
  selected, and `tenant:migrate` folds it anyway. That passes today, the fold reading no configuration,
  and it is the gap. MFT-01 turns it red.
- **Red first, MFT-05:** the billing fiscal pair, copied into the corpus as a fixture, with
  `check-migration-order.mjs` green over it. That is the clearest red-first spec on this surface, because
  the defect already exists in the old repository and the guard already passes it.
- The drift check and the migrator return identical directory lists for the same intent. Written once
  against today's code, then deleted after MFT-01 rather than kept, since afterwards it asserts that a
  function equals itself.
- **Every compile mutant in this document is observed by `tsc --noEmit` over the patched scratch tree.**
  `19-verification.md`'s VRF-02 runner copies the package, applies the patch, runs the named spec and asserts
  it fails, which a type error does not do: a type-stripped spec run is green with the type error
  present. MFT-02, MFT-03, MFT-04, MFT-06 and MFT-08 all state compile mutants, so this is not one compile fixture but a
  capability the runner does not have today, and `19-verification.md` acquires it in the same wave rather
  than inheriting it by assumption. VRF-03's `wormChecksum` row is the shape that already works.
- Adding an entry to the manifest schema without a reader does not compile, and an unknown key in a
  fixture's `lasagnaSatellite` block refuses the boot naming the key and the satellite.
- `publishSatellite` with `{ kind: 'all' }` publishes every channel, with
  `{ kind: 'selected'; capabilities: [] }` only the unconditioned ones, and the two produce different
  trees on disk. Forwarding a possibly-undefined selection into the parameter does not compile.
- A stub under a declared former slug yields `published-under-former-name` and writes nothing; removing
  the name from the manifest yields `absent` and writes the file, the same spec proving its own boundary;
  a stub under the current slug yields `published` and is quiet.
- Two per-tenant migrations in inverted order fail `check-migration-order.mjs`; a directory matching the
  wide glob that no manifest declares fails it; and an empty derived scope fails it on the production
  path unless a dated expected count of zero is declared.
- `requires: ['nope']` exits non-zero, `requires: ['quotas']` without quotas exits non-zero with a
  different message, and `requires: ['quotas']` with quotas exits zero and publishes. The texts are
  asserted, because the two non-zero paths share a status and the message is their only discriminator.
- `resolveMigrationPlan` is importable from `sol/sdk` and appears in `/sdk`'s golden, and a module added
  under `sdk/` without an `export *` line fails `check-barrel-covers-modules.mjs`.
- No literal equal to a member of `OFFICIAL_SATELLITES` appears anywhere in the tree outside that array's
  own module, and the fixture app boots after a member is renamed and the fixtures updated.
- **`demand-coverage.map.json` is edited twice in the same change**: `_surfaceOwner.manifest` is
  repointed from `10-platform.md` to `22-manifest.md`, without which the generated table keeps printing
  the false coverage claim section 0 opens by demolishing; and `absentCeiling` drops from 29 to 21,
  because all eight of this surface's demands are `absent` today and none of them is after this document,
  five routed `closed` and three `partial`. `build-demand-coverage.mjs` fires only when `absent` exceeds
  the ceiling, so leaving it at 29 passes green while silently licensing eight new open demands.

Routing, in the form the gate reads, so it is checkable against the map rather than inferred:

| Demand | Verdict | Closed by | What is left |
|---|---|---|---|
| 21 | partial | `22-manifest.md#MFT-02` | The field is declared and parsed. Whether one selection mechanism serves both demanders is asserted and not checked. |
| 22 | closed | `22-manifest.md#MFT-04`, `22-manifest.md#MFT-02` | |
| 32 | partial | `22-manifest.md#MFT-07`, `22-manifest.md#MFT-01` | Three of five names published, two deleted by replacement. |
| 36 | closed | `22-manifest.md#MFT-05` | |
| 62 | closed | `22-manifest.md#MFT-03` | |
| 63 | closed | `22-manifest.md#MFT-01` | |
| 64 | closed | `22-manifest.md#MFT-06` | |
| 68 | partial | `22-manifest.md#MFT-08` | The spec and fixture data class is caught by a boot, not by a construct. |

## 6. The honesty bound

- **Three claims here were observed, all in section 0**: the six manifest and configure-kit strings
  appear in no topic document of this bundle; `10-platform.md`'s honesty bound does not declare the
  omission; and `build-demand-coverage.mjs` resolves forty-three `<doc>#<ID>` references, thirty-four of
  them into documents 11 through 21. All three by reading files in this repository on this date.
- **An earlier draft of section 0 asserted that no committed gate resolved a cross-document reference,
  and that was false.** The correction is written into section 0 rather than quietly applied, because a
  document that rewrites a premise it argued from is doing the thing this bundle is about.
- **Sections 1 and 2 are read, and read at second hand.** They come from the ledger's anchors, not from
  opening the files. Those anchors point into `packages/core` of the old repository, which does not exist
  in this tree, so this pass could not have opened them.
- **The live blind spot in `check-migration-order.mjs` is the ledger's observation, not mine.** I did not
  run the guard, and it is not in this tree to run. If it has been fixed since, MFT-05's red-first spec has no
  red to start from and MFT-05 becomes a design for a guard that already works.
- **No mutant was planted**, in keeping with the rest of the bundle. Every "this goes red" is a reading.
- **MFT-02's derivation was not compiled.** Deriving a type with heterogeneous field types from a schema record
  is standard and it is not free: if the derivation forces every field through a wider type than the
  hand-written interface carries today, that cost is unmeasured here and would surface as casts at the
  reader sites, which is the defect the derivation was meant to remove.
- **Whether one selection mechanism serves both demanders is asserted and not checked.** MFT-02 now declares
  `migrationCapabilities` with a value shape, which is demand 21's first-order ask and was missing from an
  earlier draft. What remains is the second-order one: the ledger requires that Conto's migration channels
  and the AI rebuild's capability manifest resolve to one mechanism, and I designed one from Conto's side
  without reading `design/ai-rebuild/`'s capability manifest to confirm it fits. That is why demand 21 is
  `partial`, and it is still the most likely place for this document to be wrong.
- **MFT-08's residue is real and demand 68 is routed `partial` for it.** A spec comparing a package name as
  data compiles after any rename. The control is a fixture app's boot, and whether wave 2's moved suite
  carries a fixture that installs a satellite is unmeasured, so the interval in which that control is
  armed is not established here.
- **Demand 32 is routed `partial` on a decision this document makes.** `satelliteMigrationDirs` does not
  survive MFT-01 and `resolveMigrationStubs` is not published, so a demander importing either by name still
  fails; `resolveMigrationPlan` is what a satellite resolves to, and `resolveMigrationStubs` stays inside
  `configure`, selecting sol's own templates. That is closure by replacement, which is defensible and is
  not what the demand asked for, so the verdict says so rather than claiming the name.
- **MFT-05's `.mjs` guard reading manifests as data was not prototyped.** It is the same accommodation MFT-08
  makes and it is stated rather than tested, and the risk is that the guard's key rule and the reader's
  drift apart, which is the second copy this document is against.
- **Cross-satellite migration order is out of scope.** MFT-05 closes order within one satellite's own channels,
  which is what demand 36 asks. Two satellites altering the same table in an order neither declares is a
  different problem and nothing here addresses it.
- **The count of satellites whose channels order badly today is unmeasured**, so MFT-05's breaking effect is
  stated without a number.
- **This document carries no deferred mechanism.** Every invariant names its own construct, so
  `check-crossrefs.mjs`'s second and third rules have nothing to test here. Its first rule applies: the
  documents named are `00-foundation.md`, `03-abi.md`, `04-crosswalk.md`, `06-isolation.md`,
  `10-platform.md`, `19-verification.md`, `20-execution.md`, `21-demand-coverage.md` in this bundle, and
  `11-migrations.md` and `13-rename-to-conto.md` in `design/conto-universal-monetization/`.

## 7. Open decisions owned by the user

Two decisions that appeared here in an earlier draft have been folded into the invariants and are
recorded below as rationale rather than as questions, because leaving them open would have meant routing
demands 63 and 22 `partial` on an unmade decision while the invariants asserted them as settled. A
decision an invariant already depends on is not open.

1. **Settled in MFT-01: a capability selection is host configuration, derived once at boot, and the publisher
   reads the same value.** The publisher runs once at `configure` time and the fold runs at every
   `tenant:migrate`, so they are different moments, and one source means the doctor, the migrator and the
   publisher cannot drift. Two sources means a host can publish a channel it has not selected and the
   migrator will then find stubs for a capability it is meant to skip. The cost is that changing the
   selection after install requires a re-publish, and that is worth paying, because a selection that can
   change silently between publish and migrate is the same contradiction MFT-01 exists to prevent. If the user
   overturns this, MFT-01's scan loses its second clause and demand 63 goes back to `partial`.
2. **Does the closed `CORE_FEATURES` array admit a host-declared extension?** The counter-case is a host
   shipping its own first-party plugin that provides a capability a satellite wants to require.
   Recommended: **closed for now, revisited when a host actually asks.** Opening it costs one union member
   and reintroduces the unknown branch, so it should be paid for by a real requirement rather than by
   symmetry with a rule written for a different situation. This one is genuinely open, and MFT-06 holds either
   way: an opened array still resolves through a total `Record`, it just acquires a case.
3. **Settled in MFT-02 and MFT-04: `formerPackageNames` lives on the manifest, and the sol-owned alias map is
   derived from the manifests rather than written beside them.** Core keeps `OFFICIAL_SATELLITE_ALIASES`
   at `configure.ts:132-135`, which is sol-owned, and demand 22's ask is literally the manifest field, so
   the sol-owned form could not have closed it. A third-party satellite can also be renamed and a
   sol-owned list cannot know about it. The cost is that a satellite could claim a former name that was
   somebody else's, which is why the derived map keeps `buildMigrationAliasMap`'s fail-closed rule on a
   duplicate or chained alias. If the user overturns this, MFT-04's statement is wrong and demand 22 goes back
   to `partial`.
4. **Does an ambiguous publication state refuse the whole `configure` run or only that stub?** Recommended:
   **the whole run.** Partial publication leaves a host in a state neither the doctor nor the migrator has a
   name for, and `buildMigrationAliasMap` set the precedent by failing the whole fleet map on one bad row.
5. **What belongs on `check-no-satellite-name-literals.mjs`'s exception list?** The scan's scope and
   pattern are settled in MFT-08, over the whole tree and keyed on the array's members, because a literal in a
   docs page or a fixture is the class the ledger found ten instances of and the compiler covers none of
   them. What is open is the list of places a member name must legitimately appear as text: the array's own
   module certainly, a docs page probably, and a fixture app's `adonisrc` if wave 2 carries one.
   Recommended: **the list is an array inside the script beside the import, never a comment convention
   nobody can grep for**, and it only shrinks.
