# 19 Exactness at the boundaries: where a bigint stops being one

> **Derived:** this document closes audited findings `F2`, `F15`, `F21` and `F41`, closes the **first leg** of
> `F20` (no machine wire encoding) and the **tax half** of `F33`; it claims no range of the two source plans.
> `F20`'s second leg — invariant 35 versioning the chain's field set but never the byte encoding of a
> `bigint`, with no golden fixture per `fields_version` — belongs to `18-…` and is not touched here (§4.5).
> `F33`'s commission half is refuted rather than closed (§5.2).

`02-money-and-parties.md` designs the money algebra well and designs it **entirely in the type system**. That
is the right place to start and the wrong place to stop, because a type is erased at exactly the four places
an amount changes custody: coming in from host data, going out on a wire, coming back from the driver, and
carrying a sign. At each of those the compiler has already finished, and what remains is whatever the running
process actually does with the value.

Four boundaries, and what each one currently has:

| Boundary | What the type says | What actually crosses | Held today by |
|---|---|---|---|
| **Host input** — a price book, a rate card, a resolver's answer | `bigint` / `UnitRate.scaled` | whatever a JavaScript host wrote, including `0.000003` | nothing on the conto path; on the AI path, a *number*-domain check |
| **Wire egress** — events, `--json`, the portal read model, the preview quote | `Money`, whose `minor` is a `bigint` | `JSON.stringify` throws on a `bigint`, so whatever the first developer reached for | nothing: no encoding is specified anywhere in the corpus |
| **Database read** — the refold, the checkpoint fold, reconciliation | `declare balance: bigint` | a **string**, unless a process-global parser the host installed says otherwise | nothing |
| **Sign** — `signedDelta`, refunds, proration | `Minor` is documented "Unsigned" | any `bigint`, including a negative one | nothing |

The pattern across all four is the same and it is worth naming once: **the corpus states the prohibition and
never provides the sanctioned alternative.** Invariant 16 says "no entry from a `number` and no exit to a
`number`" and is held by "constructor scan + signatures"; `08-invariants.md` itself concedes that a scan is
fail-closed at build time and silent at runtime. `D5` says "output as a formatted string", which is not a
machine encoding. Knowing that a road is closed is not a route.

This document specifies the four routes, and it prefers the engine wherever the engine can reach. Two of the
four the engine can hold outright. One of them it can hold as a *backstop* but not as an *attribution*, and
that distinction turns out to matter more than it sounds. One of them the engine cannot see at all, and that
one gets a boot refusal and an honest limit rather than an enforcement story.

---

## 1. The codec: one grammar for an exact amount

### 1.1 The grammar exists in this repo, and it is not ours to write twice

`packages/ai/src/gateway/schema_check.ts:120-134` already carries the canonical decimal numeral, its
rationale, and its digit bound:

```ts
const EXACT_NUMERAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/   // schema_check.ts:124
export function isExactNumeral(text: string): boolean        // schema_check.ts:127
```

No exponent, no thousands separator, no leading plus, no bare trailing dot, no leading zeros, bounded at
`MAX_AI_EXACT_NUMERAL_DIGITS = 40` (`packages/ai/src/constants.ts:1647`). Its docblock states the reason we
would otherwise re-derive: every one of those forms is "a string a host's decimal library would either reject
later or, worse, **coerce**". And `schema_check.ts:330-343` states the rule this document is the second
application of: by the time any validator sees the value, `JSON.parse` has already turned `1234.10` into a
float and the cent is gone, so the mark is checked against the **raw** parsed value first, always.

Conto **consumes** it. Writing a second decimal grammar in `src/money/` is the corpus's own live defect 6 —
two things measuring the same thing — with the added insult that the two would be one character apart and
nobody would notice for a year.

The move, and its cost, stated because it touches a package this bundle does not own:

- `isExactNumeral(text, { maxDigits })` and nothing else moves to core's **`/sdk`** subpath. Not `/internal`:
  `packages/core/src/internal.ts:13-19` states the rule that keeps `/internal` honest — anything a
  third-party legitimately needs must **also** live on a stable surface — and a third-party host writing a
  price book against `runContoHostConformance` (`04-extension-and-adoption.md` `U3`) needs exactly this
  predicate. `/sdk` is bare-safe, stable, and already has an api-extractor golden
  (`packages/core/etc/saas-tenancy.sdk.api.md`), so the move is a reviewable diff rather than a silent one.
- `packages/ai/src/gateway/schema_check.ts` keeps its zero-argument `isExactNumeral(text)` as a one-line
  wrapper passing `MAX_AI_EXACT_NUMERAL_DIGITS`. Its behaviour does not change, its callers do not change,
  and it keeps its own bound — the digit ceiling belongs to the surface that is exposed, not to the grammar.
- Conto passes `CONTO_EXACT_NUMERAL_MAX_DIGITS`. **Not host-tunable:** it bounds a parse input reachable
  from an unauthenticated webhook body, which is the same reason `AI_IDEMPOTENCY_KEY_MAX_LENGTH` is not
  tunable (`packages/ai/src/constants.ts:212-217`).

### 1.2 `MoneyInput` and the funnel that admits it

```ts
// src/money/codec.ts — the ONLY entry for an exact amount that did not originate here.

/** What a host may write where an exact amount is expected. A `number` is not on this list. */
export type MoneyInput = bigint | string

/**
 * Turn host-authored text or an integer into a `Minor` under `currency`'s declared
 * scale. A `number` is refused STRUCTURALLY (`typeof value === 'number'`) rather
 * than coerced: by the time it is here the decimal expansion has already happened
 * and no amount of care afterwards recovers it.
 */
export function parseExact(currency: CurrencyCode, value: unknown, ctx: AmountContext): Minor
```

`ctx: AmountContext` is `{ readonly label: string; readonly seam: AmountSeam }` where `AmountSeam` is a
closed union:

```ts
export const AMOUNT_SEAMS = [
  'config', 'rate-card', 'ai-cost', 'tax-resolver', 'policy-resolver', 'wire', 'row',
] as const
export type AmountSeam = (typeof AMOUNT_SEAMS)[number]
```

It exists so one funnel can produce a refusal that names *where* the bad amount came from without every call
site inventing a message, and so the guard's bounded `metadata.reason` is a fixed vocabulary rather than free
text. `AMOUNT_SEAMS` is an `as const` array with a total `Record<AmountSeam, RunbookAnchor>` beside it: a new
seam without a runbook anchor does not compile.

`'ai-cost'` is a member and not a reuse of `'config'`, because §1.3's third run site is a different seam with
a different runbook: a component out of a host's `priceBook` is neither a value the operator typed into
`config.conto` nor a rate card that entered through the registry, and a refusal that named `'config'` would
send the on-call engineer to the wrong file. A closed union whose members do not cover the sites the same
document specifies is a union that only looks total.

**The signature shape, stated once so it reads as a rule rather than as an accident.** `D7` asks for *"named
options in every public signature"*, and every signature in this document follows one convention: the
**subject and its required domain arguments are positional; everything optional or growable arrives in a
bag.** `parseExact(currency, value, ctx)` is the subject (`value`), the thing that decides its meaning
(`currency`), and the bag (`ctx`) — which is exactly where its growth from `02`'s two parameters went, and
where any future growth goes without touching a call site. `isExactNumeral(text, { maxDigits })` is the same
rule: `maxDigits` is an option, `text` is the subject. A currency and an amount are not options and turning
them into named properties would buy nothing and cost every call site a pair of braces.

`parseExact` refuses, in this order, each through the single funnel of `E2`:

| Condition | Code |
|---|---|
| `typeof value === 'number'` | `amount_not_exact` |
| a string that is not a canonical decimal numeral, or over the digit bound | `amount_not_exact` |
| more fraction digits than the currency's declared minor-unit scale | `amount_scale_mismatch` |
| a leading `-` (at the seams where an unsigned amount is expected) | `amount_negative` |
| magnitude above `config.conto.money.maxAmountMinor` | `amount_magnitude_exceeded` |

Fraction digits are **truncated by nobody**: `'12.345'` under a scale-2 currency is `amount_scale_mismatch`,
not `1234`. Half a cent silently disappearing is the defect; rounding it here would be the same defect with a
mode name attached. Rounding happens once, at the line boundary, in `applyRate`, with the mode the rate
declares — which is `22-…`'s territory, not this one's.

**What happens to `parseDecimal`, said plainly, because "one codec" is a lie while two exist.**
`02-money-and-parties.md:34` declares `parseDecimal(currency, text: string): Money`, `02:153` gives it a fail
posture, and `21-outbound-containment.md:401` depends on it live — *"validated by `parseDecimal` against the
currency's declared minor-unit scale"*. Two string-to-`Money` parsers, both validating against currency
scale, one directory apart, is §1.1's own sentence turned on this document: two things measuring the same
thing, one character apart, unnoticed for a year. And §1.5's mechanisms cannot see the second one, because it
lives inside `src/money/` where the ingress ban does not apply.

**`parseExact` subsumes it, and `parseDecimal` becomes a wrapper — not a deletion.** `D7` says *"deprecation
with a date, never withdrawal"*, and `21` has a live caller:

```ts
/**
 * @deprecated since wave 1a; removed no earlier than 2027-03-01. Use `parseExact`,
 * which names the seam so a refusal says where the amount came from. This wrapper
 * exists so `21`'s outbound validation keeps compiling across the cutover; it adds
 * NO validation of its own and MUST NOT grow any.
 */
export function parseDecimal(currency: CurrencyCode, text: string): Money {
  return fromMinor(currency, parseExact(currency, text, { label: 'parseDecimal', seam: 'wire' }))
}
```

One body, one grammar, one set of error codes. `21`'s call site keeps its meaning: the scale check it relies
on is the third row of the refusal table above, now reached through the funnel instead of beside it. The
posture at `02:153` — *"throws a `ContoException`; no money function returns `null` to mean failed"* — is
preserved by construction, since `parseExact` is the thing that throws. The two edits this needs in documents
this one does not own are listed in `patchesNeededInExistingDocs`, and invariant 100's "one codec" is true only
once they land.

### 1.3 Where it runs

Three sites, and naming them is half the fix, because `F2`'s real finding is not that the check is wrong but
that there is no place it happens.

**`validate_config.ts`, through `fail()`.** Every declared amount in `config.conto` — a currency's scale, the
magnitude ceiling, a shipped rate card's `scaled`, a catalogue price — is asserted at boot. Two new siblings
of `assertBoundedInteger` (`packages/ai/src/validate_config.ts:2618-2632`) live in the same file and route
through the same `fail()`:

```ts
/** A tunable bigint knob, when present, must be a non-negative exact amount no larger than `max`. */
function assertBoundedBigInt(label: string, value: unknown, max: bigint): void
/** A declared amount, when present, must survive `parseExact` under its currency. */
function assertExactAmount(label: string, currency: unknown, value: unknown): void
/** A scale, when present, must be an integer in [0, max]. ZERO IS VALID — see below. */
function assertBoundedScale(label: string, value: unknown, max: number): void
```

They are siblings and not a generalisation of `assertBoundedInteger` for the reason the house already gave
itself for keeping three block-scoped range variants rather than one: the message has to name the block, and
a bigint bound cannot be compared with `<=` against a `number` without the coercion this whole document
exists to prevent.

`assertBoundedScale` exists for a sharper reason, and its absence would have been a baked assumption hidden
inside a helper reuse. The house helper is
[`assertBoundedInteger`](packages/ai/src/validate_config.ts#L2626-L2632), and its body is verified:

```ts
if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > max) { fail(…) }
```

`value <= 0` — so it refuses **zero**. A scale of 0 is not a degenerate input, it is JPY, KRW, VND, CLP and
XOF, and it is any rate quoted in whole minor units. Reusing `assertBoundedInteger` for `scale` would make
this bundle refuse to boot for every zero-decimal currency on earth, in a document whose whole subject is not
assuming what a number is. **Every scale assertion in this document uses `assertBoundedScale`** — the
rate-card `scale` in this section and `MAX_CONTO_CURRENCY_SCALE` in §5.3 — and `assertBoundedInteger` keeps
the knobs where a zero really is meaningless, such as the basis-point ceiling in §5.2.

**Rate-card registration, and `UnitRate`'s missing constructor.** `defineRateCard` "returns its argument and
dies in the compiler" (`07-public-surface.md` §2), which is the correct posture for a *typo* and no posture at
all for a JavaScript host. The runtime half is at registration: the registry's `register()` runs `parseExact`
over every `scaled` and every fixed amount in the card, plus `assertBoundedScale('scale', …, MAX_RATE_SCALE)`,
and refuses the card whole. A rate card is host **data** with a validity window, so this runs again whenever a
card enters, not only at boot — which is the difference between this and the config assertion, and why both
exist.

Registration alone does **not** close `F15`, and the first draft claimed it did. The finding's verdict says it
in terms: *"`UnitRate` is the only money type with NO entry constructor and no fail-posture row."* A check at
registration is a **place**, not a funnel. `applyRate(rate: UnitRate, …)` takes a structurally-typed object,
so a `UnitRate` literal built anywhere but the registry — a test helper, a migration backfill, a preview quote
assembled in a controller — reaches the pricing path having passed nothing, and that is the `scaled = -3n`
vector exactly. So `UnitRate` gets what every other money type in this document has:

```ts
/** The ONLY constructor. `scaled` is a Minor, so a negative rate is unrepresentable; scale 0 is valid. */
export function unitRate(model: RateModel, scaled: Minor, scale: number): UnitRate
```

`scaled: Minor` rather than `bigint` is the same compile-tier move `signedDelta` makes, and it is what turns
"the registry checks it" into "there is no other way to have one". Its fail-posture row is in the table below,
which is the other half of the finding's sentence. Branding `UnitRate` so a bare object literal does not
satisfy it is what makes the constructor mandatory rather than customary; without the brand this is a
convention, and the finding was specifically about a convention.

**The AI cost bridge.** `02-money-and-parties.md` specifies this bridge as a currency check only, and the
audit is right that the value side is unguarded — but the premise that there is *no* runtime numeric check
anywhere is false and the true shape is narrower and more interesting. `packages/ai/src/validate_config.ts:1887`
checks only that `cost.priceBook` is a function; its **return** is checked at request time by
`isModelPrice` (`packages/ai/src/gateway/cost_gate.ts:439-450`), whose leaf predicate is:

```ts
function isPriceComponent(value: unknown): boolean {                 // cost_gate.ts:456-458
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}
```

Finite, non-negative, **and not integral** — while `ModelPrice`'s own docblock
(`packages/ai/src/define_config.ts:515-519`) says "Integers because the kernel's quota rail floors and its Lua
does integer arithmetic, so a fractional price would be silently truncated somewhere further down where
nobody would see it". The package states the requirement and does not check it. Inside AI that costs a
rounding in a reservation estimate (`perThousand` is `Math.ceil((tokens * rate) / 1000)`,
`cost_gate.ts:398`). Crossing into conto it costs money, because that same number becomes an entry.

So the bridge check grows from one clause to three. **It does not grow at boot**, and the first draft of this
document had it there, which was a direct violation of `00-foundation.md` §5.9: *"Every new host seam ships
BOTH a `typeof === 'function'` boot check AND a request-time fail-closed consumer. Boot validation never
inspects a hook's return value: the return-shape guarantee is the request-time gate."* The precedent is not
prose, it is a docblock next door — `assertResidencyConfig` in `packages/ai/src/validate_config.ts` says of
its own hook that *"its return shape … is resolved and validated at request time, fail-closed, by the
residency gate; a malformed return there refuses remote egress rather than aborting the boot."* Calling a
host's `priceBook` at boot also gives it something §5.9's shape never gives it: an unbounded await on the
deploy path. A price book that fetches a remote price sheet would hang the deploy, and this document had no
posture for that. Three clauses, at three different times, each where the house already puts it:

1. **Boot, through `fail()`** — `config.ai.cost.currency` is declared in `config.conto.money.currencies`, and
   `config.ai.cost.priceBook` is a `function`. Shape only. No invocation.
2. **Request time, fail-closed** — every component of a returned `ModelPrice` is admitted by
   `exactComponent()` below, so a fractional, non-finite, negative or unsafe-magnitude component refuses
   **that request** with `amount_not_exact` rather than aborting a boot that a thousand healthy tenants were
   relying on. This is the gate; 1 and 3 are its neighbours.
3. **Operator-invoked, bounded** — the catalogue sweep. `conto.ai_price_book_exact`, severity `warn`,
   capability `ledger`, `reads: 'primary'`, spec
   `tests/@guarantees/behavior/integration/behavior_conto_price_book_catalogue.spec.ts`. It exercises
   `priceBook` against the **declared model catalogue** — which conto has and AI does not — reports how many
   models it priced, and **zero is a failure**: a price book that answers `null` to everything is otherwise
   indistinguishable from one that was never called. Each invocation is **raced against a fixed deadline
   rather than merely cancelled**, on the `RerouteResolver` mould (`define_config.ts:503-511`, verified
   verbatim: *"raced against a fixed one-second deadline rather than merely cancelled"*), because a resolver
   that ignores its signal would otherwise add its own wait to a sweep over a whole catalogue. A hook that
   throws is one failed row naming the model, not a failed sweep.

Moving the sweep off the boot path costs the thing that made boot attractive: a price book that answers
`null` for a catalogue entry is now a 402 at the first request for that model instead of a refusal at deploy.
That is the trade §5.9 already made for every other host seam in this repo, and a document that took the
opposite side of it for one hook would owe an amendment to §5.9 rather than a paragraph here. It does not
have one, so it complies.

**Clause 2 cannot be `parseExact` itself, and an earlier draft wrote that it was.** `MoneyInput` is
`bigint | string` and §1.2's *first* refusal row is `typeof value === 'number'`, structurally, deliberately.
A `ModelPrice` component is a JS `number`: `isPriceComponent` is
`typeof value === 'number' && Number.isFinite(value) && value >= 0` and `ModelPrice`'s docblock specifies
integer micro-units. So routing components straight through `parseExact` refuses `{ input: 3, output: 15 }`,
a perfectly correct price book, with `amount_not_exact` on **every** request. That is the same shape as a
control that fail-closes the correct configuration, and it landed in text this document rewrote for a
different reason.

The seam is real and the funnel is still the answer; what was missing is the one step that turns a host's
`number` into something `MoneyInput` admits, and it is the step that does the actual checking:

```ts
/**
 * The ai-cost seam's adapter. A `number` arrives here because the host hook's contract
 * is a number; this is where it stops being one. Refuses before converting, never after.
 */
function exactComponent(currency: CurrencyCode, value: unknown, label: string): Minor {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)
      || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new ContoException('amount_not_exact', { seam: 'ai-cost', label })
  }
  return parseExact(currency, BigInt(value), { label, seam: 'ai-cost' })
}
```

The order is the point. `Number.isInteger` is checked **before** `BigInt(value)`, because `BigInt(3.5)` throws
a `RangeError` rather than returning anything, and a `RangeError` escaping the money `catch` is `T10`'s shape
again. `Number.MAX_SAFE_INTEGER` is checked because above it a `number` has already lost the very precision
the conversion is supposed to preserve, and `BigInt(9007199254740993)` returns `9007199254740992n` without
complaint. Everything after the conversion is `parseExact`'s job and is not restated: the magnitude ceiling,
the scale, the seam-tagged refusal. There is one codec, and this is an adapter into it rather than a second
one.

**And it earns a one-line patch to AI**, which is where the defect actually is: `isPriceComponent`
(`cost_gate.ts:456-458`) gains `Number.isInteger(value)`. `ModelPrice`'s own docblock demands integers and the
predicate does not check it, so AI floors a fractional price into its quota rail today. Fixing it there rather
than compensating here means conto's adapter is a boundary check and not a workaround for a sibling
package's bug.

### 1.4 The bounds, and where each lives

All of them live in `src/constants.ts`, the house location (`packages/ai/src/constants.ts`); `src/isthmus/`
holds guard registries and not numbers.

| Constant | Value | Tunable through | Why that number |
|---|---|---|---|
| `CONTO_EXACT_NUMERAL_MAX_DIGITS` | 40 | **Not host-tunable** | bounds a parse input on an unauthenticated path; matches the AI bound so one grammar has one ceiling |
| `DEFAULT_CONTO_CURRENCY_SCALE_CEILING` | 6 | `config.conto.money.maxCurrencyScale` | covers every ISO 4217 currency (the widest is 4, CLF) with headroom, and is the number a host that never leaves fiat should keep |
| `MAX_CONTO_CURRENCY_SCALE` | 18 | ceiling on the knob | a resource bound, not a taxonomy: 18 fraction digits is where a decimal string stops being a cheap parse, and it is the widest scale in circulation (a wei-denominated asset) |
| `DEFAULT_CONTO_MAX_AMOUNT_MINOR` | `10n ** 15n` | `config.conto.money.maxAmountMinor` | ~10 trillion units at scale 2: above any single legitimate **movement**, which is the only thing this bound bounds |
| `MAX_CONTO_MAX_AMOUNT_MINOR` | `10n ** 17n` | ceiling on the knob | two orders of magnitude under `9_223_372_036_854_775_807`, so a movement can never be within one multiplication of the column's own limit |
| `MAX_CONTO_TAX_BOUND_BASIS_POINTS` | 100_000 | ceiling on the knob in §5.2 | 1000 % is nobody's tax rate; it is a sanity ceiling on a config integer, which is what keeps it out of `check-conto-no-baked-tax`'s way |

Every one of them is asserted in `validate_config.ts` naming the `MAX_` constant, never a literal, per
`00-foundation.md` §5.8 — the scales through `assertBoundedScale` (§1.3), so a zero-decimal currency boots.

**Why the scale ceiling is a pair and not a hard cap.** The first draft made `MAX_CONTO_CURRENCY_SCALE = 6`
non-tunable and justified it with *"ISO 4217's widest is 4"*. That is a registry baked into a bundle titled
universal monetization, and `D1`'s list — *"not provider prices, not countries, not tax rates"* — is exactly
this species: a permanent refusal derived from one authority's idea of what a currency is. The sibling
package next door already treats the concept as opaque, calling `cost.currency` *"an opaque accounting label
such as USD"* (`packages/ai/src/validate_config.ts`). A scale-8 asset boots under the pair and does not under
the cap, and the operator who needs one has a knob instead of a fork. `§5.8` permits a non-tunable hard cap
when it carries *"Not host-tunable"* in its JSDoc; it does not require one, and here it would cost more than
it buys. The `MAX_` that remains is a cost bound and is defended as one.

**Why the magnitude rationale changed.** The first draft justified `10n ** 15n` as *"far enough below `int8`
max that a **sum** of them still fits"*. That is arithmetic that does not hold and it would have been the
only thing a future maintainer had when deciding whether to raise it: `9.22e18 / 1e15` is **9,223** addends
at the default and **92** at the knob's ceiling, and a ledger passes nine thousand entries in its first busy
month. The ceiling is a **per-movement bound only**. It says nothing about a fold, and the fold's overflow is
held where folds are held — at the engine, verified:

| What overflows | Raises |
|---|---|
| `9223372036854775807::int8 + 1::int8`, i.e. the balance trigger's own increment | **`22003` `bigint out of range`** |
| a `sum()` cast back to `int8` past the limit | **`22003`**, from `numeric_int8` |

`sum(bigint)` itself returns **`numeric`**, which is arbitrary-precision and does not overflow — so an
aggregate is safe and it is the *materialised balance column* that has a limit. `22003` is therefore a real
posture and not a decoration: a balance that would exceed `int8` fails the trigger's UPDATE and the movement
does not commit, which is the correct answer and the one a `CHECK` could not give. Raising
`maxAmountMinor` toward its ceiling shortens the runway to that refusal; it does not create a silent wrap.
That, and not a false division, is the sentence to read before changing the number.

### 1.5 The matcher, and the fixtures that actually run

The first draft specified a seventh consumer of `MONEY_CRITICAL_MODULES` (`12-system-of-record.md` `SR2`): a
regex scanner over the same module list the **eslint block** — `SR2`'s consumer **one** — already covers. That
is a second validator by any name, and the weaker of the two. A regex matches `Number(` unreliably (it cannot
tell a call from a substring in a comment), and the two shapes that matter most it cannot match **at all**:
unary plus is one character, and `* 1` is punctuation. So this rule goes where `SR2` already put it.

**Consumer one, extended.** The eslint block scoped to `MONEY_CRITICAL_MODULES` gains a `no-restricted-syntax`
entry per shape. AST selectors, executed against a fixture through the repo's own eslint before being written
here — all five matched, and the known-good `minorFromRow(row.amount)` line matched none:

| Selector | Catches | Why it is on the list |
|---|---|---|
| `CallExpression[callee.name='Number']` | `Number(row.amount)` | the egress half (§4.4) |
| `CallExpression[callee.name='parseInt']`, `…='parseFloat'` | `parseInt(row.amount)` | the same, spelled differently |
| `UnaryExpression[operator='+']` | `+entry.amount` | **two characters**, and the egress half structurally could not see it |
| `BinaryExpression[operator='*'][right.value=1]` | `row.amount * 1` | the other punctuation coercion |
| `CallExpression[callee.object.name='Math'][callee.property.name='round']` | `Math.round(n * 10 ** scale)` | **`F2`'s named vector**, and it lives *inside* `src/money/` where the `BigInt(` ban does not reach |
| `CallExpression[callee.name='BigInt']`, outside `src/money/` | `BigInt(row.amount)` | the ingress half: anything turning a foreign value into a bigint outside the codec is a second codec |

`Math.round(` is the row that closes `F2` rather than deflecting it. The finding names that exact expression
as what an implementer writes to satisfy `scaled: bigint` from a host's fractional `number`, and every earlier
mechanism in this document misses it: it is not a `number` at a public signature, it never passed `parseExact`
because it originated in our own arithmetic, and the ingress ban is scoped to outside `src/money/` — which is
precisely where it would be written. Rounding a rate is `applyRate`'s job with the mode the rate declares
(`22-…`), so inside `src/money/` there is no legitimate `Math.round` to weaken the rule against later, which
is the `N13` test a scoped ban has to pass.

**`check-conto-money-boundary.mjs` still exists, and it is now only what eslint cannot do**: the literal-SQL
projection rule of §3.3, which lives inside string literals where no TypeScript AST rule can reach. Registered
in `scripts/check.mjs`, corpus from
`readTrackedFiles(root, { subject: 'conto money boundary', dirs: [...] })` so an empty corpus throws rather
than reporting a clean bill of health (`scripts/lib/tracked-files.mjs:75-81`). It prints the file count and
the intersection size against `MONEY_CRITICAL_MODULES` — it references that literal, it does not write a
directory list of its own — and reports **both** floors, because one of them was inert:

- an empty intersection is a failure, the shape `scripts/check-ai-invariant-1.mjs:189-193` names; and
- **the intersection must be the whole of `MONEY_CRITICAL_MODULES`.** "Not empty" is satisfied by one module
  out of thirteen overlapping, which catches a directory being renamed and misses twelve money modules falling
  out of scope — per `SR2`, *"exactly what nobody would see today"*. The floor that means something is set
  equality, and a module in the literal that the corpus does not reach is named in the failure.

**How the control fixtures RUN**, which the first draft did not say. It shipped them "in the scanner's
`--self-test`", and that flag is executed by **nothing**: verified, `scripts/check.mjs` invokes every scanner
with no arguments, no `package.json` script and no CI step passes it, and no spec under `packages/*/tests`
calls it. The flag exists in ten scanners and shipping a detector's calibration behind it makes the
calibration a file, not a check. So each detector is a **pure exported function** and an architectural spec
under `tests/@architecture/docs/` calls it against both fixtures — the pattern
`check-no-silent-catch.mjs`'s own header points at, and the one thing that makes a known-bad fixture a gate
instead of documentation. The four cases it is called against are §3.3's, stated there beside the rule they
calibrate rather than copied here.

The eslint half needs no fixture harness of its own: a rule that does not fire is a lint run that passes over
a file that should have failed, so its control is a fixture file under `tests/@architecture/boundaries/`
linted by the same spec, asserting one error per shape in the selector table above and none on the known-good
line beside them.

**Honest limit, stated here rather than in the honesty bound because it belongs next to the mechanism:** all
of this sees our source and nothing else. `Number(row.amount)` in the host's own `app/` is invisible to
eslint's scoped block, to the scan, to the api-extractor golden and to every other gate in this bundle.

---

## 2. The sign

### 2.1 `Minor` is non-negative, and the constructor is where that becomes true

`Minor` is documented "Unsigned" in a docblock and enforced by nothing; `fromMinor(currency, minor: bigint)`
takes a raw bigint and `02`'s fail-posture table has no row for it. The consequence `F15` traces is exact and
it is the worst one in this document: `signedDelta(type, direction, amount)` turns direction into a sign, so
a **negative amount inverts the direction**. A rate card row with `scaled = -3n` makes every `wallet.consume`
credit the wallet. The legs balance, so the deferred double-entry trigger passes; the balance rises, so the
overdraft `CHECK` never fires; the entries are well-formed, so the chain verifies and the immutability
triggers preserve them forever.

```ts
/** Refuses a negative: `amount_negative`. A change in an amount is `SignedMinor`, not a negative `Minor`. */
export function fromMinor(currency: CurrencyCode, minor: bigint): Money
```

Zero is admitted. A document line of zero is legitimate (a zero-rated tax line, a fully discounted item, an
allowance drawn to nothing), and refusing it here would push hosts into representing "no charge" as the
absence of a line, which is worse.

### 2.2 The engine: two bounds, not one

The engine holds the sign, and it holds it in the shape that stays total as tables are added:

```sql
-- Wave 1a, before the first money column exists.
CREATE DOMAIN conto_minor AS bigint
  CONSTRAINT conto_minor_non_negative CHECK (VALUE >= 0);
```

Every unsigned money column in every `billing_*` money table is `specificType('amount', 'conto_minor')`. A
domain rather than a per-table `CHECK` because a per-table `CHECK` is a thing somebody remembers: the
thirteenth money table added in wave 7 gets the bound for free, and a column that does not carry the domain
is visible to a scan traced from invariant 13's reviewed column allowlist. Signed columns (`balance`, a
checkpoint delta) stay plain `bigint` and say so in a comment: giving them a domain with no constraint buys a
name and costs a schema object.

**A domain is a schema-scoped object, and this bundle has money columns in more than one schema.** Writing
one `CREATE DOMAIN` and calling the invariant engine-tier is the mistake that would make invariant 101 hold in
whichever single schema the statement happened to run in. Invariant 33b puts money tables in the **tenant**
schema under `placement: 'tenant'`; `03-ledger-and-data.md` §7 puts them on `BackofficeBaseModel` under
`placement: 'backoffice'`; and both placements ship. Executed against a live PG 16:

| Topology | search_path the driver sets | Where an unqualified `CREATE DOMAIN` lands | Does an unqualified column type resolve |
|---|---|---|---|
| `schema-pg` (the default) | `[tenant_<id>, extensions]` (`schema_pg_driver.ts:48`) | the tenant schema | yes, in the same schema |
| `database-pg` | **deleted**, `connection.database` overridden (`database_pg_driver.ts:51-58`) | **wherever `"$user", public` resolves**, which is not always `public` | yes, but not always in the schema the migration's author expected |
| backoffice | the host's `backoffice` search_path, which the package never sets (`tenant_adapter.ts:49-60`) | **wherever the host's path points** | not reliably |

The failure is not theoretical: `CREATE DOMAIN conto_probe.conto_minor …` followed by
`CREATE TABLE conto_other.t (amount conto_minor)` raises **`42704 type "conto_minor" does not exist`**. So
the mechanism, not one statement:

- **Per tenant schema / per tenant database, the domain is created by a per-tenant migration that travels
  compiled inside the package** and is run by `tenant:migrate` and by `healTenant`
  (`03-ledger-and-data.md`:97-99). It creates the domain **unqualified**, so it lands wherever that tenant's
  own path points — which is the tenant schema under `schema-pg` and that tenant's `public` under
  `database-pg`, both verified above. Money tables in the same chain then reference it unqualified and
  resolve to the domain their own tenant just got. This is also why the migration cannot ask which tenant it
  is: it does not need to, and a per-tenant migration is not told (`db.md` §9 trap 13).
- **It sorts before every money table in that chain**, on Lucid's filename ordering
  (`check-migration-order.mjs`), and the integration pass could not give it an ordinal that does. The domain
  must precede the first unsigned money column, which is `billing_ledger_entries.amount` in
  `0012_create_billing_ledger_core_tables`, and `0007` through `0011` were already taken. Ordinals are
  append-only across the whole directory and the only free ones are above `0044`.

  **So the `CREATE DOMAIN` is the first statement of `0012` rather than a stub of its own**, which is
  `11-migrations.md` §6's own granularity rule applied rather than bent: *group where partial application
  would be dangerous.* A domain with no columns using it is harmless; money columns created without their
  domain are plain `bigint` forever, and invariant 101 is explicit that this cannot be retrofitted once
  entries exist. Those two facts point the same way. `0012` runs in every placement the money tables run in,
  so the three-schema argument above is unaffected: the domain is created wherever the tables it types are
  created, in the same statement batch, and the ordering edge stops needing to be declared because there is no
  longer a cross-stub edge to declare.

  The alternative was to renumber the conto block so the domain could take `0007`. That is legal exactly once,
  because `MIG5` binds only **published** basenames and nothing above `0006` has ever shipped, and it was
  rejected on evidence rather than on principle: the corpus carries 148 four-digit ordinal references, of
  which several belong to `packages/billing`'s shipped `0001`–`0006` and several more to the AI package's own
  unrelated `0001`–`0005`. A mechanical shift cannot tell those apart, and a hand shift over 148 references is
  the kind of change that is wrong in one place and silent about it. If the domain is ever wanted as its own
  file, the renumber is still free until conto's first release, and this paragraph is the record of why it was
  not taken now.
- **In the backoffice schema the domain is created and referenced QUALIFIED**,
  `"<backofficeSchemaName>".conto_minor`, through `qualifyBackofficeTable`'s own identifier policy. Not by
  preference: the package deliberately qualifies every backoffice write precisely because the backoffice
  search_path is the host's and not ours (`tenant_adapter.ts:49-60`). An unqualified domain reference in a
  backoffice migration is the same defect that comment exists to prevent.
- **`CREATE DOMAIN IF NOT EXISTS` does not exist in PostgreSQL.** The migration is made re-runnable the way
  the repo's other DDL is, with a `DO $$ … EXCEPTION WHEN duplicate_object THEN NULL; END $$` wrapper, so a
  re-heal converges rather than colliding — the property `tenant_healer.ts:184-190` requires of any
  migration that might be re-run.

**And a coverage check, because "the migration ran" is not "the column carries it".** The
`to_regclass`-style silent skip is this repo's documented way of shipping zero protection with a green
migration (`db.md` §9 trap 3). So `conto.money_columns_domained`, severity `error`, capability `ledger`,
`reads: 'primary'`, spec
`tests/@guarantees/isolation/integration/isolation_conto_minor_domain_present.spec.ts`, asks the catalog
directly, per schema, and reports **set equality** against invariant 13's reviewed money-column allowlist
rather than presence:

```sql
SELECT cn.nspname AS schema, c.relname AS table, a.attname AS column,
       tn.nspname AS type_schema, t.typname, t.typtype
  FROM pg_attribute a
  JOIN pg_class c  ON c.oid = a.attrelid
  JOIN pg_namespace cn ON cn.oid = c.relnamespace
  JOIN pg_type t   ON t.oid = a.atttypid
  JOIN pg_namespace tn ON tn.oid = t.typnamespace
 WHERE a.attnum > 0 AND NOT a.attisdropped
   AND cn.nspname = ANY($1) AND c.relname = ANY($2)
```

A money column reads `typtype = 'd'` and `typname = 'conto_minor'`; anything else — a plain `int8`, a
different domain, a column in a schema the sweep did not reach — is a row in the failure, named. Verified:
the query distinguishes `typtype='d'` from `typtype='b'` on the same column name in two schemas of one
database.

Because it is a **per-schema** coverage check, invariant 101's "cannot be retrofitted" note is stated where it
belongs: the constraint must arrive before the first entry **in each schema it will ever guard**, and a
tenant provisioned after the domain migration exists gets it from the same chain every other tenant ran. A
tenant provisioned *before* it is the retrofit case, and the doctor row above is what finds one.

**"Per schema" is only half the axis, and under `database-pg` it is the wrong half.** §2.2's own topology
table two pages up says a `database-pg` tenant lives in **its own database**: the driver deletes `searchPath`
and overrides `connection.database`
([database_pg_driver.ts:51-58](packages/core/src/services/isolation/database_pg_driver.ts#L51-L58)). A
`pg_attribute` query is scoped to the database the connection is attached to, so a sweep that binds a list of
schema names into `$1` on one connection cannot see a single `database-pg` tenant's columns. It returns zero
rows for them, set equality is computed over an empty observed set, and the check reports the failure it
finds rather than the tenants it never reached. That is `db.md` §9's trap 3 again, in the check written to
close trap 3.

So the sweep's iteration axis comes from the isolation driver rather than from this document:

| Placement | What the sweep iterates | Round trips |
|---|---|---|
| `schema-pg` money tables | the tenant **schema list**, all in one `= ANY($1)` on one connection | one |
| `backoffice` money tables | the backoffice schema on the backoffice connection | one |
| `database-pg` money tables | the tenant **connection list**, the same query per connection with `$1` = that database's schema | **one per tenant** |

The third row is an O(tenants) cost and it is why this is a doctor check rather than a boot probe: §1.3's
posture is that boot does not do unbounded work, and a `database-pg` host with ten thousand tenants would pay
ten thousand round trips on the deploy path. As a doctor row it takes `17-database-trust-model.md` §4.4's
`per-tenant` sweep posture, batched at `conto.operations.sweepBatchTenants`, and reports how many tenants it
reached alongside what it found. **Reaching zero is a failure**, on the same rule §1.3's catalogue sweep uses:
a coverage check that visited nothing agrees with a coverage check that found everything, and the two must
not be indistinguishable.

And on top of the domain, one strict `CHECK` where zero is also wrong:

```sql
ALTER TABLE billing_ledger_entries
  ADD CONSTRAINT billing_ledger_entries_amount_positive CHECK (amount > 0);
```

A leg that moves nothing is not a leg. It occupies a `seq` in the chain, it survives every immutability
trigger, and it makes a reconciliation report a movement where none happened. Two bounds at two tiers with
two reasons is more to hold in the head than one; writing one bound and letting the other be implied is how
the reason gets lost.

**The `database-pg` row was written as `public` and that is only true when the host is lucky.** Executed on
PostgreSQL 14.24, the corpus floor: with the server default `search_path` of `"$user", public`, a role
`tenantx` connecting to a database that also holds a schema named `tenantx` issues an unqualified
`CREATE DOMAIN unqualified_probe AS bigint`, and `pg_type.typnamespace` resolves to **`tenantx`**, not
`public`. The `"$user"` element is not decoration; it is the first element, and it wins whenever a schema of
the role's name exists. A `database-pg` host that provisions one database per tenant and also names a schema
after the connecting role therefore gets the domain in that schema, and every unqualified money column in
`public` resolves to nothing, which is `42704` at migration time rather than a silent skip. That is the good
failure, and it is still a failure the design should not depend on avoiding.

So the domain migration **schema-qualifies its `CREATE DOMAIN`** rather than trusting the path, in all three
placements, and `conto.money_columns_domained` already reports the type's own `nspname` (it selects
`tn.nspname AS type_schema`) so a domain that landed somewhere unexpected is a named row rather than a
mystery. The qualification target is the same one the placement resolves for the table: the tenant schema
under `schema-pg`, `public` under `database-pg`, and the resolved backoffice schema for backoffice tables.

**Both constructs carry unchanged on the floor, and this is now executed rather than assumed.** On 14.24:
`CREATE DOMAIN conto_minor AS bigint CONSTRAINT conto_minor_non_negative CHECK (VALUE >= 0)` is accepted and
refuses `-1` naming the domain constraint; `ALTER TABLE … ADD CONSTRAINT … CHECK (amount > 0)` is accepted and
refuses `0` naming the table constraint; `CREATE DOMAIN IF NOT EXISTS` is `syntax error at or near "NOT"`,
which is why the migration takes the `DO … EXCEPTION WHEN duplicate_object` wrapper above, and that wrapper
was executed and converges. Neither construct needs `NULLS NOT DISTINCT`, `MERGE`, `security_invoker` or
anything else above the published floor.

### 2.3 The `SignedMinor` bridge: a producer, a consumer, and an algebra

`SignedMinor` appears three times in the corpus with no producer, no consumer and no operations, which makes
the two-brand answer to `S9`/`T6` true only on paper. It gets exactly one of each, and a closed set of
operations, because "the money API has no subtraction" is why every proration difference and every refund
bound is currently computed in raw `bigint` and re-enters through an unchecked constructor.

```ts
// src/money/signed.ts

/** A currency-tagged signed delta. `SignedMinor` is the untagged scalar it carries. */
export interface SignedMoney { readonly currency: CurrencyCode; readonly delta: SignedMinor }

/** The ONLY producer of a SignedMinor. Takes an UNSIGNED amount, so an inverted direction is unrepresentable. */
export function signedDelta(type: AccountType, direction: Direction, amount: Minor): SignedMinor
/** The ONLY consumer. The inverse, total by construction. */
export function toEntry(s: SignedMinor): { readonly direction: Direction; readonly minor: Minor }

/** The bridge, both ways. Every operation below is on the TAGGED type; nothing operates on a bare SignedMinor. */
export function signedMoney(currency: CurrencyCode, delta: SignedMinor): SignedMoney
export function zeroSigned(currency: CurrencyCode): SignedMoney

export function negate(s: SignedMoney): SignedMoney
export function compareSigned(a: SignedMoney, b: SignedMoney): -1 | 0 | 1
export function difference(a: Money, b: Money): SignedMoney              // the one proration/refund needs
export function absolute(s: SignedMoney): Money
```

**The bridge is the fix, and its absence was a real defect.** As first printed, `signedDelta` returned a
`SignedMinor`, `toEntry` consumed one, and every operation in the algebra took a `SignedMoney` — with no
function between the two. Nothing produced by "the ONLY producer" could be fed to any operation in the
algebra, and invariant 38's use (`compareSigned` over `difference`) needed a zero the surface did not offer.
`signedMoney` and `zeroSigned` are those two functions. The division of labour is worth stating because it is
what keeps the two types from becoming one: **`SignedMinor` is the scalar the ledger row carries and the
hydrator produces (`signedMinorFromRow`, §3.2); `SignedMoney` is that scalar with its currency, and it is the
only thing the algebra operates on.** A `SignedMinor` never crosses a currency boundary because it never
crosses any boundary at all — it goes straight into `signedMoney` or into `toEntry`.

`signedDelta` taking `Minor` rather than `bigint` is the whole mechanism, and it is **compile-tier**: the
inversion `F15` describes stops being a runtime hazard and becomes a value that cannot be constructed, since
the only routes to a `Minor` are `fromMinor` and `minorFromRow`, and §2.1 and §3.2 make both of them refuse a
negative. `NORMAL_BALANCE: Record<AccountType, NormalBalance>` stays where `03-ledger-and-data.md` puts it
and remains the single place direction becomes a sign.

`difference` is what closes invariant 38's cumulative-refund bound honestly: the bound is a comparison of two
`Money` values in one currency, so it is `compareSigned` over `difference`, not a subtraction in raw bigint
whose negative result would *reduce* the cumulative sum it is compared against.

**There is no `addSigned`, and that is a correction.** The first draft declared
`addSigned(a: SignedMoney, b: SignedMoney)` without naming `MoneyBag` once — a second reducer over
currency-tagged amounts, in a corpus where invariant 17 is held by *"`MoneyBag` as the only reducer"*. Either
that invariant was already false or this document was about to make it so, and a second reducer nobody noticed
is the exact shape of the defect this bundle exists to prevent. **Summation over signed deltas is `MoneyBag`'s,
and invariant 17 does not change.** `MoneyBag` gains the ability to hold a `SignedMoney` — one type parameter,
not a second implementation — and it keeps the single-currency refusal (`D6`) that made it the only reducer in
the first place. The operations that remain above are deliberately the ones that are **not** reductions:
`negate` and `absolute` are unary, `compareSigned` and `difference` are binary and total, and none of them
folds a sequence. A fold is where a currency mix hides, which is why the fold has one home.

### 2.4 The injected mutations

Five raw-SQL mutations, bypassing the ORM, each with its outcome. Without them these are triggers and
constraints we believe in rather than ones we know exist. Every row below was **executed** against a live
PostgreSQL 16 before it was written here; the SQLSTATEs and the two written values are observed.

| Injected, as raw SQL | Outcome | Proves |
|---|---|---|
| a balanced pair of entries both with `amount = -100` | **`23514`**, `conto_minor_non_negative` | the domain, and that a balanced pair does not buy its way past it |
| an entry with `amount = 0` | **`23514`**, `billing_ledger_entries_amount_positive` | the strict `CHECK`, which the domain alone would admit |
| an entry whose amount is bound as the parameter `'40.2'` | **`22P02`** | the parameterised engine backstop for §1 |
| **`VALUES (40.2)` as a numeric literal** | **no error; the row stores `40`** | the hole is real and is where the honesty bound says it is |
| **`VALUES (-0.4)` as a numeric literal** | **`23514`**, `..._amount_positive` — *not* the domain | which constraint actually catches a small negative literal |

The third row proves the engine backstop for §1: a fractional amount sent as a **parameter** dies at the
INSERT, because node-postgres sends parameters as text and the server parses `'40.2'` as `int8`. Verified
three ways — a typed `PREPARE`, a `PREPARE` over the domain, and a bare `'40.2'::int8` — all
`22P02 invalid input syntax for type bigint`.

**The fourth and fifth rows are the ones the first draft was missing, and they are the reason it needed
them.** The honesty bound identifies the `numeric`→`int8` assignment cast as the one hole the engine cannot
close, and *nothing in the mutation table exercised it* — so a later change that "fixed" a bare-literal path
by adding a cast would have made the document's most important admission quietly false, with every test still
green. Row four is a **characterisation test**: it asserts the row is written and equals `40`, and it fails if
that ever becomes a refusal, at which point the honesty bound is what needs editing. Verified: `40.2` → `40`,
`40.6` → `41`; the cast rounds, it does not truncate, and it happens **before** any domain, `CHECK` or trigger
is consulted.

Row five is the detail that would otherwise be guessed wrong. `-0.4` does **not** trip the non-negative
domain — it rounds to `0` first, and it is the strict `amount > 0` `CHECK` that refuses it, with the
constraint name to match. That is the concrete reason §2.2 keeps two bounds at two tiers instead of implying
one from the other: at the literal boundary the two constraints catch different inputs, and a document that
had written only the domain would have claimed a refusal the domain does not make.

These five contribute **rows** to `DB_GUARANTEE_PROOFS`; the shape of `DbGuaranteeProof` belongs to
`23-the-invariant-ledger` and is consumed, not redefined. Two of them need something the classic
SQLSTATE-only shape does not carry: rows four and five need `expect` to admit a **non-SQLSTATE outcome** —
"the statement succeeds and the stored value is `40`". If that field does not exist in 23's literal, this
document's proof rows cannot be expressed and say so rather than degrading into a comment.

---

## 3. The read hop: a driver value is not a `bigint`

### 3.1 What actually comes back, and who owns the parser

`D5` says "bigint in the database" and stops there. node-postgres returns `int8` (oid 20) and `numeric` (oid
1700) as **JavaScript strings** by default, and its type parsers are a **process-global registry** on the
same `pg` module the host installs (`pg ^8.13.0` in both host apps —
`apps/rental/package.json:52`, `examples/api/package.json:46`) and shares with every satellite. A host that
has run `pg.types.setTypeParser(20, parseInt)` so that its own `COUNT(*)`s come back numeric has, in one
line, outside our package, converted every conto balance, entry amount and `SUM()` into a float-capable
`Number`. No scan in this bundle can see it, `U3` does not ask about it, and invariant 77's grant check looks
at the host's database **role**, never at its client library.

The repo already has this defect shipped, at small scale and in plain sight:

```ts
// packages/core/src/models/satellites/tenant_metric.ts:16-23
@column({ consume: (v: string | null) => (v !== null ? Number(v) : 0) })
declare requestCount: number
```

over `bigInteger` columns (`create_tenant_metrics_table.stub:14-16`). Core's WORM writer does the same to
`seq` (`worm_ledger_writer.ts:257,297`), and AI's `numberFromDb` (`ai_audit_writer.ts:393-398`) at least
names the hazard in its docblock. Three places, one shape, and conto is the one where the value is money.

**Why the engine cannot hold this.** Postgres hands out the correct bytes. The corruption happens in the
client, after the value has left the server, in a registry Postgres cannot observe and we do not own. There is
no `CHECK`, trigger or privilege that reaches it. So this boundary drops to boot plus scan, and the drop is
the mechanism, not an omission.

### 3.2 The two hydrators, siblings of `isPgError`

`TS1` already establishes the shape: one narrower, module-scoped, as the only bridge from `unknown`. That one
is for driver **errors**. This is its twin for driver **values**.

```ts
// src/money/hydrate.ts
/** The ONLY bridge from a driver value into an UNSIGNED `Minor`. Refuses a leading `-`. */
export function minorFromRow(value: unknown, ctx: AmountContext): Minor

/** The ONLY bridge from a driver value into a `SignedMinor`. Admits a leading `-`. */
export function signedMinorFromRow(value: unknown, ctx: AmountContext): SignedMinor
```

Both admit a `bigint` and a canonical decimal string, and refuse everything else — a `number` included, and
a `number` **especially**. Neither can tell an exact `Number` from a lossy one, so neither tries: a numeric
type where a string was expected means somebody replaced the parser, and the honest answer is
`amount_parser_hostile` with the oid in the message, not a silent acceptance of the ones that happen to be
under 2^53.

**Two functions and not one, because the sign is the whole point.** §1.1's grammar is
`/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/` and the leading minus is *in* it. A single `minorFromRow` that
"admits a canonical decimal string" therefore admits a negative, which is a second route to a `Minor` that
refuses nothing — and §2.3's claim that "the only route to a `Minor` is a constructor that refuses a
negative" would be false the moment the first row is read back. It is not an academic split either: invariant
10 says an externally-caused negative balance **is legitimately recorded**, so `balance` and a checkpoint
delta must hydrate as negatives or the refold cannot represent the case the invariant requires.

So the two hydrators pair with two decorators, and the pairing is total:

| Column class | Decorator | Hydrator | Column type |
|---|---|---|---|
| an entry amount, a held amount, a line net — anything invariant 33's tables call an amount | `@minorColumn()` | `minorFromRow` → `Minor` | `conto_minor` (§2.2) |
| `balance`, `held_balance`, a checkpoint delta — anything invariant 9's refold sums | `@signedMinorColumn()` | `signedMinorFromRow` → `SignedMinor` | plain `bigint` |

"A money column is never a bare `@column`" is true of both classes and false of neither, which is what it was
not before. The two decorators are enforced together: §1.5's rule is that a column whose SQL type is
`conto_minor` **or** whose name is on invariant 13's money-column allowlist and is declared with a bare
`@column` is a violation, and the column-class-to-decorator mapping is the pair the check reads.

The arithmetic bounds on the materialised balance columns themselves — `held_balance >= 0`, and the
conditioning of `held <= balance` on the voluntary/external split — belong to `22-allocation-arithmetic`
and are consumed from there. This document owns only how those columns' bytes become JavaScript values.

### 3.3 The two column decorators and the raw-SQL rule

Two read paths exist and they need two mechanisms.

**Through a model.** `03-ledger-and-data.md` §7 puts money models on `BackofficeBaseModel` "exactly like the
five current models", so hydration happens in Lucid's `consume` hook. Conto ships the two decorators of §3.2
and money columns use nothing else:

```ts
/** @column with the unsigned money hooks pre-bound. An amount column is never a bare @column. */
export function minorColumn(): PropertyDecorator        // consume: minorFromRow, prepare: minorToDb, serializeAs: null
/** @column for a column invariant 10 lets go negative: a balance, a checkpoint delta. */
export function signedMinorColumn(): PropertyDecorator  // consume: signedMinorFromRow, prepare: minorToDb, serializeAs: null
```

The precedent is in-house: `packages/crypto/src/models/encrypted_columns.ts:132` already composes
`lucidColumn({ serializeAs: null })` inside its own decorator for the same reason. `serializeAs: null` is
load-bearing rather than tidy: Lucid's `.serialize()` would otherwise put a raw `bigint` into a plain object
on its way to `JSON.stringify`, which is §4's problem arriving through a door §4 does not watch. The model
exposes `get amount(): Money` and `toWire()`; it does not expose the column.

`minorToDb` hands Postgres a **decimal string**, never a JS numeric type: `String(minor)`. The server parses
it as `int8`. Whether node-postgres serialises a `BigInt` parameter correctly stops being a question we have
to answer, and the answer stops being able to change under us in a minor version.

**Through raw SQL.** The fold, the checkpoint sum and reconciliation do not go through a model. There the
rule is a cast in the projection: every money column and every `sum()` of one is selected `::text`. The value
then leaves Postgres as oid 25, so **neither the `int8` parser nor the `numeric` parser is consulted at
all** — verified: under `setTypeParser(1700, parseFloat)`, `sum(amount)` returns a JavaScript `number` and
`sum(amount)::text` returns the exact string. That is the strongest thing available on this boundary and it
costs one cast, and §3.4's `as_plain_text` column is what proves the oid-25 exit itself is still honest.

**The detector, and the honest limit on it.** A token scan for `sum(amount)` is not a detector for this rule.
Money reads here go through Lucid/knex at least as often as through a SQL string, and `.sum('amount')` or
`db.from(...).sum('amount as total')` never produces that token — the house's own named shape would be
invisible to the check that exists to catch it. The rule's stated scope is *every money column and every
`sum()` of one*, and a bare `SELECT amount FROM billing_ledger_entries` has no `sum(` in it either. So the
rule is enforced in two halves, each honest about what it sees:

- **Literal SQL, by scan.** Inside `src/ledger/`, a string literal containing `FROM` and a money-column
  identifier from invariant 13's allowlist — bare, or inside `sum(`/`coalesce(sum(` — that is not immediately
  followed by `::text` is a violation. This is a *textual* check over *text*, which is the one place a regex
  is the right instrument, and it is stated as covering literal SQL only.
- **The builder, by construction, not by scan.** There is no builder-aware static check worth trusting here,
  so the builder path is closed by removing the shape instead of detecting it: money reads that do not go
  through a model go through `foldQuery()` in `src/ledger/`, which is the only place in the package allowed
  to name a money column in a query builder and which appends the `::text` projection itself. The check that
  makes *that* true is the one the repo already ships for this exact job — invariant 63's
  `check-conto-import-closure.mjs`, which gets an entry declaring that `@adonisjs/lucid/services/db` enters
  `src/ledger/`'s graph only through `fold_query.ts`. One closure scanner, one more row in its existing
  `Record`; not a second scanner.

Control fixtures for the literal half, all four cases and not only the `sum()` one:

| Must be caught | Must not be |
|---|---|
| `sum(amount) AS total` | `sum(amount)::text AS total` |
| `SELECT amount FROM billing_ledger_entries` | `SELECT amount::text FROM billing_ledger_entries` |

### 3.4 The boot probe, and the doctor check that re-runs it

A scan is silent at runtime and a cast in our SQL does not cover a host that also replaced the parser for
oid 25. So the boundary gets a boot refusal, on the mould of the RLS catalog probe
(`packages/core/src/services/isolation/rls_boot_probe.ts`, called from
`packages/core/src/providers/installers/isolation_wiring.ts:87-101`), in conto's `definePlugin`
`boot(app)` hook after `assertContoConfig`:

```sql
SELECT $1::text::int8      AS as_int8,      -- oid 20
      ($1::text::int8)::text AS as_text,    -- oid 25
       $1::text::numeric   AS as_numeric,   -- oid 1700
       'conto'::text       AS as_plain_text -- oid 25, a non-numeric control
```

Two sentinels, run in sequence: `9223372036854775807` (`int8` max) and `9007199254740993` (2^53 + 1, the
smallest integer a JS `Number` cannot represent — the one that catches a `parseInt` parser most sharply).

**The acceptance condition covers all four columns, and it is not "is a string".** Computing a column and
never comparing it is the inert shape this bundle keeps finding; and a condition of "string, byte for byte"
fail-closes the *safest* host there is. Both were executed against a live PG 16 through `pg@8.21.0`
(`pg-types@2.2.0`), and the numbers below are observed, not reasoned:

| Column | Accepts | Refuses, with |
|---|---|---|
| `as_int8` (20) | the sentinel **string**, **or** a `bigint` exactly equal to it | `amount_parser_hostile` |
| `as_numeric` (1700) | the sentinel **string**, **or** a `bigint` exactly equal to it | `amount_parser_hostile` |
| `as_text` (25) | the sentinel string, and nothing else | `amount_parser_hostile` |
| `as_plain_text` (25) | exactly `'conto'` | `amount_parser_hostile` |

Each of the four rows exists because a host configuration makes exactly that column, and no other, tell the
truth about the process:

- **`as_int8` must admit a `bigint`.** With `setTypeParser(20, BigInt)` installed — the exactness-*preserving*
  override — the driver returns `9223372036854775807n`, a `bigint` and not a string. A probe that demanded a
  string would abort the boot of the one host that configured its driver correctly, and the operator's
  cheapest way out of a boot abort is to delete the safe parser. §3.2 admits a `bigint` on the hydration
  path; the probe that runs beside it must admit the same value or the two mechanisms disagree about what a
  correct process looks like.
- **`as_numeric` is not decoration.** `sum(bigint)` returns **`numeric`**, oid 1700 — verified, and it is how
  every checkpoint fold and every reconciliation total leaves the server. With `setTypeParser(1700, parseFloat)`
  installed and oid 20 **untouched**, the earlier two-column condition returned `true` while
  `sum(amount)` came back as a JavaScript `number`. The probe read green on a host whose every aggregate money
  read was lossy. That is the mechanism disagreeing with invariant 105's own wording, and this row is the fix.
- **`as_plain_text` is the oid-25 control**, and it is what makes §3.3's `::text` projection defence
  provable rather than assumed. Under `setTypeParser(25, parseFloat)` it comes back as `NaN`. Without this
  column the one boundary this document calls "the strongest move available" has no detector at all.
- **`as_text` stays a strict string compare**, because a host that replaced oid 25 has already been caught by
  `as_plain_text`, and `as_text` is then the one that says *which* value was mangled.

Refusal names the oid, the observed JavaScript type, the observed value and `pg.types.setTypeParser`. The
message says what to do instead — cast in the query, or register the parser on a dedicated `pg.Pool` — because
an operator who cannot act on a boot abort will disable the check.

**One default-configuration hole this probe does not reach, found while executing it.** `pg-types@2.2.0`
registers `parseFloatArray` for oid **1231**, `numeric[]` (`node_modules/pg-types/lib/textParsers.js:189`).
No host override is required: `array_agg(x::numeric)` of `9007199254740993` comes back as
`9007199254740992` **in the shipped default**. `int8[]` (oid 1016) is safe — it parses to strings. The probe
above cannot see this, because a scalar round trip never touches an array oid. The consequence is a flat rule
rather than a detector: **no money read aggregates into an array.** It is stated in the honesty bound, and it
is the reason §3.3's cast rule says `::text` and not "any exact type".

The probe runs against the backoffice connection, not the central one. The contrast with the RLS probe is
that its gate is a conjunction, `choice === 'rowscope-pg' && config.isolation?.rowScopeRls === true`
(`isolation_wiring.ts:87`) — an operator flag *and* a driver choice — and the driver half is what makes it
never run on the default `schema-pg` deployment (`db.md` §9 trap 4). This one is gated on nothing.

And the same probe is a doctor row, `conto.pg_type_parsers_intact`, severity `error`, capability `ledger`,
`reads: 'primary'`, spec `tests/@guarantees/behavior/integration/behavior_conto_pg_type_parsers.spec.ts` (the
`spec` field on `DoctorCheckSpec` and its coverage floor belong to `23-…`; this row states its path and
consumes the binding). Not decoration: **boot holds against a deploy, not against a runtime edit**, and
`pg.types.setTypeParser` is one lazily-required host module away from being called an hour after boot. The
boot abort is the fast signal; the doctor row is the only thing that would ever notice the slow one.

---

## 4. Wire egress: `MoneyWire`

### 4.1 The envelope

`JSON.stringify` throws a `TypeError` on a `bigint` in every engine, and the only sanctioned exit from `Money`
is `format(m, locale?)`, which is locale-dependent and not re-parseable. Between them sits every machine
surface this bundle has: the event classes in `src/events/`, `tenant:conto:doctor --json`, the wave-7 vendor
portal read model, the preview quote handed back to the host, and every export. The workaround a developer
reaches for under deadline is `Number(m.minor)`, or `+m.minor`, an egress to a `number` that invariant 16's
constructor scan structurally cannot see — which is why §1.5 puts both shapes in `SR2`'s eslint block as AST
selectors, the second of which has no token to ban.

```ts
/** The machine encoding of an exact amount. Versioned, because an unknown version is REFUSED (D7). */
export interface MoneyWire {
  readonly v: 1
  readonly currency: CurrencyCode
  /** Minor units as a canonical decimal integer string. Never a JSON number. */
  readonly minor: string
  /** The currency's declared minor-unit scale. Informational for a foreign reader; see below. */
  readonly scale: number
}

export function moneyWire(m: Money): MoneyWire
export function fromWire(w: unknown, ctx: AmountContext): Money
```

Minor units rather than a human decimal, because re-entry is then `fromMinor(currency, BigInt(minor))` with
no division and no scale arithmetic on the way back in. `scale` rides along anyway, redundantly, because a
foreign reader holding only `minor` cannot render it — and the redundancy is what makes a disagreement
**detectable**: `fromWire` refuses when the envelope's `scale` differs from the one `config.conto.money`
declares, with `amount_scale_mismatch`. A currency redenominated between two deployments, or a config edited
under a queue full of pending payloads, is precisely the incident you want a refusal for and not a
reconciliation. An unrecognised `v` is `money_wire_version_unsupported`; accepting a version from the future
is accepting a shape we do not understand, which is the rule `04-extension-and-adoption.md` §1 already states
for contract versions.

### 4.2 `toJSON` is the net; the declared type is the contract

`Money` gains `toJSON(): MoneyWire`, which means `fromMinor` returns a frozen object carrying the method
rather than a bare literal. It exists so that a `Money` reaching a `JSON.stringify` nobody predicted — a log
line, a host's own response serialiser, a queue payload — produces the correct encoding instead of a
`TypeError` at three in the morning.

It is a **net and not the contract**. The contract is that every published payload type declares `MoneyWire`,
so a consumer reads a documented shape rather than "whatever `toJSON` does this version". That the declared
type of `Money` is not JSON-safe while its runtime shape is, is a deliberate asymmetry, and it is the one
place in this document where the type and the runtime are allowed to disagree.

### 4.3 `JsonSafe<T>`: no published payload carries a `bigint`

The compile-tier half, which is what stops the net from being the only thing:

```ts
export type JsonSafe<T> =
  T extends bigint ? never
  : T extends symbol ? never
  : T extends Function ? never
  : T extends Date ? never
  : T extends Map<any, any> | Set<any> ? never
  : T extends string | number | boolean | null ? T
  : T extends readonly (infer E)[] ? readonly JsonSafe<E>[]
  : T extends object ? { readonly [K in keyof T]: JsonSafe<T[K]> }
  : never

/** Exact mutual assignability. `[A] extends [B]` defers distribution over a union. */
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

/** Compiles only if `T` is JSON-safe. Called once beside every published payload type. */
export function assertJsonSafe<T>(_ok: Exact<T, JsonSafe<T>>): void {}
```

A `bigint` anywhere in a payload — including inside a nested `Money`, since `Money.minor` is a `Minor` — maps
to `never`, the type stops being exactly itself, and the call does not compile. `Date` is rejected for the
same reason it is already absent from billing's events, which carry `nextRetry: string | null`
(`packages/billing/src/events/billing/payment_failed.ts:19`): a `Date` serialises to an ISO string through a
path nobody declared.

**Two corrections to what this section first printed, both found by compiling it.**

*One: the assertion did not compile.* It was written
`export function assertJsonSafe<T extends JsonSafe<T>>(): void {}`, and `tsc` answers
**`TS2313: Type parameter 'T' has a circular constraint`** — a self-referential conditional type is not
usable as its own constraint. The compile tier invariant 103 rests on was not valid TypeScript, and no amount of
scanning for call sites would have found that, because the file holding the definition would have failed
first. The `Exact<T, JsonSafe<T>>` witness parameter is the formulation that works, and it is stronger than a
constraint: it demands the mapped type be *the same type*, not merely assignable to it. Verified against the
repo's own `tsc` under `--strict`: a payload of `{ id: string; minor: string; n: number }` compiles; `bigint`,
a nested `bigint`, `Date`, a function-valued property, a `Map` and a `Set` each error.

*Two: `JsonSafe<T>` passed functions, `Map` and `Set`.* A function type extends `object`, `keyof` it is
`never`, so the mapped type yielded `{}` and the payload passed — while `JSON.stringify` **drops the key
entirely**. `Map` and `Set` map over their method names to `{}` and serialise to `{}`. Executed:
`JSON.stringify({id:'a', render:()=>1n})` is `{"id":"a"}`; the `Map` and `Set` versions are
`{"id":"a","totals":{}}` and `{"id":"a","tags":{}}`. A `Map<string, Money>` of per-line totals would have
passed the compile-tier gate and left the system as an empty object. The three `never` arms above close it,
and they are listed before the `object` arm because arm order is what decides.

Three mechanisms make it total rather than a habit:

- **A coverage scan, not a presence scan.** The first draft asserted that every file under `src/events/`
  *contains* an `assertJsonSafe<…>()` call, which is green for a module with two payload types and one call —
  the second is unchecked and nothing says so. The rule is: **every exported payload type in the file appears
  as a type argument to `assertJsonSafe`**, matched by name, and the set of exported payload types minus the
  set of asserted type arguments must be empty. `assertJsonSafe<any>` and `assertJsonSafe<unknown>` are
  refused as tokens, because `Exact<any, JsonSafe<any>>` is satisfiable and the escape is otherwise free
  (verified: `assertJsonSafe<any>(true)` compiles clean). Control fixtures: a module with **two** payload
  types and **one** call must be caught; the same module with two calls must not; and a module with one
  payload asserted as `any` must be caught.
- **A discovery-based stringify spec** over every event module on disk — never a written-down list, the rule
  `scripts/check-ai-invariant-5.mjs` landed on after its own list went stale. It **calls the module's payload
  builder** rather than constructing the event with a fixture object. That distinction is the whole value:
  the defect this spec exists to catch is `Number(m.minor)` written *inside* a builder, and a spec that hands
  the constructor a ready-made fixture proves the fixture and never runs the line. Where a module exposes no
  builder, the spec **fails naming the module** rather than falling back to a fixture, because "we could not
  reach the code" and "the code is fine" must not report the same colour.
- **A floor that counts what it checked, not what it found.** A count of discovered modules stays green over
  a payload of the wrong shape. The floor is the number of **payload types asserted** against the number
  exported across the tree, both reported, and a run of zero is red.

`JSON.stringify` is asserted to neither throw nor emit a JSON **number** in any position an exact amount
occupies — and "any position an exact amount occupies" is decidable only because the payload types are
declared: the position is wherever the declared type is `MoneyWire`, read off the type and not guessed from
the value.

That is also why this document writes "every event class discovered under `src/events/`" and never "the
twelve": a count in prose drifts from the directory it counts, which is `15-maintenance-bombs.md`'s last row
firing inside the document that cites it.

**And it does not stop at `src/events/`.** §4.1 names five machine surfaces and invariant 103 is scoped to *"no
published payload type"*, so a mechanism covering one of five would be an invariant that reads wider than the
thing holding it. The scan's scope is every module exporting a payload type across the five: `src/events/`,
the doctor's `--json` reporters, the portal read model's controllers, the preview quote, and the exporters.
The stringify spec follows the same scope, with the builder rule above.

The `--json` half is narrower than the finding claimed and this document says so. Today's
`CheckResult { name, status, message }` (`16-operational-checklist.md` §B) carries no amount at all, so
`--json` does not throw and the audit's crash story overstates it. The requirement is forward-looking: when
the two money gauges of `09-errors-and-types.md` (total unreconciled value, age of the oldest unreconciled
transaction) report a value, the first reports a `MoneyWire` and not a formatted string, because a
locale-formatted `'1.234,56 €'` in a JSON field is data that round-trips differently depending on who reads
it. The scan covers the surface **before** the amount arrives, which is the only time adding it is free.

### 4.4 The egress rule, and where it lives

The coercion selectors of §1.5, in `SR2`'s eslint block — `Number(`, `parseInt(`, `parseFloat(`, unary `+`
and `* 1`, each as an AST selector rather than a token, because two of the five have no token to match. The
file scope is `MONEY_CRITICAL_MODULES` plus `src/events/`, the doctor's reporters and the portal controllers.
If any of those four directories is not in the literal, that is a patch to `12-system-of-record.md` and it is
listed as one; this document does not keep a directory list of its own.

Module-scoped rather than package-wide, per `N13`: a package-wide ban would be born red over legitimate uses
and then weakened, which is the failure mode that rule exists to avoid. Inside the scoped set the same test
was applied per selector before adding it — `Math.round(` earns its place because there is no legitimate
rounding inside `src/money/` to weaken it against, and unary `+` earns its place because it has no legitimate
use on a value that is a string by construction.

Exceptions go to `no_silent_conto_catch_allowlist.ts`'s sibling, `money_boundary_allowlist.ts`, with the
property that makes an allowlist worth having: a path that no longer exists, or one with no matching
occurrence left inside, **breaks the spec** (`E4`). An eslint-level exception is an inline disable comment,
which is visible in review and is counted by the same spec: the allowlist and the disable comments must
agree, so silencing the rule without recording it fails.

### 4.5 What this does not touch

The ledger chain's canonical byte encoding is **not** `MoneyWire` and is not specified here; it belongs to
`18-…` and to invariant 35's `Record<FieldsVersion, Canonical>`. The one thing asserted across that boundary
is that neither may be derived from the other by accident: `moneyWire` is outside the declared import closure
of the chain canonicaliser, which invariant 63's `check-conto-import-closure.mjs` already enforces and
already counts. A wire format changes when a consumer needs a field; a chain encoding changing is a data
migration over money. They must not share a function.

---

## 5. The resolver contracts, restated in the domain they operate in

### 5.1 The wording fix

`04-extension-and-adoption.md` says the library verifies a host tax amount's "structure (finite integer,
coherent sign, lines summing to the total)". **"Finite integer" is a `Number`-domain predicate** — `bigint`
has no finiteness — at the seam that prices every sealed document under invariant 46. An implementer writing
that sentence literally writes `Number.isInteger(...)`, and invariant 16 says no money enters from a `number`.

The audit's headline case for this does not survive contact: `Number.isInteger(40.2)` is `false`, so the
quoted predicate already rejects a fractional amount, and `Number.isInteger(2**53 + 1)` being `true` requires
a tax line above ninety trillion units. What is genuinely open is that **no document declares the resolver's
return type at all** — "returns an amount" is the strongest statement the corpus makes — and the single place
the validation is written states it in the wrong domain. That is a specification hole, and it is closed by
naming the type:

```ts
export interface TaxLineDecision {
  readonly lineId: DocumentLineId
  /** An exact amount. A `number` here does not compile, and does not survive `parseExact` if it arrives. */
  readonly amount: MoneyInput
  readonly currency: CurrencyCode
}
export interface TaxDecision {
  readonly contractVersion: number
  readonly lines: readonly TaxLineDecision[]
  /**
   * The resolver's OWN total, stated independently of its lines. Present so the
   * cross-check is a real comparison; absent, there is nothing to compare and the
   * check is skipped rather than passed. See below.
   */
  readonly declaredTotal?: MoneyInput
}
```

and by restating the check in the bigint domain: **integral by construction, non-negative, currency declared,
and one line per document line.** Every returned amount goes through `parseExact` with `seam: 'tax-resolver'`,
so the refusal is `tax_decision_invalid` with the offending line named, not a driver error two layers down.
The policy resolver's commission takes the identical treatment with `seam: 'policy-resolver'`.

**"The lines summing to the declared total" is dropped from that list, and the reason is worth a paragraph
because the first draft walked straight into it.** `F41`'s adversarial verdict flagged the vacuity concern
and noted the corpus never specified the decision's shape, so it could not be read off the text. This
document then specified the shape — `{ contractVersion, lines }`, with no total — and *kept the sentence*. A
total derived from the lines, compared against the lines, is a tautology: it passes for every input including
the order-of-magnitude scale bug §5.2 exists to talk about. Answering an open question in the vacuous
direction and not noticing is a worse outcome than leaving it open.

So the check is only real if the resolver states a total the library did **not** derive, which is what
`declaredTotal` is. Its posture is deliberately not "required":

- **Present** — the lines are summed through `MoneyBag` (invariant 17's reducer, single-currency by `D6`) and
  compared with `compareSigned` over `difference` (§2.3). A disagreement is `tax_decision_invalid` naming both
  numbers. This is a genuine cross-check: a resolver that computes its total by one path and its lines by
  another has just told us the two paths disagree.
- **Absent** — there is **no check**, and the doctor says so rather than the code pretending. Making it
  required would buy nothing: a resolver that derives the field from its own lines to satisfy the type
  restores the tautology and now it is invisible, because the field is present.

That is the honest reading, and it is smaller than what the corpus claimed before.

**The sentence in `04` is REPLACED, not merely disagreed with here.** Restating the rule correctly in this
document and leaving the wrong wording standing where implementers read it is the shape this bundle keeps
finding: the value corrected, the door left open. An implementer opens `04-extension-and-adoption.md` for the
resolver contract, reads line 288, and writes `Number.isInteger`. The exact edit, listed in
`patchesNeededInExistingDocs`:

> **`04-extension-and-adoption.md:288`, replace** — *"the library verifies structure (finite integer,
> coherent sign, lines summing to the total) and never policy"*
>
> **with** — *"the library verifies structure in the exact-integer domain — every amount survives
> `parseExact` under the document's currency, every amount is non-negative, there is one line per document
> line, and where the resolver states its own `declaredTotal` the lines are reconciled against it — and never
> policy."*

The replacement is longer than the sentence it replaces and that is the point: *"finite integer"* is four
syllables that name a `Number`-domain predicate at the seam that prices every sealed document under invariant
46, and `bigint` has no finiteness. Note what the replacement does **not** promise, which the original did:
reconciliation against a total is conditional, for the reason given above.

**Where the engine sits in this.** It is the backstop and not the attribution: a fractional amount that got
past the seam dies at the INSERT with `22P02` and a negative one dies on the `conto_minor` domain with
`23514` (§2.4, both executed). The codec exists so the refusal names the host's resolver instead of naming
Postgres — and because by the time the value reaches an INSERT it has already been through the split, the
rounding and the document total.

### 5.2 The magnitude bound the design gives commissions and denies tax

Two halves of `F33`, and only one of them is a real hole.

The commission half is refuted: `commission_exceeds_total` is already a code this design introduces
(`09-errors-and-types.md` `E1`), so a commission above the line total is not structurally valid today. The
tax half stands: nothing anywhere constrains the **magnitude** of what a host tax resolver returns, and a
resolver with a scale bug returning 3,000,000 minor where 30,000 was meant is a non-negative exact integer
that prices, numbers, seals, renders and digest-pins a document that `SR1` forbids fixing forward.

The fix is narrower than the finding asks for, because the finding's framing inverts `00-foundation.md`
§5.11: the paired `acknowledge<X>` pattern governs a host **relaxing an existing fail-closed default**, and
there is no default **band** to relax. Shipping one would be a baked assumption about tax rates of exactly the
kind `D1` forbids and `check-conto-no-baked-tax` guards, in a corpus that puts a tax engine explicitly out of
scope — and a default band set wrong fail-closes a legitimately high-excise jurisdiction and stops issuance.

Precision matters here, and the first draft did not have it. It argued *"there is no default here to relax"*
flatly, which is false: §1.2 routes every tax-resolver amount through `parseExact` against
`config.conto.money.maxAmountMinor`, default `10n ** 15n`, at `seam: 'tax-resolver'`. There **is** a library
default magnitude bound on this seam. What there is no default for is the only thing a band could express —
a tax line's plausible **share of the line net** — because that is a ratio to a jurisdiction's rates and it is
the one number this library is not entitled to invent. The absolute ceiling is a sanity bound on a bigint; the
band is a fiscal judgement. Two different things, and conflating them is what made §5.2 read stronger than it
is.

So: **a band the host may declare, with no library default.**

```ts
readonly taxBounds?: {
  /** Refuse a tax line above this share of the line net. Absent means no band. */
  readonly maxBasisPointsOfLineNet: number
}
```

- Validated at boot with `assertBoundedInteger('documents.taxBounds.maxBasisPointsOfLineNet', …,
  MAX_CONTO_TAX_BOUND_BASIS_POINTS)` — `assertBoundedInteger` and not `assertBoundedScale`, because a band of
  zero basis points really is meaningless and the helper's refusal of zero is correct here. The `MAX_` bounds
  the **knob**, not the tax.
- When declared, checked per line inside the same `parseExact` funnel, refusing with the existing
  `tax_decision_invalid` and the new `amount_magnitude_exceeded` for the absolute ceiling.
- When **not** declared, a doctor row, `conto.tax_band_declared`, severity `warn`, capability `documents`,
  `reads: 'primary'`, spec `tests/@guarantees/behavior/integration/behavior_conto_tax_band_declared.spec.ts`
  (the `spec` field and its coverage floor are `23-…`'s; this row states its path). Its message says what is
  actually unbounded, and not a word more:

  > No tax band is declared. Tax amounts are bounded in **magnitude** by
  > `config.conto.money.maxAmountMinor`, but nothing bounds a tax line's **share of the line net**, so a
  > resolver returning an order of magnitude too much produces a sealed document that `SR1` forbids fixing
  > forward. Declare `documents.taxBounds.maxBasisPointsOfLineNet` to bound the share.

  The first draft had this row telling the operator that *"nothing bounds the amounts entering sealed
  documents"*, which §1.2 makes false — a doctor row reporting a falsehood to the operator it exists to
  inform is worse than no row, because it also teaches them not to trust the next one. Observational either
  way: it reports, it does not refuse. That is the honest posture for a control the library is not entitled to
  invent, and it beats the silence the corpus has today, which reads to an operator as if the seam were
  checked.

### 5.3 Hostile-suite rows and `U3`

The hostile suite (`10-testing.md` §7) injects an extension returning "a negative amount or one in another
currency" and no absurd **positive** and no non-integral value. Four rows are added, per surface, each
demanding a named refusal with its guard emitted:

| Injected return | Expected |
|---|---|
| `40.2` (a JS number, fractional) | `amount_not_exact` |
| `2 ** 53 + 1` (a JS number, integral, unrepresentable) | `amount_not_exact` — it is a `number`, and that is the whole test |
| `'1e6'` (an exponent) | `amount_not_exact`, from the grammar |
| an amount inside the declared band's currency but three orders of magnitude above it | `amount_magnitude_exceeded` |

`-0` deserves a word because it is the one case that looks like a trick and is not: `parseExact` refuses a
leading `-` before any numeric conversion happens, so `'-0'` is `amount_negative` and never becomes a `0n`
that compares equal to a legitimate zero.

A fifth row is the one this document owes its own §2.4: a currency declared with **scale 0** — JPY, KRW, VND,
CLP, XOF — must **boot and price**, not be refused. It is the control fixture for `assertBoundedScale` (§1.3),
and without it the helper reuse that refuses zero would ship green.

`U3` grows three assertions and keeps its anti-inert floor: every declared currency's scale is a non-negative
integer within `config.conto.money.maxCurrencyScale` (itself bounded by `MAX_CONTO_CURRENCY_SCALE`, §1.4), so
a zero-decimal currency passes and a scale-8 asset passes when the host declared it; every rate card's
`scaled` values are non-negative exact amounts; and the tax resolver's returned amounts survive `parseExact`
under the document's currency. It reports how many amounts it exercised, and zero is red.

---

## 6. What this adds to the shared literals

Nothing below is renumbered and nothing is reused; identifiers are appended (`D7`). This document's
placeholders were `NEW-19-a` through `NEW-19-g`; the integration pass assigned them **100–106**, in one pass
across all seven rebuild documents.

**Invariants.**

| # | Invariant | Held by | Tier |
|---|---|---|---|
| 100 | Every exact amount entering from host data or a wire envelope passes one codec that admits a bigint or a canonical decimal string; a `number` in an exact position is refused | `parseExact` + `validate_config` + rate-card registration + the AI-bridge boot check + `check-conto-money-boundary` | boot + scan |
| 101 | A `Minor` is never negative and a ledger entry amount is strictly positive, **in every schema a money column lives in** | `fromMinor` + `minorFromRow` refusals + the `conto_minor` domain, created per tenant schema and per tenant database (§2.2) + `CHECK (amount > 0)` + `conto.money_columns_domained` | **engine** |
| 102 | `signedDelta` is the only producer of a `SignedMinor` and `toEntry` its only consumer; direction is never inferred from an amount's sign | `signedDelta(…, amount: Minor)` + `minorFromRow` refusing a leading `-`, which together make inversion unrepresentable | **compile** |
| 103 | No published payload type on any of the five machine surfaces contains a `bigint`, a function, a `Map`, a `Set` or a `Date`; every exact amount leaves as a `MoneyWire` | `JsonSafe<T>` + `assertJsonSafe` under an `Exact` witness + the per-type coverage scan + the builder-calling stringify spec + the eslint coercion selectors | **compile** |
| 104 | A driver value becomes a `Minor` only through `minorFromRow` (or a `SignedMinor` through `signedMinorFromRow`); money reads project `::text` | the two decorators + the literal-SQL cast scan + `foldQuery`'s import closure + the eslint block | scan |
| 105 | Boot refuses unless **all four** columns of the round trip satisfy §3.4's acceptance table: the `int8` and `numeric` sentinels as a string or an equal `bigint`, the `text` sentinel as that string alone, and the control column as exactly `'conto'`. The refusal names the oid, the observed type and the parser | the four-column boot probe + `conto.pg_type_parsers_intact` | boot |
| 106 | Host resolver amounts are validated in the bigint domain, never with a `Number`-domain predicate | the typed contract + `parseExact`, with the `conto_minor` domain and the `int8` column as the engine backstop | **engine** |

Invariant 101 **cannot be retrofitted**, on invariant 77's exact argument: adding the constraint after the first
negative entry has been written stops the next one and proves nothing about the ones already there, and those
are entries the immutability triggers keep forever. §2.2 states where that bites: the constraint must arrive
before the first entry **in each schema**, so a tenant provisioned before the domain migration is the retrofit
case and `conto.money_columns_domained` is what finds one.

**Error codes** (six, each minted here by name; each arrives with all three `E1` rows —
`HTTP_STATUS`, `RETRYABILITY`, `GUARD_BINDING` — stated in this document's structured return, because a code
without them does not compile and invariant 67 then demands a test. Codes are append-only):
`amount_not_exact` · `amount_negative` · `amount_scale_mismatch` · `amount_magnitude_exceeded` ·
`amount_parser_hostile` · `money_wire_version_unsupported`.

**Guards** (three, thin on purpose — `E3`'s discipline says one entry per refusing site, not one per code):
`guard.conto_amount_invalid` (runtime, closed, critical; the four input codes, with the seam in bounded
metadata) · `guard.conto_money_wire_version` (runtime, closed, high; a peer ahead of us is a deploy-ordering
incident and not a bad amount) · `guard.conto_pg_parser_hostile` (config, closed, critical; the boot probe).

**Doctor rows** (four, each with the spec path it will carry, per `23-…`'s binding):
`conto.pg_type_parsers_intact` (§3.4) · `conto.money_columns_domained` (§2.2) · `conto.ai_price_book_exact`
(§1.3) · `conto.tax_band_declared` (§5.2).

**PostgreSQL codes.** `PG_ERROR_CODES` is `18-ledger-chain-and-verification`'s literal and this document
contributes two **rows** to it rather than a second table: `22P02 invalid_text_representation` (decides
Invariant 100's engine backstop, executed in §2.4) and `22003 numeric_value_out_of_range` (the balance column's
overflow posture, §1.4, executed on both `int8 + int8` and a `numeric`→`int8` cast).

**Database guarantee proofs.** The five rows of §2.4, in `23-the-invariant-ledger`'s `DbGuaranteeProof` shape.
Two of them need `expect` to admit a non-SQLSTATE outcome; if 23's literal does not carry one, this document
says so rather than downgrading the two characterisation proofs into prose.

**Migration stubs.** None of its own. The `CREATE DOMAIN conto_minor` is the first statement of
`0012_create_billing_ledger_core_tables` (capability `ledger`), in both the backoffice stub set and the
per-tenant chain, because the ordinal that would have let it be a separate file does not exist below the money
tables and ordinals are append-only. §2.2 carries the reasoning and the alternative that was declined.

**The module list, the import closure and the module-scoped eslint block** are `SR2`'s and invariant 63's
respectively. This document is a consumer of both and adds no list and no second scanner.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| A host amount arriving as a JS `number` | **closed** | the decimal expansion already happened; nothing downstream recovers it |
| A negative amount at `fromMinor`, `minorFromRow` or `unitRate` | **closed** | a negative amount inverts `signedDelta`'s direction, which mints money with balanced legs |
| A negative value at `signedMinorFromRow` | **admitted, and only there** | invariant 10 records an externally-caused negative balance; refusing it would make the refold unable to represent the case the invariant requires |
| A `UnitRate` built without `unitRate()` | **closed at compile** | the brand; a registration check is a place, not a funnel (`F15`) |
| A decimal string finer than its currency's scale | **closed** | rounding it here is the defect with a mode name attached |
| A declared currency scale of **0** | **admitted** | JPY, KRW, VND, CLP, XOF; the house `assertBoundedInteger` would have refused all five |
| An amount above the declared magnitude ceiling | **closed** | the ceiling exists so a scale bug is a refusal and not a document |
| A balance that would exceed `int8` | **closed at the engine**, `22003` | the movement does not commit; verified on `int8 + int8` and on a `numeric`→`int8` cast |
| Any of the four boot-probe columns not returning its sentinel | **closed at boot**, and re-checked by the doctor | boot holds against a deploy, not against a runtime edit |
| `setTypeParser(20, BigInt)` installed by the host | **admitted at boot and at hydration** | it is the exactness-*preserving* override; a probe that refused it would teach the operator to delete it |
| A driver value that is neither a string nor a bigint | **closed** | it means the parser was replaced, and the exact ones under 2^53 are not evidence about the rest |
| A `MoneyWire` of an unknown version | **closed** | accepting a shape from the future is accepting a shape we do not understand |
| A `MoneyWire` whose `scale` disagrees with config | **closed** | the redundancy exists to make this detectable, not to be reconciled |
| A `TaxDecision` with no `declaredTotal` | **not checked, and recorded as not checked** | a total derived from the lines and compared with the lines is a tautology; requiring the field would hide that rather than fix it |
| No tax magnitude band declared | **recorded** | a warn doctor row naming the *share of line net* as what is unbounded; magnitude is already bounded by `maxAmountMinor` |
| An unbounded host tax amount inside a declared band | **closed** | `tax_decision_invalid`, naming the line |

## What this does not buy you

**A correct amount.** Everything here is about an amount surviving a boundary unchanged. Whether it was the
right amount when it entered is `02`'s honesty bound restated: the codec will faithfully carry a host's wrong
price to four decimal places of fidelity.

**Protection from the host's own queries.** The scans see our source. `Number(row.amount)` in the host's
`app/`, in a reporting job, in a `psql` session, is outside every gate in this bundle, and the vendor portal
read model is only as exact as whatever the host puts in front of it.

**A guarantee that `pg` behaves.** The boot probe proves the round trip **at boot, on that connection**, over
four oids. A parser registered afterwards is caught by a doctor check that runs when someone runs it, and by
`minorFromRow` refusing at the next read. Neither is prevention. And the probe is scalar: it says nothing
about array oids, which is why §3.4 turns that into a rule rather than a detector.

**Anything about the chain's bytes, and therefore not the second half of `F20`.** `MoneyWire` is a wire
format. Invariant 35's canonical field encoding is a separate decision with a separate versioning scheme, and
this document deliberately does not touch it. `F20` is a two-legged finding and this document closes the leg
it can reach; the golden byte fixture per `fields_version` is `18-…`'s and remains open until that document
lands it. The header says so, because a header claiming a finding closed while the body defers half of it is
the same defect in prose form.

## Blast radius

Wave 1a, and therefore total in the same sense `02` is total: every amount in the system passes through these
constructors, every money column carries the domain, and every money model uses the decorator. A defect here
is not contained by a later wave; it is in every row already written.

Four specific edges reach outside the bundle, and the first of them is a **one-way door** the first draft
described as a review step.

**Promoting `isExactNumeral` to core's `/sdk` is permanent.** It moves core's public surface, which trips the
api-extractor golden, the `exports`/`typesVersions` pair and the docs gates at once — the system working, per
`00-foundation.md` §5.4. But "a reviewable diff rather than a silent one" describes the *review*, not the
*commitment*. `/sdk` is stable and goldened, so `D7` applies to it in full: **deprecation with a date, never
withdrawal.** The decision being taken is that the core multitenancy package owns a money grammar
**permanently**, in every future major, whether or not conto still exists. That is a real cost and it is the
sort that gets paid by whoever maintains core in 2031. It is still the right call — the alternative is a
second grammar one character away from the first, which is the defect this whole document opens on, and
`internal.ts:13-19`'s own rule says a predicate a third-party legitimately needs must live on a stable
surface — but it is a door, not a diff, and it is sized accordingly.

Adding `Number.isInteger` to `isPriceComponent` changes behaviour in `packages/ai` for a host whose price
book was quietly fractional, which is a refusal where there used to be a wrong number. `serializeAs: null` on
money columns means Lucid's `.serialize()` stops emitting them, so a host that had been reading a money field
out of a serialised model gets nothing until it moves to `toWire()`. And `parseDecimal` becoming a wrapper
touches `21-outbound-containment.md`'s live call site: the behaviour is preserved and the deprecation carries
a date, so the cost is a compiler warning and a docs edit rather than a break.

All four land in wave 1a, before a money column exists, which is the only wave where they are cheap. The
`/sdk` one is also the only one that cannot be undone in wave 1b if it turns out wrong.

## Honesty bound

**A fractional numeric literal in raw SQL is rounded by PostgreSQL, not refused.** `VALUES (40.2)` into a
`conto_minor` column applies an assignment cast and writes `40` — executed, along with `40.6` → `41` and
`-0.4` → `0`, the last of which is then refused by the strict `amount > 0` `CHECK` rather than by the
non-negative domain. The rounding happens before any domain, `CHECK` or trigger is consulted, so no engine
construct can see the pre-cast value. The parameterised path is safe and is proven with `22P02`; the literal
path is not, cannot be closed at the engine, and is one more reason the runbook forbids touching money from a
console. §2.4 pins it as a **characterisation** proof so that the day this stops being true, the test fails
and this paragraph is what gets edited.

**The parser defence is detection, not prevention.** We do not own `pg.types`. We refuse to run beside a
hostile parser and we refuse to hydrate a value that came back wrong; we cannot stop a host from installing
one, and we cannot protect the host's own reads of our columns.

**`numeric[]` is lossy in the shipped default, and this bundle's answer is a rule rather than a control.**
`pg-types@2.2.0` registers `parseFloatArray` for oid 1231 (`lib/textParsers.js:189`), so `array_agg(x::numeric)`
of `9007199254740993` returns `9007199254740992` with **no host override involved** — verified through
`pg@8.21.0`. `int8[]` (oid 1016) is safe. The boot probe is scalar and cannot see this, and there is no
detector here worth trusting, so the rule is flat: **no money read aggregates into an array.** It is held by
review and by §3.3's `::text` discipline, not by a gate, and that is a weaker answer than the rest of this
document gives.

**The `MoneyBag` decision is a claim on a mechanism this document does not own.** Summation over signed
deltas is routed into invariant 17's reducer rather than into a second one, which is right — but `MoneyBag`
holding a `SignedMoney` is a change to a type specified elsewhere, and until that lands, invariant 102's algebra
has no fold. Stated here rather than assumed, because "invariant 17 does not change" is only true if
`MoneyBag` can actually carry the type.

**`toJSON` and the declared type deliberately disagree.** `Money` is not `JsonSafe` by declaration and is
serialisable at runtime. That is the one asymmetry this document permits, it exists so an unanticipated
`stringify` produces the right bytes instead of a `TypeError`, and it means a reader who trusts the type over
the runtime will be surprised in the safe direction only.

**A magnitude band the host does not declare does not exist.** The doctor says so; nothing enforces a bound
that was never given. This is a limit and not a mechanism, and stating it that way is worth more than a
default band that reads well and fail-closes the first legitimate high-excise invoice.

**None of this is executed.** Like the rest of the bundle, every mechanism here is specification; the
`file:line` citations are of code that exists, and the design that consumes it is work nobody has started.
