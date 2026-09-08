# 07 Lifecycle: the floor that only one transport stands on

Core has an exhaustive, compile-time-pinned tenant lifecycle classifier. It is one of the best pieces
of code in the package. Three sites read it and all three are HTTP, while thirty-three other entries
into a tenant scope read nothing, and the reason is visible in the classifier's own return type.

This is the critical finding of the core inventory, restated at the level where it can be fixed.

## 1. What already ships

`middleware/tenant_lifecycle_disposition.ts` exports `tenantLifecycleDisposition(t)`, and it is
careful work:

- It takes the **model**, not the status, because soft deletion is an independent axis that outranks
  status. Its docblock explains that a status-only classifier would stop rejecting a
  soft-deleted-but-active tenant, and calls that a real regression.
- Its `default` branch assigns to `never`, so adding a `TenantStatus` without a disposition is a
  **compile error**. This is `00-foundation.md`'s second forcing construct, used correctly.
- It carries a runtime backstop for the case the type cannot cover: the database column is an
  unconstrained string, so legacy data or a rolling deploy can present a value outside the tuple, and
  the backstop fails closed to not-ready rather than throwing.
- `services/doctor/tenant_state_matrix.ts` machine-asserts that every row's disposition equals the
  classifier's, so the doctor and the floor cannot drift.

`TENANT_STATUSES` in `types/contracts.ts` is the closed `as const` array the whole thing keys on.
Nothing in this document changes any of that.

## 2. The gap

**Observed, `_evidence/background-floor.mjs`.** Counting real calls, with docblock mentions excluded:

| | Count |
|---|---|
| Production entries into a tenant scope (`tenancy.run` and `runForRequest`) | **36** |
| Sites reading the lifecycle classifier | **3** |
| Background entries (ace commands, jobs, listeners) opening a scope | **10** |
| Background entries reading the classifier | **0** |

The three readers are `extensions/request.ts:392`, `tenant_guard_middleware.ts:43` and
`universal_middleware.ts:108`. Every one is the HTTP path.

The ten background entries include `tenant_exec.ts:109`, `tenant_gdpr_anonymize.ts:80` and `:101`,
`tenant_job.ts:78`, `packages/crypto`'s rekey and shred commands, and `packages/ai`'s purge command
and two job entries. `tenancy.run` calls `ensureConnected(tenant)`, which resolves the active
isolation driver and calls `driver.connect(tenant)`, so each of these **opens a pool and reads and
writes the schema of a tenant that may be suspended, failed, provisioning or soft-deleted**, with no
check at all.

Two of those ten are worth naming individually. `tenant_gdpr_anonymize` writes to a tenant's schema,
which is the operation you least want running against a tenant whose deletion is in flight.
`tenant_crypto_shred` destroys key material, and shredding for a tenant that is merely suspended
rather than deleted is not recoverable.

### Why nobody added the check, which is the part that matters

The obvious reading is that somebody forgot. It is not what happened, and the classifier says so in
its own signature:

```ts
export type TenantLifecycleDisposition = 'serve' | 'reject-suspended' | 'reject-not-ready'
```

The two rejection members are named after **HTTP outcomes**. The docblock spells them out: 403 for
suspended, decided before the authorizer, and 503 for not-ready, decided after the membership chain.
The type's first line calls it "the request-path lifecycle floor".

A job has no 403. An ace command has no 503. A background caller wanting to use this classifier has to
invent a mapping from a transport vocabulary to its own, in each of ten places, with no guidance about
whether a suspended tenant should dead-letter or retry. The cheapest correct-looking option is to
skip it, and ten authors independently took it.

**So the root is not a missing call. It is that the vocabulary of the control is coupled to one
transport, which made the control unusable from every other one.** That is condition one in
`01-diagnosis.md` in its purest form: the control exists, is correct, is documented, and sits where
the caller cannot use it.

Fixing this by adding ten calls produces an eleventh entry point without one.

## 3. The invariants

**L1. The disposition vocabulary is transport-neutral, and each transport maps it.**

*Statement.* The classifier returns `{ kind: 'serve' } | { kind: 'refuse', permanence: 'permanent' |
'retryable', reason: TenantRefusalReason }`. HTTP maps permanent to 403 and retryable to 503. A job
maps permanent to dead-letter and retryable to its backoff. A command maps permanent to a non-zero
exit and retryable to a distinct one. The mapping tables live with their transports, and there are
three of them instead of one classifier that knows about status codes.

*Altitude.* Replaces ten per-call-site decisions about what a suspended tenant means in a job, and
replaces the future eleventh.

*Mechanism.* An object, not a string union, per `00-foundation.md` section 5: `strict-boolean-expressions`
is not enabled anywhere in this repo, so a union member would let `if (disposition)` compile as
always-true. The object makes a truthiness test a type error at the point of use. Each transport's
map is `Record<(typeof REFUSAL_PERMANENCE)[number], Outcome>` over the closed array, so adding a
permanence is a compile error at all three transports.

*Why the pattern becomes inexpressible.* A background caller can no longer say "this classifier is
about HTTP, it is not for me", because nothing in it mentions a transport. The excuse that produced
the gap has no wording left.

*Fail posture.* Fail-closed. An unrecognised status maps to `refuse` with `retryable`, preserving the
existing runtime backstop's choice, which is right for the same reason it was right before: a
rolling deploy is retryable and a corrupt row is not something to guess about.

*Mutant.* Add a fourth `TenantStatus` and no disposition: compile error in the classifier. Add a
fourth permanence: compile error in all three transport maps. Null mutant: add a status with a
disposition and all three maps unchanged, which must stay green because the permanence set did not
grow.

*Guard.* The existing `tenant_state_matrix` completeness spec, widened to assert the transport maps
are total over the permanence array.

*Additive or breaking.* Breaking. `TenantLifecycleDisposition` is not in the demand set measured in
`03-abi.md`, so no consumer outside sol names it today, and the break is internal.

**L2. Opening a tenant connection requires a disposition, and there is no other way to get one.**

*Statement.* `driver.connect(tenant)` becomes unreachable from outside the isolation module. The
only public way to enter a tenant scope takes a classified tenant, and the classification is
performed by the entry function rather than by its callers.

*Altitude.* This is the invariant. L1 makes the control usable; L2 makes skipping it unspellable.
It replaces every present and future decision to call `tenancy.run` without checking anything.

*Mechanism.* A branded handle. `tenancy.run` classifies the tenant itself and either refuses or mints
an `ActiveTenantScope`, a branded type with a private constructor, which is what `driver.connect`
requires. `00-foundation.md`'s third construct, with the precedent in `sdk/brands.ts`.

*Why the pattern becomes inexpressible.* A caller that wants a connection has to go through the
function that classifies, because the type the driver needs cannot be constructed anywhere else. A
value of the right shape and the wrong provenance does not typecheck.

*Fail posture.* Fail-closed, and this is a real behaviour change with a real cost: **background work
that today runs against a suspended tenant will start refusing.** Section 4 says why that ordering
matters and section 7 says what could break.

*Mutant.* Construct an `ActiveTenantScope` literal and pass it to `driver.connect`: type error. Call
`driver.connect` from a job directly: the symbol is not exported.

*Guard.* A source scan that `driver.connect(` appears in exactly one file outside the isolation
module's own tests, plus the compile-time brand.

*Additive or breaking.* Breaking for any host calling `getActiveDriver().connect(...)` by hand.
`getActiveDriver` has four production consumers in the demand set (`admin`, `ai`, `crypto`,
`websockets`), and `04-crosswalk.md` places it in `/isolation`. Each has to be read.

**L3. An operation that destroys data names the dispositions it accepts.**

*Statement.* Entering a scope for a destructive operation declares its accepted set explicitly, and
the default set excludes everything but `serve`. `tenant_crypto_shred` and `tenant_gdpr_anonymize`
declare that they accept a soft-deleted tenant, because erasure is exactly the operation that must
work on a deleted one, and they declare it in the call rather than in a comment.

*Altitude.* Replaces the assumption that one floor is right for every operation, which is what would
make L2 either too strict for erasure or too loose for everything else.

*Mechanism.* The scope entry takes a required `accepts` argument typed as a non-empty readonly array
over the closed disposition set. There is no default value, so every one of the 36 sites states its
answer.

*Why the pattern becomes inexpressible.* "I did not think about which tenants this should run for"
has no spelling, because the parameter is required. A site that genuinely accepts everything writes
that down and it appears in review.

*Fail posture.* Fail-closed by construction: an empty array is not constructible.

*Mutant.* Remove the `accepts` argument from a call site: compile error. Pass an empty array: type
error on the non-empty constraint.

*Guard.* Compile-time only. A scan additionally reports the count of sites accepting a refused
disposition, so the exceptions stay countable and reviewable rather than growing quietly.

*Additive or breaking.* Breaking at all 36 sites, and that is the deliverable rather than the cost.

**L4. Refusing background work for a lifecycle reason is observable.**

*Statement.* A refusal emits a registered Isthmus event with the tenant, the status, the entry point
and the permanence.

*Altitude.* Replaces silence. Without this, L2 turns a data corruption into a job that quietly does
nothing, which is better and still not operable.

*Mechanism.* A new registry row, `lifecycle.background_refused`, `failMode: 'closed'`,
`severity: 'medium'`, `phase: 'runtime'`, emitted through the single failure function that
`00-foundation.md`'s discipline rule 5 requires.

*Why the pattern becomes inexpressible.* The refusal path goes through the one failure function, so a
new refusal branch cannot be added without an emission.

*Fail posture.* Best-effort emission off the refusal path, never blocking the refusal.

*Mutant.* Add a refusal branch that returns without calling the failure function: the silent-guard
scan goes red.

*Guard.* `check-no-silent-catch.mjs` plus the Isthmus emission matrix spec, and a mutant in the
corpus per discipline rule 8.

*Additive or breaking.* Additive.

## 4. Fix order

L1 before L2, and this ordering is not reversible.

Landing L2 first means the brand exists while the vocabulary is still `reject-suspended` and
`reject-not-ready`, so all ten background sites have to invent a transport mapping in order to
compile, in the same commit, under time pressure. That is precisely the condition that produced the
gap, applied to ten sites at once with a deadline. The mappings would be wrong and they would be
wrong permanently, because nothing afterwards revisits a mapping that compiles.

L3 after L2, because `accepts` is meaningless until the entry function is the only door.

L4 with L2, in the same commit. A fail-closed change that lands without its observability is a change
whose blast radius nobody can measure, and section 7's honesty bound says the radius is not fully
known.

## 5. Acceptance

- Red first: a spec that runs `tenant_gdpr_anonymize` against a `suspended` tenant and asserts it
  currently succeeds. That spec is the gap, it goes green today, and L2 turns it red, at which point
  it is rewritten to assert the refusal and the emission.
- `background-floor.mjs`, promoted into `npm run check`, reports zero scope entries that do not pass
  through the classifier. Today it reports 33 of 36.
- The three transport maps are total over `REFUSAL_PERMANENCE`, asserted by a spec that fails when a
  member is added to the array without an entry.
- A driver `connect` call from outside the isolation module does not compile. Verified by a spec that
  attempts it, in the compile-failure style the repo already uses for the plugin surface.
- In the fault-injection tier: a tenant transitioned to `suspended` while a job is enqueued produces
  a `lifecycle.background_refused` event and a dead-lettered job, not a partial write.

## 6. The honesty bound

- **The 36 and the 3 are observed.** The classification of each site as background or HTTP is by
  path convention (`/jobs/`, `/commands/`, `/middleware/`), so a job that lives outside a `jobs`
  directory is miscounted. Twenty-four sites fall into "service or other" and were not individually
  read.
- **The claim that ten authors each chose to skip the classifier is an inference**, not an
  observation. What is observed is that the classifier's vocabulary is HTTP-shaped and that no
  background site calls it. The causal story is the most economical explanation and it is a story.
- **Nothing here was verified by planting a mutant.** The claim that adding a `TenantStatus` produces
  a compile error today is read from the `never` assignment, not observed by adding one.
- **The blast radius of L2 is not fully known.** Thirty-six sites is the count inside this monorepo.
  A host application calling `tenancy.run` directly is outside it, and nothing is published yet, so
  today that is the whole world and it stops being true when sol ships.
- This document does not address what happens to work **already in flight** when a tenant is
  suspended mid-operation. L2 guards entry, not continuation. `08-scope.md` owns that and it is a
  separate and harder problem.

## 7. Open decisions owned by the user

1. **Does a `provisioning` tenant accept background work?** Recommended: no by default, with
   `accepts` available for the provisioning jobs themselves, which are the one class that must run
   against a tenant in that state. The alternative, allowing it by default, means the provisioning
   race is reachable from every job rather than from the three that need it.
2. **What does a refused job do: dead-letter, or retry with backoff?** Recommended: permanence
   decides, which is what L1 exists to express. A suspended tenant is permanent for the job's
   lifetime and dead-letters; a provisioning one is retryable. The risk is a job that dead-letters
   because a tenant was suspended for an hour, and the mitigation is that `refuse` carries the reason
   so an operator can requeue by reason.
3. **Is `tenant_exec` allowed to bypass the floor entirely?** It is the operator's escape hatch and
   the argument for letting it through is strong. Recommended: it declares `accepts` covering
   everything, so the bypass is visible in the code and countable by the scan in L3, rather than
   being an exemption in the mechanism.
