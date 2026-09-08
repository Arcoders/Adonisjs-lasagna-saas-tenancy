# D13-chat-retrieval — adversarial review

## Verdict summary

The diagnosis is excellent and the two R13 findings are accurate — I read both specs and
both stay green with their defects planted, exactly as claimed. The *mechanisms* are
weaker than the document says: five of eight invariants state an inexpressibility or a
guard that does not survive contact with the tree, and three of the named guards are
unshippable as written because they go red on existing correct code. The single strongest
objection is **D13-I2**: the high-severity defect (#38/#57) is an ORDERING bug, and a
`DialReceipt` local assigned by convention after the dial does not make an ordering
inexpressible — moving the assignment back below `await use(embedded)` reproduces the bug
verbatim and type-checks. Worse, the package already ships the mechanism that WOULD close
it (`embedding_ingestion_service.ts:412`'s `reportTokens` callback), which the analysis
neither cites nor reuses — and that same file carries **the identical defect at :434**,
unlisted in this pack, unclaimed by D5, and untouched by I2. Second strongest:
**D13-I7's** ceiling half rests on a half-quotation of `constants.ts:679`.

## Per-invariant findings

### D13-I1: The semantic cache emits one plan for one request, decided over the domain of things that can vary by caller

- **Inexpressibility holds**: **NO**, on both halves.

  *Metric half.* The statement promises "`AI_SEMANTIC_CACHE_MISS_METRIC` has exactly one
  emission site in `packages/ai/src`" and a grep guard enforcing it. There are two today
  (`ai_chat_controller.ts:519`, `:1721`) and there must still be two after the fix.
  `:1721` is not the `retrieval === undefined` branch — it is the body of the `miss`
  closure defined at `:1720-1722` and called from **five** early returns inside
  `#nearReplay` (`:1743` embed throw, `:1758` no neighbour, `:1777` lookup throw, `:1782`
  cached null, plus the deleted one). Deleting one guarded branch does not delete the
  closure, and `:519` must survive to report the exact tier's miss on a `kind: 'exact'`
  plan. The proposed architectural assertion therefore goes **red on the correct
  post-fix code**. What mechanism (a) actually buys is "one predicate decides which tier
  owns the verdict", which is the real and defensible fix; the exactly-one-site sentence
  and its guard are unbacked.

  *Sharing half.* Mechanism (c) is "enumerate the `AiConfig` members whose declared type
  mentions `HttpContext` (a decidable text rule over `src/define_config.ts`)". Applied to
  `AiConfig` (declared at `define_config.ts:1521`), that rule returns exactly **one**
  member: `resolvePrincipal?: (ctx: HttpContext) => …` at `:1595`. It misses
  `redactOutput?: RedactOutput` at `:1736` — the hook the whole invariant exists for —
  because the member names an alias, not `HttpContext`. And it misses
  `classifier?: InjectionClassifier` (`:1361`), `retrievalFilter?: RetrievalFilter`
  (`:257`), `resolveTools` (`:1480`) and `authorizeTool` (`:1482`) entirely, because
  those are members of `AIInjectionConfig` / `AIRetrievalConfig` / `AIToolsConfig`, not
  of `AiConfig`. The analysis's own control grep ("six hook signatures … `:243`, `:1270`,
  `:1349`, `:1455`, `:1461`, `:1595`") counted the **type-alias declaration lines**, not
  member declarations; five of those six lines are inside `export type X = (ctx:
  HttpContext, …)`, which no rule over AiConfig members will ever reach. The rule needs
  one-hop alias resolution plus a transitive walk of nested config interfaces, and the
  existing `interfaceKeys` helper (`ai_semantic_cache_sharing_total.spec.ts:64-91`)
  returns names only, never types — so this is a new parser, not "the same technique the
  spec already uses". The residue the document admits (a principal-varying hook that does
  not take `ctx`) is real, but it is not the largest hole; the largest hole is that the
  domain rule as specified cannot see `redactOutput`.
- **Rebuilds something that ships**: no. `ai_semantic_cache_sharing_total.spec.ts:107`
  and the `acknowledge*` shape at `ai_retrieval_gate_check.ts:25-48` are correctly
  identified as reused, not authored. Control grep:
  `grep -rn "decideSemanticCacheSharing" packages/ai/src` → 4 hits including
  `semantic_cache.ts:111` (the function) — the grep reads that tree.
- **Hardwires something**: no. `perPrincipalOutputTransform` / `perPrincipalInputGuard`
  are booleans over a hand-maintained classification table rather than a derived set,
  which is a totality weakness (above) rather than a hardwiring one. The refusal codes
  ride an already-open union (`semantic_cache.ts:61`).
- **Mutant is real**: **NO for (a)**, yes for (b). Mutant (a) says: re-add
  `if (retrieval === undefined) { miss(); return }` inside `#nearReplay`. Under the
  proposed fix, a deployment with no `retrieval` produces a `kind: 'exact'` plan and
  **`#nearReplay` is never called**, so the re-planted branch is dead code and the
  assertion stays green. This is the inert-mutant form "a fault injected above the layer
  that would exhibit it". A faithful mutant would be "re-derive the tier predicate at the
  call site", which the document does not name. Two secondary problems with the named
  vehicle: the case at `:225-264` constructs its controller by hand (`:232-259`) with
  **no `emitMetric` dep at all**, so there is no `metrics` array to filter — the proposed
  one-line extension requires re-plumbing that double; and the sibling case that DOES
  assert the partition (`:158-179`, `cacheSeries()`) uses `build()`, which has retrieval,
  so the defect cannot fire there. The document's R13 reading of both is accurate.
  Mutant (b) (a per-role `redactOutput`, stream as A, replay as B, assert B's bytes are
  masked) is real and no such spec exists at `e861abd`.
- **Finding**: The invariant's headline promise ("exactly one emission site") is
  unshippable — its own guard goes red on the correct fix — and the totality rule that
  makes the sharing half work enumerates one AiConfig member and not the hook the
  invariant was written for. Both are fixable (funnel both misses through one
  `reportSemanticCacheOutcome(plan, outcome)`; make the domain rule a transitive walk
  over `AiConfig` and every interface it references, with the anti-inert
  `includeMembers` sanity assertion extended to `['redactOutput','classifier',
  'retrievalFilter','resolveTools','authorizeTool','resolvePrincipal']`), but neither is
  what the document says today, and the named mutant would certify the fix while green.

### D13-I2: A field documented as provider-reported can only be constructed from a provider's answer, and both spend rails settle from that same object

- **Inexpressibility holds**: **NO** for the half that matters. `use(embedded)` needs
  `embedded.embeddings` (`retrieval_service.ts:118-123`), so `#embedObserved` must keep
  returning the full provider response; the receipt is therefore built by an **assignment
  inside `#metered`**, and `receipt = { kind: 'answered', … }` placed below
  `await use(embedded)` reproduces #38/#57 exactly and type-checks cleanly. The escape
  clause ("no path settles a dialed embed at zero **without deleting the assignment**")
  does not cover it: moving is not deleting. The `string | null` half is honestly graded
  as weaker; the ORDERING half is graded as "inexpressible-by-type" and is not.

  The architectural grep is also unshippable as stated: `quota.settle(` /
  `settleAndRelease(` appear at eight other legitimate sites —
  `gateway/stream_extension.ts:641`, `:789`, `:936`; `gateway/cost_gate.ts:243`, `:749`;
  `services/embedding_ingestion_service.ts:221`, `:385`, `:435`. Scoped package-wide it
  goes red; scoped to `retrieval_service.ts` it is a file-local rule that says nothing
  about the class.
- **Rebuilds something that ships**: **YES, in the strong sense** — the mechanism that
  would actually close this ships twenty lines away and is not in the "Already ships"
  table. `embedding_ingestion_service.ts:412` declares
  `reportTokens: (tokens: number) => void` and passes it into the region that observes
  the number, so the observation is reported by the observing code rather than copied out
  by convention. That is the shape I2 needs and does not adopt. Control grep:
  `grep -rn "quota\.settle(\|settleAndRelease(" packages/ai/src` → 12 hits including
  `retrieval_service.ts:234`/`:246`, so the grep reads that tree.
- **Hardwires something**: no.
- **Mutant is real**: **half**. The named vehicle,
  `resilience_vector_store_outage_during_retrieval.spec.ts`, builds its service with
  `aiConfig: undefined` (`:80`), so `cost` is `null` and `settleAndRelease` is **never
  called on any path** — the currency-rail half of the proposed assertion
  ("`settleAndRelease` called with the same") has nowhere to land without adding a cost
  config the spec deliberately omits. The `aiTokens` half is assertable (real
  `QuotaService` on real Redis, so settled usage is observable). The document's R13
  reading of the spec as shipped is accurate: `:110-132` plants the exact post-dial
  failure and asserts `ai_retrieval_errors === 1` and `tenantHoldCount === 0`, both true
  with the defect.
- **Finding**: The invariant's own high-severity half is guard-backed, not type-backed,
  and the document says otherwise. Adopt `embedding_ingestion_service.ts:412`'s callback
  shape (`#embedObserved(request, signal, (r) => { receipt = r })`, reporting inside the
  observing function before it returns) and the ordering genuinely becomes unwritable.
  Secondary, unnamed: moving `quota.settle` into the `finally` makes a throwing settle
  **replace** the in-flight store error (a `finally` that throws swallows the exception);
  `release` already carries `.catch(() => {})` and `settle` does not.

### D13-I3: A client string that reaches an audit column is bounded, at parse time, by that column's own declared width

- **Inexpressibility holds**: yes for the brand itself (`row.model = body.model` stops
  compiling), with two live bypasses. (1) A bare `body.model as AuditText` defeats it and
  there is no cast rail in `packages/ai` — `packages/core/src/sdk/brands.ts:12-14` asserts
  "the plan bans casts everywhere else", but that ban is a comment in core, not a lint
  rule this package inherits. (2) The invariant undercounts the parsers: it names "three
  call sites (`ai_retrieve_controller.ts:203`, `ai_embed_controller.ts:597`)" and misses
  **`ai_extract_controller.ts:1991`**, which carries the byte-identical check
  (`typeof body.model !== 'string' || body.model.length === 0`) and whose
  `requestedModel` (`:424`) lands on `AiExtractionAuditEvent.model` at `:392`. The mutant
  ("posting to chat, retrieve and embed") leaves `/ai/extract` open.
- **Rebuilds something that ships**: no. Control grep:
  `grep -rn "unique symbol" packages/ai/src packages/core/src` → 3 hits, all in
  `packages/core/src/sdk/`, none in `packages/ai`. No `AuditText` equivalent exists.
- **Hardwires something**: **YES, and self-contradictorily**. The pin rule is "assert a
  matching `MAX_AUDIT_<COL>_CHARS` constant **of the same value** exists". The document
  then relocates `MAX_MODEL_VERSION_CHARS = 128` (`providers/wire/stop_reason.ts:117`)
  under that rule — but `model_version` is `table.string('model_version')` in
  `stubs/migrations/0004_add_ai_audit_v2_columns.stub:35`, i.e. varchar(255). 128 ≠ 255,
  so the relocated constant violates the rule that is supposed to hold it. The two are
  also different bound classes: `stop_reason.ts:118-128` DROPS out-of-bounds provider
  text ("out of bounds means dropped, never truncated … the audit column is nullable
  precisely so 'the provider did not say' is expressible"); I3 REFUSES with a 400. Same
  literal, opposite posture.
- **Mutant is real**: the 400-on-300-chars spec is real. **The `npm run check` guard is
  not.** `check-ai-audit-column-widths.mjs` is specified to parse
  `0001_create_ai_audit_logs_table.stub` only, but the audit table's string columns are
  spread across three stubs: `0001` (`op`, `outcome`, `reason`, `provider`, `model`),
  `0004:35` (`model_version`), `0006:32` (`derivation`, a `table.text` with no width at
  all). A width introduced or changed by a later migration is invisible to it — the
  inert-guard form "a check on the source of a document when what breaks is elsewhere".
  Separately, the statement demands `sourceHash: AuditText`, but `source_hash` is
  `table.specificType('source_hash', 'char(64)')` (`0001:32`), which the script's
  `table.string('<col>')` regex never matches — so the field the statement names loudest
  is the one the guard cannot see. (It is also package-computed SHA-256, never client
  text, so it does not belong in a client-bounding brand at all.)
- **Finding**: The best-mechanism invariant in the set, undermined by three specifics:
  a fourth unbounded parser at `ai_extract_controller.ts:1991`; a width-check script
  reading one of three migration stubs; and a pin rule that the one constant it relocates
  immediately violates. Also: the cross-reference "which D6-I5 covers from the other
  side" is wrong — D6-I5 (`D6-audit-chain.md:245-290`) covers **numeric** normalization
  and chooses "fail-open on the value (truncate and persist)", the opposite posture to
  I3's refuse-never-truncate. No sibling invariant covers string width.

### D13-I4: Every refusal on /ai/chat leaves through one terminus, and the attribution it writes exists before the first await

- **Inexpressibility holds**: partial, as they say — but two gaps go unnamed.
  (1) The terminus is **catch-based, so it covers thrown refusals only**, and this
  controller already refuses by RETURNING: `ai_chat_controller.ts:1071` renders
  `ctx.response.status(httpStatusForAiCode(result.error)).send({ error: result.error })`
  from the step-7 switch on a `failed_preflight` **outcome**, not an exception, and pairs
  it with a `settled` audit row carrying real cost figures the terminus's row
  (`estimatedCostMicros: null`, `:1663-1665`) cannot produce. A future refusing step that
  returns a result rather than throwing renders its own body, writes its own row, and the
  proposed grep stays green. (2) Checked and CLEAN, contrary to what I expected: `#span`
  (`:312-336`) captures `fn`'s outcome into a local and replays it after the wrapper
  returns, so a host `withSpan` that swallows the rejection cannot hide the refusal from
  a terminus catch placed outside it. That bypass does not exist.
- **Rebuilds something that ships**: no — correctly framed as MOVING `gate_chain.ts:331-344`.
  Control grep: `grep -rn "response\.status(" packages/ai/src/gateway/` → 21 hits
  including `gate_chain.ts:341`, so the grep reads that tree.
- **Hardwires something**: no.
- **Mutant is real**: yes — removing the terminus call from `chat()`'s catch fails a
  residency-refusal case asserting `{ error: 'residency_denied' }` plus the row. The
  fix-order note about `security_provider_circuit_reroute_regated.spec.ts:171-181` is
  **accurate and load-bearing**: that spec asserts `instanceOf(thrown, AIException)` and
  `aiCode === 'residency_denied'`, and I4 turns it red. Good catch.
- **Finding**: The **Guard** section states a rule that goes red on nine existing correct
  sites: "`refusal_terminus.ts` is the only module in `src/gateway/` that calls
  `ctx.response.status(...).send({ error: … })`" fails on `ai_budget_controller.ts:50`,
  `ai_companion_controller.ts:324/:349/:460`, `ai_embed_controller.ts:305/:313/:324/:328`
  and `ai_chat_controller.ts:1071`. The narrower rule stated in the inexpressibility
  paragraph ("no `catch` in `ai_chat_controller.ts` that calls `ctx.response.status(`")
  is a *different* guard and is the shippable one; the document should keep only that.
  Minor: "ten hand-written sites" precedes a list of eleven line numbers; there are
  eleven (`:476, 569, 598, 612, 629, 671, 689, 785, 824, 873, 911`).

### D13-I5: The chain tells an operation how far it got; no operation reconstructs stage progress from a data variable

- **Inexpressibility holds**: honestly NO, and the document says so plainly and rates it
  MEDIUM. That admission is accurate and is not a finding.
- **Rebuilds something that ships**: no. `AI_GATE_ORDER` (`gate_chain.ts:92-106`) is read,
  not re-authored. Control grep:
  `grep -n "AI_GATE_ORDER" packages/ai/src/gateway/gate_chain.ts` → the const at `:92`.
- **Hardwires something**: no.
- **Mutant is real**: yes. `/ai/embed` declares `rateLimit`
  (`ai_embed_controller.ts:165-172`), so a refusal there after `validate` leaves
  `batchSources` populated; with the mutant restored a 25-item body writes 25
  `failed_preflight` rows and the "exactly one" assertion goes red. The existing case at
  `behavior_embed_batch_submit.spec.ts:208-223` stays green under the fix (it fails inside
  `perform`, so `reached === 'intent'`), as required.
- **Finding**: `reached` is the last **completed** stage, which is strictly coarser than
  the fact the docblock at `ai_embed_controller.ts:255-257` promises ("one failure row per
  document **that got an intent row**"). The intent stage writes N rows in an unguarded
  fail-closed loop (`:180-197`); a throw on document 13 of 25 leaves `reached === 'cost'`,
  so `didReach('intent')` is false, one failure row is written, and **twelve intent rows
  are orphaned** — the exact shape the comment forbids, now reached from the other
  direction. The Fail-posture section calls this "fail-SMALL … one row naming no document"
  without noting it is that orphan case. Open decision 5 names the only mechanism that
  makes the docblock true (hand `auditFailure` the intent rows actually written) and
  frames it as optional strengthening; it is not optional if the docblock is to stop being
  R11.

### D13-I6: A recording overflow is a counted outcome, emitted once by the code that observes it

- **Inexpressibility holds**: **NO** for the union half. "The union makes a consumer that
  ignores the overflow case a compile error at the destructure" is false — TypeScript does
  not enforce exhaustiveness on a discriminated union outside an explicit `never` check.
  `if (rec.kind === 'complete' && memory && memorySession) { … }`, which is the current
  shape at `ai_chat_controller.ts:1142` verbatim, compiles with the overflow case
  unhandled and unmentioned. The union forces a consumer to *narrow before reading
  `frames`* — real, but much smaller than claimed. Separately, `onOverflow` is proposed as
  **optional**, so a second `recordingStreamTarget` construction site that omits it
  restores exactly the silence being closed; there is one site today, which is what makes
  the optionality look free. Making it required costs nothing and is the actual choke.
- **Rebuilds something that ships**: no. Control grep:
  `grep -rn "AI_MEMORY_PURGED_DROP_METRIC" packages/ai/src` → definition at
  `conversation_memory_service.ts:129`, emission at `:295`. (Anchor slip in their table:
  it cites ":295, :316" for PURGED_DROP and UNDECRYPTABLE; `:316` is
  `AI_MEMORY_PERSIST_FAILED_METRIC` and UNDECRYPTABLE is at `:261`, which is what the
  pack says.)
- **Hardwires something**: no — the threshold stays `AI_IDEMPOTENCY_MAX_BYTES` and the new
  metric is a named constant with a registry entry. This is the cleanest half of the
  document.
- **Mutant is real**: the mutant is (removing the `onOverflow` invocation fails the
  `ai_response_uncacheable` assertion). **The Guard claim is false.**
  `behavior_ai_metric_families.spec.ts` does NOT assert "every emitted metric name must be
  registered". It asserts the *opposite* direction — `produced ⊆ declared` at `:201-207` —
  and explicitly PINS an unmapped name as a supported outcome: `test('an unmapped metric
  name reaches the per-tenant rail only')` at `:121-125` calls
  `countAiMetric('ai_something_new', 5)` and asserts `isBridgedAiMetric` is false and
  `aiMetricFamilies()` is empty. So emitting `ai_response_uncacheable` with no family entry
  turns nothing red, and the sentence "which is what makes the constant observable rather
  than decorative" is exactly backwards. What IS real: once a family entry exists,
  `@architecture/docs/ai_metric_families_documented.spec.ts:60-68` forces a row on the
  security page. So the docs rail holds and the registration rail does not.
- **Finding**: The metric half is good and the union half is oversold. Make `onOverflow`
  required, and either add the missing rail (every `emitMetric` call site's constant
  appears in `aiMetricFamilyNames()`) or drop the claim that one exists.

### D13-I7: One retrieval-limit resolver, and no configured limit sits outside the constant that documents itself as its ceiling

- **Inexpressibility holds**: yes for the two-implementations half — one expression, one
  path, no fallback branch left to leave unclamped. The residue grep is named honestly,
  though `defaultLimit`/`maxLimit` are also the `AIRetrievalConfig` field names in
  `define_config.ts` and appear in docs and specs, so it needs scoping to be green today.
- **Rebuilds something that ships**: no; `assertBoundedInteger` and the `fail()` choke are
  correctly reused. Control grep:
  `grep -n "guard.ai_config_invalid" packages/ai/src/validate_config.ts` → the emission at
  `:165`, so the grep reads that file.
- **Hardwires something**: **YES — the ceiling half of this invariant rests on a
  half-quotation.** `constants.ts:679-680` reads in full: *"Hard cap on the matches one
  retrieval request may ask for. **Tunable via `config.ai.retrieval.maxLimit`.**"* The
  analysis quotes the first sentence and drops the second. The file's own convention
  separates the two cases five lines up: `AI_SOURCE_MAX_CHARS` (`:674`) is documented
  *"Hard bound on the `source` key length. **Not host-tunable.**"* So `MAX_RETRIEVAL_LIMIT`
  is the documented DEFAULT for an absent `maxLimit`, and both read sites
  (`ai_chat_controller.ts:1980`, `ai_retrieve_controller.ts:207`) use it exactly as
  documented. The panel's own exploit lens says this outright ("MAX_RETRIEVAL_LIMIT is
  documented (constants.ts:679) as tunable … so the default path skipping it is not a
  bypass of a hard security cap"); the analysis imported the opposite framing. The R4
  verdict "confirmed", the clause "no configured limit sits outside the constant that
  documents itself as its ceiling", the third `Math.min` term, and
  `assertBoundedInteger(maxLimit, MAX_RETRIEVAL_LIMIT)` all follow from the dropped
  sentence and should be withdrawn.

  Consequence for the staging plan: "The runtime clamp is additive (it can only lower a
  number)" is false as a behavioural claim. A host running `retrieval: { maxLimit: 100 }`
  today serves 100 matches on an explicit `limit: 100`; under
  `Math.min(requested ?? fallback, maxLimit, MAX_RETRIEVAL_LIMIT)` they silently get 50 —
  and the document stages the clamp FIRST with the boot `fail()` deferred to the next
  breaking window, so the only signal an operator would get is the one deferred. That is a
  silent halving of a configured, documented setting, shipped as the additive half.
- **Mutant is real**: yes for the part that survives. `{ defaultLimit: 1000 }` with no
  body `limit` reaches `store.search` with `limit: 1000` today
  (`ai_retrieve_controller.ts:208` is used verbatim; the `Math.min` at `:213` is inside
  the `body.limit !== undefined` branch) — a new `behavior_retrieve_controller` case
  asserting the store received the clamped value goes red with the mutant restored. The
  `{ defaultLimit: 50, maxLimit: 10 }` boot case is real too (`assertRetrievalConfig`,
  `validate_config.ts:2229-2242`, asserts each positive on adjacent lines with no
  relation).
- **Finding**: Keep the resolver and keep the `defaultLimit <= maxLimit` boot relation —
  both are well-founded. Drop the `MAX_RETRIEVAL_LIMIT`-as-ceiling half entirely, and with
  it the "additive" characterisation of the runtime clamp.

### D13-I8: The erasure boundary is one predicate, the tie resolves to dropping, and an absent tombstone is absent rather than zero

- **Inexpressibility holds**: at the honest MEDIUM they claim, yes. The guard is a
  name-presence rule over `AI_MEMORY_TOMBSTONE_INFIX` / `companionTombstoneKey`; a third
  erasure family with its own key name is invisible to it, which they say. Not a finding.
  One thing they do not say: the property the quoted docblock argues for is not the
  property being extracted. `companion_session.ts:486-489` says "a tombstone read that
  FAILS drops the write" — that is the `#run` wrapper at `:490-497`
  (`AI_RESILIENCE_OP_COMPANION_READ`, which throws on a fail-closed policy), not the
  comparison at `:501`. `conversation_memory_service.ts:#isTombstoned` calls `redis.mget`
  bare (`:433-436`). `predatesErasure(marks, startedAt)` takes marks **already read**, so
  the extraction moves the comparison and leaves the fail-closed READ posture at each call
  site — the half the docblock is actually about.
- **Rebuilds something that ships**: no — correctly framed as extracting
  `companion_session.ts:490-503`, which I verified reads exactly as described
  (`record.openedAt <= at`, `if (mark === null) continue`). Control grep:
  `grep -rn "openedAt" packages/ai/src/services/companion_session.ts` → the comparison at
  `:501`.
- **Hardwires something**: no.
- **Mutant is real**: yes, and constructible. `append(…, turnStartedAt)` takes the stamp as
  a parameter and `FakeRedisLists` exposes `.data`, so a spec can read back the tombstone
  `#writeTombstone` wrote (`Date.now()` internally, `:420`) and pass that exact value. The
  reading of the existing case at `:81-100` is accurate down to the comment: it uses
  `before - 10` / `after + 10` and its own comment says "stamps the user tombstone
  (>= before)" while the code is `>`.
- **Finding**: The "absence is `null`, never `0`" half of the statement closes nothing
  reachable. `toMillis` (`:456-460`) returns 0 for an absent or malformed mark, and
  `Math.max(0, 0) > turnStartedAt` is false for any `turnStartedAt` produced by
  `Date.now()` — and stays false under `>=`. There is no input for which absence-as-zero
  produces a wrong verdict. The reachable defect is the tie alone, which is also all the
  mutant covers. The statement gives the two equal billing and the R6 table counts this as
  one of "three times"; it is a modelling improvement, not a defect closure. Everything
  else here is clean.

## Coverage quality audit

The table's arithmetic is not re-checked, per the brief. On quality:

- **`ai_chat_controller.ts:490` → D13-I1: nominal.** The confirmed framing (#45) is that a
  shared/near replay bypasses the output gate **unconditionally**; the invariant covers it
  only by refusing to SHARE when a caller-varying hook is wired, and the mechanism that
  decides which hooks those are (mechanism (c)) enumerates one `AiConfig` member and not
  `redactOutput`. Until the domain rule resolves aliases and walks nested config
  interfaces, this location is covered by a guard that cannot see its own hazard.
- **`ai_chat_controller.ts:517 / :518 / :740` → D13-I1: real on the code, nominal on the
  guard.** The plan discriminant genuinely deletes the two-predicate disagreement. The
  guard offered to hold it ("one emission site") is unshippable and the mutant offered to
  prove it is inert (see I1).
- **`retrieval_service.ts:233` → D13-I2: nominal for the ordering.** The location's
  confirmed framing is an ordering defect; the mechanism closes the "zero vs absent"
  encoding and leaves the ordering to a convention plus a spec whose fixture cannot
  exercise the currency rail.
- **`ai_chat_controller.ts:2118` → D13-I3: covered, with a fourth mirror left open**
  (`ai_extract_controller.ts:1991`).
- **`ai_retrieve_controller.ts:208` → D13-I7: half nominal.** The fallback-clamp
  asymmetry is genuinely closed; the "Extends the pack" claim in the same row ("a host
  setting `maxLimit: 5000` is unbounded today") is not a defect, it is the documented
  behaviour of a documented-tunable default.
- **`ai_embed_controller.ts:258` → D13-I5: covered for pre-intent refusals, with a new
  hole opened** for a mid-batch intent-stage failure (see I5).
- **`retrieval_service.ts:128` → D13-I2** and **`conversation_memory_service.ts:437` →
  D13-I8**: genuinely covered.

## What the analysis MISSED

1. **`embedding_ingestion_service.ts:434` — the same high-severity settle-ordering defect,
   at a second site, with a bigger blast radius.** `#embedStoreSettle` dials at `:414`,
   builds chunks, calls `quota.getLimit` at `:429` and `store.insert` at `:430`, and only
   then calls `reportTokens(result.tokens)` at `:434` followed by `quota.settle` at `:435`.
   A throw from `getLimit` or `insert` leaves the caller's `embeddedTokens` at 0
   (`:195`), so the `finally` at `:220-221` releases the whole hold and calls
   `settleAndRelease(0)` — a full document ingest billed by the vendor, recorded at the
   flat `requestMicros` with the entire token settle dropped. Identical to #38/#57, not in
   this pack, not named by D5 (`grep -n "reportTokens\|embeddedTokens"
   D5-cost-and-quota.md` → no output), and outside D13-I2's stated scope. Any receipt
   mechanism should land at both sites or it leaves the larger one open.

2. **`ai_extract_controller.ts:1991` — a fourth unbounded client `model`.** Byte-identical
   parser check to chat/retrieve/embed; `requestedModel` (`:424`) reaches
   `AiExtractionAuditEvent.model` at `:392`, so `/ai/extract` carries the same
   client-triggerable `audit_write_failed` 503. I3 names three parsers and its mutant
   posts to three endpoints.

3. **A false "already ships" / guard claim: the metric-registration rail does not exist.**
   D13-I6's Guard says "the existing `behavior_ai_metric_families.spec.ts` rail (every
   emitted metric name must be registered) … is what makes the constant observable rather
   than decorative". That spec enforces the opposite direction and explicitly pins an
   unmapped name as fine (`:121-125`, `:201-207`). Nothing today goes red for an emitted
   metric with no family entry.

4. **A false cross-domain claim: D6-I5 does not cover string truncation "from the other
   side".** D6-I5 (`D6-audit-chain.md:245-290`) is `Math.trunc` over numeric columns and
   states "fail-open on the value (truncate and persist)" — the opposite posture to I3's
   refuse-never-truncate. Nothing in D6 bounds a string against a column width.

5. **`retrieval_service.ts:184` is handed back and forth and lands in nobody's Mechanism.**
   D5's coverage table (`D5-cost-and-quota.md:147`) explicitly does NOT cover it and hands
   it to D13; D13-I2 mentions it only in passing ("lands at `retrieval_service.ts:184`
   under the same change") and does not list it under **Closes** or specify the expression.
   D5's own inexpressibility argument ("`maxEmbeddingTokens` has zero read sites in any
   reserve path") is false while that site stands, so one domain's mechanism depends on a
   change neither domain owns.

6. **Anchor slips in the "Already ships" table** (low weight, but the brief flags stale
   ledgers as a live failure mode here): `AI_MEMORY_UNDECRYPTABLE_METRIC` is emitted at
   `conversation_memory_service.ts:261`, not `:316` (`:316` is
   `AI_MEMORY_PERSIST_FAILED_METRIC`, the metric #59 is about); `shareableEntry` is at
   `semantic_cache.ts:176`, not `:174-179`.

7. **A checked-and-clean item worth recording**, since it looked like a bypass and is not:
   `#span` (`ai_chat_controller.ts:312-336`) captures `fn`'s outcome into a local and
   replays it after the host wrapper returns, so a `withSpan` implementation that swallows
   the rejection cannot hide a refusal from an outer terminus catch. D13-I4 does not
   depend on an unstated host-behaviour assumption there.

## What I did not verify

I read, in the live tree at `e861abd`: `semantic_cache.ts` (1-200),
`ai_chat_controller.ts` (283-340, 380-560, 690-760, 1040-1100, 1133-1150, 1570-1600,
1625-1670, 1700-1800, 1968-1995), `retrieval_service.ts` (40-260),
`embedding_ingestion_service.ts` (185-230, 405-445), `ai_embed_controller.ts`
(100-300, 466-488, 590-600), `ai_retrieve_controller.ts` (200-225 plus greps),
`ai_extract_controller.ts` (385-398, 512-528 plus greps), `gate_chain.ts` (20-50, 85-110,
320-350), `recording_target.ts` (whole), `conversation_memory_service.ts` (408-470),
`companion_session.ts` (478-512), `define_config.ts` (the hook declarations and the
`AiConfig` members), `validate_config.ts` (2225-2250), `constants.ts` (670-690),
`packages/core/src/sdk/brands.ts` (1-60), all four AI migration stubs' column
declarations, and the specs `ai_semantic_cache_sharing_total.spec.ts`,
`behavior_chat_semantic_near_hit.spec.ts` (140-270),
`resilience_vector_store_outage_during_retrieval.spec.ts` (1-140),
`behavior_memory_purge_hardening.spec.ts` (whole),
`behavior_embed_batch_submit.spec.ts` (195-235),
`security_provider_circuit_reroute_regated.spec.ts` (155-195),
`behavior_chat_controller_preflight_statuses.spec.ts` (130-170),
`behavior_ai_metric_families.spec.ts` (structure, plus `:118-135` and `:198-212` in full),
`ai_metric_families_documented.spec.ts` (1-90). I read D5-I3 and its coverage table, D6-I5
in full, and grepped D2 and D5 for the referenced ids; I did not read D1, D3, D4, D7–D12.

**I ran no test suite, no build and no typecheck.** Every "this guard stays green" and
"this compiles" verdict above is read from source, not from a planted mutant or a `tsc`
run — this applies to the I1 inert-mutant claim, the I6 union-exhaustiveness claim, and
every "the guard goes red on N existing sites" count, which are grep results over
`packages/ai/src` rather than an executed rule. I did not open `cost_gate.ts`,
`output_gate.ts`, `ai_audit_writer.ts` or `idempotency.ts`; the `settleAndRelease(0)`
behaviour and the `redactOutput`-runs-only-inside-`composeOutputGate` claim are taken from
the pack and the controller's wiring at `:701-712`, not verified at the source. I did not
re-count the location coverage table (per the brief). The `MAX_RETRIEVAL_LIMIT`
finding rests on reading `constants.ts:670-690` directly, which I did.
