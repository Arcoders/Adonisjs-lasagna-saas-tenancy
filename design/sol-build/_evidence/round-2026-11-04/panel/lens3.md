# Lens 3 — the request and job path, the connection pool, the model declarations

**Eight findings, seven of them blocking.** I ran the build, the typecheck, the full suite, the guard
register and the individual gates, in the worktree at `9052ed9`. Baseline before and after every
plant: `npm run build:all` exit 0, `sol test harness: 541 tests, 536 passed, 5 failed`,
`node scripts/check.mjs` exit 0. The worktree is `git status --porcelain` clean again; every probe
file I planted is deleted and named under its finding.

One environment note that is not a finding but will cost the next person an hour: `npm run check` in
this worktree runs under `C:\Program Files\nodejs\node` = **v24.1.0** and refuses with exit 2, while
the shell's `node` is v24.15.0. Run the gates as `node scripts/<gate>.mjs` directly.

---

## 1. The absolute connection ceiling admits without bound whenever a release is declined

**Claim.** `maxTenantConnectionsHardCeiling` is documented as "UNBYPASSABLE ... so even an
availability-favouring deployment can never exhaust the database". Measured: with the ceiling at 5, a
process opens 20 tenant connections and refuses nothing, because `atHardCeiling()` yields to a
*candidate* victim while the shedding happens afterwards and is declined. This is ledger row F89's own
defect reopened by ledger row F85's `unreadable`, and it is also reachable with no version bump at all,
through `busy`.

**The sequence.** A `schema-pg` host, `evictionGracePeriodMs` at its default 30000,
`maxTenantConnectionsHardCeiling: 5` (or a derived ceiling of 5), `enforceConnectionCap` left at its
default `false`.

1. Tenants arrive more than 30 seconds apart, which is the ordinary schema-per-tenant traffic shape.
   Each connection falls outside the grace window before the next tenant arrives.
2. At the ceiling, `connect()` calls `atHardCeiling()`
   (`packages/sol/src/isolation/unpublished/connection_lru.ts:210`). `atOrOverCeiling()` is true, but
   `this.#victim()` finds the stale entry, so `atCeiling` is `false` and **the admission is granted**.
3. `connect()` adds the new connection, then calls `evictIfNeeded()` (`connection_lru.ts:252`), which
   picks that victim and calls `release`.
4. `release` is `releaseWhenIdle`, which returns `false` for `busy` and for `unreadable`
   (`packages/sol/src/isolation/unpublished/pool_in_use.ts:97-99`). The declined entry goes back into
   the map with a refreshed heartbeat (`connection_lru.ts:272`).
5. Net effect of the admission: +1 connection, −0. The next tenant finds another stale entry and the
   cycle repeats. Nothing is ever refused and nothing is ever shed.

Two ways to reach step 4 in production. **`busy`**: a query still running on a connection that has
gone past `evictionGracePeriodMs` — an analytical query, a report, a slow per-tenant migration — with
no Lucid version bump involved at all. **`unreadable`**: the state F85 introduced for a Lucid/knex
internals change. F85's own docblock prices `unreadable` as "the absolute ceiling refuses new tenants
with a 503". It does not.

**The reproduction.** Two probes, each with a null run beside it.

`npx tsx packages/sol/lens3_ceiling_probe.ts` — `ConnectionLru` with an injected clock, ceiling 5,
grace 30000 ms:

```
A. release DECLINES (unreadable/busy), tenants go quiet between admits
  release answers false; clock steps 60000ms; grace 30000ms; ceiling 5
  20 admissions attempted -> refused=0, pool size=20
  declined releases=19, closed=0
  atOrOverCeiling()=true budget open=23 ceiling=5
B. release SUCCEEDS, same shape (the null run)
  release answers undefined; clock steps 60000ms; grace 30000ms; ceiling 5
  20 admissions attempted -> refused=0, pool size=1
  declined releases=0, closed=19
  atOrOverCeiling()=false budget open=4 ceiling=5
C. release DECLINES, every admit inside the grace window
  release answers false; clock steps 1ms; grace 30000ms; ceiling 5
  20 admissions attempted -> refused=18, pool size=2
  declined releases=0, closed=0
  atOrOverCeiling()=true budget open=5 ceiling=5
```

B is the null run: with a release that works, the same shape stays at one connection. C is the only
case the docblock describes, and it needs every connection to be *inside* the grace window.

`npx tsx packages/sol/lens3_pool_probe.ts` — the real `SchemaPgDriver`, the real `releaseWhenIdle`,
twelve tenants, ceiling 5:

```
C. unreadable, ceiling set to 5
  pool activity of a node this manager opened: unreadable
  12 tenants attempted; refusals=0; released=[]
  budget: open=15 ceiling=5 pools=[{"label":"SchemaPgDriver","open":12}]
D. every pool BUSY (a query in flight), ceiling set to 5
  pool activity of a node this manager opened: busy
  12 tenants attempted; refusals=0; released=[]
  budget: open=15 ceiling=5 pools=[{"label":"SchemaPgDriver","open":12}]
E. every pool IDLE (the null run), ceiling set to 5
  12 tenants attempted; refusals=0; released=[... ten names ...]
  budget: open=5 ceiling=5 pools=[{"label":"SchemaPgDriver","open":2}]
```

E is the null run and lands exactly on the ceiling. In C and D the fake manager's `release` was never
reached (`released=[]`), so the decline is `releaseWhenIdle`'s own and not the double's.

**Verdict: `Confirmed`. Blocking.**

**File and line.** `packages/sol/src/isolation/unpublished/connection_lru.ts:210-217` (`atHardCeiling`
yields to a victim it has not proved releasable), with `connection_lru.ts:252-290` and
`packages/sol/src/isolation/unpublished/pool_in_use.ts:97-99`.

Planted and deleted: `packages/sol/lens3_ceiling_probe.ts`, `packages/sol/lens3_pool_probe.ts`.

---

## 2. A model authored the documented default way never receives sol's adapter or its plane's connection

**Claim.** `06-isolation.md:48` names `class Customer extends compose(CustomerSchema, TenantPlane) {}`
as **the default authoring shape**, and `:357` says such a model "is unchanged, because the shim writes
the static for it". Boot assigns `$adapter` and `connection` only to the four classes in
`SOL_BASE_MODELS`. A composed model extends the host's schema class, not one of those four, so it keeps
**Lucid's own adapter** and **no connection**, and Lucid routes it to the host's primary connection. A
tenant-plane model authored this way serves every tenant from one shared set of tables.

**The sequence.** A `schema-pg` host on Lucid 22.

1. `class Customer extends compose(CustomerSchema, TenantPlane) {}`, `registerModel(Customer)`. Both
   compile; `check-model-declarations.mjs` is green.
2. Boot runs `isolation_wiring.boot`. At `packages/sol/src/boot/isolation_wiring.ts:52` it loops
   `SOL_BASE_MODELS` and assigns `connection`; at `:181` it loops the same four and assigns
   `$adapter = unifiedAdapter`. `Customer` is in neither loop and inherits from `BaseModel`.
3. A request enters tenant A. `Customer.$adapter` is Lucid's `Adapter`, whose
   `modelConstructorClient` is
   `this.db.connection((options && options.connection) || modelConstructor.connection)`
   (`node_modules/@adonisjs/lucid/build/src/orm/adapter/index.js:27-31`), and
   `connection(connection = this.primaryConnectionName, options)`
   (`.../build/src/database/main.js:71`), so `undefined` resolves to the host's **primary** connection.
4. Nothing on that path runs: no `planeOf` refusal, no `markUsed`, no `assertConnected`, no
   `.withSchema(backofficeSchemaName)` on a backoffice model, no SCP-04 explicit-client compare, no
   SCP-05 per-statement session check, no read-only plugin firewall. Tenant A's and tenant B's rows are
   the same rows.

`packages/sol/src/models/unpublished/base_models.ts:30-39` describes exactly this consequence set as
the defect ISO-02 closed for `TenantBackofficeModel` — "their queries were never schema-qualified,
SCP-04's explicit-client compare never ran on them, and SCP-05's per-statement session check never ran
on them". It is true today of all four mixins, which are the published default.

It is reachable through typed code even with finding 4 in the way: `new Customer().save()`,
`row.delete()`, `Customer.truncate()` and, on the per-tenant backoffice form,
`Invoice.forTenant(scope, bound)` all compile — the mixin's own `forTenant` is constrained by
`LucidBaseModelClass`, not `LucidModel` — and `buildForTenantQuery` issues
`lucid.query({ client: bound.transaction })`, which is the explicit-client branch SCP-04's compare
lives in and which Lucid's adapter does not have.

**The reproduction.** `npx tsx packages/sol/lens3_adapter_probe.ts` imports the real fixture models,
runs exactly the two loops boot runs with a sentinel adapter and sentinel connection names, then reads
both statics back off every registered model:

```
  FixtureOrder               plane=tenant      connection=undefined        adapter=Lucid's own adapter
  FixtureInvoice             plane=backoffice  connection=undefined        adapter=Lucid's own adapter
  FixturePlanCatalogue       plane=backoffice  connection=undefined        adapter=Lucid's own adapter
  FixtureLedgerEntry         plane=backoffice  connection=host_backoffice  adapter=sol TenantAdapter
  FixtureTaxRate             plane=backoffice  connection=host_backoffice  adapter=sol TenantAdapter
  FixtureDeploymentFlag      plane=central     connection=undefined        adapter=Lucid's own adapter
  FixtureJob                 plane=tenant      connection=undefined        adapter=sol TenantAdapter
  FixtureAuditTrail          plane=backoffice  connection=host_backoffice  adapter=sol TenantAdapter
  FixtureMigrationLock       plane=central     connection=host_central     adapter=sol TenantAdapter
  FixtureShadowed            plane=PlaneUndeclaredError connection=undefined adapter=Lucid's own adapter
  FixtureRedeclared          plane=tenant      connection=undefined        adapter=Lucid's own adapter

  BaseModel.$adapter is the sentinel? false
```

Every composed model gets Lucid's adapter and no connection; every base-class model gets sol's.
`grep -rn "\$adapter\|useAdapter" packages/sol/src` returns exactly one assignment,
`isolation_wiring.ts:181`, over a four-element array (`base_models.ts:57-62`). The last link — what
`db.connection(undefined)` resolves to — is read off Lucid's own compiled source rather than from a
live engine; everything before it is measured in this tree.

**Verdict: `Confirmed`. Blocking.**

**File and line.** `packages/sol/src/boot/isolation_wiring.ts:52` and `:181`, against
`packages/sol/src/models/unpublished/base_models.ts:57` and the four mixins at
`packages/sol/src/models/planes.ts:52, 68, 83, 141`.

Planted and deleted: `packages/sol/lens3_adapter_probe.ts`.

---

## 3. ISO-02's narrowing is absent from two published authoring forms, so an unscoped read of a per-tenant shared-plane relation compiles, registers and passes every gate

**Claim.** ISO-02's statement is that reading a shared-plane relation without saying which tenant "has
no spelling a call site can write". The twenty-two `declare static ...: never` lines exist on exactly
two classes, `TenantBackofficeModel` and the `PerTenantBackofficePlane` mixin. The type `registerModel`
constrains by, `PlaneDeclaredModel`, does **not** require them. So a per-tenant shared-plane model
written on `BackofficeBaseModel` — which sol publishes from `/models` — satisfies the constraint with
every one of the twenty-two statics callable. This is the "a guard passes while the thing it exists to
catch is present" case.

**The sequence.** A host writes

```ts
export class LensSideDoorBase extends BackofficeBaseModel {
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static tenantNull = 'not-null' as const
  static platformRead = { grant: 'shared-plane:read' } as const
}
registerModel(LensSideDoorBase)
```

and then `await LensSideDoorBase.all()`. That compiles. The residual defence is the engine's row
policy, which is the thing ISO-02 exists so as not to depend on, and
`packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts:233-239` prints, for the supported
declined posture, that the plane "now rests on ISO-02's typed entry, ISO-12's choke filter and the CI
scan alone". On such a host the read returns every tenant's rows.

**The reproduction.** I planted that class in
`packages/sol/tests/fixtures/models/lens3_side_door.ts` with an explicit null run beside it:

```ts
export class LensNarrowedTwin extends TenantBackofficeModel { /* the same three statics */ }
registerModel(LensNarrowedTwin)

export async function lensProbe() {
  // @ts-expect-error narrowed to never
  await LensNarrowedTwin.all()
  // @ts-expect-error narrowed to never
  await LensNarrowedTwin.query()
  const e = await LensSideDoorBase.all()               // no annotation: compiles
  const f = await LensSideDoorBase.query().where('x', 1)
  return [e, f]
}
```

`npm run typecheck` → **exit 0**. Both `@ts-expect-error` lines are satisfied, so the narrowing bites
on the form ISO-02 covers, and both unannotated lines compile on the form it does not.

With a wider version of that file (`all`, `query`, `findBy`, `firstOrFail`, `updateOrCreate` on
`LensSideDoorBase`) and the package rebuilt:

```
$ node scripts/check-model-declarations.mjs ; echo EXIT=$?
packages/sol: 14 model(s) over 2 root(s), 8 shim(s) derived from src/models/, 3 planted witness(es), 18 compiled module(s) scanned for a valueless static
...
ISO-05  source-derived per-tenant models: tenant [FixtureJob, FixtureOrder, FixtureRedeclared], backoffice [FixtureInvoice, FixtureLedgerEntry, FixtureTaxRate, LensSideDoorBase]
check-model-declarations: ISO-01's declarations hold
EXIT=0

$ node scripts/check-emitted-statics.mjs ; echo EXIT=$?
check-emitted-statics: ISO-02's narrowed statics are declared on both authoring forms and nothing is emitted for them
EXIT=0

$ node scripts/check.mjs ; echo EXIT=$?
check: OK - 22 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada. ...
EXIT=0
```

The gate names the planted model as a per-tenant shared-plane relation *in its own output* and is green
over it. The only red was `isolation_protected_set.spec.ts`, which compares the source-derived fixture
list against a hand-written list inside the same spec: an in-repo census of this package's fixtures,
with no analogue for a host's own model. It reports the fixture's existence, not the narrowing.

**Verdict: `Confirmed`. Blocking.**

**File and line.** `packages/sol/src/models/backoffice_base_model.ts:9-12` and
`packages/sol/src/models/planes.ts:68-73` (neither carries the twenty-two lines), against
`packages/sol/src/models/registry.ts:78-81` (`PlaneDeclaredModel` does not require them) and
`packages/sol/src/models/unpublished/narrowed_statics.ts:47`.

Planted and deleted: `packages/sol/tests/fixtures/models/lens3_side_door.ts`.

---

## 4. Every Lucid static on a composed model is a compile error, so the default authoring shape has no query surface

**Claim.** On `compose(Schema, TenantPlane)` and `compose(Schema, CentralPlane)` — planes where an
unscoped static is exactly correct — `Model.all()`, `Model.query()`, `Model.find()`, `Model.create()`
and the rest are **TS2684** under `strictNullChecks` alone. A host that follows `06-isolation.md:48`
cannot query its own models, and the obvious escapes (a cast, or abandoning the mixin for a base class)
land on finding 2 or on finding 3.

**The sequence.** A host on the AdonisJS default `strict: true` writes
`class Customer extends compose(CustomerSchema, TenantPlane) {}` and then `Customer.query()`.
`BaseModel.query` carries `this: LucidModel`; the composed class's instance type is not assignable to
`LucidRow`, because `LucidRow.isDirty` is `(fields?: undefined[]) => boolean` while `BaseModel.isDirty`
is `(fields?: string | string[]) => boolean`. ISO-01's own record measured this pair for
`registerModel`'s constraint and attributed it to `exactOptionalPropertyTypes`; it is not that flag.

**The reproduction.** A probe under `packages/sol/tests/fixtures/models/`:

```
$ npm run typecheck
tests/fixtures/models/lens3_compose_probe.ts(9,9):  error TS2684  Customer.all()
tests/fixtures/models/lens3_compose_probe.ts(10,9): error TS2684  Customer.query()
tests/fixtures/models/lens3_compose_probe.ts(11,9): error TS2684  Customer.find(1)
tests/fixtures/models/lens3_compose_probe.ts(12,9): error TS2684  Customer.findOrFail(1)
tests/fixtures/models/lens3_compose_probe.ts(13,9): error TS2769  Customer.findBy('x', 1)
tests/fixtures/models/lens3_compose_probe.ts(14,9): error TS2684  Customer.first()
tests/fixtures/models/lens3_compose_probe.ts(15,9): error TS2684  Customer.create({})
tests/fixtures/models/lens3_compose_probe.ts(16,9): error TS2684  Customer.updateOrCreate({}, {})
tests/fixtures/models/lens3_compose_probe.ts(18,9): error TS2684  Plan.all()
tests/fixtures/models/lens3_compose_probe.ts(19,9): error TS2684  Plan.query()
```

Lines 17 (`truncate`), 21 (`new Customer().save()`) and 22 (`row.delete()`) compiled, which is exactly
the combination that keeps finding 2 reachable.

Attribution, from a second probe in the same file: `class PlainA extends BaseModel {}` →
`PlainA.all()` compiles; `class PlainB extends TenantBaseModel {}` → compiles;
`compose(BaseModel, TenantPlane)` → TS2684; `compose(BaseModel, Nothing)` with a trivial local mixin →
TS2684; `compose(BaseModel, TracksDataChanges)` → compiles, because that mixin is annotated to return
`TBase` (`packages/sol/src/models/tracks_data_changes.ts:124`) while the four plane mixins return their
anonymous class type. Flag attribution:

```
$ npx tsc --noEmit --exactOptionalPropertyTypes false -p tsconfig.json      -> 3x TS2684
$ npx tsc --noEmit --strictFunctionTypes false -p tsconfig.json             -> 3x TS2684
$ npx tsc --noEmit --strict false --strictNullChecks true -p tsconfig.json  -> 3x TS2684
```

Nothing in the tree witnesses this: no spec calls a Lucid static on a composed model, and
`06-isolation.md:452`'s "the narrowing survives the mixin form" reads green for the same reason, since
everything is blocked including what should not be.

**Verdict: `Confirmed`. Blocking.**

**File and line.** `packages/sol/src/models/planes.ts:52-57, 68-73, 83, 141-146` (the four mixins
declare no return type), against `06-isolation.md:48`.

Planted and deleted: `packages/sol/tests/fixtures/models/lens3_compose_probe.ts`.

---

## 5. A two-second database blip at boot permanently removes the only absolute connection bound

**Claim.** The first posture is "a read that fails warns and leaves the configured ceiling alone". On
the host the derivation exists for — one that set `deploymentNodes` and therefore did **not**
hand-compute `maxTenantConnectionsHardCeiling` — "the configured ceiling" is `undefined`, which means
no ceiling at all, for the whole life of the process. There is one call site and no retry.

**The sequence.** A `schema-pg` host, `isolation.deploymentNodes: 4`,
`maxTenantConnectionsHardCeiling` unset (the field's own documentation says "Unset, no ceiling is
derived and the one in `maxTenantConnectionsHardCeiling` stands"), `enforceConnectionCap` unset
(default `false`).

1. The container starts before PostgreSQL finishes its health check — the case the posture was chosen
   for, in those words: "a database that is briefly unreachable at boot must not stop this process from
   starting".
2. `applyDerivedConnectionCeiling` is awaited once from `packages/sol/src/boot/isolation_wiring.ts:143`.
   `readServerConnectionLimits` catches and returns `undefined`
   (`derive_connection_ceiling.ts:155-157`), the function warns and returns `{ kind: 'unreadable' }`
   (`:194-205`), and `setDerivedConnectionCeiling` is never called.
3. The database comes up two seconds later. **Nothing re-derives.**
   `grep -rn "setDerivedConnectionCeiling\|readServerConnectionLimits" packages/sol/src` gives one
   production call site each.
4. `connectionCeiling()` returns `undefined` → `atOrOverCeiling()` is permanently `false` →
   `atHardCeiling()` never refuses; `enforceConnectionCap` is `false`, so `atHardLimit()` never refuses
   either. The process now has no bound of any kind, and a burst of concurrent tenants grows the pool
   toward the active-tenant count, which is the incident `AUDIT-2026-09-14.md` section K is quoted for
   at the top of the same module.

The identical end state is reached by simply not setting `isolation.deploymentNodes` (the
`not-declared` arm). So the field that makes the ceiling derived, and the failure to read the server,
produce the same answer as never having configured anything: one warning, and no control.

**The reproduction.** `npx tsx packages/sol/lens3_derive_probe.ts` against a `Database` double whose
`rawQuery` throws `ECONNREFUSED`:

```
POSTURE 1 (read fails) on a host that set deploymentNodes and no hand ceiling:
  outcome = {"kind":"unreadable"}
  connectionCeiling() = undefined
  atOrOverCeiling() = false  openConnectionCount() = 3
  warnings issued = 1

CONTROL (read succeeds, max_connections=500, 4 nodes):
  outcome = {"kind":"derived","ceiling":121}  connectionCeiling() = 121
```

**Verdict: `Confirmed`. Blocking.**

**File and line.** `packages/sol/src/isolation/unpublished/derive_connection_ceiling.ts:193-206` and
`packages/sol/src/isolation/unpublished/process_connection_budget.ts:109-114`, called once from
`packages/sol/src/boot/isolation_wiring.ts:143`.

Planted and deleted: `packages/sol/lens3_derive_probe.ts`.

---

## 6. The derived ceiling is counted in the wrong unit and read off the wrong server

**Claim.** Two independent subject errors in one arithmetic. (a) The share is a count of **registered
Lucid connections** while `max_connections` is a count of **server sockets**; each registered
connection is a knex pool of `{ min: 2, max: 10 }`. So the fit refusal admits configurations that
exceed the server by 2x at the floor and 10x at the cap, and on a single node it sets the ceiling to
approximately `max_connections` itself. (b) The two numbers are read from `config.centralConnectionName`
while the pool they bound is cloned from `isolation.templateConnectionName` (default `'tenant'`) — a
different Lucid connection, which on a split-cluster host is a different server.

**The sequence (a).** A `schema-pg` host on a default PostgreSQL: `max_connections = 100`,
`superuser_reserved_connections = 3`, `isolation.deploymentNodes: 1`, headroom at its default 10,
`maxTenantConnections` at its default 50, no replicas. Share = 87, appetite = 53, boot is admitted and
the ceiling is installed at **87 registered connections**. Each of those is a knex pool that keeps
`min: 2` sockets alive after first use and opens up to `max: 10`. At roughly 48 concurrently active
tenants the server's 97 non-superuser slots are gone while sol believes it is 39 connections below its
ceiling, so it refuses nothing. That is the incident the module's own opening paragraph says the
derivation exists to prevent.

**The sequence (b).** A host with its tenant plane on its own cluster, which is the reason
`centralConnectionName` and `templateConnectionName` are two fields. `database-pg`'s
`buildTenantConfig` clones the template connection's config and overrides only `connection.database`
(`packages/sol/src/isolation/unpublished/database_pg_driver.ts:76-84`), so every tenant connection
lands on the **template** connection's host. The derivation asks the **central** connection. A 25-slot
registry DB in front of a 2000-slot tenant cluster refuses the boot; the reverse admits a configuration
that exhausts the tenant cluster.

**The reproduction.** `npx tsx packages/sol/lens3_derive_probe.ts`:

```
WHICH SERVER IS ASKED: readServerConnectionLimits queries config.centralConnectionName.
The per-tenant connections are cloned from isolation.templateConnectionName (default "tenant").
  central says max_connections=25 -> share=3, appetite=53; refuses the boot = true
  the TENANT cluster actually has max_connections=2000 -> share would be 496; refuses = false

THE UNIT OF THE SHARE vs THE UNIT OF max_connections (knex poolDefaults is {min:2,max:10}):
  max_connections=100 nodes=1: share=87 appetite=53 admitted=true; at the ceiling this node holds 87 registered connections = 174 sockets at pool.min and 870 at pool.max; fleet at pool.min = 174 against a server with 97 slots
  max_connections=200 nodes=2: share=93 appetite=53 admitted=true; ... fleet at pool.min = 372 against a server with 197 slots
  max_connections=500 nodes=4: share=121 appetite=53 admitted=true; ... fleet at pool.min = 968 against a server with 497 slots
```

A grid of 2520 combinations over `max_connections` {100, 200, 500, 1000, 10000} x `superuser_reserved`
{0, 3, 10} x nodes {1, 2, 4, 10, 50, 100, 1024} x cap {1, 10, 50, 200} x replicas {0, 50} x headroom
{0, 10, 100} gives **1043 admitted configurations whose fleet exceeds the server even at knex's
`pool.min` of 2**. `{ min: 2, max: 10 }` is read off `node_modules/knex/lib/client.js:229-230`.

The one step I did not run is PostgreSQL refusing connection 98. **Not judged, needs an engine** for
that step only; a reader confirms it on a host at its derived ceiling with `SHOW max_connections;`
beside `SELECT count(*) FROM pg_stat_activity WHERE usename = current_user;`. The arithmetic, the unit
mismatch and the wrong subject are measured here.

**Verdict: `Confirmed`. Blocking.**

**File and line.** `packages/sol/src/isolation/unpublished/derive_connection_ceiling.ts:93-105`
(`deriveCeiling` divides sockets and compares the quotient against a count of connections) and
`:133-158` with `:193` (`readServerConnectionLimits` asks `config.centralConnectionName`).

Planted and deleted: `packages/sol/lens3_derive_probe.ts`, scratch grid at `<scratch>/lens3/grid.mjs`.

---

## 7. A healthy tenant refused by a narrow `accepts` set is reported as a corrupt status row, and the job is dead-lettered

**Claim.** When a tenant is serving and the door's `accepts` set omits `'serve'`, the mint fabricates
`reason: 'unrecognised-status'` and `permanence: 'permanent'`. `permanent` is the key every transport
map is read on, so the job is **dead-lettered with `alert: true`**, HTTP answers 403 and a command
exits 3 — over a healthy active tenant, with a diagnostic naming the one reason the classifier reserves
for corrupt or version-skewed data. The comment above that branch asserts the case is unreachable;
`ScopeAdmissionSet` is a non-empty tuple, so `['provisioning']` is a legal set.

**The sequence.** A host writes a provisioning follow-up job that should only run while a tenant is
still provisioning:

```ts
await tenancy.run(tenant, { entry: 'job', accepts: ['provisioning'] }, fn)
```

The tenant finishes provisioning before the job is dequeued, which is the ordinary race.
`admitTenantScope` computes `admission = 'serve'`, `accepts.includes('serve')` is false, and the branch
at `packages/sol/src/scope/active_tenant_scope.ts:119-146` is entered. `disposition.kind` is `'serve'`,
so both ternaries take their else arm: `permanence: 'permanent'`, `reason: 'unrecognised-status'`.

**The reproduction.** `npx tsx packages/sol/lens3_lif_probe.ts`:

```
1. ACTIVE tenant, a door that accepts only `provisioning`: REFUSED reason=unrecognised-status permanence=permanent
    message: Refusing to open a tenant scope for "aaaa...": the tenant is unrecognised-status and the refusal is permanent.
    job verdict: {"disposal":"dead-letter","alert":true}
    http verdict: 403 before-authorizer
    command verdict: exit 3
2. ACTIVE tenant, a door that accepts only `suspended`: REFUSED reason=unrecognised-status permanence=permanent
3. SUSPENDED tenant, a door that accepts only `provisioning`: REFUSED reason=suspended permanence=permanent
4. PROVISIONING tenant, same door (the null run): ADMITTED
5. ACTIVE tenant, a door that accepts serve: ADMITTED
```

3, 4 and 5 are the controls: a real refusal reports its real reason, and the two admitting cases admit.

**Verdict: `Confirmed`. Blocking** — the work never runs again without an operator, and the alert sends
that operator to look at a status column that is fine.

**File and line.** `packages/sol/src/scope/active_tenant_scope.ts:136-146`.

Planted and deleted: `packages/sol/lens3_lif_probe.ts`.

---

## 8. F87's lease is never taken on the one host the divergence was written for

**Claim.** The lease moved from `connect()` to `bindTenantScope` because, on a route group with no
guard middleware, `request.tenant()` mints a scope that no door unwinds. That reasoning is right, and
the consequence is that on exactly that host **no lease is taken at all**, so F87's defect — a holder
doing raw SQL between two statements having its pool released underneath it — is open there. The
divergence's own price paragraph names the migration commands and the warm pool; it does not name this
path.

**The sequence.** A `schema-pg` host with a route group carrying neither `TenantGuardMiddleware` nor
`UniversalMiddleware`. sol supports that: `request.tenant()` carries its own lifecycle floor "just
because a route group forgot the guard middleware" (`request_macros.ts:373-378`).

1. The controller calls `await request.tenant()`. The macro mints the scope and calls
   `driver.connect(scope)` (`packages/sol/src/http/request_macros.ts:386-404`). Nothing calls
   `tenancy.runForRequest`, so `bindTenantScope` never runs and `leaseTenantConnection` is never called.
2. The handler obtains the client and issues raw SQL on it. `markUsed` fires only from `TenantAdapter`
   on a model query, so the grace window never moves.
3. More than `evictionGracePeriodMs` later another tenant arrives. The first connection is outside the
   grace window and unleased, so it is the victim, and `releaseWhenIdle` closes it — its pool is idle
   between two raw statements.
4. The handler's next statement meets `assertConnected`'s "is not established", mapped to a 503.

**The reproduction.** `npx tsx packages/sol/lens3_lease_probe.ts`, the real `SchemaPgDriver`, the real
`bindTenantScope`, cap 1, grace 0:

```
PATH A: request.tenant() with no guard middleware
  is the connection leased? false
  released during the live request: ["tenant_11111111-1111-4111-8111-111111111111"]
PATH B: the same request through the guard middleware
  is the connection leased? true
  released during the live request: []
```

**Verdict: `Confirmed`. Not blocking** — it needs an unguarded route group *and* raw SQL idle past the
grace window, and the symptom is a 503 rather than a wrong answer. Worth recording because the
divergence was taken specifically for this host and leaves it the only one F87 does not cover.

**File and line.** `packages/sol/src/scope/tenant_entry.ts:97-103` (the lease's only site) against
`packages/sol/src/http/request_macros.ts:386-404` (the mint-and-connect that never reaches it).

Planted and deleted: `packages/sol/lens3_lease_probe.ts`.

---

## Retracted

1. **"`isolation.deploymentNodes: 0` divides by zero and installs an infinite ceiling."** Refuted by
   running: `NUMERIC_CONFIG_FIELDS` carries
   `{ path: 'isolation.deploymentNodes', enforce: true, min: 1, max: MAX_DEPLOYMENT_NODES }`
   (`packages/sol/src/boot/numeric_config_fields.ts:60`), `assertConfigBounds` enforces it, and
   `foundationWiring` precedes `isolationWiring` in `packages/sol/src/boot/installers.ts:37-38`, so the
   bounds check runs in an earlier installer's `boot` than the derivation.

2. **"There is a twenty-third Lucid static that reaches a shared-plane relation."** I looked and did
   not find one. `tests/@guarantees/isolation/unit/lucid_static_surface.spec.ts` closes the list in both
   directions against both `Object.getOwnPropertyNames(BaseModel)` and the `LucidModel` interface keys
   read with the TypeScript checker from the installed declarations, and an unclassified name is a red
   spec. The hole in ISO-02 is not a missing name; it is finding 3, the forms the list is not attached
   to.

3. **"The `BackofficePlane` mixin plus a hand-written `scope = 'per-tenant'` opens the same door as
   finding 3."** Measured and it does not: the composed form fails TS2684 for the reason in finding 4,
   not because of any narrowing. Only the `BackofficeBaseModel` form compiles. Worth keeping in view,
   because if finding 4 is repaired by annotating the mixins' return types, finding 3 widens to the
   mixin form on the same day.

4. **"The transient double count in `ConnectionLru.open()` — a name sitting in both `#map` and
   `#pendingReleases` between the `.then` and the `.finally` — causes spurious 503s at the ceiling."** I
   did not pursue it to a reproduction: it over-counts, which is the safe direction for a bound whose
   job is to stay under the server's limit, and the window is one microtask.

5. **"A pooler in front makes the server's answer a lie, as the docblock says."** I believe the
   docblock has it backwards — PgBouncer proxies `current_setting('max_connections')` to the real server
   rather than answering for itself, so the number is the server's while the pooler's
   `default_pool_size` is what actually bounds backends — but there is no PgBouncer here and this is a
   claim about a third party. **Not judged.** It changes nothing about finding 6, whose defect is
   present with no pooler at all.

6. **"`npm run check` is a silent no-op under the wrong Node."** Measured and refuted: under v24.1.0 it
   prints `this script needs Node >= 24.2.0, where import.meta.main exists. This is v24.1.0.` and exits
   2. Wave 2's repair works; the only cost is that npm's lifecycle shell finds a different Node than the
   login shell in this worktree.
