# 11 Host seams: the enumeration, and the two mechanisms that guard thirteen of them

This is not the distillation of one rail. It is the deliverable `00-foundation.md` section 3a names when
it re-verifies a claim this bundle inherited, that "twelve host seams exist and three are deadline
guarded", finds the fraction wrong in both directions, and settles on the honest framing: **thirteen
seams guarded by two mechanisms, and an unenumerated remainder that must first be enumerated.** Section 2
is that enumeration. Its invariants come from four rails and keep their source ids. Nothing here is new
work; it is the table the other rails' mechanisms operate over, written once so that "the host seams"
stops meaning a different set to each reader.

## 1. What already ships

**`gateway/host_deadline.ts` ships and is genuinely consumed.** Exactly nine `composeDeadlineSignal`
call sites exist in `src`, and every one pairs with a `raceDeadline` await rather than merely composing a
signal. That verification is section 3a's, and the numerator was right all along. **Core's
`executeExtension` composes the caller's signal with the internal timeout controller** before the
no-timeout fast path, so a second family of seams is guarded with no AI package code; four reach it
through the injected `runExtension` bound at `packages/ai/providers/ai_provider.ts:223`.

**Boot validation is shape-only and that is deliberate.** Fifteen `typeof !== 'function'` checks with
five paired `acknowledge<X>` booleans, and the rule that boot validation never inspects a hook's return
value is discipline rule 4. A rebuild will be tempted to strengthen it into a probe, which turns a config
error into a boot-time side effect against the host's database. The request path also holds answers the
harness lacks, `assertShape` (`ai_provider_registry.ts:74-86`) refusing a bad provider at boot and naming
the fix, and the conformance harness on `/testing` ships with five suites, the second axis section 2
tabulates. Config carries exactly ten `*TimeoutMs` fields (`D10-I4`), the count the whole gap turns on.

## 2. The gap: nobody can say how many host seams there are

The failure is not that some particular callback is unraced. It is that **a seam is raced if and only if
its config block happens to carry a `*TimeoutMs` field**, so raced-ness is a convention held by memory,
and the memory has already failed. `cost.priceBook` is awaited bare at `cost_gate.ts:530` and `:575`, and
a stall there pins the liveness handle, the connection and the request slot, once per candidate through
the routing closures at `ai_chat_controller.ts:1371-1372` and `ai_extract_controller.ts:769`. The
injection classifier is awaited bare at `injection_gate.ts:56`, and `detectorFailed` is set only on a
throw (`:64`) or a failed `isVerdict` (`:61`), so the fail-open promise the docblock makes at
`define_config.ts:1341-1346` is unreachable for the one failure that matters: a moderation endpoint that
never answers holds the request forever.

**The panel's correction is why this document exists.** Three separate findings each claimed to be "the
ONLY unraced host seam" (`D5-I6`), and `D10-I4` records the panel correcting that singular claim again.
That is the per-claim isolation of a blind-lens panel showing through, and no count in the corpus
survived contact with the tree. The deliverable is an enumeration and a scan that maintains it, never a
wrapper around whichever seam a finding happened to name.

### The enumeration

Every row is built from an anchor in `00-foundation.md` section 3a, in `D5-I6`, in `D10-I4`, or in the
nine-consumer list cited at `D3-extraction-final.md:78`. Nothing is inferred into existence. **A** is
`composeDeadlineSignal` plus `raceDeadline`; **B** is the injected `runExtension` reaching core's
`executeExtension`. **`n/e` means the design pass did not establish that cell**, which for the boot
column is the common case: fifteen `typeof !== 'function'` checks ship and nobody mapped them onto
individual seams.

| Seam | Bound or awaited at | Deadline | Boot | Request-time fail posture | Closed by |
|---|---|---|---|---|---|
| Reference resolver | `reference_gate.ts:193-215` | A | n/e | fail-closed; `reference_check_unavailable` 503 at `exceptions/ai_exception.ts:112` | guarded, re-shaped by S4 |
| Field predicate | `field_predicates.ts:114-143` | A | n/e | fail-closed; a `warn` rule ships `held: false` for a rule that never answered | guarded, re-shaped by S4 |
| Extract review | `review_gate.ts:104-135` | A | n/e | n/e | guarded, re-shaped by S4 |
| Document paginator | `document_paginate.ts:122-143` | A | n/e | refuses on `settings.maxPages`, `maxPageChars`, `maxDocumentChars` (`:187-221`) | guarded, re-shaped by S4 |
| Image preparer | `image_prepare.ts:84-99` | A | n/e | refuses on `settings.maxImageBytes` (`:131`); no-preparer path returns at `:72-82` | guarded, re-shaped by S4 |
| Output parser | `structured_output.ts:264-285` | A | n/e | n/e; the return is admitted at `:271-278` under `D12-I1` | guarded, re-shaped by S4 |
| Model catalog | `services/model_catalog.ts:126-142` | A | n/e | fail-closed; null catalog refused at `model_catalog.ts:174` | guarded, re-shaped by S4 |
| Endpoint check | `services/ai_endpoint_check.ts:46-52` | A | n/e | n/e | guarded, re-shaped by S4 |
| Reroute consent | `services/reroute_consent.ts:75-84` | A | n/e | n/e; chat's gate is hardcoded true at `ai_chat_controller.ts:1368` | guarded, re-shaped by S4 |
| Policy engine | `compliance/policy_engine.ts:156` | B | n/e | n/e | guarded |
| Companion extension | `gateway/ai_companion_controller.ts:662` | B | n/e | n/e | guarded |
| Stream extension | `gateway/stream_extension.ts:475` | B | n/e | n/e | guarded |
| Audit writer extension | `services/ai_audit_writer.ts:613` | B | n/e | n/e | guarded |
| `cost.priceBook` | declared `define_config.ts:1064-1067`; awaited `cost_gate.ts:530`, `:575` | **none** | n/e | after S1 fail-closed: `cost_price_unknown`, reason `price_book_timeout`, bounded at `cost_gate.ts:469` | **S1**, `08-cost-quota.md` |
| Injection classifier | declared `define_config.ts:1348-1352`; awaited `injection_gate.ts:56` | **none** | `classifierTimeoutMs` bounded at `validate_config.ts:2202-2220` after S3 | fail-open by design; today a hang never reaches that decision | **S3**, `13-config-boot.md` |
| `resolveResidencyPosture` | `residency_gate.ts:93` | **none** | n/e | n/e | **W4** (`D1-I4`), `05-egress.md` |
| `authorizeAIAccess` | `access_gate.ts:63`, `:108`, `:147` | **none** | n/e | n/e | nobody; deferral **U1** |
| `retrievalFilter` | `access_gate.ts:211` | **none** | n/e | n/e | nobody; deferral **U2** |
| `authorizeTool` | `tool_gate.ts:416` | **none** | n/e | n/e | nobody; deferral **U3** |
| `tools.resolveTools` | `tool_gate.ts:58` | **none** | n/e | n/e | nobody; deferral **U4** |

Twenty rows: nine raced under A, four under B, seven callbacks raced by nothing across ten await sites.
**Three arithmetic tensions in the source material are recorded rather than smoothed**, because an
enumeration that hides its own seams is the failure being closed. `D10-I4` enumerates six bare-awaited
callbacks and omits `tools.resolveTools`, which the foundation names at `tool_gate.ts:58`. `D5`'s
known-uncaught row says "the three unraced host seams outside this pack" and then names two. And `D3-I2`
names nine consumers for the replacement of mechanism A while the foundation counts nine A call sites:
the two nines are almost certainly the same set, **no document states that identity**, and confirming it
is a first output of the scan rather than a fact this table asserts.

### The four seams no rail closes

Four rows above name no owner, and an earlier draft of this document hid that by routing them at rails
that carry nothing for them. The reconciliation pass read those rails and found zero hits:
`07-tools-hitl.md` contains neither `authorizeTool`, nor `tools.resolveTools`, nor the word deadline, and
`17-chat-retrieval.md` says so itself in its open decision 2, that "`11-host-seams.md` routes it here and
this rail carries no invariant for it". The routing was not a small error, because the wave order makes
it unsatisfiable: S1's scan lands in wave 10 (`19-execution.md` section 2, "the derived host-seam corpus
and the raced-ness scan") while the tools rail ships in wave 4, so a rail that has already shipped cannot
be where the scan's red rows go to be closed.

**Where the gap came from is worth recording, because it is the bundle's own failure mode.** Two analyses
disagree about ownership, and each disagrees in the direction that empties its own list.
`analysis/D10-config-and-boot-final.md:596` assigns the bare-awaited callbacks to `D5-I6` in those words,
"are D5-I6's, do not duplicate". `analysis/D5-cost-and-quota-final.md:213` records them as known-uncaught
and pushes them straight back, "closing them is two other domains' work and neither is in D5's location
set". Each reads as correct in isolation, which is exactly the property that let four seams fall between
them, and it is the same property `19-execution.md` section 3 names as the cost of designing thirteen
rails in parallel.

They are recorded here as deferrals, in the idiom S5 already requires for a conformance seam with no
entry: a named row with a ticket, never a silent allowlist. **These are deferral rows and not
invariants.** This document still claims no invariant of its own.

| Deferral | Seam | Declared at | Awaited at | Where it stands |
|---|---|---|---|---|
| **U1** | `authorizeAIAccess` | `define_config.ts:1576`, a member of `AiConfig` itself | `access_gate.ts:63`, `:108`, `:147` | No rail names it as its work. `13-config-boot.md:121` cites it in its gap prose and `D10-I4` claims the config half only. |
| **U2** | `retrievalFilter` | `define_config.ts:257`, a member of `AIRetrievalConfig` | `access_gate.ts:211` | `17-chat-retrieval.md` refuses it in writing and recommends folding it into `08-cost-quota.md`'s Q6. That rail is wave 12, two waves behind the scan. |
| **U3** | `authorizeTool` | `define_config.ts:1482`, a member of `AIToolsConfig` | `tool_gate.ts:416` | `07-tools-hitl.md` carries no invariant, no anchor and no deadline for it, and ships in wave 4. |
| **U4** | `tools.resolveTools` | `define_config.ts:1480`, a member of `AIToolsConfig` | `tool_gate.ts:58` | The same, and it is additionally the seam `D10-I4` omits from its own list of six. |

A ticket per row, filed with the change that lands S1's scan. **The scan is red on all four in wave 10,
and that is the correct outcome rather than a defect in the scan.** The only alternative on offer is an
exemption entry, which is the allowlist S5 exists to forbid, and weakening the corpus to make the red go
away would delete the one mechanism that found the gap. The fifth seam that used to sit in this list,
`resolveResidencyPosture`, is not here because it has a real owner: W4 in `05-egress.md`, which names
`residency_gate.ts:85`, `:93` and `:134` as the three unmemoized, undeadlined resolver calls and lands in
wave 2, eight waves ahead of the scan.

The declaration column is the fact that decides which corpus can reach which seam, and it is why U1 sits
apart from U2 through U4. Section 7 carries that as a decision rather than settling it here.

### The second enumeration, on a different axis

`D12-I1`'s derived scan enumerates seams from `*_CONTRACT_VERSION` exports in `src/types/**` and
requires, per seam, a conformance function and an import of that seam's production entry point. It
reports seven exports against five suites and three seams red on day one:
`FIELD_PREDICATE_CONTRACT_VERSION`, `REFERENCE_RESOLVER_CONTRACT_VERSION` and
`EXTRACT_REVIEW_CONTRACT_VERSION`. Those numbers do not balance either, and reconciling them is work the
scan does on its first run. The overlap is the instructive part: those three seams are rows 1, 2 and 3
above, **raced and unconformed**, while the price book and the classifier are neither. Neither derived
set is a superset of the other, and a seam is covered only when it is in both.

## 3. The invariants

The ids name their source rail because this document is cross rail: **S1 is D5-I6, S2 is D12-I2, S3 is
D10-I4, S4 is D3-I2, S5 is D12-I1.** Each appears only in the half that bears on the seam set; the full
treatments are in `08-cost-quota.md`, `12-conformance-and-guards.md`, `13-config-boot.md` and
`06-extraction.md`. Nothing is dropped: `D12-I3` through `D12-I7` are `12-conformance-and-guards.md`'s,
and this document claims no invariant of its own.

### S1 (D5-I6). Every host callback carries a deadline signal in its signature, and the set is derived rather than remembered

**Statement.** `ModelPriceResolver` (`define_config.ts:1064-1067`) takes a required third argument
`{ readonly signal: AbortSignal }`, and `resolveModelPriceVerdict` and `reserveForOffload` each take one.
Both `cost.priceBook` awaits go through `composeDeadlineSignal` plus `raceDeadline`, with the race
**outside** the existing `try` at `cost_gate.ts:573-585` and its rejection carrying a distinct sentinel,
so the refusal reads `price_book_timeout` rather than being absorbed by the `price_book_error` catch.
**Altitude:** it replaces "wrap the price book", written three times by three lenses each believing it
was the only one. The invariant is not the wrap; it is that section 2 stops being a convention.

**Mechanism**, two catalogue constructs, both named. The required third parameter is **a field required
at construction applied to a function parameter**: non-optional arguments must be supplied, so both
awaits stop compiling until a signal is in scope. The corpus is **a source scan in `npm run check`**,
`scripts/check-ai-host-seams-raced.mjs`, which parses `define_config.ts` for every function-typed field
on a host-config interface and fails when one is absent from its `HOST_CALLBACKS` table.

**Why the pattern becomes inexpressible.** "A host callback awaited with no signal anywhere in scope"
becomes a compile error at every call site, by construction rather than by review. **Whether the signal
is actually raced is not forced, and that half is an honest weak mechanism:** an author can hold a signal
and still await bare, and the raced-ness rule is a proximity regex over comment-stripped source. What it
buys is that the derived half is not weak, since the failure this domain suffered, a callback nobody
remembered was a callback, becomes a red build.

**Fail posture.** Fail-closed: a price book out of time is a refusal, `cost_price_unknown` with a
`price_book_timeout` reason on the existing `guard.ai_cost_price_unknown` emission, already bounded at
`reason.slice(0, 64)` (`cost_gate.ts:469`). A stall pins no reservation today, since at `:575` no
currency hold exists yet, but it pins the liveness handle, the connection and the request slot.

**Mutant.** A never-settling price book, with the spec asserting the refusal lands inside the deadline
**and** that the reason is `price_book_timeout`, the second assertion being what catches a race placed
inside the existing try. Then delete the `raceDeadline` at `:575`, and separately add a function-typed
field to a host config interface; the scan must fail on both. **Null mutant:** rename the local
`resolved` to `priceValue`, move the comment above the race, reflow the argument object.

**Guard**, that scan plus those specs. **Additive**: `ModelPriceResolver` is published (`index.ts:55`)
and adding a parameter to a function *type* is backward compatible, so a two-argument host implementation
still satisfies it; the api-extractor golden moves with it.

### S2 (D12-I2). A seam call's outcome is folded through one function that requires both arms

`resolveOrExplain`, `prepareOrExplain` and `paginateOrExplain` are deleted, and every seam outcome is
consumed through `foldOutcome(outcome, { onOk, onRefused })`, both handlers required properties of the
handler object. The altitude is that the file already had this helper written correctly twice
(`prepareOrExplain:382-404`, `paginateOrExplain:284-311`) and wrong once, so patching the third copy
leaves the generator running. The mechanism is **a field required at construction**: `onRefused` receives
an already-minted `SeamProblem`, so a refusal path cannot be silently empty, and `resolveModelCatalog`
returns an outcome that is never `null`, so a resolver answering `null` reaches `admitModelCatalog` and
is refused at `model_catalog.ts:174`.

The sentinel half is a genuine compile error. **The discarded-arm half is an honest weak mechanism, in
those words:** nothing in TypeScript forbids a future `if (o.ok)` with no else, and what it buys is that
the four existing sites go by compile error rather than by discipline. The `.ok` and `=== null` source
scan is **deleted rather than reworded**, because four one-line evasions defeated it and a scan four
one-liners defeat is worse than an honest absence. Fail-closed: every fold either yields a value or has
recorded a problem. The mutant is a signal-honouring resolver answering `null`, the panel's corrected
example since the filed one ignores `signal` and fails `checkCatalogAbortHonored` (`:762-777`) for an
unrelated reason; it is red today while all nine tests in
`behavior_model_catalog_conformance.spec.ts` stay green with the defect planted. Additive.

### S3 (D10-I4). The classifier's signal is the config half of S1, and the exempt classification is machine-checked

The classifier's third argument object gains a required `readonly signal: AbortSignal` and
`AIInjectionConfig` gains `classifierTimeoutMs`, bounded through `assertBoundedInteger` in
`assertInjectionConfig` (`validate_config.ts:2202-2220`), with the outcome reaching the gate as one total
union so `onError` applies to a timeout exactly as it does to a throw. The forcing construct is S1's
required parameter, biting at `injection_gate.ts:56`.

What belongs to this enumeration is the classification shape: an entry is
`{ kind: 'raced'; timeoutField: string } | { kind: 'synchronous' }`, the synchronous arm legal only for a
field whose declared return type contains no `Promise`. **The one classification that could have been a
free choice is machine-checked:** `AIToolHostDefinition.handler` (`define_config.ts:1423`) cannot be
exempted by anybody's judgement, while `RedactOutput` (`:1269-1273`) and `summarizeArgs` (`:1449`) are
exempt by their own signatures. The rail proposed an `AiHostSeam` declaration type as a second forcing
function and **withdrew it**, because a bare exported function-type alias stays legal and is exactly how
`InjectionClassifier` is spelled at `define_config.ts:1348-1352`. Fail-open for the classifier, correct
and unchanged since a moderation outage must not deny traffic; fail-closed at boot for an out-of-range
field. It ships **no second script**. Additive.

### S4 (D3-I2). Mechanism A is replaced by one call that returns a total outcome

`host_deadline.ts` stops exporting `composeDeadlineSignal` and `raceDeadline` and exports
`runHostCallback<T>(parent, timeoutMs, label, work)`, resolving `HostCallOutcome<T>`, whose failure arm
is `{ ok: false; cause: HostCallFailure; detail: string }` over the closed
`'caller_aborted' | 'seam_deadline' | 'seam_threw'`, mapped by every consumer through a
`Record<HostCallFailure, AIErrorCode>`. Its nine named consumers are the nine A rows of section 2
(`D3-extraction-final.md:78`). The forcing constructs are **renaming the symbol**, `Record` totality over
a closed union, and a source scan. It is the source of the failure-arm shape S2's fold is typed against,
which is why it precedes S2 in section 4. Its honest bound belongs here too: a later `!outcome.answer`
is always false and the type system will not see it, **the boolean-widening trap surviving in one narrow
form**. Fail-closed in all three causes; full treatment in `06-extraction.md`.

### S5 (D12-I1, the derived half only). The conformance seam set is read from the tree, and a gap is a named deferral

The scan derives its seam set as section 2 describes, with the seam-to-entry map as a data file it reads.
**A seam with no entry is a deferred row that must name a ticket, not a silent allowlist**, which is the
only reason it can ship while three seams are red on day one. The mechanism is a source scan; the branded
`SeamProblem` carrier and the required `config` field on every `*Fixtures` interface are
`12-conformance-and-guards.md`'s. The shape is what matters here: **an enumeration read from the tree
cannot be outgrown, and one written in prose already has been.** U1 through U4 are that same idiom
applied on the deadline axis rather than the conformance one.

### What the adversarial review changed about this enumeration

**The inherited count was wrong in both directions, and both errors were the same error.** It
undercounted the guarded set because nobody had looked at the `runExtension` path, and overcounted the
guarded fraction because nobody had looked at the callbacks with no `*TimeoutMs` field. Neither number
had a mechanism holding it to the thing it counted.

**And twice the review caught a mechanism placed where the failure does not pass.** Its fatal finding
against `D12-I3` proved that `prepareImage`'s no-preparer branch returns at `image_prepare.ts:72-82` and
never reaches the admission at `:119`, and its fatal finding against `D12-I5` proved that "resolved at
the route" was a wrap inside `handoff`'s body with nothing deriving it from `routes.ts:93-96`. Both
repairs move the requirement onto something that cannot be skipped, a value that travels and a mount
that must be used. That is S1's derived corpus reached from two other rails, and it is the strongest
evidence here that the shape is right: a deadline enforced in a wrapper somebody remembers to call is
enforced only where they remembered, which is what section 2 measures.

**The bundle-wide reconciliation then changed three more things, and the first was a wrong pointer in a
neighbourhood of right ones.** The `resolveResidencyPosture` row routed the seam at
`10-compliance-erasure.md`, a document that does not mention `residency_gate.ts:93` anywhere.
`COVERAGE.md:94` assigns that anchor to `D1-I4`, whose topic document is `05-egress.md`, and W4 there
names `residency_gate.ts:85`, `:93` and `:134` in its own gap section as the three resolver calls with no
memo and no deadline. The topic reads compliance-flavoured, which is how a pointer like that survives a
read. What makes it worth recording is that the row's neighbours were right: `cost.priceBook` at
`cost_gate.ts:575` routes at `08-cost-quota.md` and `COVERAGE.md` agrees, so nothing in the table's shape
was warning anybody, and the correction is one cell rather than a convention.

**Four more seams were routed at rails that carry nothing for them, and no reading of the wave order
could satisfy the routing.** That is the repair the four-deferral table in section 2 records, and it is
the substantive one: it converts "closed in its own rail" from an assertion into either a named owner or
a named debt. The phrase itself came from `D5`'s known-uncaught row, which used it about two seams whose
rails do carry them, the residency resolver and the classifier. Generalising a two-seam claim to five is
how the four unowned ones acquired the appearance of an owner. The old fix-order row asserting the
generalisation is corrected in section 4.

**And the document under-enumerated the rails it draws from.** The honesty bound said every location it
touches is claimed under D5, D10 and D12, while section 3 had said four rails all along, so the bound was
the wrong half. It touches D3 as well: `reference_gate.ts:193-215` and `field_predicates.ts:114-143` in
the mechanism-A table contain `reference_gate.ts:209` and `field_predicates.ts:125`, which are `D3-I2`'s
two anchors in `COVERAGE.md`. The load-bearing half of the claim is unchanged and was re-verified: no
ledger anchor is claimed by this document, and `build-coverage.mjs`'s `DOMAIN_DOC` assigns it no domain.

## 4. Fix order

There is no single rail's table to distil, so this section carries only the constraints crossing into the
enumeration. The first would otherwise be got wrong by anybody working down from the config surface.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **S1's scan and the race at `injection_gate.ts:56`** | **S3's `classifierTimeoutMs` field** | Shipping the field first produces a knob that is documented, bounded at boot, resolved, and read by nothing: the R4 family this rebuild exists to close, and the pack already contains the shape three times. **A timeout field with no race is worse than no field, because the operator now believes the classifier is bounded.** |
| S4, then S2, then `D12-I1`'s repoint of the harness | Each other, in that order | S4 rewrites the abort, deadline and threw discrimination in the same four blocks the harness is repointed at, and is the source of the failure-arm shape the fold is typed against; repointing first writes the harness against an arm about to be replaced. And repointing at `resolveModelCatalog` while `resolveOrExplain`'s `null` sentinel survives yields an outcome-or-null union, reproducing the exact collision in a new place. |
| S1's required resolver parameter, threaded to its seams | S1's raced-ness scan | The scan is red on the tree until the signal is in scope at both `.priceBook(` sites. The race must also go outside the `try` at `cost_gate.ts:573-585` in that change, or the rejection is caught by the `price_book_error` catch and the mutant spec passes for the wrong reason forever. |
| `D3-I7`'s decision on `paginateDocument`, wire a caller or refuse `config.ai.documents` at boot | `D12-I1`'s repoint of the paginator harness | `D3-I7` landed on an import-graph reachability scan from the declared entry points, and `./testing` is one, so a harness importing `paginateDocument` first makes the module reachable and the scan reads green over a rail with no production caller. |
| Nothing | Reading S1's scan as closing U1 through U4 | The scan makes the omission loud the day it lands, and for `resolveResidencyPosture` that is enough, because W4 in `05-egress.md` closes it in wave 2, eight waves ahead of the scan. For the other four it is not. `authorizeTool` and `tools.resolveTools` sit against a rail that ships in wave 4 carrying no invariant, no anchor and no deadline for them; `retrievalFilter` against one that does not land until wave 12 and has recorded its refusal in writing; `authorizeAIAccess` against no rail at all. **The scan is red on those four in wave 10 and stays red until section 7's decision is taken**, and closing it by exempting them is the allowlist S5 forbids. |

## 5. Acceptance

- **The red-first spec is the scan itself, run against `e861abd`.** It must fail on the current tree and
  name every unguarded row of section 2, seven callbacks across ten await sites. A scan green on its
  first run has been written to the tree instead of to the rule.
- A never-settling price book refuses inside the deadline, with reason `price_book_timeout` and not
  `price_book_error`. A never-settling classifier, with `classifierTimeoutMs: 50` and `onError: 'open'`,
  lets the request proceed inside the deadline with reason `classifier_timeout`. Today it hangs forever.
- Adding a function-typed field to a host-config interface is a red build until it is classified, and
  classifying `AIToolHostDefinition.handler` as synchronous fails on its declared promise return.
- The `HOST_CALLBACKS` table and section 2 agree, after which section 2 is regenerated from the scan
  rather than edited, and each of the three deferred conformance seams names a ticket.
- **In wave 10 the scan's red set is exactly U1 through U4**, each naming a ticket, and no exemption
  entry exists for any of them. A green scan in wave 10 means either the decision in section 7 was taken
  and the four acquired owners, or the corpus was narrowed, and the two must not be confusable: the
  scan reports its corpus size beside its red set for that reason.

## 6. The honesty bound

**This enumeration is derived from the design pass's anchors, and where it is not, it says so.** No scan
was run to produce it, and the count changes the day the tree changes. One exception is recorded rather
than smoothed: the four declaration anchors in the deferral table (`define_config.ts:257`, `:1480`,
`:1482` and `:1576`, each with the interface its member sits on) were read from the tree during the
reconciliation pass, because whether a seam is a member of `AiConfig` itself or of a nested interface is
what decides which rail's scan corpus can reach it, and no design-pass anchor carried that fact. That is
why S1's derived-corpus scan is the real product: **it replaces this table with a set nobody can forget
to update.** Until it exists, read section 2 as the best reading available at `e861abd` and not as a
census. The three arithmetic tensions are left unresolved on purpose, and the identity of the two nines
is an inference this document makes and no source states.

**Racing a seam frees the request, the connection and the liveness handle. It does not stop somebody
else's code from running**, and `host_deadline.ts`'s own docblock says so. S1's raced-ness half, S2's
discarded-arm half and S3's declaration half are each labelled **honest weak mechanisms** by their own
rails, in those words: they make the bug less likely, not unwritable.

**This document claims no ledger locations of its own.** Every location it touches is claimed under D3,
D5, D10 and D12 in `COVERAGE.md`, which is generated and must not be hand-edited; the D3 anchors are
`reference_gate.ts:209` and `field_predicates.ts:125`, inside the two mechanism-A ranges section 2 names.
And the bound binding the whole bundle applies here without exception: **every claim that a guard goes
red, that a call site stops compiling, or that a spec stays green with a defect planted was read from
source during the design pass, and not one was verified by planting the mutant and watching.** Converting
those readings into observations is work item one of `18-verification.md`, and until it is done the
mechanism half of this enumeration is a set of hypotheses with file and line numbers attached.

## 7. Open decisions owned by the user

1. **Do the four mechanism-B seams enter `HOST_CALLBACKS`?** S1's corpus is function-typed fields on
   host-config interfaces, and an extension registered through the provider is not one, so those four sit
   outside the derived set while being genuinely guarded. Recommended: a second derived row keyed on the
   `runExtension` binding at `providers/ai_provider.ts:223`, so "guarded by B" is stated by the scan
   rather than known by a reader.
2. **Does the exempt classification stay synchronous-only?** Recommended yes, per S3: a written-reason
   exemption is a judgement, and the value of the return-type rule is that no judgement exists.
3. **Does the raced-ness half stay a proximity regex?** S1 rates it crude and honest. Recommended: ship
   it with the derived corpus and record the AST form as known-uncaught.
4. **Is the seam table published to hosts?** Recommended not until the scan generates it. A
   hand-maintained table of seams on a docs page is the exact root-cause family `00-foundation.md`
   section 3c records, and this document would become its next stale count.
5. **Do the three deferred conformance seams get suites in this bundle?** Outside the pack's scope and
   uncosted. Recommended: keep them as deferrals with tickets, since a guard honestly and loudly
   incomplete beats an allowlist that is quietly complete.
6. **Who owns the deadline on U1 through U4?** Nobody does today, and the two analyses that could have
   settled it push them at each other instead. Recommended split, on the one structural fact that
   separates the four:
   `authorizeAIAccess` is a member of `AiConfig` itself (`define_config.ts:1576`), which is W4's corpus
   in `05-egress.md`, the rail that already takes the other direct member, `residency` (`:1717`); while
   `retrievalFilter`, `authorizeTool` and `tools.resolveTools` are members of nested interfaces (`:257`,
   `:1482`, `:1480`) that only S1's wider host-config-interface corpus reaches, so they fold into
   `08-cost-quota.md`'s Q6, which is what `17-chat-retrieval.md`'s own open decision 2 recommends for
   `retrievalFilter` unprompted. **The cost is stated rather than hidden:** taking this reverses `D5`'s
   known-uncaught row, which puts them outside `D5`'s location set, and that reversal has to be argued in
   `08-cost-quota.md` and regenerated there, never asserted from this document. Doing nothing is also an
   answer, and its price is four red scan rows in wave 10 carrying tickets and no owner.
