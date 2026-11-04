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
positive and a negative fixture. **Extended 2026-10-01** by `DECISION-2026-10-01-cross-entry-class.md`:
it also fails a key whose `types` condition is not the declaration twin of its `import` target, the
`.d.ts` tsc emits beside that `.js`. ABI-08 judges from the declarations a config names and a host
reads the ones the `types` condition names, and a narrowed `types` condition left both gates green in
the round of 2026-10-01 while a host importing twenty names the ledger admitted got TS2305 on each.
**Corrected 2026-10-06** by `WAVE-2-2026-10-06-the-instrument-before-the-carry.md`, whose closing round
reached the same TS2305 through five more spellings, a `types@` range, an object-valued and an
array-valued `types`, and a `node` or `default` condition ahead of `import`, which Node and TypeScript read
in key order: the shape of an `exports` entry is closed rather than modelled. A key is `.` or a `./`
subpath with no `*`, and a value is a string, `{ "import": <js> }`, or `{ "types": <d.ts>, "import": <js> }`
in that key order with string values, the twin clause applying to the third; anything else is refused,
because each reading the gate modelled left a spelling where it and a host read different declarations,
and sol writes the third shape and needs no other. The same round corrected where a golden is: a config's
report is named as api-extractor 7.59.1 names it, `reportFileName` being a base whose `.api.md` is put
back and whose `<unscopedPackageName>` is expanded, and a name with another token or any character
outside a plain file name, and a report variant other than the complete one, are refused, because the
golden this gate reads must be the file api-extractor compares. A run takes `--package <dir>` and
`--package=<dir>`, resolved against the working directory, and refuses an argument it does not know.
*Why the pattern becomes inexpressible.* Adding an entry point without a golden is a CI failure, so
the surface cannot outgrow its instrument. The opt-in default is what made that possible and it is the
thing being removed.
*Fail posture.* CI failure. Never runtime.
*Mutant.* Add an `exports` key with no config; the gate goes red. Null mutant: add a key and its
config together; the gate stays green. Point one key's `types` condition at a declaration file other
than its `import` target's twin; the gate goes red. **Added 2026-10-06**, each red: a `types@` condition,
an object-valued and an array-valued `types`, a `node`, `default` or `types` key after or beside `import`,
a nested condition object even when it names the twin, an array value, conditions at the top of `exports`
and a subpath pattern; an extension-less `reportFileName` whose golden was written without the suffix, a
`<packageName>` token, and a second report variant, written in the config or inherited from the base
config; and an argument the run does not know. Null mutants, each green: `{ "import": <js> }` alone, an
extension-less `reportFileName` whose `.api.md` golden exists, the `<unscopedPackageName>` token, and
`reportVariants` naming the complete report alone.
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
the config is read. **Corrected 2026-10-06** by `WAVE-2-2026-10-06-the-instrument-before-the-carry.md`:
read as api-extractor loads it, its `extends` chain and the bundled defaults included, wherever
api-extractor is installed. The read before it took the config and the base config beside it, and the
record's closing round took `ae-forgotten-export` out of every golden of a package with no owner map, and
`ae-incompatible-release-tags` out of a judged one, through one `extends` line each, with every gate green.
*Fail posture.* CI failure.
*Mutant.* Paste either shape into a golden; the gate goes red even though the diff matches. Null
mutants: prose containing the word "warns", and a published symbol named `warningFor`, both green.
**Added 2026-10-06**, each red: a messages block that takes a reported id out of the report, inherited
through `extends` by a package with an owner map and by one without.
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

**Answered 2026-11-01** (`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`), by the user, on
the reading and on the entry together, because SCP-04 publishes a branded Lucid transaction the day it
lands and the question cannot be deferred past that. The two sentences above describe two different
things and conflating them is what made the question unanswerable, so the array is PARTITIONED and the
shrink rule keeps the subject it was written for.

Class one is a third-party runtime library reached through a signature: `bullmq`, `opossum`,
`bentocache`, OpenTelemetry and `luxon`. It only shrinks, `12-contracts.md` empties four of the five,
and `luxon`'s `DateTime` is the permanent exception CTR-03 names. Class two is a framework type sol's
own mechanism HANDS a consumer, which is what "AdonisJS and Lucid types sol deliberately re-exposes"
always meant, and it can grow. What keeps it from being the back door that makes the shrink rule
decorative is a rule and not a reason field: a class-two entry names the invariant whose mechanism
puts that type in a consumer's hands, the invariant has to exist, and its mechanism has to be the one
doing the handing. Convenience has no invariant to name, so convenience cannot buy an entry.

Class two carries one entry today, Lucid's `TransactionClientContract`, named by `08-scope.md`'s
SCP-04 and `06-isolation.md`'s ISO-11. SCP-04's `ScopedTransaction` is that type plus a brand and
ISO-11's `RlsBoundTransaction` refines it, so a structural stand-in would leave the brand unforgeable
and unusable: a host would hold a value no Lucid builder accepts, which is the state Conto is in
today and pays for with a cast. The count is therefore writable at last: class one shrinks from five
to one, class two holds one, and the honest total is two.

**The entry is not growth, and that is measured rather than argued.** Decision 6 asked whether
ISO-11's entry would be the array's first growth or an instance of what it was declared to hold, and
suspected the question was smaller than it looks if a Lucid entry were already there. It is: the
nineteen committed goldens carry **twenty distinct (module, type) pairs from outside sol's module
graph**, over fourteen modules, and Lucid's `QueryClientContract` names a type in ten of the nineteen
while `DateTime` names one in eleven. So the published surface has re-exposed framework types since the carry, with
no array and no scan to hold them against, and what this answer adds is one more pair to a set of
twenty that a run cannot yet see, under the first rule that says which pairs are admissible at all.

**This block had no gate, which is what the entry above cost, and it has one as of 2026-11-04.** The
scan is `check-abi-foreign-types.mjs`; the name was written here because section G of
`WAVE-2-2026-10-31-the-carry.md` measured that it had none in any document, and a scan nobody can
name cannot have a register row, an anchor or a wave. Until it existed the allowlist was a partition
declared in prose rather than an array a run reads, and the array landed WITH the scan and not before,
because an array with no reader is the R4 shape `01-diagnosis.md` counted 39 times. The array is
`packages/sol/abi-foreign-types.json` and the gate carries six rules over it.

Three measurements from that landing belong here rather than in a record, because each one corrects a
sentence above. The subject is **23 distinct (module, type) pairs over 15 modules**, not the 20 over 14
this block measured on 2026-11-01 and not the 24 identifiers it quotes: waves 2 to 4 published more
framework surface while no run could see it. `QueryClientContract` reaches 11 of the nineteen goldens
and `DateTime` 12. And the partition has a **third shape neither class predicted**, which is one row:
`node:net`'s `LookupFunction`, a platform builtin that `engines.node` declares, where forcing it into
class one would apply "only shrinks" to something that cannot shrink while sol runs on Node and
forcing it into class two would demand an invariant that hands over a type the runtime already
provides. The ratchet therefore starts from what the surface HOLDS: three class-one rows, three
class-two rows that name a substantiating invariant, sixteen rows of declared debt with a wave, and
that one platform row. What the gate buys from today is that a NEW pair is red and a row that stopped
being true is red too.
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

**ABI-08. Every package declaration a published signature reaches is exported by an entry that owns the directory declaring it, and `ae-forgotten-export` is judged by that property rather than read as it.**
Added 2026-10-01 by `DECISION-2026-10-01-cross-entry-class.md`, which the user took after the three
rounds of 2026-09-30 and 2026-10-01.
*Altitude.* Replaces reading api-extractor's `ae-forgotten-export` as the judge of whether a type can be
named. That id answers whether ONE entry exports a type, because api-extractor analyses one entry at a
time, and it is wrong in one direction only: it reports a type another entry of the same package
publishes. Under the committed rows that is 46 (entry, name) pairs over 30 names from 10 of the 19
entries, the class `24-layout.md` rule 9 names. ABI-02 is not amended and its body is unchanged: this
rule narrows what reaches ABI-02's golden scan by exactly one message id, inside the gate and never
inside a config, and it puts the property that id approximated in its place.
*Mechanism.* `check-api-report.mjs` is the one writer of a golden, through `--update`. It judges a package
here only when the package commits an owner map, `entry-directories.json` beside its `package.json`, held
against the layout table its design names, which for sol is `24-layout.md` section 3. **Made exact by wave 2
on 2026-10-06** (`WAVE-2-2026-10-06-the-instrument-before-the-carry.md`): the map names that table itself,
by document and heading, so each package is held against its own design and never against sol's, and a
field the gate does not read is refused, because a field nothing reads is a control nobody runs. A package with no
owner map is not judged here: the gate leaves `ae-forgotten-export` in its report and ABI-02 reads it there
as before, so no package loses the alarm by lacking a map, and a satellite comes under this rule when the
wave that brings it writes its map and its layout table. For a package it judges, the gate runs every
config with `ae-forgotten-export` alone taken out of the report, in memory, by spreading the merged
messages object and never by deleting it, and ABI-02 still refuses a config that takes it out. In the
same process it reads api-extractor's doc model, with `docModel.includeForgottenExports` on and
`docModel.releaseTagsToTrim` empty, for every entry the `exports` map publishes, and it resolves every
reference a published declaration makes, an initializer's included, to its declaration with the
TypeScript checker over the same declaration files, loaded from beside the installed api-extractor so the
program and the checker are one TypeScript, so that the judgement and the agreement below compare a
declaration by its file and its declared name and never by name alone. What each entry exports, and under
which names, is read from the checker's export tables, and the doc model's export items are held to them by
declaration, so a model that attaches a name to another file is refused rather than trusted. Then:
- it refuses an item an entry exports whose declaring file lies outside the directories that entry
  owns, read from the package's owner map, and such an item does not count as nameable;
- it refuses a declaration reachable from a published signature, at any depth, that no entry exports,
  and names every entry that reaches it;
- it judges a first-layer reference api-extractor does not report by the checker alone, because
  api-extractor analyses no initializer: such a reference inside an initializer is a ledger row when
  another entry exports its declaration and is refused when none does, with a message naming the
  initializer and the explicit annotation that resolves it, and such a reference outside one is the
  disagreement two bullets below;
- it refuses a reference, and an export, that the checker resolves to no declaration, because a host
  reads either as `any`;
- it writes a reachable declaration that another entry exports as a row of
  `etc/<package>.cross-entry.md`, under the name the home entry publishes, read from the checker's
  export table of the home entry's declaration file, generated and diffed like a golden; a namespace
  export makes each member of its module nameable under the qualified name only, so a golden printing
  the member bare is refused;
- it refuses such a declaration when the referring golden has to print it renamed (`X_2`) or under a
  name its home does not publish, and when the signature naming it carries a wider release tag than the
  declaration has, a check api-extractor makes inside one entry and never across two;
- it holds, entry by entry, the first-layer declarations the judgement read to those api-extractor's
  own `ae-forgotten-export` stream reports in the same run, compared by declaration, in both directions;
- it refuses a golden import line that is relative, that is `import ... = require(`, that names the
  package at a subpath that is not an `exports` key or is the golden's own entry, or that is a bare
  specifier whose declarations do not resolve, from the package's own directory as a host resolves them,
  to a dependency, a peer or a Node builtin the package declares, because api-extractor prints each of
  those with no diagnostic and a host reads the type behind it as `any` or cannot resolve it;
- it admits an `ae-unresolved-link` message, one message at a time through api-extractor's message
  callback, only when the checker resolves the link's name from the comment's own declaration file to a
  declaration another entry exports, which is a link a host's editor follows; every other such message
  fails verify as before, and since that id never reaches a report, no report and no config changes;
- before it judges a package it judges one fixture of its own against the installed api-extractor,
  carrying four scenarios, an unexported `@internal` type, an alias-only home, a two-layer closure whose
  second layer is `@internal`, and a null of three correct cross-entry references, and judges nothing
  unless the judgement says exactly the four sentences those scenarios expect and no other;
- it reads a doc model only when the model's metadata names the api-extractor version the root
  `package.json` pins exactly, and only when every field the judgement reads is present, and otherwise
  judges nothing and fails;
- its committed stamp records that version, its self-test's case count, a digest of the gate's
  module closure read with `carry-readers.mjs`'s `allSpecifiers`, and the module list the digest is
  over, which must reproduce it, and its row in `scripts/guards.register.mjs` holds the case count
  against a floor that `scripts/check.mjs` reads;
- `--update` writes every report to api-extractor's temporary folder and copies goldens and the ledger
  into `etc/` only when the whole run passes, every package and every clause above, ABI-02's scan
  included, so a refused run leaves `etc/` as it was.

**Corrected 2026-10-06** by `WAVE-2-2026-10-06-the-instrument-before-the-carry.md`, whose closing round
raised 42 findings against the gate as first built; the clauses each one forced:
- it builds every program from the package's own tsconfig with the `types` that tsconfig lists, or none
  when it lists none, which is TypeScript 6's default, and as from the package's directory, set on the
  TypeScript api-extractor runs rather than on the process, because TypeScript memoizes the working
  directory on its first read; so a verdict depends neither on where the gate is run from nor on what it
  judged first, and a config that sets `compiler.overrideTsconfig`, or switches on api-extractor's own
  `includeForgottenExports` in its report or its doc model, is refused;
- it resolves every module specifier and every types directive of every declaration file in an entry's
  closure as a NodeNext host resolves it from the shipped file, and refuses one a host resolves to
  nothing, to another file than the program's, or in another case than the disk's, because a `paths`
  alias, a module suffix and an extension-less specifier each resolve for the package and for no host; a
  types directive naming the package itself is followed through its `exports` map, as a host follows it;
- it holds every bare specifier and every types directive anywhere in that closure, an initializer's
  import included, which api-extractor prints with no import line, to the package's dependencies and
  required peers, an optional peer counting as a package a host may not have;
- a name with no declaration is unresolved unless it is one of the three the checker makes itself,
  `globalThis`, `undefined` and `arguments`, and it refuses a published reference to a global declared
  outside TypeScript's lib and `@types/node` unless a host that loads the referring entry loads the file
  declaring it, through an import of a module whose `declare global` block carries it, a types directive
  or a path reference, because tsc names such a global bare and otherwise a host has it only when its own
  configuration loads the package;
- it refuses a home that exports a class, an enum, a function or a variable as a type only, admits a
  cross-entry reference through another entry's namespace export in its qualified form, admits a link only
  when every member segment of its name resolves, and passes an unexported `unique symbol` only where every
  occurrence of it is a computed key;
- it takes each golden's path from api-extractor's own prepared config and refuses, before anything is
  written, a config whose golden is not the file ABI-01 reads or which writes a report variant other than
  the complete one; a verify run refuses a golden no config names and a ledger no judgement writes, and
  `--update` removes them; the ledger exists exactly when it has a row; and an `exports` key outside
  ABI-01's shape leaves its package unjudged, since a judgement over a surface read in part would call
  nameable only what the other entries export.

*Why it becomes inexpressible.* A type no entry publishes cannot reach a golden as a bare name, because
the judgement reads the whole reachable closure by declaration and not the first layer by name, and a
reference it cannot find a declaration for is refused rather than skipped. A namesake cannot stand in for
it, because each reference is resolved to its file before it is compared. It cannot be published through
a module that re-exports it into an entry's directory, because the exporting entry must own the declaring
file. The one id cannot be taken out of the report by a config, because ABI-02 reads the config, and a
golden written without the gate carries the id and fails ABI-02's scan. **Why this is honestly weak in
five places.** A doc-model default removed a class the shape check could not see, measured twice on
2026-09-30, and the rounds of 2026-10-01 then found a line that skipped a missing item and a namesake that
masked one, which is why the no-item clause and the checker resolution exist. The stamp can be typed, as
`invariant-bodies.hash.json` can, and the self-test that proves the gate against a new version runs only
under `--guard-self-tests`, so the in-run canary is what the cadence sees. A doc model that attaches the
right name to the wrong file passed until wave 2 held the model's export items to the checker's export
tables; what is left of that weakness is a model that drops a declaration below the first layer in a way
none of the canary's four scenarios plants. Nothing here says whether a cross-entry reference should exist: a
signature of `/types` may name a `/testing` type and pass. And one golden does not say that a bare name
belongs to another entry; the ledger does, and the gate's diff holds it.
A satellite whose inferred export names a sol type must annotate it and import the type from its home
entry, the one the ledger names, because TypeScript refuses to name it through the entry that referred
to it and its message points the author at that entry. This cost is permanent, and the one inference
every plugin satellite makes, a provider written `export default definePlugin({...})`, is kept out of it:
`definePlugin`'s return type is a declaration `/plugin` owns, which `20-execution.md`'s wave 2 item 12
holds with a satellite that imports only `/plugin`.
*Fail posture.* CI failure.
*Mutant.* Each of these goes red with the golden diff matching: a module inside `/isolation`'s directory
that re-exports a type declared in a directory no entry owns, or one another entry owns, in the type
form, the renamed form and the `export * as` form; a type no entry publishes, named three layers behind
another entry's published type; a doc model that has lost an item, planted with a same-version
api-extractor that trims `@internal`; an unexported enum named only in a const initializer beside a
namesake another entry publishes; a cross-entry reference to a home bound only as a default; an
`import ... = require` of a hidden type, alone and masked by a legitimate reference of the same name; a
relative golden import line, a bare specifier to an ambient module the package declares, and a bare
specifier to a dependency that ships no declarations and whose `@types` package the package does not
declare; a link to a name no entry exports; a ledger row deleted; a cross-entry reference added without
`--update`; a golden written by plain `api-extractor run --local`; an `--update` whose new golden fails
the import-line clause, after which `etc/` is unchanged; the gate's override widened to
`ae-incompatible-release-tags`; a doc model that has lost `fileUrlPath`, `canonicalReference`,
`excerptTokens` or `releaseTag`, or that names another api-extractor version; the canary run under a tool
that trims `@internal` at the pinned version; a module of the gate's closure changed with the stamp left
as it was; and a second package with no owner map whose report the gate strips of the id. **Added by wave
2 on 2026-10-06**, each red: a doc model that attaches an exported name to another file; a stream that
stops reporting a declaration the checker finds, and one that reports a declaration the checker does not;
a reference to, and an export of, a name a declared package does not have; a declaration published through
a side door and named from another entry; an owner map that names no layout table, carries a field the
gate does not read, carries no augmentations table, names a key the exports map does not publish, gives an
entry no directory or not its own; a layout table row the gate cannot read; a stamp recording another case
count or version, or whose module list does not reproduce its digest; a root pinning a range; and a
prepared config that trims a release tag. Null mutants,
each green: a cross-entry reference in type, class-heritage and `typeof` position, one into a module
entry, and one to an enum in a const initializer, each with its ledger row; an entry owning two
directories through the owner map; an unexported `unique symbol` used as a computed key; a link to a name
another entry exports, which stays a link; and a second package with no owner map and no forgotten
export, which ABI-02 passes as before; and since wave 2, a `@beta` declaration naming another entry's
`@beta` type, a published signature naming a third-party class the package augments, an entry
re-exporting a third-party type, and a namespace export of an owned module. **Added by the closing round
of 2026-10-06**, each red: a `paths` alias, a module suffix and an extension-less specifier a host does not
resolve as the gate does, and a relative specifier in another case than the file; a peer the package
marks optional; a name nothing answers spelled `ns.Missing`, `import("x").Missing` and as a member of a
namespace export; an initializer naming an undeclared package; a global of a types package the tsconfig
lists, and a types directive to an undeclared package or to a subpath the package does not publish; an
unexported `unique symbol` in `typeof`; a link to a missing member of another entry's type; a class
exported by its home as a type only; a config that switches on `includeForgottenExports` or sets
`overrideTsconfig`; a golden no config names, a ledger of a package no longer judged, and a ledger whose
rows dropped to none; an `exports` key outside ABI-01's shape; a report variant other than the complete
one and a report name the gate cannot mirror; the same package judged from its own directory and from
another, which must say the same thing. Null mutants, each green: `typeof globalThis`, a global loaded by
a types directive the package declares, a global the module of a declared package declares and the
closure imports, a global `@types/node` declares, anonymous default exports of two module entries, a qualified
reference to another entry's namespace export, a link to a member that exists, an extension-less and a
tokenised report name, a relative `--package`, and `--package=<dir>` naming one of two packages.
*Guard.* `check-api-report.mjs --self-test`, whose ABI-08 cases spawn the gate over hand-written
declarations with no compiler, run by its row in `scripts/guards.register.mjs` per wave with a floor on
its case count that `scripts/check.mjs` holds against the stamp; every golden and the ledger are written
through the gate, so the judgement is reachable on every write.
*Additive or breaking.* Additive rule. It admits two things ABI-02 or a verify run refused through
api-extractor's per-entry analysis, a type another entry publishes and a link to one, and it refuses what
nothing refused before: a declaration published through a directory its entry does not own, a reference
the doc model cannot account for, and four golden import-line shapes a host reads as `any` or cannot
resolve.

**ABI-09. A module augmentation sol ships names only declarations some entry exports, by a type a golden prints, and every entry that reached it still does.**
Added 2026-10-01 by `DECISION-2026-10-01-cross-entry-class.md`.
*Altitude.* Replaces nothing, because nothing read augmentations before. api-extractor prints no
member of a `declare module` block in any golden, so a type named only inside one ships unreviewed, a
change to a member's signature leaves every golden byte-identical, and an augmentation whose declaration
file no shipped declaration reaches is one no host ever loads. Under the committed rows the Router and
request augmentations land unpublished, and a host importing only `.` got five TS2339, on
`router.tenant`, `router.central`, `router.universal` and `request.tenant` twice, observed by the round of
2026-10-01 against the built declarations.
*Mechanism.* A scan in `check-api-report.mjs` over the built declarations of every published entry's
closure, in a package the gate judges under ABI-08:
- every declaration file carrying `declare module` is reached, by an import with or without a clause,
  from the declarations of every entry whose declarations reached its counterpart in the frozen package,
  which for the Router and request augmentations is `.` and `/plugin`, so a move cannot take an
  augmentation away from an entry's consumers. **Made exact by wave 2 on 2026-10-06**
  (`WAVE-2-2026-10-06-the-instrument-before-the-carry.md`): those entries are named per file in the owner
  map's `augmentations` table, every file carrying an augmentation needs a row, a row naming a file that
  carries none or an entry the exports map does not publish is refused, and a file under the build
  directory carrying an augmentation that no published entry's declarations reach is refused, since no
  host ever loads it. The frozen tree carries four such files and not two: `src/types/contracts.ts`
  augments `@adonisjs/core/types` and lands in `/types`, reached in the frozen tree from `.`, `/plugin`
  and `/types`, so the carry owes its row as well, and `src/types/impersonation.ts`, the fourth, departs
  with its satellite. **Corrected 2026-10-06** by the record's closing round, which withdrew `/plugin`'s
  reach under a row naming `.` alone with every gate green: a row names every entry whose closure reaches
  the file and no other, so reach is withdrawn only by editing the row in the same diff;
- every member an augmentation declares has a type some entry publishes by name: an augmentation declares
  interfaces only, and each member is a property typed by a reference to such a name. **Corrected
  2026-10-06** by `WAVE-2-2026-10-06-the-instrument-before-the-carry.md`: a golden prints that type and
  never the member, so this bullet's first version, that a golden prints the member's signature, was
  false, and the record's closing round renamed a member, made one optional and deleted an interface's
  with every golden byte-identical, two lenses finding it on their own. Every member every shipped
  augmentation declares is a row of `etc/<package>.augmentations.md`, its file, target, interface, name
  with its `readonly` and `?`, type and deprecation, generated and diffed like a golden and written only
  by `--update`, which is the diff ABI-05 dates; the member's type, and every type argument it carries,
  recursively, is a keyword, a third-party type or a declaration an entry publishes at `@public`, so no
  function type, object type or literal rides inside a published generic, and a global it names, or a
  computed key names, is one every entry reaching the file loads, on ABI-08's reading of a global;
- every type an augmentation names resolves to a declaration some entry exports or to a third-party
  module, and every module an augmentation targets or names, through an import type included, and every
  bare import of its file, is a dependency, a peer or a Node builtin the package declares, so a relative
  target, an augmentation of the package's own module, is refused. **Corrected 2026-10-06** by the
  record's closing round, whose augmentations of a misspelt interface and of an unpublished subpath merged
  into nothing with every gate green, and whose heritage clause and import type added members and types
  no row named: the target is a required peer or a Node builtin, since an optional peer may be absent from
  a host and a dependency's augmentation lands on the package's private copy; it resolves from the file,
  and the file imports it, because TypeScript puts a module into a program by its imports and never by an
  augmentation of it; every interface merges into a declaration the target has; no interface carries a
  heritage clause; and no import type appears in the block, bare or relative;
- no shipped declaration carries `declare global`, a triple-slash `path` reference or an
  `import ... =` declaration, and `packages/sol/package.json` carries no `imports` field, because those
  four spellings reach a type by routes that neither this scan nor ABI-08 reads by declaration: on
  2026-10-01 a triple-slash reference to an unowned module carrying `declare global`, and a namespace's
  `export import` alias of an unowned type, each shipped a type no entry exports with api-extractor
  printing no diagnostic. **Corrected 2026-10-06** by the record's closing round, which shipped the
  globals of a `declare global` block by deleting its `export {}`: no declaration file in a published
  closure is a script, since every top-level declaration of a script is global.

*Why this is partial.* The scan proves that a type an augmentation names is exported, that its member
types reach a golden and its members the augmentations file, that the file is reached from every entry
its row names and from no other, and, since 2026-10-06, that its target is in the gate's program and its
interfaces merge there, with every edge resolved as a NodeNext host resolves it. It does not prove that
the members arrive in a host built another way, on another major of the peer or under a host's own
`paths`, so the host checks `20-execution.md`'s wave 2 item 7 runs, one importing only `.` and one
importing only `/plugin`, are what show that.
*Fail posture.* CI failure.
*Mutant.* A type no entry exports named only inside `declare module`, in an owned file and in an unowned
one; the Router augmentation left in `src/http/router_macros.ts` with nothing importing its declaration
file; the Router move with `RouteScopeCallback` left behind; the move with nothing in `/plugin`'s
declarations importing the moved file, which a host importing only `/plugin` meets as TS2339 on
`request.tenant()`; a member typed inline rather than by a published type; an augmentation targeting
`@adonisjs/http-server`, which the package does not declare; a triple-slash path reference to an unowned
module carrying `declare global`; a namespace's `export import` alias of an unowned type; an `imports`
field and a `#` specifier. **Added by wave 2 on 2026-10-06**: a type alias inside an augmentation; a
member typed by a third-party type; an augmentation file importing a package the package does not
declare, and an augmentation naming one through an import type; a relative augmentation target; a row
for a file that carries no augmentation, and a row naming an entry the exports map does not publish; and
an augmentation with no row at all. **Added by the closing round of 2026-10-06**, each red: a member
renamed, made optional, and an interface deleted, each with every golden byte-identical, which the
augmentations file shows; a type argument nothing answers, one written inline and a member typed by a
`@beta` declaration; a new interface shipped into the target; an import type inside a heritage clause, and
a heritage clause of a lib type and of a third-party type; a target that does not resolve, an interface
that merges into nothing, and a file that augments a target it does not import; a target that is a
dependency or an optional peer; a row that leaves out an entry reaching the file; a reach through a `paths`
alias; and a script declaration file. Null mutant: both augmentations moved with `RouteScopeCallback`
into a module `.` owns, spelled against `@adonisjs/core/http` and importing it, with their members typed
by names `.` publishes and the module that declares `TenantRequestMacroSpec` importing it, which hosts
importing only `.` or only `/plugin` typecheck with zero errors; and since the same round, an
augmentation reached only through a types directive naming the package's own entry.
*Guard.* `check-api-report.mjs --self-test`, its ABI-09 cases, under the same register row and floor as
ABI-08.
*Additive or breaking.* Additive rule. It is breaking for the carry only where it forces the Router
move, which `20-execution.md`'s wave 2 item 7 already owed.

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
  reachable". ABI-01 makes the count visible on the first run; it does not fix it. **Measured
  2026-10-01** by `DECISION-2026-10-01-cross-entry-class.md`, by declaration with api-extractor 7.59.1
  over the frozen twenty entries: 47 at the first layer and 52 in the whole closure, beside 91
  diagnostics that were types another entry exports. On sol's committed rows the class is 25
  declarations in `24-layout.md` rule 9's ten modules. Since ABI-08 the gate reports the whole closure
  by declaration on the first run; it does not fix it.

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
  `ae-forgotten-export` never reaches a golden the gate writes, because ABI-08 takes that one id out of
  the report in memory and judges in its place whether every reachable declaration is exported by an
  entry that owns it; a golden written without the gate still carries the id and still fails here.
- The first golden run writes `etc/sol.cross-entry.md` with one row per cross-entry reference, 46 on the
  frozen declarations under the committed rows, and refuses by declaration every type no entry exports,
  which `24-layout.md` rule 9's remedy takes to zero before the goldens are committed.
- A host importing only `.`, and a second importing only `/plugin`, typecheck `router.tenant(...)` and
  `request.tenant()` against the built package with zero errors, which is ABI-09's null mutant run as
  acceptance.
- A satellite whose provider imports only `/plugin` and is written `export default definePlugin({...})`
  emits its declarations with zero errors.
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
  here. **Corrected 2026-10-01**: re-derived by declaration in the rounds
  `DECISION-2026-10-01-cross-entry-class.md` records, and section 5 carries the figures. The scripts
  that measured them are scratch outputs that record names, and no census was committed.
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
4. **Release tags.** **Decided 2026-10-01 by the user**, in `DECISION-2026-10-01-cross-entry-class.md`: sol
   publishes `@public` only, and every config sets `ae-missing-release-tag` to `logLevel: none` with
   `addToApiReportFile` untouched, which ABI-02 admits. On the committed rows api-extractor's verify mode
   failed on all nineteen entries, under 405 `ae-missing-release-tag`, 26 `ae-unresolved-link` and 113 to
   129 `tsdoc-*` warnings. Tagging every published declaration `@public` was declined: it is 403 sites in
   112 rows, turns 93 carried rows into rewritten ones, and changes nothing a golden says, since every
   untagged item already prints as `// @public`. A narrower tag that appears later is refused by ABI-08's
   cross-entry comparison and by api-extractor's own `ae-incompatible-release-tags`.
5. **The broken links and doc comments.** **Decided 2026-10-01 by the user**, in the same record: repaired,
   and their detectors stay on. With only decision 4's id at `none`, fifteen of the nineteen entries still
   fail verify. A broken `{@link}` is a defect a host reads in its editor, and switching off its detector is
   the R4 shape. **Narrowed the same day by the record's closing round**: ten of the seventeen link sites
   name a type another entry publishes, and those are not broken. The shipped declaration imports the
   name, so a host's editor resolves and follows each one; api-extractor reports them only because it
   analyses one entry at a time, which is the approximation ABI-08 replaces. So a link the checker resolves
   to a declaration another entry exports stays a link and ABI-08 admits its message, and every other
   broken link and doc comment is repaired. The carried rows the repair touches gain a reason word for a
   doc-comment repair in the wave 2 commit that repairs them, rather than a widened `carried` legend, and
   wave 2 re-derives which rows those are from the gate's own message list.
