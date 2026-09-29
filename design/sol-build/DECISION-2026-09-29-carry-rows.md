# Decision 2026-09-29: the 368 carry rows, taken against a layout they had to correct first

This is steps 2 and 3 of the order the panel of 2026-09-25 fixed, the document repairs and then the rows,
landed as one commit. They were planned as two, and they are one because of what taking the rows showed:
most of what `24-layout.md` had to correct were counts measured over the rows, and the rule that holds
those counts against the rows is part of this commit, so a commit of documents alone would have carried
numbers no gate held for the length of one commit. The order was kept where it matters, in the work: the
census was re-derived first (`HARDENING-2026-09-28-demand-census.md`), the crosswalk it regenerated was
repaired next (`HARDENING-2026-09-29-crosswalk-destinations.md`), and the rules were rewritten before a row
was generated from them.

`CARRY-MANIFEST.md` goes from 368 rows with none decided to 368 decided and none left. **280 land, 62 depart
and 26 are dropped; of the 280, 231 are `carried`, 49 `rewritten`, 113 publish from a sol entry and 167 do
not.** `UNROWED_CEILING` is 0. The closing round moved nine of those rows and added four mechanisms, and
section G is where each came from.

## A. What is here

- **The 368 rows**, in `build-carry-manifest.mjs`'s `PLACEMENT`, each `rewritten` row with its reasons.
- **`24-layout.md` rewritten from section 3 to section 10.** Its rules were applied to the rows as written,
  and where the rows contradicted them, in places the panel had found and in places the re-derived census,
  the user's decisions and this commit's closing round moved, section 4 now says what the rows do, each
  change dated beside it.
- **The generator's mechanisms**, section F: the entry derived from the destination; a reason for every
  `rewritten` row, from a closed vocabulary of thirteen, six of them held both ways against committed data;
  renamed and re-declared symbols that do not publish from their frozen declaration; the files an invariant
  publishes; the layout rule of 2026-09-25, which holds sections 3 and 7 against the rows, with the round's
  repairs; and no row on a barrel wave 2 writes.
- **The carry census records edges**, `localImports`, `reExports` and `reExportsDefault`, re-born through
  `take-census.mjs` after a `git rm`, which is the only way this bundle replaces a census. The last field is
  read by `defaultReExports`, a new reader in `carry-readers.mjs` with its own cases, and the demand census
  was adopted under the moved reader, since it still reproduces.
- **Three invariant bodies corrected**: `03-abi.md`'s ABI-02, `22-manifest.md`'s MFT-07 and
  `07-lifecycle.md`'s LIF-07. Section E.
- **Two owner-map placements in the crosswalk**, one by decision and one by the panel.

## B. The decisions this commit executes

The user took five on 2026-09-29, each with the facts in front of them.

1. **`IsolationDriverRegistry` publishes from `/isolation`.** It had been withheld the day before as demanded
   only by the benchmark harness, and the ground here is different: `06-isolation.md`'s ISO mechanism reaches
   a driver a host registers at runtime through that class, whose `assertShape` is the registration-time
   check, so a host that cannot import it cannot register a driver and the check reads a state production
   never enters. The frozen `src/internal.ts:23` already called it the third-party route. Its WITHHELD line
   is gone and the list is twelve.
2. **The three symbols the crosswalk renames land unpublished until wave 6.** `CircuitBreakerService`,
   `TenantQueueService` and `TelemetryService` publish from `/observability` as `breaker`, `queue` and
   `tracer` when wave 6 writes those accessors, and until then their modules are the implementation behind
   them in `src/observability/unpublished/`. Publishing the frozen names in wave 2 would have put three
   names into the golden the crosswalk had already decided against.
3. **`resolve_database.ts` and `tenant_worker_options.ts` are dropped, with their specs.** Decision 3 of
   2026-09-22 withdraws their publication, since no consumer imports either, and their only importer was a
   barrel rule 3 drops, so they would have landed where nothing reads them and nothing publishes them. The
   three doctor data modules that looked like the same case are carried: `tenant_state_matrix.ts` is named as
   a guard by `07-lifecycle.md` and `16-health-doctor.md`, and all three are read by specs the carried suite
   holds.
4. **F42's remedy is taken.** The `PluginException` family, ten modules, publishes from `/plugin`, the
   surface that throws it. Thrown from `define_plugin.ts:266` and from the plugin platform's registries and
   scheduler, and exported from no frozen entry, it is demand no census can see, which is the argument
   `24-layout.md`'s rule 5 already makes for its blind class.
5. **`tenant_job.ts` is carried unpublished**, and it was in decision 3 until the closing round. The same
   decision dropped it with the other two, and the round found that `17-background.md`, which wave 9 executes,
   lists `TenantJob` as shipping and builds its open decision 3 on `typeof TenantJob`, while a `dropped` row
   says no later wave is waiting for it. It waits in `src/jobs/unpublished/` for wave 9 to decide under BGD.

The four the user took on 2026-09-25 are applied here as well. `carried` keeps its name with the legend that
decision wrote, and the rows hold to it: a default-only symbol's named export is admitted inside `carried`,
so the five middlewares, `health_service.ts` and `configure.ts`, which the panel's first list made
`rewritten` for that alone, are not rewritten for it. The quota engine departs, and `QuotaReservation` is
written anew in `src/metering/` under MTR-01 with no row. The demand census was re-derived before a withdrawal
row was taken. The test seams move to modules the entry does not own, which is the reason `seam` on five rows.

## C. The rows, and how they were taken

The rows were not written by hand. A script in the session's scratchpad applied `24-layout.md`'s nine rules,
in order, to the 368 files of the committed carry census, reading the regenerated crosswalk and the import
graph of the frozen tree as `carry-readers.mjs`'s `allSpecifiers` reads it, so a dynamic import counts; the
closing round then moved nine rows, and the generator's `PLACEMENT` is the source since. Each rule's share,
which is also a check that the rules are total: 10 templates by rule 1; 62 departures by rule 2, 23 by the
crosswalk, 31 by subject and 8 templates; 26 dropped under rule 3, 23 modules that declare nothing, two by
the user's decision and one template; 88 files by the crosswalk under rule 4, two of which split, and 3 whose
placed symbols are all renamed; 22 under rule 5, `configure.ts`, the two module entries, the six testing
modules, the ten F42 failures and the three files an invariant publishes; 125 by the directory map and 29 by
section 7 under rule 6; and 3 promotions under rule 9. No file is unplaced and no two collide.

**What makes a row `rewritten` was computed wherever it could be, not judged.** `old-name` is a file that
names `@adonisjs-lasagna/saas-tenancy` or `MultitenancyProvider` in code rather than in a comment, read with the
bundle's comment stripper: twelve, one of which, `configure.ts`, the panel had not listed and which writes the
old provider string into a host's `adonisrc.ts`. `imports-departing` is a file whose frozen imports name a
module that departs: nine. **`forced-export` came from an exact oracle**: tsc was run over the frozen package
with `--emitDeclarationOnly` into the scratchpad, writing nothing in the frozen tree, and tsc keeps a module's
unexported declaration in its `.d.ts` only when an exported declaration references it, so every such line in
a module sol publishes is an `ae-forgotten-export` ABI-02 would fail. It names nine, the panel's seven and two
more: `tenant_log_context.ts`, whose `LoggerLike` the published `TenantLogContext` names, and
`resolver_baseline.ts`, whose `AppLike` becomes a forgotten export the moment the crosswalk repair publishes it
from `/testing`. A first reading by a source heuristic had named three more, and the emitted declarations
refuted them: each exports its name by a list or as its default. The rest are the panel's and the round's,
each verified in the line.

## D. What the panel of 2026-09-25 found, and what measurement did to it

The panel's findings were applied as its record left them, and each one that moves a row was checked in the
line first. Most held. These did not, or moved:

- **The TS2308 collision is refuted.** The panel had `pgvector.ts` and `vector_provisioning.ts` both exporting
  `PGVECTOR_EXTENSION_SCHEMA` into one `export *` barrel, a compile error, and moved the first to
  `unpublished/`. Compiled on 2026-09-29: two modules that re-export the same binding through `export *` are
  accepted, and the null mutant, two distinct bindings of one name, is the TS2308. Node agrees, which the
  closing round checked, and the same round found the shape that does conflict, section G's item 3.
- **Rule 5's blind class shrank rather than grew.** The panel found `/events` blind, because a production
  provider subscribes through `await import()`. The census reads that shape since 2026-09-28, and it also
  reads `import('...').then((m) => ({ default: m.X }))`, which is how a host registers sol's middlewares. So
  `/middleware` left the class: three classes are demanded by name and publish by rule 4, and
  `central_only_middleware.ts` and `universal_middleware.ts`, which no host registers by name, land
  unpublished beside the router macros that import them.
- **The seven forced exports are nine**, section C.
- **The renames are `carried`** where nothing else changes them, including the tenth,
  `resilience_service.ts` onto CTR-08's anchored path, since the anchor is wave 6's to fill. The two renames
  onto CFG-05's paths are `rewritten` for `wave-2-anchor`, and the router and request macros for their
  augmentations, section G's item 8.
- **The default-only files stay `carried`**, section B.

## E. The documents corrected

- **`24-layout.md`, sections 3 to 10.** Section 3's column counts rows landing and says so, since the old
  header, "Files after wave 2", counted something different. Section 4's nine rules say what the rows do,
  rule 5 with its two new bullets, a file an invariant publishes and the augmentation. Section 5 no longer
  claims the entry check is one line. Section 7 holds 31 rows. Section 8 lands `rls_boot_probe.ts` on its
  anchored path, published. Section 9's figures are re-measured, each correction beside it, and section 10
  carries the cross-entry class as undecided.
- **`22-manifest.md`'s MFT-07** deleted `resolveMigrationStubs` as "a selector over `SATELLITE_BUNDLES`, a map
  sol empties when the six satellites leave". The map is not emptied: `audit` stays in it and all three keys of
  `OPT_IN_BUNDLES` stay, so the selector decides four of the ten templates sol ships, the audit table the floor
  of `13-audit-worm.md` rests on among them, and it is how `node ace configure --with=audit` publishes that
  table. Deleted on the Statement's word, sol's own configure command would have selected nothing for it. It
  stays unpublished inside `configure`, and demand 32's routing note says the same.
- **`07-lifecycle.md`'s LIF-07** attributed to demand 21 the claim that sol empties that map, twice, once in the
  block and once in the honesty bound. Demand 21 cites the maps as a precedent and says nothing of the kind.
- **`03-abi.md`'s ABI-02** said 49 committed warnings become 49 failures. The frozen tree watched four surfaces
  carrying 54, 49 of them in the root golden, and the twenty goldens wave 0 captured carry 149. The entry rows
  for `/plugin`, `/isolation`, `/middleware` and `/testing` say what they publish now.
- **`02-boundary.md` section 7** cited `audit_wiring.ts:14-25` as sol already pairing the audit writer with
  impersonation. One of those three singletons is `ImpersonationService`, which departs.
- **`20-execution.md`'s wave 2** gains seven items the rows decided and no row can hold: the carried-diff
  check, the scan for the old package name with wave 1's exemption, the metering contract module, the specs
  that do not arrive, the cross-entry decision owed before the goldens are the specification, what the built
  package must ship, and four rewrites whose content matters.

## F. The mechanisms

**The entry is a function of the destination.** `24-layout.md` section 5 said so and nothing checked it: a
lens of the panel moved an entry to `/audit` on a destination inside `health/unpublished/` with the run green.
The generator reads section 3's entry column now, with the three exemptions, and a module entry's directory
admits exactly one row with the entry, the module itself.

**Every `rewritten` row names why, and every `carried` row names nothing.** The panel swapped every `carried`
and `rewritten` label in the first draft of the rows and the generator reported nothing, so the verdict was a
free column. `REASONS` is a closed vocabulary of thirteen, each with its authority, and six are held against
committed data in both directions: `split` against the crosswalk and `DECLARED_SPLITS`, `imports-departing`
against the census's import edges, `re-exports` against its re-export edges, `names-departing` against the
files it records another file naming, `wave-2-anchor` against the anchor ledger, and `wave-1-collision`
against `WAVE_ONE_FILES`. A `carried` row whose file imports a module that departs is refused, which is the
half of decision 1's gate that committed data can hold; the other half is the diff, and it is wave 2's.

**A renamed symbol and a re-declared one do not publish from their frozen declaration.** The crosswalk's
`Renamed` column was read by nothing, and it now sends a file whose placed symbols are all renamed into its
own entry's `unpublished/`, and refuses a mixed file that would publish the frozen name. `REDECLARED` names
`QuotaReservation` and MTR-01, and is held against what it claims.

**A file an invariant publishes is held against the invariant.** `PUBLISHED_BY_INVARIANT` names three, each
with the entry and the invariant, and the invariant must be one `INVARIANTS.md` holds.

**The layout rule of 2026-09-25**, uncommitted until now, holds section 3's cells and section 7's rows against
the rows, with floors so a reworded table cannot make it inert, and since the round it holds a nested
`unpublished/` by its parent and every destination outside `src/`.

**No row lands where wave 2 writes a barrel.**

The suite counts its assertions, 132, and each new rule has a failing case and a null.
`_evidence/decision-2026-09-29/mutate-carry-rows.mjs` disables each condition of each new rule, and each
branch of the readers, forty-one mutants in all, every one in a scratch copy of `design/` that is thrown away,
and requires the case written for it to fail by name. All forty-one are killed.

## G. The closing round

**Behaviour-only closing round, 2026-09-29.** Forbidden to its lenses: wording, counts, citations, specs,
evidence scripts. Four lenses over a frozen commit of this change, `ff46ef2`, each in its own worktree: one
given a side and told to build the strongest case that the change left a host, wave 2 or a gate worse off; one
that ran the generator and gates with adversarial inputs and planted mutants; one that held the rows against
the frozen source with a compiler model of it; and one that built a scratch sol by following the rows and
compiled it, with declaration emit and api-extractor. Every finding that moved a mechanism or a row was
reproduced here before its repair, and the three blocking ones in the generator were reproduced against the
real rows first. They raised 21 numbered findings.

1. The generator read `packages/sol/` from the working tree for `wave-1-collision`, so a scratch copy of
   `design/`, which is what the honour gate and the mutation harnesses use, was red before any mutant: the
   honour gate was inert for this generator and the harness of the crosswalk repair failed its null run. And
   the walk answered the wrong question, since the first file wave 2 carries onto its own destination would
   have turned that row red. **Confirmed**, blocking, reproduced. `WAVE_ONE_FILES` is a declared list, held
   against the tree by the self-test where the tree is present.
2. The layout rule saw the nested `unpublished/` class only as a total and skipped every destination outside
   `src/`: a row in `src/services/unpublished/`, a directory named for a refused layer, a row outside `src/`,
   and a template moved off its path each went green. **Confirmed**, blocking, all three reproduced. A nested
   directory's parent must be one section 3 lists with a barrel entry, and only a template lands outside
   `src/`, at its frozen path.
3. `built_in_checks.ts`, published from `/health`, carries fifteen `export { default as X } from` lines: carried,
   they republish thirteen checks the rows withdraw, and forwarding `pgvectorExtensionCheck`'s default beside
   the named export MFT-07 forces makes node refuse the `/health` import as conflicting star exports while tsc
   and api-extractor pass. **Confirmed**, blocking, reproduced in node with its null. The row says
   `re-exports`, and the rule is held both ways against two new census fields.
4. `configure.ts` computes its templates folder from its own module, one directory up, which is `build/` once
   the file lands in `src/`, so the built package's configure finds no template. **Confirmed**, blocking. The
   row says `string-paths`, and wave 2's item 6 names the check.
5. `no_silent_guard_allowlist.ts` was `carried` with five frozen paths as data, four of which move, so the
   carried spec over it goes red. **Confirmed**, blocking. `string-paths`.
6. `shutdown_caches.ts` was `carried` while importing the seams decision 4 moves out of `tenancy.ts` and
   `active_driver.ts`, on the provider's production shutdown path. **Confirmed**, blocking. `seam`, and wave 2's
   item 7 says the state moves with the mutator.
7. `06-isolation.md`'s ISO-06, ISO-09 and ISO-11 and `10-platform.md`'s PLT-04 publish `rls_boot_probe.ts`'s
   four names, `rls.ts`'s helpers and `LasagnaCapabilities`, and the rows withdrew all three files, while sol's
   own configure output and RLS template tell a host to call `withTenantRls`. **Confirmed**, blocking, found by
   measuring every invariant Statement against the rows. The three publish, held by `PUBLISHED_BY_INVARIANT`.
8. The router's and the request's `declare module` augmentations reached a host only through `.`'s re-exports,
   which decision 3 withdraws, so `router.tenant()` and `request.tenant()` stop typechecking in a host. **Confirmed**,
   blocking, compiled by the lens. The augmentations move to a module `.` publishes.
9. `tenant_job.ts` was dropped while `17-background.md` builds on `TenantJob`. **Confirmed**, and the user
   carried it back unpublished, decision 5.
10. Names of departing files held as data, eleven commands in `commands.json` and five bundle keys in
    `configure.ts`, were held by no reason, and `commands.json`'s `string-paths` was vacuous. **Confirmed**.
    `names-departing`, held both ways against the census.
11. `queue_wiring.ts` registers jobs by iterating the `/jobs` barrel, which no longer holds the scheduler's
    tick job, so every plugin schedule's tick would fail to find its job. **Confirmed**, non-blocking; the
    reason's authority says it, and wave 2's item 7 names the job.
12. `anchorWaves` kept the last ledger row of a path, so a verdict moved with the ledger's key order.
    **Confirmed**; it keeps the earliest wave.
13. `split` was held one way while the vocabulary's docblock said both. **Confirmed**; `DECLARED_SPLITS`.
14. The renamed-only rule admitted another entry's `unpublished/` and a mixed file. **Confirmed**, latent.
15. `REDECLARED` guarded only the placed entry, a dropped module that declares something was not refused as an
    import, and `default:X` placed a file with no default export. **Confirmed**, latent, each closed.
16. Eight mutants survived the suite. **Confirmed**; each has a case, and the harness plants it.
17. Wave 2's old-name scan as written is red on wave 1's `single_kernel.ts`, which names the old package on
    purpose. **Confirmed**; the scan exempts it by name.
18. The built package ships neither `stubs/` nor `commands.json`. **Confirmed**, outside the rows; wave 2's
    item 6.
19. Rule 9's "moves up" cannot clear `contract.ts` and `brands.ts` from `/plugin`'s golden, because up is
    `/sdk`. **Confirmed**; it is the cross-entry class, undecided, section H.
20. `resolvers/registry.ts`'s message tells a host to extend `SyncTenantResolver`, which sol no longer
    publishes. **Confirmed**, lower stakes; section H.
21. One lens concluded that the `/health` name is a single binding and so no conflict. **Refuted** by the node
    reproduction of item 3: an expression default is a binding of its own.

## H. What is left, named

- **The cross-entry class is owed a decision** before wave 2's goldens become the specification: 42 (entry,
  name) pairs where a published module names a type another entry publishes, which api-extractor reports as
  forgotten and MFT-07 forbids re-exporting. `24-layout.md` section 10 and `20-execution.md`'s wave 2.
- **The carried-diff check, the old-name scan and the packaging are wave 2's**, each named in its section with
  what it holds. Until then the manifest holds the half committed data allows.
- **Rule 9's closure is final at wave 2's first golden run.** 17 type edges into 10 modules on the frozen
  declarations, three of them into directories no entry owns.
- **Two blindnesses of the demand census are unmeasured**: a typed failure reached by its `code` string, and
  demand that exists only in specs, which rule 5 accepts for `/testing` and discards elsewhere.
- **Host-facing text naming what sol no longer publishes**: `SyncTenantResolver` in a resolver message, and the
  docblock examples of `capabilities.ts` and `types/config.ts` naming the old package in a comment. None
  breaks a build; each misleads a reader.
- **`stubs/` has no row in `anchor-debt.json`**, so a mechanism whose DDL half is a template has no ledger row;
  F34 is that shape. Unchanged here.
- **`url.ts` fails open on a DNS failure in one predicate**, F102, which a lens of the round over the crosswalk
  repair noted is routed nowhere. It predates this, and it is written here so that it is.
