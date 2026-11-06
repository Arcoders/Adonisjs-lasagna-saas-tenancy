# LENS 1: the per-statement and per-transaction mechanism (`c16266f` + `7987c68`)

Worktree `C:\lasagna-round\l1`, detached at `f74a0ad`. Baseline re-measured before any plant:
`sol test harness: 610 tests, 605 passed, 5 failed`, the five being the declared floor in
`isolation_provider_wiring.spec.ts`. Every plant below was restored with `git checkout --` and the
floor re-read; the closing verification is at the end of this file.

All probes are `.mts` files under `C:\lasagna-round\l1\probe-l1\` (untracked, nothing else in the
tree is modified) and are run with `npx tsx probe-l1/<name>.mts` from the worktree root.

---

## FINDINGS

### 1. SCP-01's horizon now refuses the CENTRAL plane, and that is the route a provisioning job marks itself `failed` on. BLOCKING

**Route a host takes.** `jobs/install_tenant.ts:42` opens a tenant scope with
`horizonMs: MAX_SCOPE_HORIZON_MS` and says in its own comment "The cap still applies, so even this
expires". Inside it the job provisions, migrates and seeds, and then writes the tenant's status:

```
install_tenant.ts:115   } catch (error) {
install_tenant.ts:116     tenant.status = 'failed'
install_tenant.ts:117     await tenant.save()      <-- now throws TenantScopeExpiredException
install_tenant.ts:118     throw error              <-- never reached
```

`Tenant` is a CENTRAL-plane model. SCP-04's compare exempts it by name
(`tenant_adapter.ts:294`, `if (plane === 'central') return`, with a whole paragraph of its docblock
explaining that a central-plane model "reaches the tenants registry, which belongs to no tenant").
`assertScopeWithinHorizon` was given no such exemption on either of its two new call sites:

- `packages/sol/src/isolation/unpublished/tenant_adapter.ts:138` - every instance write, which is
  `tenant.save()`;
- `packages/sol/src/isolation/unpublished/statement_gate.ts:145` - every `execQuery` on
  `ModelQueryBuilder.prototype`, which is `Tenant.find(id)`.

So once the job's own declared horizon passes, the job cannot record its outcome. The first
`tenant.save()` past the horizon throws, the catch runs `tenant.save()` again and throws the same
exception, `throw error` is never reached, and the job rejects with `TenantScopeExpiredException`
while the tenant stays `provisioning` for ever and the original cause is destroyed.

Three more sites of the same shape, all inside a scope that declares the one-hour horizon:

- `jobs/uninstall_tenant.ts:46` + `:62-64`. `driver.destroy(tenant)` drops the tenant's storage and
  THEN `tenant.deletedAt`/`status = 'deleted'` is saved. A horizon that passes during `destroy`
  refuses that save, so the row stays `active` with its storage gone. That is precisely the
  divergence the comment three lines above it says "tripped the doctor".
- `lifecycle/tenant_healer.ts:342-343`, the quarantine write, reached from inside the install job's
  scope.
- `commands/tenant_reprovision.ts:79,90,93` and `commands/destroy_tenant.ts:56`.

**There is no escape hatch.** `unscoped(fn)` writes to a separate `bypassStorage`
(`src/scoping.ts:33`), so `tenancy.currentScope()` is unchanged inside it and the horizon still
refuses, although `unscoped`'s own docblock names "central migrations" as its purpose.

**Reproduced** (`probe-l1/probe-b.mts`, which drives the real `TenantAdapter.queryForInstance` and
the real patched `execQuery` with a central-plane model carrying the `connection` the boot assigns):

```
$ npx tsx probe-l1/probe-b.mts
WRITE  REFUSED  : central-plane tenant.save() past the horizon -> TenantScopeExpiredException
READ   REFUSED  : central-plane Tenant.find() past the horizon -> TenantScopeExpiredException
statements that reached the engine: []
```

With the two new lines planted out, which is the pre-`c16266f` state of both routes:

```
WRITE  PERMITTED: central-plane tenant.save() past the horizon built its query (built=1)
READ   PERMITTED: central-plane Tenant.find() past the horizon
statements that reached the engine: ["Tenant"]
```

This is the class the briefing names first: a control whose scope widened and now refuses something
that worked.

---

### 2. The same widening refuses a host's OWN models, two lines below a comment that exists to stop exactly that. BLOCKING

**Route.** Any Lucid model in the process, sol's or not: `installStatementGate` patches
`ModelQueryBuilder.prototype`, and sol's adapter is attached only to `SOL_BASE_MODELS` plus
registered models (`boot/isolation_wiring.ts:252-254`, `:269-273`). A host's own
`class Invoice extends BaseModel` that never registered keeps Lucid's default adapter and never
compared a horizon anywhere; the prototype patch reaches it by inheritance regardless.

`statement_gate.ts:127-130` gates the SCP-04 compare on `declaredPlane(model)` with the reason
written out: "a model with no plane belongs to the host and not to sol, and refusing it here would
break every non-sol Lucid model in the process". `assertScopeWithinHorizon(Date.now())` at
`statement_gate.ts:145` has no such gate. So inside an expired tenant scope a host's session table,
lookup table, queue table or lock table read is refused with sol's `TenantScopeExpiredException`.

**Reproduced** (`probe-l1/probe-a.mts`):

```
$ npx tsx probe-l1/probe-a.mts
REFUSED   : a host's own model with no static plane -> TenantScopeExpiredException
REFUSED   : a CENTRAL-plane model (the tenants registry) -> TenantScopeExpiredException
REFUSED   : a builder with no model at all -> TenantScopeExpiredException
statements that reached the engine: []
```

and with `statement_gate.ts:145` planted out (the pre-`c16266f` state):

```
PERMITTED : a host's own model with no static plane
PERMITTED : a CENTRAL-plane model (the tenants registry)
PERMITTED : a builder with no model at all
statements that reached the engine: ["HostOwnThing","Tenant","<no model>"]
```

Whether the horizon SHOULD bound a host's unrelated models is the user's call. What is not a
judgement call is that the two controls in the same function disagree about whose models they are
for, and only one of them says so.

---

### 3. The route finding 7 exists to close still permits F94's own shape when the attached transaction is UNBRANDED, and `rls.ts` promises the opposite in a docblock a host reads. BLOCKING

**The mechanism.** The new reader produces a compare only when a brand is READABLE:
`scopedTransactionOfBuilder` returns `undefined` unless `scopeOfClient(carried)` succeeds
(`scoped_transaction.ts:228`), and the `builder.client` fallback engages only when
`direct.isTransaction === true` (`statement_gate.ts:120-124`). On the real `useTransaction` route
`builder.client` is NOT the transaction, which is finding 7's whole premise. So for a plain
`db.transaction()` both halves answer nothing, `held === undefined`, and no compare runs at all.

**Route.** `const trx = await db.transaction()` on tenant A's connection, then inside tenant B's
scope `Post.query().useTransaction(trx)` and execute. The identical transaction is refused
`unbranded-client` through `Model.query({ client: trx })` and through
`row.useTransaction(trx); row.save()`.

**`rls.ts` states the opposite.** `src/isolation/rls.ts:165-170` (the finding-20 block, at HEAD):
"A scope for a DIFFERENT tenant: deliberately not minted from ... and falling through leaves an
unbranded client that SCP-04 refuses at the first statement with a message naming both tenants."
The same docblock, at `rls.ts:120-121`, tells the caller to pass the transaction with
`model.useTransaction(trx)`. On that spelling there is no refusal.

**Reproduced** (`probe-l1/probe-c.mts`, all three routes, one scope, one raw transaction):

```
$ npx tsx probe-l1/probe-c.mts
ROUTE useTransaction(db.transaction() on A)  inside B's scope : PERMITTED
ROUTE Model.query({ client: db.transaction() on A }) in B's scope : REFUSED (unbranded-client)
ROUTE row.useTransaction(raw).save()         inside B's scope : REFUSED (unbranded-client)
statements that reached the engine: ["reached the engine"]
```

**And a savepoint is in the same class, which widens it to sol's own mint.** `ScopedTransaction
extends TransactionClientContract` (`types/scope.ts:300`), so `trx.transaction()` is published.
Lucid's nested transaction builds a fresh knex client: `Transaction`'s constructor assigns
`this.client = client` (`node_modules/knex/lib/execution/transaction.js:51`) and `makeTxClient` is
`Object.create(client.constructor.prototype)` (`:343`), whose `constructor` is the dialect Client
class and not the parent object, so the brand (an own, non-enumerable property of the parent
trxClient) is not inherited. Measured (`probe-l1/probe-f.mts`):

```
savepoint knex client carries the brand : false
parent    knex client carries the brand : true
the base connection client carries it   : false
```

So a savepoint of a SCOPE-MINTED transaction is refused `unbranded-client` on the two older routes
(a legitimate nesting a host cannot use) and silently permitted on the new one (a foreign one it
should not be able to use). The gate's docblock writes the unbranded hole down for the PIVOT path
only (`statement_gate.ts:177-181`); for `execQuery` it is not stated anywhere.

Not a regression: the route was open before too. It is reported because the commit's claim is that
the route is now compared, and for the unbranded case it is not, while a published docblock asserts
a refusal that does not occur.

---

### 4. Finding 14's refusal does not read `options.transactor`, so it fires on a route its own message does not describe and refuses the remedy it recommends. BLOCKING

`src/isolation/rls.ts:203`:

```ts
if (sameTenantScope && options.connectionName !== undefined) { throw new Error(...) }
```

`options.transactor` is not in the condition. Two consequences.

1. **A host that passed both worked before and is refused now.** With a transactor supplied the
   scoped mint is never reached (`rls.ts:216`) and `connectionName` was already inert, because
   `defaultTransactor(options.connectionName)` at `rls.ts:110-113` is its only reader. So the
   refusal's stated reason ("The scoped route mints its transaction through scope.transaction,
   which asks the isolation driver which connection this tenant is on") is false of the call it
   fires on.
2. **The message's own remedy is refused.** It ends "or pass your own transactor opened on that
   connection if you mean to leave the scope's." A caller who does that and keeps `connectionName`
   is refused by the same line.

**Reproduced** (`probe-l1/probe-d.mts`; the harness keeps the tenancy seam live for the whole async
callback, see RETRACTED 6):

```
$ npx tsx probe-l1/probe-d.mts
transactor only                : WORKS (ok)
transactor PLUS connectionName : REFUSED (@adonisjs-lasagna/sol: withTenantRls was given connectionNam...)
connectionName only            : REFUSED (@adonisjs-lasagna/sol: withTenantRls was given connectionNam...)
```

With `rls.ts:203` planted to `if (false && ...)`, which is the pre-`c16266f` state:

```
transactor only                : WORKS (ok)
transactor PLUS connectionName : WORKS (ok)
```

The finding-14 witness at `scoped_transaction.spec.ts:885` passes no transactor, so it cannot see
this. Reachability depends on a host passing both, which `transactor`'s own doc calls
"Advanced/testing"; the second consequence holds for any host that follows the message.

---

### 5. Rule 9 does not hold the install at the top level of `boot`, and the install can be moved into an uncalled sibling with the gate green. NON-BLOCKING

`scripts/check-rls-probe-choke.mjs:710-737` checks three things about `installStatementGate`: that
there is exactly one call in the module that calls the choke, that it takes one argument, and that
`call.nesting === null`. `nesting` is only an `if`, ternary, `&&`/`||`/`??`, loop, `try`/`catch` or
`switch` (`:266-275`). A function declaration is NOT nesting, and unlike rule 2 for the choke
itself (`:613`, `if (call.host !== HOST_METHOD)`) rules 8 and 9 never look at `call.host`.

**The plant it exists to catch does go red**, both controls:

```
$ sed -i '180s/.*/    \/\/ PLANT 1: the install deleted/' packages/sol/src/boot/isolation_wiring.ts
$ sed -i '10s/.*/\/\/ PLANT 1: import removed/'          packages/sol/src/boot/isolation_wiring.ts
$ node scripts/check-rls-probe-choke.mjs
ISO-06 rule 9: src/boot/isolation_wiring.ts calls installStatementGate 0 time(s) and SCP-04 asks for exactly one. ...
check-rls-probe-choke: 1 violation(s) over 1 package(s)        EXIT=1
$ npx tsx bin/test.ts | grep -E "harness|^  x "
  x a model registered before boot comes back already hooked (1.08ms)     <-- the new spec
  ... the five floor failures ...
sol test harness: 610 tests, 604 passed, 6 failed.
```

**A disarm that keeps rule 9 green.** Replace line 180 with a comment and append to the same file:

```ts
function wirePerStatementChecks(drivers: Parameters<typeof installStatementGate>[0]): void {
  installStatementGate(drivers)
}
void wirePerStatementChecks
```

One call, one argument, no `if`, no loop, no `try`, and the gate is never installed:

```
$ node scripts/check-rls-probe-choke.mjs
check-rls-probe-choke: ISO-06's choke holds over 1 package(s)        EXIT=0
```

The spec DOES catch this shape (`610 tests, 604 passed, 6 failed`, the extra being "a model
registered before boot comes back already hooked"). So nothing is currently undefended. What is
wrong is the commit's own argument for having two controls: "a gate rule and a spec fail for
different reasons and either alone is a single point of failure". For this shape there is one
control, not two, and `guards.register.mjs:235` describes rule 9 as "exactly one unconditional call
of `installStatementGate` taking the driver registry as its single argument", of which "taking the
driver registry" is also unchecked (the rule reads `argCount` only, never the identifier, where rule
3 does hold the choke's identifier against `derivedBindingsOf`). The fix that would close the shape
is one line: the same `call.host !== HOST_METHOD` test rule 2 already has.

The gate's own self-test runs its cases rather than reporting over nothing:
`node scripts/check-rls-probe-choke.mjs --self-test` prints
`check-rls-probe-choke --self-test: 85 case(s), 0 failure(s)`, exit 0, and the count matches the
register row's floor.

---

### 6. The pivot gate's ordering control is witnessed by an artefact of the spec helper, not by the property its docblock states. NON-BLOCKING

`statement_gate.ts:204-208`: "The ordering is also what makes the compare observable at all, which
its own witness measured: anything after the first await reads the scope a microtask later than the
statement was issued."

`AsyncLocalStorage` carries a scope across awaits, so that is false for a real host. What the
witness actually measures is the spec helper `inScope`
(`scoped_transaction.spec.ts:108-116`), which clears `tenancyCache.logCtx` in a `finally` that runs
as soon as `logCtx.run` hands back its promise. Everything after the first await in a spec's async
body therefore reads `tenancy.currentScope() === undefined`.

Planted the compare behind the await. The suite goes red, with the refusal reading `no-scope`
instead of `tenant-mismatch` - the seam artefact, not a microtask:

```
> SCP-04 the scope mints its transactions / finding 9: a pivot insert on a FOREIGN branded transaction is refused
- tenant-mismatch
+ no-scope
   at scoped_transaction.spec.ts:580
sol test harness: 610 tests, 604 passed, 6 failed.
```

With the same plant in place but the scope bound the way `tenancy.run` binds it (for the whole
callback), the refusal is identical before and after the await (`probe-l1/probe-e.mts`):

```
=== WITH PLANT P4 (compare behind the await) ===
REFUSED  : tenant-mismatch
=== AT HEAD (compare before the await) ===
REFUSED  : tenant-mismatch
```

The control is not broken: ordering it before the await still saves the ledger round trip, which is
the other half of the stated reason. What is wrong is that the witness would pass or fail for a
reason unrelated to the property, and the next reader will believe the microtask claim.

---

### 7. `c16266f` introduced the suite's flake, and it is a one-millisecond setup budget. NON-BLOCKING

`scoped_transaction.spec.ts:497` ("finding 10: a statement inside an EXPIRED scope is refused on the
relation route") admits a scope with `horizonMs: 1` at `:509-514` and then BUILDS its builder with
`adapter().query(model, { client })`, which since this same commit compares the horizon at routing
(`tenant_adapter.ts:177`). The case therefore has one millisecond between `admitTenantScope` and the
build, and past it the SETUP throws and the case fails for something that is not its subject. Both
`horizonMs: 1` uses in the file are new in `c16266f`;
`git show c16266f^:.../scoped_transaction.spec.ts | grep -n "horizonMs: 1$"` returns nothing.

Observed twice on a pristine tree in this worktree:
`sol test harness: 610 tests, 604 passed, 6 failed` with
`x finding 10: a statement inside an EXPIRED scope is refused on the relation route` beside the five
floor names. Mechanism forced (`probe-l1/probe-g.mts`, three milliseconds of other work between the
admit and the build):

```
(i)  the case SETUP threw: TenantScopeExpiredException
```

This is the "flickers to 6 under load" the briefing has to warn every lens about. It makes the
declared floor unreliable, which is the one number every plant in this repository is measured
against.

---

## ARGUMENTS I RETRACTED

1. **"The knex brand marks the base connection, so every query on that connection reads as one
   tenant's."** The commit's licence holds. `makeTxClient` is
   `Object.create(client.constructor.prototype)` with a per-transaction object
   (`knex/lib/execution/transaction.js:342-350`), `makeTransactor` is `makeKnex(trxClient)` (`:302`)
   so `trx.knexClient.client` is always that object, and Lucid's `TransactionClient` stores the knex
   transactor verbatim (`transaction_client/index.js:37-50`). Measured: `the base connection client
   carries it : false` (`probe-l1/probe-f.mts`). Knex is 3.3.0 and Lucid 22.4.2 in this tree.

2. **"A committed transaction's brand is compared against a dead transaction, so a statement is
   misrouted."** The brand IS still readable after the transaction settles - nothing deletes it, and
   `probe-l1/probe-f.mts` prints `brand still readable after settling : true`. But the only route
   that reads it is a builder a host held past the commit, and the compare then either passes (same
   tenant, after which knex refuses with "Transaction query already complete") or refuses
   `tenant-mismatch`. Neither reaches the wrong data, and the brand's `expiresAt` is read by nothing.
   No defect.

3. **"The pivot gate's plane compare is a dodge."** `plane-mismatch` AND `connection-mismatch` are
   both structurally unreachable on the insert route, because the plane and therefore the expected
   connection are taken off the same client the compare is about. The commit says so in those words
   ("the plane is needed for exactly two of that function's refusals ... `no-scope`,
   `unbranded-client` and `tenant-mismatch` read nothing but the client and the active scope"), so
   it is disclosed rather than hidden. Dropped.

4. **"The pivot gate's new `no-scope` refusal breaks a legitimate host."** It is a real behaviour
   change and I could not find a route that reaches it. Measured (`probe-l1/probe-h.mts`):

   ```
   === AT HEAD ===            branded transaction, NO active scope : REFUSED (no-scope)
   === PRE-c16266f ===        branded transaction, NO active scope : PERMITTED
   ```

   To reach it a host must hold a scope-minted transaction with no scope active, and
   `scope.transaction(fn)` is callback-managed while `AsyncLocalStorage` carries the scope through
   `fn`, its awaits, its `after('commit')` hooks and its promise chain. The shapes that escape are
   already the declared raw-transaction debt. Reporting it as a finding would have been an
   unnecessary repair.

5. **"The compare order is wrong for some builder whose knex client disagrees with where the
   statement goes."** I looked for the inverse of finding 7 and found none. `knexQuery.client` IS
   what knex runs the statement on; `clone()` is `new this.constructor(this.client)` so a clone
   carries the same client; `TransactionClient.modelQuery` builds `knexQuery` from the same trx it
   passes as `client` (`transaction_client/index.js:173-175`), so the two agree on the
   `Model.query({ client })` route; a second `useTransaction` overwrites `knexQuery.client` and
   knex-first reads the second, which is correct; and a subquery's builder never reaches `execQuery`
   at all. Knex-first is the right order and I could not break it.

6. **"The spec helper's seam leak makes the new witnesses vacuous."** It does clear
   `tenancyCache.logCtx` before an async body finishes (finding 6), but every committed case does
   its scope-dependent reading in the synchronous prefix of the function under test: `execQuery`,
   `InsertQueryBuilder.exec` and `withTenantRls` all read `tenancy.currentScope()` before their
   first `await`. I planted every control `c16266f` added and not one survived (see below), so the
   witnesses are real. It is fragile, not broken.

7. **"`installPivotWriteGate` is not idempotent, so the suite measures through stacked wrappers."**
   True that it has no flag of its own and that `gateOver`'s undo restores `execQuery` and the
   module flag but never `InsertQueryBuilder.prototype.exec`, so layers accumulate for the life of
   the test process. Measured: after three reset-and-install cycles one insert still reaches the
   innermost original exactly once (`probe-l1/probe-g.mts`, `(ii) ... 1 time(s)`), and in production
   the install runs once and the flag holds. No measured consequence, and test hygiene is outside
   this round.

8. **"An expired scope cannot write its audit row or close its platform session."** Measured false.
   The WORM append and the whole platform-session ledger go through `rawQuery`
   (`scope/platform_session.ts:1045,1083,1109,1135,1162,1186`), and a knex commit or rollback never
   touches `ModelQueryBuilder.prototype.execQuery`, so none of them meets the new horizon check. The
   cleanup the horizon DOES block is the lifecycle status write, which is finding 1.

9. **"Rule 9 can be disarmed by handing it the wrong argument."** Rule 9 reads `argCount` only, so
   `installStatementGate(<anything>)` passes it. But the argument is used only by
   `expectedConnection`, which is the LAST compare, so a wrong registry can only make the gate
   refuse MORE than it should, loudly, on every scoped statement. Not a silent disarm. The missing
   identifier check is folded into finding 5 rather than reported on its own.

---

## WHAT I COULD NOT REACH

- Anything needing a live PostgreSQL: whether a pivot insert that passes the compare actually lands
  in the right schema, and whether `trx.transaction()`'s savepoint behaves as the knex source says
  on a real connection (I read the source and demonstrated the prototype arithmetic, I did not run
  a real savepoint).
- Whether `install_tenant`'s one-hour horizon is reached in practice on a real fleet; I measured the
  refusal, not how often migrations and seeders take an hour.
- A second process: `installStatementGate`'s behaviour under a double provider boot in one process,
  and whether `Symbol.for` keeps two duplicated module instances agreeing as its comment claims.
- Whether `isolationWiring.boot` itself is held by anything to being CALLED. Rule 9 holds the call
  inside that module; nothing I found holds the module's own invocation, which is the rule-8 class
  one level up and predates these two commits.
- `related('tags').attach()` driven through real Lucid rather than through
  `InsertQueryBuilder.prototype` directly.

---

## PLANTS, AND THE RESTORE

Every control `c16266f` added, planted one at a time, suite re-run each time. The oracle is the
failure NAME beside the five floor names, not the count alone.

| Plant | File | Verdict |
|---|---|---|
| the knex-client brand removed | `scoped_transaction.ts:191` | KILLED - `a transaction attached by the REAL useTransaction route is refused` |
| the builder asked first again | `statement_gate.ts:120-124` | KILLED - same case |
| the pivot compare removed | `statement_gate.ts:210` | KILLED - `finding 9: a pivot insert on a FOREIGN branded transaction is refused` |
| the pivot compare behind the await | `statement_gate.ts:209-219` | KILLED, for the wrong reason (finding 6) |
| the horizon off the statement route | `statement_gate.ts:145` | KILLED - `finding 10: ... on the relation route` |
| the horizon off the instance write | `tenant_adapter.ts:138` | KILLED - `finding 10: an instance WRITE past the horizon` |
| the tenant compare dropped | `rls.ts:191` | KILLED - `finding 17: ...` (7 failed) |
| the absence folded back in | `rls.ts:191` | KILLED - `finding 18: ...` |
| the named connection dropped | `rls.ts:203` | KILLED - `finding 14: ...` |
| the install deleted from boot | `isolation_wiring.ts:10,180` | KILLED by rule 9 AND by the spec |
| the install moved to an uncalled sibling | `isolation_wiring.ts` | rule 9 GREEN, spec red (finding 5) |

No plant survived.

**Restore verified.** Every plant was undone with `git checkout -- <path>`, and the restore was
verified by re-reading the measurements rather than by inspection:

```
$ git status --porcelain
?? probe-l1/

$ npx tsx bin/test.ts | grep "sol test harness"      (three consecutive runs)
sol test harness: 610 tests, 605 passed, 5 failed.
sol test harness: 610 tests, 605 passed, 5 failed.
sol test harness: 610 tests, 605 passed, 5 failed.

$ node scripts/check-rls-probe-choke.mjs
check-rls-probe-choke: ISO-06's choke holds over 1 package(s)                      EXIT=0

$ node scripts/check-rls-probe-choke.mjs --self-test
check-rls-probe-choke --self-test: 85 case(s), 0 failure(s)                        EXIT=0

$ npm run check
check: OK - 25 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada.       EXIT=0
```

No tracked file differs from `f74a0ad`. The only thing left in the worktree is the untracked
`probe-l1/` directory holding the eight probe sources this report cites; `rm -rf probe-l1` returns
the tree to exactly as it was found. Nothing was committed and nothing was pushed. I rebuilt
nothing, because no source change outlived its plant.
