# 22 Allocation arithmetic: order, residue, and the bounds that must be atomic

> **Derived:** this document closes audited findings `F1`, `F10`, `F16`, `F17`, `F18`, `F19`, `F36` and `F40`;
> it claims no range of the two source plans.

Every other document in this bundle decides *what* is written. This one decides **in which order the
arithmetic runs**, **who receives the cent that does not divide**, and **which of the two ceilings on paying
money back are held by something that cannot be raced**. Those are three different questions with one shape:
each of them has more than one answer that satisfies every invariant already written, balances under the
deferred double-entry trigger, and pays different amounts to different parties.

The corpus has already proved it knows this defect class once. Invariant 42 declares a **total order** for
discounts, and `06-product-parity.md` §2 says why in one line: *"Discount application is not commutative:
10 % then €5 is not €5 then 10 %."* The same non-commutativity holds between a commission and a split, between
rounding and aggregation, and between a residue rule and the identity it is keyed on. It was declared in one
place and left open in the other three. This document closes the other three at the highest tier that can hold
each, and says which tier that is.

---

## 1. The order of operations, decided

### 1.1 The two orders, and what each pays

100.00 EUR gross, a 50 bps platform commission, three vendors with equal weights. Both orders satisfy invariant
34 (the parts sum exactly to the total), both balance to zero under the deferred trigger, both go through one
named `marketplace.purchase` recipe, and both pay a different platform.

| Order | Platform | Vendors | Total |
|---|---|---|---|
| **A** — commission on the gross, allocate the remainder | `0.50` | `33.17` · `33.17` · `33.16` | `100.00` |
| **B** — allocate the gross, commission per share, half-up | `0.51` | `33.17` · `33.16` · `33.16` | `100.00` |
| **B′** — allocate the gross, commission per share, truncating | `0.48` | `33.18` · `33.17` · `33.17` | `100.00` |

Three conclusions follow, and the third is the one that matters.

- **No money is lost in any of them.** Every row sums to the gross, which is why every conservation-based
  property in `10-testing.md` §6 stays green across all three. A guard that checks conservation cannot see
  this defect at all, and the finding's own proposed property (`platform + Σvendors === gross`) is green over
  order B by its own arithmetic. **Only a per-leg comparison discriminates the orders**, or a property that
  names what the commission is allowed to depend on (§1.3).
- **Declaring the rounding mode does not collapse the ambiguity.** B and B′ differ by three cents on one
  transaction with the same declared mode discipline. Mode and order are two decisions, and `F19`'s remedy
  does not cover `F17`'s gap.
- **In order B the platform's revenue is a function of the partition.** Splitting one vendor's share into two
  rows of half the size changes the platform's take on an unchanged gross. That is not a rounding artefact, it
  is a **price-manipulation surface** in the sense round `RT1` hunts, reachable by whoever chooses how many
  parts a purchase has.

### 1.2 The decision

> **Normative.** The commission is computed **on the gross, in one rounding event**. `distributable = gross −
> commission`. The invariant-34 largest-remainder allocation runs over the **distributable**, never over the
> gross. A commission is never computed from a share, and a share is never computed before the commission.

Three reasons, in the order of their weight:

1. **The commission must be reproducible from `(gross, bps, mode)` alone.** It is fixed at purchase and
   travels with the transaction (invariant 31); a quantity that also depends on the weight vector cannot be
   re-derived from the transaction row during reconciliation without replaying the partition, and a number an
   auditor cannot re-derive from its stated inputs is not a fixed commission.
2. **It removes the partition from the price.** Under order A a vendor cannot move the platform's take by
   restructuring their side of the deal.
3. **It is the minimum number of rounding events.** One per party pair rather than one per part; every rounding
   event is somewhere a directional bias can live (§3), and the residue rule of §2 is exact, so the allocation
   adds none.

The cost, stated because it is real: **the platform's cent is decided before the vendors' cents are**, so on a
tie the vendors absorb the residue and the platform never does. That is a deliberate asymmetry and not an
accident of implementation — the commission is a rate on the whole, and the residue is a property of the
division. It is written here so nobody rediscovers it as a bug.

### 1.3 What holds it

| Tier | Mechanism | What it actually stops |
|---|---|---|
| **2 · Compile** | `allocate(total: Distributable, parts)` — `Distributable` is a brand whose symbol is not exported, produced by exactly two functions in `src/money/split.ts`: `deductCommission(gross, rule)` and `wholeOf(total, reason: string)` (§1.4) | Allocating over a gross does not compile. Order B cannot be written through the sanctioned API at all |
| **1 · Engine** | two named `CHECK`s on `billing_transactions`, `billing_transactions_commission_bps_range` and `billing_transactions_commission_within_bps` (§5, invariant 124) | A commission that is the sum of per-share roundings lands outside `[floor, ceil]` of the exact value whenever the parts disagree with the whole — 51 and 48 are both refused with `23514`, executed below. It is a **bound, not a decider**: with two parts a per-share sum can land inside it |
| **4 · Scan** | `check-conto-invariant-124.mjs`: in `src/marketplace/` and `src/pricing/`, no commission helper is called with an expression that names a split part | Catches the **single-expression** shape only: `commission(parts[0].amount, rule)`. It does **not** catch the two-statement bypass — `const s = parts[0].amount; commission(s, rule)` names no split part at the call site and passes, which is `F16`'s own finding about dataflow versus lexis. The brand is what holds that case; this scan narrows the window in which somebody has to have used the brand at all |
| **Property** | over random `(gross, bps, weights)`: the platform leg is **equal to the two-argument function of `(gross, bps)`**, independent of `weights` | This is the discriminating assertion. Order B fails it by construction; the conservation property does not |

The engine cannot hold the order outright, and the reason is worth stating rather than assuming: Postgres sees
the legs, not the arithmetic that produced them, and the only thing about the arithmetic that survives into a
row is the relationship between `gross_minor`, `commission_bps` and `commission_minor`. That relationship is
exactly what the `CHECK` bounds, which is as far as tier 1 reaches. The rest is tier 2, and tier 2 holds
against everything that ships through the build.

**The two `CHECK`s, with no rounding mode in either, and their columns:**

```sql
-- gross_minor and commission_minor both carry 19-exactness-at-the-boundaries.md's
-- conto_minor domain: both are UNSIGNED money columns on a billing_* money table, and
-- 19 puts every one of those on the domain. commission_bps is not money at all, so it
-- is a plain integer. All three are NOT NULL.
ALTER TABLE billing_transactions
  ADD CONSTRAINT billing_transactions_commission_bps_range
      CHECK (commission_bps BETWEEN 0 AND 10000),
  ADD CONSTRAINT billing_transactions_commission_within_bps
      CHECK (commission_minor >= floor(gross_minor::numeric * commission_bps / 10000)
         AND commission_minor <= ceil (gross_minor::numeric * commission_bps / 10000));
```

Four decisions in six lines, and each one was executed against PostgreSQL 16 before it was written here.

- **It deliberately does not reimplement the rounding algebra in SQL.** A second implementation of half-even
  in plpgsql is defect `S8` all over again — the formula written twice, in two languages, free to disagree —
  and the corpus already killed that shape once by making `signedDelta` the single funnel materialised into
  SQL from one source. Bounding to `[floor, ceil]` needs no mode and cannot drift from the TypeScript.
  Executed: at `gross_minor = 10000, commission_bps = 50` the bound is `[50, 50]` and order B's `51` and order
  B′'s `48` are both refused with `23514`; at `gross_minor = 8100` it is `[40, 41]`, so half-up's `41` and
  half-even's `40` are both admitted and `42` is refused.
- **`numeric`, not integer division, and this is a correction.** An earlier draft of this section wrote the
  bound as `(gross_minor * commission_bps) / 10000` and `(… + 9999) / 10000`. PostgreSQL integer division
  **truncates toward zero rather than flooring**, so for a negative product the pair is not `[floor, ceil]`:
  executed at `gross_minor = -8100, commission_bps = 50` it returns `[-40, -39]` while the true floor is `-41`.
  `floor()` and `ceil()` over `numeric` are correct in both signs — the same case returns `[-41, -40]` — so
  the bound no longer depends on the sign of its input being policed elsewhere.
- **It has no `9999` in it any more, and that was not cosmetic.** `9999` is the bps denominator minus one; the
  relationship was silent, un-pinned, and printed two paragraphs before §7 opens with *"No threshold is a
  literal in source"*. `floor`/`ceil` states the intent directly and leaves `10000` as the one denominator,
  which is also the range constraint's upper bound, so the two literals that remain are the same literal.
- **`numeric` is also what makes the bound total over the amounts the corpus admits.** In `bigint` the product
  overflows above `(2⁶³−1−9999)/10000 = 922_337_203_685_476` minor units — executed: `922_337_203_685_476`
  inserts, `922_337_203_685_477` raises `22003` — and `19-exactness-at-the-boundaries.md` §1.4 sets
  `MAX_CONTO_MAX_AMOUNT_MINOR` at `10¹⁷`, two orders of magnitude **above** that ceiling. So the integer form
  would have raised `22003` instead of `23514` on amounts the sibling document explicitly permits. In
  `numeric` there is no ceiling: `10¹⁷ × 10000 / 10000` evaluates and the row inserts.

**`billing_transactions_commission_bps_range` is named to sort before
`billing_transactions_commission_within_bps`, and that is load-bearing rather than tidy.** PostgreSQL
evaluates a table's `CHECK` constraints **in constraint-name order** — executed by declaring the same two
predicates in both orders under names `a_*`/`z_*` and observing that the alphabetically first violated
constraint is the one reported, **regardless of declaration order**. When a row violates both — an
out-of-range `commission_bps` whose commission then also falls outside the bound it implies — the reported
constraint is whichever name sorts first, and the reported constraint is what §4.3's mapping turns into a
typed code. Executed: the same row under reversed names is reported against the bounds constraint and under
these names against the range constraint. An operator told *"the commission is outside its bound"* when the
actual fault is a rate above 100 % is being sent to read the wrong number. This is the same discovery §4.3 and
§5 depend on, and it is why every constraint in this document is named.

*(A note for anyone tempted to restore the integer form: under it, this ordering also decided whether the row
raised `22003` or `23514`, because the bounds expression overflowed before the range constraint could refuse
its input. Under `numeric` there is no overflow to order, and only the code is at stake. That is one hazard
fewer, and it is the third reason `numeric` was the right call.)*

### 1.4 The brand has two constructors, because one would be a one-way door

An earlier draft made `deductCommission(gross, rule)` the **sole** producer of a `Distributable`. That is a
door with a lock on the wrong side: nothing could then be allocated unless a commission had first been
deducted, and `06-product-parity.md` row 2 routes multiple discounts through *"the residue rule of `05` §C"*,
while `05` §C's own opening case is a **proration** — a first month, no commission anywhere. Tax bases and
multi-period splits are the same shape. A primitive that the corpus's own three other callers cannot reach is
not a guard, it is a fork waiting to be written next to it.

> **Normative.** `Distributable` has exactly two constructors in `src/money/split.ts`:
> `deductCommission(gross, rule)` and `wholeOf(total: Minor, reason: string)`. `reason` is required,
> non-empty, and at least 20 characters — the same discipline `MovementFacets.reason` already carries in
> `21-outbound-containment.md` §1 — and it names why this total has no commission to deduct
> (`'a proration of an already-net subscription line'`). The brand symbol stays unexported, so a third
> constructor cannot be written outside the module.

What the brand still buys after the widening is precisely what §1.2 needs: a *gross* is not a `Distributable`,
and `wholeOf` will not accept one, because `deductCommission` is the only thing that consumes a gross and
nothing else returns a value of the gross's type. Order B remains unwritable. What it no longer does is
pretend that every split in the system is a marketplace split.

---

## 2. The allocation, and the tiebreak that is declared rather than exemplified

`05-integrity-gaps.md` §C states the rule as *"largest-remainder allocation with a deterministic, declared
tiebreak (**for example**, to the largest contributor, and on a tie by stable party order)"*. That is the
corpus's only tiebreak text, it is a parenthetical example, and **"stable party order" is defined nowhere** —
grep over the corpus returns the phrase twice and a definition zero times. Implemented as id order it is
exactly what `06-product-parity.md` §6 rejects for promotion stacking: *"lexicographic id order is
deterministic and **arbitrary** … whoever creates the code influences the result. That is price-manipulation
surface."* The fix there was *"a **declared** integer on the promotion"*, and it was never generalised.

### 2.1 The rule, stated normatively

> Given a total `T` (a `Distributable`) and `n` parts with integer weights `wᵢ`, **every `wᵢ ≥ 0` and
> `W = Σwᵢ > 0`**: each part's exact share is `T·wᵢ / W`; `floorᵢ = ⌊T·wᵢ / W⌋`; `residue = T − Σ floorᵢ`,
> which is an integer in `[0, n)`. The residue is distributed **one minor unit at a time** to the parts ranked
> by: **(1)** larger remainder `T·wᵢ mod W`, then **(2)** larger exact share `T·wᵢ`, then **(3)** **smaller
> declared integer ordinal**. No further tiebreak exists, because after (3) no two parts can compare equal.

**The weight precondition is a refusal, not a comment.** `W = 0` is a division by zero and a negative `wᵢ`
puts the residue outside the claimed `[0, n)` and inverts the rank, so *"no two parts can compare equal"* is
proved for the ordinals and would have been merely assumed for the weights. `split_weights_invalid` is refused
in the split's own constructor beside `split_ordinals_invalid`, in the same place invariant 34 already checks
that the parts sum to the total, and it names which of the two conditions failed and the offending index — a
refusal that says only "invalid weights" sends the author back to read their own array.

Rule (3) is the whole point, and it carries three prohibitions:

- **The ordinal is a required field on the part**, not derived. `SplitPart` has `readonly ordinal: number` with
  no default, so a caller that has not decided does not compile.
- **The ordinals of one allocation must be a permutation of `0 … n−1`** — total, unique, dense. A gap or a
  duplicate is refused in the split's own constructor with `split_ordinals_invalid`, in the same place invariant
  34 already checks that the parts sum to the total. Uniqueness is what makes (3) terminal; density is what
  makes an ordinal impossible to inflate quietly.
- **The ordinal is never an identifier and never a hash of one.** A `partyId`, a `vendorId`, a uuid, a
  `Map` insertion order and a database `id` are all prohibited. The prohibition is **scanned for its literal
  shape and held by the permutation property** (§2.4) — the scan sees a comparator written inline and not one
  extracted into a helper, and §2.4 carries both as declared negative controls rather than leaving the gap to
  be found.

### 2.2 Why an ordinal at all, and where it comes from

The residue recipient must be **decidable, reproducible and not steerable by whoever creates a row**. An
ordinal declared on the input satisfies all three: it is part of the purchase's own data, it travels into the
transaction, and it is visible in the row an auditor reads. A host that genuinely has no preference declares
`0, 1, 2` in the order its own contract lists the vendors, and that is a decision it made rather than one the
library made silently on its behalf.

**The honest limit, said here rather than discovered later:** nothing stops a host computing its ordinals from
party ids. What the mechanism buys is that the derivation becomes the **host's declared act in host data**,
auditable in one place, instead of the library's silent tiebreak in a comparator nobody reads. That is a real
reduction in surface and it is not the same as impossibility, and §1's rule (1) is what keeps the *platform's*
cut out of reach either way.

### 2.3 The negative case, which is where a split refund loses a cent

An allocation is also run backwards: a purchase split three ways is refunded, and the refund must return
exactly what each vendor received. If the negative allocation is computed independently, largest-remainder over
`−T` ranks by a remainder of the opposite sign and the cent comes back to a different vendor than the one it
went to. Each leg still sums, so every conservation property stays green, and one vendor is a cent short
forever.

> **Normative.** `allocate` takes an **unsigned magnitude and a direction**. The allocation of `−T` is defined
> as the negation, element-wise, of the allocation of `|T|` over the same weights and the same ordinals. There
> is no second algorithm.

This is `19-exactness-at-the-boundaries.md`'s invariant 102 applied to the split, not a second rule: *"`signedDelta`
is the only producer of a `SignedMinor` … direction is never inferred from an amount's sign"*. `allocate`
returns magnitudes; the direction reaches the entry through `signedDelta` exactly as every other movement's
does. What invariant 129 adds over invariant 102 is only the *element-wise* clause — that the same ranking runs, so
the same vendor receives the same cent — which is a statement about the residue rule and not about the sign.

Held at tier 2 by the signature (there is no path that takes a negative total), and pinned by the property
`allocate(−T) = map(negate, allocate(T))`, which is not derivable from any existing property in `10-testing.md`
§6.

**And it only reproduces the original split for a FULL return.** For `T′ < T` the negation rule gives each
vendor `allocateᵢ(T′)`, which is that vendor's share *of the partial amount* — not the same fraction of what
that vendor actually received, because the residue of `T′` is ranked over `T′`'s remainders. On a 100.00
purchase split `33.34 · 33.33 · 33.33` a 50.00 partial refund returns `16.67 · 16.67 · 16.66`, and the vendor
who won the cent on the way out is not the one who gives it back. Every leg sums, every conservation property
stays green, and after the second partial refund one vendor is a cent short of what they took.

> **Normative.** A partial return over a split runs `allocate` over the **remaining unreturned magnitude per
> part**, not over the return total: the return's part weights are `receivedᵢ − returnedᵢ` and the return is
> refused when its magnitude exceeds `Σ(receivedᵢ − returnedᵢ)`. The full-return case falls out of this as the
> case where the weights are the original per-part amounts, so there is still one algorithm.

That requires the per-part amounts of the original split to be **readable at return time**, which they are:
they are the legs of the capture transaction, and §4.5's `root_transaction_id` is what groups them. The
property is `Σ over any sequence of partial returns of partᵢ = receivedᵢ` once the sequence is complete —
which the single-total negation rule does not satisfy and which no existing property in `10-testing.md` §6
covers.

### 2.4 What holds §2

| Tier | Mechanism | Anti-inert floor |
|---|---|---|
| **2 · Compile** | `ordinal` required on `SplitPart`; `allocate` unsigned; `Distributable` brand | — |
| **1 · Engine** | none, and this is the honest part: the parts of a split are legs of one transaction, and no `CHECK` over a set of sibling rows can say *which* leg should have carried the extra unit. The engine holds the **sum** (the deferred double-entry trigger, invariant 6); it cannot hold the **recipient** | — |
| **Constructor** | `split_ordinals_invalid` · `split_weights_invalid` · `split_parts_exceeded` (§7) refused in `src/money/split.ts`, through the guard registry, before the throw (D4) | — |
| **4 · Scan** | `check-conto-invariant-127.mjs`: in `src/money/split.ts`, `src/marketplace/` and `src/pricing/`, **no comparator keys on an identifier**. Flags `sort`/`localeCompare`/`<`/`>` whose operands name `id`, `partyId`, `vendorId`, `uuid` or `key` | reports files walked and comparator sites inspected, through `scan-control-fixture` |
| **Property** | the allocation is a pure function of `(total, weights, ordinals)`: **invariant under permutation of party ids and under permutation of the input array**, **covariant with the ordinals** | `forAll` returns the case count and the spec asserts it |
| **Golden** | 1.00 EUR across three equal vendors, naming the winner by ordinal: `34 · 33 · 33` to ordinals `0 · 1 · 2`, with the fixture's party ids **deliberately ordered against the ordinals** — `vendor-c` at ordinal 0, `vendor-b` at 1, `vendor-a` at 2 | pinned cell, not a range in prose |

**The scan's control fixture set, and what it admits it cannot see.** One file it **must** flag:
`parts.sort((a, b) => a.partyId.localeCompare(b.partyId))`. Two it must **not**:
`parts.sort((a, b) => a.ordinal - b.ordinal)` and `entries.sort((a, b) => a.seq - b.seq)` in a non-money
module. And **two more it must not flag and does not catch**, carried in the fixture set as *negative
controls with a written reason* rather than left out so a reviewer discovers them later:

- the extracted key — `const rank = (p) => p.partyId; parts.sort((a, b) => rank(a).localeCompare(rank(b)))`
- the extracted comparator — `parts.sort(byParty)`, with `byParty` defined in another module

Both are the two-statement dataflow shape `F16` already named, and a lexical rule over the comparator
expression cannot see either. They are in the fixture set so the scan's own spec records that they pass, which
is the difference between a known limit and a hole. **The permutation property is the mechanism that
discriminates them**, and §2.1's third bullet is corrected accordingly: the prohibition is *scanned for its
literal shape and held by the property*, not scanned.

The mutations that must turn the tier red are therefore two, not one. **(a)** Swap `a.ordinal - b.ordinal`
for `b.ordinal - a.ordinal`: the 1.00-EUR golden must name a different winner. **(b)** Replace the comparator
with `(a, b) => a.partyId.localeCompare(b.partyId)`: the golden must go red *because* the fixture's ids sort
against its ordinals, and the permutation property must go red independently. A tiebreak nobody has ever seen
change an outcome is a tiebreak nobody has calibrated; a mutation that only ever flips the sign of the
sanctioned key never exercises the key the rule exists to forbid.

---

## 3. Rounding: three arithmetic sites, three different answers

`T18` condemns the input design because *"the commission truncates toward zero by integer division,
systematically favours the vendor; it has to be a **declared** rounding decision"*, and the corpus never says
where that declaration lives. `RoundingMode` occurs exactly once corpus-wide, in `applyRate`, bound to a
`UnitRate` and a rate card. A commission is basis points (invariant 58) — a different arithmetic shape — and
invariants 19, 31, 58 and 71 constrain its funnel, its timing, its representation and its location, and never
its **direction**. A `total * bps / 10000n` truncates, conserves money against the vendor leg, and leaves
every conservation property, invariant 34's sum check and the deferred trigger green while the bias returns at
roughly half a minor unit per event, always in the same direction.

The confusion underneath is that the corpus treats "rounding" as one thing. It is three, and only two of them
have a mode:

| Site | Shape | Mode | Declared where |
|---|---|---|---|
| **Unit rate → line amount** | `rate.scaled × quantity`, scaled down | **yes** | the rate card, today (`applyRate`, `02-money-and-parties.md` §1) |
| **Gross → commission** | `gross × bps / 10000` | **yes** | **the commission rule** — the site this document mints (invariant 128) |
| **Distributable → parts** | integer division with an exact residue | **no, and there must not be one** | — |

The third row is not an omission. **Largest-remainder allocation does not round**: it takes floors and
distributes an exact integer residue by a declared rank. Giving it a mode would be adding a second decision to
a step that already has an exact answer, and would silently re-introduce the residue-loss `05` §C exists to
prevent. Saying so here is what stops a future reviewer "completing" the table.

### 3.1 The declaration site

> **Normative.** A `CommissionRule` carries `readonly rounding: RoundingMode` as a **required field with no
> default**. It is refused when absent, and it is never inferred.

A default is precisely how truncation comes back: whoever writes the default writes the bias for every host
that never thought about it. The refusal is `commission_rounding_undeclared`, and it fires at three places
because a commission rule reaches the engine by three routes:

| Route | Tier | Mechanism |
|---|---|---|
| `config.conto.marketplace.commissions` | **3 · Boot** | `validate_config.ts`, through the single `fail()` funnel (`09-errors-and-types.md` `E2`) — a rule with no mode aborts the deploy |
| the host policy resolver's return | **request-time, fail-closed** | the structural check on the returned decision. Boot validates only that the hook **is a function**; the return shape is a request-time gate. That pairing is the house rule (`00-foundation.md` §5.9) and the established pattern next door for `RetrievalFilter` and `ResidencyResolver` |
| an internal `CommissionRule` literal | **2 · Compile** | the required field |

Boot cannot hold the resolver's return, and the reason is the general one: a hook is a function, and a function
has no shape until it is called. That is why the corpus pairs a boot check on existence with a request-time
check on the answer, and why this document does not invent a third posture.

### 3.2 The bias test, which is what stops a mode being declared and not implemented

Two mechanisms, because a golden pins cells and a property pins direction.

- **Goldens at exact half boundaries.** At 50 bps, `gross × bps / 10000` lands on an exact half whenever the
  gross is `100 mod 200` minor units. Two cells separate every mode that matters:

  | Gross | Exact | half-up | half-even | half-down | truncate |
  |---|---|---|---|---|---|
  | `81.00` | `40.5` | `41` | `40` | `40` | `40` |
  | `83.00` | `41.5` | `42` | `42` | `41` | `41` |

  One cell distinguishes half-even from half-up only in one direction; two cells distinguish it in both, which
  is the same reason invariant 18's total-order spec needs **three** elements rather than two.

- **A directional-bias assertion, and it is not a property.** Over `runs: 20_000` with a fixed `seed`, the
  **mean signed residue** of the computed commission against the exact rational must lie within `±0.02` minor
  units of the declared mode's signature. `truncate` sits at approximately `−0.5`; `half-even`, `half-up` and
  `half-down` all sit at approximately `0`.

  Two honesty clauses, because without them this reads as more than it is. **It separates `truncate` from
  everything and nothing else.** At bps granularity an exact half occurs with density 1/10000, so the three
  half-* modes' means differ by roughly `5 × 10⁻⁵` minor units — far inside any tolerance a 20,000-run sample
  can carry. Distinguishing them is the **goldens'** job, above, which is why both mechanisms are here and why
  the goldens are two cells and not one. **And it does not belong in the property tier.** `10-testing.md` §6's
  `forAll` shrinks a failing case and `--promote` pins it, and both are built for a boolean failure over one
  input; an aggregate over the whole sample has no failing case to shrink and nothing to promote. It is filed
  as a **unit spec** with an explicit `runs` and `seed`, reporting the mean it computed and the tolerance it
  compared against, so a reader sees the number rather than a verdict. A rule that declares `half-even` and is
  implemented by integer division goes red on that mean and on no single case, which is exactly how this
  defect behaves in production.

### 3.3 One rounding event per line

`02-money-and-parties.md` prints `applyRate(rate, quantity: bigint, rounding)` and claims in the same docblock
that *"rounding per unit and then summing … is impossible by signature."* **That claim is false about the
signature it prints**, and the falseness is the same order-of-operations defect as §1: `applyRate(rate, 1n,
mode)` called per usage increment and summed through the sanctioned `MoneyBag` is entirely inside the
sanctioned API, rounds once per call, and at €0.000003 per token prices 300 settles of 1,000 tokens each to
**zero** while the aggregated call yields 90 cents. That is risk `R3` reintroduced at the call boundary rather
than in the type — the very failure `UnitRate` was moved into wave 1a to prevent.

> **Normative.** A priced line performs **exactly one** `applyRate` call, over the aggregated quantity for that
> line. The funnel is `priceLine(rate, aggregatedQuantity, rule)`, and **no first-party call site outside
> `src/money/` and `src/pricing/`'s own line module calls `applyRate` at all**. That confinement is a scan over
> first-party source, not a type: `applyRate` remains exported under a dated deprecation (§6.2), because
> withdrawing a published symbol is the one thing `D7` forbids and the scan holds the rule without it.

| Tier | Mechanism |
|---|---|
| **2 · Compile** | `priceLine` is the bridge from a `UnitRate` to a `Money` that the docs and the types steer every caller to. `applyRate` stays exported with a dated deprecation notice rather than being withdrawn — `D7` permits *"deprecation with a date, never withdrawal"* — so the compile tier here is a signature that makes the right call the obvious one, and the scan below is what actually holds the rule (§6.2) |
| **4 · Scan** | `check-conto-invariant-131.mjs`: no `applyRate` call site outside the two permitted modules, and none inside a repeating construct anywhere — `for`, `for…of`, `for await`, `while`, `do…while`, `map`, `flatMap`, `reduce`, `forEach`, `Array.from(…, fn)`, or a function that calls itself. The repeat clause is the one that catches the shape the type cannot, and it matters **only inside the two permitted modules**, which is exactly where a per-unit accumulator would be written |
| **Property** | for every rate model: pricing the watermark increments individually and pricing the aggregated quantity **agree**, or the rate card declares which of the two is canonical and the other is **refused**. `02`'s honesty bound calls the alternative *"a different, equally exact, answer"*, which is true at cent-scale rates and false in the degenerate micro-rate case, where one of the two answers is zero |

**The scan's control fixtures:** three that must be flagged — `for (const d of deltas) total =
total.add(applyRate(rate, d, mode))`, `while (cursor < end) { total = total.add(applyRate(rate, step, mode));
cursor += step }`, and `deltas.flatMap((d) => [applyRate(rate, d, mode)])` — and one that must pass,
`priceLine(rate, sumOf(deltas), rule)`. The `while` fixture is the one that earns its place: the primary rule
already confines `applyRate` to two modules, so the repeat clause only ever fires inside them, and a
line-pricing accumulator inside the pricing engine is more likely to be a `while` over a watermark cursor than
a `for…of` over an array.

---

## 4. The two bounds that must be atomic

Both of the remaining findings are the same failure with different money on the other side: a rule that reads
sibling state, checks it, and then writes — with nothing serialising the two halves.

### 4.1 Why the mechanisms already named do not hold

- **A `CHECK` sees the row it is given and no other row.** It cannot sum siblings, so a bound over "everything
  refunded against this capture" is not expressible as a `CHECK` on the refund. Invariant 38's mechanism column
  says *"constraint + scan"*, and the scan it names guards a **different** property (that the pricing engine is
  not called from the refund path, `05` §F), which leaves the cumulative bound holding the bare word
  *constraint*. It has no `DB_GUARANTEE_PROOFS` row, no `ContoErrorCode`, no doctor check and no concurrency
  catastrophe.
- **A deferred `CONSTRAINT TRIGGER` under READ COMMITTED sees committed rows and its own.** Two transactions
  each refunding 60.00 against one 100.00 capture both see a cumulative 0, both pass at `COMMIT`, and 120.00
  leaves. The naive `AFTER INSERT … SELECT SUM(…)` is the path of least resistance and it over-refunds. No
  document in this corpus states an isolation level for money writes, so nothing rescues it.
- **A `CHECK` on the balance, however, *does* close its race** — and the finding that says otherwise is half
  wrong. Two concurrent payouts of 400 against 500 do not both pass: the single-writer trigger's
  `balance = balance + delta` makes the second `UPDATE` wait on the row lock, re-evaluate against the committed
  new version, and produce `−300`, at which point the `CHECK` refuses with `23514`. That is the identical
  argument `06-product-parity.md` §6 already makes for the promotion counter (*"PostgreSQL re-evaluates the
  condition after releasing the row lock"*). **The race is closed wherever the `CHECK` exists.** The real hole
  is that `C3` requires it to be **absent** on exactly the account types a chargeback lands on, which are the
  same types payouts debit.

That last sentence is the whole of `F1`, and it dissolves once the `CHECK` stops being a statement about the
balance and becomes a statement about the balance **relative to what was forced on it**.

### 4.2 The voluntary floor

> **Normative.** `billing_accounts` carries `overdraft_floor bigint NOT NULL DEFAULT 0`, maintained by the
> **same single writer** as `balance` and `held_balance` (invariants 9 and 77) and bounded at `≤ 0` by
> `billing_accounts_available_floor` (§4.3), which also carries `balance >= overdraft_floor`.
>
> It is a **plain `bigint`, not `conto_minor`**, and that is the sibling document's own rule rather than an
> exemption this one asks for: `19-exactness-at-the-boundaries.md` §2.2 says *"Signed columns (`balance`, a
> checkpoint delta) stay plain `bigint` and say so in a comment: giving them a domain with no constraint buys
> a name and costs a schema object."* `overdraft_floor` is signed by definition — it is `≤ 0` — and it is the
> **third** column in that family, beside `balance`. Its comment says so.
>
> After each write, with `b` the new balance, `h` the held balance and `f` the old floor, branching on the
> **direction** of the movement and only then on its class:
>
> | Movement | New floor |
> |---|---|
> | raises the balance (any class) | `f′ = GREATEST(f, LEAST(0, b − h))` |
> | lowers it, **external** | `f′ = LEAST(0, LEAST(f, b − h))` |
> | lowers it, **voluntary** | `f′ = f` |

Three things in that table are corrections to an earlier draft, and each of them was a real defect.

**The ratchet is keyed on direction, not on class.** The first draft ratcheted only under a *voluntary*
movement, and a won chargeback, a provider reversal and a bank return are all **external credits** by this
document's own classification. Executed against the draft's own formulas on a live server: balance 0 / floor 0
→ chargeback lost (external, −300) → balance −300, floor −300 → chargeback **won** (external, +300) → balance
0, floor stays −300 → voluntary payout 300 → balance −300, floor −300, and `balance >= overdraft_floor` passes.
300 leaves against a zero position, on the exact history §4.6 builds a mechanism for. Under the rule above the
same sequence ratchets the floor to 0 on the won chargeback and the payout is refused with `23514`. Verified
by execution, not by reading.

**The floor tracks `b − h`, not `b`, and that is what makes §4.3 hold.** A floor that drops to the raw balance
wipes the voluntary available to zero while an existing hold does not move, so the held constraint of §4.3
fails on the next external hit. Executed: balance 500 / held 100 / floor 0, chargeback 300 → floor 0, then a
second chargeback 300 → balance −100 and, under the `b` form, floor −100, available 0, held 100 → `23514` on
an account type `C3` says must accept it. Under the `b − h` form the same second chargeback gives floor −200,
available 100, held 100, and it **commits**. The proof is not the fixture: for any external lowering,
`f′ = LEAST(0, f, b − h) ≤ b − h`, so `h ≤ b − f′` by construction, whichever of the three terms the `LEAST`
picks. The held bound cannot be tripped by an external movement, and that is now demonstrated rather than
asserted.

**A voluntary lowering leaves the floor alone.** It does not need a formula: the `CHECK` refuses any voluntary
movement that would take the balance below `f`, so there is nothing for the floor to follow. Giving that arm
an expression would be a third place the floor is computed.

The floor is not a low-water mark — a low-water mark would leave a top-up followed by a voluntary debit
spending the forgiven deficit a second time.

**The seven-row table, run against PostgreSQL 16 with the constraints of §4.3 installed** (`h = 0` throughout,
so the reader can see the floor alone; the held case is §4.3's):

| # | Movement | Balance | Floor | Verdict |
|---|---|---|---|---|
| 1 | start | `500` | `0` | — |
| 2 | chargeback `300` (external) | `200` | `0` | recorded |
| 3 | payout `200` (voluntary) | `0` | `0` | allowed |
| 4 | chargeback `300` (external) | `−300` | `−300` | **recorded, never refused** (`C3`) |
| 5 | consume `1` (voluntary) | `−301` | `−300` | **`23514`** → `overdraft_prevented` |
| 6 | topup `500` (voluntary) | `200` | `0` | floor ratchets back |
| 7 | consume `400` (voluntary) | `−200` | `0` | **`23514`** — the forgiven deficit is not spendable |

Both horns of `F1` are gone. The `CHECK` is **unconditional on every account type**, so there is no type where
the voluntary half loses its engine mechanism and falls back to the prose *"the check inside the debit
transaction"*; and no external movement can ever trip it, because it moves both sides of the comparison
together. Two concurrent payouts serialise on the one account row exactly as before, and the loser gets
`23514` from a statement, not a silent `−300`.

### 4.3 The held sibling, conditioned — and the three constraint names

`03-ledger-and-data.md` §5 and `DB_GUARANTEE_PROOFS` both pin *"Held never exceeds balance"* with no
account-type conditioning, while the available-balance row carries one. Any admitted negative balance with
`held_balance ≥ 0` violates it, so `chargeback.absorb` raises `23514` at the statement on the very account type
`C3` says must accept it, and `10-testing.md`'s green condition (*"it is recorded and flagged; it is not
refused"*) goes red. The two rows contradict each other today.

`shared-decisions` assigns **every `CHECK` on `billing_accounts`'s balance columns to this document**, so all
three are written here in one place, with the names `21-outbound-containment.md` §4.2 already uses where it
already named one:

```sql
ALTER TABLE billing_accounts
  ADD CONSTRAINT billing_accounts_available_floor
      CHECK (balance >= overdraft_floor AND overdraft_floor <= 0),
  ADD CONSTRAINT billing_accounts_held_nonneg
      CHECK (held_balance >= 0),
  ADD CONSTRAINT billing_accounts_held_within_available
      CHECK (held_balance = 0 OR held_balance <= balance - overdraft_floor);
```

`balance − overdraft_floor` is the **voluntary available**: what the account holds above the part
of its position that was forced on it. Holds are voluntary by definition — nothing external takes a hold — so
conditioning the sibling on the same quantity as the floor is not a weakening, it is the same statement made
about the same money. It is also invariant 26 (payout against available, escrow against held) reading off one
expression instead of two. `21-outbound-containment.md` §4.2 states the bound its hold lifecycle needs
(`held_balance >= 0`, catching a double release even when the conditional `UPDATE` is bypassed) and cites this
row; it does not mint a second one.

**`held_balance = 0 OR …` is disjointness, and it is there because the alternative is a naming accident.**
Without the guard, the upper bound at `held_balance = 0` reduces to `0 <= balance − overdraft_floor`, which is
`billing_accounts_available_floor` restated — so a plain `wallet.consume` overdraft on a hold-free wallet
violates **both** constraints and PostgreSQL reports whichever it reaches first. Executed: it reaches them **in
constraint-name order**, not declaration order. The same two predicates declared in both orders under names
`a_held`/`z_floor` and `z_held`/`a_floor` reported `a_held` and `a_floor` respectively — declaration order
changed nothing and the name decided everything. An earlier draft of this section, whose floor constraint was
named `billing_accounts_voluntary_floor`, therefore reported the **held** constraint on a pure overdraft
(`h` sorts before `v`), and §8's chaos spec — which asserts every loser is `overdraft_prevented` — would have
gone red on a mechanism that worked perfectly.

Two changes close that, and they are deliberately belt-and-braces because one of them is a name. The guard
makes the predicates **disjoint** at `held_balance = 0`, so the outcome does not depend on a name at all; and
the floor constraint is renamed `billing_accounts_available_floor`, which sorts before both held constraints,
so it wins the overlap that remains. Executed with the final names: a hold-free overdraft reports
`billing_accounts_available_floor`, a hold beyond the available reports
`billing_accounts_held_within_available`, and a double release reports `billing_accounts_held_nonneg`.

**The residual, stated rather than smoothed:** an account that carries a live hold *and* is driven below its
floor by a voluntary debit violates the floor bound and the held bound at once — the `held_balance = 0` guard
does not reach that case, because the hold is not zero. Name order picks `billing_accounts_available_floor`,
which is the right answer for that cause, but by ordering rather than by proof. Making the two predicates
disjoint over the whole domain is not possible: they are two statements about one quantity.

**The name → code mapping is the contract, and `23514` is not.** **Seven** distinct constraints in this
document raise `23514` at the statement, and the SQLSTATE alone cannot tell them apart. The repo has already
paid for matching a raw SQLSTATE:
[`worm_ledger_writer.ts:177-179`](packages/core/src/services/worm_ledger_writer.ts#L177-L179)
retries on a bare `23505` with no constraint check, so a future `UNIQUE(tenant_id, idempotency_key)` would be
retried three times as a chain fork. `isDecidedPgError` narrows on `(sqlstate, constraint)` — the pair the
driver already carries — never on the SQLSTATE alone:

| Constraint | SQLSTATE | Code |
|---|---|---|
| `billing_accounts_available_floor` | `23514` | `overdraft_prevented` |
| `billing_accounts_held_nonneg` | `23514` | `held_balance_negative` |
| `billing_accounts_held_within_available` | `23514` | `insufficient_available_funds` *(already minted, `09` `E1`)* |
| `billing_transactions_commission_bps_range` | `23514` | `commission_rate_out_of_range` |
| `billing_transactions_commission_within_bps` | `23514` | `commission_bounds_violated` |
| `billing_transactions_returned_voluntary_bound` | `23514` | `refund_exceeds_captured` |
| `billing_transactions_no_self_citation` | `23514` | `movement_citation_invalid` |
| `billing_transactions_return_citation` | `P0001` | `movement_citation_invalid` |

**The count was "four" in three places and it was never four.** §1.3 and §5 both argue that constraint-name
ordering matters *because the reported name is what this table turns into a typed code*, and the repair round
minted three more `23514` constraints (the held bound split into two, and the citation rules) without adding
their rows here. A mapping table that is missing a row does not fail loudly: the constraint raises, no code
matches, and the refusal surfaces as an undecided `23514`, which is the raw-SQLSTATE handling this whole
paragraph exists to refuse. This is the maintenance-bomb shape §6 lectures `08-invariants.md` about, re-fired
inside the document that names it, and the fix is that the count is now **derived**: `check-conto-error-map`
asserts set equality between the constraint names this document declares and the keys of the mapping `Record`,
so a constraint added without a row does not compile.

**The two commission constraints get two codes, and that repairs the argument §1.3 rests on.** They both mapped
to `commission_bounds_violated`, which made §1.3's naming argument and §5's proof row false as written: under
either name order the typed code was the same, so the ordering bought the right constraint name in a log line
and nothing at the code layer. Two codes are also the honest reading of the two faults. A `commission_bps`
above its cap is a **rate** that a host's config or a resolver supplied, so it is a 422 the caller can act on;
a commission outside the bound that rate implies is our own writer producing an amount the `Distributable`
brand should have made unrepresentable, so it is a 500 and a library bug. §6.1 carries both rows.

### 4.4 Which movements are external — a facet on a table this document does not own

The trigger has to know the class of the movement it is applying, and it must not learn it from a caller: a
service bug that marks a voluntary payout external would lower the floor and buy itself an overdraft. Three
properties are needed at once — the classification must be **total** (no kind without one), **visible to
SQL**, and **not writable by the application role**.

**All three already exist, and none of them is this document's to build.** An earlier draft declared
`billing_movement_kinds` as a whole new table with a new boot validator, a new `P0001` refusal and a new
`REVOKE`. Every one of those was a second copy of something a sibling document already specifies, and the
duplication is the corpus's own live defect 6. What this section states is the **facet it needs** and what
would break without it; the mechanism is consumed.

> **Normative — what this document contributes.** `21-outbound-containment.md` §1's
> `MovementFacets` — the single `Record<KnownMovementKind, MovementFacets>` behind
> `billing_movement_kinds` — carries two further facets, materialised as two further columns on that one
> table, in the same `CREATE TABLE` as the rest of it:
> ```ts
> export type OverdraftClass = 'voluntary' | 'external' | 'inverse_of_cited'
> export type ReturnContribution =
>   'none' | 'returns_voluntary' | 'returns_external' | 'inverse_of_cited'
>
> // fields of 21's MovementFacets, beside `direction` and `reason`
> readonly overdraftClass: OverdraftClass
> readonly returnContribution: ReturnContribution
> ```
> The entry trigger reads `overdraft_class` from `billing_movement_kinds` to pick the floor arm of §4.2, and
> `return_contribution` to pick the counter of §4.6. **Neither is ever supplied by the caller.**

**Three names in that block were wrong, and each one was a name this document does not own.** The interface is
`MovementFacets`, plural, not `MovementFacet`; its two fields are `overdraftClass` and `returnContribution`,
not `overdraft` and `returns`; and there is no `haltable` field to sit beside, because `21` §1 deleted it with
an argument (it had never once differed from `direction === 'outbound'`, since a capture is not a ledger
movement at all). The repair round's own rule says a consumer states what it needs and **may not redefine the
shape**, and redefining it in a block labelled Normative is the strongest possible way to break that rule.

The two columns are also not added by a later `ALTER`. `21` §1 declares `billing_movement_kinds` with
`overdraft_class` and `return_contribution` in the base `CREATE TABLE`, alongside the transactions table, so
there is one statement and not a create followed by an alter. And the table is not a stub of its own at all: it is
born in `0012_create_billing_ledger_core_tables` beside the transactions table it constrains, which is `21`
§1's decision under `11-migrations.md` §6's granularity rule. An earlier draft of this section cited a stub
ordinal for it, and inventing an ordinal is how a basename gets renamed, which `MIG5` turns into a live host
re-creating a table it already has.

The facet values for the ten kinds `21` §1 tabulates: `wallet.topup` voluntary/none · `wallet.consume`
voluntary/none · `marketplace.purchase` voluntary/none · `escrow.release` voluntary/none · `commission.charge`
voluntary/none · `payout.request` voluntary/none · `refund.issue` voluntary/`returns_voluntary` ·
`offline.receipt` voluntary/none · `chargeback.absorb` **external**/`returns_external` · `reversal`
`inverse_of_cited`/`inverse_of_cited`.

**`OverdraftClass` gains `inverse_of_cited` and that is a fix, not a symmetry.** The earlier draft gave
`ReturnContribution` an `inverse_of_cited` member and `OverdraftClass` only `voluntary | external`, so one row
of the table had to serve both *reversal of a voluntary refund* (whose credit is voluntary) and *reversal of an
external chargeback* (whose credit is external, and whose floor arithmetic differs). That is precisely the
ambiguity `F36` found, solved in one column and left open in the other. With the third member, a `reversal`
takes both facets from the transaction it cites, read by the same trigger from the same row — and a `reversal`
whose citation is null is refused, because a reversal of nothing has neither sign nor class.

**What this document does NOT specify, and where each mechanism lives:**

| What is needed | Where it already is |
|---|---|
| the table, its primary key and its `declared_by` column | `21-outbound-containment.md` §1, in the transactions table's own stub, ordinal assigned by the integrator |
| totality over the library's vocabulary | `21`'s `Record<KnownMovementKind, MovementFacets>` — a known kind with no facets does not compile |
| totality over **host** kinds | `21`'s `declared_by` column plus its host registry; `MovementKind` is `(string & {})`, so a `Record` alone cannot reach a host kind |
| the refusal for an unclassified kind | `21`'s foreign key `billing_transactions.kind REFERENCES billing_movement_kinds(kind)`, answering **`23503`**. There is one refusal. This document's `P0001 movement_kind_unclassified` trigger and its error code are **deleted**: the FK already refuses the insert, and a second refusal for one condition is two things that can disagree |
| the boot cross-check, both directions, empty-is-a-violation | `21`'s `assertMovementClassificationInSync`, extended by the two facets rather than joined by a second validator. `21` §1 keeps that name in as many words: *"There is one function, not an `assertMovementFacets` beside it."* An earlier draft of this row named the function that does not exist and declared deleted the one that does |
| who may write the table | `17-database-trust-model.md` §1.2 and §2 — see below |
| the `// backoffice-scope-exempt:` marker and its invariant-33c reason | **here**, in this document. Both documents sent it to the other and neither wrote it; `21` says *"billing_movement_kinds stays exempt on 22's reason, not on a second one. There is one row, in 22."* The row is below |

**The `// backoffice-scope-exempt:` marker is written here, because both documents sent it to the other.**
`billing_movement_kinds` lives in the backoffice schema and carries no `tenant_id`, so invariant 33c's
backoffice-scope scan would report it. It is exempt, and the reason is this document's rather than `21`'s:

```ts
// backoffice-scope-exempt: a movement kind is platform vocabulary, not tenant data.
// Every tenant reads the same ten rows; a tenant_id column here would mean two tenants
// could disagree about whether payout.request is outbound, which is the disagreement
// 22 §4.4 exists to make impossible.
```

`21-outbound-containment.md` §1 owns the table and says the marker belongs here in as many words:
*"billing_movement_kinds stays exempt on 22's reason, not on a second one. There is one row, in 22."* An
earlier draft of this section's own table sent it back to `21`, so for one round it existed in neither
document, which is how a scan exemption goes missing without anyone deleting it.

**The privilege story is `17-database-trust-model.md`'s, and this document had it backwards.** The earlier
draft made a `REVOKE` the primary mechanism and a trigger the fallback, and then described the trigger as
*"weaker against a host that runs its application as the table owner"* — against the very line it quoted, which
says the triggers *"fire on every UPDATE/DELETE regardless of role (**unlike REVOKE, which the table owner
bypasses**)"*. The trigger is **stronger** in exactly the common shape, and an implementer following the draft
would have chosen the mechanism that does nothing. Doc 17 §1 settles it: under the default stock AdonisJS host
there is one principal, the app **is** the owner, a `REVOKE` over a grant that was never made is a no-op, and
*"the single writer becomes a trigger FIRST and a privilege SECOND, in that order."* Doc 17 §1.2 owns
`config.conto.database` (`topology: 'two-role' | 'single-role'`, `applicationRole`, `sweepRole`,
`acknowledgeSingleRoleDatabase`, the `database_topology_unsafe` refusal) and invariant 86's
`relowner`/`pg_has_role`/`has_column_privilege` probe with its doctor row. This document adds
`billing_movement_kinds` to that probe's table list and states nothing else about roles; `17` §2.2 carries the
table's grant story, which is `REVOKE ALL` then `GRANT SELECT` and nothing further, the one place in that
design where the positive allowlist is empty rather than narrow.

So, in doc 17's order: **the guard trigger first, the grant second.** The trigger holds against any role
including the owner; the grant allowlist holds against a compromised app credential and only under `two-role`,
and a fail posture that does not say `two-role` in the same sentence is the expensive kind of prose.

**The trigger is declaration-only, not write-only, and the earlier draft got the arm wrong.** A
`BEFORE INSERT OR UPDATE OR DELETE` trigger that raises unconditionally — what the draft specified — makes the
table unwritable by **its own seeding migration** and by §8's restore, with `ALTER TABLE … DISABLE TRIGGER` as
the only escape, and that requires ownership, which is the privilege the mechanism exists to neutralise. The
correct arm set is the WORM ledger's own, minus the insert:

```sql
-- BEFORE UPDATE (row) · BEFORE DELETE (row) · BEFORE TRUNCATE (statement),
-- all three onto one function raising ERRCODE 'insufficient_privilege'.
-- INSERT is NOT guarded: a declaration is inserted, never edited.
```

Executed against PostgreSQL 16, as the table's own owner: the seeding `INSERT` succeeds, `UPDATE` and `DELETE`
raise `42501`, `TRUNCATE` raises `42501` from the statement-level arm (per-row triggers do not see it — the
lesson [`create_worm_ledger_table.stub:71-78`](packages/core/stubs/migrations/create_worm_ledger_table.stub#L71-L78)
already records), a re-seed of an existing kind collides on the primary key with `23505`, and
`INSERT … ON CONFLICT (kind) DO NOTHING` re-seeds idempotently without changing a declared row. That is the
full lifecycle §8's restore needs, under a guard the owner cannot bypass.

### 4.5 The return bound: two edges, one aggregate, one atomic write

`05-integrity-gaps.md` §D says *"every link cites the previous one"* (a chain); invariant 38 says *"a refund or
reversal cites the original transaction"* (a star). They are different graphs and they compute different sums,
and no document names the citation column. Both statements are salvageable, and neither is wrong about what it
is for.

> **Normative.** A return row carries **both** edges, and **`reverses_transaction_id` is never null on a
> return.** On a first-generation return it cites the **capture**; on a later one it cites the **immediate
> predecessor**. That is `05` §D's chain, and it is what makes "a chargeback lost and then won" walkable.
> `root_transaction_id` cites the **capture** — invariant 38's star, and what the bound aggregates on. **The
> root is derived by the engine, never supplied:** a `BEFORE INSERT` trigger sets it to
> `COALESCE(parent.root_transaction_id, parent.id)`, one hop, no recursion, where `parent` is read
> **`WHERE id = NEW.reverses_transaction_id AND tenant_id = NEW.tenant_id`**.
> `CONSTRAINT billing_transactions_no_self_citation CHECK (reverses_transaction_id IS DISTINCT FROM id)`
> closes the self-citation. The **null** is closed by the same trigger, from the facet, and not by a `CHECK`:
> see below.

Three corrections are folded into that paragraph, and each was a defect the draft shipped.

**A first-generation return cited nothing, so it had no root.** The draft made `reverses_transaction_id` *"null
for a first-generation return against a capture"* while deriving the root as `COALESCE(parent.…, parent.id)`.
With no parent there is no root, so the star edge invariant 38 requires was NULL on **exactly the rows the
bound is about** — first-generation refunds, the majority — and no third column carried the capture id. The
chain reading loses nothing by having the first link point at the capture: the capture *is* the predecessor of
a first-generation return. `05` §D's *"every link cites the previous one"* is then true of every link, with no
special case, and invariant 38's star is `root_transaction_id` for all of them.

**The parent lookup had no tenant predicate.** The conditional `UPDATE` below carries `AND tenant_id = ?`, so
the rule was known; the trigger's lookup was specified as a bare lookup by id, in a multitenant money ledger.
A row whose `reverses_transaction_id` names another tenant's capture would have derived that tenant's root and
then aggregated against it. The lookup is scoped, and a lookup that finds no row raises rather than leaving the
root null — `P0001`, `return_parent_not_found`, at the statement.

**Nothing tied the bound's target to the derived root.** See below.

Deriving the root in the trigger is what makes the two edges incapable of disagreeing. A denormalised column
the service fills is a second source of truth for the same fact, and the corpus has already paid for that shape
twice.

**The bound itself is a conditional write, not a read followed by a write.** On the capture row:

```sql
UPDATE billing_transactions
   SET returned_voluntary_minor = returned_voluntary_minor + ?
 WHERE id = $root AND tenant_id = $tenant
   AND returned_voluntary_minor + returned_external_minor + ? <= captured_minor
   AND returned_voluntary_minor + ? >= 0
RETURNING returned_voluntary_minor::text
```

**`$root` is `NEW.root_transaction_id` of the return row, not a capture id the caller chose.** The draft
targeted `WHERE id = ?` with the id supplied by the service, which meant the two edges the trigger works so
hard to keep consistent were not the thing the bound aggregated on: a caller — or a service bug — passing a
different capture incremented the wrong ceiling, and every gate stayed green. The recipe reads the derived
column off the inserted return and uses it; a `CHECK` cannot express "this statement's target equals that
row's column", so the binding is held where it can be: the return recipe is the single audited site that
issues this statement (invariant 29's named recipes), and the scan of invariant 123 asserts no other module in
`src/marketplace/` or `src/ledger/` writes `returned_voluntary_minor` at all.

`::text` on the `RETURNING`, because invariant 104 makes it engine-tier: *"A driver value becomes a `Minor` only
through `minorFromRow`; money reads project `::text`"*. One cast, and it is the sibling document's rule, not a
preference of this one.

**Zero rows is not one answer, and the draft declared it terminal.** *"Zero rows returned **is** the
refusal"* — but zero rows also means the row does not exist, or belongs to another tenant, or (before the
`NOT NULL DEFAULT 0` below) that a counter was NULL. A refund citing a capture that is not there was reported
to the caller as `refund_exceeds_captured`, which sends an operator to look at an amount when the problem is
an id.

> **Normative.** On zero rows the recipe re-reads `SELECT id FROM billing_transactions WHERE id = $root AND
> tenant_id = $tenant` **inside the same transaction**. Absent → `transaction_not_found`. Present → the
> refusal the sign asks for: `refund_exceeds_captured` on a positive delta, `reversal_exceeds_returned` on a
> negative one. The second read costs one indexed lookup on the refusal path only, and it is inside the
> transaction that already holds the row, so it cannot see a different world than the `UPDATE` did.

This is the shape the corpus already endorses for the structurally
identical bound in invariant 52 (*"conditional `UPDATE … RETURNING` inside the transaction"*), and the repo
already ships the reasoning verbatim for its own at-most-once fence:
[`action_ledger.ts:103-105`](packages/ai/src/services/action_ledger.ts#L103-L105) — *"A SELECT-then-INSERT would
have a window where two requests both read 'absent' and both insert, and the one that lost would surface as a
duplicate-key error AFTER its handler had already run."* It is atomic for the same reason the promotion counter
is: the second writer waits on the capture row's lock, then re-evaluates the predicate against the committed
new version. **Executed against PostgreSQL 16 under the default `READ COMMITTED`:** two sessions each issuing
the statement for 6000 against one 10000 capture — the first returning `6000` and holding its transaction open,
the second blocking on the row lock and, on the first's commit, reporting **zero rows** and leaving the counter
at 6000. Exactly one commits, and the loser's refusal is a row count, not a `40001`.

Three structural requirements follow, and all three are engine-held:

- **The counters live on the capture row**, so every return against one capture contends on one row. A bound
  spread across sibling rows has nothing to lock.
- **`captured_minor`, `returned_voluntary_minor` and `returned_external_minor` are `bigint NOT NULL`, the two
  counters `DEFAULT 0`**, and this is not housekeeping. Executed: with the counters nullable and NULL,
  `returned_voluntary_minor + returned_external_minor + ?` evaluates to NULL, the predicate is neither true nor
  false, the statement matches **zero rows**, and **every refund in the system is refused** as
  `refund_exceeds_captured`. The same NULL vacuity was executed against §1.3's commission `CHECK`: a row with
  `commission_bps` NULL and `commission_minor` 999999 was **admitted**, because a `CHECK` whose expression is
  NULL passes. A `CHECK` over a nullable column is a `CHECK` with a hole in it, and the hole is silent on the
  admitting side and total on the refusing side.
- **`captured_minor` is immutable once set** (invariant 126), by a `BEFORE UPDATE` trigger raising `P0001`.
  Otherwise the ceiling is raisable and the bound is decorative. The trigger, not a grant, because the
  capture path legitimately writes the column once and, per `17-database-trust-model.md` §2, the trigger is
  the mechanism that holds under both topologies.

### 4.6 The `C3` collision, split the way `C3` split the balance

The bound as written in three documents is defined over *"everything refunded and reversed"*. A chargeback is
**externally forced** and `10-testing.md` catalogue C requires that *"the external negative is recorded and
flagged; it is not refused"*. A single counter with a single refusal cannot serve both: either the refusal
never fires (and the bound is fiction), or it fires on a chargeback (and the corpus contradicts itself, losing
the trace of money that actually moved).

So the invariant splits exactly as invariant 10 split — one half refusable, one half recorded and flagged:

| Half | Written by | Ceiling | Posture |
|---|---|---|---|
| `returned_voluntary_minor` | the conditional `UPDATE` above, whose predicate counts **both** halves against `captured_minor` | headroom = `captured_minor − voluntary − external` | **refused** with a typed code |
| `returned_external_minor` | an unconditional `UPDATE … + ?` inside the same transaction as the entries | none | **recorded**, never refused |

And behind the conditional write, the engine's own floor, which holds even if our predicate is wrong:

```sql
ALTER TABLE billing_transactions
  ADD CONSTRAINT billing_transactions_returned_voluntary_bound
      CHECK (returned_voluntary_minor >= 0
         AND returned_external_minor  >= 0
         AND returned_voluntary_minor <= captured_minor);
```

This is deliberately **weaker than the business rule**, and the gap is the honest part: the `CHECK` bounds the
half nobody can force, and cannot bound the sum, because bounding the sum would mean refusing a chargeback. The
difference — `voluntary + external > captured_minor`, an over-return that reached the bank — is therefore not
refusable anywhere and lands as a **doctor finding** (`conto.return_over_capture`, `error`, spec
`tests/@guarantees/behavior/integration/behavior_conto_return_over_capture_doctor.spec.ts`), which is the same
posture invariant 10 already takes for an external negative balance. A control that cannot be enforced is
declared as a limit rather than dressed as a mechanism.

`inverse_of_cited` closes the last piece, and §4.4 gives it to **both** facets rather than one. A `reversal`
has neither a sign nor an overdraft class of its own — it reverses another movement — so each of its two
facets is the inverse of the cited transaction's, read by the same trigger from the same row. A `reversal`
whose citation is null is refused: a reversal of nothing has no sign, and an implementer guessing at the sign
is exactly the ambiguity `F36` found.

**And the refusal reads the facet rather than a second encoding of it, which is where an earlier draft went
wrong twice in one line.** That draft wrote
`CHECK (kind_is_return(kind) = (reverses_transaction_id IS NOT NULL))`, named
`billing_transactions_return_cites_parent`, and **never defined `kind_is_return` anywhere**. Defining it would
have been the worse half: `billing_movement_kinds.return_contribution` already encodes which kinds are returns,
so a function with its own list is two encodings of one fact, which is the corpus's defect 6 inside the
document that keeps naming it.

The second thing wrong with it is that the biconditional is not the rule. It is `chargeback.absorb` that
decides this, and the fail postures already say what must happen to one: **recorded, never refused.** A
chargeback is externally forced and frequently has no in-ledger parent at all, so a rule reading *"every return
cites a predecessor"* refuses at the statement the one movement `C3` says must always land. The facet already
carries the three-way distinction the rule actually needs:

| `return_contribution` | Kinds | The citation |
|---|---|---|
| `none` | topups, consumes, purchases, releases, commissions, payouts, receipts | **forbidden** |
| `returns_voluntary` | `refund.issue` | **required** — invariant 38's star, and a refund always has a capture |
| `inverse_of_cited` | `reversal` | **required** — it takes both its facets from the row it cites |
| `returns_external` | `chargeback.absorb` | **permitted, never required** — the money left without asking us |

That is total over the facet, so a facet value added later has to decide its column. It is enforced as a
conjunct of the `BEFORE INSERT` trigger that already reads `return_contribution` from `billing_movement_kinds`
for this row (`conto_return_root_derive`), because that read has already happened and a `CHECK` cannot reach
another table. `P0001` on constraint `billing_transactions_return_citation`, mapped in §4.3.

**Losing the `CHECK` tier for this one rule is a real cost and it is priced rather than waved past.** A `CHECK`
holds against any writer including the owner and needs no trigger to be armed; this rule now depends on a
trigger, which `17-database-trust-model.md` §2.4's `tgenabled IN ('O','A')` doctor row is what watches. The
alternative was a second copy of the classification, and this document's whole §4.4 argument is that a second
copy is worse than a tier. The trigger is not a new one: it is a conjunct in a trigger this section already
specifies, on a read it already performs.

---

## 5. What the engine raises, and the mutations that prove it

Every row here is a `DB_GUARANTEE_PROOFS` entry, each with raw SQL that **bypasses the ORM**, the SQLSTATE it
must raise, and — new in this pass — **the catalogue object that raises it**, which is the `object` field
`23-the-invariant-ledger.md` §5 adds to `DbGuaranteeProof` and this document consumes. Two rows are
restatements of rows that exist today whose predicates this document changes; they are marked. A trigger no
test has fired is a trigger we do not know exists.

**Why `object` is not optional here.** Seven constraints in this document raise `23514` at the statement and
map to six different typed codes. PostgreSQL was executed on this point and it reports the **alphabetically
first** violated constraint, not the first declared — so a spec that asserts a SQLSTATE is asserting
approximately nothing, and §8's chaos row, which counts losers by code, would read the held constraint's
`23514` on any account carrying a hold. Every row below names its object; the runner asserts `(sqlstate,
constraint)` as a pair.

| Guarantee | Kind | Raises | Object | At | Injected mutation (abridged) | Proves |
|---|---|---|---|---|---|---|
| No voluntary debit below the external floor | check | `23514` | `billing_accounts_available_floor` | statement | `UPDATE billing_accounts SET balance = balance - 1 WHERE id = $seeded_zero_balance;` **as the table owner** (see below) | invariant 121 *(restates the existing "No voluntary overdraft" row)* |
| The floor follows an external debit | conditional-update | *(none — must succeed)* | `conto_entry_write` (the single-writer trigger) | commit | seed `(balance 0, held 0, floor 0)`; **insert a `chargeback.absorb` entry of 300 through the real writer**; assert `(balance, floor) = (−300, −300)` | invariant 121, the floor arm |
| The floor ratchets on an external credit | conditional-update | *(none — must succeed)* | `conto_entry_write` | commit | continue the row above; **insert a `reversal` citing that chargeback through the real writer**; assert `(balance, floor) = (0, 0)`, **not** `(0, −300)` | invariant 121, the ratchet |
| A voluntary debit after a forgiven deficit is refused | check | `23514` | `billing_accounts_available_floor` | statement | continue again; insert a `payout.request` entry of 300 through the writer; expect the refusal | invariant 121, the ratchet's consequence |
| An external negative is admitted **on an account carrying a hold** | conditional-update | *(none — must succeed)* | `conto_entry_write` | commit | seed `(balance 500, held_balance 100, floor 0)`; two `chargeback.absorb` entries of 300 through the writer; assert the second **commits** at `(−100, 100, −200)` | invariant 122, the `C3` half |
| Held never exceeds voluntary available | check | `23514` | `billing_accounts_held_within_available` | statement | `UPDATE billing_accounts SET held_balance = balance - overdraft_floor + 1 WHERE id = $seeded;` | invariant 122 *(restates the existing "Held never exceeds balance" row)* |
| Held never goes negative | check | `23514` | `billing_accounts_held_nonneg` | statement | `UPDATE billing_accounts SET held_balance = held_balance - 200 WHERE id = $seeded_held_100;` | invariant 122 *(the bound `21-outbound-containment.md` §4.2 needs and cites)* |
| Cumulative voluntary return ≤ capture | check | `23514` | `billing_transactions_returned_voluntary_bound` | statement | `UPDATE billing_transactions SET returned_voluntary_minor = captured_minor + 1 WHERE id = $capture;` | invariant 123 |
| Two concurrent returns cannot both pass | conditional-update | *(none — a row count)* | `billing_transactions_pkey` (the row lock) | — | two connections issue §4.5's statement for 6000 against one 10000 capture; **exactly one reports a row**, asserted on the count, not on an error | invariant 123, the race |
| The capture ceiling is immutable | trigger | `P0001` | `conto_captured_immutable` | statement | `UPDATE billing_transactions SET captured_minor = captured_minor * 2 WHERE id = $capture;` | invariant 126 |
| The commission is a rounding of the gross | check | `23514` | `billing_transactions_commission_within_bps` | statement | `INSERT INTO billing_transactions (gross_minor, commission_bps, commission_minor, …) VALUES (10000, 50, 51, …);` — order B's own number | invariant 124 |
| A commission rate above its own gross is refused, **and named correctly** | check | `23514` | `billing_transactions_commission_bps_range` | statement | `INSERT … VALUES (9223372036854775, 2000000000, 1, …);` — a bps above the cap **whose commission also falls outside the bound that bps implies**, so both constraints are violated at once and the assertion is about which one is reported. Executed both ways: under reversed names the same row is reported against the bounds constraint, which since §4.3 gave the pair two codes is now genuinely the wrong typed code, `commission_bounds_violated` (a 500, our bug) instead of `commission_rate_out_of_range` (a 422, the caller's rate) | invariant 124 |
| A return that must cite a predecessor and does not | trigger | `P0001` | `billing_transactions_return_citation` | statement | `INSERT INTO billing_transactions (kind, reverses_transaction_id, …) VALUES ('reversal', NULL, …);` | invariant 130 |
| An externally forced return with **no** predecessor is admitted | conditional-update | *(none — must succeed)* | `conto_return_root_derive` | statement | `INSERT INTO billing_transactions (kind, reverses_transaction_id, …) VALUES ('chargeback.absorb', NULL, …);` — the `C3` posture, and the row a biconditional would have refused | invariant 130 |
| A non-return citing a predecessor | trigger | `P0001` | `billing_transactions_return_citation` | statement | `INSERT INTO billing_transactions (kind, reverses_transaction_id, …) VALUES ('wallet.topup', $capture, …);` | invariant 130 |
| A return's root cannot cross a tenant | trigger | `P0001` | `conto_return_root_derive` | statement | `INSERT INTO billing_transactions (tenant_id, kind, reverses_transaction_id, …) VALUES ($tenant_b, 'refund.issue', $capture_of_tenant_a, …);` | invariant 130 |
| The classification is declaration-only | trigger | `42501` | `billing_movement_kinds_no_update` | statement | `UPDATE billing_movement_kinds SET overdraft_class = 'external' WHERE kind = 'payout.request';` **as the table owner**, so the proof is about the trigger and not about a grant | invariant 125 |

`23514`'s `decides` list in `PG_ERROR_CODES` gains invariant 121, invariant 122, invariant 123, invariant 124 and
Invariant 130; `P0001`'s gains invariant 126 and invariant 130; `42501`'s gains invariant 125. `23503` is **not** added
here — `21-outbound-containment.md` owns the unclassified-kind refusal and `18-ledger-chain-and-verification.md`
owns adding the code. The count that reports how many mutations were injected against the size of
`DB_GUARANTEE_PROOFS` is the existing `db-guarantee-mutation` gate; this document adds rows to it and no new
gate, because a gate that measures the same thing twice is the duplication the doctrine forbids.

**Two things about this table that a reader must not skim.**

**The floor's arithmetic is proved through the writer, not by hand.** The draft's two floor mutations were
inert: `UPDATE … SET balance = balance - 1` left `overdraft_floor` untouched, and `SET balance = -300,
overdraft_floor = -300` wrote **both** columns by hand to the pair that makes the `CHECK` pass. Neither went
through the single-writer trigger, so neither exercised `f′ = GREATEST(f, LEAST(0, b − h))` or
`f′ = LEAST(0, f, b − h)` — the arithmetic where the two real defects of §4.2 lived. This document's own rule
is that a trigger no test has fired is a trigger we do not know exists, and the floor-maintenance trigger had
no row at all; only the static `CHECK` did. The four `conditional-update` rows above insert entries of each
class **through the real writer** and assert the resulting `(balance, held_balance, floor)` triple. They need an expected outcome that is not a
SQLSTATE, and `23-the-invariant-ledger.md` has ruled that `DbGuaranteeProof.expect` is **not** widened for it:
`db-guarantee-mutation` injects a mutation and catches a SQLSTATE, so a row whose outcome is a state rather
than an error is a row that harness cannot run. Those rows therefore live in `17-database-trust-model.md`
§4.5's second literal, `RLS_ISOLATION_PROOFS`, alongside `20`'s two zero-row rows and `21`'s hold transition.
The original wording of this paragraph left the decision open;
if it lands as `'zero-rows'`-only, these rows carry the assertion in their spec and say so.

**Every mutation runs as the table owner, and none as a second role.** The draft's last row said *"as the
application role"*, and no harness in this repository can execute it: both host apps have exactly one
principal (`DB_USER`, spread across every connection), and the only extra roles are `rls_ci` and `plugin_ro`,
created in `.github/workflows/ci.yml:579,599` for two specific specs. A proof row that depends on
infrastructure the document does not add is a proof row that self-skips. The privilege half of invariant 125 holds
only under `17-database-trust-model.md`'s `two-role` topology, is proved by **that** document's invariant 86
probe, and is stated here with the qualifier rather than mutated here without one. What is proved here is the
trigger, which holds under both topologies — and it is run as the **owner** precisely because that is the
adversary the trigger exists for.

---

## 6. The invariants this document adds

These were placeholders `NEW-22-a` through `NEW-22-k`; the integration pass assigned them **121–131**, and
under `D7` they are never renumbered and never reused.

| # | Invariant | Held by | Tier |
|---|---|---|---|
| 121 | **No voluntary movement leaves the balance below the account's external floor**, and the floor moves down only under an externally-classified movement that lowers the balance, and ratchets back toward zero on **any** movement that raises it | `billing_accounts_available_floor` + the single-writer trigger maintaining the floor + four injected mutations through the writer | **1 · engine** |
| 122 | **Held never exceeds the voluntary available** (`balance − floor`) **and never goes negative**, so an admitted external negative does not make the sibling constraint unsatisfiable even on an account carrying a hold | `billing_accounts_held_within_available` + `billing_accounts_held_nonneg` + injected mutations, one of them with `held_balance > 0` before the external negative lands | **1 · engine** |
| 123 | **Cumulative voluntary return never exceeds the capture**, enforced by a conditional `UPDATE … RETURNING` bound to the return's derived root, inside the return transaction, with `billing_transactions_returned_voluntary_bound` behind it | conditional write + `CHECK` + concurrency catastrophe + the write-site scan | **1 · engine** |
| 124 | **A commission is a rounding of `gross × bps / 10000` and a function of the gross alone**, never of the partition | `Distributable` brand + `billing_transactions_commission_within_bps` bounding to `[floor, ceil]` in `numeric` + `billing_transactions_commission_bps_range` + the weights-independence property | **2 · compile**, backed at **1 · engine** |
| 125 | **Every movement kind declares its overdraft class and its return contribution, and neither is ever supplied by a caller** | `21-outbound-containment.md`'s `MovementFacets` `Record` and its `billing_movement_kinds` FK, consumed; plus this document's declaration-only guard triggers on that table (under `two-role`, additionally the grant allowlist of `17-database-trust-model.md` §2.2) | **2 · compile** + **1 · engine** |
| 126 | **The captured amount is immutable once set** | `conto_captured_immutable` `BEFORE UPDATE` trigger + injected mutation | **1 · engine** |
| 127 | **The split residue goes to the largest remainder, then the larger exact share, then the smaller declared integer ordinal** — never to an identifier; the ordinals are a permutation of `0 … n−1`; and the weights are non-negative with a positive sum | required fields + three constructor refusals + comparator scan with its four-fixture control set + permutation property + named golden whose ids sort against its ordinals | **2 · compile** |
| 128 | **A commission rule carries its rounding mode**; absent, it is refused at boot for config and at request time for a resolver's return | required field + `validate_config` `fail()` + request-time structural gate + two half-boundary goldens + the seeded bias spec | **2 · compile** + **3 · boot** |
| 129 | **A return's per-part allocation reproduces what each part received**: the negation rule for a full return, and an allocation over the remaining unreturned magnitude per part for a partial one | unsigned signature (invariant 102, consumed) + the negation property + the completeness property over random partial sequences | **2 · compile** |
| 130 | **A movement's citation matches its declared return contribution, and a return carries a root the engine derived within its own tenant**, never one the caller supplied | the `billing_transactions_return_citation` conjunct of the tenant-scoped `BEFORE INSERT` derivation trigger, reading `return_contribution` from `billing_movement_kinds`, plus `billing_transactions_no_self_citation` and four injected mutations including the `chargeback.absorb`-with-no-parent row that must **succeed** | **1 · engine** |
| 131 | **One rounding event per priced line**: a line prices from a single `applyRate` call over the aggregated quantity | funnel signature + call-site-and-repeat scan with four control fixtures + aggregation-agreement property | **2 · compile** + **4 · scan** |

**Three of these cannot be retrofitted, and the third is the correction.** `overdraft_floor` added after
accounts already carry negative balances means deciding **retroactively which part of each negative was
externally forced**, and the rows do not carry the answer — the same shape as invariant 80's `routing_state`
and invariant 33a's `tenant_id`. Invariant 125's two facet columns inherit it: movements written before the
classification existed leave balances whose voluntary/external decomposition nothing can reconstruct. And
**Invariant 130 joins them**, on invariant 80's exact argument: a return written before `reverses_transaction_id`
and `root_transaction_id` existed does not carry its parent, the transaction rows are immutable, and deciding
after the fact which capture each historical refund belonged to is a guess. All three belong in **wave 1b**,
with the accounts and transactions tables.

**And the claim that the return counters are backfillable is withdrawn.** The draft said
`returned_voluntary_minor` and `returned_external_minor` are derivable by a pass over the entries *"provided
the movement kind is on the transaction row"*. The kind gives the **sign**; the citation gives the
**grouping**, and without `root_transaction_id` there is nothing to group by. The counters are backfillable
**only after invariant 130 has landed**, over the returns written since it landed — which is the same statement as
saying they arrive in wave 1b with the columns they aggregate. Filing them as a cheap backfill was the kind of
sentence that reads as reassurance and holds nothing.

`08-invariants.md`'s **"The six that cannot be retrofitted"** heading and its bullet list both need the number
this adds. That list's own note records that the heading already drifted once (*"The heading said four over
five bullets"*) and calls it *"the corpus's own last maintenance bomb"*; adding three bullets and leaving the
word "six" re-fires it at exactly the scale it fired at before. This document does not edit that file — the
patch is stated for the integrator, with the three bullets it needs.

### 6.1 The error codes, with the three `Record` rows `E1` demands

The draft minted six codes and supplied none of the rows. `09-errors-and-types.md` `E1` requires **all three**
per code — `HTTP_STATUS`, `RETRYABILITY`, and `GUARD_BINDING` with a written reason for any `null` — and a
code without them does not compile, at which point invariant 67 demands a producing test. Eleven codes, and
each row is filled:

| Code | Status | Retryable | Guard | Produced by |
|---|---|---|---|---|
| `split_ordinals_invalid` | 422 | no | `guard.conto_split_invalid` | golden: a split with ordinals `0,0,2` |
| `split_weights_invalid` | 422 | no | `guard.conto_split_invalid` | golden: `W = 0`, and a second with `w₁ = −1` |
| `split_parts_exceeded` | 422 | no | `guard.conto_split_invalid` | unit spec at `maxSplitParts + 1` parts |
| `commission_rounding_undeclared` | 500 (config) / 422 (resolver) | no | `guard.conto_commission_rule_invalid` | boot spec on a config rule with no mode; request spec on a resolver returning one |
| `commission_bounds_violated` | 500 | no | `null` — *the `CHECK` is a backstop behind the `Distributable` brand; reaching it means our own writer produced a commission outside `[floor, ceil]`, which is a bug in the library and not a class of input a guard should count. `E3`'s thinness discipline: a guard that only ever fires on our own defect doubles a number an operator alerts on and tells them nothing actionable.* | the invariant 124 mutation |
| `refund_exceeds_captured` | 409 | no | `guard.conto_return_refused` | the family-D concurrency catastrophe, §8 |
| `reversal_exceeds_returned` | 409 | no | `guard.conto_return_refused` | golden: a chargeback lost, won, then a second reversal of the same win |
| `transaction_not_found` | 404 | no | `guard.conto_return_refused` | unit spec: a refund citing a capture id from another tenant |
| `held_balance_negative` | 500 | no | `null` — *the `CHECK` behind `21-outbound-containment.md` §4's conditional hold transition; a double release that reaches it has already bypassed the state machine, so the guard that should have counted it is `guard.conto_hold_not_open`, which that document owns and emits. A second emit here would count one incident twice.* | the `billing_accounts_held_nonneg` mutation |
| `commission_rate_out_of_range` | 422 | no | `guard.conto_commission_rule_invalid` | golden: an insert whose `commission_bps` is above the cap, asserted on the constraint **name** `billing_transactions_commission_bps_range` and not on `23514` |
| `movement_citation_invalid` | 422 | no | `guard.conto_return_refused` | three goldens, one per direction of §4.5's rule: a `reversal` with a null citation, a `wallet.topup` with a citation, and a row citing itself |

**`commission_rate_out_of_range` is a separate code from `commission_bounds_violated` and the split is the
repair of an argument, not a preference.** An earlier draft mapped both commission constraints to
`commission_bounds_violated`, which made §1.3's constraint-naming argument and §5's proof row false: they both
claim the alphabetical name order decides *the typed code*, and under one shared code it decided only which
name appeared in a log. The two faults are also genuinely different. A `commission_bps` above its cap is a
**rate** that arrived from a host's config or a resolver, so it is a 422 with a guard the caller's traffic can
move; a commission outside the bound that rate implies means our own writer produced an amount the
`Distributable` brand exists to make unrepresentable, so it stays a 500 with a `null` guard for the reason its
row already gives.

`overdraft_prevented` and `insufficient_available_funds` are **not** minted — both already exist in `E1`'s
list. `overdraft_prevented` has had no scenario producing it anywhere in the corpus, and §8's first
catastrophe row is that scenario; `insufficient_available_funds` gains the
`billing_accounts_held_within_available` mutation as its producer. `insufficient_funds`, which has the same
no-scenario problem, is **not** closed here and is named in the honesty bound rather than left silent.

`movement_kind_unclassified` is **withdrawn**. `21-outbound-containment.md`'s foreign key answers `23503` for
the same condition, and two error paths for one condition is the `E6` defect by name.

### 6.2 The public surface, and the five gates it trips

`00-foundation.md` §5.4 says a new public surface trips five anti-drift gates at once, and the draft's blast
radius costed none of them. This document introduces `Distributable`, `SplitPart`, `CommissionRule`,
`OverdraftClass`, `ReturnContribution`, `allocate`, `deductCommission`, `wholeOf` and `priceLine` on the
package's public surface. Each addition needs, together and in one commit: the `exports` entry, the matching
`typesVersions` entry, the api-extractor golden regenerated with `api-extractor run --local`, an entry in
Invariant 63's `Record<PublicEntry, readonly string[]>` import closure (**an entry in the existing literal, not
a second scanner**), and the docs page the `*_documented` integrity specs demand.

**`applyRate` is a different case and the draft mis-filed it.** §3.3 said it *"leaves the package's public
entry surface"*, which is a **withdrawal**, and `D7` permits *"additive before breaking … deprecation with a
date, never withdrawal"*. Corrected: `applyRate` stays exported and gains a deprecation notice naming
`priceLine` and a removal date; the invariant 131 scan enforces the one-call-per-line rule over first-party code
regardless of whether the symbol is reachable. The scan was always the mechanism; making the symbol
unreachable was a second one that cost a breaking change.

---

## 7. Configuration and constants

No threshold is a literal in source. Every row is a `DEFAULT_*` / `MAX_*` pair in `constants.ts`, with the
`MAX_*` imported into `validate_config.ts` and asserted with `assertBoundedInteger`
([validate_config.ts:2626-2631](packages/ai/src/validate_config.ts#L2626-L2631); its call sites begin at `:309`
— `00-foundation.md` §5.8 cites `:189`, which is inside a different docblock, and that citation wants
correcting).

| Config key | Shape | Default / Max | Why it is bounded |
|---|---|---|---|
| `conto.marketplace.maxSplitParts` | positive integer | `64` / `1024` | an unbounded split makes one transaction's leg count unbounded, and with it the residue loop, the sort and the number of rows one `COMMIT` carries. Refused with `split_parts_exceeded` |
| `conto.marketplace.maxCommissionBps` | integer bps | `10000` / `10000` | a host's own ceiling on any rule a resolver may return, so a policy bug surfaces as a refusal rather than as a bill. **The default is the arithmetic ceiling, not a number somebody thought was reasonable** — see below |
| `conto.operations.maxReturnChainDepth` | positive integer | `8` / `256` | doctor threshold only. A chain deeper than this is not refused — it is a legitimate if rare shape — it is **reported**, because an unbounded return chain is where a lost-then-won history stops being reviewable |

`10000` bps is a **hard cap, not host-tunable**: above it a commission exceeds its own gross, which is
`commission_exceeds_total`, already minted in `E1`. Its JSDoc carries *"Not host-tunable"* per `00-foundation.md`
§5.8. The engine carries it too — `billing_transactions_commission_bps_range` (§1.3) — because `D3` says the
database is the last line of defence and a cap that lives only in `validate_config.ts` is a cap a service bug
walks past.

**`maxCommissionBps` defaults to `10000`, and the earlier `3000` was a `D1` violation by the noun `D1` names.**
*"Nothing hardwired. … not commissions."* `10000` is derived — it is the point at which the commission equals
the gross, which is arithmetic. `3000` was a guess at a reasonable marketplace take, and it would have refused
a legitimate 35 % on a host that never read the line, with the library's opinion in the refusal. The library
expresses no view on what a commission should be; hosts tighten it downward, which is what a `MAX_*` with a
host-settable default is for.

**The three keys are pinned against the interface, not merely written down.** The repo's mould is
`AI_CONFIG_KEYS`, an `as const` list pinned by `contracts_ai_config_keys_match_interface.spec.ts`
([validate_config.ts:181-194](packages/ai/src/validate_config.ts#L181-L194)), whose docblock records the exact
failure a missing pin caused: *"a host writing `maxPromtChars` booted clean and then ran at the 32000 default
forever."* `CONTO_CONFIG_KEYS` gains `marketplace.maxSplitParts`, `marketplace.maxCommissionBps` and
`operations.maxReturnChainDepth`, and the bidirectional spec is what makes a typo in a host's config a refusal
rather than a silent default. Without it, a host that means to cap commissions at 500 bps and writes
`maxComissionBps` runs at `10000` and never hears about it — which is the same defect with money in it.

`RoundingMode` is deliberately **not** a config key with a default. It is a required field on each rule, per
§3.1, and the reason bears repeating: a default rounding mode is a bias somebody chose once on behalf of every
host that never read the line.

---

## 8. The tests, and what each of them can and cannot see

**Two catastrophes join the matrix**, both in family **D · Concurrency**, which today has nine rows and none
for the two daily paths this document is about. Their absence is the sharpest evidence in the pack: the corpus
added a row for a real-race `23505` and demanded a concurrency spec as invariant 52's own mechanism, while the
structurally identical race on the balance `CHECK` — the code `PG_ERROR_CODES` says *decides invariants 10, 26,
34* — got no row in any tier.

| Family | Injected failure | Green condition |
|---|---|---|
| **D** | N concurrent `wallet.consume` whose total exceeds the balance, **against an account already carrying a recorded external negative and a live hold** | exactly the debits that fit commit; every loser fails with `overdraft_prevented`, asserted **by constraint name and counter** (`billing_accounts_available_floor`, never by bare `23514`), and `Σ committed debits ≤ starting voluntary available` |
| **D** | two connections each refunding 60.00 against one 100.00 capture | exactly one commits; the loser is `refund_exceeds_captured` from a zero-row conditional write, asserted by counter and **not** by `40001`. **Executed against PostgreSQL 16 during this repair**: the second session blocks on the row lock, re-evaluates on the first's commit, and reports zero rows with the counter at 6000 |

The hold in the first row is what makes it a test rather than a fixture. Without it the account cannot
distinguish `billing_accounts_available_floor` from `billing_accounts_held_within_available`, and the whole
point of asserting by constraint name is that the two are different mechanisms with different codes.

`overdraft_prevented` and `insufficient_funds` appear exactly once each in the corpus today, in the code union,
with **no scenario anywhere producing either** — so the first row also feeds invariant 67's collector, which
currently has nothing to collect for `overdraft_prevented`. **`insufficient_funds` is left open, and this
document says so rather than closing its sibling and moving on:** it is not a code this document's mechanisms
produce, no scenario anywhere produces it, and either the code is dead and `E1`'s append-only rule means it
still needs a test, or its producing path lives in a document that has not claimed it. That belongs in the
integrator's pass, not in a sentence here that would read as covered. The catastrophe count moves from 37 to
39, and the count gate is what enforces that the rows arrived with the number.

**The property tier gains four**, none of which is derivable from the five it has:

1. the platform commission is independent of the weight vector (invariant 124, the order discriminator);
2. the allocation is invariant under permutation of party ids and of the input array, covariant with ordinals
   (invariant 127);
3. `allocate(−T) = map(negate, allocate(T))` (invariant 129);
4. over a random sequence of partial returns against one split, `Σ over the sequence of partᵢ = receivedᵢ`
   once the sequence completes (invariant 129, the partial half of §2.3).

Each reports its case count, because `forAll` returning zero cases is red like every other floor here. **The
directional-bias assertion is deliberately not on this list** — §3.2 explains why: it is an aggregate over a
sample, `forAll`'s shrink and `--promote` have nothing to act on for one, and it is filed as a seeded unit spec
with `runs: 20_000` and a stated tolerance.

**Three goldens, each pinning a cell rather than a range:** 100.00 EUR / 50 bps / three equal vendors with
every leg named; 1.00 EUR across three equal vendors naming the ordinal that wins, with the fixture's party ids
ordered against those ordinals so an id comparator turns it red; and the two half-boundary commission cells of
§3.2. Two more goldens exist for their codes rather than for their arithmetic and are named in §6.1:
`reversal_exceeds_returned` (a chargeback lost, won, then a second reversal of the win) and
`split_parts_exceeded`. Both are there because invariant 67's gate breaks on arrival for a code with no
producing test, and the draft minted both codes and named a producer for neither.

**Four scans, each with its control fixture set**, described by content in §1.3, §2.4, §3.3 and §4.5 — and
§2.4's and §3.3's now carry **negative controls for the shapes the scan cannot see**, which is the difference
between a known limit and a hole. The fourth is §4.5's: no module outside the return recipe writes
`returned_voluntary_minor` or `returned_external_minor` at all, which is how the bound's target stays tied to
the derived root when no constraint can express that. Each reports the number of files walked through the
existing `scan-control-fixture` gate; none is given a regex here, because no scan in this corpus is specified at that level and specifying one
only here would be a standard the design does not hold anywhere else.

**What the chaos tier borrows and what it gives back.** These specs seed and drain `billing_accounts` and
`billing_transactions` in the shared `multitenancy_test` database, and they **read**
`billing_movement_kinds`, which `21-outbound-containment.md` owns. The restoration contract is
`10-testing.md` `X1`'s, unchanged and inherited rather than re-invented: record whether each table **existed**
beforehand and restore **its existence**, not its rows. And one addition specific to this document, because
restoring existence is not restoring form: `billing_movement_kinds` is **re-seeded from the `MovementFacets`
`Record` on every restore**, since a table that comes back empty passes an existence check and then makes
every subsequent movement fail the foreign key.

**The meta-spec asserts the both-directions comparison, not a row count.** The draft said it *"asserts the row
count against the `Record`'s size"*, and a count is a rule about how many, not about which: a
`billing_movement_kinds` restored with the right number of rows and every kind classified `external` passes it
while every floor arithmetic in §4.2 silently takes the wrong arm. The comparison that catches that already
exists — `21`'s `assertMovementClassificationInSync`, both directions, naming the kind and both values — and it does not
re-run between specs, which is exactly why the restore has to call it rather than count. So the restore
**invokes it**, and the meta-spec's own control fixture is a restored table with the right cardinality and one
flipped `overdraft_class`, which must go red.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| Voluntary debit below the external floor | **closed** at the statement, `23514` / `billing_accounts_available_floor` → `overdraft_prevented` | the engine holds it on every account type, with no exemption for the types a chargeback lands on. Under **both** topologies: it is a `CHECK`, not a grant |
| Externally forced negative balance, on an account with or without holds | **recorded**, never refused | `C3`: refusing does not prevent the chargeback, it only loses the trace. The floor moves to `b − h`, so both the floor constraint and the held constraint move with it, and neither can be the thing that refuses it — proved by construction in §4.2, not asserted |
| Voluntary refund beyond the remaining headroom | **closed** inside the return transaction, zero rows from the conditional write → `refund_exceeds_captured` | a bound over siblings is not a `CHECK`, and a deferred trigger under READ COMMITTED cannot see an uncommitted sibling |
| A refund citing a capture that is absent or another tenant's | **closed**, and **distinguished** → `transaction_not_found` | zero rows has more than one cause; the recipe re-reads by `(id, tenant_id)` before it names one |
| Externally forced return beyond the capture | **recorded**, and reported by `conto.return_over_capture` | it already reached the bank; a refusal here would lose the trace of money that moved |
| A commission rule with no declared rounding mode | **closed** at boot for config, **closed** at request time for a resolver's return | boot cannot inspect a hook's return value; that is the request-time gate's job |
| A split with duplicate, sparse or missing ordinals, or with a zero-sum or negative weight vector | **closed** in the split constructor → `split_ordinals_invalid` / `split_weights_invalid` | after the ordinal there is no further tiebreak, so a non-permutation makes the rule non-total; and a non-positive `W` makes the rank undefined before the tiebreak is ever reached |
| A movement kind with no declared facet | **closed** at the statement, `23503`, by `21-outbound-containment.md`'s foreign key; and at boot by its `assertMovementClassificationInSync` | one refusal, in the document that owns the table. This one consumes it and adds none |
| Reclassifying a movement kind at runtime | **closed** at the statement, `42501`, by the declaration-only trigger — **under both topologies**; the grant allowlist adds a second tier **under `two-role` only** | the trigger fires regardless of role; a grant does not bind the owner, and the stock host **is** the owner |
| An `applyRate` call inside any repeating construct | **closed at build time**, silent at runtime | it is a scan; it holds against code that ships through the build and nothing else |
| Allocation order (commission before split) | **closed at compile time**, bounded at the engine | Postgres sees legs, not the arithmetic that produced them |

## What this does not buy you

**The engine bounds the commission; it does not decide it.** The `CHECK` of §1.3 refuses anything outside
`[floor, ceil]` of the exact rational. Both admissible roundings pass, so a rule that declares `half-even` and
truncates is invisible to it — that is the bias spec's job, and the bias spec is an aggregate, not a refusal.
A per-share commission over two parts can land inside the bound and be caught only by the compile-time brand
and the weights-independence property.

**The bias spec separates truncation from the rest, and the rest from nothing.** At bps granularity an exact
half occurs with density 1/10000, so `half-up`, `half-down` and `half-even` have mean signed residues within
roughly `5 × 10⁻⁵` minor units of each other — far inside any tolerance a sample can carry. Distinguishing
them is entirely on the two half-boundary goldens of §3.2. A host that declares `half-even` and implements
`half-up` is caught by two cells or by nothing.

**The ordinal makes the tiebreak declared, not unsteerable.** A host is free to compute its ordinals from party
ids. The mechanism moves that decision into host data where an auditor can read it in one place, and keeps it
out of a library comparator where nobody would look. §1's rule (1) is what keeps the *platform's* share out of
reach regardless.

**The comparator scan sees a shape, not a dataflow.** An extracted key (`const rank = (p) => p.partyId`) or an
extracted comparator (`parts.sort(byParty)`) passes it, and both are in the fixture set as declared negative
controls. The permutation property is what discriminates them, and a property is a sample: it holds against
what it generates.

**The return bound protects the capture, not the bank.** It stops us paying back more than we took, per
capture. It says nothing about whether the capture happened, whether the provider agrees the refund settled, or
whether an operator issued a second refund through the provider's dashboard. That is reconciliation's question
and it stays three-way. And its target is bound to the derived root by a **scan plus a single audited recipe**,
not by a constraint — a `CHECK` cannot say "this statement's target equals that row's column".

**Nothing here holds against a session with the table owner's rights, except the triggers.** The floor
arithmetic, the capture ceiling and the classification are all held by triggers, which
[fire regardless of role](packages/core/stubs/migrations/create_worm_ledger_table.stub#L44-L48), so an owner
with a `psql` prompt cannot reclassify a movement kind or raise a capture ceiling without dropping a trigger
first. What an owner **can** do is `ALTER TABLE … DISABLE TRIGGER` or `DROP TRIGGER`, and nothing in the
database refuses that. `17-database-trust-model.md` owns the trigger-state predicate, `tgenabled IN ('O','A')`, and its doctor row;
`23-the-invariant-ledger.md` owns `conto.engine_bindings_effective`, which re-asks `pg_constraint` and
`pg_trigger` whether each `object` named in §5 is still **enforcing**, not merely still there. Both are **observational**: an object dropped at
02:00 is refused by nothing and noticed at the next run. That residue is role management, and it is a runbook
entry — a **procedure**, which holds against nothing on its own.

**A gross above 9.22 × 10¹⁴ minor units is fine now and was not.** In `numeric` the commission bound has no
ceiling. It is worth recording that the integer form would have raised `22003` on amounts
`19-exactness-at-the-boundaries.md` explicitly permits (`MAX_CONTO_MAX_AMOUNT_MINOR = 10¹⁷`), because the same
trap is waiting for any future `bigint` product written into a `CHECK` in this bundle.

## Blast radius

Invariant 121, invariant 125 and invariant 130 are wave-1b schema on the accounts and transactions tables and cannot be
retrofitted, so getting them wrong is not a later correction: it is a decision, taken retroactively, about
which of each account's negatives was forced and which capture each historical return belonged to. The return
counters go with them rather than in a later backfill, for the reason §6 now states: the kind gives the sign,
the citation gives the grouping, and a backfill needs both. The rest is additive over wave 1b — the commission
`CHECK`s are `NOT VALID` add-then-validate, and the ordinals, the weights and the mode are compile-time
requirements over code that does not exist yet, so they turn nothing red on arrival.

**Nine new public symbols is not a free line.** `00-foundation.md` §5.4's five anti-drift gates fire together
for each of `Distributable`, `SplitPart`, `CommissionRule`, `OverdraftClass`, `ReturnContribution`,
`allocate`, `deductCommission`, `wholeOf` and `priceLine` — `exports`, `typesVersions`, the api-extractor
golden, invariant 63's import-closure entry, and the docs page. §6.2 costs them; the draft did not.

Four documents change shape rather than gaining a row: `05-integrity-gaps.md` §C stops offering an example and
states the tiebreak, and §D's chain and invariant 38's star stop contradicting each other by both being true of
different columns. `03-ledger-and-data.md` §5's two `CHECK` rows change predicate. `02-money-and-parties.md`
loses a false claim about a signature it prints. `08-invariants.md`'s "six that cannot be retrofitted" heading
and list gain three bullets and the number in the heading. Those are corrections to statements the corpus
already makes, which is a smaller blast radius than it looks and a larger one than leaving them.

**Three mechanisms this document previously specified are deleted rather than reconciled**, because
`shared-decisions` assigns them elsewhere: the `billing_movement_kinds` table definition and its
`assertMovementClassificationInSync` boot validator go to `21-outbound-containment.md`, which already creates
that table from one `Record` in migration `0012`; the `P0001 movement_kind_unclassified` refusal goes to the
same document's foreign key; and the whole role-and-privilege story goes to `17-database-trust-model.md` §1.2.
Deleting a mechanism is the smallest blast radius there is, and it is the one the draft did not have.

## Honesty bound

**The gap between the conditional write and the `CHECK` behind it is real and is not closed.** The conditional
`UPDATE`'s predicate is written by us; the `CHECK` is written by the schema. The `CHECK` can only bound the
voluntary half, because bounding the sum would refuse a chargeback. So a bug that writes
`returned_voluntary_minor` through some other statement is caught, and an over-return caused by an external
event that our voluntary refusal did not anticipate is **detected and never prevented**. That is the honest
shape of every `C3` bound in this bundle and it is stated rather than papered over.

**This document previously reasoned about roles, and it reasoned backwards.** It made a column-level `REVOKE`
the primary mechanism, called the trigger a fallback, and then described the trigger as *"weaker against a host
that runs its application as the table owner"* — against the line it quoted in the same cell, which says the
opposite. `17-database-trust-model.md` §1 settles the topology for the whole bundle and this document now
reasons from it. `17` §1.2 sets `topology` to **`two-role` by default** and refuses boot with
`database_topology_unsafe` when the probe disagrees; `single-role` is the acknowledged relaxation, and an
earlier draft of this paragraph called it the default, which is backwards. Under a `single-role` host the
application **is** the owner, so a `REVOKE` over a grant that was never made is a no-op and the trigger is the
mechanism that holds. That is the case this document's trigger-first ordering exists for, and it is a case a
host has to acknowledge rather than one it gets by not deciding. Every privilege claim left in this document
names `two-role` in the same sentence, per the bundle's rule for a guarantee that is true under one topology
and false under the other.

**The seven `23514` constraints are distinguished by name, and one pair overlaps by ordering rather than by
proof.** `billing_accounts_available_floor` and `billing_accounts_held_within_available` cannot both be
violated on a hold-free account — the `held_balance = 0` guard sees to that — but an account with a live hold
driven below its floor by a voluntary debit violates both, and PostgreSQL reports the alphabetically first,
which happens to be the right one. That is deterministic and it is not independent. Closing it properly would
mean the two predicates being disjoint over the whole domain, and they are not, because they are two statements
about one quantity.

**`insufficient_funds` still has no producing test anywhere in the corpus.** This document closes its sibling
`overdraft_prevented` with §8's first catastrophe row and leaves `insufficient_funds` open, because no
mechanism here produces it and inventing a scenario to satisfy a gate would be the theatre the doctrine
forbids. It is invariant 67's problem and it belongs to whichever document owns the path that raises it.

**`allocate` is exact; `priceLine` is not.** The residue rule loses no minor unit by construction. The line
boundary still has to be chosen, and choosing it differently gives a different and equally exact answer — with
the one correction this document makes to that claim: in the degenerate micro-rate case one of those answers
is zero, which is not a matter of taste, and invariant 131 is what forbids it.

**Every PostgreSQL claim in this document was executed; none of the design was.** The integer-division
truncation, the `NULL` vacuity of a `CHECK` and of the conditional `UPDATE`'s predicate, the constraint-name
evaluation order, the `22003` overflow ceiling and the exact gross at which it starts, the corrected floor
arithmetic over all seven rows of §4.2 plus the two counterexamples the review executed, the three constraint
names each reporting the cause they are mapped to, the declaration-only trigger permitting seeding while
refusing `UPDATE`/`DELETE`/`TRUNCATE` as the table's own owner, and the two-session conditional `UPDATE` under
`READ COMMITTED` — all ran against PostgreSQL 16.14 in a throwaway schema. That is arithmetic and catalogue
behaviour, not mechanism. Every mechanism above describes behaviour that does not exist yet, and nothing in
`C:\multitenancy-package` changes because this document does.
