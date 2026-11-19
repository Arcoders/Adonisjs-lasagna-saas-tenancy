# 08 Cost and quota: one mint, one choke, and a counter that has to go first

This rail holds two of the five criticals, and it holds the most dangerous property in the whole
corpus: **the excess never becomes an error.** Core's settle clamps `used` to `worst`, so every
under-reservation stops being *recorded* rather than being *refused*. The budget dashboard reads
healthy while the rail is being blown.

Thirteen locations. Ten of them are one omission read from different angles.

**Wave 7**, with two carve-outs this document states rather than leaving to the reader: **Q9 lands in
wave 0** and **Q3 lands in wave 10**, each for a reason section 5 argues from the code. Everything
else is wave 7, in the internal order `19-execution.md` section 2 defers to.

## 1. What already ships

- **Invariant I10 is real and guarded.** `check-ai-invariant-10.mjs` proves that exactly one module
  may **resolve** a price, and that the cost gate runs before the reservation so an unpriced call is
  a fail-closed 402 rather than a free pass. That scan stays.
- **The reserve, settle and release rails exist** and are fail-closed around the whole run, with the
  release in a fail-open `finally`. Backend outage resolves 503, over budget 402.
- **`resumeCostHold` exists** because a `CostHold` closes over a price and a price cannot travel in a
  queue payload without breaking I10. That design is correct and this wave keeps it.
- **The currency half of the ingestion estimate is already right.** `embedding_ingestion_service.ts:257`
  uses `promptChars: ingestionMaxBytes`, the document's real bound. It is the token half twelve
  lines down that disagrees with it.
- **The currency rail has had a clamp counter since it was written**, `AI_COST_ESTIMATE_CLAMPED_METRIC`
  at `cost_gate.ts:754` and again at `stream_extension.ts:637`. The token rail has none, which is Q9.

## 2. The gap

**The package spends an entire structural scan proving who may RESOLVE a price, and has no rule at
all about who may PLACE the hold.** That single asymmetry produces three independent implementations
of the estimate-to-reserve step (`cost_gate.ts:698`, the spine's hand-rolled reserve at
`stream_extension.ts:563-570`, and `reserveForOffload`'s bare reserve at
`embedding_ingestion_service.ts:265`), with the reserve rail's precondition restated in two of them
and absent from the third.

The two criticals sit at opposite ends of it:

**Critical one.** `reserveForOffload` reserves 512 `aiTokens` for a document it has already bounded
at 1 MiB in the currency dimension eighteen lines above. The shipped defaults are 512 tokens against
8,000 characters, and at the package's own most conservative characters-per-token constant an
8,000-character chunk is at least 2,000 tokens. A roughly fourfold under-reservation, and core's
settle clamps the excess away instead of refusing it.

**Critical two.** `isCarriedReservation` (`ingestion_offload.ts:212-222`) is a hand-rolled 4-of-7
shape check against core's `QuotaReservation`, wrong in **both** directions. Its first clause
requires a non-empty `id`, so it **rejects the documented inert handle** core returns for any
unbudgeted plan (`{ id: '', tenantId, quota, day: '', worstCase, ttl: 0, op: false }`). It never
reads `day`, `ttl` or `op`, the three fields core's key builders and TTL arithmetic actually use, so
it **accepts a reservation that settles nothing**. An unbudgeted tenant is a supported posture that
boot accepts with severity `info`, and every one of its async ingests and batches answers 202 and
can then never run.

The root of that one is a level down and it is instructive: `QuotaReservation` is logged as a
**forgotten export in core's own api-extractor golden**. It is reachable through `QuotaService.reserve`
and not importable. The AI package hand-rolled a fourth copy of the shape because it could not name
the type.

## 3. The invariants

Nine invariants, Q1 through Q9, one for each of `analysis/D5-cost-and-quota-final.md`'s D5-I1 through
D5-I9, in the same order. **The treatments here compress the analysis's field set**, most of them to
argued prose: the altitude argument and the fail posture survive in the text, the per-invariant
mutants and null mutants do not, and a corpus author writing `18-verification.md`'s `Mutant` records
takes the anchors from the analysis's own blocks rather than from here. Q7 is the exception and
carries its mutants, because it was restored from the analysis in the reconciliation pass and there
was nothing here to compress.

### Q1. Every micros and token figure is a whole number by type

The estimator's own docblock promises it "rounds up to whole micros" and gives the reason. The body
never rounds the total, and no type, spec or scan holds the promise. The mirror-image promise about
price integrality is equally unenforced. Two documented contracts, zero mechanisms, in the module
that gates money.

The only exit from micros arithmetic becomes a mint whose body rounds up, returning a branded whole
number. **Honest limit, carried in section 7:** the brand carries *whole*, never *up*. A
`Math.floor` reintroduced inside the mint's own body is invisible to a file-scoped scan, which is the
price of the `check-ai-invariant-14` idiom.

The same mint is what `15-async-idempotency.md`'s N7 needs for the whole-number admission of
`usage.total_tokens` at `openai_embeddings.ts:52`, which is a cross-rail row and is in section 5.

### Q2. One module mints every currency reservation, and the precondition lives inside the mint

Core's precondition is `Math.floor(worstCase)` then `> 0`, thrown as an **untyped `Error`**. The
package's `hasCostToHold` admits `worstCaseMicros > 0`, which is a different test, so a sub-micro
request fee passes the package's check and floors to zero in core's.

**What the review corrected.** The first draft said "one function returning a `CostHold`". That is
not buildable: `CostHold` deliberately exposes no `QuotaReservation`, while `reserveForOffload` exists
precisely to produce a serializable one for a queue payload, and the spine carries a second
structural pair of its own. The reviewer was right that the choke as specified could not exist.

The repaired form is **one module minting the reservation**, which is the catalogue's sole-constructor
plus source-scan shape and the shipped `aiMessage()` precedent. It is falsifiable: currency
`.reserve(` sites go from three to one. I verified the arithmetic against the tree. Seven `.reserve(`
sites exist in total; three are currency and three are tokens, and the seventh, at
`stream_extension.ts:584`, passes `options.quota` as an opaque expression, which is exactly why the
reviewer's decidability objection was factually right. `StreamExtensionOptions.quota` narrows to a
two-member literal union so the scan can tell the rails apart.

`scripts/check-ai-reserve-choke.mjs` is created here, and two other invariants add rules to it: Q3's
token-reserve and read-site rules, and Q9's settle rule.

### Q3. The two halves of one reservation read the same bound and the same divisor

`maxEmbeddingTokens` is treated as a free-standing knob rather than a value derived from the byte
bound it must cover. Boot asserts it and `maxChunkChars` positive on adjacent lines with no relation
between them.

The token reservation is derived at the reserve site from the character bound the request is already
subject to, through one `estimateEmbeddingTokens(chars, settings)` in `cost_gate.ts` used at all
three `AI_TOKENS_QUOTA` reserve sites, and boot refuses a `maxEmbeddingTokens` below what that bound
implies. Both halves are needed: fixing only the runtime site leaves a host free to re-open the hole
by lowering the knob, which is precisely what boot accepts today. The cluster raises the config half
from medium to high for that reason.

**The divisor is `cost.charsPerTokenEstimate`, not `MAX_AI_CHARS_PER_TOKEN`, and that clause is
load-bearing rather than a detail.** The ceiling constant gives the smallest token count the config
space allows, so a host on `charsPerTokenEstimate: 2` would have had the currency side reading
characters over 2 while the token side read characters over 4: this invariant's own title, violated
by the boot check written to enforce it.

**The boot half is not this rail's to land alone, and this document had claimed it.**
`13-config-boot.md`'s B2 carries the same refusal as the `derivation` member of
`AI_DERIVED_BOUND_RELATIONS`, the post-block relation table `06-extraction.md`'s X6 owns, evaluated
on resolved values because the pair crosses two config blocks that never see each other
(`assertEmbeddingConfig` at `validate_config.ts:358`, `assertCostConfig` at `:364`). The generated
`FIXORDER.md` marks it `CROSS` under D10: the reserve-site derivation lands **with** B2's embedding
relation, never after, and B2 adopts this rail's divisor. Section 5 carries the row and section 4
records the correction.

**Which wave the pair lands in is decided by B2's prerequisite, not by this rail's number.**
`13-config-boot.md` requires B3's unknown-key totality before B1 and B2's new refusals, since in a
block with no key walk the cheapest way a host makes a boot abort go away is to mistype the field
they were told to fix. B3 is wave 10, so B2's relation cannot be pulled forward into wave 7, and the
pair lands in **wave 10** with the config rail. Q3's read-site scan rule follows it there, added to
the script Q2 creates in wave 7, which is the same shape as Q9's rule arriving from the other
direction. `19-execution.md` section 2's wave 7 line reads "`08-cost-quota.md`, in its stated
internal order" with no carve-out for Q3, so this document is where the carve-out is stated.

The fail posture is the sharp end of the domain and is stated rather than softened: a `sourceUrl`
submit at the shipped 1 MiB `ingestionMaxBytes` asks for roughly 262,144 `aiTokens` after this, and a
budgeted plan answers 402 where it answered 202 and under-metered by up to about 500x. That is the
rail becoming enforceable, and it is why open decision 2 carries the default's value.

### Q4. A carried reservation is parsed by the type's owner, with the inert handle as an explicit member

The fix belongs in **core**, not here: export `QuotaReservation` from core's entry point and ship a
total parser beside `reserve()`, so the inert-handle semantics live once, next to the code that mints
them. Then delete `isCarriedReservation` and import.

**What the review corrected, and it is a real limit.** TypeScript forces a core-owned parser to
**copy** all seven fields, never to **validate** them, so a naive owner-side parser can reproduce the
exact confirmed defect inside core. The repaired form parses field by field from individually
validated locals, so the shape check and the value check are the same act.

Do **not** patch the predicate's clauses. That is the symptom fix and leaves the copy to drift again.

### Q5. A seam that can fail to answer returns a three-member verdict, and the old name is gone

`isModelPriced` folds priced, unpriced and could-not-ask into a boolean, and the consumer reads the
fold as the middle member, so a price-book outage is recorded as a pricing decision.

**This is the boolean-widening trap, and it is why the rename is the mechanism.** Widening the return
type while the name stays leaves `if (await seams.isPriced(...))` compiling at
`model_router.ts:489`, with all three members truthy, silently admitting every candidate. The
foundation's discipline rule 11 exists because of this invariant. `isPriced` becomes `priceVerdict`
and `isModelPriced` becomes `resolveModelPriceVerdict`, so every existing call site fails to resolve.

The second half is equally sharp: the reject-reason switch at `model_router.ts:772` has a `default:`
arm, so adding a member for "the price book could not answer" would be **absorbed silently and
answered with the capability sentence**. The switch becomes a total `Record` keyed on the closed
constant array first, and only then does the new member land.

### Q6. Every host callback has a deadline signal in its signature, and the set is derived

Racing is opt-in today by remembering to add a `*TimeoutMs` field, and three separate findings each
claimed to be the only unraced host seam, which is what a per-claim panel looks like from the
outside. The invariant is not "wrap the price book". It is that the enumeration stops being a
convention.

**The mechanism is two catalogue constructs and this document names both.** `ModelPriceResolver`
(`define_config.ts:1064-1067`) takes a required third argument `{ readonly signal: AbortSignal }`,
which is **a field required at construction applied to a function parameter**: a call site must
supply non-optional arguments, so `cost.priceBook` at `cost_gate.ts:530` and at `:575` both stop
compiling until a signal is in scope, which threads the parameter through `resolveModelPriceVerdict`,
the `priceVerdict` seam and `reserveForOffload`. The corpus is **a source scan in `npm run check`**,
`scripts/check-ai-host-seams-raced.mjs`, which parses `define_config.ts` for every function-typed
field declared on a host-config interface and fails when one is absent from its `HOST_CALLBACKS`
table, so a host callback added to config tomorrow is a red build until somebody classifies it as
raced or exempt with a reason.

**The wrapper is `runHostCallback`, and this is a corrected trigger name.** The analysis and
`11-host-seams.md`'s S1 both say the two awaits go through `composeDeadlineSignal` plus `raceDeadline`,
which is mechanism A. `06-extraction.md`'s X2, hosted as S4 in `11-host-seams.md`, deletes exactly
that: `host_deadline.ts` stops exporting both and exports `runHostCallback` returning a total
`HostCallOutcome`, and X2 lands in wave 3, waves before this one. The substance is unchanged, the
call must still sit **outside** the existing `try` at `cost_gate.ts:573-585` with its own sentinel so
the refusal reads `price_book_timeout` rather than being absorbed by the `price_book_error` catch,
and only the name of the thing it is wrapped in moved. This is the same correction `19-execution.md`
section 3 records for wave 4.

**Honest weak mechanism: whether the signal is actually raced is not forced.** A future author can
hold a signal and still `await` bare. The raced-ness rule is a proximity regex over comment-stripped
source in the one file I10 already proves is the only `.priceBook(` caller, and it is crude. What is
not crude is the derived half: the failure this domain actually suffered, a callback nobody
remembered was a callback, becomes a red build.

Fail-closed. A price book out of time is a refusal, `cost_price_unknown` carrying a
`price_book_timeout` reason on the existing `guard.ai_cost_price_unknown` emission, already bounded
at `reason.slice(0, 64)` (`cost_gate.ts:469`), never an admission. A stall pins no reservation at
`:575`, since no currency hold exists yet, but it pins the liveness handle, the connection and the
request slot, once per candidate through the routing closures.

**The enumeration itself lives in `11-host-seams.md`, which is its authority.** Its table has twenty
rows: nine seams raced through mechanism A, four through B, and seven callbacks raced by nothing
across ten await sites. This rail owns exactly one of the seven, `cost.priceBook`. Two of the rest
have owners elsewhere, `resolveResidencyPosture` under `05-egress.md`'s W4 and the injection
classifier's config half under `13-config-boot.md`'s B4. The remaining four are recorded there as
deferrals U1 through U4, with tickets and no owner, and section 8 carries the decision that would
give three of them one.

### Q7. One serialized-size ceiling at the dispatch site, for every payload shape

**Statement.** `AiIngestionQueue.submit` (`ingestion_queue.ts:132`) and `submitBatch` (`:162`) are two
dispatch call sites, at `:134` and `:164`, and both route through one private `#dispatchBounded`,
which refuses a payload whose `Buffer.byteLength(JSON.stringify(payload))` exceeds
`AI_QUEUE_PAYLOAD_MAX_BYTES`. The parse side applies the same bound before parsing.
`batchPayloadTooLarge`'s controller-level call at `ai_embed_controller.ts:419` is removed in favour of
the dispatch-site check.

**Altitude.** It replaces "add a `sourceUrl` length bound at `ai_embed_controller.ts:558` and another
at `ingestion_offload.ts:169`" with the reason both were missing: the ceiling was attached to one
payload **shape** (`batchPayloadTooLarge`, `batch_offload.ts:120-122`) rather than to the act of
writing to a shared Redis. A field-level bound closes only the field somebody thought of, and the
next unbounded field arrives with the next payload version.

**Mechanism**, a sole constructor plus a source scan. `AI_QUEUE_PAYLOAD_MAX_BYTES` in `constants.ts`
generalises `AI_BATCH_PAYLOAD_MAX_BYTES`, whose own docblock already states the rule.
`#dispatchBounded` is the sole mint. `scripts/check-ai-queue-dispatch-choke.mjs` is **file-bound
rather than property-name-bound**, which is the review's correction: a pattern like
`\.queue\.dispatch\s*\(` is evaded by `this.#queue` or `deps.rail`, so the rule is that a call to the
queue rail's `dispatch` may appear only in `packages/ai/src/services/ingestion_queue.ts`, and inside
that file only within `#dispatchBounded`, in the `check-ai-invariant-14` single-mint shape including
the anti-inert clause that zero callers of `#dispatchBounded` is itself a failure.

**Why the pattern becomes inexpressible.** A new payload shape cannot reach Redis without going
through `AiIngestionQueue`, and inside it there is one bounded dispatch. **Honest weak mechanism: the
file-level scan does not stop a third method inside `ingestion_queue.ts` being written around
`#dispatchBounded`.** It does stop the dispatch escaping the file, which is what happened here, and
the within-file rule reduces the residue to one small class.

**Fail posture.** Fail-closed at submit, and the refusal is a 400 `invalid_request` naming the
ceiling rather than the `ingestion_queue_unavailable` 503 the dispatch catch produces: an over-large
payload is the caller's error, not an outage, and a 503 invites a retry that cannot succeed. One
consequence is worth recording because it is not obvious: refusing inside `submitBatch` still
releases the holds, since both callers already wrap the dispatch in a try or catch that gives them
back (`ai_embed_controller.ts:362-365` and `:429-432`).

**Mutants.** Remove the bound from `#dispatchBounded` and a spec submitting a payload one byte over
`AI_QUEUE_PAYLOAD_MAX_BYTES` **through the single-ingest path, not the batch path** must go red; the
gap is real and was read in the tree, `submit` at `:132-151` dispatching unconditionally with no size
check at all. Second, add a `dispatch(` call in `ai_embed_controller.ts` and the scan must fail.
**Null mutant:** rename `submit`'s `payload` parameter to `job` and add the comment
`// all dispatch goes through #dispatchBounded`. The scan stays silent and the spec green.

**Guard.** The over-ceiling spec and `scripts/check-ai-queue-dispatch-choke.mjs`, both new. Additive:
the batch path keeps its existing ceiling value and behaviour, the single path gains one. It closes
`src/services/ingestion_offload.ts:169`, which is the location `COVERAGE.md` assigns to D5-I7 with
this document named as its carrier.

### Q8. An absent or empty document body is a typed refusal, and "empty" is unrepresentable in the success arm

`#drainBounded` returns the empty string for both "no body" and "an empty document", so an ingest of
nothing succeeds as a one-chunk ingest. The result union closes the `return ''` arm as a compile
error, and the zero-byte `Buffer.concat([])` path at `:577-579` is closed by a `NonEmptyText` brand on
the success member, without which that arm rests on an author remembering a length check, which is
the omission that produced the defect.

### Q9. When the token rail settles more than it held, something counts it, and there is one place that can

New, and it came from the review's own list of things the analysis missed rather than from any
location in the pack. The `aiTokens` rail has no clamp counter, so the silent clamping that makes
every under-reservation invisible is itself unobservable. A control grep returns zero hits for any
tokens-clamped metric against six for `AI_COST_ESTIMATE_CLAMPED_METRIC`.

**The invariant is wider than the counter, and this document had carried only the counter half.**
`settleTokens(rail, tenant, reservation, actualTokens, emit)` in the new `gateway/money.ts` becomes
the only code in `packages/ai/src` that calls `.settle(` with a token reservation, and the four token
settle sites route through it: `embedding_ingestion_service.ts:435`, `retrieval_service.ts:234`,
`stream_extension.ts:789` and `:936`. When `actualTokens` exceeds `reservation.worstCase` it emits
`AI_TOKENS_CLAMPED_METRIC`, registered in `isthmus/ai_metric_counters.ts` beside the currency
counter. The sole-settle half is not decoration: `17-chat-retrieval.md`'s R1 names it by that
description as its prerequisite, because R1's `TokenLedger` must settle **through** this choke rather
than calling `quota.settle` itself.

**Mechanism**, a sole constructor plus a source scan. `settleTokens` is the mint, and
`scripts/check-ai-reserve-choke.mjs` gains a rule that `.settle(` may be called only from `money.ts`
and `cost_gate.ts`, the currency side keeping its own settle inside `resumeCostHold`, with the
anti-inert clause that zero callers of `settleTokens(` is a failure.

**Honest weak mechanism: a counter is evidence, not enforcement.** It does not stop an
under-reservation, it makes one visible, which is exactly what it is for and why it must land before
the fix rather than after. Fail-open deliberately and identically to the currency side, wrapped in
the existing `safely()` helper so it can never take down a settle, with `countAiMetric` dropping
non-finite and negative values.

**Where it lands: wave 0, not this rail's wave 7.** `19-execution.md` section 2 places it there
explicitly and calls it the least obvious constraint in the plan, and the placement is what makes the
counter falsifiable rather than decorative. The split is stated at both ends: the mint and its four
routings land in wave 0, and the enforcement rule lands in wave 7 with
`scripts/check-ai-reserve-choke.mjs`, the script Q2 creates. Wave 0's own text names this as its one
exception to "nothing in this wave changes request-path behaviour", because rerouting four production
settle sites is a request-path edit and saying otherwise would make the wave's opening claim false.

## 4. What the adversarial review changed

Four bundle-wide lenses read this document against the other twenty: one adjudicating collisions
between rails written in parallel with permission to check claims against the production tree, one on
cross-reference integrity, one on wave consistency against `19-execution.md` and `FIXORDER.md`, and
one on mechanism honesty. Every finding against this document was accepted. None was rebutted, and
the count is not a compliment: this rail was one of the two worked examples the other eleven were
written from, and it carried the largest hole in the bundle.

**An invariant had no body at all, and the generated coverage table read green over it.** Q7 shipped
as a heading with the Q8 heading on the next line and nothing in between. It appeared in no fix-order
row, no acceptance bullet and no honesty-bound clause, while `COVERAGE.md` assigns
`src/services/ingestion_offload.ts:169` to D5-I7 and names this document as the carrier. Its source
in the analysis is a complete invariant with two dispatch call sites, a file-bound scan that was
itself a review correction, a labelled weak mechanism, two positive mutants and a null mutant. The
hole had a second symptom that made it findable: this was one of only two documents in the bundle
with zero uses of the phrase "honest weak mechanism", because the invariant carrying the label was
the one that had gone missing. Q7 is restored from `analysis/D5-cost-and-quota-final.md` and its
dispatch anchors were re-read in the tree rather than copied forward.

**Q3 claimed a boot half that another rail owns, three waves away.** This document said boot refuses
a `maxEmbeddingTokens` below what the character bound implies, made it a fix-order row and made it an
acceptance criterion, and never mentioned that `13-config-boot.md`'s B2 states the same refusal as one
member of a relation table, that `FIXORDER.md` marks the pair as a same-change constraint under D10,
or that the divisor both halves read is `cost.charsPerTokenEstimate`. Q3 now names B2, names the
divisor and the reason the divisor is the correction, and states the wave. The wave is the part the
finding could not settle and this document has to: B2's relation cannot move to wave 7 because
`13-config-boot.md` requires B3's unknown-key totality first, so the pair lands in wave 10 and Q3
leaves this rail's wave. `19-execution.md`'s wave 7 line still sweeps the whole rail in, and that
line is the one place this carve-out is not yet visible.

**Q9 was written as a counter and it is a choke.** Its body described only the missing metric, while
the analysis makes `settleTokens` the sole token settle in the package, reroutes four production
settle sites through it and adds a rule to a scan. `17-chat-retrieval.md`'s R1 depends on that wider
half by name, so a prerequisite named in one document had no referent in the document that owed it.
The body now carries both halves, and it says where each lands: the mint and the four routings in
wave 0, the enforcement rule in wave 7 with the script that carries it.

**The rail was silent about every constraint pointing into it.** This document contained zero
references to any other document in the bundle, in a bundle whose thesis is that thirteen rails
reviewed as correct in isolation is exactly how the corpus got here. Four constraints point in:
`13-config-boot.md`'s B2, `15-async-idempotency.md`'s N7, `17-chat-retrieval.md`'s R1, and
`09-audit-chain.md`'s hand-off of integrality on `isPriceComponent`, which that rail flagged
specifically so this one would not assume it was closed. A fifth points the other way, Q6's scan and
the injection-gate race before `13-config-boot.md`'s B4 field. All five are now rows in section 5.
One of them does not fit the wave order and the row says so rather than smoothing it: N7 is wave 6
and Q1 is wave 7, while the constraint asks for one wave with the admission first.

**Q6 named a wrapper the extraction rail deletes.** The analysis and `11-host-seams.md`'s S1 both put
the two price-book awaits through `composeDeadlineSignal` plus `raceDeadline`. `06-extraction.md`'s X2
stops exporting both in wave 3 and moves the outcome to `runHostCallback`. The ordering and the
substance are untouched, and only the trigger's name was wrong, which is the same correction
`19-execution.md` section 3 records twice for other rails. Q6 was also four lines of prose naming no
catalogue construct while `11-host-seams.md` told readers the full treatment was here; it now names
both constructs, the scan, the weak half and the fail posture.

**The unraced-seam count was this rail's, and it was wrong in the direction that flatters it.** The
honesty bound said three unraced host seams belong to other rails, inherited from a known-uncaught
row that says three and then names two. `11-host-seams.md` is the enumeration authority and records
that arithmetic tension against this rail by name. Seven callbacks are raced by nothing, one is this
rail's, two have owners elsewhere and four have none. Section 7 now carries that, and section 8
carries the decision about the four.

## 5. Fix order

This rail has the densest ordering constraints in the bundle, and the first one is the least obvious
in the entire plan.

`FIXORDER.md` is generated from the analyses rather than from these documents, and D5's eleven rows
there carry no `CROSS` mark, because every constraint that crosses this rail's boundary is marked at
the other end. The first eleven rows below are those eleven. The five after them are those other
ends, visible from this side for the first time: four `CROSS` rows under D9, D10 and D13, and the
audit rail's unmarked cross-domain hand-off under D6. They change no count in the generated table
and must not be hand-edited into it.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **Q9, the clamp counter** | **Q3, the sizing fix** | **A counter added after the reservation is fixed can never demonstrate that it was ever firing, and a permanently silent counter is indistinguishable from an inert one.** Land the counter first, watch it fire on the real under-reservation, then fix the sizing and watch it fall to zero. That sequence is the only one that produces evidence. It is also why Q9 is in wave 0 and Q3 in wave 10: the evidence window is the whole rebuild. |
| Q4's inert-handle arm | Q4's missing-field arm | The most load-bearing constraint in the domain. "Validate the three missing fields" makes the critical strictly **worse**, because the inert handle carries `day: ''` and `ttl: 0` and would fail a non-empty check a second time. Wrong order takes the failure from "unbudgeted deployments fail" to "unbudgeted deployments fail for two independent reasons". |
| Q1, the whole-micros mint | Q2, the reserve choke | Hardening the admission predicate alone leaves fractional micros flowing into the recorded estimate, where the audit writer truncates for the checksum while the database write stores the raw value. A chain-checksum divergence introduced by a fix to a different defect. |
| Q5's **rename** | Q5's return-type widening | The boolean-widening trap as a schedule. Widen first with the old name in place and the router's budget filter is silently disabled between the two commits. |
| Q5's total reject-reason `Record` | Adding a `price_unavailable` member | The `default:` arm absorbs a new member and answers with the capability sentence, so an outage would wear a capability decision's name. |
| Q2's routing plus the options narrowing | The `.reserve(` choke scan | The scan is red on two existing sites the day it lands, and without the narrowing it false-positives on the spine's token reserve. Never add the rule before the routing, or the repo's own gate is red on the branch for the length of the wave. |
| Q3's boot derivation | Q3's read-site scan | Same shape: fix the sites, then add the rule. The scan that gives "zero read sites" its teeth is only decidable with no exemption, which is why `retrieval_service.ts:184` is routed in the same change rather than deferred. |
| Q4's threaded parser | Branding the payload field | Brand the field while the predicate still returns a boolean and the cast at the call site simply becomes a cast to the branded type. The same defect under a new name. |
| Q6's required parameter | The raced-ness scan | The signal must exist in scope at both call sites before the scan can be green. |
| Nothing | **Treating Q2 as closing the offload critical** | Q2 removes one arm only. With the currency reserve routed, a zero-priced plan places no hold and the currency refusal stops firing. **The token arm is untouched:** an unbudgeted `aiTokens` quota still yields an inert handle at every reserve, and 100 per cent of async ingests still fail. Do not let Q2's landing be read as retiring the critical. |
| Nothing | **Crediting Q5 with closing the chat consent gate** | `ai_chat_controller.ts:1368` hardcodes the reroute permission to always-true, so chat's consent gate is already a no-op for reasons unrelated to this rail. Q5 closes the extract path only. |
| **Q3's reserve-site derivation** (cross rail, `13-config-boot.md`'s B2, marked `CROSS` under D10) | Nothing after B2's embedding relation: the two land in the **same change**, and B2 adopts this rail's divisor, `cost.charsPerTokenEstimate` | Cluster 8: the two halves must be fixed together and the config half is the root. The boot relation alone bounds `maxChunkChars` and does nothing for the `sourceUrl` path, which pushes the whole fetched document as one text with no `maxChunkChars` check. The runtime derivation alone leaves a host free to lower the knob. B3's unknown-key totality must precede B2's new refusals and is wave 10, so the pair is wave 10 and Q3 leaves this rail's wave. |
| **Q1's whole-number admission of `usage.total_tokens`** at `openai_embeddings.ts:52` (cross rail, `15-async-idempotency.md`'s N7, marked `CROSS` under D9) | **N7's first half** | Neither order is unsafe, but stopping after N7 alone converts a fatal unhandled rejection into a swallowed one and leaves `ai_embedding_tokens_total` silently wrong for BYOK endpoints, trading a crash for a bad number, the worse of the two for a metric an operator bills from. The constraint asks for one wave with the admission first, and the wave order does not give it: N7 is wave 6 and Q1 is wave 7. The residue is one wave of a wrong metric on BYOK endpoints, and it is recorded rather than resolved here because moving a wave is `19-execution.md`'s to do. |
| **Q3 and Q9** (cross rail, `17-chat-retrieval.md`'s R1, marked `CROSS` under D13) | **R1's `TokenLedger`** | Q3 takes `retrieval_service.ts:184` into this rail and Q9 makes `settleTokens` the sole token settle, so R1's ledger must settle **through** that choke rather than calling `quota.settle` itself. Landing the ledger first puts a second token settle in the tree exactly when Q3's read-site scan arrives, and one of the two goes red on the branch. The wave order delivers it, waves 0 and 10 before wave 12, so the row is a guard against reordering. |
| **Q6's raced-ness scan and the race at `injection_gate.ts:56`** (cross rail, `13-config-boot.md`'s B4, marked `CROSS` under D10) | B4's `classifierTimeoutMs` config field | Shipping the field first produces a knob that is documented, bounded at boot, resolved and read by nothing, which is the R4 shape this pack already contains three times. A timeout field with no race is worse than no field, because the operator now believes the classifier is bounded. Both sit in wave 10, so this is an ordering inside one wave; `11-host-seams.md` owns the enumeration and carries this invariant as S1. |
| Nothing | **Assuming `09-audit-chain.md`'s A5 closed the price contract** | Integrality on `isPriceComponent` (`cost_gate.ts:456`) is this rail's: `ModelPrice`'s docblock requires integers and the narrower checks finite and non-negative only. A5 removes both failure modes at the audit boundary regardless of order, so the audit rail flagged it as a hand-off specifically so this document would not read it as closed. Q1 is where it closes. |

## 6. Acceptance

- The whole-micros mint is the only exit from micros arithmetic, with a cast ban in `npm run check`.
- Currency `.reserve(` sites go from three to one, provable by grep.
- Boot refuses a `maxEmbeddingTokens` below `ceil(maxChunkChars / cost.charsPerTokenEstimate)`
  through `fail()`, in the same change as the reserve-site derivation, as `13-config-boot.md`'s B2
  relation and not as a second refusal written here.
- Core exports `QuotaReservation` and a total parser; `isCarriedReservation` is deleted, not patched.
- `priceVerdict` exists and `isPriced` does not resolve anywhere in the tree.
- The reject-reason switch is a `Record` over the closed array before any member is added.
- Both `cost.priceBook` awaits take a signal from a required parameter, and
  `scripts/check-ai-host-seams-raced.mjs` names every function-typed host-config field, red rows
  included.
- No payload reaches the queue rail's `dispatch` except through `#dispatchBounded`, provable by
  `scripts/check-ai-queue-dispatch-choke.mjs`, and a single-ingest payload one byte over
  `AI_QUEUE_PAYLOAD_MAX_BYTES` refuses with a 400 naming the ceiling.
- `settleTokens` is the only token settle in `packages/ai/src`, provable by grep, with the settle rule
  live in `scripts/check-ai-reserve-choke.mjs`.
- The clamp counter is emitting a non-zero value **before** the sizing fix lands, and zero after.

## 7. Honesty bound

**Q1's brand carries whole, never up.** A `Math.floor` reintroduced inside the mint's own body is
invisible to a file-scoped scan. That is the price of the idiom this repo uses, and the residue is
one small file.

**The choke scans are file-scoped**, so the mint modules are their own blind spot. A second bare
`.reserve(` or `.settle(` written inside the cost gate or the money module is not caught. Nothing
better exists at scan level, and two small files is smaller than the three-implementations problem it
replaces.

**Q7's dispatch scan is file-bound, which is the same shape one layer out.** It stops the dispatch
escaping `ingestion_queue.ts` and it does not stop a third method inside that file being written
around `#dispatchBounded`.

**A host price book that ignores the abort signal and blocks cannot be stopped.** Racing frees the
request, the connection and the liveness handle. It cannot stop somebody else's code from running,
and the deadline helper's own docblock says so. Documented, not mechanised.

**An existing guard is inert and this wave must fix it as it passes.** `check-ai-invariant-10.mjs`
uses a first-match-per-file line lookup, so in the ingestion service the first gate match hides the
offload's own gate and reserve pair further down. The rule reads green over a site it never
examined.

**The unraced seams Q6's scan names are not all owned, and there are more than this rail said.** An
earlier draft of this bound claimed three unraced host seams belong to other rails, which is the
count the analysis's known-uncaught row carries and that row then names two. `11-host-seams.md` is the
enumeration authority: seven callbacks are raced by nothing, this rail owns one of them
(`cost.priceBook`), two have owners in other rails (`resolveResidencyPosture` under `05-egress.md`'s
W4, the injection classifier's config half under `13-config-boot.md`'s B4), and four
(`authorizeAIAccess`, `retrievalFilter`, `authorizeTool`, `tools.resolveTools`) are recorded there as
deferrals U1 through U4 with tickets and no owner. Q6's scan names all of them the day it lands,
which is the point, and four of them go red with nobody assigned.

**THREE OF THOSE FOUR ARE THIS RAIL'S NOW, BY THE DECISION OF 2026-11-18, AND THE ARGUMENT IS HERE
RATHER THAN IN THE ENUMERATION DOCUMENT.** `retrievalFilter`, `authorizeTool` and
`tools.resolveTools` fold into Q6. The reason is the one structural fact that separates them from
`authorizeAIAccess`, and it is a fact about this invariant rather than a preference: they are
members of NESTED host-config interfaces, and Q6's corpus is the only mechanism in the bundle that
reaches a nested interface at all, because it is derived from the config types rather than from a
list somebody maintains. `authorizeAIAccess` is a member of `AiConfig` itself and belongs to
`05-egress.md`'s W4, which already owns the posture resolver beside it.

What taking them costs is stated rather than hidden, because it is a real cost. It reverses this
rail's known-uncaught row, so three seams this document previously called somebody else's are now
red with this rail's name on them and no repair in this wave. That is strictly better than the
alternative, which is three rows red with nobody's name on them: a ticket with an owner is work
somebody has scheduled, and a ticket with no owner is a sentence. It also means Q6 cannot be read as
closed when its scan is green, and the scan's own output says so by counting the unbounded rows
separately from the raced ones.

**WHAT THE SCAN MEASURED THAT THIS DOCUMENT HAD WRONG, and it is two things.** The derived corpus is
**twenty** fields, which is the count `11-host-seams.md`'s table carries and is the only number
here that survived contact with the tree. The split did not: this document says nine seams are raced
through mechanism A and four through B, and the measurement is **seven** through A, **two** through
B, **five** not awaited at all and **six** awaited with nothing bounding them. The two through B are
the tool handler, which has to be cancellable by the round as well as by a clock, and the audit
replication sink, which runs off the request path against its own constant.

And the derivation had to be widened before it saw the subject at all. Written as this document
words it, "every function-typed field", it found sixteen fields and silently dropped four raced
ones: `models.catalog`, `vision.preparer`, `documents.paginator` and `extract.parseOutput` are
declared as INTERFACES carrying a method beside a `contractVersion`, which is this package's own
shape for a versioned seam, so the FIELD is an object and not a function. A rule that cannot see one
of those would have let the next object seam ship unclassified, which is precisely the failure this
invariant exists to prevent, so the scan reads a call signature or a method member as a callback
too.

**Q3's two arms are a boot `fail()` and a scan, not a type.** The divisor agreement is a runtime
refusal at boot and nothing in the type system stops a fourth reserve site being written tomorrow
with a literal. What the scan buys is that such a site is a red build; what the boot check buys is
that the config pair cannot be mutually false. Neither is a type and this document does not call
them one.

## 8. Open decisions owned by the user

1. **Does the `QuotaReservation` export and its parser land in core as part of this bundle**
   (recommended: yes, it is the root and the copy cannot be made safe here) or does the AI package
   keep a parser it owns, with core's shape pinned by a contract-parity spec?
2. **What the derived `maxEmbeddingTokens` default becomes**, and whether
   `DEFAULT_INGESTION_MAX_BYTES` drops from 1 MiB to 64 KiB in the same change so that the honest
   hold is affordable on a real plan. The other half of this decision is **settled and no longer
   open**: lowering the knob below the derivation is a boot refusal rather than a doctor warning,
   fail-closed at boot, which is what `13-config-boot.md`'s B2 specifies for all three of its
   relations and what Q3 adopts.
3. **Whether core's `reserve()` precondition becomes a typed exception** rather than a bare `Error`.
   Recommended, since the AI package currently restates the precondition precisely because it cannot
   catch the untyped one meaningfully.
4. **ANSWERED 2026-11-18: yes, they fold into Q6.** `retrievalFilter`, `authorizeTool` and
   `tools.resolveTools` are this rail's, on the one structural fact that separates them from
   `authorizeAIAccess`: they are members of nested host-config interfaces, which only Q6's wider
   corpus reaches, while `authorizeAIAccess` is a member of `AiConfig` itself and belongs to
   `05-egress.md`'s W4. The argument is in section 7 above, where the reversal of this rail's
   known-uncaught row is stated with its cost, and not in the enumeration document, which is the
   condition the decision carried. The three rows are red in
   `scripts/check-ai-host-seams-raced.mjs` with this rail's name on them, which is the point of
   taking them.
