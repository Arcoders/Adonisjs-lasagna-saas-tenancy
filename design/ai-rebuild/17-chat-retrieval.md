# 17 Chat and retrieval: the remainder wave, and why it could not go first

Wave 12, the last one, and `19-execution.md` gives it a heading and no body because the body is this
document. Twelve locations, two high, six medium, four low, none critical, and **ten invariants, tied
for the most in the bundle**. Being last is not being least: it holds the two busiest files in the
package, `ai_chat_controller.ts` and `retrieval_service.ts`, and seven of the ten land inside them.

**Three dependencies put it here, and each changes what this rail may write.** `08-cost-quota.md`'s
Q3 and Q9 take `retrieval_service.ts:184` into their own wave and make `settleTokens` the sole token
settle, so R1's ledger settles *through* that choke instead of calling `quota.settle` itself; landing
the ledger first puts a second token settle in the tree exactly when Q3's read-site scan arrives, and
one of the two goes red on the branch. `09-audit-chain.md`'s A5 owns the name `auditText` at the
writer with a fail-open truncate posture, forcing R5's bound at the parser to be a differently named
brand riding A5's `check-ai-invariant-16.mjs` for its cast rule. And R6 rewrites a shipped spec that
pins today's escape as intended, which belongs after the waves that could otherwise be blamed for
turning it red. There is a fourth reason and it is the honest one: this rail's repair reversed one of
its own constraints only after its author read a sibling's repaired design, which section 4 records
because it is the clearest instance in the bundle of the failure the bundle is about.

## 1. What already ships

Four of the ten invariants extract a control that already exists elsewhere in the package and is
correct there. The delta is smaller than the count suggests.

- **The gate chain was written to close this exact hole, for three operations.** `runAiGateChain`
  wraps every stage in one catch (`gate_chain.ts:331-344`), with the `Retry-After` rule and the
  non-`AIException` re-throw, writes a failure row through `#auditFailure` which swallows its own
  errors (`:470-483`), and pins its stage sequence against `AI_GATE_ORDER` (`:92-106`) through
  `behavior_gate_chain_order.spec.ts`. R6 moves that renderer; R7 changes one callback on the seam.
- **The correct tie direction ships twenty files from the site that gets it wrong.**
  `companion_session.ts:501` compares `record.openedAt <= at`, so a tie drops the write, with the
  argument at `:486-489` and the read made fail-closed by the `#run` wrapper at `:490-497`. **The
  memory site's tombstone read is already fail-closed too**, since `append`'s outer catch does not
  persist and `conversation_memory_service.ts:288-290` says so in those words, which is the sentence
  that rebutted half of a review finding.
- **The semantic cache already refuses to share on a reasoned test.** `decideSemanticCacheSharing`
  (`semantic_cache.ts:111`) is total over the chat body, pinned by
  `ai_semantic_cache_sharing_total.spec.ts` with an anti-inert `includeMembers` assertion at
  `:113-117` and a reason-length assertion, and its refusal vocabulary (`semantic_cache.ts:61`) is
  deliberately open with a `(string & {})` tail. **Its acknowledgement shape is not invented either**:
  `ai_retrieval_gate_check.ts:25-48` ships the `acknowledge<X>` boolean plus posture function plus
  doctor check plus boot warning the foundation's seventh discipline rule asks for.
- **The observing-code-reports-the-number shape ships**, at `embedding_ingestion_service.ts:412`,
  where `reportTokens` is passed into the region that observes the count. Section 4 records why R1
  does not adopt it.
- **The overflow drop is documented and correct**, argued at `recording_target.ts:19-22`, under a
  module contract at `:15-22` that nothing there may abort or delay the stream, and repeated at the
  consumer at `ai_chat_controller.ts:1139-1141`. R8 makes the drop visible and changes none of it.
- **The audit doctrine for a missing measurement is written down**: `audit_seam.ts:75-78` says null
  means "not metered" and zero means "metered, at nothing". R2 only makes the type able to obey it.
- **The validation choke and its guard emission ship**, `fail()` at `validate_config.ts:164` emitting
  `guard.ai_config_invalid` at `:165`, with `assertRetrievalConfig` (`:2229-2242`) already asserting
  both retrieval limits positive. R9's boot relation is one more branch through that choke.
- **The docs rail for a metric family holds**, since `ai_metric_families_documented.spec.ts:60-68`
  forces a row onto the security page once a family entry exists. **And the egress role map is a real
  closed set with a self-test**, `check-ai-invariant-9.mjs` declaring at `:47-54` which modules may
  hold a provider dial, which R1 extends rather than replacing.

## 2. The gap

Twelve locations, and the shape they make is one habit: **a fact is observed in one scope and consumed
in another, and what travels between them is a convention rather than a value.** Four of the ten
invariants delete the intermediate value outright.

**The settle-ordering defect is at three control-flow regions, not one.**
`retrieval_service.ts:233` copies the dial's token count into a `finally` at `:246`, so a metered
embed that happened settles as zero when the post-dial step throws. The review found the same shape at
`embedding_ingestion_service.ts:434`, where `#embedStoreSettle` dials at `:414` and reports only at
`:434`, after `quota.getLimit` at `:429` and `store.insert` at `:430`; a throw from either leaves the
caller's `embeddedTokens` at 0 and the `finally` settles a fully billed document at zero. The review
named one caller of that method; there are two, `ingest` settling at `:220-221` and `runOffloaded` at
`:385`.

**A field documented as provider-reported is written from the client's request.** The zero-source ACL
short-circuit at `retrieval_service.ts:128` returns matches naming the caller's asked-for model, and
the panel's narrowing matters: on the chat RAG path `request.model` is undefined
(`ai_chat_controller.ts:1576-1580` passes no model), so the chat row records `''` rather than a client
string and the client-typed-name framing holds only for `/ai/retrieve`. The chat side is the same
defect in the other spelling, an ACL that authorized nothing audited as a completed search.

**A shared semantic-cache replay skips the per-request output gate**, so a caller-dependent
`redactOutput` never runs on another principal's bytes (`ai_chat_controller.ts:490`; the panel places
the shared-replay call at `:480` and the near replay at `:1788`). **And one request increments one
counter twice**, at `:517`, `:518` and `:740`, because two sites decide independently whether the
similarity tier runs and disagree; seven locals in the controller are fragments of that one decision.
The panel places the second emission at `:519`.

**Chat carries the most traffic and is not on the gate chain.** Eleven hand-written
`#failChatPreflight` sites (`:476, 569, 598, 612, 629, 671, 689, 785, 824, 873, 911`, eleven and not
the ten a first draft counted) sit beside three seams wrapped by nothing: `#selectProvider` at `:526`,
`parseChatBody` at `:356` and `validateIdempotencyKeyHeader` at `:371`. The panel narrows what R6
buys: the refusal is `residency_denied` with a 403, not `provider_not_allowed`, and it already emits
`guard.ai_residency_denied` (`residency_gate.ts:51-54`), so what is missing is the hash-chained audit
row and a body shape every other endpoint produces, not visibility.

**A client string with no bound reaches a varchar column.** `ai_chat_controller.ts:2118` accepts any
`model` a client sends; the insert fails and raises `guard.ai_audit_write_failed`, which
`ai_audit_writer.ts:15` documents as the operator's audit-outage alarm, so a client turns a 400 into a
503 and forges the alarm. The review found a fourth parser carrying the byte-identical check at
`ai_extract_controller.ts:1991`, whose `requestedModel` at `:424` reaches
`AiExtractionAuditEvent.model` at `:392`. **Two panel lenses also say not to count the retrieve 503
twice**: it comes from the unbounded `model` on the intent row at `ai_retrieve_controller.ts:101-102`,
which runs before `perform`, so it is R5's and not R1's or R2's.

**A batch refused before the intent stage writes N failure rows closing zero intent rows**
(`ai_embed_controller.ts:258`), because the operation reconstructs the fan-out from `batchSources`, a
data variable that says nothing about how many rows were written. **A recorder overflow drops four
things and counts none**: the idempotency save, the shared cache copy and the semantic-index append
all at `ai_chat_controller.ts:1092`, and the memory turn at `:1142`.

**The implicit retrieval limit is unbounded while the explicit one is bounded**, which is backwards.
`ai_retrieve_controller.ts:207-215` and `ai_chat_controller.ts:1975-1983` are six lines written twice
and both clamp only the requested value. The panel corrected the extension a first draft built on
this: `MAX_RETRIEVAL_LIMIT` is documented at `constants.ts:679-680` as "Tunable via
`config.ai.retrieval.maxLimit`", against `AI_SOURCE_MAX_CHARS` five lines up at `:674` reading "Not
host-tunable", so a host setting `maxLimit: 5000` uses a documented knob and is not a bypass. The
defect is the fallback asymmetry alone, plus `validate_config.ts:2237-2238` asserting both limits
positive on adjacent lines and never comparing them.

**An erasure boundary resolves a tie in favour of resurrecting erased history**
(`conversation_memory_service.ts:437`). Both the panel and the review narrowed it: absence encoded as
zero closes nothing reachable, since `Math.max(0, 0) > turnStartedAt` is false for any `Date.now()`
stamp and stays false under `>=`. The reachable defect is the tie, and, one step past where the review
stopped, a present-but-unparseable mark, because `toMillis` (`:456-460`) returns 0 for that too.

### One thing this rail does not close, said here rather than in a footnote

`08-cost-quota.md` records that `ai_chat_controller.ts:1368` hardcodes the reroute permission to
always true and refuses to credit its Q5 with closing chat's consent gate. `11-host-seams.md` records
the same fact in its seam table: the consent seam is deadline-guarded and re-shaped by that
document's S4, which is `06-extraction.md`'s X2, and chat's gate is hardcoded true regardless.
**This document is where that would naturally close, and it does not close here either.** The line
sits inside the file this rail owns and inside this rail's wave, and none of the twelve confirmed
locations names it, so no invariant below carries it and none is written to look as though it does.
It is section 8's first open decision, and it is the one place in this bundle where three documents
point at a line and none fixes it.

## 3. The invariants

R*n* is D13-I*n* in `analysis/D13-chat-retrieval-final.md`, so R3 is D13-I3 and other documents cross
reference by that id.

### R1. The embedding dial records its own tokens, and the settle has no token parameter to be given the wrong number

**Statement.** `services/embed_dial.ts` exports `dialEmbedding(deps, request, signal, ledger)`, the
only code in `packages/ai/src` calling `provider.embed(`. It calls `ledger.observed(result)` between
the provider returning and its own `return`, with no statement in between. `TokenLedger` is minted
only by `openTokenLedger(quota, cost, reservation)`; its sole reader is `settleBoth()`, **which takes
no arguments**. No `embeddedTokens` local exists in `packages/ai/src`.

**Altitude.** The defect is not that one line sits below another. It is that a number observed in one
scope is copied into another by convention, in the three regions section 2 lists. Hoisting three
assignments leaves the copy, and the copy is the bug.

**Mechanism**, from the catalogue: **a sole constructor plus a source scan**, with the carrier **a
branded type**. `openTokenLedger` is the sole mint and the ledger carries a module-private `unique
symbol`, so a literal `{ observed(){}, settleBoth(){} }` is not assignable at a call site. The scan
extends the **existing** `check-ai-invariant-9.mjs` rather than adding a seventh script: its
`EGRESS_ROLES` map (`:47-54`) already declares the closed set of modules allowed to hold a provider
dial, so `embed_dial.ts` is added with role `admits` while `RETRIEVAL` and `INGESTION` lose it, which
makes a module re-acquiring `provider.embed(` red under a guard that already runs in `npm run check`
and already has a self-test. Two rules join it: (a) inside `embed_dial.ts`, the statement immediately
after the assignment from `provider.embed(` must be `ledger.observed(`; (b) `settleAndRelease(` and a
token `quota.settle(` may appear only inside the ledger and Q3/Q9's `gateway/money.ts`.

**Why the pattern becomes inexpressible.** The provider's token count never exists as a value outside
the ledger, so there is no assignment whose position can be wrong and no argument that can be stale.
`cost?.settleAndRelease(embeddedTokens)` does not compile: `settleBoth()` has no parameter and
`embeddedTokens` has no declaration to resolve to. **What is not closed:** rule (a) is an **honest
weak mechanism**, an adjacency rule over source text and not a type. What it buys is that the one line
still movable cannot move without a red build, in a six-line function with nothing after it to move
past. What it does not buy is protection from a refactor wrapping the dial in a file-local helper
inside the same module, which puts a call between the two statements and makes the rule read the
wrapper's line. Known-uncaught; closing it needs a parser over the module's AST, or accepting the
file-level rule alone.

**Fail posture.** Fail-closed on recording. A ledger never `observed` settles an honest zero, correct
because no dial happened; a ledger that was `observed` cannot settle anything but the provider's
number. `settleBoth()` wraps **both** rails in `.catch()`, closing a second defect the review found:
today `release` carries `.catch(() => {})` at `retrieval_service.ts:245` and `settleAndRelease` at
`:246` does not, so a throwing settle inside a `finally` replaces the store error that is the actual
diagnosis.

**Mutant.** Delete `ledger.observed(result)` inside `dialEmbedding` and the rebuilt
`resilience_vector_store_outage_during_retrieval.spec.ts:110-132` case must redden on both rails, on
`quota.settle` receiving the embed's reported tokens and on `settleAndRelease` metering the
input-token component; that spec is **rebuilt, not extended**, because its fixture passes `aiConfig:
undefined` at `:80`, so `cost` is `null` and the currency rail is unobservable. Move `ledger.observed`
one statement later and rule (a) must name the line; re-introduce `let embeddedTokens = 0` with
`await cost?.settleAndRelease(embeddedTokens)` at `embedding_ingestion_service.ts:385` and rule (b)
must name it; make the ingestion path's post-dial work throw between `store.insert` and the settle,
and a new case in `behavior_embedding_ingestion.spec.ts` asserting the token rail settled the
provider's number must be red before the fix. **Null mutant:** rename `ledger` to `tokenBook`
throughout, reflow `dialEmbedding`'s argument object across three lines, add
`// embeddedTokens used to be assigned here`; the scan stays silent, since it blanks comments before
matching, and all four specs stay green.

**Guard.** The extended `check-ai-invariant-9.mjs`, its `--self-test` extended in the same commit, the
rebuilt resilience spec and the new ingestion settle spec. **An inert guard is reported here, verified
by reading and not by running:** `resilience_vector_store_outage_during_retrieval.spec.ts:110-132`
constructs the exact post-dial failure of the highest-severity finding in this rail and asserts
termination (`ai_retrieval_errors === 1`) and hold release (`tenantHoldCount === 0`), both true with
the defect present. It asserts termination where the property is an outcome.

**Additive** at the public surface. Breaking for two private methods, both named `#embedObserved`,
deleted into the shared dial, and for `#embedStoreSettle`'s `reportTokens` parameter, deleted. The
narrow circuit attribution those methods carry (`retrieval_service.ts:257-289`, where a store failure
must not open the provider's circuit) moves verbatim into `dialEmbedding`, and carrying it is why the
dial can own the report at all. Closes `retrieval_service.ts:233`.

### R2. "No provider was dialed" is a member of the result type, so a reader must say which case it is looking at

`RetrievalResult` becomes `{ readonly dialed: false; readonly matches: readonly [] }` or
`{ readonly dialed: true; readonly matches: VectorMatch[]; readonly model: string; readonly tokens: number }`,
so `model` and `tokens` do not exist on the un-narrowed type; the short-circuit at
`retrieval_service.ts:128` returns the `dialed: false` member and both audit writers narrow and write
`model: null`. **Altitude:** two findings, one decision. The per-site fix is `model: ''`, which the
panel's impact lens itself calls the defensible minimum and which leaves `''` spanning "the client
named no model" and "no provider ran"; a nullable `string | null` is barely better, since it makes
`model: request.model ?? null` the obvious next line. **Mechanism: renaming the symbol**, reached by
deleting a member rather than changing a name, so every `.model` and `.tokens` read fails to resolve
until it narrows, which is the catalogue's rename effect exactly, and the compiler enumerates both
in-package readers, `ai_retrieve_controller.ts:122` and `ai_chat_controller.ts:1583`.
**Inexpressible:** `model: result.model` does not compile on the union, so no path writes a
client-typed string or an `''` into a column documented as provider-reported without first deciding
which case it is in. **What is not closed, and this document will not claim it is:** the type does not
force the narrowed branch to write the right value, since `case false: return { model: request.model
?? '' }` still typechecks inside the branch; that half is held by the mutant spec and by nothing else,
which is "a brand forces a shape, never a behaviour" applied to a union. **Fail posture:** fail-closed
on the record, `null` being the unreconcilable value per the doctrine at `audit_seam.ts:75-78`, since
`''` and `0` silently reconcile as facts and `null` cannot. **Mutant:** restore
`return { matches: [], model: request.model ?? '', tokens: 0 }` behind a cast, and a new
`security_retrieval_zero_source_row.spec.ts` posting `/ai/retrieve` with a `retrievalFilter` resolving
`{ kind: 'sources', sources: [] }` and `model: 'text-embedding-3-large'`, asserting the `completed`
row's `model` is `null` and the chat RAG path's row is `null` too, must redden; no such spec exists at
`e861abd`. **Null mutant:** rename the discriminant local in the retrieve controller from `result` to
`retrieved`, reorder the two arms of the `if`, add `// this used to return request.model ?? ''`;
nothing may redden. **Guard:** the new spec, with
`security_audit_seam_retrieval_non_pii_fields.spec.ts` still pinning the field set, unaffected.
**Breaking** for a host reading `.model` off a returned result, and what it buys that additive cannot
is that the type today has no way to say "nothing ran", so every additive form, a sentinel or a
sibling boolean, is a second field spanning the same domain. Both in-package consumers write to a
column that is already nullable, so it is a type change with no data change. Closes
`retrieval_service.ts:128`.

### R3. One value decides which semantic-cache tier owns the verdict, and one module reports it

`planSemanticCache(input): SemanticCachePlan` in `gateway/semantic_cache.ts` is the sole mint of a
branded discriminated plan, `{ kind: 'off'; reason }`, `{ kind: 'exact'; sharedScope; opMac }` or
`{ kind: 'exact+similarity'; sharedScope; opMac; askText; bucket; ceiling; retrieval }`; `#nearReplay`
emits no metric and returns a `SemanticCacheOutcome` as data; `reportSemanticCacheOutcome(plan,
outcome)` in `gateway/semantic_cache_report.ts` is the only code in `packages/ai/src` naming the hit,
near-hit and miss constants, with one call site in `src/gateway/`. **Altitude:** three locations are
one bug counted three times, and the controller's seven fragment locals collapse into one value;
because the `exact+similarity` member carries a non-optional `retrieval` seam, `#nearReplay`'s
`retrieval === undefined` branch is deleted by the compiler rather than guarded. **Mechanism: a sole
constructor plus a source scan.** The mint is branded with a module-private `unique symbol`, so
`{ kind: 'exact' }` written at a call site is not a plan, and
`scripts/check-ai-semantic-cache-report.mjs` asserts the three constants are imported by exactly
`semantic_cache_report.ts` and `isthmus/ai_metric_counters.ts` and that `reportSemanticCacheOutcome(`
has exactly one call site in `src/gateway/`, with the anti-inert clause that **zero** call sites is a
failure. **Inexpressible:** the two-predicate disagreement is genuinely gone by type, since there is
one discriminant and no second condition to fall out of step with the first. **What is not closed:**
the exactly-once half is an **honest weak mechanism**, a source scan and not a type, because
`this.deps.emitMetric` stays reachable from anywhere in the controller class and nothing in TypeScript
stops a second `reportSemanticCacheOutcome(plan, 'miss')`; what the scan buys is that a second call is
a red build and that no other module can emit the series at all. **Fail posture:** exactly-once, a
partition property rather than a posture, with the `off` arm still reporting nothing because a request
that is not eligible is not in the denominator. **Mutant:** re-derive the tier predicate at the call
site, restoring `if (sharedScope !== null && opMac !== null && askText !== null && probeBucket !==
null)` in place of the switch, and the rebuilt case in
`behavior_chat_semantic_near_hit.spec.ts:225-264`, configured `semanticCache: { enabled: true,
maxDistance: 0.2 }` with no `retrieval` dep and asserting exactly one `ai_semantic_cache_` sample,
must redden; it is **rebuilt, not extended**, because its hand-built controller at `:232-259` has no
`emitMetric` dependency, so there is no metrics array to filter, and that re-plumbing is part of the
deliverable. Second, emit the miss constant directly from `#nearReplay` and the scan must name the
line. **Null mutant:** rename `plan` to `cachePlan`, reflow the switch arms, add
`// willTrySimilarity used to be computed here`; the scan stays silent and both cache specs green.
**Guard:** the new script and the rebuilt case; the partition case at `:158-179` keeps its `build()`
fixture, which has retrieval and therefore cannot exhibit this defect, and is recorded here as pinning
the other half of the partition so nobody credits it with coverage it does not have. **Additive** at
the public surface, `SemanticCachePlan` being gateway-internal, and breaking for `#nearReplay`'s
private signature. Closes `ai_chat_controller.ts:517`, `:518` and `:740`.

### R4. The set of host hooks that can make an answer vary by caller is derived from the config file, and every member is classified

**Statement.** `AI_CALLER_VARYING_HOOKS` is a closed `as const` array in `gateway/semantic_cache.ts`.
`SemanticCacheInput` gains `hooks: Record<(typeof AI_CALLER_VARYING_HOOKS)[number], boolean>`,
required with no default, and `decideSemanticCacheSharing` holds
`Record<(typeof AI_CALLER_VARYING_HOOKS)[number], SemanticCacheRefusal | typeof CALLER_INVARIANT>`.
`scripts/check-ai-caller-varying-hooks.mjs` derives the same set from `src/define_config.ts` and fails
when the two disagree.

**Altitude.** The module's own eligibility test is whether the answer can differ between two callers
who sent identical bytes, and it disqualifies `retrieve` for exactly that reason. So the defect is not
a missing `if`: the decision is total over the chat body and blind to the response pipeline. One
location in the pack, and the same hazard reaches the near replay at `:1788` and the case where a
shared replay returns at `:511`, before the injection classifier around `:552`.

**Mechanism**, two catalogue constructs: **`Record<(typeof CLOSED_ARRAY)[number], V>`** and **a source
scan in `npm run check`**. The `Record` keys on the closed `as const` array and never on the open
refusal union, so adding a member is a compile error at the single construction site and at the
classification table until both supply an entry. The openness here is on the **value** side:
`SemanticCacheRefusal` (`semantic_cache.ts:61`) already carries `| (string & {})`, which is what that
openness was for, and `redactOutput` and `classifier` become two new refusal reasons on it. The scan
makes the array total over the config and is **a new parser, named as one**: it collects every
optional member of `AiConfig` and of every interface `AiConfig`'s member types name, keeping a member
when its declared type is a function type mentioning `HttpContext` **or** a named alias whose
declaration in the same file mentions it, which is one-hop resolution plus a transitive walk. Its
anti-inert clause, in the shape of the existing spec's sanity assertion at
`ai_semantic_cache_sharing_total.spec.ts:113-117`, is that the derived set must contain `redactOutput`
(`define_config.ts:1736`), `classifier` (`:1361`), `retrievalFilter` (`:257`), `resolveTools`
(`:1480`), `authorizeTool` (`:1482`) and `resolvePrincipal` (`:1595`), or the scan fails as a parse
error.

**Why the pattern becomes inexpressible.** A hook taking a context, directly or through an alias,
anywhere in the config tree, cannot be added without either classifying it or turning the build red;
`retrievalFilter`, `resolveTools` and `authorizeTool` classify as existing refusals. **What is not
closed, and it is larger than a residue:** a hook that varies by principal **without** taking
`HttpContext`, by reading a request-scoped container binding inside a `redactOutput` typed
`(tenant, chunk)`, is invisible to any decidable rule over the config file, and this document does not
propose classifying intent. Known-uncaught; what would close it is a declared variance marker per hook
in the published config types, or a paired boolean required whenever the hook is set, a breaking
change across six hooks for a hazard nobody has reported. **And the boundary claim this invariant does
not make:** `00-foundation.md` section 5 places the boundary at structural role separation plus
tenant-pure context, and R4 is a **sharing** decision between callers. Refusing to share does not make
a prompt-injected answer safe, does not make the classifier sound and does not move the tenant
boundary. It removes one specific way a control that ran for caller A is skipped for caller B.

**Fail posture.** Fail-closed on the sharing arm. A wired `redactOutput` or `classifier` refuses
sharing with `reason: 'output_transform'` or `'input_guard'` unless the operator sets
`semanticCache.acknowledgeCallerInvariantRedaction`, reusing the shipped acknowledgement shape at
`ai_retrieval_gate_check.ts:25-48`. The package cannot prove a host hook is caller-invariant, and the
module's own test is that an unprovable case is not shareable.

**Mutant.** Add a seventh entry to `AI_CALLER_VARYING_HOOKS` with no classification entry and
`npm run gate -- ai` must fail. Add `sanitizeAnswer?: RedactOutput` to `AiConfig`, leave the array
alone, and the scan must name it **without being edited**. Delete `redactOutput` from the refusal
ladder and a new `security_semantic_cache_output_transform.spec.ts` wiring
`redactOutput: (ctx) => role(ctx) === 'finance' ? chunk : mask(chunk)`, streaming as A and replaying
as B and asserting B's bytes are masked, must redden; no such spec exists at `e861abd`. **Null
mutant:** reorder the array's entries, rename the classification table from `HOOK_VERDICTS` to
`hookVerdicts`, add a docblock naming `redactOutput` in prose above an unrelated field; the scan stays
silent, since it parses declarations and blanks comment bodies, and every spec green.

**Guard.** `scripts/check-ai-caller-varying-hooks.mjs` with a `--self-test`. The existing
`ai_semantic_cache_sharing_total.spec.ts` keeps its chat-body totality arm, its anti-inert assertion
and its reason-length assertion unchanged: this widens the domain beside it rather than re-pointing
it.

**Additive** in the published surface. Behaviourally it refuses sharing for deployments wiring
`redactOutput` without acknowledging, a hit-rate regression rather than a correctness one, and the
acknowledgement is the additive escape. The documented example hook
(`docs/guides/satellites/ai.md:864`) is caller-invariant, so a deployment following the docs sets the
flag once. Closes `ai_chat_controller.ts:490`.

### R5. A client-supplied string that reaches an audit column is bounded at the parser by that column's own declared width

The `model` field of `ChatBody`, `RetrieveBody`, `EmbedBody` and `ExtractBody` has type `ClientText`,
a string branded by a non-exported `unique symbol` in `gateway/client_text.ts` and constructible only
by `clientText(value, column)`, with `AI_CLIENT_TEXT_COLUMNS = ['model'] as const` and
`AI_CLIENT_TEXT_LIMITS: Record<(typeof AI_CLIENT_TEXT_COLUMNS)[number], number>` holding the widths;
an over-long value is an `invalid_request` 400 at parse time, never a 503 from the insert.
**Altitude:** one pack location and **four** parsers, `ai_chat_controller.ts:2118`,
`ai_retrieve_controller.ts:203`, `ai_embed_controller.ts:597` and `ai_extract_controller.ts:1991`, the
fourth found by the review; adding a length check to four parsers is a fifth copy of a rule, and the
rule belongs where the width comes from. **Mechanism**, three catalogue constructs: **a branded type**
with a non-exported `unique symbol`, **`Record<(typeof CLOSED_ARRAY)[number], V>`** over the closed
column tuple, and **a source scan**. The brand sits on the **carrier**, the parsed body field that
travels to the audit row, not on the writer's parameter, so it reaches the intent row, the settled row
and the failure row by one door; `scripts/check-ai-client-text-widths.mjs` walks **every** file in
`packages/ai/stubs/migrations/`, builds the effective declaration per column from the last stub that
declares it, and asserts `table.string('model')`, varchar(255) by knex default, matches
`AI_CLIENT_TEXT_LIMITS.model === 255`, with a listed column declared `table.text` or `specificType` a
hard failure because a width the script cannot read is a width the brand cannot pin. The cast ban
rides A5's `check-ai-invariant-16.mjs`, one more banned brand name in the same script, rather than a
second script. **Inexpressible:** `row.model = body.model` stops compiling when `body.model` is
`string`, and the only producer of a `ClientText` is the bounding constructor. **What is not closed,
and it is an honest weak mechanism in two parts:** the width-drift half rests on a scan and not the
compiler, the honest limit being that a migration is text and not a type; and
`clientText(body.model, 'reason')`, the right minter with the wrong column key, typechecks, because
the brand forces the value through the constructor and does not force the second argument to name the
column the value lands in. Nothing at the type level closes that short of
one brand per column, one type per column for a set of size one today, so it is held by the
four-endpoint spec and stated rather than claimed away. **Fail posture:** fail-closed toward the
client as a 400, and toward the operator because a value that cannot be bounded is refused and never
truncated, a truncated value in an append-only hash-chained row being a fabricated measurement.
**Mutant:** delete the `clientText(...)` call from `parseChatBody`'s model branch and
`npm run gate -- ai` must fail at the audit row assignment; write `body.model as ClientText` and
`check-ai-invariant-16` with its `--self-test` must redden; a new
`security_audit_client_fields_are_bounded.spec.ts` posting `model: 'a'.repeat(300)` to chat, retrieve,
embed **and extract**, asserting a 400 `invalid_request` on all four and that
`guard.ai_audit_write_failed` was not emitted, must redden with the first mutant planted; add a stub
narrowing `model` to `table.string('model', 64)` and the width script must name it against the 255.
**Null mutant:** rename the parser local `named` to `requested`, reflow the four `clientText(` calls
onto two lines each, add `// model used to be unbounded here (as ClientText)`; neither scan may fire,
since both blank comments before matching, and all four endpoint cases stay green. **Guard:**
`scripts/check-ai-client-text-widths.mjs`, A5's script with one added rule, and the new four-endpoint
spec, with `security_audit_seam_retrieval_non_pii_fields.spec.ts` and
`security_audit_seam_embed_non_pii_fields.spec.ts` still pinning the field sets. **Additive** for host
sink implementers, since a `ClientText` is a `string` on read and `append(event)` implementations are
unchanged, and for clients sending sane model names; it changes exported declaration text, so
`api-extractor run --local` and a golden refresh belong to the same change. Breaking only for a host
that constructs an audit event, and the sink types (`audit_seam.ts:88, 121, 153, 216`) are imported
only by the five gateway controllers. Closes `ai_chat_controller.ts:2118`.

### R6. `/ai/chat` renders no refusal of its own, and the attribution the terminus writes exists before the first await

**Statement.** `gateway/ai_chat_controller.ts` contains **zero** occurrences of
`ctx.response.status(`. Every refusal on `/ai/chat` is rendered by
`renderAiRefusal(ctx, error, attribution)` in `gateway/refusal_terminus.ts`, called from `chat()`'s
catch **and** from the step-7 `failed_preflight` arm. `#failChatPreflight` does not exist. The
attribution record is constructed before `#chat`'s first `await` and narrowed as facts are learned.

**Altitude.** The eleven hand-written `#failChatPreflight` sites collapse into one and the three
unwrapped seams section 2 names close with them. This is the fourth site of a pattern `gate_chain.ts`
was written to close for three operations and says so in its own prose, with chat not on the chain,
and it is the chat case of `05-egress.md`'s composer argument, named rather than restated.

**Mechanism**: **renaming the symbol** plus **a source scan**. Deleting `#failChatPreflight` makes all
eleven call sites fail to resolve, so every one is revisited in the same change, which is why the
count is load bearing rather than decorative. `renderAiRefusal` is extracted verbatim from
`runAiGateChain`'s catch (`gate_chain.ts:331-344`), `Retry-After` rule and non-`AIException` re-throw
included, and called by both paths; `scripts/check-ai-chat-refusal-terminus.mjs` asserts zero
occurrences of `ctx.response.status(` in the controller.

**Why the pattern becomes inexpressible.** Coverage stops being a property of where a `try` happens to
start, which is the exact sentence `gate_chain.ts` uses about the bug it exists to fix. And the
zero-occurrence rule closes a bypass a catch-based terminus alone leaves open: chat already refuses by
**returning** at `:1071`, rendering its own body from the step-7 switch on a `failed_preflight`
outcome and pairing it with a `settled` row carrying real cost figures the terminus's catch-side
record (`estimatedCostMicros: null`, `:1663-1665`) cannot produce. That arm routes through the same
renderer with its own richer attribution, so one renderer serves two attributions rather than one of
them being exempt. **What is not closed:** the zero-occurrence rule is an **honest weak mechanism**, a
count over source text and not a type. A future step calling `ctx.response.send({ error })` with no
`.status(` renders a 200 with an error body and is invisible to a rule that counts
`ctx.response.status(`. Extending the scan to `ctx.response.send(` is not decidable in chat today,
because the SSE path writes through the sink and a textual rule cannot separate the two without a
parser. Known-uncaught.

**Fail posture.** Fail-closed, with one caveat that is itself a fix-order constraint: the commit-point
branch must land **with** the widened catch, because a post-commit throw rendered as a JSON body on a
flushed SSE response turns a clean terminal error frame into a broken stream, strictly worse than the
missing audit row it fixes.

**Mutant.** Remove the terminus call from `chat()`'s catch and two new cases in
`behavior_chat_controller_preflight_statuses.spec.ts` must redden: a residency refusal answering
`{ error: 'residency_denied' }` with a 403 plus a `failed_preflight` audit row, and a
`provider_unavailable` refusal from `registry.forTenant` doing the same. Render the step-7 arm inline
again and the scan must name the line. **Null mutant:** rename the attribution local from
`attribution` to `attr`, reflow `renderAiRefusal`'s arguments, add
`// ctx.response.status(403) used to be written here`; the scan stays silent and both cases green.

**Guard.** `scripts/check-ai-chat-refusal-terminus.mjs` and the two new cases. **A rewrite is required
and its reason is recorded in the spec itself:** `security_provider_circuit_reroute_regated.spec.ts:171-181`
asserts `instanceOf(thrown, AIException)` with `aiCode === 'residency_denied'`, pinning the escape as
intended. That spec and `behavior_chat_controller_preflight_statuses.spec.ts:149` pin contradictory
renderings of two refusals a client cannot tell apart, and the contradiction is the defect; the
reroute spec is rewritten to assert the rendered 403 plus the audit row.

**Behaviourally breaking** for a host catching an `AIException` escaping `/ai/chat`, though the escape
is undocumented and the status is unchanged, since `AIException` carries `STATUS_BY_CODE` into the
framework renderer at `ai_exception.ts:598`. What changes is the body shape, from the framework
default to `{ error: <code> }`, which is what the same refusal already produces one step later and on
every other endpoint. Closes `ai_chat_controller.ts:536`.

### R7. The chain writes one failure row per intent row it actually opened, because the operation never sees a list to loop over

`AiGateChain.auditFailure` is replaced by `auditFailureFor(base, opened: OpenedIntent | null, error)`,
which the runner in `gateway/gate_chain.ts` calls once per `OpenedIntent` it recorded, or once with
`null` when it recorded none; `OpenedIntent` is branded by a `unique symbol` private to that file and
minted only by the `open(source)` handle the runner passes into the `intent` stage, and no operation
loops over a data variable to write failure rows. **Altitude:** one location, but the root is a
missing carrier on a seam four operations share, so the misinference is available to every future
operation; the first design's stage-ordinal answer is deleted rather than repaired, because a stage
ordinal names the last **completed** stage while the intent stage writes N rows in an unguarded loop
(`ai_embed_controller.ts:173-197`), and only the code that wrote a row knows a row was written.
**Mechanism: renaming the symbol** plus **a branded type on the carrier**. Renaming `auditFailure`
makes all four in-package implementations fail to resolve, so each is rewritten against the new shape
in the same change; the callback receives one opened intent, so writing N rows is not expressible
inside it because there is no N in scope, and the brand means `OpenedIntent` cannot be forged from
`batchSources`. **Inexpressible:** `const sources = batchSources.length > 0 ? batchSources : [null]`
has nothing to be, and the docblock at `ai_embed_controller.ts:255-257`, "one failure row per document
that got an intent row", stops being a promise with no mechanism and becomes the type's own statement.
**What is not closed:** the type does not force the `intent` stage to call `open()` for every row it
appends, so an author can append a row without minting a handle; that is one line in one stage, it is
what the third mutant plants, and closing it properly would mean handing the stage an appender that
mints as a side effect of appending, merging two seams the chain deliberately keeps apart. **Fail
posture:** fail-closed on the chain, rows staying best-effort since `#auditFailure` swallows its own
errors at `:470-483`, and exact on the fan-out, the set of failure rows becoming the set of intent
rows whatever stage threw and wherever inside a loop it threw. **Mutant:** restore
`const sources = batchSources.length > 0 ? batchSources : [null]` inside `auditFailureFor` behind a
cast, and a new case in `behavior_embed_batch_submit.spec.ts` beside "a refused submit closes every
intent row it opened" (`:208-223`), refusing at the `rateLimit` stage with a 25-item body and
asserting exactly one `failed_preflight` row and zero `intent` rows, must redden, since today that
spec only exercises a failure inside `perform`; second, make the intent loop throw on document 13 of
25 and a second case must assert exactly twelve rows, one per opened intent; third, append an intent
row inside the stage without calling `open(source)` and case two must redden at eleven. **Null
mutant:** rename `opened` to `intent` in the embed implementation, reorder the two fields of the base
object, add `// batchSources used to drive this loop`; nothing may redden. **Guard:** the three new
cases plus `behavior_gate_chain_order.spec.ts`, which already pins the observed stage sequence against
`AI_GATE_ORDER` (`gate_chain.ts:92-106`) and extends to pin the opened-intent count on each refusal.
**Additive** at the public surface, `AiGateChain` being gateway-internal, and breaking for the four
in-package implementations, three of which write a single row and become one-line adaptations while
the embed one loses its loop. Closes `ai_embed_controller.ts:258`.

### R8. A recording overflow is a counted outcome, emitted by the code that observes it, and the target cannot be built without an observer

`recordingStreamTarget(inner, { maxBytes, onOverflow })` takes `onOverflow` as a **required** field
and calls it exactly once, inside the `if (bytes > options.maxBytes)` branch at
`recording_target.ts:36-39`, wrapped so a throwing callback cannot touch the stream;
`AI_RESPONSE_UNCACHEABLE_METRIC = 'ai_response_uncacheable'` is a named constant with a family entry
in `src/isthmus/ai_metric_counters.ts`, and the recording is exposed as `{ kind: 'complete'; frames }`
or `{ kind: 'overflowed'; bytes }`. **Altitude:** one pack location and the four silent drops section
2 lists; emitting a memory-persist metric at `:1142` fixes one quarter and leaves three drops behind a
flag the next consumer will also read as a boolean, while emitting once where the fact is observed
covers all four and stays correct when a fifth consumer is added. **Mechanism**, two catalogue
constructs: **a field required at construction** and **a source scan**. `onOverflow` being required is
the whole forcing function and is genuinely compile-forced, because a second construction site cannot
be written without deciding what an overflow means; the metric's observability rides a new rail,
`scripts/check-ai-metric-registered.mjs`, asserting every `AI_*_METRIC` identifier passed as the
second argument of an `emitMetric` call in `packages/ai/src` appears in the family table.
**Inexpressible:** "a threshold no client can see silently degrades a guarantee, with no signal of any
kind" stops being writable, because the target cannot be built without an overflow handler and the
metric fires whether or not any consumer looks. **What is not closed, and one claim is withdrawn
outright:** the union does **not** make a consumer that ignores the overflow case a compile error,
since TypeScript enforces no exhaustiveness outside an explicit `never` check and
`if (rec.kind === 'complete' && memory && memorySession)`, the current shape at `:1142` verbatim,
compiles with the overflow case unmentioned. What it does buy is that `frames` is reachable only after
narrowing to the `complete` arm, so a consumer cannot read an emptied array while believing it holds
the answer; whether each consumer's chosen behaviour is right is not closed either, nor claimed, since
skipping the persist and the idempotency save is correct and deliberate. **Fail posture:** fail-open
on the metric, best-effort and off the stream path per the module's own contract at `:15-22`, and
unchanged fail-closed on the data, an overflowed response staying uncacheable and unremembered because
reconstructing a partial answer into conversation memory would fabricate an assistant turn.
**Mutant:** remove the `onOverflow` invocation from the overflow branch and a new
`behavior_recording_overflow_is_counted.spec.ts` streaming past `AI_IDEMPOTENCY_MAX_BYTES` (262144)
and asserting one `ai_response_uncacheable` sample, zero cached entries and an unchanged memory list,
must redden; no spec at `e861abd` asserts anything about the overflow path, and
`behavior_chat_memory_flow.spec.ts` never reaches 256 KiB. Second, make `onOverflow` optional again
and add a second construction site that omits it: `npm run gate -- ai` must pass under that mutant and
fail without it, which is the point. Third, emit the constant with no family entry and
`check-ai-metric-registered` must name it. **Null mutant:** rename `onOverflow` to `onCapExceeded` at
the declaration and the one call site, reflow the options object, add
`// ai_response_uncacheable is emitted here`; all three guards stay green. **Guard:** the new script,
the new overflow spec and `ai_metric_families_documented.spec.ts:60-68`, which forces a row on the
security page once a family entry exists. **An inert guard is reported here, verified by reading:** a
first draft credited `behavior_ai_metric_families.spec.ts` with "every emitted metric name must be
registered", where it asserts the opposite direction, produced within declared at `:201-207`, and
explicitly pins an unmapped name as a supported outcome at `:121-125`. Nothing today reddens for an
emitted metric with no family entry, which is why the new script exists. **Additive** for the metric
and the family entry; `onOverflow` as a required field is breaking for the one in-package construction
site, and the move from a `frames` and `overflowed` pair to a union is breaking for that internal type
only. Closes `ai_chat_controller.ts:1142`.

### R9. One retrieval-limit resolver, and boot refuses a default above the operator's own cap

`resolveRetrievalLimit(requested: number | undefined, retrieval: AIRetrievalConfig | undefined):
number` exists once, in `gateway/retrieval_limits.ts`, and is the only code in
`packages/ai/src/gateway/` reading `defaultLimit` or `maxLimit`; its body is
`Math.min(requested ?? (retrieval?.defaultLimit ?? DEFAULT_RETRIEVAL_LIMIT), retrieval?.maxLimit ??
MAX_RETRIEVAL_LIMIT)`, one expression, so the fallback and the request are clamped identically, and
`assertRetrievalConfig` refuses through the existing `fail()` any config where
`defaultLimit > maxLimit`. **Altitude:** one pack location and the two implementations section 2
names, the same six lines twice with the explicit ask bounded and the implicit one not, which is
backwards; the boot half is the root, because without it the runtime clamp is re-openable by
configuration. **Mechanism: a sole constructor plus a source scan**, with a boot-validation arm.
`scripts/check-ai-retrieval-limits.mjs` asserts the identifiers `defaultLimit` and `maxLimit` appear
in `packages/ai/src/gateway/` only inside `retrieval_limits.ts`, scoped to that directory deliberately
so `define_config.ts`, `validate_config.ts`, the docs and the specs are out of range by construction
and the rule is green the day the two call sites move; the boot relation routes through the `fail()`
choke at `validate_config.ts:164`, emitting `guard.ai_config_invalid`. **Inexpressible:** the
asymmetry is genuinely gone, one expression, one path, no fallback branch left to leave unclamped.
**What is not closed:** an **honest weak mechanism**, since nothing stops a third caller resolving a
limit inline outside `src/gateway/`; what the scan buys is that the two sites that exist cannot fork
again, and there are exactly two. **Fail posture:** fail-closed at boot for the impossible pair, and
fail-small at runtime, clamping rather than refusing, because a client that named no limit made no
assertion to refuse. **Mutant:** restore the asymmetric form,
`requested === undefined ? fallback : Math.min(requested, maxLimit)`, and a new case in
`behavior_retrieve_controller.spec.ts` configuring `{ defaultLimit: 1000, maxLimit: 50 }`, posting
`{"query":"x"}` with no `limit` and asserting the store received `limit: 50`, must redden; it is
verified reachable, because `:208` is used verbatim and the `Math.min` at `:213` sits inside the
`body.limit !== undefined` branch. Second, remove the relation assert and a `validate_config` case
asserting `{ defaultLimit: 50, maxLimit: 10 }` aborts boot with `guard.ai_config_invalid` must redden.
Third, resolve a limit inline in `ai_chat_controller.ts` and the scan must name it. **Null mutant:**
rename the parameters to `asked` and `cfg`, reflow the `Math.min` across two lines, add
`// maxLimit used to be read here`; the scan stays silent and both cases green. **Guard:** the new
script, the boot assertion itself, and the existing `no_silent_ai_guard` rail covering the emission.
**Not additive, and the first design's claim that it was is withdrawn**: the runtime clamp lowers what
a host running `defaultLimit > maxLimit` serves today, silently, and that host is the whole population
it affects, so the clamp ships **with** the boot warning and the doctor row in one change and only the
hard `fail()` waits for the next breaking window. Closes `ai_retrieve_controller.ts:208`.

### R10. One module reads the erasure marks and decides, the tie drops, and an unreadable mark drops

**Statement.** `services/erasure_boundary.ts` exports `readErasureMarks(read): Promise<ErasureMarks>`
and `blocksWrite(marks: ErasureMarks, startedAt: number): boolean`. `ErasureMarks` is branded by a
`unique symbol` private to that module, so a pair of strings read at a call site is not assignable.
Each mark parses to `{ kind: 'absent' }`, `{ kind: 'at'; ms }` or `{ kind: 'unreadable' }`, and
`blocksWrite` returns true when any mark is unreadable or when `ms >= startedAt`.
`conversation_memory_service.ts#isTombstoned` and `companion_session.ts#erasedAfter` are the only
consumers.

**Altitude.** One pack location, and the package already contains the correct tie direction twenty
files away and does not use it: `companion_session.ts:501` compares `record.openedAt <= at`, so a tie
drops, with the argument written above it at `:486-489`, while `conversation_memory_service.ts:437`
compares `stamp > turnStartedAt`, so a tie writes. The same control, correct at one site and inverted
at the other, with the reasoning for the correct direction written down at the correct one. Changing
`>` to `>=` is the patch; deleting one of the two implementations is the fix.

**Mechanism**, two catalogue constructs: **a branded type** with a non-exported `unique symbol` on the
carrier, and **a source scan**. The brand sits on the marks, which is what travels, so a hand-read
pair cannot reach `blocksWrite` and `blocksWrite` is the only comparison; `readErasureMarks` performs
the read as well, so the posture stops being a property of a `try` block at each call site.
`scripts/check-ai-erasure-boundary.mjs` asserts no file outside `erasure_boundary.ts` compares a value
read from a key containing `AI_MEMORY_TOMBSTONE_INFIX` or built by `companionTombstoneKey`, which is
grep-decidable because both key builders are named.

**Why the pattern becomes inexpressible.** The tie direction and the mark encoding stop being
per-call-site choices, because there is one call site for each and neither can be reached with
unbranded data. **What is not closed:** the scan is an **honest weak mechanism**, since a third
erasure family with its own key name is invisible to a rule matching two named key builders, which is
the honest limit and a known-uncaught row. And one
clause of the first statement is withdrawn rather than weakened, "a missing mark is `null`, never
`0`", which closes nothing reachable for the arithmetic reason section 2 gives. What replaces it is
the reachable case beside it, a **present but unparseable** mark reading as "no erasure" so the write
proceeds, an erasure boundary failing open on a value that exists, with the companion twin failing
open the same way at `:501`. The three-member parse is what closes that, and it is why absent and
unreadable must not share an encoding.

**Fail posture.** Fail-closed in three places. Two clocks taken by two processes with no ordering
relation cannot prove a tie means "after", so on an erasure path the unprovable case drops, the
direction the companion twin already chose. An unreadable mark drops. And a failed read drops: at the
memory site that is already true and deliberate, `conversation_memory_service.ts:288-290` saying so in
those words, and carrying the read into the module makes it true for a third consumer too.

**Mutant.** Restore `stamp > turnStartedAt` and a case in `behavior_memory_purge_hardening.spec.ts`
beside "a tombstone drops an in-flight turn started before the purge" (`:81-100`), appending with
`turnStartedAt` equal to the tombstone's exact stamp and asserting the list is empty and that
`AI_MEMORY_PURGED_DROP_METRIC` was emitted, must redden; it is constructible, because
`append(..., turnStartedAt)` takes the stamp as a parameter and `FakeRedisLists` exposes `.data`, so
the spec reads back the value `#writeTombstone` wrote at `:420`. Today that spec tests `before - 10`
and `after + 10` and steps around the boundary, and its own comment reads "stamps the user tombstone
(>= before)" while the code is `>`. Second, fold unreadable into absent and a case writing the literal
tombstone value `'not-a-number'` and asserting the append is dropped and counted must redden. Third,
compare a mark in `conversation_memory_service.ts` directly and the scan must name the line. **Null
mutant:** rename `marks` to `tombstones` in both consumers, reorder the two Redis reads inside
`readErasureMarks`, since the parse is order-independent, add
`// this used to be Math.max(toMillis(a), toMillis(b))`; nothing may redden.

**Guard.** `scripts/check-ai-erasure-boundary.mjs`, the two new memory cases, and the existing
deterministic tombstone case at `isolation_ai_cross_tenant_fuzz.spec.ts:206-223`, which gains the
equal-stamp variant.

**Additive.** `#isTombstoned` and `#erasedAfter` are private, the tie change is one millisecond wide
and only ever drops more, and the unreadable change only ever drops a write against a corrupted
erasure mark. Closes `conversation_memory_service.ts:437`.

## 4. What the adversarial review changed

The diagnosis survived everywhere and **nine of the ten mechanisms were rebuilt**. Four corrections
are worth the space, because each is a different way for a design to be wrong while reading as
correct.

**A local assigned by convention is not a type, and the prescribed cure carried the disease.** The
review's strongest finding was that R1's first form held a receipt in a private method and assigned it
after the dial, which makes no ordering inexpressible: moving the assignment back below the awaited
use reproduces the defect verbatim and typechecks. Moving is not deleting. The review then prescribed
the shape already shipping at `embedding_ingestion_service.ts:412`, the `reportTokens` callback.
**That prescription was rebutted with the review's own evidence**, because the method taking that
callback has the identical defect twenty-two lines later at `:434`. A callback existing is not the
mechanism; the mechanism is that it is invoked by the function owning the dial with no statement in
between. So the design moved in the direction the finding pushed and past its prescription: the report
goes inside `dialEmbedding`, and `settleBoth()` loses its token parameter so there is no value left to
copy, late or early.

**Three named guards went red on correct code and were deleted rather than reworded.** The "exactly
one miss-metric emission site" rule fails on the correct post-fix tree, because
`ai_chat_controller.ts:1721` is the body of a `miss` closure defined at `:1720-1722` and called from
five early returns (`:1743`, `:1758`, `:1777`, `:1782`, plus the arm the fix deletes) while `:519`
must survive to report the exact tier's miss. The package-wide "only the terminus may call
`ctx.response.status(...).send({ error })`" rule fails on nine legitimate sites,
`ai_budget_controller.ts:50`, `ai_companion_controller.ts:324`, `:349`, `:460` and
`ai_embed_controller.ts:305`, `:313`, `:324`, `:328`. And the claim that
`behavior_ai_metric_families.spec.ts` reddens for an unregistered metric is backwards. Each was
replaced by a rule green on the correct fix, and the third became a new rail because the direction it
claimed does not exist anywhere.

**The domain rule that made the sharing decision total could see one member out of six.** R4's first
form enumerated "`AiConfig` members whose declared type mentions `HttpContext`", which returns exactly
one member, `resolvePrincipal` at `define_config.ts:1595`, and misses `redactOutput` at `:1736`, the
hook the whole invariant exists for, because that member names an alias. It also misses `classifier`
(`:1361`), `retrievalFilter` (`:257`), `resolveTools` (`:1480`) and `authorizeTool` (`:1482`), members
of nested interfaces. The first design's own control grep had counted type-alias declaration lines
rather than member declarations, and `interfaceKeys` (`ai_semantic_cache_sharing_total.spec.ts:64-91`)
returns names and never types. **This is the bundle's trap arriving from a third direction:** the
mechanism was not weak, it was pointed at a domain that did not contain the hazard, and the invariant
would have shipped green.

**A quotation cut in half became a defect verdict.** R9's first form treated `MAX_RETRIEVAL_LIMIT` as
a hard ceiling a configured `maxLimit` was escaping, against the second sentence of its own docblock
and against `AI_SOURCE_MAX_CHARS` five lines up. Withdrawn: the third `Math.min` term, the
`assertBoundedInteger` against the constant, the clause about a configured limit sitting outside its
own ceiling, and the verdict itself. The consequence outran the deletion: with the third term gone the
clamp still changes behaviour for exactly the misconfigured host, silently, so the claim that it was
additive is withdrawn too and the boot warning stops being the deferred half.

**Two corrections came from reading a sibling rather than from the review.** `08-cost-quota.md`
accepted the same handoff finding about `retrieval_service.ts:184` and pulled it into its own wave,
because a scan asserting zero read sites is only decidable with no exemption, which **reversed a
fix-order row**. And `09-audit-chain.md`'s A5 owns the name `auditText` at the writer with a fail-open
truncate posture, which forced R5's brand to a different name at a different layer. Both were found by
reading the siblings' repaired designs during the repair, the reconciliation step `19-execution.md`
section 3 says a parallel pass needs.

**Two more came from the bundle-wide reconciliation pass**, which read all twenty one documents
against each other and against the analyses after this one was written. Both are recorded here rather
than smoothed away, because a correction applied silently is the failure that pass exists to close.

**A cross-rail invariant was cited under the wrong rail's label.** Section 2's paragraph on the
reroute consent seam said the seam is "deadline-guarded and re-shaped by `06-extraction.md`'s S4".
`06-extraction.md` has no S4; it numbers X1 through X8. S4 is `11-host-seams.md`'s own label,
declared in its mapping sentence "S1 is D5-I6, S2 is D12-I2, S3 is D10-I4, S4 is D3-I2, S5 is
D12-I1", and the invariant meant is D3-I2, which `06-extraction.md` calls X2 at its `:148`. The
sentence took one document's filename and the other's numbering and produced an id that exists in
neither file under that rail, which is the naming half of the failure this bundle is about. It now
carries both labels, in the form `16-images.md` already uses in its fix-order row 2. Neither sibling
needed a change and the substance was never in doubt: three documents point at
`ai_chat_controller.ts:1368` and none of them fixes it.

**The honesty bound claimed a labelling three of its own sections did not carry.** Section 7 said six
mechanisms are labelled honest weak mechanisms "in their own sections" and named R1, R3, R5, R6, R9
and R10. The phrase was in R1, R3 and R9 only. R5, R6 and R10 each stated the residue under a "What
is not closed" clause, correctly and specifically, and never applied the label, so a reader auditing
weak mechanisms the way the foundation's "in those words" convention invites would have found three
where the summary promised six. The three residues are unchanged and none was deleted; the label is
applied at all three, which is the direction that makes the summary and the grep true together.
Weakening the summary to three was the other available repair and it was the wrong one: all six are
weak in the same way, and only half of them said so.

## 5. Fix order

Nine constraints, generated into `FIXORDER.md`, two of them crossing rails.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **Q3 (the derived token reservation, which routes `retrieval_service.ts:184`) and Q9 (`settleTokens` as the sole token settle in `gateway/money.ts`)** | **R1's `TokenLedger`** | Reversed from the first design on the evidence of the cost rail's repaired design. That rail accepted the same handoff finding and pulled `:184` into its own wave, because a "zero read sites" scan is only decidable with no exemption. So `retrieval_service.ts:184` is no longer this rail's, and R1's ledger must settle **through** `settleTokens` rather than calling `quota.settle` itself. Landing the ledger first puts a second token settle in the tree exactly when the cost rail's choke scan arrives, and one of the two goes red on the branch. |
| **A5 (the `auditText` and `AuditBind` minters, and `check-ai-invariant-16.mjs`)** | **R5's `ClientText`** | A5 owns the name `auditText` at the writer, with a fail-open truncate posture. R5 is a refuse-never-truncate bound at the parser. Landing R5 first under the first design's name puts two `auditText` functions with opposite postures in one package, and the cast rail R5 depends on is A5's script. Different name, different layer, second. |
| The `EGRESS_ROLES` map update in `check-ai-invariant-9.mjs` | Moving `provider.embed(` into `embed_dial.ts` | That closed egress set (`:47-54`) names `retrieval_service.ts` and `embedding_ingestion_service.ts` as the modules allowed to dial. A new dial module is a red build under a guard that already runs in `npm run check`, and the fix is a map entry, not an exemption. Move the map in the same commit as the code, never after. |
| R4's derivation scan and its anti-inert clause | Any code change to `decideSemanticCacheSharing` | The existing totality spec is green today and certifies totality over the chat body. Land the code fix first and the guard still certifies the narrower domain, so the next context-bearing hook re-opens the hole behind a spec whose name says it cannot. A green guard over the wrong domain is what let this through the first time. |
| The commit-point branch of the refusal terminus | Widening `chat()`'s catch to cover the whole request | A post-commit throw rendered as `ctx.response.status().send({ error })` on a flushed SSE response replaces a clean terminal error frame with a broken stream. Widening the catch first is a strictly worse failure than the missing audit row it fixes. |
| Rewriting `security_provider_circuit_reroute_regated.spec.ts:171-181` with a stated reason | Landing R6 | That spec pins the escape as intended. Landing the terminus first turns a deliberate pin red with no record of why the decision changed, and the next reader restores the escape to make the suite green. |
| R8's counter and `check-ai-metric-registered.mjs` | Any change to `AI_IDEMPOTENCY_MAX_BYTES` or to what happens on overflow | Skipping the persist and the idempotency save on overflow is correct and deliberate (`recording_target.ts:19-22`, `ai_chat_controller.ts:1139-1141`). The obvious fix, persisting the truncated frames, fabricates an assistant turn in a session's history, which is worse than a hole. Count first, then decide with data whether 256 KiB is right. The registration rail goes first because without it the counter can be added, emitted and silently unregistered. |
| R5 (the bounded client `model`) | Any claim that R1 or R2 fixed the retrieval 503 | The 503 in that failure scenario comes from the unbounded `model` on the intent row (`ai_retrieve_controller.ts:101-102`), which runs before `perform`. Two panel lenses say so and say not to count it twice. Crediting it to the retrieval invariants would leave the real cause open on four endpoints. |
| R9's runtime clamp **together with** its boot warning and doctor row | R9's boot `fail()` | A host running `{ defaultLimit: 50, maxLimit: 10 }` boots today. Landing `fail()` first turns an upgrade into a hard boot abort with no prior signal. But landing the clamp alone silently halves what that host serves, so the warning is not the deferred half; only the abort is. |

## 6. Acceptance

Red first, each spec stating the gap before its fix exists.

- The rebuilt `resilience_vector_store_outage_during_retrieval.spec.ts` case, with a real `aiConfig`
  carrying a priced model, asserts on **both** rails that a post-dial store failure settles the
  provider's token count; its shipped form asserts only termination and hold release, both true with
  the defect. `behavior_embedding_ingestion.spec.ts` asserts the same for the ingestion path.
- `security_retrieval_zero_source_row.spec.ts` asserts a `null` model on the zero-source arm for both
  `/ai/retrieve` and the chat RAG path, and `security_audit_client_fields_are_bounded.spec.ts` posts a
  300-character `model` to all four endpoints, asserting a 400 on each and no
  `guard.ai_audit_write_failed`.
- `security_semantic_cache_output_transform.spec.ts` streams as caller A with a role-dependent
  `redactOutput` and replays as caller B, asserting B's bytes are masked. A context-bearing hook added
  to `define_config.ts` fails the derivation scan **without the script being edited**.
- `ai_chat_controller.ts` contains zero occurrences of `ctx.response.status(`, the two new
  preflight-status cases assert a rendered 403 plus a `failed_preflight` row, and
  `security_provider_circuit_reroute_regated.spec.ts:171-181` is rewritten in its own commit with the
  reason recorded in the spec.
- `behavior_embed_batch_submit.spec.ts` gains the pre-intent and mid-loop cases;
  `behavior_recording_overflow_is_counted.spec.ts` asserts one `ai_response_uncacheable` sample past
  262144 bytes; `behavior_retrieve_controller.spec.ts` asserts a clamped fallback and
  `validate_config` refuses the impossible pair; `behavior_memory_purge_hardening.spec.ts` gains the
  equal-stamp and `'not-a-number'` cases and `isolation_ai_cross_tenant_fuzz.spec.ts:206-223` the
  equal-stamp variant.
- The seven new scripts are registered in `scripts/check.mjs`, each with its positive mutant red and its
  null mutant silent, and `check-ai-invariant-9.mjs`'s `--self-test` is extended in the same commit as
  its two new rules.
- Twelve locations closed, and `COVERAGE.md` still reads 183 of 183.

## 7. Honesty bound

**Nothing here is a prompt-injection control and nothing here changes the tenant boundary.**
`00-foundation.md` section 5 places that boundary at structural role separation plus tenant-pure
context, and every detector is defence in depth with a stated fail posture. R4 decides which callers
inside a shared scope may be served one another's recorded answers; refusing to share does not make an
injected answer safe or the classifier sound. R1 and R2 touch the vector store only through the
embedding dial and the retrieval result type, and neither adds, removes or relaxes a tenant scope on a
query.

**Three things this document does not close and does not pretend to.** The chat consent gate at
`ai_chat_controller.ts:1368` stays hardcoded to always true, and neither this rail's twelve locations
nor its ten invariants name it. `11-host-seams.md` routes the `retrievalFilter` seam at
`access_gate.ts:211` here for its missing deadline, on the reasoning that S1's scan makes the omission
loud while each seam closes in its own rail; **this rail's analysis carries no such invariant**, so
that row points at a document which does not answer it, a discrepancy between two written documents
rather than a matter of emphasis. And R4's derivation cannot see a hook that varies by principal
without taking a context.

Six mechanisms are labelled **honest weak mechanisms** in their own sections: R1's adjacency rule,
R3's exactly-once rule, R5's width pin and its column-key argument, R6's `status(`-only scan, R9's
out-of-directory residue and R10's two-key-builder scan. Each makes the bug less likely and none makes
it unwritable. R2's and R8's forcing halves are real compile errors and narrower than they first read:
R2 forces the reader to narrow and not to write the right value in the narrowed branch, and R8's union
forces narrowing before `frames` is read and forces no exhaustiveness at all, a claim withdrawn in
full because TypeScript enforces none outside an explicit `never` check.

The design pass ran no test suite, no build, no typecheck and no guard script. Every verdict of the
form "this compiles" or "this stops compiling" is reasoned from the language rules and from
`eslint.config.js` carrying no `strict-boolean-expressions`, not from a compiler run.

**And the bound that binds the whole bundle applies here without exception. Every claim in this
document that a guard goes red, that a spec stays green with a defect planted, or that a mutant is
caught was read from spec source during the design pass. Not one was verified by planting the mutant
and watching the run.** That includes the two inert-guard reports, against
`resilience_vector_store_outage_during_retrieval.spec.ts:110-132` and against
`behavior_ai_metric_families.spec.ts`, both read at the anchors given and neither executed. Converting
these readings into observations is work item one of `18-verification.md`, and until it is done the
mechanism half of this rail is a set of hypotheses with file and line numbers attached.

Line numbers are from `e861abd` and this rail lands with eleven waves of drift ahead of it, more than
any other document here, so a symbol is given beside the line wherever one is stable. The design pass
did not open `cost_gate.ts`, `output_gate.ts`, `ai_audit_writer.ts` or `idempotency.ts`, so the claim
that `redactOutput` runs only inside the composed output gate rests on the controller's wiring at
`ai_chat_controller.ts:701-712` rather than on the gate's source. Of the sibling rails only the cost
and audit-chain finals were read in full, the others at the level of their invariant titles, so a name
collision is possible. **A count is corrected here rather than carried:** the analysis labels its new
script names "six" and then lists seven, and seven is what this document introduces
(`check-ai-caller-varying-hooks`, `check-ai-client-text-widths`, `check-ai-chat-refusal-terminus`,
`check-ai-metric-registered`, `check-ai-erasure-boundary`, `check-ai-retrieval-limits` and
`check-ai-semantic-cache-report`), each checked against `scripts/` and none existing, beside the one
deliberate reuse, the extension of `check-ai-invariant-9.mjs`.

## 8. Open decisions owned by the user

1. **Does the hardcoded reroute permission at `ai_chat_controller.ts:1368` get closed in this wave?**
   Recommended yes, scoped narrowly: chat consults the same reroute consent seam every other caller
   does, and a deployment wanting today's behaviour sets the seam to permit. Two documents already
   point at this line and neither owns it, so leaving it makes three. The cost is honest: it is not
   one of the 183 confirmed locations, so it adds work the red team did not size, and it changes
   behaviour for any host relying on chat re-routing without consent. If the answer is no, the line
   needs a ticket and a corpus entry rather than three cross references.
2. **Who owns the missing deadline on `retrievalFilter` at `access_gate.ts:211`?**
   `11-host-seams.md` routes it here and this rail carries no invariant for it. Recommended: fold it
   into `08-cost-quota.md`'s Q6, the required-signal parameter, since that invariant already threads a
   signal through every host callback and the fix is one more seam rather than a new mechanism. The
   alternative, an eleventh invariant here, puts a host-seam mechanism in the rail furthest from it
   and in the last wave.
3. **Is R2's break on `RetrievalResult` taken?** Recommended yes. The type has no way to say "nothing
   ran", so every additive form is a second field spanning the same domain, which is the defect by
   construction, and both in-package consumers write to a column that is already nullable.
4. **Is R6's body-shape change taken as a behavioural break?** Recommended yes. The status is
   unchanged, the escape is undocumented, and what a client receives becomes the shape every other
   endpoint already sends. It also requires rewriting a shipped spec that pins the escape as intended,
   announced in its own commit per `19-execution.md` section 5 rather than folded into a diff.
5. **Does the semantic cache refuse to share by default when `redactOutput` or `classifier` is
   wired?** Recommended yes, with `semanticCache.acknowledgeCallerInvariantRedaction` as the additive
   escape, reusing the shipped acknowledgement shape. The cost is a hit-rate regression for
   deployments wiring either hook without acknowledging, and the documented example hook is
   caller-invariant, so a deployment following the docs sets the flag once.
6. **When does R9's boot `fail()` on `defaultLimit > maxLimit` land?** Recommended: the clamp, the
   boot warning and the doctor row in this wave, and the `fail()` at the next breaking window. A host
   running the impossible pair boots today, and turning an upgrade into a hard abort with no prior
   signal is a worse first contact than a warning naming the pair.
7. **Is `AI_CLIENT_TEXT_COLUMNS` allowed to stay a one-member tuple?** Recommended yes for now. The
   set is `['model']` because the other audit strings are package-generated, and the per-column brand
   that would close the wrong-column-key residue is one type per column for a set of size one.
   Revisit the day a second client-supplied string reaches a column.
