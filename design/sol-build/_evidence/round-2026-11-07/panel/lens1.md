# Closing round over `f19aa7f` — LENS 1

Focus: **a control whose scope widened and now refuses something that used to work**, over the five
controls `f19aa7f` widened. Worktree `C:\lasagna-round\lens1`, detached at `e520c5a`.

Baseline confirmed before and after every plant: `sol test harness: 617 tests, 612 passed, 5 failed`,
the five declared `isolation_provider_wiring.spec.ts` names and **no sixth name**.

Everything below was run. Where a number appears it came from a command whose output is quoted.
Five throwaway probe scripts were written under `packages/sol/`, run with `npx tsx`, and **deleted**;
three source plants were made and restored with `git checkout --`. The restores were verified with
`git status --short` (empty) **and** by re-reading the failure count (617/612/5, five declared names).

---

## 1. FINDINGS

### Finding 1 — BLOCKING. A nine- or ten-node fleet on a stock PostgreSQL serves exactly ONE tenant per process, for ever, and finding 7's own repair is what makes the wall permanent

**What it is.** `#victim(ignoreGrace = true)` now skips the entry that is LAST in insertion order
(`connection_lru.ts:256`, `:260`). That exclusion is correct for the one caller it was written for,
`evictIfNeeded()` reached from `connect()`'s **tail**, where `touch(name)` has already made the name
being admitted the newest. It is applied to the other `ignoreGrace` caller too, `atHardCeiling()`
(`connection_lru.ts:338`, `:346`), which runs at the **top** of `connect()`
(`pooled_pg_driver.ts:277`) before `db.manager.add(name)` and `touch(name)`
(`pooled_pg_driver.ts:292`, `:294`). At that call there is no entry being admitted to protect, so
when the pool holds exactly ONE connection the shed can find nothing, for ever.

**The route a host takes.**

1. Operator sets `isolation.deploymentNodes = 10` (or 9) and leaves everything else default. Stock
   PostgreSQL: `max_connections 100`, `superuser_reserved_connections 3`, default headroom 10,
   template `pool.min 2`.
2. Boot: `applyDerivedConnectionCeiling` derives `share = 8`, `ceiling = 4`. `4 > INFRASTRUCTURE_CONNECTIONS (3)`,
   so the new `unservable` refusal does **not** fire and the node boots clean.
3. Tenant A's first request: `driver.connect(scopeA)` → `open` goes 3 → 4. `atOrOverCeiling()` is now
   true for the life of the process unless something is shed.
4. Tenant B's first request: `connect()` → `atHardCeiling()` → `atOrOverCeiling()` true →
   `#victim(true)` skips the only entry because it is also the newest → `undefined` → warning says
   "none evictable" → `evictIfNeeded()` finds the same nothing → `return true` → `TenantConnectionLimitException` (503).
5. Step 4 repeats for every tenant that is not A, for the life of the process. Tenant A keeps working
   (`db.manager.has(name)` short-circuits at `pooled_pg_driver.ts:236`). `atHardCeiling` is the
   **unbypassable** tier, so provisioning, migration, the warm pool and the doctor are refused too.

**Reproduced.** Probe D on the real `ConnectionLru` with the real process budget:

```
--- ceiling 4 (ten nodes, stock PostgreSQL): ONE tenant connection open ---
  ceiling=4 infra=3 pool=1 open=4 atOrOverCeiling=true
  atHardCeiling -> true; released=[]; pool now 1; open now 4
  second attempt -> true; released=[]; pool 1; open 4

--- ceiling 5: TWO tenant connections open ---
  ceiling=5 infra=3 pool=2 open=5 atOrOverCeiling=true
  atHardCeiling -> true; released=[tenant_a]; pool now 1; open now 4
  second attempt -> false; released=[tenant_a]; pool 1; open 4
```

At pool size 2 the shed works and the next admission succeeds, which is finding 6's repair holding.
At pool size 1 the pool is a wall.

**Planted and watched.** Removing only `if (ignoreGrace && index === newest) continue`
(`connection_lru.ts:260`) and re-running the same probe:

```
--- ceiling 4 (ten nodes, stock PostgreSQL): ONE tenant connection open ---
  atHardCeiling -> true; released=[tenant_a]; pool now 0; open now 3
  second attempt -> false; released=[tenant_a]; pool 0; open 3
```

So the wall is `f19aa7f`'s, not pre-existing. Restored with `git checkout --` and re-verified.

**The node counts are not a corner.** Probe E over the real `deriveCeiling` with the real
`connectionAppetite`, stock server, default headroom, knex default pool:

```
nodes= 8 share=10 ceiling= 5 -> tenant slots = 2
nodes= 9 share= 9 ceiling= 4 -> tenant slots = 1
nodes=10 share= 8 ceiling= 4 -> tenant slots = 1
nodes=11 share= 7 ceiling= 3 -> tenant slots = 0
```

Nine and ten nodes are the band this bites. Eleven and above is the band the new `unservable`
refusal catches, so `f19aa7f` closed the band one slot below this one and opened this one in the
same commit. A host that set `isolation.maxTenantConnectionsHardCeiling = 4` by hand is in the same
state, because `connectionCeiling()` is `Math.min(derived, configured)`.

`connection_lru.ts:260`, `connection_lru.ts:346`, `pooled_pg_driver.ts:277`. The same shape exists on
the read-only clone path at `pooled_pg_driver.ts:190`, where `atHardCeiling()` likewise runs before
`touch(roName)` at `:216`.

---

### Finding 2 — BLOCKING. `unservable` on the RETRY path leaves the process with no absolute bound and disarms the retry, which is exactly the state findings 13 and 14 condemned

**What it is.** The new fourth verdict installs nothing (`derive_connection_ceiling.ts:533`–`:555`)
and the retry disarms on it (`derive_connection_ceiling.ts:416`). On the boot path that is a throw
and the node is refused, which is the decision. On the **retry** path it means the process holds no
derived ceiling, `connectionCeiling()` answers `undefined` when the host set no
`maxTenantConnectionsHardCeiling`, and nothing will ever look again.

**The route a host takes.** Same ten-plus-one host, but the database is briefly away at boot, which
is the posture the design deliberately does not refuse:

1. `isolation.deploymentNodes = 11`, no `maxTenantConnectionsHardCeiling` (the host set node count
   precisely so it would not have to compute a ceiling by hand).
2. Boot: `readServerConnectionLimits` throws (`ECONNREFUSED`) → warn, `kind: 'unreadable'`, retry
   armed, boot continues. **This is finding 14's repair working.**
3. First tenant connection, 30s later: `retryDerivedConnectionCeiling()` at
   `pooled_pg_driver.ts:275` fires. The server is back and answers 100/3. Derivation = 3 ≤ 3 →
   `onUnfittable: 'warn'` → **warn, install nothing, return `unservable`** → the caller at
   `derive_connection_ceiling.ts:416` **disarms the retry**.
4. The process now serves with `connectionCeiling() === undefined` for its whole life:
   `atOrOverCeiling()` is false always, `atHardCeiling()` is false always, no pool reclaims against
   the budget, and `openConnectionCount()` grows toward `maxTenantConnections` (default 50) times
   `pool.max` sockets — on a server that has 87 usable connections for 11 processes.

**Reproduced.** Probe C, driving `applyDerivedConnectionCeiling` with a stand-in `Database`:

```
--- A. server readable at boot, 11 nodes (the host the commit names) ---
A THREW (boot refused): multitenancy: this node's derived connection ceiling is 3 registered connection(s) and sol holds 3 before any tenant exists ...
A ceiling now: undefined | atOrOverCeiling: false

--- B. same host, DB briefly away at boot, then back ---
B2 boot outcome (flaky, first read fails): {"kind":"unreadable"}
B2 retry pending: true
B2 retry pending AFTER the retry: false
B2 ceiling AFTER the retry: undefined
B2 atOrOverCeiling: false | open: 3
```

The same configuration, on the same server, gives two opposite outcomes decided by a transient:
**refused at boot** if the database happened to be up, **unbounded for ever** if it happened to be
down for one read. The second is the state `derive_connection_ceiling.ts`'s own `onUnfittable`
docblock calls "leave it unbounded, which is finding 14".

**Two secondary facts measured on the same run.** The `unservable` warning the operator sees on the
retry path says "this node **would** admit 0 tenant connection(s) and refuse every request for one",
which describes the boot behaviour; on the retry path nothing is installed and the node refuses
nothing. And the retry's own inline comment at `:413` still says "The retry says it and installs the
bound", which this branch does not. I am not reporting the wording; I am reporting that the one
diagnostic for this state tells an operator the opposite of what the process will do.

`derive_connection_ceiling.ts:533`, `:548` (the `warn` + no install), `:555`, `:416`.

---

### Finding 3 — BLOCKING. Sol's own documented `useTransaction(trx)` spelling now 500s on three legitimate routes, one of which is a SAVEPOINT inside sol's own sanctioned mint

**What it is.** `knexTransactionOfBuilder` (`scoped_transaction.ts:268`) is asked last in the `held`
chain (`statement_gate.ts:140`–`:145`), so any client with knex's `transacting === true` now reaches
`assertClientBelongsToScope`. That is the stated intent. The three routes below are ones a host
reaches without doing anything sol forbids, and all three ran at `f74a0ad`.

**Route A — a savepoint inside `scope.transaction`.** `ScopedTransaction` is
`TransactionClientContract`, so `trx.transaction(cb)` is typed and available. Lucid's
`TransactionClient.transaction` is `this.knexClient.transaction(options)`
(`node_modules/@adonisjs/lucid/build/src/transaction_client/index.js:218`), and knex's `makeTxClient`
builds the nested client as `Object.create(client.constructor.prototype)` with `transacting = true`
(`node_modules/knex/lib/execution/transaction.js:342`, `:348`). `brand()` writes the sol brand as an
**own, non-enumerable** property of the parent trxClient (`scoped_transaction.ts:177`), and
`Object.create(prototype)` does not inherit own properties of the parent object. So the savepoint
carries `transacting === true` and no brand.

```ts
await scope.transaction('tenant', async (trx) => {
  await trx.transaction(async (nested) => {
    await Order.query().useTransaction(nested).update({ total: 1 })   // E_SCOPED_TRANSACTION_MISMATCH / unbranded-client
  })
})
```

**Route B — `withTenantRls(tenantId, fn, { transactor })` inside a same-tenant scope.** `f19aa7f`
made `wouldMintFromScope = options.transactor === undefined && sameTenantScope` (`rls.ts:216`), which
is finding 10's repair. A caller who passes `transactor` therefore falls through to the carried path
and gets a plain `db.transaction()`, and `withTenantRls`'s published docblock (`rls.ts:120`) tells
them in those words to pass that `trx` to every tenant-scoped query inside `fn`, naming
`model.useTransaction(trx)`. That now 500s. The `connectionName` refusal three lines up
(`rls.ts:220`) **recommends this exact remedy**: "pass your own transactor opened on that connection
if you mean to leave the scope's."

**Route C — a backoffice-plane model inside a plain transaction with NO tenant scope.** Sol's own
stub scaffolds `Tenant extends BackofficeBaseModel`, and administering the registry outside any
tenant scope is the ordinary case: an ace command, a seeder, a platform console, a migration script.

```ts
const trx = await db.transaction()
await Tenant.query().useTransaction(trx).where('status', 'suspended').update({ status: 'active' })
// E_SCOPED_TRANSACTION_MISMATCH / no-scope: "No tenant scope is active, so no client can belong to one."
```

**Reproduced.** Probes A and B, driving the real `installStatementGate` over a builder inheriting
`ModelQueryBuilder.prototype`, with the real `brand`, the real mint and the knex client shape read
out of the installed knex:

```
CASE1 handed a client: true
CASE1 RESULT: REFUSED -> E_SCOPED_TRANSACTION_MISMATCH | refusal = unbranded-client | ran.count = 0
CASE1 message: Refusing a tenant-plane query: the explicit transaction client was not minted by the active tenant scope (unbranded-client). ...

CASE6 outer brand readable: true
CASE6 outer knex client carries the SYMBOL brand: true
CASE6 NESTED knex client carries the SYMBOL brand: false
CASE6 RESULT: REFUSED -> E_SCOPED_TRANSACTION_MISMATCH | refusal = unbranded-client

CASE7 RESULT: REFUSED -> E_SCOPED_TRANSACTION_MISMATCH | refusal = no-scope
CASE7 message: Refusing a backoffice-plane query: ... (no-scope). No tenant scope is active, so no client can belong to one.
```

**Planted and watched.** Replacing the `held` chain with its `f74a0ad` form (dropping
`?? knexTransactionOfBuilder(builder)`) and re-running the same probes:

```
CASE1 RESULT: statement RAN -> ran | ran.count = 1
CASE6 RESULT: savepoint statement RAN -> ran
CASE7 (backoffice model, no scope, plain trx) RESULT: RAN -> ran
```

All three are new at `f19aa7f`. Restored and re-verified.

**The null mutants held.** `CASE2` (a central-plane model on the same unbranded transaction) and
`CASE3` (a host model declaring no plane) both RAN, so finding 3's plane gate and the central
exemption are doing their job on this route.

`statement_gate.ts:145`, `scoped_transaction.ts:268`, `scoped_transaction.ts:177`, `rls.ts:216`,
`rls.ts:220`, `rls.ts:120`.

---

### Finding 4 — NON-BLOCKING. Finding 3's repair reached two of the three horizon sites; `queryForInstance` still refuses a central-plane WRITE, so the adapter disagrees with itself about the same plane in the same class

**What it is.** `f19aa7f` gated the horizon by plane at `statement_gate.ts:180` and at the adapter's
`options.client` branch (`tenant_adapter.ts:184`), both with `plane !== 'central'`. The third site,
`TenantAdapter.queryForInstance` (`tenant_adapter.ts:138`), still calls
`assertScopeWithinHorizon(Date.now())` **unconditionally**, above the `planeOf` read on the next
lines.

**The route a host takes.** A host with `class Plan extends CentralBaseModel` (published, and the
intended way to put fleet-wide data on the central plane), inside a long job whose scope has aged out:

```ts
await tenancy.run(tenant, async () => {
  /* ... work that outlives the horizon ... */
  const plan = await Plan.find(1)      // ADMITTED: the statement gate exempts central
  plan.seats = 20
  await plan.save()                     // REFUSED E_TENANT_SCOPE_EXPIRED
})
```

**Reproduced.** Probe A, cases 4 and 5, over the real adapter and the real gate:

```
CASE4 (central instance write, expired scope): REFUSED -> E_TENANT_SCOPE_EXPIRED
CASE4 message: The tenant scope for "1111..." opened from a job outlived its validity horizon by 1ms and obtains no further connection. Long work must re-enter through tenancy.run, which re-classifies the tenant.
CASE5 (central read, expired scope): RAN -> ran
```

**Why NON-BLOCKING rather than blocking.** The write was already refused at `f74a0ad`, so no host
that worked yesterday is broken by this commit; what `f19aa7f` created is the disagreement. The
reason it is still a finding is that the commit's own stated justification for the exemption is that
"the central plane belongs to no tenant and has no scope for a client to belong to" and that the two
controls "disagreed about the same plane in the same function" — which is now true of
`modelConstructorClient` and `queryForInstance`, in the same class, three methods apart. The call
also sits ABOVE `planeOf`, so a registered model with ISO-01's compiling-undeclared spelling reports
`E_TENANT_SCOPE_EXPIRED` instead of `E_PLANE_UNDECLARED` inside an aged scope.

`tenant_adapter.ts:138` against `tenant_adapter.ts:184` and `statement_gate.ts:180`.

---

### Finding 5 — NON-BLOCKING. The stamp-before-drop order is right, but the state it creates is invisible to the check the code names, and the job records none of what the equivalent command records

**What it is.** `uninstall_tenant.ts:80`–`:85` now stamps `deletedAt` + `status = 'deleted'` before
`driver.destroy(tenant)`. I walked everything that reads that stamp. The new partial state —
`deleted` row, schema present, full tenant data intact — is handled by exactly one of the four
readers, and not the one the code cites.

| reader | what it does with the new state |
| --- | --- |
| `middleware/unpublished/tenant_lifecycle_disposition.ts:69` | refuses the tenant permanently. Correct, and it is the half the comment gets right. |
| `health/unpublished/schema_drift_check.ts:54` | `if (tenant.isDeleted) { expected.add(tenant.schemaName); continue }` — the schema is recorded as **expected**, so `schema_orphan` can never fire. This is the check `uninstall_tenant.ts:74` names as the mitigation ("is what the doctor's orphan check already looks for"). `safe_fix_registry.ts:159` defines `schema_orphan` as "a schema with no tenant row", which this state is not. |
| `health/unpublished/tenant_lifecycle_check.ts:97`, `:116` | emits `schema_retention_expired` at severity **info**, but only once `isExpired(deletedAt, retentionDays)` — 30 days by default (`soft_delete.ts:3`). So the state is silent at every severity for the whole retention window. |
| `commands/tenant_purge_expired.ts` + `selectPurgeable` (`soft_delete.ts:49`) | reclaims it, after the retention window, or immediately with `--include-orphans`. It is an operator cron the package does not schedule. |

**And the job records none of what the command records.** `commands/destroy_tenant.ts` already had
this order and treats this exact failure as a named outcome (`destroy_tenant.ts:64`–`:86`): it logs
"was soft-deleted but its schema drop FAILED … Reclaim it with: node ace tenant:purge-expired
--include-orphans", writes an audit row with `{ schemaDropped: false, orphanSchema: true }`, and sets
exit 1. `uninstall_tenant.ts` reaches the same state and does none of the three: the throw lands in
`failed()` (`uninstall_tenant.ts:93`) which logs "Failed to uninstall tenant" plus the driver's
message, with no word that the row was already stamped, no audit row and no pointer at the recovery.
The after-destroy hooks and `TenantDeleted` (`:88`, `:89`) are also skipped, so a host's own teardown
of external resources does not run and the only trace is one log line.

Not reproduced in a process: it needs a database and a failing `driver.destroy`. Read off the four
reader bodies quoted above, each of which is unambiguous.

`uninstall_tenant.ts:74`, `uninstall_tenant.ts:80`–`:85`, `schema_drift_check.ts:54`,
`tenant_lifecycle_check.ts:97`, `destroy_tenant.ts:64`–`:86`.

---

## 2. ARGUMENTS I RETRACTED

1. **"`ConnectionLru`'s early `return` for a redis pool skips the rest of the constructor."** It does
   (`connection_lru.ts:68`–`:71`). I read the whole constructor: `registerConnectionPool` is the last
   statement, and every other field is a declaration initialiser or a lazy getter (`#now()` reads
   `this.opts.now ?? Date.now` per call). Nothing is skipped. Dropped.

2. **"Splitting the budget by resource makes the boot refusal and the runtime count disagree."**
   I checked `connectionAppetite` (`derive_connection_ceiling.ts:227`): it sums
   `maxTenantConnections + replicaConnections + infrastructure` and has **never** counted
   `queue.maxOpenQueues`. So the boot arithmetic already excluded redis handles and the repair makes
   the runtime count agree with it rather than diverge. Dropped.

3. **"Removing the queue pool from the budget removes its only refusal tier, so it can grow without
   bound."** Measured the call sites: `TenantQueueService` uses only `touch`, `evictIfNeeded` and
   `delete` (`tenant_queue_service.ts:120`, `:139`, `:142`, `:247`, `:274`) and never
   `atHardCeiling`/`atHardLimit`. `evictIfNeeded` still binds on `overCap` from
   `queue.maxOpenQueues`. The pool is bounded exactly as its docblock describes, and with
   `overCeiling` now false the grace window is honoured again, which is the repair. Dropped.

4. **"`connectionIsLeased(tenantId)` in the queue pool lets a live tenant scope pin a Redis handle."**
   Leases are keyed by the driver's connection NAME (`tenant_entry.ts:97`, `process_connection_budget.ts:187`),
   e.g. `tenant_<id>`, while the queue LRU keys by bare tenant id, so the lookup never matches. It is
   also unchanged by `f19aa7f`. Dropped.

5. **"The retry's `warn` goes to `ctx.warnWhenBooted`, which registers an `app.booted` hook, and the
   booted hooks are cleared at `:2535`, so a post-boot warning is silently dropped."** Read
   `node_modules/@adonisjs/application/build/application-TLzZVFOE.js:2548`: `booted(handler)` is
   `if (this.isBooted) await handler(this)`, and `isBooted` (`:2057`) is
   `state !== 'created' && state !== 'initiated'`, which is true for `booted`, `warming`, `warmed`,
   `ready` and `terminated`. The warning IS delivered. Dropped, and this is the one I was most
   confident about.

6. **"An expired platform session reaches the central plane uncompared, because
   `assertClientBelongsToScope` returns on line 1 for central and the horizon is now exempt there."**
   `assertPlatformActorStillOpen()` is outside the plane gate (`statement_gate.ts:183`) and resolves
   to `session.assertOpen` (`platform_session.ts:442`), which asks the ledger `isOpen` and refuses
   `session-closed` when the row "was revoked by the owner or has passed its horizon". The expiry is
   checked on every statement regardless of plane. Dropped.

7. **"A `--groups` filter that matches nothing still reports the floor, because the five declared
   failures are ungrouped, so the zero-test guard can never fire on that path."** Ran
   `npx tsx bin/test.ts --groups="ISO-09"`: `sol test harness: 0 tests, 0 passed, 0 failed.` followed
   by `sol test harness: 0 tests ran. No spec matched ...`. The guard fires. Dropped.

8. **"A failure can reach the process without a name: a spec whose module body throws registers no
   test, so the tally reads clean."** Planted `throw new Error('LENS1 PLANT: module body failure')`
   at the top of `isolation_connection_pool.spec.ts` and ran one group. Output:
   `sol test harness: no summary, so the run did not reach a clean end. Read the output above.`
   The instrument distinguishes it. Restored. Dropped.

9. **"`group.setup` failures reach the process without a name."** `grep -rn "group.setup(" tests/`
   returns nothing: there are no group-level hooks in this suite, so the state is unreachable today.
   Not a finding; listed under section 3 instead.

10. **"The queue pool stops appearing in `connectionBudgetCensus`, so the ceiling warning's pool
    breakdown now hides open handles."** It does disappear, and that is correct: the census is of
    PostgreSQL registrations and the warning's subject is `max_connections`. Listing a Redis pool
    there is what made the old message wrong. Dropped.

11. **"Finding 7's exclusion also breaks the two-entry case, so every ceiling-bound pool is a wall."**
    Measured: at pool size 2 and 3 the shed closes the oldest and the next admission succeeds (probe
    D output above). The wall is specific to pool size 1, which is what made finding 1 worth narrowing
    to the nine- and ten-node band rather than claiming every ceiling-bound host. Narrowed, not
    dropped.

12. **"The commit's claim that eleven nodes derive exactly 3 is wrong; I measure 4."** My first probe
    read `superuser_reserved_connections` as the column name; `readServerConnectionLimits`
    (`derive_connection_ceiling.ts:261`) aliases it `superuser_reserved`, so my stand-in server
    reported 0 reserved and the share came out 8 instead of 7. With the real alias, eleven nodes
    derive exactly 3 (probe E). The commit's measurement is correct and mine was the artefact. This is
    the retraction that taught me the most: the fabricated-measurement habit this commit confesses to
    is cheap to commit from the reader's chair too.

---

## 3. WHAT I COULD NOT REACH

- **A real PostgreSQL.** Finding 1's wall is proven at the registry level; what I could not do is
  watch a real `pg` pool actually refuse tenant B on a node whose `max_connections` is 100 with ten
  processes attached, and confirm that `releaseWhenIdle` is never even asked. Finding 2's unbounded
  process likewise: I measured `connectionCeiling() === undefined` but not the fleet exhausting the
  server, which is the consequence that makes it blocking.
- **A real `driver.destroy` failure.** Finding 5's four readers were read, not run. A real
  tenant, a revoked `DROP SCHEMA` privilege and a doctor run would show `schema_drift` printing
  nothing and `tenant_lifecycle_check` printing nothing until day 31.
- **A real `app.start()`.** I did not test the ISO-05/ISO-06 `boot` → `ready` window (briefing
  section 2) at all; it is outside my focus and needs a booted application and a request in flight.
  My only contribution there is retraction 5: whatever else that window costs, a diagnostic emitted
  inside it is not lost.
- **The `--groups` sweep summing to the suite total.** I ran one group and one non-matching group,
  not the 91-name sweep, so I cannot confirm from my own run that the names and the tally agree
  across the whole suite. The full-suite run agrees with the baseline, which is weaker.
- **A second process.** Finding 2's distinguishing feature is that eleven processes share one server;
  everything I measured was one process reasoning about a number.
- **More time on routes into finding 3.** I found three. The reader is reached by every
  `transacting === true` client in the process, and I did not enumerate `transactionProvider()`,
  a transaction from a second knex instance, or Lucid's own `detach`/`sync` pivot writes against an
  unbranded parent.
