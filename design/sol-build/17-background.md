# 17 Background work: jobs, commands, and the tick nobody watches

Every entry into a tenant scope that is not an HTTP request lands here. **Observed,
`_evidence/background-floor.mjs`: 36 production scope entries, of which ten are jobs, listeners or ace
commands, and 24 are services reached from somewhere else.** The HTTP path has four middlewares, a
lifecycle floor and three seals watching it. This path has `tenancy.run`.

## 1. What already ships

- **`TenantJob`**, a base class wrapping `perform()` in `tenancy.run()`, with a docblock telling
  implementors not to bind the log context themselves because the scope already does.
- **`InstallTenant` and `UninstallTenant`**, published jobs with real consumers.
- **`tenant_exec`**, the operator's escape hatch, which runs an arbitrary callback inside a tenant
  scope.
- **`TenantSchedulerService`** for per-tenant scheduled work.
- **The lazy queue import.** `tenant_queue_service.ts:9` imports `bullmq` lazily and
  `jobs_lazy_import_queue.spec.ts` pins that it stays lazy, so a host with no jobs does not load the
  engine at boot. That spec is a genuine architectural control and it carries across.
- **`buildTenantWorkerOptions`**, which is types-only against `bullmq`.

## 2. The gap

**One: no lifecycle floor.** `07-lifecycle.md` owns it. Restated here because this is the surface
where it bites: ten background entries open a tenant's schema with no status check, including
`tenant_gdpr_anonymize`, which writes, and `tenant_crypto_shred`, which destroys key material
irrecoverably.

**Two: a job's failure vocabulary is the queue's, not the domain's.** A job that cannot proceed
because a tenant is suspended, a job that cannot proceed because Redis is down, and a job that threw
a `TypeError` all reach the queue as a rejected promise. The queue's retry policy then treats them
identically, so a permanently-refused job burns its retry budget and dead-letters for the wrong
reason, with the wrong diagnosis attached.

This is `01-diagnosis.md`'s condition two in the place it costs the most operationally: the retry
decision is made on information that was thrown away one frame earlier.

**Three: `tenancy.run` is the entry for four different things.** A request, a job, a command and a
scheduled tick all call the same function with the same signature, so a bootstrapper cannot tell them
apart and neither can an operator reading a trace. `08-scope.md`'s SCP-03 gives the bootstrapper the entry
kind. This document gives it to the telemetry and the refusal path.

**Four: nothing bounds a scheduled tick.** A per-tenant scheduler running a tick per tenant, with no
concurrency bound derived from the connection ceiling, can open more connections than
`ConnectionLru` is sized for. Read, not observed: no measurement of tick concurrency against the
pool ceiling was made, and section 6 records that.

## 3. The invariants

**BGD-01. A background entry declares its kind, and the kind reaches the refusal.**

*Statement.* Scope entry takes an entry kind from the closed array `['request', 'job', 'command',
'tick']`. The kind appears in the lifecycle refusal event from `07-lifecycle.md`'s LIF-04, in the span,
and in the log context.

*Altitude.* Replaces four callers looking identical to everything downstream.

*Mechanism.* A required parameter on the entry function, plus `Record` over the closed array wherever
a transport maps a disposition, which `07-lifecycle.md`'s LIF-01 already requires.

*Why the pattern becomes inexpressible.* A scope cannot be opened without saying what opened it, so
an operator reading a refusal event always knows which of the four it was.

*Fail posture.* Compile failure for a missing kind.

*Mutant.* Add a fifth kind and assert every transport map fails to compile.

*Additive or breaking.* Breaking at all 36 entries. They are being touched by
`07-lifecycle.md`'s LIF-03 anyway, so this lands in the same edit.

**BGD-02. A job's refusal carries its permanence, and the queue reads it.**

*Statement.* A job that refuses for a lifecycle reason throws a typed refusal carrying a
`SolErrorCode`, and its permanence is derived from `SOL_ERROR_META[code].permanence` rather than set
beside the code. The worker's retry decision reads that derived value rather than counting attempts.
The permanence vocabulary is `ERROR_PERMANENCE`, declared in `12-contracts.md`'s CTR-07 module and
imported from there, so this document owns the retry decision and not a second copy of the axis.

*Altitude.* Replaces the queue's uniform retry policy applied to three different failure classes.

*Mechanism.* A typed exception plus a `Record` over `ERROR_PERMANENCE` in the worker's retry decision,
so a new permanence is a compile error there, and the catalogue's seventh construct for the coupling:
the refusal has no permanence setter, so a refusal whose permanence disagrees with its code is
unconfigurable rather than merely discouraged. `12-contracts.md`'s CTR-07 owns the table this reads.

*Why the pattern becomes inexpressible.* A permanent refusal cannot consume a retry budget, because
the retry decision reads a field rather than a counter.

*Fail posture.* Fail-closed on the refusal itself, and the retry decision is fail-safe: an
unrecognised error keeps today's behaviour, which is retry with backoff, because changing the
default for unknown errors is a separate decision this invariant should not smuggle in.

*Mutant.* Suspend a tenant with a job enqueued: the job dead-letters on the first attempt with the
reason attached, rather than after exhausting its budget.

*Guard.* The `Record`, plus a fault-injection spec.

*Additive or breaking.* Additive to the exception type, breaking for a host that wrote its own worker.

**BGD-03. Scheduled tick concurrency is derived from the connection ceiling.**

*Statement.* The scheduler's per-tenant fan-out is bounded by a number computed from the isolation
driver's connection ceiling, not configured independently.

*Altitude.* Replaces two numbers that must agree and are configured separately, which is the
condition for them to disagree.

*Mechanism.* Boot-time derivation, `00-foundation.md`'s seventh construct. The scheduler reads the
ceiling rather than taking its own bound.

*Why the pattern becomes inexpressible.* A tick fan-out exceeding the pool is unconfigurable, because
the fan-out is computed from the pool.

*Fail posture.* Fail-closed: the fan-out is capped, and ticks queue rather than opening connections
that will be evicted mid-work.

*Mutant.* Configure a small ceiling and assert the fan-out drops with it.

*Additive or breaking.* Breaking for a host that configured a fan-out.

**BGD-04. The queue stays lazily imported.**

*Statement.* Unchanged from today. `jobs_lazy_import_queue.spec.ts` carries across, and
`12-contracts.md`'s CTR-02 puts sol's own queue contract in front of `bullmq`, so the laziness becomes
structural rather than conventional.

*Altitude.* None. Recorded so no wave proposes eager imports for convenience.

*Mechanism.* See `12-contracts.md`. CTR-02's two-file split makes the adapter the only importer, and ABI-03's
golden scan fails when a `bullmq` identifier reaches a published signature. The existing spec stays as
the direct assertion.

*Why the pattern becomes inexpressible.* After CTR-02 there is no eager import to add, because the
contract module imports nothing and the adapter is loaded through `import()`.

*Fail posture.* See `12-contracts.md`: `TenantQueue` is the one fail-closed contract of the four, and
it fails at the first `dispatch()` rather than at boot.

*Mutant.* Add a top-level `import { Queue } from 'bullmq'` to the contract module: the existing spec
goes red and the golden scan goes red, which is the null-mutant control that both halves work.

*Additive or breaking.* Neither.

## 4. Fix order

BGD-01 with `07-lifecycle.md`'s LIF-03, same edit, same 36 sites.

BGD-02 after BGD-01, because the refusal carries the kind.

BGD-03 independently.

## 5. Acceptance

- Red first: enqueue a job, suspend its tenant, run the job. It completes today, writing to a
  suspended tenant's schema. That is the gap and it is `07-lifecycle.md`'s acceptance test too.
- After BGD-02: the same job dead-letters on the first attempt, with `permanence: 'permanent'` and the
  tenant status in the event.
- `background-floor.mjs` reports 36 of 36 entries declaring a kind.
- A tick fan-out cannot exceed the connection ceiling, asserted by reducing the ceiling and observing
  the fan-out.
- `jobs_lazy_import_queue.spec.ts` passes untouched.

## 6. The honesty bound

- **The 36 and the ten are observed.** The classification into job, command and service is by path
  convention, so a job outside a `jobs` directory is miscounted, and 24 entries classified as
  "service or other" were not individually read.
- **Gap four is a reading with no measurement.** No tick concurrency was compared against any pool
  ceiling, and BGD-03 may be solving a problem that does not occur. It is included because the two numbers
  exist independently, which is the condition, not because a collision was observed.
- **BGD-02's claim about the queue's current retry behaviour is read** from the job base class, not
  observed by watching a job dead-letter.
- Nothing here was verified by planting a mutant.

## 7. Open decisions owned by the user

1. **Does `tenant_exec` declare `accepts` covering every disposition?** `07-lifecycle.md`'s section 7
   recommends yes, so the operator escape hatch is visible in code and countable rather than being an
   exemption in the mechanism. Repeated here because this is the document its readers will find.
2. **Does a permanently refused job go to the dead-letter queue or to a separate lifecycle-refused
   queue?** Recommended: the dead-letter queue with a reason, because a second queue is a second thing
   to monitor and the reason is what an operator filters on.
3. **Should `TenantJob` refuse to be subclassed without an `accepts` declaration?** Recommended: yes,
   as an abstract static, so a job author makes the decision at the point they define the job rather
   than at the point they enter the scope. **Corrected 2026-09-15 by the audit roadmap's step 0c**
   (`AUDIT-2026-09-14.md`, roadmap step 0c; the probe's `c_abstract_static` case): "an abstract
   static" names a spelling TypeScript 5.9.3 does not have. `abstract static accepts` is rejected with
   "'static' modifier cannot be used with 'abstract' modifier", **Observed** at exit code 2, and the
   two spellings a base class can write, `static accepts` with a type and no initializer and
   `declare static accepts`, both compile while a subclass that declares nothing reads `undefined` at
   runtime under a type that says otherwise, **Observed** by the same probe for `plane`, whose
   `accepts` twin is the same construct and was not compiled separately. The static side of a class is
   checked only where the class is passed as a value, so no base class can force a subclass to carry a
   static, and the recommendation stands with its mechanism moved: the refusal is a constraint at the
   site that receives the job class as a value, a generic bound on the registration function,
   `registerJob(InstallTenant)`, whose parameter is `T extends typeof TenantJob & AcceptsDeclared`,
   where `AcceptsDeclared` requires a readonly `accepts` typed as `07-lifecycle.md`'s LIF-03 types the
   argument, a non-empty readonly array over the closed disposition set, or a
   `satisfies readonly AcceptsDeclared[]` over the list of registered jobs, which is the form
   `06-isolation.md`'s ISO-01 now uses for `plane` and `scope`. A job author still makes the decision
   at the point they define the job, because the class does not register without it; what moves is
   where the compiler says so, at the registration line rather than at the class.
