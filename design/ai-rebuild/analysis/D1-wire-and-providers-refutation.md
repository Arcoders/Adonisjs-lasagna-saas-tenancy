# D1-wire-and-providers — adversarial review

## Verdict summary

The domain reading is right and the three decisions it names are real; the *mechanisms* are weaker than
advertised in seven of eight invariants, and one of them makes a shipped control worse. The strongest
objection: D1-I2 proposes to fix the `local-only` residency fail-open by re-pointing `isLoopbackEndpoint`
at core's `isInternalAddressLiteral` — a function whose own docblock (`packages/core/src/utils/url.ts:266-268`)
says it answers true for "loopback **or a private range**". Wiring it as written turns `https://10.0.0.5/v1`
and `https://192.168.1.10/v1` into "loopback", i.e. exactly the private-range endpoints
`config.ai.selfHosted.origins` exists to declare, and hands `endpointIsLoopback: true` to the compliance
engine for a LAN egress; the invariant's own mutant (`127.0.0.1.attacker.example`) still goes red, so no
guard in the design can see the regression. The shipped, correct control is `isLoopbackUrl`
(`packages/core/src/utils/url.ts:387`), which the "Already ships" table never names. Beyond that: I6's
compile-time totality is defeated by an open union at the exact anchor, I3's "ticket the caller cannot
forge" is structurally typed and forgeable, and three of the named guards (I3's invariant-9 rule, I4's
`config.ai` scan, I8's emission matrix) are inert or vacuous against the code as it is written.

## Per-invariant findings

### D1-I1: No provider byte is accumulated except through a per-response budget; one sanitizer for provider text

- **Inexpressibility holds**: **NO** — two bypasses, both inside the invariant's own scope
  (`packages/ai/src/providers/**`).
  1. `packages/ai/src/providers/openai_compatible_embedding_provider.ts:79` accumulates the entire provider
     body through `await res.json()`. That path never passes `streaming`, so safeFetch takes the buffered
     branch at `packages/core/src/utils/safe_fetch.ts:624-634` — `const chunks: Buffer[] = []; res.on('data', c => chunks.push(c))`
     then `Buffer.concat` — **with no byte cap anywhere in safeFetch** (control: `grep -n "maxBytes\|content-length" packages/core/src/utils/safe_fetch.ts`
     → 0 hits, against a control grep of `SafeFetchFailureKind` in the same file → 5 hits). A 2 GB 200 from a
     broken embedding endpoint OOMs the process exactly as #174 does, and no `string`/`Uint8Array` is
     accumulated across chunks *in AI code*, so `WireAccumulator` cannot be made to apply. The analysis's own
     coverage note for that line says "the fix is legibility only".
  2. The budget cannot reach `parseSseFrames` on the shipped call graph. `stream()` reaches the framer only
     through `protected abstract parseBody(source: AsyncIterable<Uint8Array>)` (`base_provider.ts:276`,
     implemented at `claude_provider.ts:70` and `openai_compatible_provider.ts:100`, each calling
     `parseAnthropicStream(source)` / `parseOpenAiStream(source)`). Making the budget "a required second
     parameter" of `parseSseFrames` forces it through `parseBody`, which contradicts the invariant's own
     "Additive or breaking" claim that "a host subclass overriding `parseBody` keeps its signature". Either
     the abstract signature changes (a break on the public `HttpAiProvider` subclassing contract) or the
     accumulators own a budget the response reader does not know about, which is precisely the "none of them
     can see the total" condition the invariant says it removes. The byte bound in `readProviderBody` survives
     this; the "no dialect parser can be written without a budget" claim does not.
- **Rebuilds something that ships**: no. `#drainBounded` (`embedding_ingestion_service.ts:541-577`, `reader.cancel()`
  in `finally` at :575) is correctly cited as the pattern to copy. Control grep: `grep -rn "getReader()" packages/ai/src`
  → `base_provider.ts:70` and `embedding_ingestion_service.ts:544` only, exactly as claimed.
- **Hardwires something**: no. `DEFAULT_*`/`MAX_*` pairs in `constants.ts` with `assertBoundedInteger` in
  `validate_config.ts` is the house shape.
- **Mutant is real**: mutants (a),(b),(c) yes. **Mutant (d) NO** — and the sanitizer half is worse than the
  mutant suggests. `sanitizeProviderText(raw, maxChars)` has one charset and one overflow rule for two values
  that have neither. `sanitizeStopReason` (`stop_reason.ts:113-116`) lowercases and strips to `[a-z0-9_-]`
  then **truncates** (`slice`); `sanitizeModelVersion` (:137-140) **drops** an out-of-bound value entirely, and
  its docblock argues for that explicitly ("Out of bounds means dropped, never truncated ... half an identifier
  reads exactly like a whole one to whoever queries the column later"). Collapsing them either regresses the
  model-version rule to truncation or strips `.`, `/` and `:` from real model ids (`gpt-4.1`,
  `meta-llama/Llama-3.3-70B-Instruct`), silently corrupting the very audit column #163 is about. The mutant as
  written (feed a value with a NUL, assert it is stripped) passes for a sanitizer that is wrong for every real
  model name: it measures charset stripping and says nothing about the property the module's docblock defends.
- **Finding**: the invariant's headline ("no provider byte is accumulated except through a budget") is false at
  `openai_compatible_embedding_provider.ts:79` because the accumulation happens in core's unbounded buffered
  reader; the required-parameter claim for `parseSseFrames` is incompatible with the unchanged `parseBody`
  signature the same section promises; and the unified sanitizer needs a charset argument and an
  overflow-policy argument or it regresses `sanitizeModelVersion`.

### D1-I2: One total classifier names every egress failure; no adapter names one itself

- **Inexpressibility holds**: **NO**, on three counts.
  1. The literal ban ("no other file under `providers/` may contain `'provider_unavailable'` or `'rate_limited'`")
     collides with six legitimate producers that are not status classification:
     `providers/wire/openai_embeddings.ts:63` (malformed-body parse verdict — the code
     `parseOpenAiEmbeddings` was written to raise), `providers/wire/anthropic_sse.ts:173,175,177` and
     `providers/wire/openai_sse.ts:157,159` (vendor error-payload `type`/`code` mapping — dialect vocabulary),
     and `base_provider.ts:213`. Either the guard fires on correct code, or it acquires exemptions that hollow
     it out, or the vendor error vocabularies migrate into `egress_outcome.ts` — a per-vendor vocabulary in
     one file, which the mechanism never mentions and which is a hardwiring problem of its own.
  2. The scope stops at `providers/**`, but the same "foreign value → provider health" decision is written
     three times *outside* it and stays legal: `stream_extension.ts:905/916`, `retrieval_service.ts:269-271`
     and `embedding_ingestion_service.ts:466-478` each turn an unknown/untyped throw into
     `providerHealthCode('provider_unavailable')`. The pack's own panel corrections for #158 rest on those
     lines. A seventh copy of the defect can be written there next month.
  3. Mutant (a)'s behavioural half is a tautology: `assert(providerHealthCode(classifyEgressFailure({kind:'http',status:401}).aiCode) === undefined)`
     tests the classifier, not the call path, and stays green with the ternary reintroduced at
     `base_provider.ts:148`. Only the literal-ban architectural spec catches that mutant, and the analysis
     already concedes the ban is a grep.
- **Rebuilds something that ships**: **YES**, and mis-named. The loopback classifier that ships is
  `isLoopbackUrl` (`packages/core/src/utils/url.ts:387`): "True iff `value` is a syntactic loopback URL
  (localhost / 127.0.0.0/8 / ::1 / an IPv4-mapped IPv6 loopback) ... Private (RFC 1918) and cloud-metadata
  ranges stay blocked." It takes a URL string and is a drop-in for `isLoopbackEndpoint`. The "Already ships"
  row instead names `isInternalAddressLiteral` (:275), whose contract is loopback **or private range**
  (docblock :266-268, `INTERNAL_ADDRESS_CODES` at :224-226 holds `url_blocks_loopback` *and*
  `url_blocks_private`). Control grep used: `grep -n "INTERNAL_ADDRESS_CODES|export function .*[Ll]oopback" packages/core/src/utils/url.ts`
  → 224, 275, 387 (control: `isInternalAddressLiteral` → 275, a symbol I knew existed from the analysis).
- **Hardwires something**: minor — the health-code HTTP membership (408/429/5xx in, everything else out) lands
  as branches in the classifier rather than as a named set beside `PROVIDER_HEALTH_CODES`
  (`provider_circuit.ts:206-212`), which is the one place the repo already keeps that vocabulary.
- **Mutant is real**: (b),(c),(d),(e) yes; (a) partly (see above). But **mutant (e) is the inert-guard trap in
  its purest form**: it goes red for `127.0.0.1.attacker.example` under both the correct fix and the proposed
  one, so the suite reads green while `local-only` silently admits every RFC1918 endpoint.
- **Finding**: (i) the residency arm as specified is a **regression**, not a fix — re-point it at
  `isLoopbackUrl`, and add a mutant that asserts `https://10.0.0.5/v1` is NOT loopback under `mode:'local-only'`;
  (ii) the literal ban is unimplementable as stated against six legitimate literals under `providers/`;
  (iii) removing 401/403 from the health path removes the **only** signal a deployment has that an operator
  credential died — the design maps every non-429 4xx to `invalid_request` (400) and proposes no guard, doctor
  check or counter to replace the circuit as the detector, so a rotated key becomes "the tenant's request is
  malformed", forever, silently.

### D1-I3: The probe lease is the circuit's only authority on admission

- **Inexpressibility holds**: **NO**. `ProviderAdmission` is described as "opaque ... carrying `admittedAt` and
  `holdsProbe`", with no brand (`unique symbol` / private class field) named anywhere in the mechanism.
  TypeScript is structural, so `this.#circuit.record({ admittedAt: Date.now(), holdsProbe: true }, outcome)`
  compiles, and "a field the caller cannot forge" is false. Worse, `ProviderCircuitSeam`
  (`provider_circuit.ts:88-93`) is the *injected* dependency every egress path holds (`deps.circuit`,
  `retrieval_service.ts:79`, `embedding_ingestion_service.ts:95`, `StreamProviderCircuit` at
  `stream_extension.ts:64`), so any host or test double supplies its own `admit` return value.
- **Rebuilds something that ships**: no. `scripts/check-ai-invariant-9.mjs` genuinely holds the
  admission-before-spend and one-outcome rules (read at :1-60, `EGRESS_ROLES` at :47-56).
- **Hardwires something**: no; `openMs` double duty is disclosed as Open decision 2.
- **Mutant is real**: (a) and (b) yes, and they are the two the corpus most needs. **The named guard is not**:
  "every `\.record\(` passes an identifier that a `\.admit\(` in the same function assigned" is satisfiable by
  no shipped call site — admit and record are in different functions everywhere:
  `stream_extension.ts:546` (admit) vs `#observe` recording at `:695/:703/:707/:716`;
  `embedding_ingestion_service.ts:141/:249/:340` (admit) vs `:464/:473` (record);
  `retrieval_service.ts:182` vs `:265/:274`. The ticket must be threaded through run state, so the rule as
  worded can only be satisfied by code nobody will write; and `check-ai-invariant-9.mjs` is a line-regex
  scanner over a pinned corpus (`lineOf`, `stripComments`) with no function scoping, so it cannot express
  "same function" at all.
- **Finding**: two. (1) The ticket needs a brand and a statement about the seam's host implementations, or the
  "cannot forge" claim is decoration. (2) The mechanism's claim that "the `?? this.#settings.openMs` dead
  branch becomes live because `nextAdmitAtMs` returns `null` for a closed circuit" is **wrong**: `#refuse` is
  reached only from `admit()` with an entry whose state is `open` or half-open-busy
  (`provider_circuit.ts:309-327`), so `openedAt` is always defined there and `nextAdmitAtMs` never returns
  null in `#refuse`. The branch stays dead — which is what the pack's own panel correction says
  ("unreachable dead code because `#refuse` is only ever entered with `openedAt` defined"). The Location
  coverage row for `provider_circuit.ts:485` repeats the error.

### D1-I4: One way to call a host callback — once, raced, on the request's signal

- **Inexpressibility holds**: partly, and the residue is honestly disclosed. Two gaps the design does not
  disclose: the mechanism names `resolveResidencyPosture` and `enforceChatResidency` but never
  `enforceEmbeddingResidency`, which calls the resolver from four more places
  (`ai_embed_controller.ts:160`, `ai_retrieve_controller.ts:85`, `ai_chat_controller.ts:1511` and `:1734` on
  the RAG paths) plus the two jobs; the compiler will surface them, but "one host answer per request" on the
  chat+RAG path is unbudgeted work the plan does not carry.
- **Rebuilds something that ships**: no — `raceDeadline`/`composeDeadlineSignal` and the
  `policy_engine` promise-memo are correctly identified as reuse. Control grep reproduced:
  `grep -rln "raceDeadline(" packages/ai/src` → exactly the nine files named.
  `onRequestDisconnect` verified at `packages/core/src/utils/signals.ts:45-59`, and `runAiGateChain` does hold
  `ctx` (`gate_chain.ts:281-284`), so the scope is buildable where they say.
- **Hardwires something**: no — `residencyResolverTimeoutMs` as a boot-validated field with a
  `DEFAULT_*`/`MAX_*` pair is the right shape.
- **Mutant is real**: (a),(b),(c) yes. **The guard is vacuous** — this is the strongest of the three inert
  guards. Rule one is "every identifier read off `config.ai` that is typed as a function and invoked must be
  invoked inside `callHostSeam`", and it is called "the strong one ... derived". No hook is read as
  `config.ai.<field>` anywhere in `packages/ai/src`: all 325 `config.ai.` occurrences are message strings
  (control: `grep -rn "config\.ai\." packages/ai/src` → 325 hits, sampled across
  `commands/*`, `compliance/attest.ts`, `validate_config.ts`, every one inside a string literal). The real
  read is `const resolver = ai?.residency` (`residency_gate.ts:89`) off an `AiConfig | undefined` **parameter**,
  and `compliance/posture.ts:22` reads the same field without invoking it. A `.mjs` scanner cannot type
  `ai` without a TS program, so the rule matches nothing and passes green forever. Rule two
  (`new AbortController()` banned in `gateway/ai_*_controller.ts`) does work for
  `ai_chat_controller.ts:1340` / `ai_extract_controller.ts:714`, but the identical dead-signal shape lives
  outside the glob at `reroute_consent.ts:76`, `one_shot.ts:142` and `ai_endpoint_check.ts:46`.
- **Finding**: the guard that carries the invariant's generality is inert as specified; it needs to be a
  type-aware pass (ts-morph / the `tsc` program the repo already runs) keyed on the `AiConfig` hook fields,
  or the invariant reduces to "we changed four call sites".

### D1-I5: A catalog row is keyed on (provider, id) and every field is bounded at admission

- **Inexpressibility holds**: partly, and the analysis says which part — accurate as far as it goes. But the
  statement overclaims: "every value crossing the catalog seam is bounded at admission" is not what the
  mechanism delivers. The named bounds are `MAX_AI_CATALOG_STRING_CHARS` on `id` and `provider`,
  `MAX_AI_CATALOG_CAPABILITIES` on `capabilities.length` and `MAX_AI_CATALOG_FORMATS` on
  `acceptedFormats.length`. The **element strings** stay unbounded: a row with
  `capabilities: ['x'.repeat(50_000_000)]` passes every named bound (array length 1), is copied at
  `model_catalog.ts:279` (`[...row.capabilities]`) and becomes `new Set(entry.capabilities)` per request
  (`model_router.ts:592`) — the exact #147 shape, one field over.
- **Rebuilds something that ships**: no. Verified `clip` at `model_router.ts:786` and zero `clip(` in
  `model_catalog.ts` (control: `grep -n "function clip\|clip(" services/model_router.ts services/model_catalog.ts`
  → 6 hits in the router, 0 in the catalog).
- **Hardwires something**: no.
- **Mutant is real**: yes, both. (a) is the case today's spec structurally cannot make (verified: today's
  duplicate is a same-provider spread), (b) is real. One guard note: "the existing
  `behavior_model_catalog_conformance.spec.ts` ... single-sourced by construction" is not a guard for this
  invariant — conformance calls `admitModelCatalog`, so it inherits whatever bounds exist and cannot detect a
  missing one. The real guards are the two new cases plus the clip spec.
- **Finding**: bound the elements, not just the containers, or restate the invariant as "every field's
  cardinality and every identifier's length is bounded" so the gap is visible in the plan rather than in
  production.

### D1-I6: A criterion returns an Ordering, so no comparator returns NaN

- **Inexpressibility holds**: **NO for the totality half**, yes for the NaN half.
  `AiRouteCriterion` is an **open** union: `'preference' | 'status' | 'context' | 'capabilities' | (string & {})`
  (`packages/ai/src/types/model_catalog.ts:116`). `Record<AiRouteCriterion, {compare, description}>` therefore
  degenerates to an index signature over `string`, and a criterion added to `AI_ROUTE_CRITERIA` (:119) with no
  comparator and no description is **not** a compile error. This is verbatim the "Record whose totality is
  defeated by an index signature" failure mode, at the exact anchor the invariant leans on. Closing the union
  is a public-type break (the `(string & {})` is deliberate: it is what lets a host name a criterion the
  package validates at boot). The NaN half is genuinely inexpressible after `Ordering` — `contextKey(b) - contextKey(a)`
  stops typechecking — and that is the invariant's real content.
  Second, unstated: deleting the `default:` arm (`model_router.ts:713-716`) converts "a criterion this version
  cannot evaluate contributes nothing" into a runtime `TypeError` on the request path
  (`ROUTE_CRITERIA[c].compare` where `c` came from host config). The arm's own comment says it exists because
  "reaching here means a host bypassed validation" — the design removes a defense-in-depth arm on the strength
  of a compile-time totality that (per the paragraph above) does not exist.
- **Rebuilds something that ships**: no. The unconditional `a.index - b.index` tie-break is correctly read
  (`model_router.ts:659`).
- **Hardwires something**: no.
- **Mutant is real**: (a) yes. (b) is a source-text comparison against TSDoc; workable, but it pins the
  `.ts` comment while the artifact a host reads is the generated `.d.ts` and `docs/reference/configuration.md`
  — the "check the SOURCE when the RENDERING is what breaks" shape. Add the docs sentence to the same spec.
- **Finding**: `ROUTE_CRITERIA` must be keyed off the closed `AI_ROUTE_CRITERIA` tuple (e.g.
  `Record<(typeof AI_ROUTE_CRITERIA)[number], …>`) for the compile claim to hold, and the `default:`
  arm must survive as a runtime fallback because the key is host-supplied config.

### D1-I7: A declared bound has a named consumer, or the field does not exist

- **Inexpressibility holds**: the analysis says outright that it does not, and that admission is accurate for
  the first half — grade it clean there. The **second** half is not: "after the change there is no path from
  `resolveModel` to a `''` request body" is claimed as strong, but `resolveModel` is `protected`
  (`base_provider.ts:156`) and `requestBody(request, model)` is `protected abstract` (:275), and the entire
  population #160 describes is a **host subclass** — the one caller that can override either and dial with
  whatever string it likes. The proposed backstop ("no request-body builder in `providers/**` may receive a
  `string` model that is not the return of `resolveModel`") is a grep over this package's two providers; host
  providers are not in `packages/ai/src`.
- **Rebuilds something that ships**: no; `cost_gate.ts:564-570` and
  `openai_compatible_embedding_provider.ts:83-89` are correctly named as the existing refusals.
- **Hardwires something**: no.
- **Mutant is real**: (a) and (b) yes. Note that (a) depends on `select` returning the entry, and **no sibling
  domain proposes that change**: `grep -n "maxOutputTokens\|resolveWorstCase" D5-cost-and-quota.md D13-chat-retrieval.md`
  → 0 hits in both. The cross-domain dependency is flagged but unowned, so the realistic outcome is Open
  decision 4's alternative (delete the sentence from `types/model_catalog.ts:139`, the header at :21-22 and
  `docs/reference/configuration.md:400`). The plan should say which, because "flagged as a cross-domain
  dependency" with nobody on the other side is how a bound stays prose for another year.
- **Finding**: state the empty-model half as *detection for the package's own providers*, not as a closed
  path, since the trigger population is precisely the subclass that can override both hooks.

### D1-I8: Absence is not a channel

- **Inexpressibility holds**: **NO** for the mechanism as named. `isFatalStop` is **not** a total function over
  the union: `packages/ai/src/providers/wire/stop_reason.ts:95-97` is
  `return disposition === 'refused' || disposition === 'unknown'`. Adding `'tool_calls_empty'` compiles
  silently there and classifies as non-fatal by default. The genuine compile gate the analysis never cites is
  `ABORT_REASON_BY_STOP: Record<AiStopDisposition, StreamAbortReason | undefined>`
  (`gateway/stream_extension.ts:221`) — that one does force a decision. Cite it, and convert `isFatalStop` to a
  total record, or the claim is unbacked.
- **Rebuilds something that ships**: no.
- **Hardwires something**: no.
- **Mutant is real**: **NO for the named guard.**
  `tests/@guarantees/security/unit/security_ai_guard_emission_matrix.spec.ts` is
  `const TRIP_MATRIX: Record<AiGuardId, TripRecipe>` (:562) with completeness tests at :1321-1330 asserting
  registry-id coverage — it is total over **guard ids**, not over stop dispositions (control:
  `grep -n "disposition\|AiStopDisposition" ` on that file → one incidental hit at :1160). It stays green with
  `'tool_calls_empty'` unclassified. Inert-guard form: a totality rule over a different union, credited to the
  union it does not cover. The three behavioural mutants (1),(2),(3) are real.
- **Finding**: three. (1) The "Additive or breaking" claim is factually wrong — `AiStopDisposition` **is**
  public: `packages/ai/src/index.ts:208` re-exports it and it reaches hosts through
  `StreamFragment.stopReason` (`types/ai_provider_contract.ts:170`), so adding a member is a public-surface
  change that also moves the api-extractor golden. (2) The fail posture ("recorded for chat, FATAL for
  extraction", Open decision 5) is not expressible by the named seam: `isFatalStop` has exactly one consumer,
  the shared spine at `stream_extension.ts:844`, and returns one verdict per disposition for both surfaces;
  the design proposes no surface parameter. (3) The named guard is inert, per above.

## Coverage quality audit

Not re-counted (the table is machine-checked). Judged on whether the row's invariant addresses the confirmed
framing:

- **`openai_compatible_embedding_provider.ts:79` → D1-I2 ("legibility only")** — nominal on the larger risk.
  The confirmed framing (#158) is about legibility and the panel is right that the circuit is not mis-fed, so
  the row is correct *as filed*; but this is the one place in the domain where an unbounded whole-body
  accumulation survives every invariant, and the row's "legibility only" note actively closes the question.
- **`residency_gate.ts:113` → D1-I2** — nominal until the mechanism is re-pointed. The invariant that covers
  it proposes a classifier that answers a broader question than the one being asked (see I2).
- **`provider_circuit.ts:485` → D1-I3** — the row's stated reason ("the `?? openMs` becomes live again") is
  false; the location is still covered, by `retryAfterSeconds()`/`snapshot()` reading `nextAdmitAtMs`, but the
  justification printed in the table is not one the reader can rely on.
- **`types/model_catalog.ts:139` and `:140` → D1-I7** — covered by an invariant whose own honesty bound calls
  it detection, not prevention, and whose one enforcing change (carry the entry out of `select`) is owned by no
  domain (verified against D5 and D13). Realistically these two rows resolve to a documentation deletion.
- **`model_router.ts:567` and `:621` → D1-I8** — covered as observability via a doctor check plus a counter.
  Defensible (`ai_guard_registry.ts:789` refused a per-request guard), but the confirmed framing is that the
  countdown the docblocks promise does not exist; a doctor check is a different channel from the one
  `model_router.ts:614-617` and `types/model_catalog.ts:151-157` advertise, and the analysis does not say those
  two sentences will be rewritten. Half-covered unless the prose moves with the mechanism.
- **`openai_sse.ts:139` and `anthropic_sse.ts:153` → D1-I1** — genuinely covered by the accumulator type
  change (this is the strongest coupling in the domain).

## What the analysis MISSED

1. **`gateway/tool_loop.ts:223` — `assistantText += fragment.data`.** The panel named it explicitly under #154
   as the third instance of the same unbounded-accumulation shape. No invariant in this analysis covers it
   (I1 is scoped to `providers/**`) and **no sibling domain covers it either**: `grep -rln "assistantText\|tool_loop.ts:223"`
   across all thirteen `design-analysis/*.md` → 0 hits. D2 proposes fixing `output_gate.ts:37` and capping the
   `calls` array at `tool_loop.ts:217`; the text accumulator is nobody's. After I1 it is bounded per response
   but multiplied by the round ceiling, which is a number nobody chose.
2. **safeFetch's buffered path has no byte cap at all** (`packages/core/src/utils/safe_fetch.ts:624-634`). It is
   the shared root under both #174 (streaming) and #158 (buffered), it is core code the AI package cannot fix
   from `providers/**`, and no invariant here or in the "Already ships" table mentions it. If the rebuild wants
   "every provider byte is bounded" to be true rather than aspirational, an `opts.maxBytes` on safeFetch is the
   one change that makes both halves structural.
3. **The health-code decision outside `providers/`.** `providerHealthCode` is consumed at
   `stream_extension.ts:905/916`, `retrieval_service.ts:270` and `embedding_ingestion_service.ts:469`, each
   mapping an *unclassified* throw to `'provider_unavailable'`. I2's jurisdiction stops before all three, so
   "a failure crossing the egress boundary is named by one total classifier" is true only of the boundary the
   invariant chose to draw.
4. **False "Already ships" row.** The loopback classifier row names `isInternalAddressLiteral`
   (`packages/core/src/utils/url.ts:275`, "loopback **or a private range**") when the shipped control for this
   exact question is `isLoopbackUrl` (:387, private ranges deliberately excluded, DNS-rebinding note in its
   docblock). The row's diagnosis ("residency re-derives a paraphrase") is right; the replacement it names is
   a widening.
5. **`AiStopDisposition` is public** (`index.ts:208`), contradicting I8's breaking-change assessment. Any
   member added to it moves the api-extractor golden and can break a host that switches exhaustively — which
   the repo's own release process treats as a gated change.
6. **A dead operator credential loses its only detector.** #153/#161 are real, and I2's fix is right in
   direction, but by removing 401/403 from the health set the design deletes the sole mechanism that today
   surfaces "the key stopped working" (the circuit opening) and puts nothing in its place: no guard id, no
   doctor check in `ai_endpoint_check.ts` (whose `unauthorized` probe reason already exists at
   `base_provider.ts:258-261` and is *not* consumed as an issue by any of the branches at :126/:142/:168), no
   counter. That belongs in the same wave as the reclassification, not after it.

## What I did not verify

I read the analysis, the input pack, and the following at HEAD `e861abd`, all by direct source read:
`packages/ai/src/providers/base_provider.ts`, `providers/wire/stop_reason.ts`, `providers/wire/sse_frames.ts`
(signature only), `providers/claude_provider.ts` / `openai_compatible_provider.ts` (`parseBody` only),
`services/provider_circuit.ts` (admit/record/#refuse/#retryAfterMs/#stateOf/seam), `services/residency_gate.ts`,
`services/model_catalog.ts:185-300`, `services/model_router.ts:625-720`, `services/ai_endpoint_check.ts:144-175`,
`gateway/gate_chain.ts` (order + `runAiGateChain`), `gateway/tool_loop.ts:215-232`,
`packages/core/src/utils/safe_fetch.ts` (buffered/streaming branches, taxonomy, `isPinRefusal`),
`packages/core/src/utils/url.ts:220-400`, `packages/core/src/utils/signals.ts:40-60`,
`scripts/check-ai-invariant-9.mjs` (first 60 lines + rule constants),
`scripts/check-safe-fetch-classification.mjs` (docblock),
`tests/@architecture/boundaries/ai_pin_refusal_is_not_a_class_check.spec.ts:30-90`,
`tests/@guarantees/resilience/unit/resilience_provider_circuit_state_machine.spec.ts:130-180`, and
`tests/@guarantees/security/unit/security_ai_guard_emission_matrix.spec.ts` (structure and completeness tests).

I did **not** run any suite, any gate, `npm run check`, or `tsc`. Every claim above that a mutant stays green,
that a guard is vacuous, or that a `Record` fails to enforce totality is a reading of the source plus the
TypeScript rules for open unions and structural typing — not an executed mutant. The three I would execute
first, because they are each one command and each carries a design decision: (1) `Record<AiRouteCriterion, X>`
accepting a partial literal (a five-line `tsc` scratch file); (2) `record({admittedAt, holdsProbe}, outcome)`
compiling against a structurally-typed ticket; (3) `grep -c "config\.ai\.[a-z]*(" packages/ai/src` returning
zero, which is the whole of my I4 guard objection.
