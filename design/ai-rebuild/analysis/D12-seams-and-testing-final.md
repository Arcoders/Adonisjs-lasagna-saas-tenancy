# D12-seams-and-testing (final)

## Headline

The diagnosis is unchanged and the review agreed with it: the package writes its
admission rules twice, and the harness holds the weaker copy. What changed is that every
mechanism I proposed to make the second copy *inexpressible* was enforced by a NAME — a
function-name regex, a magic help-string phrase, a hand-typed guard id, a hand-placed
wrapper — and the reviewer defeated four of them with a rename. The re-mechanisation moves
all four onto the carrier: the harness's problem list becomes a branded `SeamProblem[]`, so
`problems.push('a string I wrote myself')` stops compiling and a new hand-rolled rule has
nowhere to land; the metadata verdict becomes a required, branded field of
`ImagePrepareOutcome`'s success arm, so the no-preparer path the review proved
`admitReturnedImage` never crosses must now produce one; reach becomes a total
`Record<AiRouteOperation, AiRouteReach>` beside the `Record<AiRouteOperation, () => void>`
`routes.ts:107` already has, with the scope's END forced by a `FenceCrossed` brand rather
than by a line somebody chose. Two guards are DELETED outright rather than reworded (the
`check-docs-code.mjs` assignment over a prose sentence it cannot parse, and the
`*Fixtures` docblock-phrase spec), and the biggest single change is one the review is
right that no invariant named: **the five `check*Behavior` signatures now take the
deployment's config as a required field**, because a harness that admits against default
bounds while production admits against configured ones has converted a divergence in rules
into a divergence in numbers.

## Findings ledger

| # | Reviewer finding (short) | Accepted / Rebutted | What changed, or the evidence that refutes it |
|---|---|---|---|
| F1 | D12-I1's negative guard is a function-name regex; a rename, a `const`-arrow or an inline defeats it | **Accepted** | The regex is DELETED. The harness's accumulators become `SeamProblem[]`, a branded type whose only two minting functions are `problemOf(outcome)` (from a production refusal arm) and `harnessProblem(label, text)` (pinned call-site list). `problems.push('…')` is then a type error regardless of what the enclosing function is called, whether it is a `const`-arrow, or whether it was inlined into the caller's body — all three evasions produce a `string` where a `SeamProblem` is required. |
| F2 | The positive half ("every exported `admit*` must be imported by conformance.ts") is red on day one against `admitVisionRequest`, `admitImageBytes`, `admitImageSet`, `admitPreparedImage` | **Accepted, with a correction that changes the design** | Verified: `grep "^export function admit" packages/ai/src` → exactly those four plus `admitModelCatalog:173`; `admitReturnedImage` (`image_prepare.ts:119`) and `admitReturnedPages` (`document_paginate.ts:163`) are bare `function`, so my anchors were right. But **one of the four is not noise**: the review's own MISSED #2 files `admitPreparedImage` as an unmirrored request-path refusal, so the guard would have been a true positive there. The rule is replaced by a DERIVED one — the scan enumerates host seams from `*_CONTRACT_VERSION` exports in `src/types/**` and requires, per seam, a conformance function AND an import of that seam's production entry point — and `admitPreparedImage` is added to the harness (F14). The three unversioned seams it turns red are moved to Known-uncaught with tickets rather than allowlisted silently. |
| F3 | The bounds axis: three of five seams admit against deployment config, no `*Fixtures` carries it, and the invariant promised the five signatures would not change — so `maxPageChars`/`maxDocumentChars`/`maxImageBytes` stay divergent | **Accepted. This is the largest change in the document** | Verified: `admitReturnedPages` refuses on `settings.maxPages`/`maxPageChars`/`maxDocumentChars` (`document_paginate.ts:187-221`), `admitReturnedImage` on `settings.maxImageBytes` (`:131`), and `ImagePreparerFixtures:314-336` / `DocumentPaginatorFixtures:153-170` carry no settings. The promise "the five signatures do not change" is **withdrawn**: each `*Fixtures` gains a REQUIRED `config` field, resolved by the harness through the same `resolveVisionSettings` / `resolveDocumentSettings` production uses. This is a breaking change to a published `/testing` interface and it is the only form under which `ai.md:2393` is true. |
| F4 | Hardwires a regex vocabulary of name suffixes (`Shape\|Return\|Page\|Prepared`) with no named constant | **Accepted** | Gone with F1. Nothing in the replacement keys on a name. |
| F5 | The iff-table spec is unsound: `checkContractCompat` returns `warn` for ABSENT and OLDER, `assertContractCompat` throws only on `fail`, so an unversioned tool-less provider registers fine and the spec goes red on `MockAIProvider` | **Accepted** | Verified at `contract_version.ts:31-33` and `:95-96`. `AIProviderAdmission` is now THREE-level, shaped on core's own `ContractCompatLevel`, not a two-arm `{ok}`. The iff is restated soundly: **`admitAIProvider(p).level === 'fail'` iff `register(p)` throws**. Where the warn arm goes is now specified rather than implied — `checkAIProviderConformance` deliberately drops it and reports only what `register()` refuses, which keeps `[] === registrable` true, and that sentence is written into the docblock. |
| F6 | `check-docs-code.mjs` is assigned a PROSE sentence at `ai.md:2393`; it extracts ` ```ts ` fences and cannot see prose, so the divergence can be planted back and it stays green | **Accepted. Guard DELETED, not reworded** | Verified at `scripts/check-docs-code.mjs:1-31` ("Extracts every ```ts / ```typescript fence…"). No scan is assigned to that sentence. What makes it true is the code (F3 + the repoint); what pins it is the iff-spec. The sentence itself is amended to name its precondition (the fixture carries the deployment's config). |
| F7 | The `.ok` / `=== null` scan is defeated by `const { ok } = outcome`, `outcome['ok']`, `== null`, `!('detail' in outcome)` | **Accepted** | The scan is DELETED. `expectAdmitted` is replaced by `foldOutcome(outcome, { onOk, onRefused })`, both handlers REQUIRED properties of an object literal — a missing `onRefused` is a compile error at the call site. That removes the four existing `if`-with-no-else sites by construction. It does not forbid a future author writing a bare `if`, and D12-I2 now says so in the words "honest weak mechanism". |
| F8 | `expectAdmitted` itself returns `T \| null`, the shape the invariant opens by forbidding | **Rebutted on substance, accepted on presentation — and the design changed anyway** | The statement forbids `T \| null` **where `null` doubles as an error sentinel**. `expectAdmitted`'s `null` was reachable only after a problem had been pushed, and `T` there is a success-arm payload that is never itself `null` (`ImagePrepareOutcome.image`, `DocumentPaginateOutcome`'s pages, `ModelCatalogOutcome.models` — all non-nullable), so the collision the invariant is about could not recur inside it. That said, "the same shape appears in the fix" is a fair thing to have to explain twice, and the cheaper answer is not to have it: `foldOutcome` returns the fold's own result and has no `null` at all, which also discharges F7. The rebuttal is why `foldOutcome` exists rather than a defended `expectAdmitted`. |
| F9 | **Fatal**: `admitReturnedImage` is not the choke — `prepareImage`'s no-preparer branch returns at `image_prepare.ts:71-81` and never reaches `:119` | **Accepted** | Verified line by line: `if (preparer === undefined) { … return { ok: true, image: {…}, preparedByHost: false } }` at `:72-82`. My sentence "the check is inside the one admission every prepared image passes through — including the no-preparer path" was false about its own mechanism. The verdict moves onto the CARRIER: `ImagePrepareOutcome`'s `ok: true` arm gains a required `metadata: MetadataVerdict`, so BOTH return sites must obtain one or the function does not compile. |
| F10 | The version that WOULD cover the no-preparer path refuses every EXIF-bearing phone JPEG — a bigger break than Open Decision #1 disclosed | **Accepted** | And the material to avoid it was already in the tree, which I missed: `preparedByHost` (`image_prepare.ts:47`) exists precisely to record "sent unrotated and unstripped". The posture is now a total `Record<MetadataState, …>` read against `preparedByHost`: `'present'` on a HOST-PREPARED image is a contract violation and is refused; `'present'` on the no-preparer path is recorded, counted and shipped, because a deployment with no preparer has made no stripping claim and the package cannot strip for it. No phone upload starts failing. |
| F11 | The compile-error claim is defeated by a config-extensible signature table: `settings.signatures` is `readonly AIImageSignature[]` with `mediaType: string` | **Accepted** | Verified at `image_gate.ts:14-17` ("The signature table is config-extensible rather than a closed constant, because image formats arrive on the market's schedule") and `resolveVisionSettings:112,140`. The totality claim is moved off FORMATS, where it is impossible, onto STATES, where it is not: `Record<(typeof AI_IMAGE_METADATA_STATES)[number], …>`. Format totality survives only over the builtins — `Record<(typeof BUILTIN_AI_IMAGE_MEDIA_TYPES)[number], MetadataReader>` — and a host-declared AVIF resolves to `'undecidable'` by lookup miss, which is the honest answer. The proposed `check-ai-*` dispatch scan is DELETED; the Record replaces it. |
| F12 | Hardwiring in the other direction (closes an open vocabulary); and the new PNG/WebP walkers need a second bound the mechanism does not name | **Accepted** | The open vocabulary stays open (F11). The second bound is named: `AI_IMAGE_METADATA_MAX_CHUNKS`, beside `AI_IMAGE_METADATA_SCAN_MAX_BYTES`, both with `MAX_` companions asserted by `assertBoundedInteger` — a chunk walk over hostile bytes needs a count ceiling as well as an offset ceiling, and the byte ceiling alone would let a file of ten thousand zero-length chunks spin. |
| F13 | The inert-guard anchor is mis-traced: `checkMetadataStripped` reads `prepared.bytes`, never `SAMPLE` at `behavior_image_preparer_conformance.spec.ts:42` | **Accepted** | Verified. `goodPreparer()` RETURNS `png(1024, 768)` at **`:51`**, and the EXIF test at `:122-134` passes `sample: SAMPLE` (a PNG) yet goes red because the preparer returns a JPEG. The causal anchor is `:51` and the `preparerReturning` call sites, not `:43`. Corrected everywhere it appears; the conclusion (the suite's default preparer returns a format its own metadata check cannot decide) is unchanged. |
| F14 | MISSED #2: `admitPreparedImage` (`image_gate.ts:362-382`, called at `ai_extract_controller.ts:1196` on BOTH branches) refuses `below_min_resolution` and nothing in `conformance.ts` runs it | **Accepted** | Verified: it takes only `{width, height, settings}` and never sees bytes. It is added to `checkImagePreparerBehavior`, which the settings-carrying fixture (F3) now makes possible, and it becomes the consumption point for the metadata verdict (D12-I3): its options gain a required `metadata: MetadataVerdict`, so a caller cannot reach the resolution floor without having obtained a verdict from the minting module. |
| F15 | MISSED #3: `register()` emits `guard.ai_streaming_capability` from inside the check D12-I1 wants to extract; the mechanism says "byte-identical" and does not say which way | **Accepted** | Specified. `admitAIProvider` is pure and emits nothing; its refusal arm carries `reason: AIProviderRefusal`, a closed union, and `register()` maps it through a total `Record<AIProviderRefusal, GuardEmission \| null>` — `'streaming_absent'` → `guard.ai_streaming_capability`, `'tools_before_v2'` → `null` (which is what `assertShape:76-79` already documents as deliberate). The predicate is not re-read in `register()`, so no second copy appears. |
| F16 | D12-I4 contradicts itself: it forbids byte comparison because "an OCR-backed text paginator is not reproducible either", then compares `page.text` | **Accepted; the sentence is DELETED** | It was doing work it cannot support, and deleting it is the stronger of the review's two options. The distinction it was papering over: a rasteriser's BYTES legitimately vary run to run (encoder timestamps) while the PAGE is the same, so byte identity false-fails an honest paginator; OCR text varying run to run on identical input bytes is not a legitimate variation, it is exactly the nondeterminism that makes "page 3" meaningless, which is the property the check names. So `page.text` is compared in full, with no acknowledgement flag, and the fail posture stands. |
| F17 | The `*Fixtures` docblock-phrase spec is red on day one on `DocumentPaginatorFixtures` and its first effect is to make somebody type a sentence | **Accepted; the spec is DELETED** | Verified: `:155-169` carries neither "the anti-inert half" nor "a green gate over an unread file". It was an R11 docblock guard and I rated it the weakest mechanism in the document; the right response to that rating is deletion, not shipping it. The fixture-adequacy property is now carried where it is decidable (the required `config` field of F3, and the existing runtime `expectPages >= 2`), and the residue is a Known-uncaught row. |
| F18 | **Fatal**: "resolved at the route" is not what D12-I5 implements — it is a hand-wrapped controller body; nothing fails if a future anonymous mount lacks it | **Accepted for the second-route half; REBUTTED for the steps-5/6/7 half** | Accepted: verified that the wrap was inside `handoff`'s body (`:306-360`) with nothing deriving it from `routes.ts:93-96`. Fixed by moving the wrap to the mount — `mountUnauthenticated(...)` is the sole caller of `runAnonymouslyReachable`, a `Record<AiRouteOperation, AiRouteReach>` sits beside the `Record<AiRouteOperation, () => void>` already at `routes.ts:107`, and `check-ai-anonymous-route-scoped.mjs` refuses any `router.post(`/`router.get(` in `src/routes.ts` outside the `router.group(` callback that does not go through it. **Rebutted**: "a guard added at step 5, 6 or 7 does not inherit" is not a defect, it is the design. Step 4 is `claimToken` (`ai_companion_controller.ts:356`), one atomic delete that succeeds only for a caller holding a token this package minted and has not yet burned; the file calls it "the fence" at `:297`. A guard past it is not anonymously floodable and SHOULD broadcast — suppressing it would cost alerting fidelity for nothing. What was fair in the objection is that the scope's END was a line I chose, so the rebuttal is mechanised rather than argued: `runAnonymouslyReachable(prologue, rest)` requires `prologue` to return a `FenceCrossed`, a branded value minted only by `crossFence()` (the sole wrapper of `store.claimToken`), so the scope cannot end anywhere but at the burn. |
| F19 | D12-I5 argues against the per-call-site `dispatch: false` opt-out and then necessarily becomes its first consumer | **Accepted; the argument is rewritten** | Confirmed: `grep -rn "dispatch: false" packages/ai/src packages/core/src` → **0 hits** (control: `emitAiGuardEvent` in `ai_companion_controller.ts` → 6). The objection was never to the TRANSPORT being per-call-site — the kernel honours the flag at `guard_audit.ts:309` and that is the only wire available. It was to the DECISION being per-call-site. I5 keeps the kernel flag as its transport and moves the decision to the mount; the "Already ships" row is reworded to say so instead of presenting the flag as a rejected alternative. |
| F20 | `grep -rln "AsyncLocalStorage" packages/core/src` returns 7 files, not the 4 the table prints | **Accepted** | Verified: `tenancy.ts`, `commands/tenant_exec.ts`, `middleware/rate_limit_middleware.ts`, `middleware/track_metrics_middleware.ts`, `models/scoping.ts`, `services/plugin_execution_scope.ts`, `services/tenant_log_context.ts`. Seven. Corrected; it strengthens the "do not invent a scoping mechanism" row rather than weakening it. |
| F21 | The `"ABSENT when"` literal is a load-bearing magic phrase with no named constant, and "omitted when" / "not emitted if" escape it silently — R11 promoted to a guard | **Accepted; the phrase scan is DELETED** | Verified: `FAMILY_HELP` (the real name; my analysis called it `AI_METRIC_HELP`) is `Readonly<Record<string, string>>` at `ai_metric_counters.ts:291`, plain prose at `:322-323`. Replaced by a required field: each entry becomes `{ readonly help: string; readonly absence: MetricAbsenceMeaning }`. A family added without stating what its absence means does not compile. No phrase is parsed. |
| F22 | `AiMetricSources` is not a published interface, so the "breaking" row and Open Decision #2 weigh a cost that does not exist | **Accepted** | Verified: `packages/ai/package.json` exports are `.`, `./provider`, `./routes`, `./tools`, `./jobs`, `./commands`, `./testing` — no `./isthmus`; `grep "metric\|isthmus\|AiMetricSources" src/index.ts` → **0 hits**, control `AIImageSignature` at `:65` and `AI_CONTRACT_VERSION` at `:181` in the same file. One consumer (`providers/ai_provider.ts:141,849`). D12-I6 is re-costed as an internal one-caller change; Open Decision #2 is withdrawn. |
| F23 | D12-I7 names the panel's objection and then adopts the remedy it rules out: `scoreExtraction` is published on `/testing` and would throw on a benign shared cross-schema `comparisons` map | **Accepted** | Verified `scoreExtraction` is exported from `src/testing/index.ts`, and `EvalExpectation` carries its own `schema` name (`eval_score.ts:51-65`). The refusal is narrowed to keys inside THIS schema's namespace: a key whose first path segment matches the first segment of some declared leaf but which matches no leaf is a **mis-key** and throws (this catches the panel's corrected trigger — `lines[0].total` against the declared `lines[].total` share the root `lines`, and so does a typo like `lines[].totl`); a key sharing no root segment with any leaf is **foreign** and is recorded on `EvalDocumentScore.foreignComparisons`, not thrown. The shared-map population keeps working and stops being traceless. |
| F24 | MISSED #1: no invariant names the configuration axis at all | **Accepted** | Same change as F3, recorded here because it is the review's framing rather than a per-invariant one: the correct statement of the defect is that the harness and production disagree about the RULES *and* about the NUMBERS, and only the rules half was designed. |
| F25 | MISSED #4: no fix-order row against D3-I2, the invariant D12-I2 takes a type from and which rewrites the same four blocks | **Accepted** | Added as the first row of the fix-order table. Checked against `D3-extraction-final.md:74-84`: D3-I2 landed on `runHostCallback<T>(parent, timeoutMs, label, work): Promise<HostCallOutcome<T>>` and lists `document_paginate.ts:122-143`, `image_prepare.ts:84-99`, `structured_output.ts:264-285`, `services/model_catalog.ts:126-142` among its nine named consumers — the same four blocks D12-I1 repoints. `HostCallOutcome<T>`'s failure arm is `{ok:false; cause; detail}`, which satisfies `foldOutcome`'s constraint unchanged. |
| F26 | MISSED #5: `behavior_model_catalog_conformance.spec.ts` has 9 tests, not 8 | **Accepted** | Verified: `test(` at `:56, :65, :74, :78, :92, :104, :119, :135, :145` — nine. The conclusion is unaffected: none hands the resolver a resolved `null`, and `:119` returns two admissible catalogs, the one shape the `if (secondAdmitted.ok)` arm handles. |
| F27 | Coverage-quality: `:367`/`:451` are covered nominally by a mechanism whose stated property could not be sustained | **Accepted** | Both rows now rest on the carrier field and the state-Record (F9/F11), and the coverage notes say what is and is not decidable per format rather than claiming totality. |
| F28 | Coverage-quality: `:44`/`:582` are covered by the refactor and uncovered by the guard | **Accepted** | Restated exactly that way in the coverage table, with the durability half now resting on the `SeamProblem` brand (a type error) rather than on a name scan. |

**Not a finding, recorded for accuracy**: the review found no false "Already ships" claims across the eight rows it checked, and confirmed the eleven-copies arithmetic (4 in `conformance.ts`, 7 in `validate_config.ts`) by reading `:795-813` and `:1570-1587` rather than trusting the grep. The "45-entry registry" figure in the pack is stale; the real count is 51 and the ~30 warn guards figure is right.

## Invariants

### D12-I1: Every problem a conformance helper reports is minted by a production admission or by a named escape hatch, and the helper admits against the deployment's own bounds

- **Statement**: (a) `src/testing/conformance.ts` accumulates `SeamProblem[]`, never `string[]`.
  `SeamProblem` is a branded object type declared in a new
  `packages/ai/src/testing/seam_problem.ts` with a non-exported `unique symbol`; the only
  two functions that return one are `problemOf(label, outcome)`, which takes a production
  refusal arm, and `harnessProblem(label, text)`, whose call sites are a pinned list.
  Each exported `check*Behavior` maps to `string[]` at its return, so the published
  signature's element type is unchanged. (b) Each `*Fixtures` interface gains a REQUIRED
  `config` field carrying the deployment's own block (`AIVisionConfig | undefined`,
  `AIDocumentsConfig | undefined`, `AIModelsConfig`, `ExtractSettings`), which the harness
  resolves through the same `resolveVisionSettings` / `resolveDocumentSettings` /
  `resolveModelCatalogSettings` production uses. (c) The seam entry points the harness
  calls are `prepareImage`, `admitPreparedImage`, `paginateDocument`, `resolveModelCatalog`,
  `admitAIProvider` and `admitParserReturn`. `checkPageShape`, `checkPreparedShape`,
  `checkMetadataStripped` and the four version hand-rolls are DELETED.
- **Altitude argument**: Unchanged and confirmed by the review: eleven implementations of
  one contract-version rule, and the seam that skipped it is the one the registry fails a
  deploy on. What the review added is that collapsing the RULES while leaving the NUMBERS
  divergent produces a harness that is green against defaults and a request path that
  refuses against `maxPageChars: 2000`. Fixing that per-seam would be three more patches of
  the class being closed, so the fixture carries config once, for all five.
- **Mechanism** (**a branded / nominal type** on the carrier, plus **a field required at
  construction**, plus **a source scan in `npm run check`**):
  - `SeamProblem` = `{ readonly label: string; readonly message: string; readonly [problemBrand]: true }`,
    `problemBrand` a `unique symbol` NOT exported from the package. `problemOf` accepts
    `{ readonly ok: false; readonly detail: string }` — satisfied unchanged by
    `ImagePrepareOutcome`, `DocumentPaginateOutcome`, `ModelCatalogOutcome`,
    `AIImageAdmission`, and by D3-I2's `HostCallOutcome`'s failure arm.
  - `admitAIProvider(provider): AIProviderAdmission` in
    `packages/ai/src/services/ai_provider_registry.ts`, where
    `AIProviderAdmission = { level: 'ok' } | { level: 'warn'; message: string } | { level: 'fail'; reason: AIProviderRefusal; message: string }`
    — three-level, shaped on core's own `ContractCompatLevel` (`contract_version.ts:24`),
    not a two-arm `{ok}`. Pure: it emits nothing. `register()` consumes it through
    `Record<AIProviderRefusal, AiGuardId | null>` (`'streaming_absent'` →
    `guard.ai_streaming_capability`, `'tools_before_v2'` → `null`, `'contract_newer'` →
    `null`), then throws. Registration behaviour is byte-identical and the predicate is not
    re-read.
  - `admitParserReturn(input, returned): ParserReturnOutcome` in
    `packages/ai/src/gateway/structured_output.ts`, consumed at `:271-278` and by the
    harness. Rule: a returned object with zero own keys where `input` carried keys, or one
    that drops EVERY top-level key of `input`, is `answer_erased`. Deliberately not deep
    equality, which `types/output_parser.ts:54-56` permits a parser to break. The
    production caller already holds `input` (it is `safe` at `:267`), so the rule is
    computable on the request path and not only in the harness.
  - `admitReturnedImage` (`image_prepare.ts:119`) and `admitReturnedPages`
    (`document_paginate.ts:163`) are exported; both are bare `function` today.
  - `scripts/check-ai-conformance-mints-problems.mjs`, with `--self-test`. Three rules:
    (i) **derived, not enumerated** — the seam set is read from `src/types/**` by scanning
    for `*_CONTRACT_VERSION = ` exports, and each seam must have a `check*Conformance`
    function AND `src/testing/conformance.ts` must import that seam's production entry
    point (the seam→entry map is a data file the scan reads, and a seam with no entry is a
    DEFERRED row that must name a ticket, not a silent allowlist);
    (ii) the `harnessProblem(` call sites in `src/testing/conformance.ts` must equal a
    pinned list of labels — adding one is red until somebody edits the list;
    (iii) `packages/ai/src/testing/seam_problem.ts` is the only module declaring
    `problemBrand`.
- **Why the pattern becomes inexpressible**: A second copy of an admission rule in the
  harness cannot REACH THE OUTPUT. Every accumulator is `SeamProblem[]`; a `string` literal
  is not assignable to `SeamProblem`, and no call site can construct one because the brand
  symbol is not exported. So the reviewer's three evasions all fail identically: renaming
  `checkPageShape` to `verifyPageLayout` still needs a `SeamProblem` to return; a
  `const`-arrow still needs one; inlining the eight lines into
  `checkDocumentPaginatorBehavior`'s body puts the `push` directly against the typed array.
  The only two doors are a production refusal arm and a counted escape hatch. **Honest
  limit, restated because the review sharpened it**: this makes DIVERGENCE inexpressible,
  not INADEQUACY. A brand forces a shape, never a behaviour — nothing here forces
  `admitParserReturn`'s rule to be strong enough, and if it is weak both halves are equally
  weak. Second honest limit: the fixture now carries a config block, but nothing proves it
  is the block the host actually deploys. That is a Known-uncaught row, not a claim.
- **Fail posture**: Fail-closed and unchanged on the request path — `register()` still
  throws, `prepareImage` still refuses. The harness stays fail-loud (a problem string,
  never a throw), because a host asserts `problems.length === 0`. One behaviour change in
  the helper, disclosed: it gains production's deadline behaviour along with its rules, so a
  slow fixture becomes a `resolver_timeout` problem rather than a hang.
- **Mutant test**: POSITIVE (1) `{ name: 'acme', capabilities: { streaming: true, tools: true }, verifyConfig, stream }` with `contractVersion` absent — an unversioned provider is what an author who never read the version rule ships, and `assertShape`'s `contractVersion ?? 0` fails it. New spec `behavior_provider_conformance_matches_registration.spec.ts` asserts over a table that `admitAIProvider(p).level === 'fail'` **iff** `register(p)` throws, and includes `MockAIProvider` (which is `warn`-level unversioned or versioned-equal, and must be on the non-throwing side) as the anti-inert half. Today `behavior_provider_registry.spec.ts:37-55` tests the two sides in separate groups over separate inputs. (2) A paginator returning a page of 2500 characters against a fixture whose `config.documents.maxPageChars` is 2000: the harness must report `paginator_exceeded_bound`; against the DEFAULT it would not, which is the F3 defect. (3) A parser returning `{}` for a non-empty `fixtures.valid`: a problem in the harness AND a refusal in `runHostParser`. (4) Re-inline `checkPageShape` as a `const`-arrow inside `checkDocumentPaginatorBehavior`: it fails to typecheck on the `SeamProblem[]` push; delete the `import { paginateDocument }` line instead and `check-ai-conformance-mints-problems` goes red on rule (i). NULL: rename the local `problems` to `found` throughout `conformance.ts`, reflow `admitAIProvider`'s parameter list across four lines, and add a docblock containing the words `checkPageShape` and `harnessProblem` in an unrelated module — neither the typecheck nor the scan may react (a comment is not a call site, and rule (ii) counts call expressions).
- **Guard**: `scripts/check-ai-conformance-mints-problems.mjs` in `npm run check` with
  `--self-test`, plus the iff-table spec, plus the bounds spec above. **DELETED**: the
  function-name regex, and the `check-docs-code.mjs` assignment over `ai.md:2393`.
- **Additive or breaking**: **Breaking** at the published `/testing` surface — every
  `*Fixtures` interface gains a required `config` field, so every host's conformance spec
  needs one line added. Additive at the return types (still `string[]`). Two internal
  functions become exported. The break is the point: there is no version of "anything it
  accepts here is accepted there" that a fixture without the deployment's bounds can make
  true.
- **Closes**: packages/ai/src/testing/conformance.ts:44, packages/ai/src/testing/conformance.ts:582

### D12-I2: A seam call's outcome is folded through one function that requires both arms; no sentinel doubles as an error

- **Statement**: `resolveOrExplain`, `prepareOrExplain` and `paginateOrExplain` are DELETED.
  The harness obtains outcomes from D12-I1's entry points and consumes each through
  `foldOutcome(outcome, { onOk, onRefused })`, where `onOk` and `onRefused` are both
  REQUIRED properties of the handler object. There is no unwrap that can return a bare
  value and no `T | null` anywhere in the file.
- **Altitude argument**: #100 and #75/#98 are one sentence at two levels — an outcome
  collapsed to a sentinel, and an outcome's failing arm dropped — and the file already had
  the helper written correctly twice (`prepareOrExplain:382-404`, `paginateOrExplain:284-311`
  both push before returning `null`) and wrong once. Three copies of one helper, the third
  written from memory, is R12; patching the third leaves the generator running. Deleting all
  three is the only form that cannot reopen.
- **Mechanism** (**a field required at construction**, plus deletion):
  `foldOutcome<T, R>(outcome: { readonly ok: true } & T | { readonly ok: false; readonly detail: string }, handlers: { readonly onOk: (value) => R; readonly onRefused: (problem: SeamProblem) => R }): R` in
  `packages/ai/src/testing/seam_problem.ts`. Both handlers required; `onRefused` receives
  an already-minted `SeamProblem`, so the refusal path cannot be silently empty. The four
  existing sites become folds. `resolveModelCatalog` returns
  `Promise<ModelCatalogOutcome>`, which is never `null`, so `if (first === null)` has
  nothing left to compare and a resolver that ANSWERS `null` reaches `admitModelCatalog`,
  which refuses it at `model_catalog.ts:174`.
- **Why the pattern becomes inexpressible**: The sentinel half is a genuine compile error —
  there is no `T | null` to collide with, and the panel's mitigation (`resolve` is typed
  `Promise<ModelCatalog>`) is irrelevant either way because the repo's own spec bypasses it
  with `as never` at `behavior_model_catalog_conformance.spec.ts:96` and `row?.catalog ?? null`
  type-checks whenever the Lucid column is `any`. The discarded-arm half is an **honest weak
  mechanism** and I am using those words: nothing in TypeScript forbids a future
  `if (o.ok) { … }` with no else. What it buys is that the four existing sites are removed
  by a compile error rather than by discipline; that the CORRECT form is now shorter than
  the incorrect one, because `foldOutcome` is one expression and the `if`/`else` is four
  lines; and that the reviewer's four one-line evasions of the deleted scan
  (`const { ok } = outcome`, `outcome['ok']`, `== null`, `!('detail' in outcome)`) are no
  longer evasions of anything, because the scan they evaded is gone and the thing they would
  have to produce — a `SeamProblem` — they still cannot produce.
- **Fail posture**: Fail-closed. Every fold either yields a value or has recorded a problem,
  so `problems.length === 0` can no longer coexist with "we never looked".
- **Mutant test**: POSITIVE (1) a signal-HONOURING resolver that answers `null` — the
  panel's corrected example, because the filed one ignores `signal` and fails
  `checkCatalogAbortHonored` (`:762-777`) for an unrelated reason.
  `behavior_model_catalog_conformance.spec.ts` gains "a resolver that answers null is
  refused here exactly as the router refuses it". (2) A resolver answering an admissible
  catalog then an inadmissible one: "a second answer the router would refuse is reported,
  naming the second call". Both red today; all NINE existing tests in that file stay green
  with both defects planted (`test(` at `:56, :65, :74, :78, :92, :104, :119, :135, :145`).
  (3) Restore `resolveOrExplain` returning `Promise<unknown>`: the `foldOutcome` call fails
  to typecheck on the missing `detail`. NULL: rename the fold's `outcome` parameter to
  `result` at all four sites and reflow the handler object literal onto one line — the
  typecheck must stay green and no spec may change.
- **Guard**: the two specs above. **DELETED**: the `.ok` / `=== null` source scan, which
  the review defeated with four one-line evasions and which I am not replacing, because a
  scan that four one-liners defeat is worse than an honest absence.
- **Additive or breaking**: Additive. Internal helpers only; the exported
  `checkModelCatalogBehavior` signature is unchanged (its fixture gains F3's `config`, which
  is D12-I1's break, not this one's).
- **Closes**: packages/ai/src/testing/conformance.ts:706, packages/ai/src/testing/conformance.ts:726

### D12-I3: The metadata verdict rides on the image, is minted by one reader, and `undecidable` is never `stripped`

- **Statement**: `ImagePrepareOutcome`'s `ok: true` arm gains a REQUIRED
  `metadata: MetadataVerdict`. `MetadataVerdict` is a branded value —
  `{ readonly state: MetadataState; readonly [verdictBrand]: true }` with
  `MetadataState = 'stripped' | 'present' | 'undecidable'` and `verdictBrand` a non-exported
  `unique symbol` in `image_gate.ts` — minted only by
  `readImageMetadataVerdict(bytes, mediaType)`. `admitPreparedImage`'s options gain a
  required `metadata: MetadataVerdict`. The posture is a total
  `Record<MetadataState, (preparedByHost: boolean) => MetadataDecision>`:
  `'present'` + `preparedByHost` → refuse (`preparer_returned_metadata`);
  `'present'` + no preparer → record, count, ship;
  `'undecidable'` → count, ship, and say so in `tenant:doctor`;
  `'stripped'` → ship.
- **Altitude argument**: #96 and #97 are two independent holes in one check, and both are
  instances of a third fact neither states: **there is no metadata control in production at
  all**. Control grep, re-run: `grep -rn "Exif\|EXIF" packages/ai/src` → eight hits, of which
  `conformance.ts:451` is the only executable one (control that the search reaches the
  region: `grep -c "Uint8Array" packages/ai/src/gateway/image_gate.ts` → 17). Patching the
  harness in two places leaves the actual leak path — a host who never calls the helper —
  unguarded. The review's fatal correction is that my mechanism put the fix on a function the
  leaking path does not cross; the answer is to put it on the thing that TRAVELS.
- **Mechanism** (**a branded / nominal type** on the carrier, plus **a field required at
  construction**, plus `Record<(typeof CLOSED_ARRAY)[number], V>` twice):
  - `readImageMetadataVerdict` in `packages/ai/src/gateway/image_gate.ts`, beside
    `matchImageSignature` and `readImageDimensions`. It dispatches through
    `Record<(typeof BUILTIN_AI_IMAGE_MEDIA_TYPES)[number], MetadataReader>`, a total record
    over a new closed `as const` array of the four builtin media types — so adding a builtin
    signature without a reader is a compile error. A media type NOT in that record (a
    host-declared AVIF from `config.ai.vision.signatures`) is a lookup miss and yields
    `'undecidable'`, which is the honest answer and is what the config-extensible table
    (`image_gate.ts:14-17`) requires.
  - Readers: JPEG reuses the existing marker-chain walk (`jpegDimensions:448-477`) to find
    APP1 rather than raw-scanning 64KB, which is both stronger and cheaper. PNG and WebP
    chunk iteration is NEW CODE and I say so — `pngDimensions:432-435` reads IHDR at a fixed
    offset and `webpDimensions:490-511` reads one fourcc at offset 12, so there is no walker
    to reuse; the review's correction of my honesty-bound hedge is accepted. GIF is
    `'undecidable'`.
  - Bounds: `AI_IMAGE_METADATA_SCAN_MAX_BYTES` (today the bare `65_536` at
    `conformance.ts:453`) AND `AI_IMAGE_METADATA_MAX_CHUNKS`, both in `constants.ts` with
    `MAX_` companions asserted by `assertBoundedInteger`.
  - `guard.ai_image_metadata_present` through the four-step act (`AI_GUARD_REGISTRY` literal,
    emission before the refuse, recipe in `TRIP_MATRIX`, `no_silent_ai_guard.spec.ts` green),
    plus `AI_IMAGE_METADATA_UNVERIFIED_METRIC` for the `'undecidable'` arm. A `DoctorCheck`
    beside `services/ai_audit_check.ts:25` reports how many images shipped unverified.
- **Why the pattern becomes inexpressible**: Both `prepareImage` return sites must produce a
  `MetadataVerdict` or the function does not compile — including the no-preparer branch at
  `:81`, which is the branch the review proved `admitReturnedImage` never crosses. No call
  site can forge one, because the brand symbol is not exported, so `metadata: { state: 'stripped' }`
  written by hand at the extract controller does not type-check. And `admitPreparedImage`
  cannot be reached without one, so the verdict is consumed and not merely carried — which
  matters, because a brand forces a shape and never a behaviour. The three-state Record
  makes "I did not look" and "I looked and it was clean" different values, which is the
  precise defect in #97. **Honest limits, three.** (1) The totality is over STATES, not over
  FORMATS: a host-declared format is `'undecidable'` at RUNTIME, not a compile error, and no
  scan can decide otherwise over a `string` a host supplies at boot. (2) This makes the
  SILENCE impossible, not the leak: a no-preparer deployment still ships whatever the phone
  wrote; what changes is that a counter climbs and `tenant:doctor` says so. (3) The reader
  can be wrong — a brand does not force `readImageMetadataVerdict` to have parsed correctly.
- **Fail posture**: Fail-closed only where a claim was made. A HOST-PREPARED image carrying
  metadata is a preparer violating its own contract and is refused. A no-preparer image is
  recorded and shipped, because the deployment made no stripping claim and the package
  cannot strip for it — **refusing there would fail every EXIF-bearing phone JPEG, which is
  the exact upload `image_prepare.ts:52-61` documents as the reason that path exists.** That
  is the review's undisclosed break, and it is now disclosed and designed out rather than
  accepted. `'undecidable'` is counted and shipped in both populations.
- **Mutant test**: POSITIVE (a) a preparer returning a PNG carrying an `eXIf` chunk:
  `behavior_image_preparer_conformance.spec.ts` gains "a PNG that kept its metadata is
  caught, not passed", and a new
  `tests/@guarantees/security/unit/security_image_metadata_refused.spec.ts` asserts
  `prepareImage` returns `{ ok: false, reason: 'preparer_returned_metadata' }`. (b) A
  preparer that strips the sample and keeps EXIF on the rotated output — the exact #96 shape.
  (c) The no-preparer path with an EXIF JPEG must return `ok: true` with
  `metadata.state === 'present'` and must NOT refuse; this is the anti-over-fire half and it
  goes red if somebody makes the posture uniform. (d) Add a fifth entry to
  `BUILTIN_AI_IMAGE_SIGNATURES` without a reader: the `Record` fails to typecheck. NULL:
  rename `bytes` to `buffer` inside `readImageMetadataVerdict`, reflow the posture Record
  across more lines, and add a comment containing the word `Exif` to `image_prepare.ts` —
  no spec and no typecheck may react. **Inert-guard note, anchor CORRECTED**:
  `behavior_image_preparer_conformance.spec.ts:136` is a genuine anti-inert half for the
  JPEG arm; what makes the other seven tests inert is that `goodPreparer()` RETURNS a PNG at
  **`:51`** (and most `preparerReturning` calls do too), NOT that `SAMPLE` at `:43` is a PNG
  — `checkMetadataStripped` reads `prepared.bytes` and never touches the sample. The EXIF
  test at `:122-134` passes `sample: SAMPLE` and still goes red, which proves the input is
  irrelevant. A plan item written from my original anchor would have changed the wrong line.
- **Guard**: the four-step guard act for `guard.ai_image_metadata_present`; the two
  compiler-checked Records; the specs above. **DELETED**: the proposed `check-ai-*` scan
  asserting every `BUILTIN_AI_IMAGE_SIGNATURES` member appears in the dispatch — the
  `Record<(typeof BUILTIN_AI_IMAGE_MEDIA_TYPES)[number], MetadataReader>` does it at compile
  time, and the scan was blind to the host-extensible half anyway.
- **Additive or breaking**: **Breaking** for a deployment whose HOST PREPARER keeps
  metadata: those requests start being refused, which is the point (a counter does not stop
  GPS coordinates reaching a vendor, and a host that installed a preparer has claimed to
  strip). Additive for every no-preparer deployment. `AIImageRejectReason` is an open union
  (`image_gate.ts:82`, `(string & {})`), so the new member reaches a host's `default` branch
  rather than breaking their switch. Internally breaking for `ImagePrepareOutcome` and
  `admitPreparedImage` (both internal; three call sites).
- **Closes**: packages/ai/src/testing/conformance.ts:367, packages/ai/src/testing/conformance.ts:451

### D12-I4: The determinism check compares the answer, not its type tag

- **Statement**: `samePageShapes` is replaced by `samePages(left, right)`, which switches
  exhaustively on the `DocumentPage` union and compares `page.text` for `'text'` pages and
  `(kind, bytes.length, mediaType)` for `'image'` pages, in sequence.
- **Altitude argument**: One filed location, and the panel is right that the check is not
  wholly inert — a differing page COUNT still fails at `:280` and a mixed document is
  covered by the kind sequence. The accurate statement is that for a homogeneous document
  (a text-extracted or rasterised PDF: the normal case) it degrades to a page-count
  comparison while the problem string it emits at `:220-223` asserts order. The content is
  already in hand at `:219`, so comparing the values is not a new capability.
- **Mechanism** (**a total function**, honestly rated): `samePages` in
  `packages/ai/src/testing/conformance.ts`, exhaustive over the two-member `DocumentPage`
  union with no `default:` arm, so a third page kind is a compile error rather than a
  silently equal pair. The docblock at `:182-185` is amended: "Order cannot be verified from
  here without knowing the content" confuses knowing the CORRECT order (impossible) with
  detecting that two runs DISAGREE (trivial from the returned values).
- **Why the pattern becomes inexpressible**: **Honest weak mechanism, and the weakest in
  this document.** The exhaustive switch makes a NEW page kind impossible to forget; it does
  not make a future author writing a shallower comparison impossible, and no construct in
  the catalogue can decide "this comparison is strong enough". What it buys is that the
  predicate now reads the fields the contract declares, so a paginator returning the same
  five text pages in a different order produces a different `page.text` at index 0 and
  fails. **Image bytes are deliberately NOT compared**: rasterisers are not bit-reproducible
  (encoder timestamps, antialiasing), so byte identity false-fails an honest paginator whose
  PAGES are identical. **The OCR justification is DELETED**, per the review: if OCR text
  varies run to run on identical input bytes, that is not a legitimate variation, it is
  precisely the nondeterminism that makes "page 3" meaningless — which is the property this
  check names. Byte-level variation of an image encoding and semantic variation of extracted
  text are not the same thing and the sentence conflated them.
- **Fail posture**: Fail-loud in the harness. A paginator whose two runs disagree produces a
  problem; there is no arm where disagreement is tolerated and no acknowledgement flag,
  because there is nothing a host could acknowledge that would make a nondeterministic
  paginator usable.
- **Mutant test**: POSITIVE — a paginator returning `[A,B,C,D,E]` then `[B,A,C,D,E]`, all
  `kind: 'text'`. A NEW `tests/@guarantees/behavior/unit/behavior_document_paginator_conformance.spec.ts`
  asserts that run produces a problem; restoring `samePageShapes` makes it green. Control,
  re-verified: `grep -rln "checkDocumentPaginatorBehavior" packages/ai/tests` returns
  **nothing**, while the same grep for `checkModelCatalogBehavior`,
  `checkImagePreparerBehavior` and `checkOutputParserBehavior` each returns one file — so
  #73 is not sitting behind an inert guard, it is sitting behind NO guard, and the file has
  to be written before the mutant means anything. Anti-inert half: a rasteriser returning
  the same five image pages twice with byte-identical LENGTHS but different bytes must
  PASS. NULL: rename `left`/`right` to `first`/`second` and reflow the switch — the new spec
  must stay green.
- **Guard**: the new spec. **NONE at the `npm run check` level, deliberately**: a scan
  cannot decide "this comparison is strong enough", and I will not ship one that pretends
  to. **DELETED**: the `*Fixtures` docblock-phrase architectural spec — it was red on day
  one against `DocumentPaginatorFixtures:155-169` (which carries neither "the anti-inert
  half" nor "a green gate over an unread file"), its first effect would have been to make
  somebody type a sentence, and an R11 docblock guard I already rated the weakest mechanism
  here should be deleted rather than shipped.
- **Additive or breaking**: Additive to the signature; behaviour-breaking for a host whose
  paginator is genuinely nondeterministic, which is the defect being surfaced.
- **Closes**: packages/ai/src/testing/conformance.ts:281

### D12-I5: Reach is declared at the mount, the scope ends at the fence by construction, and the count-only set is derived from a drive

- **Statement**: `packages/ai/src/routes.ts` gains
  `AI_ROUTE_REACH: Record<AiRouteOperation, AiRouteReach>` beside the
  `Record<AiRouteOperation, () => void>` it already has at `:107`, and
  `mountUnauthenticated(router, path, handler)` becomes the only way to register a route
  outside the authenticated `router.group(` callback. It is the sole caller of
  `runAnonymouslyReachable(prologue, rest)` in
  `packages/ai/src/isthmus/ai_guard_audit.ts`, whose `prologue` must return a
  `FenceCrossed` — a branded value minted only by `crossFence()`, the sole wrapper of
  `store.claimToken`. `emitAiGuardEvent` ORs `insideAnonymousReach()` into the existing
  `emitOptions.dispatch === false` path. `TripRecipe` in
  `security_ai_guard_emission_matrix.spec.ts` gains a REQUIRED `reach` field.
- **Altitude argument**: The panel gave three corrections converging on one point, and all
  three reject the filed one-line fix: `guard.ai_rate_limited` also fires on authenticated
  chat/extract routes where a trip names a tenant and is worth broadcasting, so
  `dispatchPolicy: 'count-only'` on `ai_guard_registry.ts:220` would be wrong in the other
  direction. **Reach is a property of the mount**, and that is the only formulation under
  which both emissions of one guard id are correct. The review's fatal correction is that my
  first mechanism claimed the mount and delivered a hand-wrapped controller body.
- **Mechanism** (`Record<(typeof CLOSED)[number], V>`, plus **a branded / nominal type**,
  plus **a source scan in `npm run check`**):
  - `AI_ROUTE_REACH: Record<AiRouteOperation, AiRouteReach>` where
    `AiRouteReach = 'authenticated' | 'anonymous_prologue'`. An operation added to
    `AI_ROUTE_OPERATIONS` is already a compile error at the `mount` record (`routes.ts:102-107`
    documents exactly this: "a name added to AI_ROUTE_OPERATIONS with no mount site here does
    not compile"); it becomes a compile error at a second record too. In-repo precedent, four
    lines from the code being edited.
  - `runAnonymouslyReachable<T>(prologue: () => Promise<FenceCrossed>, rest: (f: FenceCrossed) => Promise<T>): Promise<T>`,
    `AsyncLocalStorage`-backed, modelled on `packages/core/src/services/plugin_execution_scope.ts:34`
    — one of **seven** files in `packages/core/src` using the pattern (`tenancy.ts`,
    `commands/tenant_exec.ts`, `middleware/rate_limit_middleware.ts`,
    `middleware/track_metrics_middleware.ts`, `models/scoping.ts`, `plugin_execution_scope.ts`,
    `services/tenant_log_context.ts`; the "4 files" in my first draft was wrong). The scope
    covers `prologue` and ends when it resolves.
  - `scripts/check-ai-anonymous-route-scoped.mjs`, with `--self-test`: every
    `router.post(` / `router.get(` / `router.put(` call in `src/routes.ts` lexically outside
    the `router.group(` callback must be the `handler` argument of `mountUnauthenticated`,
    and `runAnonymouslyReachable` has exactly one caller.
  - `TripRecipe.reach` required at construction inside the already-total
    `TRIP_MATRIX: Record<AiGuardId, TripRecipe>` (`security_ai_guard_emission_matrix.spec.ts:562`).
  - The drive spec asserts the observed anonymous-prologue guard set is a SUBSET of the
    declared one, replacing the hand-named assertion at `:1472`.
- **Why the pattern becomes inexpressible**: A second anonymous route cannot be mounted
  without the scope — the scan refuses it — and a guard added anywhere inside the prologue
  inherits it whether or not anybody classified it. A guard id added to the registry cannot
  reach the matrix without a `reach` declaration. And the scope cannot end at a
  hand-chosen line: `prologue` must RETURN a `FenceCrossed`, and the only thing that mints
  one is `crossFence()`, the sole wrapper of `claimToken` — which `ai_companion_controller.ts:297`
  already calls "the fence". **Rebuttal, mechanised**: the review says "a guard added at step
  5, 6 or 7 does not inherit" is a defect. It is the design. `claimToken` (`:356`) is one
  atomic delete that succeeds only for a caller presenting a token this package minted and
  has not burned, so a post-fence guard is not floodable by an unauthenticated attacker and
  SHOULD broadcast; suppressing it would cost alerting fidelity for nothing. What was fair
  in the objection is that the boundary was a judgement, and the brand turns it into a type.
  **Honest limits, two.** (1) The scope is ambient state; the mitigation is monotonicity —
  it can only ever suppress a broadcast, never enable one, so a mis-scoped region is a loss
  of alerting fidelity and never a starvation vector. (2) The derived spec enumerates from a
  DRIVE, so its completeness is the drive's branch coverage, not static reachability. A
  static scan cannot decide this and I do not claim one can.
- **Fail posture**: Fail-safe on the observability rail, and note what is NOT at stake:
  `guard_audit.ts:284-302` bumps `guarded`, `rejected` and the per-tenant metric sink BEFORE
  the dispatch limiter at `:307-309`, and a suppressed dispatch is counted as
  `dropped{warn rate_limited}` at `:312-313`. Every trip is recorded either way. Severity
  **medium**, per all three lenses: the starved window is `warn` (~30 AI guards, satellite-local
  — `grep -c "severity: 'warn'"` → 30, `'high'` → 18, `'critical'` → 3), not the "sixteen
  high guards" the docblock at `ai_guard_registry.ts:55-62` quotes for the token guard.
- **Mutant test**: POSITIVE (1) remove `mountUnauthenticated` from `routes.ts:93` and mount
  `handoff` bare: `check-ai-anonymous-route-scoped` goes red. (2) New
  `tests/@guarantees/security/unit/security_anonymous_route_never_broadcasts.spec.ts` drives
  `AiCompanionController.handoff` with a syntactically valid bogus token and one fixed
  session id, `ISTHMUS_BUDGETS.warn * 3` times, **with `config.ai.rateLimit` configured** —
  without it `DISABLED_AI_RATE_LIMITER` (`ai_rate_limiter.ts:147-150`) returns at `:101` and
  emits nothing, which is the panel's precondition (a) — then asserts a co-severity warn
  guard still dispatches. (3) Have `crossFence` return a plain boolean: the `prologue`
  signature fails to typecheck. (4) Add a guard id to `AI_GUARD_REGISTRY` without a
  `TRIP_MATRIX` entry: already a compile error; without a `reach` on the entry: a new one.
  NULL: rename `prologue` to `beforeFence`, reflow `AI_ROUTE_REACH` across more lines, and
  add a comment containing `router.post(` inside the group callback — neither the scan nor
  the typecheck may react (the scan matches call expressions, not comment text).
  **Inert guard found**: `security_ai_guard_emission_matrix.spec.ts:1472-1503` is green today
  with #72/#95 present, because it floods `guard.ai_companion_token_invalid` BY NAME and
  asserts `captured.length === 0`; with `guard.ai_rate_limited` left broadcast-by-default
  that assertion is untouched. Its own comment at `:1475-1479` diagnoses exactly this failure
  one level up ("A guard that takes its boundary from the constant it is testing is not a
  guard") and then takes its boundary from a hand-typed guard id, which is the same failure
  one level out.
- **Guard**: `check-ai-anonymous-route-scoped.mjs` in `npm run check`, the two compiler-checked
  Records, the drive spec with the subset assertion. The existing four-step guard act is
  untouched.
- **Additive or breaking**: Additive. No published type changes; `dispatchPolicy` keeps its
  meaning and its one entry (`:835`). **Argument corrected**: this invariant is the first
  consumer of the kernel's `dispatch: false` flag (`guard_audit.ts:172`, honoured at `:309`,
  today **0 call sites** across `packages/ai/src` and `packages/core/src`, control:
  `emitAiGuardEvent` in `ai_companion_controller.ts` → 6). That is fine and was confusingly
  presented before: the objection is to the DECISION being per-call-site, never to the
  transport, and the kernel flag is the only transport there is.
- **Closes**: packages/ai/src/isthmus/ai_guard_registry.ts:220

### D12-I6: A metric family declares what its absence means, and the replication reader has three states

- **Statement**: `AiMetricSources.replication` becomes `() => AiReplicationReading` where
  `AiReplicationReading = { state: 'not_configured' } | { state: 'unmeasured'; reason: 'never_read' | 'read_failed' } | { state: 'measured'; worstLag: number; laggingTenants: number }`
  — cluster 9's three-state vocabulary verbatim, so the compliance control
  (`ai_compliance_controls.ts:141`), the downgrade rule (`:149`) and this family read one
  carrier. `ai_audit_replication_lag_seq` is emitted only for `'measured'`, preserving the
  documented meaning of its absence; a NEW gauge `ai_audit_replication_measured{reason=…}`
  is emitted for every state except `'not_configured'`. And `FAMILY_HELP`'s entries become
  `{ readonly help: string; readonly absence: MetricAbsenceMeaning }`, `absence` required at
  construction.
- **Altitude argument**: The metric arm of cluster 9's four-defect root ("'is the audit
  trail replicated off-site?' was never given a carrier, so every reader signals it by the
  ABSENCE of a lag number — and absence also means 'the read failed'"). Naming the type here
  the same as the compliance domain names it is the point; three readers patched separately
  produce three readers that still cannot say "I don't know". `readCircuits` (`:523`) has an
  identical shape and is NOT a defect, precisely because `ai_provider_circuits`'s help text
  assigns no meaning to absence — which is the distinction the `absence` field encodes.
- **Mechanism** (**a field required at construction**, plus a total switch, plus wiring):
  `AiReplicationReading` at `ai_metric_counters.ts:393`; `readReplication:510-521` becomes a
  total switch with no `default:` arm. The producer at
  `packages/ai/providers/ai_provider.ts:820-852` already holds both discriminants it
  discards — `replicator.configured` (`:826`) is `'not_configured'`, the `.catch` at
  `:838-842` is `'read_failed'` — so the seam change is a wiring change, not new
  information. `AI_AUDIT_REPLICATION_MEASURED_METRIC` is a named constant in `constants.ts`.
  `MetricAbsenceMeaning = 'unwired_only' | 'no_meaning' | 'not_applicable'`, required on
  every `FAMILY_HELP` entry.
- **Why the pattern becomes inexpressible**: `return undefined` for a failed read stops
  compiling — the reader's return type has no `undefined`, and the three states have to be
  discriminated at one switch. The collapse the finding describes (reader-absent / falsy
  sample / non-finite values / threw, all onto one output) is four `return undefined`s that
  each become a named state. A family added to `FAMILY_HELP` without saying what its absence
  means does not compile, and **no phrase is parsed**: the review is right that
  `"ABSENT when"` as a scan trigger is R11 promoted to a guard, silently escaped by
  "omitted when" or "not emitted if", and that scan is DELETED. **Honest weak mechanism for
  the general half, in those words**: the `absence` field forces a future family author to
  WRITE the meaning; it does not force their reader's return type to match what they wrote.
  What it buys is that the two facts are adjacent and typed, so a reviewer comparing them is
  comparing two declarations rather than a declaration against a prose sentence four hundred
  lines away. The specific instance IS forced: `readReplication`'s total switch is a compile
  error away from a fourth state. **Second honest limit**: an operator can still fail to
  alert on the new gauge; what changes is that `absent(ai_audit_replication_lag_seq)` becomes
  decidable — paired with `ai_audit_replication_measured == 0` it means "wired and blind",
  and with the gauge itself absent it means "nothing wired", where today those two are the
  same observation.
- **Fail posture**: Fail-open on the scrape, deliberately and unchanged: a throwing reader
  still costs only its own family and never the endpoint. That decision is right and is
  already pinned by `behavior_ai_metric_families.spec.ts:173` ("a throwing circuit reader
  costs only its own families"). What changes is that the failure has a name on the wire
  instead of being silence.
- **Mutant test**: POSITIVE — wire a `replication` reader that always throws on a deployment
  where `replicator.configured === true`. `behavior_ai_metric_families.spec.ts` gains "a
  replication destination that has never answered is reported as unmeasured, not as unwired",
  asserting `ai_audit_replication_measured{reason="read_failed"} == 1` and
  `ai_audit_replication_lag_seq` absent. Anti-inert half: a deployment with
  `replicator.configured === false` must emit NEITHER family. Add a fourth member to
  `AiReplicationReading`: the switch fails to typecheck. Add a family to `FAMILY_HELP`
  without `absence`: fails to typecheck. NULL: reword the `help` string of
  `ai_audit_replication_lag_seq` from "ABSENT when" to "omitted when" — nothing may react,
  which is the whole point of deleting the phrase scan. There is **no inert guard to report
  because there is no guard at all**: control, `grep -c "replication" packages/ai/tests/@guarantees/behavior/unit/behavior_ai_metric_families.spec.ts`
  → 0, against 20 `test(` hits in the same file. `replication` is the one `AiMetricSources`
  member with no spec.
- **Guard**: the two specs above plus the compiler-checked `absence` field. **DELETED**: the
  `"ABSENT when"` literal-string rule in `ai_metric_families_documented.spec.ts`.
- **Additive or breaking**: **Internal, one caller.** The "breaking" framing in my first
  design and Open Decision #2 both rested on a false premise, which the review caught:
  `AiMetricSources` is NOT published (`packages/ai/package.json` exports carry no
  `./isthmus`; `grep "metric\|isthmus\|AiMetricSources" src/index.ts` → 0 hits, control:
  `AIImageSignature` at `:65`, `AI_CONTRACT_VERSION` at `:181`), and the only consumer is
  `providers/ai_provider.ts:141,849`. There is no host that wired its own reader. Open
  Decision #2 is withdrawn. Only the panel-surviving half of #102 is closed: the cold-start
  empty scrape (`ai_provider.ts:816-819`) is an explicitly reasoned, self-healing trade all
  three lenses said to drop — after this change it becomes `'unmeasured'/'never_read'` rather
  than silence, which is a bonus, not the goal.
- **Closes**: packages/ai/src/isthmus/ai_metric_counters.ts:514

### D12-I7: A comparison override is resolved once, and a key is either applied, refused as mis-keyed, or reported as foreign

- **Statement**: `scoreExtraction` stops reading `comparisons[leaf.path] ?? 'exact'` inline.
  `resolveComparisons(schema, comparisons): { byLeaf: ReadonlyMap<string, EvalComparison>; misKeyed: readonly string[]; foreign: readonly string[] }`
  is the only reader and runs against `extractSchemaLeaves(input.schema)` and
  `schema.exactFields` in ONE pass. `scoreExtraction` throws the same `TypeError` shape as
  `eval_score.ts:184` when `misKeyed.length > 0`, and carries `foreign` out on
  `EvalDocumentScore.foreignComparisons` alongside the applied comparison per field.
- **Altitude argument**: `:182` and `:195` are the two ends of one loop. The validation pass
  at `:182-190` already walks every entry of `expected.comparisons`, already has
  `schema.exactFields` in hand, and rejects exactly one mis-declaration; the leaf set it
  needs for the neighbouring one is constructed one line below at `:193`. Two locations, one
  missing argument to one existing loop. Filing them as two patches would produce a
  validation pass that checks two of the three ways an override can be wrong.
- **Mechanism** (**a total function**, honestly rated): `resolveComparisons` in
  `packages/ai/src/testing/eval_score.ts`. The three-way split is decidable: a key is
  `byLeaf` when it equals a declared leaf path; **mis-keyed** when its first path segment
  (up to the first `.` or `[`) equals the first segment of some declared leaf but the whole
  key matches none; **foreign** otherwise. The review's load-bearing premise checks out —
  `x-exact` is only accepted on `type: 'string'` nodes (`extract_schema.ts:176-186`),
  `collectPaths` (`extract_audit.ts:132-135`) pushes exactly the leaves, and
  `compileExtractSchema` THROWS past `MAX_AI_EXTRACT_SCHEMA_DEPTH` (`:164-169`) rather than
  truncating, so `exactFields` is a subset of the leaves and one pass suffices.
- **Why the pattern becomes inexpressible**: The silent drop is unspellable because there is
  no `??` left: every key of `comparisons` lands in exactly one of three buckets, and two of
  them are fields of the return the one caller must read. **Honest weak mechanism**, in
  those words: this is a total function, not a type-level impossibility — a future author
  could still write `const { byLeaf } = resolveComparisons(…)`. What makes that hard is that
  it is a destructure a reviewer sees, rather than an absence nobody can see.
- **Fail posture**: Fail-closed for a mis-key, report-and-continue for a foreign key. **This
  is the change the review forced.** `scoreExtraction` is a published export
  (`src/testing/index.ts`), and `EvalExpectation` is per-document with its own `schema`
  name (`eval_score.ts:51-65`), so a host holding one shared `comparisons` map across sibling
  schemas is benign today and scores correctly today. Throwing on it — which my first design
  did, while quoting the objection that rules it out and calling "export the function" a
  mitigation — is a required rewrite of that host's harness, not an escape hatch. The
  namespace split refuses exactly the population that is wrong (a key aimed at THIS schema
  that hits nothing) and traces the population that is merely unused.
- **Mutant test**: POSITIVE (1) `comparisons: { 'lines[0].total': 'normalized' }` against a
  schema whose leaf is the index-free `lines[].total` — the panel's corrected trigger, and it
  is mis-keyed because it shares the root `lines`. `behavior_eval_score.spec.ts` gains "an
  override addressed at no declared leaf of this schema is refused, exactly as one
  contradicting an x-exact mark is", beside the existing `:219` and `:227`, both of which
  stay green with the defect planted (which is why it shipped). (2) A typo `lines[].totl`:
  same refusal. (3) ANTI-INERT, and the review's population: `comparisons: { 'supplier.name': 'normalized' }`
  against a schema with no `supplier` root must NOT throw, must score identically to today,
  and must appear in `foreignComparisons`. The FILED scenario (a renamed schema field) does
  not reproduce as a silent wrong score — `occurrences()` walks the new leaf's steps over the
  old-shaped `expected.value`, so every occurrence is `spurious`/`absent` and the rename
  fails loudly. NULL: rename the loop variable `path` to `key` and reflow the returned object
  literal — no spec may change.
- **Guard**: the specs above. **NONE at `npm run check` level**: this is a pure function on a
  non-gating tier and a scan would add nothing a spec does not.
- **Additive or breaking**: Additive to the module's exports and to `EvalDocumentScore`
  (a new field on a returned interface; breaking only for code CONSTRUCTING one, of which
  there is none outside tests). Behaviour-breaking only for a corpus carrying an override
  aimed at this schema that matches no leaf, which is a corpus producing a wrong score
  today. Severity stays **low** on both locations: the blast radius is the opt-in,
  non-gating evals tier (`REQUIRE_EVAL_SET`), so the output is a misleading report rather
  than a production behaviour — though it can push a family below its `floors.json` bar
  (`eval_corpus.ts:90-101`) and make the tier red for a reason the report does not name.
- **Closes**: packages/ai/src/testing/eval_score.ts:182, packages/ai/src/testing/eval_score.ts:195

## Fix-order constraints

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **D3-I2** (`runHostCallback` / `HostCallOutcome`, and the removal of `composeDeadlineSignal`/`raceDeadline` from `host_deadline.ts`) | D12-I1 and D12-I2 | The row the review found missing. D3-I2 (`D3-extraction-final.md:74-84`) rewrites the caller-abort/deadline/threw discrimination in `image_prepare.ts:84-99`, `document_paginate.ts:122-143`, `structured_output.ts:264-285` and `model_catalog.ts:126-142` — the same four blocks D12-I1 repoints the harness at, and the source of the `{ok:false; cause; detail}` shape `foldOutcome` and `problemOf` are typed against. Repointing first means writing the harness against a failure arm that is about to be replaced, then rewriting every fold. Land D3-I2, then D12-I2, then D12-I1. |
| **D3-I7's decision on `paginateDocument`** (wire a request-path caller, or refuse `config.ai.documents` at boot) | D12-I1's repointing of the paginator harness | Cluster 14 names this rail orphaned (`grep -rn "paginateDocument" packages/ai/src` → 1 hit, its own definition; control: the same grep for `prepareImage` → 3 hits with a real consumer at `ai_extract_controller.ts:117`). D3-I7(a) landed on an IMPORT-GRAPH reachability scan walking from the package's declared entry points — and `./testing` IS a declared entry point, so if the harness imports `paginateDocument` first, `document_paginate.ts` becomes reachable and the scan reads green over a rail with no production caller. **Corollary, load-bearing and restated against what D3 actually landed on**: either D3-I7's WIRE-or-REFUSE lands first, or `check-ai-config-reachable.mjs` must exclude `src/testing/index.ts` from its entry-point set. Ordering it first is the cheaper of the two and needs no carve-out. |
| **D12-I2** (the fold, and the deletion of the three `*OrExplain` helpers) | D12-I1's repointing of the catalog harness | Repointing at `resolveModelCatalog` while `resolveOrExplain`'s `null` sentinel survives gives `ModelCatalogOutcome \| null` and reproduces the exact collision in a new place. The two land together, with the fold written first. |
| **D12-I1** (the structural repoint AND the settings-carrying fixtures) | D12-I3 (the metadata posture) | I3 puts the verdict on `ImagePrepareOutcome` and changes request-path behaviour. Doing it before the harness calls production means writing the three-state verdict twice, once in each copy — the defect being closed. The settings half is part of this prerequisite and not a follow-up: I3's posture reads `preparedByHost`, which only the production outcome carries, so a harness still calling `preparer.prepare` raw cannot see it at all. |
| **D12-I5** (reach declared at the mount) | The `companion.handoffPerMinute` wiring and the bucket-key fix (#118/#132/#119, cluster 2) | Cluster 2's own words: `guard.ai_rate_limited` is *currently latent* because the configured limit is never enforced. Wiring the limit is what makes the guard start firing from anonymous traffic and starts the starvation. I5 is a strict reduction in broadcast and is safe to land alone, so it must land **first or in the same change**, never after. |
| **Cluster 9's #1006** (a real `offsiteReplication` input at `ai_compliance_controls.ts:141`) | The compliance CONSUMER of D12-I6's three-state | Cluster 9: while `offsiteReplication` is a literal `false`, every attestation already says "no confirmed copy" and the `:149` downgrade argues about a verdict decided at `:141`. The METRIC arm of I6 is independent and may land first; the shared `AiReplicationReading` carrier is introduced once, by whoever goes first, under cluster 9's name. |

## Location coverage

| Location (file:line) | Invariant | Note |
|---|---|---|
| packages/ai/src/isthmus/ai_guard_registry.ts:220 | D12-I5 | Severity **medium**, not high: the starved window is `warn` (30 guards — `grep -c "severity: 'warn'"` → 30 — satellite-local), and counters plus the per-tenant metric bridge sit ahead of the limiter (`guard_audit.ts:284-302`), with the drop itself counted at `:312-313`. Reach is now declared at the mount and the scope's end is forced by the `FenceCrossed` brand. **Uncovered**: the drive-derived subset assertion's completeness is bounded by the drive's branch coverage, not by static reachability — a guard on a prologue branch the drive never takes is unobserved. |
| packages/ai/src/isthmus/ai_metric_counters.ts:514 | D12-I6 | Re-costed as an internal, one-caller change: `AiMetricSources` is not on any published export. The cold-start empty scrape (`ai_provider.ts:816-819`) is dropped as an explicitly reasoned, self-healing trade, per all three lenses. The `absence` field forces a written meaning for future families; it does not force their reader to match it, and that half is named as an honest weak mechanism. |
| packages/ai/src/testing/conformance.ts:44 | D12-I1 | Severity **low**, per two lenses: fail-closed and loud (`register()` throws at boot naming the exact fix). Covered in substance by `admitAIProvider` and in durability by the `SeamProblem` brand rather than the deleted name regex. The iff is restated soundly against `fail`-level only, because `checkContractCompat` returns `warn` for absent and older versions and `register()` accepts both. |
| packages/ai/src/testing/conformance.ts:281 | D12-I4 | The weakest invariant here and rated as such: an exhaustive switch plus a value comparison, with no `npm run check` guard because a scan cannot decide "strong enough". The OCR justification is deleted. Image pages are compared by `(kind, bytes.length, mediaType)` and NOT by bytes, because rasterisers are not bit-reproducible. **Uncovered**: nothing forces a future author to keep the comparison deep. |
| packages/ai/src/testing/conformance.ts:367 | D12-I3 | Covered by the required `metadata` field on `ImagePrepareOutcome`'s success arm, which BOTH `prepareImage` return sites must produce — including the no-preparer branch at `:81` that `admitReturnedImage` never reaches. The no-preparer path records and ships rather than refusing, so no phone upload breaks. |
| packages/ai/src/testing/conformance.ts:451 | D12-I3 | Totality is over STATES (`Record<MetadataState, …>`), not over formats. Builtin formats are total (`Record<(typeof BUILTIN_AI_IMAGE_MEDIA_TYPES)[number], MetadataReader>`, a compile error if a builtin signature is added without a reader); GIF is `'undecidable'` and a host-declared format from `config.ai.vision.signatures` is `'undecidable'` at runtime by lookup miss. PNG and WebP chunk walkers are new code, not a reuse. |
| packages/ai/src/testing/conformance.ts:582 | D12-I1 | The rule is deliberately the WEAK one all three lenses converged on (answer erased / every top-level key dropped), not deep equality, which `types/output_parser.ts:54-56` explicitly permits a parser to break. `runHostParser` already holds the input (`safe`, `:267`), so the rule is a production rule and not a harness-only one. **Uncovered**: a parser that silently MISTRANSLATES the answer is caught by nothing, in the harness or in production, and I have no decidable proposal for it. |
| packages/ai/src/testing/conformance.ts:706 | D12-I2 | Fully covered: after the repoint there is no `T \| null` for a `null` answer to collide with, and a resolver answering `null` reaches `admitModelCatalog`, which refuses it at `model_catalog.ts:174`. |
| packages/ai/src/testing/conformance.ts:726 | D12-I2 | Covered for the four existing sites by a compile error (`foldOutcome` requires both handlers). **Honest weak** for the future: nothing in TypeScript forbids an `if` with no `else`, and the scan that pretended to forbid it is deleted rather than reworded, because four one-line evasions defeated it. |
| packages/ai/src/testing/eval_score.ts:182 | D12-I7 | Refusal is narrowed to keys inside this schema's root namespace; a foreign key from a shared cross-schema map is reported on `EvalDocumentScore.foreignComparisons` and does not throw. That is the review's remedy, adopted in place of the hard throw my first design took while quoting the objection against it. |
| packages/ai/src/testing/eval_score.ts:195 | D12-I7 | Same invariant, other end of the same loop. The `?? 'exact'` fallback is gone; every key lands in exactly one of three buckets, two of which the one caller must read. |

## Known-uncaught

| Location or pattern | Why no mechanism closes it today | What would |
|---|---|---|
| A host parser that MISTRANSLATES the answer — key-preserving, type-correct, semantically wrong (`conformance.ts:582`) | `types/output_parser.ts:54-56` explicitly permits a parser to coerce, restructure and add derived fields, so no predicate over (input, output) can separate a legitimate transform from a wrong one. Deep equality false-fails the permitted population. | Nothing decidable. A golden-corpus round-trip on the evals tier would sample it; it cannot gate. `caughtBy: {kind:'none'}` — ticket. |
| A host runs the conformance suite against a `config` block that is not the one it deploys (D12-I1(b)) | The fixture now carries config, which closes the defaults-vs-configured divergence, but nothing relates the object passed to the harness to the object the app boots with. A unit spec has no app. | An integration-tier helper that reads the booted `config.ai` out of the container and feeds it to the suite, shipped alongside the unit form. Costed but not designed here. `caughtBy: {kind:'none'}` — ticket. |
| The three unversioned host seams with no conformance suite: `FIELD_PREDICATE_CONTRACT_VERSION`, `REFERENCE_RESOLVER_CONTRACT_VERSION`, `EXTRACT_REVIEW_CONTRACT_VERSION` | D12-I1's derived scan enumerates seams from `*_CONTRACT_VERSION` exports in `src/types/**` (seven) and finds five suites, so these three are red on day one. They are DEFERRED rows in the scan's data file, each naming a ticket — not a silent allowlist. | Writing the three suites. Outside this pack's scope and not costed. This is the one place the guard is honestly incomplete on the day it ships, and it is incomplete loudly. |
| A future `if (outcome.ok) { … }` with no `else` in `src/testing/conformance.ts` | Named an honest weak mechanism in D12-I2. Nothing in TypeScript forbids it, and the source scan that claimed to was defeated by `const { ok } = outcome`, `outcome['ok']`, `== null` and `!('detail' in outcome)`. | Nothing available. The four existing instances are removed by a compile error; a fifth would have to be caught in review. |
| A future author writing a shallower `samePages` (D12-I4) | A scan cannot decide "this comparison is strong enough", and I will not ship one that pretends to. | Nothing available. The exhaustive switch closes only the new-page-kind half. |
| The `absence` declaration on a future `FAMILY_HELP` entry not matching its reader's return type (D12-I6) | The field forces the meaning to be WRITTEN; relating a prose-free enum member to a reader's union arity is not expressible in the type system without a per-family generic the module does not have. | A mapped type over `FAMILY_HELP` that constrains each family's reader signature by its `absence` member. Buildable; not costed here, and it would be the strong form of this invariant's general half. |
| GIF metadata, and any host-declared format from `config.ai.vision.signatures` (D12-I3) | `'undecidable'` at runtime by construction. The signature table is deliberately open (`image_gate.ts:14-17`) and a `Record` cannot be total over a `string` a host supplies at boot. | Nothing, and nothing should: the invariant makes the state visible, counted and acknowledgeable rather than making it read as `'stripped'`. That is the whole delivered property for these formats. |
| A drive-derived reach classification missing a guard on a prologue branch the drive never takes (D12-I5) | The subset assertion's completeness is the drive's branch coverage. Static reachability from a route to a guard emission crosses a dynamic `import()` and a container-resolved rate limiter. | Nothing static. Widening the drive is the only lever, and its coverage is a number rather than a proof. |

## Honesty bound

I read every file I cite in `packages/ai/src` and every spec I name, and I re-ran every
control grep in this document against HEAD `e861abd`. **I ran no test suite, no build, no
typecheck and no lint**, so every "this fails to compile" and "this spec stays green with the
defect planted" is read from the source, not from a planted mutant executed. That matters most
for the three claims doing the heaviest lifting: that `SeamProblem[]` makes a string push a
type error, that a required `metadata` field makes both `prepareImage` return sites fail to
compile without a verdict, and that `foldOutcome`'s required `onRefused` is a call-site error
when omitted. All three are standard TypeScript and I am confident in them; none is executed.

Four specific reads on the record. First, I verified the review's fatal D12-I3 finding line by
line (`image_prepare.ts:72-82` returns before `:119`) and it is correct; my original sentence
was false about its own mechanism and the invariant is rebuilt rather than patched. Second, I
verified the review's correction of my inert-guard anchor: `goodPreparer()` returns a PNG at
`behavior_image_preparer_conformance.spec.ts:51`, not `SAMPLE` at `:43`, and a plan item
written from my anchor would have changed the wrong line. Third, my claim that
`checkMetadataStripped` is the only EXIF-detecting code in the satellite still rests on one
grep over `packages/ai/src` with a control; I did not search `packages/core` or the host-facing
stubs, so a metadata control living in the kernel would falsify it. Fourth, the
`FenceCrossed` brand in D12-I5 requires `crossFence()` to wrap `store.claimToken`, whose
current return is a plain `boolean` (`ai_companion_controller.ts:356`); I read the call site and
the surrounding block but not `AiCompanionStore`'s full interface, so the cost of that wrapper
is inferred from one call site.

Two things I corrected in my own evidence after the review pointed at them and I re-ran the
count: `AsyncLocalStorage` appears in **seven** files under `packages/core/src`, not four, and
`behavior_model_catalog_conformance.spec.ts` has **nine** tests, not eight. Neither changes a
conclusion; both would have propagated into a plan. The constant I called `AI_METRIC_HELP`
throughout the first design is actually `FAMILY_HELP` (`ai_metric_counters.ts:291`), and the
paginator settings resolver is `resolveDocumentSettings`, not `resolveDocumentPaginateSettings`
as the review wrote — the second slip is the reviewer's and does not affect their finding.

Finally, I read `D3-extraction-final.md`'s D3-I2 and D3-I7 in full because two fix-order rows
depend on what D3 actually landed on rather than on what my first design assumed. D3-I2's
`HostCallOutcome<T>` failure arm carries `{cause, detail}`, which satisfies `foldOutcome`'s and
`problemOf`'s constraint unchanged, and D3-I7(a) landed on an import-graph reachability scan
rather than the identifier scan its first design proposed — which is why the `src/testing/**`
corollary had to be restated as an entry-point exclusion rather than a consumption exclusion. I
did not read D1, D2, D4, D5 or D6, so the "named identically by D2, D3 and D4" claim on the
guard-registry "Already ships" row remains checked only against D3.
