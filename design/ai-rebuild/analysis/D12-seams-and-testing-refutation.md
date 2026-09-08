# D12-seams-and-testing — adversarial review

## Verdict summary

The diagnosis survives almost intact and the "Already ships" ledger is, unusually,
accurate — every anchor I spot-checked resolved and the eleven-copies count of the
contract-version rule is real (4 in `conformance.ts`, 7 in `validate_config.ts`, both
verified). What does not survive is the load-bearing mechanical claim of the document's
worst invariant: **D12-I3 puts the metadata verdict in `admitReturnedImage`, which the
no-preparer path never calls** (`image_prepare.ts:71-81` returns before it), so the
invariant's own sentence "the check is inside the one admission every prepared image
passes through — including the no-preparer path" is false as mechanised, and the version
of it that would be true refuses every EXIF-bearing phone JPEG on a deployment with no
preparer — a request-path break the Open-decisions section does not put to the user. Two
further structural objections cut across the headline: the harness cannot call
`prepareImage`/`paginateDocument` without fabricating the `settings` object the fixture
interfaces do not carry and the invariant promises not to change, so D12-I1 converts a
divergence in *rules* into a divergence in *bounds* and does not close the character-bound
hole it claims to close for free; and D12-I6's stated breaking change is not a breaking
change at all — `AiMetricSources` is not on any published export.

## Per-invariant findings

### D12-I1: A host seam's answer is judged by exactly one function, and the conformance helper is a caller of it rather than a second implementation

- **Inexpressibility holds**: **NO**, three ways.

  **(a) The negative half of the guard is a function-name regex.** The rule is
  "`src/testing/conformance.ts` may declare no local function matching
  `/^function (check|admit)[A-Za-z]*(Shape|Return|Page|Prepared)/`". Rename
  `checkPageShape` to `verifyPageLayout`; or write `const checkPageShape = (page, i) => …`
  (the anchor `^function ` does not match a const-arrow); or inline the eight lines into
  `checkDocumentPaginatorBehavior`'s body, where there is no declaration to match at all.
  The claim "the harness has no predicates left" is enforced by a name, not by a shape.
  This is the existence-check inert form applied to the guard itself.

  **(b) The positive half is red on day one and will need exactly the allowlist the
  document criticises.** "Every exported `admit*` in `packages/ai/src` must be imported by
  `src/testing/conformance.ts`" — there are already four exported `admit*` functions that
  have no business in a conformance helper: `admitVisionRequest` (`image_gate.ts:196`),
  `admitImageBytes` (`:294`), `admitImageSet` (`:332`), `admitPreparedImage` (`:362`).
  Control grep: `grep -rn "export function admit" packages/ai/src` → those four plus
  `admitModelCatalog` (`model_catalog.ts:173`); the two the invariant wants exported are
  bare `function` at exactly the cited `image_prepare.ts:119` and `document_paginate.ts:163`,
  so those anchors are right. The rule as written cannot ship without an allowlist over the
  very symbols it polices.

  **(c) The bounds axis, which is the real bypass.** Three of the five production entry
  points admit against *deployment configuration*, not against fixed rules:
  `admitReturnedImage` refuses on `settings.maxImageBytes` (`image_prepare.ts:127-133`);
  `admitReturnedPages` refuses on `settings.maxPages`, `settings.maxPageChars` and
  `settings.maxDocumentChars` (`document_paginate.ts:180-221`). `ImagePreparerFixtures`
  and `DocumentPaginatorFixtures` carry no settings field (`conformance.ts:313-335`,
  `:152-169`), and the invariant states plainly "The five `check*Conformance`/`check*Behavior`
  signatures do not change." So the harness must synthesise `resolveVisionSettings(undefined)`
  / `resolveDocumentPaginateSettings(undefined)` — the DEFAULT bounds
  (`document_paginate.ts:67-70`, `image_gate.ts:110-130`). A deployment running
  `config.ai.documents.maxPageChars: 2000` therefore still gets a green harness and a
  request-path `paginator_exceeded_bound`. That is precisely the document's own "New
  finding, same class as #101" (`checkPageShape` enforces neither `maxPageChars` nor
  `maxDocumentChars`), which it asserts D12-I1 "closes without a separate patch". It does
  not: it closes the *rule* half and leaves the *parameter* half, which is the half the
  finding was about.

- **Rebuilds something that ships**: **no**. Verified: `grep -rn "checkContractCompat"
  packages/ai/src` → 0 hits, control `grep -rn "assertContractCompat" packages/ai/src` →
  3 hits (`ai_provider_registry.ts:1,27,56`); `checkContractCompat` is exported from
  `packages/core/src/sdk/index.ts:32`. The eleven-copies arithmetic checks out:
  `grep -c "newer than this package" packages/ai/src/testing/conformance.ts` → 4, and all
  seven `validate_config.ts` sites (:801, :919, :1033, :1065, :1347, :1453, :1574) really
  do implement the `declaredVersion > X_CONTRACT_VERSION` comparison and not merely an
  integrality check — I read :795-813 and :1570-1587 to confirm, because a shape-only
  check would have inflated the count.
- **Hardwires something**: no in the invariant; **YES in its guard** — a regex vocabulary
  of function-name suffixes (`Shape|Return|Page|Prepared`) sitting in a scan, with no
  named constant, growing with whatever a future author calls their predicate.
- **Mutant is real**: **partly, and the iff-table spec as specified is wrong.**
  The chosen mutant does fire: an unversioned provider with `capabilities.tools: true`
  is thrown out by `assertShape` (`ai_provider_registry.ts:74-86`, `contractVersion ?? 0 < 2`)
  and passes `checkAIProviderConformance` today, and the shipped
  `behavior_provider_registry.spec.ts:36-56` really does test the two sides in separate
  groups over separate inputs (verified). But the proposed assertion —
  `checkAIProviderConformance(p).length === 0` **iff** `register(p)` does not throw — is
  false for a legitimate provider under the mechanism as written.
  `checkContractCompat` returns `level: 'warn'` for an ABSENT and for an OLDER version
  (`contract_version.ts:29-33`), and `assertContractCompat` throws only on `fail`
  (`:88-96`). So an unversioned or v1 provider with `tools` absent registers fine; if
  `admitAIProvider`'s warn arm becomes a problem string — which is what "turns their
  `{ ok: false }` arms into problem strings" implies — the new spec goes red on
  `MockAIProvider` itself. The three-level compat verdict does not fit the two-arm `{ok}`
  shape the invariant mandates, and the guard forbids the harness from making that
  decision locally. Where the warn arm gets dropped is unspecified and it is the whole
  difference between the spec passing and failing.

  **Second mutant defect — an inert guard, named in the Guard row.** `check-docs-code.mjs`
  is assigned the sentence at `docs/guides/satellites/ai.md:2393` ("It runs the real
  admission the request path runs…"). That script extracts ```ts / ```typescript fences
  and type-checks their `@adonisjs-lasagna/*` imports against built `.d.ts`
  (`scripts/check-docs-code.mjs:3-27`). It cannot see prose. Plant the divergence back and
  it stays green — the "check on the SOURCE of a document when what breaks is the meaning"
  form, one step further out.
- **Finding**: the invariant's diagnosis (one admission, harness as caller) is right and
  the copy-count that motivates it is verified. What is refuted is that its stated
  mechanism makes the pattern inexpressible: the guard is a name regex that a rename or an
  inline defeats, it is red on day one against four unrelated `admit*` exports, the doc
  guard cannot express its rule, the iff spec is unsound at the warn arm, and the
  configuration-bound half of every seam's admission stays divergent because the fixture
  interfaces cannot carry `settings` and the invariant forbids changing them.

### D12-I2: A seam call's result is a total outcome union, and every arm of every verdict the harness computes is consumed

- **Inexpressibility holds**: **yes for the sentinel half.** Verified: `resolveOrExplain`
  (`conformance.ts:742-755`) returns `Promise<unknown>` and returns bare `null` from its
  catch after pushing, while the caller's `if (first === null) return problems` at `:705-706`
  cannot tell that from a resolved `null`. The two siblings do push first
  (`prepareOrExplain:394-403`, `paginateOrExplain:298-310`) — three copies, the third
  written from memory, exactly as claimed. `resolveModelCatalog` needs only
  `{ catalog }`: `AIModelsConfig` declares `catalog` required and `tasks`,
  `resolverTimeoutMs`, `route` optional (`define_config.ts`, the `AIModelsConfig` block),
  so no `as` cast is forced on the harness — I checked because a cast would have been the
  bypass. The `as never` bypass they cite is real
  (`behavior_model_catalog_conformance.spec.ts:96`).
- **Rebuilds something that ships**: **no.** The three outcome unions exist as claimed
  (`ImagePrepareOutcome` at `image_prepare.ts:36-48`, `DocumentPaginateOutcome` at
  `document_paginate.ts:87-94`, `ModelCatalogOutcome`), and `expectAdmitted` is new.
- **Hardwires something**: no.
- **Mutant is real**: **yes.** The nine shipped tests in
  `behavior_model_catalog_conformance.spec.ts` (`grep -n "  test(" …` → :56, :65, :74, :78,
  :92, :104, :119, :135, :145 — nine, not the eight the analysis says) never hand the
  resolver a resolved `null`, and the determinism test at `:119` returns two *admissible*
  catalogs, which is exactly the shape the `if (secondAdmitted.ok)` arm handles. Both
  defects survive the file.
- **Finding**: one, against the discarded-arm guard rather than the type. The claim
  "adding one back requires editing a scan's allowlist, which is a sentence somebody has
  to write" is false under the scan they specify. The two literal rules are "no `.ok`
  member access and no `=== null` comparison outside `expectAdmitted`". `const { ok } =
  outcome; if (ok) { … }` has neither; so do `outcome['ok']`, `== null`, and
  `if (!('detail' in outcome))`. The only thing the guard buys is refuted by four
  one-line evasions. The type half stands and I record it as such; note also that
  `expectAdmitted` itself returns `T | null`, the same shape the invariant opens by
  forbidding, which is defensible by the sibling convention but should be said out loud in
  the statement rather than only in the mechanism.

### D12-I3: "The metadata was stripped" is a three-member verdict produced by the request path, and `undecidable` never reads as `stripped`

- **Inexpressibility holds**: **NO. Two independent bypasses, and the first is fatal to
  the invariant as written.**

  **(a) `admitReturnedImage` is not the choke.** `prepareImage`'s no-preparer branch
  returns at `packages/ai/src/gateway/image_prepare.ts:71-81`:
  `return { ok: true, image: { bytes, mediaType, ...measured }, preparedByHost: false }` —
  it never reaches `admitReturnedImage` at `:119`. So the sentence "It also stops being
  possible to check one prepared output and not another (#96), because the check is inside
  the one admission every prepared image passes through — including the no-preparer path at
  `image_prepare.ts:73-81`" is false about its own mechanism: that path is the one the
  check would still not cover. The function that *is* crossed on both branches is
  `prepareImage` itself, and downstream `admitPreparedImage` (`image_gate.ts:362`, called
  from `ai_extract_controller.ts:1196` after the `prepareImage` at `:1176`) — which takes
  only `width`/`height` and never sees bytes.

  And the version of the invariant that *would* cover it is worse than unstated. Under the
  declared fail-closed default, running `readImageMetadataVerdict` on the no-preparer path
  refuses every JPEG that arrives with an EXIF block — which is every phone photograph,
  the exact upload `image_prepare.ts:52-61` documents as the reason the no-preparer path
  exists ("a phone photograph of a document is routinely stored sideways with a flag
  saying which way is up"). That is a far larger request-path break than the one Open
  Decision #1 puts to the user, and it is not mentioned.

  **(b) The compile-error claim is defeated by a deliberately open vocabulary.** "a format
  added to `BUILTIN_AI_IMAGE_SIGNATURES` without a metadata reader is a compile error at
  the record" — but production dispatches on
  `matchImageSignature(bytes, settings.signatures)`, and `settings.signatures` is
  `readonly AIImageSignature[]` folded from `config.ai.vision.signatures` at
  `image_gate.ts:110` with `mediaType: string`. The module's own docblock at
  `image_gate.ts:14-17` says why: "The signature table is config-extensible rather than a
  closed constant, because image formats arrive on the market's schedule (AVIF, JPEG XL,
  whatever is next) and a host should not need a release of this library to accept one."
  A `Record<MediaType, reader>` cannot be total over a `string` a host supplies at boot, so
  a host-declared AVIF is a runtime miss, not a compile error, and the proposed
  `check-ai-*` scan ("every member of `BUILTIN_AI_IMAGE_SIGNATURES` appears in the verdict
  reader's dispatch") is blind to it by construction.
- **Rebuilds something that ships**: **no** — and the negative claim is confirmed rather
  than merely unrefuted. `grep -rn "Exif\|EXIF" packages/ai/src` returns the eight hits
  described, with `conformance.ts:451` the only executable one; control grep proving the
  search reaches the region: `grep -c "Uint8Array" packages/ai/src/gateway/image_gate.ts`
  → 17, and I separately confirmed `checkMetadataStripped` at `conformance.ts:441-470` is
  the sole JPEG marker scan.
- **Hardwires something**: **YES, in the opposite direction from the usual.** The
  invariant closes a vocabulary the tree deliberately left open (see (b)). It also
  correctly proposes `AI_IMAGE_METADATA_SCAN_MAX_BYTES` for the bare `65_536`, which is
  the right instinct — but the new PNG/WebP chunk walkers will need a second bound (a
  chunk-count or offset ceiling) that the mechanism does not name.
- **Mutant is real**: **the mutant fires; the inert-guard anchor is mis-traced.**
  `checkMetadataStripped` reads `prepared.bytes` — the preparer's RETURN
  (`conformance.ts:448-451`) — and never touches `SAMPLE`. What makes the seven tests
  inert is that `goodPreparer()` and most `preparerReturning({ bytes: png(…) })` calls
  RETURN a PNG (`behavior_image_preparer_conformance.spec.ts:49` and the `preparerReturning`
  call sites), not that `SAMPLE` at `:42` is a PNG. Proof the input is irrelevant: the
  EXIF test at `:125-138` passes `sample: SAMPLE` (a PNG) and still goes red, because the
  preparer returns a JPEG with the marker. The conclusion ("the default fixture is a
  format its own metadata check cannot decide") survives; the causal anchor in the
  "Inert or absent guards found" list does not, and a plan item written from that anchor
  would change the wrong line.
- **Finding**: the strongest objection in this document. The invariant's altitude argument
  ("there is no metadata control in production at all") is correct and valuable, but its
  mechanism is placed at a function the leaking path does not cross, its totality claim is
  defeated by a config-extensible format table the module documents as intentionally open,
  and moving it to the path that IS crossed produces an undisclosed refusal of ordinary
  phone uploads. Additionally, the honesty bound's own hedge resolves against it: there is
  no chunk walker to reuse. `pngDimensions` (`image_gate.ts:432-435`) reads IHDR at a
  FIXED offset and `webpDimensions` (`:487-490`) reads one fourcc at offset 12; only
  `jpegDimensions` (`:448-476`) walks a chain. PNG `eXIf`/`iTXt` and WebP RIFF chunk
  iteration is entirely new code, not "the same kind of chunk walk the file already does".

### D12-I4: A behavioral check's fixture must be able to exhibit the failure the check names, and a determinism check compares the answer rather than its type tag

- **Inexpressibility holds**: **yes, as stated** — and the statement is honest ("Weaker
  than the others and I will not dress it up"). The exhaustive switch makes a third page
  kind a compile error and nothing more, which is what they claim. Not a finding.
- **Rebuilds something that ships**: **no.** `samePageShapes` (`conformance.ts:278-281`)
  really does compare only `page.kind`, after the length check at `:280`. The
  anti-inert-fixture doctrine really is stated three times
  (`:196-201`, `:676-681`, `:534-556`), verified.
- **Hardwires something**: no.
- **Mutant is real**: **yes, and stronger than claimed.** Control:
  `grep -rln "checkDocumentPaginatorBehavior" packages/ai/tests` → nothing, while the same
  grep for `checkModelCatalogBehavior`, `checkImagePreparerBehavior` and
  `checkOutputParserBehavior` each return one file. There is no paginator behavioral spec
  at all. The `[A,B,C,D,E]` → `[B,A,C,D,E]` mutant goes red under `samePages` and green
  under `samePageShapes`, as claimed.
- **Finding**: one, and it is an internal contradiction in the mechanism, not in the
  diagnosis. The paragraph justifying "do NOT compare image BYTES" says "an OCR-backed
  text paginator is not reproducible either" — and then the mechanism compares `page.text`
  for text pages. If that sentence is true, `samePages` false-fails an OCR-backed
  paginator exactly as byte comparison false-fails a rasteriser, and the Fail-posture row
  ("there is no arm where disagreement is tolerated") makes it unescapable in a public
  `/testing` helper with no acknowledgement flag — contrast D12-I3, which is granted one
  for a strictly smaller cost. Either drop the OCR sentence (it is doing work it cannot
  support) or give text pages the same length-plus-position treatment as image pages.
  Separately, and not a finding because they rate it accurately: the `*Fixtures`
  docblock-phrase spec goes red today on `DocumentPaginatorFixtures` (whose docblocks at
  `:152-169` carry neither "a green gate over an unread file" nor "the anti-inert half"),
  so its first effect is to make somebody type a sentence, with no code change. They call
  it R11 territory and the weakest mechanism here; that is correct.

### D12-I5: Whether a guard trip broadcasts is decided by the CALLER'S REACH, resolved at the route, and the classification is derived from a drive of that route

- **Inexpressibility holds**: **partly — and less than the statement's own wording claims.**
  Everything verifiable checks out: `dispatchPolicy` appears once in the AI registry
  (`ai_guard_registry.ts:835`, count-only) against **51** entries;
  `grep -rn "dispatch: false" packages/ai/src packages/core/src` → 0 hits (control:
  `grep -c "emitAiGuardEvent" packages/ai/src/gateway/ai_companion_controller.ts` → 6, of
  which 5 are call sites at :252, :358, :530, :566, :692); the kernel honours the flag at
  `guard_audit.ts:309`; `handoff` documents its 1–7 sequence at `:294-302` and burns the
  token at `:355`; there is exactly one anonymously-mounted route (`routes.ts:93-96`).
  Monotonicity holds: OR-ing into the suppression path can only ever suppress.

  What does not hold is "resolved at the route". The mechanism applies the scope inside a
  controller method body (`ai_companion_controller.ts:305-360`). Nothing derives the wrap
  from the route table, nothing fails if a future anonymous mount lacks it, and the
  proposed guard (drive the one route, assert the declared count-only set is a subset of
  what was observed) cannot go red for an unwrapped route it does not know to drive. The
  claim "a guard ADDED to that prologue later inherits it" is true only for a guard added
  *lexically inside the wrapper*; a guard added at step 5, 6 or 7, or on a second anonymous
  route, does not. That is R14 — "the anti-inert half enumerated by hand" — recurring one
  level out, in the invariant the document introduces R14 to justify. The two honest limits
  they do state (ambient state; drive-bounded completeness) do not cover this one.
- **Rebuilds something that ships**: **no.** `AsyncLocalStorage` is in-house as claimed
  (`plugin_execution_scope.ts:34`), and the counters/metric-bridge-ahead-of-the-limiter
  row is exact (`guard_audit.ts:284-302` bumps `guardedCounts`, `rejectedCounts` and the
  sink before the `dispatchPolicy`/`dispatch` check at `:307-309`, and `:312-313` counts
  the drop). One correction to a control-grep result rather than to a conclusion:
  `grep -rln "AsyncLocalStorage" packages/core/src` returns **7** files
  (`commands/tenant_exec.ts`, `middleware/rate_limit_middleware.ts`,
  `middleware/track_metrics_middleware.ts`, `models/scoping.ts`,
  `services/plugin_execution_scope.ts`, `services/tenant_log_context.ts`, `tenancy.ts`),
  not the 4 the table prints.
- **Hardwires something**: no.
- **Mutant is real**: **yes.** `security_ai_guard_emission_matrix.spec.ts:1472-1497` floods
  `guard.ai_companion_token_invalid` by name and asserts `captured.length === 0`; with
  `guard.ai_rate_limited` left broadcast-by-default that assertion is untouched. The
  self-diagnosing comment at `:1475-1478` is there and says what they quote.
- **Finding**: the framing "reach is a property of the route" is not what the mechanism
  implements; it is a property of one handler body, wrapped by hand. Second, presentational
  but worth fixing before this becomes a plan item: the invariant argues against the
  per-call-site `dispatch: false` opt-out and then, necessarily, becomes its first
  consumer — `emitAiGuardEvent` must pass `dispatch: false` down to `audit.emit` for the
  kernel check at `guard_audit.ts:309` to fire. That is fine as a mechanism and confusing
  as a stated alternative. Severity of the underlying defect: medium, as they record.

### D12-I6: A metric family may encode a fact by its ABSENCE only when absence has exactly one producible cause

- **Inexpressibility holds**: **yes for the reader.** `readReplication`
  (`ai_metric_counters.ts:510-521`) genuinely collapses reader-absent, falsy sample,
  non-finite values and thrown onto one `undefined`, and the help text at `:322-323`
  genuinely assigns absence a single meaning. The producer really does hold both
  discriminants it discards: `replicator.configured` at `providers/ai_provider.ts:826` and
  the `.catch` at `:838-842`. A three-member union with a total switch does make
  `return undefined` for a failed read stop compiling. Clean.
- **Rebuilds something that ships**: **no.** The fail-open-on-scrape decision and its spec
  pin are where they say (`ai_metric_counters.ts:504-509`, and
  `behavior_ai_metric_families.spec.ts:173` "a throwing circuit reader costs only its own
  families").
- **Hardwires something**: **YES.** The guard's rule keys on the literal string
  `"ABSENT when"` inside `AI_METRIC_HELP`. That phrase becomes a load-bearing magic value
  with no named constant, and it is the *only* trigger: a future family whose help text
  says "omitted when", "not emitted if", or "the family does not appear unless" escapes the
  rule silently. It is R11 promoted to a guard — an existence check on a phrase — and it is
  the exact shape the document elsewhere refuses.
- **Mutant is real**: **yes.** Control confirmed: `grep -c "replication"
  packages/ai/tests/@guarantees/behavior/unit/behavior_ai_metric_families.spec.ts` → 0,
  against 20 `test(` in the same file. There is no guard to be inert.
- **Finding**: the "Additive or breaking" row and Open Decision #2 rest on a false premise.
  **`AiMetricSources` is not a published interface.** `packages/ai/package.json` exports
  are exactly `.`, `./provider`, `./routes`, `./tools`, `./jobs`, `./commands`, `./testing`
  — there is no `./isthmus` — and `grep -n "metric\|isthmus\|AiMetricSources"
  packages/ai/src/index.ts` returns **zero** hits (control: the same file exports
  `AIImageSignature` at `:65` and `AI_CONTRACT_VERSION` at `:181`, so the grep works and
  the file really is the public barrel). The only consumer anywhere is
  `providers/ai_provider.ts:141,849`. So there is no host that "wired its own `replication`
  reader", the additive-vs-breaking argument is moot, and Open Decision #2 asks the user to
  weigh a cost that does not exist. This is a one-caller internal type change and should be
  costed as one.

### D12-I7: A per-path override map is resolved by one total function that returns both what it applied and what it could not address

- **Inexpressibility holds**: **yes, as stated** — and the statement is honest ("That is a
  **total function**, not a type-level impossibility — a future author could still ignore
  `unmatched`"). Not a finding. I also verified the altitude argument's load-bearing
  premise, because a one-pass `resolveComparisons` fails if `exactFields` is not a subset
  of the leaves: it is. `x-exact` is only accepted on `type: 'string'` nodes
  (`extract_schema.ts:176-186`), and `collectPaths` (`extract_audit.ts:132-135`) pushes
  exactly the nodes with neither `properties` nor `items`. And the depth cutoff cannot
  produce a mismatch, because `compileExtractSchema` *throws* past
  `MAX_AI_EXTRACT_SCHEMA_DEPTH` (`extract_schema.ts:164-169`) rather than truncating, so no
  compiled schema outruns `collectPaths`' silent `return` at `extract_audit.ts:115`.
- **Rebuilds something that ships**: **no.** `eval_corpus.ts:90-101` is the fail-closed
  unfloored-family refusal as described, and `:150-169` validates the comparison value only.
- **Hardwires something**: no.
- **Mutant is real**: **yes.** The two shipped tests are `:219` ("an x-exact path cannot be
  compared loosely") and `:227` ("the refusal covers array element paths too"), both about
  the *other* member of the class; neither can fail on a key that matches no leaf.
- **Finding**: the invariant names the panel's one substantive objection and then adopts
  the remedy the objection rules out. `EvalExpectation` is per-document and carries its own
  `schema` (`eval_score.ts:51-65`), so a host holding one shared `comparisons` map across
  sibling schemas is benign today and scores correctly today. After the change,
  `scoreExtraction` — a published export (`src/testing/index.ts`) — throws a `TypeError` on
  it. "Exported so a host with a shared map across schemas can pre-filter deliberately" is
  not a mitigation; it is a required rewrite of the host's harness, and the exploit lens
  asked for the opposite ("surface unmatched keys as a diagnostic on the returned score …
  so the drop stops being traceless without turning a shared map into a crash"). The
  Additive-or-breaking row's justification — "behaviour-breaking for a corpus carrying a
  mis-keyed override, which is a corpus producing a wrong score today" — is false for that
  population. `EvalDocumentScore` is already being widened to carry the applied comparison
  per field; carrying `unmatched` there and refusing only when a key matches *this*
  schema's leaf namespace by prefix would close the defect without the false-fail.

## Coverage quality audit

Not re-counted; judged on whether the invariant addresses the confirmed framing.

- **`conformance.ts:367` and `:451` → D12-I3** are the weakest coverage in the table, on two
  counts. The `:367` note claims the invariant "also closes the unfiled no-preparer path";
  it does not, because `admitReturnedImage` is not on that path
  (`image_prepare.ts:71-81`). The `:451` note is honest about GIF but the three-state
  verdict's totality — the thing that makes `undecidable` unable to read as `stripped` — is
  refuted by the config-extensible signature table, so what is delivered for the other
  three admitted formats is a runtime default arm, not a compiler-checked record. Both rows
  are covered nominally by a mechanism whose stated property I could not sustain.
- **`conformance.ts:44` and `:582` → D12-I1** are covered in substance: factoring the
  provider and parser rules into shared admissions genuinely removes the two filed
  divergences. But the *durability* half — the guard that stops a third copy appearing — is
  a name regex plus a rule that is red on day one, so what actually lands is two
  hand-written admissions and a scan needing an allowlist. Treat these as covered by the
  refactor and uncovered by the guard.
- **`eval_score.ts:182` / `:195` → D12-I7** are covered, at the price of converting a
  benign shared-map usage into a crash on a published export. The coverage note records the
  escape-hatch deviation but not this population.
- **`ai_metric_counters.ts:514` → D12-I6** is covered; only the cost framing is wrong.
- **`conformance.ts:281` → D12-I4**, **`:706` / `:726` → D12-I2**, and
  **`ai_guard_registry.ts:220` → D12-I5** are covered against their confirmed framings.

## What the analysis MISSED

1. **The configuration axis of every seam admission.** Three of five seams admit against
   deployment config, no `*Fixtures` interface carries it, and D12-I1 promises the five
   signatures do not change. Until one of those three gives, "anything it accepts here is
   accepted there" (`docs/guides/satellites/ai.md:2393`) cannot be made true, and neither
   the `maxPageChars`/`maxDocumentChars` gap the document files as a new finding nor
   `maxImageBytes` is actually closed. No invariant names this.
2. **`admitPreparedImage` is a fourth unmirrored request-path refusal, and it is unfiled.**
   `ai_extract_controller.ts:1196` calls it after every `prepareImage`, on both branches,
   and it refuses `below_min_resolution` against `settings.minImageLongEdgePx`
   (`image_gate.ts:362-382`). Nothing in `conformance.ts` runs it. A host whose preparer
   downsamples aggressively passes `checkImagePreparerBehavior` and is refused at request
   time — the same class as #101 and the same class as the document's own new
   `checkPageShape` finding, and neither the pack nor the analysis has it.
3. **The guard emission inside the predicate D12-I1 wants to extract.**
   `register()` emits `guard.ai_streaming_capability` (`ai_provider_registry.ts:36-38`)
   from inside the streaming check. A testkit-callable pure `admitAIProvider` must not emit
   an Isthmus event, so either the emit stays in `register()` — where it re-reads
   `provider.capabilities?.streaming !== true`, a second copy of the extracted predicate,
   the exact class being closed — or the admission returns a reason discriminant the caller
   maps to a guard id. The mechanism says "Registration behaviour is byte-identical" and
   does not say which. (`runHostParser`'s equivalent is fine: `invalid()` in
   `structured_output.ts` owns the emit and sits above the admission.)
4. **A missing fix-order row against D3-I2.** D12-I2 borrows `HostCallOutcome` from D3-I2,
   and D3-I2 (read at `design-analysis/D3-extraction.md:21-31`) removes
   `composeDeadlineSignal`/`raceDeadline` from `host_deadline.ts` and rewrites the
   caller-abort/deadline/threw discrimination in the same four blocks D12-I1 restructures
   (`image_prepare.ts:96-107`, `document_paginate.ts:140-152`, `model_catalog.ts:139-150`,
   `structured_output.ts:284-296` — D11's table lists the same four). D12's fix-order table
   orders D3-I7 and cluster 9 but never D3-I2, which is the one it takes a type from and
   the one editing the same lines. D3-I7's `paginateDocument` row, by contrast, checks out:
   D3 really does propose WIRE-or-REFUSE (`D3-extraction.md:135`), so D12's corollary about
   excluding `src/testing/**` from consumption is well-founded and worth keeping.
5. **Three factual slips in evidence columns**, none of which changes a conclusion but all
   of which would propagate into a plan: `grep -rln "AsyncLocalStorage" packages/core/src`
   is 7 files, not 4; `behavior_model_catalog_conformance.spec.ts` has 9 tests, not 8; and
   the `checkMetadataStripped` inert-guard entry blames `SAMPLE` at
   `behavior_image_preparer_conformance.spec.ts:42` when the function never reads the
   sample — the preparer's RETURN is what it scans. (Credit where due: the analysis does
   NOT repeat the pack's stale "45-entry registry" — the real count is 51, and the
   document's "~30 warn guards" is exactly right: `grep -c "severity: 'warn'"` → 30,
   `'high'` → 18, `'critical'` → 3.)
6. **No false "Already ships" claims found.** I checked eight of the eleven rows against
   the tree (`model_catalog.ts:167-171`, `contract_version.ts:42` + zero AI consumers,
   `guard_audit.ts:30-35` / `:288-313` / `:172`+`:309`, `check-ai-invariant-13.mjs:20-24`,
   the three fixture-doctrine sites, `plugin_execution_scope.ts:34`,
   `eval_corpus.ts:90-101`, `behavior_ai_metric_families.spec.ts:173`) and each is accurate
   as to substance. The one qualification is the image-primitives row: the harness does
   import three primitives from `image_gate` as claimed, but the row's implication that
   D12-I3 is "adding a fourth to the same module" understates it, since the module has no
   chunk walker for PNG or WebP to build on.

## What I did not verify

I read source and specs; **I ran no test suite, no build, no typecheck and no lint.** Every
"this goes red" / "this stays green" judgement above is read from the spec source and the
production source, not from a planted mutant executed.

Files I read in full or in the relevant region: `packages/ai/src/testing/conformance.ts`
(all 777 lines across four reads), `gateway/image_prepare.ts` (all 177),
`gateway/document_paginate.ts:80-230`, `gateway/image_gate.ts:1-130` and `:355-520`,
`gateway/structured_output.ts:200-300`, `services/model_catalog.ts:90-200`,
`services/ai_provider_registry.ts` (all 151), `isthmus/ai_metric_counters.ts` at :310-340,
:378-400, :500-530, `isthmus/ai_guard_audit.ts:1-80`,
`gateway/ai_companion_controller.ts:285-375` plus the five emit sites by grep,
`testing/eval_score.ts:40-70` and `:170-215`, `gateway/extract_schema.ts:150-195`,
`gateway/extract_audit.ts:110-136`, `providers/ai_provider.ts:805-880`,
`packages/core/src/sdk/contract_version.ts:1-96`,
`packages/core/src/sdk/guard_audit.ts:284-315`, `scripts/check-ai-invariant-13.mjs:1-60`,
`scripts/check-docs-code.mjs:1-40`, `packages/ai/src/testing/index.ts`,
`packages/ai/src/index.ts` (export lines), `packages/ai/package.json` exports, and the four
specs named in the findings.

Files I did NOT open in full and reasoned about by grep only:
`isthmus/ai_guard_registry.ts` (entry and severity counts, `dispatchPolicy` sites),
`gateway/ai_companion_controller.ts` outside `handoff`, `validate_config.ts` outside the
two version blocks I read, `packages/core/src/sdk/guard_audit.ts` outside `:284-315` and
the four grep'd line references, and `packages/ai/src/define_config.ts` outside
`AIModelsConfig` and `AIImageSignature`.

Sibling analyses: I read the invariant headings of `D3-extraction.md` and the full text of
D3-I2's statement and the `paginateDocument` row, because D12's fix-order table depends on
both. I did not read D2, D4, D9, D10, D11 or D13, so the "Named identically by D2, D3 and
D4" claim on the guard-registry row is unchecked, and any cross-domain conflict outside D3
is outside what I looked at.
