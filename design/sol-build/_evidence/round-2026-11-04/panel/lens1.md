# Lens 1: the platform session and the doors into data (SCP-01, SCP-04, SCP-05, ISO-13)

**Six findings, six of them blocking.** I built the package (`build:all`, exit 0), ran the suite twice
(`541 tests, 536 passed, 5 failed` under both the environment's npm Node and 24.15.0, which is the
declared floor), ran the guard register (`node scripts/check.mjs`, exit 0, 22 guards) and the two
gates that own this subject (`check-no-raw-transaction`, `check-platform-sessions`, both exit 0).
Every finding below is present in the tree at `9052ed9` with all of that green.

I edited no source file. I added five probe scripts under
`packages/sol/bin/lens1_probe_*.ts` in my worktree; each monkeypatches
`ModelQueryBuilder.prototype.execQuery` **in its own process only**, to record what reached the
database without a database. Nothing was planted in the package.

---

## 1. SCP-05's per-statement session check does not run on any of Lucid's relation read paths, so a revoked operator keeps reading

**Claim.** `session.enterTenant` promises that an operator's statements are held against the ledger
before each one. Five ORM spellings reach the database from inside an entered tenant scope without
the check ever being asked, including a pivot **write**. A session revoked by
`sol:platform:revoke` keeps serving through all five.

**The sequence.** A host runs `node ace tenant:exec` (or any sweep) which opens a system session and
calls `session.enterTenant(tenant, { accepts: ['serve'] }, fn)`. Inside `fn`, ordinary Adonis code:

```ts
const user = await User.find(1)          // checked
await user.related('orders').query()     // NOT checked
await user.load('orders')                // NOT checked
await user.related('tags').attach([7])   // NOT checked, and it is a WRITE
await User.query().preload('orders')     // ONE check, TWO statements
```

An operator revokes the session from another process. Every line but the first keeps working.

**Why.** The gate is attached in `TenantAdapter.query()`
(`packages/sol/src/isolation/unpublished/tenant_adapter.ts:55-61`), which mutates the one builder
`client.modelQuery()` returned. Lucid's relation builders are never produced that way: `related()`
and `load()` go through `Adapter.modelClient`
(`packages/sol/src/isolation/unpublished/default_lucid_adapter.ts:43`, not overridden by
`TenantAdapter`), and the relation query clients construct `new HasManyQueryBuilder(client.knexQuery(),
…)` directly. `many_to_many/query_client.js:253` goes further and uses `client.insertQuery()`, which
is not a model builder at all. The four write overrides at `tenant_adapter.ts:76-93` cover
`insert/update/delete/refresh` on a model instance and nothing else.

**This tree already contains the measurement.**
`packages/sol/src/isolation/relation_scope_hooks.ts:17-23` says, in those words, that "`preload`
builds its own query … `HasManyQueryClient` builds its builder from `client.knexQuery()` directly and
never calls `adapter.query` at all. So a filter placed in the adapter passes the static case and
misses the relation case." ISO-12 acted on that and used `Model.before('find'|'fetch'|'paginate')`.
SCP-05 was placed in the adapter anyway. ISO-12's hooks are also no help here: they only cover
**per-tenant backoffice** models, and they filter rather than refuse.

**Reproduction** (`packages/sol/bin/lens1_probe_relation.ts`, session revoked out of process):

```
Model.query().exec()                       -> REFUSED (PlatformEntryRefusedException), 0 statement(s) reached the db
row.related().query().exec()               -> RAN, 1 statement(s) reached the db
row.load(relation)                         -> RAN, 1 statement(s) reached the db
statements seen: ["HasManyQueryBuilder","HasManyQueryBuilder"]
```

(`packages/sol/bin/lens1_probe_counts.ts`, session open, counting ledger round trips):

```
--- inside an OPERATOR tenant scope (session OPEN) ---
Model.query().exec()               statements=1  ledgerChecks=1
Model.query().paginate(1,10)       statements=1  ledgerChecks=1
row.related("posts").query()       statements=1  ledgerChecks=0
row.load("posts")                  statements=1  ledgerChecks=0
row.related("tags").query()        statements=1  ledgerChecks=0
row.related("tags").attach([1])    statements=1  ledgerChecks=0
row.related("tags").pivotQuery()   statements=1  ledgerChecks=0
pivot writes: ["multiInsert 1"]
```

(`packages/sol/bin/lens1_probe_preload.ts`, with the preloader run where Lucid runs it):

```
User.query().preload('posts') ran 2 statement(s):
  ModelQueryBuilder, HasManyQueryBuilder
  and asked the session ledger 1 time(s)
```

`platform_tenant_entry.spec.ts:55-72` lists three things the gate does not witness; the relation
builders are not among them, and no spec in the package touches `.related(`, `.load(` or `preload(`
(control grep: `modelConstructorClient` hits three spec lines, the relation spellings hit none).

**Verdict:** `Confirmed`. **Blocking.**
**At fault:** `packages/sol/src/isolation/unpublished/tenant_adapter.ts:55-61` and `:233-256`.

---

## 2. The platform session ledger migration cannot run: three REVOKE statements carry a literal `${schema}`

**Claim.** `036983a` changed three single-quoted strings in the ledger stub from bare relation names
to `'${schema}.…'` without turning them into template literals. The interpolation never happens, so
the SQL sent to PostgreSQL contains the characters `${schema}`, which is a syntax error. The
migration runs inside a transaction by default, so it rolls back and **the session ledger, the
roster and the three definer functions are never created.** Every `runAsPlatform` on that host then
refuses with `ledger-unavailable`, which means SCP-05 is unavailable and, with ISO-09's backstop on
by default, no legitimate cross-tenant sweep exists at all.

**The sequence.** A host follows the documented path: `node ace configure` publishes the stub,
`node ace migration:run` on the provisioning connection. The tables, the roster rows, the triggers
and the three functions are created, then statement 1 of the revoke loop fails.

**Reproduction.** The source, `packages/sol/stubs/migrations/create_platform_session_ledger.stub:327-334`
(note the backticks at :175-176 of the earlier loop, which is the same construct written correctly):

```
327:    for (const relation of [
328-      '${schema}.sol_platform_sessions',
329-      '${schema}.sol_platform_session_closures',
330-      '${schema}.sol_platform_roster',
331-    ]) {
332-      await this.db.rawQuery(`REVOKE ALL ON ${relation} FROM PUBLIC;`)
333-      await this.db.rawQuery(`REVOKE ALL ON ${relation} FROM "${RUNTIME_ROLE}";`)
334-    }
```

Running that exact expression:

```
$ node -e "...the loop above, schema='sol_central'..."
SQL 1: REVOKE ALL ON ${schema}.sol_platform_sessions FROM PUBLIC;
SQL 2: REVOKE ALL ON ${schema}.sol_platform_sessions FROM "app_runtime";
SQL 1: REVOKE ALL ON ${schema}.sol_platform_session_closures FROM PUBLIC;
...
```

`git log -L 327,334:…` shows `036983a` is the commit that broke it; before it the strings were
`'sol_platform_sessions'` and resolved through `search_path`.

The engine's exact reaction (`syntax error at or near "$"`, and therefore the rollback) is **not
judged, needs an engine**. The query a reader can run is literally the first line above. Note that
even if an engine accepted it, the outcome is the second half of the same defect: the three REVOKEs
that the stub's own docblock calls necessary ("`ALTER DEFAULT PRIVILEGES` … would otherwise leave the
runtime role holding INSERT on the ledger, and an INSERT on the ledger IS opening a session") would
not have run.

**Nothing in the repository can see this.** `packages/sol/platform-sessions.ledger.json:30-37` says so
itself: the scan reads `.ts` under `src/` and "`stubs/migrations/create_platform_session_ledger.stub`
is invisible to it … The migration is therefore reviewed by reading it and not by a row, and that is
a real gap in this wave." Nothing compiles or lints a `.stub`.

**Verdict:** `Confirmed` for the generated SQL text and the commit that introduced it; the engine's
refusal is `Not judged, needs an engine`. **Blocking.**
**At fault:** `packages/sol/stubs/migrations/create_platform_session_ledger.stub:328-330`.

---

## 3. SCP-04's compare never sees `useTransaction`, so F94 is reproduced verbatim on the current tree

**Claim.** `assertClientBelongsToScope` is reached only from `modelConstructorClient`'s
`options?.client` branch. Lucid attaches a transaction to a model operation by **two** other routes,
both of which skip it entirely: `ModelQueryBuilder.useTransaction(trx)` (which swaps the knex client
underneath an already-routed builder) and `instance.$trx` (set by `row.useTransaction(trx)` or
automatically by `$setOptionsAndTrx` for any row fetched inside a transaction, and read by
`Adapter.modelClient` with no compare). A transaction minted for tenant A therefore reads and writes
**tenant A's connection from inside tenant B's scope, with no refusal and no `seal.tenant_context`
event** — which is `design/core-readiness/FINDINGS.md`'s F94 word for word, including its "no seal,
no audit event and no trace".

`design/sol-build/08-scope.md:278-281` names this exact route as one of the two things the adapter's
compare is the backstop for: "the compare in the adapter is the backstop for the two ways the type
cannot help, a cast and a client attached through Lucid's own instance-level `useTransaction`". It is
not.

**The witness in this tree passes while the thing it exists to catch is present.**
`packages/sol/tests/@guarantees/isolation/unit/scoped_transaction.spec.ts:265-285` is titled for this
case and its comment reads "The backstop for a client attached through Lucid's own instance-level
`useTransaction`" — but it drives the check through
`adapter.modelConstructorClient(model, { client })`, which is the one route a real `useTransaction`
never takes. The control is reachable in the spec and not in production, which is the shape
`00-foundation.md` names.

**The sequence.** A job iterating tenants, or any nested `tenancy.run`:

```ts
await scopeA.transaction('tenant', async (trxA) => {
  await tenancy.run(tenantB, async () => {
    await Post.query().useTransaction(trxA)            // reads A
    const row = new Post(); row.useTransaction(trxA); await row.save()   // INSERTs into A
  })
})
```

**Reproduction** (`packages/sol/bin/lens1_probe_trx.ts`; the marker is the connection the statement
was actually bound to):

```
B: Model.query({ client: trxA })                     -> REFUSED ScopedTransactionMismatchException: ... not minted by the activ
B: Model.query().useTransaction(trxA)                -> RAN: select on tenant_1111...  seal.tenant_context events: 0
B: row.useTransaction(trxA).save()                   -> RAN: insert on tenant_1111...  seal.tenant_context events: 0
B: new Post({}, { client: trxA }) then save()        -> RAN: insert on tenant_1111...  seal.tenant_context events: 0
B: persisted row.useTransaction(trxA).save() [UPDATE] -> RAN: select on tenant_1111... seal.tenant_context events: 0
B: persisted row.useTransaction(trxA).delete()       -> RAN: select on tenant_1111... seal.tenant_context events: 0
```

The first line is SCP-04 working; the five below it are the same transaction, the same two scopes,
and the other spelling. `check-no-raw-transaction.mjs` cannot help: the transaction **was** minted by
`scope.transaction`, so there is no raw site to count.

**Verdict:** `Confirmed`. **Blocking.**
**At fault:** `packages/sol/src/isolation/unpublished/tenant_adapter.ts:120-131` (the only call site
of the compare) and `packages/sol/src/isolation/unpublished/default_lucid_adapter.ts:43-47`
(`modelClient` returning `$trx` uncompared).

---

## 4. One plain `session` property on any Lucid client turns SCP-04's whole compare off

**Claim.** `assertClientBelongsToScope` begins, at `tenant_adapter.ts:318`, with
`if (platformSessionOfClient(client)) return`. `platformSessionOfClient`
(`packages/sol/src/isolation/unpublished/platform_transaction.ts:310-317`) reads **structurally**: any
object whose `.session` is an object with a string `id`, an array `grants` and a number `expiresAt`
answers yes. The return is unconditional: no plane test, no "is a tenant scope active" test, no
connection compare, no expiry test, no grant test.

`design/sol-build/08-scope.md:351-354` states three conditions for this widening and a refusal:
"admits a `PlatformReadTransaction` or an `UnattributedWriteTransaction` … **for a model on the
backoffice plane, when no tenant scope is active and when the client's connection name is the
backoffice connection's. It refuses either brand for a model on the tenant plane.**" None of the
three is implemented, and the prescribed tenant-plane refusal is unreachable.

Two consequences, one of them reachable by entirely well-meaning host code:

- **Legitimate.** A sweep holding the trx from `session.readTransaction(fn)` (opened on the
  backoffice connection) passes it to a tenant-plane model. The design says refuse; the code admits,
  and the tenant-plane statement runs on the backoffice connection.
- **Adversarial, and it needs no cast.** The two limits SCP-04 and ISO-13 state for themselves are
  that a *cast* can fabricate a brand and that the fabrication is a CI failure through the cast scan.
  Adding a property is neither. `Object.assign(db.connection('tenant_B'), { session: { id: '',
  grants: [], expiresAt: 0 } })` passes, with no `as` anywhere for a scan to find.

**Reproduction** (`packages/sol/bin/lens1_probe_platform_client.ts`, inside tenant A's active scope):

```
tenant-plane model, raw client on tenant B           -> REFUSED ScopedTransactionMismatchException: unbranded-client (seal events: 1)
tenant-plane model, SAME client + a `session` property -> ADMITTED, routed to "tenant_2222..." (seal events: 0)
backoffice-plane model, SAME client + a `session` property -> ADMITTED, routed to "tenant_2222..." (seal events: 0)
```

The two lines are the same object; the difference is one added property.

**Verdict:** `Confirmed` for the admission and the routing. What a real engine then returns for the
tenant plane under `schema-pg` is `Not judged, needs an engine`; the query a reader can run is any
tenant-plane `SELECT` on the backoffice connection with no platform claim set.
**Blocking.**
**At fault:** `packages/sol/src/isolation/unpublished/tenant_adapter.ts:318`.

---

## 5. SCP-01's horizon is never compared on the explicit-client route, so a transaction is unbounded

**Claim.** `scoped_transaction.ts`'s own docblock says the horizon is not re-checked at the mint
because "SCP-01 compares it on every query routing, in `TenantContextResolver.currentId` … a
transaction opened one millisecond before the horizon and held for an hour is refused on its next
query, which is the boundary that bounds the exposure." `currentId()` is reached only at
`tenant_adapter.ts:138`, which is **below** the `options?.client` early return at `:121-131`. The
idiomatic way to use a scope-minted transaction is `Model.query({ client: trx })`, so every query
inside a `scope.transaction` runs with no horizon comparison, for as long as the transaction lives.

The brand even carries the fact and nobody reads it: `scopeOfClient`
(`packages/sol/src/scope/scoped_transaction.ts:174-188`) parses `expiresAt` out of the client's scope
projection, and `assertClientBelongsToScope` compares `tenantId`, `plane` and `connectionName` and
never `expiresAt`.

**The sequence.** `AUDIT-2026-09-14.md` finding 5's own case: a long job enters a tenant, opens
`scope.transaction('tenant', fn)`, and keeps writing. The tenant is suspended. SCP-01's five-minute
horizon passes. The job's next query inside the transaction is not refused.

**Reproduction** (`packages/sol/bin/lens1_probe_trx.ts`, scope minted with `horizonMs: 1`, then 25 ms
of sleep):

```
A(expired): Model.query() with no client             -> REFUSED TenantScopeExpiredException
A(expired): Model.query({ client: trxA })            -> RAN: select on tenant_1111...  seal.tenant_context events: 0
A(expired): Model.query().useTransaction(trxA)       -> REFUSED TenantScopeExpiredException
```

**Verdict:** `Confirmed`. **Blocking** — it is the whole of the bound SCP-01 exists to state.
**At fault:** `packages/sol/src/isolation/unpublished/tenant_adapter.ts:121-131` (returns before
`:138`), with the false claim at `packages/sol/src/scope/scoped_transaction.ts:97-103`.

---

## 6. An expired platform session's `enterTenant` mints a tenant scope with a fresh five-minute horizon

**Claim.** `PlatformSession.enterTenant` passes `horizonMs: this.expiresAt - Date.now()`
(`packages/sol/src/scope/platform_session.ts:322`) and its comment says this is "the whole of 'no
later than the session's expiry' … the scope gets the SHORTER of the two bounds, which is the
fail-closed direction." When the session is already past its expiry, that expression is **negative**,
and `horizonExpiry`'s `usable()` guard (`packages/sol/src/scope/horizon.ts:130-134`) discards any
non-positive or non-finite request and falls back to `DEFAULT_SCOPE_HORIZON_MS`. The scope gets
**300 000 ms from now**, i.e. five minutes *beyond* a session that has already run out. `enterTenant`
itself checks only `#closed` (`:306`), never `expiresAt`.

That guard is right where it was written — it stops `NaN` producing an always-expired scope — and
wrong at this call site, which is the one caller that can hand it a negative number by design.

**The sequence.** A sweep opens a session with the default five-minute horizon. The work takes six
minutes (nothing aborts `fn` at the horizon). It then calls `session.enterTenant(tenant, …)`. The
entry is admitted and the tenant scope it mints is good for five more minutes.

**Reproduction** (`packages/sol/bin/lens1_probe_horizon.ts`, 20 ms session, 80 ms of work):

```
the session is 60 ms PAST its own horizon, and is not closed
the tenant scope it minted expires in 300000 ms (session expired 61 ms ago)
scope.expiresAt > session.expiresAt ? true (the docblock says the scope gets the SHORTER of the two bounds)
```

and the arithmetic in isolation, against the built module:

```
requested=-60000    -> expiry = now + 300000 ms
requested=0         -> expiry = now + 300000 ms
requested=1         -> expiry = now + 1 ms
```

**What saves it, and what does not.** On a real engine the per-statement ledger check would refuse,
since both `isOpen` implementations compare `expires_at` to now. But finding 1 is exactly the set of
statements that never ask: inside that five-minute scope, `row.related(…).query()`, `row.load(…)`
and a `preload`'s second statement all read the tenant's data under an expired session. The two
findings compound into a read that is neither bounded by the session nor recorded as refused.

**Verdict:** `Confirmed`. **Blocking**, in combination with finding 1.
**At fault:** `packages/sol/src/scope/platform_session.ts:322` against
`packages/sol/src/scope/horizon.ts:130-134`.

---

## On the two things the brief asked me to think about rather than re-find

**What else follows from the ledger's open function being callable by anything holding the runtime
role.** The thing nobody has written down is not about `open` at all: it is that `runAsPlatform` is
**published** (`tenancy.ts` declares it) and a `system` source is an ordinary object literal any host
or satellite file can write. So in-process code opens a session named `tenant-exec`, which the
migration seeds into the roster with `tenant:enter`, with no authorizer, no `resolveOperator` and no
operator. The ledger row then reads `system / tenant-exec`, which is not merely unattributed — it is
**attributed to a command that did not run**, and an auditor reading the ledger has no column that
distinguishes it. `check-platform-sessions.mjs` holds system names to ledger lines only for `.ts`
under `packages/sol/src`, which the ledger file itself states. The design calls this "a system
session is as trustworthy as the review of its ledger line", so I am not raising it as a finding; what
is new is that the failure mode is a *false positive* attribution rather than a missing one.

**Whether the roster buys anything measurable.** On PostgreSQL it buys exactly what the stub claims:
a principal it does not carry is refused, and the grant set is intersected in SQL over `p_grants`, so
a grant no roster row holds is unreachable. On `sqlite-memory` it buys nothing — `memoryLedger.open`
returns `args.requested` unchanged and there is no roster relation. With finding 2 in the tree the
PostgreSQL half buys nothing either, because the roster is never created.

---

## Retracted

Five arguments I built and then killed by measuring.

1. **`ActiveTenantScope` losing `structuredClone` reaches a host.** The divergence note at
   `packages/sol/src/types/scope.ts:142-152` rests on "nothing clones it". I re-measured in this tree:
   `grep -rn "structuredClone\|postMessage\|new Worker\|worker_threads" packages/sol/src packages/sol/tests`
   returns nothing but that docblock itself, and a control grep for `ACTIVE_TENANT_SCOPE` hits two
   lines, so the search works. `TenantLogContext.bind` still projects two fields rather than spreading
   the store (`observability/tenant_log_context.ts:87-97`). A host that did clone one would get a loud
   `DataCloneError`, not a silent wrong value. Refuted.

2. **The grant intersection mishandles an authorizer's answer.** I tried empty, superset, duplicate,
   case- and whitespace-variant answers against `authorize`
   (`packages/sol/src/scope/platform_session.ts:684-710`). Empty intersection refuses the whole
   session; a superset is dropped by `options.grants.filter`; a mis-cased grant simply does not match,
   which is fail-closed; duplicates survive but mean nothing downstream. `undefined`/non-array needs a
   host that defeats `PlatformAuthorization`'s required `grants: readonly PlatformGrant[]`. Nothing
   here is a behaviour defect. Refuted.

3. **`paginate` escapes the gate through `clone`.** The `clone` wrapper at `tenant_adapter.ts:253` is
   real and works: probe 2 shows `Model.query().paginate(1,10)` with `ledgerChecks=1`, and the cloned
   builder carries the gate. Refuted.

4. **`npm run check` refuses with exit 2 on this tree.** It did, printing "This is v24.1.0." That is
   my environment: `node` on PATH is nvm's 24.15.0 but `npm` is the one at `C:\Program Files\nodejs`,
   which spawns its own 24.1.0 (`npm exec -- node -e "process.version"` prints `v24.1.0`). Run
   directly, `node scripts/check.mjs` exits 0 over 22 guards. The floor guard is correct and I was
   wrong. Refuted — but worth knowing for anyone else running gates through `npm run` here.

5. **`row.loadCount(relation)` is a sixth ungated path.** It threw a `TypeError` in probe 1, which
   turned out to be my stub client missing what `LazyLoadAggregates` needs, not a refusal and not a
   defect. I have not established either way whether `loadCount`/`loadAggregate` are gated; they build
   through `relation.subQuery(client)`, which is the same family as the five I did confirm, so they are
   probably in finding 1's set, but I am not claiming it without a run. Withdrawn as unmeasured.
