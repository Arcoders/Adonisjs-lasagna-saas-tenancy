# LENS 2 — the engine backstop and the catalog reads (ISO-05 to ISO-10, ISO-14, ISO-16, ISO-17)

**6 findings, 3 blocking.** I ran `npm run build:all` (exit 0), `npm run typecheck` (exit 0),
`npm test` (541 tests, 536 passed, 5 failed, the declared floor), `node scripts/check.mjs` (exit 0,
22 guards), every in-scope gate and every in-scope gate's `--self-test` (all exit 0), and I planted
four mutations in my worktree: three were killed, one left every gate and the whole suite green.

Baseline measured in the worktree at `9052ed9`:

```
BUILD=0
TYPECHECK=0
CHECK=0
check: OK - 22 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada. 62 en espera ...
TEST=1
sol test harness: 541 tests, 536 passed, 5 failed.
```

Environment note so nothing below is misread: in this worktree `npm run` resolves a **different**
Node from the shell (`npm exec -- node -v` is `v24.1.0`, `node -v` is `v24.15.0`), so `npm run check`
exits 2 with `this script needs Node >= 24.2.0, where import.meta.main exists. This is v24.1.0.`
That is the wave-2 Node-floor refusal working exactly as designed against my shim, not a defect in
the tree; I ran the register as `node scripts/check.mjs` instead. **There is no PostgreSQL here and
I could not start one.** Every claim below says what it rests on.

Gates and self-tests, measured:

```
check-tenant-keys                EXIT=0   ISO-17's body carried, 16 finding kind(s), 2 refusing, 0 violation(s)
check-rls-scope-choke            EXIT=0   ISO-09's mint count and ISO-13's four subjects hold over 1 package(s)
check-rls-probe-choke            EXIT=0   1 call(s) of assertIsolationPreconditions over 376 module(s)
check-rls-catalog-projection     EXIT=0   8 declared catalog field(s) over 376 module(s)
check-no-hardcoded-backoffice    EXIT=0   445 file(s), 433 compiled and 12 shipped asset(s)
check-mutant-campaigns           EXIT=0   15 campaign(s), 15 dry run(s), 0 violation(s)
check-tenant-keys --self-test              19 case(s), 0 failure(s)
check-rls-scope-choke --self-test          67 case(s), 0 failure(s)
check-rls-probe-choke --self-test          60 case(s), 0 failure(s)
check-rls-catalog-projection --self-test   35 case(s), 0 failure(s)
check-no-hardcoded-backoffice --self-test  55 case(s), 0 failure(s)
```

Findings 1, 2 and 3 are three faces of one root cause, kept apart because their repairs and their
blast radii differ: **nothing in `packages/sol/src` reads the application environment, so every
boot-phase isolation refusal fires inside the `ace` commands that are the only documented way to
repair it.** `grep -rn "getEnvironment" packages/sol/src` returns exactly one hit,
`src/boot/scheduler_wiring.ts:28`; the control grep for a symbol I know exists,
`grep -rn "assertIsolationPreconditions" packages/sol/src`, returns the choke's four hits, so the
search works. The framework half is in `node_modules/@adonisjs/core/build/main-B2M1tZ4I.js:69-74`:

```js
kernel.loading(async (metaData) => {
  if (metaData.options.startApp && !app.isReady) {
    if (metaData.commandName === "repl") app.setEnvironment("repl");
    await app.boot();
    await app.start(() => {});
  }
});
```

Every migration command declares that flag (`@adonisjs/lucid/build/commands/migration/run.js:26`,
`rollback.js:26`, `fresh.js:24`, `reset.js:24`, `refresh.js:24`, `db_wipe.js:20`, `status.js:25`), as
does sol's own doctor (`packages/sol/src/commands/tenant_doctor.ts:27`). `isolationWiring.boot()`
awaits the choke unconditionally (`packages/sol/src/boot/isolation_wiring.ts:113`), so a refusal
there takes `migration:run`, `migration:rollback`, `migration:status` and `node ace tenant:doctor`
down with the serving process.

---

## 1. A bare sol install cannot boot once its own default migrations are applied, and no flag reaches that refusal

**Claim.** On the headline topology (`schema-pg`, ISO-09's default install), a host that applied
exactly the migrations `node ace configure` published and declares no per-tenant shared-plane model
is refused a boot by `assertRowScopeTablesDeclared`, with no acknowledgement flag that reaches that
branch, and both repairs the refusal names are unreachable from the state it leaves the host in.

**The sequence.**

1. `npm i @adonisjs-lasagna/sol && node ace configure @adonisjs-lasagna/sol`, no `--with`.
   `packages/sol/src/configure.ts:119-131` publishes `deriveDefaultMigrationPlan()`
   unconditionally: `enable_rls_backoffice_isolation`, `create_platform_session_ledger`,
   `create_platform_plane_functions`, plus `create_tenants_table` above it. Nothing else, because the
   non-interactive path publishes no satellite, so `create_tenant_audit_logs_table` is not in the plan.
2. The host has no per-tenant shared-plane model yet, and sol ships none of its own. `TenantAuditLog`
   extends `BackofficeBaseModel`, which writes `static plane = 'backoffice'`
   (`packages/sol/src/models/backoffice_base_model.ts:12`) and no `scope`, and no module in
   `packages/sol/src` calls `registerModel`. The shipped `Tenant` stub is also `BackofficeBaseModel`
   with no `scope`.
3. `enable_rls_backoffice_isolation` runs. Its `up()` wraps each of its eight hardcoded table names in
   `DO $$ BEGIN IF to_regclass(...) IS NOT NULL THEN ... END IF; END $$`
   (`packages/sol/stubs/migrations/enable_rls_backoffice_isolation.stub:57-75`), so with none of those
   satellite tables installed it touches nothing and still records its row in `adonis_schema`.
4. Next boot. `rowScopePlanesOf(schema-pg.protection)` is `['backoffice']`
   (`packages/sol/src/isolation/unpublished/schema_pg_driver.ts:37`), the ledger carries the migration,
   so `armedPlanes = ['backoffice']` and `relations = []`.
   `verify_row_scope_backstop.ts:145` calls `assertRowScopeTablesDeclared([], ['backoffice'])`, which
   throws.
5. The refusal offers two repairs. "Declare the per-tenant models on this plane" is not available to a
   host that has none yet. "Roll back the migration so the plane is honestly unarmed" is
   `node ace migration:rollback`, which declares `startApp: true` and is refused by this same boot.
6. `acknowledgeNoBackofficeBackstop` does not help. `armedPlanes` is computed from the ledger alone
   (`verify_row_scope_backstop.ts:134-141`); the flag is read only in the `unarmedPlanes` loop at
   `:210-249`, which this host never enters.

**The reproduction.** `lens2/probe2.ts` in my worktree drives the real `verifyRowScopeBackstop` with
the real `SchemaPgDriver`, the real `answerIso15` host fixture, an applied backoffice migration and an
empty model set:

```
TenantAuditLog.table   = "tenant_audit_logs"
TenantAuditLog.plane   = "backoffice"
TenantAuditLog.scope   = undefined
derived from it        = []

### applied backstop, zero per-tenant models (no flags)
THREW: IsolationConfigException
The "backoffice" isolation plane is walled by row-level security and derives no relation to protect.
The active driver declares backstop "row-scope" for it and the migration
"enable_rls_backoffice_isolation" is in the applied-migration ledger, so the policies exist and no
model declares a relation behind them. ... Declare the per-tenant models on this plane (ISO-01's
`static plane` and `static scope`, and `registerModel`), or roll back the
"enable_rls_backoffice_isolation" migration so the plane is honestly unarmed.

### applied backstop, zero per-tenant models (acknowledgeNoBackofficeBackstop: true)
THREW: IsolationConfigException
[byte-identical message]
```

**Why nobody saw it.** The function's own docblock states the opposite of what this tree does: "It is
kept as a TOTAL read over the derivation with an empty subject today, written here as defence in depth
rather than as a control anybody relies on, and it becomes reachable again the day a decision moves
those two relations off the shared plane" (`packages/sol/src/isolation/rls_boot_probe.ts:678-690`).
That rests on the correction of 2026-09-16 at `design/sol-build/06-isolation.md:762`, which says
WRM-11 keeps `tenant_audit_logs` and `worm_ledger` on the shared plane as per-tenant relations sol
owns, "so a fresh host's derived set carries two relations from its first boot and is not empty". In
this tree neither relation is declared per-tenant, neither is registered, and there is no model for
`worm_ledger` at all. The premise is false, so the branch is reachable on the first boot of every bare
install rather than unreachable.

**Verdict: Confirmed.** Nothing in this finding depends on what PostgreSQL does.

**Blocking.** It is the install path of the package's own headline topology.

**File and line.** `packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts:145`; the
refusal at `packages/sol/src/isolation/rls_boot_probe.ts:691-713`; the false premise at
`packages/sol/src/audit/tenant_audit_log.ts:15` and
`packages/sol/src/models/backoffice_base_model.ts:12`.

---

## 2. ISO-17's refusal has neither of the two properties the design's own closing round added to stop it being a deadlock

**Claim.** `isolation.acknowledgeUnkeyedTenantReferences` does not exist anywhere in the package, and
the refusal is raised in every process including `ace`. A fleet holding one unkeyed cross-tenant
foreign key therefore cannot boot, cannot migrate, and cannot run the doctor that was meant to report
the finding instead of refusing.

**The sequence.** A production `schema-pg` host, sol upgraded to `9052ed9`, with per-tenant
shared-plane models and one ordinary single-column foreign key between two of them whose tenant
columns are both `NOT NULL` — the shape of nearly every foreign key anybody writes.

1. Boot reaches `verify_row_scope_backstop.ts:300-348`. `probeTenantKeys` returns one
   `reference-without-tenant` row, `deriveReferenceFindings` types it, `REFERENCE_FINDING_KINDS` marks
   it `refuses: true`, and the throw at `:334` fires.
2. The refusal's own text prescribes the repair: `ADD CONSTRAINT ... NOT VALID`, then `VALIDATE`, then
   drop the old reference. Applying it is a migration, so `node ace migration:run`, which boots the
   application first and hits the same refusal.
3. There is no flag. `grep -rn "acknowledgeUnkeyedTenantReferences" packages/sol/` returns nothing,
   while the control grep `grep -rln "acknowledgeUnadjudicatedEngineVersion" packages/sol/src` returns
   three files, so the search works. The design names the flag in four places:
   `06-isolation.md:2876`, `06-isolation.md:3699`, `11-config-boot.md:137` and
   `DECISION-2026-09-18-referential-integrity.md:288`. It is in no ledger: the only ISO-17 row in
   `anchor-debt.json` is its `spec` anchor, and `invariant-debt.json` has no ISO-17 field gap.
4. `node ace tenant:doctor`, which `06-isolation.md:2874` offers as the place where "the operator sees
   them in the process that can act on them", declares `startApp: true`
   (`packages/sol/src/commands/tenant_doctor.ts:27`) and is refused too. Of sol's 29 commands only
   `lasagna:health-check` and `tenant:satellite:remove` declare `startApp: false`.
5. What is left is a hand-written `psql` session, commenting the provider out of `adonisrc.ts` and
   redeploying, or rolling sol back.

The design states this is precisely the failure it closed: "**Its own closing round then added the two
things that make the refusal survivable**, after measuring that without them it is a deadlock: it is
not raised in a process that does not serve, because AdonisJS boots the application before it runs a
migration and the refusal would otherwise fire inside the command that repairs it; and it carries
`isolation.acknowledgeUnkeyedTenantReferences`" (`design/sol-build/06-isolation.md:3695-3700`).
Neither landed.

**The reproduction.** `lens2/probe1.ts`, cases C and D. Case D sets every acknowledgement flag the
package has plus the one the design names, and the refusal is identical:

```
### C: migrated schema-pg host with one unkeyed reference
THREW: IsolationConfigException
Refusing to boot: the engine resolves a reference between two per-tenant relations without consulting
any policy in 06-isolation.md, so these constraints cross the tenant boundary.
  - [reference-without-tenant] fixture_orders_invoice_id_fkey: a foreign key between two per-tenant
    relations that does not carry and pair the tenant column ...

### D: case C with every acknowledgement flag sol has, set to true
THREW: IsolationConfigException
[byte-identical]
```

The `ace` half is read off the framework rather than run: `migration/run.js:26` and
`main-B2M1tZ4I.js:69-74`, both quoted above.

**Verdict: Confirmed.** The absent flag and the refusal are reproduced engine-free. Whether a given
host's catalog produces the row is *not judged, needs an engine*; the query is
`TENANT_KEY_DERIVATION_SQL` at `packages/sol/src/isolation/rls_boot_probe.ts:1050`, issued as
`rawQuery(TENANT_KEY_DERIVATION_SQL, [schema, relations, tenantColumns, tenantNulls])`, and the
refusing arm is the first `SELECT DISTINCT 'reference-without-tenant' AS finding, obj FROM fk` inside
it.

**Blocking.** ISO-17 is declared breaking, and the hosts it breaks are exactly the ones that cannot
repair it.

**File and line.** `packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts:329-348` (no
flag read, no environment condition) and `packages/sol/src/boot/isolation_wiring.ts:113` (the choke is
awaited in `boot` with no environment read).

---

## 3. The two ISO-09 refusals whose printed repair is `node ace migration:run` fire inside that command

**Claim.** Two refusals in the same function tell the operator to run `node ace migration:run`, and
running it reaches the same refusal. One is on the first-install path, the other on the upgrade path
of a host that already had the backoffice backstop.

**Sequence A, first install.** The host of finding 1 at step 1, before any migration has run.
`adonis_schema` does not exist, so `readAppliedMigrations` returns the empty set, `armedPlanes` is
empty, `unarmedPlanes` is `['backoffice']`, and the throw at
`verify_row_scope_backstop.ts:242` fires:

```
### A: fresh schema-pg host, empty ledger, no models
THREW: IsolationConfigException
The "backoffice" isolation plane is walled by row-level security under the active driver, and the
"enable_rls_backoffice_isolation" migration is not in the applied-migration ledger. ... Run the
"enable_rls_backoffice_isolation" migration (node ace migration:run), or, if this deployment
deliberately runs without the engine backstop on this plane, set acknowledgeNoBackofficeBackstop:
true in config/multitenancy.ts.
```

The first instruction cannot be followed. The second can, and is a written declaration that this
deployment "deliberately runs without the engine backstop", which a host that has simply not migrated
yet does not mean. No text anywhere describes the set-flag, migrate, unset-flag dance that is the real
install procedure, and finding 1 shows that unsetting it afterwards does not get the host booted
either. Measured with the flag set (`lens2/probe1.ts` case B): `NO THROW, armed=[], unarmed=["backoffice"]`
plus one warning.

**Sequence B, upgrade.** A host from the pre-`036983a` world: it applied `enable_rls_backoffice_isolation`
under the old `--with=rls-backoffice` opt-in and has per-tenant shared-plane models, so the plane is
armed and non-empty. It upgrades sol and has not yet run the new `create_platform_plane_functions`
migration, which only this version's configure publishes. `verify_row_scope_backstop.ts:265-278`
reaches `assertPlaneFunctionsAgree`, whose first loop throws at
`packages/sol/src/isolation/rls_boot_probe.ts:1422-1427` with
`Run the "create_platform_plane_functions" migration (node ace migration:run)`. Same lock: the
migration that creates the six functions cannot run while their absence refuses the boot.

**Verdict: Confirmed** for sequence A, reproduced above. **Confirmed by construction** for sequence B:
the throw is unconditional on an absent function and the command it names is the one that is refused.
I did not build a fixture whose plane-function read answers empty while its catalog read answers
protected, so the *ordering* of sequence B against the other refusals on one host is not judged; each
refusal individually is.

**Blocking.** Sequence A is on every first install; sequence B is on the upgrade path of exactly the
hosts that adopted the backstop early.

**File and line.** `packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts:242` and
`packages/sol/src/isolation/rls_boot_probe.ts:1422`.

---

## 4. ISO-16's privilege-trial count is not compared on any major it was written for, and the report tells the host the other comparisons ran

**Claim.** The privilege-count comparison, which ISO-16 adds precisely so that "a major that adds a
privilege is a difference this invariant reports rather than a silence", sits inside
`if (adjudication.adjudicated)` and so runs on PostgreSQL 17 alone, where it is a no-op. On every other
major it does not run, it is not a member of `PER_MAJOR_AXES`, so it is absent from the "did not
compare" lines, and the flag line states that "The other axes of ISO-15's layer two compare against
sets that are not per-major and ran normally".

**The sequence.** A host on PostgreSQL 16, 15, 14 or 18 with
`isolation.acknowledgeUnadjudicatedEngineVersion: true`, which is the only posture sol offers off 17.
`probeRuntimeRoleShape` derives the privilege vocabulary by trial, one statement per candidate, and
`packages/sol/src/isolation/rls_boot_probe.ts:905-912` swallows **every** error, not only `22023`:

```ts
for (const candidate of TABLE_PRIVILEGE_CANDIDATES) {
  try {
    await rows(TABLE_PRIVILEGE_TRIAL_SQL, [candidate])
    tablePrivilegesAccepted.push(candidate)
  } catch {
    // The name is one this engine does not know. ...
  }
}
```

That vocabulary is `$4` of layer one's statement, so it is what
`ledgerPrivilegesTheConnectionHolds` is derived over. A name dropped for any reason — a statement
timeout, a reset connection, an engine that refuses to answer about a name it does know — is a
privilege layer one never asks whether the serving role holds on SCP-05's session ledger, which is the
fact ISO-15's layer one calls out as reaching a ten-year session by direct `INSERT`. On 17 the count
comparison catches that and refuses. Off 17 it is silent, and the report says the opposite.

**The reproduction.** `lens2/probe3.ts` drives the decider directly with a clean layer one, the
recorded axis sets, the flag set, and the trial having kept 3 of 8 names:

```
recorded majors: 17
PG 14.12: num=140012 major=14 adjudicated=false
PG 15.7: num=150007 major=15 adjudicated=false
PG 16.3: num=160003 major=16 adjudicated=false
PG 17.3: num=170003 major=17 adjudicated=true
PG 18.0: num=180000 major=18 adjudicated=false
PG 9.6.3: num=90603 major=9 adjudicated=false

### PG 16.3 / trial lost five names (3)
  findings: 0 []
  lines: [
  '- [ISO-16] axis1 ... did not compare, because sol records no baseline for PostgreSQL major 16.',
  '- [ISO-16] axis3 ... did not compare, because sol records no baseline for PostgreSQL major 16.',
  '- [ISO-16] isolation.acknowledgeUnadjudicatedEngineVersion is set, which is why those 2 axes are
     silent on this host. sol read server_version_num 160003. The other axes o...'
]

### PG 17.3 / trial lost five names (3)
  findings: 1 ['the engine accepted 3 of the 8 table privilege names sol tries (SELECT, INSERT, ...']
  lines: THREW: Refusing to boot: ... - [layer two] the engine accepted 3 of the ...
```

The same facts refuse on 17 and produce zero findings plus a clean three-line report on 16, and the
truncated third line's continuation (`runtime_role_verdict.ts:383-387`) is the sentence claiming
everything else ran normally.

I also checked the rest of the major adjudication and it is sound and fails closed. The version parse
is `Number(version?.server_version_num)` behind an `Number.isInteger(...) && > 0` refusal
(`rls_boot_probe.ts:887-897`), so an absent or unparseable `server_version_num` — a fork, a trimmed
catalog, a provider that answers nothing — refuses rather than adjudicating against an invented
number; `majorOf(90603)` is 9, unadjudicated; majors 14, 15, 16 and 18 are unadjudicated and refuse
without the flag. Whether a particular Aurora or CockroachDB build answers `server_version_num` at all
is **not judged, needs an engine**: the query is `SELECT current_setting('server_version_num')`.

**Verdict: Confirmed** for the asymmetry and for the report's wording. The probability of a name being
dropped by something other than `22023` is **not judged, needs an engine**.

**Not blocking.** It degrades an already-declared weaker posture and needs a second event to bite.

**File and line.** `packages/sol/src/isolation/unpublished/runtime_role_verdict.ts:302` (the comparison
inside the adjudicated branch), `:373-387` (`engineAdjudicationLines` omits it from the silence list),
`packages/sol/src/isolation/rls_boot_probe.ts:909` (the bare `catch`).

---

## 5. ISO-06's choke gate stays green, and the whole register and suite with it, over a derived subject narrowed one relation at a time

**Claim.** `check-rls-probe-choke.mjs` reads the choke's position and its sole argument, and refuses a
conditional, a filter and a ternary there. It does not read the **derivation's** arguments, so the
pre-ISO-05 behaviour can be restored inside `deriveScopedRelations(...)` with every gate green: the
relation is then absent from ISO-05's derived set, from ISO-06's probe, from ISO-07's completeness
answer and from ISO-17's subject, all at once.

**The plant.** I changed one argument at `packages/sol/src/boot/isolation_wiring.ts:92-96`:

```ts
const protectedRelations = deriveScopedRelations(
  registeredModels().filter((m) => (m as { table?: unknown }).table !== 'tenant_invoices'),
  drivers.active().protection,
  config.isolation?.rowScopeColumn ?? 'tenant_id'
)
```

The call to `assertIsolationPreconditions` is untouched: unconditional, singular, top-level in `boot`,
handed the bare identifier bound to a direct call of `deriveScopedRelations`, which is all
`derivedBindingsOf` (`scripts/check-rls-probe-choke.mjs:295-313`) looks at.

**The reproduction.**

```
planted: one relation removed from ISO-05 subject at the derivation argument
probe-choke EXIT=0
... : 1 call(s) of assertIsolationPreconditions over 376 module(s), 19 entry barrel(s) ...
check-rls-probe-choke: ISO-06's choke holds over 1 package(s)

BUILD=0
CHECK=0
check: OK - 22 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada. ...
TEST=1
sol test harness: 541 tests, 536 passed, 5 failed.
```

The full 22-guard register and the suite at its exact floor, with the subject one relation short.
`assertRowScopeTablesDeclared` does not notice because the other relations are still there. The gate's
own docblock states the closed set of bypasses as "a second argument, a conditional, a filter, a ..."
in the choke's argument (`scripts/check-rls-probe-choke.mjs:41`); the derivation's own argument list is
outside it. The only thing that would see the narrowing is the `guard.rls_protected_set` count, which
is a metric a human reads rather than a control.

I restored the file afterwards; `git diff --stat` in the worktree is now empty.

**Verdict: Confirmed.** This is the briefing's exception case: the guard is green while the thing it
exists to catch is present in the tree.

**Not blocking** on its own, since somebody has to write that line. I report it because the choke is
the mechanism the whole of ISO-06 rests on and its stated reach is wider than its measured reach.

**File and line.** `scripts/check-rls-probe-choke.mjs:295` (`derivedBindingsOf` accepts any arguments
to the derivation) and `:459`, `:468` (rule 3 judges only the choke's own argument).

---

## 6. Every schema-qualified name in ISO-15's and ISO-17's statements is resolved as an unquoted identifier, while sol admits mixed-case schema and relation names

**Claim.** `assertSafeIdentifier` admits `/^[a-zA-Z0-9_-]{1,63}$/`
(`packages/sol/src/sdk/guarded_identifier.ts:53` through `isSafeIdentifier`), so
`backofficeSchemaName: 'Backoffice'` and `static table = 'TaxRates'` are legal sol configuration.
Everywhere else in the package those names are interpolated **quoted**, so they work. In ISO-15's and
ISO-17's statements they are cast to `regnamespace` or handed to `to_regclass` **unquoted**, which
PostgreSQL downcases, so the two newest catalog reads resolve different objects from every other read
in the package.

**The sequence.** A `schema-pg` host that set `backofficeSchemaName: 'Backoffice'`. `backofficeTable()`
renders `"Backoffice"."tenant_audit_logs"`, so the migration creates its policies there and ISO-05's
`CATALOG_SQL` finds them, because that one compares `n.nspname = ?` as text. Then:

- `RUNTIME_ROLE_SQL` binds the plane schemas as `$2::regnamespace[]`
  (`packages/sol/src/isolation/rls_boot_probe.ts:786`, `:790`, `:794`). `regnamespacein` parses an
  unquoted identifier, downcases it, and raises when the schema does not exist, so layer one's read
  aborts and the boot dies on a raw `3F000` rather than on a refusal anybody can read. That read runs
  on every PostgreSQL host.
- `TENANT_KEY_DERIVATION_SQL` has the same cast at `:1075` and, at `:1056`, resolves each declared
  relation with `to_regclass($1 || '.' || relname)`, which downcases both halves. A relation declared
  `static table = 'TaxRates'` resolves to `NULL` and is reported as `declared-relation-missing`, a
  warning and not a refusal, while ISO-05's probe reports the same relation fully protected. ISO-17
  then asks nothing about that relation's references and the boot proceeds.

**Verdict: Not judged, needs an engine.** The reasoning is PostgreSQL's identifier handling and I have
no cluster. Four statements settle it:

```sql
CREATE SCHEMA "Backoffice";
SELECT 'Backoffice'::regnamespace;                          -- expect ERROR 3F000, schema "backoffice" does not exist
CREATE TABLE "Backoffice"."TaxRates"(id int, tenant_id text NOT NULL);
SELECT to_regclass('Backoffice' || '.' || 'TaxRates');      -- expect NULL
SELECT to_regclass('"Backoffice"' || '.' || '"TaxRates"');  -- expect the oid, which is the repair
```

What I did measure engine-free: the admitted character class above; that
`grep -rn "toLowerCase" packages/sol/src/isolation packages/sol/src/boot` returns nothing, so no code
folds the case before the read; and that the shipped stub's defaults are lowercase
(`packages/sol/stubs/config/multitenancy.stub:9`, `:11`), so this is off the default path.

**Not blocking** while it is not judged. It is fail-closed in the ISO-15 direction, a dead boot, and
fail-open in the ISO-17 direction, a relation silently out of the subject.

**File and line.** `packages/sol/src/isolation/rls_boot_probe.ts:786`, `:1056`, `:1075`.

---

# Retracted

Six arguments I built and then killed by measuring them.

1. **"The two layer-one acknowledgement flags are read off the wrong level of the config, so neither
   works."** `runtime_role_verdict.ts:428` reads `config[finding.flag]` at the top level while
   `acknowledgeUnadjudicatedEngineVersion` is read as `config.isolation?....` eleven lines above.
   Killed by `packages/sol/src/types/config.ts:546` and `:573`: `acknowledgeNoBackofficeBackstop` and
   `acknowledgeServingRoleOwnsAuditChain` really are top-level fields, and
   `types/isolation_config.ts:94` really does carry the engine flag under `isolation`. The code is
   right and the asymmetry is deliberate.

2. **"ISO-17's refusal has no witness, so the invariant refuses nothing."** Planted
   `const refused = findings.filter((finding) => finding.refuses && false)` at
   `verify_row_scope_backstop.ts:329`. The suite went from 5 to 6 failures and named the witness:
   `ISO-17 the boot read, its refusal and its subject / a refusing finding refuses the boot, naming
   the kind and the constraint`, with
   `AssertionError: expected 'the boot should have been refused' to include 'reference-without-tenant'`.
   Restored.

3. **"ISO-16's refusal is untested, so the pre-ISO-16 defect could be reinstated."** Planted
   `?? ADJUDICATED_MAJORS[17]` into `adjudicationOf` (`engine_baselines.ts:173`), which restores
   exactly the defect ISO-16 names: every major measured against 17's answer. The suite went from 5 to
   12 failures across six ISO-16 cases, among them `an unrecorded major does not, and carries no
   baseline to read` and `NOT COMPARING IS THE ANSWER: a per-major axis stays silent even when it
   would disagree`. These witnesses are the youngest in the tree and they are real. Restored.

4. **"ISO-07's `not-found` can be read as a pass again."** Planted a `break` in place of the throw at
   `rls_boot_probe.ts:636`. `lens2/probe4.ts` confirmed the plant was live
   (`NO THROW: an unexamined relation read as a pass`) and the suite went from 5 to 6 failures. Worth
   knowing for anyone reading this suite: the sixth failure's detail never printed, because japa's own
   error printer crashed inside `error-stack-parser-es/dist/lite.mjs:54` under `#displayErrorStack`, so
   only the five floor titles appeared while the harness line said 6. The witness exists and is
   `rls_catalog_declaration.spec.ts:241`, `not-found is a FAILURE and not a pass`. Restored.

5. **"ISO-14's declaration can be flipped from `shared-default` to `unattributed` with the rendered
   policy unchanged, and boot cannot see it."** True in the narrow sense: `verdictOf`
   (`rls_boot_probe.ts:457-503`) compares only the column's nullability, and `assertPolicyGucAgrees`
   compares only the setting name, so a one-word edit to a model's `tenantNull` with no new migration
   leaves the engine enforcing the other meaning and the boot clean. But it is declared debt rather
   than a discovery: `assertPlaneFunctionsAgree`'s docblock (`rls_boot_probe.ts:1393-1405`) states that
   the field-by-field qualifier comparison is deliberately deferred, because a text diff written
   against no engine would refuse every real host on punctuation, and ISO-14's and ISO-13's `spec`
   anchors for the fault-injection tier are rows in `anchor-debt.json`. Withdrawn.

6. **"ISO-10's derived subject misses a shipped template, so a hardcoded shared-schema name in a stub
   goes unread."** The scan reports `433 compiled and 12 shipped asset(s)`;
   `packages/sol/package.json` declares `files: ["build","stubs"]` and `find packages/sol/stubs -type f`
   is exactly 12. The subject is complete over the templates. Withdrawn.

Plants left in the worktree: none. All four were restored and `git diff --stat` is empty. The only
thing remaining is the untracked `lens2/` scratch directory (`probe1.ts` to `probe4.ts`), which is
outside every spec glob, so the suite's own self-audit is unaffected.
