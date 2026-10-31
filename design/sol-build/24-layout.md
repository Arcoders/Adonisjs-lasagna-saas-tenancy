# 24 Layout: where a file lives in sol, and how a frozen path becomes a sol path

No committed document has ever said where a file in sol lives. `03-abi.md` section 3 decides what is
published, `CROSSWALK.md` decides which entry a symbol lands in, and `anchor-debt.json` names 28 paths
under `packages/sol/src/`, but that ledger's rows are anchors for mechanisms later waves build and not
places carried files land. Four independent derivations of the carry verdict procedure read a layout
off it anyway, and one of them built roughly three hundred destinations on an illustrative path inside
a closing-round finding whose own fields read `"refuted": true`. That is what this document exists to
stop.

**It is numbered 24 for the reason 22 is numbered 22**, which that document's section 0 argues at
length: arrival order rather than reading order, because inserting a document renumbers its successors
and about ninety cross-references, and `build-demand-coverage.mjs` resolves `<doc>#<ID>` references
that the renumber would break. It carries no invariant family. Its subject is a decision, and the
invariants that constrain it live in `03-abi.md`, `22-manifest.md` and `02-boundary.md`.

**Read it before taking a row of `CARRY-MANIFEST.md`.** It is the authority those 368 rows cite, it is
written before the first one, and a rule here that cannot be applied mechanically to a file nobody has
looked at is a rule that gets bent 368 times.

## 1. What forces the shape, and the reading it settles

One invariant decides most of it. `22-manifest.md`'s MFT-07, extended on 2026-09-24 from `/sdk` to every
published entry, says a barrel re-exports whole modules and that a scan fails when a `.ts` module under
a published entry's directory appears in no `export *` line of that entry's barrel, and when a barrel
carries a named export. Its Statement draws the consequence itself: "the directory a file lands in then
decides which barrel must carry it". Publication is therefore a property of where a file sits and not
one the file carries, so a layout is a claim about sol's published surface, and the manifest's `entry`
column becomes a lookup on its `destination` column rather than a second judgement that can disagree
with the first.

MFT-07 says "under", and nothing in it settles whether that means the direct children or the whole
subtree. **This section reads it as the direct children, and the reading is forced rather than
chosen.** The root entry `.` maps to `./build/src/index.js`, so its directory is `src/`. On the
recursive reading `.` publishes every module in the package, `03-abi.md` section 3's nineteen entries
collapse into one, and the six symbols its `.` row names become several hundred. That is not a
preference between two readings; it is one reading and one absurdity. Wave 2 writes
`check-barrel-covers-modules.mjs` to this subject, and it landed on 2026-10-31: the direct reading is
its rule 1, this section's two rules below are its rules 3 and 5, and section 5's `unpublished/` is
what its rule 3 keeps meaning something.

Two rules follow and both are load-bearing. **A subdirectory is a directory**, with its own owner and
its own publication class. And **an entry's barrel names only modules in the directories that entry
owns**, which MFT-07 does not say and which this section adds, because without it the entry column is
not derivable and a barrel reaching a directory the scan does not read reopens demand 32's exact shape,
the symbol exported from its file and reachable from nowhere. An entry may own more than one directory
and a directory is owned by at most one entry; the map is committed, and
`check-barrel-covers-modules.mjs` reads it rather than assuming a directory is named after its entry.
Exactly one entry uses that freedom: `/observability` owns `src/observability/` and `src/contracts/`,
because `12-contracts.md`'s CTR-02 Statement names `contracts/<x>.ts` as the file that declares the
interface and imports nothing, while `03-abi.md` publishes those interfaces from `/observability`.

## 2. The two kinds of entry, which the frozen package already distinguishes

Seventeen entries are **barrel entries**: the key maps to a directory's `index.ts`, that barrel is
`export *` lines and nothing else, and MFT-07's scan is exactly the statement that the lines and the
directory agree.

Two are **module entries**: the key maps to a module. This is not an exception invented here. The
frozen `packages/core/package.json` at `e861abd` maps `./commands` to `./build/src/commands/main.js`,
`./providers/multitenancy_provider` to a module, `./plugin` to `./build/src/sdk/plugin.js`, and
`./config`, `./safe-fetch` and `./signals` each to a module, and the committed
`packages/sol/package.json` already does the same for its one key, `./providers/sol_provider`. A module
entry has no barrel, so MFT-07's scan has no subject in its directory and the modules beside it publish
nothing. That is what lets 30 files sit flat in `src/commands/` and one file sit alone in
`src/providers/` with no `unpublished/` between them, and it is safe for these two and for no others:
both are reached by string, neither has a measured import site, and a module that no barrel re-exports
cannot be forgotten by a barrel.

## 3. The directories

Twenty are owned by an entry, seven are owned by nobody, and twelve are the `unpublished/` half of a
directory an entry owns. Two of the twenty-seven top-level directories receive no row and exist because
a committed anchor puts them there.

**The last column counts the rows of `CARRY-MANIFEST.md` that land in the directory, and not the files
the directory holds after wave 2.** It was headed "Files after wave 2" until 2026-09-29, and that is a
different number: wave 2 also writes seventeen barrels, the metering contract MTR-01 and MTR-02 name,
and `src/types/hooks.ts`, and wave 1 already committed `src/boot/single_kernel.ts`, none of which has a
row. The column is what `build-carry-manifest.mjs` holds against the rows, cell by cell, which is how
two of its cells were found still counting the state before the user's decision of 2026-09-24.

| Directory | Entry | What belongs in it | Rows landing |
|---|---|---|---|
| `src/` | `.` | Activation and configuration, and nothing else | 4 |
| `src/types/` | `/types` | Modules whose emitted JavaScript is empty or a frozen literal | 5 |
| `src/models/` | `/models` | What a host model declaration imports | 4 |
| `src/sdk/` | `/sdk` | Modules a satellite package imports | 21 |
| `src/plugin/` | `/plugin` | What a plugin author imports, and what the plugin platform throws at one | 15 |
| `src/events/` | `/events` | One lifecycle event class per module | 14 |
| `src/egress/` | `/egress` | Everything about leaving the process | 3 |
| `src/health/` | `/health` | The readiness surface a host wires | 7 |
| `src/observability/` | `/observability` | The accessors, the log context, resilience | 6 |
| `src/contracts/` | `/observability` | Sol's interfaces over the libraries; imports nothing | 0 |
| `src/exceptions/` | `/exceptions` | Typed failures a consumer catches by name | 5 |
| `src/isolation/` | `/isolation` | The driver seam and the shared-plane spellings | 10 |
| `src/secrets/` | `/secrets` | Secret reads, writes and the envelope | 2 |
| `src/audit/` | `/audit` | Records that must survive their writer | 4 |
| `src/metering/` | `/metering` | The quota contract, and nothing that implements it | 1 |
| `src/jobs/` | `/jobs` | The two tenant jobs a host queues | 2 |
| `src/middleware/` | `/middleware` | The kernel middlewares a host registers by name | 3 |
| `src/testing/` | `/testing` | The test surface sol publishes | 7 |
| `src/commands/` | `/commands`, through `main.ts` | The ace loader, its manifest, the commands | 30 |
| `src/providers/` | `/providers/sol_provider`, through that module | The provider a host registers | 1 |
| `src/boot/` | none | What `11-config-boot.md` governs | 23 |
| `src/identity/` | none | Which tenant this request belongs to | 9 |
| `src/scope/` | none | What is in force for the duration of a call | 6 |
| `src/http/` | none | What exists only on the HTTP path | 2 |
| `src/isthmus/` | none | The guard registry and its taxonomy | 3 |
| `src/lifecycle/` | none | A tenant's disposition and what changes it | 2 |
| `src/adapters/` | none | The only modules naming a third-party package | 0 |
| `src/<entry>/unpublished/` | none | A published subsystem's unpublished half | 81 in 12 |

**`src/`'s row is read against `03-abi.md`, not against the English.** Four rows land there, and one of
them, `src/scoping.ts`, is 252 lines of model scoping, which reads as more than activation. It lands by
rule 4, which precedes the directory's subject: `CROSSWALK.md` places `withTenantScope` at `.`, and
`03-abi.md`'s `.` row names `withTenantScope` among the activation surface by name. The directory's
subject is that row's subject, so the sentence stands, and a reviewer who wants the module elsewhere is
asking for a crosswalk change, which is a decision and not a layout edit.

Thirteen of the top-level directories are named by a committed invariant anchor, `src/boot/` and
`src/providers/` also exist already in the tree wave 1 landed, and the rest are entry points of
`03-abi.md` section 3. Two are judgement and say so. `src/lifecycle/` rests on `07-lifecycle.md` being a
subsystem with eight invariants and on `02-boundary.md` section 5's row, and no anchor names it.
`src/isthmus/` rests on `09-isthmus.md` being a subsystem and on
`_evidence/greenfield-2026-09-19/inventory.json` saying `check-isthmus.mjs` is re-pointed there in the
carrying wave; no committed invariant block anywhere names a sol path for that subsystem, and
`09-isthmus.md` section 1a cites the frozen tree.

The layout is by subsystem in the half where subsystems are free to choose. In the other half the entry
set is given and eight of the nineteen entries are named for a kind rather than for a subject: `types`,
`events`, `exceptions`, `middleware`, `jobs`, `testing`, `sdk` and `commands`. Saying so is better than
pretending otherwise. What is refused is a directory named for a layer, and the closed list is
`services`, `utils`, `helpers`, `lib`, `common`, `shared`, `misc`, `core`, `extensions`, `internal` and
`impl`.

## 4. The placement rules, in order

Applied top to bottom, the first that matches decides, and they are total over the 368. **They were
rewritten on 2026-09-29, when the 368 rows were taken against them** (`DECISION-2026-09-29-carry-rows.md`),
because taking the rows is what tested them: the demand census had been re-derived the day before and
moved rule 5, a panel of thirteen lenses over the first draft of the rows had found sentences here that
the rows contradicted, and four decisions the user took that day each moved a rule.

1. **Template.** A file under `stubs/` that does not depart lands at `packages/sol/` plus its frozen
   path. Ten files. The path is kept because `configure.ts` addresses nine of them by name and
   `behavior_configure_publish.spec.ts` pins the agreement; the tenth, `create_worm_ledger_table.stub`, is
   addressed by nothing in `configure.ts`, and `13-audit-worm.md` keeps it in sol for its two consumers.
   **The path is kept and the content is not always.** This rule said "unchanged" until 2026-09-29, and
   four of the ten carry seven import specifiers naming `@adonisjs-lasagna/saas-tenancy`, the package
   `20-execution.md` section 2 says sol's provider refuses to boot beside, one of them naming
   `/base-models`, an entry `03-abi.md` deletes: `stubs/config/multitenancy.stub`, `stubs/models/tenant.stub`,
   `stubs/providers/tenancy_provider.stub` and `stubs/repositories/tenant_repository.stub`. `configure.ts`
   writes them into the host's own tree, so carried byte for byte they would make a host's first
   `node ace configure` write files that import a package which must not be installed. They are
   `rewritten`, and wave 2's specifier step does not reach them, because it rewrites relative specifiers
   between landing files and these are bare package names. The eleventh template the frozen package
   ships, `widen_tenant_audit_logs_actor_id_to_text.stub`, is dropped: nothing in `configure.ts` names it,
   and `create_tenant_audit_logs_table.stub:20` already ships the column as a string, so no host sol
   installs can hold the `uuid` column it repairs.
2. **Departure, before everything else.** A file departs when `CROSSWALK.md` sends every symbol it
   declares out of the package, or, where that table is silent, when `02-boundary.md` section 5 gives
   its whole subject to one of the seven packages wave 10 builds. The destination is a package name and
   never a path. A file whose crosswalk row names both a sol entry and a satellite does not depart,
   because `departs` forces the entry to `unpublished` and the generator refuses a row whose entry the
   crosswalk contradicts, **with one exception, which the generator names**: a symbol an invariant
   re-declares is not published by its frozen declaration, so it does not hold the file in sol. It is one
   file. `src/services/quota_service.ts` declares `QuotaService`, which leaves, and `QuotaReservation`,
   which `CROSSWALK.md` places at `/metering`; `14-metering.md`'s MTR-01 turns that type into a
   discriminated union, and the user decided on 2026-09-25 that the engine departs and the contract half
   is a wave-2 module in `src/metering/` with no row, because the manifest is one row per frozen file.
   Sixty-two files depart: twenty-three by the table, thirty-one by subject, and eight templates that
   create a departing satellite's table.
   **The subject is the file's own and never its imports**, and the user settled that on 2026-09-24
   over the ten landing files that imported a departing one. Two departed then, because their subject
   is the departing service and not sol's: `src/commands/tenant_gdpr_anonymize.ts`, whose docblock says
   the erasure logic lives in `config.compliance.anonymize`, goes with compliance, and
   `src/services/evaluation_strategy_registry.ts`, which is the feature-flag evaluation contract, goes
   with feature flags. `src/exceptions/impersonation_invalid_exception.ts` departs by the same test:
   its whole subject is impersonation, its only importer is the impersonation middleware, which departs,
   and after the carry no file in sol would import it. **Nine landing files import a departing one**, and
   each keeps its subject and loses an import: a REPL that preloaded four satellite services, a health
   snapshot that read a quota key, five provider installers that wired a departing service, the
   built-in check list, and `src/services/plugin_data_change.ts`, whose `await import('./metrics_service.js')`
   at line 126 the reader of 2026-09-24 could not see. They are `rewritten` rather than `carried` for that
   reason, and the authority a wave-2 record names for each is BND-01, because what removed the import
   is the membership test and nothing else.
3. **Declares nothing.** A frozen `.ts` module that declares nothing is dropped. It only re-exports, and
   not one frozen barrel can be carried and satisfy MFT-07 at the same time. Twenty-three files. The test
   is declaration and not filename, and it is applied as written since 2026-09-29: three frozen `index.ts`
   files declare a symbol and are modules, and `src/sdk/plugin.ts` declares nothing, being the frozen
   `/plugin` module entry, twenty-two export statements over sixteen modules that land in nine
   destination directories, so it is
   a barrel under another name and carrying it would be false line by line. `src/internal.ts` is dropped by
   the same test. **Two more modules are dropped by the user's decision of 2026-09-29**:
   `src/services/resolve_database.ts` and `src/helpers/tenant_worker_options.ts`. Decision 3 withdraws
   their publication, since no consumer imports either, and their only importer was a barrel this rule
   drops, so rule 7 would have landed two modules nothing reads and nothing publishes. Their specs go with
   them, and `20-execution.md`'s wave 2 names them so the carried suite does not arrive holding tests of
   code that did not. The same decision dropped `src/jobs/tenant_job.ts` as well, and the user carried it
   back the same day, unpublished, when the closing round found that `17-background.md`, which wave 9
   executes, builds its open decision 3 on `TenantJob`: a dropped row says no later wave is waiting for
   it, and one was.
4. **The crosswalk.** A file declaring a symbol that table places at entry E lands in E's directory. A row
   keyed `default:X` is demand for a default binding, which MFT-07 names `X` in the barrel, so it places the
   file that declares `X`. Where one file's symbols are placed at two entries the file splits and the
   verdict is `rewritten`: the module keeps the entry holding the most placed symbols, and on a tie it
   keeps the entry that is not `/types`, because a module in `src/types/` emits no JavaScript and cannot
   hold a runtime class. Eighty-eight files, of which exactly two split.
   **A symbol the crosswalk renames is not published by its frozen declaration**, and the user decided on
   2026-09-29 what that means for its file: `CircuitBreakerService`, `TenantQueueService` and
   `TelemetryService` publish from `/observability` as `breaker`, `queue` and `tracer` when wave 6 writes
   those accessors, so the three frozen modules land in `src/observability/unpublished/` as the
   implementation behind them. Publishing the frozen names in wave 2 would have put into the golden three
   names the crosswalk had already decided against.
5. **The entry row, for what the census cannot see by name, each named with the site that proves it.**
   Decision 3 withdraws published surface with no measured demand, and where the instrument cannot see a
   consumer an absence is not a measurement. **This class is smaller than it was, because the census was
   repaired on 2026-09-28** (`HARDENING-2026-09-28-demand-census.md`). It read one import shape before
   that, and `/middleware` was in this class because a host registers sol's middlewares with
   `import('...').then((m) => ({ default: m.X }))` inside `router.named({...})`, at
   `apps/rental/start/kernel.ts:31-50` and in two more applications, which it did not read. It reads that
   shape now, so `/middleware` has measured demand and rule 4 decides it: three classes publish,
   `TenantGuardMiddleware`, `RateLimitMiddleware` and `CustomDomainMiddleware`, and `central_only_middleware.ts`
   and `universal_middleware.ts`, which no host registers by name, land unpublished beside the router
   macros that import them. What is left is four shapes:
   - `/commands` and `/providers/sol_provider` are demanded as modules. Three hosts' `adonisrc.ts` carry
     `() => import('@adonisjs-lasagna/saas-tenancy/commands')` and the provider string, which the census
     records since 2026-09-28 as rows with no name to place, and `main.ts:23-25` then loads each command
     with `new URL(command.filePath, import.meta.url)`, a file URL that consults no exports map. A module
     entry publishes its module by construction: `main.ts`, and the frozen provider under its new name.
   - The six modules of the frozen `/testing` barrel have one consumer,
     `examples/api/tests/@integration/e2e/smoke.spec.ts:2`, a spec, and the census reads production
     sources, so for them the list is the frozen barrel's publication. The entry as a whole is no longer
     blind: `src/testing/resolver_baseline.ts` has production demand the census records since
     2026-09-28, a dynamic import by `satellite-test-kit`, and rule 4 publishes it beside the six.
   - `configure` is read by `@adonisjs/core` as a property of the imported module rather than imported by
     anybody, which `03-abi.md` section 3's `.` row measures at `configure.js:55` and `:119-120`.
   - **A typed failure thrown at a consumer through a published entry and exported from none.** This is
     F42 of `design/core-readiness/FINDINGS.md`. The `PluginException` family is thrown from
     `sdk/define_plugin.ts:266` and from the plugin platform's registries and scheduler, a plugin author
     receives it, and no frozen entry exports it, so no consumer can import it and the census can record
     no demand for it however it reads. The user took F42's remedy on 2026-09-29: the family publishes
     from `/plugin`, the surface that throws it. Ten files, the base class and nine subclasses.
   - **A file a committed invariant says sol publishes.** The census reads production imports, so a
     symbol an invariant publishes for a consumer that is not built yet has no measured demand, and the
     first draft of the rows withdrew three of them, which the closing round of 2026-09-29 found against
     the invariants themselves: `06-isolation.md`'s ISO-06 states that `probeRlsCatalog`,
     `assertRowScopeRlsPresent`, `assertRowScopeTablesDeclared` and `RlsCatalogRow` are published from
     `/isolation`, its ISO-09 and ISO-11 publish `withTenantRls` and `DEFAULT_RLS_GUC`, which sol's own
     configure output and RLS template tell a host to call, and `10-platform.md`'s PLT-04 publishes
     `LasagnaCapabilities`, which a satellite extends with `declare module` on `/plugin` and which only
     merges if `/plugin` exports it. So `rls_boot_probe.ts` and `rls.ts` publish from `/isolation` and
     `capabilities.ts` from `/plugin`, and `build-carry-manifest.mjs` holds each against the invariant it
     cites. Three files.
   Twenty-two files in all.
   **An augmentation is not a symbol, and this rule has one more thing to say about it.** The router's
   `tenant`, `central` and `universal` macros and the request's `tenant()` are `declare module` blocks in
   `src/extensions/router.ts` and `src/extensions/request.ts`, and they reached a host through `.`, which
   re-exported `installRouterMacros`, `autoLoadScopedRouteFiles` and `resolveTenantId` from those files.
   No census can see an augmentation, decision 3 withdraws the three names, and the closing round compiled
   a host against the carried tree and watched `router.tenant()` and `request.tenant()` stop typechecking.
   The two blocks move to a module of `src/`, which `.` publishes; the two files are `rewritten` for it, a
   split `build-carry-manifest.mjs` names in `DECLARED_SPLITS`, and the new module has no row.
   **Two entries that look like this class are not in it, and the distinction is the whole reason the
   class is short.** A host subscribes to an event by naming its class and catches a failure by naming
   its class, and both are imports the census reads, a subscription through `await import()` included
   since 2026-09-28: `packages/reporting/providers/reporting_provider.ts:59` subscribes to
   `MetricsFlushed` that way, and the census now records it. So `/events` and `/exceptions` have measured
   demand, decision 3 applies to them in full, and fourteen of twenty events and five failures publish
   from those entries. This paragraph said the same before the census could read that subscription, and
   it was then true of the rows and false of the reason.
6. **The subsystem.** Everything else lands in the directory of the subsystem that owns it, given by the
   directory map in section 6 and, where the frozen directory is a layer name that decides nothing or
   decides against the file's subject, by the per-file table in section 7. Both tables are printed here.
   A per-file row is decided by the file's subject where a numbered document owns it and by its importers
   in the frozen graph where none does, and section 10 names which rows are of the second kind.
7. **Publication.** A file in a directory an entry owns that neither rule 4, rule 5 nor rule 9 published
   lands in that directory's `unpublished/`. A directory no entry owns is already unreachable and stays
   flat. A module entry's directory has no barrel and needs no `unpublished/` either.
8. **Name.** A carried file keeps its basename, and it is renamed only where the frozen name says nothing
   about the file or names two different things. Ten renames over the whole subject and zero path
   collisions. **A rename replaces no content, so a file renamed and otherwise untouched is `carried`**:
   `20-execution.md`'s wave 2 already keeps the renames a step apart from the byte-identical carry, and
   treating a rename as a rewrite, which the first draft of the rows did, would have exempted
   byte-identical files from the only byte check wave 2 has. The tenth is
   `src/services/resilience_service.ts`, renamed `resilience.ts` because `12-contracts.md`'s CTR-08
   anchor names that path; until 2026-09-29 no row wrote the file that anchor names. **A carried file may
   land on a path a later wave's anchor holds**, which is the ordinary shape of a carry and not a
   collision: wave 2 writes the file and wave 4 writes the mechanism into it. Section 8 carries the
   measurement and the two gates that were repaired to say so.
9. **The floor is not the total.** A module in `unpublished/` whose type appears in a published
   signature makes api-extractor emit `ae-forgotten-export`, which ABI-02 turns into a hard failure, so
   wave 2's first golden run names every module the type closure forces up, each recorded with the
   signature that forced it. The floor was 113 published rows and the run made it 115, because two of the
   ten modules moved up: `src/sdk/brands.ts` and `src/sdk/contract.ts` now publish from `/sdk`, which is
   also what item 11 of `20-execution.md`'s wave 2 requires of the second. **The closure is measured over type edges
   since 2026-09-29**, read from the declarations tsc emits for the frozen package: 17 edges from a
   published module into 10 unpublished ones. The figure this rule carried before, 52 modules over 81
   edges, counted every import, and an import no published signature carries forces nothing. Three of
   the ten land flat in directories no entry owns, `src/http/request_macros.ts`,
   `src/scope/bootstrapper_registry.ts` and `src/identity/resolver_contract.ts`, and there "moves up" has
   no referent until one is written: such a module moves into the directory of the entry whose signature
   needs it.
   **Three promotions are taken in the rows already**, because the frozen tree measured them.
   `src/services/extension_registry.ts` publishes from `/sdk`: `AuditLogDestinationRegistry` extends it and
   publishes from `/audit`, the wave-0 golden already carries its `ae-forgotten-export`, and CTR-06 names
   `/sdk`. `src/types/config/isolation.ts` publishes from `/types` as `isolation_config.ts`, because
   `src/types/config.ts` re-exports four of its types and `MultitenancyConfig` names `IsolationConfig`. And
   `src/sdk/api_version.ts` publishes from `/sdk`, because `checkContractCompat` returns
   `SatelliteApiCompat`, which it declares.
   **The forced export is a second remedy this rule did not name.** Where the type a published signature
   needs is declared in the published module itself and not exported, no module moves: the declaration
   gains an export, and the row is `rewritten`. The emitted declarations name nine such modules, because
   tsc keeps a module's unexported declaration in its `.d.ts` only when an exported one references it:
   `src/tenancy.ts`, `src/models/scoping.ts`, `src/models/mixins/tracks_data_changes.ts`,
   `src/utils/cache.ts`, `src/models/base/central_base_model.ts`, `src/jobs/install_tenant.ts`,
   `src/jobs/uninstall_tenant.ts`, `src/services/tenant_log_context.ts`, and
   `src/testing/resolver_baseline.ts`, the last because rule 4 now publishes it.
   **The cross-entry class is admitted by `03-abi.md`'s ABI-08**, decided 2026-10-01 by
   `DECISION-2026-10-01-cross-entry-class.md`. A published module of one entry that names a type another
   entry publishes is 46 (entry, name) pairs over 30 names from 10 of the 19 entries, `TenantModelContract`
   from six of them besides its home, a count that takes the rows' seams, `configure.ts`'s split and the
   two crosswalk splits into account. It read 42 over 26 from 12 until that date, a count taken file by
   file that ignored all three. api-extractor analyses one entry at a time and reports such a type as
   forgotten from every entry but its own, and MFT-07 forbids re-exporting it; ABI-08 replaces that one id
   with a package-wide judgement, so each pair is a row of `etc/sol.cross-entry.md` and no barrel, row or
   source byte changes. ABI-08 also refuses what MFT-07's barrel scan cannot see, a module inside an
   entry's directory that re-exports a declaration from a directory the entry does not own, which on the
   committed rows is `src/health/built_in_checks.ts` until its `re-exports` reason is carried out. And
   the remedy this rule names grows the class, because a closure module that moves up turns its closure
   pairs into cross-entry ones: 55 to 57 pairs under this rule as written, so the ledger's first
   committed form is the one after the remedy. **Measured on 2026-10-31**, when the carry ran the remedy:
   56, which is inside that range, and the first committed `etc/sol.cross-entry.md` carries exactly those
   rows. The remedy itself took two shapes rather than one. Two modules moved up whole, and for the other
   eight only the declarations a published signature names left, because each of those modules also holds
   something no entry may publish: a test seam in `request_macros.ts`, a registry class decision 3
   withdraws in the four plugin-platform registries and the scheduler, the reader beside `IsolationKind`,
   and the resolver base class. That is the `seam-types` reason five rows already carried, applied to
   three more.

Run over the 368 files these rules leave nothing unplaced and nothing colliding: **280 land, 62 depart,
26 are dropped, and of the 280, 115 publish from a sol entry and 165 do not; 190 are `carried` and 90
`rewritten`.** **The verdicts moved on 2026-10-31**, when the carry ran: it read 113, 167, 231 and 49
until then, and 41 rows left `carried` for a reason the carry measured rather than predicted. Thirty-one
are a doc comment api-extractor refuses, five the `seam-types` of rule 9's remedy, three a line the
formatter reflows once the move shortens its specifier, one item 11's facade type, and one the export
`Branded` gains on the way up. **Every one of the 190 that stayed is held rather than asserted**: wave 2's
`carry-ledger.json` pins each row's frozen blob with the specifier edits and the named export applied to
it, and the file on disk is rebuilt from them, which is the half of item 1's carried-diff check the tree
makes possible. Those rows are `CARRY-MANIFEST.md`'s, and `build-carry-manifest.mjs`
holds them against this document's section 3 and section 7 tables, against the crosswalk, the entry set
and the anchor ledger, and against the import edges the carry census records, which is the most a gate
here can say: it proves the rows agree with every committed artefact that decides them and says nothing
about whether any one of those artefacts is right.

## 5. `unpublished/`, and why the word is safe here

A published entry's directory publishes everything in it, so the discipline MFT-07 names, that a helper
which must not be published moves to a module the entry does not own, needs somewhere to move to. That
is `src/<entry>/unpublished/`: one reserved name, no judgement per case, and the same word the
manifest's `entry` column already uses. So a row's entry is a function of its destination, and
`build-carry-manifest.mjs` holds it to that since 2026-09-29, reading the entry column of section 3's
table: a destination under an `unpublished/` segment has entry `unpublished`, and any other destination
has the entry of its directory, with three exemptions the rule states rather than discovers. The flat
rows of a module entry's directory are `unpublished` except the module the entry names; the seven
directories no entry owns are `unpublished` and flat; and the templates are `unpublished` at their frozen
path. **This paragraph said "a gate can check in one line" until 2026-09-29**, and it was false twice:
the one line needed those exemptions, 86 correct rows in all, and no gate checked it at all, because the
generator compared a row's entry with the crosswalk only for a file declaring a placed symbol. A lens of
the panel of 2026-09-25 moved an entry to `/audit` on a destination inside `health/unpublished/` and
watched the run stay green.

The word failed as an entry point and cannot fail as a directory. `/internal` failed because it promised
instability to importers who could reach it and had nowhere else to go, six packages depended on it,
and `packages/crypto/src/models/with_encrypted_fields.ts:19` hand-copied a type rather than import
through it. A directory promises nobody anything, because Node enforces the boundary instead: the
exports map carries no key for it and no wildcard, so a deep import answers
`ERR_PACKAGE_PATH_NOT_EXPORTED`. The name was chosen over `internal` because `03-abi.md` deletes an entry
over that word, and over `mechanism` because every invariant here carries a `*Mechanism.*` field and
most of these modules force no invariant, so the word would be a lie for the majority.

The class is real and it is 126 files, not quite half of what lands: 81 in twelve nested directories
and 45 flat in the seven directories no entry owns. It read 128 and 83 until 2026-10-31, when rule 9's
remedy moved two modules out of `src/sdk/unpublished/` and into the entry's own directory. The largest is `src/health/unpublished/` at 24 and
the next `src/isolation/unpublished/` at 18, and those are the ones to watch, because 24 files in one
directory is how `src/services/` started. What stops them is that the name answers the question in two
parts, the subsystem saying which and the segment saying not published, where `/services` answered
neither, and that `02-boundary.md`'s BND-01 gives each top-level module a row in `sol.membership.json`
naming the test it passes.
## 6. What happens to the layer directories

**`src/services/`, all 117 files of it, does not survive**, and the scatter is the measurement the
deletion rests on: its 43 flat modules land in thirteen destinations and the 74 in its nine
subdirectories in eight more. `isolation/` splits into `src/isolation/` and its `unpublished/`, `doctor/`
and `doctor/checks/` into `src/health/` and its `unpublished/`, `resolvers/` into `src/identity/`,
`bootstrappers/` into `src/scope/`, `observability/` into `src/observability/unpublished/`, `quota/` and
`metrics/` depart, `extensions/` into `src/sdk/`, and the whole of `compliance/` departs.

**`src/utils/` does not survive.** Twelve of its sixteen modules carry a placed symbol and go to the
entry that placed it, across `/egress`, `/secrets`, `/isolation`, `/observability` and `/sdk`; the other
four go to the subsystem their content names. Three of the sixteen are already named by invariant
anchors, which is the strongest evidence that the directory never had a subject.

**`src/helpers/` does not survive either.** Its barrel is dropped by rule 3 and `tenant_worker_options.ts`
by the user's decision of 2026-09-29, so its row in the map below decides no file today; it stays as the
answer to where one would go. **`src/extensions/` becomes `src/http/`**, two AdonisJS macro modules renamed
for what they do, because the word names two different things in the frozen tree and the plugin
extension seam is the other one. **`src/providers/installers/` dissolves into `src/boot/`**, thirteen
modules whose only caller is the provider's phases, and `src/providers/` is left holding exactly the
module the exports map names.

**`src/models/` splits.** The base classes and the mixin land flat in `src/models/`, the adapters go to
`src/isolation/unpublished/` because an adapter decides which connection a query reaches, eight of the
nine satellite models depart, and `tenant_audit_log.ts` lands in `src/audit/`, because `02-boundary.md`
section 6 spends a section arguing that audit is the one that cannot leave. `scope_bypass_audit.ts` goes
to `src/audit/unpublished/` by a row of section 7, the one row there that overrides a directory the map
does decide: it declares no model, extends nothing and imports no base model, and its subject is the
audit record, while `src/models/` is what a host model declaration imports.

The frozen-directory map rule 6 reads, printed once so the destination column is re-derivable:

| Frozen directory | Subsystem |
|---|---|
| `src/commands` | `commands` |
| `src/events` | `events` |
| `src/exceptions` | `exceptions` |
| `src/extensions` | `http` |
| `src/health` | `health` |
| `src/helpers` | `jobs` |
| `src/isthmus` | `isthmus` |
| `src/jobs` | `jobs` |
| `src/middleware` | `middleware` |
| `src/models`, `src/models/base`, `src/models/mixins` | `models` |
| `src/models/adapters` | `isolation` |
| `src/models/satellites` | `audit` |
| `src/providers`, `src/providers/installers` | `boot` |
| `src/sdk` | `sdk` |
| `src/services/bootstrappers` | `scope` |
| `src/services/doctor`, `src/services/doctor/checks` | `health` |
| `src/services/isolation` | `isolation` |
| `src/services/observability` | `observability` |
| `src/services/resolvers` | `identity` |
| `src/testing` | `testing` |
| `src/types`, `src/types/config` | `types` |
| `src/`, `src/services`, `src/utils` | no default; every file has a row in section 7 |
## 7. The thirty-one files the directory map cannot decide, or decides against their subject

| File | Subsystem |
|---|---|
| `src/concurrency.ts` | `sdk` |
| `src/config_defaults.ts` | `boot` |
| `src/config_store.ts` | `boot` |
| `src/models/scope_bypass_audit.ts` | `audit` |
| `src/providers/resolution_cache_invalidation.ts` | `identity` |
| `src/providers/resolution_safety.ts` | `identity` |
| `src/providers/resolver_chain.ts` | `identity` |
| `src/sdk/capabilities.ts` | `plugin` |
| `src/sdk/plugin_env.ts` | `plugin` |
| `src/sdk/plugin_keys.ts` | `jobs` |
| `src/services/authorizer_registry.ts` | `plugin` |
| `src/services/bootstrapper_registry.ts` | `scope` |
| `src/services/capability_registry.ts` | `plugin` |
| `src/services/extension_registry.ts` | `sdk` |
| `src/services/membership_gate.ts` | `boot` |
| `src/services/plugin_core_access.ts` | `plugin` |
| `src/services/plugin_data_change.ts` | `plugin` |
| `src/services/plugin_doctor_service.ts` | `plugin` |
| `src/services/plugin_execution_scope.ts` | `plugin` |
| `src/services/plugin_read_only_connection.ts` | `isolation` |
| `src/services/supply_chain_audit.ts` | `health` |
| `src/services/tenant_context_resolver.ts` | `identity` |
| `src/services/tenant_healer.ts` | `lifecycle` |
| `src/services/tenant_middleware_registry.ts` | `plugin` |
| `src/services/tenant_resolution_cache.ts` | `identity` |
| `src/services/tenant_scheduler_service.ts` | `jobs` |
| `src/services/worker_sandbox.ts` | `plugin` |
| `src/utils/audit_export.ts` | `audit` |
| `src/utils/lazy_logger.ts` | `observability` |
| `src/utils/secrets_rotation.ts` | `secrets` |
| `src/utils/soft_delete.ts` | `lifecycle` |

The other forty-four files of the three layer directories are decided by rules 2, 3, 4 and 9 and need no
row here. A reviewer who disagrees with one row of this table changes one destination and not the layout,
which is the property it was built for, and it is also thirty-one judgements nobody else has checked.

**It held thirty-three rows until 2026-09-29, and three of them could never be applied.**
`src/services/evaluation_strategy_registry.ts` departs by rule 2 and `src/sdk/plugin.ts` and
`src/services/resolve_database.ts` are dropped by rule 3, both before rule 6 is reached, so their rows read
as live judgements about files that do not land, and `build-carry-manifest.mjs` now refuses a row of this
table whose file departs or is dropped. Three rows changed subsystem on the panel's evidence:
`plugin_keys.ts` declares three scheduler identifiers and both its importers land in
`src/jobs/unpublished/`; `plugin_read_only_connection.ts` builds a Lucid connection config and its only
importer is `pooled_pg_driver.ts`, which `06-isolation.md`'s ISO-04 owns; and `extension_registry.ts` is the
base class `AuditLogDestinationRegistry` and two departing satellites extend, and 12-contracts.md's CTR-06
names `/sdk`. One row is new, `scope_bypass_audit.ts`, for the reason section 6 gives.
## 8. The anchor collisions, and the gate that had no word for a carry

A carried file landing at a path `anchor-debt.json` gives to another wave was refused outright by
`build-carry-manifest.mjs`, and six of the 28 anchored paths are the paths a carried file wants. The
first measurement taken against the frozen tree was that **not one of the six files contains the
pattern its anchor requires**: `tenant_adapter.ts` has no `assertClientBelongsToScope`,
`rls_boot_probe.ts` no `pg_has_role(current_user, c.relowner`, `backoffice_table.ts` no
`export const backoffice`, `resilience_service.ts` no `assertNever(`, `quota_service.ts` no
`UsageOutcome`, and `safe_fetch.ts` neither `maxBytes: number` nor `res.destroy(`. So the repair
earlier passes reached for, moving the debt row to wave 2, does not work either, and the reason decides
the section: **`check-anchors.mjs` read its debt list only inside `if (!files.has(d.path))`**. A debt
row stopped covering its anchor the moment anything created the file, and an anchor into a file that
exists without its marker was two violations however clearly the ledger named its wave.

That is not a corner and it is not six rows. Wave 2 lands 279 files, 234 of them byte for byte, into a
tree waves 3 to 9 then harden in place, so on the day of the carry every anchor into a carried file would have gone red at
once, over work whose own wave is written beside it. **The gate had no word for the state a carry
creates**, which is the file arriving before its mechanism.

A first version of this section took the cheap way out: it renamed two files so that no carried file
ever landed on an anchored path, `safe_fetch.ts` as `egress/fetch.ts` and `backoffice_table.ts` as
`qualify_backoffice_table.ts`, and wave 9 would have renamed the first one back. **The user refused
that on 2026-09-24 and took the root**, and the root is two lines in two gates:

- `check-anchors.mjs` now reads a debt row as "this anchor is not built yet" rather than "this file is
  not here yet". It prints two debt states, no file yet and file carried with marker pending, and the
  mutant is the one that matters: the same carried file with no debt row is still two violations, so
  declaring the wave is what buys the silence and nothing else. A marked anchor whose pattern has left
  still fails whatever the ledger says, because debt covers "not built yet" and never "built and then
  broken".
- `build-carry-manifest.mjs` stops refusing a destination the ledger gives to a LATER wave and refuses
  one it gives to an EARLIER wave, which is the one direction no reading reconciles: nobody fills an
  anchor in a file no wave has written. `20-execution.md:249` already recorded the permitted shape for
  `ConnectionLru`, whose five ledger rows land in wave 3 "since `ConnectionLru` moved in wave 2
  carrying them", and nobody had generalised it.

Under that repair the six resolve with no renames and no ledger edit. `safe_fetch.ts` lands at
`src/egress/safe_fetch.ts` and `backoffice_table.ts` at `src/isolation/backoffice_table.ts`, both on
their anchored paths, each covered by its existing debt row until the wave that writes its mechanism
deletes the row. `tenant_adapter.ts` lands in `src/isolation/unpublished/`, because it carries no placed
symbol and decision 3 withdraws what has no measured demand, so wave 3 edits that anchor down one level in
the commit that fills it. **`rls_boot_probe.ts` lands on its anchored path since 2026-09-29**: this
paragraph put it in `unpublished/` beside `tenant_adapter.ts` on the same argument, and `06-isolation.md`'s
ISO-06 states in its Statement that the probe's four names are published from `/isolation`, which the
closing round of the carry rows found; the anchor needs no edit. **`resilience_service.ts`
lands on CTR-08's anchored path by rule 8 since 2026-09-29**, as `src/observability/resilience.ts`, which
is the ordinary shape of a carry landing where a later wave fills an anchor. This paragraph said until
then that it and `quota_service.ts` "were never collisions: both are renamed or split for reasons of
their own", and no row renamed the first, so wave 6's anchor sat in a file no wave wrote and the sentence
claimed a rename nothing made. `quota_service.ts` departs with the quota engine since the user's decision
of 2026-09-25, so it collides with nothing, and the metering contract is written fresh by wave 2.

Holding all 28 anchored paths against the layout rather than only the six found three more things.
**Two of the 28 belong to wave 2 itself** and no earlier pass opened them:
`boot/assert_membership_gate.ts` and `identity/resolver_contract.ts` are CFG-05's, and
`20-execution.md:224` lands CFG-05's boot refusal in wave 2, so the carry renames two files onto those
paths, lands the markers and deletes four debt rows. **A seventh collision is with code rather than
with a ledger row**: frozen `src/providers/multitenancy_provider.ts` lands on
`packages/sol/src/providers/sol_provider.ts`, which wave 1 committed and which has its own golden, so
the verdict is `rewritten` and wave 2's diff for it is a diff. **And `metering/types.ts` is a ledger
defect rather than a carry problem**: `20-execution.md` says at its lines 405 and 409 that MTR-06 lands
"early, in wave 2, out of order" and that "MTR-07 lands with MTR-06, in that same early wave 2
landing", while the ledger derives the wave from the family's document and says 7. Wave 2 writes the
file with its markers and deletes MTR-07's rows.

**Fifteen more anchor rows move for a reason unrelated to the carry**, and they move in the wave that
writes their file. MFT-07 as widened publishes every `.ts` module directly in a published entry's
directory, so `relation_scope_hooks.ts`, `plane_migration.ts`, `runtime_role_shape.ts`,
`engine_baselines.ts`, `tenant_keys.ts` and ISO-13's choke on `platform_transaction.ts` all move into
`src/isolation/unpublished/`, `across_tenants.ts` into `src/models/unpublished/` and WRM-11's two rows
into `src/audit/unpublished/`, because none of them is a name `03-abi.md` section 3's entry row
carries. In the other direction, `models/plane.ts`, ISO-13's brand on `platform_transaction.ts`,
SCP-04's brand on `scoped_transaction.ts` and SCP-05's brands on `platform_session.ts` and
`operator_request.ts` move into `src/types/`, because `03-abi.md` publishes `Plane`,
`ScopedTransaction`, `PlatformReadTransaction`, `PlatformSession` and `OperatorRequest` from `/types`
by name and an entry's barrel reaches only its own directories. Nine of the 28 paths need no edit.

## 9. What this costs

Measured over the 368 rows rather than asserted, and re-measured on 2026-09-29 when the rows were taken.
Every figure below that differs from what this section said before was wrong in one of two ways the
panel of 2026-09-25 named, a number measuring a different question from the one its sentence asked, or a
count taken before a decision that moved it, and each is said beside its correction.

**Every landing file is a file addition and 190 of the 280 change their relative path.** The tested
reader, `carry-readers.mjs`'s `allSpecifiers`, finds 761 resolvable relative specifiers in the landing
files, 742 of them naming another landing file. **491 of those change their text and 169 files need at
least one specifier rewritten**, which is the mechanical bulk of wave 2. This read 674 and 201 until
2026-09-29, and the 674 was not wrong so much as a different question: it counted the specifiers where
either end had moved, which is 649 today, and a specifier between two files that moved together keeps its
text. It is not a rewrite that can be trusted blind, because **nine landing files import a file that
departs**, fourteen specifiers in all, and five more specifiers name a file rule 3 drops. Rule 2 carries
the answer for the nine: each keeps its subject, loses an import and is `rewritten`.

**Twenty-three frozen modules that declare nothing are dropped and seventeen barrels are written**, and no
barrel survives review as a carry. This said twenty-two and nineteen until 2026-09-29: `src/sdk/plugin.ts`
is a barrel by rule 3's own test and its subject had missed it, and nineteen is the number of entries and
of goldens, of which two are module entries that section 2 says have no barrel. **Fifty modules whose default binding is not also exported by name gain a named export**, which is the
user's decision of 2026-09-22 and the measured price of one barrel form. **Corrected 2026-10-01** by
`DECISION-2026-10-01-cross-entry-class.md`: this said thirty-seven, which is the placed symbols alone,
while MFT-07's mechanism governs every module in an entry's directory. Thirty-seven are the placed
symbols, and it was thirty-six before 2026-09-29: three of those were the renamed three, which no longer
publish under their frozen names, and four are new, the three middlewares the census could not see and
the driver registry the user published on 2026-09-29. The rows add thirteen default-only modules that
land in an entry's directory with no crosswalk row, `configure`, `HealthService`, `ExtensionRegistry` and
the ten modules of the `PluginException` family. Thirty-four of the fifty export nothing else, and
forty-five of the fifty are `carried`, which the legend's admission of MFT-07's named export covers. **Ten files are renamed**, and
`20-execution.md`'s wave 2 already requires the renames to be a separate step from the byte-identical
carry, so the ten are ten lines in that step and their rows stay `carried` where nothing else changes.

**Sixty-five files core publishes today land unpublished**, **thirty-nine core-published files depart**
and twenty-three are dropped. The first number is decision 3 doing what it says and it is the loudest
thing a consumer notices: ten of the eighteen typed failures core publishes, thirteen of its fifteen
doctor checks and one of its twenty events stop being importable. In the other direction, ten failures
core publishes from no entry become importable from `/plugin`, which is F42's remedy, and three more modules
core never published publish now: `extension_registry.ts` by rule 9, `rls_boot_probe.ts` by ISO-06, and
`src/services/isolation/pgvector.ts`, which declares the constants `vector_provisioning.ts` re-exports.
**`pgvector.ts` and `vector_provisioning.ts` were reported on 2026-09-25 as a TS2308 collision at an `export *` barrel, and it is not one**: compiled on 2026-09-29, two
modules that re-export the same binding through `export *` are accepted, and the null mutant with two
distinct bindings of one name is the TS2308.

**Zero anchor rows move in the commit that took the rows.** Nine debt rows close in wave 2, four for
CFG-05, three for MTR-07 and two for BND-01, taking `anchor-debt.json` from 68 rows to 59. This said seven
and "66 to 59" until 2026-09-29: the ledger held 68 and BND-01's two rows were added to it the day this
section was written. Eighteen more rows are edited by the waves that write their files, twelve of them in
wave 4.

**Two committed gates changed on 2026-09-24, and that is the price the user chose over two provisional
names.** `check-anchors.mjs` gained a second debt state and `build-carry-manifest.mjs` stopped refusing a
destination the ledger gives to a later wave. Section 8 carries the measurement; both changes shipped with
their mutants, and the alternative was two module names that existed only to dodge a rule, one of which
wave 9 would have renamed back.

**Fourteen directories are judgement**, the twelve `unpublished/` ones plus `src/lifecycle/` and
`src/isthmus/`, and thirty-one files are placed by a hand table. If a reviewer refuses MFT-07's own
sentence about a helper moving to a module the entry does not own, the alternative is to publish 128
more modules, which is the surface decision 3 withdraws.

**And the published set can only grow.** Rule 9's closure is 17 type edges into 10 modules on the frozen
declarations, and wave 2's first golden run over the carried tree is what makes it final. The likeliest
case to move a document is named: `src/identity/resolver_contract.ts` is one of the three closure targets
in a directory no entry owns, `src/types/config.ts` publishes `MultitenancyConfig` and imports it, and if
it moves, CFG-05's optionality anchor moves with it inside wave 2.

## 10. What this document does not decide

It does not decide the 368 verdicts, which are `CARRY-MANIFEST.md`'s and were taken on 2026-09-29. It
decides the destination and the entry, and three of its rules force a verdict for the rows they touch:
rule 2's answer about a file that loses an import, rule 4's about a file that splits, and rule 9's about a
module that must export what its own signature names. It does not decide rule 9's type closure beyond
what the frozen declarations measure, and wave 2's first api-extractor run over the carried tree is the
oracle for the rest.

**It does not decide the cross-entry class, because `03-abi.md`'s ABI-08 does**, decided 2026-10-01 by
`DECISION-2026-10-01-cross-entry-class.md`. api-extractor still analyses one entry at a time, and the gate
replaces its one id with a package-wide judgement that admits a type another entry publishes from a
directory it owns and refuses one no entry publishes. Rule 9 carries the count, 46 (entry, name) pairs.
`design/core-readiness/DEMANDS.md`'s 45, which this paragraph called such types until that date, are a
different class, types no frozen subpath exported at all, which ABI-02 and ABI-08 still refuse; the frozen
cross-entry class was 91 pairs over 62 names.

**And it leans on a rule no wave landed until 2026-09-24.** Section 5 rests on `02-boundary.md`'s BND-01
giving every top-level module a row in `sol.membership.json` naming the test it passes, and `BND-`
appeared zero times in `20-execution.md` and zero times in `anchor-debt.json`, so the rule this layout
leans on could never go red. Wave 2 lands it: the commit that creates the directories is the one where
the register can be born complete rather than in pieces, and `20-execution.md`'s wave 2 names it with its
two anchors.

Five rows of section 7's table are decided by a file's importers rather than by a document that owns its
subject, and they are named here so nobody has to find them: `tenant_middleware_registry.ts` goes to the
plugin platform because four of its five consumers are, `supply_chain_audit.ts` to health because its
one consumer is `src/commands/health_check.ts`, `worker_sandbox.ts` to the plugin platform because
`sdk/define_plugin.ts` is its consumer, `plugin_keys.ts` to jobs because both its importers land in
`src/jobs/unpublished/`, and `plugin_read_only_connection.ts` to isolation because its only importer is
`pooled_pg_driver.ts`. Neither "supply chain" nor "npm audit" appears anywhere in documents 05 to 19, and
no numbered document owns rate limiting, the HTTP macros, or backup and restore either.

And it rests on a census whose `reach` column was wrong for thirteen files until 2026-09-24. No rule here
reads that column, and the sample rows that mention it are placed on their subject instead, so the
repair moves no destination.
