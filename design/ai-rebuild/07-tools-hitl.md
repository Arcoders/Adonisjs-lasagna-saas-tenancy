# 07 Tools and the human in the loop: a refusal that relocates, and a ledger that must say less

Fourteen locations, seven high, four medium, three low, no criticals. Ten invariants, the most of any
rail except chat, and two exist only because the adversarial review refused the first draft's headline.

One shape runs through the rail. The shipped code is correct about the **effect** and careless about
the **record**: the at-most-once fence holds, and then the package decides an authorization question
by counting tokens, advertises one list and executes another, writes down a verdict it did not
observe, and stores host handler output in a column whose docblock says it holds no PII.

`19-execution.md` pins one constraint here to a wave: inside wave 4, T5's ledger arm lands before the
same abort vocabulary is patched in the image and reference gates. The other nine are unwaved there,
so section 5 is their order.

## 1. What already ships

- **The at-most-once fence is real and its constant relation is pinned.**
  `ai_confirmation_lifetime_relations.spec.ts:29-50` holds `TOOL_ACTION_LEDGER_TTL_MS >=
  TOOL_CONFIRMATION_TTL_MS` with an anti-inert margin assertion. Nothing here touches the fence.
- **Cross-flow contamination is already prevented**: the extraction path reads its own header
  `x-ai-extract-confirmation` (`ai_extract_controller.ts:335-343`). The review narrowed the claim on
  that basis, and the live defect is the *same-flow* stale token.
- **The rule T4 enforces is already written** at `tool_gate.ts:320-322`, refuse rather than show a
  human a partial prompt they might rubber-stamp; and **`runWithAbort`'s entry check is correct and
  stays** (`tool_executor.ts:573-576`), a signal aborted at entry being a knowable did-not-run.
- **Seven `guard.ai_tool` registry entries ship** (`ai_guard_registry.ts:412, 428, 444, 460, 476, 492,
  524`), and `ai_tools_check.ts:126-128` is a doctor check honest about being static-registry-only.
- **`canonicalizeToolArgs` (`tool_confirmation.ts:240-254`) already refuses what cannot be written
  down faithfully**, and `tool_input.ts:80-82` already refuses a non-plain-object `parseInput` return
  at runtime under the module's stated fail-closed posture (`:9`).
- **The guide is right where the docblocks are wrong**: `docs/guides/satellites/ai-tools.md:305-308`
  says "At-most-once, not exactly-once" and `:326-329` says an async `parseInput` is unsupported.
- **`purgeTenant` and `autoPurge` reach the ledger; `purgeUser` does not**, correct today by accident
  and correct after T7 by construction. **The DDL guard has a model**
  (`contracts_embeddings_ddl_matches_migration.spec.ts:25-33`), and a new error code cannot land
  silently, `STATUS_BY_CODE` (`ai_exception.ts:148`) and `RETRYABILITY` (`:402`) both being total.

## 2. The gap

**The package decides an authorization question by counting.** The docblock at
`tool_confirmation.ts:141-144` states the intent: a caller distinguishes "no confirmation" from "a bad
one" by the count of tokens presented. A client echoing one spent token is therefore refused for
presenting something rather than for presenting the wrong thing, and every later action in that
conversation is refused with it.

That shape ships twice, and the panel's correction moves weight toward the copy nobody filed.
`tool_gate.ts:302` is the location. `ai_extract_controller.ts:433` routes the whole extraction request
into `#release` versus `#replay` on `confirmations.length > 0`, and `:1497-1514` repeats the
verify-null refusal under a comment naming the tool path as its model. On the extract path a stale
review token does not kill the mutation path. It kills the read path.

**And the obvious fix moves the refusal instead of removing it.** Turn `:302` into a challenge alone
and the trace continues: `tool_loop.ts:270-274` ends the stream at the challenge and discards the
in-request messages, `conversation_memory_service.ts:255-256` reconstructs only user and assistant
string pairs so no tool turn survives a re-submission, the model re-proposes the settled action in
round one, the still-live token verifies, and `assertClaimUsable` (`tool_gate.ts:369-375`) throws the
same `tool_confirmation_invalid` one round earlier than before.

The rest of the rail is one decision each:

| Where | The line | What it means |
|---|---|---|
| Advertise versus execute | `tool_gate.ts:86-96` against `:146-162` | The advertised filter is kill-switch plus `summarizeArgs`; the refusal adds `requiresConfirmation === false`. Two lists, one claim. |
| The cap | `tool_gate.ts:96`, `constants.ts:909`, `tool_executor.ts:174` | `advertisedTools` caps at `MAX_TOOL_DEFS` while `resolveKnownTool` gets the uncapped set, so tools past 64 are **executable and never advertised**. |
| Two checkers | `validate_config.ts:2002-2023` against `tool_gate.ts:479-491` | Seven fields at boot, four at request time, the boot docblock (`:1993-1995`) delegating for exactly the fields the other omits. `summarizeArgs` is checked by neither. |
| The durable verdict | `tool_executor.ts:328`, `:332`, `:350`, `action_ledger.ts:187` | An aborted handler is recorded as a definite failure over a mutation that may have committed, the settled row can take the round's elapsed time, and the post-effect stage reuses the pre-effect retry message. |
| The ledger column | `tool_executor.ts:346`, `:351` | `ai_action_ledger.result` holds unredacted handler output nothing reads, under the "no PII" docblock (`action_ledger.ts:219-221`) that `purgeUser` relies on. |
| The host hook | `tool_input.ts:71`, `:86` | A `Promise` becomes an empty object and the handler runs with no arguments; a `Date` is flattened. The panel corrected this twice: the argsHash collision belongs to `canonicalizeToolArgs`. |
| The header | `tool_confirmation.ts:183-186`, `constants.ts:1029` | Entries drop keep-oldest, before the expiry filter that would free the slots, against a per-round constant used as a per-conversation budget, and silently. |
| The audit row | `tool_executor.ts:232` | A model-authored name reaches an unbounded `varchar(n)`, so an attacker picks whether their probe is auditable by picking a name length. Per the panel the denial holds; what is lost is the durable row. |

## 3. The invariants

T*n* is analysis invariant D4-I*n*, so T5 is D4-I5 and other documents cross reference by that id.
Three carry every field; the rest compress the tail into argued prose, in the shape of `04-carrier.md`
invariants C3 to C7, since none of this rail's locations is a critical.

### T1. The confirmation verdict is "does a presented token authorize THIS call", and no control flow may read the count

**Statement.** One function in `packages/ai/src` calls `verifyToolConfirmation`, returning
`MintedConfirmation | null` and emitting `guard.ai_tool_confirmation_unmatched` itself on null. The
renamed `decideActionConfirmation` receives that value and has no token array in scope,
`tool_confirmation_invalid` is thrown at two whitelisted anchors, neither an unmatched-token branch,
and on the extraction path an unmatched token routes to the ordinary service path.

**Altitude.** Four filed defects across two files (#196 at `tool_gate.ts:302`, #200/#209/#216 at
`tool_confirmation.ts:186`, whose correctness half is this), plus the unfiled sibling at
`ai_extract_controller.ts:433` and `:1497-1514`.

**Mechanism.** A sole constructor plus a source scan. `verifyPresentedConfirmation` becomes the only
module-external caller and the guard event moves inside it. The decision function drops its
`confirmations: readonly string[]` parameter, so `confirmations.length > 0` no longer typechecks where
it stood, and the rename forces its one production caller (`tool_executor.ts:397`) and three specs to
be revisited rather than silently recompiled. `check-ai-invariant-15.mjs` scans all of
`packages/ai/src` for two occurrences of `verifyToolConfirmation(`, for `tool_confirmation_invalid`
thrown only at T10's two arms, and, anti-inert, for the verifier having callers.

**Why the pattern becomes inexpressible.** At the decision site by type, there being no array;
elsewhere by scan, which unlike the first draft's `tool_gate.ts`-only spec reaches
`ai_extract_controller.ts`. **The scan cannot see a semantic re-introduction**, a caller refusing on
T9's drop counts, and that residue is what T9's guard event is for.

**Fail posture.** Fail-closed, unchanged: an unmatched token authorizes nothing either way, and what
changes is a permanent 403 becoming a challenge a resolvable principal must approve. The docblock at
`:141-144` is rewritten in the same commit, or it becomes the next docblock used as a control.

**Mutant.** Plant `if (presented.length > 0) throw new AIException('tool_confirmation_invalid', ...)`
into `ai_extract_controller.ts#release`, the file the first draft's guard never read: the scan reddens
on the un-whitelisted throw and `security_confirmation_unmatched_never_refuses.spec.ts`, one table
over both flows, reddens on the extract row. **Null mutant:** rename the local, reflow the loop, add a
comment carrying the literal `confirmations.length > 0`; the scan matches call sites, not prose.

**Guard.** The scan, that spec in the gating unit tier, and the emission matrix entry moving to the
challenge path through the five-step guard act. `behavior_tool_executor.spec.ts:449` **pins the
defect** and is rewritten to assert a challenge plus the warn. **Additive**: the seven symbols this
touches return zero golden hits, against a control returning `requiresConfirmation` at
`etc/ai.api.md:693` and `etc/ai.tools.api.md:41`.

**FOUR DIVERGENCES FROM THIS TEXT, EACH MEASURED WHILE BUILDING IT.**

1. **The decision function takes a VERIFIER CALLBACK, not a verified value.** The statement says it
   "receives that value", and it cannot: the binding is built inside `decideActionConfirmation`,
   after the two attempt refusals, so a caller holding a verified value would have had to build the
   binding first and the `no_principal` and `unbindable_args` refusals would have moved out with it.
   A callback keeps the ordering and delivers the property the statement is for, which is that the
   decision site has no array and therefore no `length`. Rule 3 of the scan holds exactly that.
2. **Three refusals on the extraction path are DELETED as unreachable rather than kept.** Once the
   route is a verdict, the machinery-absent `tool_action_unavailable` and the `tool_denied` for a
   missing principal cannot be reached with a verified confirmation in hand, and an unreachable
   refusal is the control this bundle punishes hardest. `#verifyReview` returns a bundle proving its
   own preconditions, so `#release` is enterable only with them. **The declared behaviour change**:
   a client presenting a stale or unusable review token now gets an ordinary, charged extraction
   where it used to get a 403 or a 503. What is not given away is the held answer.
3. **Coverage is two end-to-end specs rather than one table over both flows.** The acceptance list
   asks for `security_confirmation_unmatched_never_refuses.spec.ts` driving both from one table; the
   two harnesses are per-file fixtures, not shared helpers, so one table would mean duplicating a
   controller fixture to get a weaker assertion. Instead the tool flow is asserted in
   `behavior_tool_executor.spec.ts` and the extraction flow in `behavior_extract_controller.spec.ts`,
   both end to end, which is stronger than a table over the shared function. The cross-flow claim
   the table was for is held by the scan, which reaches both files.
4. **Rule 2 of the scan is anchored on the TEXT its admitted throw carries, not on the file.** The
   first version allowlisted paths, and the plant this document names walks straight through it: the
   extraction controller is an admitted path, so `if (presented.length > 0) throw` could come back
   INSIDE it with the census still reporting two anchors. Found by writing the plant rather than by
   reading the rule, which is the same lesson D4 recorded as "a counter is not a locator", one level
   up.

**One shipped spec beyond the two this text names was rewritten**, and its new assertion is the
stronger one: `behavior_extract_controller.spec.ts`'s "a token from one document does not release
another" asserted a 403 status, which T1 removes. The property its title names is unchanged, so it
now asserts on the bytes, that document one's figure appears nowhere in what document two's request
received, and that the token it got back is its own. The old assertion would have passed on a 403
from any cause at all.

### T10. A replay of a settled claim goes back to the human with what the first attempt returned; only an in-doubt or failed claim aborts the stream

**THIS INVARIANT WAS REWRITTEN ON 2026-11-15 AND THE FIRST VERSION WAS WRONG.** It said a settled
replay should COMPLETE the round with the recorded result. An adversarial lens, given a side and run
over a faithful plant of it, measured that this silently swallows a deliberate repeat, and the
finding is blocking: the model re-proposes identical arguments, so `hashToolArgs` yields the same
`argsHash` and the binding is the same value; the client still presents the token it holds, which
`parseToolConfirmationHeader`'s own docblock calls normal client behaviour and which the package
gives it no way to know is spent; `verifyToolConfirmation` consults no ledger, so the token verifies
for its whole 300 second life; and the round hands the model the FIRST attempt's receipt as this
round's answer. The human is never asked, the second effect never happens, and the model reports a
success that did not occur. That is exactly the swallowing `MintedConfirmation.effectKey`'s docblock
says the MAC keying exists to prevent, re-introduced one layer up, and it is true of the
package-authored variant too, which merely withholds the receipt's contents. The user took the
re-challenge on the same day. The report is `design/ai-rebuild/rounds/t10-2026-11-15/REPORT.md`,
with the briefing it was given and the baseline log beside it.

**Statement.** `claimVerdict(claim)` maps every ledger replay state through a total `Record` to
proceed, re-challenge or fatal. A settled claim RE-CHALLENGES: it mints a fresh token, puts the
action back to the human with what the first attempt recorded in front of them, and runs nothing.
The other two keep today's fatal refusal. The effect never re-runs on the presented token in any
arm, and what the human agrees to is a new effect under a new token, which is what a deliberate
repeat is.

**Altitude.** The half without which T1's promise is false. It is filed against no location because
the defect is the interaction between `tool_gate.ts:369-375`, `tool_loop.ts:270-274` and
`conversation_memory_service.ts:255-256`, and without it the cluster-7 severity revision from medium
to low is booked against a fix that did not deliver it.

**Mechanism.** `Record<(typeof CLOSED_ARRAY)[number], V>` plus renaming the symbol.
`CLAIM_REPLAY_STATES = ['claimed', 'settled', 'failed'] as const` keys `REPLAY_VERDICT`, so a fourth
ledger state without a verdict does not compile, and `assertClaimUsable` is renamed `claimVerdict` and
stops throwing, so every call site and spec naming it fails to resolve until revisited.
`CLAIM_REFUSAL_MESSAGE` is a `Record` over the same vocabulary rather than a ternary over two of its
members, which a plant found: with `settled` mapped to fatal, the two-way choice refused a settled row
with the words "an earlier attempt did not finish", a message that lies about a row the system watched
complete.

**AND THE DECISION MOVES INTO THE PLAN PHASE, WHICH IS AS MUCH OF THE REPAIR AS THE ANSWER IS.**
`AiActionLedger.peek` is a read, and `#planAction` uses it to route before any effect runs. The
refusal used to be thrown from `run`, inside `#claimAndAuditIntent`, which broke the one property
`tool_loop.ts`'s whole-round scan exists for and documents: a round proposing two actions could run
the first and then die refusing the second, half-applied. The lens reported that as an argument FOR
T10 rather than against it, having found it while trying to break the invariant. `claim`'s own return
stays authoritative for the narrow race where another request settles the key between the peek and
the claim, and from inside `run` that race can only refuse, because a result turn is owed and the
round is past its scan.

**WHAT THE HUMAN IS SHOWN IS WHOLE OR WITHHELD, NEVER CUT.** The recorded result goes through
`boundedHumanText`, T4's one mint, so the challenge carries
`previous: { kind: 'shown', result } | { kind: 'withheld', reason }` and a result too long to show
whole is absent WITH its reason rather than trimmed. Withholding does not refuse the challenge:
refusing would wedge the conversation the re-challenge exists to unwedge, and a person who cannot be
shown the previous output can still be told there was one. Reusing T4's bound rather than inventing a
second number is deliberate; what it costs is that a long handler result is never displayable, which
is stated here rather than discovered.

**AND A CHALLENGE IS NOW A DURABLE EVENT, which closes a hole wider than T10.** `AiToolAuditEvent`
gains `challenged`, and `plan` writes one row for BOTH challenge kinds with `action_challenge` or
`action_rechallenge_settled` in `reason`. Before this, a challenge wrote nothing at all: the frame
went out and the round ended with the chain silent, so "how many times was a person asked to
authorize this, and about what" had no answer, and the re-challenge arm would have disclosed a
recorded result with no trace. The lens filed the T10 half as blocking and measured the alternative:
writing the intent row and returning early produces an `intent` with no `completed` after it, which is
bit-for-bit the signature this package defines as a process that died mid-effect. On the shared audit
ROW the new outcome maps to `intent`, which is an honest weak mapping and says so in the code: of the
row's four members it is the only one not false of a challenge, and only the reason word distinguishes
"about to run it" from "waiting for somebody to agree". A fifth row member would move
`canonicalAuditFields` and rebreak every historical checksum, the same reason `unknown` was mapped
rather than added.

**THE OBSERVABILITY MOVES TO ITS OWN ID.** `guard.ai_tool_confirmation_replayed`, at severity `info`,
rather than the `unmatched` warn the refusal emits. Measured by the lens against the real
`wireAiAuditAnomalyWatcher`: twenty benign replays inside sixty seconds, which is one client retry
loop, page an operator through that id because it carries a `tenantId`. Those twenty pages are correct
today, when each event is a refused mutation, and would be false after T10, when each is a round that
completed. Dropping the emission was the other option and is worse, because the `unmatched` row argues
that this signal is what distinguishes a redaction layer eating every token from a model rephrasing a
number, and that argument survives for the `claimed` and `failed` arms.

**Why the pattern becomes inexpressible.** "A new state silently inherits the fatal arm" stops being
writable: the `Record` has no default and there is deliberately no `switch` with a `default:` arm,
which would absorb the member it exists to catch. **Not closed by type: whether `settled` should
re-challenge rather than refuse is a judgement**, argued from the fence being untouched, from a
deliberate repeat being a thing a human may legitimately want, and from the alternative being a
conversation that cannot progress. What the first version of this invariant argued, that the
disclosed information is identical to today's refusal message, was FALSE and is the correction above:
completing the round discloses the first attempt's output as this round's answer, which no refusal
message carries.

**Fail posture.** Fail-closed on the effect, unchanged: a re-challenge mutates nothing, writes no
ledger row and takes no fence, and only the stream's fate changes. `claimed` stays fatal on purpose,
being the honest unknown; telling a human "this already ran and returned X" about it is the lie
`tool_gate.ts`'s posture prevents, and `failed` stays fatal because the token is spent on a decision
the system did observe.

**Mutant, and all of these were planted and watched rather than read.** Map `settled` to `fatal` and
six oracles redden, every one by assertion and none by a crash: the four re-challenge specs in
`behavior_tool_executor.spec.ts`, the challenge-audit spec, and
`guard.ai_tool_confirmation_replayed`'s row in `security_ai_guard_emission_matrix.spec.ts`, whose
recipe drives `REPLAY_VERDICT` itself so that the row is an oracle over the table rather than a test
that one function calls another. Remove the plan-phase `peek` so the replay reaches `run` again and
SEVEN redden, the two extra being the `claimed` and `failed` cases, which assert the PLACE and not
only the answer. Truncate the recorded result instead of withholding it and exactly one reddens, the
over-bound case; no scan catches that one, because `.slice` into `boundedHumanText` passes the bound
legitimately and `check-ai-invariant-17.mjs` only refuses a CAST. **Null mutants, all three silent:**
reorder `REPLAY_VERDICT`'s keys, rename the executor's local, and add a comment naming the retired
`assertClaimUsable`. **Guard**: the specs above plus the emission-matrix row. **Additive** behind the
published surface, and measured: `check-api-report` reports 32 goldens unmoved with the build run
first, because `ToolConfirmationChallenge`, `PreviousAttempt`, `ClaimVerdict` and `AiToolAuditEvent`
are published by no entry. **One thing that measurement exposes and T10 does not fix:**
`ToolConfirmationChallenge` is the shape the SSE frame carries to clients and a host cannot type its
client against it, which is a surface gap older than this rail.

### T5. A durable record states only what the system observed

**Statement.** `runToolHandler` returns `ToolRunOutcome` over completed, threw, not-started and
indeterminate, and an abort's cause is recorded by the code that aborts rather than inferred. Two
total `Record`s over the closed outcome array map each member to a ledger action and an audit outcome,
`#failClosed` selects its message from `Record<LedgerStage, string>`, and the settled row's
`latencyMs` is a branded `HandlerMillis`.

**Altitude.** Four locations, three filings, one decision: a durable record asserting more than the
code knows. Cluster 3 puts this arm in an eight-defect shared root spanning the image, reference and
structured-output gates, and it is the only one of the eight with a mutation behind it.

**Mechanism.** Closed-array `Record`s plus a branded type plus a contract change. `composeToolSignal`
becomes `toolAbort(parent, timeoutMs)`, whose abort sites each record their own cause, `tool_timeout`
at the timer (`tool_executor.ts:612`) and `request_aborted` at the parent listener (`:610`) and the
already-aborted entry (`:605-607`). The handler run is hoisted out of the `runScoped` callback into
`runToolHandler`, because the first draft's classifier **was not callable**: `timed` is declared at
`:298` inside that callback and is out of scope at the catch. `not_started` maps to ledger fail and
audit failed with `AI_TOOL_REASON_NOT_STARTED`, today's behaviour kept because it is right, and a
timeout cannot produce it, `clamp` guaranteeing at least one millisecond (`:623-627`) against an async
timer. `indeterminate` maps to ledger none, so the row stays `claimed`, already the documented meaning
of unknown (`action_ledger.ts:76-79`, `tool_gate.ts:352-357`). The settle stage drops "Retry once the
store recovers" and throws a new `tool_action_indeterminate` classified **non-retryable**, where today
`tool_action_unavailable` is retryable at `ai_exception.ts:493`, which is what invites the retry.
`markHandlerStart()` mints the branded millis and the settled-row builder's parameter is typed to it,
so passing the round's elapsed time does not compile; the denial rows at `:235` and `:279` keep gate
time, correct for them per the panel.

**Why the pattern becomes inexpressible.** `if (failed) ledger.fail(...)` cannot be written, there
being no boolean and indeterminate's action being a `Record` entry rather than a branch; a new outcome
without a durable meaning does not compile; a post-effect stage reusing the pre-effect message
requires typing the same string twice. **Not closed: whether a given abort was correctly attributed.**
Constructing the cause removes the heuristic the review objected to, but nothing forces a third abort
site to record the honest one, and the mechanism there is two behavioural mutants rather than a type.

**Fail posture.** Fail-closed on the effect, unchanged, and fail-honest on the record. **Be precise
about the ledger's two jobs: it makes a second execution unrepresentable through the fence, and it
merely records what happened to the first.** The double execution this corpus exhibits runs through
the human who is told the mutation failed and retries it, so the record's honesty is the control here.

**Mutants.** Change the indeterminate action to fail and
`security_ledger_never_definite_on_abort.spec.ts` reddens on a confirmed action whose handler ignores
its signal and outlives `toolTimeoutMs: 20`; change not-started to none and
`security_ledger_definite_when_handler_never_ran.spec.ts` reddens; pass gate time to the settled row
builder and it must not compile; plant the shared message back and
`security_action_ledger_at_most_once.spec.ts:312`, which asserts `tool_action_unavailable` today and
**pins the defect**, reddens once rewritten. **`behavior_tool_executor.spec.ts:192` is doubly inert**
against the first: it asserts only that the turn content includes `tool_execution_failed`, and it
drives a read tool with no ledger wired at all. **Null mutants:** reorder the outcome array, rename
the cause accessor, add a comment containing `failed = true`.

**Breaking on one golden**, which the first draft missed: `AI_ERROR_CODES` is a full literal tuple at
`etc/ai.api.md:40`, so the new code moves it. Adding `unknown` to the audit outcome union is
source-compatible for a host that only reads it, and a host that exhaustively switches gets the
compile error that is the correct notification.

### T9. The confirmation header is a per-conversation accumulator, and no drop is silent

`parseToolConfirmationHeader(raw, now)` returns `{ live, dropped }`, `dropped` a total `Record` over
`CONFIRMATION_DROP_REASONS = ['malformed','oversized','expired','over_budget'] as const`, so a new
reason without a counter is a compile error. Entries are discarded in that order, the over-budget arm
keeps the **newest**, and a non-zero drop emits `guard.ai_tool_confirmation_dropped`. Changing the
return from `string[]` to an object makes every call site (`ai_chat_controller.ts:371`,
`ai_extract_controller.ts:343`, the specs) fail to compile until rewritten, `.length` no longer
existing on it, which is what makes this immune to the boolean-widening trap rather than a victim of
it. Expiry is checkable at parse time because `parseToken` already yields `exp`;
`MAX_TOOL_CONFIRMATIONS_PER_REQUEST` is renamed `MAX_LIVE_TOOL_CONFIRMATIONS` with its own literal,
and `check-ai-invariant-16.mjs` asserts that initializer is a literal rather than an identifier, which
is what catches a re-derivation across domains.

**On the sizing this is an honest weak mechanism and it only makes the bug less likely**, no type
knowing how many live tokens a conversation accumulates against a 300 second TTL. What it buys is that
the number **stopped being load-bearing**: a dropped entry either could not have authorized anything,
the same outcome as not sending it and what `tool_confirmation.ts:170-176` already promises in prose,
or is the oldest of an over-full live set, whose worst case with T1 and T10 landed is one extra
challenge round-trip. Fail-open on the parse, fail-loud on the observability. The mutant is the
keep-oldest `break` planted back against nine tokens whose eight oldest are expired, asserting `live`
holds the newest **by identity**; **the shipped `security_tool_confirmation_token.spec.ts:202` is
inert against it**, being an `assert.lengthOf` counting rule green under keep-oldest and keep-newest
alike, and it is rewritten to assert identity.

**THREE DIVERGENCES AND ONE FINDING, measured while building it.**

1. **The emission does not live beside the parse.** T9 says the parser emits
   `guard.ai_tool_confirmation_dropped`, and it must not: `tool_confirmation.ts` opens by declaring
   itself pure, with no store, no container and no `HttpContext`, and an emitter is a side effect, so
   putting one there would have made that paragraph false. It is also impossible as specified, for a
   second reason the first did not depend on: a guard event with no `tenantId` is DROPPED by
   `wireAiAuditAnomalyWatcher`, which filters on `typeof tenantId !== 'string'`, and the parse runs
   before the tenant is resolved on both paths. So the parse stays total and pure,
   `noteDroppedConfirmations` sits in `tool_gate.ts` beside the rail's other emits, and the caller
   runs it once it knows whose request this is.
2. **The budget's own literal is 32, and nothing proves it.** Four rounds' worth at the per-round
   tool cap, which is roughly where a 300 second TTL and a human's decision latency overlap. The
   number is argued in the constant's docblock rather than here, and the guard holds its SHAPE and
   never its size.
3. **The empty entry is not a drop.** A trailing comma presented nothing, and counting it would page
   an operator over punctuation. Only the four reasons are counted.

**THE FINDING IS WHAT THE OLD PARSER MEANT BY "MALFORMED", and it is why the whole
`confirmation header parsing` group is rewritten rather than one case of it.** That parser checked
printability and a length bound, and nothing else, so a structurally invalid token passed the parse
and died later at verification: "drops malformed entries" meant "drops entries with a space in
them". Every case in the group used placeholder strings, `'a'`, `'b'`, `'good'`, `t0..tN`, which the
parser accepted precisely because it read nothing. With `parseToken` and the expiry check at the
door, those fixtures all become `malformed`, which is the honest answer and makes the old cases
unable to assert anything. They are real minted tokens now, which is the only way a case can speak
about a parser that reads the token's shape. **One consequence worth naming**: the idempotency
decision in the chat controller asked `confirmations.length === 0` and now asks it of the LIVE list,
so a request carrying only dead tokens is an ordinary request and is cacheable again, where before
one stale token made it permanently uncacheable.

**Watched, both plants restored by the inverse edit.** Keep-oldest planted back reddens exactly one
case, the identity one, and the count-based case it replaced would have stayed green. The borrowed
number planted back reddens `check-ai-invariant-16.mjs` rule 1 naming the identifier; that edit was
made by BYTES, because `constants.ts` carries two NULs and grep calls it binary, with the NUL count
compared before and after.

### T2. One shape checker for a tool definition, total over the composed type

`checkToolDefinition(value)` becomes the only function deciding whether a value is a usable
`AIToolHostDefinition`: `validate_config.ts` turns its verdict into `fail()`, `resolveToolRegistry`
into a drop plus `guard.ai_tool_denied` reason `malformed_definition`, where the drop at
`tool_gate.ts:49` is silent today. Totality is compile-forced, not scanned:

```ts
const TOOL_DEFINITION_FIELDS = ['name','description','inputSchema','mode',
  'handler','requiresConfirmation','summarizeArgs','parseInput'] as const
type ToolDefinitionField = (typeof TOOL_DEFINITION_FIELDS)[number]
type AssertNever<T extends never> = T
type _NoUnnamedField = AssertNever<Exclude<keyof AIToolHostDefinition, ToolDefinitionField>>
type _NoStaleField   = AssertNever<Exclude<ToolDefinitionField, keyof AIToolHostDefinition>>
```

`keyof` crosses the `extends AIToolDefinition` boundary at `define_config.ts:1422`, so a field added
to the parent in `types/ai_provider_contract.ts:109-114`, a different file with a different owner, is
a compile error here. `isValidToolDefinition` is deleted rather than edited and the replacement
returns a discriminated object, so no `if (checker(x))` call site survives to be widened into
always-true. **What stays judgement is whether each field's check is the right check**, so the
contract spec carries an absolute expected verdict per row and not only an agreement assertion, which
stays green when both entry points are wrong; the shipped `behavior_tool_gate.spec.ts:41` is inert
against both mutants, its only malformation being `{ name: '' }`. Additive.

### T3. One registry, capped once, and `requiresConfirmation: false` is not spellable

`resolveToolRegistry` returns a branded `ToolRegistry` carrying a non-exported `unique symbol`, minted
only there, with `MAX_TOOL_DEFS` applied inside it and `guard.ai_tool_denied` reason
`registry_over_cap` for what it drops. `advertisedTools` and `resolveKnownTool` accept nothing else,
so **no call site can hand the two of them two different arrays**, which a plain structural interface
would not have achieved, being forgeable in one object literal. Advertised membership becomes
`actionRefusalFor(tool, cfg) === null` over that same list, the reasons a closed `as const` array with
`ACTION_REFUSALS` a `Record` over it; per the review `denyAction`'s `reason: string`
(`tool_gate.ts:165`) is narrowed to that union, without which the totality is decorative, and the
`default` member at `:199` with the `?? ACTION_REFUSALS.default!` fallback at `:170` are **deleted**,
a fallback message being precisely how a missing member stops being a compile error.
`define_config.ts:1434` becomes `readonly requiresConfirmation?: true`, with a boot `fail()` on an
explicit `false`, the runtime refusal at `:159` kept for untyped hosts, and `check-ai-invariant-18.mjs`
failing on any literal `requiresConfirmation: false` in a fenced doc example or the field's tsdoc. No
shipped spec pins that branch at all. **Breaking** on both goldens (`etc/ai.api.md:693`,
`etc/ai.tools.api.md:41`): correcting the prose leaves the value spellable, and nothing that compiles
**and works** breaks, because nothing with `false` has ever worked. `13-config-boot.md`'s row on
`validate_config.ts:1969` names `tool_gate.ts:96` as the primary site, and this closes it.

### T4. Text a human is shown in order to authorize an effect is whole or refused

`WholeHumanText` is a branded string minted only by `boundedHumanText` in a new
`packages/ai/src/gateway/human_text.ts`, and `renderActionSummary` and `review_gate.ts:renderSummary`
are typed to return it. Planting `return text.slice(0, MAX)` makes the return `string`, which is not
assignable: **a compile error, and identically so for `substring` or a one-line helper, because the
brand is on the type and not on the spelling.** That replaces the first draft's scan for any `slice(`
on a value flowing to a summary field, which claimed dataflow a scan cannot compute and would have had
to exclude seven `.slice(0, 64)` calls in the same file. The residue,
`check-ai-invariant-17.mjs`, is narrow: no cast to the brand outside its module, plus an anti-inert
caller check. One filed location (`tool_gate.ts:343`) and the unmarked mirror at
`review_gate.ts:182-184`. The two refusal mappings are stated separately because a uniform claim was
false at the review site: the tool site gets `denyAction(tenantId, tool.name, 'summary_over_bound')`,
while the review site keeps the plain throw the runner converts into the `unavailable` verdict
(`review_gate.ts:167-171`). Additive, **behaviour-breaking for a host whose summarizer exceeds the
documented 500-character bound** (`define_config.ts:1447`), which is open decision 1.

### T6. A durable column's width and the bound applied before writing it are one fact, declared at the boundary

`AI_AUDIT_STRING_COLUMNS = ['op','outcome','reason','provider','model','model_version'] as const`
types `AI_AUDIT_COLUMN_BOUNDS`, and `AiAuditWriter.append` builds its row by mapping each named column
through it, so a string column added without a bound does not compile and no value reaches a
`varchar(n)` column longer than `n`. `PgToolAuditSink` keeps mapping `model: event.toolName`
(`audit_sinks.ts:242`) unchanged: **the bound lives at the durable boundary, once, rather than at
every producer.** Fail-open on the bound and only there, truncating rather than rejecting, because
dropping the durable row is the defect being fixed. **The anti-recurrence half is a red spec and not a
compile error**, and its shape is the review's correction: `ai_audit_logs` is defined across three
stubs, `0001`, `0004_add_ai_audit_v2_columns.stub` (`model_version` at `:35`) and
`0006_add_ai_audit_derivation_column.stub` (`derivation` at `:32`), every column since the first
arriving by ALTER, so a guard reading only the CREATE stub is inert against exactly the recurrence it
claims to prevent. The spec enumerates every stub in `stubs/migrations/` whose `tableName` is
`ai_audit_logs`. Today `#auditToolSafe` (`tool_executor.ts:502-504`) swallows the write failure and no
spec notices. Additive, with an honest residue: a producer can still hand the sink a value that gets
truncated, and what this guarantees is that the row survives.

### T7. The action ledger holds tenant content BY DECISION, so it carries a principal and joins per-user erasure, and no retained row lacks a named reclaimer

**THE STATEMENT ABOVE IS THE REVERSE OF WHAT THIS INVARIANT WAS WRITTEN AS, and the reversal is the
user's, taken on 2026-11-12 against this document's recommendation.** Section 8's decision 2 offered
T7 and T10 as written or the real replay hand-back; the hand-back was taken. So the `result` column
stays and becomes live, and everything the original statement promised by EMPTYING the column has to
be delivered by RECLAIMING it instead. The text that follows the horizontal rule below is the
original, kept because its reasoning about the zero-caller half and the inert spec survives intact,
and because a reader comparing the two sees exactly what the decision cost.

**What the decision does and does not change.** It does not ADD retention: the column has always
stored the handler's output unredacted, and the docblock claiming otherwise was false from the day it
was written. What it changes is that the column has a READER, so the content reaches the principal who
approved the action, which turns a false-and-harmless docblock into a false-and-load-bearing one and
makes the gap filed at `ai_compliance_service.ts:219` stop being inert.

**Statement.** `ai_action_ledger` carries `principal_hash`, `NOT NULL`, the same one-way SHA-256 the
audit chain and the embeddings `actor` column use; `claim` requires it, so a row that cannot be
erased cannot be written; `AiBackofficePrincipalPurgeSeam` is the type a store holding a person's
data is wired as, and the ledger is one; `purgeUser` reaches the table through
`AI_PURGE_STORES.action_ledger.run.user`; and `sweepExpired` has a production caller.

**Mechanism, and four of the five are types rather than checks.** `claim`'s fourth parameter is
REQUIRED, so every call site was named by the compiler and the proof of a resolved principal travels
with the value that needed it: `decideActionConfirmation`'s `confirmed` arm hands back a binding whose
`principalHash` is a plain `string`, and the plan arm carries it forward, so nothing re-tests a fact
already established and nothing asserts it away with a `!`. The review path does the same through
`ReviewRelease`. The seam's own type is the third: a store typed principal-scoped cannot be
constructed without `purgeUser`, which named all three fakes the day the type changed. The fourth is
`holdsPrincipalData` on the purge descriptor, with `ai_purge_plan_is_total.spec.ts` refusing any store
that declares it and leaves `run.user` null, which is what makes the ledger's own history
unrepeatable. The fifth is a spec and not a type, because no type knows whether a column holds
somebody's data.

**The ordering survives the reversal and INVERTS.** The fix order says T7's settle change before
wiring `sweepExpired`, reasoning that wiring the sweep first makes retention look solved, rows
disappearing after fifteen minutes, while the person-based gap is untouched and harder to see. With
the hand-back the settle signature does not change, but the argument holds unchanged about the half
that replaces it: `purgeUser` reaching the ledger landed first, and the sweep second, in the same
rail.

**AND A FINDING THAT IS NOT T7's, found by adding the seventh command.** Every ace command this
package publishes failed to load. `src/boot/main.ts` resolves a manifest row with
`new URL(command.filePath, import.meta.url)`, so the path is relative to `src/boot/`, and all six
shipped rows carried a BARE FILENAME while the modules live in `src/audit/commands/` and
`src/compliance/commands/`. Measured by resolving each one: every one pointed at
`build/src/boot/<name>.js`, which does not exist. Nothing could notice, because the manifest is
hand-maintained data that no spec opened, which is an R4 in a published surface whose only reader is
a framework at runtime. The six are corrected and
`tests/@architecture/boundaries/ai_commands_resolve.spec.ts` holds them, with a second rule refusing
a bare filename specifically, since the day somebody puts a module in `src/boot/` the old shape would
resolve again and be ambiguous with five wrong neighbours.

**What the hand-back makes MOOT in the text below, so nobody implements it.** The ten-anchor rewrite
of `security_action_ledger_at_most_once.spec.ts` was for a `settle` that lost its `result`
parameter; `settle` keeps it, so that rewrite is not owed and the spec changes only by threading the
new argument. And the spec the original calls "the clearest inert guard in this domain",
`a settled effect replays its recorded result instead of re-running`, is NOT deleted: its title
asserts a system property that no production path performed when the original was written and that
T10 now performs, through `peek` and the re-challenge. It went from inert to live without its
assertions changing.

---

### T7, as originally written. The action ledger holds no tenant content, by type, and no retained row lacks a named reclaimer

`settle(tenantId, effectKey)` takes no result; the `result` column is written only by `fail()`, from a
closed union of package-authored literals aligned with T5's four members; `ActionClaim` carries no
`result` and neither does `#lookup`'s projection (`action_ledger.ts:247`, `:260`). The mechanism is a
field required at construction read as its inverse, a parameter removed, so
`settle(tenant.id, claimedKey, resultTurn.content)` and `fail(..., someTenantString)` both stop
compiling. A designed-for feature, a replay handing back the recorded result, was specified in three
places (`action_ledger.ts:70-74`, `tool_executor.ts:344-348`, the migration stub's column comment) and
never implemented on the read side, so the column holds unredacted handler output nothing reads, under
the docblock `purgeUser` relies on; after this the "no PII" claim is true by construction and
`purgeUser`'s omission is correct rather than accidentally correct. **The zero-caller half is a red
guard and not a type**: an architectural spec listing public methods with no call site under `src/`,
`commands/` or `providers/`, red today on `sweepExpired`, whose control grep returns one hit, its own
definition at `:237`, while the same pattern over its siblings returns sixty or more.
**`security_action_ledger_at_most_once.spec.ts:180` is the clearest inert guard in this domain**: its
title asserts a system property no production path performs, and it is deleted, with the ten-anchor
rewrite manifest in section 6. Additive behind the public surface.

### T8. A host hook's return is admitted by a total function or refused; it is never repaired

`admitHostParsedArgs(value)` becomes the single door a `parseInput` return passes through, returning
`Record<string, unknown>` or **throwing** the existing typed `SchemaCheckError` with a closed reason
union. It throws rather than returning a union, so the object-truthiness footgun has no call site to
appear at, and every rejection routes through the existing guard event and refusal path at
`tool_input.ts:97-105`. A thenable is rejected rather than unwrapped and a non-plain object at any
depth rejected rather than flattened, so no path rebuilds one. The type half narrows `parseInput` at
`define_config.ts:1450` to return `Record<string, unknown> | undefined`, and **the reviewer settled
this by running `tsc`**: an async implementation fails with `TS2322`, `Promise` being a declared
interface with no implicit index signature, while a sync return, a Date-bearing return and a
hand-rolled thenable literal all still compile. The choke point is verified rather than assumed:
`validateToolInput` has one production caller (`tool_executor.ts:178`) and `tool.parseInput` is
invoked at one site (`tool_input.ts:71`). Today the async case runs the handler with no arguments and
no spec notices, the shipped specs at `security_tool_input_validation.spec.ts:152-177` constructing
only synchronous validators. **Breaking** on `validateToolInput` (`etc/ai.tools.api.md:98-105`) and on
`parseInput` in both goldens: the async bug is a **type** bug, the type saying `unknown` and
`Promise<T>` being `unknown`, so a runtime check alone leaves the host's IDE saying it is fine.

## 4. What the adversarial review changed

Nothing in the review was rebutted, which is unusual in this bundle. Two findings were accepted with a
correction that **strengthened** them and one with a correction that narrowed it.

**The headline consequence was unestablished, and the repair is a new invariant.** The first draft
removed the 403 at `tool_gate.ts:302` and never traced where the request goes next. The reviewer
traced it, found the refusal relocating to `assertClaimUsable`, and showed the mutant was structurally
incapable of seeing that, being a plan-level assertion standing in for a system property. T10 is the
answer and the first row of section 5. The lesson generalises: an invariant whose altitude argument
claims a system outcome needs a mutant at the system's altitude.

**A new root was withdrawn as false.** The first draft escalated one filed line into "the fourth copy
of one bound" and proposed a tool-name constant. The control grep at `e861abd` returns **27** sites of
`slice(0, 64)` across 20 files, the reviewer's own count of 20 across 11 being itself an undercount,
and they bound guard-event metadata rather than tool names. Converting four of twenty-seven would
leave the same magic number in twenty-three places under a name that does not describe it. **T6 no
longer touches the 64 at all.**

**A three-member vocabulary would have made the one arm today's code gets right wrong.**
`runWithAbort`'s "aborted before it started" is a knowable did-not-run, and the first draft's outcome
union erased it into indeterminate: absence conflated with a value, reappearing one level up **inside
the fix**. In the same invariant the classifier turned out not to be callable, and the repair was to
construct the cause at each abort site rather than to hoist a boolean.

**One open decision was overruled by its own reasoning**, the first draft having judged a branded
duration "more ceremony than one field earns" while leaving a two-tool wall-clock race as the only
mechanism for the latency half; the brand landed and the timing spec was demoted to corroboration.
**And one coverage row was nominal**: all three filings at `tool_confirmation.ts:186` are about the
retention policy, which that invariant changed none of, while deferring the fix to hygiene justified
by a mitigation the review had just refuted. T9 exists because of that finding.

## 5. Fix order

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **T10**, a settled replay completes the round | **T1**, unmatched becomes a challenge | Ship T1 alone and the 403 relocates rather than disappearing: the challenge ends the stream, no tool turn survives in memory, the re-submission re-proposes the settled action, and `assertClaimUsable` throws the same code one round earlier. The cluster-7 severity revision would be booked against a fix that did not deliver it. |
| T1 and T10 together | **T9**, the retention change | The "403 forever" all three cap findings describe is contributed entirely by `tool_gate.ts:302`. Fix the cap alone and a client that never overflows the budget is still wedged by one stale token. With T1 and T10 landed the worst case is one extra challenge round-trip, which is what makes T9's honest-weak sizing acceptable rather than load-bearing. |
| **T5's ledger arm**, indeterminate writes nothing and not-started writes failed | The same "we stopped waiting" vocabulary additions in `image_gate.ts:69-82`, `image_prepare.ts:92-97` and `reference_gate.ts:209-215` | The wave 4 ordering from `19-execution.md`. Cluster 3 spans eight defects and **the tool executor is the only one with a mutation behind it**. Doing the cheap vocabulary additions first ships a cluster that looks closed while the arm writing a definite failure verdict about an in-flight mutation still writes it. The other arms land in `16-images.md` and `06-extraction.md`. |
| **T2**, one shape checker with `mode` validated on the dynamic path | **T3**, one registry advertised if and only if executable | T3's predicate reads `tool.mode`. Unify advertise and execute while a dynamic tool can still carry `mode: 'write'` and the escape relocates: the predicate answers "not an action tool" and the malformed tool is advertised **and** executable, the pre-fix state with one fewer place to notice it. |
| **T3's cap move** into `resolveToolRegistry` | Any further work on the advertise and execute pair | While one side caps and the other does not, "advertised if and only if executable" is false no matter what predicate the two share, and a matrix driving a single tool cannot see it. Move the cap first; then the predicate change is the only thing left to verify. |
| **T8's non-plain rejection** at `tool_input.ts:86` | Any change to `canonicalizeToolArgs` aimed at the Date and argsHash hole | The panel corrected the filing twice: the hash collapse belongs to canonicalize's `Object.keys` branch. Fix canonicalize first and `deepSanitize` still flattens the Date upstream, so the hash domain has changed, invalidating every in-flight token, for no gain. Reject the shape at the door and canonicalize needs no change. |
| **T7's settle signature change** | Wiring `sweepExpired` to a schedule | The sweep is time-based, not person-based. Wiring it first makes retention look solved, rows disappearing after fifteen minutes, while the actual gap, a per-user erasure completing over a row holding that user's data (`ai_compliance_service.ts:219`), is untouched and harder to see. Empty the column first, then reclaim the rows. |
| **T6's writer bound** at the durable boundary | Any repo-wide work on the 27-site guard-metadata 64 | Two different facts share a numeral. Doing the rename first, partially, creates a second name for one quantity across twenty-seven sites and buys nothing for the audit row, which is bounded by the column's width and not by 64. |

## 6. Acceptance

- The red-first spec is `behavior_second_action_completes_after_challenge.spec.ts`, end to end through
  the loop: submit, challenge, approve, re-submit, and assert the second effect ran while the first ran
  exactly once and nothing ended in `tool_confirmation_invalid`. It is red today for the reason
  section 2 traces. `security_confirmation_unmatched_never_refuses.spec.ts` drives both flows from one
  table, a stale tool token against a fresh action and a stale review token against a fresh extraction.
- Four scans in `npm run check`: `check-ai-invariant-15.mjs` (one verifier, two whitelisted throw
  sites, anti-inert), `-16` (the budget constant is a numeric literal), `-17` (no cast to the human
  text brand outside its module), `-18` (no literal `requiresConfirmation: false` in a fenced doc
  example or the field's tsdoc), each with its positive mutant red and its null mutant silent.
- Provable by grep: `verifyToolConfirmation` resolves at exactly two sites, `isValidToolDefinition`
  and `assertClaimUsable` resolve nowhere, `sweepExpired` has a production caller. The DDL contract
  spec enumerates every stub whose `tableName` is `ai_audit_logs` and fails on a declared column with
  no bound or a bound above its declared width.
- **Four shipped specs are rewritten visibly, each announced in its own PR description** per
  `19-execution.md` section 5: `behavior_tool_executor.spec.ts:449` and `:192`,
  `security_tool_confirmation_token.spec.ts:202`, and `security_action_ledger_at_most_once.spec.ts` at
  ten anchors, being the fake store's result handling at `:73` and `:90`, three-argument `settle` at
  `:155`, `:157`, `:174`, `:185`, `:320` and `:380`, the result assertions at `:190` and `:204`, the
  deleted title at `:180`, and the title at `:377` rewritten onto the tenant-filtered lookup, since
  with no result column there is nothing left to leak.
- Three golden-moving changes with `api-extractor run --local` in the same commit:
  `requiresConfirmation` narrowed to `?: true`; `parseInput` and `validateToolInput`; and
  `AI_ERROR_CODES` gaining `tool_action_indeterminate`. Fourteen locations closed, with the two
  unfiled siblings at `ai_extract_controller.ts:433` and `review_gate.ts:182-184`.

## 7. Honesty bound

**What the ledger makes unrepresentable and what it merely records.** The fence is untouched by every
invariant here: a claimed effect key cannot be claimed twice, so the effect does not re-run through
the package, and after T7 the row cannot **hold** tenant content, the parameter that carried it being
gone. Everything else the ledger does is recording. Leaving the row at `claimed` for an indeterminate
run does not prevent a second execution, it declines to lie about the first, and reclaiming retained
rows is a schedule rather than a type.

**Three honest weak mechanisms, in those words.** T9's budget sizing only makes the bug less likely
and no type can do better; what it buys is that the number stopped being load-bearing and the drop
stopped being silent. T5 does not close which cause a **third** abort site would record. T6's column
enumeration is a red spec, not a compile error. **Two behaviour changes can affect a working
deployment**, both deliberate: T4 turns a host whose `summarizeArgs` exceeds the documented bound from
silently trimmed into a refusal, and T3's cap move makes tools past 64 unexecutable where they are
currently executable but unadvertised.

**Five things nothing here closes**, each carried as known-uncaught with what would close it. The
guard-metadata `slice(0, 64)`, 27 sites across 20 files, needs a repo-wide named constant landing all
twenty-seven in one change plus a scan afterwards; the numeral collides with `MAX_TOOL_DEFS = 64`
(`constants.ts:909`), two facts and one number with only a name between them.
`AiToolAuditEvent.toolName`'s docblock (`audit_seam.ts:238`) still says "the invoked tool's registered
name" while the unknown-tool arm writes model-authored text, which needs a second member and an
audit-row migration. A third abort site, above. A client that keeps echoing a spent token forever,
which the package cannot stop. And the budget number itself.

**The fork this document declined has been REVERSED BY THE USER, on 2026-11-12.** T7 rejected the
replay hand-back rather than implementing it; the user took the hand-back. So T7's statement, "the
action ledger holds no tenant content, by type", is false of what is being built: the `result` column
stays and becomes live. It does not ADD retention, since the column already stores unredacted handler
output, and what it changes is that a dead column becomes a read one, which makes the filed gap at
`ai_compliance_service.ts:219` stop being inert. Closing that needs a principal column and `purgeUser`
reaching the ledger, which is `10-compliance-erasure.md`'s territory, and the user opened it on
2026-11-15: its G5 landed in `dc8f26f` and `94d26f9` as the root the column sits on.

**T10 HAS NOW HAD ITS ADVERSARIAL PASS AND IT FAILED IT.** A lens with a side assigned, run on a
frozen worktree over a faithful plant, raised seven findings, three blocking, and the first rewrote
the invariant: see the correction at the head of T10's block. The report is
`design/ai-rebuild/rounds/t10-2026-11-15/REPORT.md`, it retracted seven of its own arguments, and
two of its three blocking findings are closed in T10 as rebuilt, the third being the per-user
erasure gap above.
**Two of its non-blocking findings are closed by the re-challenge rather than by work**, and that is
worth stating because it is why the re-challenge is cheaper than it looks: the double-fencing of a
stored turn and the result bound being spent twice both existed only because the recorded result was
re-rendered toward the MODEL, and nothing re-renders it now.

**Where confidence is lowest, after that pass**: T1's judgement that re-challenging on argument drift
is safe, which the lens did not reach; and T10's coverage, which finding 7 measured as narrower than
the severity revision booked against it. T10's non-fatal arm requires the first attempt's `settle` to
have COMPLETED, and the two commonest deaths of a streaming mutation do not produce that row: a client
disconnect or a tool timeout classifies `indeterminate`, whose ledger action is `none`, so the row
stays `claimed` and stays fatal; and a second request arriving inside the first's claim-to-settle
window reads `claimed` too. So the window T10 opens is "the effect completed cleanly, the row was
written, and only then did the stream end", which is real and is not what a retry storm produces.

**And the bound that binds the whole bundle.** Every claim here that a guard goes red, that a spec
stays green, or that a shipped spec is inert was read from spec source during the design pass. **None
of it was verified by planting the mutant and observing.** The one exception is inherited rather than
mine: the reviewer ran `tsc` over a four-case scratch file to settle T8's assignability claim, and I
rely on their transcript. Converting these readings into observations is work item one of
`18-verification.md`, and until then the mechanism half of this rail is a set of hypotheses with file
and line numbers attached.

## 8. Open decisions owned by the user

1. **T4's over-bound summary.** Refuse by default with no escape hatch, the bound being documented at
   `define_config.ts:1447` and the host's fix deterministic (recommended), or ship the softer landing,
   an `acknowledgeTruncatedActionSummary` flag with an `ai_tools_summary_over_bound` doctor check.
2. **The replay hand-back fork. ANSWERED 2026-11-12: the user took the HAND-BACK**, against the
   recommendation. So the ledger keeps tenant content, T7's statement is reversed, and per-user
   erasure is joined rather than avoided: the principal column and `purgeUser` reaching the ledger
   are in scope, which opened `10-compliance-erasure.md`. The original options are kept for the
   record: take T7 and T10 as written, or implement the hand-back and accept the retention.
3. **T3's cap behaviour change.** Make tools past `MAX_TOOL_DEFS` unexecutable immediately
   (recommended, a tightening toward the default-deny posture the gate already publishes), or ship one
   release where the drop only emits its guard event, so a host with more than 64 tools sees the count
   before it feels the refusal.
4. **A third opinion on T10 before it lands. ANSWERED 2026-11-15: the user took the lens**, and it
   paid for itself on the first finding. T10 as written completed the round on a settled replay, and
   that swallows a deliberate repeat while reporting the first effect's result as this round's answer.
   The invariant is rewritten, the user chose the re-challenge the same day, and the
   recommendation that produced this is the one to copy: the only invariant no pass had read was the
   one that was wrong.
5. **When the repo-wide guard-metadata constant is scheduled.** Recommended as its own item after this
   rail, never partially inside T6, since a partial conversion is strictly worse than none.
6. **One objection recorded rather than acted on.** T5 classifies `tool_action_indeterminate` as
   non-retryable, which is right for an automated client and removes the invitation that runs the
   mutation twice, but it also removes the only signal a human operator has that retrying after the
   store recovers is sometimes correct. That judgement now lives in prose at
   `docs/guides/satellites/ai-runbook.md:556-558`. Recommended: keep the classification and give the
   runbook row a docs-integrity spec, rather than reopening the retryability.
