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
one billing would have written, each a private guess at the same shape.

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

*Why the pattern becomes inexpressible.* A typo in a quota name cannot read as an unlimited budget,
because `unknown-quota` is not `unlimited` and the consumer has to handle both.

*Fail posture.* `unknown-quota` is fail-closed on the reserve path and fail-open on the read path, so
a dashboard showing usage does not break while a spend does not proceed.

*Mutant.* Reserve against `'aiTokns'`: today it returns `Infinity` and reserves an inert handle;
after MTR-06 it refuses.

*Guard.* A boot-time check that every quota name used in source appears in some plan definition, in
`npm run check`.

*Additive or breaking.* Breaking, and it is the one most likely to surface a live bug in the demo
applications.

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

## 6. The honesty bound

- **The four defects in section 2 are read from `quota_service.ts`**, at `:508`, `:625` and `:663`.
  The absence of a consumer for `OBS_ATTR.clamped` is observed by scan. The reaped-hold arithmetic is
  read from the Lua's documented return and from the code that consumes it, and **was not run**.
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
2. **Does sol ship a no-op metering provider for hosts that want no quotas at all?** Recommended: no.
   A no-op provider is `whenAbsent: 'fail-open'` wearing a different hat, and it would make MTR-05
   unobservable. A host that wants no quotas installs no consumer.
3. **Is `METERING_CONTRACT_VERSION` allowed to lag the quotas package's own version?** Recommended:
   yes, and this is what the asymmetric rule already says. The contract version moves when the shape
   moves, and the engine's version moves whenever the engine does.
