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
- **`withTenantScope`** refuses a scope-less query with a message that names both remedies:
  `tenancy.run(tenant)` for a tenant operation, `unscoped(fn)` for a cross-tenant one. That error text
  is unusually good and it carries across unchanged.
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
SCP-04's.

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
rule 9; `check-no-raw-transaction.mjs` with its own `--self-test`; the cast scan widened by one
subject; and an entry in `03-abi.md`'s ABI-03 allowlist for `TransactionClientContract`, which is the
entry ISO-11 already needs and which `06-isolation.md`'s section 7 puts to the user, so this invariant
adds a second reason to that one decision rather than a second decision.

*Anchors.*
- `brand` `packages/sol/src/scope/scoped_transaction.ts` must contain `ScopedTransaction`
- `choke` `packages/sol/src/scope/active_tenant_scope.ts` must contain `transaction(`
- `choke` `packages/sol/src/isolation/tenant_adapter.ts` must contain `assertClientBelongsToScope`
- `scan` `packages/sol/scripts/check-no-raw-transaction.mjs` must contain `.transaction(`
- `spec` `packages/sol/tests/scope/scoped_transaction.spec.ts` must contain `crosses scopes`

*Additive or breaking.* Breaking for any caller that passes a transaction it opened itself to a
tenant-plane or backoffice-plane model, and for the two old-core sites that open a transaction on those
planes by hand: `rls.ts:141`, which becomes the setter running inside `scope.transaction`, and
`worm_ledger_writer.ts:286`, whose plane is `13-audit-worm.md`'s to decide. Additive on the central
plane, where `db.transaction()` keeps its spelling and `tenant_ledger_reconcile.ts:327` is the first
ledger entry. The satellites were not surveyed for `{ client: trx }` sites, so the breaking count
outside core is unknown and is a `04-crosswalk.md` row.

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
- Nothing here was verified by planting a mutant.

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
