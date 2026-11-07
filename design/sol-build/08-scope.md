# 08 Scope: activation, propagation, and the two ways out

A tenant scope is the region in which queries route to one tenant. This document covers entering it,
carrying it across async boundaries, leaving it deliberately, and the one case nothing currently
handles: a tenant whose lifecycle changes while a scope is open.

## 1. What already ships

- **`tenancy.run(tenant, fn)`** opens a scope: it connects the tenant through the active isolation
  driver, binds a log context, and runs the bootstrapper enter and leave lifecycle through
  `runScoped`, whose atomicity guarantee is that `leave()` always pairs a successful `enter()` even
  when the handler throws.
- **`tenancy.runForRequest`** is the HTTP twin, skipping the connect because the middleware already
  did it.
- **`unscoped(fn, { reason })`** is the sanctioned escape, and it emits exactly one attributed audit
  event per **outermost** bypass, so nesting does not flood.
  **Corrected 2026-09-16** by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`): "the
  sanctioned escape" describes the old tree, where the function has no production caller at all
  (`_evidence/review-2026-09-16/old-tree/RESULT.md`, section 4). In sol, under SCP-02's extension, it is
  the release of the seal for work that needs no tenant, and the sanctioned route across tenants is
  SCP-05's platform session.
- **`withTenantScope`** refuses a scope-less query with a message that names both remedies:
  `tenancy.run(tenant)` for a tenant operation, `unscoped(fn)` for a cross-tenant one. That error text
  is unusually good and it carries across unchanged.
  **Corrected 2026-09-16** by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`): the
  message carries across with its second remedy changed. Under SCP-02's extension `unscoped` releases
  sol's scope seal and reaches no tenant's rows, so naming it for a cross-tenant operation would send a
  reader to a spelling that reads nothing on a default host; the second remedy names
  `tenancy.runAsPlatform` for a read across tenants, and `unscoped` for work that needs no tenant at all.
- **Four seals** back all of this at runtime: `seal.scope_required`, `seal.scope_owner_mismatch`,
  `seal.connection_identity` and `seal.tenant_context`. The third is the one that catches a connection
  whose identity does not match the scope, which is the failure a compile-time mechanism cannot see.
- **`AsyncLocalStorage`** carries the scope across async boundaries, which is the correct primitive
  and the reason the seals exist: an `AsyncLocalStorage` context can be lost by a badly written
  callback boundary and the seal is what notices.
  **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 5): what travels in that
  store today is not the scope. **Observed** in the old tree: `tenancy.ts:72` and `:95` both run
  `logCtx.run({ tenantId: tenant.id }, ...)`, the store's type is `TenantLogContextData` with one
  required member, `tenantId: string` (`services/tenant_log_context.ts:9-10`), and the adapter reads
  that string back per query through `services/tenant_context_resolver.ts:47-48`. The seals compare
  strings because a string is all there is to compare. Sol's store is the `ActiveTenantScope` itself,
  per SCP-01's mechanism and `07-lifecycle.md`'s LIF-02, so what the adapter reads back per query is
  the object that carries the tenant id, the disposition, the entry kind and the horizon.

## 2. The gap

**One: entry is unguarded.** `07-lifecycle.md` owns this in full. Named here because it is the same
function, and because a reader of this document needs to know that `tenancy.run` currently opens a
scope for a suspended tenant.

**Two: nothing handles a lifecycle change during an open scope.** `07-lifecycle.md`'s LIF-02 guards
entry. A job that opens a scope for an active tenant, runs for four minutes, and finishes writing
after the tenant was suspended is not covered by any invariant in this bundle.

This is a real gap and it is genuinely hard. The options are all imperfect:

- **Ignore it.** A long job completes against a tenant suspended mid-run. This is today's behaviour
  for the subset of jobs that check at all, which is none.
- **Re-check at intervals.** Requires the work to be interruptible and adds a database read to a hot
  path, and the window never closes, it only narrows.
- **Carry a deadline.** The scope holds a validity horizon and refuses to extend past it, so a long
  job re-enters rather than continuing. This bounds the window to a declared number instead of
  narrowing it to an undeclared one.

`08-scope.md` recommends the third and section 7 puts it to the user, because it is the only option
that makes the exposure a number somebody chose.

**Three: `unscoped`'s audit is best-effort and the sink's absence is indistinguishable from a write
failure.** `13-audit-worm.md`'s WRM-04 owns the fix. The interaction belongs here: `unscoped` is the
escape hatch, and its audit event is the only record that it was used.

**Four: nothing says who reads across tenants, under what authority, or until when.** Added 2026-09-16 by
the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`), which validated an architecture report on
cross-tenant analytics and the three-plane model, stored verbatim at
`design/_inputs/cross-tenant-analytics-y-tres-planos.md`. **Observed** in the old tree
(`_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 1, 4, 5 and 7): `unscoped()` has no
production caller anywhere in the monorepo, and the two packages that do read tenant data go around every
control. The admin reads tenant data through ten per-tenant handlers, one tenant at a time through
services handed a raw tenant id, and reads the fleet twice, the tenant list through the tenant repository
and the health report through the doctor, which walks every tenant; the reporting satellite reads the
shared plane through a raw `db.connection(backofficeConnectionName)`. The admin writes no audit row for
any of the twelve handlers that return a tenant's data or state, and the one event `unscoped()` would
write carries `actorType: 'system'`, no actor id and an optional reason, under a limiter that drops every
event past the fiftieth in ten seconds into a counter nothing reads. **Observed** against a real
PostgreSQL (`_evidence/review-2026-09-16/engine/RESULT.txt`): the backoffice policy `06-isolation.md`'s
ISO-09 installs by default since 2026-09-15 returns zero rows to every read that does not carry one
tenant's claim, so on a default host no spelling reads more than one tenant, the legitimate sweep
included. SCP-05 owns this gap and `06-isolation.md`'s ISO-13 owns its engine half.

## 3. The invariants

**SCP-01. A scope carries a validity horizon.**

*Statement.* `ActiveTenantScope`, the brand from `07-lifecycle.md`'s LIF-02, carries an expiry. Work that
outlives it must re-enter, which re-classifies the tenant.

*Altitude.* Replaces every future decision about how long is too long, made per job, made by
nobody today.

*Mechanism.* A field on the branded handle, checked by the isolation module when the handle is
presented for a connection. Long work re-enters explicitly rather than being interrupted, so the
mechanism is a refusal at a boundary rather than a cancellation mid-write. **Corrected by the audit of
2026-09-14** (`AUDIT-2026-09-14.md`, finding 5): "presented for a connection" left open whether the
check runs once at scope entry or on every query, and that choice is the whole size of the exposure
this invariant exists to bound, because a four-minute job checked only at entry keeps writing after
the tenant is suspended. It runs on every query. The `AsyncLocalStorage` store is the branded
`ActiveTenantScope` itself and not a tenant id string, so the adapter's per-query routing reads the
scope back and compares its horizon against the clock at the same place the context seal
(`seal.tenant_context`) already runs, before any connection is handed back. The boundary at which the
refusal happens is therefore the next query, not the next entry: LIF-02 classifies the tenant once and
stamps the horizon, every query afterwards re-reads the horizon, and nothing between the two re-reads
the disposition, which is exactly why the horizon has to be short. The route the adapter cannot see is
a raw `db.connection(name)`, which presents no scope to anyone; section 6 carries that bound until
`06-isolation.md`'s ISO-12 gives raw shared-plane access its one choke. **Corrected 2026-09-15**, by
the panel over the audit's step 0b: ISO-12's choke and scan reach a shared-plane relation, not a
tenant connection obtained by name, so nothing in this bundle closes that route today, and
`06-isolation.md` section 7's decision 9 carries who does, with SCP-04's scan widened to
`db.connection(` as the recommendation. The other unsealed route, an explicit transaction client, is
SCP-04's. **Answered 2026-11-01** (`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`): the
recommendation is taken and SCP-04's scan carries `db.connection(` as a second subject, so the route is
a declared row or a red run. It is not a choke and this sentence does not become one: a declared site
still holds a connection past this horizon, and what changed is that a NEW one cannot be added in
silence. A `scope.connection()` choke, built as `scope.transaction(fn)` is built, stays refused for
want of a measured need, and is the alternative decision 9 keeps visible.

**Corrected 2026-11-07** (`WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md`), **and the
correction NARROWS "every query" in one place.** The comparison is
made per PLANE, and the CENTRAL plane is exempt. The unqualified reading shipped on 2026-11-06 as a
patch to Lucid's prototype, which made it unconditional over every model in the process: a host's own
`Order`, declaring no plane and asking sol for nothing, was refused `E_TENANT_SCOPE_EXPIRED` whenever
the surrounding sol scope had aged out. The central exemption is SCP-04's own reasoning rather than a
concession. `assertClientBelongsToScope` opens with `if (plane === 'central') return` because that
plane belongs to no tenant, `PLANE_ROW_SCOPE` has no third entry, and a central read needs no scope at
all; and `TenantScopeExpiredException` tells a host to recover by re-entering through `tenancy.run`,
which re-classifies the tenant by READING THE CENTRAL REGISTRY, so refusing that read is the control
refusing the remedy it prescribes.

The round of 2026-11-07 found the gate applied at two of its three sites: `queryForInstance`, the
instance-write route, still compared unconditionally, so a central-plane `row.save()` inside an aged
scope was refused while the central-plane read beside it ran. All three are plane-gated now. A fourth
site exists, `currentId()`'s own comparison, and it is unreachable for the central plane as sol ships
it because `CentralBaseModel` declares `static connection = 'public'` and the adapter returns at the
explicit-connection branch before reaching it; that was measured rather than assumed, by a case whose
double lacked the connection and which failed until the double was made honest.

*Why the pattern becomes inexpressible.* A scope that has outlived its horizon cannot obtain a
connection, so "this job has been running since before the tenant was suspended" stops being
invisible.

*Fail posture.* Fail-closed at the boundary, and the horizon is configurable with a
`DEFAULT_SCOPE_HORIZON_MS` and `MAX_SCOPE_HORIZON_MS` pair per discipline rule 3.

*Mutant.* Open a scope, advance a clock past the horizon, request a connection, assert refusal.
**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 5): as first written this
mutant is satisfied by an entry-only check, which is the shape the invariant must not have. The
sharpened form: open a scope, run one model query and assert it routes, advance the clock past the
horizon without leaving the scope, run a second query through the same model and assert that one is
refused with the horizon event. A third query through `db.connection(name)` directly is not refused,
and the spec records that rather than asserting it away, so that the day ISO-12 closes the raw path
the spec goes red and is deleted on purpose. **Corrected 2026-09-15**, by the panel over the audit's
step 0b: the deletion waits on
`06-isolation.md` section 7's decision 9, not on ISO-12, and until that decision lands the third
assertion is a recorded limit rather than a pending deletion.

*Guard.* Compile-time for the field, runtime for the check, plus a registry row. **Corrected by the
audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 5): the runtime check's one site is the adapter's
per-query routing, the same function in which `seal.tenant_context` fires today, so the horizon spec is
modelled on the existing seal spec and the registry row sits on the same plane as the four seals.

*Additive or breaking.* Breaking for long-running jobs, which must now re-enter. That is the point and
it is a real operational cost, stated in section 6.

**SCP-02. `unscoped` states its reason, and the reason is required.**

*Statement.* `unscoped(fn, { reason })` becomes `unscoped(reason, fn)`. The reason is not optional.

*Altitude.* Replaces the current optional field, which means a bypass can be recorded with no
attribution and the audit event carries nothing an operator can act on.

*Mechanism.* A required positional parameter. `00-foundation.md`'s fifth construct as well: moving
the parameter means every existing call site fails to resolve, so none is migrated by accident.

*Why the pattern becomes inexpressible.* A cross-tenant escape with no stated reason does not
compile.

*Fail posture.* Compile failure.

*Mutant.* Call `unscoped` with a function only.

*Guard.* The compiler, plus the existing outermost-bypass audit which now always has a reason.

*Additive or breaking.* Breaking at every `unscoped` call site.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`), which the
report it validated framed as `unscoped` against a platform session and answered as "they coexist",
with the jobs narrowed so the two cannot be mistaken for each other. `unscoped(reason, fn)` releases
sol's own scope-required seal for code that must run with no tenant scope, central-plane work, a
migration, a maintenance command, and it releases nothing else. It opens no route to a per-tenant row:
on the tenant plane the adapter needs a tenant to name a schema or a claim, and on the shared plane the
default backstop answers zero rows to a read that carries no claim (**Observed**,
`_evidence/review-2026-09-16/engine/RESULT.txt`, section O), while a platform-scoped relation, which
holds no per-tenant row and carries no policy, stays readable inside it as it is outside it. So code
that has to read across tenants opens SCP-05's platform session, which is the only spelling sol
publishes that does; code holding a raw connection and the runtime role is the residue
`06-isolation.md`'s ISO-13 names in its honesty field. The bypass row keeps its
posture under `13-audit-worm.md`'s WRM-07, and when a platform session is active it carries that
session's id and principal rather than an anonymous `system` actor. "Breaking at every call site" is a
count of zero in the old tree, **Observed**: no production file calls `unscoped()`
(`_evidence/review-2026-09-16/old-tree/RESULT.md`, section 4).

**SCP-03. The bootstrapper lifecycle is total over entry kinds.**

*Statement.* A bootstrapper's `enter` and `leave` receive which kind of entry opened the scope:
request, job, command or scheduled tick. The kinds are a closed array.

*Altitude.* Replaces a bootstrapper inferring its context from whether `request` is present on the
context object, which is what the current `BootstrapperContext` shape invites.

*Mechanism.* A discriminated context, plus `Record` over the closed entry-kind array where a
bootstrapper needs to branch.

*Why the pattern becomes inexpressible.* A bootstrapper cannot silently assume it is on the request
path, because the kind is a member it has to handle.

*Fail posture.* Not applicable, it is a type.

*Mutant.* Add a fifth entry kind and assert every branching bootstrapper fails to compile.

*Additive or breaking.* Breaking for the context shape. Bootstrappers are a host extension point, so
this is a crosswalk row for the demo applications.

**SCP-04. The scope mints its transactions, and a client the scope did not mint reaches no tenant-plane
or backoffice-plane query.**

*Statement.* `scope.transaction(fn)` is the only way to open a transaction against the tenant plane or
the backoffice plane. It hands `fn` a `ScopedTransaction`: Lucid's `TransactionClientContract` carrying
a brand that names the scope's tenant id and horizon, minted by the scope and by nothing else. A
`ScopedTransaction` also exposes the scope it was minted from, as `trx.scope` with the tenant id and
the horizon, and the connection name the driver derived for it, so that `06-isolation.md`'s ISO-12
choke, `backoffice.table(trx, name)`, reads every fact it checks from the client alone and a raw
shared-plane read outside a scope-minted transaction has no spelling. A `forTenant(scope)` builder
accepts a `ScopedTransaction` as its client and no other type. The adapter's explicit-client route,
which in the old tree returns `options.client` before any seal runs (`tenant_adapter.ts:74`, the branch
`06-isolation.md` section 1 now names), compares the client's `connectionName` with the connection name
the driver derives for the active scope's tenant, and the brand's tenant id with the active scope's,
and refuses on either mismatch or on a missing scope. On the central plane the explicit client is
returned as today, and a raw `db.transaction()` stays legal there and is a scan hit on the other two
planes. Added by the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 2 and section N), and decided
2026-09-15 under the audit roadmap's step 0b, by the orchestrator under the user's delegation, taking
the recommendation and reversible; the alternative kept visible is the old tree's posture named above,
the explicit client returned before any seal runs.

*Altitude.* Replaces every future decision about which transaction a repository, a job or a satellite
may hand to a tenant model, made per call site, made by nobody today. The old core's own ledger row
F94 (`design/core-readiness/FINDINGS.md`) calls this route "the one unsealed route to the wrong
schema", and no sol document cited that row before the audit. It also closes the audit's first
architectural inconsistency: the scope, the connection and the transaction were three handles each
saying part of "which tenant, until when", and after this block the second and third are derived from
the first.

*Mechanism.* Three constructs on one object. The brand, `00-foundation.md`'s third construct: a value
of type `ScopedTransaction` can only be produced by the scope's own `transaction` method, so a
transaction that outlives its scope or crosses into another cannot be spelled where `forTenant` is the
entry. The choke: the adapter's `options.client` branch is the single place an explicit client enters
per-query routing, and the string compare it performs is the one `seal.connection_identity` already
performs at connect time, moved to the one place it was skipped. The scan: `check-no-raw-transaction.mjs`,
over ISO-10's derived production file set, whose subject is `.transaction(` on anything other than a
scope, and which holds each permitted central-plane site in a declared ledger with a reason, in the
shape ISO-03's sweep ledger already uses, so the central plane's own code stays legal by declaration
rather than by exemption comment. **Observed** in the old tree: `grep -rn '\.transaction('` over
`packages/core/src` excluding specs returns four lines, one a comment (`services/isolation/rls.ts:101`);
the three call sites are `services/doctor/tenant_ledger_reconcile.ts:327`,
`services/isolation/rls.ts:141` and `services/worm_ledger_writer.ts:286`, which is the scan's whole
first-run population, and nothing in `packages/core/src` passes `{ client: trx }` to a model outside
the adapter's own branch. ISO-11's `RlsBoundTransaction` is minted inside a `ScopedTransaction`, so the
row-scope precondition is a property of the same object rather than a fourth handle.

**Extended 2026-11-01 with a second subject, `db.connection(`**
(`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`), which answers `06-isolation.md` section
7's decision 9 by taking its recommendation: the route a raw connection by name opens becomes a scan
hit where it is not a choke, so SCP-01's horizon has something enforcing it on that path at last. Two
things about it are written here rather than left to be discovered. The population is large and the
ledger is therefore mostly declaration: in this tree, judged by the TypeScript token stream over 312
production modules, `.transaction(` has **three** call sites, the same three the sentence above
measured in the frozen tree, and `.connection(` has **thirty-five**, sixteen in `src/isolation/` of
which ten are the driver seam and the two adapters that IMPLEMENT the choke, and nineteen outside it,
ten of those the doctor's checks reading the central connection. A ledger whose rows are nearly all
legitimate weakens what a red run means, and the user took it on 2026-11-01 against the alternative of
leaving the route unwatched until wave 4, because what it buys is that a NEW raw site is red, which is
the one question a reviewer could not answer before. The scan's file set is also not ISO-10's derived
one, since ISO-10 lands in wave 4: until then the subject is every production module under
`packages/sol/src`, and the plane a ledger row claims is A WORD IN THE ROW rather than a fact the scan
derived. That is the mechanism's honest weakness in this wave, in the words `00-foundation.md` asks
for, and wave 4 repairs it by deriving the plane instead of reading it.

*Why the pattern becomes inexpressible.* A tenant-plane or backoffice-plane query that runs under a
transaction has, at the type level, one way to name that transaction, and the value has provenance: it
was minted by the scope whose tenant and horizon it carries. "This client came from scope A and is
being used inside scope B" stops being something the type system cannot see and becomes something it
refuses, and the compare in the adapter is the backstop for the two ways the type cannot help, a cast
and a client attached through Lucid's own instance-level `useTransaction` rather than through
`forTenant`. Two honest limits, said in the words `00-foundation.md` asks for. First, a cast can still
fabricate the brand; the scan that catches `as RlsBoundTransaction` for ISO-11 grows `as
ScopedTransaction` as a subject, so the fabrication is a CI failure and not a compile error, and on that
path the mechanism only makes the bug less likely. Second, the connection-name compare distinguishes
tenants only where the driver gives each tenant its own connection, which is `schema-pg` and
`database-pg`; under `rowscope-pg` every tenant's rows live in the central connection
(`06-isolation.md`'s ISO-05 says so in those words) and the string compare says nothing, so there the
brand's tenant id is the only fact the adapter can check and ISO-11's GUC is the engine's backstop.

**Extended 2026-11-06 to a transaction carrying NO brand, and Corrected 2026-11-07 for the savepoint
that extension refused** (`WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md`)**.**
`Model.useTransaction(plainTrx)` reached the engine with nothing compared
while `Model.query({ client: plainTrx })` was refused `unbranded-client`, because Lucid's
`useTransaction` assigns `knexQuery.transacting(t.knexClient)` and never touches `this.client`. So the
compare now reads knex's own transaction mark, `transacting = true`, set in `makeTxClient`
(`knex/lib/execution/transaction.js:348`). That mark was verified on every transaction shape a host
can produce: a top-level transaction, a nested savepoint, one from `transactionProvider()`, one from
another knex instance, and one behind a `Proxy`; knex also closes the fail-open direction itself,
since `builder-interface-augmenter.js` assigns the client only when `transacting` is truthy.

The widening refused something that worked, which is this bundle's recurring class. A savepoint
opened as `trx.transaction(cb)` on a scoped transaction was refused `unbranded-client`, because the
brand is an OWN property of the transaction's knex client and knex builds every transaction client
with `Object.create(client.constructor.prototype)`, keeping the parent only in closures. The very
distinctness that licenses branding the client is what loses it on a savepoint. The mint now brands
each nested transaction with its PARENT's scope, which is what a savepoint is: it runs on its
parent's connection inside its parent's transaction, so the tenant that admitted the parent is the
tenant the child reads. Two further routes the round reported are closed by the same reading:
`withTenantRls(id, fn, { transactor })` inside a same-tenant scope, where the `connectionName`
refusal three lines above recommended exactly what then failed, and a backoffice-plane model in a
plain transaction with no tenant scope.

*Fail posture.* Fail-closed at the adapter: a mismatch or a missing scope refuses the query and emits
under `seal.tenant_context`, whose bug class is context confusion and whose guard file gains a second
site, rather than routing under the client's tenant. Whether that second emission site is a widened
`guardFile` field or a second registry row is a wave 10 question for `09-isthmus.md`, whose GRD-01 owns
the field's shape. Compile failure at `forTenant`. CI failure for the raw call on a tenant-plane or
backoffice-plane file and for the cast.

*Mutant.* Red first, against the old core: open `trx` inside `tenancy.run(A)`, run a model query with
`{ client: trx }` inside `tenancy.run(B)`, assert it reaches A's schema with no event, which is F94
reproduced. After SCP-04: the same code fails to compile at `forTenant`; the same code with a cast
compiles and is refused at the adapter with the `seal.tenant_context` emission; a `ScopedTransaction`
held past its scope's horizon is refused on its next query, which is SCP-01's check reading the brand.
Null mutant: inside `scope.transaction`, bind a `forTenant(scope)` builder to the `trx` the callback
received; it compiles with no cast and routes.

*Guard.* The compiler for the brand and the `forTenant` signature; the adapter's compare, exercised by
the context-confusion spec above and by the existing seal specs, which stay untouched per discipline
rule 9; `check-no-raw-transaction.mjs` with its own `--self-test`, over both subjects and with its
ledger; the cast scan widened by one
subject; and an entry in `03-abi.md`'s ABI-03 allowlist for `TransactionClientContract`, which is the
entry ISO-11 already needs and which `06-isolation.md`'s section 7 puts to the user, so this invariant
adds a second reason to that one decision rather than a second decision. **Answered 2026-11-01**
(`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`): the entry is taken, ABI-03's allowlist is
partitioned so that its shrink rule keeps the subject it was written for, and what settled the reading
is that ten of the nineteen goldens already name a Lucid type with no array to hold it against.

**One half of this guard has no witness in wave 3, and the ordering is the reason.** `forTenant` is
`06-isolation.md`'s ISO-02 and lands in wave 4, so the compile failure this block promises at
`forTenant` cannot be observed in the tree that lands the brand: wave 3 observes the brand, the
adapter's refusal and the scan. Section 4 requires that ordering, because a `forTenant` shipping for
one wave with any `TransactionClientContract` as its client type is the explicit-client route reopened
under a new name, and this one unwitnessed clause is what taking the ordering costs. Wave 4 witnesses
it with a type mutant.

*Anchors.*
- `brand` `packages/sol/src/scope/scoped_transaction.ts` must contain `ScopedTransaction`
- `choke` `packages/sol/src/scope/active_tenant_scope.ts` must contain `transaction(`
- `choke` `packages/sol/src/isolation/unpublished/tenant_adapter.ts` must contain `assertClientBelongsToScope`
- `scan` `scripts/check-no-raw-transaction.mjs` must contain `.transaction(`
- `spec` `packages/sol/tests/@guarantees/isolation/unit/scoped_transaction.spec.ts` must contain `crosses scopes`

*Additive or breaking.* Breaking for any caller that passes a transaction it opened itself to a
tenant-plane or backoffice-plane model, and for the two old-core sites that open a transaction on those
planes by hand: `rls.ts:141`, which becomes the setter running inside `scope.transaction`, and
`worm_ledger_writer.ts:286`, whose plane is `13-audit-worm.md`'s to decide. Additive on the central
plane, where `db.transaction()` keeps its spelling and `tenant_ledger_reconcile.ts:327` is the first
ledger entry. The satellites were not surveyed for `{ client: trx }` sites, so the breaking count
outside core is unknown and is a `04-crosswalk.md` row.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`), after its
panel found that `06-isolation.md`'s ISO-13, as first written, made two sentences above false and
could not route a single sweep. First, "`scope.transaction(fn)` is the only way to open a transaction
against the tenant plane or the backoffice plane": SCP-05's `PlatformSession` carries two more mints,
`session.readTransaction(fn)` and `session.unattributedTransaction(fn)`, which open transactions
against the backoffice plane and are scoped to no tenant. Second, the explicit-client branch refuses a
client when no scope is active, and a platform read transaction runs with no tenant scope by
construction, while Lucid's static `query(options)` hands `options.client` to the adapter, which
returns it (`orm/base_model/index.js:179-181` and `orm/adapter/index.js:26-28` in 22.4.2, read by the
panel and not run), so as written the branch would refuse every model query `acrossTenants` builds.

The branch therefore admits a `PlatformReadTransaction` or an `UnattributedWriteTransaction`,
identified by its brand and by nothing else, for a model on the backoffice plane, when no tenant scope
is active and when the client's connection name is the backoffice connection's. It refuses either brand
for a model on the tenant plane, whose data a platform principal reaches only through SCP-05's
`enterTenant`, and it refuses either brand while a tenant scope is active, because a tenant scope and a
platform claim in one unit of work is the combination ISO-13's honesty field names, under which the
engine admits every tenant's rows. The first sentence now reads: `scope.transaction(fn)` is the only
way to open a tenant-scoped transaction against those planes, and SCP-05's two mints are the only way to
open a platform one. `check-no-raw-transaction.mjs` declares the platform mints' module in its ledger
with that reason, beside the central-plane sites, so the two `.transaction(` calls those mints make are
legal by declaration and a third is a scan hit. Mutant: hand a platform read transaction to a
tenant-plane model, refused at the adapter; pass one inside an open tenant scope, refused; add a
`.transaction(` call to the mints' module beyond the two declared, red. Null mutant:
`acrossTenants(trx, reason)` inside a platform read transaction routes with no cast. The extension lands
in wave 4 with ISO-13's mints, which are what it admits.

**Corrected 2026-09-16 by the same review**, after its second panel: "`worm_ledger_writer.ts:286`, whose
plane is `13-audit-worm.md`'s to decide", in this block's additive-or-breaking field, is decided.
`13-audit-worm.md`'s decision 11 places both chain tables on the shared plane, so the writer's own
transaction, which WRM-07's extension keeps apart from any read transaction, is a shared-plane
transaction opened outside a tenant scope, and `check-no-raw-transaction.mjs` declares the writer's
module in its ledger with that reason, beside the platform mints' module.

**SCP-05. A read across tenants, and a platform principal's entry into one tenant's data, happen
inside a platform session that sol mints, the host attributes and authorizes, the engine reads, and a
horizon bounds.**

*Statement.* `tenancy.runAsPlatform(source, { grants, reason, horizonMs }, fn)`, with `horizonMs`
optional, is the only way to obtain a `PlatformSession`: a class with a private constructor and a
unique-symbol brand, carrying a `PlatformSessionId` sol generates for correlation, the principal, the
granted grants, the reason, the expiry, and a secret of 64 hexadecimal characters drawn from a
cryptographic source, which the object holds in a private field, never serializes and never exposes.
The id is what audit rows carry; the secret is what `06-isolation.md`'s ISO-13 claim carries; they are
different values, so nothing an audit row or the ledger stores is a claim.

`source` has two shapes, exclusive, and no third. `{ operator: { request } }` is an operator acting
through an HTTP request, where `request` is an `OperatorRequest`: a unique-symbol brand minted only by
sol's HTTP middleware for a context it dispatched, which records the context in a registry held by
reference and answers `tenancy.operatorRequestOf(ctx)` with
`{ kind: 'dispatched'; request } | { kind: 'not-dispatched' }`, so a context the framework's factory
built, or one a caller assembled, is a member and not an error the caller forgot to catch. sol, not the
caller, asks the host's `platform.resolveOperator(ctx)`, passing the context the request was minted for,
who the operator is, which is the rule `packages/admin` states in prose in the old tree
(`admin_actor.ts:6-12`: the acting admin comes from a host hook and never from the request body); the
hook answers `{ kind: 'operator'; id: string } | { kind: 'anonymous' }`, so "nobody is signed in" is a
member and not a `null`. `{ system: { entry, name } }` is code reading across tenants on its own account:
a sweep, a scheduled verify, a provider webhook looking a customer up by the provider's id, the operator
command `tenant_exec`. `grants` is a non-empty tuple over `PlatformGrant`, which is
`keyof PlatformGrantRegistry`, an interface sol declares with four members, `shared-plane:read`,
`shared-plane:write-unattributed`, `tenant:enter` and `audit:read`, and that a satellite widens by module
augmentation, the pattern `11-config-boot.md` section 1 records for `SatelliteConfigRegistry`, so a grant
is a closed union at every consumer's compile time and each member is declared by the package whose code
enforces it.

For an operator source sol then asks the host's `platform.authorize({ principal, grants, reason })`,
which answers `{ kind: 'granted'; grants } | { kind: 'refused'; why }`, and the session carries the
intersection of the grants the caller asked for and the grants the answer returned, so a grant the
authorizer returns unasked is dropped; with no authorizer configured every operator session is refused
with a typed error naming the hook. A system source has no authorizer, because its grants are chosen by
the code that opens it, and each such call site is instead an entry in a declared ledger.

Before `fn` runs, sol opens the session through the ledger's open function, in its own committed
transaction on the central connection, passing the secret, the principal, the grants, the reason and a
horizon of `horizonMs` or `DEFAULT_PLATFORM_SESSION_HORIZON_MS`, capped by
`MAX_PLATFORM_SESSION_HORIZON_MS`, which the function caps again; the runtime role holds no privilege on
`sol_platform_sessions` or `sol_platform_session_closures`, which are written only through
`SECURITY DEFINER` functions this block's central-plane migration creates, together with the definer
function the adapter's per-statement check calls to ask whether a session is open (panel 3, advocate-7);
the migration writes the no-privilege end state as an explicit `REVOKE ALL ... FROM PUBLIC` and from the
configured runtime role, not an assumption, since `ALTER DEFAULT PRIVILEGES` on the schema can grant DML
on a relation created after it and a host that set one would otherwise leave the runtime role holding
`INSERT` on the ledger, which opens a session (panel 3, advocate-2); the check functions ISO-13's
policies call are created by ISO-13's own central-plane migration in wave 4. When `fn` settles, resolved
or thrown, sol closes the session through the close function, which takes the secret; `fn` may close it
earlier with `session.close(reason)`. Revoking another principal's session is not a runtime operation:
`node ace sol:platform:revoke <id> --reason` runs on the provisioning connection `06-isolation.md`'s
ISO-15 names, as the relations' owner, and writes the closure row with its cause and reason. That
connection is registered only in the `console` environment, never in a web or worker process, so request
and job code cannot open it and act as the owner, and ISO-15 refuses a serving boot that carries it
(panel 3, advocate-5). ISO-13 reads
both relations inside the engine, so a session that was not written cannot read, an expired one stops
reading at its next statement, and a closed one stops at the next statement of whichever connection holds
it, since the mints pin read committed.

The session exposes `session.enterTenant(tenant, { accepts }, fn)`, which requires `tenant:enter`,
classifies the tenant through `07-lifecycle.md`'s LIF-02 like every other entry, mints the
`ActiveTenantScope` with the actor member LIF-02 now carries set to this session and with a horizon no
later than the session's expiry, and writes an entry row naming that tenant, which joins that tenant's
own audit chain once the audit table is chained, so the scope, the rows written inside it and every
refusal name who entered. The platform rows use `13-audit-worm.md`'s `PLATFORM_AUDIT_OUTCOMES` and its
payload record, which land with this block in wave 3; the audit service writes them unchained until
WRM-03 chains the audit table in wave 8, and the Isthmus events are spelled as literals until wave 10
registers `09-isthmus.md`'s `audit.platform_session` row, the way the `scope:bypass` rename is. On
`sqlite-memory` the ledger is two plain tables sol writes directly, with no functions, and nothing in
the engine reads them. Because ISO-13's engine half does
not reach the tenant plane, the adapter checks a scope whose actor is a platform session against the
ledger before each statement, through a definer function that answers whether the session is open, so
a closure reaches an operator's tenant scope at its next statement too.

**Extended 2026-09-18 by the decision-10 panel** (`DECISION-2026-09-18-mint-and-read.md`): nothing in
this block's surface moves, and the sentence that says so is worth as much as the change itself.
`06-isolation.md`'s ISO-13 now admits a read across tenants only on a connection whose `session_user`
the host designated, and **designation is a property of the role a process connects as and of nothing
else**, so the two mints keep opening on the connection this block already names and SCP-04's compare
above is untouched. A first version of this pass added a `platform.connectionName` naming a second
connection for those transactions, and **its own closing round withdrew it the same day for two
reasons**: SCP-04 admits a platform brand only when the client's connection name is the backoffice
connection's, so a host that configured the field had every model query its sweep builds refused by
sol's adapter before the engine was reached, which made the narrowed posture unreachable; and a serving
process holding a designated connection is a serving process that reaches the fleet, so the field was
also the escape hatch that voided the control. A host narrows by running its cross-tenant work in a
process that connects as a designated role, which is a deployment act and not a configuration field.
The mint itself does not move either: decision 10 proposed to move it and the panel measured that the
read and not the mint is where a serving process reaches a second tenant's rows.

On the HTTP path, the request's own scope is opened by `tenancy.runForRequest` with the tenant actor.
A request that resolved tenant X keeps `seal.tenant_context` as it is, which refuses a scope for any
other tenant whatever its actor, so an operator console served on one tenant's domain cannot enter a
second tenant. A request that resolved no tenant, which is the admin's and every central-domain
request, may open a tenant scope only when its actor is a platform session: that widens
`seal.tenant_context`, which today compares the two only when the request resolved a tenant, so that an
operator's code on the central domain cannot enter a tenant scope as though it were the tenant's own
work.

Added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`), taken from the
validated report's `PlatformScope` and renumbered, because SCP-04 was already the scope-minted
transaction. The report's spelling is corrected in four places the review measured: the operator is
resolved by the host from a request sol dispatched rather than passed by the caller, the grants are
granted by the host rather than asserted by the caller, the vocabulary is closed by augmentation rather
than opened with `(string & {})`, which the review compiled accepting a misspelt grant with no
diagnostic, and the per-call horizon the report's appendix B carries is kept and capped. Rewritten the
same day after the review's panel, which found that the first version let any code holding the runtime
role read a live session's id from the ledger and use it as a claim, let a caller hand in any object as
the request, and let an operator's tenant scope outlive a closed session.

*Altitude.* Replaces four per-call-site answers to "who read across tenants, under what authority, and
until when". First, `packages/admin` in the old tree resolves its actor per route for mutations, records
nothing for the twelve handlers that return a tenant's data or state, ten of them per tenant and two
over the fleet, and writes `actorId: null` for a mutation when no resolver is wired, which is
`01-diagnosis.md`'s condition two on the most privileged rows the platform writes (**Observed**,
`_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 1 and 2). Second, `unscoped()`'s event is
written with `actorType: 'system'`, no actor id and an optional reason, behind a limiter whose dropped
count nothing reads, while `unscoped()` itself has no production caller and the two real readers of
tenant data go around it (sections 1, 4, 5 and 7). Third, `02-boundary.md` section 7's sentence "sol
publishes the actor-attribution seam and the audit floor" named a seam that no invariant, no ABI row
and no crosswalk row carried, which is prose under `00-foundation.md`'s discipline rule 10. Fourth, and
the reason this is urgent rather than tidy: `06-isolation.md`'s ISO-09 installs the backoffice backstop
by default since 2026-09-15, its policy answers zero rows to every read that carries no single tenant's
claim (**Observed**, `_evidence/review-2026-09-16/engine/RESULT.txt`, section O), and without a
session no legitimate sweep reads more than one tenant on a default host, so every host that has one
would be pushed to set `acknowledgeNoBackofficeBackstop`, which defeats the default in practice.

*Mechanism.* Seven constructs, and the type-level ones were compiled by the review against TypeScript
5.9.3 and `@adonisjs/lucid` 22.4.2 under sol's flags (**Observed**,
`_evidence/review-2026-09-16/types/RESULT.txt`, whose verifier was itself mutated seven times and went
red each time).

- **The session's brand**, the catalogue's third construct: `new PlatformSession(...)` fails with
  "Constructor of class 'PlatformSession' is private", and a literal fails on the missing brand.
- **The request's brand**, the same construct as the session's brand above with a runtime registry
  behind it, compiled in the same probe (`_evidence/review-2026-09-16/types/`): a request object the
  caller builds, and a context `HttpContextFactory` builds with no cast, both fail with "Property
  '[requestBrand]' is missing"; a double cast compiles, as it does for every brand, and the middleware's
  registry answers `not-dispatched` for a context it never saw, which is the runtime half and was not
  run.
- **The source's shape.** An operator source written as a fresh literal carrying an `id` is an
  excess-property error. The same object held in a variable compiles, which the probe records as a
  residue: the `id` rides along and names nobody, because the source type has no member for it and
  `resolveOperator` reads the dispatched context alone. So the control is the resolver's input, not the
  error. The union is exclusive, each member declaring the other key `never`, so an object carrying both
  an operator and a system shape is refused even when it is held in a variable, which the review's second
  panel found compiling against the first version.
- **The vocabulary.** `keyof` an augmentable interface is the catalogue's first construct with an
  interface as the closed key source. `13-audit-worm.md`'s WRM-08 argues that shape for `keyof
  WormLedgerEntry` on the ground that an interface's keys are closed, and this interface is open by
  design, so the argument is restated for it: the keys are closed at each consumer's compile time, over
  the augmentations that compilation includes, which is the same property an `as const` array has over
  the files that declare it. A misspelt grant fails with "is not assignable to type 'keyof
  PlatformGrantRegistry'", an empty tuple fails, a horizon that is not a number fails, a
  `Record<PlatformGrant, V>` holding the four kernel grants and missing a satellite's augmented member
  fails, an exhaustive `switch` over the union compiles, and removing the satellite's augmentation
  breaks every use of its grant. The report's spelling, the same ten names opened with `(string & {})`,
  was compiled beside it and accepts `'analytics:raed'` with no diagnostic, and a total map keyed on
  that open type still reads a misspelt key; that is `00-foundation.md`'s discipline rule 12 met from the
  other side: an opening that keeps a `Record` total is still an opening, and an authorization
  vocabulary cannot carry one.
- **The host seams**, discipline rule 4: a boot-time check that `platform.resolveOperator` and
  `platform.authorize`, when present, are functions, and a request-time consumer that fails closed on
  a missing hook, a `not-dispatched` request, an `anonymous` resolution or a `refused` answer, every
  answer typed as a result object, the fourth construct.
- **The mint as a single choke with a scan**, the sixth construct. `runAsPlatform` is the only caller of
  the ledger's open and close functions in sol. `check-platform-sessions.mjs` reads the TypeScript syntax
  tree over `06-isolation.md`'s ISO-10 derived production file set, not the text, so a call prettier
  splits across lines is seen. It fails on a call to either ledger function outside the mint's module,
  and on either ledger relation's name outside five declared exclusions, each with its reason: this
  block's migration, ISO-13's policy renderer, the doctor's open-session line, the revoke command, and
  `06-isolation.md`'s ISO-15 owner read in the boot probe, which names both relations to read the
  privileges the runtime role holds on them. It requires every `runAsPlatform` call whose source is a
  system source to spell that source as an object literal at the call site, with `name` a string literal
  that has a line in `platform-sessions.ledger.json`, the ratchet ISO-03's sweep ledger already uses,
  each line carrying the grants, the reason and a review reference, so a source held in a variable or
  built at runtime is a scan hit rather than an unledgered session. And it fails on `HttpContextFactory`
  and on `new HttpContext(` in a production file, which is the construction the request's brand cannot
  see.
- **The horizon**, discipline rule 3's pair, with the per-call value capped by the pair in sol and again
  by the open function in SQL, and the engine half, which is ISO-13 and is why the recording is not an
  audit side effect: the ledger row is the precondition the policy reads. **Observed** in the review's
  run: the runtime role holds no privilege on the ledger [N16], the owner is refused updates, deletes
  and truncates on both relations [N16b], a ten-hour horizon is capped at one hour by the open
  function [N20], closing takes the secret and an id closes nothing [N21b], a session closed from
  another connection is refused at the next statement of the one reading [N13b], and neither the id nor
  the stored hash is a claim [N9b].

*Why this is honestly weak, in six places.* What becomes inexpressible is a read across tenants on a
default host without a recorded, unexpired, unclosed and granted session, and a platform principal's
entry into a tenant from the central domain without a session: every spelling sol publishes for either
takes the session, so the compiler refuses the others, and every spelling it does not publish reaches
an engine that refuses a claimed read with no session row. Six things stay expressible.

1. **A system session is as trustworthy as the review of its ledger line.** Its grants and reason are
   chosen by the code that opens it, and the scan makes a new one a CI failure in sol; it does not reach
   a satellite or a host that does not run it.
2. **An authorizer that grants everything** compiles and runs; that is a posture the host chose, and the
   doctor reports whether an authorizer is configured without calling it.
3. **The runtime role can open a session for anyone, and this is the largest thing SCP-05 does not
   close.** The open function runs for any caller holding that role, with the principal and grants the
   caller passes [N17]; what that leaves behind is a ledger row naming them, which is the attribution
   record and not a defence. **Measured 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`,
   `_evidence/hardening-2026-09-17/engine/e3_open_attenuation.txt`): the principal argument is
   unconstrained, so the row can name a principal that exists nowhere [E3-R1b]; the grant argument is
   unconstrained at the engine, so a grant no registry declares is stored and would satisfy a policy
   that later asked for it [E3-R1c], because the closed vocabulary above is a TypeScript control and the
   SQL function does not carry it; and nothing inside the function can tell sol's mint from any other
   caller, since `session_user` is the same runtime role for both and no input differs [E3-R3]. Two
   changes follow and are part of this invariant from that date. The open function **stamps**
   `session_user`, `pg_backend_pid()`, `inet_client_addr()` and `clock_timestamp()` into ledger columns
   no argument can supply. **Corrected the same day by this pass's closing round**, which measured what
   the first version of this sentence claimed and found two of its five columns worthless: it stamped
   `current_user`, which inside a `SECURITY DEFINER` function is the function's owner and therefore the
   same constant for every caller on every row forever, and `application_name`, which the runtime role
   sets to any string with no privilege, so a column this invariant called engine-asserted carried
   caller-forged free text. Both are gone: `application_name` is stamped only in a column named for what
   it is, caller-supplied, or not at all. And the four that remain are honest about their reach, which is
   the second half of the correction: they distinguish a session opened from another host, another
   connection or another moment, and they **do not distinguish sol's own mint from any other code in the
   same process**, because `session_user` is the pooled runtime role for both and E3-R3 already
   established that no input to the function differs between them. So the stamping is forensic value
   across connections and hosts, and it is not attribution against the threat decision 10 names. And the
   function reads a **roster**, one row per principal with
   that principal's provisioned grants, owned by the same owner as the ledger and written only through
   the provisioning connection. It refuses a principal the roster does not carry. For a principal it
   does carry, asking for a grant that principal does not hold, it **opens with the intersection and
   records both sets**: the row carries the grants requested and the grants granted as two columns, and
   the difference emits `isthmus:audit:platform:refused` naming them. That is neither of the two
   behaviours this invariant considered first, and the closing round over the pass that wrote it is why.
   Dropping silently was refused on measurement and stays refused: it records the reduced grants with no
   trace that more were asked for, and then surfaces either as a privilege refusal inside the sweep or,
   over an empty relation, as the number zero with no error at all [E3-A5b, E3-A5c, E3-A5d], which is
   `01-diagnosis.md`'s R6 shape. Refusing the whole session was what the first version took, and it is
   wrong for the case that matters: an on-call operator whose roster row carries `audit:read` asks for
   `audit:read` and `tenant:enter` during an incident, the host's authorizer grants both, and the
   operator gets nothing at all rather than the read they were entitled to. Recording both sets keeps
   the R6 objection answered, since nothing is silent, and it agrees with the intersection this
   invariant already computes over the authorizer's own answer instead of adding a second rule that
   narrows differently. The roster is **seeded by the migration that creates it**, from
   `platform-sessions.ledger.json`, which already names every system call site with its grants, so the
   first boot after it lands does not refuse sol's own cross-tenant verify, `reporting`'s report runs,
   `tenant_exec` or the admin's operator sessions; an operator principal is added afterwards by a
   console command on the provisioning connection, which is the only writer. Without the seeding this
   invariant would place an admission control whose benefit against reading tenant data it measures at
   zero in front of every cross-tenant read the platform performs, with no initial population and no
   write path from a serving process, which is what the closing round found. The
   host authorizer keeps its job and still narrows below the roster, which is a ceiling per principal
   rather than a decision per session [E3-C1, E3-C1b, E3-C1c], and provisioning a principal is one
   insert with no deploy and no migration [E3-C2]. What the roster buys is exactly two things and no
   third: the ledger's principal and grant columns stop being attacker-chosen free text and become a set
   the host declared, and a grant no principal holds becomes unreachable. It buys **nothing** against
   reading tenant data, measured: the reachable rows are the same before and after, because any
   legitimately provisioned principal can read the fleet and that is what the session is for [E3-D4].
   Deprovisioning does not close a session already open [E3-C2b], so the roster is admission control and
   revocation stays decision 9's owner command. Refuted and not taken: a secret the mint must present,
   because the comparison can only be against a digest, so the plaintext has to reach the serving
   process, and once there any code presents a byte-identical call [E3-S6, E3-S7] while
   `current_setting` hands the plaintext back inside the mint's own transaction [E3-S5]; the only
   plaintext-free variant needs a second database role [E3-S8]. **Answered 2026-09-18**
   (`DECISION-2026-09-18-mint-and-read.md`): section 7's decision 10 is declined, because moving the
   mint moves nothing a serving process needed, and `06-isolation.md`'s ISO-13 binds the READ to a
   designated connection instead. This weak place therefore stands as written and is re-ranked rather
   than closed: opening stays open to the runtime role, and what an opened session then buys its holder
   on an undesignated connection is zero rows and a `42501` naming the connection [F1-D1]. The row it
   wrote remains, which is the trace, and keeping the mint here is what keeps it.
4. **The request's brand is a type and a registry.** A double cast fabricates the type, and a satellite
   that dispatches requests outside sol's middleware gets `not-dispatched` for every one of them, which
   refuses its operator sessions rather than admitting them.
5. **The request-path rule is the HTTP path's.** It reads the framework's `HttpContext.get()`, as the old
   tree's context seal already does (`services/tenant_context_resolver.ts:51` and `:70`), so it holds
   wherever that seal holds and nowhere else. A job or a command that calls `tenancy.run(tenant, fn)`
   opens a scope with the tenant actor, so an operator's code running in a job the host wrote is
   recorded as the tenant's own work unless it enters through `enterTenant`; sol routes its own
   operator command, `tenant_exec`, through a ledgered system session, and a host's jobs are the host's.
6. **Revocation is per statement.** It stops the next statement on the shared plane and, through the
   adapter's check, in an operator's tenant scope, at the price of one round trip per statement there;
   it does not recall rows already returned to the application.

*Fail posture.* Fail-closed. A missing resolver or authorizer, a `not-dispatched` request, an
`anonymous` resolution and a `refused` answer each refuse the session with a typed error, and the
refusal writes an `isthmus:audit:platform:refused` row. A failure to write the session row refuses the
session, the opposite of `13-audit-worm.md`'s WRM-03 posture for audit rows and so on purpose: the row
is what the engine reads, and a session that could exist unwritten is one the engine would refuse
mid-flight. A failure to write the closure row emits a high-severity event and leaves the session
bounded by its horizon. A tenant scope with no platform actor, opened for a tenant by a request that
resolved none, is refused and emits under `seal.tenant_context`; so is a statement in an operator's
tenant scope whose session is no longer open.

*Mutant.* Pass an operator id in a fresh source: compile error, observed. Misspell a grant: compile
error, observed; the report's open spelling stays in the corpus as the mutant that compiles, with its
diagnostic-free build as the recorded outcome. Hand in a request the caller built, or a context the
framework's factory built: compile error, observed; a double cast of a context the middleware never
dispatched: refused at runtime. Remove the authorizer from the fixture host: an operator session is
refused naming `platform.authorize`. Make the fixture's authorizer return a grant the caller did not
ask for: the session does not carry it; null mutant, an authorizer that grants a subset yields a session
carrying exactly that subset. Make the mint skip the open call: the first read in `fn` raises at the
engine, because a claim no session holds raises (observed). Ask for a ten-hour horizon: the session
expires at one hour, observed at the open function. Hold a system source in a variable, or add a system
call site with no ledger line, or write `new HttpContextFactory()` in a production file: the scan goes
red. Close a session from a second connection while a read runs on the first: the next statement
raises (observed). Close the session while `fn` holds a tenant scope it entered: the scope's next
statement is refused. Call `session.enterTenant` without `tenant:enter`: typed refusal; with it, the
tenant's chain carries the entry row naming the operator. Inside a request that resolved no tenant, call
`tenancy.run(tenant, fn)` with no session: refused under `seal.tenant_context`; the same work through
`session.enterTenant` routes. Inside a request that resolved tenant X, call `session.enterTenant(Y)`:
refused.

*Guard.* The compiler for the two brands, the source shape and the vocabulary;
`check-platform-sessions.mjs` with its own `--self-test`; `platform_session.spec.ts` in the unit tier
for the hook postures, the intersection rule, the close on throw, the request registry and the
request-path refusal; `platform_session_engine.spec.ts` in the fault-injection tier, which exercises the
ledger, the closure, the expiry and the adapter's per-statement check through sol's mint rather than
hand-written SQL; `16-health-doctor.md`'s HLT-04 lines for the platform hooks and the open sessions; the
Isthmus audit row `audit.platform_session`, whose events are `isthmus:audit:platform:<outcome>` over the
closed outcome array `13-audit-worm.md`'s WRM-07 extension names and which `09-isthmus.md` records for
wave 10's registry; and corpus entries for the skipped open call, the unledgered system session, the
unasked grant, the widened seal and the session outlived by its tenant scope.

*Anchors.*
- `brand` `packages/sol/src/scope/platform_session.ts` must contain `class PlatformSession`
- `choke` `packages/sol/src/scope/platform_session.ts` must contain `sol_platform_session_open`
- `brand` `packages/sol/src/http/operator_request.ts` must contain `OperatorRequest`
- `constraint` `packages/sol/src/types/platform_grants.ts` must contain `interface PlatformGrantRegistry`
- `scan` `scripts/check-platform-sessions.mjs` must contain `platform-sessions.ledger.json`
- `spec` `packages/sol/tests/@guarantees/security/unit/platform_session.spec.ts` must contain `platform.authorize`

*Additive or breaking.* Breaking. Additive to the published surface, which gains
`tenancy.runAsPlatform` and `tenancy.operatorRequestOf` on `.`; `PlatformSession`, `PlatformSessionId`,
`PlatformPrincipal`, `PlatformSource`, `OperatorRequest`, `PlatformGrant`, the augmentable
`PlatformGrantRegistry`, the two host-hook answer types, and ISO-13's `PlatformReadTransaction` and
`UnattributedWriteTransaction` on `/types`, beside `ScopedTransaction`; the revoke command on
`/commands`; a `platform` block with two host hooks in the configuration; and one central-plane
migration. Breaking for three consumers and two kinds of host: `packages/admin` opens an operator
session for its reads and mutations, and its `resolveAdminActor` becomes sol's
`platform.resolveOperator`; `packages/reporting` opens a session per report instead of reading through
a raw `db.connection`; `13-audit-worm.md`'s WRM-02 verify across tenants runs in a system session; a
host that enters a tenant scope from a request that resolved no tenant, a signup flow on the central
domain for instance, does so through `session.enterTenant` inside a ledgered system session, which is
the behaviour change the request-path rule makes on purpose and section 7 puts to the user; and a host
whose application connects as the role that runs its migrations meets ISO-15 in the same wave.

## 4. Fix order

SCP-01 after `07-lifecycle.md`'s LIF-02, because it adds a field to the brand LIF-02 introduces. Landing SCP-01 first
means inventing the brand twice.

SCP-02 independently, and early: it is a required parameter and a rename, both mechanical, and it makes
every existing bypass attributable before any other work touches this surface.

SCP-03 independently.

SCP-04 after SCP-01 and after `07-lifecycle.md`'s LIF-02, because the brand it mints from is the one
LIF-02 introduces and the horizon it carries is the one SCP-01 adds, and before `06-isolation.md`'s
ISO-02 lands `forTenant`, because `forTenant` takes the brand as its client type: a `forTenant` that
ships for one wave accepting any `TransactionClientContract` is the explicit-client route reopened
under a new name. `20-execution.md`'s section 4 carries the ordering as a row. Added by the audit of
2026-09-14 (`AUDIT-2026-09-14.md`, section O).

SCP-05 in wave 3, after LIF-02, SCP-01 and SCP-04, because the actor it sets is a member of LIF-02's
brand, its horizon is SCP-01's construct applied to a second object, and `enterTenant` mints the same
scope SCP-04's transaction is minted from. Its central-plane migration, which creates the session ledger,
its closures, the open and close functions and the definer function that answers whether a session is
open, lands with it and runs on the provisioning connection, so
the ledger is born owned by the role `06-isolation.md`'s ISO-15 checks from wave 4; so do
`PLATFORM_AUDIT_OUTCOMES` and its payload record, since this block writes those rows from its first day.
The two platform mints, their brands and SCP-04's extension admitting them land in wave 4 with ISO-13,
whose read transaction they are. SCP-05 lands before ISO-13, and never after it, because ISO-13's check
functions read the relations this invariant's migration creates: a check function shipped first reads a
relation that is not there. Corrected the same day after the review's second panel, which found the first
version of this paragraph placing the mints in wave 3 and the owner read beside them. Between the two
waves a session is written and attributes its entries while nothing in the engine reads it yet, which is
the honest intermediate state and costs nothing, since the default backstop that makes the engine half
necessary lands in wave 4 too. `platform_session.spec.ts` lands in wave 3;
`platform_session_engine.spec.ts` lands in wave 4, because what it exercises is ISO-13 reading the
ledger. Added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`).

## 5. Acceptance

- Red first: a spec that opens a scope, simulates a four-minute job, suspends the tenant mid-run, and
  asserts the write completes. It passes today.
- After SCP-01: the same spec asserts the write is refused at the horizon and the job re-enters.
- Every `unscoped` call site names a reason, and the audit event carries it.
- A bootstrapper branching on entry kind fails to compile when a kind is added.
- The four seals still fire. Verified by the existing seal specs, untouched, per discipline rule 9.
- Red first, for SCP-04: a spec opens a transaction inside scope A, runs a model query with it as the
  client inside scope B, and asserts the query reaches A's schema with no event. It passes today
  against the old core, which is ledger row F94 reproduced.
- After SCP-04: the same spec is a compile error at `forTenant`; its cast variant is refused at the
  adapter with a `seal.tenant_context` emission; a raw `db.transaction()` in a tenant-plane or
  backoffice-plane file is a red `check-no-raw-transaction.mjs`, and the same call in a declared
  central-plane file is not.
- After SCP-01, sharpened: the four-minute-job spec above runs one query before the horizon and one
  after it without leaving the scope, and the second is the one refused.
- Red first for SCP-05, against the old tree and stated in its own vocabulary: an admin handler that
  returns tenant B's audit logs writes no audit row, and a mutation with no resolver writes
  `actorId: null`. Both hold today (`_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 1 and 2).
- After SCP-05: an operator session with no `platform.authorize` configured is refused naming the hook;
  a granted session carries only the grants both asked for and returned, and not a grant the authorizer
  returned unasked; a misspelt grant, an empty grant list, a non-numeric horizon, an operator id in a
  fresh source, a request the caller built and a context the framework's factory built are
  compile-failure specs in the style the plugin surface already uses; a context sol's middleware never
  dispatched answers `not-dispatched` and the session is refused; the ledger holds the session row
  before `fn`'s first statement and the closure row after `fn` throws; a horizon above the maximum is
  capped; `session.enterTenant` writes the entry row naming the entered tenant, chained into that tenant's
  chain from wave 8, and a statement in
  that tenant scope after the session closes is refused; a `tenancy.run(tenant, fn)` inside a request
  that resolved no tenant, with no platform actor, is refused under `seal.tenant_context`, and
  `session.enterTenant(Y)` inside a request that resolved X is refused; `check-platform-sessions.mjs
  --self-test` goes red on a system source held in a variable, a system call site with no ledger line,
  a ledger function called outside the mint's module, a ledger relation named outside the five declared
  exclusions, and `new HttpContextFactory()` in a production file. Added 2026-09-16 by the cross-tenant
  review, and widened the same day after its panel.

## 6. The honesty bound

- **Section 2's gap two is a design position, not a finding.** Nothing in the inventory or either
  input document raises it. It follows from `07-lifecycle.md`'s LIF-02 guarding entry and nothing else,
  and it may be that the right answer is to accept the exposure and document it.
- **SCP-01's operational cost is real and unpriced.** A job that legitimately runs for an hour has to
  re-enter, which means it has to be written to be re-enterable. Some are not. No survey of job
  durations was done, and this is the invariant most likely to be rejected on contact with real
  workloads.
- **The claim that `AsyncLocalStorage` context can be lost at a callback boundary is general
  knowledge**, not something observed in this codebase. The seals suggest the authors hit it; that is
  an inference from the existence of a control.
- **SCP-01 does not see the raw connection path, and says so.** Its check runs where the adapter
  routes a model query. `db.connection(name)` presents no scope to anyone, so a job holding a raw
  connection keeps writing past its horizon with nothing to refuse it. That route stays open until
  `06-isolation.md`'s ISO-12 gives raw shared-plane access its one choke, and until then this bound is
  the honest size of SCP-01. Added by the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 5).
  **Corrected 2026-09-15**, by the panel over the audit's step 0b: ISO-12 does not close this route,
  because a connection obtained by name is not a shared-plane relation; `06-isolation.md` section 7's
  decision 9 owns it, and this bound stays the honest size of SCP-01 until that decision lands.
- **SCP-04's compare is only as discriminating as the driver's connection naming.** Under `schema-pg`
  and `database-pg` each tenant has its own connection and the string compare tells tenants apart;
  under `rowscope-pg` and `sqlite-memory` it does not, and only the brand's tenant id and ISO-11's GUC
  remain. No survey of satellite `{ client: trx }` sites was done; the old core itself has none
  outside the adapter's branch (**Observed** in the old tree, `grep -rn` for `{ client:` and
  `useTransaction(` over `packages/core/src`). Added by the audit of 2026-09-14
  (`AUDIT-2026-09-14.md`, finding 2).
- **SCP-05's type claims were compiled and its engine claims were run; nothing of it was built.** The
  probes in `_evidence/review-2026-09-16/types/` compile stand-ins for the session, the request, the
  grant registry and the source shape under sol's flags, and the run in
  `_evidence/review-2026-09-16/engine/` exercises the session ledger through SQL written for the review,
  against PostgreSQL 17.3 only. The hook contracts, the middleware's registry of dispatched contexts,
  the mint's transaction handling, the close on throw, the revoke command, the adapter's per-statement
  check in an operator's tenant scope and the request-path rule are readings. The four kernel grants are
  a judgement about which grants sol's own code enforces, and one more may be missing; the fourth,
  `audit:read`, was added the same day, when `13-audit-worm.md`'s WRM-11 put sol's own chain tables
  behind the platform read clause. Section 7's decision 6 makes a request the unit of work, so the admin's
  reads in one request share one session; whether a finer unit suits some admin screen is the admin's
  question, and this document does not answer it. Added 2026-09-16 by the cross-tenant review.
- Nothing here was verified by planting a mutant. **Corrected 2026-09-16** by the cross-tenant review:
  still true of SCP-01 to SCP-04; SCP-05's engine half, which is `06-isolation.md`'s ISO-13, had eight
  mutants planted against a real PostgreSQL, its ledger's privileges and triggers were run against the
  runtime role and the owner, and its vocabulary had the report's open spelling compiled beside it as the
  mutant that compiles.

## 7. Open decisions owned by the user

1. **Is the mid-scope lifecycle change worth closing at all?** Recommended: yes, with SCP-01's horizon,
   because the alternative is an exposure whose size nobody has chosen. The counter-argument is that
   it converts a rare correctness issue into a common operational one, and it is a fair argument.
2. **What is the default horizon?** Recommended: five minutes, which is longer than any request and
   shorter than most long jobs, so it forces the decision at the right place. It is a guess and it
   should be revised against real job durations, which is why it is a `DEFAULT_*` with a host
   override rather than a constant.
3. **Does `unscoped`'s reason become a closed vocabulary rather than a free string?** Recommended: a
   free string for now, and revisit once there are enough call sites to see the categories. A
   vocabulary invented before the cases are known is the hardwiring `00-foundation.md` forbids.

Items 4 to 9 were added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`)
and each was decided that day by the orchestrator under the user's instruction to confirm and apply
the validated report, taking the recommendation below; each is reversible, and the alternative is kept
visible beside it.

4. **Which grants does sol declare?** Decided: four, `shared-plane:read`,
   `shared-plane:write-unattributed`, `tenant:enter` and `audit:read`, because those are the four sol's
   own code enforces, in ISO-13's policies, in SCP-05's `enterTenant`, and in the platform policy of
   sol's own chain tables under `13-audit-worm.md`'s WRM-11, and a satellite declares the rest by
   augmentation where its code enforces them. The report's ten capabilities land as follows, each on
   the package whose code would enforce it. `analytics:read` becomes the reporting satellite's
   `reporting:read`. `analytics:compare` is dropped. `tenant:list` and `tenant:read` are the admin's to
   declare if it wants them finer than `tenant:enter`, since listing tenants reads the host's registry
   and reading one tenant's data is an entry. `tenant:support` is `tenant:enter`, whose entry row
   already records who entered and why. `tenant:financial` is billing's own grant. `tenant:pii` has no
   enforcer anywhere, because nothing in sol classifies personal data, and is left to the compliance
   satellite, which would have to build the classification first. `tenant:impersonate` becomes the
   impersonation satellite's own grant, `impersonation:start`, the name this document uses from here
   on. `audit:read` for one's own tenant is a tenant scope and not a grant. `audit:cross-tenant` is
   `shared-plane:read` plus the chain tables' own grant, which is sol's `audit:read`. The alternatives
   kept visible are the report's ten names opened with `(string & {})`, which the review compiled
   accepting a misspelt grant, and the report's starting four, `analytics:read`, `tenant:read`,
   `tenant:impersonate` and `audit:read`, of which only the last is enforced by sol, and then only in its
   cross-tenant sense. The report's rule, that a grant has an owner, a reason and a falsification or it
   is not a grant, is kept, and it is what removed `analytics:compare`: a comparison is a read, and no
   code can tell the two apart.
5. **Does an operator session need the host's authorizer, or is a resolved operator enough?** Decided:
   the authorizer is required and there is no acknowledgement flag, because there is no weaker posture
   to choose in writing: a host that wants every signed-in operator to hold every grant writes that in
   one line of its own source, and the doctor lists it. The alternative kept visible is the old admin's
   posture, where one host middleware gates every route and every operator can do everything.
6. **What is the platform session's default horizon, and what is a session's unit of work?** Decided:
   one session per unit of work, a request or a report run, with `DEFAULT_PLATFORM_SESSION_HORIZON_MS`
   at five minutes, the same number SCP-01 recommends, and `MAX_PLATFORM_SESSION_HORIZON_MS` at one
   hour, so a report longer than that re-opens and is recorded twice. A call may ask for its own
   horizon with `horizonMs`, which the report's appendix B proposed as `horizon?`, so a twenty-minute
   report asks for twenty minutes without raising the default for every operator session; the maximum
   caps it in sol and again in the ledger's open function. The alternative kept visible is a session
   per operator sign-in, which makes the closure the only bound and makes a forgotten tab a day-long
   grant. Both numbers are guesses to revise against real report durations, which is why they are a
   pair with a host override.
7. **Do `unscoped` and the platform session coexist?** Decided: yes, with the jobs SCP-02's extension
   states, `unscoped` releasing sol's scope seal and nothing else and the session being the only route
   across tenants, which is the report's option B with its "a legitimate sweep, once, with no identity"
   reading refused: a legitimate sweep has an identity, the system principal of its ledger line. The
   alternative kept visible is the report's option A, `unscoped` becoming the session, which would give
   central-plane maintenance a grant vocabulary it has no use for.
8. **Is a request-path tenant scope for a tenant the request did not resolve refused without a
   platform actor?** Decided: yes, in the two halves SCP-05's statement spells out. A request that
   resolved no tenant opens a tenant scope only with a platform actor, because it is the one rule that
   stops an operator's code from being recorded as the tenant's own work; a request that resolved tenant
   X keeps today's seal, which refuses a scope for any other tenant whatever its actor, so a platform
   session does not widen what a tenant's own domain can reach. Its cost is stated in SCP-05's
   additive-or-breaking field: a host entering a tenant from the central domain, a signup flow or a
   provider webhook, does so through a ledgered system session. The alternative kept visible is to
   leave such entries attributed to the tenant and rely on each satellite's own review, which is the
   state the old admin is in.
9. **Who can end another principal's session?** Added and decided the same day, after the review's
   panel. Decided: only the owner, through `node ace sol:platform:revoke` on the provisioning connection,
   and never the runtime role, because the runtime role is what every request and job runs as, and a
   close by id would let any of them end any operator's session from an id it read in an audit row; the
   holder ends its own session through the object that carries the secret. The alternative kept visible
   is a revoke function the runtime role may call when its own transaction carries a platform claim with
   a revoke grant, which would put revocation in the admin's hands at request time and would add a fifth
   kernel grant; it waits for a measured need, since the one-hour maximum already bounds a session nobody
   can reach.
10. **Does the mint move to a connection the serving processes do not hold?** Added 2026-09-17 by
    the hardening pass (`HARDENING-2026-09-17-review-debt.md`) and left open for a panel, which sat on
    2026-09-18. **Decided: no, and the construct is declined in the form it was written**
    (`DECISION-2026-09-18-mint-and-read.md`), because the panel measured its premise to be wrong about
    where the hole is. What the proposal moved was the mint; the read is a different transaction on the
    connection the application serves with, and the same session secret presented there reads every
    tenant and the whole table (**observed**,
    `_evidence/decision-10-2026-09-18/engine/f1_mint_split.txt`, F1-C2 and F1-C2b). It also refused the
    mint in the process decision 8 above requires it in, since a signup flow and a provider webhook are
    HTTP and SCP-05's statement names the webhook as a system source; its boot refusal had no
    non-circular fact to read, because the only process-class discriminator this bundle carries is the
    `console` environment ISO-15 uses for provisioning and both designated classes sit on the wrong side
    of it; a later `SECURITY DEFINER` wrapper over the mint would have inherited `PUBLIC EXECUTE`, which
    a fresh function carries with no `GRANT` anybody writes [F1-B1]; and no host class reaches the
    posture with the credential it holds, since a serving role without `CREATEROLE` cannot create the
    role [F1-E2] and one with it defeats the split in a second statement [F1-E3b2] on a host ISO-15's
    first axis already refuses [F1-E3c].

    **What is taken instead, and it is narrower and cheaper:** `06-isolation.md`'s ISO-13 admits a read
    across tenants only on a connection whose `session_user` the host has designated, the designated set
    is a central-plane relation the provisioning connection alone writes, and its migration seeds it
    with the role the application already connects as, so no boot is refused, no flag is added and no
    host class is left unable to start. No configuration field is added at all: `platform.connectionName` was
    written by this pass and withdrawn by its own closing round, because SCP-04 refuses a platform brand
    whose client is not on the backoffice connection and because a serving process holding a designated
    connection reaches the fleet anyway. A host narrows by running its cross-tenant work as a designated
    role, which is a deployment act. The alternative kept visible is the `EXECUTE` split itself,
    whose remaining argument is attribution and not confidentiality, and which loses it: under the
    clause, code that mints in a serving process still cannot read across tenants, so what it forges is
    a row and not a read, and that row is the only trace the incident leaves, since a platform read
    writes none.

    **The premise is corrected in the same pass and it is the larger result.** In-process code execution
    on a serving host is a whole-fleet read, and it is one with no platform session in existence: the
    tenant GUC is not a secret and the tenant registry is a central-plane relation the application reads
    to resolve tenants at all, so one loop over it reaches every tenant with no ledger row and no
    refusal (**observed**, `_evidence/decision-10-2026-09-18/engine/f4_guc_enumeration.txt`, F4-G4,
    F4-G5, F4-G6). The mint was never the route. What the session and the clause govern is the read that
    carries no tenant claim at all: one statement instead of N, needing no tenant id, and reaching rows
    no registry enumerates [F4-H3].