# 10 Cost governance: budget the money, not just the tokens (Wave 8)

STATUS: Bundle II, Wave 8. Shipped. Read `00-foundation.md` first; where this disagrees with it,
the foundation is right.

## 1. What already shipped

The satellite has always metered spend, and metered it well. `StreamExtensionService.#preflight`
reserves a worst-case token hold before the provider is dialed, `#pump` settles it fragment by
fragment, and the `finally` releases the remainder fail-open. The hold is fail-CLOSED on the way
in: a Redis outage means we cannot prove the budget, so the request is refused rather than raced
through unheld. `plans.operatorCeiling.aiTokens` bounds the whole fleet so one tenant cannot
bankrupt a managed account, and `assertAiTokensBudgetOrAbort` refuses to boot an AI surface that
is provably unmetered.

That is a real cost rail, and none of it changes here.

## 2. The gap

**Tokens are not money.**

A per-plan `aiTokens` budget bounds how much text a tenant may generate. It says nothing about
what generating it costs. A request against a frontier model and a request against a small one
draw on that budget identically, so a tenant can sit comfortably inside its token limit while
the invoice triples, and nothing in the package notices, because nothing in the package has ever
known what anything costs. Verified before this wave: zero occurrences of `usd|pricePer|costPer|
pricing` anywhere in `packages/ai`.

Three consequences follow, and each is worse than it first looks:

- There is no per-request ceiling in money. `maxTokens` caps output length, so one request
  asking for a very large `maxTokens` against an expensive model is a legitimate,
  policy-compliant way to spend a day's budget in one call.
- There is nothing to show a finance team. "This tenant used 1.4M tokens" is not an answer to
  "what did this tenant cost us", and reconstructing one after the fact means joining token
  counts to a price sheet nobody wrote down.
- A tenant cannot pace itself. It learns it is out of budget by being refused.

## 3. The mitigation

### 3a. No second reserve ledger. It is one more quota.

The load-bearing decision, and the one most likely to be re-litigated later, so it is stated
first: `QuotaService` is quota-name-generic, so the currency budget is a second quota,
`aiCostMicros`, on exactly the same rails as `aiTokens`.

That inherits the fail-closed reserve, settle-with-actuals, fail-open release, the reservation
TTL that heals a crashed stream, per-plan limits, `plans.operatorCeiling`, the Redis Lua
atomicity, and the boot budget check. For free, and more importantly, *identically*: a second
ledger would have to reproduce every one of those, and would be the one place they could
disagree. There is no core change and no migration in this wave, which is a symptom of the
decision being right rather than the reason for it.

### 3b. Micros of an opaque currency label

Integer micro-units. Micros because input prices run around three millionths of a unit per token
and in cents every ordinary request rounds to zero; integers because `QuotaService` floors and
the Lua does integer arithmetic, so a fractional price would be truncated somewhere nobody would
see it.

**The library never names a currency and never converts one.** `config.ai.cost.currency` is an
opaque label that appears in a metric, an audit row, a response header and the doctor report,
and nowhere else. There is no FX table, no rate source, no conversion, and there will not be:
the moment a library converts currencies it owns an exchange rate, and an exchange rate is
exactly the kind of value that is wrong on someone else's schedule.

### 3c. The price book is the host's, and one module owns it

```ts
export type ModelPriceResolver = (
  tenant: TenantModelContract,
  lookup: { readonly provider: string; readonly model: string }
) => ModelPrice | null | Promise<ModelPrice | null>
```

The worked counter-example is the reference implementation this bundle was designed against. It
hardcodes a `ModelRegistry` listing gpt-4o, mistral, ernie and qwen with prices, and then
duplicates that table across **two** files (`AIService.estimateCost` and
`CostMeter.calculateCost`). Two things are wrong with it and they are different things. The
first is that the prices are baked, so they are wrong for every negotiated contract, every BYOK
deployment, and every tier change after the release. The second is subtler and worse: with the
table in two places, the number a request is *gated* on and the number it is *billed* at can
drift apart, silently, forever.

So: `src/gateway/cost_gate.ts` is the only module in the package that resolves or applies a
price. Everything else, including the streaming spine, deals in a resolved `CostPlan` and never
sees the price it came from. Invariant **I10** and `check-ai-invariant-10.mjs` pin that, and
`check-ai-no-baked-pricing.mjs` proves no price literal exists anywhere in `src`.

### 3d. An unpriced model is a refusal, never a free pass

`priceBook` returning `null`, throwing, or returning a malformed shape is fail-closed:
`cost_price_unknown`, **402**, fatal, before anything is reserved. The alternative, admitting the
call and metering it at zero, is the worst available outcome: the request succeeds, the tenant is
charged nothing internally, and the spend surfaces a month later on the vendor invoice with
nothing in the system that would have shown it.

402 rather than 500 is deliberate. Nothing is broken in the library; the operator's price book
does not cover what was asked for, and "we will not spend money at a rate we cannot name" is a
correct answer, not an error. A zero price, by contrast, IS a price and streams normally: the
difference between "this model is free" and "I do not know what this model costs" is the whole
of the `null` return.

The same fail-closed logic covers a model that cannot even be named. If the request names no
model and the provider exposes no default, the price book is never consulted, because asking it
about `''` would quietly resolve to whatever that host's fallback price is. `AIProviderContract`
gained an optional `defaultModel` for this, so the gate prices the model that will actually be
dialed rather than the one the client happened to mention.

### 3e. Input tokens without shipping a tokenizer

`inputTokens = ceil(promptChars / charsPerTokenEstimate)` over the already-bounded assembled
prompt. A bundled tokenizer is per-vendor, goes stale on the vendor's schedule, and is precisely
the hardwiring the constitution rejects. The estimator only has to be conservative, because
`settle` corrects it from the provider's actuals.

`MAX_AI_CHARS_PER_TOKEN = 4` is a **ceiling, not a default a host may raise**, and the asymmetry
is the interesting part. A larger divisor estimates fewer input tokens, so the reservation comes
in under what the call really costs. `QuotaService.settle` clamps a settle to its reservation, so
the excess is not overspent, it stops being **recorded**: the budget reads healthy while it is
being blown. Under-estimating is therefore not "slightly off", it is unmetered spend wearing a
number. Lowering the divisor only over-reserves, which settle corrects, so the floor stays open
and the ceiling does not. A host that writes `8` gets a boot abort with that reasoning in the
message, rather than a silent clamp that would leave them believing the knob worked.

When a settle would have exceeded its hold anyway, `AI_COST_ESTIMATE_CLAMPED_METRIC` fires. One
clamp is noise; a rate of them is the signal that the estimator needs re-calibrating against this
host's traffic.

### 3f. Money before tokens, and released if the tokens refuse

`#preflight` reserves the currency hold FIRST and the token hold second, because the money gate
is the tighter one: a tenant over its spend cap should be refused without a token reservation
ever being placed.

That ordering creates exactly one edge, and it is the flagship spec
(`security_ai_cost_reserve_ordering.spec.ts`). When the money is held and the TOKEN reserve then
fails, the request is not happening and the money must come back immediately. Nothing else would
do it: the streaming teardown only runs once a run object exists, and on this path none does.
Leave it out and a tenant hitting a token-quota wall watches its currency budget drain by the
worst case of every request that never ran, silently, for the whole reservation TTL.

**When the release itself fails**, the hold is not leaked forever. `QuotaReservation` carries a
TTL, so an unreleased reservation self-expires and the budget heals with no reaper and no
reconciliation job. This is stated explicitly because "release is fail-open" otherwise reads as
"the budget can leak permanently", and an operator who believes that will build a reconciliation
job nobody needs. The observable is `AI_COST_RESERVE_ORPHANED_METRIC`, so a *pattern* of failed
releases stays visible even though any single one heals itself.

### 3g. Every priced egress, not just chat

The plan's wave text detailed the streaming plug, which is the subtle one. Applying it to chat
alone would have made I10 a half-truth, so the embedding ingest and the retrieval query embed
carry the same rail: gate, currency hold, token hold, settle from the provider's reported
tokens, release both. They settle from a different number than a stream does, which is why
`CostPlan` exposes two meters: a completion learns its OUTPUT count as it goes on top of a fixed
input side, while an embedding has no output side and reports its real INPUT count when it
answers, which is better than the estimate and replaces it.

Both take the `ai` config as a REQUIRED dependency (whose value may be `undefined`), for the same
reason the provider circuit is required: an optional field would make "nobody wired the config"
indistinguishable from "the operator configured no governor", and the first of those is a bug
that silently un-meters an egress.

### 3h. A read surface, because a budget you cannot inspect is a budget you cannot trust

`GET /ai/budget` returns `{ limit, spent, remaining, currency, softThreshold }` for the calling
tenant, behind the same membership gate as every other AI route, reading the same keys the
reserve rail enforces on so the answer cannot drift from the enforcement. It costs nothing to
call, deliberately, so a client can poll it to pace itself without the act of checking becoming
part of the problem.

Every chat response also carries `X-Ai-Budget-Remaining`, and past the soft threshold an
`X-Ai-Budget-Warning`. Harvested from the reference implementation, which had this and the first
pass of this design did not: it turns a surprise 402 into a warned one, and it tells the
**client**, not only the operator. Both headers are omitted entirely when nothing is budgeted,
because a header reading "unlimited" invites a client to build against a number that changes the
day an operator budgets it. The read is best-effort throughout: it feeds a courtesy header and a
read endpoint, never a decision, so a Redis blip degrades to no headers rather than to a refusal.

### 3i. The soft threshold is a signal, not a guard

It emits a counter and sets a header. It is not a registry entry, because the registry's
thinness discipline reserves entries for things that refuse input, and this refuses nothing. It
does not page anyone, because the library does not page anyone; Wave 9 exports the metric family
and alerting is the operator's stack.

## 4. Fail posture

| Condition | Posture |
|---|---|
| `config.ai.cost` absent | Inert, byte-for-byte today. No estimate, no hold, no headers. |
| `priceBook` returns null / throws / returns a malformed shape | Fail-closed `cost_price_unknown`, 402, fatal, before any reserve |
| Model cannot be resolved at all | Fail-closed `cost_price_unknown`, 402. The price book is not consulted. |
| Estimate over `maxRequestMicros` | Fail-closed `cost_cap_exceeded`, 402, before any reserve |
| Currency reserve refused (over budget) | `over_budget`, 402, and zero tokens reserved |
| Currency reserve backend down | Fail-closed 503, inherited from the quota rail |
| Token reserve fails after the money is held | The currency hold is released immediately; the TTL is the backstop if that fails |
| Settle or release fails | Fail-open, counted. The hold's TTL heals it. |
| `config.ai.cost` present, `aiCostMicros` unbudgeted, unacknowledged, non-dynamic | **Boot abort**, following `acknowledgeUnbudgetedAiTokens` exactly |
| Budget read fails | No headers, no refusal |

## 5. Guards, invariants, and what is deliberately absent

Two registry entries, 34 to 36: `guard.ai_cost_price_unknown` (high: in steady state a price book
covers the models the allow-list permits, so a trip means the two drifted and every request on
that model is failing) and `guard.ai_cost_cap_exceeded` (warn, like `ai_rate_limited`: a client
asking for more than it may have is ordinary operation watched by rate).

Invariant **I10**, scanned by `check-ai-invariant-10.mjs` (the closed priced-egress set, the
gate-before-reserve and money-before-tokens ordering, and the single pricing choke) plus
`check-ai-no-baked-pricing.mjs` (no vendor price in source). New doctor check `ai_cost_budget`,
separate from `ai_budget` because the two rails answer different questions and a host can budget
one and forget the other.

**No `ComplianceControl`.** Cost is not a GDPR or SOC2 control, and registering one to make the
compliance report look fuller would be theater.

**No new migration.** `estimated_cost_micros` and `actual_cost_micros` are columns Wave 15
already shipped; this wave populates them. The gap between the two is the audit evidence that the
estimator is calibrated, which is what makes a clamp diagnosable after the fact rather than only
in the moment.

## 6. Honesty bound

- **The library does not know what anything costs.** A stale or wrong price book is enforced
  precisely and wrongly, and nothing here can tell. Accuracy is the operator's, always.
- The pre-flight number is an **estimate**, deliberately biased conservative and corrected at
  settle. It is not a quote.
- It meters **what this library spends**. It does not see the host's own provider calls, a key
  shared with something else, or spend through any path that does not go through this package.
- `currency` is a **label**. There is no conversion anywhere, and two tenants configured with
  different labels are not comparable by anything in this package.
- The **soft threshold notifies nothing.** It sets a header and increments a counter.
- The token estimate is characters over a divisor, not a tokenizer. It is wrong for code, for
  CJK text, and for anything that tokenizes unusually, and it is wrong in the conservative
  direction by construction.
- A **replay costs nothing and is recorded as costing nothing**, which is correct but means
  cached responses do not appear in spend even though the client received an answer.
- The per-request cap bounds one request. It does not bound a client that sends many.
