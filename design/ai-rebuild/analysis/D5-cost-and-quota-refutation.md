# D5-cost-and-quota — adversarial review

## Verdict summary

The diagnosis survives almost intact — the root-cause table, the three inert-guard
reports (I10's first-match-per-file ordering rule, the never-throwing reserve fake, the
spec that PINS 512) and the fix-order constraints all check out against the tree, and
the five symbols it proposes to create really do return 0 hits. What does not survive is
the *mechanism* half of most invariants: six of eight inexpressibility claims are
bypassable at a named line, and two of them (I2, I5) are not merely weak but
unimplementable or actively fail-open as written. The single strongest objection is I5:
`if (await seams.isPriced(...))` at `model_router.ts:489` does **not** stop compiling
when the seam returns `'priced' | 'unpriced' | 'unavailable'` — TypeScript permits
truthiness tests on strings, this repo enables no `strict-boolean-expressions` rule
(`eslint.config.js` has none), and all three members are non-empty strings, so the
"forcing" type change silently turns the router's budget filter into a no-op that
admits every candidate. The second strongest is I2: `holdCost` cannot be the single
hold-placing choke because `CostHold` (cost_gate.ts:240-246) deliberately exposes no
`QuotaReservation`, and `reserveForOffload` exists precisely to hand a serializable
reservation to the job payload.

## Per-invariant findings

### D5-I1: Every micros/token figure is a whole, conservatively-rounded number by TYPE

- **Inexpressibility holds**: PARTIAL, and beyond what they admit. The brand does force
  the estimator's return through `wholeMicros()`, which is real. But the invariant's own
  statement claims "conservatively-rounded ... by TYPE", and a brand can only carry
  *whole*, never *up*. Concrete bypass: change `priceFloor` (cost_gate.ts:434-436) to
  `Math.floor(value)`, or write `wholeMicros(Math.floor(perCall * calls + …))` — both
  type-check, need no `as` cast, and reintroduce exactly the fraction-shaving the
  docblock at :344-345 forbids. The divisor half they flag honestly ("the divisor half is
  weaker and I will say so plainly") is accurate and is NOT a finding; the
  conservatively-rounded half is an unflagged overclaim.
  Second, smaller bypass: the proposed scan rule ("`as WholeMicros` may appear only
  inside the minting function") is not writable in the existing scanner's idiom.
  `check-ai-invariant-10.mjs` is line-regex based (`lineOf`, `stripComments`, lines
  99-117) and has no notion of an enclosing function; "inside `wholeMicros`" requires
  either a brace-tracker or an AST pass that this script family does not have.
- **Rebuilds something that ships**: no. `WholeMicros` returns 0 hits across
  `packages/` (control grep: `hasCostToHold|composeDeadlineSignal|raceDeadline|…` over
  `packages/ai/src` returns 48 hits across 16 files, so the search path is live).
- **Hardwires something**: no.
- **Mutant is real**: yes, both arms. Verified: `behavior_ai_cost_estimator.spec.ts:278`
  seeds only `imagePixelsPerToken: 1_000`, `:313` iterates
  `[undefined, 0, -1, NaN, Infinity]`, and `security_ai_cost_price_unknown.spec.ts:172`
  iterates `[0, -1, NaN]` — no spec anywhere seeds a divisor in `(0, 1)`, so the
  "clamped down" test at `:329` does stay green with the bug planted. Mutant (b) is real
  too: every seeded `requestMicros` is an integer.
- **Finding**: the type buys integrality, not conservatism, and the statement claims
  both. Restate as "whole by type, conservative by the two mutant specs", or brand the
  *direction* by making `wholeMicros` the only arithmetic exit and forbidding
  `Math.floor`/`Math.trunc` in cost_gate.ts by the same scan rule that forbids the cast.
  Also: the scan rule as specified cannot be written in this scanner family.

### D5-I2: A currency hold is placed by exactly one function, `holdCost`

- **Inexpressibility holds**: NO, and the invariant is not implementable as written.
  Three independent problems, all verified in the tree:
  1. `CostHold` (cost_gate.ts:240-246) is `{ worstCaseMicros, settleAndRelease, release }`
     — it exposes no `QuotaReservation`, on purpose (`resumeCostHold`'s docblock,
     cost_gate.ts:708-712: "A `CostHold` closes over a price and cannot cross a queue
     boundary"). But `reserveForOffload` must RETURN the raw reservation
     (embedding_ingestion_service.ts:291 → ai_embed_controller.ts:357 →
     `buildIngestionJobPayload`). Routing :265 through `holdCost` therefore requires
     either adding a reservation accessor to `CostHold` — which re-opens the bypass — or
     exporting a second hold-placing function from cost_gate.ts, which is the invariant's
     own negation.
  2. There is already a SECOND structural carrier of the `(quota, worstCaseMicros)` pair
     that a private symbol on `CostPlan` cannot reach: `StreamCostReservation`
     (stream_extension.ts:117-134), constructed by hand at
     `ai_chat_controller.ts:974-981` by copying `costPlan.quota` / `costPlan.worstCaseMicros`
     into a fresh object literal. The spine then reserves off it at
     stream_extension.ts:566-570 without ever touching `CostPlan`. That is the "second
     constructor for the type".
  3. The scan rule is not "decidable and exemption-free". It is specified as "`.reserve(`
     whose second argument is not one of the two token quotas"; the surviving TOKEN
     reserve at stream_extension.ts:584 passes `options.quota` — an expression, not a
     literal — so the rule flags it as a violation on day one. `plan.quota` at :568 has
     the same shape. Any regex over argument text either false-positives on the spine's
     token reserve or is loosened until the currency case escapes it too.
- **Rebuilds something that ships**: no. Their "Already ships" row for `hasCostToHold`
  (5 hits, cost_gate ×3 + stream_extension ×2) is accurate.
- **Hardwires something**: no.
- **Mutant is real**: yes for the mutant they name (deleting `hasCostToHold` from
  `holdCost` against a quota fake that reproduces
  `if (!(Math.floor(worst) > 0)) throw`), and their inert-guard report is CORRECT and
  verified: `security_ingestion_offload_reserve_and_regate.spec.ts:87-112` builds a
  `reserve` fake that accepts any `worstCase` and always returns a populated handle. But
  note the mutant tests the WRONG defect: the confirmed finding at
  embedding_ingestion_service.ts:265 is a *second reserve site*, not a hole in `holdCost`.
  The mutant that matches the invariant is "re-add a bare `quota.reserve(tenant,
  plan.quota, plan.worstCaseMicros)` at :265", and that one is caught by the scan, not by
  the spec.
- **Finding**: the choke as specified cannot be built. Also, "Additive behind the current
  public surface" is true of the *published* surface (`CostPlan` returns 0 hits in
  `packages/ai/src/index.ts`, confirmed) but false internally: `worstCaseMicros` is read
  from a plan at ai_chat_controller.ts:906, :976, :1040, ai_extract_controller.ts:399,
  :920 and stream_extension.ts:569/571. Two of those (`estimatedCostMicros:
  costPlan?.worstCaseMicros ?? null`, chat :906/:1040 and extract :399) write the audit
  row from the PLAN, and on a zero-priced plan `holdCost` returns `null`, so "survives
  only on the returned `CostHold`" would silently turn a recorded `0` into a `null` on
  every free-model request — a behaviour change inside a fix for a different defect,
  which is the exact hazard the I1-before-I2 ordering rule exists to name.

### D5-I3: The two halves of one reservation read the same bound

- **Inexpressibility holds**: yes, for the shape of the claim, and the honest caveat
  ("nothing stops a future author writing a new `quota.reserve(tenant, AI_TOKENS_QUOTA,
  someConstant)`") is accurate. The three read sites are exactly as claimed
  (embedding_ingestion_service.ts:149, :277, retrieval_service.ts:184 — verified). Note
  the claim "`maxEmbeddingTokens` has zero read sites in any reserve path" is only true
  if retrieval_service.ts:184 is closed too, and the analysis itself defers that to D13;
  until then the knob keeps a live reserve reader and cannot be deleted.
- **Rebuilds something that ships**: no. `estimateEmbeddingTokens` returns 0 hits across
  `packages/`. Their `MAX_AI_CHARS_PER_TOKEN` row is accurate (constants.ts:1414 = 4,
  refused above at validate_config.ts:1911-1915).
- **Hardwires something**: YES, and in the unsafe direction. The proposed derivation is
  `estimateInputTokens(chars, MAX_AI_CHARS_PER_TOKEN)`. `MAX_AI_CHARS_PER_TOKEN` is a
  *strictness ceiling*: `resolveCostSettings` clamps the host's `charsPerTokenEstimate`
  DOWN to it (cost_gate.ts:281-284) and validate_config.ts:1915 says in as many words
  that "a larger divisor systematically UNDER-reserves". Dividing by the MAXIMUM
  permitted chars-per-token therefore yields the SMALLEST token count the config space
  allows — the least conservative end, not the most. A host that configured
  `charsPerTokenEstimate: 2` would have its currency side priced at `chars/2` and its
  token side, under I3, at `chars/4`: the two halves of one reservation would read
  different divisors, which is what the invariant's own title forbids. The derivation
  should read `settings.charsPerTokenEstimate` (already clamped, already boot-validated),
  not the ceiling constant.
- **Mutant is real**: yes. Their "worse than inert" report is verified and understated in
  one detail only: the assertion is at
  `security_ingestion_offload_reserve_and_regate.spec.ts:156` (`assert.equal(holds.tokenReservation.worstCase, 512)`)
  under the comment at :154-155, not :157. The spec does PIN the defect, exactly as
  reported.
- **Finding**: the derivation divisor is hardwired to the ceiling rather than to the
  configured estimate, which reproduces the two-halves-disagree defect one level down.
  See also the missed `AI_SEMANTIC_PROBE_MAX_CHARS` coupling under "What the analysis
  MISSED".

### D5-I4: A carried `QuotaReservation` is parsed by the type's OWNER, against all seven fields

- **Inexpressibility holds**: NO. "the owner cannot forget a field of its own shape
  without failing its own type" is false as stated. TypeScript forces a parser to
  *construct* all seven fields of its return type; it does not force it to *validate*
  any of them. `parseQuotaReservation` can perfectly legally be written as
  `if (!isNonEmptyString(v.id) || !isNonEmptyString(v.quota) || typeof v.worstCase !== 'number') return null;
  return { id: v.id, tenantId: v.tenantId as string, quota: v.quota, day: v.day as string,
  worstCase: v.worstCase, ttl: v.ttl as number, op: v.op as boolean }` — seven fields
  copied, four validated, compiles clean, and is bit-for-bit the confirmed defect
  (#82/#89/#1041) relocated into core. The type buys copy-totality, not check-totality.
  Second bypass, and it is an internal contradiction in the analysis: "AI's
  `isCarriedReservation` keeps its signature" (Additive row) vs "the `as QuotaReservation`
  casts at ingestion_offload.ts:198 and batch_offload.ts:231 become compile errors". A
  `boolean`-returning predicate narrows nothing, so `body.tokenReservation` stays
  `unknown` at ingestion_offload.ts:198 and the cast is still needed — now spelled
  `as CarriedQuotaReservation`, which their own scan rule forbids outside core. The
  parser's return value has to be threaded through (changing the predicate's signature),
  or the cast survives under a new name. This is the discarded-return-value form,
  committed at design time.
- **Rebuilds something that ships**: no. `parseQuotaReservation` / `isQuotaReservation` /
  `CarriedQuotaReservation` all return 0 hits across `packages/` (same control grep as
  above, 48 hits). Their "Already ships" row on cross-tenant safety is verified: the
  settle Lua reads `worst` out of the Redis record (`keys.ts:234`) and clamps
  `if used > worst then used = worst end` (`keys.ts:238`), so a forged `worstCase` really
  cannot move the ledger. The inert handle at quota_service.ts:509-519 is exactly as
  described, and its `worstCase` is the already-floored positive integer.
- **Hardwires something**: no. The inert-member predicate (`id === '' && day === '' &&
  ttl === 0 && op === false`) is a literal restatement of core's own return shape at
  quota_service.ts:511-519, which is the right place for it to live.
- **Mutant is real**: (a) and (b) yes. (c) is half vacuous: with the `worstCase > 0`
  clause present the payload never reaches `resumeCostHold` at all, so
  "`AI_COST_MICROS_METRIC` is non-negative" passes because nothing was emitted — an
  assertion satisfied by the job not running, not by the guard working. The clamp-metric
  half of (c) does go red on the mutant, so the mutant survives, but half its assertion
  is inert and should be replaced by an assertion on the parse verdict.
  Their inert-guard report is verified exactly:
  `security_ingestion_payload_no_document_text.spec.ts:28-36` is a fully populated
  fixture and its only negative case (:85-95) mutates `tenantId` alone; and
  `payload_token_reservation_invalid` / `payload_cost_reservation_invalid` return hits
  ONLY at `ingestion_offload.ts:182` and `:185` and nowhere in `tests/`.
- **Finding**: two. (1) The totality claim covers construction, not validation — the
  proposed root fix can reproduce the exact defect inside core. Close it by having the
  parser build the result field-by-field from *individually validated locals*, and pin it
  with a spec that drops each of the seven fields in turn (a `for (const field of
  QUOTA_RESERVATION_FIELDS)` loop, so a future eighth field cannot be omitted from the
  loop either). (2) "Additive on both sides. Core gains an export; nothing existing
  changes shape" is false: typing `resumeCostHold`'s `reservation` parameter as
  `CarriedQuotaReservation` breaks its OTHER caller, `holdCost` at cost_gate.ts:699-700,
  which passes `await rail.reserve(...)` — a plain `QuotaReservation`. Either core's
  `QuotaService.reserve` return type changes (a change to a type exported at
  `services/index.ts`, with core's own api-extractor golden), or cost_gate.ts needs the
  very cast the scan forbids.

### D5-I5: A seam that can fail to answer returns a three-member verdict

- **Inexpressibility holds**: NO — this is the strongest objection in the review, and the
  proposed mechanism is fail-OPEN.
  1. `if (await seams.isPriced(candidate.entry.provider, candidate.entry.id))` at
     `model_router.ts:489` compiles fine when the seam returns
     `'priced' | 'unpriced' | 'unavailable'`. TypeScript allows truthiness tests on
     strings; there is no `@typescript-eslint/strict-boolean-expressions` in
     `eslint.config.js` (read in full — the only added rules are `naming-convention`,
     `eqeqeq`, `no-await-expression-member`, plus a `no-explicit-any` /
     `no-non-null-assertion` block scoped to 24 core `/sdk` files). All three members are
     non-empty strings, so the branch becomes unconditionally true and the router returns
     the FIRST candidate that clears the circuit, with the price filter silently
     switched off. The type change does not force the author's hand; it removes a
     control.
  2. "a compile error … at the message switch at `:760`" is false. The switch has a
     `default:` arm at `model_router.ts:772-781`, so a new `price_unavailable` member
     falls through to "the model X cannot serve the task …" — an outage silently wearing
     a *capability* decision's name, which is the same failure one layer down. The
     `AI_ROUTE_REASON_DEPTH` half IS real (verified: `Readonly<Record<AiRouteRejectReason,
     number>>` at model_router.ts:287-300, twelve keys against the twelve-member array at
     :111-124), so exactly one of the two claimed compile errors exists.
- **Rebuilds something that ships**: no. The three-member pattern really does ship at
  `reference_gate.ts` / `field_predicates.ts`, and I5 correctly credits it.
- **Hardwires something**: no.
- **Mutant is real**: yes — a per-candidate throwing price book with the two assertions
  (rerouteAllowed consulted, home named `price_unavailable`) does go red against today's
  code, and would also go red against the "type changed, `:489` not touched" mutant,
  since the home candidate would be *chosen* rather than dropped. That behavioural spec
  is doing all the work; the compile-time half the analysis nominates as the guard ("the
  `Record<AiRouteRejectReason, number>` exhaustiveness that already ships") fires only on
  adding the union member, never on the `:489` branch.
- **Finding**: the inexpressibility argument is wrong in both of its two named compile
  errors' load-bearing half, and the failure mode of getting it half-done is a silently
  disabled budget filter rather than a build break. Also, "Additive … `AI_ROUTE_REJECT_REASONS`
  is a widening of a union, which is additive for consumers that switch exhaustively
  (they get a compile error…)" describes a breaking change: both
  `AI_ROUTE_REJECT_REASONS` and `AiRouteRejectReason` are published from
  `packages/ai/src/index.ts:143` and `:150`, and the comment at `:148` says the
  api-extractor golden renders the type, so widening it moves the public golden.

### D5-I6: Every host callback on a request path is RACED against a deadline

- **Inexpressibility holds**: PARTIAL, and less than the honest caveat already concedes.
  The analysis is right that "is it actually raced" is a scan problem, not a type
  problem. What it does not say is that the TYPE half reaches only one of the two awaits
  the invariant's own statement names. `isModelPriced(tenant, lookup, ai)`
  (cost_gate.ts:521-525) takes no input object at all, and the router seam it feeds is
  `isPriced?: ((provider: string, model: string) => Promise<boolean>) | undefined`
  (model_router.ts:236) — neither carries a signal, and neither is `CostGateInput`. So
  "once `CostGateInput` requires a `signal` … the price-book call cannot be written
  without a signal in scope" is true of cost_gate.ts:575 and false of cost_gate.ts:530,
  which is the site the pack names first and the one that fans out once per candidate.
  Second gap: `reserveForOffload` (embedding_ingestion_service.ts:243-246) has no
  `AbortSignal` parameter and calls `enforceCostGate` at :251, so making the field
  required forces a new parameter through that method and its callers, or an optional
  field — and an optional field is the thing the argument rests on. (The worker path is
  fine: `runOffloaded` already takes `signal` at :330.)
  Third: the scan is asserted, not specified. "A scan enumerates every host-callback
  invocation in `packages/ai/src`" — by what rule? The cited precedent,
  `check-ai-invariant-9.mjs:83`, is `const RACED = /\braceDeadline\s*\(/` applied to one
  named seam in a hand-listed `PINNED` set (:60-71). Generalising it needs a list of
  callback names, and a hand-maintained list is the convention the invariant claims to
  abolish. Deriving the list from the `define_config.ts` resolver type declarations would
  fix that; the analysis does not say so.
- **Rebuilds something that ships**: no. `composeDeadlineSignal` / `raceDeadline` are
  real and widely used (the control grep returns 48 combined hits across 16 files
  including host_deadline.ts, document_paginate.ts, field_predicates.ts, image_prepare.ts,
  reference_gate.ts, review_gate.ts, structured_output.ts, ai_endpoint_check.ts,
  model_catalog.ts, reroute_consent.ts — the nine raced sites plus the seam itself).
- **Hardwires something**: no — it reuses the existing deadline config and the existing
  `guard.ai_cost_price_unknown` registry entry, and the reason string is already bounded
  at `reason.slice(0, 64)` (cost_gate.ts:469).
- **Mutant is real**: the never-settling price book does go red — but only if the race is
  placed OUTSIDE the existing `try` at cost_gate.ts:574-585. Inside it, a deadline
  rejection is caught by the same `catch` that already produces
  `denyUnpriced(…, 'price_book_error', …)`, so the spec passes for the wrong reason and
  the promised `price_book_timeout` metadata never appears. Worth writing into the
  mechanism, because the "assert it refuses within the deadline" formulation is satisfied
  by a refusal that is indistinguishable from today's.
- **Finding**: the type half covers one of the two named awaits; the second (`:530`,
  the per-candidate fan-out) is left entirely to a scan whose enumeration rule is not
  stated.

### D5-I7: No payload reaches Redis without one serialized-size ceiling at the dispatch site

- **Inexpressibility holds**: as honestly stated. "Weaker than a type: a future author
  could add a third public method that calls `dispatch` directly" is accurate and is not
  a finding. One factual correction: "inside it there is one `deps.queue.dispatch` call
  site" is wrong — there are two, `ingestion_queue.ts:134` (`submit`) and `:164`
  (`submitBatch`). That does not defeat the invariant (both are what `#dispatchBounded`
  absorbs) but the scan rule inherits a smaller problem: `\.queue\.dispatch\s*\(` is
  name-bound, and a future writer holding the rail under any other property name
  (`this.#queue`, `deps.rail`) evades it. Bind the rule to the `TenantQueueRail` type or
  to the file, not to the property name.
- **Rebuilds something that ships**: no. `AI_QUEUE_PAYLOAD_MAX_BYTES` returns 0 hits;
  `batchPayloadTooLarge` really does ship (verified at batch_offload.ts:120-121,
  `AI_BATCH_PAYLOAD_MAX_BYTES = 512 * 1024` at constants.ts:647, applied at
  ai_embed_controller.ts:419), and I7 correctly says it moves the control rather than
  writing one.
- **Hardwires something**: no — a `MAX_*` named constant in constants.ts, matching the
  existing sibling.
- **Mutant is real**: yes. There is no single-ingest size check today
  (`AiIngestionQueue.submit`, ingestion_queue.ts:132-151, dispatches unconditionally),
  so a spec one byte over the ceiling goes red on the mutant and green on the fix.
  The fail-posture change is also safe, which is worth recording because it is not
  obvious: moving the refusal inside `submitBatch` still releases the holds, because both
  callers already wrap the dispatch in a try/catch that gives them back
  (ai_embed_controller.ts:362-365 and :429-432).
- **Finding**: CLEAN, with the two-dispatch-sites correction and the recommendation to
  bind the scan rule to the rail type rather than the property name.

### D5-I8: An absent or empty document body is a typed refusal

- **Inexpressibility holds**: NO for half of what the coverage table claims. Changing
  `#drainBounded`'s return type to `{ ok: true; text: string } | { ok: false; reason }`
  does make `return ''` at embedding_ingestion_service.ts:543 a compile error — that
  half is real. It does nothing at all to the second route, which the coverage table
  calls "fully covered": `return Buffer.concat(chunks.map(…)).toString('utf8')` at
  `:577-579` with `chunks === []` produces `''` and, wrapped as `{ ok: true, text: '' }`,
  type-checks perfectly. The union distinguishes "no body object" from "a body object",
  never "empty text" from "non-empty text". Making the zero-byte arm inexpressible needs
  a non-empty-string brand on the success member, which is not proposed; as specified,
  `:579` is closed by the author remembering to add `if (text.length === 0)` — which is
  the same class of omission that produced the defect.
- **Rebuilds something that ships**: no. Their row is correct that `#drainBounded`
  already aborts DURING transfer (:548-560, throw at :553-558, `reader.cancel()` in the
  `finally` at :572-576), so R5 genuinely does not apply.
- **Hardwires something**: no.
- **Mutant is real**: yes for both stubs, and the planted `if (!body) return { ok: true,
  text: '' }` does go red. Note the 200-with-zero-bytes stub is the one that matters,
  because it is the arm the type does not close.
- **Finding**: "Fully covered, including the zero-byte `Buffer.concat([])` path at :579"
  overstates the mechanism. The `:579` arm is covered by the mutant spec only, not by the
  type, and the analysis should say so the way it says it for I1's divisor half.

## Coverage quality audit

Not re-counting; judging quality. Four rows are nominal:

- **`packages/ai/src/services/embedding_ingestion_service.ts:265 → D5-I2, "Fully covered."**
  The invariant's mechanism (route this site through `holdCost`) cannot be built:
  `CostHold` (cost_gate.ts:240-246) yields no `QuotaReservation`, and this call site
  exists to produce one for the job payload. The location is covered by an invariant I
  refuted, so on today's mechanism it is uncovered.
- **`packages/ai/src/gateway/cost_gate.ts:531 → D5-I5, "Covered for the extract path."**
  Same: the mechanism's forcing function (`:489` stops compiling) does not exist, and the
  half-applied version of the change is fail-open. The behavioural mutant spec covers the
  location; the invariant does not.
- **`packages/ai/src/gateway/cost_gate.ts:323 → D5-I1, "Fully covered."** The confirmed
  framing (#229) is a validator/consumer domain mismatch on `imagePixelsPerToken`. Nothing
  in the branded type addresses it — the fix is literally "delete two clamps at
  cost_gate.ts:323/331", held in place by one new spec. The analysis says as much in its
  "Why the pattern becomes inexpressible" paragraph, but the coverage row says "Fully
  covered" without carrying that qualification forward, which is where a reader of the
  plan will look.
- **`packages/ai/src/services/embedding_ingestion_service.ts:543 → D5-I8, "Fully
  covered, including the zero-byte `Buffer.concat([])` path at `:579`."** Half of that is
  the type and half is a spec; the row reads as though both are the type.

`ingestion_offload.ts:212 / :216 / :219 → D5-I4` are substantively covered — the
inert-member arm and the positive-integer clause are the right closes and the forced
order is right — but the *mechanism* they are covered by (a core-owned parser whose
totality is claimed from the type system) needs the field-by-field-from-validated-locals
construction above, or the parser reproduces the defect.

## What the analysis MISSED

1. **`AI_SEMANTIC_PROBE_MAX_CHARS` is documented as DERIVED from
   `DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK`, and I3 re-bases that constant.**
   `constants.ts:120-125`: "The number is derived rather than picked: one probe has to fit
   ONE embedding call, whose reservation is a single chunk's worth of tokens
   ({@link DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK}, 512), and text runs about four
   characters to the token" → `AI_SEMANTIC_PROBE_MAX_CHARS = 2_000`, restated at
   `semantic_cache.ts:348-350` and enforced at `:356`. I3 proposes to make
   `DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK` a derivation of `DEFAULT_MAX_CHUNK_CHARS`
   (8_000 / 4 = 2_000). That silently inverts the dependency — the semantic probe's bound
   is derived from the per-chunk token constant, which would then be derived from the
   chunk-chars constant — and leaves two constants whose docblocks each claim to be
   derived from the other. The analysis's "exactly three read sites" is about the CONFIG
   FIELD `maxEmbeddingTokens` and is correct; the DEFAULT constant has a fourth,
   documentation-load-bearing dependent that no invariant addresses and no guard pins.
2. **No invariant addresses the token side's missing clamp counter, which the analysis's
   own R9 verdict identifies as the defining property of the domain.** R9 says it
   plainly ("The currency side has a clamp counter (cost_gate.ts:754); the token side has
   none — control grep for a `*_TOKENS_CLAMPED*` metric returns 0 hits against 6"), and
   the "Already ships" table forbids inventing a new currency metric — correctly. But
   nothing in I1-I8 creates the token-side one. Under I3 the token hold becomes
   correctly sized, so the clamp should stop firing; without a counter, nobody can prove
   it stopped, and the settle clamp at `keys.ts:238` stays silent for the `aiTokens` rail
   forever. This is the domain's most defensible new control and it is in the root-cause
   table but not in the invariants.
3. **`isCarriedReservation` is also reachable from `parseBatchItem`, and I4's mutant set
   never drives that path.** The predicate's own docblock (ingestion_offload.ts:205-211)
   says the batch parser checks the same rule per item (batch_offload.ts:218/221/231).
   All three of I4's mutants are specified against `parseIngestionJobPayload` /
   `resumeCostHold`. A batch of N items on an unbudgeted plan trips the same critical N
   times, and the shared-predicate refactor is exactly where a "fixed on one caller" fix
   hides.
4. **"Already ships" row on the I10 ordering rule understates its own report.** The row
   says the ordering rule ships "(Its ordering rule is however first-match-per-file; see
   the inert-guard report under I2.)" — verified true (`lineOf` at
   check-ai-invariant-10.mjs:113-117, `COST_HOLD`/`TOKEN_RESERVE` at :92-93, first match
   in embedding_ingestion_service.ts at 171/182). What the row does not say is that the
   same first-match-per-file defect applies to rule 3's SECOND clause,
   `gateAt > tenantAt` (:180-186): `enforceCostGate` first matches at :155 and
   `TOKEN_RESERVE` at :182, so the offload's own gate/reserve pair at :251/:280 is never
   examined either. Two rules, not one, are blind past the first match.
5. **No false "already ships" claims found.** I spot-checked the rows I could falsify:
   `hasCostToHold` (cost_gate.ts:656-677, 5 hits), the settle-Lua clamp
   (`keys.ts:234`/`:238`, read directly), the inert handle (quota_service.ts:509-519,
   read directly), `AI_ROUTE_REASON_DEPTH` as a total `Record` (model_router.ts:287-300),
   `batchPayloadTooLarge` (batch_offload.ts:120-121 + ai_embed_controller.ts:419),
   `MAX_AI_CHARS_PER_TOKEN = 4` with the boot refusal (constants.ts:1414,
   validate_config.ts:1911-1915), the closed payload key set and version gate
   (ingestion_offload.ts:158-166), and the streaming byte bound
   (embedding_ingestion_service.ts:541-576). All accurate. The one borrowed claim the
   analysis flagged as unverified — `countAiMetric` dropping negatives — is TRUE:
   `ai_metric_counters.ts:343` is `if (typeof value !== 'number' || !Number.isFinite(value)
   || value < 0) return`.

## What I did not verify

I read files and ran greps; I ran **no test suite**, no typecheck and no guard script.
Every "this compiles" / "this does not compile" claim above is reasoned from the
TypeScript rules and the tsconfig/eslint settings I read, not from a compiler run — in
particular the I5 truthiness claim (I read `eslint.config.js` in full and confirmed no
`strict-boolean-expressions`, but I did not plant the union and run `tsc`), the I4
`resumeCostHold`/`holdCost` brand-mismatch claim, and the I2 `Pick<CostPlan,
'worstCaseMicros'>` claim. I did not open `batch_offload.ts` beyond its grep hits, so the
`parseBatchItem` line numbers (218/221/231) are the pack's and not mine. I did not open
`ai_audit_writer.ts`, so the I1-before-I2 ordering rationale (`nullableInt` trunc vs the
raw DB write) is unverified here, as it was in the analysis. I did not open
`examples/api/config/bodyparser.ts`, so the ~1 MB practical ceiling behind #91 remains
the panel's finding. I did not read the D13 sibling analysis, so my remark that
`retrieval_service.ts:184` leaves `maxEmbeddingTokens` with a live reserve reader is
based on this tree and this analysis only, not on what D13 actually proposed. I did not
attempt to determine who places the hold for the semantic-cache probe embed; the
`AI_SEMANTIC_PROBE_MAX_CHARS` finding rests on the two docblocks (constants.ts:120-125,
semantic_cache.ts:348-350) and the constant's value, which I read directly.
