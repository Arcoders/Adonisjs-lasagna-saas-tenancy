# D13-chat-retrieval (final)

## Headline

The diagnosis survived; nine of ten mechanisms were rebuilt. The largest change is D13-I1:
the review is right that a `DialReceipt` local assigned by convention after the dial does
not make an ordering inexpressible — but its prescribed cure (adopt
`embedding_ingestion_service.ts:412`'s `reportTokens` callback) is the exact pattern that
carries the identical defect twenty-two lines later at `:434`, so I rebut the cure and take
the finding: the settle now reads a ledger the dial itself wrote, and `settleBoth()` takes
**no token parameter at all**, so there is no number for an ordering to starve. Three guards
the first design named are deleted rather than reworded, because each went red on correct
code: the "one `AI_SEMANTIC_CACHE_MISS_METRIC` emission site" rule (`miss` is a closure with
five call sites), the package-wide `ctx.response.status(...).send({error})` rule (nine
legitimate sites), and the claim that `behavior_ai_metric_families.spec.ts` fails an
unregistered metric (it pins the opposite at `:121-125`). Two cross-domain corrections
landed from reading the siblings: D5-final took `retrieval_service.ts:184` into its own wave
and made `settleTokens` the sole token settle, which reverses my fix-order row and forces my
ledger to settle *through* D5's mint; and D6-final's `auditText` minter forces my client
bound to be a differently-named brand (`clientText`) placed at the parser, not the writer.

## Findings ledger

| # | Reviewer finding (short) | Accepted / Rebutted | What changed, or the evidence that refutes it |
|---|---|---|---|
| F1 | I1: "exactly one `AI_SEMANTIC_CACHE_MISS_METRIC` emission site" is unshippable; its own guard goes red on the correct post-fix code | **Accepted** | Verified: `:1721` is the body of the `miss` closure defined at `:1720-1722` and called from five early returns (`:1743`, `:1758`, `:1777`, `:1782`, plus the `retrieval === undefined` arm), and `:519` must survive to report the exact tier. The sentence and its grep are **deleted**. The replacement (D13-I3) moves the emission out of `#nearReplay` entirely — the method returns a `SemanticCacheOutcome` as data — so "one call site of `reportSemanticCacheOutcome(`" is a rule that is green on the correct fix. |
| F2 | I1 mutant (a) is inert: under the fix `#nearReplay` is never called on a no-retrieval deployment, so the re-planted branch is dead code | **Accepted** | The faithful mutant the review names is now the stated one: re-derive the tier predicate at the call site (restore `if (sharedScope !== null && opMac !== null && askText !== null && probeBucket !== null)` in place of `switch (plan.kind)`). The dead-branch mutant is withdrawn. |
| F3 | The named vehicle at `behavior_chat_semantic_near_hit.spec.ts:225-264` builds its controller by hand with no `emitMetric` dep, so there is no `metrics` array to filter | **Accepted** | Verified at `:232-259`. D13-I3's guard is stated as a **rebuilt** double (the hand-built controller gains an `emitMetric` collector), not a one-line extension, and that re-plumbing is named as part of the deliverable. |
| F4 | I1's domain rule ("`AiConfig` members whose declared type mentions `HttpContext`") returns exactly ONE member and misses `redactOutput`; nested config interfaces are invisible; `interfaceKeys` returns names only, so this is a new parser | **Accepted** | Verified: `redactOutput?: RedactOutput` at `define_config.ts:1736` names an alias; `classifier` (`:1361`), `retrievalFilter` (`:257`), `resolveTools` (`:1480`), `authorizeTool` (`:1482`) are members of nested interfaces; `resolvePrincipal` (`:1595`) is the only literal match. `interfaceKeys` (`ai_semantic_cache_sharing_total.spec.ts:64-91`) confirmed to return names only. D13-I4 replaces the rule with a closed `as const` array keyed by `Record`, plus a **new** `npm run check` parser doing one-hop alias resolution and a transitive walk — named as a new parser, not as "the same technique". |
| F5 | I2: the ordering is not inexpressible-by-type; `receipt = {...}` moved below `await use(embedded)` reproduces #38/#57 and type-checks. "Moving is not deleting" | **Accepted** | This is the strongest finding in the review and it is correct. D13-I1's mechanism no longer holds a receipt in `#metered` at all. |
| F6 | I2's architectural grep is unshippable: `quota.settle(` / `settleAndRelease(` appear at eight other legitimate sites; file-scoped it says nothing | **Accepted** | Re-ran it: 15 hits, of which `cost_gate.ts:243/749/758`, `stream_extension.ts:490/641/789/933/936`, `embedding_ingestion_service.ts:221/385/435`, `retrieval_service.ts:234/246` plus two unrelated action-ledger calls (`ai_extract_controller.ts:1583`, `tool_executor.ts:351`). The grep is deleted. The replacement rides **D5-I9's** already-designed `settleTokens` choke and **the existing `check-ai-invariant-9.mjs` closed egress set**, not a new package-wide rule. |
| F7 | I2 rebuilds nothing but should: `embedding_ingestion_service.ts:412`'s `reportTokens` callback is the shape I2 needs and does not adopt | **Rebutted** | The callback shape is not the mechanism, and the review's own MISSED-1 proves it: `#embedStoreSettle` **takes `reportTokens` and still has the defect**, because it calls it at `:434`, after `quota.getLimit` (`:429`) and `store.insert` (`:430`). Prescribing `:412` as the cure prescribes the disease. What matters is not that a callback exists but that it is invoked by the function that OWNS the dial, with no statement between the provider returning and the report. So the design changed in the direction the finding pushed and past its prescription: the report moves *inside* `dialEmbedding`, and `settleBoth()` loses its token parameter so there is no value left to copy, late or early. |
| F8 | I2's mutant vehicle builds its service with `aiConfig: undefined` (`:80`), so `cost` is `null` and `settleAndRelease` is never called; the currency half has nowhere to land | **Accepted** | The rebuilt `resilience_vector_store_outage_during_retrieval.spec.ts` case is stated as requiring a real `aiConfig` with a priced model, so both rails are observable. Named as a fixture change, not an assertion addition. |
| F9 | I2 secondary: moving `quota.settle` into the `finally` makes a throwing settle REPLACE the in-flight store error; `release` carries `.catch(() => {})` and `settle` does not | **Accepted** | Verified at `retrieval_service.ts:245-246`. `ledger.settleBoth()` is internally `.catch()`-wrapped on both rails and can never replace the exception in flight; that is written into D13-I1's fail posture and is one of its mutants. |
| F10 | I3: a bare `body.model as AuditText` defeats the brand and `packages/ai` inherits no cast ban (core's is a comment in `sdk/brands.ts:12-14`) | **Accepted** | Verified: `unique symbol` has 3 hits, all in `packages/core/src/sdk/`. D13-I5 now ships the cast rule as a rule, and shares D6-I5's `check-ai-invariant-16.mjs` rather than authoring a second script. |
| F11 / M2 | A fourth unbounded parser at `ai_extract_controller.ts:1991`; `requestedModel` (`:424`) reaches `AiExtractionAuditEvent.model` (`:392`) | **Accepted** | Verified byte-identical at `:1991`: `typeof body.model !== 'string' \|\| body.model.length === 0`. Four parsers, four endpoints in the mutant. |
| F12 | I3 hardwires self-contradictorily: relocating `MAX_MODEL_VERSION_CHARS = 128` under a "same value as the column" pin rule breaks that rule (`model_version` is varchar(255)), and the two are opposite bound classes (drop vs refuse) | **Accepted** | Verified: `0004_add_ai_audit_v2_columns.stub:35` is `table.string('model_version')`; `stop_reason.ts:118-128` says "out of bounds means dropped, never truncated". The relocation is **withdrawn entirely**. `MAX_MODEL_VERSION_CHARS` stays where it is, as a provider-text drop bound, and D13-I5 is scoped to CLIENT text only. |
| F13 | The width script parses `0001` only; audit string columns live across three stubs, so a later migration's width is invisible | **Accepted** | Verified: `0001` (`op`, `outcome`, `reason`, `provider`, `model`), `0004:35` (`model_version`), `0006:32` (`derivation`, a `table.text`). The script now walks **every** file in `stubs/migrations/` and builds the effective declaration per column from the last stub that declares it. |
| F14 | The statement names `sourceHash` loudest and it is `specificType('source_hash','char(64)')`, invisible to the regex — and it is package-computed SHA-256, never client text | **Accepted** | Verified at `0001:32`. `sourceHash`, `reason` and `provider` are removed from the statement; they are package-generated. The bounded set is the client-supplied `model`, and the script hard-fails if a listed column is declared `text` or `specificType` (a width it cannot know). |
| F15 / M4 | The "D6-I5 covers this from the other side" cross-reference is wrong: D6-I5 is numeric normalization and chooses truncate-and-persist | **Accepted** | Read `D6-audit-chain-final.md:373-444`: the five minters are `auditText`, `auditInt`, `auditNullableInt`, `auditBool`, `auditInstant`, fail posture "fail-open on the value (truncate and persist)". The cross-reference is deleted, and replaced by a real constraint in the opposite direction: D6 owns the name `auditText`, so this brand is `ClientText` / `clientText()` and lives at the parser. |
| F16 | I4's Guard rule goes red on nine existing correct sites; only the narrower in-file rule is shippable | **Accepted, and made stronger than the narrow rule** | Re-ran it: 21 `response.status(` hits in `src/gateway/`, of which `ai_budget_controller.ts:50`, `ai_companion_controller.ts:324/349/460`, `ai_embed_controller.ts:305/313/324/328` are refusal renders outside chat. The package-wide rule is **deleted**. The replacement is not the review's narrow "no `catch` that calls status" but a stronger, still-shippable one: `ai_chat_controller.ts` must contain **zero** `ctx.response.status(` — verified achievable, because chat has exactly two such calls (`:1071`, `:1653`) and both are refusal renders that move to the terminus. |
| F17 | The terminus is catch-based, and chat already refuses by RETURNING at `:1071` with a `settled` row the terminus's row (`estimatedCostMicros: null`) cannot produce | **Accepted** | Verified at `:1062-1080`. `renderAiRefusal(ctx, error, attribution)` takes the attribution as a parameter, so the step-7 arm passes its settled figures and the catch passes the narrowed-so-far record. One renderer, two attributions. The zero-`status(` rule is what makes a future returning step visible. |
| F18 | "ten hand-written sites" precedes a list of eleven | **Accepted** | Verified: eleven `#failChatPreflight` call sites (`:476, 569, 598, 612, 629, 671, 689, 785, 824, 873, 911`). Corrected everywhere; the count is load-bearing because deleting the symbol is the forcing function. |
| F19 | I5: `reached` is the last COMPLETED stage, strictly coarser than the docblock's promise; a throw on document 13 of 25 inside the unguarded intent loop (`:180-197`) leaves `didReach('intent')` false, one failure row, and twelve orphaned intent rows | **Accepted, and it kills the mechanism** | Verified at `ai_embed_controller.ts:173-197`. `didReach` and the whole `reached` ordinal idea are **deleted**. D13-I7 is now Open-decision-5's mechanism promoted to the invariant: the runner loops `auditFailureFor` once per intent it actually opened. The docblock at `:255-257` stops being R11 instead of being reached from a new direction. |
| F20 | I6: "the union makes a consumer that ignores the overflow case a compile error" is false; TypeScript does not enforce exhaustiveness outside a `never` check | **Accepted** | The claim is withdrawn. The union is kept only for what it does buy, stated in those terms: `frames` is reachable only after narrowing to the `complete` arm. |
| F21 | `onOverflow` proposed as optional restores the exact silence being closed; required costs nothing | **Accepted** | `onOverflow` is required — the catalogue's "a field required at construction", and the one genuinely compile-forced piece of that invariant. |
| F22 / M3 | The Guard claim is false and backwards: `behavior_ai_metric_families.spec.ts` asserts produced ⊆ declared (`:201-207`) and PINS an unmapped name as supported (`:121-125`) | **Accepted** | Verified by reading both, in full. Nothing today goes red for an emitted metric with no family entry. Reported as an inert-guard finding in D13-I8's Guard section, and closed by a new rail: `scripts/check-ai-metric-registered.mjs`, the missing ⊇ direction. |
| F23 | I7's ceiling half rests on a half-quotation: `constants.ts:679-680` reads "Hard cap … **Tunable via `config.ai.retrieval.maxLimit`**", and `AI_SOURCE_MAX_CHARS:674` shows the file's convention for a real hard bound ("Not host-tunable") | **Accepted** | Read `constants.ts:660-695` directly; the second sentence is there and `AI_SOURCE_MAX_CHARS` is five lines up saying "Not host-tunable." **Withdrawn**: the R4 verdict on `MAX_RETRIEVAL_LIMIT`, the third `Math.min` term, `assertBoundedInteger(maxLimit, MAX_RETRIEVAL_LIMIT)`, the clause "no configured limit sits outside the constant that documents itself as its ceiling" from the title, and the coverage row's "a host setting `maxLimit: 5000` is unbounded today". |
| F24 | "The runtime clamp is additive" is false, and the document deferred the only signal an operator would get | **Accepted** | With the third term gone the clamp can only lower a number *within the operator's own declared cap*, but it still changes behaviour for exactly the misconfigured host, silently. The staging is rewritten: the clamp ships **with** a boot `warn` and the doctor row in the same change, and only the `fail()` waits for the breaking window. The signal is no longer the deferred half. |
| F25 | I7's residue grep needs scoping: `defaultLimit`/`maxLimit` are also `AIRetrievalConfig` field names and appear in docs and specs | **Accepted** | The scan is scoped to `packages/ai/src/gateway/`, where the two read sites are (`ai_retrieve_controller.ts:207-208`, `ai_chat_controller.ts:1980-1981`), so `define_config.ts`, `validate_config.ts`, docs and specs are out of range by construction. |
| F26 | I8: the quoted docblock argues for a fail-closed READ (the `#run` wrapper at `:490-497`), not the comparison at `:501`; `#isTombstoned` reads bare, so extracting the comparison leaves the read posture behind | **Rebutted in part, and the design changed** | The memory site's read IS fail-closed today, and not by accident: `append`'s outer `catch` does not persist, and the comment at `conversation_memory_service.ts:288-290` says so in those words ("A tombstone read error falls through to the outer catch, which does NOT persist (privacy-safe)"). The reviewer read `#isTombstoned` in isolation and did not read its caller. But the structural half of the objection is right — the posture is a property of a `try` block at each call site, which is the same sentence `gate_chain.ts` uses about the bug it exists to fix — so the extraction now carries the READ as well: `readErasureMarks()` performs the read under the fail-closed policy and mints the branded `ErasureMarks`, and `blocksWrite()` is the only consumer. That is the change the finding earns, arrived at without accepting its premise. |
| F27 | I8: "absence is `null`, never `0`" closes nothing reachable — `Math.max(0,0) > turnStartedAt` is false for any `Date.now()` stamp and stays false under `>=`; the reachable defect is the tie alone | **Rebutted in part** | Accepted for **absence**: correct, and the clause and its share of the R6 "three times" verdict are withdrawn. Rebutted for **malformed**: `toMillis` (`:456-460`) returns 0 for a present-but-unparseable mark as well as for an absent one, so a corrupted tombstone reads as "no erasure" and the write proceeds — reachable, wrong, and untouched by the tie fix. The companion twin fails open the same way (`Number.isSafeInteger(at) && …` at `:501`). The statement now models three members — `absent` / `at(ms)` / `unreadable` — with the tie AND the unreadable case both dropping. |
| M1 | `embedding_ingestion_service.ts:434` is the same settle-ordering defect at a second site with a bigger blast radius; not in the pack, not named by D5 | **Accepted, and extended** | Verified: `#embedStoreSettle` dials at `:414`, `quota.getLimit` at `:429`, `store.insert` at `:430`, `reportTokens(result.tokens)` at `:434`. The review names one caller; there are **two** — the inline `ingest` path (report into `:195`, settled in the `finally` at `:220-221`) and the offload worker path `runOffloaded` (report into `:338`, settled at `:385`). D13-I1 closes all three regions with one ledger, and the extra caller is stated in its altitude argument. |
| M5 | `retrieval_service.ts:184` is handed back and forth and lands in nobody's Mechanism; D5-I3's inexpressibility argument is false while it stands | **Accepted, and resolved by reading D5-final** | `D5-cost-and-quota-final.md:39, 88, 180, 197` show D5 accepted the same finding and **routed `:184` in its own wave**, precisely because "a scan that gives 'zero read sites' its teeth is only decidable once it needs no exemption". D13 no longer claims the site, and the fix-order row that said D13-I2's receipt must precede D5-I3 is **reversed**: D5-I3 and D5-I9 land first, and D13-I1's ledger settles through D5-I9's `settleTokens`. |
| M6 | Anchor slips: `AI_MEMORY_UNDECRYPTABLE_METRIC` is at `conversation_memory_service.ts:261`, not `:316` (`:316` is `AI_MEMORY_PERSIST_FAILED_METRIC`); `shareableEntry` is at `semantic_cache.ts:176` | **Accepted** | Corrected. Both anchors were in the "Already ships" table, which is retired in this pass; the corrected anchors are carried in D13-I8 and in the Honesty bound. |

## Invariants

### D13-I1: The embedding dial records its own tokens, and the settle has no token parameter to be given the wrong number

- **Statement**: `packages/ai/src/services/embed_dial.ts` exports `dialEmbedding(deps, request,
  signal, ledger)`, the only code in `packages/ai/src` that calls `provider.embed(`. It calls
  `ledger.observed(result)` between the provider returning and its own `return`, with no
  statement in between. `TokenLedger` is minted only by `openTokenLedger(quota, cost,
  reservation)`; its sole reader is `settleBoth()`, **which takes no arguments**. No
  `embeddedTokens` local exists in `packages/ai/src`.
- **Altitude argument**: This is #38/#57 and the review's MISSED-1 as one decision, across
  three control-flow regions rather than the pack's one. The defect is not "line 233 is below
  line 232"; it is that a number observed in one scope is copied into another scope by a
  convention, and there are three such copies today — `retrieval_service.ts:233` into the
  `finally` at `:246`, `embedding_ingestion_service.ts:434` into `ingest`'s `finally` at
  `:221`, and the same `:434` into `runOffloaded`'s `finally` at `:385` (the second caller the
  review did not name). Hoisting three assignments leaves the copy, and the copy is the bug.
  Deleting the parameter deletes the class.
- **Mechanism** (**a sole constructor plus a source scan**): `openTokenLedger` is the sole
  mint; the ledger is the carrier and is branded with a module-private `unique symbol`, so a
  literal `{ observed(){}, settleBoth(){} }` is not assignable at a call site. The scan is an
  extension of the **existing** `scripts/check-ai-invariant-9.mjs`, not a new script: its
  `EGRESS_ROLES` map (`:47-54`) already declares the closed set of modules allowed to hold a
  provider dial, so `embed_dial.ts` is added with role `admits` and `RETRIEVAL` / `INGESTION`
  lose it — a module that re-acquires a `provider.embed(` is red by a guard that already runs
  in `npm run check` and already has a self-test. Two rules are added to it: (a) inside
  `embed_dial.ts`, the statement immediately following the assignment from `provider.embed(`
  must be `ledger.observed(`; (b) `settleAndRelease(` and a token `quota.settle(` may appear
  only inside `embed_dial.ts`'s ledger and D5-I9's `money.ts` (see Fix-order).
- **Why the pattern becomes inexpressible**: The provider's token count never exists as a
  value outside the ledger, so there is no assignment whose position can be wrong and no
  argument that can be stale. `cost?.settleAndRelease(embeddedTokens)` does not compile,
  because `settleBoth()` has no parameter and `embeddedTokens` has no declaration. **Honest
  weak mechanism, stated plainly: rule (a) is an adjacency rule over source text, not a
  type.** What it buys is that the one line that could still be moved — `ledger.observed(...)`
  inside `dialEmbedding` — cannot be moved without a red build, and it lives in a six-line
  function with nothing after it to move past. What it does not buy is protection from a
  refactor that wraps the dial in a local helper inside the same file; that is in
  Known-uncaught.
- **Fail posture**: Fail-closed on recording. A ledger that was never `observed` settles the
  honest zero, which is correct because no dial happened; a ledger that was `observed` cannot
  settle anything but the provider's number. `settleBoth()` wraps **both** rails in `.catch()`
  — this is F9's finding: today `release` carries `.catch(() => {})` at `retrieval_service.ts:245`
  and `settleAndRelease` at `:246` does not, so a throwing settle inside a `finally` replaces
  the store error that is the actual diagnosis.
- **Mutant test**: *Positive A*: delete the `ledger.observed(result)` line inside
  `dialEmbedding`. The rebuilt
  `resilience_vector_store_outage_during_retrieval.spec.ts:110-132` case — rebuilt because its
  fixture passes `aiConfig: undefined` at `:80`, so `cost` is `null` and the currency rail is
  unobservable (F8) — must go red on both rails: `quota.settle` called with the embed's
  reported tokens AND `settleAndRelease` metering the input-token component. Today that spec
  plants exactly this failure and asserts only `ai_retrieval_errors === 1` and
  `tenantHoldCount === 0`, both true with the defect. *Positive B*: move `ledger.observed(...)`
  one statement later inside `dialEmbedding`; `check-ai-invariant-9` rule (a) must name the
  line. *Positive C*: re-introduce `let embeddedTokens = 0` and
  `await cost?.settleAndRelease(embeddedTokens)` at `embedding_ingestion_service.ts:385`; rule
  (b) must name it. *Positive D*: make the ingestion path's post-dial work throw between
  `store.insert` and the settle — `behavior_embedding_ingestion.spec.ts` gains a case
  asserting the token rail settled the provider's number, red before the fix.
  **Null mutant**: rename `ledger` to `tokenBook` throughout, reflow `dialEmbedding(`'s
  argument object across three lines, and add the comment
  `// embeddedTokens used to be assigned here`. `check-ai-invariant-9` must stay silent
  (it blanks comments before matching) and all four specs must stay green.
- **Guard**: `scripts/check-ai-invariant-9.mjs` (extended, with its existing `--self-test`
  extended in the same commit), the rebuilt resilience spec, the new ingestion settle spec.
  **Report of an inert guard (verified by reading, not by running)**:
  `resilience_vector_store_outage_during_retrieval.spec.ts:110-132` constructs the exact
  post-dial failure of the highest-severity finding in this pack and asserts termination
  (`ai_retrieval_errors === 1`) and hold release (`tenantHoldCount === 0`), both of which are
  true WITH the defect. It is an assertion on termination where the property is an outcome.
- **Additive or breaking**: Additive at the public surface. Breaking for two private methods
  (`retrieval_service.ts#embedObserved`, `embedding_ingestion_service.ts#embedObserved`), which
  are deleted into the shared dial, and for `#embedStoreSettle`'s `reportTokens` parameter,
  which is deleted. The narrow circuit attribution those two methods carry
  (`retrieval_service.ts:257-289`: a store failure must not open the provider's circuit) moves
  verbatim into `dialEmbedding` and is why the receipt can exist at all.
- **Closes**: packages/ai/src/services/retrieval_service.ts:233

### D13-I2: "No provider was dialed" is a member of the result type, so a reader must say which case it is looking at

- **Statement**: `RetrievalResult` is a discriminated union —
  `{ readonly dialed: false; readonly matches: readonly [] } | { readonly dialed: true;
  readonly matches: VectorMatch[]; readonly model: string; readonly tokens: number }`. The
  `model` and `tokens` fields do not exist on the un-narrowed type. The zero-source ACL
  short-circuit at `retrieval_service.ts:128` returns the `dialed: false` member; both audit
  writers narrow and write `model: null` on that arm.
- **Altitude argument**: Two findings (#49, #60) and one decision. The per-site fix is
  `model: ''`, which the review's impact lens itself calls the defensible minimum and which
  leaves `''` spanning "the client named no model" and "no provider ran" — R6 preserved in a
  narrower costume. A nullable `string | null` is barely better: it makes `model: request.model
  ?? null` the obvious next line. Removing the field from the un-dialed arm is what makes the
  question unavoidable at both readers.
- **Mechanism** (**renaming the symbol**): removing `model` and `tokens` from one arm of the
  union means every existing `.model` / `.tokens` read on a `RetrievalResult` fails to resolve
  until it narrows. That is exactly the catalogue's rename effect — "every existing call site
  fails to resolve" — reached by deleting a member rather than by changing a name. Both
  in-package readers are named: `ai_retrieve_controller.ts:122` and
  `ai_chat_controller.ts:1583`.
- **Why the pattern becomes inexpressible**: `model: result.model` does not compile on the
  union, so no path can write a client-typed string or an `''` into a column documented as
  provider-reported without first deciding which case it is in. What this does **not** force,
  and I will not claim it does: that the narrowed branch writes the RIGHT value —
  `case false: return { model: request.model ?? '' }` still typechecks inside the branch. That
  half is held by the mutant spec below, not by the type. It is the "a brand forces a SHAPE,
  never a BEHAVIOUR" lesson applied to a union.
- **Fail posture**: Fail-closed on the record. `null` is the unreconcilable value: the column
  is already nullable and `AiGatewayAuditEvent`'s own docblock (`audit_seam.ts:75-78`) states
  the doctrine — "null means 'not metered', zero means 'metered, at nothing'". `''` and `0`
  silently reconcile as facts; `null` cannot.
- **Mutant test**: *Positive*: restore `return { matches: [], model: request.model ?? '',
  tokens: 0 }` behind a cast. A new
  `security_retrieval_zero_source_row.spec.ts` posting `/ai/retrieve` with a
  `retrievalFilter` resolving `{ kind: 'sources', sources: [] }` and `model:
  'text-embedding-3-large'`, asserting the `completed` row's `model` is `null` and the chat
  RAG path's row is `null` too, must go red. No such spec exists at `e861abd`.
  **Null mutant**: rename the union's discriminant local in the retrieve controller from
  `result` to `retrieved`, reorder the two arms of the `if`, and add a comment
  `// this used to return request.model ?? ''`. Nothing may go red.
- **Guard**: the new spec; `security_audit_seam_retrieval_non_pii_fields.spec.ts` continues to
  pin the field SET and is unaffected.
- **Additive or breaking**: BREAKING for a host reading `.model` off a returned
  `RetrievalResult`. What it buys that additive cannot: the type today has no way to say
  "nothing ran", so every additive form (a sentinel, a sibling boolean) is a second field
  spanning the same domain, which is R6 by construction. Both in-package consumers write to a
  column that is already nullable, so the migration is a type change with no data change.
- **Closes**: packages/ai/src/services/retrieval_service.ts:128

### D13-I3: One value decides which semantic-cache tier owns the verdict, and the verdict is reported by one module

- **Statement**: `planSemanticCache(input): SemanticCachePlan` in
  `packages/ai/src/gateway/semantic_cache.ts` is the sole mint of a branded discriminated
  plan — `{ kind: 'off'; reason: SemanticCacheRefusal } | { kind: 'exact'; sharedScope; opMac }
  | { kind: 'exact+similarity'; sharedScope; opMac; askText; bucket; ceiling; retrieval:
  RetrievalService }`. `#nearReplay` emits no metric; it returns a `SemanticCacheOutcome`.
  `reportSemanticCacheOutcome(plan, outcome)` in
  `packages/ai/src/gateway/semantic_cache_report.ts` is the only code in `packages/ai/src`
  naming `AI_SEMANTIC_CACHE_HIT_METRIC`, `AI_SEMANTIC_CACHE_NEAR_HIT_METRIC` or
  `AI_SEMANTIC_CACHE_MISS_METRIC`, and it has one call site in `src/gateway/`.
- **Altitude argument**: Three locations (`:517`, `:518`, `:740`) are one bug counted three
  times: two sites independently deciding "will the similarity tier run". Today the controller
  carries seven locals that are fragments of one decision — `sharing`, `opMac`, `sharedScope`,
  `similarityCeiling`, `askText`, `probeBucket`, `willTrySimilarity` — recombined at each use,
  and the recombination at `:740` is a different predicate from the one at `:517`. One value
  replaces all seven. The `exact+similarity` member carries the non-optional `retrieval` seam,
  so `#nearReplay`'s `retrieval === undefined` branch is deleted by the compiler rather than
  guarded.
- **Mechanism** (**a sole constructor plus a source scan**): `planSemanticCache` is the mint,
  branded with a module-private `unique symbol` so `{ kind: 'exact' }` written at a call site
  is not a plan. `scripts/check-ai-semantic-cache-report.mjs` in `npm run check` asserts (a)
  the three metric constants are imported by exactly `semantic_cache_report.ts` and
  `isthmus/ai_metric_counters.ts`, (b) `reportSemanticCacheOutcome(` has exactly one call site
  in `src/gateway/`, with the anti-inert clause that **zero** call sites is a failure. The
  first design's rule — "`AI_SEMANTIC_CACHE_MISS_METRIC` occurs once in `src/`" — is deleted,
  not reworded: `miss` at `ai_chat_controller.ts:1720-1722` is a closure with five call sites
  and `:519` must survive, so that rule went red on the correct fix (F1).
- **Why the pattern becomes inexpressible**: the two-predicate disagreement is genuinely gone,
  by type: there is one discriminant and the call site `switch`es on it, so there is no second
  condition to fall out of step. **Honest weak mechanism for the exactly-once half, stated
  plainly: it is a source scan, not a type.** `this.deps.emitMetric` remains reachable from
  anywhere in the controller class, and nothing in TypeScript stops a second
  `reportSemanticCacheOutcome(plan, 'miss')`. What the scan buys is that the second call is a
  red build and that no other module can emit the series at all.
- **Fail posture**: Exactly-once, which is a partition property rather than a fail posture.
  The `off` arm still reports nothing, because a request that is not eligible is not in the
  denominator.
- **Mutant test**: *Positive*: the faithful mutant the review named (F2) — re-derive the tier
  predicate at the call site, restoring `if (sharedScope !== null && opMac !== null && askText
  !== null && probeBucket !== null)` in place of `switch (plan.kind)`, so the exact tier and
  the similarity tier disagree again. The rebuilt case in
  `behavior_chat_semantic_near_hit.spec.ts:225-264` (`semanticCache: { enabled: true,
  maxDistance: 0.2 }`, no `retrieval` dep) asserting
  `metrics.filter(m => m.name.startsWith('ai_semantic_cache_')).length === 1` must go red.
  That case is **rebuilt, not extended**: its hand-built controller at `:232-259` has no
  `emitMetric` dep at all, so there is no `metrics` array to filter (F3), and the re-plumbing
  is part of this deliverable. The dead-branch mutant from the first design is withdrawn as
  inert. *Positive B*: emit `AI_SEMANTIC_CACHE_MISS_METRIC` directly from `#nearReplay`; the
  scan must name that line.
  **Null mutant**: rename `plan` to `cachePlan` at the call site, reflow the `switch` arms,
  and add the comment `// willTrySimilarity used to be computed here`. The scan must stay
  silent and both cache specs green.
- **Guard**: `scripts/check-ai-semantic-cache-report.mjs`; the rebuilt near-hit case; the
  partition case at `behavior_chat_semantic_near_hit.spec.ts:158-179` keeps its `build()`
  fixture, which has retrieval, and is explicitly noted as unable to exhibit this defect —
  it pins the other half of the partition.
- **Additive or breaking**: Additive at the public surface (`SemanticCachePlan` is internal to
  the gateway). Breaking for `#nearReplay`'s private signature.
- **Closes**: packages/ai/src/gateway/ai_chat_controller.ts:517,
  packages/ai/src/gateway/ai_chat_controller.ts:518,
  packages/ai/src/gateway/ai_chat_controller.ts:740

### D13-I4: The set of host hooks that can make an answer vary by caller is derived from the config file, and every member is classified

- **Statement**: `AI_CALLER_VARYING_HOOKS` is a closed `as const` array in
  `packages/ai/src/gateway/semantic_cache.ts`. `SemanticCacheInput` gains
  `hooks: Record<(typeof AI_CALLER_VARYING_HOOKS)[number], boolean>`, required with no
  default, and `decideSemanticCacheSharing` holds
  `Record<(typeof AI_CALLER_VARYING_HOOKS)[number], SemanticCacheRefusal | typeof
  CALLER_INVARIANT>`. `scripts/check-ai-caller-varying-hooks.mjs` derives the same set from
  `src/define_config.ts` and fails when the two disagree.
- **Altitude argument**: The confirmed defect (#45) is that a shared replay serves caller B
  bytes that caller A's `redactOutput` produced under A's `ctx`. The module's own stated
  eligibility test is "can the answer differ between two callers who sent identical bytes",
  and it disqualifies `retrieve` for exactly that reason — so the defect is not a missing
  `if`, it is that the decision is total over the chat BODY and blind to the response
  pipeline. One location in the pack; the same hazard reaches the near replay at `:1788` and
  the R15 case the first design found (a shared replay returns at `:511`, before the injection
  classifier at ~`:552`).
- **Mechanism** (**`Record<(typeof CLOSED_ARRAY)[number], V>`** plus **a source scan in `npm
  run check`**): the `Record` makes adding a member to `AI_CALLER_VARYING_HOOKS` a compile
  error at the single construction site and at the classification table until both are
  supplied. The scan is what makes the ARRAY total over the config, and the review is right
  that it is a new parser (F4): it collects every optional member of `AiConfig` and of every
  interface `AiConfig`'s member types name, and keeps a member when its declared type is a
  function type mentioning `HttpContext` **or** a named alias whose declaration in the same
  file mentions `HttpContext` (one-hop resolution). The first design's rule — "members whose
  declared type mentions `HttpContext`" — is deleted: applied to `AiConfig` it returns exactly
  one member (`resolvePrincipal`, `:1595`) and misses `redactOutput` (`:1736`, an alias),
  `classifier` (`:1361`), `retrievalFilter` (`:257`), `resolveTools` (`:1480`) and
  `authorizeTool` (`:1482`), which are members of nested interfaces. Anti-inert clause, in the
  shape of the existing spec's `includeMembers` sanity assertion
  (`ai_semantic_cache_sharing_total.spec.ts:113-117`): the derived set must contain those six
  names or the scan fails as a parse error.
- **Why the pattern becomes inexpressible**: A hook that takes `ctx`, directly or through an
  alias, anywhere in the config tree, cannot be added without either classifying it or turning
  the build red. `retrievalFilter`, `resolveTools` and `authorizeTool` classify as existing
  refusals; `redactOutput` and `classifier` become two new members of the already-open
  `SemanticCacheRefusal` union (`semantic_cache.ts:61`, `| (string & {})`, which is what that
  openness was for). **What is NOT closed**, and it is the larger hole rather than the
  residue the first design admitted: a hook that varies by principal WITHOUT taking `ctx` —
  reading a request-scoped container binding, say — is invisible to any decidable rule over
  the config file. Known-uncaught, with what would close it.
- **Fail posture**: Fail-closed on the sharing arm. A wired `redactOutput` or `classifier`
  refuses sharing (`reason: 'output_transform'` / `'input_guard'`) unless the operator sets
  `semanticCache.acknowledgeCallerInvariantRedaction`, reusing the shipped
  `acknowledge<X>` + posture-function + doctor-check + boot-warning shape at
  `ai_retrieval_gate_check.ts:25-48` rather than inventing one. The package cannot prove a
  host hook is caller-invariant, and the module's own test is that an unprovable case is not
  shareable.
- **Mutant test**: *Positive A (compile)*: add a seventh entry to `AI_CALLER_VARYING_HOOKS`
  without an entry in the classification `Record`. `npm run gate -- ai` must fail. *Positive
  B (scan)*: add `sanitizeAnswer?: RedactOutput` to `AiConfig` and leave the array alone;
  `check-ai-caller-varying-hooks` must name it. *Positive C (behaviour)*: delete
  `redactOutput` from the refusal ladder; a new
  `security_semantic_cache_output_transform.spec.ts` that wires
  `redactOutput: (ctx) => role(ctx) === 'finance' ? chunk : mask(chunk)`, streams as A and
  replays as B, and asserts B's bytes are masked, must go red. No such spec exists at
  `e861abd`.
  **Null mutant**: reorder the entries of `AI_CALLER_VARYING_HOOKS`, rename the classification
  table from `HOOK_VERDICTS` to `hookVerdicts`, and add a docblock naming
  `redactOutput` in prose above an unrelated field. The scan must stay silent (it parses
  declarations, and comment bodies are blanked) and every spec green.
- **Guard**: `scripts/check-ai-caller-varying-hooks.mjs` with a `--self-test`; the existing
  `ai_semantic_cache_sharing_total.spec.ts` keeps its `ChatBody` totality arm, its anti-inert
  `includeMembers` assertion and its reason-length assertion unchanged — this widens the
  domain beside it rather than re-pointing it.
- **Additive or breaking**: Additive in the published surface. Behaviourally it REFUSES
  sharing for deployments that wire `redactOutput` and do not acknowledge — a hit-rate
  regression, not a correctness one, and the acknowledgement is the additive escape. The
  documented example hook (`docs/guides/satellites/ai.md:864`) is caller-invariant, so a
  deployment following the docs sets the acknowledgement once.
- **Closes**: packages/ai/src/gateway/ai_chat_controller.ts:490

### D13-I5: A client-supplied string that reaches an audit column is bounded at the parser by that column's own declared width

- **Statement**: The `model` field of `ChatBody`, `RetrieveBody`, `EmbedBody` and
  `ExtractBody` has type `ClientText`, a string branded by a non-exported `unique symbol` in
  `packages/ai/src/gateway/client_text.ts` and constructible only by `clientText(value,
  column)`. `AI_CLIENT_TEXT_COLUMNS = ['model'] as const`; `AI_CLIENT_TEXT_LIMITS:
  Record<(typeof AI_CLIENT_TEXT_COLUMNS)[number], number>` holds the widths. An over-long
  value is an `invalid_request` 400 at parse time, never a 503 from the insert.
- **Altitude argument**: One pack location and **four** parsers — `ai_chat_controller.ts:2118`,
  `ai_retrieve_controller.ts:203`, `ai_embed_controller.ts:597` and
  `ai_extract_controller.ts:1991`, the fourth the first design missed (F11), byte-identical to
  the others and reaching `AiExtractionAuditEvent.model` at `:392` via `requestedModel` at
  `:424`. Adding a length check to four parsers is a fifth copy of a rule; the rule belongs
  where the width comes from. `guard.ai_audit_write_failed` is documented as the operator's
  audit-outage alarm (`ai_audit_writer.ts:15`), so a client-triggerable version of it is what
  makes the whole fail-closed matrix's alarm untrustworthy — on four endpoints, not one.
- **Mechanism** (**a branded / nominal type (non-exported `unique symbol`)**, plus
  **`Record<(typeof CLOSED_ARRAY)[number], V>`** and **a source scan**): the brand is placed
  on the CARRIER — the parsed body field that travels to the audit row — not on the writer's
  parameter, so it reaches the intent row, the settled row and the failure row by the same
  door. `scripts/check-ai-client-text-widths.mjs` walks **every** file in
  `packages/ai/stubs/migrations/`, builds the effective declaration per column from the last
  stub that declares it, and asserts `table.string('model')` (varchar(255) by knex default)
  matches `AI_CLIENT_TEXT_LIMITS.model === 255`; a listed column declared `table.text` or
  `specificType` is a hard failure, because a width the script cannot read is a width the
  brand cannot pin. The cast ban rides D6-I5's `scripts/check-ai-invariant-16.mjs` — the same
  script, one more banned brand name — rather than a second script (F10).
- **Why the pattern becomes inexpressible**: `row.model = body.model` stops compiling when
  `body.model` is `string`, and the only producer of a `ClientText` is the bounding
  constructor. The width-drift half is caught by the `npm run check` scan, not by the
  compiler, which is the honest limit: a migration is text, not a type. **Withdrawn from the
  first design**: `sourceHash`, `reason` and `provider` are not in the statement —
  `source_hash` is `specificType('source_hash','char(64)')` at `0001:32` and is a
  package-computed SHA-256, never client text (F14), and the other two are package-generated
  codes. Also withdrawn: relocating `MAX_MODEL_VERSION_CHARS = 128` from
  `providers/wire/stop_reason.ts:117`. It is a different bound class — provider text, dropped
  never truncated, against a `model_version` column that is varchar(255) — so the pin rule
  would have been violated by the one constant it relocated (F12).
- **Fail posture**: Fail-closed toward the client (a 400 refusal) and toward the operator (a
  value that cannot be bounded is refused, never truncated: a truncated value in an
  append-only hash-chained row is a fabricated measurement).
- **Mutant test**: *Positive A (compile)*: delete the `clientText(...)` call from
  `parseChatBody`'s model branch. `npm run gate -- ai` must fail at the audit row assignment.
  *Positive B (cast)*: write `body.model as ClientText`; `check-ai-invariant-16` and its
  `--self-test` must go red. *Positive C (behaviour)*: a new
  `security_audit_client_fields_are_bounded.spec.ts` posting `model: 'a'.repeat(300)` to
  chat, retrieve, embed **and extract**, asserting 400 `invalid_request` on all four and that
  `guard.ai_audit_write_failed` was NOT emitted, must go red with A planted. *Positive D
  (width drift)*: add a stub narrowing `model` to `table.string('model', 64)`;
  `check-ai-client-text-widths` must name it against the 255 in the `Record`.
  **Null mutant**: rename the parser local `named` to `requested`, reflow the four
  `clientText(` calls onto two lines each, and add a comment
  `// model used to be unbounded here (as ClientText)`. Neither scan may fire — both blank
  comments before matching — and all four endpoint cases stay green.
- **Guard**: `scripts/check-ai-client-text-widths.mjs`, D6's `check-ai-invariant-16.mjs`
  (one added rule), and the new four-endpoint spec. The existing
  `security_audit_seam_retrieval_non_pii_fields.spec.ts` and
  `security_audit_seam_embed_non_pii_fields.spec.ts` continue to pin the field SET.
- **Additive or breaking**: Additive for host sink implementers (a `ClientText` is a `string`
  on read, so `append(event)` implementations are unchanged) and for clients sending sane
  model names. It changes exported `.d.ts` text, so it needs `api-extractor run --local` and a
  golden refresh. Breaking only for a host that CONSTRUCTS an audit event; the real sink type
  names (`AiGatewayAuditSink` / `AiEmbeddingAuditSink` / `AiRetrievalAuditSink` /
  `AiExtractionAuditSink`, `audit_seam.ts:88, 121, 153, 216`) are imported only by the five
  gateway controllers.
- **Closes**: packages/ai/src/gateway/ai_chat_controller.ts:2118

### D13-I6: `/ai/chat` renders no refusal of its own, and the attribution the terminus writes exists before the first await

- **Statement**: `packages/ai/src/gateway/ai_chat_controller.ts` contains **zero**
  occurrences of `ctx.response.status(`. Every refusal on `/ai/chat` is rendered by
  `renderAiRefusal(ctx, error, attribution)` in
  `packages/ai/src/gateway/refusal_terminus.ts`, called from `chat()`'s catch **and** from the
  step-7 `failed_preflight` arm. `#failChatPreflight` does not exist. The attribution record
  is constructed before `#chat`'s first `await` and is narrowed as facts are learned.
- **Altitude argument**: Eleven hand-written `if (await this.#failChatPreflight(ctx, base,
  error)) return; throw error` sites (`:476, 569, 598, 612, 629, 671, 689, 785, 824, 873, 911`
  — eleven, not the ten the first design said, F18) collapse into one, and the three the panel
  names as unwrapped close with them: `#selectProvider` at `:526`, `parseChatBody` at `:356`,
  `validateIdempotencyKeyHeader` at `:371`. This is R12 at a fourth site: `gate_chain.ts` was
  written to close exactly this hole for three operations and says so, and chat — the endpoint
  carrying the most traffic — is not on the chain. It is the chat case of D2-I6 ("a composer
  owns the fail posture of every seam its published guarantee depends on"), named, not
  restated.
- **Mechanism** (**renaming the symbol**, plus **a source scan**): deleting
  `#failChatPreflight` makes all eleven call sites fail to resolve, so every one is revisited
  in the same change — the catalogue's rename effect, and the reason the count matters.
  `renderAiRefusal` is extracted verbatim from `runAiGateChain`'s catch
  (`gate_chain.ts:331-344`, including the `Retry-After` rule and the non-`AIException`
  re-throw) and called by both. `scripts/check-ai-chat-refusal-terminus.mjs` asserts
  `ctx.response.status(` has zero occurrences in `ai_chat_controller.ts`. The first design's
  guard — "`refusal_terminus.ts` is the only module in `src/gateway/` that calls
  `ctx.response.status(...).send({ error })`" — is **deleted**, not narrowed: it goes red on
  `ai_budget_controller.ts:50`, `ai_companion_controller.ts:324/349/460` and
  `ai_embed_controller.ts:305/313/324/328` (F16).
- **Why the pattern becomes inexpressible**: coverage stops being a property of where a `try`
  happens to start, which is the exact sentence `gate_chain.ts` uses about the bug it exists
  to fix. And the zero-occurrence rule closes the bypass the review found (F17) that a
  catch-based terminus alone does not: chat already refuses by RETURNING at `:1071`, rendering
  its own body from the step-7 switch on a `failed_preflight` outcome. That arm routes through
  the same renderer, passing its own richer attribution — the `settled` figures the terminus's
  catch-side record (`estimatedCostMicros: null`) cannot produce — so one renderer serves two
  attributions rather than one of them being exempt. **What remains expressible**: a future
  step that calls `ctx.response.send({ error })` with no `status(` is invisible to the scan.
  Known-uncaught.
- **Fail posture**: Fail-closed, with one caveat that is itself a fix-order constraint: the
  commit-point branch must land WITH the widened catch, because a post-commit throw rendered
  as a JSON body on a flushed SSE response turns a clean terminal error frame into a broken
  stream — strictly worse than the missing audit row it fixes.
- **Mutant test**: *Positive A*: remove the terminus call from `chat()`'s catch. Two new cases
  in `behavior_chat_controller_preflight_statuses.spec.ts` must go red — a residency refusal
  answering `{ error: 'residency_denied' }` (403) plus a `failed_preflight` audit row, and a
  `provider_unavailable` refusal from `registry.forTenant` doing the same. *Positive B*:
  render the step-7 `failed_preflight` arm inline again; the scan must name the line.
  **Null mutant**: rename the attribution local from `attribution` to `attr`, reflow
  `renderAiRefusal(`'s arguments, and add the comment
  `// ctx.response.status(403) used to be written here`. The scan must stay silent and both
  cases green.
- **Guard**: `scripts/check-ai-chat-refusal-terminus.mjs`; the two new preflight-status cases.
  **Required rewrite, with a stated reason**: `security_provider_circuit_reroute_regated.spec.ts:171-181`
  asserts `instanceOf(thrown, AIException)` and `aiCode === 'residency_denied'` — it PINS the
  escape as intended. That spec and `behavior_chat_controller_preflight_statuses.spec.ts:149`
  pin contradictory renderings of two refusals a client cannot tell apart; the contradiction
  IS the defect, and the reroute spec is rewritten to assert the rendered 403 plus the audit
  row, with the reason recorded in the spec.
- **Additive or breaking**: Behaviourally breaking for a host that catches an `AIException`
  escaping `/ai/chat`, but the escape is undocumented and the STATUS is unchanged
  (`AIException` carries `STATUS_BY_CODE` into the framework renderer, `ai_exception.ts:598`).
  What changes is the body shape, from AdonisJS's default to `{ error: <code> }` — which is
  what the same refusal already produces one step later and on every other endpoint.
- **Closes**: packages/ai/src/gateway/ai_chat_controller.ts:536

### D13-I7: The chain writes one failure row per intent row it actually opened, because the operation never sees a list to loop over

- **Statement**: `AiGateChain.auditFailure` is replaced by `auditFailureFor(base, opened:
  OpenedIntent | null, error)`, which the runner in `packages/ai/src/gateway/gate_chain.ts`
  calls once per `OpenedIntent` it recorded, or once with `null` when it recorded none.
  `OpenedIntent` is branded by a `unique symbol` private to `gate_chain.ts` and minted only by
  the `open(source)` handle the runner passes into the `intent` stage. No operation loops over
  a data variable to write failure rows.
- **Altitude argument**: One location, but the root is a missing carrier on a seam four
  operations share, so the misinference is available to every future operation. The first
  design's `reached: AiGateStage` + `didReach()` is **deleted** because the review killed it
  correctly (F19): `reached` is the last COMPLETED stage, and the intent stage writes N rows
  in an unguarded loop (`ai_embed_controller.ts:173-197`), so a throw on document 13 of 25
  leaves `reached === 'rateLimit'`, `didReach('intent') === false`, one failure row and twelve
  orphaned intent rows — the exact shape the docblock at `:255-257` forbids, reached from the
  other direction. Only the code that WROTE a row knows a row was written.
- **Mechanism** (**renaming the symbol**, plus **a branded / nominal type on the carrier**):
  renaming `auditFailure` to `auditFailureFor` makes all four in-package implementations fail
  to resolve, so each is rewritten against the new shape in the same change. The new callback
  receives ONE opened intent, so writing N rows is not expressible inside it — there is no N
  in scope. The brand is on the carrier: `OpenedIntent` cannot be forged from `batchSources`,
  so the fan-out cannot be reconstituted from a data variable.
- **Why the pattern becomes inexpressible**: `const sources = batchSources.length > 0 ?
  batchSources : [null]` has nothing to be: the callback takes a single opened intent and the
  runner owns the loop. The docblock at `ai_embed_controller.ts:255-257` ("One failure row per
  document that got an intent row") stops being R11 and becomes the type's own statement.
  What this does not force: that the `intent` stage calls `open()` for every row it appends —
  an author could append a row without minting a handle. That is one line in one stage, it is
  what the mutant plants, and it is stated rather than claimed away.
- **Fail posture**: Fail-closed on the chain (rows are still best-effort; `#auditFailure`
  swallows its own errors at `:470-483`) and exact on the fan-out: the set of failure rows is
  the set of intent rows, whatever stage threw and wherever inside a loop it threw.
- **Mutant test**: *Positive A*: restore `const sources = batchSources.length > 0 ?
  batchSources : [null]` inside `auditFailureFor` behind a cast. A new case in
  `behavior_embed_batch_submit.spec.ts` beside "a refused submit closes every intent row it
  opened" (`:208-223`), refusing at the `rateLimit` stage with a 25-item body and asserting
  exactly one `failed_preflight` row and zero `intent` rows, must go red. Today that spec only
  exercises a failure inside `perform` (`failReserveOn: 0`), so it cannot fail for a pre-intent
  refusal. *Positive B (the orphan case the review found)*: make the intent loop throw on
  document 13 of 25; a second new case must assert exactly twelve `failed_preflight` rows,
  one per opened intent, and goes red under `didReach`-style arithmetic. *Positive C*: append
  an intent row inside the stage without calling `open(source)`; case B must go red at
  eleven.
  **Null mutant**: rename `opened` to `intent` in the embed implementation, reorder the two
  fields of the base object, and add the comment `// batchSources used to drive this loop`.
  Nothing may go red.
- **Guard**: the three new cases; `behavior_gate_chain_order.spec.ts` already pins the
  observed stage sequence against `AI_GATE_ORDER` (`gate_chain.ts:92-106`) and extends to pin
  the opened-intent count on each refusal.
- **Additive or breaking**: Additive at the public surface (`AiGateChain` is internal to the
  gateway). Breaking for the four in-package implementations; three of them write a single row
  and become one-line adaptations, and the embed one loses its loop.
- **Closes**: packages/ai/src/gateway/ai_embed_controller.ts:258

### D13-I8: A recording overflow is a counted outcome, emitted by the code that observes it, and the observer cannot be constructed without an observer

- **Statement**: `recordingStreamTarget(inner, { maxBytes, onOverflow })` takes `onOverflow`
  as a REQUIRED field and calls it exactly once, inside the `if (bytes > options.maxBytes)`
  branch at `recording_target.ts:36-39`, wrapped so a throwing callback cannot touch the
  stream. `AI_RESPONSE_UNCACHEABLE_METRIC = 'ai_response_uncacheable'` is a named constant with
  a family entry in `src/isthmus/ai_metric_counters.ts`. The recording is exposed as
  `{ kind: 'complete'; frames } | { kind: 'overflowed'; bytes }`.
- **Altitude argument**: One pack location, four silent drops. The same `overflowed` flag
  drops the per-caller idempotency save, the shared semantic-cache copy and the semantic-index
  append (all at `ai_chat_controller.ts:1092`) and the memory turn (`:1142`). Emitting
  `AI_MEMORY_PERSIST_FAILED_METRIC` at `:1142` fixes one quarter and leaves three drops behind
  a flag the next consumer will also read as a boolean. Emitting once where the fact is
  observed covers all four and stays correct when a fifth consumer is added.
- **Mechanism** (**a field required at construction**, plus **a source scan**): `onOverflow`
  required is the whole forcing function, and it is genuinely compile-forced — a second
  `recordingStreamTarget` construction site cannot be written without deciding what an
  overflow means. The first design made it optional, which restores exactly the silence being
  closed and only looks free because there is one construction site today (F21). The metric's
  observability rides a new rail, `scripts/check-ai-metric-registered.mjs`, asserting every
  `AI_*_METRIC` identifier passed as the second argument of an `emitMetric` call in
  `packages/ai/src` appears in the family table.
- **Why the pattern becomes inexpressible**: "a threshold no client can see silently degrades
  a guarantee, with no signal of any kind" stops being writable, because the target cannot be
  built without an overflow handler and the metric fires whether or not any consumer looks.
  **Withdrawn**: "the union makes a consumer that ignores the overflow case a compile error at
  the destructure" (F20). TypeScript enforces no exhaustiveness outside an explicit `never`
  check, and `if (rec.kind === 'complete' && memory && memorySession)` — the current shape at
  `:1142` verbatim — compiles with the overflow case unmentioned. What the union does buy, in
  those terms: `frames` is reachable only after narrowing to the `complete` arm, so a consumer
  cannot read an emptied array while believing it holds the answer. What is NOT closed, and I
  do not claim it: whether each consumer's chosen behaviour is right. Skipping the persist and
  the idempotency save is correct and deliberate (`recording_target.ts:19-22`,
  `ai_chat_controller.ts:1139-1141`); this makes the drop visible, it does not change the
  decision.
- **Fail posture**: Fail-open on the metric (best-effort, off the stream path, per the
  module's own "nothing here can abort or delay the stream" contract at `:15-22`) and
  unchanged fail-closed on the data: an overflowed response stays uncacheable and
  unremembered, because reconstructing a partial answer into conversation memory would
  fabricate an assistant turn.
- **Mutant test**: *Positive A*: remove the `onOverflow` invocation from the overflow branch.
  A new `behavior_recording_overflow_is_counted.spec.ts` streaming past
  `AI_IDEMPOTENCY_MAX_BYTES` (262144) and asserting one `ai_response_uncacheable` sample, plus
  zero cached entries and an unchanged memory list, must go red. No spec at `e861abd` asserts
  anything about the overflow path; `behavior_chat_memory_flow.spec.ts` never reaches 256 KiB.
  *Positive B*: make `onOverflow` optional again and add a second construction site that omits
  it — `npm run gate -- ai` must pass under the mutant and fail without it, which is the point.
  *Positive C*: emit `AI_RESPONSE_UNCACHEABLE_METRIC` with no family entry;
  `check-ai-metric-registered` must name it.
  **Null mutant**: rename `onOverflow` to `onCapExceeded` at both the declaration and the one
  call site, reflow the options object, and add the comment
  `// ai_response_uncacheable is emitted here`. All three guards stay green.
- **Guard**: `scripts/check-ai-metric-registered.mjs` (new), the new overflow spec, and
  `@architecture/docs/ai_metric_families_documented.spec.ts:60-68`, which forces a row on the
  security page once a family entry exists. **Report of an inert guard (verified by reading)**:
  the first design credited `behavior_ai_metric_families.spec.ts` with "every emitted metric
  name must be registered". It asserts the OPPOSITE direction — produced ⊆ declared at
  `:201-207` — and explicitly pins an unmapped name as a supported outcome at `:121-125`
  (`countAiMetric('ai_something_new', 5)`, asserting `isBridgedAiMetric` false and
  `aiMetricFamilies()` empty). Nothing today goes red for an emitted metric with no family
  entry; that is why the new script exists (F22).
- **Additive or breaking**: The metric and the family entry are additive. `onOverflow` as a
  required field is breaking for the one in-package construction site
  (`recordingStreamTarget` has three references in `src`, all in-package), and the
  `frames()`/`overflowed` to union change is breaking for that internal type only.
- **Closes**: packages/ai/src/gateway/ai_chat_controller.ts:1142

### D13-I9: One retrieval-limit resolver, and boot refuses a default above the operator's own cap

- **Statement**: `resolveRetrievalLimit(requested: number | undefined, retrieval:
  AIRetrievalConfig | undefined): number` exists once, in
  `packages/ai/src/gateway/retrieval_limits.ts`, and is the only code in
  `packages/ai/src/gateway/` that reads `defaultLimit` or `maxLimit`. It is
  `Math.min(requested ?? (retrieval?.defaultLimit ?? DEFAULT_RETRIEVAL_LIMIT), retrieval?.maxLimit
  ?? MAX_RETRIEVAL_LIMIT)` — one expression, so the fallback and the request are clamped
  identically. `assertRetrievalConfig` refuses, through the existing `fail()`, any config where
  `defaultLimit > maxLimit`.
- **Altitude argument**: One pack location, two implementations.
  `ai_retrieve_controller.ts:207-215` and `ai_chat_controller.ts:1975-1983` are the same six
  lines written twice with the same asymmetry: the explicit ask is bounded and the implicit one
  is not, which is backwards. The boot half is the root — without it the runtime clamp is
  re-openable by configuration, because `validate_config.ts:2237-2238` asserts `defaultLimit`
  and `maxLimit` positive on adjacent lines and never compares them.
- **Mechanism** (**a sole constructor plus a source scan**, with a boot-validation arm):
  `resolveRetrievalLimit` is the sole resolver; `scripts/check-ai-retrieval-limits.mjs`
  asserts the identifiers `defaultLimit` and `maxLimit` appear in
  `packages/ai/src/gateway/` only inside `retrieval_limits.ts` — scoped to that directory
  (F25), so `define_config.ts`, `validate_config.ts`, docs and specs are out of range by
  construction and the rule is green today after the two call sites move. The boot relation
  routes through the existing `fail()` choke emitting `guard.ai_config_invalid`
  (`validate_config.ts:164`).
- **Why the pattern becomes inexpressible**: the asymmetry is genuinely gone — one expression,
  one path, no fallback branch left to leave unclamped. **Withdrawn in full**, on the review's
  evidence (F23): the third `Math.min` term against `MAX_RETRIEVAL_LIMIT`,
  `assertBoundedInteger(maxLimit, MAX_RETRIEVAL_LIMIT)`, the clause "no configured limit sits
  outside the constant that documents itself as its ceiling", and the R4 verdict.
  `constants.ts:679-680` reads in full "Hard cap on the matches one retrieval request may ask
  for. **Tunable via `config.ai.retrieval.maxLimit`.**", and the file's convention for a real
  hard bound is five lines up at `AI_SOURCE_MAX_CHARS` (`:674`): "Not host-tunable." The first
  design quoted one sentence of two. **Honest weak mechanism for the residue, stated plainly:
  nothing stops a third caller resolving a limit inline outside `src/gateway/`**; what the
  scan buys is that the two sites that exist cannot fork again, and there are exactly two.
- **Fail posture**: Fail-closed at boot for the impossible pair. Fail-SMALL at runtime (clamp
  rather than refuse) for the request, because a client that named no limit made no assertion
  to refuse.
- **Mutant test**: *Positive A*: restore the asymmetric form (`requested === undefined ?
  fallback : Math.min(requested, maxLimit)`). A new case in
  `behavior_retrieve_controller.spec.ts` configuring `{ defaultLimit: 1000, maxLimit: 50 }`,
  posting `{"query":"x"}` with no `limit`, and asserting the store received `limit: 50` must
  go red — verified reachable, because `:208` is used verbatim and the `Math.min` at `:213` is
  inside the `body.limit !== undefined` branch. *Positive B*: remove the relation assert; a
  `validate_config` case asserting `{ defaultLimit: 50, maxLimit: 10 }` aborts boot with
  `guard.ai_config_invalid` must go red. *Positive C*: resolve a limit inline in
  `ai_chat_controller.ts`; the scan must name it.
  **Null mutant**: rename `resolveRetrievalLimit`'s parameters to `asked` and `cfg`, reflow the
  `Math.min` across two lines, and add the comment `// maxLimit used to be read here`. The
  scan must stay silent and both cases green.
- **Guard**: `scripts/check-ai-retrieval-limits.mjs`, the boot assertion itself, and the
  existing `no_silent_ai_guard` rail covering the emission.
- **Additive or breaking**: The runtime clamp is **not** additive, and the first design's
  claim that it was is withdrawn (F24): it lowers what a host running `defaultLimit >
  maxLimit` serves today, silently, and that is the whole population it affects. So the
  staging changes: the clamp ships **with** a boot warning and the doctor row in the SAME
  change, so the operator learns at boot rather than by noticing fewer matches, and only the
  hard `fail()` waits for the next breaking window.
- **Closes**: packages/ai/src/gateway/ai_retrieve_controller.ts:208

### D13-I10: One module reads the erasure marks and decides, the tie drops, and an unreadable mark drops

- **Statement**: `packages/ai/src/services/erasure_boundary.ts` exports
  `readErasureMarks(read): Promise<ErasureMarks>` and `blocksWrite(marks: ErasureMarks,
  startedAt: number): boolean`. `ErasureMarks` is branded by a `unique symbol` private to that
  module, so a pair of strings read at a call site is not assignable. Each mark parses to
  `{ kind: 'absent' } | { kind: 'at'; ms } | { kind: 'unreadable' }`; `blocksWrite` returns
  true when any mark is `unreadable` or when `ms >= startedAt`. `conversation_memory_service.ts#isTombstoned`
  and `companion_session.ts#erasedAfter` are the only consumers.
- **Altitude argument**: One pack location, and the package ALREADY contains the correct tie
  direction twenty files away and does not use it: `companion_session.ts:501` compares
  `record.openedAt <= at` (tie drops) with the argument written above it at `:486-489`, while
  `conversation_memory_service.ts:437` compares `stamp > turnStartedAt` (tie writes). That is
  R12 in its purest form — the same control, correct at one site, inverted at the other, with
  the reason for the correct direction written down at the correct one. Changing `>` to `>=` is
  the patch; deleting one of the two implementations is the fix.
- **Mechanism** (**a branded / nominal type (non-exported `unique symbol`)** on the carrier,
  plus **a source scan**): the brand is on the MARKS, which is what travels, so a hand-read
  pair cannot reach `blocksWrite` and `blocksWrite` is the only comparison. `readErasureMarks`
  performs the read, which is the change the review's F26 earns: the posture stops being a
  property of a `try` block at each call site, which is the same failure mode
  `gate_chain.ts` names. `scripts/check-ai-erasure-boundary.mjs` asserts no file outside
  `erasure_boundary.ts` compares a value read from a key containing
  `AI_MEMORY_TOMBSTONE_INFIX` or built by `companionTombstoneKey` — grep-decidable because
  both key builders are named.
- **Why the pattern becomes inexpressible**: the tie direction and the mark encoding stop
  being per-call-site choices, because there is one call site for each and neither can be
  reached with unbranded data. **Two clauses of the first statement are withdrawn or
  replaced.** Withdrawn: "a missing mark is `null`, never `0`" as a defect closure —
  `toMillis` (`:456-460`) returns 0 for an absent mark and `Math.max(0, 0) > turnStartedAt` is
  false for any `Date.now()` stamp, and stays false under `>=`, so there is no input where
  absence-as-zero produces a wrong verdict (F27, accepted). Replaced by the reachable case the
  review did not separate out: `toMillis` returns 0 for a **present but unparseable** mark too,
  so a corrupted tombstone reads as "no erasure" and the write proceeds — an erasure boundary
  failing open on a value that exists. The companion twin fails open identically
  (`Number.isSafeInteger(at) && …` at `:501`). The three-member parse is what closes it, and
  it is why "absent" and "unreadable" must not share an encoding. **Honest limit**: a third
  erasure family with its own key name is invisible to the scan.
- **Fail posture**: Fail-closed, in three places. Two clocks taken by two processes with no
  ordering relation cannot prove a tie means "after", so on an erasure path the unprovable case
  drops — the direction the companion twin already chose. An unreadable mark drops. And a
  failed read drops: at the memory site that is already true and deliberate — `append`'s outer
  `catch` does not persist, and the comment at `conversation_memory_service.ts:288-290` says so
  ("A tombstone read error falls through to the outer catch, which does NOT persist
  (privacy-safe)") — which is the evidence against F26's literal claim; carrying the read into
  the module makes it true for the third consumer too.
- **Mutant test**: *Positive A (tie)*: restore `stamp > turnStartedAt`. A case in
  `behavior_memory_purge_hardening.spec.ts` beside "a tombstone drops an in-flight turn started
  before the purge" (`:81-100`), appending with `turnStartedAt` equal to the tombstone's exact
  stamp and asserting the list is empty and `AI_MEMORY_PURGED_DROP_METRIC` was emitted, must go
  red. Constructible: `append(…, turnStartedAt)` takes the stamp as a parameter and
  `FakeRedisLists` exposes `.data`, so the spec reads back the value `#writeTombstone` wrote at
  `:420`. Today that spec tests `before - 10` and `after + 10` and steps around the boundary;
  its own comment reads "stamps the user tombstone (>= before)" while the code is `>`.
  *Positive B (unreadable)*: make the parse fold `unreadable` into `absent`. A second case
  writing the literal tombstone value `'not-a-number'` and asserting the append is dropped and
  counted must go red. *Positive C*: compare a mark in `conversation_memory_service.ts`
  directly; the scan must name the line.
  **Null mutant**: rename `marks` to `tombstones` in both consumers, reorder the two `redis`
  reads inside `readErasureMarks` (the parse is order-independent), and add the comment
  `// this used to be Math.max(toMillis(a), toMillis(b))`. Nothing may go red.
- **Guard**: `scripts/check-ai-erasure-boundary.mjs`; the two new memory cases; the existing
  `isolation_ai_cross_tenant_fuzz.spec.ts:206-223` deterministic tombstone case gains the
  equal-stamp variant.
- **Additive or breaking**: Additive. `#isTombstoned` and `#erasedAfter` are private; the tie
  change is one millisecond wide and only ever drops more, and the unreadable change only ever
  drops a write against a corrupted erasure mark.
- **Closes**: packages/ai/src/services/conversation_memory_service.ts:437

## Fix-order constraints

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| D5-I3 (the derived token reservation, which routes `retrieval_service.ts:184`) and D5-I9 (`settleTokens` as the sole token settle in `gateway/money.ts`) | D13-I1's `TokenLedger` | **Reversed from the first design**, on the evidence of `D5-cost-and-quota-final.md:39, 180, 197`. D5 accepted the same handoff finding and pulled `:184` into its own wave, because a "zero read sites" scan is only decidable with no exemption. So `retrieval_service.ts:184` is no longer D13's, and D13-I1's ledger must settle THROUGH `settleTokens` rather than calling `quota.settle` itself — landing the ledger first puts a second token settle in the tree exactly when D5's choke scan arrives, and one of the two goes red on `master`. |
| D6-I5 (the `auditText` / `AuditBind` minters and `check-ai-invariant-16.mjs`) | D13-I5's `ClientText` | D6 owns the name `auditText` at the writer, with a fail-open truncate posture. D13-I5 is a refuse-never-truncate bound at the PARSER. Landing D13-I5 first with the first design's name puts two `auditText` functions with opposite postures in one package, and the cast rail D13-I5 depends on is D6's script. Different name, different layer, second. |
| The `EGRESS_ROLES` map update in `check-ai-invariant-9.mjs` | Moving `provider.embed(` into `embed_dial.ts` | I9's closed egress set (`:47-54`) names `retrieval_service.ts` and `embedding_ingestion_service.ts` as `admits`. A new dial module is a red build under a guard that already runs in `npm run check`, and the fix is a map entry, not an exemption. Move the map in the same commit as the code, never after. |
| D13-I4's derivation scan and its anti-inert clause | Any code change to `decideSemanticCacheSharing` | The existing totality spec is green today and certifies totality over `ChatBody`. Land the code fix first and the guard still certifies the narrower domain, so the NEXT ctx-bearing hook re-opens the hole behind a spec whose name says it cannot. A green guard over the wrong domain is what let this through the first time. |
| The commit-point branch of the refusal terminus | Widening `chat()`'s catch to cover the whole request | A post-commit throw rendered as `ctx.response.status().send({error})` on a flushed SSE response replaces a clean terminal error frame with a broken stream. Widening the catch first is a strictly worse failure than the missing audit row it fixes. |
| Rewriting `security_provider_circuit_reroute_regated.spec.ts:171-181` with a stated reason | Landing D13-I6 | That spec PINS the escape as intended. Landing the terminus first turns a deliberate pin red with no record of why the decision changed, and the next reader restores the escape to make the suite green. |
| D13-I8's counter and `check-ai-metric-registered.mjs` | Any change to `AI_IDEMPOTENCY_MAX_BYTES` or to what happens on overflow | Skipping the persist and the idempotency save on overflow is correct and deliberate (`recording_target.ts:19-22`, `ai_chat_controller.ts:1139-1141`). The obvious "fix" — persist the truncated frames — fabricates an assistant turn in a session's history, which is worse than a hole. Count first, then decide with data whether 256 KiB is right. The registration rail goes first because without it the counter can be added, emitted and silently unregistered. |
| D13-I5 (bounded client `model`) | Any claim that D13-I1 or D13-I2 fixed finding #49's 503 | The 503 in #49's failure scenario comes from the unbounded `model` on the INTENT row (`ai_retrieve_controller.ts:101-102`), which runs before `perform`. Two panel lenses say so and say not to count it twice. Crediting it to the retrieval invariants would leave the real cause open on four endpoints. |
| D13-I9's runtime clamp **together with** its boot warning and doctor row | D13-I9's boot `fail()` | A host running `{ defaultLimit: 50, maxLimit: 10 }` boots today. Landing `fail()` first turns an upgrade into a hard boot abort with no prior signal. But landing the clamp ALONE silently halves what that host serves, which is the review's F24 — so the warning is not the deferred half; only the abort is. |

## Location coverage

| Location (file:line) | Invariant | Note |
|---|---|---|
| packages/ai/src/gateway/ai_chat_controller.ts:490 | D13-I4 | Covered by refusing to SHARE when a caller-varying hook is wired — the fifth disqualifier the panel's impact lens says is missing — with the hook SET now derived from `define_config.ts` by a parser that resolves one-hop aliases and walks nested config interfaces, because the first design's rule saw one member and not `redactOutput`. NOT covered: the replay path still bypasses `fragmentGate` for the caller's own `replayed` entry, which is correct — the gate already ran under that caller's `ctx`. Uncovered by design: a principal-varying hook that does not take `HttpContext`. Pack line is 490; the shared-replay call is at :480 and the near replay at :1788 per the panel. |
| packages/ai/src/gateway/ai_chat_controller.ts:517 | D13-I3 | Fully covered: the predicate ceases to exist as a separate local, replaced by one branded plan discriminant. |
| packages/ai/src/gateway/ai_chat_controller.ts:518 | D13-I3 | Fully covered. Pack line 518; the emit is at :519 per two panel lenses. The "one emission site" guard the first design offered is deleted, not reworded — `miss` at :1720-1722 is a closure with five call sites and :519 must survive, so that rule went red on the correct fix. |
| packages/ai/src/gateway/ai_chat_controller.ts:536 | D13-I6 | Covered for the missing audit row and the body shape, and — new in this pass — for the RETURN-based refusal at :1071, which a catch-based terminus alone would have left rendering its own body. Pack line 536; the unwrapped call is at :526 and `auditBase` at :537. The refusal is `residency_denied` (403), not `provider_not_allowed`, and it already emits `guard.ai_residency_denied` (`residency_gate.ts:51-54`), so I6 adds the hash-chained row and the pinned body, not visibility. The same terminus covers `parseChatBody` (:356) and `validateIdempotencyKeyHeader` (:371), which the panel names and the pack does not list. |
| packages/ai/src/gateway/ai_chat_controller.ts:740 | D13-I3 | Fully covered: the four-clause gate becomes a `switch` on the plan's discriminant, so the two sites cannot disagree. |
| packages/ai/src/gateway/ai_chat_controller.ts:1142 | D13-I8 | Covered as a counted outcome, with `onOverflow` REQUIRED rather than optional — optional was the bypass, and it only looked free because there is one construction site today. NOT covered, deliberately: the decision to drop stays a drop. The idempotency, shared-copy and index drops at :1092 are covered by the same single emission. The claim that a union forces exhaustiveness at the destructure is withdrawn. |
| packages/ai/src/gateway/ai_chat_controller.ts:2118 | D13-I5 | Covered, together with THREE mirrors that are not separate pack locations: `ai_retrieve_controller.ts:203`, `ai_embed_controller.ts:597` and `ai_extract_controller.ts:1991` — the fourth found by the review and byte-identical to the others. `sourceHash` is dropped from the statement: `source_hash` is `char(64)` via `specificType` (`0001:32`) and is a package-computed SHA-256, never client text. |
| packages/ai/src/gateway/ai_embed_controller.ts:258 | D13-I7 | Covered for pre-intent refusals AND for a mid-loop intent-stage throw, which the first design's `reached`/`didReach` mechanism would have orphaned twelve rows on. The runner owns the fan-out, so the operation has no list to loop over; `OpenedIntent` is branded so `batchSources` cannot be reconstituted into one. |
| packages/ai/src/gateway/ai_retrieve_controller.ts:208 | D13-I9 | Covered at both call sites plus the boot relation. The first design's extension of the pack — "`MAX_RETRIEVAL_LIMIT` is never a ceiling on a configured `maxLimit`, so a host setting `maxLimit: 5000` is unbounded" — is WITHDRAWN: `constants.ts:679-680` documents the constant as "Tunable via `config.ai.retrieval.maxLimit`", against `AI_SOURCE_MAX_CHARS:674`'s "Not host-tunable", so both read sites use it exactly as documented and the R4 verdict does not stand. |
| packages/ai/src/services/conversation_memory_service.ts:437 | D13-I10 | Covered for the tie, which is the reachable defect the pack names, and for a present-but-unparseable mark, which is a second reachable fail-open the review's own analysis stops one step short of. The "absent is `null` not `0`" half is withdrawn as unreachable: `Math.max(0,0) > turnStartedAt` is false for any `Date.now()` stamp and stays false under `>=`. |
| packages/ai/src/services/retrieval_service.ts:128 | D13-I2 | Covered by removing `model` and `tokens` from the un-dialed arm of `RetrievalResult`, so both writers must narrow and the honest value on that arm is `null`. Note the panel's correction: on the chat RAG path `request.model` is undefined (`ai_chat_controller.ts:1576-1580` passes no model), so the chat row records `''`, not a client string — the client-typed-name framing holds only for `/ai/retrieve`. |
| packages/ai/src/services/retrieval_service.ts:233 | D13-I1 | Covered, and the coverage is wider than the pack: the same defect stands at `embedding_ingestion_service.ts:434` for TWO callers (`ingest`'s `finally` at :221 and `runOffloaded`'s at :385), which the review found for one. `embedQuery`'s `use` closure cannot throw (both panels agree), so the invariant is a no-op there — correct, not uncovered. The mechanism is not the first design's local receipt, which the review correctly showed is movable; the settle takes no token argument at all. |

## Known-uncaught

| Location or pattern | Why no mechanism closes it today | What would |
|---|---|---|
| A host hook that varies by principal WITHOUT taking `HttpContext` — reading a request-scoped container binding inside a `redactOutput` that takes only `(tenant, chunk)` | D13-I4's derivation is a decidable rule over declared types in `define_config.ts`. Variance by a value the hook fetches for itself is not in the type, and I am not proposing to classify intent. | A declared variance marker per hook in the published config types (`redactOutput: CallerInvariant<RedactOutput>`, or a paired `redactOutputIsCallerInvariant: boolean` required whenever the hook is set). That is a breaking change across six hooks for a hazard nobody has reported; corpus entry with `caughtBy: {kind:'none'}` planting a container-reading `redactOutput` and a shared replay. |
| A future refusal in `ai_chat_controller.ts` that calls `ctx.response.send({ error })` with no `.status(` | D13-I6's scan counts `ctx.response.status(`. A send without a status renders 200 with an error body — a different defect, invisible to the rule. | Extending the scan to `ctx.response.send(` as well, which is not decidable in chat today because the SSE path writes through the sink and a textual rule cannot separate the two without a parser. Corpus entry with `caughtBy: {kind:'none'}`. |
| `clientText(body.model, 'reason')` — the right minter, the wrong column key | The brand forces the value through the constructor; it does not force the second argument to name the column the value lands in. This is "a brand forces a SHAPE, never a BEHAVIOUR" at its narrowest. | Nothing at the type level short of a per-column brand (`ModelText`, `ReasonText`, …), which is one type per column for a set of size one today. Held by the four-endpoint spec instead, and stated here rather than claimed. |
| A refactor inside `embed_dial.ts` that wraps `provider.embed(` in a file-local helper | D13-I1's rule (a) is an adjacency rule over source text: `ledger.observed(` must be the statement after the assignment from `provider.embed(`. A local wrapper puts a call between them and the rule reads the wrapper's line instead. | A real parser over the module's AST, or accepting the file-level rule alone (the dial and the report live in one six-line function that nothing else may hold). Corpus entry with `caughtBy: {kind:'none'}` planting the wrapper. |
| An `emitMetric` call whose metric name is computed (`emitMetric(id, names[i], 1)`) | D13-I8's registration scan matches an identifier in argument position. Zero such sites exist today, which is what makes the scan honest; one would be invisible. | The scan's own anti-inert clause extended to fail when an `emitMetric` call's second argument is not an identifier, which is decidable and cheap. Folded into the script rather than deferred; listed here because until it ships the rule has a shape it cannot see. |
| An `intent` stage that appends an audit row without minting an `OpenedIntent` | D13-I7 forces the fan-out to walk minted handles; it does not force the stage to mint one per row it writes. One line, one stage. | Handing the `intent` stage an appender that mints as a side effect of appending (`open.append(row)`), which merges two seams the chain deliberately keeps apart. Held by mutant C instead. |

## Honesty bound

Everything I quote from the tree in this pass, I read at HEAD `e861abd` with `packages/ai`
clean: `retrieval_service.ts` (40-70, 110-300), `embedding_ingestion_service.ts` (185-230,
330-392, 400-445), `ai_chat_controller.ts` (400-545, 730-745, 1060-1080, 1700-1800,
1968-1992), `ai_embed_controller.ts` (140-200, 250-268), `ai_retrieve_controller.ts`
(196-222), `ai_extract_controller.ts` (1985-1998 plus greps at 424 and 392),
`recording_target.ts` in full, `conversation_memory_service.ts` (275-330, 425-465),
`companion_session.ts` (478-512), `semantic_cache.ts` (40-120, 165-185), `constants.ts`
(660-695), `stop_reason.ts` (110-132), `validate_config.ts` (2225-2245),
`define_config.ts` (the six hook member declarations),
`scripts/check-ai-invariant-9.mjs` (1-60, for the `EGRESS_ROLES` map),
`ai_semantic_cache_sharing_total.spec.ts` (55-120), `behavior_ai_metric_families.spec.ts`
(110-135, 195-215), and every string-column declaration in all seven migration stubs. Control
greps re-run in this pass: `AI_SEMANTIC_CACHE_MISS_METRIC` returns 5 hits of which 2 are
`emitMetric` calls (`:519`, `:1721`); `.settle(` / `settleAndRelease(` returns 15 hits across
7 files; `response.status(` in `src/gateway/` returns 21 hits across 7 files, of which 2 are
in chat; `#failChatPreflight` returns 12 hits (11 call sites plus the declaration at `:1641`);
`.embed(` on a provider returns exactly 2 dial sites. Each of those is the control for a
claim of the form "there are exactly N".

**I ran no test suite, no build, no typecheck and no guard script.** Every "this compiles" /
"this stops compiling" verdict — the `RetrievalResult` union forcing both readers, the
`Record` totality forcing the classification table, the `ClientText` assignment error, the
required `onOverflow` — is reasoned from the TypeScript rules and from `eslint.config.js`
carrying no `strict-boolean-expressions`, not from a compiler run. The first thing whoever
implements this should do is `npm run gate -- ai` against the planted positive mutants; four
of them are compile mutants and are cheap to falsify. Every "this guard stays green with the
defect planted" claim is read from the spec source, not from a planted mutant — this applies
specifically to the two R13 findings (`behavior_chat_semantic_near_hit.spec.ts:225-264` and
`resilience_vector_store_outage_during_retrieval.spec.ts:110-132`), which the review
independently read and confirmed, and to the inert-guard report against
`behavior_ai_metric_families.spec.ts`, which I read at `:121-125` and `:201-207` myself.

Corrected anchors carried from the review, verified: `AI_MEMORY_UNDECRYPTABLE_METRIC` is
emitted at `conversation_memory_service.ts:261`, `AI_MEMORY_PERSIST_FAILED_METRIC` at `:316`,
and `shareableEntry` is at `semantic_cache.ts:176`. Recorded checked-and-clean, because it
looked like a bypass and is not: `#span` (`ai_chat_controller.ts:312-336`) captures `fn`'s
outcome into a local and replays it after the host wrapper returns, so a `withSpan`
implementation that swallows a rejection cannot hide a refusal from D13-I6's outer catch.

What I did not open in this pass: `cost_gate.ts` (the `settleAndRelease(0)` behaviour is the
panel's, agreed by all three lenses, and D5's), `output_gate.ts` (so the claim that
`redactOutput` runs only inside `composeOutputGate` still rests on the controller's wiring at
`:701-712`), `ai_audit_writer.ts`, and `idempotency.ts`. Of the siblings I read
`D5-cost-and-quota-final.md` in full for I3, I9 and its fix-order and coverage tables — that
is the border that mattered, and it reversed one of my constraints and removed
`retrieval_service.ts:184` from my scope — plus `D6-audit-chain-final.md:373-444` for I5,
which forced the `ClientText` rename. I read only the invariant titles of D1, D2, D3, D4 and
D12, so a name collision with one of those is possible. The six script names I introduce
(`check-ai-caller-varying-hooks.mjs`, `check-ai-client-text-widths.mjs`,
`check-ai-chat-refusal-terminus.mjs`, `check-ai-metric-registered.mjs`,
`check-ai-erasure-boundary.mjs`, `check-ai-retrieval-limits.mjs`, plus
`check-ai-semantic-cache-report.mjs`) were checked against `scripts/` and none exists. The one
deliberate reuse rather than a new script is D13-I1's extension of
`check-ai-invariant-9.mjs`, whose `EGRESS_ROLES` map I read.
