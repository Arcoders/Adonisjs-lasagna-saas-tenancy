# 12 Conformance and the guards: the harness stops being a second opinion

Wave 11 for K1 through K4, K6 and K7, and **wave 9 for K5**, because a single wave label for the whole
rail is the one thing this document could not honestly claim: section 5 requires K5 to land first or in
the same change as `14-companion.md`'s rate-limit wiring and never after, and that rail is wave 9. Eleven
locations, two high, seven medium, two low, and seven invariants, across the `/testing` conformance
harness, the guard-emission surface it shares with the isthmus, the metric families that report on both,
and the scoring function on the evals tier.

Its governing change is one sentence: **every behavioural checker imports the production admission
gate.** `03-public-surface.md` files that as conformance strictness, its own kind of breaking change
with its own announcement, because a host seam that passes conformance today can start failing tomorrow
with no code change on the host's side, no type change on ours, and no diff in `etc/ai.api.md`, so
nothing in the release machinery raises a hand. Three populations start failing: a paginator whose pages
sit inside the default bounds but outside the deployment's configured `maxPageChars`; a preparer that
downsamples below `minImageLongEdgePx`, which nothing in the harness runs today; and a preparer that
keeps metadata on an image it claims to have prepared.

**That costs a red suite on a host's laptop plus one line in every host's fixture, and it buys those
three seams failing there instead of at request time**, where the same defect is a refusal in front of a
user rather than a red spec in front of the person who can fix it. `03-public-surface.md` writes the
argument in one line: a conformance checker that does not import the production gate is not a contract,
it is a second opinion. Only the model-catalog checker does it right today.

Under all eleven locations is one habit. **The package writes its admission rules twice and the harness
holds the weaker copy.** The contract-version rule alone has eleven implementations, four inside
`conformance.ts` (control: `grep -c "newer than this package"` returns 4) and seven inside
`validate_config.ts` at `:801`, `:919`, `:1033`, `:1065`, `:1347`, `:1453` and `:1574`, each a real
`declaredVersion > X_CONTRACT_VERSION` comparison and not a shape check. That diagnosis survived the
adversarial review intact. The mechanism half did not: four of the mechanisms proposed to make the
second copy inexpressible were enforced by a **name**, and a rename defeated each. Section 4 is that
story.

This rail is also where the fifth step of the guard act lives in practice. It adds three guards and
deletes four. `18-verification.md` owns the corpus; this document owns the harness, and neither
certifies the other.

## 1. What already ships

- **The conformance surface is real and host-facing.** `./testing` publishes a 263-line golden with the
  mocks and **ten conformance checkers**, which `03-public-surface.md` calls a second class of
  host-facing contract: they are the executable definition of five host seams, and `examples/api`
  extends `MockAIProvider` and overrides `stream()`, so it is a subclassed base class and not a fixture.
- **The anti-inert fixture doctrine is already written down three times inside the file this wave
  edits**, at `conformance.ts:196-201`, `:676-681` and `:534-556`: a fixture that cannot exhibit the
  failure its check names is a green gate over an unread file. This rail extends that doctrine, and
  section 4 records what happened when the first draft tried to enforce it by scanning for its words.
- **Registration already refuses and names the fix.** `assertShape` (`ai_provider_registry.ts:74-86`)
  throws a provider out on `contractVersion ?? 0 < 2` when `capabilities.tools` is set. The asymmetry K1
  turns on is the kernel's: `checkContractCompat` returns `level: 'warn'` for an absent and for an older
  version (`contract_version.ts:31-33`) while `assertContractCompat` throws only on `fail` (`:95-96`),
  so an unversioned tool-less provider registers cleanly and always has.
- **`preparedByHost` already records the fact K3 needs.** `image_prepare.ts:47` exists to record that an
  image was sent unrotated and unstripped, and `:52-61` says why: a phone photograph of a document is
  routinely stored sideways with a flag saying which way is up.
- **A guard trip is counted before it is dispatched, and a suppressed dispatch is itself counted.**
  `guard_audit.ts:284-302` bumps `guarded`, `rejected` and the per-tenant metric sink **before** the
  limiter at `:307-309`, and the suppression is recorded as `dropped{warn rate_limited}` at `:312-313`.
  That is why K5 is a change on the observability rail and not on the accounting rail.
- **The kernel already has the only transport K5 can use**, the per-emission `dispatch: false` flag
  declared at `guard_audit.ts:172` and honoured at `:309`, with zero call sites today across
  `packages/ai/src` and `packages/core/src` (control: `emitAiGuardEvent` in
  `ai_companion_controller.ts` returns 6). The AI registry's `dispatchPolicy` has one entry, count-only,
  at `ai_guard_registry.ts:835`, against 51 registry entries.
- **Request-scoped ambient state is in-house and must not be reinvented.** `AsyncLocalStorage` appears
  in **seven** files under `packages/core/src`: `tenancy.ts`, `commands/tenant_exec.ts`,
  `middleware/rate_limit_middleware.ts`, `middleware/track_metrics_middleware.ts`, `models/scoping.ts`,
  `services/plugin_execution_scope.ts` and `services/tenant_log_context.ts`, the sixth being K5's model
  at `plugin_execution_scope.ts:34`.
- **The route table already forces a mount, and its key is closed, read rather than assumed.**
  `routes.ts:107` carries `Record<AiRouteOperation, () => void>` and its docblock at `:102-107` states
  the property outright: a name added to `AI_ROUTE_OPERATIONS` with no mount site there does not compile.
  The key underneath it is a seven-member union with no `(string & {})` tail at `mount_gate.ts:30-37`,
  and `AI_ROUTE_OPERATIONS` is its `as const satisfies` twin at `:51-59`, **derived from the type rather
  than the type from it**, which inverts the pairing the foundation's twelfth discipline rule describes
  and inverts it deliberately, for the reason the docblock at `:23-29` gives. That reading answers open
  decision 4 rather than leaving it to the wave, and `13-config-boot.md` reaches it independently. What
  does not survive the bundle is the record's **value** type: `13-config-boot.md`'s B5 makes it
  `Record<AiRouteOperation, () => AiMountOutcome>` in wave 10. K5's second record sits four lines from
  that one and is keyed identically in either shape, and `TRIP_MATRIX: Record<AiGuardId, TripRecipe>`
  (`security_ai_guard_emission_matrix.spec.ts:562`) is already a compile gate over guard ids.
- **The metric scrape's fail-open posture is decided and pinned**, at `ai_metric_counters.ts:504-509`
  and by `behavior_ai_metric_families.spec.ts:173`, "a throwing circuit reader costs only its own
  families". `readCircuits` (`:523`) has a shape identical to the defective reader and **is not a
  defect**, because the circuits family's help text assigns no meaning to absence.
- **K7's one-pass premise holds and was verified rather than assumed**: `x-exact` is accepted only on
  `type: 'string'` nodes (`extract_schema.ts:176-186`), `collectPaths` (`extract_audit.ts:132-135`)
  pushes exactly the leaves, and `compileExtractSchema` throws past `MAX_AI_EXTRACT_SCHEMA_DEPTH`
  (`:164-169`) rather than truncating, so `exactFields` is a subset of the leaves. The tier is already
  fail-closed where it counts, `eval_corpus.ts:90-101` refusing an unfloored family.
- **The review found no false claims in this ledger**, checking eight of the eleven rows the first draft
  carried. Its one qualification made the work larger: the harness does import three primitives from
  `image_gate`, but the module has no chunk walker for PNG or WebP to build a fourth on.

## 2. The gap

The second copy of each admission rule, and where it is weaker than the first:

| Where the harness decides | The production rule it does not call | What a host gets |
|---|---|---|
| `conformance.ts:44`, four hand-rolled version comparisons | `assertShape` (`ai_provider_registry.ts:74-86`) | An unversioned tool-carrying provider passes conformance and fails the deploy. |
| `checkPageShape` and `checkPreparedShape` | `admitReturnedPages` (`document_paginate.ts:187-221`), `admitReturnedImage` (`image_prepare.ts:131`) | Section 2a. |
| Nothing at all | `admitPreparedImage` (`image_gate.ts:362-382`), called at `ai_extract_controller.ts:1196` on both branches | A preparer downsampling below `settings.minImageLongEdgePx` passes and is refused at request time. |
| `conformance.ts:582` | `admitParserReturn`, which does not exist; `runHostParser` already holds the input as `safe` at `structured_output.ts:267` | A parser that erases the answer is caught by neither side. |
| `resolveOrExplain`, returning `Promise<unknown>` and a bare `null` from its catch | The outcome union `resolveModelCatalog` could return | `conformance.ts:705-706` cannot tell a refusal from a resolver that answered `null`. Its two siblings push before returning (`prepareOrExplain:382-404`, `paginateOrExplain:284-311`), so this is the third copy of one helper, written from memory. |
| `readReplication` (`ai_metric_counters.ts:510-521`), collapsing reader-absent, falsy sample, non-finite and thrown onto one `undefined` | The producer's own discriminants, `replicator.configured` (`providers/ai_provider.ts:826`) and the `.catch` at `:838-842` | The help text at `:322-323` assigns absence one meaning and it has four causes. |
| `scoreExtraction` reading `comparisons[leaf.path] ?? 'exact'` (`eval_score.ts:195`) | Its own validation pass at `:182-190`, which already walks every entry and holds `schema.exactFields` | An override addressed at no declared leaf is silently dropped. |

Four of the eleven need the panel's correction spelled out, because in each case it moved or narrowed
the claim.

**2a. The harness admits against numbers production does not use.** The largest change in the rail, and
no invariant of the first draft named it. Three of the five production entry points admit against
**deployment configuration**, and neither `ImagePreparerFixtures` (`conformance.ts:314-336`) nor
`DocumentPaginatorFixtures` (`:153-170`) carries a settings field, while the first draft promised the
five checker signatures would not change. So the harness synthesises the defaults and the request path
applies the configuration: a deployment running `config.ai.documents.maxPageChars: 2000` gets a green
suite and a request-path `paginator_exceeded_bound`, and the published sentence at
`docs/guides/satellites/ai.md:2393`, "anything it accepts here is accepted there", is false for exactly
the deployments that tuned anything. **Collapsing the rules while leaving the bounds divergent converts
a divergence in rules into a divergence in numbers, which is harder to see and reads identically to a
host.**

**2b. The metadata check is in the harness, and there is no metadata control in production at all.**
`checkMetadataStripped` (`conformance.ts:441-470`) is the only EXIF-detecting code in the satellite:
`Exif` or `EXIF` across `packages/ai/src` returns eight hits of which `conformance.ts:451` is the only
executable one, with a control proving the search reaches the region (`Uint8Array` in `image_gate.ts`
returns 17). A host that never calls the helper ships GPS coordinates to a vendor and nothing notices.
Two corrections narrow the rest, and the first is the review's fatal finding. `prepareImage`'s
no-preparer branch returns at `image_prepare.ts:72-82` and **never reaches** `admitReturnedImage` at
`:119`. And the inert-guard anchor was mis-traced: what makes seven tests in
`behavior_image_preparer_conformance.spec.ts` inert is that `goodPreparer()` returns a PNG at `:51`, not
that `SAMPLE` at `:43` is a PNG, because `checkMetadataStripped` reads `prepared.bytes` and never
touches the sample. The EXIF test at `:122-134` passes `sample: SAMPLE` and still goes red. A plan item
written from the original anchor would have changed the wrong line.

**2c. A determinism check that compares a type tag, with no spec behind it at all.** `samePageShapes`
(`conformance.ts:278-281`) compares only `page.kind` after the length check at `:280`, while the problem
string at `:220-223` asserts order and the values are already in hand at `:219`. The panel is right that
it is not wholly inert, so the accurate statement is narrower than the finding's title: for a
homogeneous document, the normal case for a text-extracted or rasterised PDF, it degrades to a page
count comparison. The sharper fact is the control:
`grep -rln "checkDocumentPaginatorBehavior" packages/ai/tests` returns **nothing**, while the same grep
for the other three checkers each returns one file. This location is not behind an inert guard. It is
behind no guard.

**2d. An anonymous route that broadcasts, and a scope nobody derived.** `guard.ai_rate_limited`
(`ai_guard_registry.ts:220`) broadcasts by default and fires from the companion handoff prologue, the
one anonymously mounted route (`routes.ts:93-96`), so an unauthenticated flood exhausts the shared
`warn` dispatch window and silences the rest of it. The starved population is `warn`, thirty guards,
satellite-local (control: `severity: 'warn'` returns 30, `'high'` 18, `'critical'` 3), which is why the
panel put this at medium and not at the sixteen-high-guard cost the docblock at
`ai_guard_registry.ts:55-62` quotes for the token guard. All three lenses reject the obvious one-line
fix, because `guard.ai_rate_limited` also fires on authenticated chat and extract routes where a trip
names a tenant and is worth broadcasting, so `dispatchPolicy: 'count-only'` on the registry entry would
be wrong in the other direction. **Reach is a property of the mount**, and that is the only formulation
under which both emissions of one guard id are correct.

## 3. The invariants

K*n* is D12-I*n* in `analysis/D12-seams-and-testing-final.md`, so K3 is D12-I3 and other documents cross
reference by that id. All seven of the analysis's invariants are carried; none is dropped. K1's
derived-seam-scan half and K2 also appear in `11-host-seams.md` as S5 and S2, stated there against the
seam enumeration rather than the harness; this document keeps to the conformance side.

### K1. Every problem a conformance helper reports is minted by a production admission or by a named escape hatch, and the helper admits against the deployment's own bounds

**Statement**, in three parts, the third forced by the review. (a) `conformance.ts` accumulates
`SeamProblem[]`, never `string[]`. `SeamProblem` is
`{ readonly label: string; readonly message: string; readonly [problemBrand]: true }` in a new
`packages/ai/src/testing/seam_problem.ts`, with `problemBrand` a `unique symbol` **not exported from the
package**, and exactly two functions return one: `problemOf(label, outcome)`, taking a production
refusal arm typed `{ readonly ok: false; readonly detail: string }`, and `harnessProblem(label, text)`,
whose call sites are a pinned list. Each exported `check*Behavior` maps to `string[]` at its return, so
the published element type does not move. (b) Each `*Fixtures` interface gains a **required** `config`
field carrying the deployment's own block, resolved through the same `resolveVisionSettings` and
`resolveDocumentSettings` production uses. (c) The entry points the harness calls are `prepareImage`,
`admitPreparedImage`, `paginateDocument`, `resolveModelCatalog`, `admitAIProvider` and
`admitParserReturn`; `checkPageShape`, `checkPreparedShape`, `checkMetadataStripped` and the four
version hand-rolls are deleted.

Two entry points are new. `admitAIProvider` is **pure**, returning
`{ level: 'ok' } | { level: 'warn'; message } | { level: 'fail'; reason: AIProviderRefusal; message }`,
three-level because that is the shape of the kernel's own `ContractCompatLevel`
(`contract_version.ts:24`), and it emits nothing; `register()` consumes it through
`Record<AIProviderRefusal, AiGuardId | null>` mapping `'streaming_absent'` to
`guard.ai_streaming_capability` and `'tools_before_v2'` to `null` (which `assertShape:76-79` already
documents as deliberate), then throws, so registration is byte identical and the predicate is not
re-read. `admitParserReturn` lands in `gateway/structured_output.ts`, consumed at `:271-278` as well as
by the harness, its rule deliberately the weak one all three lenses converged on: a returned object with
zero own keys where `input` carried keys, or one dropping every top-level key of `input`, is
`answer_erased`. Not deep equality, which `types/output_parser.ts:54-56` explicitly permits a parser to
break.

**Altitude.** Eleven implementations of one rule, and the seam that skipped the rule is the one the
registry fails a deploy on. Patching the four harness copies leaves the generator running; patching per
seam leaves section 2a untouched, which is three more patches of the class being closed.

**Mechanism**, three catalogue constructs. **A branded or nominal type** for `SeamProblem`, carrying a
non-exported `unique symbol` rather than being a plain structural interface, which is forgeable in one
object literal. **A field required at construction** for `config` on every `*Fixtures`. **A source scan
in `npm run check`**, `scripts/check-ai-conformance-mints-problems.mjs`, with `--self-test` and three
rules: the seam set is **derived** by scanning `src/types/**` for `*_CONTRACT_VERSION` exports and
requiring per seam a conformance function plus an import of that seam's production entry point, with the
seam-to-entry map a data file the scan reads; the `harnessProblem(` call sites must equal a pinned list;
and `seam_problem.ts` is the only module declaring `problemBrand`. `11-host-seams.md` carries the
derived half, its arithmetic of seven exports against five suites, and the rule that a seam with no
entry is a deferred row naming a ticket rather than a silent allowlist.

**Why the pattern becomes inexpressible.** A second copy of an admission rule cannot reach the output.
Every accumulator is `SeamProblem[]`, a `string` literal is not assignable to it, and no call site can
construct one because the brand symbol is not exported. The reviewer's three evasions of the deleted
name regex fail identically: renaming `checkPageShape` to `verifyPageLayout` still needs a `SeamProblem`
to return, a `const`-arrow still needs one, and inlining the eight lines into
`checkDocumentPaginatorBehavior`'s body puts the `push` directly against the typed array.

**What is not closed**, three residues. **This makes divergence inexpressible, not inadequacy**: a brand
forces a shape and never a behaviour, so nothing forces `admitParserReturn`'s rule to be strong enough,
and if it is weak both halves are weak in the same way. The fixture carries a config block and nothing
relates it to the object the app boots with, because a unit spec has no app; a known-uncaught row,
closed by an integration-tier helper reading `config.ai` out of the container, costed and not designed
here. And a host parser that **mistranslates** the answer, key-preserving and type-correct and
semantically wrong, is caught by nothing in the harness or in production, because
`types/output_parser.ts:54-56` permits a parser to coerce, restructure and add derived fields, so no
predicate over the input and output pair separates a legitimate transform from a wrong one.

**Fail posture.** Fail-closed and unchanged on the request path: `register()` still throws,
`prepareImage` still refuses. The harness stays fail-loud, a problem string and never a throw, because a
host asserts `problems.length === 0`. One behaviour change in the helper, disclosed rather than
absorbed: it inherits production's deadline behaviour along with production's rules, so a slow fixture
becomes a `resolver_timeout` problem instead of a hang.

**Mutant.** Four positives. (1) `{ name: 'acme', capabilities: { streaming: true, tools: true },
verifyConfig, stream }` with `contractVersion` absent, which is what an author who never read the
version rule ships and what `assertShape`'s `contractVersion ?? 0` fails; a new
`behavior_provider_conformance_matches_registration.spec.ts` asserts over a table that
`admitAIProvider(p).level === 'fail'` **iff** `register(p)` throws, with `MockAIProvider` on the
non-throwing side as the anti-inert half, where today `behavior_provider_registry.spec.ts:37-55` tests
the two sides in separate groups over separate inputs. (2) A paginator returning a 2500-character page
against a fixture whose `config.documents.maxPageChars` is 2000 must report `paginator_exceeded_bound`,
and against the default it would not, which is section 2a as a test. (3) A parser returning `{}` for a
non-empty `fixtures.valid`: a problem in the harness **and** a refusal in `runHostParser`. (4) Re-inline
`checkPageShape` as a `const`-arrow inside `checkDocumentPaginatorBehavior` and it fails to typecheck on
the `SeamProblem[]` push; delete the `import { paginateDocument }` line instead and the scan goes red on
its derived rule. **Null mutant:** rename the local `problems` to `found` throughout `conformance.ts`,
reflow `admitAIProvider`'s parameter list across four lines, and add a docblock containing the words
`checkPageShape` and `harnessProblem` in an unrelated module; neither the typecheck nor the scan may
react, because a comment is not a call site and the pinned-list rule counts call expressions.

**Guard.** `check-ai-conformance-mints-problems.mjs` in `npm run check` with `--self-test`, the
iff-table spec, and the bounds spec. **Two guards deleted rather than reworded**: the function-name
regex, and the `check-docs-code.mjs` assignment over the prose sentence at
`docs/guides/satellites/ai.md:2393`.

**Breaking**, at the published `/testing` surface: every `*Fixtures` gains a required `config` field, so
every host's conformance spec needs one line added. Return types stay `string[]`, and two internal
functions become exported. **The break is the point**, because there is no version of "anything it
accepts here is accepted there" that a fixture without the deployment's bounds can make true.

**Closes** `packages/ai/src/testing/conformance.ts:44` and `:582`.

### K2. A seam call's outcome is folded through one function that requires both arms, and no sentinel doubles as an error

`resolveOrExplain`, `prepareOrExplain` and `paginateOrExplain` are deleted, and the harness consumes
every outcome from K1's entry points through `foldOutcome(outcome, { onOk, onRefused })`, both handlers
**required** properties of the handler object, `onRefused` receiving an already-minted `SeamProblem`,
the fold returning its own result and no `T | null` left in the file. **Altitude:** two locations at two
levels of one sentence, an outcome collapsed to a sentinel and an outcome's failing arm dropped, in a
file that had the helper written correctly twice and wrong once, so patching the third copy leaves the
generator running; `11-host-seams.md` states it as seam invariant S2. **Mechanism:** one catalogue
construct, **a field required at construction**, applied to the handler object literal, so producing the
result requires calling one of two handlers and the compiler requires both to exist;
`resolveModelCatalog` returns `Promise<ModelCatalogOutcome>`, never `null`, so `if (first === null)` has
nothing left to compare and a resolver that **answers** `null` reaches `admitModelCatalog` and is
refused at `model_catalog.ts:174`. **Inexpressible** for the sentinel half, genuinely: there is no
`T | null` for a resolved `null` to collide with, and the panel's mitigation that the resolver is typed
`Promise<ModelCatalog>` is irrelevant in both directions, because the repo's own spec bypasses it with
`as never` at `behavior_model_catalog_conformance.spec.ts:96` and `row?.catalog ?? null` type-checks
whenever the Lucid column is `any`. **What is not closed:** the discarded-arm half is an **honest weak
mechanism**, in those words, because nothing in TypeScript forbids a future `if (o.ok)` with no else;
what it buys is that the four existing sites go by compile error rather than by discipline and that the
correct form is now shorter than the incorrect one, `foldOutcome` being one expression where the
`if`/`else` is four lines. The `.ok` and `=== null` scan that claimed to forbid the fifth is **deleted
rather than reworded**, because `const { ok } = outcome`, `outcome['ok']`, `== null` and
`!('detail' in outcome)` each defeat it in one line, and **a scan four one-liners defeat is worse than an
honest absence**, since it reads as coverage in review and the absence does not. **Fail posture:**
fail-closed, every fold either yielding a value or having recorded a problem, so `problems.length === 0`
can no longer coexist with "we never looked". **Mutant:** a signal-**honouring** resolver that answers
`null`, the panel's corrected example because the filed one ignores `signal` and fails
`checkCatalogAbortHonored` (`conformance.ts:762-777`) for an unrelated reason; and a resolver answering
an admissible catalog then an inadmissible one, reported by naming the second call. Both are red today
and all nine existing tests in `behavior_model_catalog_conformance.spec.ts` stay green with both defects
planted (`test(` at `:56`, `:65`, `:74`, `:78`, `:92`, `:104`, `:119`, `:135`, `:145`). Restore
`resolveOrExplain` returning `Promise<unknown>` and the `foldOutcome` call fails to typecheck on the
missing `detail`. **Null mutant:** rename the fold's `outcome` parameter to `result` at all four sites
and reflow the handler object literal onto one line; the typecheck stays green and no spec changes.
**Guard:** those two specs, and nothing at the `npm run check` level, deliberately. **Additive**,
internal helpers only; `checkModelCatalogBehavior`'s signature is unchanged and its fixture gains K1's
`config`, which is K1's break and not this one's. **Closes**
`packages/ai/src/testing/conformance.ts:706` and `:726`.

### K3. The metadata verdict rides on the image, is minted by one reader, and `undecidable` is never `stripped`

**Statement.** `ImagePrepareOutcome`'s `ok: true` arm gains a **required** `metadata: MetadataVerdict`,
which is `{ readonly state: MetadataState; readonly [verdictBrand]: true }` with
`MetadataState = 'stripped' | 'present' | 'undecidable'` and `verdictBrand` a non-exported
`unique symbol` in `image_gate.ts`, minted only by `readImageMetadataVerdict(bytes, mediaType)`.
`admitPreparedImage`'s options gain a required `metadata: MetadataVerdict`. The posture is a total
`Record<MetadataState, (preparedByHost: boolean) => MetadataDecision>`: `'present'` on a host-prepared
image is refused as `preparer_returned_metadata`; `'present'` on the no-preparer path is recorded,
counted and shipped; `'undecidable'` is counted, shipped and reported by `tenant:doctor`; `'stripped'`
ships.

**Altitude.** Two filed locations are two independent holes in one harness check, and both are instances
of a third fact neither states, that there is no metadata control in production at all. Patching the
harness twice leaves the actual leak path, a host who never calls the helper, unguarded. The review's
fatal correction is that the first draft's mechanism sat on a function the leaking path does not cross,
so the requirement moves onto the thing that **travels**.

**Mechanism**, three catalogue constructs. **A branded or nominal type** with a non-exported
`unique symbol`, so `metadata: { state: 'stripped' }` written by hand at the extract controller does not
typecheck. **A field required at construction** on `ImagePrepareOutcome`'s success arm and on
`admitPreparedImage`'s options. And `Record<(typeof CLOSED_ARRAY)[number], V>` twice: as
`Record<(typeof BUILTIN_AI_IMAGE_MEDIA_TYPES)[number], MetadataReader>` over a new closed `as const`
array of the four builtin media types, and as the posture record over `MetadataState`. JPEG reuses the
marker-chain walk at `jpegDimensions:448-477` to find APP1 rather than raw-scanning 64KB, which is
stronger and cheaper; **PNG and WebP chunk iteration is new code and this document says so**, because
`pngDimensions:432-435` reads IHDR at a fixed offset and `webpDimensions:490-511` reads one fourcc at
offset 12, so there is no walker to reuse; GIF is `'undecidable'`. Two bounds and not one:
`AI_IMAGE_METADATA_SCAN_MAX_BYTES` replaces the bare `65_536` at `conformance.ts:453`, and
`AI_IMAGE_METADATA_MAX_CHUNKS` is new, both in `constants.ts` with `MAX_` companions asserted by
`assertBoundedInteger`, because a chunk walk over hostile bytes needs a count ceiling as well as an
offset ceiling and a file of ten thousand zero-length chunks would spin under the byte ceiling alone.
`guard.ai_image_metadata_present` goes through the four-step guard act,
`AI_IMAGE_METADATA_UNVERIFIED_METRIC` counts the `'undecidable'` arm, and a `DoctorCheck` beside
`services/ai_audit_check.ts:25` reports how many images shipped unverified.

**Why the pattern becomes inexpressible.** Both `prepareImage` return sites must produce a
`MetadataVerdict` or the function does not compile, **including the no-preparer branch at `:81` that
`admitReturnedImage` never crosses**, which is exactly the branch the first draft missed. No call site
can forge one because the brand symbol is not exported, and `admitPreparedImage` cannot be reached
without one, so the verdict is consumed rather than merely carried, which matters because a brand forces
a shape and never a behaviour. The three-state record makes "I did not look" and "I looked and it was
clean" different values, which is `conformance.ts:451` stated exactly.

**What is not closed**, three residues. **The totality is over states, not over formats:**
`settings.signatures` is `readonly AIImageSignature[]` with `mediaType: string`, folded from host config
at `resolveVisionSettings:112,140`, and `image_gate.ts:14-17` says why the table is open, that image
formats arrive on the market's schedule and a host should not need a release of this library to accept
one; a record cannot be total over a `string` a host supplies at boot, so a host-declared AVIF is a
runtime lookup miss resolving to `'undecidable'`, which is the honest answer and should not change.
**This makes the silence impossible, not the leak:** a no-preparer deployment still ships whatever the
phone wrote, and what changes is that a counter climbs and `tenant:doctor` says so. And the reader can be
wrong; a brand does not force `readImageMetadataVerdict` to have parsed correctly.

**Fail posture.** Fail-closed **only where a claim was made**. A host-prepared image carrying metadata is
a preparer violating its own contract and is refused. A no-preparer image is recorded and shipped,
because the deployment made no stripping claim and the package cannot strip for it: refusing there would
fail every EXIF-bearing phone JPEG, which is the exact upload `image_prepare.ts:52-61` documents as the
reason that path exists. `'undecidable'` is counted and shipped in both populations.

**Mutant.** Four positives. (a) A preparer returning a PNG carrying an `eXIf` chunk:
`behavior_image_preparer_conformance.spec.ts` gains "a PNG that kept its metadata is caught, not
passed", and a new `tests/@guarantees/security/unit/security_image_metadata_refused.spec.ts` asserts
`prepareImage` returns `{ ok: false, reason: 'preparer_returned_metadata' }`. (b) A preparer that strips
the sample and keeps EXIF on the rotated output, the shape of the filed defect. (c) **The anti-over-fire
half**: the no-preparer path with an EXIF JPEG must return `ok: true` with `metadata.state === 'present'`
and must not refuse, so it goes red the day somebody makes the posture uniform. (d) Add a fifth entry to
`BUILTIN_AI_IMAGE_SIGNATURES` without a reader and the record fails to typecheck. **Null mutant:** rename
`bytes` to `buffer` inside `readImageMetadataVerdict`, reflow the posture record across more lines, and
add a comment containing the word `Exif` to `image_prepare.ts`; no spec and no typecheck may react.

**Guard.** The four-step act for `guard.ai_image_metadata_present`, the two compiler-checked records, and
the specs above. **Deleted**: the proposed scan asserting every `BUILTIN_AI_IMAGE_SIGNATURES` member
appears in the dispatch, since the record does it at compile time and the scan was blind to the
host-extensible half anyway.

**Breaking** for a deployment whose **host preparer** keeps metadata, which is the point: a counter does
not stop GPS coordinates reaching a vendor, and a host that installed a preparer has claimed to strip.
Additive for every no-preparer deployment. `AIImageRejectReason` is an open union carrying
`(string & {})` at `image_gate.ts:82`, so the new member reaches a host's `default` branch rather than
breaking their switch. Internally breaking for `ImagePrepareOutcome` and `admitPreparedImage`, both
internal, three call sites.

**Closes** `packages/ai/src/testing/conformance.ts:367` and `:451`.

### K4. The determinism check compares the answer, not its type tag

`samePageShapes` is replaced by `samePages(left, right)`, which switches exhaustively on the
`DocumentPage` union and compares `page.text` for `'text'` pages and `(kind, bytes.length, mediaType)`
for `'image'` pages, in sequence. **Altitude:** one filed location, stated in the panel's narrower words
rather than the finding's, per section 2c; the values are already in hand at `conformance.ts:219`, so
comparing them is not a new capability. **Mechanism, and it is not a construct from the foundation's
catalogue**: the switch is exhaustive over the two-member union with **no `default:` arm**, which is the
opposite of the fourth trap, since a default arm is what absorbs a new member and its absence is what
makes a third page kind fail to compile rather than compare as silently equal. That is the closest
relative of `Record` totality available here and it is weaker, forcing only while the declared return
type leaves the new arm no fall-through. **"Declared" is load-bearing at this site too, and it was
measured**: `samePages` compares in sequence, and written the natural way,
`left.every((page, index) => …)`, the callback's return type is inferred, a third `DocumentPage` kind is
absorbed in silence and the outer `: boolean` annotation does not reach in to stop it. Written
`left.every((page, index): boolean => …)` the same third kind is `TS2366`. The annotation on the callback
is part of this mechanism and not a formatting choice, and section 4 records the probe that separates the
two. The docblock at `:182-185` is amended in the same change,
because "order cannot be verified from here without knowing the content" confuses knowing the **correct**
order, which is impossible, with detecting that two runs **disagree**, which is trivial from the returned
values. **What is not closed, and it is most of the invariant: honest weak mechanism, and the weakest in
this rail.** The exhaustive switch makes a new page kind impossible to forget; it does not make a future
author writing a shallower comparison impossible, and no construct in the catalogue can decide "this
comparison is strong enough". What it buys is that the predicate reads the fields the contract declares,
so a paginator returning the same five text pages in a different order produces a different `page.text`
at index 0 and fails. **Image bytes are deliberately not compared**, because rasterisers are not
bit-reproducible under encoder timestamps and antialiasing, so byte identity false-fails an honest
paginator whose pages are identical. **Fail posture:** fail-loud in the harness, with no arm where
disagreement is tolerated and no acknowledgement flag, because there is nothing a host could acknowledge
that would make a nondeterministic paginator usable. **Mutant:** a paginator returning `[A,B,C,D,E]` then
`[B,A,C,D,E]`, all `kind: 'text'`; a new
`tests/@guarantees/behavior/unit/behavior_document_paginator_conformance.spec.ts` asserts that run
produces a problem, and restoring `samePageShapes` makes it green. The file does not exist yet, so writing
it is the first commit of this invariant and there is nothing to make red until it does. Anti-inert half:
a rasteriser returning the same five image pages twice with byte-identical lengths but different bytes
must **pass**. **Null mutant:** rename `left` and `right` to `first` and `second` and reflow the switch;
the new spec stays green. **Guard:** that spec, and **none at the `npm run check` level, deliberately**,
because a scan cannot decide "strong enough" and this rail will not ship one that pretends to. Also
**deleted**: the `*Fixtures` docblock-phrase architectural spec, red on day one against
`DocumentPaginatorFixtures:155-169`, whose first effect would have been to make somebody type a sentence.
**Additive** to the signature, behaviour-breaking for a host whose paginator is genuinely
nondeterministic, which is the defect being surfaced. **Closes**
`packages/ai/src/testing/conformance.ts:281`.

### K5. Reach is declared at the mount, the scope ends at the fence by construction, and the count-only set is derived from a drive

**Statement.** `routes.ts` gains `AI_ROUTE_REACH: Record<AiRouteOperation, AiRouteReach>` beside the
mount record at `:107`, which is `Record<AiRouteOperation, () => void>` today and
`Record<AiRouteOperation, () => AiMountOutcome>` once `13-config-boot.md`'s B5 lands in wave 10; the key
is the same in both shapes and only the value type moves, so this record is written against either, with
`AiRouteReach = 'authenticated' | 'anonymous_prologue'`. `mountUnauthenticated(router, path, handler)`
becomes the only way to register a route outside the authenticated `router.group(` callback, and is the
sole caller of `runAnonymouslyReachable(prologue, rest)` in
`packages/ai/src/isthmus/ai_guard_audit.ts`, whose `prologue` must return a `FenceCrossed`, a branded
value minted only by `crossFence()`, the sole wrapper of `store.claimToken`. `emitAiGuardEvent` ORs
`insideAnonymousReach()` into the existing `emitOptions.dispatch === false` path, and `TripRecipe` in
`security_ai_guard_emission_matrix.spec.ts` gains a **required** `reach` field.

**Altitude.** Section 2d: three panel corrections converging on one point, all rejecting the filed
one-line fix. The review's fatal correction is that the first mechanism claimed the mount and delivered a
hand-wrapped controller body.

**Mechanism**, four constructs. `Record<(typeof CLOSED_ARRAY)[number], V>` for `AI_ROUTE_REACH`, with
in-repo precedent four lines from the code being edited, since `routes.ts:102-107` already documents that
a name added to `AI_ROUTE_OPERATIONS` with no mount site does not compile and this makes it a compile
error at a second record too. **A branded or nominal type** for `FenceCrossed`. **A source scan in
`npm run check`**, `scripts/check-ai-anonymous-route-scoped.mjs` with `--self-test`, requiring every
`router.post(`, `router.get(` and `router.put(` call in `src/routes.ts` lexically outside the
`router.group(` callback to be the `handler` argument of `mountUnauthenticated`, and requiring
`runAnonymouslyReachable` to have exactly one caller. And **a field required at construction** for
`TripRecipe.reach` inside the already-total `TRIP_MATRIX`. The scope is `AsyncLocalStorage`, modelled on
`plugin_execution_scope.ts:34`, and the drive spec asserts the observed anonymous-prologue guard set is a
**subset** of the declared one, replacing the hand-named assertion at `:1472`.

**Why the pattern becomes inexpressible.** A second anonymous route cannot be mounted without the scope,
because the scan refuses it, and a guard added anywhere inside the prologue inherits the scope whether or
not anybody classified it. A guard id added to the registry cannot reach the matrix without a `reach`
declaration. And the scope cannot end at a line somebody chose: `prologue` must return a `FenceCrossed`,
and the only thing minting one is `crossFence()`, the sole wrapper of `claimToken`, which
`ai_companion_controller.ts:297` already calls "the fence".

**The rebuttal, mechanised rather than argued.** The review calls it a defect that a guard added at step
5, 6 or 7 of the handoff sequence does not inherit the scope. It is the design. `claimToken`
(`ai_companion_controller.ts:356`) is one atomic delete that succeeds only for a caller presenting a
token this package minted and has not yet burned, so a post-fence guard is not floodable by an
unauthenticated attacker and **should** broadcast; suppressing it would cost alerting fidelity for
nothing. What was fair in the objection is that the scope's end was a judgement, and the brand turns the
judgement into a type.

**What is not closed**, three residues. The scope is ambient state, mitigated by monotonicity: ORing into
the suppression path can only ever suppress a broadcast and never enable one, so a mis-scoped region is a
loss of alerting fidelity and never a starvation vector. The reach spec enumerates from a **drive**, so
its completeness is the drive's branch coverage and not static reachability, and a guard on a prologue
branch the drive never takes is unobserved; static reachability from a route to a guard emission crosses
a dynamic `import()` and a container-resolved rate limiter, so no static scan can decide it and this
document does not claim one can. And **the two records are exactly as total as `AiRouteOperation` is
closed**, which this design no longer inherits from the docblock at `routes.ts:102-107` but reads at the
declaration: `mount_gate.ts:30-37` is a seven-member union with no tail, per section 1. The two records
are the whole set, and that is a census rather than an impression:
`grep -rn "Record<AiRouteOperation" packages/ai/src` returns one hit today, the mount table at
`routes.ts:107`, whose value type B5 changes and whose key it does not, and `AI_ROUTE_REACH` is the
second. If that type ever grows a `(string & {})` tail the way `AiRouteCriterion` deliberately has, both
degenerate into index signatures, which is the foundation's second trap arriving through a type nobody
edited, and both re-key on `(typeof AI_ROUTE_OPERATIONS)[number]` in the same change. Section 8 keeps
that as a standing rule rather than an open question.

**Fail posture.** Fail-safe on the observability rail, and note what is not at stake: every trip is
recorded either way, because the counters and the per-tenant metric sink sit ahead of the limiter
(`guard_audit.ts:284-302` against `:307-309`) and the drop is itself counted at `:312-313`. Severity
**medium**, per all three lenses.

**Mutant.** Four positives. (1) Remove `mountUnauthenticated` from `routes.ts:93` and mount `handoff`
bare: the scan goes red. (2) A new
`tests/@guarantees/security/unit/security_anonymous_route_never_broadcasts.spec.ts` drives
`AiCompanionController.handoff` with a syntactically valid bogus token and one fixed session id,
`ISTHMUS_BUDGETS.warn * 3` times, **with `config.ai.rateLimit` configured**, then asserts a co-severity
`warn` guard still dispatches. That configuration is a precondition and not a detail: without it
`DISABLED_AI_RATE_LIMITER` (`ai_rate_limiter.ts:147-150`) returns at `:101` and emits nothing, and the
spec passes for the wrong reason forever. (3) Have `crossFence` return a plain boolean and the `prologue`
signature fails to typecheck. (4) Add a guard id to `AI_GUARD_REGISTRY` without a `TRIP_MATRIX` entry,
already a compile error, and then without a `reach` on the entry, a new one. **Null mutant:** rename
`prologue` to `beforeFence`, reflow `AI_ROUTE_REACH` across more lines, and add a comment containing
`router.post(` inside the group callback; neither the scan nor the typecheck may react, because the scan
matches call expressions and not comment text.

**The inert guard this replaces.** `security_ai_guard_emission_matrix.spec.ts:1472-1503` is green today
with the defect present, because it floods `guard.ai_companion_token_invalid` **by name** and asserts
`captured.length === 0`, which `guard.ai_rate_limited` being broadcast-by-default leaves untouched. Its
own comment at `:1475-1479` diagnoses exactly this failure one level up, that a guard which takes its
boundary from the constant it is testing is not a guard, and then takes its boundary from a hand-typed
guard id.

**Guard.** `check-ai-anonymous-route-scoped.mjs` in `npm run check`, the two compiler-checked records, and
the drive spec with the subset assertion. The existing four-step act is untouched.

**Additive.** No published type changes, and `dispatchPolicy` keeps its meaning and its one entry. This
invariant is a **first consumer** of the kernel's `dispatch: false` flag, and that is fine: the
objection was never to the transport being per-call-site, since the kernel flag is the only transport
there is. It was to the **decision** being per-call-site, and the decision moves to the mount. **"A" and
not "the", now that K5 lands in wave 9:** `14-companion.md`'s P2 makes the same first-consumer claim, and
with both in one wave the claim is true of whichever lands first and false of the other, which is worth
nothing to argue about and worth one word to stop asserting. The control both documents share:
`grep -rn "dispatch: false" packages/ai/src packages/core/src` returns zero today.

**Closes** `packages/ai/src/isthmus/ai_guard_registry.ts:220`.

### K6. A metric family declares what its absence means, and the replication reader has three states

`AiMetricSources.replication` becomes `() => AiReplicationReading`, where `AiReplicationReading` is
`{ state: 'not_configured' } | { state: 'unmeasured'; reason: 'never_read' | 'read_failed' } | { state: 'measured'; worstLag: number; laggingTenants: number }`,
cluster 9's three-state vocabulary verbatim so the compliance control (`ai_compliance_controls.ts:141`),
the downgrade rule (`:149`) and this family read one carrier. `ai_audit_replication_lag_seq` is emitted
only for `'measured'`, preserving the documented meaning of its absence, and a new gauge
`ai_audit_replication_measured{reason=…}` is emitted for every state except `'not_configured'`, its name
a constant in `constants.ts`. Every `FAMILY_HELP` entry (`ai_metric_counters.ts:291`) becomes
`{ readonly help: string; readonly absence: MetricAbsenceMeaning }` with
`MetricAbsenceMeaning = 'unwired_only' | 'no_meaning' | 'not_applicable'`, `absence` required.
**Altitude:** the metric arm of cluster 9's four-defect root, that the question "is the audit trail
replicated off-site?" was never given a carrier, so every reader signals it by the **absence** of a lag
number and absence also means the read failed; three readers patched separately produce three readers
that still cannot say "I do not know", and naming the type the way the compliance domain names it is the
point. **Mechanism:** one catalogue construct, **a field required at construction** for `absence`, so a
family added without saying what its absence means does not compile and **no phrase is parsed anywhere**.
The reader's half is a plain narrowed return type rather than a catalogue construct, and this document
says so: `AiReplicationReading` has no `undefined` member, so the four `return undefined` sites at
`readReplication:510-521` stop compiling one by one. **The future-fourth-state half is where the review
caught this rail carrying a rating across a boundary it does not survive, and the repair is in the
mechanism and not in the wording.** The emission moves out of `aiMetricFamilies`'s body into
`replicationFamilies(reading): readonly SatelliteMetricFamily[]`, a switch with **no `default:` arm**
where every arm returns and the caller spreads the result into `families`, and **the return annotation is
the load-bearing part of that sentence**: with it, a fourth `AiReplicationReading` member is `TS2366` at
the helper. Left where the first draft implied it, as the `families.set(...)` statement at
`ai_metric_counters.ts:433` inside a function that returns at `:448`, the same switch with no `default:`
arm absorbs a fourth member **silently**, and that is measured rather than argued: section 4 records the
probe. The construct that also forces in statement position is `const exhaustive: never = reading` in the
fall-through, `TS2322`, and the helper is preferred only because it needs nothing remembered at the call
site. K4's condition is restated here in full rather than cited, because the condition **is** the
mechanism: a switch with no `default:` arm forces only where the enclosing declared return type leaves
the new arm no fall-through, and K6's site did not have that until this change gave it one. The producer
already holds both discriminants it discards, so this is a wiring change and not new information.
**Inexpressible:** the collapse the finding
describes is four `return undefined` statements, each of which becomes a named state chosen at one
switch. **What is not closed: honest weak mechanism for the general half, in those words**, because the
`absence` field forces a future family author to **write** the meaning and does not force their reader's
return type to match what they wrote; what it buys is that the two facts are adjacent and typed, so a
reviewer compares two declarations rather than a declaration against a prose sentence four hundred lines
away, and what would close it is a mapped type over `FAMILY_HELP` constraining each family's reader
signature by its `absence` member, buildable and not costed here. Second residue: an operator can still
fail to alert on the new gauge, and what changes is that `absent(ai_audit_replication_lag_seq)` becomes
decidable, meaning wired and blind when paired with `ai_audit_replication_measured == 0` and nothing
wired when the gauge is absent too, where today those two are the same observation. **Fail posture:**
fail-open on the scrape, deliberately and unchanged, a throwing reader still costing only its own family
and never the endpoint, already pinned at `behavior_ai_metric_families.spec.ts:173`; what changes is that
the failure has a name on the wire instead of being silence. **Mutant:** wire a `replication` reader that
always throws on a deployment where `replicator.configured === true`, and that file gains "a replication
destination that has never answered is reported as unmeasured, not as unwired", asserting
`ai_audit_replication_measured{reason="read_failed"} == 1` with `ai_audit_replication_lag_seq` absent;
anti-inert half, a deployment with `replicator.configured === false` must emit **neither** family; add a
fourth member to `AiReplicationReading` and `replicationFamilies` fails to typecheck with `TS2366`, its
annotated return being what makes that true, with the negative control stated beside it because it is the
reason the helper exists at all: the same switch inlined back into `aiMetricFamilies`, where the emission
is a statement, compiles clean; add a family to `FAMILY_HELP` without `absence` and it fails to
typecheck. **Null mutant:** reword the `help` string of `ai_audit_replication_lag_seq` from "ABSENT
when" to "omitted when"; nothing may react, which is the entire point of deleting the phrase scan. There
is **no inert guard to report because there is no guard at all**: control, `grep -c "replication"` over
`behavior_ai_metric_families.spec.ts` returns 0 against 20 `test(` hits in the same file, and
`replication` is the one `AiMetricSources` member with no spec. **Guard:** those two specs plus the
compiler-checked `absence` field; **deleted**, the `"ABSENT when"` literal-string rule in
`ai_metric_families_documented.spec.ts`. **Internal, one caller:** `AiMetricSources` is not published,
since `packages/ai/package.json` exports carry no `./isthmus` and a grep for `metric`, `isthmus` or
`AiMetricSources` in `src/index.ts` returns zero hits against a control of `AIImageSignature` at `:65`
and `AI_CONTRACT_VERSION` at `:181` in the same file; the only consumer is
`providers/ai_provider.ts:141,849` and no host wired its own reader, so the first draft's breaking
framing and its open decision are both withdrawn. Only the panel-surviving half is closed: the cold-start
empty scrape at `providers/ai_provider.ts:816-819` is an explicitly reasoned, self-healing trade all
three lenses said to drop, and its becoming `'unmeasured'` with reason `'never_read'` is a bonus rather
than the goal. **Closes** `packages/ai/src/isthmus/ai_metric_counters.ts:514`.

### K7. A comparison override is resolved once, and a key is either applied, refused as mis-keyed, or reported as foreign

`scoreExtraction` stops reading `comparisons[leaf.path] ?? 'exact'` inline, and
`resolveComparisons(schema, comparisons)` becomes the only reader, returning
`{ byLeaf: ReadonlyMap<string, EvalComparison>; misKeyed: readonly string[]; foreign: readonly string[] }`
from one pass over `extractSchemaLeaves(input.schema)` and `schema.exactFields`. `scoreExtraction` throws
the same `TypeError` shape as `eval_score.ts:184` when `misKeyed.length > 0`, and carries `foreign` out on
`EvalDocumentScore.foreignComparisons` alongside the applied comparison per field. **Altitude:** `:182`
and `:195` are two ends of one loop, since the validation pass at `:182-190` already walks every entry,
already holds `schema.exactFields` and rejects exactly one mis-declaration, while the leaf set it needs
for the neighbouring one is built one line below at `:193`; filing them as two patches produces a
validation pass that checks two of the three ways an override can be wrong. **Mechanism**, a total
function, honestly rated and **not a catalogue construct**: the three-way split is decidable, a key being
`byLeaf` when it equals a declared leaf path, **mis-keyed** when its first path segment, up to the first
`.` or `[`, equals the first segment of some declared leaf but the whole key matches none, and
**foreign** otherwise; the premise holds because of the three facts in section 1's evals bullet.
**Inexpressible:** the silent drop is unspellable because there is no `??` left, every key landing in
exactly one of three buckets and two of them being fields of a return the one caller must read. **What is
not closed: honest weak mechanism**, in those words, because a future author can still write
`const { byLeaf } = resolveComparisons(…)`; what makes that harder is that it is a destructure a reviewer
can see rather than an absence nobody can see. **Fail posture:** fail-closed for a mis-key,
report-and-continue for a foreign key, **and this is the change the review forced**, because
`scoreExtraction` is a published export from `src/testing/index.ts` and `EvalExpectation` is per-document
with its own `schema` name (`eval_score.ts:51-65`), so a host holding one shared `comparisons` map across
sibling schemas is benign today and scores correctly today, and throwing on that population is a required
rewrite of the host's harness rather than an escape hatch. The namespace split refuses exactly the
population that is wrong and traces the one that is merely unused. **Mutant:**
`comparisons: { 'lines[0].total': 'normalized' }` against a schema whose leaf is the index-free
`lines[].total`, the panel's corrected trigger, mis-keyed because it shares the root `lines`;
`behavior_eval_score.spec.ts` gains "an override addressed at no declared leaf of this schema is refused,
exactly as one contradicting an x-exact mark is", beside the existing `:219` and `:227`, both of which
stay green with the defect planted, which is why it shipped. A typo `lines[].totl` gets the same refusal.
**Anti-inert, and it is the review's population:** `comparisons: { 'supplier.name': 'normalized' }`
against a schema with no `supplier` root must not throw, must score identically to today, and must appear
in `foreignComparisons`. The originally filed scenario, a renamed schema field, does not reproduce as a
silent wrong score, because `occurrences()` walks the new leaf's steps over the old-shaped
`expected.value` and every occurrence comes back `spurious` or `absent`, so the rename already fails
loudly. **Null mutant:** rename the loop variable `path` to `key` and reflow the returned object literal;
no spec may change. **Guard:** those specs, and **none at the `npm run check` level**, since this is a
pure function on a non-gating tier and a scan would add nothing a spec does not. **Additive** to the
module's exports and to `EvalDocumentScore`, whose new field breaks only code constructing one, of which
there is none outside tests; behaviour-breaking only for a corpus carrying an override aimed at this
schema that matches no leaf, which is a corpus producing a wrong score today. Severity stays **low** on
both locations, the blast radius being the opt-in, non-gating evals tier behind `REQUIRE_EVAL_SET`, so
the output is a misleading report rather than a production behaviour, though it can still push a family
below its `floors.json` bar (`eval_corpus.ts:90-101`) and make the tier red for a reason the report does
not name. **Closes** `packages/ai/src/testing/eval_score.ts:182` and `:195`.

## 4. What the adversarial review changed

The diagnosis survived and the mechanisms did not, which is worth stating plainly in the rail that makes
guards for a living.

**Four mechanisms were enforced by a name, and a rename defeated each.** K1's negative half was a regex
over function names forbidding `conformance.ts` to declare a local matching
`(check|admit)[A-Za-z]*(Shape|Return|Page|Prepared)`, which a rename, a `const`-arrow the `^function `
anchor does not match, or an inline into the caller's body each defeats. K2's durability was a scan
forbidding `.ok` member access and `=== null` comparison, defeated by `const { ok } = outcome`,
`outcome['ok']`, `== null` and `!('detail' in outcome)`. K6's keyed on the literal phrase `"ABSENT when"`
inside the help text, so a family whose help says "omitted when" or "not emitted if" escapes silently.
And K4's fixture-adequacy guard asserted that each `*Fixtures` docblock contained a particular sentence.
**All four were deleted rather than reworded, and two left nothing behind on purpose.** K1 and K2
re-mechanised onto the carrier, where a `SeamProblem` brand makes a hand-written string unassignable
regardless of what the enclosing function is called; K6 onto a required field. For K2's discarded-arm
half and K4's depth half there is no construct at all, so those become known-uncaught rows with tickets.
**A scan four one-liners defeat is worse than an honest absence**, because it reads as coverage in review
and the absence does not.

**A guard was assigned to a document it cannot read.** The first draft pointed `check-docs-code.mjs` at
the prose sentence at `docs/guides/satellites/ai.md:2393`. That script extracts fenced `ts` and
`typescript` blocks and typechecks their imports against built declarations
(`scripts/check-docs-code.mjs:1-31`); it cannot see prose, so the divergence could be planted back and it
stays green. No scan is assigned to that sentence now: what makes it true is the code, what pins it is the
iff-table spec, and the sentence is amended to name its precondition, that the fixture carries the
deployment's config.

**The fatal finding: a mechanism placed at a function the failure does not cross.** K3's first draft put
the metadata verdict inside `admitReturnedImage` and wrote, in its own inexpressibility field, that the
check "is inside the one admission every prepared image passes through, including the no-preparer path".
The no-preparer branch returns at `image_prepare.ts:72-82` and never reaches `:119`. The sentence was
false about its own mechanism, so the verdict moved onto the **carrier**, a required field both return
sites must produce. `11-host-seams.md` records this beside K5's twin failure, where "resolved at the
route" turned out to be a wrap inside a controller body with nothing deriving it from `routes.ts:93-96`,
and draws the general lesson: **a control enforced in a wrapper somebody remembers to call is enforced
only where they remembered.**

**And the version of that mechanism which would have been true was worse.** Running the metadata reader
on the no-preparer path under a uniform fail-closed posture refuses every JPEG arriving with an EXIF
block, which is every phone photograph, which is the exact upload that path exists to serve. That break
was in the first draft's mechanism and not in its open decisions. The material to avoid it was already in
the tree and the design had missed it: `preparedByHost` at `image_prepare.ts:47` exists precisely to
record that an image was sent unrotated and unstripped, so the posture became asymmetric and no phone
upload starts failing.

**A totality claim was moved off an axis where it is impossible.** The first draft claimed a format added
to `BUILTIN_AI_IMAGE_SIGNATURES` without a reader would be a compile error, but production dispatches on
`matchImageSignature(bytes, settings.signatures)` over a table `image_gate.ts:14-17` deliberately keeps
open. Totality moved from formats, where it cannot exist, to states, where it can. That is the
foundation's second trap in a second dress: a record cannot be total over a vocabulary the host extends at
boot.

**The largest change came from a gap no invariant named**, section 2a, which is why the first draft's
promise that the five checker signatures would not change had to be **withdrawn**. Collapsing the rules
while leaving the bounds divergent is a smaller lie in a harder place to see.

**One breaking cost was weighed that did not exist.** K6 was costed as a break to a published interface
and carried an open decision asking the user to weigh it; `AiMetricSources` is on no published export, has
one consumer, and no host ever wired a reader. Symmetrically, K7 named the panel's one substantive
objection and then adopted the remedy the objection rules out, throwing on a shared cross-schema map that
is benign and scores correctly today; the namespace split refuses only what is wrong and traces what is
merely unused.

**One half was rebutted and then mechanised anyway.** The review called it a defect that a guard added
past the fence does not inherit the anonymous scope. It is the design, for K5's stated reason. What was
fair in the objection is that the scope's end was a line somebody chose, so the rebuttal was converted
into a type: `prologue` must return a `FenceCrossed`. **A rebuttal that survives is still worth
mechanising**, and that is the most transferable thing here.

**Three factual slips were corrected before they could reach a plan.** `AsyncLocalStorage` appears in
seven files under `packages/core/src` and not four, which strengthens the "do not invent a scoping
mechanism" argument rather than weakening it. `behavior_model_catalog_conformance.spec.ts` has nine tests
and not eight. And the inert-guard anchor for the metadata check blamed `SAMPLE` at
`behavior_image_preparer_conformance.spec.ts:43` when the function never reads the sample; the causal line
is `:51`. A plan item written from the original anchor would have changed the wrong line, which is why
anchors in this bundle are re-verified rather than copied.

**The bundle-wide reconciliation was a second pass over the thirteen rails together, and it changed three
more things here.** The first pass reviewed this rail against the tree. The second reviewed it against
its siblings and against a compiler, and everything below came from that pass rather than from the panel.

**A rating was transplanted across a position boundary, and a compiler settled it.** K6 asserted that a
fourth `AiReplicationReading` member "fails to typecheck" and rated the mechanism "exactly as K4's is",
which imported K4's rating while leaving K4's condition behind, and K4's condition is the part that does
the work. At K6's site the condition did not hold. The producer is `readReplication`
(`ai_metric_counters.ts:510`), whose widened return type genuinely forces its four `return undefined`
sites, but the consumer that switches on `reading.state` is at `:433`, inside
`aiMetricFamilies(sources): SatelliteMetricFamily[]`, where the replication handling is a side-effecting
`families.set(...)` statement and the function returns at `:448`. Three probe files under this package's
own `compilerOptions`, compiled with the repo's own `tsc` 6.0.3, separate the cases: the four-member
union with a three-arm switch and no `default:` arm in that statement position **compiles clean, with no
diagnostic**; the same union in a helper with an annotated non-`undefined` return type where every arm
returns is `TS2366`; and the statement-position switch followed by `const exhaustive: never = reading` in
the fall-through is `TS2322`. So the construct K6 named exists and its site did not have it. The
mechanism moved onto `replicationFamilies(reading): readonly SatelliteMetricFamily[]`, and the sentence
"rated exactly as K4's is" is gone, replaced by the condition written out where it is claimed. **Two more
probe files caught the same hazard one invariant away**: K4's `samePages` compares in sequence, and the
natural `left.every((page, index) => …)` leaves the callback's return type inferred, at which point a third
`DocumentPage` kind is absorbed silently even though the outer function is annotated `: boolean`;
annotating the callback flips it to `TS2366`. K4 now says so, because a mechanism that depends on an
annotation nobody was told to write is a mechanism that survives review and not the first refactor.

**A wave label was claimed for a whole rail, and one invariant could not honour it.** The document opened
"Wave 11" as a flat property of seven invariants while its own fix-order row required K5 to land first or
in the same change as work that `19-execution.md` puts in wave 9. Two documents agreed on the ordering and
only the label was wrong, so the label gave way: K5 is wave 9 and the rest of the rail is wave 11.
`19-execution.md` needed no change, its wave 9 line already naming the anonymous dispatch policy and its
wave 11 body naming only the conformance-strictness change. The row's authority was wrong on its face as
well, claiming `19-execution.md` section 1 lists K5 third among the five orderings that are not
preferences. Section 1's third ordering governs the rate limit and the bucket key and never names K5, the
mount or reach. What it does name is the flood cost, which K5 inherits by being the thing that suppresses
the flood, and that is what the row says now. **A citation that upgrades a constraint by naming an
authority is worth checking against the authority**, because the constraint here was right and the
sentence supporting it was not, and a reader who checked would have found the row unsupported and might
have concluded the ordering was too.

**A record was described in a shape one wave stale.** K5 anchored its precedent argument to
`Record<AiRouteOperation, () => void>` at `routes.ts:107`, and `13-config-boot.md`'s B5 rewrites that
table to `Record<AiRouteOperation, () => AiMountOutcome>` in wave 10. Nothing breaks, and saying so
precisely is the point: the argument is about the **key**, which neither change touches, so it survives.
Neither document's fix-order table carried the other, which is the defect, and section 5's seventh row is
the repair. While there, open decision 4 was answered from source rather than left to the wave:
`AiRouteOperation` is a seven-member union with no `(string & {})` tail at `mount_gate.ts:30-37`, and
`AI_ROUTE_OPERATIONS` is derived from it at `:51-59`, the reverse of the pairing direction the
foundation's twelfth rule describes.

## 5. Fix order

Six constraints, generated into `FIXORDER.md`, two of them **marked** as crossing rails, **and a seventh
that is here and not there.** `FIXORDER.md` is generated from the analyses, which were not re-run, so the
last row below appears in this document alone: the cross-rail reconciliation found the adjacency after the
analyses were sealed. That row must not be hand-edited into the generated table, and this document is
where it lives, exactly as `13-config-boot.md` does for its own withdrawn premise. **And the marked count
is not the census.** `FIXORDER.md` marks two `CROSS` rows for this rail, the two whose cells carry
another rail's `D<n>-I<n>`. The K5 row crosses into `14-companion.md`'s P1 and P2 and is **not** marked,
because its second cell names cluster 2's findings rather than `D8-I1`, which is exactly the heuristic
bound `19-execution.md` section 3 publishes next to the mark. Counting the seventh row, which the
generator never saw, this rail carries **at least four** cross-rail constraints against two marks, and
the cluster 9 row is a fifth if a row naming a finding at both ends counts as one. Nothing here is
hand-edited into the generated table; the correction lives in this sentence, where a reader comparing
the two can see it.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **`D3-I2`** (`runHostCallback` and `HostCallOutcome`, with `composeDeadlineSignal` and `raceDeadline` removed from `host_deadline.ts`), in `06-extraction.md` as X2 | **K1 and K2** | The row the review found missing. `D3-I2` rewrites the caller-abort, deadline and threw discrimination in `image_prepare.ts:84-99`, `document_paginate.ts:122-143`, `structured_output.ts:264-285` and `model_catalog.ts:126-142`, the same four blocks K1 repoints the harness at, and it is the source of the `{ok:false; cause; detail}` shape `foldOutcome` and `problemOf` are typed against. Repointing first means writing the harness against a failure arm about to be replaced, then rewriting every fold. Land `D3-I2`, then K2, then K1. |
| **`D3-I7`'s decision on `paginateDocument`** (wire a request-path caller, or refuse `config.ai.documents` at boot), in `06-extraction.md` as X7 | K1's repointing of the paginator harness | Cluster 14 names that rail orphaned: `paginateDocument` has one hit in `packages/ai/src`, its own definition, against a control of `prepareImage` at three hits with a real consumer at `ai_extract_controller.ts:117`. `D3-I7` landed on an **import-graph** reachability scan walking from the declared entry points, and `./testing` **is** one, so a harness importing `paginateDocument` first makes the module reachable and the scan reads green over a rail with no production caller. Either the wire-or-refuse decision lands first, or the scan must carve `src/testing/index.ts` out of its entry-point set; ordering it first is cheaper and needs no carve-out. |
| **K2** (the fold, and the deletion of the three `*OrExplain` helpers) | K1's repointing of the catalog harness | Repointing at `resolveModelCatalog` while `resolveOrExplain`'s `null` sentinel survives yields `ModelCatalogOutcome \| null` and reproduces the exact collision in a new place. The two land together, with the fold written first. |
| **K1** (the structural repoint **and** the settings-carrying fixtures) | K3 (the metadata posture) | K3 puts the verdict on `ImagePrepareOutcome` and changes request-path behaviour. Doing it before the harness calls production means writing the three-state verdict twice, once in each copy, which is the defect being closed. The settings half is part of this prerequisite and not a follow-up: K3's posture reads `preparedByHost`, which only the production outcome carries, so a harness still calling `preparer.prepare` raw cannot see it at all. |
| **K5** (reach declared at the mount) | The `companion.handoffPerMinute` wiring and the bucket-key fix, cluster 2 | Cluster 2's own words: `guard.ai_rate_limited` is currently latent because the configured limit is never enforced, so wiring the limit is what makes the guard start firing from anonymous traffic and starts the starvation. K5 is a strict reduction in broadcast and is safe to land alone, so it lands first or in the same change and never after. **This is the row that moves K5's wave, and the citation behind it is corrected here.** The wiring is `14-companion.md`'s P1 and P2 and that rail is wave 9, so a K5 labelled wave 11 cannot satisfy a row it states itself; the ordering is the fact and the label is what gives way, which is how `14-companion.md` files it and how this document settles it. `19-execution.md`'s wave 9 line already accommodates it, "the bucket key and the anonymous dispatch policy land **with** the rate limit, never after", and its wave 11 body names only the conformance-strictness change, K1, so nothing there has to move. **Not a preference, stated accurately:** section 1's third ordering governs the rate limit and the bucket key and does not name K5, reach or the mount. What it names is the cost, a flood that exhausts the shared `warn` window and silences twenty-nine other AI guards, and K5 is the thing that suppresses that flood, so it inherits its urgency from the same mechanism rather than from being listed there. Landing it in wave 9 also means `14-companion.md`'s `check-ai-anonymous-guard-dispatch.mjs` is never written, per the paragraphs that close P2 there. |
| **Cluster 9's `#1006`** (a real `offsiteReplication` input at `ai_compliance_controls.ts:141`) | The compliance **consumer** of K6's three-state | While `offsiteReplication` is a literal `false`, every attestation already says "no confirmed copy" and the downgrade at `:149` argues about a verdict decided at `:141`. The **metric** arm of K6 is independent and may land first; the shared `AiReplicationReading` carrier is introduced once, by whichever goes first, under cluster 9's name. |
| **Neither, and saying so is the row:** K5's `AI_ROUTE_REACH` and `13-config-boot.md`'s B5, which rewrites the same table's value type to `Record<AiRouteOperation, () => AiMountOutcome>` | Each other, in either order | The seventh constraint, and the one the generated table does not carry. K5 is wave 9 and B5 is wave 10, so K5 lands first, and nothing depends on that: both read the **key**, `AiRouteOperation`, and neither touches it, so the value-type change cannot invalidate the reach record and the reach record cannot invalidate B5's totality. What the row forbids is the thing that nearly happened, each document describing the table in the other's absence: K5's precedent argument, in-repo precedent four lines from the code being edited, is an argument about the key and stays true through B5, and this document had it written against `() => void` as though that were permanent. If the union ever grows a `(string & {})` tail, both records re-key on `(typeof AI_ROUTE_OPERATIONS)[number]` in one change, per section 8. |

## 6. Acceptance

**The red-first specs.** `behavior_document_paginator_conformance.spec.ts` **does not exist**, and writing
it is the first commit of K4: the `[A,B,C,D,E]` then `[B,A,C,D,E]` paginator must be demonstrated failing
against `samePageShapes` before `samePages` is written.
`behavior_provider_conformance_matches_registration.spec.ts` asserts the iff over a table with
`MockAIProvider` on the non-throwing side, red first because today the two sides are tested in separate
groups over separate inputs. The bounds case reports `paginator_exceeded_bound` for a 2500-character page
against `config.documents.maxPageChars: 2000` and not against the default, and **both halves are the
acceptance**, because the difference between them is the defect. `security_image_metadata_refused.spec.ts`
asserts `{ ok: false, reason: 'preparer_returned_metadata' }` for a host-prepared image **and**
`ok: true` with `metadata.state === 'present'` for the no-preparer EXIF JPEG, neither alone being
acceptance. `security_anonymous_route_never_broadcasts.spec.ts` runs **with `config.ai.rateLimit`
configured**, without which `DISABLED_AI_RATE_LIMITER` returns at `ai_rate_limiter.ts:101` and the spec is
green for a reason unrelated to reach, **and it ships in wave 9** with `14-companion.md`'s P1 and P2
rather than in this rail's wave, per section 5. `behavior_ai_metric_families.spec.ts` gains the
unmeasured case and
the anti-inert `replicator.configured === false` case; `behavior_eval_score.spec.ts` gains the mis-key
refusal and the foreign-key pass-through. Both new scans are registered in `scripts/check.mjs` with
`--self-test`.

**The fifth step, which is where this rail earns its place.** None of the above finishes a guard.
Discipline rule 8 says adding a guard is a five-step act and the fifth is **a mutant in the corpus naming
that guard**, because a guard nobody has watched fail is not a guard.

- **The two new scans are Mode A mutants**, per `18-verification.md` section 3: each ships split into a
  pure auditor taking `{path, source}[]` and a runner that discovers real files, so the mutant is the real
  file with its anchor edited in memory and there is nothing to revert. **`--self-test` is not the fifth
  step and must not be counted as one.** A self-test proves the auditor rejects a string the author wrote;
  a mutant proves it rejects the real file, mutated at an anchor that still matches today. The second
  claim is the one that goes stale when code moves, and `check-ai-invariant-5` went blind for months on
  exactly that difference.
- **Eight compile-error claims are Mode B mutants**, seven when this document was first written and an
  eighth added by the reconciliation, because K4's third-page-kind claim is a compile-error claim and was
  not on the list: a `string` pushed into
  `SeamProblem[]`; a `prepareImage` return site with no `metadata`; a `foldOutcome` call with no
  `onRefused`; a fifth `BUILTIN_AI_IMAGE_MEDIA_TYPES` entry with no reader; a fourth
  `AiReplicationReading` member against `replicationFamilies`'s **annotated** return, and a third
  `DocumentPage` kind against `samePages`'s **annotated** `.every` callback, both of which are silent
  without the annotation and are the two mutants in this list whose anchor is a type annotation rather
  than a value; a `FAMILY_HELP` entry with no `absence`; an `AI_ROUTE_OPERATIONS` name
  with no `reach`. Each requires a diagnostic **in the mutated file** and never merely a non-zero exit,
  because a shadow tree that fails to resolve its dependencies also exits non-zero and would score every
  mutant as caught. Never `--incremental`.
- **`guard.ai_image_metadata_present` is Mode C**, on top of the four-step act, because the property is
  that the emission precedes the refusal.
- **Every invariant in section 3 carries a null mutant and each is written out there.** They matter more
  here than anywhere else, because two of the four deleted mechanisms were phrase and name scans, and a
  scan that flags a comment containing a forbidden word is exactly the guard that passes the whole corpus
  by flagging everything.
- **The deletions are accounted for honestly.** Three patterns leave this rail with no guard at all: a
  future `if (outcome.ok)` with no `else` in the harness, a future author writing a shallower `samePages`,
  and a `FAMILY_HELP` entry whose declared `absence` does not match its reader's return type. Each becomes
  a `caughtBy: { kind: 'none' }` row with a ticket, which is what `18-verification.md` built that arm for.
- **The boundary is a boundary.** `18-verification.md` owns the corpus, its ledger, its census golden and
  its plant-and-revert protocol; this document owns the harness that runs against a host's seams. This
  rail does not get to declare the corpus adequate on the strength of having supplied mutants to it.

**Green.** Eleven locations closed and `COVERAGE.md` still reading 183 of 183. Each of the three deferred
conformance seams, `FIELD_PREDICATE_CONTRACT_VERSION`, `REFERENCE_RESOLVER_CONTRACT_VERSION` and
`EXTRACT_REVIEW_CONTRACT_VERSION`, named in the scan's data file with a ticket rather than an allowlist,
so the scan is loudly incomplete on the day it ships instead of quietly complete. And the
conformance-strictness announcement written and dated in the wave's own pull request description, because
`03-public-surface.md` makes it a release artifact and not a changelog line.

## 7. Honesty bound

**The bound binding the whole bundle applies here with exactly one exception, and the exception is the
reason the bound exists.** Every claim in this document that a guard goes red, that a call site stops
compiling, that a spec stays green with a defect planted, or that a null mutant leaves a scan silent was
**read from spec source and from production source during the design pass**. Converting those readings
into observations is work item one of `18-verification.md`, and until it is done the mechanism half of
this rail is a set of hypotheses with file and line numbers attached. It matters most for the three
claims doing the heaviest lifting: that `SeamProblem[]` makes a string push a type error, that a required
`metadata` field makes both `prepareImage` return sites fail to compile without a verdict, and that
`foldOutcome`'s required `onRefused` is a call-site error when omitted. All three are standard
TypeScript. None was executed.

**The exception is the switch with no `default:` arm, and it was executed because a sibling lens doubted
it.** Five probe files under this package's own `compilerOptions`, compiled with the repo's own `tsc`
6.0.3, are the only claims in this rail that were run rather than read, and **the first thing running
them did was refute the document**: the four-member union with a three-arm switch and no `default:` arm
in a statement position compiles clean, which is the position K6's site had. The annotated-helper form is
`TS2366`, the `const exhaustive: never` form is `TS2322`, K4's unannotated `.every` callback is silent
and its annotated twin is `TS2366`. Section 4 records what moved. The transferable part is the ratio:
two of this rail's eight compile-error claims were executed, **one was false as written and the other was
true only under a condition the document had not stated**, and the remaining six are unexecuted. Their
standing today is the standing those two had the moment before anybody ran them.

**The fixture now carries a config block and nothing proves it is the block the host deploys.** K1(b)
closes the defaults-versus-configured divergence and not the harness-versus-runtime one, because a unit
spec has no app. The integration-tier helper that would close it is costed and not designed here.

**Four halves are honest weak mechanisms in their own words**, and section 3 says so each time: K2's
discarded arm, K4 in its entirety, K6's general half and K7. They make the bug less likely and none makes
it unwritable, and a scan cannot decide "this comparison is strong enough", so this rail ships none that
pretends to.

**Two totality claims rest on somebody else's closedness, and one of the two was checked.** K5's route
records are exactly as total as `AiRouteOperation` is closed, which this document originally inherited
from the shipped docblock at `routes.ts:102-107` and now reads at the declaration, `mount_gate.ts:30-37`,
a seven-member union with no tail. What is still inherited is the future: nothing here stops that union
growing a `(string & {})` tail, and the defence the day it does is section 8's standing rule rather than
a mechanism. K3's builtin-format record is total over four media types while every host-declared format
resolves to `'undecidable'` at runtime, which is correct and can never be a compile error.

**Two evidence claims rest on a narrower search than they sound.** That `checkMetadataStripped` is the
only EXIF-detecting code in the satellite rests on one grep over `packages/ai/src` with a control;
`packages/core` and the host-facing stubs were not searched, so a metadata control living in the kernel
would falsify it. And the cost of K5's `crossFence()` wrapper is inferred from one call site, since
`store.claimToken` returns a plain boolean at `ai_companion_controller.ts:356` and `AiCompanionStore`'s
full interface was not read.

**And nothing here makes the conformance-strictness change safe.** Section 6 gives it an announcement and
section 8 gives the user the timing. Neither makes a host's currently-green suite survive the wave, and
neither should: the suites that go red were reporting a pass they had no basis for.

## 8. Open decisions owned by the user

1. **Does the conformance-strictness change get a dated deprecation window, or land with the wave?**
   `03-public-surface.md` asks the same as its third open decision, and the two must be answered together.
   Recommended: land with the wave. The package is `0.1.0`, experimental and unpublished, and both host
   implementations of the contract are in this repository, so the entire population a window would protect
   is `examples/api` and `apps/rental`. A window costs a minor and buys nothing a pull request description
   does not.
2. **Do the three deferred conformance seams get suites in this bundle?** K1's derived scan turns
   `FIELD_PREDICATE_CONTRACT_VERSION`, `REFERENCE_RESOLVER_CONTRACT_VERSION` and
   `EXTRACT_REVIEW_CONTRACT_VERSION` red the day it lands, and `11-host-seams.md` carries the same decision
   as its fifth, so answer it once. Recommended: keep them as deferrals naming tickets, since a guard
   honestly and loudly incomplete beats an allowlist that is quietly complete. Writing the three suites is
   outside this pack's scope and is not costed.
3. **Is the metadata posture asymmetric, as designed, or uniform?** Recommended asymmetric: refuse a
   host-prepared image carrying metadata, record and count a no-preparer one. The uniform alternative
   refuses every EXIF-bearing phone JPEG, which is the exact upload the no-preparer path exists to serve,
   and it is the break the first draft was taking without disclosing.
4. **Is `AI_ROUTE_REACH` keyed on `AiRouteOperation` or on the closed `as const` twin?** **The factual
   half is answered and no longer the user's to confirm**: `AiRouteOperation` is a seven-member union with
   no `(string & {})` tail at `mount_gate.ts:30-37`, `AI_ROUTE_OPERATIONS` is its `as const satisfies`
   twin at `:51-59`, and the derivation runs from the type to the array rather than the other way, which
   the docblock at `:23-29` explains and which inverts the pairing direction the foundation's twelfth
   discipline rule describes. So keying on `AiRouteOperation` is total today, `13-config-boot.md`'s B5
   keys the mount record on it for the same reason, and a grep for `Record<AiRouteOperation` finds one
   record shipping today and two after this bundle. **What is left is a preference, and it is the only
   part the user owns**: key both records pre-emptively on `(typeof AI_ROUTE_OPERATIONS)[number]`, which
   costs a slightly noisier type and is immune to the union growing a tail, or key both on the union and
   accept that the day `AiRouteOperation` gains a tail the way `AiRouteCriterion` deliberately has, both
   records degenerate into index signatures with nothing going red. Recommended: key on the union, since
   the closedness is now read rather than assumed, and treat the re-key as a standing rule written into
   both documents rather than an insurance policy paid every day. Open outward, closed inward, applied to
   the guard.
5. **Does the integration-tier config helper ship in this bundle or as a ticket?** It is the only thing
   that would relate the fixture's config to the deployment's. Recommended: a ticket, since it needs an app
   in the test and this wave is otherwise unit-tier, and record it as known-uncaught in the meantime rather
   than letting the required `config` field read as a complete answer.
