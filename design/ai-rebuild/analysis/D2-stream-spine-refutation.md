# D2-stream-spine — adversarial review

## Verdict summary

The diagnosis survives almost intact and the "Already ships" table is the most reliable
part of the document — I spot-checked eight of its twelve rows against the tree and every
one held, which is a real improvement on the previous bundle's stale ledger. What does not
survive is the load-bearing half: six of the eight invariants claim a compile-time
impossibility that the tree will not give them, and four of the eight mutant tests are
written against outcomes the code cannot produce even after the fix. The single strongest
objection is D2-I2's `promptCharsOf`: it proposes a function "total over `AIMessage`" that
folds `parts` into the prompt measure and rewrites `assembledPromptChars` to call it, but
`AIMessage.parts` ships with INVARIANT I14 written into its docblock —
`content` IS the textual projection of `parts`, and an image contributes no text
deliberately — pinned by a live architectural spec
(`packages/ai/tests/@architecture/boundaries/ai_invariant_14_content_projection.spec.ts`).
A total meter over that shape double-counts every text part and prices an image's base64
payload as prompt characters, changing the cost gate's reservation for every vision request
by orders of magnitude. The invariant's own totality argument is what makes it dangerous:
it demands the meter account for the one field it must deliberately skip.

Runner-up: D2-I1's central mechanism ("the accounting is unconditional") turns a shipped,
deliberate, spec'd behaviour red, and the analysis asserts the opposite in writing.

## Per-invariant findings

### D2-I1: Every carrier of the model's answer has one measured size, and every bound reads that size

- **Inexpressibility holds**: **NO**. Three bypasses.
  1. The guard bans a *literal* `.data.length` under `packages/ai/src/gateway/`. The bug is
     one destructure away, and the destructured form already exists in the scanned
     directory: `packages/ai/src/gateway/sources_frame.ts:63-64` does
     `const data = serialize(...)` then `if (data.length > AI_SOURCES_FRAME_MAX_CHARS)`.
     A scan that flags that line is a false positive on shipped code; a scan that does not
     is a scan the bug walks past.
  2. The ban is scoped to `gateway/`. The accumulation the pack's #217 and #7 actually name
     is `accumulateToolCalls` at `packages/ai/src/providers/wire/openai_sse.ts:120-141` and
     `block.args +=` at `anthropic_sse.ts:153` — outside the scan, and (correctly) assigned
     to D1-I1. Fine, but it means the guard covers the *readers* of the size and none of its
     *producers*.
  3. Three legitimate `.data.length` sites in the scanned tree survive the change and need
     an allow-list: `stream_extension.ts:885` (`run.preamble.data.length`),
     `ai_extract_controller.ts:1973` (`image.data.length`),
     `ai_companion_controller.ts:607`. An allow-listed ban is an allow-list.
- **Rebuilds something that ships**: no. `resolveOneShotChars` (one_shot.ts:105) and its
  clamp-toward-strictness are correctly credited, as is `#drainBounded`. Control grep:
  `grep -rn "drainBounded" packages/ai` → 2 hits in
  `services/embedding_ingestion_service.ts:532,541`, against a control of
  `grep -n "function attributeAbort" packages/ai/src/gateway/stream_extension.ts` → 1 hit at
  line **990** (the analysis cites 989; trivial, but it is off by one).
- **Hardwires something**: **YES**. Once `fragmentPayloadChars` folds `toolCall.arguments`
  in, `boundedFragmentGate` (`output_gate.ts:36-38`) measures that sum against
  `AI_FRAGMENT_MAX_CHARS = 16_384` (`constants.ts:232`) while the operator-facing ceiling on
  the same bytes is `MAX_TOOL_ARGS_CHARS = 16_000` (`constants.ts:906`), asserted
  independently at `validate_config.ts:1981`. A host that legally sets
  `maxToolArgsChars: 16_000` gets a tool call refused by a fragment bound it never
  configured as soon as the name/id envelope crosses 384 characters. That is exactly the
  R7 "free-standing knob whose relation nobody validated" shape this analysis files against
  `maxToolCallsPerRequest` one invariant later, created by this invariant and unmentioned.
- **Mutant is real**: the *new* case is real. But the analysis's claim about the neighbour is
  **false in the load-bearing direction**. `behavior_one_shot_drain.spec.ts:152` ("a control
  frame is not charged against the bound") feeds
  `{ data: 'a very long provenance payload' /* 30 chars */, event: 'sources' }` with
  `maxResponseChars: 8` and asserts `outcome === 'completed'`. Under "the accounting is
  unconditional and only the ANSWER-text allow-list stays behind the event check", that
  frame crosses the bound on arrival, the collector returns `null`, and the run resolves
  `aborted / fragment_rejected`. The spec goes **RED**. The analysis states it "asserts the
  opposite property for a `sources` frame, so it will not object." It will object, and the
  "Additive or breaking: additive" line is wrong for that behaviour.
- **Finding**: the mechanism silently reverses a documented design decision
  (`one_shot.ts:22-26`: "Only prose is collected, by ALLOW-list on the default event") and
  the analysis records the reversal as a non-event. Either `fragmentPayloadChars` is charged
  only on frames that carry the answer (`token` + `tool_call`), which is a *third*
  allow-list and not "unconditional accounting", or the sources-frame contract changes and
  must be relitigated as a breaking item. Plus the unvalidated 16_384/16_000 relation.

### D2-I2: A tool round is three phases, and a decision never runs after an act it was meant to prevent

- **Inexpressibility holds**: **NO**, three ways.
  1. "`deps.usage` is destructured out of scope in the loop body ... so `deps.usage.calls += 1`
     at line 190 no longer compiles." `deps` is the closure parameter of `createToolLoop` and
     is dereferenced *inside the loop body* at `tool_loop.ts:198` (`deps.onBeforeRound`),
     `:211` (`deps.provider`), `:217` (`deps.surfaceToolArgs`), `:246` (`deps.log`), `:258`
     (`deps.executor`), `:293` (`deps.tenantId`). Destructuring a name does not remove the
     property from the object; `deps.usage.calls += 1` compiles unchanged.
  2. "The half-apply becomes unwritable because there is no throw between
     `for (const plan of planned)` and `plan.run()`." The guard is a *source scan for
     `throw`*. Write the same fatal as `assertUnderCeiling(totalToolCalls)` — a helper that
     throws — and `tool_loop.ts` contains no `throw` token in the run loop while the
     half-apply is byte-for-byte reproduced.
  3. "`promptCharsOf` destructures `AIMessage` exhaustively ... with a residual
     `assertNever`, so a field added to the message shape that the meter forgets is a compile
     error." Two problems. (a) An exhaustive rest on an interface is `{}`, and `{}` is not
     assignable to `never`, so `assertNever(rest)` errors *always*, not on a new field; the
     working form is `const _: Record<string, never> = rest`. (b) The root
     `tsconfig.json` sets no `noUnusedLocals`, so naming a new field in the destructure and
     never using it compiles. Totality of this shape forces *mention*, not *measurement* —
     which is the undercount.
- **Rebuilds something that ships**: no. `assembledPromptChars` (ai_chat_controller.ts:1918)
  and `carryPerCall.chars` (`:860-864`, `maxToolsPerRound * maxToolResultChars`) are cited
  accurately; I read both.
- **Hardwires something**: no.
- **Mutant is real**: yes, all three. (1) goes red today because the billing spec's tool call
  is `arguments: '{}'` at `security_ai_cost_tool_loop_billing.spec.ts:132` — verified.
  (2) goes red because `behavior_tool_loop.spec.ts:226` wires no `usage` — verified.
  (3) goes red because the ceiling is inside the run loop at `tool_loop.ts:290-301` — verified.
- **Finding — the strongest objection in the document.** `promptCharsOf` cannot be total over
  `AIMessage` and be a price. `AIMessage.parts`
  (`packages/ai/src/types/ai_provider_contract.ts:63-83`) carries INVARIANT I14 in its own
  docblock: "`content` is always the textual projection of `parts` ... An image contributes
  no text, deliberately", and it enumerates "the eight places that measure `content.length`
  ... all measure TEXT, and the text stays exactly where it was." A meter total over that
  shape (a) double-counts every text part and (b) prices an image's base64 payload as prompt
  characters. Rewriting `assembledPromptChars` to call it, as the Mechanism section says
  ("so the base prompt and the loop's turns are measured by one ruler"), changes
  `enforceCostGate`'s reservation for every vision request by orders of magnitude. There is a
  live architectural guard on the projection —
  `packages/ai/tests/@architecture/boundaries/ai_invariant_14_content_projection.spec.ts`.
  The two halves are measured differently *by design*; "one ruler" is not available, and the
  totality argument is precisely what walks into the wall. The salvageable version is a
  narrow `assistantTurnChars(message)` that counts `content` plus `toolCalls[].name +
  arguments` and explicitly excludes `parts` and `role`, with the exclusion stated as a rule
  rather than as a field the destructure happens not to use.

### D2-I3: A stream reports its ending once, from a total map over a vocabulary with a member for every ending it can observe

- **Inexpressibility holds**: holds for (a), (b) and (d); **NO** for (c). The claim is that
  "the terminal report (audit reason plus session metric) is emitted from a `finally`". The
  session metric can be: `#emit` (`companion_stream.ts:376-384`) is fire-and-forget with its
  own `.catch(() => {})`, so moving line 362 into the finally is safe and closes the metric
  half of #140. The **audit row cannot**: it is written by the controller
  (`ai_companion_controller.ts:699 #auditStream`, called from `perform` at `:277`) off
  `run()`'s **return value**. A rejection from `writer.writeFragment` at
  `companion_stream.ts:243` or `flush` at `:269` never returns, so no placement inside
  `companion_stream.ts`'s finally produces a row. Closing it needs either the runner to take
  an audit dependency (a contract change the Mechanism section does not list) or the
  controller's `#auditFailure` early return at `:725`
  (`if (!(error instanceof AIException)) return`) widened — which is exactly what the pack's
  *impact* lens recommends and which no invariant here proposes.
  Worse, if the audit *were* moved into the finally: `AiAuditWriter.append` throws
  `AIException('audit_write_failed')`, and a throw inside a `finally` **replaces** the
  in-flight socket exception. That is R12 — the very defect D2-I6 exists to remove —
  reintroduced in a different file by this invariant.
- **Rebuilds something that ships**: partially, and the Guard section understates what
  exists. It says "The spec today checks names against constants, not reachability from
  code." The vocabulary→family direction already ships:
  `behavior_ai_metric_families.spec.ts:330` ("every outcome any companion vocabulary declares
  reaches a family") walks all of `AI_COMPANION_SESSION_OUTCOMES` through
  `isBridgedAiMetric` and carries its own anti-inert control
  (`assert.isFalse(isBridgedAiMetric('ai_companion_sessions_invented'))`). Control grep:
  `AI_COMPANION_SESSION_OUTCOMES` → 4 sites (`constants.ts:2262`,
  `isthmus/ai_metric_counters.ts:159`, spec `:21` and `:337`), against the control grep
  `AI_ROUTE_REASON_DEPTH` → 3 sites, which is the number the table itself predicts.
  Not a false "already ships" row (the table simply omits it), but the new work is smaller
  than advertised.
- **Hardwires something**: no. Adding `revoked` / `unreadable` to the shared vocabulary at
  `constants.ts:2262` is the right altitude and is correctly flagged as a published-surface
  decision.
- **Mutant is real**: mutants (1) and (3) yes — I read
  `resilience_companion_stream_releases_everything.spec.ts:519`, which does
  `await runner.run({...})` and discards the result, exactly as claimed. **The GUARD is
  inert.** "Extend the family spec so every member of each outcome vocabulary must be
  REACHABLE from its runner's ending map": under this invariant the ending map IS a
  `Record<Ending, MetricDecision>`, which TypeScript already forces to be total. A spec
  asserting the vocabulary is covered by that Record restates the compiler and stays green
  with a `revoked` member that no attribution branch can ever produce — the "existence check
  that still finds the symbol" form. The property that would catch it is reachability from
  the *attribution function's branches*, and no static form of that is offered.
- **Finding**: two. (1) `companion_stream.ts:269` is covered on the metric half only; the
  audit half of #140 is unaddressed by any invariant in this domain and the coverage table
  says "Covered". (2) The guard is inert against the defect it names.

### D2-I4: No await crosses a dependency seam without a deadline, and the deadline is a resolved number rather than an option

- **Inexpressibility holds**: **NO** for the spine half. Making
  `StreamExtensionOptions.timeoutMs` a required `number` does kill the conditional spread at
  `stream_extension.ts:477`, but it does not make core's fast path "unreachable from the
  spine": `packages/core/src/services/extensions/execute_extension.ts:109` is
  `if (!timeoutMs)`, so `timeoutMs: 0` — and `NaN` — is a `number` that takes the identical
  untimed path. `assertPositiveInteger('timeoutMs', ...)` at `validate_config.ts:304`
  protects the *config field*, not the *option*, and the option is constructed at three sites
  (`ai_chat_controller.ts:984`, `ai_extract_controller.ts:929`, and whatever a caller hands
  `runOneShot` as `options.stream` at `one_shot.ts:206`). For the claim to hold the type must
  be a branded positive integer, or core's `!timeoutMs` must become
  `timeoutMs === undefined`. The companion half (`withDeadline` on the read) is unaffected
  and stands.
- **Rebuilds something that ships**: no. `deadlineAfter` verified at
  `companion_stream.ts:399`, used at `:347`. `DEFAULT_AI_STREAM_TIMEOUT_MS` /
  `MAX_AI_STREAM_TIMEOUT_MS` genuinely do not exist: grep → 0 hits, against a control grep of
  `timeoutMs` across `packages/ai/src` → 25 hits including the seven defaulting siblings the
  analysis names. The absence claim is correct.
- **Hardwires something**: no — the `DEFAULT_*`/`MAX_*` pair plus `assertBoundedInteger`
  through `fail()` is the right shape, and `AI_COMPANION_READ_TIMEOUT_MS` is named rather
  than inlined.
- **Mutant is real**: mutant (2) yes. **Mutant (1) is mis-specified and would be red after
  the fix.** "A producer that neither yields nor returns must resolve
  `{ outcome: 'aborted', reason: 'timeout' }`" — a producer that never yields never commits,
  so `#classifyCaught` takes the `!run.committed` branch at
  `stream_extension.ts:901-905` and maps the timeout to
  `run.preflightError = 'provider_unavailable'`; `#runStream` then returns
  `{ outcome: 'failed_preflight', error: 'provider_unavailable' }` at `:503-509`. The spec as
  written pins an outcome the fixed code cannot produce, so it blocks the fix instead of
  protecting it.
- **Finding**: the required-`number` claim does not survive `!timeoutMs`, and mutant (1)
  asserts the wrong arm. There is also a missed fix-order consequence: the *correct* result
  of mutant (1) lands in the `failed_preflight` arm that `#emitOutcomeMetrics`
  (`stream_extension.ts:432-443`) counts as zero errors — so landing D2-I4 before D2-I3's
  `dialed` discriminator converts a hanging provider into a silent one. The fix-order table
  sequences D2-I4 before D2-I1 and D2-I3's vocabulary before any reclassification, but never
  D2-I3 before D2-I4.
  The self-assessment of the `check-ai-no-unbounded-seam-await.mjs` guard as "honestly WEAK,
  a source scan over two named seams" is accurate and is **not** a finding.

### D2-I5: A provider-supplied field is normalized at the one adoption seam, because a declared type is not a validation

- **Inexpressibility holds**: **NO**, and the mechanism does not typecheck as described.
  1. "The classification reused from `stop_reason.ts:82` (`classifyStopReason`)."
     `classifyStopReason(dialect: AiWireDialect, raw: string)` requires a dialect, and its two
     maps are keyed by **wire words** (`end_turn`, `refusal`, `stop`, `content_filter`,
     `length` — `stop_reason.ts:63-80`). The adoption seam sees `fragment.stopReason`, typed
     `AiStopDisposition`, which is the *output* of that classification. There is no dialect at
     the seam and no map keyed by disposition. What is required is a **new**
     `ReadonlyMap<string, StreamAbortReason>`, not a reuse — the "Already ships" row is right
     about the posture and wrong about the function.
  2. Replacing `ABORT_REASON_BY_STOP: Record<AiStopDisposition, StreamAbortReason | undefined>`
     (`stream_extension.ts:221`) with a `Map` **destroys a compile-time totality guarantee
     that ships today**: adding a sixth member to `AiStopDisposition` currently fails to
     compile at `:221`; after the change it silently falls to `'unknown'`. That is the exact
     control D2-I3 argues is essential ("adding a member without deciding what it counts does
     not compile"), traded away one invariant later. The form that keeps both is a runtime
     membership check on the untrusted value at the seam feeding the existing exhaustive
     Record — not a Map replacing it.
  3. The Honest limit says "the brand is nominal and a cast defeats it. The guard below is
     what makes the cast visible." The guard below is a `check-ai-invariant-11.mjs` extension
     over `emitAiGuardEvent` metadata *values*. It cannot see a cast anywhere. The stated
     compensating control does not compensate for the stated weakness, so the brand is
     unbacked.
  4. Minor scoping: "Nothing downstream of the seam accepts the producer's raw object" is
     true of `#pump`, but `toolLoop` sits *upstream* of it and reads the raw producer object
     directly — `fragment.event === 'tool_call'` at `tool_loop.ts:213`, `calls.push(fragment.toolCall)`
     at `:216`, `assistantText += fragment.data` at `:223`. Not the filed defect, but the
     "one adoption seam" phrasing is inaccurate.
- **Rebuilds something that ships**: no. Verified: `sanitizeStopReason` at
  `stop_reason.ts:112`, `sanitizeModelVersion` at `:140` applied at
  `stream_extension.ts:754`; `MAX_ISTHMUS_METADATA_VALUE_LENGTH = 256` at
  `packages/core/src/sdk/guard_audit.ts:78`, applied at `:104-105`. Their control grep for
  `check-ai-invariant-11.mjs` reproduces exactly: `emitAiGuardEvent` → 0, `metadata` → 0,
  `SPAN` → 9.
- **Hardwires something**: no.
- **Mutant is real**: (2) and (3) yes — `ABORT_REASON_BY_STOP` is a plain object literal at
  `stream_extension.ts:221`, so `'constructor'` resolves to a truthy `Function`,
  `isFatalStop` is false, and `run.reason` becomes a Function. **(1) contradicts the stated
  mechanism**: `stopReason: 'content_filter'` under the OpenAI vocabulary classifies as
  `'refused'` → `model_refused`, not `model_stop_unknown`. The expectation only holds under a
  disposition-keyed map, which is not what the Mechanism section describes.
- **Finding**: the reuse claim is a category error, the Map trades away an existing
  compile-time control, and the honest limit's compensating guard does not compensate.

### D2-I6: A composer owns the fail posture of every seam its published guarantee depends on

- **Inexpressibility holds**: **yes** for the throw. `gate_chain.ts:334` is the single
  `chain.auditFailure` call site (verified by reading `runAiGateChain` in full), so wrapping
  it does make "a failed failure-audit masks the original refusal" unwritable at any
  operation. The Honest limit about a seam that *hangs* rather than throws is accurate.
- **Rebuilds something that ships**: no. The three controller guards and the
  `audit_write_failed` short-circuit exist; the invariant correctly MOVES rather than
  authors.
- **Hardwires something**: no.
- **Mutant is real**: **NO**, on two counts, and the guard is worse than the mutant.
  1. The mutant asserts "429 with body `{ error: 'companion_too_many_streams' }` **and a
     `Retry-After` header**." `companion_too_many_streams` is thrown at
     `ai_companion_controller.ts:257-262` with no `retryAfterSeconds`, and the only producer
     of that option in the whole package is `services/provider_circuit.ts:429` (grep for
     `retryAfterSeconds` → 9 hits, all accounted for). `gate_chain.ts:338-339` therefore never
     sets the header for that code, so the `Retry-After` clause is red **after** the fix.
  2. The guard — "add `gate_chain.ts` and `stream_extension.ts` to `SCOPED_FILES` in
     `scripts/check-no-silent-catch.mjs`" — is not a list edit and is inert as a control.
     (a) `SCOPED_FILES` entries are resolved as `join(CORE, rel)` where
     `CORE = join(ROOT, 'packages/core')` (`check-no-silent-catch.mjs:18`, used at `:117`);
     an AI path added to that list reports "scoped file no longer exists". The script has to
     be generalised first.
     (b) I ran the shipped detector (`silentCatchLines`) over the two files. `stream_extension.ts`
     has **sixteen** silent catches — lines 427, 487, 547, **553**, 577, 587, 609, 642, 732,
     781, 790, 858, 889, 921, 937, 942 — and `companion_stream.ts` four (212, 279, 301, 370),
     essentially all deliberate best-effort swallows. Adopting the guard means annotating
     fifteen of them with `// silent-catch-ok: <reason ≥ 20 chars>`; line 553, the defect,
     then differs from its fifteen neighbours by one comment and will be annotated in the
     same migration pass.
     (c) The wrapper this invariant *demands* at `gate_chain.ts:334` is itself a silent catch
     and needs the same annotation. A control that cannot distinguish the sanctioned swallow
     from the defect is not a control.
     (d) "the body has no log, no metric, no rethrow **and no classifier call**" is not a rule
     the script has. `HANDLED` is
     `/\blogger\b|console\.|emitIsthmusEvent\(|emitMetric\(|warnMetrics\(|\bthrow\b|\?\.(?:error|warn|info|critical|fatal|debug)\(/`
     — so `catch { return { failed: classifyBreakerError(e) } }`, the **fixed** form, is
     flagged just as loudly as the broken one.
- **Finding**: the code change is the strongest in the domain; the guard and one clause of
  the mutant are not. Propose instead a targeted architectural spec (`chain.auditFailure`
  referenced only inside the wrapper — which the analysis already lists as a second half and
  which is the part that actually works) and drop the `check-no-silent-catch` extension, or
  scope it to a whitelist of exactly the two lines rather than two whole files.

### D2-I7: Leaving the pump cancels the provider call

- **Inexpressibility holds**: **NO**. "`StreamRun.reason` narrowed so it is not writable from
  the pump body" is not something TypeScript can express. `reason` is assigned by four
  sibling methods on the same class — `#onStopFragment` at `stream_extension.ts:863`,
  `#classifyCaught` at `:907` and `:912`, `#runStream` at `:461` — and `readonly` is not
  enforced across assignment in TypeScript, so a `{ readonly reason }` view is still
  assignable to `StreamRun` and the write still compiles wherever the full type is accepted.
  The only working form is handing `#pump` an `Omit<StreamRun, 'reason'>`, which then cannot
  be passed to `#commit`, `#writePreamble` or `#onStopFragment` without a restructure the
  invariant does not describe.
  Second bypass: the guard scans for `break` inside the `for await` body. `#pump` already
  exits with `return` at `:765` (the pre-commit `refuse` verdict), so an exit added later as
  `run.reason = 'x'; return` evades the scan entirely — and `return` is the more natural
  spelling for a post-commit exit that wants to skip the rest of the method.
- **Rebuilds something that ships**: no. `composeSignals` at `stream_extension.ts:663` and
  the `safeFetch` rail are correctly credited; the budget exit at `:798-800` is the model, as
  claimed.
- **Hardwires something**: no.
- **Mutant is real**: **yes**. Nothing in `resilience_stream_extension.spec.ts` today observes
  the producer's signal on the `fragment_rejected` exit; with the defect planted the run
  resolves `aborted / fragment_rejected` and the signal never fires, so the new assertion
  goes red. This is the cleanest mutant in the document.
  The Honest limit ("a host provider that ignores the `AbortSignal` cancels nothing") is
  accurate and is not a finding.
- **Finding**: the mechanism is a type control the language will not give. The invariant is
  still worth having as a single-exit refactor plus the spec, but it should be filed as
  "one function, pinned by a spec", not "does not compile".

### D2-I8: A control documented as a latency optimisation must shorten the wait, and one flag never carries two meanings

- **Inexpressibility holds**: explicitly disclaimed ("it does not become inexpressible. It
  becomes VISIBLE ... The load-bearing mechanism here is the spec, not the type"), and the
  disclaimer is accurate. Per the brief, **not a finding**.
- **Rebuilds something that ships**: no.
- **Hardwires something**: no.
- **Mutant is real**: yes. `pending` is set only at `companion_stream.ts:260` and read only at
  `:235` and `:284-285`; nothing schedules work, so a payload published at t=0 is written at
  the next tick. Reverting `void wake()` to `pending = true` makes a
  "payload frame precedes the first heartbeat" assertion red. Verified by reading the file.
- **Finding**: **CLEAN**, with one coordination note the fix-order table omits. The invariant's
  entire mechanism is one behavioural spec driven through a fake bus (`countingBus()` in
  `resilience_companion_stream_releases_everything.spec.ts`), one layer above the real Redis
  seam that D8-I6 independently finds mis-wired — `ai_provider.ts:302-308` binds
  `RedisManager` (arity 2) into a seam declaring `subscribe(channel, handler, options)`. The
  message handler still lands, so `wake()` would fire in production; but a spec that can only
  ever see the double is structurally blind to that seam, and D2's fix-order table names no
  dependency on D8-I6 even though both invariants change the same subscription.

## Coverage quality audit

The row count and the anchors are not re-litigated (machine-checked upstream). Judging
quality, six rows are nominal or rest on a mechanism I just refuted:

- **`companion_stream.ts:269` — nominal.** The row says "Covered by moving the terminal report
  into the `finally`." That covers the session metric. #140's headline harm is "**no audit
  row** and no session metric", and the audit row is written in a different file off a return
  value the throw destroys (`ai_companion_controller.ts:277`). The pack's own *impact* lens
  names the fix — widen `#auditFailure`'s early return at `:725` — and no invariant in this
  domain proposes it.
- **`one_shot.ts:89` — covered only under a mechanism that turns a shipped spec red.** See
  D2-I1.
- **`tool_loop.ts:286` and `:192` — rest on `promptCharsOf`, which I refute against
  INVARIANT I14.** The settle-side ruler needs a different design; the rows survive only in
  the narrow `assistantTurnChars` form.
- **`tool_loop.ts:217` — nominal for the confirmed framing.** #217's *mechanism* correction
  says outright "The root fix belongs in the two SSE adapters' accumulators, not in either
  consumer", and names `accumulateToolCalls` (`openai_sse.ts:120-141`) as the unbounded Map.
  D2-I1's guard is scoped to `packages/ai/src/gateway/`, which excludes it. The row's honesty
  about the wire ceiling being a prerequisite is right, but "Covered for retention" belongs to
  D1-I1, not here. Also unmentioned: capping `calls` at admission removes the true requested
  count from the drop log at `tool_loop.ts:246-250`, which `behavior_tool_loop.spec.ts:222`
  asserts on (`assert.match(logs[0], /dropping/i)`), so a separate drop counter is needed.
- **`stream_extension.ts:553` — covered by a guard that flags the fix as loudly as the bug.**
  See D2-I6(d).
- **`stream_extension.ts:841` — "Fully covered. Both halves collapse into the same
  `Map.get(...) ?? 'unknown'`."** True of the two filed halves and false of the cost: the Map
  also collapses the compile-time exhaustiveness the `Record<AiStopDisposition, …>` gives
  today. The row records a gain and not the loss.

Rows I judge genuinely well covered: `companion_stream.ts:172`, `:328`, `:260`,
`stream_extension.ts:772`, `:850`, `:477`, `tool_loop.ts:190`/`:191`/`:291`,
`gate_chain.ts:334`.

## What the analysis MISSED

1. **INVARIANT I14.** The single largest omission. `AIMessage.parts` ships with a written
   projection invariant and a live architectural guard
   (`ai_invariant_14_content_projection.spec.ts`), and D2-I2's "one ruler" mechanism violates
   both. Nothing in the document mentions I14, `parts`, or images.
2. **A new unvalidated constant relation created by D2-I1**: `AI_FRAGMENT_MAX_CHARS`
   (16_384) against `MAX_TOOL_ARGS_CHARS` (16_000) once the fragment bound measures the tool
   payload. Independent `assertBoundedInteger` calls at `validate_config.ts:1972-1981`; no
   relation asserted. This is R7 committed by the fix for R1.
3. **The audit half of #140.** No invariant closes it; the coverage table says "Covered".
4. **A missing fix-order edge: D2-I3's `dialed` arm must land with or before D2-I4.**
   A defaulted deadline converts a hanging provider into a `failed_preflight`, and that arm
   is the one `#emitOutcomeMetrics` counts as zero errors. The fix makes the incident silent
   in the metric family the runbook's `ai_errors_total minus ai_stream_disconnects_total`
   recipe reads.
5. **`check-no-silent-catch.mjs` is rooted at `packages/core`**, and the AI files carry 20
   pre-existing best-effort swallows that would need annotating. The guard as described
   cannot be adopted as a list edit and, once adopted, is defeated by a 20-character comment.
6. **The `.data.length` ban's collateral**: three legitimate call sites inside the scanned
   directory, and the destructured spelling already present at `sources_frame.ts:63-64`.
7. **False "already ships" claims: none found.** I checked eight of the twelve rows against
   the tree — `attributeAbort` (`stream_extension.ts:990`), the `ReadonlyMap` +
   `classifyStopReason` posture (`stop_reason.ts:63-85`), the two sanitizers (`:112`, `:140`),
   `MAX_ISTHMUS_METADATA_VALUE_LENGTH` (`core/src/sdk/guard_audit.ts:78,104-105`),
   `deadlineAfter` (`companion_stream.ts:399`), `#drainBounded`
   (`embedding_ingestion_service.ts:532,541`), `AI_ROUTE_REASON_DEPTH`
   (`model_router.ts:287` + the spec), `resolveOneShotChars` (`one_shot.ts:105`) — and all
   eight hold. The `check-ai-invariant-8.mjs:9-12` and `check-ai-invariant-11.mjs` grep
   claims reproduce exactly. This ledger is materially more reliable than the previous
   bundle's. The one direction it is wrong in is *under*-claiming
   (`behavior_ai_metric_families.spec.ts:330`, item 8 below).
8. **An already-shipped guard listed as new work**: the vocabulary→family "second direction"
   at `behavior_ai_metric_families.spec.ts:330`, complete with its own anti-inert control.
   D2-I3's genuinely new part is code-reachability, which is smaller than the Guard section
   implies — and, as filed, inert.
9. **Trivial**: `attributeAbort` is at `stream_extension.ts:990`, not 989.

## What I did not verify

I read, in full: the analysis, the input pack, `one_shot.ts`, `output_gate.ts` (head),
`tool_loop.ts:175-310`, `companion_stream.ts:140-400`, `gate_chain.ts:255-360`,
`stream_extension.ts:420-520` and `:740-1010`, `stop_reason.ts:40-175`,
`ai_provider_contract.ts:60-200`, `ai_companion_controller.ts:250-300` and `:695-745`,
`execute_extension.ts:95-140`, `scripts/check-no-silent-catch.mjs` in full, and the head of
`scripts/check-ai-invariant-8.mjs`. I read the four specs named inert
(`behavior_gate_chain_order.spec.ts:115-131`, `security_ai_cost_tool_loop_billing.spec.ts:125-140`,
`behavior_tool_loop.spec.ts:215-245`, `resilience_companion_stream_releases_everything.spec.ts:360-540`)
and `behavior_one_shot_drain.spec.ts:120-200`, and confirmed each drives the condition and
looks at the wrong thing.

I **ran** exactly two things: `node scripts/check-no-silent-catch.mjs --self-test` (OK), and
the script's exported `silentCatchLines` against four AI gateway files to produce the
16/4/0/1 counts quoted above. I did **not** run `npm run test`, `npm run gate -- ai`,
`npm run check`, or any typecheck. Every claim about what does or does not compile —
the `deps.usage` scope point, the `{}`-is-not-`never` point, the `readonly`-assignability
point, the `Record`-vs-`Map` exhaustiveness point — is reasoned from the source and the root
`tsconfig.json`, not observed from a compiler run; they are stated precisely enough to be
falsified in one `npm run gate -- ai`.

I did not measure the reservation question (open decision 4) and take no position on it.
I read D1-wire-and-providers only far enough to confirm D1-I1 genuinely proposes the wire
ceiling D2's fix-order table depends on (it does, with `WireAccumulator`/`WireBudget` and
`readProviderBody`), and D8-companion only far enough to read D8-I6 in full. I did not read
the other ten sibling analyses, so a conflict between D2 and D3/D4/D5/D13 over
`tool_loop.ts`, `one_shot.ts` or the cost gate would not have been visible to me.
