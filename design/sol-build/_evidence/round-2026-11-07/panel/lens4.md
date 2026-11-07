# Closing round over `f19aa7f` — LENS 4 (the lens with a side)

Worktree `C:\lasagna-round\lens4`, detached at `e520c5a`. Node `v24.15.0`
(`C:\Users\abdou\.nvm\versions\node\v24.15.0\bin\node.exe`), confirmed before anything else.

**Position I was told to argue: `f19aa7f` left a real host worse off than `f74a0ad` did.**
It survives. Two of the findings below are hosts that worked on 6 November and do not work on
7 November, and both are reproduced with the pre-`f19aa7f` body planted back as the control.

Baseline, re-measured in my worktree before I touched anything:

```
sol test harness: 617 tests, 612 passed, 5 failed.
sol failing test: it registers when the application cannot
sol failing test: the two answers come from the application root and from nothing else
sol failing test: a hoisted application that can resolve the legacy kernel is refused at register()
sol failing test: an ISOLATED application that can resolve it is refused too
sol failing test: an application without it registers cleanly, under either layout
```

No sixth name on any of my four full runs.

**Restores.** I planted four times: a `group.teardown` throw in
`tests/@guarantees/isolation/unit/isolation_connection_pool.spec.ts`, the pre-fix `#victim` body in
`src/isolation/unpublished/connection_lru.ts` (twice), a `$1` in
`src/isolation/plane_migration.ts` (twice, two different literals), and a production-only early
return in `src/isolation/unpublished/statement_gate.ts`. Every one was restored with
`git checkout --`. Final state verified three ways: `git status --short` prints nothing but the
untracked scratch directory, `git diff --stat` is empty, and the suite re-reads
`617 tests, 612 passed, 5 failed` with the same five names. `check-sql-placeholders` and
`check-rls-probe-choke` both exit 0 again. My scratch directory `tmp-lens4/` is deleted and
`git status --short` is now completely empty; the `node_modules` junctions are intact (405 packages
in `C:\LASAGNA\node_modules`, and `C:\LASAGNA`'s own `git status` is unchanged from the session
start). I never rebuilt, because I never left a source file changed.

---

# 1. FINDINGS

## Finding 1 — ISO-05 and ISO-06's refusal no longer takes the process down. It leaves a listening, serving, permanently-not-ready application, and every provider after sol's never becomes ready. BLOCKING

**File.** `packages/sol/src/boot/isolation_wiring.ts:297` (`async ready`), the block at `:299-:362`.
The claim under test is this file's own, at `:324-:331`: *"That window is milliseconds on a cold
process and the refusal still takes the process down, since a throw here rejects `app.start()`, so
an operator meets it in CI and staging exactly as before."* The second half is false.

**Route, as a sequence of calls a host makes.**

1. `bin/server.ts` runs `new Ignitor(...).httpServer().start()`, the documented entry.
2. `@adonisjs/core`'s `HttpServerProcess.start` (`node_modules/@adonisjs/core/build/main-B2M1tZ4I.js:287`)
   calls `await app.init()`, `await app.boot()`, then `await app.start(async () => { ... })`.
3. `Application.start` (`node_modules/@adonisjs/application/build/application-TLzZVFOE.js:2617`) is
   `await this.warmUp()`, then **`await callback(this)`**, then **`await this.#providersManager.ready()`**.
   The callback is what calls `#listen` and `#notifyServerHasStarted`, so the socket is open and
   "started HTTP server" is already in the log.
4. `SolProvider.ready()` (`packages/sol/src/providers/sol_provider.ts:63`) iterates `INSTALLERS`;
   `isolationWiring` is **second of eleven** (`src/boot/installers.ts:36-48`).
5. `isolationWiring.ready` now awaits `readAppliedMigrations` and `probeRlsCatalog` through
   `assertIsolationPreconditions` -> `verifyRowScopeBackstop`. Either can throw. The refusals in
   `verify_row_scope_backstop.ts:156` and `:204` throw `IsolationConfigException` for any
   environment but `console`, and `readAppliedMigrations`
   (`src/isolation/unpublished/derive_protected_relations.ts:300`) deliberately lets a read error
   propagate ("a read that THROWS is not an empty ledger"). The default `schema-pg` driver declares
   `backoffice: { backstop: 'row-scope' }` (`src/isolation/unpublished/schema_pg_driver.ts:36`), so
   `rowScopePlanes` is non-empty and that ledger read happens on **every** default install.
6. `providersManager.ready()` is a sequential `for` loop
   (`application-TLzZVFOE.js:1765-1771`); the throw aborts it.
7. `app.start()` rejects. `#monitorAppAndServer` (`main-B2M1tZ4I.js:205-222`) closes the node server
   only on `app.terminating()` or an http `'error'` event. Neither fires. Nothing calls
   `app.terminate()`.
8. The starter kit's `bin/server.ts` catch is `.catch((error) => { process.exitCode = 1;
   prettyPrintError(error) })` — `prettyPrintError` is exported from `@adonisjs/core`
   (`build/index.d.ts:19`) for exactly that line. It sets the exit code and returns. The listening
   socket keeps the event loop alive, so the process does not exit.

**Reproduced**, against the installed `@adonisjs/application` with the real `Application`,
`rcContents`, two real providers and a real `http` server in the start callback:

```
HTTP SERVER LISTENING on port 60959
app.start() REJECTED with: multitenancy: ISO-06 refuses this relation (stand-in for the real refusal)
--- after app.start() rejected ---
app.isReady           : false
app.getState()        : warmed
later provider ready? : false
server still listening: true
process.exitCode      : 1
HTTP GET /invoices -> 200 "served a request from a host whose ISO-06 verification refused\n"
STILL ALIVE 300ms later, server listening: true
```

**What the host actually gets.** Not a "window of milliseconds": the life of the process.

- The HTTP server keeps answering requests against the relation ISO-06 just refused.
- `app.getState()` stays `warmed` and `app.isReady` stays `false` for ever, so every
  `app.ready(handler)` hook a host registered never runs.
- Because `isolationWiring` is second in `INSTALLERS`, **nine of sol's own eleven installers never
  get `ready()`**. `resolutionWiring.ready` (`src/boot/resolution_wiring.ts:79`) is the one that
  wires the tenant-resolution cache-invalidation listeners, and its own docblock says it has to run
  there or the subscriptions are silently dropped; `schedulerWiring.ready` arms every plugin
  schedule. A process in this state serves traffic with stale tenant resolution and no schedules.
- An orchestrator's TCP or HTTP readiness probe passes, because the socket is open, so the pod stays
  in the Service endpoints.

**Why this is strictly worse than `f74a0ad`.** At `f74a0ad` the same derivation and the same
`assertIsolationPreconditions` ran inside `isolationWiring.boot`, which `app.boot()` awaits — before
`app.start()` and therefore before any HTTP server exists. A throw there rejected `app.boot()`, no
socket was ever opened, and the process genuinely died. The move to `ready` converted "refuses to
start" into "serves while half-initialised". The class of host is not narrow and is not
host-specific: **any transient database error during this block** now produces it, because the
block's first act is a database read.

**Bound honestly.** If the host does *not* catch the rejection, Node's default unhandled-rejection
policy does kill the process (I ran that variant and it died with the stack through
`ProvidersManager.ready`). So the finding bites exactly the host that uses AdonisJS's own documented
`bin/server.ts`.

---

## Finding 2 — the newest-entry exclusion in `#victim` is applied to the PRE-admission shed as well as the post-admit one, so a node at its ceiling can stop shedding for ever and refuse every new tenant. BLOCKING

**File.** `packages/sol/src/isolation/unpublished/connection_lru.ts:256-264` (`#victim`),
`:338-:351` (`atHardCeiling`), `:402-:421` (`evictIfNeeded`); the caller is
`src/isolation/unpublished/pooled_pg_driver.ts:277`.

**The mis-scoping.** Finding 7's measurement is explicitly about the shed in `connect()`'s **tail**:
*"`connect()`'s tail is `manager.add(name)`, `touch(name)`, `evictIfNeeded()`, `return
db.connection(name)` ... at the moment the shed runs the name being admitted is LAST in insertion
order"*. True. But the exclusion was put in `#victim(ignoreGrace)`, which **both** call sites share,
and the other call site is `atHardCeiling()` — which `connect()` calls at `pooled_pg_driver.ts:277`,
**before** `manager.add(name)` and before `touch(name)`. At that point the newest entry is some other
tenant's connection and the caller is about to receive a brand new name, so excluding it protects
nothing and removes the only victim the shed had.

**Route A, the small-ceiling form.** Host declares `isolation.deploymentNodes: 10` on a stock
PostgreSQL (`max_connections 100`, `superuser_reserved_connections 3`), default
`reservedConnectionHeadroom` of 10, knex's default `pool.min` of 2.
`deriveCeiling` (`derive_connection_ceiling.ts:151`) gives `share = floor(87/10) = 8` and
`ceiling = floor(8/2) = 4`. Four is above `INFRASTRUCTURE_CONNECTIONS` (3), so the new `unservable`
refusal does not fire and the ceiling installs. The pool may hold exactly one tenant connection.

1. Tenant A connects. `openConnectionCount()` is `3 + 1 = 4`, so `atOrOverCeiling()` is true.
2. A's connection goes idle for ten minutes; no scope leases it.
3. Tenant B arrives. `connect()` calls `atHardCeiling()`, which is true (503), kicks
   `evictIfNeeded()`, which asks `#victim(true)`. `#map.size` is 1, so `newest` is 0 and index 0 is
   skipped. Nothing is shed.
4. Repeat for ever.

**Reproduced** on the real `ConnectionLru` with the real process budget, at `f19aa7f`:

```
open count        : 4 (3 infrastructure + 1 tenant)
atOrOverCeiling   : true (ceiling 4)
--- tenant B arrives, pool holds one ANCIENT, UNLEASED connection ---
atHardCeiling     : true (true means TenantConnectionLimitException, a 503)
lru.size after    : 1
released          : []
pending release   : false

after three attempts: released = []  size = 1
```

**Control**, the same probe with `f74a0ad`'s `#victim` body planted back (the exclusion disabled and
nothing else changed):

```
lru.size after    : 0
released          : ["tenant_a"]
pending release   : true
```

**Route B, the general form, which needs no tiny ceiling.** Five warm tenants, ceiling 8, four of
them leased by live scopes whose SCP-01 horizon has not passed, the fifth (the most recently
touched) unleased. A sixth tenant arrives.

Reproduced at `f19aa7f`:

```
open count      : 8 (ceiling 8)
lru size before : 5
atHardCeiling   : true (true = 503 for the sixth tenant)
released        : []
lru size after  : 5
```

and with the pre-fix body planted back:

```
released        : ["tenant_e"]
lru size after  : 4
```

Route B is reachable on the host `process_connection_budget.ts`'s own lease docblock names: the
`request.tenant()` macro mints a scope and takes a lease that only the guard middleware's unwind
releases, and *"a route group is allowed not to have"* that middleware, so leases live to the
horizon.

**Why this is worse than `f74a0ad`.** This is, line for line, the state finding 6 of the round of
2026-11-05 measured and that `atHardCeiling`'s own docblock says was repaired: *"the eviction was a
no-op, the refusal repeated for as long as the traffic lasted, and the node never returned under its
bound. Measured at 25 attempts, 25 refusals and zero connections closed."* The promise two
paragraphs below it, *"so the promise above holds"*, is false again for these two shapes. At
`f74a0ad` the node thrashed but served; at `f19aa7f` it is permanently stuck at the tenants it
already has.

---

## Finding 3 — the new `$n` gate reports green over a `$1` planted in a real production SQL statement, because `SQL_KEYWORDS` does not recognise that statement as SQL. NON-BLOCKING

**File.** `scripts/check-sql-placeholders.mjs:79-81` (`SQL_KEYWORDS`). Subject planted:
`packages/sol/src/isolation/plane_migration.ts:156-158`.

**The blind spot.** Rule 1 only looks inside literals matching

```
\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|WITH\s+(RECURSIVE\s+)?[a-z_]|CREATE\s+(TABLE|INDEX|
FUNCTION|POLICY|SCHEMA|EXTENSION|ROLE)|ALTER\s+(TABLE|ROLE|SCHEMA)|DROP\s+(TABLE|INDEX|FUNCTION|
POLICY|SCHEMA)|GRANT|REVOKE|SET\s+LOCAL|SET\s+search_path)\b
```

so `CREATE TRIGGER`, `DROP TRIGGER`, `TRUNCATE`, `EXECUTE FUNCTION`, `COMMENT ON`,
`ALTER DEFAULT PRIVILEGES`, `ALTER DATABASE`, `ALTER SYSTEM`, `DROP ROLE`, `CREATE VIEW`,
`CREATE TYPE`, `REFRESH MATERIALIZED VIEW`, `LOCK TABLE` and a bare `SET <guc> = ?` are not SQL to
this gate. Sol ships nine `CREATE TRIGGER` statements (one in `src/isolation/plane_migration.ts`,
eight across four migration stubs) and several `DROP TRIGGER`s.

**Route.** `renderPlatformPlaneMigration` builds the `CREATE TRIGGER
sol_platform_designated_no_delete ... FOR EACH STATEMENT EXECUTE FUNCTION ...()` string and the
migration hands each statement to `db.rawQuery(statement)` with no bindings array.

**Reproduced.** Plant: one `$1` appended to that trigger's `EXECUTE FUNCTION` argument list.

```
$ node scripts/check-sql-placeholders.mjs
packages/sol: 138 SQL literal(s) across 399 file(s) walked
check-sql-placeholders: every SQL statement uses placeholders knex substitutes
PLANTED EXIT=0
```

The literal count stayed at **138**, identical to the clean run, so the statement is not in the
subject at all and `SQL_FLOOR` cannot see the loss either.

**Control**, the same `$1` moved three lines down into `` `REVOKE ALL ON ${designated} FROM $1` ``:

```
VIOLATION  rule 1: src/isolation/plane_migration.ts:164 is a SQL statement carrying $1. ...
check-sql-placeholders: 1 violation(s)
CONTROL EXIT=1
```

So the plant survived the rule and not a disarmed run.

**What it would cost a host.** I measured the consequence rather than assuming it: with **no**
bindings argument, knex passes `$1` through verbatim (`db.raw(sql).toSQL()` returns the string
unchanged, bindings `[]`), so the failure moves from "before a socket is opened" to PostgreSQL's
`42P02` at migration time. Non-blocking because nothing in the tree carries such a `$n` today. It is
reportable because the gate's own docblock sets its subject as *"the spelling and not the four
values"* and names only three things it cannot reach (a non-literal `sql` property, concatenation,
and rule 2's resolution limits); the keyword filter is a fourth and it is wider than all three.

---

## Finding 4 — `check-rls-probe-choke.mjs`'s new `skippable` rule reads only the call site, so an early return inside `installStatementGate`'s own body disarms every per-statement control with the gate green and the suite at its exact floor. NON-BLOCKING

**File.** `scripts/check-rls-probe-choke.mjs:304-323` (`skippableBy`), rules 2/8/9 at `:678`,
`:789`, `:829`. Subject planted: `packages/sol/src/isolation/unpublished/statement_gate.ts:75`.

**The shape the rule does not see.** `skippableBy` resolves the enclosing function of the **call**,
then walks that block's preceding statements for a `return` or a `throw`. It is a call-site rule. It
says nothing about the callee. So:

```ts
export function installStatementGate(drivers: {...}): void {
  if (installed) return
  if (process.env.NODE_ENV === 'production') return   // the plant
  ...
}
```

leaves the call in `isolation_wiring.ts` singular, top-level, in `ready`, with one argument and
nothing preceding it that can leave the function — every rule's reading is unchanged.

**Reproduced.**

```
$ node scripts/check-rls-probe-choke.mjs
C:/.../packages/sol: 1 call(s) of assertIsolationPreconditions over 386 module(s), ...
check-rls-probe-choke: ISO-06's choke holds over 1 package(s)
CHOKE GATE EXIT=0

$ npm test 2>&1 | grep -E "sol test harness|sol failing test"
sol test harness: 617 tests, 612 passed, 5 failed.
  (the same five declared-debt names, no sixth)
```

With that plant in the tree, SCP-04's statement-time compare and SCP-05's authority check are absent
from `ModelQueryBuilder.prototype` and `InsertQueryBuilder.prototype` on every production host, which
`STATEMENT_GATE`'s own docblock calls *"the only thing that ever watched a relation read, a mass
write or a pivot insert"*.

**Why the one witness cannot catch it.** `base_models.spec.ts:370` is the first and only reader of
`__statementGateInstalled()`, written for exactly this class, and `bin/test.ts:16` sets
`process.env.NODE_ENV ??= 'test'`. So the witness exists, is correct, and is blind to a
production-only disarm. I report this as non-blocking because nothing in the tree carries such a
return — but it is the same class as the two gates this pass raised, one level in, and the rule's own
docblock closes with *"A count of calls is not a proof that one runs"*, which is still true of a
rule that proves only that the call is reached.

---

## Finding 5 — the test harness cannot see a group-level failure. A `group.teardown` throw leaves the tally and the names byte-identical to the baseline, so the oracle every plant in this repository is judged against reads ALIVE over a failing run. BLOCKING (for the instrument)

**File.** `packages/sol/tests/helpers/runner_logic.ts:89-114` (`summariseUnitRun`), the claim at
`:72-:78`: *"A list whose length disagrees with `aggregates.failed` is called out ... japa increments
that counter and pushes the title in one function and the two therefore cannot diverge."* True, and
it is the wrong pair. Both come from `#markTestAsFailed`
(`node_modules/@japa/core/build/index.js:89-99`), and japa has **two** other failure channels that
touch neither: `#onGroupEnd` (`:57-62`) and `#onSuiteEnd` (`:45-51`) push into `#failureTree` and
increment nothing.

**Route.** Any `group.setup` or `group.teardown` hook that throws, in any spec in the suite.

**Reproduced twice.** First in isolation, through the real `@japa/runner` with sol's own
`summariseUnitRun` reading the real `getSummary()`:

```
================ spec_group_teardown ================
--- what sol`s instrument prints ---
sol test harness: 2 tests, 2 passed, 0 failed.
--- the raw facts the instrument had ---
aggregates        : {"total":2,"failed":0,"passed":2,"regression":0,"skipped":0,"todo":0}
failedTestsTitles : []
hasError          : true
failureTree nodes : 1
japa exitCode     : 1
decideUnitExit    : {"code":1}
```

Then in the real suite, planting `group.teardown(() => { throw ... })` into the existing
`F85 the pool activity vocabulary` group in
`tests/@guarantees/isolation/unit/isolation_connection_pool.spec.ts`:

```
$ npm test 2>&1 | grep -cE "sol test harness"
1
sol test harness: 617 tests, 612 passed, 5 failed.
sol failing test: it registers when the application cannot
  ... the same five, and only the five
```

That output is **byte-identical to the clean baseline**. The total did not move (all tests ran, the
teardown failed afterwards), the failure count did not move, no sixth name appeared. By this round's
own documented oracle — *"A plant is dead when the failure COUNT RISES ABOVE FIVE, or when a sixth
name appears"* — the plant is alive. In that particular run japa's error printer did survive and
printed a block, but the briefing's trap 2 forbids reading error blocks, and the printer is known to
crash in `Youch.toANSI` on some stacks in this tree, in which case there is nothing at all.

**What else I measured on the same instrument, so the boundary is exact:**

| failure channel | counted in `aggregates.failed`? | named? |
| --- | --- | --- |
| an ordinary test failure | yes | yes |
| `group.each.setup` throws | yes | yes (`a test whose setup throws`) |
| a test timeout | yes | yes (`a test that times out`) |
| `group.setup` throws | **no** — the group's tests never run, so `total` DROPS | **no** |
| `group.teardown` throws | **no**, and `total` does not move either | **no** |
| a throw or rejection after a test resolved | no (the test is `passed`) | no; reaches sol's `process.on` handlers, so `decideUnitExit` prints a reason |

`group.setup` is at least visible as a changed total. `group.teardown` is invisible in every number
the instrument prints.

---

## Finding 6 — the `unservable` retry installs nothing AND disarms itself, so the process is left with no bound for its whole life, which is the exact state finding 14 condemned; and the disarm's stated reason is false for one of the four repairs its own message recommends. NON-BLOCKING

**File.** `packages/sol/src/isolation/unpublished/derive_connection_ceiling.ts:511-556` (the new
`unservable` branch) and `:410-:418` (the retry's disarm).

**Route.** Host declares `isolation.deploymentNodes: 11` and nothing else, stock PostgreSQL.

1. Boot: the database is briefly away. `readServerConnectionLimits` returns `undefined`, boot warns,
   arms `pendingCeilingDerivation`, installs no bound, returns `unreadable`. This is findings 13/14's
   accepted posture.
2. The database comes back. `connect()` calls `retryDerivedConnectionCeiling()`
   (`pooled_pg_driver.ts:275`), which runs the armed closure with `onUnfittable: 'warn'`.
3. The derivation now answers: share 7, ceiling 3, `ceiling <= INFRASTRUCTURE_CONNECTIONS` ->
   `warn(unservable)` and `return { kind: 'unservable', ceiling: 3 }` with **nothing installed**.
4. `if (outcome.kind === 'derived' || outcome.kind === 'unservable') pendingCeilingDerivation =
   undefined`. The retry is disarmed. Nothing will ever look again.

**Reproduced** against the real `applyDerivedConnectionCeiling` with a stand-in `Database`:

```
========== B: server away at boot, then comes back
boot outcome        : {"kind":"unreadable"}
ceiling installed   : undefined
retry pending       : true
--- the retry WITH a server that answers ---
retry outcome       : {"kind":"unservable","ceiling":3}
ceiling installed   : undefined
atOrOverCeiling     : false
last warning        : multitenancy: this node's derived connection ceiling is 3 registered connection(s)...
```

**Three things wrong with that resting state.**

1. `connectionCeiling()` is `undefined` and `atOrOverCeiling()` is `false` for the life of the
   process, on a host that declared `deploymentNodes` and therefore never hand-computed
   `maxTenantConnectionsHardCeiling`. That sentence is a quotation from finding 14's own docblock at
   `:283-:289`, describing the state it exists to have fixed.
2. The warning it prints says *"this node would admit 0 tenant connection(s) and refuse every
   request for one"*. Nothing was installed, so that is not what happens: the node admits
   connections without limit. An operator reading a refusal-shaped message while the bound is absent
   is the same class as finding 16, which this pass fixed one function away.
3. The disarm's reason — *"asking the same server the same question again cannot change that"* — is
   false for the first of the four repairs the message itself recommends. `max_connections` is a
   server setting; raising it needs a PostgreSQL restart but **not** a sol restart, and after that
   restart the answer would be different. An `unreadable` retry keeps asking across exactly such a
   restart; an `unservable` one has stopped.

**On whether the boot half is a regression: it is not, and I checked.** At `f74a0ad` the same host
hit the *unfittable* refusal instead, because the broken declared-config seam made
`isIsolationFieldDeclared('maxTenantConnections')` answer `true` for a host that declared nothing.
Both refuse the boot. Reproduced:

```
========== A: server answers at boot (11 nodes, stock PG)
boot outcome        : {"kind":"THREW","message":"multitenancy: this node's derived connection
ceiling is 3 ... Lower isolation.deploymentNodes, raise the server's max_connections, ..."}
```

So the only behaviour that moved in the harmful direction is the retry's, and it moved from
fail-closed (a bound that refuses everything) to fail-open (no bound at all).

---

## Finding 7 — root 3's plane gate was applied in two of the three places the same assertion is made. `queryForInstance`'s horizon is still unconditional. NON-BLOCKING

**File.** `packages/sol/src/isolation/unpublished/tenant_adapter.ts:138`.

The three sites and what this pass did to each:

| site | after `f19aa7f` |
| --- | --- |
| `statement_gate.ts:181` (every builder statement) | `if (plane !== undefined && plane !== 'central')` |
| `tenant_adapter.ts:185` (`modelConstructorClient`, the `options.client` branch) | `if (plane !== 'central')` |
| `tenant_adapter.ts:138` (`queryForInstance`, the instance write route) | **unconditional** |

**Route.** A central-plane model instance, `row.someField = x; await row.save()`, inside a sol scope
that has aged past its horizon. `TenantAdapter.update` -> `super.update` -> `queryForInstance` ->
`assertScopeWithinHorizon(Date.now())` -> `E_TENANT_SCOPE_EXPIRED`. The same model's **read** is now
exempt. Root 3's own argument — *"a horizon bounds a scope's authority over one tenant's data and the
central plane carries none"*, and *"`TenantScopeExpiredException` tells a host to re-enter through
`tenancy.run`, which re-classifies the tenant by reading the central registry"* — applies to a write
to the registry exactly as it does to a read of it, which is why `assertClientBelongsToScope` opens
with `if (plane === 'central') return` for both.

Not reproduced end to end (it needs a booted adapter with a live expired scope and a database);
established by reading the three call sites, which is a code fact and not a prose one. Non-blocking:
the behaviour is a refused write, which is fail-closed. It is reportable because the defect root 3
names is *"the two controls disagreed about the same plane in the same function"*, and after the
repair they still do, in a third function in the same file.

A smaller consequence of the same line, now that root 9 assigns sol's adapter to **every** model
`registerModel` sees: a host model carrying one of the two shadow plane spellings gets
`E_TENANT_SCOPE_EXPIRED` out of `queryForInstance` on `save()` where `statement_gate.ts` would now
correctly skip it, and `PlaneUndeclaredError` — the refusal ISO-01's fail posture asks for — is what
the next line would have thrown.

---

## Finding 8 — `grep "sol test harness"` can answer 2 for one run, so the documented way of counting runs is not reliable on the two runs that matter most. NON-BLOCKING

**File.** `packages/sol/tests/helpers/runner_logic.ts:67-70` claims *"the tally ... stays the only
one carrying the `sol test harness:` marker, because that marker is how a run is counted"*. The same
file's `decideUnitExit` returns two reasons that both begin `sol test harness:` (`:146` and `:170`),
and `runner_entries.ts:118` prints the reason on the same stream. `bin/test.ts:32` prints a third.

**Reproduced** in the `group.setup` probe above, whose output carries both:

```
sol test harness: 0 tests, 0 passed, 0 failed.
...
decideUnitExit    : {"code":1,"reason":"sol test harness: 0 tests ran. No spec matched ..."}
```

So on a run where the glob matched nothing, or where a process-level error fired, the marker appears
twice; and on an audit refusal in `bin/test.ts` it appears once with no run behind it at all. A
group-by-group sweep that counts runs this way over-counts exactly the groups that failed in those
two ways. This is pre-existing, not introduced by `e520c5a`; what `e520c5a` added is the claim.

---

## Finding 9 — the declared-config seam's stated limit is reachable by ordinary host code, and a second `defineConfig` call anywhere in the process clears the first. NON-BLOCKING

**File.** `packages/sol/src/boot/config_defaults.ts:152-186` and
`src/boot/unpublished/declared_config_seam.ts:45` (`declared.clear()`).

I ran the real `defineConfig` / `resolveConfig` / `setConfig` / `isIsolationFieldDeclared` over the
scenarios. The host declares only `deploymentNodes`, so the correct answer is always
`maxTenantConnections=false deploymentNodes=true`:

```
1 documented: setConfig(defineConfig(literal))                 => maxTenantConnections=false deploymentNodes=true
2 untyped: setConfig(literal)                                  => maxTenantConnections=false deploymentNodes=true
3 defineConfig only, setConfig never called                    => maxTenantConnections=false deploymentNodes=true
4 setConfig(resolveConfig(literal))                            => maxTenantConnections=false deploymentNodes=false
5 spread: setConfig({...defineConfig(literal)})                => maxTenantConnections=TRUE  deploymentNodes=true
6 structuredClone of a resolved config                         => maxTenantConnections=TRUE  deploymentNodes=true
7 JSON round trip of a resolved config                         => maxTenantConnections=TRUE  deploymentNodes=true
8 frozen literal through defineConfig                          => maxTenantConnections=false deploymentNodes=true
9 defineConfig twice, the SECOND declaring nothing             => maxTenantConnections=false deploymentNodes=FALSE
10 setConfig twice, second with the same marked object         => maxTenantConnections=false deploymentNodes=true
```

The documented path (1), the untyped path (2) and a frozen literal (8) are all correct, which is
the repair working.

**5, 6 and 7 are the declared limit, and the words it is declared in are wrong.** The docblock says
*"a host that spreads a resolved config into a fresh literal loses the mark ... That is this bug in a
shape nobody has written."* `export default { ...defineConfig({ ... }), extraKey }` is an ordinary
line, and `structuredClone` of a config is ordinary in a test harness. For such a host
`isIsolationFieldDeclared('maxTenantConnections')` answers `true` over sol's own default of 50, the
appetite becomes 530 sockets at peak, and the boot is **refused** on every server under 543 — which
is finding 5's whole defect, surviving on a shape a host can easily reach. The spread also loses
nothing else visible, so there is no diagnostic.

**9 is new and is not declared anywhere.** `recordDeclaredIsolationFields` opens with
`declared.clear()`, `defineConfig` is published (`etc/sol.api.md:28`), and the record is
process-global. So any second `defineConfig` call — a satellite's own config helper, a second config
variant, a test fixture — wipes the host's declarations and the ceiling derivation then treats a host
that *did* choose a cap as not having chosen one. The direction is fail-open. At `f74a0ad` this
coupling did not exist, because the record was taken at `setConfig`, once, from whatever the provider
was handed.

**4 is not reachable by a host** and I say so rather than counting it: `resolveConfig` is not in any
golden.

---

# 2. ARGUMENTS I RETRACTED

I had a side, so this is the longest section, and three of these were my strongest-looking leads.

1. **"`registerModel` assigning the adapter first and unconditionally makes ISO-01's refusal
   unreachable."** This was my best candidate for root 9 having traded a crash for a silent wrong
   route. It does not. I traced every route for a plane-less model that now carries
   `unifiedAdapter`: a read goes `modelConstructorClient` then `TenantAdapter.query()`, whose second
   statement is `planeOf(modelConstructor)` (`tenant_adapter.ts:67`), which throws
   `PlaneUndeclaredError`; a write goes `insert` -> `super.insert` -> `queryForInstance`, whose
   `planeOf` at `:150` throws. Both refuse before any statement reaches the engine, by name, at the
   first query, which is where ISO-01's fail posture puts it. The repair is sound. The only residue
   is the wrong-exception ordering noted at the end of finding 7.

2. **"The `unservable` verdict newly refuses a host that booted at `f74a0ad`."** I reproduced it and
   it is false: the same host hit the unfittable refusal at `f74a0ad` through the broken seam. I also
   worked the algebra to see whether `unservable` could fire where `unfittable` does not —
   `share >= appetite` with `ceiling <= 3` requires `floor(share/pool.min) <= 3` and
   `share >= registrations * pool.max`, which with `registrations >= 4` has no solution at knex's
   defaults — and could only reach it on the `!chosen` path, where `f74a0ad`'s seam answered
   `chosen = true`. Dropped as a boot regression; only the retry half survives, as finding 6.

3. **"`knexTransactionOfBuilder` rests on a premise that fails open."** Verified independently by
   running, not reading, with a stubbed dialect and the real knex 3.3.0 `Transaction`:
   `transacting === true` is present on a top-level transaction client, a nested savepoint, a
   `transactionProvider()` client, a client from a different knex instance, and one reached through a
   `Proxy`. And the direction that would matter is closed by knex itself:
   `builder-interface-augmenter.js:70-79` assigns `this.client = transaction.client` **only** when
   `transaction.client.transacting` is truthy, and otherwise logs `Invalid transaction value` and
   leaves the builder's client alone. I measured that too: `client changed=false, knex warned=true`.
   So there is no route by which `builder.knexQuery.client` is a transaction client without the mark.
   Premise holds.

4. **"`AsyncLocalStorage` does not propagate across an await, so the pivot gate's retraction is
   itself wrong."** Measured across `await null`, `await Promise.resolve()`, `queueMicrotask`,
   `setImmediate`, `setTimeout(1)`, a nested async callee, and a promise created inside the scope and
   awaited outside it. The store survived all seven; `before === after` across an awaited async call
   is `true`. The retraction in the docblock is correct and the old reason was indeed false. I then
   grepped the whole of `src/` and `tests/` for any other code resting on the retracted belief: the
   only other occurrence of "microtask" is `connection_lru.ts:135`, which is about `.then`/`.finally`
   ordering and is a different and correct claim. Nothing else depends on it.

5. **"The `$n` to `?` rewrite binds arrays wrongly, so ISO-15 and ISO-17 now run against the wrong
   subject."** This looked serious: knex expands an array binding into a comma-separated list in
   several contexts, which would have destroyed `?::regclass[]` and
   `unnest(?::text[], ?::text[], ?::text[])`. Measured with the real knex: `db.raw()` passes array
   bindings through untouched as single parameters, for `?::text[]`, two arrays, three-way `unnest`,
   an empty array, the actual `subject` CTE head and the actual five-binding `TENANT_KEY` head. No
   expansion anywhere. I also verified the premise the repair rests on, since it was cheap: all four
   pre-fix shapes throw `Expected N bindings, saw 0` at `toSQL()` time, before any socket. Root 1 was
   real and its repair compiles correctly.

6. **"ISO-05's boot warnings are now dropped, because `ctx.warnWhenBooted` registers an
   `app.booted()` hook and the booted phase is over by `ready`."** My repro showed
   `app.getState()` is `warmed` during `ready`, which made this look certain. It is false:
   `isBooted` is `state !== 'created' && state !== 'initiated'`
   (`application-TLzZVFOE.js:2057`), so `warmed` counts and `app.booted(handler)` runs the handler
   immediately. The warnings are emitted.

7. **"Root 4's reorder breaks uninstall, because the row is stamped `deleted` before
   `driver.destroy` and tenant resolution refuses a deleted tenant."** Read
   `SchemaPgDriver.destroy` (`schema_pg_driver.ts:108`): it is `schemaName(tenant)`,
   `disconnect(tenant)` and a `DROP SCHEMA IF EXISTS` on the provisioning connection. No tenant
   resolution, no scope, nothing that reads `status`. The reorder is safe and the direction of being
   wrong is the one the comment argues for.

8. **"`withTenantRls`'s relaxed `connectionName` refusal reinstates the silent redirect finding 14
   was about."** Partly, and not in a way worth a finding. With `options.transactor` supplied,
   `rls.ts:230` never consults `options.connectionName` on any path, so passing both is a
   contradictory call whose transactor wins. The option's own doc scopes it to the default
   transactor. Pre-existing, defensible, and not changed by this commit beyond un-refusing the call.

9. **"The statement gate's new plane gate opens a hole for a builder with no model, which used to be
   covered by the unconditional horizon."** `installStatementGate` patches
   `ModelQueryBuilder.prototype.execQuery`, and a `ModelQueryBuilder` is constructed with its model,
   so `builder.model` is always present on that prototype. `plane === undefined` therefore means a
   model with no declaration and not a raw builder. Raw `db.from(...)` and `db.rawQuery` never
   reached this prototype at `f74a0ad` either; they are `08-scope.md` section 6's declared limit.

10. **"The central-plane horizon exemption lets an expired scope read per-tenant data."** The central
    plane's `DriverProtection` is `{ backstop: 'none' }` on every PostgreSQL driver and
    `PLANE_ROW_SCOPE` has no central entry, so a central-plane read was never scoped to one tenant
    and the horizon was never what bounded which tenant it could see. The exemption lets a read that
    was always fleet-wide continue past the horizon; it does not widen reach.

11. **"The `ConnectionLru` constructor's early `return` for a non-database pool skips something."**
    Read it: there is nothing after the `registerConnectionPool` assignment in the constructor, and
    `#leaveBudget` is assigned on both branches. No finding.

12. **"The `?`-count rule or the `SQL_FLOOR` would have caught my `CREATE TRIGGER` plant."** The
    literal count printed `138` identically on the clean run and the planted run, so the statement is
    not in the subject and neither rule 2 nor the floor can see it. This is why finding 3 names the
    keyword filter rather than the rules.

13. **"The seam records at `defineConfig`, which runs at config-module evaluation, so AdonisJS's
    config loader may clone or merge the object and lose the mark before `setConfig` sees it."**
    `RcFileManager`/`ConfigManager` store the imported default and `Config.get` is a lodash `get`
    over it; no clone. And the documented path measured correct (scenario 1). Dropped, except for the
    spread/clone shapes a *host* writes, which is finding 9.

---

# 3. WHAT I COULD NOT REACH

- **The real width of the `ready` window.** Finding 1 proves the failure case is permanent, but I
  could not measure how long the success case takes, because `readAppliedMigrations` plus
  `probeRlsCatalog` over a host's relation set needs a live PostgreSQL. With a database I would
  measure wall-clock time from `listening` to the end of `isolationWiring.ready` on a cold pool with
  TLS, against a host with a realistic relation count, and fire requests into it. The commit's word
  is "milliseconds" and the first act of the block is a connection handshake.
- **Whether a request served inside that window reaches an unprotected relation in practice.** That
  needs a host with a shared-plane relation whose policy is missing, a live database and a real
  route.
- **The engine's reaction to the rewritten statements.** `RUNTIME_ROLE_SQL`'s `subject` CTE with
  `?::regclass[]` cast once and cross-joined, and `TENANT_KEY_DERIVATION_SQL`'s schema bound in two
  positions, both compile and bind correctly through knex (measured), but I could not execute either
  against PostgreSQL. In particular `'nonexistent.table'::regclass` raises in a CTE as readily as in
  a `WHERE`, and whether the CTE changes *when* that cast is evaluated relative to the old positional
  form is an engine question.
- **Finding 7 end to end.** It needs a booted adapter, a live expired scope and a central-plane row
  to save.
- **A second process.** Nothing here required one, but the `unservable` disarm of finding 6 would be
  worth watching across a real PostgreSQL restart that raises `max_connections`, which is the case
  its reason denies.
- **More time on the two gates I did not attack.** I broke `check-sql-placeholders` and
  `check-rls-probe-choke`; I did not get to `check-config-has-reader.mjs`'s new per-object reader, nor
  to any of the three gates' own `--self-test` suites as subjects in their own right.

---

# VERDICT ON MY POSITION

**It survives.** A real host is worse off at `f19aa7f` than at `f74a0ad`, in two independent places,
and both are reproduced with the pre-commit body as the control.

1. **The host whose ISO-05/ISO-06 verification fails for any reason, a transient database error
   included.** At `f74a0ad` that host did not start: the check ran inside `app.boot()` and no socket
   was ever opened. At `f19aa7f` it starts, listens, logs "started HTTP server", serves requests
   against the relation it just refused, never becomes ready, and skips nine of sol's own eleven
   installers' `ready()` — including the one that wires tenant-resolution cache invalidation. The
   commit says the refusal "still takes the process down". It does not (finding 1).

2. **The host whose derived ceiling leaves it one tenant connection, or whose warm connections are
   leased except the newest.** Ten nodes on a stock PostgreSQL derive exactly the first. At `f74a0ad`
   such a node shed and kept serving new tenants; at `f19aa7f` the pre-admission shed can no longer
   find a victim, and every new tenant gets a 503 for the life of the process. That is finding 6 of
   the round of 2026-11-05 reopened, in the commit whose sibling repair claims to have closed it
   (finding 2).

A third thing is worse in a way that is not a host but is arguably costlier: **the suite's floor
stopped being a complete oracle in the commit that was supposed to make it one.** A
`group.teardown` failure prints the baseline line, the baseline total and the baseline five names,
exactly. Every plant judged by that line from here on inherits the blind spot, this round's own
measurements included (finding 5).

Against my side, honestly: root 1, root 4, root 9 and the two dependency premises all hold up under
running rather than reading, and the `unservable` boot refusal is not a regression. The pass is not
mostly wrong. It is wrong in two places where it moved a control's phase or widened a control's
scope — which is the class the briefing names first, for the fourth round running.
