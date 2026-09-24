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
`check-barrel-covers-modules.mjs`, which does not exist yet, to this subject.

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
nothing. That is what lets 31 files sit flat in `src/commands/` and one file sit alone in
`src/providers/` with no `unpublished/` between them, and it is safe for these two and for no others:
both are reached by string, neither has a measured import site, and a module that no barrel re-exports
cannot be forgotten by a barrel.

## 3. The directories

Twenty are owned by an entry, seven are owned by nobody, and fourteen are the `unpublished/` half of a
directory an entry owns. Two of the twenty-seven top-level directories hold nothing after wave 2 and
exist because a committed anchor puts them there.

| Directory | Entry | What belongs in it | Files after wave 2 |
|---|---|---|---|
| `src/` | `.` | Activation and configuration, and nothing else | 4 |
| `src/types/` | `/types` | Modules whose emitted JavaScript is empty or a frozen literal | 4 |
| `src/models/` | `/models` | What a host model declaration imports | 4 |
| `src/sdk/` | `/sdk` | Modules a satellite package imports | 17 |
| `src/plugin/` | `/plugin` | What a plugin author imports | 4 |
| `src/events/` | `/events` | One lifecycle event class per module | 14 |
| `src/egress/` | `/egress` | Everything about leaving the process | 3 |
| `src/health/` | `/health` | The readiness surface a host wires | 6 |
| `src/observability/` | `/observability` | The accessors, the log context, resilience | 9 |
| `src/contracts/` | `/observability` | Sol's interfaces over the libraries; imports nothing | 0 |
| `src/exceptions/` | `/exceptions` | Typed failures a consumer catches by name | 5 |
| `src/isolation/` | `/isolation` | The driver seam and the shared-plane spellings | 8 |
| `src/secrets/` | `/secrets` | Secret reads, writes and the envelope | 2 |
| `src/audit/` | `/audit` | Records that must survive their writer | 4 |
| `src/metering/` | `/metering` | The quota contract, and nothing that implements it | 2 |
| `src/jobs/` | `/jobs` | The two tenant jobs a host queues | 2 |
| `src/middleware/` | `/middleware` | The kernel middlewares a host registers by name | 5 |
| `src/testing/` | `/testing` | The test surface sol publishes | 6 |
| `src/commands/` | `/commands`, through `main.ts` | The ace loader, its manifest, the commands | 31 |
| `src/providers/` | `/providers/sol_provider`, through that module | The provider a host registers | 1 |
| `src/boot/` | none | What `11-config-boot.md` governs | 23 |
| `src/identity/` | none | Which tenant this request belongs to | 9 |
| `src/scope/` | none | What is in force for the duration of a call | 6 |
| `src/http/` | none | What exists only on the HTTP path | 2 |
| `src/isthmus/` | none | The guard registry and its taxonomy | 3 |
| `src/lifecycle/` | none | A tenant's disposition and what changes it | 2 |
| `src/adapters/` | none | The only modules naming a third-party package | 0 |
| `src/<entry>/unpublished/` | none | A published subsystem's unpublished half | 101 in 14 |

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

Applied top to bottom, the first that matches decides, and they are total over the 368.

1. **Template.** A file under `stubs/` that does not depart lands at `packages/sol/` plus its frozen
   path, unchanged, because `configure.ts` addresses each template by path and
   `behavior_configure_publish.spec.ts` pins the agreement. Eleven files.
2. **Departure, before everything else.** A file departs when `CROSSWALK.md` sends every symbol it
   declares out of the package, or, where that table is silent, when `02-boundary.md` section 5 gives
   its whole subject to one of the seven packages wave 10 builds. The destination is a package name and
   never a path. A file whose crosswalk row names both a sol entry and a satellite does not depart,
   because `departs` forces the entry to `unpublished` and the generator refuses a row whose entry the
   crosswalk contradicts. Sixty files, nineteen by the table and thirty-three by subject, plus eight
   templates that create a departing satellite's table.
   **The subject is the file's own and never its imports**, and the user settled that on 2026-09-24
   over the ten landing files that import a departing one. Two of the ten depart, because their subject
   is the departing service and not sol's: `src/commands/tenant_gdpr_anonymize.ts`, whose docblock says
   the erasure logic lives in `config.compliance.anonymize`, goes with compliance, and
   `src/services/evaluation_strategy_registry.ts`, which is the feature-flag evaluation contract, goes
   with feature flags. The other eight keep their subject and lose an import: a REPL that preloaded four
   satellite services, a health snapshot that read a quota key, four provider installers that wired a
   departing service, the built-in check list and the quota service. They are `rewritten` rather than
   `carried` for that reason, and the authority a wave-2 record names for each is BND-01, because what
   removed the import is the membership test and nothing else.
3. **Barrel.** A frozen `index.ts` that declares nothing is dropped, and so is `src/internal.ts`. Not
   one frozen barrel can be carried and satisfy MFT-07 at the same time. The test is declaration and not
   filename: three of the frozen barrels declare a symbol and are modules.
4. **The crosswalk.** A file declaring a symbol that table places at entry E lands in E's directory.
   Where one file's symbols are placed at two entries the file splits and the verdict is `rewritten`:
   the module keeps the entry holding the most placed symbols, and on a tie it keeps the entry that is
   not `/types`, because a module in `src/types/` emits no JavaScript and cannot hold a runtime class.
   Eighty-seven files, of which exactly two split.
5. **The entry row, for the five blindnesses, each named with the site that proves it.** Decision 3
   withdraws published surface with no measured demand, and where the instrument cannot see an entry at
   all an absence is not a measurement. Five entries are in that state and no others. A host registers
   sol's middlewares with `import('@adonisjs-lasagna/saas-tenancy/middleware').then(...)` inside
   `router.named({...})`, which is a lazy dynamic import the demand census does not read, at
   `apps/rental/start/kernel.ts:31-50` and in two more applications. A host loads the commands with
   `() => import('@adonisjs-lasagna/saas-tenancy/commands')` in `adonisrc.ts:16`, and `main.ts:23-25`
   then loads each command with `new URL(command.filePath, import.meta.url)`, a file URL that consults
   no exports map. `/testing`'s one consumer is `examples/api/tests/@integration/e2e/smoke.spec.ts:2`, a
   spec, and the census reads production sources. `/providers/sol_provider` is the entry wave 1 landed
   after the line a host runs gave `ERR_PACKAGE_PATH_NOT_EXPORTED`. And `configure` is read by
   `@adonisjs/core` as a property of the imported module rather than imported by anybody, which
   `03-abi.md` section 3's `.` row measures at `configure.js:55` and `:119-120`. For each of the five the
   list is the frozen package's own publication: the frozen barrel for `/middleware` and `/testing`,
   `commands.json` plus the loader for `/commands`, one module for the provider, one named symbol for
   `configure`. Fourteen files.
   **Two entries that look like this class are not in it, and the distinction is the whole reason the
   class is short.** A host subscribes to an event by naming its class and catches a failure by naming
   its class, and both are static imports the census reads. So `/events` and `/exceptions` have measured
   demand, decision 3 applies to them in full, and fourteen of twenty-one events and five of
   twenty-six failures publish.
6. **The subsystem.** Everything else lands in the directory of the subsystem that owns it, given by the
   directory map in section 6 and, where the frozen directory is a layer name that decides nothing, by
   the per-file table in section 7. Both tables are printed here. A per-file row is decided by the file's
   subject where a numbered document owns it and by its importers in the frozen graph where none does,
   and section 10 names which rows are of the second kind.
7. **Publication.** A file in a directory an entry owns that neither rule 4 nor rule 5 published lands
   in that directory's `unpublished/`. A directory no entry owns is already unreachable and stays flat.
   A module entry's directory has no barrel and needs no `unpublished/` either.
8. **Name.** A carried file keeps its basename, and it is renamed only where the frozen name says
   nothing about the file or names two different things. Nine renames over the whole subject and zero
   path collisions. **A carried file may land on a path a later wave's anchor holds**, which is the
   ordinary shape of a carry and not a collision: wave 2 writes the file and wave 4 writes the
   mechanism into it. Section 8 carries the measurement and the two gates that were repaired to say so.
9. **The floor is not the total.** A module in `unpublished/` whose type appears in a published
   signature makes api-extractor emit `ae-forgotten-export`, which ABI-02 turns into a hard failure, so
   wave 2's first golden run names every module the type closure forces up, each recorded with the
   signature that forced it. The floor is 101 published rows and the ceiling of the closure is measured:
   52 unpublished modules are imported by at least one published module, over 81 edges.

Run over the 368 files these rules leave nothing unplaced and nothing colliding: **286 land, 60 depart,
22 are dropped, and of the 286, 101 publish from a sol entry and 185 do not.** Those 368 rows were run
through `build-carry-manifest.mjs`'s own `validate()` against the committed census, entry table,
crosswalk and anchor ledger, and it reports zero violations, which is the most a gate here can say: it
proves the rows are well formed and says nothing about whether any one of them is right.

## 5. `unpublished/`, and why the word is safe here

A published entry's directory publishes everything in it, so the discipline MFT-07 names, that a helper
which must not be published moves to a module the entry does not own, needs somewhere to move to. That
is `src/<entry>/unpublished/`: one reserved name, no judgement per case, and the same word the
manifest's `entry` column already uses, so a row whose destination carries that segment has entry
`unpublished` and a row whose destination does not has the entry of its directory, which a gate can
check in one line.

The word failed as an entry point and cannot fail as a directory. `/internal` failed because it promised
instability to importers who could reach it and had nowhere else to go, three packages depended on it,
and `packages/crypto/src/models/with_encrypted_fields.ts:19` hand-copied a type rather than import
through it. A directory promises nobody anything, because Node enforces the boundary instead: the
exports map carries no key for it and no wildcard, so a deep import answers
`ERR_PACKAGE_PATH_NOT_EXPORTED`. The name was chosen over `internal` because `03-abi.md` deletes an entry
over that word, and over `mechanism` because every invariant here carries a `*Mechanism.*` field and
most of these modules force no invariant, so the word would be a lie for the majority.

The class is real and it is 146 files, more than half of what lands: 101 in fourteen nested directories
and 45 flat in the seven directories no entry owns. The largest is `src/health/unpublished/` at 24 and
the next `src/isolation/unpublished/` and `src/exceptions/unpublished/` at 21 each, and those are the
ones to watch, because 24 files in one directory is how `src/services/` started. What stops them is that
the name answers the question in two parts, the subsystem saying which and the segment saying not
published, where `/services` answered neither, and that `02-boundary.md`'s BND-01 gives each top-level
module a row in `sol.membership.json` naming the test it passes.

## 6. What happens to the layer directories

**`src/services/`, all 117 files of it, does not survive**, and the scatter is the measurement the
deletion rests on: its 43 flat modules land in fourteen destinations and its nine subdirectories in
twelve more. `isolation/` splits into `src/isolation/` and its `unpublished/`, `doctor/` and
`doctor/checks/` into `src/health/` and its `unpublished/`, `resolvers/` into `src/identity/`,
`bootstrappers/` into `src/scope/`, `observability/` into `src/observability/unpublished/`, `quota/` and
`metrics/` depart, `extensions/` into `src/sdk/`, and the whole of `compliance/` departs.

**`src/utils/` does not survive.** Twelve of its sixteen modules carry a placed symbol and go to the
entry that placed it, across `/egress`, `/secrets`, `/isolation`, `/observability` and `/sdk`; the other
four go to the subsystem their content names. Three of the sixteen are already named by invariant
anchors, which is the strongest evidence that the directory never had a subject.

**`src/helpers/` becomes one file**, an empty barrel dropped and `tenant_worker_options.ts` landing in
`src/jobs/unpublished/`. **`src/extensions/` becomes `src/http/`**, two AdonisJS macro modules renamed
for what they do, because the word names two different things in the frozen tree and the plugin
extension seam is the other one. **`src/providers/installers/` dissolves into `src/boot/`**, thirteen
modules whose only caller is the provider's phases, and `src/providers/` is left holding exactly the
module the exports map names.

**`src/models/` splits.** The base classes and the mixin land flat in `src/models/`, the adapters go to
`src/isolation/unpublished/` because an adapter decides which connection a query reaches, eight of the
nine satellite models depart, and `tenant_audit_log.ts` lands in `src/audit/`, because `02-boundary.md`
section 6 spends a section arguing that audit is the one that cannot leave.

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

## 7. The thirty-three files the directory map cannot decide

| File | Subsystem |
|---|---|
| `src/concurrency.ts` | `sdk` |
| `src/config_defaults.ts` | `boot` |
| `src/config_store.ts` | `boot` |
| `src/providers/resolution_cache_invalidation.ts` | `identity` |
| `src/providers/resolution_safety.ts` | `identity` |
| `src/providers/resolver_chain.ts` | `identity` |
| `src/sdk/capabilities.ts` | `plugin` |
| `src/sdk/plugin.ts` | `plugin` |
| `src/sdk/plugin_env.ts` | `plugin` |
| `src/sdk/plugin_keys.ts` | `plugin` |
| `src/services/authorizer_registry.ts` | `plugin` |
| `src/services/bootstrapper_registry.ts` | `scope` |
| `src/services/capability_registry.ts` | `plugin` |
| `src/services/evaluation_strategy_registry.ts` | `plugin` |
| `src/services/extension_registry.ts` | `plugin` |
| `src/services/membership_gate.ts` | `boot` |
| `src/services/plugin_core_access.ts` | `plugin` |
| `src/services/plugin_data_change.ts` | `plugin` |
| `src/services/plugin_doctor_service.ts` | `plugin` |
| `src/services/plugin_execution_scope.ts` | `plugin` |
| `src/services/plugin_read_only_connection.ts` | `plugin` |
| `src/services/resolve_database.ts` | `isolation` |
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

The other thirty-seven files of those directories are decided by rule 2 or rule 4 and need no row here.
A reviewer who disagrees with one row of this table changes one destination and not the layout, which is
the property it was built for, and it is also thirty-three judgements nobody else has checked.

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

That is not a corner and it is not six rows. Wave 2 carries 265 files into a tree waves 3 to 9 then
harden in place, so on the day of the carry every anchor into a carried file would have gone red at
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
deletes the row. `rls_boot_probe.ts` and `tenant_adapter.ts` land in `src/isolation/unpublished/`
because neither carries a placed symbol and decision 3 withdraws what has no measured demand, so waves
4 and 3 edit those two anchors down one level in the commit that fills them. `resilience_service.ts`
and `quota_service.ts` were never collisions: both are renamed or split for reasons of their own.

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

Measured over the 368 rows rather than asserted.

**Every landing file is a file addition and 195 of the 286 change their relative path.** Of 770
resolvable local import edges among landing files, **674 change specifier text and 201 files need at
least one specifier rewritten**, which is the mechanical bulk of wave 2. It is not a rewrite that can be
trusted blind, because **ten landing files imported a file that departs**: two ace commands, the metrics
collector, four provider installers, the built-in check set, the evaluation-strategy registry and the
quota service. The user decided those ten on 2026-09-24 and rule 2 carries the answer: two depart
because their subject is the departing service, and the eight that keep their subject lose an import
and become `rewritten`.

**Twenty-two frozen barrels are deleted and nineteen are written**, and no barrel survives review as a
carry. **Thirty-six placed symbols that exist only as default bindings gain a named export**, which is
the user's decision of 2026-09-22 and the measured price of one barrel form. **Nine files are
renamed**, and `20-execution.md`'s wave 2 already requires the renames to be a separate step from the
byte-identical carry, so the nine are nine lines in that step.

**Seventy files core publishes today land unpublished**, and a further **thirty-seven core-published
files depart**. The first number is decision 3 doing what it says and it is the loudest thing a consumer
notices: twenty-one of the twenty-six typed failures, thirteen of the sixteen doctor checks and six of
the twenty-one events stop being importable.

**Zero anchor rows move in this commit, and zero invariant bodies change**, so this section owes the
closing round its own mechanism deserves and not one for the ledger. Seven debt rows close in wave 2,
four for CFG-05 and three for MTR-07, taking `anchor-debt.json` from 66 rows to 59. Eighteen more rows
are edited by the waves that write their files, twelve of them in wave 4.

**Two committed gates change, and that is the price the user chose over two provisional names.**
`check-anchors.mjs` gains a second debt state and `build-carry-manifest.mjs` stops refusing a
destination the ledger gives to a later wave. Section 8 carries the measurement; both changes ship with
their mutants, and the alternative was two module names that existed only to dodge a rule, one of which
wave 9 would have renamed back.

**Sixteen directories are judgement**, the fourteen `unpublished/` ones plus `src/lifecycle/` and
`src/isthmus/`, and thirty-three files are placed by a hand table. If a reviewer refuses MFT-07's own
sentence about a helper moving to a module the entry does not own, the alternative is to publish 146
more modules, which is the surface decision 3 withdraws.

**And the published set can only grow.** Rule 9's closure is not computable until wave 2 compiles the
carried tree, and its ceiling is 52 files. The likeliest single case is named: `src/types/config.ts`
publishes `MultitenancyConfig` and imports both `src/types/config/isolation.ts` and the resolver
contract, so if either type reaches a published signature the module moves up, and if the resolver
contract moves, CFG-05's optionality anchor moves with it inside wave 2.

## 10. What this document does not decide

It does not decide any of the 368 verdicts. It decides the destination and the entry, and the verdict
column stays open, although rule 2's answer about a departing subject and rule 8's about a rename each
force a verdict for the rows they touch. It does not decide rule 9's type closure, which needs a
compiled tree and which wave 2's first api-extractor run is the oracle for.

**And it leans on a rule no wave lands, which the user settled on 2026-09-24.** Section 5 rests on
`02-boundary.md`'s BND-01 giving every top-level module a row in `sol.membership.json` naming the test
it passes, and `BND-` appeared zero times in `20-execution.md` and zero times in `anchor-debt.json`, so
the rule this layout leans on could never go red. Wave 2 lands it: the commit that creates the
directories is the one where the register can be born complete rather than in pieces, and
`20-execution.md`'s wave 2 now names it with its two anchors.

Four rows of section 7's table are decided by a file's importers rather than by a document that owns its
subject, and they are named here so nobody has to find them: `tenant_middleware_registry.ts` goes to the
plugin platform because four of its five consumers are, `supply_chain_audit.ts` to health because its
one consumer is `src/commands/health_check.ts`, `worker_sandbox.ts` to the plugin platform because
`sdk/define_plugin.ts` is its consumer, and `resolve_database.ts` to isolation on its subject alone,
since its only importer is the barrel rule 3 drops. Neither "supply chain" nor "npm audit" appears
anywhere in documents 05 to 19, and no numbered document owns rate limiting, the HTTP macros, or backup
and restore either.

And it rests on a census whose `reach` column was wrong for thirteen files until 2026-09-24. No rule here
reads that column, and the sample rows that mention it are placed on their subject instead, so the
repair moves no destination.
