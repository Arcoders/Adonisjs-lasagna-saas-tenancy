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

*Statement.* **There is no independently configured tick fan-out, and the bulk paths that do open
per-tenant connections take their width from the connection ceiling rather than from a second
number.** `TenantSchedule` declares no width, the tick's fan-out is serial and dispatch-only, and
`resolveOperationalConnectionBudget` reaches the ceiling through `connectionCeiling()`.

**THE SENTENCE THIS REPLACES NAMED A SUBJECT THAT DOES NOT EXIST**, which is why the statement moved
and no code did. It read that "the scheduler's per-tenant fan-out is bounded by a number computed
from the isolation driver's connection ceiling, not configured independently", and measured on
2026-12-05 the scheduler has no such number and opens no such connection. `TenantSchedule` declares
nine fields and not one of them is a width, so there is nothing to configure independently and the
two-numbers-that-must-agree condition cannot arise. `TenantSchedulerService.runTick` fans out
through `repo.each`, awaiting each callback, so its width is ONE, and each iteration calls
`queue.dispatch`, which enqueues: the per-tenant database connection is opened later by whichever
worker claims the job, under the host's own `queue:work` concurrency, which is not sol's number to
derive. Section 6 was right to record that this invariant "may be solving a problem that does not
occur"; what it could not know is that the problem has no subject rather than a low frequency.

*Altitude.* Replaces two numbers that must agree and are configured separately, which is the
condition for them to disagree.

*Mechanism.* The absence of a width on the schedule type, plus the boot-time derivation
`00-foundation.md`'s seventh construct asks for, which already exists for the paths that do open
connections: `isolation/unpublished/operational_budget.ts` clamps the configured budget through
`connectionCeiling()` and not off `maxTenantConnectionsHardCeiling`, so the clamp follows the one
answer the process has about its ceiling rather than becoming a second opinion.

*Why the pattern becomes inexpressible.* A tick fan-out exceeding the pool is unconfigurable,
because there is no fan-out to configure and the tick opens no connection.

*Fail posture.* Fail-closed, and the fail-closed thing is not this invariant's: `connect()` refuses
with `TenantConnectionLimitException` at the absolute ceiling whoever asks, which is what actually
bounds every bulk path. The budget above is a politeness bound on burst width, held per permit
holder, and its module says so in those words.

*Mutant.* Add a `concurrency` field to `TenantSchedule` and assert the guard goes red; and put a
connection-opening call inside `runTick`, which is the edit that would make this invariant have a
subject again.

*Guard.* `scripts/check-tick-fanout-derived.mjs`. Rule 1 refuses a width on the schedule type over
seven spellings, rule 2 refuses a connection-opening call inside `runTick` while requiring that it
still dispatches, rule 3 holds every call site of the operational budget as a declared row carrying
its CONSUMPTION SHAPE in both directions, and rule 4 holds the clamp's indirection through
`connectionCeiling()`.

*Additive or breaking.* **Neither, which inverts the verdict this field carried.** It read "breaking
for a host that configured a fan-out", and no host can have configured one: the field has never
existed on `TenantSchedule`, so the breaking change this field priced has no population.

*What landing it measured, 2026-12-05, and it is a claim rather than a defect.* Rule 3 exists
because the semaphore's own comment was false. It said the bulk paths' combined open connections
"can never exceed the operational budget, even when a caller fans work out without its own clamp",
and named three paths. There are three CONSUMPTION SHAPES over four call sites and only one is the
process-wide bound: `tenant_migration_runner.ts` takes a permit; `warm_pool_service.ts` reads the
NUMBER and uses it as a local `mapWithConcurrency` width, taking no permit; and
`run_tenant_migrations.ts` and `tenant_heal.ts` clamp an operator's `--concurrency` flag into
`[1, budget]`, whose units then take permits anyway and so compose with the first. Two permit-less
fan-outs hold twice the budget between them, which is exactly the case that sentence said could not
arise. The third name on its list was not a third path at all: a satellite's per-tenant migration
directories are handed to the SAME runner by `commands/tenant_migrate.ts`. **The repair is the
module saying what it holds**, because the absolute bound that does hold for all three is
`connect()`'s ceiling check, and an honest weak mechanism is usable where a dishonest strong one is
how the old corpus got here. In practice the two do not overlap, since warming is awaited in a
`starting` hook before the server listens while a bulk migration runs from a command, and that is
an argument about today's call sites which is now written down rather than asserted away.

**BGD-04. The queue stays lazily imported.**

*Statement.* Unchanged from today, and measured true on 2026-12-05: `bullmq` is named by exactly one
module, `adapters/queue_bullmq.ts`, its top-level import is `import type`, which the compiler
erases, and the constructor is reached through a memoized
`import('bullmq').then((m) => m.Queue ?? null).catch(() => null)`. `12-contracts.md`'s CTR-02 puts
sol's own queue contract in front of the library, so the laziness is structural rather than
conventional.

**WHAT THIS STATEMENT USED TO REST ON DOES NOT EXIST.** It said `jobs_lazy_import_queue.spec.ts`
"carries across", and the `Mechanism` field below said that spec "stays as the direct assertion".
**There is no such file anywhere in this tree and it was never carried**, which is the second time in
wave 9 that a block rested on a named spec that is not here, HLT-01's being the first. A deferral may
defer a mechanism; it cannot defer to a witness that does not exist, so the direct assertion is now a
scan.

*Altitude.* None. Recorded so no wave proposes eager imports for convenience.

*Mechanism.* See `12-contracts.md`. CTR-02's two-file split makes the adapter the only importer, and
ABI-03's golden scan fails when a `bullmq` identifier reaches a published signature.

*Why the pattern becomes inexpressible.* After CTR-02 there is no eager import to add, because the
contract module imports nothing and the adapter is loaded through `import()`.

*Fail posture.* See `12-contracts.md`: `TenantQueue` is the one fail-closed contract of the four, and
it fails at the first `dispatch()` rather than at boot.

*Mutant.* Add a top-level `import { Queue } from 'bullmq'` to the contract module: the golden scan
goes red and so does the guard below, which is the null-mutant control that both halves work. And
the cheaper one, which is the edit a reviewer actually makes: drop the word `type` from the
adapter's own import, one token, which compiles and ships and turns a missing optional peer from a
refusal at the first `dispatch()` into a failure at import.

*Guard.* `scripts/check-queue-stays-lazy.mjs`, because the spec this block named does not exist.
One module names the library, every top-level `from 'bullmq'` is an `import type`, a dynamic
`import('bullmq')` is present so the rule cannot pass over an adapter that stopped reaching the
library at all, and the contract module's import graph is EMPTY, which is what lets a host
typecheck against the queue with no peer installed. **Its subject is the bare SPECIFIER and not the
string**, which the real package refuted on the first run: `observability/queue.ts` imports
`'../adapters/queue_bullmq.js'`, sol's own module, whose filename contains the library's name, so a
substring test reported the one legitimate consumer of the adapter as a second importer of the
peer. That is the spelling-instead-of-a-rule class the AI rebuild's tools rail measured in two
guards of its own, reached from the direction where the spelling is a path.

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
  **MEASURED ON 2026-12-05 AND THE HEDGE WAS TOO GENEROUS TO ITSELF: the two numbers do not exist.**
  `TenantSchedule` declares no width, so there is no tick concurrency to compare against anything,
  and `runTick` is serial and dispatch-only, so it holds no connection to compare. What the
  measurement did find is a different gap one layer down, in the operational budget's own claim
  about itself, and BGD-03's closing paragraph carries it.
- **BGD-02's claim about the queue's current retry behaviour is read** from the job base class, not
  observed by watching a job dead-letter.
  **AND THE CLAIM UNDER IT WAS REFUTED ON 2026-12-05**: permanence does not come from the code, so
  the construct that reading was in service of cannot exist. BGD-02's own block carries the six
  assignments and the one code they share. The retry behaviour is now observed, by a case in
  `behavior_lifecycle_door.spec.ts` that a mutant is watched failing against.
- Nothing here was verified by planting a mutant. **That is no longer true of the four invariants
  above**: BGD-01 and BGD-02 landed with eleven mutants over two campaigns on 2026-12-05, and
  BGD-03 and BGD-04 with their own. It is left in place because it is what this document knew when
  it was written, and because the four paragraphs it governs were right to say so.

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
