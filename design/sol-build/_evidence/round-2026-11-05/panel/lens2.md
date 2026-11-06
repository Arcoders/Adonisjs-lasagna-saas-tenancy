# Lens 2 — can a clean install migrate, and can it serve?

**Four findings, all four blocking.** I ran the suite (`597 tests, 592 passed, 5 failed` — exactly the
floor), the guard register (`npm run check`, exit 0, 24 guards, 1 red by declared debt), the gates in
my scope individually and with `--self-test`, and the build was already run for me. There is no
PostgreSQL here, so where a step depends on the engine I say so and give the query.

The answer to my scope's question is **no on both halves**: at `1d4e5f1` a documented clean install
cannot finish `migration:run`, for two independent reasons, and on a real PostgreSQL it probably
cannot boot at all for a third. Three of the four are the class of the 4-nov round's finding 1, which
is the class the briefing warned may not be exhausted. It is not exhausted.

---

## Finding 1 — a default-plan migration imports six names from the wrong entry point, so `migration:run` dies at link time on every clean install

**Claim.** `create_platform_plane_functions.stub` asks the root entry `@adonisjs-lasagna/sol` for six
names that only `@adonisjs-lasagna/sol/isolation` exports. The emitted migration is in the plan a bare
`node ace configure` publishes, so every clean install gets a file Node refuses to link, and
`migration:run` aborts part-way through sol's own plan.

**The sequence.**

1. Host runs `node ace configure @adonisjs-lasagna/sol` with no `--with`. `configure.ts:119-131`
   publishes `deriveDefaultMigrationPlan()`, which is six migrations.
2. Host runs `node ace migration:run`. Lucid's `MigrationSource` sorts the directory lexically
   (`node_modules/@adonisjs/lucid/build/src/utils/index.js:216`, `files.sort()`) and imports each file.
3. Migrations 1 to 4 load. Migration 5, `*_create_platform_plane_functions.ts`, is instantiated and
   ESM link fails: the root entry provides none of `renderPlatformPlaneObjects`,
   `renderPlatformFunctionGrants`, `seedDesignatedRoleSql`, `servingConnectionNames`, `sessionUserOf`,
   `SEEDED_DESIGNATION_REASON`.
4. The install is left half-migrated: the two chain tables and the session ledger exist, the plane
   functions do not, so `enable_rls_backoffice_isolation` and `create_audit_chain_append` never run.
   The shared plane has no engine backstop and `tenant_audit_logs` has no append route — the two
   things ISO-09's default install and WRM-11 exist to guarantee.

**The reproduction.** I published the plan into a host inside the worktree (so bare specifiers resolve
as they do in a real host) and did what the runner does, importing each emitted file in `files.sort()`
order:

```
$ node probe_migration_run.mjs
migration:run would load 7 file(s), in this order:

  0000000000000_create_tenants_table.ts  -> loaded
  1793914615695_create_tenant_audit_logs_table.ts  -> loaded
  1793914615698_create_worm_ledger_table.ts  -> loaded
  1793914615701_create_platform_session_ledger.ts  -> TypeError: Cannot read properties of undefined (reading 'booted')
  1793914615704_create_platform_plane_functions.ts  -> SyntaxError: The requested module '@adonisjs-lasagna/sol' does not provide an export named 'SEEDED_DESIGNATION_REASON'
  1793914615706_enable_rls_backoffice_isolation.ts  -> loaded
  1793914615708_create_audit_chain_append.ts  -> TypeError: Cannot read properties of undefined (reading 'booted')
```

The two `booted` TypeErrors are an artefact of my bare process (`@adonisjs/lucid/services/db` needs an
app); they do not occur in a real host. The `SyntaxError` is not an artefact: it is a **link-time**
failure, which is why it wins over the `booted` throw in the one file that would have had both.

Confirmed independently against the worktree's own build, both at runtime and by the compiler:

```
$ node -e "..."    # worktree build, not the junctioned reference tree
=== worktree build root entry ===        === worktree build isolation entry ===
getConfig                        true    renderPlatformPlaneObjects       true
renderPlatformPlaneObjects       false   renderPlatformFunctionGrants     true
renderPlatformFunctionGrants     false   seedDesignatedRoleSql            true
seedDesignatedRoleSql            false   servingConnectionNames           true
servingConnectionNames           false   sessionUserOf                    true
sessionUserOf                    false   SEEDED_DESIGNATION_REASON        true
SEEDED_DESIGNATION_REASON        false

$ node probe_typecheck_emitted.mjs
TS2305  .../create_platform_plane_functions.ts:5  Module '"@adonisjs-lasagna/sol"' has no exported member 'renderPlatformPlaneObjects'.
  ... and the same for the other five
```

The root barrel is five lines (`src/index.ts`: `config`, `configure`, `http_augmentations`,
`scoping`, `tenancy`) and reaches none of them. The sibling stub
`create_platform_session_ledger.stub:7` imports the same two of the six from
`@adonisjs-lasagna/sol/isolation` correctly, which is what the broken one should read.

**The guard half, which is the part inside my subject.** `783abe0` wrote
`scripts/check-stubs-render.mjs` for exactly this class — its own docblock says "a stub is the only
artefact here that reaches a host's database and is executed by nobody in this repository first" — and
it is green over this:

```
$ node scripts/check-stubs-render.mjs    # exit=0
packages/sol: 13 stub(s) rendered through the real stubs manager with the state configure.ts passes
check-stubs-render: every stub renders, and renders what it says
```

Its three rules are: does tempura render it, does a `${` survive inside a quoted literal, does the
output parse. **None of them resolves a module specifier**, so a stub naming the wrong entry is
invisible. I planted a bare backtick and an interpolation and both went red, so rules 1 and 2 are
live — the hole is the absent fourth question, not a dead rule. Nothing else covers it either: the
gate at `check-rls-scope-choke.mjs:835` and `plane_migration.spec.ts:8` both reach the renderer through
the **source path** `src/isolation/plane_migration.js`, never through a published entry name, and the
one spec that reads a stub off disk (`plane_migration.spec.ts:449`) reads
`create_platform_session_ledger.stub`, the one whose imports are right.

The control the briefing told me to look for in that harness is not there. Its last self-test case
prints "the real package is the last case and it runs below", but it is an `existsSync` on the stubs
directory and `selfTest()` returns before any `judge()` call, so `--self-test` never judges the real
package (16 cases, all reader-level). That is context for this finding, not a finding of its own.

**Verdict: `Confirmed`.** **Blocking.**

**File and line.** `packages/sol/stubs/migrations/create_platform_plane_functions.stub:6-14`. The fix
is to split the import the way the sibling stub does: `getConfig` from `@adonisjs-lasagna/sol`, the
other six from `@adonisjs-lasagna/sol/isolation`.

**Is it a repair of one of the twenty that did not take?** Not of a repair, of a *guard*. The import
block arrived in `036983a` (3-nov), before my subject range, so the defect is not authored by the nine.
But `783abe0` is in the subject, it edited this stub as 4-nov **finding 4**'s repair ("the five stubs"),
and it declared the stubs judged by a gate that cannot see this. So finding 4's class is still open.

---

## Finding 2 — the flag `783abe0` added so the session-ledger migration could run on a single-credential host is read at a spelling no host can set

**Claim.** `783abe0` fixed "a refusal with no flag" in `create_platform_session_ledger.stub` by giving
it `isolation.acknowledgeServingRoleOwnsAuditChain`. That flag is declared on `MultitenancyConfig` at
the **top level**, not inside `IsolationConfig`. So the only spelling the published types accept is the
one the migration does not read, and the only spelling the migration reads is one a host's
`config/multitenancy.ts` will not compile. On a single-credential host the migration therefore still
raises `EXCEPTION` and `migration:run` still fails — the repair did not take.

**The sequence.**

1. Host is single-credential: one database role, so the role running migrations *is* the serving role.
   The stub's own docblock names this as the state that made the migration unrunnable, and
   `20-execution.md`'s ordering 12 names it as the posture a host "that cannot arrange" the split sits
   in. It is also the shape of the frozen monorepo's example apps.
2. `node ace migration:run` reaches `*_create_platform_session_ledger.ts`. It loops over the observed
   serving roles and for each raises `${verb}` where
   `verb = acknowledged ? 'WARNING' : 'EXCEPTION'`, guarded by
   `pg_has_role(current_user, <role>, 'MEMBER') OR pg_has_role(<role>, current_user, 'MEMBER')`, which
   is trivially true when they are the same role.
3. `acknowledged` is `getConfig().isolation?.acknowledgeServingRoleOwnsAuditChain === true`.
4. The host reads sol's own instruction. ISO-15's boot refusal builds its advice from
   `runtime_role_verdict.ts:555` — "Set `acknowledgeServingRoleOwnsAuditChain`: true in
   config/multitenancy.ts" — and checks it at `runtime_role_verdict.ts:547` as `config[finding.flag]`,
   i.e. **top level**. The host sets it top level. The migration still refuses.
5. The host instead writes it where the migration reads it. `config/multitenancy.ts` no longer
   compiles, so `node ace build` fails on the file sol's own `configure` published.

**The reproduction.** Both spellings driven through sol's own `defineConfig`/`setConfig`/`getConfig`:

```
$ node probe_ack_flag.mjs
B. host sets it where ISO-15 boot refusal TELLS it to (top level)
  top level  getConfig().acknowledgeServingRoleOwnsAuditChain           = true
  migration  getConfig().isolation?.acknowledgeServingRoleOwnsAuditChain = undefined
  => the migration computes acknowledged = false

C. host sets it where the MIGRATION reads it (inside isolation)
  top level  getConfig().acknowledgeServingRoleOwnsAuditChain           = undefined
  migration  getConfig().isolation?.acknowledgeServingRoleOwnsAuditChain = true
  => the migration computes acknowledged = true
```

And case C is not writable by a host. Typechecking both spellings against the **published** types,
exactly as a host's config file is typechecked (the only other diagnostic is my own omission of
`cache.ttl`, identical in both files, so the comparison is clean):

```
$ node probe_ack_types.mjs
top_level.ts: 1 diagnostic(s)
   TS2741  Property 'ttl' is missing ...
under_isolation.ts: 2 diagnostic(s)
   TS2741  Property 'ttl' is missing ...
   TS2353  Object literal may only specify known properties, and 'acknowledgeServingRoleOwnsAuditChain' does not exist in type 'IsolationConfig'.
```

The declaration sites confirm it: `acknowledgeServingRoleOwnsAuditChain?: boolean` sits at
`packages/sol/src/types/config.ts:522`, inside `export interface MultitenancyConfig` (which opens at
line 427 and closes at 743) and beside `tenantHeaderKey`, `baseDomain` and `isolation?`.
`IsolationConfig` lives in a different file (`src/types/isolation_config.ts:10`) and declares only
`acknowledgeUnadjudicatedEngineVersion` (line 94) — which is why
`runtime_role_verdict.ts:538`'s `config.isolation?.acknowledgeUnadjudicatedEngineVersion` is right and
the stub's `config.isolation?.acknowledgeServingRoleOwnsAuditChain` is wrong.

The reason sol's own typecheck is green over this is that the reader is in a `.stub`, which no
TypeScript program in this repository compiles. That is the same blind spot as finding 1, and it is why
both survived `783abe0`'s own cadence.

**The one engine-dependent step.** That `RAISE EXCEPTION` inside a `DO` block aborts the statement, and
therefore the migration, is unambiguous PostgreSQL; I did not execute it. The query a reader can run
on a single-credential host, after `node ace configure`, is simply `node ace migration:run`, or
directly:

```sql
SELECT pg_has_role(current_user, current_user, 'MEMBER');  -- true, which is the branch taken
```

Everything upstream of that — which spelling the type admits, which spelling the migration reads, and
what each one evaluates to — is measured above.

**Verdict: `Confirmed`.** **Blocking.**

**File and line.** `packages/sol/stubs/migrations/create_platform_session_ledger.stub:113` (and the
two advice strings at `:117` and `:118`, which name the unreadable spelling to the operator). Either
the stub reads `getConfig().acknowledgeServingRoleOwnsAuditChain`, or the flag moves into
`IsolationConfig` and `runtime_role_verdict.ts:547` and `plane_row_scope.ts`'s
`AcknowledgementFlag` move with it. The second is the larger change, because `AcknowledgementFlag` is
`Extract<keyof MultitenancyConfig, 'acknowledge${string}'>` and two sibling flags
(`acknowledgeNoMembershipGate`, `acknowledgeNoBackofficeBackstop`) depend on that derivation.

**Is it a repair of one of the twenty that did not take?** Yes, and it is the clearest one. It is
`783abe0`'s own "fifth refusal of exactly that shape", the one its message says it fixed on the
precedent of the four the round of 2026-09-17 found. The flag it added is unreachable, so the refusal
is still a refusal with no flag, on a state a real host legitimately sits in.

---

## Finding 3 — ISO-05's applied-migration ledger probe selects a column `information_schema.tables` does not have, so the boot read fails on every PostgreSQL host

**Claim.** `readAppliedMigrations` asks `SELECT name FROM information_schema.tables`. That view has no
`name` column in any PostgreSQL version, so the read raises `42703`. It runs unconditionally at boot on
every PostgreSQL host, it is a driver error rather than an `IsolationConfigException`, so `43c9aa8`'s
`console` deferral does not catch it, and nothing on the path catches it either. The host can neither
serve nor run any `ace` command, `migration:run` and `backoffice:setup` included.

**The sequence.**

1. Any PostgreSQL host, any driver, any environment. `isolationWiring.boot` runs
   `assertIsolationPreconditions(protectedRelations)` at `isolation_wiring.ts:178`, unconditionally and
   with no `try`.
2. That choke calls `verifyRowScopeBackstop`, which at
   `verify_row_scope_backstop.ts:174-177` reads the ledger whenever `rowScopePlanes.length > 0`.
3. `rowScopePlanes` is non-empty on every PostgreSQL host. Measured off the drivers' own declarations:

```
$ node -e "..."
schema-pg        {"tenant":"schema","backoffice":"row-scope","central":"none"}
database-pg      {"tenant":"database","backoffice":"row-scope","central":"none"}
rowscope-pg      {"tenant":"row-scope","backoffice":"row-scope","central":"none"}
sqlite-memory    {"tenant":"none","backoffice":"none","central":"none"}
```

   The config stub sets no `isolation.driver`, so a clean install is `schema-pg`, whose `backoffice`
   plane is `row-scope`.
4. `readAppliedMigrations` issues
   `SELECT name FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'adonis_schema'`
   (`derive_protected_relations.ts:305-309`) and PostgreSQL raises `42703: column "name" does not
   exist`.
5. Nothing converts it. `refuseOrDefer` and the `console` exemption only cover
   `IsolationConfigException`, and the surrounding `try` at `verify_row_scope_backstop.ts:~200` wraps
   `assertRowScopeTablesDeclared` alone and re-throws anything that is not an
   `IsolationConfigException`. The provider's boot rejects.

**What makes this a copy-paste rather than a judgement call.** Twelve lines further down the same
function reads `SELECT name FROM "<schema>".adonis_schema` (line 317), which is correct — that table
does have a `name` column. Every other existence probe in sol writes `SELECT 1`, including the one that
probes this exact table:

```
packages/sol/src/health/unpublished/migration_state_check.ts:47-48
          `SELECT 1 FROM information_schema.tables
            WHERE table_schema = ? AND table_name = 'adonis_schema'`,
packages/sol/src/commands/tenant_secrets_reencrypt.ts:76
        `SELECT 1 FROM information_schema.tables WHERE table_schema = ? AND table_name = ?`,
packages/sol/src/lifecycle/tenant_healer.ts:89
      `SELECT 1 FROM information_schema.schemata WHERE schema_name = ?`,
```

`derive_protected_relations.ts:306` is the only one in the package that selects `name` from
`information_schema`.

The suite is green because every double in the repository pattern-matches the string and answers with
the author's own belief about it rather than with what an engine would do:

```
packages/sol/tests/@guarantees/isolation/unit/isolation_preconditions.spec.ts:82-83
          if (sql.includes('information_schema.tables')) {
            return { rows: applied.length > 0 ? [{ name: 'adonis_schema' }] : [] }
```

the same at `isolation_backstop_wiring.spec.ts:140`, `isolation_protected_set.spec.ts:407` and `:428`.
That is context, not the finding.

**The reproduction.** There is no PostgreSQL in this environment and no `pg` driver in
`node_modules`, so I could not execute the statement. **Not judged, needs an engine.** The query a
reader can run, against any PostgreSQL:

```sql
SELECT name FROM information_schema.tables
 WHERE table_schema = 'public' AND table_name = 'adonis_schema';
-- expected: ERROR  42703: column "name" does not exist
--           (compare: SELECT 1 FROM information_schema.tables WHERE ... -> works)
```

Or end to end: point a clean install at a PostgreSQL and run `node ace backoffice:setup`.

**Verdict: `Not judged`** on the engine's response, which is the only step I could not measure.
Everything else — that the path is unconditional, that it is reached on every PostgreSQL driver, that
the deferral does not cover it, and that it is the only read in the package written this way — is
measured above. **Blocking if confirmed**, and it would mean the boot cannot be reached at all, which
dominates findings 1 and 2.

**File and line.** `packages/sol/src/isolation/unpublished/derive_protected_relations.ts:306`. One
token: `name` becomes `1`, and `exists` is then driven by `.length > 0` as it already is.

**Is it a repair of one of the twenty that did not take?** No. It arrived in `4523f21` (2-nov, ISO-05),
before the subject range, and the 4-nov round did not raise it. It is finding 1's class, found by
walking the path rather than by checking the three that were already found.

---

## Finding 4 — two migrations `783abe0` wrote emit TypeScript a strict host will not compile, so a clean install's `node ace build` fails

**Claim.** Beyond finding 1's six link errors, `783abe0`'s two new serving-role reads emit code with
implicit `any` and a real type mismatch. A clean install cannot run `tsc`/`node ace build` over the
migrations sol published into it.

**The sequence.** `node ace configure`, then `node ace build` (or `npm run typecheck`) on a host with
`strict: true`, which is what the AdonisJS app template and this repository's own root `tsconfig.json`
both set.

**The reproduction.** Every stub published into a host inside the worktree and typechecked at this
repository's own strictness (`strict`, `experimentalDecorators`, `esModuleInterop`,
`useUnknownInCatchVariables: false`, from `tsconfig.json` at the worktree root):

```
$ node probe_typecheck_emitted.mjs
published 13 stub(s), 13 emitted .ts file(s)

10 diagnostic(s) in the emitted files:

TS2345  database/migrations/..._create_audit_chain_append.ts:73  Argument of type 'unknown[]' is not assignable to parameter of type 'readonly string[]'.   Type 'unknown' is not assignable to type 'string'.
TS2305  database/migrations/..._create_platform_plane_functions.ts:5-10   (finding 1, six of them)
TS7006  database/migrations/..._create_platform_session_ledger.ts:70  Parameter 'role' implicitly has an 'any' type.
TS7006  database/migrations/..._create_platform_session_ledger.ts:72  Parameter 'role' implicitly has an 'any' type.
TS2339  database/migrations/..._create_platform_session_ledger.ts:110  Property 'acknowledgeServingRoleOwnsAuditChain' does not exist on type 'ResolvedIsolationConfig'.
```

The cause in both stubs is an untyped `Set`, which `783abe0` introduced:

```
$ git show 783abe0 -- packages/sol/stubs/migrations/create_platform_session_ledger.stub | grep '^+'
168:+    const servingRoles = new Set()
176:+    const asLiteral = (role) => `'${String(role).replace(/'/g, "''")}'`
```

`new Set()` with no argument is `Set<unknown>`, so `asLiteral`/`asIdent`'s `role` is implicitly `any`
and `[...observed]` in `create_audit_chain_append.stub:76` is `unknown[]` against
`renderAuditChainInstall(runtimeRoles: readonly string[])`
(`src/audit/audit_chain_install.ts:53`). `create_audit_chain_append.stub` is new in `783abe0`
(`git log --diff-filter=A` names only that commit).

`migration:run` itself transpiles rather than typechecks, so this does not add a runtime failure on top
of findings 1 and 2 — but `node ace build` is how an AdonisJS app is deployed, and it fails on files
the host did not write.

**Verdict: `Confirmed`.** **Blocking**, in the narrower sense that a clean install cannot build; it is
not a safety defect.

**File and line.** `packages/sol/stubs/migrations/create_platform_session_ledger.stub:68`
(`const servingRoles = new Set()`) and `create_audit_chain_append.stub`'s equivalent `observed` set.
`new Set<string>()` in both closes the TS7006 and TS2345; the TS2339 is finding 2.

**Is it a repair of one of the twenty that did not take?** It is collateral of `783abe0`'s repair of
finding 1's class, authored by the subject commit itself.

---

## Retracted

Nine arguments I built and abandoned. The second one is the one worth reading.

1. **"The default plan's order rests on `Date.now()` and can tie."** The plan loop at
   `configure.ts:119-131` is the one publish path in `configure.ts` that never calls
   `finalizeNewMigrations`, so unlike the `selectedCore` branch (line 305-309) its order is not sealed
   into the timestamps — and `default_migration_plan.ts`'s own comment claims it is
   ("`finalizeNewMigrations` seals this sequence into the timestamps"). A full tie would sort
   `create_audit_chain_append` first, before the table it grants on. **Killed by measurement:**
   `Date.now()` has 1 ms granularity on this machine (200 distinct ticks in 200 ms) and each
   `stub.generate` takes 3-4 ms, so the order came out right:
   `ORDER PRESERVED: true`, with stamps `...688, 691, 695, 698, 701, 705`. I could not produce a tie
   and will not report a defect I could not reproduce. It is latent fragility on faster I/O, and the
   cheap repair is to call `finalizeNewMigrations` on this path as the other one does.
2. **"Rule 8 of the choke gate is dead."** I planted the exact mutation `783abe0`'s comment says rule 8
   now catches — `void registerRelationScopeHooksFromRegistry` at `isolation_wiring.ts:177` — and the
   gate exited 0. **That was my error:** I ran `check-rls-scope-choke.mjs`; rules 7 and 8 live in
   `check-rls-probe-choke.mjs`. Against the right gate the plant goes red with the right message
   ("calls registerRelationScopeHooksFromRegistry 0 time(s) and ISO-12 asks for exactly one"), exit 1,
   and green when restored. Rule 8 bites.
3. **"`AuditChainSubject`'s set difference admits `TRIGGER` in silence."** Measured correct.
   `TABLE_PRIVILEGE_CANDIDATES` (`engine_baselines.ts:80`) carries `TRIGGER`, the probe cross-joins the
   trialled vocabulary against `subject.ledger`, and the chain half filters with
   `!CHAIN_TABLE_EXPECTED_PRIVILEGES.includes(row.privilege)` where that constant is `['SELECT']` only
   (`runtime_role_verdict.ts:~249`). So `TRIGGER` held on a chain table is a finding. The third bucket
   is also real: an unclassifiable row is pushed with `flag: undefined`, so it refuses with no flag.
4. **"`test` has been exempted from the boot refusals, which would leave sol's negative specs passing
   while asserting nothing."** Measured: `deferRefusalsToDoctorIn` returns true for `console` and false
   for `web`, `test`, `repl` and `unknown`. `test` still refuses.
5. **"No migration creates the `backoffice` schema, so `create_tenants_table` fails at `3F000`."**
   `backoffice:setup` does `CREATE SCHEMA IF NOT EXISTS` at
   `src/commands/setup_backoffice.ts:21`. It is a documented prerequisite step, not a gap. (Note for
   whoever triages finding 3: that command is an `ace` command, so it boots the provider and finding 3
   would block it too, which is why finding 3 dominates.)
6. **"The policies name the plane check function in the wrong schema, so `CREATE POLICY` fails at
   `42883` on the default host where central is `public` and backoffice is `backoffice`."** My probe
   had `renderPoliciesFor`'s second and third arguments inverted. With the real order
   (`backofficeSchema`, `centralSchema`) it emits
   `ALTER TABLE "backoffice"."tenant_audit_logs"` and
   `USING ((SELECT "public"."sol_platform_read_allowed"(...)))`, which is coherent.
7. **"The plan's order is wrong in the reverse direction: something early names something created
   late."** I derived every edge from the SQL the stubs and the renderers actually emit rather than from
   the plan's comment or its spec, and checked both directions: the plane functions name
   `sol_platform_sessions` and `sol_platform_session_closures` (so the ledger must precede them, and it
   does), the policies name `sol_platform_read_allowed` and `ALTER TABLE` the chain relation (so both
   must precede them, and both do), and no step names an object a later step creates. The order the
   plan carries is right.
8. **"The emitted tenant model does not compile (TS1206, decorators are not valid here, ten times)."**
   My compiler options omitted `experimentalDecorators`, which this repository's root `tsconfig.json`
   sets. With it the ten diagnostics vanish and the emitted count drops from 20 to 10.
9. **"The stub harness's rules do not bite."** Planted a bare backtick and an interpolation into
   `create_worm_ledger_table.stub`; the gate went red both times (exit 1, with the right message) and
   green on restore. Rules 1 and 2 are live. The hole in that harness is the question it never asks
   (does the import resolve), which is folded into finding 1 rather than reported on its own.

---

## What I planted, and the state of the worktree

Every plant was reverted and `git status --porcelain -- packages/sol scripts design` reports no
modified tracked file; `npm run check` is back at exit 0, 24 guards, 1 red by declared debt.

- `packages/sol/stubs/migrations/create_worm_ledger_table.stub` — a bare backtick, then an
  interpolation in single quotes (retracted item 9). Restored.
- `packages/sol/src/boot/isolation_wiring.ts:177` — `registerRelationScopeHooksFromRegistry()` replaced
  with `void registerRelationScopeHooksFromRegistry` (retracted item 2). Restored.

Probes I left in the worktree, all untracked and none imported by anything in the package:
`probe_migration_run.mjs`, `probe_stub_imports.mjs`, `probe_typecheck_emitted.mjs`,
`probe_ack_flag.mjs`, `probe_ack_types.mjs`, `probe_plan_edges.mjs`, plus the scratch hosts
`_probe_tc/` and `_probe_ack/` and the captures `_suite_baseline.txt` and `_check.txt`.
I did not run any command with `C:\LASAGNA` as its working directory and wrote nothing there; note for
the record that `node_modules/@adonisjs-lasagna/sol` in this worktree junctions to
`C:\LASAGNA\packages\sol`, which is why finding 1's export measurement was re-taken against
`packages/sol/build/` in the worktree itself.

I used none of `git checkout`, `git restore`, `git stash`, `git reset` or `git clean`; the two source
restorations were `cp` from copies I made first.
