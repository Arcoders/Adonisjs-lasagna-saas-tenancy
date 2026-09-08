# 06 Extraction: the tool call is the answer, so the gate's return value has to be it

Eighteen locations: one critical, six high, eight medium, three low. This rail holds the other half of
the largest cluster in the corpus and the critical that hid inside it.

`04-carrier.md` decides what a fragment may say about its own size and closes two of that cluster's
fifteen locations. `05-egress.md` bounds the wire, before a fragment exists at all. This document
carries the third fact, and it is the one that made the critical invisible: **on the extract path the
tool call is not an intercepted control frame, it is the answer.** Giving every bound one measured
payload, which is what the carrier's D2-I1 buys, is therefore not enough here. The answer itself has to
be received from the gate's output rather than captured beside it, or every output control on this path
can only refuse and can never mask.

Three prerequisites live elsewhere. The wire byte ceiling (`05-egress.md`, D1-I1) lands first. Anything
that would move the 200 answer's durable write depends on `15-async-idempotency.md` (D9-I1); that
cross-rail constraint survived the reconciliation with minor wording drift, per `19-execution.md`
section 3, and section 5 carries the corrected name. And X2's abort cause may not reach the reference
gate before `07-tools-hitl.md`'s T5 ledger arm has landed, which is `19-execution.md` wave 4's own
internal rule applied to this rail. That row was missing from section 5 until the bundle-wide
reconciliation pass, and section 4 records why.

## 1. What already ships

- **The totality idiom is implemented once, in the file being repaired**:
  `CODE_BY_ABORT: Record<StreamAbortReason, AIErrorCode>` at `ai_extract_controller.ts:1865`. X3 applies
  it twice more.
- **The bounded walk sits one function above the unbounded one.** `MAX_AUDIT_DEPTH = 32`
  (`schema_check.ts:398`) is consumed inside `auditNode` (`:354-361`) while `deepSanitize` at `:413`
  recurses with no depth parameter, so X4 copies a shipped shape.
- **A boot relation of the shape X6 extends already ships**: `holdableChars`
  (`validate_config.ts:1125-1141`), gated on a non-empty `extract.review`, with `fail()` beneath it.
- **The task vocabulary already refuses correctly.** `resolveTaskRequirements`
  (`services/task_requirements.ts:98`) refuses `unknown_task` for a named but undeclared task (`:103-131`)
  while admitting a request that names none, so X7 routes to it and builds nothing. X2's two 503 codes
  exist (`exceptions/ai_exception.ts:108,112`), and the estimator already models the call count and the
  triangular carry (`cost_gate.ts:347-380`), which is why X8 re-runs it rather than subtracting money.
- **The half of `schema_check` that is correct is correct on purpose.** `enum` is checked before the type
  switch (`:176-180`) and `properties` and `required` are honoured for an untyped node through `walkObject`
  (`:232-233`, `:240-262`). The first draft of X4 would have refused all three at boot.
- **The DLP posture seam is right as designed**: config-derived, synchronous, no I/O
  (`compliance/posture.ts:5-15`, `compliance/evaluate.ts:70-76`), evaluated at
  `services/residency_gate.ts:238`. This rail changed its own mind about it; section 4.
- **Two things a rebuild must not build.** Fourteen files declare a `DoctorCheck` factory and
  `isthmus/ai_guard_registry.ts` carries 51 distinct `guard.ai_*` ids, so there is neither a doctor seam
  nor an observability rail to design. Both figures correct this rail's own first draft, which claimed one
  file and "60+" ids: the miscount class `00-foundation.md` section 3c flags against the previous bundle,
  committed here, which is why both were re-counted rather than quoted.

## 2. The gap

`ai_extract_controller.ts:899` reads `calls.push(fragment.toolCall)`, inside the `produce` generator at
`:895-902`. That generator is strictly upstream of every gate: the spine builds its pipeline at
`stream_extension.ts:660` and admits only what the producer already yielded (`fragment_pipeline.ts:26-31`),
and the value that becomes the 200 body is `calls.find(...)` at `:957`, never anything a gate returned.

So on this path the output gate is a veto and nothing else. A DLP stage or a host `redactOutput` hook that
**rewrites** a tool-call payload changes nothing reaching the client, the idempotency entry or the review
hold; only a stage returning `null` has any effect. Three published statements say otherwise: the config
docblock at `define_config.ts:665-681` promises masked extractions, row 24 of
`docs/guides/satellites/ai-security.md` says the host `redactOutput` seam always runs, and the
`'output.dlp'` evidence sentence at `compliance/attest.ts:111-116` claims output inspection runs across the
fragment seam whenever any detector is configured.

Why it stayed invisible is `00-foundation.md` section 3d: invariant I8 is green, its guard is correct, and
the guard delegates depth to a behavioural spec that measures `fragment.data`. Nothing in that chain could
see a second carrier, and nothing in the docs tier could see a false sentence, because `check-docs-code.mjs`
and `test:integrity` check that documentation **exists**, not that it is true.

**Two panel corrections carried rather than smoothed over.** The corpus records
`ai_extract_controller.ts:1144` as one of the five criticals and the bundle sizes on the ledger, but this
rail reads it as high, since the failure is an advertised control that does not run and nothing crosses a
tenant boundary. And its compliance half was replaced outright in the repair, because the evidence source
the first draft named cannot exist at the seam it named. Section 4.

Five more failures ride the same rail, each a location in `COVERAGE.md`:

| Subsystem | The line | What it means |
|---|---|---|
| The repair loop's catch | `structured_output.ts:239-240` | a fault in the **host's** schema files as the re-askable verdict, so it is bought `1 + maxRepairAttempts` times at full price and blamed on the model |
| The value walk | `schema_check.ts:273`, `:414` | `value.map(deepSanitize)` passes the array **index** as the depth, so a value nested through single-element arrays overflows the stack as an untyped 500 |
| The audit row | `ai_extract_controller.ts:392`, `:424`, `:518` | `model` is copied from `body.model ?? null` and the fail-closed `intent` append runs after it, so an oversized `model` fires the audit-outage alarm at a caller's choosing |
| The reference record | `ai_extract_controller.ts:1074`, `:1088` | `references: []` means "no resolver configured", "no marked fields" and "checked, found nothing", byte-identically |
| The pagination rail | `document_paginate.ts:105` | a validated config block no entry point imports, while `resolveDocumentSettings` reads it at `:63-70` and looks alive |

## 3. The invariants

**X<n> is analysis invariant D3-I<n>**, so X3 is D3-I3 and `COVERAGE.md` maps all eighteen locations to
those ids. All eight are carried; none was dropped or merged. X1 holds the critical and carries every
field, and X2 to X8 compress the tail into argued prose.

### X1. The extraction's answer is minted by the output gate, never captured beside it

**Statement.** `createOneShotCollector` becomes the sole minter of an extraction's answer. Its wrapped gate
returns `admitted`; the collector measures what the gate returned, `admitted.data` for a prose frame and
`admitted.toolCall.arguments` for a `tool_call` frame, against the total bound, and for a tool call mints
`AdmittedToolCall = { name: string; arguments: AdmittedPayload }`, `AdmittedPayload` being a branded string
with one constructor inside `one_shot.ts`. `OneShotOutcome`'s `completed` arm carries the admitted calls,
`extractWithRepair`'s `call` seam returns `{ kind: 'arguments'; raw: AdmittedPayload }`, `produce` becomes
a bare `yield fragment`, and the local `calls` array is deleted. Two clauses ride with it:
`boundedFragmentGate`, `composeOutputGate` and `FragmentPipeline.validate` take a `MeasuredFragment`, so
the bound and the DLP window read the payload rather than `data`; and `redactionStats`, `windowStats` and
`dlpStats`, built at `:1138-1139` and read nowhere, are read onto the audit row while the `'output.dlp'`
sentence names the rails it covers.

**Altitude.** Cluster 0's root, replacing four per-call-site repairs at once: a bound on the second
carrier, a window on the second carrier, a masking hook that reaches the answer, and an audit row recording
that the gate ran. The first draft added a second reader of the frame; this deletes the second reader.

**Mechanism** (**a branded type, a sole constructor and a source scan**, all three from the foundation's
catalogue). Brand and constructor in `packages/ai/src/gateway/one_shot.ts`. Signatures move at
`output_gate.ts:36-38`, `:65-67`, `:105-113`, at `fragment_pipeline.ts:17`, which declares the old gate
shape at the site where the gate is invoked, and on `stream_extension.ts`'s `validateFragment` option. Call
sites change at `ai_extract_controller.ts:895-902`, `:957` and `structured_output.ts:312-320`. New scan
`scripts/check-ai-answer-minted.mjs`, in the shape of `check-ai-invariant-14.mjs`.

**Why the pattern becomes inexpressible.** `{ kind: 'arguments', raw: call.arguments }` cannot be written at
`:957`: the array is gone and a plain `string` is not an `AdmittedPayload`. Re-adding the capture means
writing `fragment.toolCall` in a module the scan forbids it in. And because the answer now **is** the gate's
return value, an inspector that rewrites a payload changes the 200 body, the idempotency entry and the
review hold, which the first design could not deliver at all. Honest bound, in these words: a brand is
forgeable with one `as` cast, so the scan is half the mechanism and not decoration. It is narrow enough to
ship, since `grep -rn "\.toolCall" src/` returns three production hits, one a named exemption with a ticket.

**Fail posture.** Fail-closed on the bound: a payload crossing the ceiling is refused before accumulation,
the property `one_shot.ts:14-20` already claims and does not have. Unchanged-off for the built-in detectors,
since `inspectBody` still defaults `false`, and fail-closed when it is `true`. `redactOutput` moves from
silently inert to actually masking, a behaviour change for every deployment that wired one, and the point.

**Mutant.** Restore `calls.push(fragment.toolCall)` and read the answer from it: the scan goes red and
typecheck fails at the `raw:` assignment. Mask a value the model puts in the tool call:
`behavior_extraction_redaction_reaches_the_answer` asserts the 200 body and the idempotency entry both carry
the masked value, and minting from the pre-gate fragment reddens it. Revert the collector to
`admitted.data.length` and the drain spec's charge of a forced tool call goes red; delete the rail list from
the attestation sentence and `security_ai_attestation_names_its_rails` goes red. **Null mutant:** rename the
local `admitted` to `passed`, reflow `produce` across three lines, and add the comment
`// never read fragment.toolCall here`. The scan stays silent on all three, using the comment stripper
`check-ai-invariant-14.mjs` already carries.

**Guard.** `scripts/check-ai-answer-minted.mjs`, with `--self-test`: no `.toolCall` outside `one_shot.ts`
except the named `tool_loop.ts` exemption; no `as AdmittedPayload` and no `as unknown as` in
`packages/ai/src/**`; and the anti-inert half in the shape of `check-ai-invariant-14.mjs:18-20`, that the
constructor is reached, since a scan forbidding a shape nothing produces forbids nothing.

**Additive** at the published surface, since `StreamFragment` is exported at `src/index.ts:201` and does not
move. Breaking in **behaviour** for a deployment with a `redactOutput` hook, which belongs in the release
note and not in a type.

### X2. A host callback's outcome is one total union, and a rule's answer is a domain no boolean can be assigned to

`host_deadline.ts` stops exporting `composeDeadlineSignal` and `raceDeadline` and exports a
`runHostCallback` returning `ok`, or a cause from `'caller_aborted' | 'seam_deadline' | 'seam_threw'` that
every consumer maps through a `Record` over that closed set. Nine call sites migrate, and two of them,
`services/ai_endpoint_check.ts:46` and `services/reroute_consent.ts:75`, sit outside `src/gateway/`, which
is exactly where a scope-limited guard would have left the seam reconstructible. The second half is the
sharp one: `PredicateOutcome.held: boolean` is **renamed** to `answer: PredicateAnswer`, so an
`onFail: 'warn'` rule that never answered stops writing `held: false` into an append-only trace.
**Renaming the symbol is the forcing construct because widening the boolean is not one**:
`AIFieldPredicateCheck` returns `boolean` (`types/field_predicate.ts:49-52`), so `outcome.value === true`
would keep typechecking exactly as today, and only a dead field name makes every existing read fail to
resolve. Honest bound: `!outcome.answer` compiles afterwards and is always false, the widening trap
surviving in one narrow form, carried in section 7. Fail-closed in all three causes as today, with a caller
abort no longer reported as the host's repository being down. The guard,
`scripts/check-ai-host-seam-outcome.mjs`, targets the defect rather than the import, forbidding a `catch`
that returns a literal `'unavailable'` rejection with no cause discriminant in scope. Additive at the
published surface, internally breaking for the two outcome types.

### X3. A refusal names its own cause, and a classification is total over what the catch catches

The catch in `validateStructuredOutput` classifies through a sole helper into a closed
`CheckFailure = SchemaCheckErrorKind | 'unknown_throw'` and the arm map becomes a `Record` over it, so a
host's own schema fault stops being filed as the re-askable verdict and bought again at full price. That is
a real compile error, by the catalogue's closed-array `Record`. The other two arms are not, and the first
design said one of them was: turning the `break` at `structured_output.ts:328` into a `return` is a
control-flow change, since the exhaustion return at `:361-369` is reached by both paths, so it carries a
decidable scan instead, `break` forbidden inside `extractWithRepair`, one hit today and zero after. And
`abortCause`, which reads the whole aborted outcome including `overBound` rather than the
`CODE_BY_ABORT[outcome.reason]` projection, is an **honest weak mechanism**: it can still be written to
ignore the field, and what it buys is that the field is in scope at the one place that decides. Additive,
since `AIErrorCode` is an open vocabulary at the edge. **The inert guard this closes**,
`behavior_structured_output.spec.ts:289-303`, asserts only `isFalse(result.ok)` and `attempts === 1` and
never reads `result.code`, so it stays green with the defect planted; rewriting it is part of the change and
is announced per `19-execution.md` section 5.

### X4. `schema_check` is total over declared type and value kind, and every walk carries a depth no caller can supply by accident

A node carrying `maxLength`, `minLength`, `minimum`, `maximum` or `items` with no `type` becomes a
`SchemaCheckError` thrown from `walk`'s `case undefined:` arm and is additionally refused at boot through
`fail()`. Throwing from `walk` rather than only at boot is what makes the tool path real, since `walk` is
shared with `tool_input.ts:91-96`, which is never boot-compiled: the first design's claim to cover that path
for free was false. And `deepSanitize` and `deepFreeze` take a required `depth: WalkDepth`, a **branded**
number minted only by `WALK_ROOT` and `nextDepth()`, refusing past `MAX_AI_VALUE_WALK_DEPTH` with a typed
502 rather than an uncaught `RangeError`.

**The brand is here because the obvious mechanism was measured and failed.** Under the repo's own
`tsc --strict` a two-parameter `(value: unknown, depth: number)` passed to `.map` compiles clean and
silently passes the array index as the depth; with the brand the same line is
`TS2345 … Type 'number' is not assignable to type 'WalkDepth'` at both recursion sites
(`schema_check.ts:273`, `:414`), while `value.map((v) => deepSanitize(v, WALK_ROOT))` compiles. So the
mutant set is two where the first design had one: 5,000 nested objects, and 5,000 single-element array
levels, the second being the arm `.map` left broken. The null mutant matters as much: `enum`,
`properties: {}` and `required: []` on an untyped node must still boot, because `:176-180` and `:232-233`
already enforce them and refusing them would break working deployments. Guard: extend
`check-ai-invariant-13.mjs` to forbid a numeric literal or a cast at a walk call site. Breaking for a host
shipping an untyped node carrying one of the five keywords. Two inert guards go with it:
`behavior_schema_check.spec.ts:190` tests only `MAX_AUDIT_DEPTH` and `:202` exercises `deepSanitize` with no
depth case at all, which is how the walk with the bound and the walk without it came to sit two functions
apart in one file.

### X5. No value a caller chose can decide whether an append-only audit row exists, or fire the audit alarm

Every string field of `AiAuditRow` becomes `AuditColumn<N>`, a branded string with two constructors:
`auditColumn`, which **bounds**, at the four `parse*Body` functions and the six row builders, and
`auditColumnFromStore`, which **asserts**, in the reader alone, because truncating on read would break the
checksum walk. The widths are a `Record` keyed on the closed `AI_AUDIT_COLUMNS` array with a
`{ kind: 'varchar'; chars } | { kind: 'text' }` value, because `0001_…:28-34` are bare `table.string` and
`0006_…:32` is `table.text('derivation')`. The panel widened the framing from one site to four, since
`model` is unbounded in the chat, embed and retrieve controllers too, and the sharp end the first design
missed is worse than the filed defect: `auditEvent` copies `model` from `body.model ?? null` (`:392`,
`:424`) and the fail-closed `intent` append at `:518` runs after it, so an oversized `model` fires
`guard.ai_audit_write_failed`, the deployment's audit-outage alarm, at a caller's choosing.

Honest bound, in the reviewer's own sentence: **the brand forces every current construction site to be
revisited once, and an `as` cast reproduces the bug afterwards.** What makes the scan enforceable rather than
advisory is that no cast stays legitimate: the reader was the one place the house style demanded one, twelve
of them, and `auditColumnFromStore` replaces all twelve, so the rule ships with zero exemptions. The mutant
that proves the scan is load bearing is the cast itself, which typechecks and must redden
`check-ai-audit-column-widths.mjs`. Fail-closed at the parser as a 400, bound rather than refuse at the row
builder, because a row must exist and refusing at the writer would leave the caller's suppression power
intact. Additive for every host, since a sink only reads rows and a branded string is assignable to `string`.

### X6. A bound that will fire deterministically for a deployment is refused at boot, against its own envelope

An idempotency entry silently not written (`ai_extract_controller.ts:631`, write at `:621`, skip at
`idempotency.ts:790`) and a derivation trace silently discarded (`derivation_trace.ts:118`) are one shape: a
ceiling whose crossing is a fixed property of the configuration, checked at boot for exactly one pair and
nowhere else. The pairs move into `AI_DERIVED_BOUND_RELATIONS`, and **a source scan in `npm run check`,
`scripts/check-ai-bound-relations.mjs`**, requires every `AI_*_MAX_BYTES` and `AI_*_MAX_CHARS` constant to
appear there or carry an `unrelated` annotation. The script is named here rather than described, because
`13-config-boot.md`'s B2 extends this corpus instead of writing a second scan and cites it as D3-I6's
script; a citation that cannot be resolved in the document it points at is a citation nobody can check.
The cache entry gets its own `AI_CACHE_ENVELOPE_*` pair sized on `CachedAiResponse` rather than
reusing the review-hold constants, and `MAX_AI_MAX_EXTRACT_CHARS` (`constants.ts:1569`) becomes derived from
the relation, so the advertised ceiling and the boot refusal are one number by construction.

Fail-closed at boot, and deliberately **fail-open at runtime** at both sites, because `#saveDurable`'s
docblock (`:1752-1758`) is right that failing a request whose answer was computed and paid for is worse. All
three lenses converged: the defect is the silence, so both sites emit a registered guard event before
returning degraded. Honest bound on the cache half: the relation is necessary and not sufficient, for the
reason `validate_config.ts:1122-1124` gives, so the runtime event is the other half of the mechanism rather
than garnish. Breaking at boot for a deployment already silently crossing a bound, and breaking in
documentation, since the current published maximum is an advertisement the store cannot honour. **Do not
take the tempting fix**: moving the 200 answer's write from `save` to `saveDurable` was refuted by all three
lenses, because `AiIdempotencyStore.set` returns `void` and its read-back is answered by the L1 the same
call populated, so a fourth fail-closed caller would rest on a detector already confirmed inert.

### X7. Configured is not consumed, and the record that a control ran is produced by the control

Four halves, one decision: the package records what it was **configured** to do rather than what it **did**.
A build scan walks the import graph from the declared entry points, so a validated config block whose only
module nothing reaches is either wired or refused at boot by name. `runOneShot`'s `target` and
`oneShotStreamTarget`'s parameter both become **required**, which is the correction that matters: the first
design closed the factory and left `options.target ?? oneShotStreamTarget()` at `one_shot.ts:217` as an
escape one level up. `#route`'s return carries a branded `AdmittedTask` minted only by
`resolveTaskRequirements`, so the no-catalog early return at `:688` cannot be written. And
`#checkReferences` returns a `ReferenceAccount` whose status is required at construction, so `return []` at
`:1074` stops satisfying it and all three meanings of an empty reference list become distinct.

**The scan is an import-graph scan and not an identifier scan, and that difference is the whole
correction:** the first design's rule was green on the very file it was written for, since
`resolveDocumentSettings` reads the block at `:63-70`. Reachability was the question, and the control holds,
zero importers of `document_paginate.ts` against a real importer of `image_prepare.ts` at
`ai_extract_controller.ts:117`, so the scan reports exactly one orphan and **forces the choice** between
wiring and refusing without making it. Fail-closed at boot for the block and for an undeclared `task`, and
for an empty `x-ref` fail-closed when the host marked the field `required` while record-and-ship when
optional, behind a paired `acknowledgeEmptyReferences` boolean and a doctor check. Deliberately not dialing
the host resolver with `''`. Breaking for two internal signatures and for a no-catalog deployment sending a
`task`, where a 400 replaces a silent substitution, and the substitution is the bug. Two specs go with it:
`behavior_one_shot_drain.spec.ts:295` asserts the escape hatch works while the only production caller uses
it, and `behavior_reference_gate.spec.ts:100-105` files a field the answer did **not** leave out under
absence.

### X8. A money figure carries its scope in its type

`CostPlan.worstCaseMicros` becomes `RequestWorstCase`, everything all N calls can commit, and the spine's
`cost.worstCaseMicros` becomes `CallHold`, what this one `spine.stream()` reserves, minted only by
`nextCallHold(plan, round)`, which re-runs `estimateWorstCaseMicros` for the remaining rounds rather than
subtracting money, so it is correct whether or not `carryPerCall` is set. **A branded type** then refuses
`worstCaseMicros: plan.cost.worstCaseMicros` at `ai_extract_controller.ts:920` while the three legitimate
aggregate reads on audit rows keep compiling, which is why the first design's syntactic guard is
**dropped**: it would have gone red on all three, and a scan needing a carve-out for correct code is a scan
that will be silenced. The wallet posture is unchanged; what stops is the over-hold, where attempt two is
denied a request the gate already approved for N. `check-ai-invariant-10.mjs` gains the cast rule only, and
the scope claim narrows with it: `nextCallHold` serves the extract repair loop exactly, with the tool loop's
rounds and the offload path named as future consumers rather than claimed as served. Additive, since
`CostPlan` is absent from `src/index.ts`.

## 4. What the adversarial review changed

Six of eight mechanisms were replaced. Three corrections are worth recording, because they are the bundle's
discipline catching this rail rather than the code, and a fourth entry records what a later pass across all
twenty one documents found that no rail reading itself could see.

**The choke was on a carrier the answer does not travel on.** The first X1 gave the gates a
`MeasuredFragment` signature and called that a choke. It is not: the answer is captured at `:899` inside
`produce`, upstream of everything, and the value that ships is `calls.find(...)` at `:957`. Under that
design a stage that rewrites a payload would still have changed nothing, and the invariant would have
shipped as a refuse-only control while its own fail-posture section cited a docblock promising masking. The
repair is not a stronger signature, it is a different property: the collector **mints** the answer from what
the gate returned. The first draft's guard had the matching problem in miniature, unshippable in its broad
form, since `.data` has roughly fourteen legitimate readers, and trivially green in its narrow form, since
`.fragment.data` occurs zero times in the tree.

**A compliance evidence source the seam is documented to exclude, and a correct spec filed as inert.** The
first X1 answered the `extraction.body.dlp` capability from an inspected-chars counter at `deployPosture`.
That seam is config-derived, synchronous and I/O-free and runs at `services/residency_gate.ts:238` before
the extraction exists, so a cross-request counter is precisely the I/O the design refuses. The proposal was
withdrawn, and what changes instead is that the flag stops describing a control that cannot run. The same
finding took a filing with it: this rail had listed `behavior_extraction_dlp_posture_capability.spec.ts:101`
as an inert guard, and re-read against its source it asserts exactly what it claims to and pins a documented
design. **Filing a correct spec as inert is the error class this whole exercise is hunting, in the other
direction**, and the filing is retracted. The real gap next door was invisible until then and is worse: the
property that an extraction body reaches the detectors has no spec at all, and X1 writes it.

**Three type claims were control-flow changes wearing a type's clothes**, and one compile claim was tested
rather than argued. X3's `break`, X7's task half and X7's consumption guard were all asserted as compile
errors; two are now genuinely forced, by a branded `AdmittedTask` and by the import-graph scan, and the
`break` is downgraded in the reviewer's own words with a narrow scan instead. Against that, the reviewer's
strongest technical claim was checked with a compiler: `.map(deepSanitize)` does compile and does pass the
index as the depth, and a branded `WalkDepth` does turn both sites into `TS2345`. One rebuttal stands: the
derivation-trace boot figure is an **exact upper bound**, not an estimate, because every varying term is
host-authored and known at boot or a bounded primitive, so only the wording changed. And X4's keyword list
was narrowed to five, because refusing `enum`, `properties` and `required` would have converted three
working declarations into deploy failures.

**And two gaps the bundle-wide reconciliation found, both of them a true statement this document made
uncheckable.** Neither touches a mechanism, and both are the shape the bundle exists to catch. The first is
X6's guard. `13-config-boot.md`'s B2 names it as "D3-I6's script with its corpus extended", and
`D3-extraction-final.md` and `D10-config-and-boot-final.md` both carry the file name, while X6 said only
that a source scan runs in `npm run check` and never named it. The attribution was true, so this was never a
false citation; it was a citation nobody could resolve in the document it pointed at, which is the docs-tier
failure of section 2 repeated inside the design bundle, a reference checked for existing rather than for
landing. X6 now names `scripts/check-ai-bound-relations.mjs`, and the section's other shared artefact,
`AI_DERIVED_BOUND_RELATIONS`, was already named in both documents. The second gap is an ordering one and it
is the sharper of the two. Section 5 required X2's `caller_aborted` cause in the three gates, one of which
is `reference_gate.ts:209-215`, with no row requiring `07-tools-hitl.md`'s T5 ledger arm first.
`19-execution.md` wave 4 states that rule for both ends, `07-tools-hitl.md`'s fix order states it and names
this document as one of the two receiving rails, and `16-images.md` carries the image half from its own end.
Only the reference half was missing, so a reader executing this document alone would have patched the
reference gate's abort vocabulary while the arm writing a definite failure verdict about an in-flight
mutation was still writing it, which is exactly what wave 4 exists to prevent. The row is added to section 5
and nothing else moved, because the tool and image rails were both already right. The instructive part is
that `FIXORDER.md` was never blind to this constraint: it is generated from the domain analyses and carries
the row twice, from D4's end and from D11's. A generated table that holds a constraint is not the same as
the rail that has to execute it knowing about it, and the rail is what someone reads on the day.

## 5. Fix order

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **The wire byte ceiling (`05-egress.md`, D1-I1)** | **X1's minting collector** | The bytes are resident before a fragment exists, so measuring at the collector prevents none of the four confirmed wire OOMs, and yet it makes the obvious regression spec pass: stream a huge forced tool call, assert a typed refusal. Landing X1 first installs a bound that masks four confirmed defects behind a green spec, which is worse than doing nothing. |
| X3, routing `'schema'` and `'unknown_throw'` to a non-re-askable host-fault code | X4's fail-closed `schema_check` repairs | The catch files every non-exactness failure as the re-askable verdict, so every new fail-closed refusal X4 introduces is bought `1 + maxRepairAttempts` times per request, up to four whole priced calls that cannot succeed. X4 throws **more** `'schema'`-kind errors than the first design did, so the ordering is tighter than it was. |
| **`07-tools-hitl.md`'s T5 ledger arm**, an aborted tool run writing nothing and a not-started one writing failed | **X2's `caller_aborted` cause reaching `reference_gate.ts:209-215`** | Wave 4's own internal rule in `19-execution.md` section 2, stated from this end. Cluster 3's abort collapse spans eight defects and **the tool executor is the only one of the eight with a mutation behind it**, while this rail's arm is a vocabulary addition costing nothing to defer. Patching the cheap ends first closes the cluster on paper while the arm that writes a definite failure verdict about an in-flight mutation is still writing it. `07-tools-hitl.md` names this document as one of the two receiving rails and `16-images.md` carries the image half; this row is the reference half, and it was missing until the reconciliation pass. |
| X2's `caller_aborted` cause in the three gates | X7's required disconnect thunk | Today the one-shot's abort signal can never fire, so a client hang-up reaching the reference or predicate gate is theoretical. Wiring the disconnect makes it routine, and if the abort still collapses into `unavailable`, every client that navigates away mid-extraction starts paging an operator about their own reference repository being down. Inference from cluster 3's shape, not a panel finding. |
| X6's relation, including the re-derivation of `MAX_AI_MAX_EXTRACT_CHARS` | X1's widening of what counts toward the total bound | X1 makes the tool-call arguments count against `maxOutputChars`, which changes what an answer's serialized size can be and therefore the cache relation. Computing the relation first and widening the measure second means boot approved a config the new measure fails. Also inference, also labelled. |
| **`15-async-idempotency.md`'s D9-I1 durable seam** | Any move of the 200-answer write off `idempotency.save` | The write path has one failure detector, a throw from `set`, and a read-back answered by the L1 the same call populated. The first design named this prerequisite as a widening of `AiIdempotencyStore.set`, which D9-I1 rejects; the corrected name is the durable seam and the substance is unchanged, since X6 does not move the write. `19-execution.md` section 3 records it as surviving with minor wording drift. |
| X1 | The docs correction to `docs/guides/satellites/ai-security.md` row 24 | Correcting the prose first deletes a true statement of intent and leaves the control inert; correcting the code first makes the sentence true. Nothing would have caught the prose-only fix, because the docs gates check that documentation exists, not that it is true. |

## 6. Acceptance

The red-first spec is `behavior_extraction_redaction_reaches_the_answer`: wire a `redactOutput` hook that
masks a value the model puts in the tool call, and assert that the 200 body and the idempotency entry both
carry the masked value. It fails today for a structural reason rather than a threshold one, and it is the
single sentence this rail exists to make true.

Green is: `check-ai-answer-minted.mjs` in `npm run check` with its positive mutants red and its null mutant
silent; a forced tool call over the total ceiling resolving a typed refusal rather than a truncated answer,
and the attestation sentence naming the rails it covers; both depth mutants typed refusals; boot refusing a
constraint keyword on an untyped node through `fail()` while `enum`, `properties` and `required` still boot;
`security_audit_row_storable_regardless_of_caller_input` passing on both the catalog and the no-catalog
deployment; the reachability scan reporting exactly one orphan the day it lands and zero after the decision
in section 8; and `behavior_structured_output.spec.ts:289-303`, `behavior_one_shot_drain.spec.ts:295` and
`behavior_reference_gate.spec.ts:100-105` rewritten, each announced in its own PR description and each
keeping a mutant that reddens it. Eighteen locations close here; the rest of the cluster closes in
`04-carrier.md` and `05-egress.md`.

## 7. Honesty bound

**The chat and tool path keeps the same shape and this rail cannot close it.** `tool_loop.ts:216-218`
captures calls beside the gate exactly as the extract path does, because `buildToolLoopProducer` consumes
them inside the producer to drive the next round and there is no collector to mint from. X1's scan carries
it as a named exemption with a ticket or the scan cannot ship; its exit condition is a per-round gate whose
output the loop reads, which is `07-tools-hitl.md`'s boundary. Recorded as known-uncaught, not covered.

**The boolean-widening trap survives X2 in one narrow form**, in those words: after the rename,
`!outcome.answer` compiles and is always false, because all three members are truthy strings and this repo
enables no `strict-boolean-expressions`. Closing it needs that rule repo-wide, a large separate decision, or
a scan forbidding a bare `.answer` in a condition position, whose false-positive rate has not been sized and
is therefore not claimed.

**X1's mechanism is three-part and only the first part is a type error**, and the same is true of X5: the
brand forces the shape, the sole constructor forces where it is minted, and the scan stops the capture being
re-added or the brand being cast. Neither is a pure type-level guarantee. X3's `break` fix is a control-flow
change with a narrow scan, and `abortCause` is an honest weak mechanism, in those words.

**Three scopes are smaller than they look.** X5's width guard pins the stub the package ships, not the
schema the host is running, and that half is routed to the shipped `ai_audit` `DoctorCheck`
(`services/ai_audit_check.ts`), which is not written. X7's reachability scan is specified, not written: the
fact it must report is confirmed, but not that a general import-graph walk over a package this size
terminates cleanly, and any further orphan needs its own wire-or-refuse decision first. And
`AI_CACHE_ENVELOPE_BYTES_PER_CHAR` is a placeholder, since the envelope was not sized empirically, and
publishing a derived ceiling off a guessed multiplier would be the same false-advertisement defect in a new
place.

**One deliberate `default:` arm stays.** `compliance/attest.ts:218-219` ends `decide()` with
`default: undefined`, and `ATTESTED_CAPABILITIES` at `:217` is derived by probing which arms exist, so a
capability with no arm lands on `info` rather than lying. The foundation's trap 3 says a `default:` arm
absorbs a new member, and here that absorption is correct for a manifest meant to grow. It is recorded so
the next reader does not convert a graceful `info` into a build break. Two other lines in that file belong
to `10-compliance-erasure.md`; only the `'output.dlp'` sentence is this rail's. And two inert guards named
above, `behavior_one_shot_drain.spec.ts:295` and `behavior_schema_check.spec.ts:190` and `:202`, were not
re-read in the repair pass and carry over from the first design's reading.

And the bound that binds the whole bundle. **Every claim in this document that a guard goes red, or that a
spec stays green with the defect planted, was read from spec source during the design pass. Not one was
verified by planting the mutant and watching what happened.** The two `tsc` results in section 4 are the
only exception. Converting these readings into observations is work item one of `18-verification.md`, and
until that is done the mechanism half of this rail is a set of hypotheses with file and line numbers
attached.

## 8. Open decisions owned by the user

1. **The orphaned pagination rail.** Wire `document_paginate.ts` to an entry point, or make boot refuse the
   `documents` config block by name. Recommended: refuse at boot, since a validated block whose module
   nothing reaches is an advertisement, and wiring a rail nobody asked for adds a request-path feature to
   close a bookkeeping defect.
2. **An empty `x-ref` on a field the host marked `required`.** Refuse the extraction, or record
   `present_empty` and ship behind the `acknowledgeEmptyReferences` boolean. Recommended: refuse, because a
   required identifier that is empty is an unresolved identifier, which leaves the acknowledge flag covering
   only the optional case.
3. **The published `MAX_AI_MAX_EXTRACT_CHARS` drops to the derived figure.** Recommended: take the
   documentation break, and measure the cache envelope before publishing the new number. The current value
   is a ceiling the store cannot honour, so the alternative is leaving every large answer un-cacheable.
4. **The `redactOutput` behaviour change.** Every deployment with a hook wired starts masking extraction
   answers the day X1 lands. Recommended: take it in this wave and put it in the release note, since a
   config flag that kept the seam inert would re-create the defect as an option.
5. **How the `.answer` truthiness residue is closed.** Recommended: the narrow condition-position scan
   rather than `strict-boolean-expressions` repo-wide, with its false-positive rate sized before it enters
   `npm run check`.
