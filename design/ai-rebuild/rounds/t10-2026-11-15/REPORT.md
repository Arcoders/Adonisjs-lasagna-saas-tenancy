# T10 lens report, 2026-11-15

**Provenance.** This is the verbatim hand-back of one adversarial review lens with a side
assigned, run against `8d2c79d` in the frozen worktree `C:\lasagna-ai\t10-lens`, briefed by
`BRIEFING.md` beside this file. It is MODEL OUTPUT, not a measurement anybody has signed off: the
lens restored every plant and reported its worktree clean. The lens could not write this file
itself (its harness blocks report files for subagents), so the orchestrating session saved its
message here unedited. Its findings 1 and 2 were independently re-verified against the real source
before any decision was taken, and the verification is recorded in the orchestrator's transcript
and summarised at the end of this file.

**This file was written outside the repository and moved in on 2026-11-18**, from
`C:\lasagna-ai\REPORT-T10-lens.md`, together with the briefing it cites and the baseline log that
briefing quotes. **Nothing below the rule is edited**, so every word of the lens's hand-back is as it
arrived, and the baseline is byte-identical to the file the pass produced. What changed in this file
is confined to the provenance block above, which the orchestrating session wrote rather than the
lens: one sentence re-points the briefing from its old absolute path to the sibling beside this file,
and this paragraph was added. The worktree path above is left as the lens wrote it, because it
records where the run happened rather than naming a file a reader can open.

---

Worktree `C:\lasagna-ai\t10-lens`, detached at `8d2c79d`. Never touched `C:\LASAGNA`.

**Method.** I planted T10 with the replay hand-back, faithfully: `CLAIM_REPLAY_STATES` keying a
`Record` with no default, `assertClaimUsable` renamed `claimVerdict` returning
`proceed | already_completed | in_doubt | already_failed`, `claimed` and `failed` keeping today's
throw, and `#claimAndAuditIntent` returning a union so `#runCall` completes the round with
`buildToolResultTurn(call.id, claim.result, maxResultChars, stats)` instead of running the handler.
`npm run typecheck` was **clean on the plant**. `npm test` on the plant was **2530 passed, 1
failed**, and the one failure is the test T10 exists to overturn (`a replayed confirmation is
refused before the effect (run throws, handler never runs)`). Everything below was measured by
driving the planted executor and, for the before/after, by restoring the source and driving the
same probe again.

**All plants restored.** `git diff --stat` empty, every probe file deleted,
`git status --porcelain | wc -l` = `0`, and the suite re-run after the restore is back at
`sol test harness: 2531 tests, 2531 passed, 0 failed. exit=0`.

## 1. Findings

### Finding 1 — BLOCKING. A deliberate repeat of the same action is silently swallowed, never put to the human, and reported as done with the first effect's receipt. T10 also deletes the only mechanism by which a client can learn its token is spent.

**Route.** One client, one tenant, one principal, one confirmation token.

1. The human confirms `transfer_funds({amount:500,to:'X'})`. The client re-submits with
   `X-Ai-Tool-Confirmation: <token>`. `resolveActionConfirmation` (`tool_gate.ts:452`) verifies it,
   `#claimAndAuditIntent` (`tool_executor.ts:443`) claims, the handler runs, `settle`
   (`tool_executor.ts:340`) writes the fenced turn into `result`.
2. The human says "do that again". The model re-proposes **identical** arguments, so `hashToolArgs`
   yields the same `argsHash` and the binding is the same value.
3. The client still presents the same token. It has no reason not to:
   `parseToolConfirmationHeader`'s own docblock (`tool_confirmation.ts:169-176`) states that
   "presenting a stale token beside a good one is normal client behaviour across a multi-step
   conversation", and there is **no SSE event anywhere in the package that tells a client a token
   has been spent** (event list at `runtime/sse_constants.ts`; `TOOL_CONFIRMATION_EVENT` is the only
   confirmation-related frame). A spent token is indistinguishable from an unspent one to the client.
4. The token is still inside `TOOL_CONFIRMATION_TTL_MS` (300 000 ms, measured), so it verifies.
   `plan` returns `kind: 'run'`, **not** a challenge, so `tool_loop.ts:286-290` emits no
   `tool_confirmation_required` frame and `renderActionSummary` is never called: **the human is
   asked nothing.**
5. The ledger says `settled`. T10 hands the recorded result back.

**Measured, planted vs restored, same probe:**

| | today (`8d2c79d`) | T10 + hand-back |
|---|---|---|
| submission 2 refusal | `tool_confirmation_invalid` | none |
| handler invocations | 1 | 1 |
| turn handed to the model | none (it threw) | `<tool_result><tool-result>{"transferred":500,"to":"X","ref":"TX-1"}</tool-result></tool_result>` |
| audit rows over both submissions | `intent`, `completed`, `denied/tool_confirmation_invalid` | `intent`, `completed` |

The second transfer did not happen, the human was never asked, and the model was handed the
**first** transfer's receipt including its reference `TX-1`. The model's only honest reading of that
turn is "the transfer succeeded, reference TX-1", which is what the human is told. Today the client
gets a 403 saying "this confirmation has already been used", the human is re-challenged with a
fresh token, and the second transfer happens.

**Why this is the author's own argument.** `MintedConfirmation.effectKey`'s docblock
(`tool_confirmation.ts:97-108`) says the ledger is keyed by the token's MAC rather than by
`(tenant, principal, tool, args)` precisely so that "a LEGITIMATE repeat of the same action (booking
the same car again, deliberately) would look identical to a replay, and the second one would be
silently swallowed" **cannot happen**. T10 re-introduces exactly that swallowing one layer up: the
fence stays correctly keyed, but the *token* becomes re-spendable for a success report, and a client
that re-presents it (documented as normal, and which the package gives it no way to avoid) converts
every deliberate repeat inside 300 seconds into a reported success that did not occur. The refusal
T10 removes is the only thing forcing a fresh mint for a genuine repeat.

**Applies to the no-content version of T10 too.** A package-authored "already completed" turn still
tells the model the action is done and still bypasses the challenge; it merely withholds `TX-1`. The
swallow is structural, not a property of the hand-back.

### Finding 2 — BLOCKING. The round's `op: 'tool'` audit row disappears entirely, so the chain cannot answer how many times a mutation's recorded output was disclosed.

**Route.** The same replay as finding 1, with a `toolAudit` sink wired.

- Today, `#runCall`'s catch (`tool_executor.ts:273-282`) writes one row: measured as
  `{outcome:"denied", reason:"tool_confirmation_invalid", mode:"action", round:1, latencyMs:64}`,
  and bumps `ai_tool_denied`.
- Under T10 the early return precedes the intent write at `tool_executor.ts:465` and the trailing
  `#auditToolSafe` at `tool_executor.ts:355`. **Measured: `AUDIT ROWS WRITTEN = 0`** for a round in
  which the model received a mutation's recorded output and the client received an answer derived
  from it. `ai_tool_action_replayed` still bumps, so the metric says a replay happened while the
  durable chain says nothing happened at all.

The other arm is no better. Writing the intent row and returning early produces an
`intent / action_intent` row with no `settled` and no `completed` after it, which is bit-for-bit the
signature `action_ledger.ts:155-161` and `TOOL_RUN_OUTCOMES`' docblock define as "the process died
mid-effect, the effect state is UNKNOWN". So one arm is silence and the other manufactures a false
indeterminate. D4-I5 landed twelve commits ago to make the durable record "state only what the
system observed"; T10 as written gives it nothing to state about a disclosure that did occur.

**Applies to the no-content version too**, identically.

### Finding 3 — BLOCKING. T10 is the reader that turns a filed storage gap into a live per-user disclosure, and `purgeUser` reports `ok` without ever reaching the row.

**Route.** `AiComplianceService.purgeUser(tenant, principal)` (`compliance/ai_compliance_service.ts:208`).
**Measured** with counting fakes on every seam:

```
purgeUser  ok = true
purgeUser steps = epoch:ok, memory:ok, companion:ok, embeddings:ok
action_ledger step present?  false
ledger.purgeTenant called?   false

purgeTenant steps = epoch:ok, memory:ok, companion:ok, feedback:ok, action_ledger:ok, embeddings:ok
```

The per-user erasure has no action-ledger step and cannot have one: `AiBackofficePurgeSeam`
(`compliance/ai_compliance_service.ts:130`) declares `purgeTenant` only, and `ai_action_ledger`
carries no principal column (stub at `stubs/migrations/0002_create_ai_action_ledger_table.stub:23-61`).

Today that is inert: the `result` column is written and never read, which is what
`action_ledger.ts:219-221` means by "these rows hold no PII" — false about the column (it holds the
handler's whole fenced output; I measured a row reading
`<tool_result>{"refundedTo":"card ending 4242","holder":"Aicha Benali","amount":1200}</tool_result>`)
but harmless while nothing hands it back. **T10 is the reader.** After it lands, a `purgeUser` that
returned `ok` leaves a row still disclosing that user's handler output to any request presenting the
live token, for the remainder of the token's 300 seconds.

The package has been burned by this exact shape once and its own docblock records it:
`AiBackofficePurgeSeam`'s comment says the action ledger "shipped a `purgeTenant` documented as 'the
purge seam' and went the whole of its life with no caller, so a tenant erasure left its rows behind
and every summary said `ok`". T10 recreates that at the user scope, and the type system cannot name
the missing call because the seam has no per-user method.

**This finding is the hand-back's, not T10-as-written's.** With a package-authored turn there is no
reader and the gap stays inert. It is also the item CLAUDE.md already routes to D7; what this adds
is that T10 is the specific edit that makes it live, so ordering T10 before D7 is what creates the
window.

### Finding 4 — NON-BLOCKING. The hand-back double-fences, so the counter that exists to make a prompt-injection fence probe visible is produced, falsely, by the package itself on every settled replay. Neither arm is clean.

`settle` stores `resultTurn.content` (`tool_executor.ts:340`), the **already-fenced** turn. Fencing
it again is what the executor does to every other result, so it is the natural implementation.
Measured:

```
STORED  : <tool_result>{"cancelled":"BK-1","note":"ok"}</tool_result>
HANDBACK: <tool_result><tool-result>{"cancelled":"BK-1","note":"ok"}</tool-result></tool_result>
stats.neutralized = 1   ->  metric ai_injection_structural = 1
```

`neutralizeToolFence` (`tool_executor.ts:628`) rewrites the stored tags, dispatches
`guard.ai_injection_structural`, and `#runCall:331-333` emits the per-tenant
`ai_injection_structural` counter. That counter's docblock says it exists "so a tool probing for a
fence breakout is no longer invisible"; after T10 its most frequent producer is a benign replay. The
guard event is emitted tenant-less, so `wireAiAuditAnomalyWatcher`'s `typeof tenantId !== 'string'`
filter drops it and no operator is paged by this one — harm confined to the per-tenant metric, hence
NON-BLOCKING.

The other arm is also wrong: injecting `claim.result` raw as
`aiMessage({role:'tool', content: claim.result, toolCallId: call.id})` skips the current round's
bound and neutralizer entirely, so a string written under one `maxToolResultChars` and one
`AI_TOOL_FENCE_TAG` enters a later prompt unchecked. No clean arm exists, because the column stores
a rendered turn rather than the handler's value.

**Hand-back only.**

### Finding 5 — NON-BLOCKING. At the result bound the hand-back contradicts what the first attempt told the model, loses 27 characters of the result, and hands the model an unclosed mangled tag.

`buildToolResultTurn` bounds to `maxChars - open.length - close.length`. The stored row is itself a
full fenced turn, so re-fencing spends the budget twice. Measured at `maxChars = 100`:

```
FIRST    : <tool_result>{"id":"BK-1","amount":1200,"holder":"Aicha Benali","card":"4242","ref":"R</tool_result>
HANDBACK : <tool_result><tool-result>{"id":"BK-1","amount":1200,"holder":"Aicha Benali","card":"4</tool_result>
```

Three things true of the hand-back and not of the first attempt: it cuts the payload 27 characters
earlier (`"card":"4` where the first said `"ref":"R`), it has dropped the stored `</tool_result>` so
the model sees `<tool-result>` opened and never closed, and nothing signals that either string was
truncated. Two attempts at one effect, two different answers about what it returned, and the
replay's is the degraded one. `DEFAULT_MAX_TOOL_RESULT_CHARS` is 4 000, so this bites any action
handler whose output reaches the ceiling.

**Hand-back only.**

### Finding 6 — NON-BLOCKING. The guard emission on the settled arm has no good setting: keep it and twenty benign replays page the operator, drop it and the only `replay_settled` signal is gone.

T10's statement says the loop continues and says nothing about
`guard.ai_tool_confirmation_unmatched`, which today fires with `reason: replay_settled` at
`tool_gate.ts:535`. Unlike `guard.ai_injection_structural`, it carries a `tenantId`, so it reaches
the anomaly watcher. Measured by feeding the real `wireAiAuditAnomalyWatcher` listener identical
benign trips:

```
operator paged after 20 benign replays:
{"tenantId":"t1","principalHash":"p-abc","guard":"guard.ai_tool_confirmation_unmatched",
 "count":20,"windowMs":60000,...}
```

Twenty in sixty seconds is one client retry loop. Today that page is *correct* — those twenty events
are twenty refused mutations. After T10 they are twenty successful rounds and the page is a false
alarm about traffic the design now calls normal. Dropping the emission instead (what I planted, and
what "the loop continues" implies) removes the only signal that a spent token is being re-presented
at all, in a design where `tool_gate.ts:340-357` argues at length that this warn is what
distinguishes "our redaction ate the token" from "the model rephrased a number". That argument
survives for the `claimed` and `failed` arms and is deleted for the arm that will carry the volume.

**Applies to the no-content version too.**

### Finding 7 — NON-BLOCKING. T10 does not cover the arm the scenario it exists for most often lands in, so the severity revision from medium to low is booked against a fix that reaches the narrower half.

T10's non-fatal arm requires the first attempt's `settle` to have **completed**. The two ways a
stream dies mid-action do not produce that row:

- A client disconnect or the per-tool timeout aborts the composed signal, `#runToolHandler`
  classifies `indeterminate` (`tool_executor.ts:560-565`), and `LEDGER_ACTION['indeterminate']` is
  `'none'` (`tool_executor.ts:714`). The row stays `claimed`. T10 keeps that fatal, correctly.
- A second request arriving between the first's claim and its settle reads `claimed` too — the
  claim's lookup is a separate statement, which `action_ledger.ts:163-168` states in those words.
  Also still fatal.

So the window T10 opens is "the effect completed cleanly, the row was written, and only then did the
stream end" — the challenge-in-a-later-round case the briefing describes, which is real but is not
what a retry storm or a dropped connection produces. The disconnect-during-the-handler case, the
commonest death of a streaming mutation, is untouched. A host told the rail's severity fell to low
because replays are no longer fatal will still meet a fatal replay on the path it actually hits.

**Applies to the no-content version too.**

## 2. Arguments I RETRACTED

1. **"A captured confirmation token becomes a read capability over the handler's output for a third
   party."** Measured against `verifyToolConfirmation`: a token minted for
   `{t1, principal-A, transfer_funds, args}` does **not** verify for a different principal, a
   different tenant, a different tool, or different arguments — every field is re-derived from the
   serving request and a mismatch is simply a different MAC. A replay therefore needs the
   principal's own authenticated session, in which case the attacker can authorize the action
   outright. Dropped; the disclosure in finding 3 is to the *same* principal and survives only
   because erasure does not reach the row.
2. **"Another tenant can read tenant A's recorded result through the hand-back."** `effect_key` is a
   MAC over `tenantId`, so tenant B cannot produce it, and `#lookup` (`action_ledger.ts:244`) is
   tenant-filtered so a forged key refuses rather than returning A's row.
   `security_action_ledger_at_most_once.spec.ts:399` already pins it, including that the refusal
   message does not carry A's result. Dropped.
3. **"A settled row expires while its token still verifies, the claim's
   `ON CONFLICT DO UPDATE ... WHERE expires_at <= now()` takes the row over, and the effect runs a
   second time with T10 hiding it."** Measured: `TOOL_CONFIRMATION_TTL_MS` is 300 000,
   `TOOL_ACTION_LEDGER_TTL_MS` is 900 000, and `ai_provider.ts:524-529` constructs `AiActionLedger`
   with **no `ttlMs` override**, so no host can invert them. Dropped, and it was never T10's.
4. **"The hand-back overflows the current round's result bound and under-reserves the cost gate."**
   Measured: the re-fence bounds to the current `maxResultChars`, so the injected turn is never
   longer than the ceiling. The drift runs the other way, which is finding 5. Dropped as an
   overflow.
5. **"The replayed turn embeds the first attempt's tool-call id, so the re-injected turn is
   malformed (a `tool_result` referencing a `tool_use` the assistant turn does not carry)."**
   Measured: `buildToolResultTurn` puts the id in `toolCallId`, never in `content`; the hand-back
   carries the current call's id (`toolCallId = c9` over content stored under `c0`). Dropped.
6. **"A model that emits the same action twice in one round is a new T10 break."** Reading the loop,
   it is the opposite: today the first thunk runs and settles, the second throws
   `tool_confirmation_invalid`, and the round is left half-applied with the stream dead — exactly
   what `tool_loop.ts:270-274` exists to prevent, defeated because the claim lives in `run` and not
   in `plan`. T10 **improves** that case. Reported as an argument *for* T10 rather than suppressed.
7. **"A `settled` row with a NULL `result` would hand the model an empty success turn."** Reachable
   in principle (`serializeToolResult(null)` returns `''`, so the turn would be
   `<tool_result></tool_result>`) but I could not construct it: in this package `settle` is only ever
   called with `resultTurn.content`, a string, and `fail` moves the row to `failed`. Moved to
   section 3 as a thing a database would decide.

## 3. What I could not reach

- **No database.** Every ledger measurement ran against a stateful in-memory fake of the real
  table's three states. I never ran the real `INSERT ... ON CONFLICT DO NOTHING RETURNING`, the
  `WHERE state = 'claimed'` guard on `settle`, or the expiry predicates. The open question needing
  one is retraction 7: whether a real `settled` row can carry a NULL or truncated `result` (a crash
  between the handler returning and the `UPDATE` landing, a refused `text` write, an operator edit,
  a replica read), because T10 turns such a row into a silent empty success.
- **No second process.** Finding 7's second half — request B arriving inside A's claim/settle window
  and getting the fatal `claimed` — I argued from the code and the ledger's own docblock, not from a
  race I ran. The number deciding whether finding 7 is the main case or the edge is how often a real
  retry storm lands in `claimed` versus `settled`.
- **`settle`'s discarded boolean.** `settle` returns "was this call the one that moved the row out
  of `claimed`", and `#runCall:341` discards it. Under T10 that boolean is the only value in the
  system that could distinguish "I settled this" from "somebody else did", which a correct
  `already_completed` arm arguably needs. I did not build the two-writer experiment.
- **The stub and the service disagree about the schema.** `action_ledger.ts` qualifies through
  `qualifyBackofficeTable(deps.schemaName, ...)` with an explicit docblock that "a host that renamed
  the schema must not have every action tool fail closed", while
  `0002_create_ai_action_ledger_table.stub:23` hardcodes `withSchema('backoffice')`. On a
  renamed-schema host the table and the query name different places. Not T10's, and I could not run
  a migration, but it bears on whether T10's arm is reachable on such a host at all.
- **No end-to-end stream.** I measured the tool-result turn the model is handed, not the prose the
  human finally reads. Finding 1's last step is the only honest reading of that turn but is
  inference from it, not an observed SSE transcript. A provider double wired through
  `buildToolLoopProducer` and the chat controller would settle it.
- **The response cache.** I did not pursue whether a T10 round's final answer, now a success instead
  of a 403, is stored by the idempotency layer where today nothing is. Both `purgeTenant` and
  `purgeUser` do bump the cache epoch, so erasure reaches it, which is why I ranked it below finding
  3 and ran out of budget before measuring it.

---

## Orchestrator's independent re-verification, 2026-11-15

Three of the lens's load-bearing claims were re-measured against the live source before any
decision was taken, because a lens's report is model output and the house rule is to adjudicate a
finding by running it rather than by reading it.

- **Finding 1's mechanism holds.** `verifyToolConfirmation` (`tools/tool_confirmation.ts`) checks
  parse, expiry and MAC equality and **never consults the ledger**, so a spent token verifies for
  its whole life. `TOOL_CONFIRMATION_TTL_MS = 300_000` and `TOOL_ACTION_LEDGER_TTL_MS = 900_000`,
  read out of `config/constants.ts` with a byte-aware reader because that file carries a NUL and
  grep calls it binary; the ledger row therefore outlives the token by 600 seconds and a `settled`
  row is findable for every second the token works. The claim that re-presenting a stale token is
  documented as normal is the docblock of `parseToolConfirmationHeader` in that same file.
- **Finding 2's ordering holds.** In `#claimAndAuditIntent`, `assertClaimUsable` is called at
  `tools/tool_executor.ts:439` and the intent `append` begins at `:441`, so the refusal precedes the
  only audit write on that path. Today the throw is caught upstream and becomes the `denied` row; an
  early return in its place writes nothing.
- **Finding 3 was measured independently and first.** Before the lens was launched, the orchestrator
  had already measured that `ai_action_ledger` has `tenant_id` and no principal column, that
  `AiBackofficePurgeSeam` declares `purgeTenant` alone, and that `purgeUser` runs epoch, memory,
  companion and embeddings only. The lens's numbers agree with that measurement.

Finding 7's two halves and retraction 7 remain the lens's reading rather than anything re-run here,
and the "could not reach" section is carried forward as owed work rather than as settled fact.
