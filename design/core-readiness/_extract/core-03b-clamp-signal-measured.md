# The quota clamp signal, measured

> **CORRECTED 2026-09-07 by `core-03-quota-and-cost.md`, which found the signal is also wrong.**
> This file establishes that `OBS_ATTR.clamped` is emitted and that nothing but its own spec
> reads it, and that stands. Three things it did not find. First, `settle` returns `void`, so
> there is nothing for a consumer to consume even if one existed; the attribute rides a span
> event that is **dropped entirely when no span is active**. Second, the attribute is a **false
> positive on a reaped hold**: the Lua returns `{-1, 0, 0}`, which makes `worst` zero, so
> `clamped` reads true while `delta` is emitted as the sentinel `-1`. Third, the clamp itself
> is at `quota/keys.ts:238`, not where this file points.
>
> So the conclusion below, that the fix is to give the existing signal a consumer, is too
> optimistic. The signal has to be made correct and returnable before it can be consumed, and
> `settle`'s `void` return is the seam that blocks three separate demands at once: the AI rail's
> clamp counter, Conto's committed delta, and the reaped-hold case that makes the current
> attribute lie.

Produced by the parent session on 2026-09-07, independently of the `core-03-quota-and-cost.md`
lens and deliberately kept separate so the two can be compared. Where they disagree, read both.

## The claim under test

`08-cost-quota.md`, invariant Q9, says core's settle clamps `used` to `worst`, so every
under-reservation stops being **recorded** rather than being **refused**, and calls this the most
dangerous property in the whole AI corpus because the budget dashboard reads healthy while the
rail is being blown. Its stated fix: "the `aiTokens` rail has no clamp counter, so the silent
clamping that makes every under-reservation invisible is itself unobservable." Q9 lands in wave 0
precisely so the counter can be watched firing before the sizing is fixed.

## What is actually in the tree

The clamp is real, deliberate and documented. `packages/core/src/services/quota_service.ts:605-607`
states it: the service "commits the forward delta since the previous settle and clamps the total
to `[0, worstCase]`, so a misreporting provider can never settle past" the hold.

**And the signal Q9 says does not exist is already emitted.** At `quota_service.ts:666` the settle
span carries `[OBS_ATTR.clamped]: Number.isFinite(worst) && requested > worst`. The attribute is
declared at `packages/core/src/services/observability/names.ts:44`.

So Q9's premise as written is wrong. Its conclusion is not, and the reason is worse than the one
it gave.

## Who reads it

One thing. `packages/core/tests/@guarantees/behavior/unit/behavior_quota_telemetry.spec.ts:153`
asserts the attribute is `false` and `:163` asserts it is `true`.

There is no production consumer anywhere in the repo. No alert, no counter, no doctor check, no
health surface, no dashboard, and nothing in any satellite. A grep across `packages` for the
attribute outside its own definition and its own spec returns the compiled `.d.ts` of the file
that declares it and nothing else.

**That is R4 in its purest form:** a control that is resolved, validated, documented, actually
emitted, and read by nobody except the test that proves it is emitted. The AI corpus confirmed
this family in thirteen of thirteen subsystems. Core has it on the money rail.

## Why this changes the fix rather than confirming it

Q9 as written would have the AI package build a clamp counter. Core already emits the signal, so
that would produce a second observability path for the same fact, in a satellite, while core's
own stays unread. The cheaper and more correct move is to give the existing signal a consumer,
in core, where every satellite and the host benefit at once.

It also changes what wave 0 can promise. Q9's argument for landing early is that a counter added
after the reservation is fixed can never demonstrate it was ever firing. That argument survives
intact and is still right. What changes is that the evidence may already be recoverable from
telemetry that has been emitted all along, if the deployment kept its spans, which would make the
before-and-after measurable without waiting.

## The honest limit

I verified emission and absence of consumers by reading the source and grepping `packages`. I did
not run the suite, and I did not check whether an application outside this repository consumes the
attribute; a host's own telemetry pipeline could. What can be said precisely is that nothing
inside this repository reads it except its own spec.

A grep that finds the symbol proves it EXISTS, not that it is USED. That distinction is the whole
finding here: the symbol was present, emitted and correct, and the absence was one level further
out than a search for the name would show.
