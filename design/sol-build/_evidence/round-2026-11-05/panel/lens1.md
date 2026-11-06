# Lens 1: the ninth commit, and the published surface of the whole set

**Five findings, two of which I judge blocking.** I ran the build (already run for me, re-verified by
the two gates that judge it), the suite (`597 tests, 592 passed, 5 failed`, its declared floor, read
with `grep "sol test harness"` on captured output), `npm run check` (exit 0, `24 guarda(s), 1 de ellas
rojas por deuda declarada`), `node scripts/check.mjs --self-test` (19 cases, green), every gate in my
scope individually, and `node scripts/check.mjs --guard-self-tests`, which is **red in two gates**,
both broken by the first of the nine commits, and that is finding 4.

The two blocking ones are finding 2, a published config block whose implementation departed and whose
boot validation stayed, and finding 3, the repair of finding 3 of 2026-11-04 making the backoffice RLS
backstop's coverage a function of an undeclared module graph. Finding 1 is the licensed instrument
class: I planted the exact defect `check-departed-relations.mjs` exists for back into the shipped stub
and the gate stayed green.

Everything below was reproduced by running something in `C:\lasagna-round\wt1`. Nothing in
`C:\LASAGNA` was read, written or used as a working directory. The probes I planted are listed at the
end.

---

## Finding 1. `check-departed-relations.mjs` is blind to every schema-qualified relation reference, which is the only spelling sol's own migration stubs use, so the exact defect it exists for plants green

**Claim.** The gate that `044cf63` adds to keep a departed relation out of sol's code matches a
relation name only when a quote character sits immediately on both sides of it. Every relation
reference inside a sol migration stub is written `${schema}.relation` inside a template literal, and
every ordinary Lucid or SQL reference is written `'schema.relation'`. Neither form is a hit. I put the
justifying defect back into the shipped `enable_rls_backoffice_isolation.stub`, in the spelling
`create_tenant_audit_logs_table.stub` uses on all fifteen of its relation references, and the gate
stayed green.

**The sequence.** A later wave, or the webhooks satellite's own installer, adds one statement to a sol
migration stub or to a `src/**/*.ts` module that names a relation belonging to a departed package. If
it is written as a bare quoted literal the gate is red and the author must declare a row. If it is
written in the dominant house spelling for a relation reference, the gate reports `sol names no
relation it does not own` and the file ships, which is the R6 shape the gate's own docblock says it
exists to close on "the one surface where an absent relation means an absent POLICY".

**The reproduction.** `node probe-lens1-gate.mjs`, which writes each plant, spawns the gate as a child
process and reads its exit status (never through a pipe), then restores the tree:

```
baseline: {"code":0,"out":"packages/sol: 8 departed relation(s) derived from the carry, 1 declared hit(s)\ncheck-departed-relations: sol names no relation it does not own, except where a row says why"}

--- 1. bare quoted literal, the control that shows the search works
    planted: "export const t = 'tenant_plans'"
    exit 1  RED (gate saw it)
    VIOLATION  src/isolation/probe_plant.ts:1 names "tenant_plans", which left with @adonisjs-lasagna/quotas ...

--- 2. schema-qualified string, the form every Lucid .from() takes
    planted: "export const t = 'backoffice.tenant_plans'"
    exit 0  GREEN (gate blind)

--- 3. template literal with an interpolated schema, the form EVERY sol migration stub uses
    planted: "export const t = (s: string) => `${s}.tenant_plans`"
    exit 0  GREEN (gate blind)

--- 4. a concatenation
    planted: "export const t = 'tenant_' + 'plans'"
    exit 0  GREEN (gate blind)

--- 5. code on a line that begins with a block-comment opener
    planted: "/* a note */ export const t = 'tenant_plans'"
    exit 0  GREEN (gate blind)

--- 6. double-quoted schema-qualified, as an ALTER TABLE argument
    planted: "export const t = \"ALTER TABLE backoffice.tenant_plans ENABLE ROW LEVEL SECURITY\""
    exit 0  GREEN (gate blind)

--- 7. the shipped backoffice RLS stub applies a policy to a departed relation again
    exit 0  GREEN (gate blind)
    packages/sol: 8 departed relation(s) derived from the carry, 1 declared hit(s)
    check-departed-relations: sol names no relation it does not own, except where a row says why

restored: {"code":0, ...}
```

Case 7 inserted `await db.rawQuery(\`ALTER TABLE \${schema}.tenant_plans ENABLE ROW LEVEL SECURITY\`)`
into the stub's deferred callback. Case 1 is the control the briefing asks for: the search works, and
the four greens are not an empty grep.

For comparison, the shapes the gate's 19 self-test cases cover are a bare `'tenant_webhooks'`, a bare
`` `tenant_plans` ``, a docblock, a line comment and an identifier containing the name. None of its
cases is schema-qualified, so the suite never asked the question.

**Not a declared blind spot.** The ledger's `limit` field declares exactly one: billing and SSO left
before the carry, so `tenant_sso_configs` is not derivable. That is honest and I verified it. The
blindness above is wider than declared and is about the eight relations the gate does claim.

**What I also checked, and it is clean.** I counted both sides of the derivation. `CARRY-MANIFEST.md`
holds 63 `| departs |` lines, of which 62 are rows and one is the legend; exactly 8 of the 62 name a
`stubs/migrations/create_<rel>_table.stub`, and the gate derives exactly those 8, so `DEPARTED_FLOOR
= 8` is the true count and no departing migration row is dropped by the owner regex. `judge`'s own
rules (undeclared hit, missing `why`, missing `removedWhen`, stale row, floor in both directions) all
behave as written.

- **Verdict: `Confirmed`.**
- **Blocking: no**, by the briefing's definition: no host is wrong today, because the tree holds no
  schema-qualified departed-relation reference (see finding 5's measurement). It is the licensed
  instrument finding, and the gate's stated guarantee is false over the spelling its own subject uses
  most.
- **File and line.** `scripts/check-departed-relations.mjs:93`, the body of `hitsIn`:
  `const re = new RegExp(`['"\`]${relation}['"\`]`)`. The comment above it justifies refusing
  `tenantPlansStorage`, which the word boundary half already achieves; it is the leading quote that
  costs the schema-qualified form.
- **Not a repair of one of the twenty.** `044cf63` is not a blocker's repair, and this is its own new
  instrument.

---

## Finding 2. The ninth commit's measurement of the published residue is wrong: at least four more published config surfaces have no reader in sol, and one of them refuses the boot of a host that configures a feature sol no longer implements

**Claim.** `044cf63` deletes `PlanDefinition` and `PlansConfig` because `plans.storage = 'tenant_plans'`
let a host "typecheck clean, boot clean and get nothing", and records the published half of the residue
as "one published type pair with no reader anywhere". It is not one. `MultitenancyConfig.impersonation`
is still published, its whole implementation departed to `@adonisjs-lasagna/impersonation`, and sol
still *validates* it at boot in three ways, so a host configuring impersonation gets a refusal rather
than nothing. `compliance.anonymize` is still published with a `TenantAnonymizer` type and has no
reader at all, which is the `plans` shape applied to a GDPR Article 17 erasure hook.
`resilience.redis.quota` and `resilience.redis.metrics` are published for `QuotaService` and
`MetricsService`, both departed, and nothing reads either key.

**The sequence, impersonation.** A host upgrades sol and keeps the `impersonation` block its previous
config carried, which is published, documented and typechecks. Three distinct boot refusals are
reachable, none of which any sol code can honour:

1. the block present without a `secret` at least 32 characters long,
2. `maxDuration` below `defaultDuration`,
3. `defaultDuration` below 60.

With a 32-character secret the boot proceeds and no middleware, service or command in sol reads the
block: the only files naming impersonation are `assert_config_bounds.ts`, `numeric_config_fields.ts`,
`secret_config_fields.ts`, two comments, and `types/config.ts`. `boot/audit_wiring.ts:8` says so in
its own words, "The impersonation service left with".

**The sequence, compliance.** A host wires `compliance.anonymize` to the function that redacts a
data subject's rows, as `types/config.ts:679` documents for "GDPR Art.17 erasure-by-anonymization",
and sol never calls it. `TenantAnonymizer` is published at `sol.types.api.md:657` and the key at
`:228`. The command that used to call it, `tenant_gdpr_anonymize.ts`, and the whole of
`src/services/compliance/`, carry `departs` in `CARRY-MANIFEST.md`. This is the half I judge blocking,
because unlike impersonation it fails silently: nothing breaks, and the host believes erasure requests
are being honoured.

**The reproduction.**

```
$ node probe-lens1-departed-config.mjs
1. no impersonation block                  : BOOT PROCEEDS
2. impersonation block, no secret          : BOOT REFUSED -> multitenancy.impersonation.secret must be set and at least 32 characters, got missing.
3. impersonation block, 32-char secret     : BOOT PROCEEDS
4. compliance.anonymize set by the host    : BOOT PROCEEDS
5. impersonation, maxDuration < default    : BOOT REFUSED -> multitenancy.impersonation.maxDuration must be >= impersonation.defaultDuration, got 300.
6. impersonation.defaultDuration = 0       : BOOT REFUSED -> multitenancy.impersonation.defaultDuration must be >= 60, got 0.
```

The probe calls `assertConfigBounds` from the build, which is the function `boot/installers.ts` runs.
Case 4's anonymizer throws if called; the boot proceeds without calling it.

Searches, each shown working against a symbol that exists:

```
$ grep -rn "anonymiz" packages/sol/src --include=*.ts | grep -v types/config.ts
packages/sol/src/commands/audit_cli_action.ts:26: * anonymize command's `#record`). REST and CLI share one action name per

$ grep -rli "impersonat" packages/sol/src --include=*.ts
packages/sol/src/boot/assert_config_bounds.ts
packages/sol/src/boot/audit_wiring.ts
packages/sol/src/boot/numeric_config_fields.ts
packages/sol/src/boot/secret_config_fields.ts
packages/sol/src/middleware/rate_limit_middleware.ts
packages/sol/src/types/config.ts

$ grep -rn "resilience" packages/sol/src --include=*.ts | grep -v types/ | grep -vE ":\s*(\*|//)"
... packages/sol/src/middleware/rate_limit_middleware.ts:81:      return getConfig().resilience?.redis?.rateLimit === 'fail-open'
... (resilience.redis.quota, .cache and .metrics, and resilience.defaultPolicy, appear nowhere else)
```

**The half of my scope this refutes.** The `plans` deletion itself is a clean break and not a silent
one. A host passing `plans` to `defineConfig` gets an actionable error at its own config line, because
`MultitenancyConfig` has no index signature and `SatelliteConfigRegistry` is declared empty:

```
$ ./node_modules/.bin/tsc --ignoreConfig --noEmit --strict --exactOptionalPropertyTypes \
    --module nodenext --moduleResolution nodenext --target es2022 --skipLibCheck probe-plans.ts
probe-plans.ts(12,3): error TS2353: Object literal may only specify known properties, and 'plans' does not exist in type 'MultitenancyConfig'.
```

Nothing reads `plans` at runtime either. The three `plans.*` rows left behind in
`boot/numeric_config_fields.ts:153-166` are all `enforce: false`, and `assertConfigBounds` skips
exempt rows before navigating the path, so they are dead rather than harmful.

- **Verdict: `Confirmed`.**
- **Blocking: yes** for `compliance.anonymize` (a host is wrong about a legal obligation with no
  symptom) and for `impersonation`'s three refusals (a host that configures a published block cannot
  boot). Not blocking for the two `resilience.redis` keys.
- **File and line.** `packages/sol/src/types/config.ts:563-574` (`impersonation`), `:681-683` and
  `:96` (`compliance.anonymize` and `TenantAnonymizer`), `:305-318` (`resilience.redis.quota` at `:311` and
  `.metrics` at `:317`); `packages/sol/src/boot/secret_config_fields.ts:33-39` and
  `packages/sol/src/boot/assert_config_bounds.ts:65-72` are the two boot reads.
- **Not a repair of one of the twenty.** This is the ninth commit's own measurement being incomplete
  in the direction that leaves live R4 and R6 shapes on the published ABI.

---

## Finding 3. The repair of finding 3 of 2026-11-04 made the backoffice RLS backstop's coverage a function of which modules the process happened to import, and a per-tenant shared-plane relation outside that graph gets no policy, no boot probe and no tenant filter, with no refusal anywhere

**Claim.** `enable_rls_backoffice_isolation.stub` no longer carries a `TABLES` array; it calls
`renderRegisteredRelationPolicies()`, which reads the process's model registry at call time. The
registry is populated only by `registerModel` running in a module body, so the statement set a host
actually applies is exactly the set of shared-plane models the `migration:run` process imported. There
is no floor on that set and no diagnostic when it is short. The boot probe reads the same registry, so
it does not ask about a relation that is missing from it; and ISO-12's relation filters are installed
once at boot from the same registry, so a model whose module loads after boot has none.

**The sequence.** Concretely, for a host following the documented install:

1. The host declares `app/models/backoffice/invoice.ts` on the shared plane, per `06-isolation.md`
   section 6: `static plane = 'backoffice'`, `static scope = 'per-tenant'`, `tenantColumn`,
   `tenantNull`, `platformRead`, and `registerModel` in the module body.
2. `node ace migration:run`. The installed Lucid declares `options: { startApp: true }` at
   `node_modules/@adonisjs/lucid/build/commands/migration/run.js:26`, so the app boots, sol's provider
   boots, and `SOL_CHAIN_MODELS` registers sol's two chain models through the value edge
   `sol_chain_models.ts` exists for. Nothing in that graph imports `invoice.ts`.
3. The migration renders **20** statements covering `tenant_audit_logs` and `worm_ledger`, applies
   them, and is recorded applied. `invoices` gets no `ENABLE ROW LEVEL SECURITY`, no `FORCE`, and no
   tenant policy. Nothing warns; the stub's own text tells the operator there is nothing in the file
   to edit.
4. The serving process boots. The backoffice plane is now armed, so the probe runs; its subject is
   `deriveScopedRelations(registeredModels(), ...)`, which again holds sol's two relations and not
   `invoices`. The set is non-empty, so ISO-05's third fail state
   (`assertRowScopeTablesDeclared`, an armed plane with an empty derived set) does not fire either.
5. The first request reaches a controller that imports the model. `registerModel(Invoice)` runs,
   returns, and registers nothing: `registerRelationScopeHooksFromRegistry()` ran at boot and nothing
   calls it again, so `Invoice` has no `before:find`, no `before:fetch` and no `before:paginate`.
6. `Invoice.query()` now reads a table holding every tenant's rows with no application filter and no
   engine policy.

**The reproduction, part A: the renderer's output is a function of the module graph.**

```
$ node probe-lens1-registry.mjs
A. registry size before any model module is imported: 0
A. statements the migration would apply: 0 <- no throw, no warning
B. registry size after sol own chain models import: 2
B. statements: 20 relations: [ 'tenant_audit_logs', 'worm_ledger' ]
C. statements: 28 relations: [ 'tenant_audit_logs', 'worm_ledger', 'invoices' ]
```

Step A is the floor that does not exist: an empty registry renders an empty statement list and the
migration's `for` loop applies nothing, silently. Steps B and C are the real host's two states, and
the only difference between them is whether one file was imported.

**The reproduction, part B: a model registered after boot is never hooked.** The oracle is the
`hooked` `WeakSet` in `relation_scope_hooks.ts`: offering a model boot already hooked returns 0, and
offering one it never saw reaches `lucid.before` for the first time.

```
$ node probe-lens1-hooks.mjs
registry at boot: 2
hooks installed by boot: 2
registry after the first request: 3 <- no throw, no warning
re-offering a model boot DID hook -> 0
re-offering the late-registered model -> reached Lucid's before() for the first time: ...
```

**What exists and what it covers.** `check-model-declarations.mjs` rule 6 derives the per-tenant models
from the SOURCE and `isolation_protected_set.spec.ts` compares the boot-derived set against it, so "a
per-tenant model in a file the application never imported is a CI failure". I ran it:

```
$ node scripts/check-model-declarations.mjs
ISO-05  source-derived per-tenant models: tenant [FixtureJob, FixtureOrder, FixtureRedeclared], backoffice [FixtureInvoice, FixtureLedgerEntry, FixtureTaxRate, TenantAuditLog, WormLedgerEntryModel]. The boot-derived set is compared against this one by isolation_protected_set.spec.ts; a plane's list here with no twin there is a model the application never imported
check-model-declarations: ISO-01's declarations hold
```

Its `MODEL_ROOTS` are `['src', 'tests/fixtures/models']`. That control is real and it covers sol's own
tree. It cannot see a host's models, and no equivalent runs on a host.

`sol_chain_models.ts`'s docblock states the mechanism exactly: "A model joins ISO-05's derivation by
calling `registerModel` in its own module body, so it is registered if and only if something imported
that module", and it closes that hole for sol's own two relations with a value the boot compares. The
same sentence is true of every host and satellite relation and nothing closes it there.

The witness `3ab445e` added for the hook call is scoped to the before-boot case by its own title:
`base_models.spec.ts:279`, "a model registered before boot comes back already hooked", which registers
the fixture, boots, and requires a second offer to answer 0. It uses the same `WeakSet` oracle my
probe does, so the method is this repository's own. The after-boot ordering is outside what it asks.

**What makes the missing-registration state likely rather than exotic.** The model file sol's own
`configure` writes into every host, `stubs/models/tenant.stub`, extends `BackofficeBaseModel` and
**does not call `registerModel` and declares no `static scope`**. `BackofficeBaseModel` declares
`plane` and deliberately leaves the scope axis to the model. So the canonical shared-plane model in a
host's tree is one that never reaches ISO-01's choke, and a host adding a per-tenant relation beside
it by copying that shape writes a model that is in no registry in any process, gets no compile error
(the constraint lives at `registerModel`, which is never called), and is invisible to every control
above. `tenants` itself needs no tenant policy, so the scaffold is not itself unsafe; it is the
pattern it teaches.

- **Verdict: `Confirmed`** for the mechanism, every step of which I either ran or read in the
  installed dependency. The one premise I cannot run here is step 2's "nothing in that graph imports
  `invoice.ts`", which is a property of the host application and not of this tree: it needs an
  AdonisJS app, not PostgreSQL. It is the AdonisJS 6 default, where route handlers and therefore
  models are lazily imported. If a host's boot graph does import the model, the outcome changes to a
  boot refusal naming the unprotected relation, which is safe but is still a documented install that
  does not boot.
- **Blocking: yes.** The subject is the engine-level backstop that `ISO-09` makes the default, and the
  failure is silent in both the process that should install it and the process that should check it.
- **File and line.** `packages/sol/src/isolation/plane_migration.ts:491-503`
  (`renderRegisteredRelationPolicies`, no floor on `sharedPlaneRelations()`);
  `packages/sol/stubs/migrations/enable_rls_backoffice_isolation.stub:52`;
  `packages/sol/src/models/registry.ts:100-103` (`registerModel` accepts a post-boot registration and
  returns);
  `packages/sol/src/isolation/relation_scope_hooks.ts:118-120`
  (`registerRelationScopeHooksFromRegistry`, called once at
  `packages/sol/src/boot/isolation_wiring.ts`).
- **A repair of one of the twenty that did not fully take: finding 3 of 2026-11-04.** It closed the
  three consequences it names for sol's own two relations and for a satellite that registers during
  its own provider boot. For a host-authored relation it replaced "a list the operator must edit" with
  "a module graph nobody declares", and the new form has no place for the operator to look.

---

## Finding 4. `node scripts/check.mjs --guard-self-tests` is RED at HEAD in two gates, both broken by `783abe0`, and `npm run check` cannot see either, so nine commit messages report a green cadence over a red one

**Claim.** The first of the nine commits broke two gates' self-tests and both survived to HEAD. In
each case the gate's plain run is green, so the register's ordinary run exits 0, and the red appears
only under the flag that runs each guard's own suite. The second of the two is the sharper one: ISO-10's
gate still asserts that `enable_rls_backoffice_isolation.stub` names `DEFAULT_BACKOFFICE_RLS_GUC`,
which the same commit deliberately removed, and `rls_catalog_declaration.spec.ts:522` now asserts the
exact opposite. Two witnesses over one file contradict each other and the cadence that is run sees
neither.

**The reproduction, the register.**

```
$ node scripts/check.mjs --guard-self-tests ; echo GUARD_SELFTESTS_EXIT=$?
... (24 guards, check-api-report's 198 cases included: "casos: 198 ejecutados ... fallos: 0")
check --guard-self-tests: FALLA
  - check-no-hardcoded-backoffice.mjs --self-test: exited 1
  - check-abi-foreign-types.mjs --self-test: exited 1
GUARD_SELFTESTS_EXIT=1

$ npm run check ; echo CHECK_EXIT=$?
check: OK - 24 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada. 62 en espera ...
CHECK_EXIT=0
```

**4a: ISO-10's gate asserts a property the repair removed.**

```
$ node scripts/check-no-hardcoded-backoffice.mjs --self-test ; echo EXIT=$?
ok   real: the stub ISO-10 names by line carries no schema literal
FAIL real: and reads its setting from ISO-09 record :: the stub names the published const
check-no-hardcoded-backoffice --self-test: 55 case(s), 1 failure(s)
EXIT=1

$ node scripts/check-no-hardcoded-backoffice.mjs ; echo EXIT=$?
check-no-hardcoded-backoffice: ISO-10's derived subject holds over 1 package(s)
EXIT=0

$ git log --oneline 43c9aa8..HEAD -- packages/sol/stubs/migrations/enable_rls_backoffice_isolation.stub
783abe0 fix(audit): sol's own two chain relations reach the derivation, ...

$ git show 43c9aa8:packages/sol/stubs/migrations/enable_rls_backoffice_isolation.stub | sed -n '42,53p'
const TABLES = [
  'tenant_audit_logs',
  'tenant_brandings',
  'tenant_feature_flags',
  'tenant_metrics',
  'tenant_metrics_monthly',
  'tenant_plans',
  'tenant_webhooks',
  'tenant_webhook_deliveries',
]
const TENANT_COLUMN = 'tenant_id'
const GUC = DEFAULT_BACKOFFICE_RLS_GUC
```

The failing case is `scripts/check-no-hardcoded-backoffice.mjs:833`,
`say('real: and reads its setting from ISO-09 record', rls.includes('DEFAULT_BACKOFFICE_RLS_GUC'), ...)`.
The repair's own spec, `rls_catalog_declaration.spec.ts:522`, is
`assert.notInclude(backofficeCode, PLANE_ROW_SCOPE.backoffice.guc)`. Each is correct about what it
wants and the two cannot both be satisfied, so one of them is a statement nobody re-read when the
file's whole purpose changed. (That snippet is also the measured pre-repair defect: eight names, seven
departed, and the operator told to edit them.)

**4b: the foreign-type subject count.** `783abe0`, the first of the nine, removed
`@adonisjs/lucid/types/model::ModelObject` from `packages/sol/abi-foreign-types.json`, correctly,
because the pair left the published surface. The gate's own last self-test case asserts the real
subject is **23** pairs over 15 modules. It is 22. The plain run is green and reports 0 violations, so
`npm run check` cannot see it; the red only appears when the self-tests are run, which the register
does under `--guard-self-tests`.

**The sequence.** Anyone running the gate's self-test to decide whether to trust its 25 cases reads a
failure. The repository's own discipline then puts them in the position the briefing warns about: the
cheapest way from red to green is to type `22` over `23`, which is a number edited to match a
measurement rather than a measurement.

**The reproduction.**

```
$ node scripts/check-abi-foreign-types.mjs --self-test ; echo EXIT=$?
check-abi-foreign-types --self-test: 25 case(s), 1 failure(s)
FAIL real: and the subject is 23 pairs over 15 modules: 22 / 15
EXIT=1

$ node scripts/check-abi-foreign-types.mjs ; echo EXIT=$?
check-abi-foreign-types: 22 foreign (module, type) pair(s) over 15 module(s) in 19 golden(s); {"classOne":3,"classTwo":3,"owes":15,"platform":1}; 0 violation(s)
EXIT=0

$ git log --oneline 43c9aa8..HEAD -- packages/sol/abi-foreign-types.json
783abe0 fix(audit): sol's own two chain relations reach the derivation, ...

$ git diff 43c9aa8..HEAD -- packages/sol/abi-foreign-types.json
-    "@adonisjs/lucid/types/model::ModelObject": {
-      "wave": 6,
-      "why": "Lucid's row-as-object shape, named by no invariant, and the kind of type sol's own serialisation contract would replace."
-    },
```

The ledger declares 22 rows across its four partitions (3 + 3 + 15 + 1), which agrees with the
derivation, so the ledger is not stale; only the self-test's hard-coded equality is.

**The sequence, for both.** The next person to run a gate's self-test, to decide whether to trust its
cases, reads a failure. The cheapest route from red to green in 4b is typing `22` over `23`, a number
edited to match a measurement rather than a measurement, which is the move this bundle keeps naming
as the mistake. In 4a the cheapest route is deleting the case, which removes ISO-10's only
machine-readable statement about that stub.

- **Verdict: `Confirmed`.**
- **Blocking: no.** Both are false reds, not false greens, so no host is wrong today. They matter
  because `--guard-self-tests` is the one command that would have told a reader the pass's cadence
  claim was incomplete, and because 4a is two witnesses disagreeing about the file at the centre of
  finding 3.
- **File and line.** `scripts/check-no-hardcoded-backoffice.mjs:833`, and
  `scripts/check-abi-foreign-types.mjs:572` with its docblock number at `:29`.
- **Not a repair of one of the twenty that did not take**, but both are created by the repair of
  finding 3 and its ledger edit, in `783abe0`. So this is a fifth defect created by one of the fixes,
  which is the class the briefing told me to assume was not exhausted.

---

## Finding 5. `registerSecretColumn` refuses a contradiction only against the mutable registry and never against sol's own `SECRET_AT_REST_COLUMNS`, so the designed hand-over path makes the rotation tool tell the operator to restore from backup

**Claim.** The commit's claim is that the seam "refuses a contradiction and is otherwise idempotent".
Both halves hold inside the registry. They do not hold across the boundary between the registry and
sol's baseline array: `registerSecretColumn` compares only against `registeredColumns`, and
`secretAtRestColumns()` then lets the registered row win. So a satellite registering a column sol
already classifies, under a different context, is accepted silently, and that is the exact path the
seam's own docblock names for retiring the two baseline rows ("a registered row wins ... that is also
the path by which the two baseline rows eventually leave").

**The sequence.** A host has webhooks installed today, so `tenant_webhooks.secret` holds `enc_v2`
ciphertext that sol wrote under `webhook:secret:v2`. The webhooks satellite ships and declares its own
column with its own context name, which is what the seam exists for. The operator runs
`node ace tenant:secrets:reencrypt`. Every row classifies `failed`, the command logs
`not recoverable under the current or old APP_KEY`, sets `exitCode = 1`, and prints that the secrets
"must be re-entered by the tenant or restored from backup". The cause is a one-word registration
mismatch, and the diagnosis sent is key loss.

**The reproduction.**

```
$ node probe-lens1-secrets.mjs
sol baseline rows: [{"table":"tenant_webhooks","column":"secret","cls":"webhookSecret"},{"table":"tenant_sso_configs","column":"client_secret","cls":"ssoClientSecret"}]
0. nothing registered: ["tenant_webhooks.secret@webhook:secret:v2","tenant_sso_configs.client_secret@sso:client_secret:v2"]
1. the same row twice: [... ,"sat_keys.api_key@sat:api_key:v1"]                      <- idempotent, the claim holds
2. a second context for one column: REFUSED  (Refusing to register sat_keys.api_key under context "sat:api_key:v2": it is alre...)
3. after overriding a baseline row: ["tenant_webhooks.secret@someone-elses-context", ...]   <- accepted
3. sol classifies tenant_webhooks.secret as "webhook:secret:v2" and the rotation tool will now re-encrypt it under "someone-elses-context"
4. after __resetSecretColumnsForTests: ["tenant_webhooks.secret@webhook:secret:v2","tenant_sso_configs.client_secret@sso:client_secret:v2"]
5. empty strings and a quoted identifier: [..., ".@", "a.b\"c.x@"]

$ node probe-lens1-rotation.mjs
stored under sol context: webhook:secret:v2
1. no override, the tool classifies: {"action":"current"}
2. the work list now carries context: webhooks:secret:v1
2. the tool classifies every existing row: {"action":"failed"}
```

Case 4 confirms the reset's contract: sol's baseline is outside the mutable map, so clearing it cannot
produce a process with no secret columns. Case 5 is a weaker observation: the seam admits an empty
table, column and context, and `encrypt`'s default only applies to `undefined`, so `context: ''` is
passed to HKDF as written.

One more thing on the same surface, measured and not a finding on its own: `SECRET_AT_REST_COLUMNS`
stays published at `sol.secrets.api.md:35` beside the new `secretAtRestColumns()`, and the two now
answer different questions, the array being the subset that ignores every registered row. No code in
sol reads the array any more; a satellite that drove its own rotation from it, which is the only reason
it is published, would cover sol's two columns and none of its own.

**The two further questions in my scope, both answered.** Order across two processes does not matter:
the refusal is symmetric, the repeat is idempotent, and the registered row wins regardless of
insertion order, so two satellites registering overlapping columns in either order reach the same
work list. And the claimed distinction between the two skips is real: `tenant_secrets_reencrypt.ts:76-82`
probes `information_schema.tables` and logs `not installed, skipped` per table, which is correct
because an absent table holds no secrets, whereas the RLS stub's old per-table loop meant an absent
policy. The stub no longer has such a loop at all.

- **Verdict: `Confirmed`.**
- **Blocking: no.** There is no data loss: `classifySecretRotation` tries the target context, the
  crypto default and both keys, and an `enc_v2` value written under a different context recovers from
  none of them, so the tool refuses rather than rewriting. The cost is a wrong diagnosis on the one
  command an operator runs when secrets look wrong.
- **File and line.** `packages/sol/src/secrets/secret_at_rest.ts:93-103` (`registerSecretColumn`,
  which reads `registeredColumns` and not `SECRET_AT_REST_COLUMNS`) and `:117-124`
  (`secretAtRestColumns`, where the registered row overwrites the baseline key).
- **Not a repair of one of the twenty.**

---

## What I checked in my scope and found clean

These are not findings. They are the questions I was given, answered.

**The eight-name RLS stub defect is really gone, not renamed.** The `TABLES` array is absent and the
stub carries no `const GUC`, no `current_setting`, no `CREATE POLICY` and no `TABLES`;
`rls_catalog_declaration.spec.ts:521-529` asserts those five absences plus the two renderer calls, in
both directions. What replaced it has its own problem, which is finding 3.

**The residue claim's code count is right.** I re-measured it without the gate's quote requirement,
over comment-stripped lines, across the gate's subject and the three directories it does not walk:

```
$ node probe-lens1-residue.mjs
departed relations: tenant_brandings, tenant_custom_metrics, tenant_feature_flags, tenant_metrics_monthly, tenant_metrics, tenant_plans, tenant_webhook_deliveries, tenant_webhooks

=== GATE SUBJECT: packages/sol/src/**/*.ts + packages/sol/stubs/** (396 files)
  packages/sol/src/secrets/secret_at_rest.ts:48  [tenant_webhooks]  { table: 'tenant_webhooks', column: 'secret', cls: 'webhookSecret' },
  total: 1
```

One derivable hit, declared; plus `tenant_sso_configs`, declared as the limit. That is the claimed two,
and there is no third code instance. The only other occurrences are two in the new spec and nineteen
inside the gates' own fixtures.

**The three names `89595c3` published from `/models` are the minimum.** `NarrowedStatics` is what the
published signature of `PerTenantBackofficePlane` names; `NarrowedModelStatic` is its mapped key type;
`NARROWED_MODEL_STATICS` is the array `NarrowedModelStatic` is `typeof`-derived from. Each is reachable
from the one before it, so none can be withheld without writing the twenty-two names twice.
`node scripts/check-api-report.mjs` exits 0 over all nineteen configs, which is ABI-08 answering the
wider question: nothing else reachable from a published signature is unpublished.

**No third instance of a test-only symbol on the published ABI.** The nineteen goldens in
`packages/sol/etc/` contain exactly one `__`-prefixed or `ForTests` name, `__resetConfigForTests` on
`/testing`, which is that entry's purpose, beside `MockTenantRepository`. `/secrets` publishes
`registerSecretColumn`, `SecretAtRestColumn`, `secretAtRestColumns` and `writeSecretInContext` and not
the seam; `/models` does not publish the model registry seam.

**No third instance of a doc block attached to a declaration it does not describe.** I scanned all
2,124 `/** */` blocks in `packages/sol/src` for removal language immediately above an `export`
(`probe-lens1-tsdoc.mjs`). The heuristic over-fires badly, 45 hits of which every one I read is prose
legitimately using the word, so it is a weak oracle and I say so rather than reporting its output. The
specific instance is fixed: the text immediately before `export type ReadReplicaStrategy` is now `//`
comments and a blank line, so api-extractor attaches nothing, and the `/types` golden keeps
`ReadReplicaStrategy` without a doc.

**`tests/fixtures/models/` is unchanged by all nine commits.** `git log --oneline 43c9aa8..HEAD --
packages/sol/tests/fixtures/` is empty, so nothing in it has shifted a derived set, and the
source-derived list `check-model-declarations.mjs` prints matches what
`isolation_protected_set.spec.ts` expects. The directory is a subject, as `89595c3`'s own message
records having learned.

**Gate runs.** `check-departed-relations` 19 cases 0 failures; `check-no-raw-transaction` 61/0;
`check-platform-sessions` 62/0; `check-rls-probe-choke` 77/0; `check-rls-catalog-projection` 35/0;
`check-model-declarations` 41/0; `check-stubs-render` 16/0; `check-backoffice-sweeps` 35/0;
`check-mutant-campaigns` 15 campaigns, 15 dry runs, 0 violations; `check-api-report` 19 of 19 goldens
verified; `check-abi-foreign-types` plain run green, self-test red (finding 4).

---

## Retracted

Arguments I built and then abandoned, with the measurement that killed each.

1. **"The `plans` deletion silently loses behaviour for an upgrading host."** It does not. `tsc`
   reports `TS2353 ... 'plans' does not exist in type 'MultitenancyConfig'` at the host's own config
   line, because `MultitenancyConfig` has no index signature and `SatelliteConfigRegistry` is declared
   empty at `types/config.ts:35`. Killed by the `tsc` run quoted in finding 2.

2. **"The three stale `plans.*` rows in `numeric_config_fields.ts` can bound a path that no longer
   exists, or cover a future field by leaf name."** All three are `enforce: false`, and
   `assert_config_bounds.ts:56` skips exempt rows with `continue` before `readConfigPath` is called,
   so nothing is navigated and nothing is enforced. They are dead rows.

3. **"The `numeric_fields_bounded` architectural guard the registry's docblock names does not exist,
   so a new numeric tunable can ship unbounded."** The guard really is absent from this tree
   (`grep -rn numeric_fields_bounded packages/sol/tests` is empty while
   `grep -rn NUMERIC_CONFIG_FIELDS packages/sol/tests` hits
   `@architecture/contracts/scope_horizon_bounds.spec.ts:7`, so the search works). Retracted as out of
   subject: the file is a wave-2 carried body, none of the nine commits created that absence, and the
   briefing forbids "there is no test for X" as a finding in itself.

4. **"`pgBouncer.mode = 'auto'` is a second `'auto'` mode whose implementation departed."** Refuted:
   `isolation/unpublished/pgbouncer_probe.ts` implements all four arms and
   `health/unpublished/pgbouncer_check.ts` reports the posture, so the probe `isolation_config.ts:348`
   documents exists.

5. **"A satellite overriding a baseline secret column silently re-encrypts existing ciphertext under
   the wrong context, destroying it."** Refuted by running the classifier: an `enc_v2` value written
   under sol's context recovers from none of `classifySecretRotation`'s four attempts, so the decision
   is `failed` and no write happens. What survives is the misdiagnosis, which is finding 5 in its
   weaker form.

6. **"`registerSecretColumn` admitting `context: ''` lets a satellite put every secret under one
   separation."** It does admit it, which is case 5 of the secrets probe, but the consequence is
   confined to that satellite's own columns and its own reads, and the type says `context: string` so
   the only way in is a satellite writing an empty literal. Kept as one sentence inside finding 5
   rather than as a finding.

7. **"`tenant_secrets_reencrypt.ts` reads and writes `from(table)` with no `withSchema`, while probing
   `information_schema` for the backoffice schema, so on a host whose `search_path` excludes that
   schema it touches the wrong relation or none."** The two `.from(table)` call sites are unchanged by
   `044cf63` (only the value expression in the `update` changed), so this is a carried body and
   predates the subject; and deciding what `search_path` a Lucid connection carries needs a live
   server. **Not judged, needs an engine.** The query a reader could run, on a host whose
   `backofficeSchemaName` is `backoffice`: `SHOW search_path;` on the backoffice connection, then
   `SELECT to_regclass('tenant_webhooks');`. If the second answers `NULL` while
   `SELECT 1 FROM information_schema.tables WHERE table_schema='backoffice' AND
   table_name='tenant_webhooks'` answers a row, the probe and the read disagree.

8. **"The scaffolded `tenants` relation gets no RLS policy, because `stubs/models/tenant.stub` never
   calls `registerModel` and declares no `static scope`."** Both halves of the premise are true and I
   verified them, but `tenants` is the tenant registry, which the design states is readable by the
   application to resolve tenants at all, so it is platform-scoped and owes no tenant policy. The
   observation survives only as the reason finding 3's missing-registration state is the likely one
   rather than an exotic one.

9. **"The gate's `DEPARTED_FLOOR` of 8 could be hiding departing rows the owner regex drops."**
   Refuted by counting both sides: 62 departing rows, exactly 8 of them
   `stubs/migrations/create_<rel>_table.stub`, and the gate derives 8.

---

## What I planted, and the state I left the worktree in

Everything was planted inside `C:\lasagna-round\wt1` and nothing outside it was written. `C:\LASAGNA`
was never read, written, or used as a working directory, and I ran none of the five forbidden git
commands.

Eight probe scripts at the worktree root, each runnable and each the reproduction for a finding
above: `probe-lens1-gate.mjs` (finding 1), `probe-lens1-departed-config.mjs` (finding 2),
`probe-lens1-registry.mjs` and `probe-lens1-hooks.mjs` (finding 3), `probe-lens1-secrets.mjs` and
`probe-lens1-rotation.mjs` (finding 5), `probe-lens1-residue.mjs` and `probe-lens1-tsdoc.mjs` (the
two measurements in "checked and found clean").

`probe-lens1-gate.mjs` writes and deletes `packages/sol/src/isolation/probe_plant.ts` six times and
edits and restores `packages/sol/stubs/migrations/enable_rls_backoffice_isolation.stub` once. It
restored it: `git status --short` at the end lists the eight probe files and the round's own evidence
directory and nothing else. One tracked file was written by a run rather than by me,
`scripts/check-api-report.stamp.json`, which that gate's self-test writes on a full green run.

The ninth probe, `probe-plans.ts`, I moved out of the worktree after using it, because a `.ts` file at
the root is inside the typecheck project and I did not want to leave a tree whose typecheck answered
about my file. It is at
`C:\Users\abdou\AppData\Local\Temp\claude\c--LASAGNA\2355fffa-90e4-40d5-8d31-6de50968d647\scratchpad\probe-plans.ts`.
