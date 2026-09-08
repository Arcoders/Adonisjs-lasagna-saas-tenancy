# 04 The carrier: one measured payload, and every bound reads it

This is the wave that closes the largest cluster in the corpus: fifteen defects, one of them
critical, all consequences of a single decision about a type. It is also the wave that most clearly
shows why this is a rebuild and not a patch campaign, because the fifteen have one fix and it is a
change to what a fragment can say about itself.

**Its prerequisite is in another document.** The wire byte ceiling (`05-egress.md`, invariant D1-I1)
must land first. This document explains why landing this one first would be worse than doing
nothing.

## 1. What already ships

The streaming spine is not primitive. It already holds the shape most of this wave preserves:

- **The refusal posture is correct and stated.** `one_shot.ts:63-70` refuses an over-bound answer
  whole rather than trimming it, with the reason written down: trimming "would hand back an answer
  that looks whole and is not". This wave extends that posture to a second carrier. It does not
  invent it.
- **The output gate composes bound, inspect and re-bound**, and `check-ai-invariant-8.mjs` asserts
  the composer's shape structurally, including that the bound applies first and last. That guard is
  correct and stays.
- **`aiMessage()` is a sole constructor with a source scan behind it.** `check-ai-invariant-14.mjs`
  makes an object literal setting `parts` outside `content_parts.ts` a red build, and invariant I14
  states that `content` is the textual projection of `parts`. That discipline is the model this wave
  copies, and section 4 records how it also killed one of this wave's first-draft mechanisms.
- **`attributeAbort` (`stream_extension.ts:990`) is already a total function** over the abort
  sources. The package knows the right pattern. It applied it once.
- **`classifyStopReason` (`stop_reason.ts:82`) is already a hostile-key-safe `Map`**, and
  `AiStopDisposition` is a closed five-member union.
- **The companion vocabularies already reach their metric families in one direction.**
  `behavior_ai_metric_families.spec.ts:330` walks `AI_COMPANION_SESSION_OUTCOMES`,
  `AI_COMPANION_PAYLOAD_OUTCOMES` and `AI_COMPANION_BUS_OUTCOMES` through `isBridgedAiMetric` and
  carries its own anti-inert control. C8 does not rebuild that direction; it says so in its guard
  line, because the first draft of the analysis proposed exactly that work twice.

## 2. The gap

`StreamFragment` (`types/ai_provider_contract.ts:145-176`) carries the model's bytes in two places,
`data: string` and `toolCall?: AIToolCall`. The docblock is the decision itself, and it gives its
reasoning: tokens is 0 on a tool-call frame because "the tool loop intercepts these between rounds
and never streams arguments to the client".

That is true for the chat loop. It is **false for extraction**, where the tool call *is* the answer:
`ai_extract_controller.ts:892-894` pushes `fragment.toolCall` into `calls`.

Every bound, inspector and meter in the package was written against `data` alone. `output_gate.ts`
and `one_shot.ts` contain **zero** occurrences of `toolCall` (control grep: `fragment.data` returns
hits at `:37` and `:107` in the same file, so the search works). The consequences, one per rail:

| Rail | The line | What it means |
|---|---|---|
| Output gate | `output_gate.ts:37`, `:107` | `inspectBody: true` wires DLP detectors onto a field the extraction answer never occupies. **This is the critical.** |
| One-shot total | `one_shot.ts:89` | The collector short-circuits on any non-default event, so the total-answer ceiling skips tool-call frames entirely. |
| Wire accumulation | `anthropic_sse.ts:153`, `openai_sse.ts:139` | The adapters append with no cap, because the declared 16,000-character ceiling lives downstream in `tool_input.ts:44-52`, after the whole string is resident. |
| Loop pump | `tool_loop.ts:217` | Tool-call frames are retained with no per-round ceiling. |
| Re-sent meter | `tool_loop.ts:286` | Counts `assistantTurn.content.length` and omits the `toolCalls` it re-sends on the same turn. |

And the reason it stayed invisible: **the published invariant I8 says output is bounded, its guard is
green, and the guard is correct.** `check-ai-invariant-8.mjs:11` states outright that it asserts a
`validateFragment` bound is *wired*, delegating the depth of what that validator measures to a
behavioral spec. That behavioral spec measures `fragment.data`. The invariant is true for one of the
type's two carriers and nothing in the chain could notice.

## 3. The invariants

**Numbering, and it does not read off the analysis id.** Every other rail in this bundle numbers so
that the local letter carries the analysis number: `07-tools-hitl.md:74` says "T*n* is analysis
invariant D4-I*n*", `10-compliance-erasure.md:99` says the same for G, and the crosswalk across all
thirteen rails is otherwise one to one. This document is the exception, because a draft dropped one
of the eight and the letters closed up behind it. The dropped invariant is restored below as **C8**,
and the crosswalk is published rather than repaired by renumbering: `14-companion.md` cites C7 by
letter at three places, and `07-tools-hitl.md:75` and `10-compliance-erasure.md:101` both cite the
range C3 to C7 by letter. Renumbering would break four citations in three documents to buy an
arithmetic identity. The table buys the same thing the identity was for, which is that a citation
resolves.

| Here | Analysis | Subject |
|---|---|---|
| C1 | D2-I1 | the minted payload size |
| C2 | D2-I2 | the dial and the admission token |
| C3 | D2-I5 | membership before the key |
| C4 | D2-I4 | the minted deadline |
| C5 | D2-I6 | the composer owns the posture |
| C6 | D2-I7 | one way out of the pump |
| C7 | D2-I8 | one flag, one meaning |
| **C8** | **D2-I3** | **the unobserved ending** |

**What the tail compresses, and where the rest of it lives.** C1, C2 and C8 carry the full field set
from the foundation's section 6 template. C3 to C7 carry the statement, the altitude and the fail
posture as argued prose, state their positive mutant in one sentence, and drop the null mutant, the
guard line and the additive-or-breaking line. The compression is deliberate, because none of those
five locations is a critical, and it is the shape `07-tools-hitl.md:75` and
`10-compliance-erasure.md:101` cite as their precedent. It is not free, and the cost is named here
rather than left for a reader to discover: `18-verification.md:57-70` requires every corpus mutant to
carry an `anchor` matching the real file exactly once, a `replacement` asserted to differ from it and
a named `caughtBy`, and none of the three can be lifted from a compressed section. The full mutant
blocks for all eight invariants, positive and null, are in `analysis/D2-stream-spine-final.md`, one
per invariant, at lines 53 (C1), 65 (C2), 77 (C8), 89 (C4), 101 (C3), 113 (C5), 125 (C6) and
137 (C7). Each compressed section repeats its own line number below, so the corpus author never has
to reconstruct this mapping.

### C1. A fragment's answer-payload size is a minted value, and no bound may be computed any other way

**Statement.** `fragmentPayloadChars(fragment): FragmentChars` becomes the only producer of a
`FragmentChars`, a `number` carrying a non-exported `unique symbol` brand, defined beside
`StreamFragment`. It is total in two directions at once:

- over the carrier fields, via `FRAGMENT_CARRIERS: Record<keyof StreamFragment, CarrierRule>`, each
  entry either `{ kind: 'payload', measure }` or `{ kind: 'metadata', reason }`;
- over the frame vocabulary, via
  `ANSWER_PAYLOAD_BY_EVENT: Record<(typeof AI_RESERVED_SSE_EVENTS)[number], readonly (keyof StreamFragment)[]>`,
  mapping the default and `token` events to `['data']`, `tool_call` to `['toolCall']`, every other
  reserved event to `[]`, and a host's unlisted event to `[]`, which is the shipped allow-list
  posture unchanged.

Every bound that reads an answer size takes a `FragmentChars`. `boundedFragmentGate` becomes
`createBoundedFragmentGate({ maxToolArgsChars })` and bounds each carrier by the ceiling that already
owns it: `data` against `AI_FRAGMENT_MAX_CHARS`, `toolCall.arguments` against the resolved
`maxToolArgsChars`.

**Altitude.** Replaces four per-call-site patches with one decision: add `tool_call` to the one-shot
total, cap the retained calls in the loop, measure the right carrier in the output gate, hoist the
argument check out of `tool_input`. Thirteen findings across the cluster are the same fact.

**Mechanism.** A branded type, two closed `Record`s, and a source scan, all named from the
foundation's catalogue. `FRAGMENT_CARRIERS` is keyed on `keyof StreamFragment`, which the interface
closes, so **a sixth carrier field added the way `toolCall` was added is a compile error** until it
is classified. `AI_RESERVED_SSE_EVENTS` is a new `as const` array collecting names already scattered
across `sse_constants.ts` and `stop_reason.ts`.
`scripts/check-ai-fragment-chars-mint.mjs` bans `as FragmentChars` and the brand symbol outside the
minting module, in the shape of `check-ai-invariant-14.mjs`.

**Why the pattern becomes inexpressible.** A bound function's parameter is `FragmentChars`, and
`number` is not assignable to it, so `exceedsFragmentBound(fragment.data.length, ...)` does not
compile. Neither does the destructured spelling `data.length`, which `sources_frame.ts:63-65` shows
is already in the tree, because it is the type of the expression that fails and not its spelling.
Adding a seventh carrier without deciding whether it holds the answer does not compile. Adding a
reserved event without deciding the same does not compile.

**Honest limit, and it is the whole prerequisite.** This bounds the **answer**, not the **wire**. The
bytes are resident in `block.args`, in `existing.args` and in the frame parser's buffer before a
fragment exists. Nothing here prevents an OOM.

**Fail posture.** Fail-closed. A fragment whose measured carrier crosses its ceiling is refused
whole, never trimmed, extending the collector's shipped posture.

**Mutant.** Restore the pre-fix short-circuit so `tool_call` frames contribute nothing. A producer
yielding one tool-call frame whose arguments exceed `maxResponseChars` must resolve
`{ outcome: 'aborted', reason: 'fragment_rejected', overBound: true }`. Red today.
**Null mutant:** rename the local `admitted` to `frame`, reflow the event map across more lines, and
add a comment reading `// never measure fragment.data.length directly`. The scan must stay silent,
because it looks for the brand and the cast, not for the words.

**Guard.** `check-ai-fragment-chars-mint.mjs`. `check-ai-invariant-8.mjs` is left alone: its header
correctly disclaims depth, and the depth is now the compiler's.

**Additive.** `boundedFragmentGate` becomes a factory, a package-internal signature change at three
call sites. No published type moves.

### C2. The dial cannot be turned before the round is admitted

**Statement.** `ToolLoopUsage` ceases to exist. `ToolLoopDial` is a class with private `#calls` and
`#chars`, getters, and one mutator `record(admission: RoundAdmission, appendedChars: number)`.
`RoundAdmission` is a branded token returned only by `await admitRound(round)`, which consults the
before-round hook for rounds two and later and applies the total-call ceiling.
`appendedTurnChars(message)` measures a re-sent turn through
`TURN_CHAR_RULES: Record<keyof AIMessage, TurnCharRule>`.

**Why the pattern becomes inexpressible.** `deps.usage.calls += 1` fails three ways at once: the type
is gone, the property is a getter with no setter, and `record` demands a `RoundAdmission` that does
not exist until the gate has returned. A structurally identical `{ calls: 0, extraPromptChars: 0 }`
is not assignable to a class with `#` private fields, so no caller can forge a dial that skips the
interlock. A field added to `AIMessage` makes the rule map a compile error until someone decides
whether it is priced.

**The exclusion that is deliberate.** `TURN_CHAR_RULES.parts` is
`{ kind: 'excluded', reason: 'INVARIANT I14: content is the textual projection of parts' }`, pinned
by an architectural spec that asserts both the kind and that the reason cites I14. See section 4:
this is where the first draft walked into a shipped invariant.

**Boot relation.** `maxToolCallsPerRequest` is asserted today independently of
`maxRounds x maxToolsPerRound`, so boot accepts a triple whose call boundary falls mid-round. The
relation lands through the existing `fail()` choke.

**Fail posture.** Fail-closed on the wallet in both directions: recorded only after the gate that
could prevent it, so never over-recorded; and a re-sent turn's tool-call arguments counted, so never
under-recorded.

**Mutant.** Three positive.

1. Move `dial.record(...)` above `await admitRound(round)`. It does not compile, which is the point.
   The runtime-visible version makes `admitRound` return a pre-minted admission and asserts
   `usage.calls === 1` after the round-two denial in `behavior_tool_loop.spec.ts:226`, which wires no
   `usage` today and so sees nothing.
2. Change `appendedTurnChars`'s `toolCalls` entry to `{ kind: 'excluded' }`. A two-round loop whose
   round-one tool call carries 4,000 argument characters must settle strictly higher than the same
   loop with `arguments: '{}'`. Red today, because `security_ai_cost_tool_loop_billing.spec.ts:132`
   uses `'{}'` throughout.
3. Return the total ceiling to the run loop. With `maxToolCallsPerRequest: 3` and
   `maxToolsPerRound: 2`, the round whose second call would cross the total must leave
   `executor.calls` unchanged; today it gains one entry.

**Null mutant:** rename the loop variable `plan` to `step`, move the `TURN_CHAR_RULES` entries into
alphabetical order, and add a comment reading `// the dial was once advanced here`. All three specs
stay green and no guard fires.

**Regression guard that must stay green.** `behavior_tool_loop.spec.ts:219-222`, the drop log's
requested count, which is why C1's retention cap counts before it discards.

**Breaking, narrowly.** The rename is breaking on a package-internal export with five call sites, all
in this repo. The boot relation is breaking for a host configuring a non-multiple, and what it buys
is that a pair which cannot both be true is refused at boot instead of half-applying a round at
runtime. The additive alternative (clamp to the nearest multiple and warn through the doctor) is an
open decision in section 8.

### C3. A provider-supplied disposition is checked for membership before it is used as a key

The spine indexes `ABORT_REASON_BY_STOP`, a `Record<AiStopDisposition, ...>`, with a value the
contract types but a **host** supplies. The trusted declaration is the defect: `classifyStopReason`
is hostile-key-safe ten lines away and the spine re-looks-up the same word in an object literal. The
fix is membership-checking at the one adoption seam, and keeping the exhaustive map that decides what
the word means.

**Its mutant, in one line, because section 4 argues about it.** A host provider yielding
`{ event: 'stop', stopReason: 'content_filter' as AiStopDisposition, data: 'x' }` must resolve
`aborted` with `reason: 'model_stop_unknown'`; today it resolves `completed` and the chat controller
writes `outcome: 'completed', reason: null` for a request the model refused. The other two positives
and the null mutant are at `analysis/D2-stream-spine-final.md:101`.

### C4. A streamed call's deadline is a minted positive number

Seven config timeouts default and the one holding the money does not. A defaulted deadline is minted,
not optional, and every Redis command in the companion tick is bounded.

**Ordering, and it is new from the review.** C8's `dialed` discriminator must land before C4, because
a defaulted deadline converts a hanging provider into a `failed_preflight`, which is the one outcome
class the metrics arm cannot currently distinguish.

**Its mutant, in one line.** `resolveStreamTimeoutMs(0)` and `resolveStreamTimeoutMs(Number.NaN)`
must both return the default rather than a falsy number, since core's `if (!timeoutMs)`
(`execute_extension.ts:109`) takes the identical untimed path for either. The three remaining
positives, including the split between the pre-commit and post-commit arms, and the null mutant are
at `analysis/D2-stream-spine-final.md:89`.

### C5. A composer owns the fail posture of every seam its published guarantee depends on

Three of four controllers wrap their failure-audit; the composer that publishes the guarantee wraps
nothing. The wrapper moves to the composer and the three copies are then deleted, in that order,
because deleting first leaves a window in which no site guards the seam, and that window is an audit
outage.

**Its mutant, in one line.** An `auditFailure` that throws `AIException('audit_write_failed')` while
`perform` throws `AIException('companion_too_many_streams')` must still answer **429** with body
`{ error: 'companion_too_many_streams' }`, and the `Retry-After` clause the first analysis proposed
is deliberately absent, because that code is thrown without `retryAfterSeconds`. The breaker positive
and the null mutant are at `analysis/D2-stream-spine-final.md:113`.

### C6. The pump has one way to set a reason, and leaving it cancels the provider call

Two of the four current exits are correct only by accident: a terminal stop frame, and a disconnect
signal that fires for the same reason the write failed. A single `endPump` exit removes the accident
rather than reasoning about it.

**Its mutant, in one line.** Restore `noteReason('fragment_rejected')` plus `break` at the
rejected-fragment exit: a producer recording whether its `signal` fired must show the signal aborted
before the run resolved, and `check-ai-pump-single-exit.mjs` must go red on the same edit, so the
mutant is caught twice. The null mutant, whose comment case is a self-test of the scan, is at
`analysis/D2-stream-spine-final.md:125`.

### C7. One flag never carries two meanings (honest weak mechanism)

A control documented as a latency optimisation must shorten the wait. This one is stated in the
foundation's words as an **honest weak mechanism**: its whole enforcement is one behavioural spec
driven through a counting double. What it buys is that the flag's two meanings are separated in the
type and that the latency claim has a spec at all. What it does not buy is coverage of the real seam,
which passes a three-argument callback the injected Redis manager silently drops. That gap is
`14-companion.md`'s to close, and it is listed in section 5.

**Its mutant, in one line.** Revert `void wake()` to `announcedRev = rev`: with `heartbeatMs` at
10,000 and a fake clock, the payload frame must be on the socket before the first heartbeat tick, and
today it is not. The null mutant, which is what distinguishes this spec from one asserting on a
field's name, is at `analysis/D2-stream-spine-final.md:137`.

### C8. A companion stream's ending is unobserved until something observes it, and every abort source says which ending it is

This is D2-I3, and it is restored. It was absent from the first three drafts of this document while
`COVERAGE.md` reported its four locations closed here. Section 4 records how that happened; this
section is the invariant itself, lifted from `analysis/D2-stream-spine-final.md:70-80`.

**Statement.** Four properties.

- **(a)** `state.outcome` is `CompanionStreamEnding | undefined`, so "not yet observed" is
  representable and distinct from every real ending. Today it is a plain
  `{ outcome: CompanionStreamOutcome }` initialised to `'expired'`
  (`companion_stream.ts:171-174`), so an unobserved stream reports a real ending.
- **(b)** The ending is resolved once, from
  `ATTRIBUTION_BY_SOURCE: Record<(typeof AI_COMPANION_ABORT_SOURCES)[number], CompanionStreamEnding>`,
  evaluated in the priority order `attributeAbort` already uses at `stream_extension.ts:990`.
- **(c1)** The terminal session **metric**, today at `companion_stream.ts:362` and therefore after
  the `finally`, moves inside the `finally`, and nothing that can throw is ever added there.
- **(c2)** The terminal **audit row** stays the controller's. `#auditFailure`'s early return at
  `ai_companion_controller.ts:725` (`if (!(error instanceof AIException)) return`) is widened so a
  non-`AIException` escape still writes a `stage: 'delivery'` row whose reason names the socket
  failure.
- **(d)** The ending-to-metric decision is `Record<CompanionStreamEnding, MetricDecision>`.

**Altitude.** Replaces four per-site patches: an assignment in the `record === null` branch, a
`livenessSignal.aborted` check at `companion_stream.ts:328`, a `catch` around the ready write, and an
extra arm in `#emitOutcomeMetrics`. Four locations. It also forces the vocabulary work all four need
and none can do alone: `AI_COMPANION_SESSION_OUTCOMES` (`constants.ts:2262-2270`) is
`opened|resumed|delivered|expired|disconnected|unavailable|refused`, with no member for a revocation
and none for an unreadable record.

**Mechanism.** `Record<(typeof CLOSED_ARRAY)[number], V>` twice plus a source scan, both named from
the foundation's catalogue. The vocabulary is at `constants.ts:2262`; `AI_COMPANION_ABORT_SOURCES` is
a new `as const` array in `companion_stream.ts` beside the `composeSignals` call at `:153`, which
composes exactly three sources today and is read by a single `disconnect.signal` check at `:328`;
`ATTRIBUTION_BY_SOURCE` and the metric `Record` live in the same file.
`scripts/check-ai-companion-ending-reachable.mjs` asserts that every member of
`CompanionStreamEnding` appears as a literal on the right-hand side of an ending decision in
`companion_stream.ts`. For the spine's `failed_preflight` half (`stream_extension.ts:437`), the
additive form is a `dialed: boolean` discriminator on the existing tag rather than a new tag, so
`ai_errors` counts the dialed-and-failed arm (`:498-509`) without counting the deliberate pre-commit
refusals the runbook calls the mechanism working.

**Why the pattern becomes inexpressible.**
`const state: { outcome: CompanionStreamOutcome } = { outcome: 'expired' }` stops compiling once the
field is `| undefined`, and the single emit site takes a resolved ending, so the code must call the
resolver. A fourth abort source composed at `:153` without a decision is a compile error in
`ATTRIBUTION_BY_SOURCE`. A new vocabulary member with no metric decision is a compile error in the
metric `Record`.

**Honest limit, stated three ways.** First, none of this makes a single **mapping** correct: a
resolver that maps a revocation to `expired` still compiles, and whether `revoked` means revoked is
the spec's job. Second, the **reachability** direction, meaning a declared ending that no branch can
produce, has no type form at all, because a total `Record` over the vocabulary merely restates the
compiler; that half is a source scan and is named as one. Third, (c2) is a widened early return in a
controller pinned by a spec: no type forces an audit row to be written on a socket failure, and
moving the write into `companion_stream.ts`'s `finally` would replace the in-flight exception and
reintroduce R12 in a new file, which is why (c1) moves the fire-and-forget metric there and the audit
write never does.

**Fail posture.** Fail-open on reporting, since a metrics or audit sink failure must never change the
client's answer, which is what the `finally` placement and the fire-and-forget `#emit` at
`companion_stream.ts:376-384` buy. Fail-closed on the vocabulary: an unmapped ending or an unmapped
abort source does not compile.

**Mutant.** Four positive.

1. `resilience_companion_stream_releases_everything.spec.ts:519` ("a record this build cannot read is
   a rolling deploy, not a loss") currently awaits `runner.run({...})` and discards the result.
   Capture it and assert `result.outcome === 'unreadable'`. Restoring the `'expired'` initializer
   turns it red.
2. New: a run whose `livenessSignal` aborts mid-wait must resolve `'revoked'`, and the audit row's
   `reason` must not read `expired`.
3. New, for (c2): a resume flush whose sink rejects must still produce exactly one companion audit
   row. Delete the widening and it goes red.
4. `behavior_stream_extension.spec.ts`: a producer that throws before the first fragment must
   increment `ai_errors` exactly once. Red today, because `#emitOutcomeMetrics` bumps
   `AI_ERRORS_METRIC` only inside `if (result.outcome === 'aborted')` (`stream_extension.ts:437`).

**Null mutant:** reorder `AI_COMPANION_ABORT_SOURCES` from `['liveness','deadline','disconnect']` to
a different literal order while keeping `ATTRIBUTION_BY_SOURCE` total and keeping the evaluation
order in the resolver, rename `state` to `ending`, and add a comment containing the word `expired`.
The reachability scan must stay silent and all four specs green.

**Guard.** `scripts/check-ai-companion-ending-reachable.mjs` in `npm run check`, plus the four specs
above. The "extend `behavior_ai_metric_families.spec.ts` in the second direction" claim is
**withdrawn**: that direction ships at `:330` with its own anti-inert control, and proposing it again
would have been new work over a live guard.

**Additive or breaking.** Adding `revoked` and `unreadable` to `AI_COMPANION_SESSION_OUTCOMES` is
additive at runtime and a typed break for a host switching exhaustively over the union. The `dialed`
discriminator on `StreamResult` is fully additive and is the recommended form. Both are open
decisions in section 8.

## 4. What the adversarial review changed

This document is the fourth draft. The first was reviewed by an agent whose default verdict was
refute, the second was written against that review, and the fourth is written against a bundle-wide
reconciliation pass that read all twenty one documents against each other and against the analyses.
Three corrections are worth recording because they are the bundle's own discipline catching the
bundle.

**A meter total over `AIMessage` walks into invariant I14.** The first draft proposed `promptCharsOf`
as "one ruler" for prompt characters, folding `parts` in. But I14 says `content` **is** the textual
projection of `parts`, pinned by a live architectural spec, and an image contributes no text
deliberately. Folding `parts` in would double-count every text part and price an image's base64
payload as prompt characters, changing the cost reservation for every vision request by orders of
magnitude. **The proposal was withdrawn entirely**, and what replaced it is narrower: measure the
re-sent turn field by field, with `parts` excluded and the exclusion pinned to its reason.

The instructive part is that the first draft's totality argument is what walked into the wall. It
demanded the meter account for every field, and the one field it must deliberately skip was the one
a shipped invariant had already decided.

**An "unconditional accounting" turned a deliberate spec red.** The first draft's C1 would have made
`behavior_one_shot_drain.spec.ts:155` fail: it feeds a 30-character `sources` frame against
`maxResponseChars: 8` and asserts `completed`, which is shipped, deliberate and correct. The
event-classified carrier map exists so that spec stays green while `toolCall.arguments` is still
charged. A design that silently reddens a correct spec has misunderstood the spec, not found a bug.

Three of the review's findings were **rebutted with evidence** rather than accepted, and I verified
one myself: the reviewer claimed the mutant for C3 contradicted its mechanism because `content_filter`
classifies as `refused`. `AiStopDisposition` is
`'normal' | 'truncated' | 'paused' | 'refused' | 'unknown'` (`stop_reason.ts:53`) and `content_filter`
is a **wire key** mapping to `'refused'` at `:79`, not a union member. The reviewer conflated the
provider's word with the disposition. That mutant is now stated in C3 rather than only argued about
here, which is the third correction below.

**An entire invariant had been dropped, and the generated coverage table read green over the hole.**
The analysis carries eight invariants; the third draft of this document carried seven. Title matching
gives the crosswalk in section 3, and D2-I3 had no counterpart anywhere in the document. Two traces
of it survived and both had been quietly repointed at the wrong invariant: the fix-order rows reading
"C3's `dialed` discriminator" and "C3's vocabulary members", and C4's ordering note. Both constraints
are D2-I3's (the analysis assigns the `dialed` discriminator to D2-I3 at its `:74` and its fix-order
table names it as D2-I3's), while C3 as shipped is D2-I5, which introduces neither a discriminator
nor a vocabulary member. The tell was in plain sight: the word "revocation" appeared exactly once in
the whole document, inside a fix-order cell, with no invariant behind it.

Three things follow, and they are recorded rather than smoothed over.

- **This document was the wrong one, and it was the only one.** `analysis/D2-stream-spine-final.md`,
  `COVERAGE.md` and `FIXORDER.md` all agree on the `D2-I*` numbering, and the other twelve rails map
  one to one onto their analysis ids. Nothing outside this file was edited to accommodate it.
- **The restoration is C8 and not a renumbering.** Making `Cn` equal `D2-In` would have required
  moving C3 through C7, and four citations in three other documents name those letters, including
  the two that cite the range C3 to C7 as their own precedent. The crosswalk table in section 3 is
  published instead, and every invariant now says which analysis id it is.
- **The generator could not see it, and that is the durable half.** `build-coverage.mjs` maps a
  location to a rail's topic document by name without checking that the named document carries the
  invariant, so `COVERAGE.md` reported `companion_stream.ts:172`, `:269`, `:328` and
  `stream_extension.ts:437` closed by a section that did not exist. A crosswalk assertion, that every
  `D<n>-I<m>` appearing in a coverage row has a matching invariant in the document that row names,
  catches this class in a few lines. It is not this document's to write and it is not made here;
  section 7 carries it so it is not lost.

**The compressed tail was a real practice and an undeclared one.** Six of the seven invariants
shipped with no mutant, section 4 discussed "the mutant for C3" as a thing the document contained,
and section 6 gave acceptance criteria for two of seven. Three repairs, in the order they matter:
C2's full mutant block is restored, because C2 is a fielded invariant and its omission was an
oversight rather than a compression; C3 through C7 now state their positive mutant in one sentence
and name the analysis line holding the null mutant, which is what a corpus author needs and what
foundation rule 8 makes load-bearing; and section 3 now declares what the tail drops and where it
lives. The compression itself stays, because `07-tools-hitl.md:75` and `10-compliance-erasure.md:101`
cite it by name and by range and neither can be edited from here. What was wrong was never the
choice. It was that the document made the choice and did not say so.

## 5. Fix order

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **The wire byte ceiling (`05-egress.md`, D1-I1)** | **C1** | The cluster states it outright: landing the collector fix first "is worse than doing nothing: it installs a bound that masks four confirmed wire defects and leaves them untested behind a green spec". The obvious regression spec (stream a huge forced tool call, assert a typed refusal) passes while the bytes are still resident before a fragment exists. |
| C4 (a real default deadline) | C1's retention cap | With the timeout unset there is no stop at all on an unbounded accumulating round except a client disconnect. If the cap lands first it becomes the visible stop and the missing deadline stops looking urgent, while it still holds both reservations open indefinitely. |
| C8's `dialed` discriminator (D2-I3) | C4 | A defaulted deadline converts a hanging provider into `failed_preflight`, the one outcome class the metrics arm cannot distinguish today: `#emitOutcomeMetrics` bumps `ai_errors` only inside the `aborted` arm (`stream_extension.ts:437`). Landing C4 first turns a hang into a silence in exactly the metric family the runbook's recipe reads. |
| C8's vocabulary members (D2-I3: `revoked`, `unreadable`) | Any reclassification in the companion stream | The outcome type is an `Extract` over a closed constant array (`AI_COMPANION_SESSION_OUTCOMES`, seven members, verified in the tree) with no member for a revocation. Reclassifying first forces the revocation into a different existing word, which is the same defect wearing a new label, applied after a fix was declared done. |
| C2's settle-side ruler | Any widening of the reservation's carry | Widen what is held while the settle still measures `content` only and the tenant is held for more than can ever be settled, so the hold refuses requests that were affordable. Fix what is measured before what is held. |
| C1's requested-this-round counter | C1's retention cap | The drop log interpolates the requested count and a spec asserts it fires exactly once. Cap before counting and the log reports the capped number. |
| C5's wrapper at the composer | Deleting the three controller copies | Three copies means one implementation, but deleting first leaves a window with no guard, and the window is an audit outage. |
| C6's single exit | Any change to the stop-fragment exits | Two exits are correct by accident; touching them first reasons about the accident. |
| `14-companion.md`'s bus seam wiring | Trusting C7's latency spec as the guarantee | C7's enforcement is one spec through a double. The real seam drops a callback argument. |

Every row above is `FIXORDER.md`'s row for the same edge, with the analysis id spelled in the local
letter. The two rows naming C8 read `D2-I3` there, which is the same constraint.

## 6. Acceptance

- `check-ai-fragment-chars-mint.mjs` in `npm run check`, with its positive mutant red and its null
  mutant silent.
- A tool-call frame over the total ceiling resolves a typed refusal, not a truncated answer.
- `behavior_one_shot_drain.spec.ts:152` and `:66-88` stay green throughout. They are the regression
  guards for this wave, not incidental.
- The boot relation refuses a `maxToolCallsPerRequest` that is not a multiple of
  `maxRounds x maxToolsPerRound`, through `fail()`.
- `ai_turn_char_rules_exclude_parts.spec.ts` pins the I14 exclusion and its reason.
- **C2**: a two-round loop whose round-one tool call carries 4,000 argument characters settles
  strictly higher than the same loop with `arguments: '{}'`, and
  `behavior_tool_loop.spec.ts:219-222` stays green.
- **C3**: a host provider yielding `stopReason: 'content_filter'` resolves `aborted` with
  `model_stop_unknown`, and `stopReason: 'constructor'` puts no `Function` on `run.reason`.
- **C4**: `resolveStreamTimeoutMs(undefined)` returns the default and neither `0` nor `NaN` survives
  it; a producer that never yields resolves `failed_preflight` with `provider_unavailable` inside the
  default deadline, and one that yields then stalls resolves `aborted` with `timeout`.
- **C5**: an `auditFailure` that throws while `perform` throws `companion_too_many_streams` still
  answers 429 with that body, and `check-ai-preflight-arms-classify.mjs` is in `npm run check`.
- **C6**: `check-ai-pump-single-exit.mjs` is in `npm run check` and goes red on the restored
  `noteReason` exit, and the resilience spec shows the producer's signal aborted before the run
  resolved.
- **C7**: the latency spec exists and is labelled as an honest weak mechanism, and it is not treated
  as the guarantee until `14-companion.md`'s bus wiring lands.
- **C8**: `check-ai-companion-ending-reachable.mjs` in `npm run check`; all four positive mutants red
  before the fix and green after; `behavior_ai_metric_families.spec.ts:330` green throughout, since
  it is the shipped half this invariant must not rebuild.
- Two locations closed here; the remaining thirteen cluster findings close in `05-egress.md` and
  `06-extraction.md`. With C8 restored, all nineteen of the rail's locations have a section in this
  document to land in.

## 7. Honesty bound

This wave bounds the answer. It does not bound the wire, and without `05-egress.md` landing first it
installs a green spec over four live OOM defects.

`appendedTurnChars` measures characters as an estimate of tokens. Totality over a message's fields
does not make it exact against a vendor tokenizer, and nothing in this package can.

The `parts` exclusion is a deliberate blind spot inherited from I14, not an oversight. An image
contributes no priced text here for the same reason it contributes none anywhere else. If that
becomes wrong, it becomes wrong for I14 first.

C7 is an honest weak mechanism and is labelled as one. C8's reachability half is a source scan rather
than a type, and its (c2) half is a widened early return pinned by a spec rather than by the
compiler; both are stated inside the invariant rather than only here.

C3 through C7 compress the field set. Section 3 says which fields they drop and where the dropped
ones live, and section 6 now carries an acceptance line for each, but a corpus author writing
`18-verification.md`'s mutants for those five still has to read
`analysis/D2-stream-spine-final.md`. That is a real cost of the compression and it is not paid by
this document.

For three drafts this document was missing an invariant the analysis carries, and `COVERAGE.md`
reported its four locations closed here anyway. The repair is C8. The guard against the class is a
crosswalk assertion in `build-coverage.mjs`, so that a `D<n>-I<m>` in a coverage row must resolve to
a section in the document that row names, and **it does not exist yet**. Until it does, the crosswalk
table in section 3 is the only thing holding this document's numbering to the analysis, and a table
is prose.

Every "this spec goes red" claim here was read from spec source during the design pass. **None was
verified by planting the mutant and observing.** That is `18-verification.md`'s first work item.

## 8. Open decisions owned by the user

1. **The boot relation on the tool-call triple.** Refuse a non-multiple at boot (recommended: a pair
   that cannot both be true should not be configurable) or clamp to the nearest multiple and warn
   through the doctor check.
2. **`ToolLoopUsage`'s rename** is breaking on a package-internal export with five in-repo call
   sites. Recommended: take it, since the interlock is the mechanism and a getter-only class is what
   makes the bad write not compile.
3. **Whether `AI_RESERVED_SSE_EVENTS` is published** or stays internal. Recommended: internal for
   now, since publishing it invites a host to add an event and expect the package to measure it.
4. **C8's two forms, and they are separable.** Adding `revoked` and `unreadable` to
   `AI_COMPANION_SESSION_OUTCOMES` is additive at runtime and a typed break for a host switching
   exhaustively over the union; the `dialed` discriminator on `StreamResult` is fully additive.
   Recommended: take the discriminator now, since C4 depends on it, and take the vocabulary members
   with the wave that reclassifies the companion endings, since landing them later means writing the
   revocation into an existing word first.
