# D4-tools-and-hitl — adversarial review

## Verdict summary

Six of the eight invariants have a real defect in them; two (D4-I4, D4-I7) survive all four
questions. The analysis is unusually honest — every "not by type" admission I checked is
accurate, its api-extractor claims are exactly right, and none of its fifteen "already ships"
rows is false. The single strongest objection is that **D4-I1 does not remove the 403 it is
built to remove; it moves it.** With `tool_gate.ts:302` turned into a challenge, the approved
re-submission replays round 1, `verifyToolConfirmation` matches the still-live token, `claim()`
returns `replay/settled`, and `assertClaimUsable` (`tool_gate.ts:369-375`) throws the same
`tool_confirmation_invalid` — a choke point D4-I1 never mentions. Its mutant spec asserts a
plan-level `{ kind: 'challenge' }` and is structurally incapable of seeing that. Every downstream
claim that rests on I1 (the cluster-7 severity revision medium→low, the deferral of the
retention fix to second place, the whole Fix-order table's first row) rests on an unestablished
premise. Second strongest: the identical count-decides confirmation shape ships one file over at
`ai_extract_controller.ts:433`, outside both the proposed choke point and the proposed guard.

## Per-invariant findings

### D4-I1: The confirmation decision is a function of "does a presented token authorize THIS exact call", and nothing else.

- **Inexpressibility holds**: **NO** — two bypasses, one of them shipped today.
  1. `packages/ai/src/gateway/ai_extract_controller.ts:433` writes `confirmations.length > 0` as
     the branch that routes the whole extraction request into `#release` rather than `#replay`.
     `packages/ai/src/gateway/ai_extract_controller.ts:1497-1514` then carries the *same* refusal
     posture — `verifyToolConfirmation` returns null → `emitAiGuardEvent('guard.ai_tool_confirmation_unmatched', { … presented: confirmations.length })`
     → `throw new AIException('tool_confirmation_invalid', …)` — under a comment at `:1499-1501`
     that names the tool path as its model ("the same posture the tool path takes and for the same
     reason"). D4-I1's mechanism changes one function in `tool_gate.ts`; its guard is specified as
     "an architectural spec … that reads `tool_gate.ts`". The bug is therefore fully writable — and
     fully written — at a line neither reaches. On the extract path a stray review token does not
     merely kill the mutation path, it kills the extraction path, because `:433` gates whether the
     request is even served.
  2. Their own stated weak half (the caller keeps the array for telemetry) is accurate and is not
     a finding.
- **Rebuilds something that ships**: no. Control grep: `resolveActionConfirmation` over
  `packages/ai` returns the definition at `tool_gate.ts:260`, one production caller
  (`tool_executor.ts:397`) and three spec files — so the grep works, and the same pattern run over
  `packages/ai/etc/` returns nothing for it while returning `requiresConfirmation` at
  `ai.api.md:693` / `ai.tools.api.md:41` and `validateToolInput` at `ai.tools.api.md:98`. The
  "internal, not in either golden" claim is correct.
- **Hardwires something**: no.
- **Mutant is real**: **NO at the altitude claimed.** Planting `if (presented.length > 0) throw`
  back into `resolveActionConfirmation` does turn the proposed
  `behavior_tool_confirmation_second_action_challenges.spec.ts` red — but that spec asserts the
  *plan* returns `{ kind: 'challenge' }`, while the invariant's altitude argument asserts a
  *system* outcome ("the cap's worst case is one extra challenge round-trip", severity medium→low).
  Trace the system outcome: `tool_loop.ts:271-274` emits the challenge frames and `return`s, ending
  the stream; the client re-submits; the shipped conversation memory persists only
  `{ role: 'user' } / { role: 'assistant' }` string pairs
  (`conversation_memory_service.ts:255-256`, `append` at `:276-281` takes
  `exchange: { user, assistant }`) — **no tool-call or tool-result turns** — so nothing tells the
  model that `cancel_booking(BK-1)` already fired. It re-proposes BK-1, T1 still verifies inside its
  300 s TTL, `#claimAndAuditIntent` (`tool_executor.ts:438`) gets `replay/settled`, and
  `assertClaimUsable` (`tool_gate.ts:369-375`) throws `tool_confirmation_invalid`. This is the
  follow-on the pack's own impact lens states verbatim ("re-presenting the token now trips the
  replay-'settled' refusal in assertClaimUsable, and dropping it re-challenges the action that
  already fired") and the analysis never engages with it. This is the "assertion on a level the
  claim does not live at" form: a unit assertion standing in for an end-to-end property.
- **Finding**: the invariant's mechanism is one file wide against a two-file defect, and its
  headline consequence is unestablished. Before this ships, D4-I1 needs either (a) a settled-replay
  hand-back or a per-round consumed-token set so a challenged second action can actually complete,
  or (b) an explicit statement that the 403 relocates from `:302` to `:374` and that the cluster-7
  severity revision does not follow. The mutant spec must be end-to-end (submit, approve,
  re-submit, assert the second effect runs), not plan-level.

### D4-I2: One shape checker for a tool definition, consumed by both the boot validator and the request-time registry.

- **Inexpressibility holds**: mostly yes, with one unnamed hole. The divergence bug genuinely
  becomes unwritable (one list). But `ToolDefinitionField`'s totality over `AIToolHostDefinition`
  is weaker than stated: four of the fields the checker must name (`name`, `description`,
  `inputSchema`, `mode`) are **inherited** from `AIToolDefinition`, declared in
  `packages/ai/src/types/ai_provider_contract.ts:113`, a different file and a different owner.
  A contract spec that parses the `AIToolHostDefinition` interface body sees only `handler`,
  `requiresConfirmation`, `summarizeArgs`, `parseInput`; a field added to the wire-facing parent
  drifts silently. The analysis's own R3 root is "a hand-rolled shape check over a type owned by
  someone else" — the proposed totality spec inherits that ownership problem.
- **Rebuilds something that ships**: no. Control grep: `assertToolDefinition` over `packages/ai`
  returns exactly one file (`src/validate_config.ts`), confirming the two checkers are genuinely
  independent. Note the path is `src/validate_config.ts`, not `src/config/validate_config.ts`.
- **Hardwires something**: no. One precision error worth carrying: the analysis says "six fields at
  boot". `assertToolDefinition` (`validate_config.ts:1997-2024`) checks **seven** — `name` (:2003),
  `description` (:2006), `inputSchema` (:2009), `handler` (:2012), `mode` (:2015),
  `requiresConfirmation` (:2018), `parseInput` (:2021). The framing also conceals that
  `summarizeArgs` is shape-validated by **neither** path, so the unification silently fixes a
  field the document never claims to be fixing.
- **Mutant is real**: **NO, for the class the invariant exists to stop.** The named asymmetric
  mutant (a dynamic `mode: 'write'`) does go red. But the spec is specified as "a table of
  malformed definitions each driven through BOTH package entry points … **asserting identical
  accept/reject verdicts**" — a purely *relative* assertion. Delete the `mode` arm from
  `checkToolDefinition` entirely and both entry points accept the malformed tool, the verdicts stay
  identical, and the spec stays green with the original defect fully restored. That is the
  counting-rule form: the guard measures agreement, not correctness. Each table row needs an
  absolute expected verdict alongside the agreement check.
- **Finding**: two fixes required — absolute per-row verdicts in the contract spec, and a totality
  check that spans `AIToolDefinition` in `types/ai_provider_contract.ts` as well as
  `AIToolHostDefinition`.

### D4-I3: A tool is advertised to the model if and only if it is executable, and `requiresConfirmation: false` is not spellable.

- **Inexpressibility holds**: for `requiresConfirmation: false`, **yes** — narrowing to `?: true`
  is a genuine compile error and the boot `fail()` plus the runtime refusal at `tool_gate.ts:159`
  cover the untyped host. For the iff, **NO**: the statement is false by construction at
  `packages/ai/src/gateway/tool_gate.ts:96`. `advertisedTools` ends `.slice(0, MAX_TOOL_DEFS)`
  (`MAX_TOOL_DEFS = 64`, `constants.ts:909`), while `resolveKnownTool` (`tool_gate.ts:114`)
  resolves against the **uncapped** `fullSet` returned by `resolveToolRegistry` (`tool_gate.ts:72`)
  and that is what `tool_executor.ts:174` passes it. A registry of 70 tools leaves tools 65-70
  executable and never advertised. The unified predicate does not close this, because the cap is not
  in the predicate — so "advertise and execute cannot disagree" is not what the mechanism delivers.
- **Rebuilds something that ships**: no. Verified `advertisedTools` at `tool_gate.ts:86-102` filters
  on kill-switch + `summarizeArgs` only, and `assertActionAllowed` at `:146-162` adds the
  `requiresConfirmation === false` arm. The divergence is real and D4-I3 extends rather than
  rebuilds, as claimed.
- **Hardwires something**: no — it removes hardwiring. `ACTION_REFUSALS` is today
  `Record<string, string>` (`tool_gate.ts:177`) and the tightening to `Record<ActionRefusalReason, string>`
  is an improvement. Two mechanical consequences the analysis does not state: `denyAction`'s third
  parameter is `reason: string` (`tool_gate.ts:165`) and must be narrowed too, or the totality is
  decorative; and the `default:` member (`:199`) plus the `?? ACTION_REFUSALS.default!` fallback
  (`:170`) become unreachable under a total Record and should go.
- **Mutant is real**: **partly.** The iff spec goes red on the `requiresConfirmation: false` shape —
  verified that no shipped spec pins that branch (`behavior_tool_gate.spec.ts:119-164` covers only
  the kill-switch loop at `:125-143` and `summarizeArgs` at `:145-157`). But the spec drives
  `advertisedTools([t], cfg)` with a **single tool**, so it is structurally incapable of ever
  exercising `MAX_TOOL_DEFS` and cannot see the divergence above. And the second guard — extending
  `docs_ai_surface_documented.spec.ts` (whose `sanityKeys` for `AIToolHostDefinition` sit at line
  **240**, not ~241-246) with "a prose assertion that … agree on the word 'refused'" — is a
  word-presence check, the existence-check form: a rewritten tsdoc reading "refused only when the
  kill-switch is off" satisfies it while still advertising the flag as usable.
- **Finding**: restate the invariant as "the *config-shape* predicate is shared", not "advertised
  iff executable"; add a matrix row with more than `MAX_TOOL_DEFS` tools, or move the cap into the
  predicate; replace the word-presence docs assertion with something that cannot be satisfied by a
  sentence that still advertises the flag.

### D4-I4: Text a human is shown in order to authorize an effect is either whole or refused.

- **Inexpressibility holds**: they say outright "**this makes the bug tripwired, not
  uncompilable**", and that admission is accurate. Not a finding.
- **Rebuilds something that ships**: no. Both sites verified: `tool_gate.ts:343-345` and
  `review_gate.ts:182-184`, both against `AI_TOOL_ARGS_SUMMARY_MAX_CHARS` (`constants.ts:1032` =
  500). The unfiled mirror is real, and the grep that found it (`AI_TOOL_ARGS_SUMMARY_MAX_CHARS`
  over `packages/ai/src`) returns exactly those two truncation sites plus the two docblock
  references, so the "two sites, one rule" claim is exact.
- **Hardwires something**: no.
- **Mutant is real**: **yes.** A `summarizeArgs` returning 620 characters against a
  `security_action_summary_never_partial.spec.ts` asserting `renderActionSummary` throws
  `tool_action_disabled` does go red against the shipped `text.slice(...)`. Confirmed no shipped
  spec asserts anything about the over-length branch on either site.
- **Finding**: CLEAN on all four. Two secondary notes, neither fatal. (1) The *guard* is
  overdescribed: "fails on any `slice(` applied to a value that flows to a `summary` field" claims
  dataflow a source scan cannot compute, and `tool_gate.ts` carries seven `.slice(0, 64)` calls
  (`:118, :168, :279, :289, :305, :367, :470`) that any regex must exclude — so it will be narrow,
  and a narrow regex is evaded by `substring`, `[...text].slice()`, or a one-line helper. The
  behavioural mutant is what carries this invariant; say so. (2) "every caller on a confirmation
  path maps `over_bound` to a refusal" is loose for the review site: `renderSummary` throws a plain
  `Error` that the runner turns into an `unavailable` verdict (`review_gate.ts:168-171`), not a
  typed refusal.

### D4-I5: A durable record states only what the system observed.

- **Inexpressibility holds**: **NO.** The proposed `ToolRunOutcome` is missing a fourth member the
  shipped code already distinguishes. `runWithAbort` (`packages/ai/src/services/tool_executor.ts:572-577`)
  rejects with `'tool handler aborted before it started'` when the composed signal is already
  aborted at entry — the handler **never ran**, so the effect definitely did not happen — and
  `composeToolSignal` (`:601-609`) makes that reachable whenever the parent signal aborts between
  the ledger claim (`:266`) and the handler start. Under D4-I5 that lands in `indeterminate`, the
  ledger is not called, the row stays `claimed`, and `assertClaimUsable` tells the human "whether it
  took effect is unknown" about an effect the system observed did not run. Today's code writes
  `failed` there, which is *correct*. So the invariant's own statement — "a durable record states
  only what the system observed" — is violated by its own vocabulary, and this is R6 (absence
  conflated with a value) reappearing one level up inside the fix.
  Second, the mechanism is not callable as written. `classifyToolRunFailure(error, timedSignal, parentSignal)`
  is placed in the catch at `:323`, but `timed` is declared at `:298` **inside** the `runScoped`
  callback and is out of scope there. And the composed signal cannot itself tell timeout from
  parent-abort — `composeToolSignal` aborts one controller from either source (`:610-612`) — so the
  classifier must read the outer `signal.aborted`, a heuristic over two booleans that no type
  constrains. `if (failed) ledger.fail(...)` genuinely stops compiling; *a wrong classification does
  not*, and the document claims closure it does not have.
- **Rebuilds something that ships**: no. Control greps: `'unknown'` over
  `packages/ai/src/gateway/audit_seam.ts` → 0 hits, against the same file's `outcome` union present
  at `:254` — the empty grep has its control. `RETRYABILITY` is already
  `Record<AIErrorCode, 'fatal' | 'retryable'>` (`ai_exception.ts:402`), so a new code does force an
  explicit classification, and `tool_action_unavailable: 'retryable'` is exactly at
  `ai_exception.ts:493` as claimed. `audit_seam.ts:262` "Handler wall-clock milliseconds" and
  `:238` "the invoked tool's registered name" both verified.
- **Hardwires something**: no. One golden-churn correction: `AI_ERROR_CODES` is rendered in the
  golden as a full literal tuple at `packages/ai/etc/ai.api.md:40`, so adding
  `tool_action_indeterminate` **does** move the golden and needs `api-extractor run --local`.
  Open decision 4 lists only D4-I3 and D4-I8 as needing it.
- **Mutant is real**: mutants (1) and (2) yes. Verified `behavior_tool_executor.spec.ts:192-204`
  asserts only `assert.include(turn.content, 'tool_execution_failed')` — and it is doubly inert,
  because it drives a `readTool` with no ledger wired at all, so the mutant cannot touch the arm
  under test. Verified `security_action_ledger_at_most_once.spec.ts:312-326` asserts
  `aiCode === 'tool_action_unavailable'` and so does pin the shared-message defect. Mutant (3) —
  "two 40ms tools in one round; assert the second's audited `latencyMs` is under 30ms" — is a
  wall-clock race and will flake on a loaded runner; it is also the *only* mechanism for the
  latency half, which the analysis admits.
- **Finding**: add a fourth member (`{ kind: 'not_started' }` → ledger `fail`, audit `outcome:
  'failed'`, which is what ships today and is right), hoist the composed-signal state so the
  classifier is callable at `:323`, and stop claiming compile-time closure for a classification
  that is two booleans and a judgement.

### D4-I6: A durable column's width and the bound the code applies before writing it are one fact.

- **Inexpressibility holds**: they say "not by type — a string is a string". Accurate, not a
  finding.
- **Rebuilds something that ships**: no. Control greps: `model: ` over
  `packages/ai/src/gateway/audit_sinks.ts` returns six mappings including `:242 model: event.toolName`;
  `slice(0,` over `packages/ai/src/services/ai_audit_writer.ts` returns **zero**. Nothing bounds the
  value today, exactly as filed.
- **Hardwires something**: **YES — it hardwires more than it removes.** The proposal is
  `AI_TOOL_NAME_MAX_CHARS = 64` "replaces the four literal 64s", and the NEW root asserts "three
  copies of one bound … tool_gate.ts:118, :168, :470 and tool_input.ts:102". The actual count of
  `slice(0, 64)` in `packages/ai/src` is **20 sites across 11 files**: `tool_gate.ts:118, :168,
  :279, :289, :305, :367, :470`; `tool_input.ts:102`; `cost_gate.ts:469, :478`;
  `reference_gate.ts:230, :273`; `review_gate.ts:152`; `field_predicates.ts:161`;
  `structured_output.ts:442`; `ai_extract_controller.ts:1505`; `model_allowlist.ts:23`;
  `ai_provider_registry.ts:38`; `ai_rate_limiter.ts:131`; `ai_compliance_service.ts:478`. The 64 is
  a **guard-metadata string bound**, applied to schema names, provider names, model names, reasons,
  ops, kinds and triggers — not a tool-name bound. Naming it `AI_TOOL_NAME_MAX_CHARS` and
  converting 4 of 20 leaves the same magic number in 16 places under a name that does not describe
  it, and creates a second name for one quantity — the R7 shape the analysis itself confirms
  elsewhere. The 3-4 undercount against 20 is the stale-baseline failure mode the verification pass
  already caught in the previous bundle.
- **Mutant is real**: the *behavioural* one yes (a 300-char name against a fake sink that throws
  over 255 does go red — `#auditToolSafe` at `tool_executor.ts:502-504` swallows it today). The
  **anti-recurrence guard is inert**: it is specified as "parse
  `stubs/migrations/0001_create_ai_audit_logs_table.stub`", but `ai_audit_logs` is defined across
  **three** stubs — `0001` (`op`, `outcome`, `reason`, `provider`, `model`),
  `0004_add_ai_audit_v2_columns.stub:35` (`table.string('model_version')`, `tableName = 'ai_audit_logs'`
  at `:7`), and `0006_add_ai_audit_derivation_column.stub` (`table.text('derivation')`). Every
  column since the first has arrived by ALTER stub, and a guard that reads only the CREATE stub
  cannot see a column added or widened in one — which is precisely the recurrence it claims to
  prevent ("a red spec the moment a column is added or widened"). This is the structural-scan-over-
  the-wrong-file-set form, and the model spec they cite,
  `contracts_embeddings_ddl_matches_migration.spec.ts:25-33`, reads **two** migration files by
  explicit `new URL(...)` for exactly this reason.
- **Finding**: rename the constant to what it bounds (a guard-metadata string ceiling) and convert
  all 20 sites or none; make the DDL guard enumerate every stub whose `tableName` is
  `ai_audit_logs` rather than naming `0001`.

### D4-I7: The action ledger holds no tenant content, by type; and no retained row lacks a named reclaimer.

- **Inexpressibility holds**: **yes.** Verified the `result` column has exactly two writers —
  `settle` (`action_ledger.ts:181`) and `fail` (`:203`, already slicing its reason to 200 at `:205`).
  Dropping the parameter from `settle` and narrowing `fail`'s to a literal union genuinely makes
  `settle(t, k, resultTurn.content)` a compile error, and `#lookup`'s projection (`:247, :260`) and
  `ActionClaim.result` (`:86`) are the only readers.
- **Rebuilds something that ships**: no. Control grep: `sweepExpired|purgeUser|actionLedger` over
  `packages/ai` — `sweepExpired` returns **exactly one hit**, its own definition at
  `action_ledger.ts:237`, no caller in `src/`, `commands/`, `providers/` or `tests/`, while the same
  grep returns 60+ hits for its siblings, so the empty result has its control. And the "already
  ships" row is accurate: `purgeTenant` reaches the ledger at `ai_compliance_service.ts:199-201`,
  `autoPurge` at `:295-297`, and `purgeUser` (`:219-253`) genuinely does not.
- **Hardwires something**: no.
- **Mutant is real**: **yes, both.** `security_action_ledger_at_most_once.spec.ts:180-191` is
  verbatim as described — its title claims a system property ("a settled effect replays its
  recorded result instead of re-running") that no production caller performs, and its assertion
  `assert.equal(replay.result, '{"cancelled":"BK-1"}')` is green today at the ledger level. The
  cleanest inert guard in the domain, correctly identified.
- **Finding**: CLEAN on all four. One visibility gap against the document's own promise that "this
  rebuild is partly a spec rewrite and that has to be visible, not silent": it names only `:180`.
  The `settle` signature change also breaks `:174` (`settle(TENANT, KEY, '{"ok":true}')`), `:190`,
  `:320`, and dropping `ActionClaim.result` breaks `:204` (`assert.isNull(replay.result)`) — five
  call sites in that one file. List them, or the first `npm run gate -- ai` after the change reads
  as a surprise rather than a plan item.

### D4-I8: A host hook's return is ADMITTED by a total function or refused; it is never repaired.

- **Inexpressibility holds**: **yes, and I verified it by running tsc** rather than reasoning about
  it. Under `parseInput?: (raw: unknown) => Record<string, unknown> | undefined`, an `async`
  implementation fails with `TS2322: Type 'Promise<{ x: unknown; }>' is not assignable to type
  'Record<string, unknown>' — Index signature for type 'string' is missing in type 'Promise<…>'`
  (Promise is a declared interface, so it gets no implicit index signature). A sync return, a
  Date-bearing return, and a hand-rolled thenable object literal all still compile — which is
  exactly the split the invariant claims: the type closes `async`, the runtime admit function
  closes the rest.
- **Rebuilds something that ships**: no. Control grep: `parseInput\(|deepSanitize\(|validateToolInput\(`
  over `packages/ai/src` returns `validateToolInput` with exactly **one** production caller
  (`tool_executor.ts:178`) and `tool.parseInput` invoked at exactly **one** site
  (`tool_input.ts:71`). There is no bypass caller — the choke-point claim is exact. The
  `deepSanitize` calls in `structured_output.ts:215, :278` and `schema_check.ts:231` are the output
  mirror and are correctly left out of scope.
- **Hardwires something**: no.
- **Mutant is real**: **yes.** Verified `security_tool_input_validation.spec.ts:152-177` constructs
  only synchronous validators (`(raw) => ({...raw, extra: true})` and a throwing one), so nothing
  today exercises a thenable return, and the `{}`-to-handler path has no spec. The named mutants
  (an `async parseInput` cast past the type; `(raw) => ({ startsAt: new Date(...) })`) both go red
  against an admit function that rejects them.
- **Finding**: CLEAN on all four, with one caveat that belongs in the plan rather than as an
  objection: narrowing to `Record<string, unknown> | undefined` also forbids a `parseInput` that
  legitimately returns an array, which `validateToolInput:80` refuses at runtime today anyway — so
  it is consistent, but it is a second breaking narrowing on the same field and the Open-decisions
  entry should say so.

## Coverage quality audit

Not re-counted (the table is machine-checked). Judging quality, four rows are nominal rather than
real:

- **`packages/ai/src/gateway/tool_confirmation.ts:186` → D4-I1.** The weakest row in the table. All
  three confirmed framings (#200, #209, #216) and every one of the eight panel corrections on them
  are about the **retention policy**: keep-oldest at `:185-186`, no expiry filter before the cap
  (`parseToolConfirmationHeader` checks only length and printability, `:183-184`; expiry is not
  checked until `verifyToolConfirmation:156`), and a per-round constant applied to a
  per-conversation list (`MAX_TOOL_CONFIRMATIONS_PER_REQUEST = MAX_TOOLS_PER_ROUND`,
  `constants.ts:1029`). D4-I1 changes **none** of that; it changes what happens *after* the drop.
  The row admits this and defers the retention change to "hygiene that lands second" — but the
  retention change then has no invariant, no mechanism, no mutant and no guard anywhere in the
  document, and its whole justification is the mitigation D4-I1 is supposed to provide, which
  (see D4-I1 above) is not established. Three of fourteen locations are filed against this row.
- **`packages/ai/src/gateway/tool_gate.ts:302` → D4-I1.** Covered by a mechanism whose stated
  consequence I refuted; the 403 relocates to `assertClaimUsable`.
- **`packages/ai/src/services/tool_executor.ts:332` → D4-I5.** Honestly marked "the mechanism is a
  spec, not a type", but the spec is a two-tool wall-clock race with a 30 ms margin, which is the
  weakest instrument in the document and is load-bearing alone.
- **`packages/ai/src/services/tool_executor.ts:232` → D4-I6.** The specific write is bounded, but
  the guard that is supposed to stop the class from recurring reads one of the three stubs that
  define the table.

## What the analysis MISSED

1. **The confirmation count-decides shape ships twice.** `ai_extract_controller.ts:433`
   (`confirmations.length > 0` selecting `#release` vs `#replay`) and `:1497-1514` (the same
   verify-null → `guard.ai_tool_confirmation_unmatched` with `presented: confirmations.length` →
   `tool_confirmation_invalid` throw, under a comment at `:1499` that explicitly adopts the tool
   path's posture). D4-I1's mechanism and guard are both `tool_gate.ts`-scoped. The document went
   beyond the pack to find the `review_gate.ts` truncation mirror for D4-I4 — the same sweep should
   have found this sibling, which is the higher-severity one, because on the extract path the stray
   token kills the read path rather than the mutation path.
2. **A second, unaddressed source of the advertise/execute divergence.** `advertisedTools` caps at
   `MAX_TOOL_DEFS = 64` (`tool_gate.ts:96`, `constants.ts:909`) while `resolveKnownTool`
   (`tool_gate.ts:114`) is handed the uncapped `fullSet` (`tool_executor.ts:174`). D4-I3's unified
   predicate does not reach it and its single-tool matrix cannot see it.
3. **`runWithAbort`'s "aborted before it started" is a knowable "did not run"**
   (`tool_executor.ts:574-576`, reachable via `composeToolSignal:606-608`). D4-I5's three-member
   vocabulary erases it into `indeterminate`/`claimed`, replacing a correct definite record with an
   incorrect "unknown". The one place the current code is *right* about a post-claim abort is the
   one place the fix makes it wrong.
4. **The `64` bound is 20 sites, not three.** See D4-I6. This is the same class of stale count the
   verification pass caught in the previous bundle, and it is inside the document's own NEW root.
5. **`AI_ERROR_CODES` is a rendered literal tuple in the golden** (`etc/ai.api.md:40`), so D4-I5's
   new error code is a third golden change, not "additive behind the public surface". Open decision
   4 undercounts.
6. **`summarizeArgs` is shape-validated by neither checker** — not by `assertToolDefinition`
   (`validate_config.ts:1997-2024`, which checks seven fields, not the six stated) and not by
   `isValidToolDefinition` (`tool_gate.ts:480-491`, four fields). D4-I2 fixes it as a side effect
   and never claims it; a "one list of fields" invariant should say which fields the list has.
7. **No false "already ships" claims found.** I sampled fifteen of the sixteen rows and every one I
   could check is accurate: `guard.ai_tool` registry entries are exactly 7
   (`ai_guard_registry.ts:412, 428, 444, 460, 476, 492, 524`); `ai_tools_check.ts:126-128` really is
   static-registry-only; `purgeTenant`/`autoPurge` really do reach the ledger and `purgeUser` really
   does not; `ai_confirmation_lifetime_relations.spec.ts:29-50` really does carry an anti-inert
   margin assertion; `contracts_embeddings_ddl_matches_migration.spec.ts` really is the right model
   (and reads two migration files, which is the lesson D4-I6 did not take). This is a materially
   better baseline than the previous bundle's.

## What I did not verify

**Read, at HEAD `e861abd`:** `tool_gate.ts` in full; `tool_input.ts` in full; `tool_confirmation.ts:140-269`;
`tool_executor.ts:150-430` and `:560-627`; `action_ledger.ts:60-309`; `audit_seam.ts:225-304`;
`ai_compliance_service.ts:180-310`; `validate_config.ts:1985-2034`; `define_config.ts:1396-1472`;
`ai_extract_controller.ts:325-355, :400-460, :1480-1530`; `review_gate.ts:165-186`;
`tool_loop.ts:250-319`; `ai_tools_check.ts:120-160`; `conversation_memory_service.ts:255-300`;
`constants.ts` (the tool block); the three `ai_audit_logs` migration stubs;
`behavior_tool_gate.spec.ts:30-70, :118-172`; `behavior_tool_executor.spec.ts:185-205, :430-490`;
`security_action_ledger_at_most_once.spec.ts:160-230, :295-340`;
`security_tool_input_validation.spec.ts:145-179`; `docs_ai_surface_documented.spec.ts:215-270`;
`ai_confirmation_lifetime_relations.spec.ts:25-55`;
`contracts_embeddings_ddl_matches_migration.spec.ts:1-45`; both api-extractor goldens (by grep).

**Ran:** one thing only — `npx tsc --noEmit --strict` over a four-case scratch file to settle
D4-I8's assignability claim (result quoted above). Every grep I cite was executed and each empty
one has the control I name.

**Did NOT run:** no build, no `npm run gate -- ai`, no unit suite, no integration suite. Every
"goes red" / "stays green" verdict above is from reading the spec body, not from planting the
mutant and observing — with the exception of the tsc case. The claims I am most confident in are
the ones where a shipped assertion literally encodes the value in question
(`security_action_ledger_at_most_once.spec.ts:180`, `:312`; `behavior_tool_executor.spec.ts:449`,
`:192`; `behavior_tool_gate.spec.ts:41`) and the ones that are arithmetic over grep output (the
20 `slice(0, 64)` sites, the three `ai_audit_logs` stubs, the 7 guard entries, `sweepExpired`'s
zero callers).

**Weakest link in my own review:** the D4-I1 headline. The step I could not run is whether a real
host's re-submission actually re-proposes the settled action. I established that the *satellite's*
memory carries no tool turns (`conversation_memory_service.ts:255-256, :276-281`), which is the
strong half; a host that persists full tool history in its own `messages` array would not hit the
replay. So the objection is "D4-I1 never analyses the `assertClaimUsable` interaction that its own
input pack names, and under the satellite's own memory the interaction bites" — not "the fix is
always wrong". I did not read `structured_output.ts`, `image_gate.ts`, `reference_gate.ts` or the
sibling domain analyses for cluster 3, so D4-I5's cross-domain fix-order claim is unchecked. I did
not read the other ~280 spec files; an inert guard I did not name may exist, and a spec I have not
seen may already cover something I called uncovered.
