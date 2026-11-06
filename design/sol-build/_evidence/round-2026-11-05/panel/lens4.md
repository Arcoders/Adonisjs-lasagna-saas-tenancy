# Lens 4 (the lens with a side) — consolidated closing round over `43c9aa8..1d4e5f1`

**I was able to make my case.** Four findings, **three blocking**. I ran the suite (baseline
`597 tests, 592 passed, 5 failed`, exit 1, at the declared floor), `npm run check` (exit 0, 24
guards, the one red by declared debt), `npm run typecheck` (exit 0), and the build was run for me.
I planted one mutation and watched it kill exactly one witness by name.

The side was given me because all nine commits were written in one day by the author who then
judged his own repairs. The strongest line it pointed at — *a control's reach was widened and the
thing it now reaches was working* — held three times. My own area (`73ab9e8`, `ec1d006`,
`89595c3`) produced the two worst, and they are the same class as the 4-nov round's worst finding:
**a host that installs sol as documented does not boot.** That finding was closed on 2026-11-04 and
`ec1d006` re-created it on 2026-11-05 from a different direction.

---

## Finding 1 — a host that sets `isolation.deploymentNodes` and leaves `isolation.maxTenantConnections` at sol's own default cannot boot on any PostgreSQL with `max_connections` under 543

**Claim.** `ec1d006` multiplied the fit refusal's appetite by `pool.max` while leaving
`DEFAULT_MAX_TENANT_CONNECTIONS` at 50, so the default configuration now wants 530 server sockets.
A single-node host on a stock PostgreSQL is refused at boot with `IsolationConfigException`. Before
`ec1d006` the same host booted and installed a ceiling.

**The sequence.** A `schema-pg` host, one node, `config/database.ts` with no `pool` block (so knex's
own `{ min: 2, max: 10 }`), PostgreSQL at its stock `max_connections = 100`,
`superuser_reserved_connections = 3`, and nothing set under `isolation` except what sol tells the
operator to set.

1. The host boots without `deploymentNodes`. `applyDerivedConnectionCeiling` returns
   `{ kind: 'not-declared' }` and warns: *"Declare how many processes share this PostgreSQL server
   and sol will divide its capacity for you."*
2. The operator follows that warning and sets `isolation.deploymentNodes: 1`.
3. The next boot refuses. `registrations = 50 + 0 + 3 = 53`; `appetite = 53 * pool.max = 530`;
   `share = floor((100 - 3 - 10) / 1) = 87`. `87 < 530`, so `derive_connection_ceiling.ts:429`
   takes the refusal branch and `:456` throws out of `isolation_wiring.ts:208`, which is awaited in
   the provider's `boot()`. The process does not start.
4. To start, the operator must lower `isolation.maxTenantConnections` to **5** — one tenth of sol's
   own default. `6` is still refused.

**The reproduction.** `C:\lasagna-round\wt4\probe-boot-refusal.mjs`, driving the real
`applyDerivedConnectionCeiling` over the real resolved config and the built sources:

```
### DEFAULT maxTenantConnections, deploymentNodes: 1, stock PG (max_connections=100)
    resolved maxTenantConnections = 50
    RESULT: THREW IsolationConfigException
    message: ... this node's share is 87 server connection(s). It wants 530 at peak, because each
    registered connection is a knex pool of up to 10 (min 2) ...
### DEFAULT maxTenantConnections, deploymentNodes: 1, PG max_connections=500
    RESULT: THREW IsolationConfigException
### DEFAULT maxTenantConnections, deploymentNodes: 1, PG max_connections=543
    RESULT: booted, outcome = {"kind":"derived","ceiling":265}
### DEFAULT maxTenantConnections, deploymentNodes: 2, PG max_connections=1000
    RESULT: THREW IsolationConfigException
```

`C:\lasagna-round\wt4\probe-ceiling.mjs` gives the old arithmetic beside the new one:

```
--- the OLD (pre-ec1d006) refusal: appetite counted in REGISTRATIONS ---
stock PG 100, single node: share=87 vs appetite(registrations)=53 -> boots, old installed ceiling=87
```

confirmed against the diff: `ec1d006` replaced
`appetite: maxTenantConnections + replicaConnections + infrastructure` with
`appetite: registrations * pool.max` (`derive_connection_ceiling.ts:164`).

**The corollary, which is why the refusal is not merely strict but incoherent.** The refusal is
calibrated on `pool.max` and the bound it installs is calibrated on `pool.min`
(`derive_connection_ceiling.ts:168`). `C:\lasagna-round\wt4\probe-ceiling-binds.mjs` swept 25,200
configurations:

```
grid: 25200 configurations, 16224 REFUSED at boot, 8976 boot
of the 8976 that boot, 0 have a derived ceiling below their own registration appetite
worst peak-socket overshoot among the configurations that BOOT:
  max_conn=400 nodes=1 cap=1 pool={1,100}: share=400 sockets, installed ceiling=400 registrations,
  which at pool.max is 40000 sockets = 100.0x the share
```

So **64% of the grid is refused at boot**, and on every one of the 8,976 that boot the derived
ceiling sits at or above the registration appetite the host configured, which means
`isolation.maxTenantConnections` binds first and the derived ceiling cannot be reached by a
conforming pool. The derivation's whole runtime effect on a conforming host is nil; its only effect
is a refusal that rejects two thirds of plausible configurations. The peak over-subscription the
refusal refuses the first host for is still fully reachable by the hosts that pass it, because a
registration ceiling computed on `pool.min` does not bound sockets.

**The instrument, in one sentence of context.** Every "fits" witness in
`isolation_connection_ceiling.spec.ts` seeds `maxTenantConnections: 5`, and its own comment records
that the previous value of 20 was lowered because it "reads as comfortable and is in fact 230
sockets against 46". No witness anywhere exercises the resolved default. I planted
`appetite: registrations * Math.max(1, pool.min)` at `derive_connection_ceiling.ts:164` — the one
knob that decides whether a default host boots — and the suite went to
`597 tests, 591 passed, 6 failed` with exactly one named failure:

```
> the derived connection ceiling / a configuration that cannot fit refuses the boot and names every number
ℹ AssertionError: expected 'multitenancy: this node\'s share of t…' to include 'wants 530 at peak'
```

The behavioural halves of both the refusal case and the fit case passed under **both** units. The
only thing in the suite that discriminates the unit is a substring of a log message. Plant restored;
`git diff` clean.

**Verdict: Confirmed. Blocking.** This is not a repair of one of the twenty that failed; it is a new
defect introduced by the repair of findings 13 and 14.

**File and line.** `packages/sol/src/isolation/unpublished/derive_connection_ceiling.ts:164` (the
appetite unit), `:168` (the ceiling unit), `:429` and `:456` (the refusal);
`packages/sol/src/boot/isolation_wiring.ts:208` (awaited in `boot`).

---

## Finding 2 — the same configuration has two fates decided by whether the database answered at boot, and the "one 503 per shed cycle" price is unbounded on a warm node

**Claim.** `ec1d006` gives the fit judgement two verdicts for one configuration: `refuse` at boot
and `warn`-and-install on the retry. The host whose database was briefly down at boot therefore
serves its configured fleet and is later put permanently over a ceiling it cannot shed back under,
answering 503 to every new tenant indefinitely — a state the same function refuses to let a healthy
host start in.

**The sequence.** The same host as Finding 1, with PostgreSQL unreachable for the few seconds the
process boots.

1. Boot. The server read fails, so `derive_connection_ceiling.ts:398` arms the retry, warns, and
   installs no bound. The process starts, correctly, by the posture of 2026-11-01.
2. The node serves and warms up to its configured cap: 50 tenant registrations plus the three
   infrastructure ones. `openConnectionCount()` is 53, `atOrOverCeiling()` is false. Every admission
   is granted, correctly.
3. The database comes back. The next `connect()` fires `retryDerivedConnectionCeiling()`
   (`pooled_pg_driver.ts:274`). The retry runs with `onUnfittable: 'warn'`
   (`derive_connection_ceiling.ts:405`), so it does **not** throw; it warns at `:458` and installs
   the bound at `:465`. The installed ceiling is **43**.
4. The node is now 53 against a ceiling of 43. Every new-tenant admission is a 503.
5. Its 50 existing tenants are healthy and under traffic, so every entry is inside its 30s in-use
   grace window, so `#victim()` yields nothing, so the shed `atHardCeiling()` kicks
   (`connection_lru.ts:251`) is a no-op. The node never returns under its bound. The only route out
   is a restart — with a configuration sol would refuse to boot.

**The reproduction.** `C:\lasagna-round\wt4\probe-retry-collapse.mjs`:

```
=== ROUTE A: the database is UP when this host boots ===
    THREW IsolationConfigException -> the process does not start.
=== ROUTE B: the SAME host, database DOWN when it boots ===
    boot outcome: {"kind":"unreadable"}
    ceiling after boot: undefined (no bound at all)
    a retry is owed: true
      openConnectionCount() = 53 (50 tenant + 3 infrastructure)
      atOrOverCeiling() = false -> every admission is granted, correctly
    the database comes back; the next connect() fires the retry
      retry still owed: false
      ceiling now installed: 43
      atOrOverCeiling() = true
```

`C:\lasagna-round\wt4\probe-locked-pool.mjs`, against the real `ConnectionLru` with a release that
always succeeds:

```
node holds 50 warm tenant connections; openConnectionCount() = 53
the post-boot retry installs ceiling = 43 -> atOrOverCeiling() = true
every existing tenant stays warm (touched inside the 30s grace window);
tenant 51 keeps arriving:
  admission attempts: 25, refused (503): 25
  release() was asked to close a connection: 0 time(s)
  pool size after 25 refusals: 50
  atOrOverCeiling() still = true

--- the same node once traffic stops touching them (clock advanced past grace) ---
  refused (503): 25  pool size now: 25
  so each 503 buys exactly one shed: 25 refusals to drop 25 connections.
```

Two things that matter against the commit message. `atHardCeiling`'s docblock
(`connection_lru.ts:239-244`) states the price as *"one 503 per shed cycle"* and *"a refusal is one
503 and not a permanent wall and the next admission finds room"*. Measured: on a warm node the shed
never happens and the wall **is** permanent; on a quiet node the price is one 503 per **connection
shed**, so a node that must drop ten connections pays ten 503s. A 503 is the only thing that
reduces the pool — the existing-connection early return in `connect()` never calls
`evictIfNeeded()`, so a node holding only already-connected tenants stays over its bound with no
shed at all.

I am not arguing that refusing at the ceiling is wrong. I am arguing that `ec1d006` converted
"refuse to start, with every number in the sum named" into "start, serve, and then run permanently
degraded with the same numbers in a log line", and that which one a host gets is decided by the
availability of its database during the few seconds it boots.

**Verdict: Confirmed. Blocking.** Partly a consequence of Finding 1: if the appetite unit were
coherent the installed bound would not land below the host's own working set.

**File and line.** `packages/sol/src/isolation/unpublished/derive_connection_ceiling.ts:398-411`
(the retry's arming), `:405` (`onUnfittable: 'warn'`), `:455-458` (warn instead of throw), `:465`;
`packages/sol/src/isolation/unpublished/connection_lru.ts:246-253` and `:295-309`.

---

## Finding 3 — `withTenantRls`'s published `connectionName` option is silently dropped on the branch `4ecdb93` added, so host code is redirected to a different database connection with no refusal

**Claim.** `4ecdb93` gave `withTenantRls` a scope-minted route. That route takes no connection name,
and the branch that selects it guards only on `options.transactor`. A host that passes
`connectionName` inside an active scope for the same tenant now runs its RLS-scoped transaction on
the connection the driver derives, not the one it named. Before `4ecdb93` it ran on the named one.

**The sequence.** A `rowscope-pg` host — the driver `withTenantRls` exists for — with a second Lucid
connection registered in `config/database.ts`, say `reporting_replica`, and existing code:

```ts
await withTenantRls(tenant.id, (trx) => trx.from('posts').where(...), {
  connectionName: 'reporting_replica',
})
```

1. The call happens inside a request, so `tenancy.currentScope()` returns a scope for that same
   tenant, and no `transactor` is supplied.
2. `rls.ts:180` takes the minted branch, because its condition is
   `options.transactor === undefined && active?.tenantId === tenantId`. `connectionName` is not in
   the condition and is not passed on: `withScopedTenantRls(active, gucName, fn)` has no parameter
   for it (`scoped_tenant_rls.ts:27`).
3. `openScopedTransaction` resolves the connection from the driver, and its own docblock says so in
   those words: *"THE CONNECTION NAME IS ASKED OF THE DRIVER AND NEVER OF THE CALLER."* So the
   option is structurally unreachable on that branch.
4. The host's transaction opens on the tenant plane's connection. Under `rowscope-pg` that is the
   central connection. No warning, no refusal, no deprecation. The published docblock for the option
   still reads *"Lucid connection name. Omit to use the default connection."*

**The reproduction.** `C:\lasagna-round\wt4\probe-connectionname-dropped.mjs`, driving the real
`withTenantRls` through the real scope seams over the built sources:

```
host called: withTenantRls(id, fn, { connectionName: 'reporting_replica' })

  connection(s) the scope mint opened : ["tenant_acme"]
  connectionName on the client handed to fn : tenant_acme

  'reporting_replica' was NEVER opened.

  control, outside any scope with an explicit transactor:
    opened: ["reporting_replica (caller transactor)"]  client: reporting_replica
```

**Why I read this as the same class as finding 20 itself.** The repair's own docblock reasons
explicitly about one of the two options in that interface — *"A caller-supplied `transactor`:
honoured, because that argument exists so a caller can say which transactor to use and overriding it
here would make the option a suggestion"* — and `connectionName` is the same kind of statement by
the same caller, declared two fields above `transactor` in the same `WithTenantRlsOptions`. Neither
of the two new witnesses in `scoped_transaction.spec.ts` passes `connectionName`, and the commit
message notes there was no spec over `withTenantRls` at all before this.

Where the named connection points at a read replica, the consequence is that the work silently moves
to the primary. Where it points at a different server, the queries move to a different database; what
happens then depends on whether a same-named relation exists there, which is **not judged, needs an
engine**. The query a reader could run on the two servers is
`select current_database(), inet_server_addr(), current_setting('app.tenant_id', true)` inside the
callback.

**Verdict: Confirmed** (the redirect). **Blocking**, for any host that passes a documented published
option.

**File and line.** `packages/sol/src/isolation/rls.ts:180-181`;
`packages/sol/src/isolation/unpublished/scoped_tenant_rls.ts:27`;
`packages/sol/src/isolation/rls.ts:99` (the option that is now dead on that branch).

---

## Finding 4 — finding 15's repair is a boot-time snapshot of the model registry, and in the ordinary AdonisJS import order it does not take

**Claim.** `89595c3` fixed finding 15 by widening boot's two loops from `SOL_BASE_MODELS` to
`new Set([...SOL_BASE_MODELS, ...registeredModels()])`. Nothing re-runs those loops, and a host
model reaches the registry when its module is first imported, which in an ordinary AdonisJS app is
after the provider has booted. Such a composed model still gets neither sol's adapter nor its
plane's connection, which is the state finding 15 describes.

**The sequence.** A `schema-pg` host with a model written the way `06-isolation.md` names as the
default:

```ts
// app/models/customer.ts
export default registerModel(class Customer extends compose(CustomerSchema, TenantPlane) {})
```

1. `app.boot()` registers and boots providers. Sol's `isolation_wiring.boot()` runs its two loops
   over the registry (`isolation_wiring.ts:73` and `:248`). Nothing has imported
   `app/models/customer.ts`, so the registry holds only sol's own two chain models.
2. `app.warmUp()` imports the preload files. `app.start()` runs. A request arrives, the router
   lazily imports the controller, the controller imports `app/models/customer.ts`, and
   `registerModel(Customer)` runs — after both loops are done.
3. `Customer` keeps the `$adapter` it inherits through its prototype chain, which Lucid's own
   provider set (`node_modules/@adonisjs/lucid/build/providers/database_provider.js:142`:
   `BaseModel.$adapter = new Adapter(db)`), and has no `connection`. Lucid routes it to the host's
   default connection with no schema qualification and no SCP-04 compare at the adapter.

**The reproduction.** `C:\lasagna-round\wt4\probe-model-snapshot.mjs`, running the two loop bodies
verbatim over the real `planeOf`, `SOL_BASE_MODELS`, `registerModel` and the real mixins:

```
=== CASE 1: the host imports its models BEFORE sol boots (registry populated) ===
    compose(BaseModel, TenantPlane)    $adapter is sol's: true   connection: undefined
    compose(BaseModel, Backoffice)     $adapter is sol's: true   connection: backoffice

=== CASE 2: the host imports its models AFTER sol boots (the ordinary app) ===
    registered at sol boot: 0 models
    registered after boot: 2 models
    nothing re-runs the loops, so:
    compose(BaseModel, TenantPlane)    $adapter is sol's: false  connection: undefined
    compose(BaseModel, Backoffice)     $adapter is sol's: false  connection: undefined
```

The lifecycle half is from the installed AdonisJS: `application-TLzZVFOE.js`'s `boot()` runs
`providersManager.register()` then `.boot()` then the `booted` hooks, and `warmUp()` — which calls
`preloadsManager.use(...).import()` — runs **after** `boot()` completes.

**The instrument.** Finding 15's own witness, `base_models.spec.ts`, calls
`__resetModelRegistryForTests()` and `registerModel(ComposedBackoffice)` at lines 236-237 and only
*then* `await isolationWiring.boot!(ctx)`. It exercises Case 1 exclusively. The ISO-12 case below it
is titled, in the tree, *"a model registered before boot comes back already hooked"*, so the
before-boot order is the only order anything in this file observes. This is the licensed instrument
finding: the witness passes while the thing it exists to catch is present in the ordinary order.

**What survives, stated so this is not read as worse than it is.** `45785bd` put SCP-05's
per-statement session check and SCP-04's statement-time compare on
`ModelQueryBuilder.prototype.execQuery` (`statement_gate.ts:86-106`), which is process-wide, so a
late-registered model still gets both — the compare on transactions, since it is gated on
`isTransaction === true`, and the session check on every statement. What does not survive is the
routing: sol's adapter is where the tenant plane's connection is asked of the driver per query, so a
composed tenant-plane model registered after boot queries the host's default connection with no
tenant schema. Under `schema-pg` that is the public schema. Whether that reads an empty table, fails
with `relation does not exist`, or writes into a shared relation is **not judged, needs an engine**;
the query is `select current_schema(), current_setting('search_path')` issued from inside such a
model's query.

Note also that the registry is read the same way by `registerRelationScopeHooksFromRegistry()` and
by `deriveScopedRelations(registeredModels(), ...)` in the same `boot()`. Those are pre-existing, and
`sol_chain_models.ts:9-24` is the repository already writing down that registry membership is a
property of the module graph. What is new in `89595c3` is that `$adapter` and `connection` joined
that dependency, where before they travelled down the prototype chain and could not be missed by
timing.

**Verdict: Confirmed** (the snapshot and the resulting statics). **Not blocking on its own**, because
the per-statement controls still reach such a model and the symptom for a `schema-pg` host is most
likely a loud failure rather than a silent cross-tenant read — but it **is a repair of one of the
twenty that did not take**, namely finding 15, and that is the distinction this round was asked to
draw.

**File and line.** `packages/sol/src/boot/isolation_wiring.ts:73` and `:248`;
`packages/sol/tests/@architecture/contracts/base_models.spec.ts:236-237`.

---

## Retracted

Seven arguments I built with the side and then abandoned on measurement.

1. **"The retry's warning is swallowed, because `ctx.warnWhenBooted` defers to an `app.booted` hook
   that has already fired."** This would have made Finding 2 silent, which is the R6 shape the
   commit claims to avoid. **Refuted:** `node_modules/@adonisjs/application/build/application-TLzZVFOE.js:2548`
   is `async booted(handler) { if (this.isBooted) await handler(this); else this.#hooks.add(...) }`
   — the handler runs immediately on an already-booted app. The warning does reach the logger.

2. **"`atHardCeiling()`'s always-yes does not actually bound the process, because `connect()` checks
   and then acts across an `await`."** **Refuted** by reading the real control flow at
   `pooled_pg_driver.ts:220-294 (connect)`: `await this.lucid()` and `await settlePending(name)` both happen
   *before* the check, and between `atHardCeiling()` and `db.manager.add()` + `touch()` there is no
   await at all. The sequence is synchronous within one microtask, so two concurrent admissions
   cannot both pass at `ceiling - 1`. The bound holds.

3. **"The shed kicked from the refusal makes a burst of concurrent refusals empty the pool at once,
   so a traffic spike at the ceiling costs every idle connection and a wave of cold reconnects."**
   **Refuted on measurement:** `probe-locked-pool.mjs` shows 25 refusals shed 25 on a quiet pool and
   0 on a warm one — but the old body admitted on each of those 25 and `connect()` then called
   `evictIfNeeded()` once per admission, so the shed *rate* is unchanged. What changed is the 503,
   which is Finding 2, not a second defect.

4. **"`registerSecretColumn` refuses a contradiction only between two registered rows, so a
   satellite can override sol's own baseline context for `tenant_webhooks.secret` and the rotation
   tool will make the column unreadable."** The override is real — `secretAtRestColumns()` merges
   with the registered map last, and its docblock says a registered row wins — but **refuted as
   corruption:** `tenant_secrets_reencrypt.ts:91` passes the *same* `targetContext` to
   `classifySecretRotation` that `:109` writes with, so a wrong context fails to decrypt and the row
   is counted in `failed` rather than rewritten. Visible, not silent. Downgraded below the bar.

5. **"`044cf63` deleted `PlanDefinition` and `PlansConfig` but `NUMERIC_CONFIG_FIELDS` still names
   three `plans.*` paths, so boot navigates config paths that no longer exist."** **Refuted:** all
   three rows at `numeric_config_fields.ts:153-166` carry `enforce: false`, and the file's own
   contract is that an exempt row is "registered for guard coverage only"; `assertConfigBounds`
   navigates only enforced fields. Nothing reads them at runtime.

6. **"The rewrite of `platform_tenant_entry.spec.ts` in `45785bd` weakened it: two assertions were
   deleted, including an `assert.throws` over a builder shape the gate does not recognise."**
   **Refuted:** the deleted assertions refused at *query* time; the replacement refuses at *boot*
   time, `installStatementGate` throwing `/no execQuery on its prototype/` with the message "a funnel
   the gate cannot find must stop the boot, not leave every statement unchecked". Earlier and
   broader, not weaker.

7. **"A composed model registered after boot (Finding 4) loses SCP-05's per-statement session check
   and SCP-04's compare, so a revoked platform session keeps reading through it."** **Refuted:**
   `45785bd` moved both onto `ModelQueryBuilder.prototype.execQuery`
   (`statement_gate.ts:86-106`), which is patched process-wide and reached by inheritance, and the
   compare's model gate is `declaredPlane(model)`, which a composed model satisfies. Finding 4 is
   narrowed to the routing half because of this measurement.

---

## What I planted, and the state of the worktree

One source mutation, at `derive_connection_ceiling.ts:164`, changing the appetite unit from
`pool.max` to `pool.min`. Suite went `597 tests, 591 passed, 6 failed`, killing
`the derived connection ceiling / a configuration that cannot fit refuses the boot and names every number`
by name — not the known Windows flake, which is `a connection a live scope holds survives cap
pressure`. Restored by hand; `git diff --stat` is empty. I ran no `git checkout`, `restore`, `stash`,
`reset` or `clean`, created no worktree, and touched nothing in `C:\LASAGNA`.

Left in `C:\lasagna-round\wt4` as untracked probe files: `probe-ceiling.mjs`,
`probe-boot-refusal.mjs`, `probe-retry-collapse.mjs`, `probe-ceiling-binds.mjs`,
`probe-locked-pool.mjs`, `probe-model-snapshot.mjs`, `probe-connectionname-dropped.mjs`, and their
captured outputs. They import only built sources and write nothing.

## Declared debt I did not report as findings

The `evictionGracePeriodMs: 0` flake in `a connection a live scope holds survives cap pressure` (I
did not reproduce it; it did not fire in either of my two full runs) and
`isolation.deploymentNodes` having no default. Finding 1 is about what happens when that field *is*
set, which is a different subject from the absent default, and the path to it is sol's own
`not-declared` warning telling the operator to set it.
