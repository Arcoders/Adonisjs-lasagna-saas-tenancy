# 14 Metering: a contract sol publishes and does not implement

`02-boundary.md` decided that the quota rail's contract stays in sol and its engine leaves. This
document specifies the contract, and it carries the burden that decision created: proving that a
contract with no implementation behind it is an ABI rather than the second empty `LasagnaCapabilities`.

## 1. What already ships

`QuotaService` is 754 lines plus 370 in `services/quota/`, and the accounting is good work: atomic Lua
check-and-increment, a watermark-native settle where the caller passes the cumulative total and the
delta is derived, a rolling UTC-day counter with a 48 hour TTL so the previous day's key survives, a
snapshot key with no TTL as the fallback read, and a resilience policy on every Redis touch so an
outage degrades per policy.

None of that is in question. All of it moves to the `quotas` satellite intact.

What is in question is the seven-field interface between it and its three consumers:

```ts
export interface QuotaReservation {
  readonly id: string
  readonly tenantId: string
  readonly quota: string
  readonly day: string
  readonly worstCase: number
  readonly ttl: number
  readonly op: boolean
}
```

## 2. The gap

Four defects, and all four are the same one. **Observed** by reading `quota_service.ts` at the lines
given.

**One: the inert handle is spelled with empty strings.** When a tenant has no limit and no operator
ceiling there is nothing to enforce, so `reserve` returns at `:508` a handle with `id: ''` and
`day: ''`, touching no Redis. `settle` and `release` then detect it with `if (!reservation.id) return`.
That is a real and supported state, and it is encoded as two fields being empty rather than as a
member of the type. Nothing stops a caller constructing a reservation with an empty id by accident,
and nothing tells a caller that the state exists.

**Two: the hand-rolled parser in `packages/ai` is wrong in both directions**, and this is what the
first defect costs. It requires a non-empty `id`, so it **rejects the documented inert handle**. It
never reads `day`, `ttl` or `op`, the three fields the key builders and TTL arithmetic use, so it
**accepts a reservation that settles nothing**. Both errors follow from having to guess the shape,
which follows from a TypeScript interface emitting no runtime validator.

The AI bundle's `08-cost-quota.md` reached the right conclusion here and gave it the wrong address:
"The fix belongs in **core**, not here: export `QuotaReservation` from core's entry point and ship a
total parser beside `reserve()`." Beside `reserve()` is now the quotas satellite. The parser belongs
beside the **type**, and the type is in sol.

**Three: `settle` returns `void`** (`:625`). The caller cannot learn the committed delta, so
`packages/ai` cannot count what it actually spent, and Conto cannot reconcile against it. The
inventory calls this the highest blast-radius row in its demands ledger, blocking three separate asks
at once.

**Four: the one signal that exists is wrong, and nobody reads it.** `settle` emits a telemetry event
at `:663` with `clamped: Number.isFinite(worst) && requested > worst`. On a reaped hold the Lua
returns `{-1, 0, 0}`, so `worst` is `0` and `requested > 0` is true for any real usage: **`clamped`
reads true when nothing was clamped**, and `delta` is emitted as `Number(res[0]) || 0`, which for
`-1` is `-1`, the sentinel itself. **Observed:** no consumer of that attribute exists anywhere in
`packages/*/src`.

So the AI bundle's premise that the rail "has no clamp counter" is false and the truth is worse. The
signal exists, is wrong on one path, and is read by nothing.

### The one defect underneath all four

Every one is `01-diagnosis.md`'s condition two: **a type with no room in it for a state the system
actually has.** No budget to enforce is a state, and it is spelled `id: ''`. A reaped hold is a
state, and it is spelled `-1`. A settle that could not reach Redis is a state, and it is spelled by
returning normally. Give the type those members and all four stop being expressible.

**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 24): a fifth defect of exactly this
shape sat on the surface this document publishes, and section 7 had left it as an open decision. `getUsage`
returns `0` at `quota_service.ts:339` when `lazyRedis()` yields `null`, and unlike `track`, `consume` and
`reserve` the read does not pass through `resilience.run`, so there is no policy, no degraded event and no
log. `check()` at `:355-358` then computes `allowed: 0 + amount <= limit` and admits a tenant already at its
ceiling. It is the ledger's F4, rated critical, and the audit found it the one critical row no invariant
touched. A counter that could not be read is a state, and it is spelled `0`. MTR-07 gives the type the member.

## 3. The invariants

**MTR-01. A reservation is a discriminated union, and the inert case is a member.**

*Statement.*

```ts
export type QuotaReservation =
  | { readonly kind: 'inert'; readonly tenantId: string; readonly quota: string; readonly worstCase: number }
  | { readonly kind: 'held'; readonly id: ReservationId; readonly tenantId: string
      readonly quota: string; readonly period: string; readonly worstCase: number
      readonly ttlMs: number; readonly operatorCeiling: boolean }
```

*Altitude.* Replaces `if (!reservation.id)` at three sites in the engine, the AI package's
hand-rolled shape check, and every future consumer's guess about what an empty id means.

*Mechanism.* A closed discriminated union with `assertNever` on the `default` branch, which is
`00-foundation.md`'s second construct. `ReservationId` is branded, so an empty string is not a
`ReservationId` and the inert case has no id field at all rather than an empty one.

*Why the pattern becomes inexpressible.* A held reservation without an id does not typecheck, and an
inert one carrying an id does not either. The state that had to be inferred from a sentinel is now
the thing the compiler makes you handle.

*Fail posture.* Compile failure.

*Mutant.* Add a third member without handling it at a consumer: compile error at the `assertNever`.
Null mutant: read `reservation.worstCase`, common to both members, which must still compile without a
narrowing.

*Guard.* The compiler, plus MTR-02's parser as the runtime half.

*Additive or breaking.* Breaking. `QuotaReservation` is imported type-only by six files in
`packages/ai` and is in the demand set at six sites, all one package.

**MTR-02. The parser lives beside the type and is total.**

*Statement.* `parseQuotaReservation(value: unknown): QuotaReservation | undefined` ships in sol's
`/metering`, field by field, with each field validated individually.

*Altitude.* Replaces the AI package's validator and prevents the second and third copies, which is
what would otherwise happen when Conto and billing each need one.

*Mechanism.* A hand-written total parser, not a schema library, because sol carries no runtime
dependencies (`12-contracts.md`). It is exported as a value, which matters: `03-abi.md` places it in
`/metering` precisely so importing it does not drag the container, since importing a value from core's
current `/services` top-level-awaits `app.booted` and that is the real reason the AI package
hand-rolled rather than imported.

*Why the pattern becomes inexpressible.* There is one answer to "is this a reservation", in the
package that owns the type. A second implementation has nothing to justify it.

*Fail posture.* Returns `undefined` on any malformed input. The caller decides the posture, and on the
money rail the caller's posture is fail-closed per MTR-05.

*Mutant.* Feed it the current inert handle shape (`id: ''`): it must return the `inert` member, not
`undefined`, which is the exact case the AI package gets wrong today.

*Guard.* A spec table covering every field's absence and every wrong type, and a mutant that removes
one field's check.

*Additive or breaking.* Additive.

**MTR-03. `settle` returns a verdict with a member for not knowing.**

*Statement.*

```ts
export type SettleOutcome =
  | { readonly kind: 'inert' }
  | { readonly kind: 'settled'; readonly committedDelta: number; readonly clampedBy: number }
  | { readonly kind: 'reaped' }
  | { readonly kind: 'unavailable'; readonly dependency: string }
```

*Altitude.* Replaces `Promise<void>` and, with it, the AI rail's clamp counter, Conto's committed
delta and the reaped-hold ambiguity, which the inventory counts as three separate demands answered by
one change.

*Mechanism.* An object union, per `00-foundation.md` section 5: `strict-boolean-expressions` is
not enabled in this repo, so a string union would let `if (outcome)` compile as always-true.
`clampedBy` is a number rather than a boolean, so "nothing was clamped" is `0` and the reaped case
does not have to borrow it.

*Why the pattern becomes inexpressible.* A settle that could not reach Redis cannot return the same
thing as one that settled zero. A reaped hold cannot be reported as a clamp, because `reaped` is its
own member and `clampedBy` does not exist on it.

*Fail posture.* `unavailable` is returned, never thrown, and the caller decides. The engine's
fail-open policy on settle is preserved: fail-open means the request is not failed, and it does not
mean the caller is told nothing happened.

*Mutant.* Make the Lua return the reaped sentinel and assert the outcome is `reaped`, not
`settled` with `clampedBy > 0`. This is the current defect, and it is the mutant that proves MTR-03.

*Guard.* A `Record<(typeof SETTLE_OUTCOME_KINDS)[number], Handler>` at each consumer, keyed on the
closed array.

*Additive or breaking.* Breaking. `settle` has nine call sites in `packages/ai`, and the AI bundle's
`08-cost-quota.md` routes all of them through one `settleTokens` choke, so the migration is that one
function plus the four sites it already collects.

**MTR-04. The rail is an interface sol publishes and does not implement.**

*Statement.* `/metering` exports `MeteringRail`, with `reserve`, `settle`, `release`, `getLimit` and
`getUsage`, plus `METERING_CONTRACT_VERSION`. Sol contains no implementation and calls it from
nowhere.

*Altitude.* Replaces three structural interfaces, one in `packages/ai`, one in Conto's design, and
one billing would have written, each a private guess at the same shape, read from the three sources
named and never compiled against one another.

*Mechanism.* A published interface with a contract version, registered as a capability. The
`quotas` satellite provides it; `ai`, `billing` and `conto` consume it.

*Why the pattern becomes inexpressible.* A satellite cannot invent its own shape and stay compatible,
because the capability it consumes is typed.

*Fail posture.* See MTR-05.

*Mutant.* Register a provider whose `settle` returns `void`: type error at registration.

*Guard.* `check-sol-contract-consumers.mjs` from `02-boundary.md`'s BND-02, which fails when the contract
has no importer, so this file cannot become the empty `LasagnaCapabilities`.

*Additive or breaking.* Additive to sol, breaking for the three consumers' private interfaces.

*Answers.* `10-platform.md`'s PLT-04. Registering `MeteringRail` as a capability is what gives
`LasagnaCapabilities` its first first-party provider, which is the job audit was originally scheduled
to do and no longer can, because audit stays in sol.

**MTR-05. An absent meter is fail-closed on the money rail, and the posture is declared.**

*Statement.* A consumer that cannot resolve the metering capability refuses the work. The posture is a
row in the policy matrix in `docs/architecture.md`, per `02-boundary.md`'s BND-03.

*Altitude.* Replaces each satellite deciding for itself what an uninstalled quotas package means.

*Mechanism.* `whenAbsent: 'fail-closed'` on the capability declaration, and
`check-policy-matrix.mjs` fails when a declared capability has no matrix row.

*Why the pattern becomes inexpressible.* A satellite cannot silently admit unmetered work, because
the capability's absence is a typed refusal rather than an undefined it can ignore.

*Fail posture.* Fail-closed, deliberately, and stated as a cost: **a host that installs `ai` without
`quotas` gets refusals rather than free inference.** The opposite posture turns a missing npm package
into unbounded provider spend.

*Mutant.* Uninstall the quotas satellite and call a cost-gated route: it must refuse with a typed
error naming the capability, not proceed.

*Guard.* A fault-injection spec with the satellite absent.

*Additive or breaking.* Additive.

**MTR-06. `getLimit` does not fold an unknown quota name to unlimited.**

*Statement.* `getLimit` returns `{ kind: 'limited'; value: number } | { kind: 'unlimited' } |
{ kind: 'unknown-quota' }`. An unrecognised name is its own answer.

*Altitude.* Replaces one of the two contradictions the inventory says must be decided in a single
sitting, and it is urgent for a reason that is about to get worse: both satellites are about to mint
new quota names against a rail where an unknown name means unlimited, silently, on both the counter
and the hold path.

*Mechanism.* The union, plus a boot-time derivation: the set of valid quota names comes from the
plan definitions, so a name no plan mentions is knowable at boot rather than at first use.
**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 25): the sentence above names two
halves with two owners and did not say so. Sol's half is the union and its `unknown-quota` member, exported
from `/metering` as `LimitOutcome` beside a closed `LIMIT_OUTCOME_KINDS` array, so that a consumer's handler is
a `Record` keyed on it, which is the shape MTR-03 already uses for `SettleOutcome`. The derivation is the
quotas satellite's, because `11-config-boot.md`'s CFG-03 moves `plans` out of sol's config type and its
section 7 decision 3 recommends that plan definitions be entirely the satellite's, so sol holds no declaration
to derive from. The engine that leaves per section 1 derives the valid-name set at its own boot and answers
`unknown-quota` for a name outside it. Sol's contract cannot force the satellite to run that derivation; it can
only make the answer expressible and refuse a provider that cannot express it, and that is said here in those
words because it is the weaker of the two halves. The ledger row MTR-06 closes is F3.

*Why the pattern becomes inexpressible.* A typo in a quota name cannot read as an unlimited budget,
because `unknown-quota` is not `unlimited` and the consumer has to handle both.

*Fail posture.* `unknown-quota` is fail-closed on the reserve path and fail-open on the read path, so
a dashboard showing usage does not break while a spend does not proceed.

*Mutant.* Reserve against `'aiTokns'`: today it returns `Infinity` and reserves an inert handle;
after MTR-06 it refuses. **Corrected 2026-09-15, by the panel over the audit's step 0b**: after finding
25's correction that refusal is the quotas satellite's derivation, and no guard sol owns turns red on
it, so the `'aiTokns'` case is the satellite's acceptance, inherited by wave 10 with the satellite and
named in `20-execution.md`'s wave 7 so it is not lost. Sol's half is planted here: a
provider whose `getLimit` returns `Promise<number>` is a type error at MTR-04's registration, and a
consumer handler `Record` with no `unknown-quota` key does not compile.

*Guard.* A boot-time check that every quota name used in source appears in some plan definition, in
`npm run check`. **Corrected by the audit of 2026-09-14** (finding 25): that check is the quotas satellite's
script, run from the workspace root over every consumer's source, because the plan definitions it compares
against live in the satellite. It is a work item of the satellite's design, which does not exist in this
repository, and `20-execution.md`'s wave 7 names it so it is not lost between the two. Sol's half is guarded by
the compiler: a consumer whose handler `Record` lacks the `unknown-quota` key does not compile, and MTR-04's
registration rejects a provider whose `getLimit` returns `number`.

*Additive or breaking.* Breaking, and it is the one most likely to surface a live bug in the demo
applications.

**MTR-07. `getUsage` returns a verdict with a member for a value it read and a member for a value it could not read.**

*Statement.*

```ts
export const USAGE_OUTCOME_KINDS = ['read', 'unknown-quota', 'unavailable'] as const

export type UsageOutcome =
  | { readonly kind: 'read'; readonly value: number }
  | { readonly kind: 'unknown-quota' }
  | { readonly kind: 'unavailable'; readonly dependency: string }
```

`getUsage(tenant, quota)` on `MeteringRail` returns `Promise<UsageOutcome>` and never `Promise<number>`. A
counter the store holds no key for is `read` with `value: 0`, because the engine defines usage as the counter's
value and an unwritten counter is zero. A store that could not be reached is `unavailable`. A name no plan
defines is `unknown-quota`, the same member MTR-06 gives `getLimit`, so the two reads of one quota cannot
disagree about whether the quota exists.

*Altitude.* Replaces three readers that each had to guess what `0` meant. In the engine, `check()` at
`quota_service.ts:355-358` computes `allowed: current + amount <= limit` over whatever `getUsage` returned. In
`packages/ai`, `readCostBudget` at `cost_gate.ts:795-800` wraps the read in a `try` that returns `null`, care
that cannot fire because `getUsage` never throws, which `design/core-readiness/FINDINGS.md` calls the clearest
evidence that these are core-shaped defects a satellite cannot work around. In Conto's design, the usage sweep
reads the same counter into a per-period watermark. Each would otherwise carry a private convention for an
unreadable store, and none of the three could tell it from a tenant that used nothing.

*Mechanism.* A result object rather than a string union, `00-foundation.md` section 5's fourth construct and the
one MTR-03 uses, with the kinds as a closed array so that a consumer's handler is a
`Record<(typeof USAGE_OUTCOME_KINDS)[number], Handler>`. A consumer that reads the outcome as a number does not
compile: `outcome + amount` has no numeric operand, and `outcome.value` does not exist until `kind` has been
narrowed to `'read'`. A provider whose `getUsage` returns `Promise<number>` does not satisfy `MeteringRail` and
fails at registration, which is the type error MTR-04's mutant already relies on. The `unavailable` member
carries `dependency` as MTR-03's does, so the rail has one spelling for a store it could not reach.

*Why the pattern becomes inexpressible.* An unreachable store cannot return the same value as an empty counter,
because `unavailable` has no `value` field and `read` has no other meaning. "Zero" and "I do not know" stop
sharing a representation, which is `01-diagnosis.md`'s condition two closed on the last member of this rail
that still had it.

*Fail posture.* `unavailable` is fail-closed on the reserve path and fail-open on the read path, the posture
MTR-06 states for `unknown-quota`: a consumer deciding whether work may proceed from a usage read refuses, and a
consumer that displays or reconciles usage shows the value as unknown, does not fail the request, and does not
record a zero. Fail-open means the request is not failed. It does not mean the caller is told nothing happened,
which is MTR-03's sentence and applies here unchanged.

*Mutant.* Today, read at `quota_service.ts:338-339` and not run: `lazyRedis()` resolves to `null` when the redis
module cannot be loaded, `getUsage` returns `0`, and `check()` at `:355-358` reports `allowed` for a tenant
already at its ceiling. Unlike `track`, `consume` and `reserve`, the read does not pass through
`resilience.run`, so there is no policy, no degraded event and no log. That is the ledger's F4, rated critical,
and the audit of 2026-09-14 found it the one critical row no invariant touched. After MTR-07: make the store
unreachable in the fault-injection tier and assert that `getUsage` returns
`{ kind: 'unavailable', dependency: 'redis' }` and that a reserve-path consumer refuses. Null mutant: with the
store reachable and no counter written, `{ kind: 'read', value: 0 }`, which must stay green, because an
unwritten counter is zero and an unreachable store is not.

*Guard.* The compiler, through the handler `Record` keyed on `USAGE_OUTCOME_KINDS` at each consumer, and the
fault-injection spec with the store unreachable. The anchors below are written in `23-invariant-anchors.md`'s
vocabulary, two forcing kinds on the types file and one observing kind on the spec, and they await the
`packages/` tree, which `check-anchors.mjs` reports as an outcome with a count rather than as a violation. The
first anchor planted under `packages/` against that gate was this block's types file, on a copy of this
document, and it found the gate's first version reporting the path as a violation because no source tree
existed, **Observed** on 2026-09-15; the gate was corrected the same day to report such a path as awaiting its
tree, and the field is declared here rather than stated as prose.

*Anchors.*
- `result` `packages/sol/src/metering/types.ts` must contain `export type UsageOutcome =`
- `record` `packages/sol/src/metering/types.ts` must contain `USAGE_OUTCOME_KINDS`
- `spec` `packages/sol/tests/@integration/fault_injection/usage_outcome.spec.ts` must contain `unavailable`

*Additive or breaking.* Breaking. `getUsage` has one reader in `packages/ai`, `cost_gate.ts:797`, behind the
`CostBudgetQuota` interface at `:263-266` that MTR-04 retires, and one designed reader in Conto's usage rail.
One call site migrates in code and one design is told.

**What Conto sees.** Conto's usage rail consumes public `getUsage()` behind a structural interface of its own
(`design/conto-universal-monetization/14-execution-plan.md`, section 3), and its R2b price, that the usage
sweep must run under 48 hours or lose a day of counter, is stated in terms of this read: `ROLLING_TTL_SECONDS`
is `60 * 60 * 48` at `quota/keys.ts:11`. With a bare number, a sweep that runs inside the window against an
unreachable store reads `0`, records a watermark it believes is true, and nothing marks the period as needing a
second read; if no readable sweep follows inside the 48 hours, the day is billed as unused, and R2b's gauge, the
age of the oldest unreconciled period, sees nothing, because the period reads as reconciled. After MTR-07 the
same sweep reads `unavailable`, leaves the period unreconciled, and that gauge is what reports it. Conto's
authors should see this block before wave 2, because the `/metering` golden generated there is where the shape
freezes.

## 4. Fix order

MTR-01 before MTR-02, because the parser parses into the union.

MTR-01 and MTR-03 in the same change, and this is the ordering that cannot be reversed. They touch the same
call sites in `packages/ai`, and landing them separately means migrating nine `settle` sites twice.
Worse, landing MTR-03 first means a verdict union whose `inert` member has no corresponding member in the
reservation type, which is the shape the current code has and the thing being removed.

MTR-04 after MTR-01 through MTR-03, because the interface publishes their types.

MTR-06 independently and early. It is the only invariant here that is urgent for a reason outside sol: two
satellites are about to add quota names, and every name added before MTR-06 lands is a name that silently
means unlimited if it is ever misspelled.

MTR-07 with MTR-06, in the same early landing, for a reason the audit of 2026-09-14 added (finding 24): both are
members of the rail's shape, and wave 2's `/metering` golden is generated against whatever `getLimit` and
`getUsage` return at that point. A golden that freezes `Promise<number>` is a specification of the defect, and
`20-execution.md` carries the same ordering.

MTR-05 last, with the engine's extraction, since there is nothing to be absent until quotas is a package.

## 5. Acceptance

- Red first: a spec that feeds the AI package's current validator the documented inert handle and
  asserts it rejects it. It passes today, which is the gap.
- `parseQuotaReservation` accepts both members and rejects each of eleven malformed shapes, one per
  field per failure mode.
- A reaped hold produces `{ kind: 'reaped' }` and never `settled` with a positive `clampedBy`.
  Verified against a real Redis in the fault-injection tier, since the sentinel comes from the Lua.
- No structural quota interface remains in `packages/ai`, verified by a scan for a local interface
  declaring `reserve` and `settle`.
- With `quotas` uninstalled, `packages/ai` refuses a cost-gated route with a typed error naming the
  capability. Fault-injection tier.
- `check-sol-contract-consumers.mjs` reports three consumers for `/metering`.
- With the usage store unreachable in the fault-injection tier, `getUsage` returns
  `{ kind: 'unavailable', dependency: 'redis' }` and a reserve-path consumer refuses; with the store reachable
  and no counter written, it returns `{ kind: 'read', value: 0 }`. A consumer that adds the outcome to a number
  does not compile, asserted with a `@ts-expect-error` line in the type-level spec, so that the assertion itself
  fails when the error disappears.

## 6. The honesty bound

- **The four defects in section 2 are read from `quota_service.ts`**, at `:508`, `:625` and `:663`.
  The absence of a consumer for `OBS_ATTR.clamped` is observed by scan. The reaped-hold arithmetic is
  read from the Lua's documented return and from the code that consumes it, and **was not run**.
  The fifth, `getUsage` at `:338-339` and `check()` at `:355-358`, was added by the audit of 2026-09-14 and is
  read the same way, not run.
- **MTR-04 is the risky invariant and the risk is named in `02-boundary.md`.** A contract in the kernel
  with no implementation is the shape of `LasagnaCapabilities`, which is declared empty and has no
  first-party provider. Three things distinguish this one: a runtime parser rather than only types,
  three named consumers on day one, and BND-02's gate. If those three turn out not to be enough, the
  fallback is to move the contract into the quotas satellite and accept that `ai`, `billing` and
  `conto` peer-depend on it, which `02-boundary.md` section 4 argues is a second kernel.
- **MTR-05's cost is real and one-directional.** Fail-closed means a misconfigured host gets refusals in
  production. The alternative means unbounded spend. This is a judgement about which failure the
  operator would rather have, and it is stated so it can be disagreed with.
- **Nothing here was compiled.** MTR-01's branded `ReservationId` inside a discriminated union, narrowed
  through `parseQuotaReservation`'s return, is standard TypeScript that was not built.

## 7. Open decisions owned by the user

1. **Does `getUsage` get the same three-member treatment as `getLimit`?** It currently returns `0`
   for "could not read", which is the same defect. Recommended: yes, and it is the one change Conto's
   design would notice, since its usage rail consumes `getUsage()` and its R2b price is stated in
   terms of reading a counter that might be stale. Conto's authors should see this before it lands.
   **Closed 2026-09-15**, taking the recommendation, as the fifth of the six written decisions in step 0b of the
   audit of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 24): yes. MTR-07 is the invariant. It lands with MTR-06
   in wave 2, per section 4 and `20-execution.md`, so the `/metering` golden is generated against the verdict
   type and never against `Promise<number>`. The sentence above asked that Conto's authors see the change before
   it lands; the golden is where the shape freezes, so they see MTR-07's block before wave 2, and the paragraph
   headed "What Conto sees" in that block is what they are shown.
2. **Does sol ship a no-op metering provider for hosts that want no quotas at all?** Recommended: no.
   A no-op provider is `whenAbsent: 'fail-open'` wearing a different hat, and it would make MTR-05
   unobservable. A host that wants no quotas installs no consumer.
3. **Is `METERING_CONTRACT_VERSION` allowed to lag the quotas package's own version?** Recommended:
   yes, and this is what the asymmetric rule already says. The contract version moves when the shape
   moves, and the engine's version moves whenever the engine does.
