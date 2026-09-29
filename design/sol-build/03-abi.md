# 03 ABI: the published surface, and the instrument that has to exist first

Sol publishes an interface that nine satellites, two demo applications and a benchmark workspace
compile against. This document settles what is in it, how it is versioned, and why the gate that
measures it is built before the surface it will measure.

The ordering argument in section 6 is the one thing here that two independent passes reached
separately, three weeks apart, with no shared input. That is the strongest evidence in this bundle for
anything.

## 1. What already ships

Core declares **twenty entry points** in its `exports` map and ships **four** api-extractor configs
with four goldens in `etc/`. `scripts/check-api-report.mjs` states its own rule at lines 18 to 21:
"Per-entry opt-in: a package with no config is skipped, not failed." Nothing cross-checks the exports
map against the config set.

**Observed, `_evidence/abi-supply.mjs`**, resolving every entry point through its barrel:

| | Symbols |
|---|---|
| Published across twenty entry points | **634** |
| Imported by anything in this monorepo | 174 |
| Imported by nothing | **460**, seventy-three per cent |
| Published by `/services` alone | 207, of which 158 are imported by nothing |

**Observed, `_evidence/abi-demand.mjs`**, production sources only: **158 distinct symbols across 579
import sites in eleven packages.** With tests, 174 symbols and 930 sites.

The 207 figure for `/services` matches the count the core inventory reached by running api-extractor
over the same entry point, which is the only independent calibration this scanner has.

## 2. The gap

Three failures, and they are different from each other.

**The gate is blind on four fifths of its subject.** Sixteen entry points have no config, so a
third-party type reaching a public signature produces no diff. `bentocache` leaks through
`getCache`, `cacheFor` and `buildCacheStack` in `services/index.ts`, and the golden that is supposed
to catch exactly this cannot see the file.

**The alarm was disarmed in place.** The one golden that does report forgotten-export warnings has
**49 of them committed into it as expected content**, so the diff matches on every run and the alarm
cannot fire. **Observed 2026-09-19 by wave 0** (`WAVE-0-2026-09-19-instrument-and-baseline.md`), where
this sentence read "Read from the inventory, not re-observed here": the number is exact, and it is 43
warnings in the short shape plus 6 in the long one, in this one golden. The other three goldens carry
five more, so the frozen corpus is 54. This is worse than no gate, because a green gate is evidence
and a missing one is not.

**And it is drifting, not merely wrong.** The extraction plan recorded four configs for seventeen
subpaths on 16 August. Today it is four for twenty. Three entry points were added and none acquired a
config, which is the expected behaviour of an opt-in gate under normal development and the reason
opt-in is the defect rather than the coverage number.

A fourth, which belongs to the surface rather than the gate: **`/internal` is public API wearing a
name that asks people not to use it.** It publishes 32 symbols, nine of which are imported by three
packages: the envelope primitives (`sealV2WithKey`, `openV2WithKey`, `decryptWithAppKey`), the WORM
writer and its db type, three isolation helpers, and a concurrency utility. Every one is a legitimate
shared primitive. None is internal. The inventory files the stability claim on that subpath as R4, a
documented property nothing holds, and it is right.

## 3. Sol's entry-point set

Designed from the demand data rather than from where files sit. The measured production demand that
lands in each entry, after the boundary in `02-boundary.md` sends the six departing satellites' symbols
and the quota engine's out, is printed per destination by `CROSSWALK.md`, and it is not restated here.

**This table carried a sites column until 2026-09-29**, and the sentence below it carried the totals.
Both were typed once and never re-derived, and nothing read either of them. When the demand census was
re-derived on 2026-09-28 the column disagreed with the generated table in fourteen of its seventeen
rows, `/sdk` by thirty-six sites and `/middleware` by eleven, and the sentence said sol publishes 136
symbols across 530 import sites while the generator it cited printed 161 across 581. It was wrong in
kind as well as in number: the generator counts (entry, symbol) pairs, so one symbol imported through
two subpaths is two, which is the incommensurability `INSTRUMENT-2026-09-21-carry-manifest.md` found in
the 477, and "publishes" was false for the thirteen names `CROSSWALK.md` withholds, which stay in sol
and are published by nothing. A count restated beside the generator that owns it is a copy nobody
holds, so the copies are gone.

**Observed, `build-abi-partition.mjs`**, which prints the (entry, symbol) pairs of production demand
that stay in sol and those that leave, against 634 pairs core publishes today. The instrument was
`abi-partition.mjs`, an evidence script, until 2026-09-20, when it moved and became a generator with a
`--check`, because it measures no tree: it is a pure function of the committed demand census and a
hand-written owner map. The names with no row in that map are assumed to be sol's, which is a declared
ceiling, `UNOWNED_CEILING`, that can only shrink and not a decision anybody has taken;
`HARDENING-2026-09-20-evidence-fence.md` carries the measurement.

| Entry | What it carries |
|---|---|
| `.` | Activation and configuration: `tenancy`, `withTenantScope`, `getConfig`, `setConfig`, `defineConfig`, and `configure`. **`configure` was added 2026-09-24** by `DECISION-2026-09-24-carry-verdicts.md`, and it is forced rather than chosen: `@adonisjs/core` 7.5.0's configure command does `this.app.import(packageName)` and then reads `packageExports.configure`, warning "the module does not export the configure hook" and publishing nothing when it is absent, which is read at `node_modules/@adonisjs/core/build/commands/configure.js:55` and `:119-120` of the frozen monorepo. There is no fallback to the `adonisjs.configure` field of `package.json`, which that file never reads. The frozen package carries the re-export at `src/index.ts:160` with the same reasoning beside it, written after `4dfdae9` found the quickstart's first command to be a silent no-op. This entry is where a host's database schema is decided, so an omission here is the same class of defect as the provider subpath wave 1 landed. |
| `/types` | Contracts and closed vocabularies: `TenantModelContract`, `TenantStatus`, `TenantRepositoryContract`, `TENANT_REPOSITORY`, the resolver and Isthmus vocabularies, `MultitenancyConfig`, and the `Plane` and `ScopeAxis` vocabularies the model statics are typed over; and, added 2026-09-15 per `08-scope.md`'s SCP-04, the `ScopedTransaction` type the `/isolation` row's choke takes. |
| `/models` | The three base classes and the mixins, four of each since 2026-09-15 when ISO-01 added the per-tenant backoffice form. Replaces `/base-models` and `/mixins`. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 4): the mixins come first, because under Lucid 22's generated schema classes `compose(CustomerSchema, TenantPlane)` is the default authoring shape and a base class is the exception. The entry carries the four plane mixins `TenantPlane`, `BackofficePlane`, `PerTenantBackofficePlane` and `CentralPlane`, the fourth added 2026-09-15 when ISO-01 settled who sets the per-tenant scope; the four base classes `TenantBaseModel`, `BackofficeBaseModel`, `TenantBackofficeModel` and `CentralBaseModel`, the third added the same day, as the convenience for a model with no schema class; `TracksDataChanges`; the registration choke `registerModel` with its `PlaneDeclaredModel` constraint, which is what forces the `plane` and `scope` statics, since neither a base class nor a mixin can force a static on a subclass; and the adapter's total read `planeOf`. The `Plane` and `ScopeAxis` vocabularies the constraint reads are closed vocabularies and publish from `/types` with the others. The measured demand `CROSSWALK.md` prints for this entry is the old tree's, and the new names add nothing to it. |
| `/sdk` | The satellite ABI: manifest, contract compatibility, configure kit, guard audit factory, identifier helpers. |
| `/plugin` | The plugin ABI: `definePlugin`, the builders, the API version, and since 2026-09-29 the `PluginException` family the plugin platform throws. That family is F42 of `design/core-readiness/FINDINGS.md`: thrown from `define_plugin.ts:266` and from the registries and the scheduler, exported from no frozen entry, so a plugin author was thrown a class they could not `instanceof`, and no census can see demand for a class nobody can import. The user took F42's remedy on 2026-09-29, `DECISION-2026-09-29-carry-rows.md`: the family publishes from the surface that throws it. And `LasagnaCapabilities`, which `10-platform.md`'s PLT-04 publishes and a satellite extends with `declare module` on this entry, which only merges if the entry exports it. |
| `/events` | Lifecycle events. |
| `/egress` | `safeFetch`, its options and failure kinds, URL validation, the abort-signal helpers. Replaces `/safe-fetch` and `/signals`. |
| `/health` | Probes, the doctor and its checks, satellite metric families, the routes helper. |
| `/observability` | The tracer, cache, queue and breaker contracts and their accessors, the log context, resilience. |
| `/exceptions` | Typed failures. |
| `/isolation` | The driver seam, `getActiveDriver`, the RLS helpers `withTenantRls`, `setTenantRlsGuc` and `DEFAULT_RLS_GUC` and the catalog probe, which `06-isolation.md`'s ISO-06, ISO-09 and ISO-11 publish and which the first draft of the carry rows withdrew until the closing round of 2026-09-29 found it, the driver registry a host registers a driver through, which the user published on 2026-09-29 because ISO's own mechanism reaches a runtime-registered driver through it, table location, vector provisioning, statement splitting. **Extended 2026-09-15** (the audit's step 0b, `06-isolation.md`'s ISO-12): the `backoffice` namespace with `backoffice.table(trx, name)`, the one raw spelling for a shared-plane relation, so the golden carries the choke's signature under ABI-01. Its argument comes from `08-scope.md`'s SCP-04 and publishes where the scope does: `scope.transaction(fn)` is a method of the scope `tenancy.run` mints from `.`, not an export of its own, and its `ScopedTransaction` type publishes from `/types` beside `Plane`. |
| `/secrets` | `readSecret`, `writeSecret`, the secret class, and the envelope primitives that were in `/internal`. They keep the `enc_v2` envelope over the framework's `EncryptionManager`, per `15-egress.md` section 7's decision 8. |
| `/audit` | The audit floor, the destination registry and its receipt, the audit row, the WORM writer and its db type, and the immutability-trigger reader with its three closed arrays and its enablement parser. |
| `/metering` | The quota contract: the reservation type, its parser, the rail interface, the failure vocabulary and the exception. No engine. |
| `/jobs` | `InstallTenant`, `UninstallTenant`. |
| `/middleware` | The kernel middlewares a host registers by name, which since the demand census could read `router.named` on 2026-09-28 are measured: `TenantGuardMiddleware`, `RateLimitMiddleware` and `CustomDomainMiddleware`. The two plan-derived ones leave with the quota engine, the impersonation and metrics ones leave with their satellites, and `CentralOnlyMiddleware` and `UniversalMiddleware`, which no host registers by name, land unpublished beside the router macros that use them. |
| `/testing` | The test surface sol publishes: the frozen barrel's six modules, whose one consumer is a spec the demand census does not read, and since 2026-09-29 `createResolverStateBaseline`, which `satellite-test-kit` reaches by a dynamic import that the census does read. |
| `/commands` | The ace command index. Referenced by string from `adonisrc`, imported by nobody. |
| `/providers/sol_provider` | The provider a host registers. **Added 2026-09-19** by `DECISION-2026-09-19-greenfield-execution.md` section H and landed 2026-09-20 by wave 1 (`WAVE-1-2026-09-20-root-and-skeleton.md`). The set above had eighteen rows and none of them was a provider, while core publishes `./providers/multitenancy_provider` and its `configure` writes that exact string into the host's own git-tracked `adonisrc.ts`. Running the line a host runs after the rename gave `ERR_PACKAGE_PATH_NOT_EXPORTED`, so `20-execution.md` section 2's rule, the one that document calls more important than the waves, lived inside a module no host could load. Referenced by string, imported by nobody, and the same shape as `/commands` for the same reason. |

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`), with no new
entry point, and corrected the same day after its panel, which found the first version publishing two
transaction brands away from the one they sit beside and one type nowhere. `.` gains
`tenancy.runAsPlatform` and `tenancy.operatorRequestOf` (`08-scope.md`'s SCP-05); a session is closed
early through its own `close` method, so no close function is exported. `/types` gains
`PlatformSession`, `PlatformSessionId`, `PlatformPrincipal`, `PlatformSource`, `OperatorRequest`,
`PlatformGrant` and the augmentable `PlatformGrantRegistry`, the two host-hook answer types,
`PlatformReadTransaction` and `UnattributedWriteTransaction` (`06-isolation.md`'s ISO-13), which
publish beside `ScopedTransaction` for the reason the `/isolation` row gives for it, `ScopeActor`
(`07-lifecycle.md`'s LIF-02 extension), and `TENANT_NULL_MEANINGS` with its type (ISO-14). `/audit`
gains `WormChainKey` and `PLATFORM_AUDIT_OUTCOMES` (`13-audit-worm.md`'s WRM-10 and WRM-07 extension),
since `/audit` is where the writer's row and entry types publish. `/isolation` gains the second overload
of `backoffice.table` (ISO-12's extension). `/commands` gains the platform session revoke command.
`/models` gains nothing new to import, and its per-tenant forms gain two required statics a model
writes itself. Each name enters the golden of its entry under ABI-01 and carries its `@publishedFor`
tag under ABI-04.

Seventeen entries plus `/commands` and the provider subpath, **nineteen** in all, against twenty
today. Four decisions are worth stating because
each is breaking and each buys something.

**`/services` is deleted.** It published 207 symbols, 158 of them imported by nothing, and it was
where anything without an obvious home landed. Nothing in its name says what belongs in it, which is
why 158 symbols could accumulate there without any single act looking wrong. Its live contents move
to `/isolation`, `/audit`, `/observability`, `/health`, `/metering`, `/sdk` and `/types`, and each of
those names answers "does this belong here". **This sentence listed five of those seven until
2026-09-24**, and the two it omitted are not a rounding: `CROSSWALK.md` sends eight `/services`
symbols to `/sdk`, among them `resolveTenantRepository`, `HookRegistry` and `consumeRateLimit`, and
one to `/types`. `src/services/` is 117 of the 368 files of the frozen package, so this sentence is
the main entry rule for a third of the carry manifest, and nothing held it against the generated
table that contradicted it. Both artefacts were gated and both were green.

**`/internal` is deleted.** Its twelve live symbols move to `/secrets`, `/audit`, `/isolation`, `/sdk`,
`/egress` and `/testing`. This sentence said nine and four destinations, the fourth being
`mapWithConcurrency` and added on 2026-09-24, until the demand census was re-derived on 2026-09-28
against a reader that crosses `await import()` and a re-export. That found three more:
`validateExternalHttpsUrl`, re-exported by `packages/admin/src/controllers/helpers.ts:11`, and two
reached only by a dynamic import, `validateResolvedHostIsPublic` from `packages/sso/src/sso_service.ts`
and `createResolverStateBaseline` from `packages/satellite-test-kit/src/run_integration_suite.ts`. The
same re-derivation placed those two at `/internal` itself, the entry this paragraph deletes, and no gate
refused it until 2026-09-29; `build-carry-manifest.mjs` now holds every crosswalk destination against
this table. A subpath that promises instability and has six dependent packages is a promise nobody can
keep, and `packages/crypto/src/models/with_encrypted_fields.ts:19` already hand-copies a type rather than
importing it, which is what happens when a boundary is unusable.

**`/config` folds into `.`.** `getConfig` has 41 import sites, the second most-used symbol in the
platform, and it is the activation surface rather than a separate concern.

**`/safe-fetch` and `/signals` become `/egress`.** Both are about leaving the process, and
`05-egress.md` in the AI bundle already needs `isLoopbackUrl` re-exported, which no current subpath
does.

## 4. The invariants

**ABI-01. The gate's subject is the `exports` map, and an entry point without a golden fails.**
*Altitude.* Replaces the per-entry decision to add a config, which is the decision that was skipped
three times in three weeks.
*Mechanism.* `check-api-entry-coverage.mjs` reads `package.json`'s `exports` keys and the
`api-extractor.*.json` set, and fails on any key with no config. It ships `--self-test` with a
positive and a negative fixture.
*Why the pattern becomes inexpressible.* Adding an entry point without a golden is a CI failure, so
the surface cannot outgrow its instrument. The opt-in default is what made that possible and it is the
thing being removed.
*Fail posture.* CI failure. Never runtime.
*Mutant.* Add an `exports` key with no config; the gate goes red. Null mutant: add a key and its
config together; the gate stays green.
*Additive or breaking.* Additive as a script, breaking in effect, because it will fail on day one
against sixteen missing configs. That is the point, and section 6 orders it accordingly.

**ABI-02. A golden may not contain the detector's own diagnostics.**
*Altitude.* Replaces trusting that a green diff means a clean surface.
*Mechanism.* `check-api-report.mjs` fails on a golden carrying a line with an api-extractor message
code, independently of whether the diff matches, and refuses a config whose effective `messages` block
takes such a code out of the report. The committed warnings become failures on the first run and are
fixed rather than re-committed. **Their number is 54 and not 49.** **Corrected 2026-09-29** by
`DECISION-2026-09-29-carry-rows.md` on the panel of 2026-09-25's finding: 49 is the root golden, the one
section 2 names, and the frozen tree watched four surfaces carrying 54, while the twenty goldens wave 0
captured carry 149 (`WAVE-0-2026-09-19-instrument-and-baseline.md` section E). None of those is sol's
number, which is what the first run over sol's nineteen entries in wave 2 reports. **Corrected 2026-09-19 by wave 0**
(`WAVE-0-2026-09-19-instrument-and-baseline.md`), which built the rule and ran it against the real
corpus. This said "a golden containing a `Warning:` line", and the tool writes the same diagnostic in
two shapes, the short `// Warning: (ae-forgotten-export) ...` and the long
`// src/tenancy.ts:147:21 - (ae-forgotten-export) ...`, which carries no prefix. The golden section 2
names holds 43 of the first and 6 of the second, so a rule written from the old sentence finds 43 of
the 49 and the other six stay invisible. The second clause is the other half the same round measured:
the diagnostics reach a golden only because api-extractor's defaults set `addToApiReportFile` true on
six message ids, a switch independent of `logLevel`, so one override empties every golden without
touching a byte of source (`_evidence/wave-0-baseline/w0-2-abi02-real-corpus.txt`).
*Why it becomes inexpressible.* A diagnostic cannot be silenced by promoting it to expected output,
because the expected output is checked for diagnostics, nor by switching it off in the config, because
the config is read.
*Fail posture.* CI failure.
*Mutant.* Paste either shape into a golden; the gate goes red even though the diff matches. Null
mutants: prose containing the word "warns", and a published symbol named `warningFor`, both green.
*Additive or breaking.* Additive rule, breaking on the current goldens.

**ABI-03. No third-party type appears in any published signature.**
*Altitude.* Replaces reviewing each new export for leakage.
*Mechanism.* A scan over every golden for identifiers resolving outside sol's own module graph,
with an allowlist covering AdonisJS and Lucid types sol deliberately re-exposes. The allowlist is a
declared array and only shrinks, and `12-contracts.md` empties it of the five current entries by
putting sol's own interfaces in front of `bullmq`, `opossum`, `bentocache` and OpenTelemetry.
**Corrected 2026-09-15, during the audit's step 0b:** four of the five. The fifth entry is `luxon`'s
`DateTime` in `TenantModelContract`, which CTR-03 and section 7 keep as a permanent exception, so the
array shrinks to one rather than to zero; and `06-isolation.md` section 7 and `08-scope.md`'s SCP-04
both ask for one entry to be added, `TransactionClientContract`, which is the reading `06-isolation.md`
section 7's decision 6 must settle (**Corrected 2026-09-15**, by the panel over the audit's step 0b: this clause first said "section 9",
meaning this document's, which carries no such item) before this sentence can be written as a
count.
*Why it becomes inexpressible.* A signature returning `BentoCache<...>` fails the scan, so
`dependencies: {}` cannot regress silently to a hard dependency through a return type.
*Fail posture.* CI failure.
*Mutant.* Return an `opossum` `CircuitBreaker` from a published method.
*Additive or breaking.* Additive.

**ABI-04. Every published symbol has a consumer or a written reason.**
*Altitude.* Replaces the accumulation that produced 460 unimported symbols.
*Mechanism.* `check-abi-demand.mjs` runs `abi-demand.mjs`'s scan across the workspace and fails when a
published symbol has no importer and no `@publishedFor` tag giving the reason (a host-facing API a
satellite would not import, a type reachable through a signature, a documented extension point).
**Corrected 2026-09-20 by wave 1** (`WAVE-1-2026-09-20-root-and-skeleton.md`), which wrote the first
one and watched it fail: this said `@publishedFor`, and a hyphen is not legal in a TSDoc tag name,
so api-extractor answered `tsdoc-characters-after-block-tag` and told the author to escape the `@`.
A tag nobody can write is not a mechanism, and the escaped form is prose. The name is now a legal
identifier and the tag is DECLARED, in `packages/sol/tsdoc.json`, which is what makes it a tag
rather than a string somebody greps for; the declaration is the reason the warning stops rather than
being silenced.
*Why it becomes inexpressible.* A symbol cannot be exported speculatively, because "somebody might
want it" is not one of the accepted reasons and the tag has to name which one it is.
*Fail posture.* CI failure.
*Mutant.* Export a new symbol from a barrel with no consumer and no tag.
*Additive or breaking.* Additive. Note this gate has a false-positive class: a host-facing API that
only an application imports, which no workspace scan sees. The tag exists for that case, and the
honesty bound in section 8 records that the tag is the weak point.

**ABI-05. Removal is dated, never silent.**
*Altitude.* Replaces the judgement call about when a deprecated symbol can go.
*Mechanism.* A removed symbol first carries `@deprecated Use X, removed no earlier than <ISO date>`,
which api-extractor writes into the golden, so the deprecation itself is a reviewable diff.
`check-deprecation-dates.mjs` fails when a date is absent or malformed, and warns when one has passed.
*Why it becomes inexpressible.* Deleting a published symbol in one commit fails the golden diff, and
the diff shows the tag rather than an absence.
*Fail posture.* CI failure on a missing date, warning on an expired one.
*Mutant.* Delete a published symbol without a prior deprecation commit.
*Additive or breaking.* Additive.
*Note.* At `0.0.0` sol may break anything and this rule looks premature. It is here because the
habits set now are the ones in place at `1.0.0`, and because `04-crosswalk.md` is a nine-package
migration that will want the tag on every renamed symbol.

**ABI-06. There is no unstable-by-name subpath.**
*Altitude.* Replaces `/internal`'s promise, which three packages already depend on.
*Mechanism.* Structural: no such entry point exists. What was in it is published under a name that
says what it is, with the same gate as everything else.
*Why it becomes inexpressible.* There is nowhere to put a symbol that avoids the golden.
*Fail posture.* Not applicable.
*Mutant.* Add an `exports` key named `./internal`; ABI-01 requires a config, ABI-04 requires consumers, so it
gains no exemption from anything.
*Additive or breaking.* Breaking. Nine symbols across three packages move, listed in `04-crosswalk.md`.

**ABI-07. The contract version of every published surface is derived, not hand-listed.**
*Altitude.* Replaces the hand-maintained `NON_SURFACE_CONTRACT_VERSIONS`, which the two satellite
designs read in opposite ways, and which the inventory names as one of two contradictions that must
be decided in one sitting.
*Mechanism.* The set of versioned surfaces is derived from the entry-point map, and
`check-extension-contracts` fails when a surface has no version rather than when a hand-written list
disagrees.
*Why it becomes inexpressible.* A surface cannot be added without a version, because the list is the
map.
*Fail posture.* CI failure.
*Mutant.* Add a surface with no version constant.
*Additive or breaking.* Breaking for the current list. Resolves the contradiction in favour of
derived, which is the same shape as `check-peer-ranges.mjs` and `buildMigrationAliasMap`, the two
guards in this repo that already work this way.

## 5. What sol does not publish, and why that is a decision

The 460 unimported symbols are not all dead weight. Three classes hide in there and only one is
simply removable.

- **Genuinely unused**, the majority. Deleted.
- **Host-facing**, which a satellite would never import but an application might: middleware
  builders, config helpers, exception classes. ABI-04's tag covers these and the tag is the honest weak
  point of the whole scheme, because nothing verifies the reason is true.
- **Reachable through a signature but exported nowhere**, the forgotten-export class. The inventory
  counted 45 by running api-extractor over all twenty entries. This bundle did not re-derive it, and
  `abi-supply.mjs` structurally cannot: it answers "which names are exported", not "which types are
  reachable". ABI-01 makes the count visible on the first run; it does not fix it.

The user's open decision on whether the 45 are fixed in one pass or grandfathered into a shrinking
allowlist is section 9, item 1.

## 6. Fix order: the instrument before anything it measures

Every other change in this bundle moves a surface that nothing currently gates. Sixteen of twenty
entry points produce no diff on any change, so a wave that lands a new type in `/isolation` before
the gate exists has no way to know what it published.

Two passes reached this independently. The extraction plan's section 1.5 identified the opt-in gate
as defect D4 on 16 August and made closing it wave 1, three weeks before the inventory reached the
same ordering from a completely different starting point, and neither knew of the other. That is not
a strong argument repeated; it is two arguments that happen to agree, which is rarer and worth more.

There is a second reason specific to sol, which neither pass could have had. The whole build is a
rename of every import site `CROSSWALK.md` counts. The golden diff **is** the migration's proof: it is
the only artefact that can show that the surface after the rename is the surface intended, rather
than the surface that happened to compile. Building the instrument second means doing the migration
blind and then measuring the result.

So: ABI-01 and ABI-02 land first, in the same commit, before any type in this bundle is written. The bundle
starts red, with sixteen missing configs and 54 committed warnings, 49 of them in the root golden, and that first red run is the
baseline every later wave is diffed against.

## 7. Acceptance

- `check-api-entry-coverage.mjs --self-test` green; the real run red on day one with sixteen named
  entries; green after the configs land.
- A golden containing a `Warning:` line fails even when the diff matches. Verified by planting one.
- The `/services` and `/internal` entry points are absent from `exports`, and
  `check-api-entry-coverage.mjs` reports **nineteen** entries, each with a config and a golden: the
  seventeen of section 3 plus `/commands` and `/providers/sol_provider`. **Corrected 2026-09-19 by
  wave 0**, which was written from this line: it said seventeen, section 3's table had eighteen rows,
  and `AUDIT-2026-09-14.md` says "seventeen entry points plus `/commands`" at its lines 58 and 1176.
  **Corrected again 2026-09-20 by wave 1**, which added the provider row section H of
  `DECISION-2026-09-19-greenfield-execution.md` found missing, and the count moved with it. The line
  is the acceptance for the COMPLETED surface: at `0.0.0` sol publishes one of the nineteen, the
  provider, and the gate reports one entry with one config and one golden, which is green and is not
  this line.
- `abi-demand.mjs` run against the workspace after the migration reports zero import sites resolving
  to a subpath sol does not publish.
- No golden contains an identifier from `bullmq`, `opossum`, `bentocache`, `@opentelemetry/api` or
  `luxon`, except the `luxon` `DateTime` in `TenantModelContract`, which `12-contracts.md` argues is
  correct and permanent.

## 8. The honesty bound

- **The 634 is measured by a regex barrel parser**, calibrated against api-extractor's independent
  207 for `/services`. Treat it as accurate to a few per cent, not exact. The 158 demand figure was
  audited against two files counted by hand, including one multi-line import, and matched both.
- **The demand scan sees this monorepo only.** A published library's real consumers are outside it.
  Every number here is a lower bound on demand and an upper bound on dead surface, and ABI-04's tag is
  where that limitation is absorbed rather than solved.
- **The 45 forgotten exports are inherited.** Not re-derived, and not derivable by the scanner used
  here.
- **The 49 baked warnings are read**, not observed. The claim that the diff therefore matches was not
  verified by running the gate.
- **No mutant was planted for any invariant here.** ABI-02's mechanism in particular is a reading of what
  `check-api-report.mjs` does today.
- The entry-point set in section 3 is a design, not a measurement. The demand data constrains it and
  does not determine it: `/observability` and `/isolation` could be one entry, and `/metering` could
  live inside `/types`. The argument for splitting them is that a name which answers "does this
  belong here" is the mechanism against another `/services`, and that argument is judgement.

## 9. Open decisions owned by the user

1. **The 45 unnameable types: one pass, or a shrinking allowlist?** Recommended: a shrinking
   allowlist with a hard rule that it never grows, and a first pass that fixes the thirteen the
   inventory names as reachable by a consumer today. Fixing all 45 in one commit competes with the
   migration for the same review attention, and the thirteen are the ones costing a satellite
   something now.
2. **Does `/commands` stay an entry point?** It is imported by nobody and referenced by string from
   `adonisrc.ts`. Recommended: keep it, because ace resolves it by path and removing it is a runtime
   failure no compile step would catch, which is exactly the class this bundle is about.
3. **Is `/metering` its own entry, or part of `/types`?** Recommended: its own, so that
   `check-sol-contract-consumers.mjs` from `02-boundary.md` has a file to point at, and so that a
   host reading the entry list sees that metering is a contract sol publishes and does not implement.
