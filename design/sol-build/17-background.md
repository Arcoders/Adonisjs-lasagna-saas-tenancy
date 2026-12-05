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

*Guard.* `scripts/check-entry-kind-reaches-sinks.mjs` for the three sinks and the derived
vocabulary, plus `tests/@guarantees/behavior/unit/entry_kind_sinks.spec.ts` for the refusal event
over all four kinds. **The division between them is forced and is written out in both files rather
than implied.** The compiler holds the mechanism above, a required field over a closed array, and
neither control duplicates it; what neither the compiler nor the suite can see is a sink that stops
READING the field, because all three sinks are plain object literals and deleting a key from one is
a clean compile. The spec reaches the refusal event, which needs no connection. It cannot reach the
span or the log bindings: both are inside `runWithTenant`, which opens a tenant connection and needs
a booted application, so the scan reads those two literals statically. **A first draft of the spec
asserted the span by calling `tracer.withSpan` with the attributes written out in the test, and that
witness was inert**: it asserted that the tracer publishes what it is handed and would have stayed
green with the attribute deleted from the real call site, which is the one thing it existed to
catch.

*Additive or breaking.* Breaking at all 36 entries. They are being touched by
`07-lifecycle.md`'s LIF-03 anyway, so this lands in the same edit.

*What landing it measured, 2026-12-05.* **Two of the three sinks already carried the kind and the
third had never carried it**, which is this wave's pattern rather than this invariant's accident:
LIF-02 and LIF-04 needed `entry` in the refusal event's metadata and in the log bindings, so both
landed in wave 3 with no BGD row claiming them. The SPAN did not, with `options.entry` sitting two
statements below the `withSpan` call, so a trace said which tenant was active and not which of the
four doors opened it. The one sink an operator reaches for first was the one carrying the defect
this invariant names, and the whole code change is one attribute.

**BGD-02. A job's refusal carries its permanence, and the queue reads it.**

*Statement.* A job that refuses for a lifecycle reason throws a typed refusal carrying its
permanence as a field, and the worker's retry decision reads that field through a total `Record`
rather than counting attempts. **The permanence vocabulary is `REFUSAL_PERMANENCE`, published from
`/types`, and there is exactly one of it in the package.** The permanence is derived from the
TENANT'S STATE and not from the error code.

**THE SENTENCE THIS REPLACES SPECIFIED `SOL_ERROR_META[code].permanence` AND A SECOND ARRAY CALLED
`ERROR_PERMANENCE`, AND BOTH WERE REFUTED BY MEASUREMENT ON 2026-12-05**, which is why the statement
moved rather than the code. A lifecycle refusal's permanence is not a property of its code:
`middleware/unpublished/tenant_lifecycle_disposition.ts` assigns it six times from the tenant's
state, and **all six carry the same code**, `E_TENANT_LIFECYCLE_REFUSED`. `soft-deleted`,
`suspended` and `deleted-status` are permanent; `provisioning`, `failed` and `unrecognised-status`
are retryable. So a per-code table has one answer to give and is wrong in both directions whichever
it gives: it dead-letters a provisioning tenant's job, which is a race that resolves itself in
seconds, or it retries a suspended tenant's job for ever, which is a host configuration problem an
operator has to be shown. The second array was refuted on its own terms as well, and the arithmetic
is short: `REFUSAL_PERMANENCE` already exists with the same two members, is published, and is the
key of three total `Record`s, so `ERROR_PERMANENCE` would be the second copy of the axis that this
very statement forbids in words, while `error_codes.ts` cannot import the existing one without
giving up the empty import graph `12-contracts.md`'s CTR-07 requires of it. The two requirements
cannot both be met by a new array, and CTR-07's own fallback, "ship the array alone", is therefore
the permanent outcome rather than a scheduling one.

*Altitude.* Replaces the queue's uniform retry policy applied to three different failure classes.

*Mechanism.* A typed exception carrying `permanence` as a readonly field with no setter, plus a total
`Record<RefusalPermanence, JobRefusalOutcome>` in the worker's retry decision, so a third permanence
is a compile error at every transport rather than a silently missing branch at the one nobody was
looking at. The one-vocabulary half cannot be a type, because the thing to prevent is a SECOND
DECLARATION and no type refuses one, so it is a scan.

*Why the pattern becomes inexpressible.* A permanent refusal cannot consume a retry budget, because
the retry decision reads a field rather than a counter.

*Fail posture.* Fail-closed on the refusal itself, and the retry decision is fail-safe: an
unrecognised error keeps today's behaviour, which is retry with backoff, because changing the
default for unknown errors is a separate decision this invariant should not smuggle in.

*Mutant.* Suspend a tenant with a job enqueued: the job dead-letters on the first attempt with the
reason attached, rather than after exhausting its budget. **And the mutant that measures the
refutation**, which is the one the campaign leads with: flip `provisioning` to permanent, the
collapse a per-code table forces, and watch the case that asserts a provisioning refusal is
retryable go red.

*Guard.* The three total `Record`s, held by the compiler, plus
`scripts/check-one-permanence-vocabulary.mjs` for the half the compiler cannot hold and
`tests/@guarantees/behavior/unit/behavior_lifecycle_door.spec.ts`'s permanence cases for the
behaviour. **The scan's subject is an ABSENCE, which is the shape that rots quietly**: that there is
one `as const` array over the axis and it is in its published home, that `ERROR_PERMANENCE` is
declared nowhere, that no `SOL_ERROR_META` exists, and that the transports keying on
`RefusalPermanence` meet a floor held in BOTH directions, so one that stops reading the axis is red
and a new one raises the floor in the same diff. A later wave reading only the first version of this
block would write `ERROR_PERMANENCE` in good faith, and the gate is what makes that go red with the
measurement attached rather than landing a second copy of a two-member vocabulary that breaks
nothing on the day it lands. If a wave wants a per-code table deliberately, rule 3 is the place that
says so out loud rather than the place to delete quietly.

*Additive or breaking.* **Neither, which inverts the verdict this field carried.** It read "additive
to the exception type, breaking for a host that wrote its own worker", and both halves assumed a
construct that is not being built: nothing is added to the exception type, because
`TenantLifecycleRefusedException` has carried `permanence` and `reason` as readonly fields since
LIF-02, and no host worker breaks, because no signature moves. What lands is a scan over an absence
and a correction to this block.

*What landing it measured, 2026-12-05.* The paragraph in `exceptions/error_codes.ts` that justified
shipping the array alone said the reader "was wave 8's and is not in this tree", and **both halves
were wrong**: the retry decision belongs to this document, which is wave NINE, and the reader was
already in the tree and always had been, `jobs/unpublished/job_refusal.ts`'s `JOB_REFUSAL` read at
`tenant_job.ts:90` under LIF-02. So the edit that paragraph was waiting for had already happened,
under another invariant's name, and the wave it blamed does not own it. Two stale facts in the one
sentence that justified an absence is the cheapest possible instance of what `CLAUDE.md`'s opening
section is about, and the fix is that the absence now has a gate instead of a paragraph.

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
