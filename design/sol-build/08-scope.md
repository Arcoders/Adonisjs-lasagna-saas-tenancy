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
mechanism is a refusal at a boundary rather than a cancellation mid-write.

*Why the pattern becomes inexpressible.* A scope that has outlived its horizon cannot obtain a
connection, so "this job has been running since before the tenant was suspended" stops being
invisible.

*Fail posture.* Fail-closed at the boundary, and the horizon is configurable with a
`DEFAULT_SCOPE_HORIZON_MS` and `MAX_SCOPE_HORIZON_MS` pair per discipline rule 3.

*Mutant.* Open a scope, advance a clock past the horizon, request a connection, assert refusal.

*Guard.* Compile-time for the field, runtime for the check, plus a registry row.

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

## 4. Fix order

SCP-01 after `07-lifecycle.md`'s LIF-02, because it adds a field to the brand LIF-02 introduces. Landing SCP-01 first
means inventing the brand twice.

SCP-02 independently, and early: it is a required parameter and a rename, both mechanical, and it makes
every existing bypass attributable before any other work touches this surface.

SCP-03 independently.

## 5. Acceptance

- Red first: a spec that opens a scope, simulates a four-minute job, suspends the tenant mid-run, and
  asserts the write completes. It passes today.
- After SCP-01: the same spec asserts the write is refused at the horizon and the job re-enters.
- Every `unscoped` call site names a reason, and the audit event carries it.
- A bootstrapper branching on entry kind fails to compile when a kind is added.
- The four seals still fire. Verified by the existing seal specs, untouched, per discipline rule 9.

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
