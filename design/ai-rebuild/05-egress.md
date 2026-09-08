# 05 Egress: the wire, the providers, and the bytes nobody owns

Wave 2, the first wave here that changes runtime behaviour, and `19-execution.md` names it the
prerequisite for waves 3 and 4. Twenty-nine locations, ten high, fifteen medium, four low, none critical,
and eight invariants.

Two properties make it load bearing out of proportion to those severities. **`04-carrier.md` names
invariant W1 as its own precondition**, because landing the carrier work first installs a bound that masks
four confirmed wire defects and leaves them untested behind a green spec. And **the shared root under both
out-of-memory defects is not in this package**: core's `safeFetch` buffered path has no byte cap, so a fix
landing only on the AI side leaves the embedding provider dying on a large response while every wire
budget spec reads green. The rest is one habit in four domains: a many-membered foreign vocabulary read
through a single boolean, a host callback invoked as a bare function, a catalog row identified by half its
key, and three states spelled the way "nothing was wrong" is spelled.

## 1. What already ships

- **The bounded reader exists here.** `#drainBounded` (`embedding_ingestion_service.ts:541-577`) reads a
  body against a ceiling and cancels the reader in its `finally` at `:575`. W1 copies it rather than
  re-deriving it. Control grep: `getReader()` appears in `packages/ai/src` at exactly `base_provider.ts:70`
  and `embedding_ingestion_service.ts:544`.
- **The stop-reason module gets the hard half right, deliberately.** `sanitizeStopReason`
  (`stop_reason.ts:113-116`) truncates; `sanitizeModelVersion` (`:137-140`) drops an out-of-bound value
  whole, and its docblock argues that policy, because half an identifier reads like a whole one to whoever
  queries the column later. Section 4 records how the first draft erased it.
- **Core ships the loopback classifier this rail needs**, `isLoopbackUrl`
  (`packages/core/src/utils/url.ts:387`), matching `localhost`, 127.0.0.0/8, `::1` and IPv4-mapped loopback
  while stating that private and cloud-metadata ranges stay blocked.
- **The deadline machinery ships and nine seams use it correctly by hand**, `raceDeadline` and
  `composeDeadlineSignal` (`host_deadline.ts:27`, `:80`), as does the promise memo at
  `compliance/policy_engine.ts:119-129`; core's `onRequestDisconnect`
  (`packages/core/src/utils/signals.ts:46`) is already consumed at `stream_extension.ts:307`.
- **A shipped total record already forces a stop decision**, `ABORT_REASON_BY_STOP:
  Record<AiStopDisposition, StreamAbortReason | undefined>` (`stream_extension.ts:221`). W8 leans on it;
  the first draft never cited it and credited an inert guard instead.
- **The circuit's scan is real** (`check-ai-invariant-9.mjs`, `EGRESS_ROLES` at `:47-56`), and **the doctor
  already detects a dead operator credential**, `ai_endpoint_check.ts:228` pushing
  `ai_endpoint_unauthorized` at severity `error` at `:236`. What is missing is a passive detector, which is
  narrower and truer than the review's claim.
- **Two refusals of an unnameable model already ship**, `cost_gate.ts:564-570` and
  `openai_compatible_embedding_provider.ts:83-89`. The chat base is the one that substitutes.
- **Router determinism ships**: the unconditional `a.index - b.index` tie-break (`model_router.ts:659`) and
  `clip` at `:786`. So does the closed twin `AI_ROUTE_CRITERIA` (`types/model_catalog.ts:119`) beside the
  deliberately open `AiRouteCriterion` at `:116`, the health vocabulary's home `PROVIDER_HEALTH_CODES`
  (`provider_circuit.ts:206-212`), and the trip matrix at `security_ai_guard_emission_matrix.spec.ts:562`,
  whose completeness assertions at `:1323-1330` are a genuine compile gate over guard ids.

## 2. The gap

**The byte accounting has no total, and the missing piece is in core.** `safeFetch`'s buffered branch at
`safe_fetch.ts:624-634` builds `const chunks: Buffer[] = []` from `res.on('data', ...)` and calls
`Buffer.concat`, with no cap of any kind. Control grep: `maxBytes` and `content-length` return zero hits in
that file against five for `SafeFetchFailureKind`, so the search works.
`OpenAICompatibleEmbeddingProvider.embed` reaches that branch through a `#post` that never passes
`streaming`, so the whole body is resident before `await res.json()` at
`openai_compatible_embedding_provider.ts:79`, and no AI-side accumulator type can apply there, because no
string is accumulated in AI code at all. Above it, five values grow with nobody holding the total:

| Where the bytes grow | The line | What it means |
|---|---|---|
| The body reader | `base_provider.ts:78` | `getReader()` with no ceiling and no cancel on every exit. |
| The frame buffer | `sse_frames.ts:19` | A stream with no `\n\n` grows one buffer for the life of the response, rescanned per chunk. |
| Anthropic tool args | `anthropic_sse.ts:153` | `block.args +=`, with the declared 16,000-character ceiling downstream in `tool_input.ts`. |
| OpenAI tool args | `openai_sse.ts:139` | The same append, plus map cardinality. |
| The tool loop | `tool_loop.ts:223` | `assistantText += fragment.data`, the third instance and outside every rail's location set until the review filed it. |

Two panel corrections narrow this. At `openai_sse.ts:139` growth is time-bounded by the composed abort, so
the honest description is heap pressure under concurrency rather than an unbounded leak, though the cap is
still the right bound. And the earlier coverage note calling
`openai_compatible_embedding_provider.ts:79` a legibility fix was wrong: that line was the one place an
unbounded whole-body accumulation survived every invariant in the first draft.

**The classifier.** `base_provider.ts:148` writes `res.status === 429 ? 'rate_limited' :
'provider_unavailable'`, and `openai_compatible_embedding_provider.ts:75` writes it again under a comment
saying the two must not diverge. So a 401, 403 or 400 becomes a health code, a permanently true
configuration fault feeds the breaker every tenant on that shared credential streams through, and a
retrying client manufactures the failures that open it. In the other direction `base_provider.ts:269`
collapses all four members of `SafeFetchFailureKind` (`safe_fetch.ts:137`) into `unreachable`, which is how
`tls` got lost and why the doctor's most specific branch at `ai_endpoint_check.ts:263` is correct and dead
for want of a producer. The panel folded two findings into that line as one defect stated twice.

**Residency.** `residency_gate.ts:113` hand-rolls `host.startsWith('127.')`, which
`https://127.0.0.1.attacker.example/v1` walks through under `mode: 'local-only'`; separately
`residency_gate.ts:85`, `:93` and `:134` call a host resolver with no memo and no deadline, three times per
chat re-route. The panel's correction on the first is section 4, and it is the most valuable passage in the
rail: the first draft fixed it by importing the wrong foreign contract.

**The circuit.** `provider_circuit.ts:151` declares `probeStartedAt` and gives it one effective reader,
inside `admit()`. Neither the half-open arm of `record()` at `:357-366` nor `#retryAfterMs` at `:483-487`
reads it, so a straggler admitted before the circuit opened is credited as the probe and closes it, and a
client held for up to `openMs` is told `Retry-After: 1`. The panel narrowed the third location: the
`?? this.#settings.openMs` at `:415` is dead and stays dead, because `#refuse` is only entered with
`openedAt` defined (`:315-316`), and the first draft's claim that the fix revives it was false.

**Catalog and router.** `model_catalog.ts:204` dedupes on `entry.id` alone, so two providers serving one id
refuse the whole catalog and chat's cross-provider re-route bails at `ai_chat_controller.ts:1342`.
`model_catalog.ts:236` bounds the shape of the collection and nothing inside it, so
`capabilities: ['x'.repeat(50_000_000)]` passes every named bound before `:279` spreads it and
`model_router.ts:592` puts it in a `Set`. And `model_router.ts:706` builds a comparator by subtracting two
sentinel keys from `contextKey` (`:636`), so two entries both omitting `maxInputTokens` yield NaN. The
panel narrowed this too: the determinism half is wrong, because SortCompare coerces NaN to `+0` and the
sort is stable. What breaks is that every criterion the host declared after `context` is skipped.

**Absence used as a channel.** `openai_sse.ts:61` discards an id-less tool call, deliberately and
documented at `:20-21`, then finalizes to zero calls and emits a stop spelled like a clean one.
`model_router.ts:613-617` and `types/model_catalog.ts:151-157` promise a sunset countdown in prose and emit
nothing, and `ai_endpoint_check.ts:157` returns `[]` after iterating zero providers, which reads as a
healthy deployment. At `types/model_catalog.ts:139` and `:140`, `maxOutputTokens` is validated, copied into
the admitted entry, documented and never applied, under a file header at `:19-23` promising that every
field there is read by something; `base_provider.ts:134`'s `builtinDefaultModel = ''` is the same act from
the other end, a value invented so a path could compile and then sent on the wire.

## 3. The invariants

W`n` is D1-I`n` in `analysis/D1-wire-and-providers-final.md`, so W3 is D1-I3 and other documents cross
reference by that id.

### W1. Every provider byte is charged to a budget owned by whoever opened the socket

**Statement.** `safeFetch` takes `opts.maxBytes` and enforces it on both the buffered path
(`safe_fetch.ts:624-634`) and the streaming path, failing with a typed `SafeFetchError` rather than
concatenating. Inside `packages/ai/src` a value that grows across wire chunks is a `WireAccumulator`, whose
only mutator is `append(chunk: string): void`, whose only producer is `WireBudget.accumulator(cap)`, and
which has no `+`, no `+=` and no `concat`. `HttpAiProvider.stream` reads the body through
`readProviderBody(res, budget)`, which owns `getReader()`, charges every chunk, and cancels the reader in
its `finally` on every exit; what it hands to `parseBody` is a `BudgetedByteSource`, and `parseSseFrames`
accepts nothing else.

**Altitude.** Five locations plus one core hole are one decision. The reader, the framer, the two dialect
accumulators and the tool loop each hold a piece of one response and none can see the total, while the
transport underneath will concatenate a body of any size. Bounding them one at a time leaves the next
accumulator unbounded and `Buffer.concat` at the bottom.

**Mechanism**, from the foundation's catalogue: a **branded type**, **a field required at construction**,
and **a source scan in `npm run check`**. `providers/wire/wire_budget.ts` exports the budget, the
accumulator, `SseFrameBuffer` and a non-exported `declare const WIRE_BUDGET: unique symbol`, with
`BudgetedByteSource = AsyncIterable<Uint8Array> & { readonly [WIRE_BUDGET]: WireBudget }`. `streamBytes`
(`base_provider.ts:65-79`) becomes `readProviderBody`; `ToolBlock.args` (`anthropic_sse.ts:8-12`),
`ToolCallAccumulator.args` (`openai_sse.ts:6-11`) and `tool_loop.ts:223` become accumulators built only as
`budget.accumulator(MAX_TOOL_ARGS_CHARS)`, so the cap is a constructor argument and an accumulator with no
ceiling does not exist. Constants land beside `MAX_TOOL_ARGS_CHARS` (`constants.ts:906`) as `DEFAULT_*` and
`MAX_*` pairs asserted through `assertBoundedInteger` (`validate_config.ts:2627`), and
`scripts/check-ai-wire-bound.mjs` bans `.getReader()` under `providers/**` outside `readProviderBody` while
requiring every `deps.fetch(` to pass `maxBytes`.

**Why the pattern becomes inexpressible.** `block.args += delta.partial_json` and
`buffer = buffer + decoder.decode(chunk)` stop compiling, so `npm run gate -- ai` reddens on the exact line
of the defect, and `parseAnthropicStream(plainGenerator)` stops compiling because the brand key is not
exported. The abstract declaration widens to `parseBody(source: BudgetedByteSource)`, and since TypeScript
method parameters are bivariant and `AsyncIterable<Uint8Array>` is the supertype, a host subclass keeps
compiling. **What is not closed:** a future dialect parser can declare its own `let text = ''` and grow it,
because the brand constrains the source and the two shipped fields, not every local. That residue belongs
to the scan, and a scan is weaker than a type; the teardown half is weaker the same way, since only the
grep stops a future adapter calling `res.body.getReader()` itself.

**Fail posture.** Fail-closed: over the bound the stream dies with `AIException('provider_wire_overflow')`
and the socket is cancelled, because truncate-and-continue would hand the tool loop half a JSON document
and `tool_input.ts:10-13` already states the bound-before-parse posture. `safeFetch` fails rather than
returning a short body, because a silently truncated embeddings response is a silently wrong vector.

**Mutant.** Change `SseFrameBuffer.append` to `if (this.#len > cap) return` and
`resilience_wire_budget_bounds_unframed_stream.spec.ts`, feeding `parseSseFrames` a 2 MB stream with no
`\n\n`, must redden on `provider_wire_overflow` and on peak accumulation under the cap. Restore
`args: string` and write `block.args +=`, and the gate must fail to typecheck on that line. Remove the
buffered-branch `maxBytes` check and a new core spec must redden through the embedding provider. Revert
`sanitizeModelVersion` to length-only and a case feeding `"gpt-4\u0000"` must redden asserting `undefined`,
dropped rather than truncated or stripped. **Null mutant:** rename the local `chunk` to `bytes`, reflow the
`finally`, add `// never += an accumulator; use append()`; every guard stays silent and the scan must not
flag the `+=` or the word `getReader` in prose.

**Guard.** `check-ai-wire-bound.mjs`, the compile errors, the unframed-stream spec, and a core spec for
`maxBytes` on both branches. **Additive**: the parameter widens, `safeFetch` gains an optional field, and
`HttpAiProvider`'s exported signature is unchanged.

### W2. A foreign value becomes an `AIErrorCode` in exactly one function, and no `.status` read reaches a health code

**Statement.** `classifyEgressFailure(f: EgressFailure): EgressVerdict` is the only function in
`packages/ai/src` turning a transport error, an HTTP status, a vendor error payload or a decode failure
into an `AIErrorCode` or an `AIProbeReason`. A non-429 4xx resolves to `invalid_request` and is never a
health code; 408, 429 and 5xx stay health codes; the 401/403 arm emits
`guard.ai_provider_credential_rejected` and `AI_PROVIDER_AUTH_REJECTED_METRIC`. Separately
`isLoopbackEndpoint` is deleted and its one caller uses core's `isLoopbackUrl`.

**Altitude.** Seven locations are seven copies of reading a many-membered foreign domain through one
boolean, two of them the same expression written twice under a comment saying they must not diverge.
Fixing them individually leaves the eighth free to be written next month.

**Mechanism**: **`Record<(typeof CLOSED_ARRAY)[number], V>`** for the HTTP arm over a new
`EGRESS_HTTP_CLASSES` tuple, a total `Record` over the kernel's closed four-member `SafeFetchFailureKind`
for the transport arm, and **a source scan in `npm run check`** for the shape rule. New
`services/egress_outcome.ts`, with the tuple beside `PROVIDER_HEALTH_CODES`
(`provider_circuit.ts:206-212`) so the health vocabulary stays in one file. Consumers:
`base_provider.ts:143-152`, `:186-217` and `:264-270`; `openai_compatible_embedding_provider.ts:70-79` with
`res.json()` moved inside the classified try; `openai_sse.ts:49` and `anthropic_sse.ts:49`; and the three
sites outside `providers/` the review found, `stream_extension.ts:905/916`, `retrieval_service.ts:269-271`
and `embedding_ingestion_service.ts:466-478`. Residency: `residency_gate.ts:101-113` becomes
`isLoopbackUrl(baseUrl)` from the core url subpath `validate_config.ts:3` already imports. The guard is
`tests/@architecture/boundaries/ai_egress_verdict_is_single_sourced.spec.ts`, failing any expression
combining a `.status` read with an `AIErrorCode` literal, over `providers/**` plus every file importing
`providerHealthCode`.

**Why the pattern becomes inexpressible.** The day the kernel adds a fifth `SafeFetchFailureKind` this
package fails to compile rather than folding it into `unreachable`, which is exactly how `tls` got lost; a
new HTTP class with no verdict is a compile error, and so is the new guard id with no `TRIP_MATRIX` recipe.
**What is only a red guard:** the ternary reintroduced at a call site is caught by the shape spec, not the
compiler, and a determined author can build the code string. What the shape rule buys over the literal ban
the review killed is that it fires on the defect and is silent on all eight legitimate vendor-vocabulary
literals, so it needs no exemption list to hollow it out. **And `isLoopbackUrl` is a correct function, not
a forcing construct:** nothing stops the next hand-written hostname comparison, which is a known-uncaught
row with a ticket.

**Fail posture.** Fail-closed on residency, since a hostname is never loopback: loopback is an address fact
and a name is a DNS question the transport answers. Fail-closed toward the request on the HTTP arm, so a
permanently true configuration fault never feeds a breaker shared across tenants. A decode failure on a 2xx
body becomes `provider_unavailable`, the code `parseOpenAiEmbeddings` was written to raise.

**Mutant.** Reintroduce the ternary at `base_provider.ts:148` and
`security_vendor_4xx_never_opens_the_circuit.spec.ts` drives `HttpAiProvider.stream` with a stubbed
`deps.fetch` answering 401, asserting `caught.aiCode === 'invalid_request'` and that `providerHealthCode`
of it is `undefined`, which exercises the call path rather than the classifier. Delete the `'tls'` row and
the gate fails to typecheck. Restore `host.startsWith('127.')` and `security_residency_gate.spec.ts`
reddens on `https://127.0.0.1.attacker.example/v1` under `mode: 'local-only'`. **And the mandatory
anti-inert mutant:** re-point the loopback test at `isInternalAddressLiteral`, and a case must redden
asserting that `https://10.0.0.5/v1` and `https://192.168.1.10/v1` are refused under `local-only` and that
`endpointIsLoopback` is false for both. Without it the attacker-hostname mutant still passes under the
regression and the suite reads green. **Null mutant:** rename the parameter `f` to `failure`, reorder the
record's keys, add `// never map res.status to 'provider_unavailable' here`; every guard stays silent and
the shape spec must not flag the comment.

**Guard.** The single-sourcing spec, the two total records, an extension to
`scripts/check-safe-fetch-classification.mjs` requiring that a file containing `isPinRefusal(` under
`providers/` contains no other terminal verdict, and the `TRIP_MATRIX` gate.

**Behaviourally breaking for one caller class, deliberately.** A vendor 401, 403 or 400 that returned a
retryable 503 now returns a fatal 4xx. That is what it buys: the amplifying loop where a retrying client
manufactures the failures that open the shared circuit cannot be closed additively, because the whole
defect is the status the client is given.

### W3. An outcome cannot be recorded without the admission that produced it

`admit` returns a `ProviderAdmission` carrying `readonly [PROVIDER_ADMISSION]: true`, where the symbol is a
module-local `declare const … : unique symbol` in `provider_circuit.ts` exported nowhere, and
`record(admission, outcome)` replaces `record(key, outcome)`; the half-open arm folds a verdict in only
when `admission.holdsProbe === true`. One function, `nextAdmitAtMs(entry, now)`, answers when the circuit
next admits and `#refuse`, `retryAfterSeconds()` and `snapshot().retryAfterMs` all read it, while
`#retryAfterMs` and the `?? this.#settings.openMs` at `:415` are deleted rather than revived. **Altitude:**
one field with one reader is the single decision behind three locations. **Mechanism:** a **branded type**
plus **a sole constructor with a source scan**, doubles calling the exported
`admissionFor(key, { holdsProbe })`, with `check-ai-invariant-9.mjs` gaining a rule that the symbol appears
in exactly one tracked file. **Inexpressible:** `record(KEY, outcome)` does not compile because no overload
takes a key, and `record({ admittedAt: Date.now(), holdsProbe: true }, outcome)` does not compile because
the brand key is unnameable; under the first design's plain interface it did, which is the foundation's
fourth trap caught inside this bundle. **The retry-after half is honestly weaker:** a second computation of
the same quantity is still writable, so it rests on `ai_circuit_admission_is_single_sourced.spec.ts`,
permitting `openedAt +` only inside `nextAdmitAtMs` and no `??` inside `#refuse`, and an author writing
`entry.openedAt` on one line and `+ openMs` on the next is not seen. **Fail posture:** fail-closed, a
verdict not holding the probe discarded in half-open exactly as the `open` arm at `:349-355` already
discards one, the lease at `:320` stopping a wedge. **Mutant:** drop the `holdsProbe` test and a case that
admits, trips, advances past `openMs`, records success on the old admission and asserts the state is still
`half_open` must redden; today's spec at `:150` cannot express that, since deleting its `circuit.admit(...)`
line leaves it green. Forge a ticket in a scratch file and the gate must fail without an `as never` cast.
**Null mutant:** rename `entry` inside `nextAdmitAtMs`, reflow it, add
`// not openedAt + openMs; the probe lease can be later`; the spec stays silent, because it scans code and
not comments. **Additive** on the public surface, since none of these symbols is exported, and internally
breaking for every recording site and test double, which is the point: the compiler enumerates them.

### W4. A host callback is not a callable value

The host-hook fields on `AiConfig` are typed `HostSeam<Args, Ret>`, an object with a `run` method and a
brand rather than a bare function, so `await resolver(tenant)` does not typecheck. The only way to execute
one is `callHostSeam({ scope, name, timeoutMs, run })`, where `scope` is a `HostSeamScope` built once per
request or job carrying the live `AbortSignal` and a promise memo, and `callHostSeam` composes the scope's
signal with the deadline, hands the composed signal to the callback **and** races the wait against it.
**Altitude:** nine seams already do this correctly by hand and one memoizes correctly by hand, so the
reason there is a tenth is that wrapping it yourself is the contract. **Mechanism:** **renaming the
symbol** in the catalogue's sense, since the type is no longer callable and every call site fails to
resolve, plus **a source scan**. `gateway/host_seam.ts` wraps the shipped helpers, `defineAiConfig` wraps a
host's plain function at boot, and `runAiGateChain` (`gate_chain.ts:281`) builds the scope from
`onRequestDisconnect(ctx)` onto `AiGateBase`, so every stage before `liveness` has a real disconnect signal
without moving the concurrency slot; the `new AbortController().signal` at `ai_chat_controller.ts:1340` and
`ai_extract_controller.ts:714` becomes `scope.signal`, and `residencyResolverTimeoutMs` is a new
boot-validated field with its `DEFAULT_*` and `MAX_*` pair. `scripts/check-ai-host-seam.mjs` is a
**ts-morph pass**, not a regex: it loads the `AiConfig` declaration, enumerates its function-typed and
`HostSeam`-typed members, and requires each to be invoked only inside `callHostSeam`; a second rule bans
`new AbortController()` across `packages/ai/src/**` with a pinned two-entry allow-list, `host_deadline.ts`
and `ai_endpoint_check.ts:46`, each carrying its reason inline.

**Inexpressible:** `await resolver(tenant)` stops compiling at all ten sites the compiler enumerates,
`residency_gate.ts:85` and `:127` plus the six `enforceEmbeddingResidency` callers
(`ai_embed_controller.ts:160`, `ai_retrieve_controller.ts:85`, `ai_chat_controller.ts:1511`, `:1734`,
`ai_ingestion_job.ts:121`, `ai_batch_job.ts:127`), and a second unmemoized call is no longer a second host
round trip because the memo lives in the scope. **Honestly weak twice:** a caller could still build a scope
around a dead controller, and what stops that is an unexported constructor plus a scan rather than a type;
and the ts-morph rule cannot be outgrown by a hook added later, but can be evaded by aliasing the value.
**Fail posture:** fail-closed and unchanged, a fired deadline being the `residency_denied` a throwing
resolver already produces at `residency_gate.ts:94`, which is why racing matters and not only cancelling,
as `host_deadline.ts:11-16` states. **Mutant:** make `callHostSeam` await `run()` directly and
`resilience_residency_resolver_deadline.spec.ts` must reject within the configured timeout; today it hangs,
which is itself the proof no such spec exists. Delete the memo and a case counting resolver invocations
across a re-route reddens at 3 instead of 1. Add a new function-typed hook to `AiConfig` and invoke it
directly, and the scan must redden **without being edited**: that is the mutant that would have caught the
first draft's vacuous rule. **Null mutant:** rename `scope`, add `// do NOT new AbortController() here`,
reflow the argument object; both scans stay silent. **Additive for a host**, since `defineAiConfig` accepts
the same plain function and `ResidencyResolver` gains an optional second `signal` parameter.

### W5. A catalog row's identity is the (provider, id) pair, and every string leaf is bounded from the type

`admitModelCatalog` dedupes on `catalogRowKey(entry)`, the sole producer of a routing identity, used by the
dedupe and by chat's re-route lookup so the two cannot disagree; `admitEntry` passes every admitted string
through `boundedString(value, MAX_AI_CATALOG_STRING_CHARS)`, **including each element** of `capabilities`
and `acceptedFormats`, bounds both array lengths, and `clip` moves into a shared `services/model_text.ts`
wrapping the raw id at `model_catalog.ts:207, 234, 238, 244, 250, 258 and 267`. The durability is
`scripts/check-ai-catalog-bounds.mjs`, a **ts-morph pass** enumerating the string-typed leaves of
`ModelCatalogEntry`, array element types included, and requiring each to appear as an argument to
`boundedString(` inside `admitEntry`, so a field added later cannot be admitted unbounded. **The pair key
is data, not a type, and this document says so:** `seen.add(entry.id)` stays writable, and what makes the
fix stick is the sole function plus a spec seeding a shape today's cannot, two rows with one id and
different providers, where the duplicate at `behavior_model_catalog_admission.spec.ts:113-120` is a
same-provider spread. Branding the strings was rejected, because `ModelCatalogEntry` is published with
`readonly id: string`. Fail-closed on the bounds, an over-size row refusing the whole catalog as the
existing rule does; fail-open relative to today on the dedupe, deliberately, because two providers serving
one id are two routable models and the tie-break at `model_router.ts:659` already makes the choice
deterministic, which is the objection the current refusal message raises against itself. **The mutant that
matters is the one the review added:** remove `boundedString` from the capabilities **element**, and a case
with `capabilities: ['x'.repeat(5_000_000)]`, array length 1 so every container bound passes, must redden
on `entry_too_large`; adding `readonly vendorNote?: string` and admitting it unbounded must redden the scan
unedited. **Null mutant:** rename `row`, reorder two independent validation blocks, add a comment about
bounding every leaf; nothing reddens. Additive.

### W6. A ranking criterion returns an `Ordering`, and the table is total over the closed twin

`criterionVerdict` returns `Ordering = -1 | 0 | 1`, produced only by combinators total over
`number | undefined`, so `undefined` against `undefined` is `0` and never NaN, and `contextKey` (`:636`)
returns `number | undefined` instead of `-Infinity`. **`ROUTE_CRITERIA` is
`Record<(typeof AI_ROUTE_CRITERIA)[number], …>`, keyed on the closed tuple at `types/model_catalog.ts:119`
and never on `AiRouteCriterion` at `:116`, which carries `(string & {})` and would degenerate to an index
signature.** That is the catalogue's first construct answering the foundation's second trap in one line:
`return contextKey(b) - contextKey(a)` stops compiling since `number` is not assignable to `Ordering`, and
a criterion added to the tuple without a comparator and a description is a compile error. The `default:`
arm at `model_router.ts:713-716` **survives** as a lookup miss returning `0`, because the key comes from
host config, boot validates the order, and a silent no-op beats a `TypeError` on the request path. **The
documentation half is a red guard and says so:** a spec asserts the description text appears in the TSDoc
on `AiRouteCriterion`, in the emitted `build/src/types/model_catalog.d.ts`, and in
`docs/reference/configuration.md`, because checking only the source is checking the source when the
rendering is what a host reads. **Mutant:** add `'latency'` to the tuple with no entry and the gate fails
to typecheck, where under the withdrawn open-union `Record` it compiled; cast a subtraction back into
`Ordering` and a case with `order: ['context','status']` over two entries declaring no `maxInputTokens`
reddens on the chosen model; edit the description in only one of the three artifacts and the doc spec
reddens, in both directions. **Null mutant:** rename the loop variable, reorder the record alphabetically,
add a comment forbidding subtraction; nothing reddens, because the doc spec compares strings and not
positions. Routing under the shipped default (`DEFAULT_AI_ROUTE_ORDER = ['preference']`,
`model_router.ts:100`) is byte-identical. Additive.

### W7. A declared bound is named in a table the type generates, and it is applied

`CATALOG_DECLARED_BOUNDS` is a closed `as const` tuple and
`BOUND_CONSUMERS: Record<(typeof CATALOG_DECLARED_BOUNDS)[number], { file: string; symbol: string }>` names
where each is applied, with a ts-morph pass asserting the tuple equals the optional numeric fields of
`ModelCatalogEntry` and a spec asserting each named file contains its named symbol; `resolveModel`
(`base_provider.ts:155-159`) throws `AIException('invalid_request', '<name> requires a model')` on an empty
resolved model, mirroring `openai_compatible_embedding_provider.ts:83-89`. **This is an honest weak
mechanism and will not pretend otherwise.** A future field can still be validated and never read. What it
gives is detection whose corpus is generated rather than hand-kept, so a bound added later fails the build
until it is in `BOUND_CONSUMERS`, which is strictly better than the withdrawn version that parsed TSDoc
prose for a phrase and would have missed a bound documented in other words. The empty-model half is
detection **for this package's providers only**, since `resolveModel` is `protected` (`:156`) and
`requestBody` is `protected abstract` (`:275`) and the trigger population is precisely the host subclass
that can override either; the grep backstop is scoped to `providers/**` and its docblock says so.

The wiring half is three lines in one controller, and here the review's premise was wrong rather than
right: `RouteChoice` already carries `readonly entry: ModelCatalogEntry` (`model_router.ts:150`) and
`ai_chat_controller.ts:1384-1388` already reads `.entry.provider` and `.entry.id`. What is real is that the
re-route helper drops the entry at `:1388` while `resolveWorstCase` runs at `:358`, before routing, so the
change carries `maxOutputTokens` out of the re-route and re-clamps with
`Math.min(worstCase, entry.maxOutputTokens ?? Infinity)`, and the same in `ai_extract_controller.ts`.
Fail-closed: an empty model refuses locally rather than dialing, and the clamp can only lower a
reservation. **Mutant:** delete the clamp term and a spec re-routing to a 4096-token model under
`maxTokens: 32000` reddens on a worst case of 32000; remove the throw and a case with no builtin, no
`defaultModel` and no named model reddens on `invalid_request` **and** on `deps.fetch` having been called;
add `readonly maxImageBytes?: number` and the pass fails until the tuple grows. **Null mutant:** rename
`worstCase`, move `resolveWorstCase` twenty lines down, add a comment; nothing reddens, because the pass
keys on the type's fields and not on line numbers. Additive: `HttpAiProvider` is public (`index.ts:240`)
with an unchanged constructor, and its behaviour changes from sending `model: ''` to refusing.

### W8. "Nothing was looked at" is never spelled the same way as "nothing was wrong"

**Statement.** Three states indistinguishable from a clean one become their own values: a round whose stop
reason was a tool call and which finalized to zero calls yields a `stop` fragment with a new
`AiStopDisposition` member `'tool_calls_empty'`, decided once in `stop_reason.ts` so both dialects get it;
an entry whose effective status masks a future-dated `sunset` is carried on `RouteChoice` as
`sunsetOn: string | undefined` and surfaced by a doctor check and a counter; an endpoint check that
iterated zero providers emits `ai_endpoint_no_providers` rather than `[]`. **Altitude:** four locations,
one decision, in three modules whose own docblocks argue against exactly this and then leave one case out.

**Mechanism**: two **`Record<(typeof CLOSED_ARRAY)[number], V>`** gates, one shipped and one new. The
shipped one is `ABORT_REASON_BY_STOP` (`stream_extension.ts:221`); alongside it `isFatalStop`
(`stop_reason.ts:95-97`), a boolean `||` that forces nothing, becomes
`STOP_FATALITY: Record<AiStopDisposition, 'clean' | 'recorded' | 'fatal'>` with `isFatalStop` reading it,
and both parsers pass the finalized call count to `stopFragment` (`openai_sse.ts:61-66`,
`anthropic_sse.ts:87-92`) as a **required parameter**, so the decision lives once and neither dialect can
drift. **Where it does not reach:** for the sunset and N=0 arms there is no forcing construct at all.
**Honest weak mechanism**, in those words: a future doctor check can still return `[]` for N=0. They buy a
narrow scan, `scripts/check-ai-doctor-nonempty-verdict.mjs`, requiring every `for (const x of …)` inside a
`DoctorCheck.run` to be preceded by a length test that pushes an issue, plus a spec pinning each new code,
and an operator-visible channel where there is silence today. They prevent nothing. The countdown lands as
a doctor check and a counter and **not** as a per-request guard, because `ai_guard_registry.ts:789`
deliberately refused a guard that would cry every request for as long as the window.

**Fail posture.** Recorded, not fatal, on both surfaces. The chat-versus-extraction split the first design
proposed is not expressible, since `isFatalStop` has exactly one consumer, the shared spine at
`stream_extension.ts:844`, and there is no surface parameter; rather than invent one the split is dropped,
because extraction's own zero-field refusal already covers the case it was invented for.

**Mutant.** Add a member to `AiStopDisposition` and classify it nowhere, and the gate must fail **twice**,
on `ABORT_REASON_BY_STOP` and on `STOP_FATALITY`, where under the withdrawn mechanism it compiled. Delete
the `'tool_calls_empty'` arm from `stopFragment` and a case replaying the id-less tool call at
`openai_sse.ts:127` reddens; today's case asserts only `assert.lengthOf(calls, 0)` and says nothing about
the outcome. **Null mutant:** rename `disposition` in the spine's stop handler, reorder the `STOP_FATALITY`
keys, add the classification as a comment in `anthropic_sse.ts`; nothing reddens.

**Breaking on a published type.** `AiStopDisposition` is exported at `packages/ai/src/index.ts:208` and
reaches hosts through `StreamFragment.stopReason` (`types/ai_provider_contract.ts:170`), so a new member
moves the api-extractor golden and can break a host switching exhaustively on it. `api-extractor run
--local` is part of this change and the release note names it; section 8 records what that leaves with the
user, because `03-public-surface.md` counts one deliberate break.

## 4. What the adversarial review changed

Six of eight invariants had a mechanism claim that did not survive. That is the final's own count and it is
worth stating plainly.

**The near miss the whole bundle keeps is this rail's.** The first draft fixed the hand-rolled
`host.startsWith('127.')` by importing core's `isInternalAddressLiteral`, whose docblock
(`packages/core/src/utils/url.ts:266-268`) says it answers true for loopback **or a private range**, and
whose `:275` returns `INTERNAL_ADDRESS_CODES.has(classified)` over a set holding `url_blocks_loopback` and
`url_blocks_private`. Wired as written, `https://10.0.0.5/v1` becomes loopback under `mode: 'local-only'`
and the compliance engine is handed `endpointIsLoopback: true` for a LAN egress, which is exactly the
endpoint class `config.ai.selfHosted.origins` exists to declare. **And the invariant's own mutant would
still have gone red**, because it tested `https://127.0.0.1.attacker.example/v1`, which the widened
predicate also refuses. The correct shipped control is `isLoopbackUrl`
(`packages/core/src/utils/url.ts:387`). The fix for a foreign contract restated instead of imported was to
import the wrong foreign contract, and no guard in the design could see it. That is why the private-range
mutant is mandatory and why section 5 gives it an ordering row.

**A required second parameter could not reach the function that needed it.** The first draft made the
budget a second parameter of `parseSseFrames`, reachable only through
`protected abstract parseBody(source: AsyncIterable<Uint8Array>)` (`base_provider.ts:276`, implemented at
`claude_provider.ts:70` and `openai_compatible_provider.ts:100`). Either the abstract signature broke,
contradicting the same section's additive claim, or the accumulators owned a budget the reader could not
see, which is the condition the invariant claimed to remove. The brand on the source widens the parameter
instead of narrowing it.

**One sanitizer for two values with opposite policies was a regression.** `sanitizeProviderText(raw,
maxChars)` would have given one charset and one overflow rule to two values sharing neither, and stripping
to `[a-z0-9_-]` corrupts `gpt-4.1` and `meta-llama/Llama-3.3-70B-Instruct`, damaging the audit column the
finding was about. **The unified sanitizer was deleted entirely**, `sanitizeModelVersion` keeps its drop
policy and gains its own charset, and the durability moves to a brand: `AiRunState.modelVersion`
(`stream_extension.ts:343`) becomes `AuditSafeModelVersion | undefined`, mintable only by that function.

**Three claims were decoration and one guard matched zero lines.** `ProviderAdmission` was called
unforgeable while being a plain structural interface, the foundation's fourth trap, and now carries a
non-exported `unique symbol`. The `config.ai` hook scan was reproduced against the tree:
`grep -rn "config\.ai\.[a-zA-Z]*(" packages/ai/src` returns **0 hits** against 325 occurrences of
`config.ai.` that are all message text, so the rule matched nothing and became a ts-morph pass over the
`AiConfig` type. And `security_ai_guard_emission_matrix.spec.ts` was credited for a totality it does not
have, being total over guard ids and not over stop dispositions; the credit is withdrawn from W8 and the
matrix is cited only in W2, where a new guard id genuinely forces a recipe.

**Three findings were rebutted with line evidence.** `RouteChoice` already carries `entry`
(`model_router.ts:150`, read at `ai_chat_controller.ts:1384-1388`), so W7 has no unowned cross-domain
dependency. `ai_endpoint_check.ts:228-236` already emits `ai_endpoint_unauthorized` at severity `error`, so
a dead credential does not lose its only detector, it loses its only **passive** one, and that narrower gap
closes inside the same wave. And two of three sites named as identical dead-signal shapes are not:
`ai_endpoint_check.ts:46` is a doctor probe with no request to disconnect from, and `one_shot.ts:142` is a
documented unit-spec default whose request path always passes a real signal.

## 5. Fix order

Ten constraints, generated into `FIXORDER.md`. The second is the one another document depends on.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **`safeFetch`'s `opts.maxBytes` (core, inside W1)** | Every AI-side accumulator bound in W1 | The buffered path concatenates without a cap, so an AI-side ceiling on the streaming path leaves the embedding provider dying on a 2 GB 200 while the wire budget specs read green. Bounding the transport first makes every later bound a refinement rather than a fig leaf. |
| **W1's budget in `readProviderBody` and the branded source** | **Any tool_call payload counting at `createOneShotCollector` (`one_shot.ts:89`) or `boundedFragmentGate` (`output_gate.ts:37`), which is `04-carrier.md`'s territory** | Counting tool_call payloads at the collector prevents none of the wire failures, because the bytes are resident in `existing.args` (`openai_sse.ts:139`) before a fragment exists. It does make the obvious regression spec pass, installing a green guard over four unfixed defects, which is worse than doing nothing. |
| W1's body ownership, cancelling on every exit | W2's rewrite of the non-2xx arm at `base_provider.ts:146-151` | That arm is both a classification site and a leak site: `streaming: true` at `:172` means safeFetch returns an unread live body. Rewriting the classification first consumes the diff that would have carried the teardown, and the leak survives inside code that now looks correct. |
| W2's `isLoopbackUrl` re-point **and its private-range mutant** | Any other residency change | That mutant is the only test in the domain that can tell the correct fix from the widening the review caught. Land the re-point without it and the next author simplifies it back, the attacker-hostname mutant still reddens, and `local-only` silently admits every RFC1918 endpoint. |
| W2's 401/403 credential guard and counter | W2's reclassification of non-429 4xx as fatal | The reclassification removes the passive signal that an operator key died, and `ai_endpoint_unauthorized` needs `allowNetworkProbes` and a human running doctor. Land the guard id first, where the `TRIP_MATRIX` gate makes it non-optional, and the detector never lapses. |
| W4's memoization | W4's residency deadline | A deadline without the memo multiplies whatever the operator configures by the call count: 2s becomes a 6s worst case on the chat re-route path (`ai_chat_controller.ts:1218/1241/1334`) and worse across the six `enforceEmbeddingResidency` sites. Memoize first and the number the operator set is the number they get. |
| W3's branded admission | W3's honest `Retry-After` | With the honest number but the stale-verdict bug live, a client is told to back off for a full `openMs` while a straggler can still close the circuit seconds later, worse for clients than today's dishonest `1`. The ticket is what makes the advertised hold true. |
| W6's `Ordering` and closed-tuple record | W5's (provider, id) dedupe key | Today's id-only dedupe refuses exactly the catalogs holding two rows with one id, which are also the catalogs most likely to hold several rows declaring no `maxInputTokens`. Land the dedupe first and those catalogs enter a comparator that returns NaN and skips every criterion after `context`. |
| W2's classifier | W8's `ai_endpoint_no_providers` and any doctor wording change | The doctor's most specific branch is dead until a producer exists (`base_provider.ts:269`). Adding doctor codes while the probe still collapses four kinds into one leaves the operator with more codes and the same misdiagnosis. |
| W8's `STOP_FATALITY` record | Adding `'tool_calls_empty'` to `AiStopDisposition` | Adding the member while `isFatalStop` is a boolean `||` compiles clean and classifies the new state as non-fatal by default, the exact silent absorption this invariant exists to stop, planted by the fix itself. |

## 6. Acceptance

- A core spec proves `safeFetch` refuses an over-cap body on **both** branches, and the AI-side spec proving
  it through `OpenAICompatibleEmbeddingProvider.embed` is red first.
- `resilience_wire_budget_bounds_unframed_stream.spec.ts` exists and is red first, and
  `block.args += delta.partial_json` fails `npm run gate -- ai` on that line.
- `security_vendor_4xx_never_opens_the_circuit.spec.ts` asserts a 401 through `HttpAiProvider.stream` yields
  `invalid_request` and that `providerHealthCode` of it is `undefined`.
- The private-range residency case and the attacker-hostname case are both green. Neither alone is
  acceptance, and a forged admission literal does not compile without an `as never` cast.
- `check-ai-wire-bound.mjs`, `check-ai-host-seam.mjs` and `check-ai-catalog-bounds.mjs` are registered in
  `scripts/check.mjs`, each with its positive mutant red and its null mutant silent.
- Adding a member to `AI_ROUTE_CRITERIA` fails typecheck; adding one to `AiStopDisposition` fails typecheck
  twice; the api-extractor golden is refreshed in that same change.
- Twenty-nine locations closed, and `COVERAGE.md` still reads 183 of 183.

## 7. Honesty bound

The wire budget bounds what this package accumulates and what core's transport concatenates. It does not
bound the product of the per-response cap and `maxRounds` in the tool loop: that number falls out of two
independently set knobs and nobody picked the result. It is recorded as known-uncaught with a ticket, and
closing it needs a per-request budget outliving the response budget plus a boot assertion.

A new dialect parser can still declare `let text = ''` and grow it, because the brand constrains the source
and two shipped fields, not every local, and the scan sees `.getReader()` and `deps.fetch(`, not an
arbitrary `+=`. `isLoopbackUrl` is a correct function and not a forcing construct: nothing in the type
system stops the next hand-written hostname comparison elsewhere in the package. W5's pair key, W7's first
half and W8's second and third arms are **honest weak mechanisms** in those words; they make the bug less
likely and none of them makes it unwritable. A host subclass overriding `resolveModel` or `requestBody` is
outside W7 entirely, because the refusal lives inside the method the subclass replaces, and the real fix,
asserting the non-empty model in `stream()` between `resolveModel` and `post`, belongs to a later wave with
the conformance harness.

Three decisions here rest on a language behaviour read and not executed, each one command: that
`parseBody(source: BudgetedByteSource)` keeps a host subclass typed `AsyncIterable<Uint8Array>` compiling
under method-parameter bivariance; that an object literal outside `provider_circuit.ts` cannot satisfy the
`unique symbol` brand; and that the ts-morph passes in W4, W5 and W7 can read the `AiConfig` and
`ModelCatalogEntry` declarations from the workspace tsconfig without a build, since `scripts/check.mjs` runs
before `build:all`.

And the bound binding the whole bundle applies here without exception. **Every claim in this document that
a guard goes red, that a spec stays green, or that a mutant is caught was read from spec source during the
design pass. Not one was verified by planting the mutant and watching the run.** Converting those readings
into observations is work item one of `18-verification.md`, and until that is done the mechanism half of
this rail is a set of hypotheses with file and line numbers attached.

## 8. Open decisions owned by the user

1. **Does `opts.maxBytes` land in core's `safeFetch` as part of this bundle?** Recommended yes. It is the
   shared root under both out-of-memory defects and no AI-side type can reach it, because the accumulation
   happens in core before this package sees a byte. An AI-owned bounded wrapper leaves every other core
   consumer unbounded and puts a fourth copy of the idea in the tree. Same shape as `08-cost-quota.md`'s
   first open decision, and the two should be answered together.
2. **Is `AiStopDisposition` allowed to gain `'tool_calls_empty'` now?** Recommended yes, taken as a
   published-type movement with the golden refreshed in the same change. `03-public-surface.md` counts
   exactly one deliberate break and this is a second movement of published text, so the reconciliation is
   the user's. The tempting additive dodge, giving the union the `(string & {})` tail nine other published
   unions carry, would dissolve the compile gate at `stream_extension.ts:221` into an index signature,
   which is the foundation's second trap; that path needs a closed `as const` twin for stop dispositions
   first, and none exists.
3. **Is the vendor 4xx reclassification taken as a behavioural break?** Recommended yes. The amplifying
   loop cannot be closed additively, because the whole defect is the status the client is given. The cost
   is that a host retrying on 503 sees fewer retries, which is the intended effect.
4. **Does the probe lease keep sharing `openMs`?** Recommended yes for now. `nextAdmitAtMs` makes the
   combined hold honest either way, and a separately configured lease is a new `DEFAULT_*` and `MAX_*` pair
   with no operator asking for it. Revisit if the `Retry-After` values observed after W3 lands are
   routinely near double the configured window.
5. **Is the catalog dedupe relaxation acceptable?** Recommended yes. Two providers serving one id stop
   refusing the whole catalog, which is a deliberate loosening of a fail-closed default, and the tie-break
   at `model_router.ts:659` already makes the outcome deterministic. If the old behaviour must stay
   reachable it is a config field with a paired acknowledge flag, per the foundation's seventh discipline
   rule, never a hardcoded choice.
