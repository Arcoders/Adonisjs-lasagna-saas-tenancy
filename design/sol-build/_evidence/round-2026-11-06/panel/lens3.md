# Lens 3 report: model registration, the rendered stubs, the boot's catalogue reads

Worktree `C:\lasagna-round\l3`, detached at `f74a0ad`. Subject commits `b68932a`, `ace8d62`,
`8bbeaaa`. Nothing committed. Every plant restored with `git checkout --` and the restore verified by
re-reading the gate's own count (see **Restores verified** at the end).

Probes live in `C:\lasagna-round\l3\packages\sol\.tmp-l3probe\`, which `.gitignore` already covers
(`.tmp-*/`), so `git status` is clean with them in place. Each is runnable as written.

---

## 1. `8bbeaaa`'s repair of finding 3 uncovers a SECOND refusal on the same unconditional boot path, and the host still does not boot. BLOCKING

**Route.** `node ace migration:run` (or any serving boot) on a documented clean install with the
`schema-pg` default. `startApp: true` runs `app.boot()`, which runs sol's provider, which runs
`isolation_wiring.boot`. That awaits `assertIsolationPreconditions` with no `try`, which calls
`verifyRowScopeBackstop`. Before `8bbeaaa`, `readAppliedMigrations` raised `42703` at
`verify_row_scope_backstop.ts:176` and boot died there, so nothing below it ever ran. With that read
repaired, boot walks on to ISO-17's reference check at `verify_row_scope_backstop.ts:384`, which calls
`probeTenantKeys` at `rls_boot_probe.ts:1031`.

**The defect.** Four statements in this package are written in PostgreSQL's own `$1` placeholder style
and are handed to `rawQuery` with an ARRAY of bindings. `@adonisjs/lucid`'s `knexRawQuery` sends an
array straight to `knex.raw(sql, array)`
(`node_modules/@adonisjs/lucid/build/src/query_client/index.js:190-197`), and knex's `Raw.toSQL`
dispatches an array to `replaceRawArrBindings`, which substitutes `?` tokens, counts them, and throws
when the count differs from the bindings supplied
(`node_modules/knex/lib/formatter/rawFormatter.js:13-28`). So the statement never reaches the server
at all, on any engine.

| statement | file:line | call site | bindings |
|---|---|---|---|
| `TENANT_KEY_DERIVATION_SQL` (`$1`..`$4`) | `packages/sol/src/isolation/rls_boot_probe.ts:1050` | `:1031` | 4 |
| `RUNTIME_ROLE_SQL`, ISO-15 layer one (`$1`..`$4`) | `packages/sol/src/isolation/rls_boot_probe.ts:775` | `:918` | 4 |
| `TABLE_PRIVILEGE_TRIAL_SQL` (`$1`) | `packages/sol/src/isolation/rls_boot_probe.ts:842` | `:907` | 1 |
| `RUNTIME_ROLE_SHAPE.axis1.sql` (`$1`) | `packages/sol/src/isolation/runtime_role_shape.ts:247` | `rls_boot_probe.ts:945` | 1 |

Every other SQL in `packages/sol/src` that takes bindings uses `?` and formats correctly, including
the sibling reads in the same file (`CATALOG_SQL:343`, `PLANE_FUNCTION_SQL:1299`,
`POLICY_DEPENDENCY_SQL:1319`) and `designated_role_writes.ts:32`. So this is four statements and not a
convention: it is the shape of a read that was validated against a raw `pg` client in
`_evidence/hardening-2026-09-17/` and then dropped into knex's `raw`, which is the same way finding 3
survived (four test doubles pattern-matched the string and answered with the author's belief).

The throw is a plain `Error`, not an `IsolationConfigException`, so `refuseOrDefer`'s `deferring`
branch does not catch it and `node ace doctor` cannot report it either. It is also not caught by the
narrow `try` at `verify_row_scope_backstop.ts:201-205`, which wraps `assertRowScopeTablesDeclared`
alone, which is exactly what `8bbeaaa` said about finding 3.

**Reproduced**, end to end, in a process with no database, by making `rawQuery` do precisely the two
steps a real host takes (Lucid's array dispatch, then knex's own formatter) and nothing else:

    cd C:\lasagna-round\l3\packages\sol
    npx tsx .tmp-l3probe/probe3_boot_binding_refusal.ts

    BOOT THREW
      constructor : Error
      message     : Expected 4 bindings, saw 0
        at replaceRawArrBindings (C:\LASAGNA\node_modules\knex\lib\formatter\rawFormatter.js:27:11)
        at Object.rawQuery (...\.tmp-l3probe\probe3_boot_binding_refusal.ts:60:5)
        at probeTenantKeys (...\packages\sol\src\isolation\rls_boot_probe.ts:1031:6)
        at verifyRowScopeBackstop (...\packages\sol\src\isolation\unpublished\verify_row_scope_backstop.ts:384:26)
        at async assertIsolationPreconditions (...\packages\sol\src\isolation\isolation_preconditions.ts:94:20)
        at async Object.boot (...\packages\sol\src\boot\isolation_wiring.ts:182:27)
    --- statements the boot got as far as issuing ---
        SELECT 1 FROM information_schema.tables

The repaired read is the only statement the boot now gets out, and the next one refuses.

The four statements in isolation, against knex's own function:

    cd C:\lasagna-round\l3\packages\sol
    node .tmp-l3probe/probe2_knex_dollar_bindings.mjs

    FORMATS  CATALOG_SQL style, written with ? (the correct spelling, as a positive control)
    THROWS   rls_boot_probe.ts:842 TABLE_PRIVILEGE_TRIAL_SQL, called at :907 with [candidate]
               -> Expected 1 bindings, saw 0
    THROWS   runtime_role_shape.ts:247 axis1.sql, called at rls_boot_probe.ts:945 with [relation]
               -> Expected 1 bindings, saw 0
    THROWS   rls_boot_probe.ts:779 RUNTIME_ROLE_SQL (layer one), called at :918 with four bindings
               -> Expected 4 bindings, saw 0
    THROWS   rls_boot_probe.ts:1056 TENANT_KEY_DERIVATION_SQL, called at :1031 with four bindings
               -> Expected 4 bindings, saw 0

**What the reproduction covers and what it does not.** The run above is the `ace`-command path on a
clean install (`environment: 'console'`, empty ledger), which is `node ace migration:run` on the first
run of a documented install: ISO-05's refusals defer to warnings, `groups` is empty so the catalog
probe is skipped, and ISO-17's block at `:378` is reached because its subject is `scoped` and not
`relations`. The serving path is a code read rather than a reproduction: on a host whose migrations
HAVE been applied the catalog probe at `:245` passes against a real engine and `:384` is then reached
unconditionally, so a serving boot refuses too; and if `:384` were repaired, `:506`'s
`probeRuntimeRoleShape` is the next statement and it refuses on the same mechanism. Reproducing those
needs a PostgreSQL.

**Why this is worth as much as finding 3.** It is on the same unconditional path, it is reached by
every PostgreSQL driver sol ships, and it was MASKED by finding 3 until `8bbeaaa` repaired it. The
commit measured "all eight reads now project something the catalog has", which is true and is about
the projection; the statement one frame later does not get as far as a projection.

---

## 2. The late-model wiring seam DOES throw out of `registerModel`, and its docblock says it never does. BLOCKING

**Route.** A host writes a model with one of the two spellings ISO-01's own docblocks say compile while
reading `undefined` at runtime (`declare static plane: 'tenant'`, or `static plane: 'tenant'` with no
initializer, which emits `static plane;`), registers it from `start/models.ts`, and starts the app.
`app.start()` awaits `warmUp()`, which awaits
`this.#preloadsManager.use(this.rcFile.preloads).import()` with no guard
(`@adonisjs/application`'s `application-TLzZVFOE.js:2597`). `registerModel` runs during that module's
evaluation, calls `wireLateModel`, which calls the function boot armed, whose FIRST statement is
`planeOf(model)` (`isolation_wiring.ts:269`), and `planeOf`'s fourth arm throws
(`packages/sol/src/models/plane.ts:67`).

**The claim being tested.** `late_model_wiring_seam.ts:60-63`: "It never throws. `registerModel` is
called during module evaluation of a host's model file, so a throw here would surface as an import
failure of the host's own model with sol's stack in it, and the states this could refuse are states
boot's refusals already own: `planeOf` is total and throws on an undeclared plane at the first query".
Both halves are false. The seam throws, and boot's refusals do NOT own these states for a late model,
because this commit's own central measurement is that **no host model is in the registry when boot's
loops run**, so boot never called `planeOf` on it.

**There are TWO throw routes, not one.** The second is `tenantColumnOf`
(`derive_protected_relations.ts:114`), reached through `registerRelationScopeHooks([model])` at
`isolation_wiring.ts:277`, for a per-tenant shared-plane model whose `tenantColumn` reads `undefined`
(the `static tenantColumn: string` spelling that same file's docblock warns about at `:131-134`).
`relationOf` at `:86` is a third, for a model whose `table` is unreadable.

**Reproduced:**

    cd C:\lasagna-round\l3\packages\sol
    npx tsx .tmp-l3probe/probe1_seam_throws.ts

    boot: OK, late wiring is armed
    CASE A runtime read of LateTenantModel.plane: undefined
    CASE A: registerModel THREW -> PlaneUndeclaredError
    CASE A message: Model "LateTenantModel" declares no isolation plane, so sol will not route a query for it. ...
    CASE A: is the model in the registry despite the throw? true
    CASE B: registerModel THREW -> Error
    CASE B message: Model "LateBackofficeNoColumn" declares `scope = 'per-tenant'` on the shared plane and no `tenantColumn`, read back as undefined. ...
    CASE C: wired, $adapter present = true

Note `registerModel` adds to the registry at `registry.ts:102` BEFORE `wireLateModel` at `:115`, so
after the throw the model is in the registry, unwired, and the import that was supposed to produce it
has failed.

**What changed for a host.** Before `b68932a` such a host booted, served every route, and got a 500
from `PlaneUndeclaredError` on the first query against that one model, which is what the seam's own
docblock describes as the state boot's refusals own. After `b68932a` the host does not start: the
rejection propagates out of `warmUp()` and out of `app.start()`. For a model imported lazily by a
controller it is worse in a different way: the import failure surfaces as a request-time module error
on every route that touches the controller, with sol's stack in it, rather than as a named refusal
from sol.

This is the briefing's "a control whose scope widened and now refuses something that worked" class,
item 4 on its own list of five, and `registerModel` is the one widened control the briefing names
whose refusal is not behind a compare it could pass.

Whether fail-fast is the better posture is the user's decision. What is not a decision is that the
docblock asserts the opposite of what the code does, and the mechanism it cites as making the throw
unnecessary is the one that produces it.

---

## 3. Finding 11's repair is a `RAISE NOTICE` and nothing in the stack listens for notices, so "stop applying a short set in silence" is still silent. NON-BLOCKING

**Route.** `node ace migration:run` applies
`enable_rls_backoffice_isolation.stub:66-69`, which raises a PostgreSQL `NOTICE` inside a `DO $sol$`
block naming the covered relations. A NOTICE is a server message, not a result set: `pg` surfaces one
only as a `'notice'` event on the Client, and if nothing subscribes, `EventEmitter.emit` discards it.

**Measured.** Nothing in the installed dependency graph subscribes:

    cd C:\lasagna-round\l3
    grep -rn "'notice'" packages/sol/src/                 -> (no output)
    grep -rln "'notice'" node_modules/knex node_modules/@adonisjs/lucid  -> (no output)
    grep -rn "\.on(" node_modules/knex/lib/dialects/postgres/index.js
      84:    connection.on('error', ...)
      88:    connection.on('end', ...)
     254:      queryStream.on('error', ...)
     259:      queryStream.on('end', ...)

knex's postgres dialect wires `error` and `end` and never `notice`; `@adonisjs/lucid` contains the
string nowhere; sol contains it nowhere. So the one diagnostic the commit added for finding 11 reaches
no operator through `node ace migration:run`'s default output. This is the repository's own R4 shape in
the repair for an R6-shaped finding: resolved, documented, read by nobody.

It is non-blocking because no host is harmed by its absence beyond the finding-11 exposure the commit
already declares; but the sentence "An operator comparing that list against their own models sees the
gap when the policies are applied" is not true of the built system. A line the migration's own
JavaScript prints (`this.logger`, or stdout) would be seen; a `RAISE NOTICE` is not.

A second, smaller thing about the same statement: the notice is raised BEFORE the policy statements run
(`:67-69` then `:70-72`) and is phrased in the past tense, "row security applied to N relation(s)", so
a partial failure of the loop below leaves an already-emitted claim that it succeeded.

---

## 4. Nothing disarms the seam, so a boot that REFUSES leaves the previous boot's closure wiring late models. NON-BLOCKING

**Route.** `armLateModelWiring` overwrites module state and there is no unarm on the production path.
`__resetLateModelWiringForTests` (`late_model_wiring_seam.ts:75`) has **no caller anywhere**:

    cd C:\lasagna-round\l3
    grep -rn "__resetLateModelWiringForTests" --include=*.ts --include=*.mjs . | grep -v node_modules
    ./packages/sol/build/src/models/unpublished/late_model_wiring_seam.d.ts:65:...
    ./packages/sol/src/models/unpublished/late_model_wiring_seam.ts:75:...

so the one mutator written beside the state, on the footing the docblock cites
(`__resetSecretColumnsForTests`), is read by nobody. More usefully, the arming is the LAST statement
of `boot()`, so a boot that refuses anywhere above it leaves the previous arming in place.

**Measured** (probe 4, part 3): boot #2 with `backofficeConnectionName: 'bo_two'`, then a boot #3 with
`'bo_three'` whose database is unreachable, which refuses. A model registered afterwards is wired with
`bo_two`:

    cd C:\lasagna-round\l3\packages\sol
    npx tsx .tmp-l3probe/probe4_late_model_gaps.ts
    ...
    (2) after boot #2 a late model gets connection: bo_two
    (3) boot #3 refused: true
    (3) a model registered after the REFUSED boot gets connection: bo_two (it is wired by the closure of a boot that is not the current one)

Non-blocking: a production process that refuses its boot exits, so the state is not reachable on a
host. It is reachable in this repository's own test process, where `base_models.spec.ts` boots and
`__resetModelRegistryForTests` resets the registry while the wiring stays armed, which is the
cross-spec accumulation hazard that file spends paragraphs warning about one seam over. The suite is at
its floor today, so nothing is currently wrong; the mechanism is weaker than "the two sets do not
overlap" implies.

---

## 5. "wired like one that registered before it" excludes the two SECURITY derivations boot takes from the same registry read. NON-BLOCKING

**Route.** `isolation_wiring.ts:132` computes `deriveScopedRelations(registeredModels(), ...)` and
hands it to ISO-06's choke at `:182`. That one argument is the subject of ISO-05's RLS catalog probe,
ISO-09's armed/unarmed refusals, ISO-17's composite-key check and the recorded
`protectedSetReport()`. The arming at `:268-279` assigns `connection`, `$adapter` and ISO-12's hooks,
and does not re-derive, re-probe or warn.

Combined with this commit's own measurement that every host model registers after boot, the boot's
derived set contains **none** of a host's per-tenant shared-plane relations:

    cd C:\lasagna-round\l3\packages\sol
    npx tsx .tmp-l3probe/probe5_derived_set_gap.ts
    what the choke is handed at boot                  : []
    what the SAME derivation answers once it is serving: ["backoffice:invoices","backoffice:subscriptions"]
    host relations ISO-05 probed / ISO-17 key-checked  : 0 of 2

(The empty first line understates it: in a process that has imported `isolation_wiring`, sol's own two
chain relations are there, as probe 4 shows. The number that matters is 0 of 2 HOST relations.)

I am reporting this as non-blocking and as a mechanism weaker than its own title, not as a new
exposure: it is pre-existing, and the commit message does say "The serving process's boot probe reads
the same registry, so it never asked about a relation missing from it either". What the built system
now does that the message does not cover is that the relation is no longer missing from the registry
-- it arrives a moment later and nothing looks again -- while the seam's docblock enumerates what a
late model loses as the adapter routing plus ISO-12's filters and does not name either security
derivation. A reader of the seam, which is where this is met, is told the late model is now equivalent.

---

## 6. `check-departed-relations.mjs` matches case-sensitively, which is a third blind spot beside its two declared ones. NON-BLOCKING

`scripts/check-departed-relations.mjs:206` builds the matcher as a `RegExp` of `\b<relation>\b` with
no `i` flag. PostgreSQL folds an unquoted identifier to lower case, so `ALTER TABLE TENANT_PLANS ...`
names the departed relation and runs, and the gate does not see it. The gate's declared limits are
concatenation and the ledger's billing/SSO gap; this one is neither, and it is cheap to close.
Non-blocking because nothing in the tree is written that way and house style makes it unlikely.

---

# Arguments I RETRACTED

1. **"Rule 4 cannot see a name that exists in `src` but is published by no entry (finding 1's exact
   class)."** Wrong. The scratch host is created inside the repository, so TS resolves
   `@adonisjs-lasagna/sol/isolation` through the package `exports` map to
   `build/src/isolation/index.d.ts`, i.e. against the PUBLISHED entry and not against `src`. Planted
   `deriveSharedPlaneRelations` (which lives in `src/isolation/unpublished/shared_plane_relations.ts`)
   into the backoffice stub's import list: `check-stubs-render` went red with
   `TS2724: '"@adonisjs-lasagna/sol/isolation"' has no exported member named
   'deriveSharedPlaneRelations'`, exit 1. Restored, exit 0.

2. **"The other two defect classes are not caught either."** Both caught, planted and watched:
   - unparameterised `new Set()` in `create_audit_chain_append.stub` -> `Line 77, TS2345: Argument of
     type 'unknown[]' is not assignable to parameter of type 'readonly string[]'`, exit 1;
   - the import moved from `/isolation` to the root entry -> three `TS2305` violations naming all three
     names, exit 1.
   Both restored and re-read at `13 stub(s) ... every stub renders, and renders what it says`, exit 0.

3. **"The stub gate's `--self-test` reports success over nothing, as its own commit says it used to."**
   No. It prints 24 named cases including the real package and the non-empty-subject control, every
   rule 4 case with its positive control beside it, `24 case(s), 0 failure(s)`. The departed gate
   prints `26 case(s), 0 failure(s)`. Neither runs on import.

4. **"The departed scanner is still blind to the stub spelling."** It is not. Planted the justifying
   defect back in all four spellings and watched each: bare `'tenant_plans'` RED,
   `'backoffice.tenant_plans'` RED, double-quoted `ALTER TABLE "tenant_plans"` RED, and the
   interpolated backtick form `ALTER TABLE ${schema}.tenant_plans ...` inside the shipped stub RED,
   naming `stubs/migrations/enable_rls_backoffice_isolation.stub:67` and the satellite that owns the
   relation. All restored; the plain run is back at `8 departed relation(s) derived from the carry, 1
   declared hit(s)`, exit 0.

5. **"`tenant_sso_configs` being invisible is an undeclared hole."** It is declared, and I confirmed it:
   planting `const l3Sso = 'tenant_sso_configs'` leaves the gate green, because the departed set is
   derived from `CARRY-MANIFEST.md` and no manifest row names SSO or billing. Concatenation
   (`'tenant_' + 'plans'`) is also green and is the other declared limit. A relation named in a comment
   is green too and that is correct, not a defect: the subject is string-literal contents.

6. **"`configure.ts` sits outside the scanner's subject, so a departed relation named there is
   invisible."** Wrong; `configure.ts` is at `packages/sol/src/configure.ts`, inside
   `walk(join(pkg,'src')).filter(f => f.endsWith('.ts'))`. The only non-`.ts` file under `src` is
   `commands/commands.json`, which names no relation.

7. **"Rule 4's compiler floor is loose enough that a host-breaking stub still passes."** Measured and
   dropped for the current stubs. The floor omits `verbatimModuleSyntax`, which an AdonisJS template
   sets and which would report `TS1484` on a type imported in value position; I read every import in
   all thirteen stubs and every imported name is a runtime value (`BaseSchema`, `db`, `getConfig`, the
   renderers, `DEFAULT_RLS_GUC`). So the gap costs nothing today. It is a real gap for a future stub
   that imports a type.

8. **"The notice changed what the two gates judging the statements read."** It did not. The notice is a
   `db.rawQuery` in the stub, not a member of the rendered statement list;
   `registeredRelationPolicyCoverage` (`plane_migration.ts:694`) and
   `renderRegisteredRelationPolicies` (`:491`) both iterate `sharedPlaneRelations()` and both skip
   `scope === 'platform'` (`:697` and `renderPoliciesFor:526`), so the notice names exactly the
   relations the statements cover. `node scripts/check-no-hardcoded-backoffice.mjs` exits 0.

9. **"The `acknowledgeServingRoleOwnsAuditChain` move did not take."** It took.
   `src/types/config.ts:497` carries the field at the top level of `MultitenancyConfig`,
   `etc/sol.types.api.md:196` carries it in the published golden,
   `unpublished/runtime_role_verdict.ts:70,90` reads it at the top level, and the stub now reads
   `getConfig().acknowledgeServingRoleOwnsAuditChain` at `:131` with the three prose mentions corrected.

10. **"The `42703` repair is incomplete: another read projects a column the catalog lacks."** No. Every
    `information_schema` read in the package projects something that exists: `tables` is `SELECT 1` in
    all three places (`derive_protected_relations.ts:313`, `tenant_secrets_reencrypt.ts:77`,
    `migration_state_check.ts:47`), `schemata` projects `schema_name` (`schema_drift_check.ts:40`,
    `tenant_lifecycle_check.ts:107`), `columns` projects `column_name`
    (`tenant_ledger_reconcile.ts:137,175`), and the one `SELECT name` left is against
    `"<schema>".adonis_schema`, which does have that column. The `pg_*` reads I checked column by
    column (`pg_attribute`, `pg_type`, `pg_class`, `pg_namespace`, `pg_proc`, `pg_policy`, `pg_depend`,
    `pg_roles`, `pg_db_role_setting`, `pg_auth_members`) all name real columns, and axis 1 correctly
    reads the column LIST of `pg_authid` through `pg_attribute` rather than its rows. Finding 1 is a
    different mechanism one frame later.

11. **"Boot's 'the two sets do not overlap' reasoning has a window: a model registered between the
    loops and the arming is covered by neither."** The window does not exist in practice. There is no
    `await` and no call between the `$adapter` loop at `isolation_wiring.ts:252-255` and
    `armLateModelWiring` at `:268`, providers' `boot()` run sequentially so nothing else can
    interleave, and nothing in boot's own awaits imports a model module. The wider window between
    loop 1 (`:77`) and loop 2 (`:252`) would cost a model its `connection` but has no reader: nothing
    reachable from `container.make(Database)`, `assertIsolationPreconditions` or
    `applyDerivedConnectionCeiling` registers a model.

12. **"The armed function omits something the two loops do."** Line by line it does not, for one model:
    the plane is read through `planeOf` as in loop 1, the two `connection` branches are
    character-for-character the same two, the tenant plane is deliberately assigned nothing in both,
    `$adapter` is assigned as in loop 2, and `registerRelationScopeHooks([model])` is literally the body
    of `registerRelationScopeHooksFromRegistry()` applied to one member
    (`relation_scope_hooks.ts:118-120`), whose `WeakSet` makes a second offer free. What it omits is
    not in the loops at all but in the statements around them, which is finding 5.

13. **"A second boot leaves models wired to a stale adapter."** It does not for models already in the
    registry: boot #2's two loops re-assign every registered model, which probe 4 part 2 shows
    (`the boot-#1 model still carries connection: bo_two`). The stale-closure exposure is only the
    refused-boot case, finding 4.

14. **"Other `$n`-versus-`?` mismatches exist across the package."** Only the four. I enumerated every
    `rawQuery` call with bindings and every `$1`..`$5` occurrence outside a template hole: the dollar
    style appears in `rls_boot_probe.ts` and `runtime_role_shape.ts` only, and every other binding site
    (`worm_ledger_writer.ts:288`, `platform_designate.ts:107,137`, `tenant_ledger_reconcile.ts:339`,
    `database_pg_driver.ts:110`, `row_scope_guc.ts:76`, `tenant_healer.ts:94`,
    `platform_session.ts:1083`, `CATALOG_SQL`, `PLANE_FUNCTION_SQL`, `POLICY_DEPENDENCY_SQL`,
    `designated_role_writes.ts`) uses `?`.

---

# What I could not reach

- **A real PostgreSQL.** Finding 1's serving-path reproduction past the catalog probe; whether a
  `RAISE NOTICE` really reaches nothing on a host (I measured the absence of every listener, not the
  silence itself); whether `information_schema.schemata` lists tenant schemas for a runtime role that
  does not own them.
- **A real AdonisJS host.** Finding 2's exact surface at `app.start()` is a code read of
  `application-TLzZVFOE.js:2587-2597` (the preload import is awaited and unguarded) rather than an
  observed crash, and I could not run `node ace migration:run` or `node ace build` end to end.
- **A second process**, for the seam under two concurrent applications.
- **More time** for: the three remaining `$n` statements' own downstream behaviour once the first is
  repaired; a mechanical `?`-count-versus-bindings scan over all 82 `rawQuery` sites (I checked the ten
  that pass a literal array and the named constants, not every computed one); and whether any `?` that
  is NOT a placeholder (a Postgres JSON operator, say) silently consumes a binding somewhere.

---

# Restores verified

Every plant was made by `packages/sol/.tmp-l3probe/plant.mjs`, which refuses unless its anchor occurs
exactly once, and every one was restored with `git checkout -- <path>`. I verified the restores by
re-reading each gate's own count rather than by its exit code:

- `node scripts/check-stubs-render.mjs` -> `13 stub(s) rendered ... every stub renders, and renders
  what it says`, exit 0.
- `node scripts/check-departed-relations.mjs` -> `8 departed relation(s) derived from the carry, 1
  declared hit(s) ... sol names no relation it does not own`, exit 0.
- `npm test 2>&1 | grep "sol test harness"` -> `sol test harness: 610 tests, 605 passed, 5 failed.`,
  the declared floor.
- `git status --short` and `git diff --stat` are both empty.

No source file was changed other than to plant and restore, nothing was committed, and no mutant
campaign was run.
