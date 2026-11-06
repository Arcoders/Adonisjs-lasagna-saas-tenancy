# Lens 3: the cross-tenant leaks and the mechanism that was moved to close them

**Seven findings, four of them blocking.** I ran the suite (baseline and under five plants), the
build, `npm run typecheck`, `npm run check`, `npm run lint`, `npm run knip:deps`,
`npm run gate -- sol`, and `check-platform-sessions`, `check-no-raw-transaction` and
`check-rls-scope-choke` each with and without `--self-test`. Baseline at `1d4e5f1` is
`sol test harness: 597 tests, 592 passed, 5 failed`, the declared floor. Every claim below was
reproduced by running something in `C:\lasagna-round\wt3`; the probes are in
`C:\lasagna-round\wt3\packages\sol\_lens3\`. Nothing tracked in the worktree is modified: every
plant was restored and `git status --short -- packages/sol/src` is empty.

Two of the four blocking findings are repairs of the twenty that did not take (4-nov findings 8 and
10). One is a new hole the repair opened in the published write path. One is finding 1's own class,
reintroduced by the commit that closed findings 7 and 8.

---

## Finding 1. The whole per-statement mechanism can be deleted from the provider's boot with the entire cadence green

**Claim.** `installStatementGate` is called from exactly one place in production and nothing in the
repository asserts that it is called. Deleting the call and its import uninstalls SCP-04's
statement-time compare and SCP-05's per-statement authority check for every host, and the suite, the
guard register, the typecheck, the build, lint, knip and `gate -- sol` all stay exactly as green as
on the untouched tree.

**The sequence.** A later wave, a revert, or a refactor removes two lines from
`boot/isolation_wiring.ts`. Every spec in the per-statement family installs the gate itself
(`gateOverCountingExec`, and five bare `installStatementGate(...)` calls in two spec files), so every
one of them keeps passing. A host then boots with no patch on `ModelQueryBuilder.prototype` and no
patch on `InsertQueryBuilder.prototype`: a revoked platform session serves every relation read again,
and a foreign transaction attached after routing reaches the engine again. That is the state the
round of 2026-11-04 raised as its finding 1, about two other mechanisms, and `3ab445e` closed for
ISO-12 one commit before `45785bd` opened it here.

**The reproduction.**

```
$ grep -rn "installStatementGate" packages/sol/src packages/sol/tests scripts
packages/sol/src/boot/isolation_wiring.ts:6:  import { installStatementGate } from '../isolation/unpublished/statement_gate.js'
packages/sol/src/boot/isolation_wiring.ts:176:    installStatementGate(drivers)
packages/sol/src/isolation/unpublished/statement_gate.ts:66
packages/sol/tests/.../platform_tenant_entry.spec.ts:22,148,464,484,551      <- the specs install it
packages/sol/tests/.../scoped_transaction.spec.ts:10,445                     <- the specs install it
```

The search works: the sibling line one below it, `registerRelationScopeHooksFromRegistry()`, and
`deriveScopedRelations` are both named in `scripts/check-rls-probe-choke.mjs` and
`scripts/guards.register.mjs`. `installStatementGate` and `statement_gate` appear in no gate, no
register row and no design document. `__statementGateInstalled()` is exported at
`statement_gate.ts:159` expressly so a spec can assert the install, and it has no caller anywhere.

Plant: delete line 6 and line 176.

```
$ npm test            -> sol test harness: 597 tests, 592 passed, 5 failed.   (baseline: identical)
$ npm run typecheck   -> exit 0
$ npm run build:all   -> exit 0
$ npm run check       -> exit 0
                         check: OK - 24 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada.
$ npm run lint        -> exit 0
$ npm run knip:deps   -> exit 0
$ npm run gate -- sol -> exit 0   gate: OK (1 affected workspace(s) typecheck clean).
```

Restored, `git status --short` clean for the file.

**Verdict:** `Confirmed`. **Blocking** (a whole cross-tenant control can leave in silence, which is
the shape this bundle exists to refuse).
**File and line:** `C:\lasagna-round\wt3\packages\sol\src\boot\isolation_wiring.ts:176`.
**Is it a repair that did not take?** It is finding 1's class reopened by the repair of findings 7
and 8. The commit `3ab445e`, titled "the two mechanisms the round deleted with everything green
cannot be deleted quietly", gave ISO-12's registration a witness; the gate written in the very next
commit got none.

---

## Finding 2. `Model.query().useTransaction(trx)` still reaches another tenant's connection unrefused, because Lucid's builder-level `useTransaction` does not touch `builder.client`

**Claim.** The premise `45785bd` is built on is false for the installed Lucid.
`statement_gate.ts` and the commit message both state that
"`ModelQueryBuilder.useTransaction(trx)` replaces `builder.client` AFTER the adapter has routed".
In Lucid 22.4.2 it does not: it calls `this.knexQuery.transacting(transaction.knexClient)` and
returns `this`, leaving `builder.client` as the routed query client. So the statement-time compare
reads a non-transaction, takes its `isTransaction === true` branch not at all, and skips. Meanwhile
knex rebinds the statement to the foreign transaction's connection. F94's read half is open on
exactly the spelling the repair names.

**The sequence.** A `schema-pg` or `database-pg` host. A transaction is opened inside tenant A's
scope (a batch job that opens one transaction and then loops `tenancy.run(tenant, ...)` over the
fleet is the canonical shape, and is the shape `08-scope.md`'s Mutant field for SCP-04 describes).
Inside tenant B's scope the host writes the idiomatic Lucid spelling:

```ts
await Post.query().useTransaction(trxOpenedInTenantAsScope).where('published', true)
```

`Post.query()` routes correctly to `tenant_B`. `.useTransaction` retargets knex to tenant A's
connection and leaves `builder.client` pointing at `tenant_B`. `execQuery` then reads
`builder.client.isTransaction === false`, skips SCP-04 entirely, and the SELECT executes in tenant
A's schema from inside tenant B's scope, with no refusal and no `seal.tenant_context` event.

Lucid reaches the same spelling on its own, with a write: `detach(ids, trx)` runs
`query.useTransaction(trx)` and then `query.del()`
(`orm/relations/many_to_many/query_client.js:272`), and `sync` does it three more times at `:301`,
`:335` and `:349`. A host passing a foreign `trx` to `detach` gets a cross-tenant DELETE on the
pivot table with the same skip.

**The reproduction.** `packages/sol/_lens3/probe_usetransaction.ts` drives Lucid's own
`ModelQueryBuilder.prototype.useTransaction` (not a hand assignment) over a builder whose client is
tenant B's routed client, inside tenant B's live scope:

```
$ npx tsx _lens3/probe_usetransaction.ts
BEFORE useTransaction
  builder.client.connectionName = tenant_22222222-2222-4222-8222-222222222222
  knexQuery.client.label        = knex-for-tenant_B
AFTER  useTransaction(trx minted for tenant A)
  builder.client.connectionName = tenant_22222222-2222-4222-8222-222222222222
  builder.client.isTransaction  = false
  knexQuery.client.label        = knex-for-11111111-1111-4111-8111-111111111111
execQuery inside tenant B scope: NO REFUSAL, statement ran
statements that reached the engine: 1
```

That knex really rebinds the statement is knex's own code, not my transcription.
`packages/sol/_lens3/probe_knex_real.mjs` loads `knex/lib/query/querybuilder.js` and calls knex's
own `transacting`:

```
$ node _lens3/probe_knex_real.mjs
transacting comes from knex itself: true
before: qb.client = knex-client-for-tenant-B
after : qb.client = knex-client-for-tenant-A
after : qb.client === tenant A client -> true
```

knex's implementation is `builder-interface-augmenter.js:70-79`: `this.client = transaction.client`.

The control case, same scope and same transaction, through the route the repair does cover
(`packages/sol/_lens3/probe_attach.ts`): `ROUTE 1 (ModelQueryBuilder.execQuery): REFUSED ->
tenant-mismatch`. So the compare works; it is simply never asked on this route.

**The witness is green over an unreachable state.** `scoped_transaction.spec.ts:469` sets
`builder.client = foreign` by hand. No Lucid code path produces that: `Model.query({ client })` sets
it at construction, and `useTransaction` never sets it at all. This is the same defect the commit
message convicts the previous spec of, in a different spelling: "the spec written for the case drove
the check through `modelConstructorClient`, the one route a real `useTransaction` never takes, so the
control was reachable in the spec and not in production."

**What the repair does still buy**, so this is not read as "finding 8 is untouched": `builder.client`
IS a transaction for the whole `Model.query({ client: trx })` family, including a `clone`, a
`paginate`'s count query, a relation built off such a builder and a `preload`'s second statement, and
the compare covers all of those. The instance half of finding 8 is genuinely closed, because
`BaseModel.useTransaction(trx)` really does set `$trx` (`base_model/index.js:1158`) and
`queryForInstance` reads it. The hole is the builder-level spelling alone.

**Verdict:** `Confirmed`. The statement reaching tenant A's rows is engine behaviour; what I observed
in process is that no refusal is raised and the knex client is rebound to tenant A's connection. The
engine half is *not judged, needs an engine*: on a host with `tenant_a` and `tenant_b` schemas, run
the two queries above and compare `SELECT current_schema()` inside the transaction.
**Blocking.**
**File and line:** `C:\lasagna-round\wt3\packages\sol\src\isolation\unpublished\statement_gate.ts:93`
and `:94`, with the false premise in the docblock at `:89-92`; the witness at
`C:\lasagna-round\wt3\packages\sol\tests\@guarantees\isolation\unit\scoped_transaction.spec.ts:469`.
**Is it a repair that did not take?** Yes: 4-nov finding 8, the read half.

---

## Finding 3. A pivot write crosses the tenant boundary unrefused, and the reason given for not comparing it is false

**Claim.** `InsertQueryBuilder.prototype.exec` gets SCP-05's authority check and nothing else, so a
transaction minted for tenant A used inside tenant B's scope writes pivot rows to tenant A's
connection with no refusal. The stated justification is that "an insert builder carries no model and
SCP-04 needs the plane": the plane is only needed for the plane compare and the connection compare.
The tenant-identity compare needs no plane, and the minting scope is fully readable off
`insert.client`, which I printed.

**The sequence.** A many-to-many relation on a tenant-plane model, which is ordinary AdonisJS. A
transaction opened in tenant A's scope. Inside tenant B's scope, either spelling:

```ts
await postOfTenantB.related('tags').attach([tagId], trxOpenedInTenantAsScope)   // explicit trx
// or, with the row carrying a foreign $trx already:
postWithForeignTrx.related('tags').attach([tagId])
```

`attach` runs `const query = trx ? trx.insertQuery() : this.client.insertQuery()`
(`orm/relations/many_to_many/query_client.js:253`), so the insert builder's `client` IS tenant A's
transaction. `exec` awaits `assertPlatformActorStillOpen()`, which returns on its first line because
the actor is a tenant and not a platform session, and then runs the `multiInsert`. The pivot row
lands in tenant A's schema. The same instance's `save()` on the same foreign `$trx` is refused
`tenant-mismatch`; its `related().attach()` is not.

Its subject is wider than pivots, as the commit says, and that cuts the other way: every
`db.insertQuery()` in the process now has the authority check and no cross-tenant compare, no
unbranded-client refusal and no horizon.

**The reproduction.** `packages/sol/_lens3/probe_attach.ts` drives both patched prototypes with one
identical cross-tenant state: tenant B's scope live, the client a transaction minted for tenant A.

```
$ npx tsx _lens3/probe_attach.ts
brand read off the transaction: {"tenantId":"11111111-1111-4111-8111-111111111111",
  "expiresAt":1793915035056,"entry":"job","plane":"tenant"}
ROUTE 1 (ModelQueryBuilder.execQuery): REFUSED -> tenant-mismatch | ScopedTransactionMismatchException
ROUTE 2 (InsertQueryBuilder.exec):    NO REFUSAL, statement ran
statements that reached the engine: {"model":0,"insert":1}
```

The first line is the point about the stated reason: `scopeOfClient(insert.client)` returns the whole
brand, tenant id included. `assertClientBelongsToScope`'s first three refusals (`no-scope`,
`unbranded-client`, `tenant-mismatch`, at `tenant_adapter.ts:370-398`) read nothing but the client
and the active scope. Only `plane === 'central'`, `plane-mismatch` and `expectedConnection` need the
plane. `InsertQueryBuilder` carries `client` with `connectionName` and `isTransaction` as instance
fields (`database/query_builder/insert.js:20,36-41`).

**It is in no ledger and in no document.** `grep -rn "insertQuery\|pivot\|attach(" design/sol-build/08-scope.md
design/sol-build/06-isolation.md packages/sol/raw-transaction.debt.json packages/sol/*.json` returns
nothing (control: `grep -c "db.connection(" design/sol-build/08-scope.md` returns 7). The only place
this write path is described is `statement_gate.ts`'s own docblock, where it is described as covered.

**Verdict:** `Confirmed` for the absence of any refusal and for the statement reaching `exec`. That
the row lands in tenant A's table is *not judged, needs an engine*: on a two-schema host, attach from
inside tenant B's scope on a transaction opened in tenant A's and then
`SELECT count(*) FROM tenant_a.post_tags` and `tenant_b.post_tags`.
**Blocking** (a cross-tenant WRITE on an ordinary ORM relation call, which is the outcome
`DECISION-2026-09-18-referential-integrity.md` ranks worst).
**File and line:** `C:\lasagna-round\wt3\packages\sol\src\isolation\unpublished\statement_gate.ts:147-150`.
**Is it a repair that did not take?** It is the half of 4-nov finding 7 the repair declared rather
than closed, and the declaration's reason does not hold.

---

## Finding 4. SCP-01's horizon is not compared on the relation route or the instance-write route, which are the two routes findings 7 and 8 were about

**Claim.** Finding 10's repair added `assertWithinHorizon()` to one branch of
`modelConstructorClient`. Lucid reaches the engine on three further routes that never call
`modelConstructorClient` at all, and the prototype patch does not compare the horizon. So a scope
that has outlived its horizon still serves a relation read and still performs an instance WRITE,
indefinitely, for as long as the transaction is held. SCP-01's mechanism field says in those words
"It runs on every query ... every query afterwards re-reads the horizon", and names exactly two
exceptions, a raw `db.connection(name)` and an explicit transaction client; the second is now
covered and neither of the two routes below is any of them, nor in any ledger.

**The sequence.** The shape `AUDIT-2026-09-14.md`'s finding 5 settled the per-query rule for: a job
with `MAX_SCOPE_HORIZON_MS`, a tenant suspended mid-flight.

```ts
await tenancy.run(tenant, { entry: 'job', accepts: ['serve'] }, async () => {
  await scope.transaction('tenant', async (trx) => {
    for (const row of rows) {            // minutes
      row.useTransaction(trx)            // BaseModel.useTransaction -> $trx
      row.merge({ ... })
      await row.save()                   // never compares the horizon
      await row.related('audits').query() // never compares the horizon
    }
  })
})
```

`DefaultLucidAdapter.modelClient` returns `instance.$trx` directly when one is set
(`default_lucid_adapter.ts:43-48`, and the same in Lucid's own adapter), so
`modelConstructorClient` is never reached, so the horizon is never read. `related()` is
`relation.client(this, Model.$adapter.modelClient(this))` (`base_model/index.js:1820`), the same
route. The horizon is read in exactly two places in the whole package
(`tenant_context_resolver.ts:56` and `tenant_adapter.ts:166`) and neither is on these routes; the
prototype patch at `statement_gate.ts:86-108` does not call it.

**The reproduction.** `packages/sol/_lens3/probe_horizon.ts` builds a scope whose `expiresAt` is
1,000 ms in the past, exactly as the finding-10 witness does, and a client that is correct in every
other respect (right tenant, right plane, right connection, minted from the live scope), so nothing
but the horizon can refuse any of them:

```
$ npx tsx _lens3/probe_horizon.ts
a) Model.query({ client: trx })  [explicit-client]         refused: TenantScopeExpiredException
b) Model.query()                 [ordinary routing]        refused: TenantScopeExpiredException
c) row.related(..).query()       [relation on $trx]        NOT REFUSED (ran)
d) row.useTransaction(trx); row.save()  [instance write]   NOT REFUSED (ran)
e) Model.query({ connection: "x" })     [explicit conn]    NOT REFUSED (ran)

statements that reached the engine inside the EXPIRED scope: 2
```

(a) and (b) are the two routes the repair covers. (c) and (d) are the two routes findings 7 and 8
identified as unchecked; both received SCP-04 and SCP-05 and neither received SCP-01. (e) is
`tenant_adapter.ts:170-173`, carried code rather than this pass's, included because it is the third
route with no comparison; I am not claiming it as part of the repair.

Note that (d) is the spelling sol itself recommends: `withTenantRls`'s published docblock
(`rls.ts:120-124`) names `model.useTransaction(trx)`, and `4ecdb93` made that the sanctioned route.
So following sol's own advice puts a host on the one route with no horizon bound on its writes.

**Verdict:** `Confirmed`. **Blocking** (SCP-01's stated bound is false on two ORM routes, in the
write direction, and the exposure is the whole life of the transaction).
**File and line:** `C:\lasagna-round\wt3\packages\sol\src\isolation\unpublished\statement_gate.ts:86-108`
(the patch that could carry it) and
`C:\lasagna-round\wt3\packages\sol\src\isolation\unpublished\tenant_adapter.ts:166` (the one call
site the repair added).
**Is it a repair that did not take?** 4-nov finding 10, partially: the branch it named is fixed and
the invariant's claim is still false elsewhere.

---

## Finding 5. The witness for `withTenantRls`'s different-tenant guard does not witness it, and what the guard holds back is a silent wrong-tenant read

**Claim.** `4ecdb93`'s "other-tenant case asserting the brand is NOT granted" supplies a
`transactor`, which short-circuits the first half of `options.transactor === undefined &&
active?.tenantId === tenantId`, so the case is green whether the tenant-equality half exists or not.
Removing that half leaves the suite at its floor, and what it then permits is a caller asking for
tenant A's rows and being handed tenant B's.

**The sequence.** Plant: `rls.ts:180` becomes
`if (options.transactor === undefined && active) {`. A host inside tenant B's scope calls
`withTenantRls(tenantA.id, (trx) => trx.from('posts').where('featured', true))`, which is the
documented raw spelling from the function's own `@example`. The helper now mints
`scopeB.transaction('tenant', ...)`, and `withScopedTenantRls` sets the GUC from `scope.tenantId`
(`scoped_tenant_rls.ts:36`), which is B, not the A the caller asked for. The RLS policy then scopes
the read to B. The caller gets a full result set for the wrong tenant, with no refusal, no
`seal.tenant_context` event and no exception, which is worse than the leak direction because it reads
as success.

**The reproduction.**

```
$ npm test            -> sol test harness: 597 tests, 592 passed, 5 failed.   (baseline: identical)
$ npm run typecheck   -> exit 0
```

Restored; `git status --short -- packages/sol/src/isolation/rls.ts` empty.

**Verdict:** `Confirmed` as the instrument finding the briefing licenses: a witness passes while the
thing it exists to catch is present. The shipped code is correct, so this is not a live leak.
**Not blocking** on its own. It is the second guard in my scope with the same shape as finding 1, and
with findings 1 and 2 beside it the pattern is that three of the controls in these two commits are
held by something that cannot see their absence.
**File and line:** `C:\lasagna-round\wt3\packages\sol\src\isolation\rls.ts:180`; the witness at
`C:\lasagna-round\wt3\packages\sol\tests\@guarantees\isolation\unit\scoped_transaction.spec.ts:622-651`.
**Is it a repair that did not take?** The repair of 4-nov finding 20 took; its witness did not.

---

## Finding 6. `withTenantRls`'s `connectionName` option is silently ignored on the new scope-minted route

**Claim.** The new branch reads `options.transactor` and `options.gucName` and not
`options.connectionName`, so a host that named a connection gets the driver's connection for the
tenant instead, with no refusal and no event.

**The sequence.** A `rowscope-pg` host whose RLS-protected tables sit on a connection it names
explicitly, calling `withTenantRls(id, fn, { connectionName: 'analytics_replica' })` from inside a
request scope for that same tenant. Before `4ecdb93` the transaction opened on `analytics_replica`.
Now it opens on `driver.connectionName(id)`, which for `rowscope-pg` is `centralConnectionName`
(`rowscope_pg_driver.ts:136-139`) and for `schema-pg`/`database-pg` is the tenant's own connection.
`SET LOCAL app.tenant_id` and every raw query inside `fn` run against a different server than the
caller asked for. If the named connection is the only one carrying the policy, the reads come back
empty, fail-closed and silent, which is the exact failure mode `rls.ts`'s own docblock warns about
for a mismatched setting name.

**The reproduction.** `packages/sol/_lens3/probe_rls_options.ts`:

```
$ npx tsx _lens3/probe_rls_options.ts
1) asked for connectionName   = analytics_replica
1) the transaction opened on  = tenant_11111111-1111-4111-8111-111111111111
```

**Verdict:** `Confirmed`. **Not blocking**: it needs a host that passes `connectionName` and is
inside a scope for the same tenant, and the direction is fail-closed rather than a leak.
**File and line:** `C:\lasagna-round\wt3\packages\sol\src\isolation\rls.ts:180-182`.
**Is it a repair that did not take?** It is a side effect of 4-nov finding 20's repair, not in any
ledger.

---

## Finding 7. `active?.tenantId === tenantId` conflates "no scope" with "no tenant id", and turns a typed refusal into a TypeError

**Claim.** When there is no active scope, `active?.tenantId` is `undefined`; when the caller's
`tenantId` is also absent at runtime, the two compare equal, the branch is entered with `active`
undefined, and `withScopedTenantRls` dereferences it.

**The sequence.** A host reading the tenant from untyped input, which is the ordinary AdonisJS
shape: `await withTenantRls(request.input('tenant'), fn)` in a queue worker with no scope open. Before
`4ecdb93` this fell through to the carried path and `assertSafeIdentifier` inside
`PLANE_ROW_SCOPE.tenant.set` refused it with sol's own typed error naming the bad id. Now sol throws
`TypeError: Cannot read properties of undefined (reading 'transaction')` from inside an unpublished
module, which a host cannot map and which names neither the tenant nor the cause.

**The reproduction.** `packages/sol/_lens3/probe_rls_options.ts`:

```
2) withTenantRls(undefined) outside a scope threw: Cannot read properties of undefined (reading 'transaction')
```

**Verdict:** `Confirmed`. **Not blocking**: it needs a call that violates the published signature,
and it fails closed. It is on the list because it is this bundle's own R6 shape, an absence folded
into the same representation as an answer, inside a condition written yesterday.
**File and line:** `C:\lasagna-round\wt3\packages\sol\src\isolation\rls.ts:180`.
**Is it a repair that did not take?** New, introduced by 4-nov finding 20's repair.

---

# Retracted

Seven arguments I built and then abandoned, each with the measurement that killed it.

1. **"A relation query builder overrides `execQuery`, so the inheritance premise is false for some
   relation types."** Refuted:
   `grep -rn "execQuery" node_modules/@adonisjs/lucid/build/src/orm/` finds one definition,
   `query_builder/index.js:124`, and three call sites inside the same file. No relation builder
   overrides it, and `relations/base/query_builder.js:13` really is
   `export class BaseQueryBuilder extends ModelQueryBuilder`.

2. **"`detach()` reaches no gate at all, so the commit's claim that `attach` and `detach` both needed
   the insert patch is wrong in the dangerous direction."** Refuted: `detach` builds
   `this.pivotQuery()`, a `ManyToManyQueryBuilder`, which inherits the patched prototype, and
   `del()` reaches `exec()` and then `execQuery()` (`query_builder/index.js:622-631`). `detach` is
   gated, including SCP-04. Its exposure is finding 2's, through the `useTransaction(trx)` at
   `many_to_many/query_client.js:272`, which is where I moved the argument.

3. **"`paginate`'s count query escapes the patch, because `clone` constructs a builder directly."**
   Refuted: `clone()` is `new ModelQueryBuilder(this.knexQuery.clone(), this.model, this.client)`
   (`query_builder/index.js:271-272`), which shares the patched prototype, and
   `countQuery.exec()` reaches `execQuery`. The `clone` special case really did stop being needed.

4. **"Finding 9's new `platform-inside-tenant-scope` refusal breaks sol's own declared sweep."**
   Refuted by reading the one row in `packages/sol/backoffice-sweeps.ledger.json` and then the code:
   `tenant_audit_export.ts#sweep` runs `tenancy.runAsPlatform(...)` then `session.readTransaction`
   with no tenant scope open (`:230-238`), and `TenantAuditLog extends TenantBackofficeModel`
   (`audit/tenant_audit_log.ts:51`), whose `static plane = 'backoffice' as const`
   (`models/tenant_backoffice_model.ts:82`). All three conditions hold for it.

5. **"The real platform mints open on a connection other than `backofficeConnectionName`, so
   finding 9's new connection compare refuses every real sweep."** Refuted:
   `platform_transaction.ts:170-174` opens on `config.backofficeConnectionName`, which is the same
   read the compare makes at `tenant_adapter.ts:346`. The two sides come from one config field.

6. **"`horizonFor` carries the same negative-subtraction shape that finding 11 fixed in
   `enterTenant`."** Refuted: `platform_session.ts:900-907` computes
   `platformSessionExpiry(Date.now(), ...) - Date.now()`, and `platformSessionExpiry` adds a positive
   fallback or cap to `now`, so the difference is positive by construction. `enterTenant`'s
   `this.expiresAt - now` at `:345` is the only subtraction of a stored instant in the package, and
   it is now guarded by the refusal at `:325-332`. The class is exhausted here.

7. **"The widened `TenantLifecycleRefusedException.reason` now carries `serve` into a transport map
   keyed on the reason, so a lookup comes back undefined."** Refuted: all three maps are
   `Record<RefusalPermanence, ...>` (`commands/command_refusal.ts:23`,
   `jobs/unpublished/job_refusal.ts:31`, `middleware/unpublished/http_refusal.ts:32`), and the only
   catcher, `jobs/unpublished/tenant_job.ts:89`, reads the permanence. Finding 18's repair is sound.
   It is worth noting without claiming it as a finding that because the permanence stays `permanent`
   by decision, the operational outcome the commit message describes, dead-letter with an alert, 403
   and exit 3 over a healthy tenant, is unchanged; only the diagnostic improved, which the commit
   says in those words.

# What I could not judge

Everything that depends on what PostgreSQL does with a statement once no refusal has been raised:
whether the rebound knex client in finding 2 really reads tenant A's schema, and whether finding 3's
pivot row really lands in tenant A's table. There is no engine in this environment. The queries a
reader can run are given inside each finding. In both cases the in-process half, which is that sol
raises no refusal and emits no `seal.tenant_context` event where it raises one on the sibling route
with identical state, is observed and is what I am reporting.
