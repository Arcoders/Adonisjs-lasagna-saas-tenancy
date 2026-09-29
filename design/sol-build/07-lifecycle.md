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

### The second gap: erasure reports a fact nobody measured

The floor decides who may enter a tenant's scope. Erasure is the operation that leaves it, and three
demands in the ledger say the same thing about it: the report is missing the facts that make it
worth reading.

`events/tenant_deleted.ts:12-16` carries only `tenant`. It is dispatched after
`driver.destroy(tenant)` at `commands/destroy_tenant.ts:66` then `:90`, at
`commands/tenant_purge_expired.ts:94` then `:98` and at `jobs/uninstall_tenant.ts:42` then `:52`,
and it is dispatched with no drop at all on the `--keep-schema` branch at `destroy_tenant.ts:58-61`
then `:90` again. That is three dispatch call sites carrying four paths, and all four are the same
payload, so a subscriber cannot tell a dropped schema from one that is still there, and
`packages/ai`'s listener resolves the ambiguity by assuming, in prose, at
`services/ai_compliance_service.ts:279-283`. A subscriber that assumes the drop over a schema that
survived is a cross-tenant read waiting for the next tenant to take that id.

Nothing carries a satellite's answer back the other way either. `destroy_tenant.ts:90` awaits the
dispatch and `:98` logs success whatever the listeners did, so a failed `backoffice.ai_action_ledger`
delete cannot change the command's exit code and the operator is told the erasure worked.
`commands/tenant_gdpr_anonymize.ts:43-47` routes erasure through the single host function
`config.compliance.anonymize` at `types/config.ts:82-86` and has no satellite store registry to
route anything through. The same silence reaches the job at `jobs/uninstall_tenant.ts:42`, which has
no exit code for an outcome to be a function of, and that is this section's finding about the
lifecycle floor arriving a second time on a different surface.

And the lookup that starts an erasure answers the wrong question by default:
`types/contracts.ts:106-107` leaves `includeDeleted` optional on both `findById` and
`findByIdOrFail`, so `findByIdOrFail(id)` resolves live tenants only, which is the population an
erasure command least often means. Core's own `commands/destroy_tenant.ts:36` calls it with no flag.

**Read, not observed, and not re-measurable from here.** These are the demand ledger's anchors
re-read. The files they name are in the monorepo sol replaces and are not present in this
repository, so no scan of them can be run from this tree. Section 6 records that.

## 3. The invariants

**LIF-01. The disposition vocabulary is transport-neutral, and each transport maps it.**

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

**LIF-02. Opening a tenant connection requires a disposition, and there is no other way to get one.**

*Statement.* `driver.connect(tenant)` becomes unreachable from outside the isolation module. The
only public way to enter a tenant scope takes a classified tenant, and the classification is
performed by the entry function rather than by its callers.
**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, findings 2 and 5, section N): the
brand is not a token that proves classification happened and nothing more. `ActiveTenantScope` carries
the tenant id, the disposition that admitted it (LIF-01), the entry kind (`08-scope.md`'s SCP-03) and
the horizon (SCP-01), and it is the `AsyncLocalStorage` store itself, so the adapter reads the scope
back per query rather than a tenant id string, `forTenant` takes it, and `scope.transaction` (SCP-04)
mints from it. One object carries every tenant fact, which is what makes the three handles the audit
found, the scope, the connection and the transaction, one.

*Altitude.* This is the invariant. LIF-01 makes the control usable; LIF-02 makes skipping it unspellable.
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

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`).
`ActiveTenantScope` carries a fifth fact, a required `actor` of type `ScopeActor`,
`{ kind: 'tenant' } | { kind: 'platform'; session: PlatformSession }`, published from `/types`: whether
the scope is the tenant's own work, a request the tenant's user made or a job the tenant's data enqueued,
or an entry by a platform principal through `08-scope.md`'s SCP-05 `enterTenant`. The validated report
proposed an `OperatorOnTenantScope` beside the tenant scope; the review took its substance as a member of
the one scope object instead, because a second scope type is the second handle section N of
`AUDIT-2026-09-14.md` argued the design out of, and because the classifier, the horizon, the entry kind
and the transaction mint must be the same for both. The actor reaches the refusal event of LIF-04, the
audit rows written inside the scope, and the request-path rule SCP-05 adds to the context seal.
**Observed** by the review's type probe (`_evidence/review-2026-09-16/types/`): a platform actor without
its session does not type, a literal scope does not type, and a `Record` over the actor kinds stops
compiling when a third kind is added, which is how a future actor, an impersonator for instance, arrives
at every consumer that must answer for it. The constructor that sets the actor is the same private one,
reached through `tenancy.run` and `tenancy.runForRequest` for the tenant and through `enterTenant` for a
platform principal, and nowhere else. A scope whose actor is a platform session expires at the earlier
of SCP-01's horizon and the session's own expiry, and the adapter asks the session ledger before each
statement in such a scope whether the session is still open, because the engine check SCP-05's session
relies on reaches the shared plane and not a tenant's schema; the price is one round trip per statement
in an operator's scope, which is rare and short by construction. What the actor cannot tell apart is an
operator's code that entered through `tenancy.run` in a job or a command rather than through
`enterTenant`: that scope says `tenant`, which is SCP-05's fifth honest limit, and sol's own operator
command, `tenant_exec`, enters through a ledgered system session for that reason. Widened the same day
after the review's panel.

**LIF-03. An operation that destroys data names the dispositions it accepts.**

*Statement.* Entering a scope for a destructive operation declares its accepted set explicitly, and
the default set excludes everything but `serve`. `tenant_crypto_shred` and `tenant_gdpr_anonymize`
declare that they accept a soft-deleted tenant, because erasure is exactly the operation that must
work on a deleted one, and they declare it in the call rather than in a comment.

*Altitude.* Replaces the assumption that one floor is right for every operation, which is what would
make LIF-02 either too strict for erasure or too loose for everything else.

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

**LIF-04. Refusing background work for a lifecycle reason is observable.**

*Statement.* A refusal emits a registered Isthmus event with the tenant, the status, the entry point
and the permanence.

*Altitude.* Replaces silence. Without this, LIF-02 turns a data corruption into a job that quietly does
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

**LIF-05. Erasure speaks one outcome vocabulary, and a store nobody touched is a value in it.**

*Statement.* Sol publishes the closed array `ERASURE_OUTCOME_KINDS = ['erased', 'retained',
'failed'] as const` and the result object over it:

```ts
export type ErasureOutcome =
  | { readonly kind: 'erased'; readonly rows: number | 'not-counted' }
  | { readonly kind: 'retained'; readonly why: ErasureRetentionReason }
  | { readonly kind: 'failed'; readonly why: ErasureFailureReason; readonly detail: string }
```

Both reason vocabularies are closed arrays and every member has a stated constructor, because a
member nothing constructs is a row the pinning spec protects forever while no production path ever
produces it:

```ts
export const ERASURE_RETENTION_REASONS = [
  'operator-requested',   // the operator asked, through LIF-06's settle call
  'precondition-failed',  // an upstream store the participant declared it needs did not erase
  'out-of-scope',         // this store holds nothing for this target, decided by the participant
  'not-reported',         // LIF-07's runner filled a row the participant did not answer for
] as const

export const ERASURE_FAILURE_REASONS = [
  'threw',        // the participant's erase rejected; LIF-07's runner constructs it
  'timed-out',    // LIF-07's per-participant deadline elapsed
  'target-gone',  // the substrate was already destroyed, which is G5's absorbed residue
] as const
```

The vocabulary carries one more axis, because the exit code cannot be derived from the kinds alone.
`ERASURE_VERDICTS = ['complete', 'incomplete', 'refused'] as const` is the transport-neutral verdict
of a whole run, and `RETENTION_COMPLETENESS` is a `Record` over `ERASURE_RETENTION_REASONS` into the
closed pair `ERASURE_COMPLETENESS = ['expected', 'shortfall'] as const`, saying for each reason
whether a run carrying it is still a complete run. `operator-requested` and `out-of-scope` are
`expected`; `precondition-failed` and `not-reported` are `shortfall`. This is the same move `LIF-01`
makes for the lifecycle floor and it is made here for the same reason: the outcome of a run has to
be statable without knowing which transport is asking.

Every erasure fact in sol is stated in this type: the schema's fate in `LIF-06`, each participant
store's row in `LIF-07`, and the summary the command prints. Core today states the same facts three
different ways, and two of the three are the absence of a statement:
`events/tenant_deleted.ts:12-16` carries only `tenant`, `commands/destroy_tenant.ts:98` logs success
whatever happened above it, and a satellite's own summary shape never leaves the satellite. The
`retained` member is the same judgement the AI bundle's `PurgeStepStatus` spells `skipped`, named
for what it says about the data rather than about the runner, so a satellite maps its rows onto this
type without inventing a second vocabulary.

*Altitude.* Replaces the per-command decision about how to report an erasure, which is currently
taken three times inside core (`destroy_tenant`, `tenant_purge_expired`, `uninstall_tenant`) and
once more inside every satellite that erases anything. The alternative altitude is a boolean per
call site, which is the shape that produced all three demands.

*Mechanism.* `00-foundation.md`'s fourth construct, a result object rather than a string union,
because a union member would let `if (outcome)` compile as always-true: section 5 of that document
records that no `strict-boolean-expressions` rule exists anywhere in the eslint config. Consumers
discriminate through a closed `switch` plus `assertNever`, the second construct, and every reporter
that has to answer for all three kinds keys a `Record<(typeof ERASURE_OUTCOME_KINDS)[number], V>`,
the first. `RETENTION_COMPLETENESS` is the first construct again, over the reason array, so a reason
added later cannot reach the verdict through an untouched default. The reason vocabularies are open
outward and closed inward per discipline rule 12, so a host may read a reason sol has not shipped
while sol's own totality checks key on the array.

*Why the pattern becomes inexpressible.* "This store produced no answer" has no spelling, because
the only values of the type carry a kind and the only way to get a value is to construct one.
Absence is not a member, and `retained` and `failed` are separate members precisely so that a
deliberate retention and a failed attempt cannot arrive as the same answer, which is inert guard
form three avoided on purpose rather than by luck. **What is not forced, in these words:** a caller
can still write `if (outcome)` or `if (outcome.kind)`, and with no `strict-boolean-expressions` rule
both compile and both are silently always-true. What the object buys over a union is narrower than
it sounds and it is still the thing that matters here: `outcome === 'erased'` is a no-overlap type
error, so the migration away from today's booleans cannot land as a string comparison that never
matches, and the kind is unavoidable at the `switch`. The always-true spelling is caught by the
`assertNever` switch and by the scan below, not by the compiler.

*Fail posture.* The vocabulary itself has no posture on erasure and says so: `LIF-07` owns whether a
failed participant stops the run. What it fixes is the record, which is fail-loud. The only way to
report nothing about a store is to report `retained` with `not-reported`, and that reason exists so
a reporting gap is a countable value rather than a shorter list.

*Mutant.* Add a fourth kind to `ERASURE_OUTCOME_KINDS` and leave the reporters alone: compile error
at every `Record` and every `assertNever`. Add a fifth member to `ERASURE_RETENTION_REASONS`, which
is the direction this vocabulary actually grows, and `RETENTION_COMPLETENESS` stops compiling, so
the verdict cannot silently inherit a class nobody chose. Drop `'not-reported'` from the reason
array and `LIF-07`'s runner stops compiling, because that is the value it fills an unanswered row with.
Null mutant: reorder the members of the arrays and rename a local, which must stay green because
nothing keys on order.

*Guard.* The compiler for totality, plus an architectural spec pinning the membership of all four
closed arrays so a member cannot be removed to make a failing `Record` compile again. That spec is
the answer to the obvious escape, which is deleting the awkward member rather than handling it.
Beside it, a source scan reporting truthiness tests on a value of type `ErasureOutcome`, which is a
count for review rather than a pass or a fail, because the compiler cannot see that spelling.

*Additive or breaking.* Additive. Eleven new names on `/types`, none of which core publishes today:
four closed arrays (`ERASURE_OUTCOME_KINDS`, `ERASURE_RETENTION_REASONS`, `ERASURE_FAILURE_REASONS`,
`ERASURE_VERDICTS`), the `ERASURE_COMPLETENESS` pair, five open types (`ErasureOutcomeKind`,
`ErasureRetentionReason`, `ErasureFailureReason`, `ErasureVerdict`, `ErasureOutcome`) and the one
classification table `RETENTION_COMPLETENESS`. `04-crosswalk.md` gains eleven rows and loses none.

**LIF-06. `TenantDeleted` carries the schema's fate, minted by the call that decided it.**

*Statement.* The isolation module gains one entry that owns both possible fates of a schema:
`settleSchema(tenant, plan)`, where `plan` is either a drop or a retention carrying a member of
`ERASURE_RETENTION_REASONS`, and which returns a `SchemaFate`. A `SchemaFate` is an `ErasureOutcome`
from `LIF-05` branded with that module's private constructor: `erased` with `rows: 'not-counted'`,
because `DROP SCHEMA` returns no row count and inventing one would be the same defect at a smaller
scale; `retained` with the reason the caller passed; and `failed` when the drop was attempted and
did not complete. The command does not branch on the retention flag and then dispatch: it passes the
operator's answer into `settleSchema` and receives the fate, so the decision and the minting are one
call. The event payload becomes `{ tenant, schema: SchemaFate, report: ErasureReport }`, with
`schema` required, so there is no spelling for dispatching the event without answering. `LIF-07` says
where both fields come from and there is exactly one place. Core today dispatches `TenantDeleted`
after `driver.destroy(tenant)` at `commands/destroy_tenant.ts:66` then `:90`, at
`commands/tenant_purge_expired.ts:94` then `:98` and at `jobs/uninstall_tenant.ts:42` then `:52`,
and dispatches it with no drop at all on the `--keep-schema` branch at `destroy_tenant.ts:58-61`
then `:90` again. That is three dispatch call sites carrying four paths, and the four are
indistinguishable to a subscriber.

*Altitude.* Replaces the assumption at every subscriber, present and future, rather than the one
subscriber that currently writes the assumption down. `packages/ai`'s listener states it in prose at
`services/ai_compliance_service.ts:279-283`, and prose is not a control, which is discipline rule
10. Correcting that file corrects one reader of a payload that keeps arriving to the others.

*Mechanism.* `00-foundation.md`'s third construct, a branded type with a private constructor, whose
precedent is `sdk/brands.ts`. A `SchemaFate` exists only as the return value of `settleSchema`, and
`settleSchema` is the only function in the package that drops a schema, so the fate cannot be minted
on a path that did neither. It is combined with `LIF-05`'s result object, so the payload carries a kind
rather than a boolean, and with a required field, so `exactOptionalPropertyTypes` has nothing to be
lenient about because there is no optional field to pass `undefined` to. The reason a retention
carries travels as an argument into the mint rather than as a literal chosen beside it, and that is
what makes the title true: a brand on its own certifies which module produced a value and nothing
more, so it is `settleSchema` owning both arms that makes the producing module also the deciding
one. An earlier form of this invariant exported a decline constructor for the command's retention
branch to call, and anything that can call such a constructor can mint a `retained` fate on a path
that did attempt the drop, so only the drop arm would have been unforgeable.

*Why the pattern becomes inexpressible.* A command cannot fabricate the fate, because the brand does
not typecheck outside the isolation module, and it cannot omit it, because the field is required.
There is no branch in a command that reaches a dispatch with a fate the command chose, because the
only producer is the call that does the work. **Honest limit, in these words:** sol makes the fact
present, unforgeable and impossible to omit. It cannot make a subscriber read it. A listener that
ignores `schema` and assumes the drop is still writable, and the scan below covers the packages that
ship beside sol rather than a host's application code.

*Fail posture.* Fail-closed on the unknown case. A drop that threw yields `failed`, never `erased`,
so a subscriber that treats the tenant's data as gone is doing so against a value it had to read.
The event is still dispatched, because a tenant deletion that produces no event is worse than one
that produces an honest one.

*Mutant.* Run `tenant:destroy --retain-schema=operator-requested` and assert the payload reads
`retained` with `operator-requested`, not `erased`. Construct a `SchemaFate` literal in a command and
pass it to the dispatch: type error on the brand. Make the drop throw and assert the payload reads
`failed` and that the event is still dispatched. Null mutant: rename the local holding the fate and
reorder the payload's fields, which must stay green.

*Guard.* The brand is the mechanism. Beside it, `check-tenant-deleted-single-dispatch.mjs` asserts
the event is dispatched from exactly one module, which is `LIF-07`'s runner, and an in-repo scan reports
every `TenantDeleted` subscriber that never reads `schema` as a count review can watch, rather than
as a pass or a fail. A mutant in the corpus per discipline rule 8.

*What production path enters this state.* The `retained` member is reachable on the day it ships:
the retention flag is a real branch with a real caller, and the ledger records the consequence, which
is that a tenant's embeddings survive an erasure reported as successful for the whole
`softDelete.retentionDays` window, default 30 at `types/config.ts:612-619`. The `failed` member is
reachable whenever the drop throws, which is a database condition rather than a code path, and it is
the member with no observed occurrence: reachable in principle and unmeasured here.

*Additive or breaking.* **Breaking** for any subscriber that destructures the payload exhaustively or
constructs the event in a test, and additive in shape, since it adds two required readonly fields and
removes nothing. `CROSSWALK.md` puts `TenantDeleted` on `/events` at five import sites across four
packages (`admin`, `ai`, `examples/api`, `websockets`), so the break is a crosswalk row with named
packages rather than an unknown. Its `Sites` column counts imports and not packages, which is why
the two numbers differ.

**LIF-07. Erasure is one run over a declared participant set, and the verdict is a function of it.**

*Statement.* Sol publishes an erasure participant registry beside `HookRegistry` and
`ComplianceReportService`, the two seams the ledger's row 42 names as already taking satellite
registrations. A participant registers an id and its store ids as a closed tuple, and its `erase`
returns a record keyed on those ids qualified by its own, so two satellites that both call a store
`audit` occupy two rows rather than one:

```ts
export function registerErasureParticipant<
  const I extends ParticipantId,
  const S extends readonly ErasureStoreId[],
>(participant: {
  readonly id: I
  readonly stores: S
  erase(target: ErasureTarget, ctx: ErasureContext): Promise<Record<`${I}:${S[number]}`, ErasureOutcome>>
}): void
```

The `const` type parameters are load-bearing and the design states so rather than leaving it to the
implementer: without them, or without an `as const` at the registration, `S` widens to
`ErasureStoreId[]`, the template literal key collapses to `string`, and the record degrades to
`Record<string, ErasureOutcome>`, which forces nothing at all. An earlier form of this block wrote
the key set as `Record<(typeof stores)[number], ErasureOutcome>` inside the registration literal,
which does not resolve: TypeScript has no sibling-property reference, so `stores` there binds to
nothing in the enclosing scope. Registration is fail-closed at boot per discipline rules 4 and 5: a
duplicate participant id, a `stores` tuple that is empty or carries a repeat, or an `erase` that is
not a function, fails the whole boot through the one failure function rather than skipping the bad
row. That is `buildMigrationAliasMap`'s posture, which `00-foundation.md` section 3 names as the
shape sol generalises, applied to a second registry.

`runErasure(target, plan)` is the single function every erasure path enters, and there are four:
`tenant:destroy`, `tenant:gdpr:anonymize`, `tenant:purge-expired` and the `uninstall_tenant` job. It
opens its scope through `tenancy.run` with an `accepts` set per `LIF-03` that includes the soft-deleted
disposition, so erasure is not a second door past `LIF-02`. It then runs the registered participants, and
last of all it calls `LIF-06`'s `settleSchema`, because a participant that reads the tenant's schema
cannot run after the schema is gone: that ordering is the answer to
`design/ai-rebuild/10-compliance-erasure.md`'s G5 residue, where a dropped schema turns a later
embeddings delete into a throw. The report is built from the declarations rather than from the
answers, is filled with `retained` and `not-reported` for any declared key a participant did not
answer for, and always carries one row sol writes itself, `sol:schema`, holding the very `SchemaFate`
the event carries. There is one value with two destinations: the fate reaches the verdict through the
same path as every satellite row, and it reaches the subscriber as `LIF-06`'s required field, and nothing
computes it twice.

The verdict is derived from the report by a total function: any `failed` row gives `incomplete`, any
`retained` row whose reason `RETENTION_COMPLETENESS` classifies as `shortfall` gives `incomplete`, a
target that could not be resolved gives `refused`, and everything else gives `complete`. Each
transport then owns a `Record<(typeof ERASURE_VERDICTS)[number], Outcome>`, exactly as `LIF-01` gives
each transport a map over the permanence array: a command maps the three verdicts to three exit
codes, the job maps them to dead-letter, retry and completion, and a listener maps them to its own
emission. The verdict is not an exit code, because a job has no exit code, and that is section 2's
finding in this document applied to the invariant written after it. Core has none of this:
`commands/destroy_tenant.ts:90` awaits the dispatch and `:98` logs success regardless, and
`commands/tenant_gdpr_anonymize.ts:43-47` routes erasure through the single host function
`config.compliance.anonymize` at `types/config.ts:82-86` with no satellite registry at all.

*Altitude.* Replaces the per-satellite decision about where an erasure summary goes, which today is
nowhere, and the per-transport decision about what a partial erasure means. Conto is about to build
the second summary that is invisible the same way, read from its design rather than observed, which is
this row's own note in the ledger, and a
channel built once is the only thing that stops the third.

*Mechanism.* Four constructs together. The record keyed on `` `${I}:${S[number]}` `` and inferred
from the registration's `const` tuple is the first construct, so a participant that declares five
stores and answers for four does not compile inside its own package, and the qualification by
participant id is what stops two participants from writing one another's rows. `runErasure` is a
single choke every erasure path traverses, the sixth construct, pinned by
`check-tenant-deleted-single-dispatch.mjs` and by a scan that `config.compliance.anonymize` and
`settleSchema` are each invoked from that one runner. The verdict derivation is total over both axes,
the kinds through a `Record` with `assertNever` and the retention reasons through
`RETENTION_COMPLETENESS`, so neither vocabulary can grow into an untouched default. And the
transports' maps are the first construct again over `ERASURE_VERDICTS`, so a fourth verdict is a
compile error at all four entry points rather than a value that quietly means success.

*Why the pattern becomes inexpressible.* A satellite cannot report a shorter list than it declared,
because the report is built from the declaration and not from the answer. A store that was not
attempted is a row saying so, which is `design/ai-rebuild/10-compliance-erasure.md`'s G5 stated at
the level where every satellite inherits it rather than at the level where the AI package implements
it for itself. And an operator cannot be told an erasure succeeded while a participant failed,
because the verdict is derived from the report rather than from the runner returning without
throwing. **Honest limit, in these words:** the declared store tuple is the satellite's own
judgement, so a store the satellite never declared is invisible to sol exactly as it is invisible to
`AI_PURGE_STORES`. Sol forces completeness against the declaration, not against reality, and the
satellite's own stub discovery scan is what closes that half.

*Fail posture.* Fail-open on the erasure and fail-loud on the record. The posture pair is
`design/ai-rebuild/10-compliance-erasure.md`'s G5, which maps a throw to a failed step and lets the
remaining stores run. The argument for it here is this document's own and is stated rather than
attributed, because G5 gives a different reason for its own pair: a participant that throws must not
abandon the participants after it, since a half-finished erasure leaves residue in the stores that
were never reached and nothing enumerates which those were. The throw becomes `failed` rows with
`threw` for that participant's declared stores, the run continues, and the verdict is `incomplete`.

*Mutant.* Register a participant whose `erase` throws and assert the report carries `failed` for each
of its declared stores, that the remaining participants ran, that the `sol:schema` row is present,
and that `tenant:destroy` exits on the `incomplete` cell of its map rather than the `complete` one.
Register two participants declaring the same store id and assert both rows survive under their
qualified keys. Register two participants with the same id and assert boot fails. Remove one key from
a participant's returned record: compile error inside that package. Register a participant from
JavaScript whose `erase` resolves an object missing a declared key, and assert the row reads
`retained` with `not-reported` rather than being absent. Null mutant: change the registration order
and assert the report is unchanged, because it is keyed by declaration rather than by iteration
order.

*Guard.* An architectural spec asserting the report's key set equals the qualified keys derived from
the registry plus `sol:schema`, and that a duplicate id fails boot; the single-dispatch scan; and a
registered Isthmus row `lifecycle.erasure_incomplete`, `failMode: 'closed'`, `severity: 'high'`,
`phase: 'runtime'`, emitted through the one failure function discipline rule 5 requires, with a
mutant in the corpus per rule 8.

*What production path enters this state.* The `sol:schema` row is why this block does not have to
declare itself unreachable, and it was written to make that true. An earlier form of it did: with the
registry empty on the day it lands, the verdict mapping would have had no production path into any
cell but `complete`, which is inert guard form eleven, and the remedy proposed for it was a doctor
check deriving the expected participant set from the satellites registered with sol's extension
registry. That check cannot be built. Demand 47 records `ExtensionRegistry`'s admission as reachable
by nobody, and its registrations carry an extension's name, contract version and `typeof`, never a
satellite identity; `SATELLITE_BUNDLES` is listed in `00-foundation.md` section 3 under what does not
carry as the home of the five satellite bundles, and once they leave it holds only sol's own audit bundle,
so it names no satellite. **Corrected 2026-09-29** by `DECISION-2026-09-29-carry-rows.md`: this sentence
said that demand 21 records sol emptying it, and demand 21 cites the map as a precedent and says no
such thing. There is no roster to derive from, and a check built on one
would additionally be unable to tell a satellite that stores nothing about tenants from a satellite
that forgot, which is the same absence-conflated-with-a-value this document exists to remove. So the
answer is the built-in row instead: every run carries at least one participant row from the first
commit, the `failed` and `retained` cells are reachable through the schema's own fate, and the
transports' maps are exercised by `tenant:destroy` on day one. The declaration-divergence question
survives as an open one: if the manifest surface ever publishes a satellite roster, a required
`erasureParticipation: 'registers' | 'nothing-to-erase'` on the manifest would make silence a
declared value, and until it does, this bundle publishes no such roster and says so rather than
proposing a check against a surface that does not exist. The `not-reported` filler is the other state
worth naming, because no type-checked participant reaches it: the compile-time record catches the
short answer first. The population that does reach it is a participant registered from JavaScript,
one whose `erase` builds its record with `Object.fromEntries` and a cast, which is the ordinary way to
build a record from a loop and returns `Record<string, T>`, and one compiled against an older version
of its own tuple. That is a real population rather than a hypothetical one, and the mutant above
enters it deliberately.

*Additive or breaking.* **Breaking**, in two places, and the registry and report type are the
additive part. The four entry points' outcomes could not previously depend on a satellite reason, and
the three sites that dispatch `TenantDeleted` today stop dispatching it. Both breaks are inside sol,
since no satellite registers a participant yet and there is nothing outside to migrate.

**LIF-08. The erasure target is resolved by sol, from reads that name their population.**

*Statement.* Every read on `TenantRepositoryContract` that returns tenants names the population it
returns, and the boolean disappears with the names that hid it. `findByIdOrFail(id, includeDeleted?)`
and its sibling `findById(id, includeDeleted?)` both go, and the contract gains
`findLiveByIdOrFail(id)`, `findLiveById(id)` and `findAnyById(id)`, the last returning a tenant in
any lifecycle state or `null`. `findByDomain` and `all` are renamed on the same pass for the same
reason. The resolution itself is not a contract method: `resolveErasureTarget(id)` is a function sol
owns, built over `findAnyById`, returning `{ kind: 'live'; target } | { kind: 'soft-deleted'; target;
deletedAt } | { kind: 'absent' }`, where `target` is a branded `ErasureTarget` and `runErasure` from
`LIF-07` accepts nothing else. It reads the soft-delete axis through `tenantLifecycleDisposition`, the
classifier section 1 of this document describes, rather than through a second reading of the same
column, and the doctor's `tenant_state_matrix` gains a row asserting that a model the classifier
calls soft-deleted resolves as `soft-deleted` here, so the two readings cannot drift. Core's own
destroy command is why the demand exists: `commands/destroy_tenant.ts:36` calls
`findByIdOrFail(this.tenantId)` with no flag, against the contract at `types/contracts.ts:106-107`
and the golden at `etc/saas-tenancy.api.md:1037,1039`.

*Altitude.* Replaces the per-caller scan the AI bundle had to write.
`design/ai-rebuild/10-compliance-erasure.md`'s G6 bans a bare `findById` and `findByIdOrFail` inside
one file and says in its own words that the optional argument belongs to core, so the satellite can
fix its own file and cannot fix the shared default. Conto writes the same scan next, and a third
caller inherits the wrong default with no scan at all. It also replaces the alternative of deleting
one method and leaving its sibling, which is the shape of fix this bundle exists to stop taking: the
demand's own anchor names both, at `types/contracts.ts:107` with `findById` at `:106`.

*Mechanism.* Renaming the symbol, `00-foundation.md`'s fifth construct, which sol at `0.0.0` can
afford: deleting both defaulting reads makes every existing call site fail to resolve, so nobody
keeps the old semantics by not noticing. Plus the fourth construct for the three-member resolution,
consumed by a closed `switch` with no `default`, and the third for the `ErasureTarget` brand, whose
private constructor stays private because the mint lives in sol's own resolver rather than on an
interface a host implements: the host supplies rows through `findAnyById`, and sol classifies and
brands them. That placement is the point. While the resolution sat on the contract, sol had to export
something a host implementation could use to produce an `ErasureTarget`, and any command could then
mint one beside a live-only lookup. And an architectural spec over the contract's own declaration
asserts that every member returning a tenant matches the naming rule, so a read added later cannot
arrive without a population in its name. That last is a derivation from the source of truth rather
than a hand-kept list, which is the shape `00-foundation.md` section 3 names in
`check-peer-ranges.mjs`.

*Why this is honestly weak.* Three halves and only two are forced. What is forced is that no
defaultable population parameter survives on the contract, that a read added later has to name a
population, and that an erasure entering sol's runner came through `resolveErasureTarget`, because
the brand is minted nowhere else and sol owns the only mint. What is not forced is the choice itself:
nothing in the type system marks a call site as an erasure context, so a satellite command that
erases without entering `runErasure` can still reach for `findLiveByIdOrFail`, and sol can only count
those sites with a scan across the packages that ship beside it. Weaker still is the host's half:
`TenantRepositoryContract` is an interface the host may implement behind the `TENANT_REPOSITORY`
token, and sol cannot prove that a host's `findAnyById` really returns soft-deleted rows rather than
quietly applying the same filter under a better name. The naming rule turns that from an oversight
into a lie, which is worth something and is not a guarantee. The ledger calls this the weakest row in
its table and it is carried as weak rather than dressed up, which is also why this document routes
demand 45 as partial rather than closed. The one thing that softens it is the fail direction: a host
implementation that wrongly answers `absent` for a soft-deleted tenant produces a refusal the
operator sees, not a silent erasure of nothing.

*Fail posture.* Fail-closed and visible. `absent` is `LIF-07`'s `refused` verdict, which each transport
maps to its own visible outcome, and it is a distinct member from `soft-deleted` precisely so that
"this tenant was already erased" and "this tenant was never here" cannot arrive as the same answer.

*Mutant.* Soft-delete a tenant, call `resolveErasureTarget`, assert `soft-deleted` rather than
`absent`, and assert the same id through `findLiveByIdOrFail` throws. Pass the result of
`findLiveByIdOrFail` to `runErasure`: type error on the brand. Add a
`findByStatus(id, includeDeleted?)` to the contract and the naming spec goes red. Null mutant: rename
the resolution's local variables, which must stay green.

*Guard.* The compiler for the brand and the resolution, the naming spec over the contract
declaration, plus a doctor check that exercises the configured repository rather than reading
configuration: it creates a soft-deleted fixture tenant, resolves it, and reports `could-not-check`
when it cannot, per `16-health-doctor.md`'s HLT-02. A scan reports reads whose name does not state a
population, and a second reports call sites of `findLiveByIdOrFail` inside erasure commands as a
count, and a count is what it is: a review aid, not a control.

*Additive or breaking.* Breaking on `TenantRepositoryContract`, which `CROSSWALK.md` records on
`/types` at four import sites across four packages (`apps/rental`, `benchmarks`, `examples/api`,
`websockets`). How many of those four call a defaulting read rather than only naming the type is
unmeasured, and section 6 says so.
Breaking for the AI bundle in one more place the crosswalk does not see:
`design/ai-rebuild/10-compliance-erasure.md`'s G6 already ships a `resolveErasureTarget(id)` of its
own in `packages/ai/src/commands/purge_intent.ts`, returning the same three kinds without a target, a
`deletedAt` or a brand, and pinned by `check-ai-purge-intent-minted.mjs`. In the same change that
lands this, the AI's function collapses into a wrapper over sol's or is deleted and its scan is
retargeted, because two functions of that name with different shapes is the duplication this
invariant exists to remove.

## 4. Fix order

LIF-01 before LIF-02, and this ordering is not reversible.

Landing LIF-02 first means the brand exists while the vocabulary is still `reject-suspended` and
`reject-not-ready`, so all ten background sites have to invent a transport mapping in order to
compile, in the same commit, under time pressure. That is precisely the condition that produced the
gap, applied to ten sites at once with a deadline. The mappings would be wrong and they would be
wrong permanently, because nothing afterwards revisits a mapping that compiles.

LIF-03 after LIF-02, because `accepts` is meaningless until the entry function is the only door.

LIF-04 with LIF-02, in the same commit. A fail-closed change that lands without its observability is a change
whose blast radius nobody can measure, and section 7's honesty bound says the radius is not fully
known.

LIF-05 before LIF-06, LIF-07 and LIF-08, because all three are stated in its vocabulary, and a bundle that lands
them in the other order lands three private shapes that then have to be unified.

LIF-08 before LIF-07, because `runErasure` takes the branded `ErasureTarget` and there is nothing to brand
until the resolution exists.

**LIF-06 and LIF-07 in the same commit, and this is the ordering that matters.** The tempting order is LIF-06
first, since demand 41 is one required readonly field and the smallest change in this document.
Landing it alone puts a truthful field on an event dispatched from three sites carrying four paths,
none of which is the code that dropped the schema, so each of them computes the fate for itself. The
sharpest instance is inside one command: the `--keep-schema` branch at `destroy_tenant.ts:58-61` and
the branch above it converge on the same dispatch at `:90`, so the fate becomes a local assigned on
two branches, and the retention branch is the one most likely to be given the same literal as its
neighbour, because that is what compiles and what the line above it already says. The result is a
field that reads as evidence and is a handful of hardcoded answers, which is a worse state than the
honest silence it replaced: today a subscriber that assumes the drop is making an assumption, and
afterwards it would be reading a fact that is wrong. The brand only forces the fate to come from
`settleSchema`, and `settleSchema` is only the sole decider once LIF-07's runner is its sole caller.
They arrive together, or the field is decoration.

## 5. Acceptance

- Red first: a spec that runs `tenant_gdpr_anonymize` against a `suspended` tenant and asserts it
  currently succeeds. That spec is the gap, it goes green today, and LIF-02 turns it red, at which point
  it is rewritten to assert the refusal and the emission.
- `background-floor.mjs`, promoted into `npm run check`, reports zero scope entries that do not pass
  through the classifier, **beside the number of production source files it walked**, and the line is
  not met when that number is zero. Today it reports 33 of 36. **Added 2026-09-20 by wave 1**
  (`WAVE-1-2026-09-20-root-and-skeleton.md`): a zero with no corpus size beside it is
  indistinguishable from a scan that walked nothing, and the scanner now refuses rather than printing
  that zero, which is the mechanism this line reads.
- The three transport maps are total over `REFUSAL_PERMANENCE`, asserted by a spec that fails when a
  member is added to the array without an entry.
- A driver `connect` call from outside the isolation module does not compile. Verified by a spec that
  attempts it, in the compile-failure style the repo already uses for the plugin surface.
- In the fault-injection tier: a tenant transitioned to `suspended` while a job is enqueued produces
  a `lifecycle.background_refused` event and a dead-lettered job, not a partial write.
- Red first for demand 41: a spec that runs `tenant:destroy --keep-schema` and asserts the dispatched
  `TenantDeleted` payload is identical to the one from a run that dropped the schema. It is written
  in today's vocabulary, it goes green today, and LIF-06 turns it red.
- Red first for demand 42, also in today's vocabulary, because a spec written in the vocabulary the
  fix invents states no gap: a `TenantDeleted` listener that reports a failed store delete, or that
  throws, and `tenant:destroy` still exits zero and still logs success. That is `destroy_tenant.ts:90`
  followed by `:98`, it goes green today, and LIF-07 turns it red.
- After LIF-07 lands, the behavioural spec the red-first one becomes: a registered participant whose
  `erase` always fails produces `failed` rows for each of its declared stores, the `sol:schema` row
  is still present, and the command exits on the `incomplete` cell of its verdict map.
- A participant that declares five stores and returns four does not compile, verified in the
  compile-failure style the repo already uses for the plugin surface. Two participants declaring the
  same store id produce two rows; two participants sharing an id fail boot.
- `resolveErasureTarget` returns `soft-deleted` for a soft-deleted tenant and agrees with
  `tenantLifecycleDisposition` on the same model, asserted in `tenant_state_matrix`. No defaulting
  read survives on `TenantRepositoryContract`, which the build answers rather than a scan, and the
  naming spec over the contract declaration is green.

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
- **The blast radius of LIF-02 is not fully known.** Thirty-six sites is the count inside this monorepo.
  A host application calling `tenancy.run` directly is outside it, and nothing is published yet, so
  today that is the whole world and it stops being true when sol ships.
- This document does not address what happens to work **already in flight** when a tenant is
  suspended mid-operation. LIF-02 guards entry, not continuation. `08-scope.md` owns that and it is a
  separate and harder problem.
- **Demands 41, 42 and 45 were covered by nothing in this bundle until LIF-05 through LIF-08 were written**,
  and this document owned that surface while carrying no invariant about erasure at all. It is
  recorded here as well as in the generated coverage table, because a table that fills in is not an
  account of how the hole stayed open.
- **The erasure anchors are the demand ledger's, and they cannot be re-measured from this
  repository.** The three `TenantDeleted` dispatch sites and their fourth path, the
  `config.compliance.anonymize` seam and the two optional `includeDeleted` parameters are read from
  `design/core-readiness/DEMANDS.md` rows 41, 42 and 45 and from the files those rows name. Those
  files live in the monorepo sol replaces; this repository holds design and no `packages/` tree, so
  the dispatch-site count is carried as the ledger's rather than as a measurement this pass declined
  to take, and it becomes measurable only over sol's own dispatch sites once they exist.
- **Three of the controls above have no subject here yet.** The single-dispatch scan, the scan for
  subscribers that ignore `schema`, and the scan for reads that do not name a population all run over
  the packages that ship beside sol, and no such package exists in this repository today. Whether the
  satellites migrate into this tree or consume a published sol is an open question outside this
  document, and until it is answered these three are specified rather than exercised.
- **LIF-06 cannot make a subscriber read the field.** The number of subscribers that would ignore it is
  unmeasured, and a host application's listeners are outside any scan sol can run.
- **LIF-07 forces completeness against a declaration, not against reality.** A store a satellite never
  declared is invisible to sol, and no participant roster exists to check declarations against:
  demand 47 records the extension registry's admission as reachable by nobody and carrying no
  satellite identity, and `SATELLITE_BUNDLES` keeps only sol's own audit bundle after the satellites
  leave, so it names none of them. This line said demand 21 records sol emptying that map until
  2026-09-29, and it does not.
- **LIF-08 is weak on purpose and its block says which halves.** How many of the four `CROSSWALK.md`
  consumers of `TenantRepositoryContract` call a defaulting read rather than only naming the type is
  unmeasured, so the size of that break is unknown rather than small. Demand 45 is routed partial for
  that reason and the coverage map says so.

## 7. Open decisions owned by the user

1. **Does a `provisioning` tenant accept background work?** Recommended: no by default, with
   `accepts` available for the provisioning jobs themselves, which are the one class that must run
   against a tenant in that state. The alternative, allowing it by default, means the provisioning
   race is reachable from every job rather than from the three that need it.
2. **What does a refused job do: dead-letter, or retry with backoff?** Recommended: permanence
   decides, which is what LIF-01 exists to express. A suspended tenant is permanent for the job's
   lifetime and dead-letters; a provisioning one is retryable. The risk is a job that dead-letters
   because a tenant was suspended for an hour, and the mitigation is that `refuse` carries the reason
   so an operator can requeue by reason.
3. **Is `tenant_exec` allowed to bypass the floor entirely?** It is the operator's escape hatch and
   the argument for letting it through is strong. Recommended: it declares `accepts` covering
   everything, so the bypass is visible in the code and countable by the scan in LIF-03, rather than
   being an exemption in the mechanism.
4. **Does a failed erasure participant abort the run or finish it?** Recommended: finish it, which
   is what LIF-07 states, because a run abandoned in the middle leaves residue in the participants that
   were never reached and the operator has no list of which those were. The cost is real, and it is
   that `tenant:destroy` can end on an `incomplete` verdict having already dropped the schema, so the
   remedy for a failed backoffice row is a re-run of erasure for a tenant whose schema is gone. The
   alternative, aborting on the first failure, trades that for a partial erasure nobody can
   enumerate.
5. **Does `--keep-schema` survive, and does it have to say why?** Recommended: it survives and
   becomes `--retain-schema=<reason>`, taking a member of `ERASURE_RETENTION_REASONS`, so the reason
   the operator had reaches `settleSchema`, the event payload and every subscriber, rather than
   arriving as a bare `operator-requested` that says only that a human typed a flag. The cost is one
   more required argument on a command operators already know, and one consequence worth stating: an
   operator may then pass `out-of-scope`, which `RETENTION_COMPLETENESS` classifies as `expected`, so
   an operator can choose a retention that still reads as a complete run. That is the correct
   behaviour, since the operator's judgement is the one being recorded, and it is also why the
   classification is a table rather than a comparison against one literal.
