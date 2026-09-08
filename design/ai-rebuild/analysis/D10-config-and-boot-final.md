# D10-config-and-boot (final)

## Headline

The diagnosis is unchanged and the review agreed with it; what changed is that four of the
seven mechanisms were forcing nothing, and one was forcing the wrong thing hard enough to
break every valid embedding config. The biggest single repair is D10-I3: the AST technique
the whole invariant rested on reads `node.members` and cannot see `extends`, so a generated
`EMBEDDING_KEYS` would have omitted the REQUIRED `apiKey` and refused a config the shipped
spec `behavior_ai_config.spec.ts:266-278` asserts is valid — the generator-diff guard staying
green throughout, because it diffs a parse against itself. The second is that three of my
mechanisms were claimed as types and are scans (I1's totality, I4's declaration half, I6's
"the raw option cannot reach the router"), and I now say which half is which in the words the
brief asks for rather than letting the strong half's grammar cover the weak one. D10-I7 is
cut at the root — `handoffPerMinute` resolves to a shipped default of 12 and my required-field
would have broken every companion deployment to restate a number that already exists — and
replaced by the mechanism the location actually needed, a per-field consumer classification
generated from the same AST pass I3 needs, which makes "validated, clamped, stored, unread" a
compile error rather than a review finding. Two whole new controls came out of the review's
gaps: a reason vocabulary for `guard.ai_*` events, which this domain triples and which no gate
in the repo checks today, and the second raw middleware sink at `routes.ts:96` — the
*anonymous* companion route — which my I6 never touched.

## Findings ledger

| # | Reviewer finding (short) | Accepted / Rebutted | What changed, or the evidence that refutes it |
|---|---|---|---|
| 1 | I1: deleting `assertPositiveInteger` leaves inline numeric admissions untouched; "a knob with no ceiling cannot be written" is false | **Accepted** (evidence corrected) | Verified: 19 `Number.isInteger(` sites in `validate_config.ts`, 5 inside helpers, **14 inline**. Two of the reviewer's four examples are in fact bounded — `semanticCache.maxDistance` (`:1809-1821`) is bounded `0 < x < 1` and `embedding.dimension` (`:2297-2308`) by `MAX_EMBEDDING_DIM`; the genuinely unbounded inline sites are `assertRateLimit` (`:2362`), `clause.offset` (`:845`), `profile.manifestVersion` (`:430`) and the capability `positive-int` param (`:550-551`), two of which the review missed. That correction improves the fix: the rule is not "add ceilings" but **no `Number.isInteger(`/`Number.isFinite(` anywhere in the file outside the sanctioned helper bodies**, which forces `maxDistance` onto the shipped `assertFraction` (`:2184-2192`, byte-for-byte the same predicate it re-implements) and `dimension` onto `assertRange`. I1's inexpressibility claim is now split: the rename is compile-forced for the 25 call sites, the scan is what makes it total, and the invariant says so. |
| 2 | I1: "exports exactly one numeric admission helper" is false — `assertDocumentBound` (`:947`), `assertBound` (`:960`), `assertExtractBound` (`:1469`) survive; the root is six shapes, not two | **Accepted** | Verified all three, and the reason they exist is R12 again: each hardcodes its own block prefix in the message (`config.ai.documents.`, `config.ai.vision.`, `config.ai.extract.`) while `assertBoundedInteger` already takes the full dotted path as `label`. I1 now deletes all four weak/duplicated helpers and lands **two** admission shapes (`assertBoundedInteger`, `assertRange`) plus `assertFraction`, and collapses the **seven identical copies** of the contract-version check (`:803`, `:921`, `:1035`, `:1067`, `:1349`, `:1455`, `:1576`) into one `assertContractVersion`. Six shapes → three; the census the scan has to police drops from 14 inline sites to 7. |
| 3 | I1: "the ceiling must be an identifier imported from `constants.ts`" is stricter than the shipped precedent (`MAX_TASK_REQUIREMENTS` is module-local at `validate_config.ts:1524`) | **Accepted** | Rule relaxed to what is actually decidable and actually the house style: the third argument must be an **identifier**, not a numeric literal, and its declaration must be a `const` whose name matches `/^MAX_/`. Module-local and imported both pass; `assertBoundedInteger('x', v, 512)` does not. |
| 4 | I2: the brand stops at `gateway/`; `retrieval_service.ts:32` and `vector_store_service.ts:348` stay plain `number` and bind straight into `LIMIT ?` | **Accepted** | Verified, and worse than filed: `RetrievalRequest.limit`'s own docblock is `/** How many nearest matches to return (already clamped to `maxLimit` by the caller). */` — R11, a docblock used as the control, on the exact field. Per the brief's rule, the brand moves to the **carriers**: `RetrieveBody.limit` (`ai_retrieve_controller.ts:27`), `RetrievalRequest.limit` (`retrieval_service.ts:32`) and `search`'s `opts.limit` (`vector_store_service.ts:348`). The path is short — `search` has exactly one caller (`retrieval_service.ts:133-136`) — so the SQL `LIMIT` becomes reachable only from the mint. |
| 5 | I2: mutant (a) is only killable in a config state the boot half makes unreachable, and nothing says so if a later "simplification" routes it through `assertAiConfig` | **Accepted** | The deeper correction is to my own text: I called the ordering relation "for legibility rather than for safety", and that was wrong. With `defaultLimit <= maxLimit` refused at boot **on resolved values**, the unclamped fallback branch cannot exceed `maxLimit` — the boot relation *is* the safety mechanism and the clamp is belt-and-braces. So the killing positive mutant moves to the boot relation (`{ maxLimit: 5 }` with `defaultLimit` unset must FAIL boot, because the resolved default is 8 — the review's #34 case), and the resolver keeps a pure-function spec over its whole input domain with a one-line note saying why it constructs arguments directly. |
| 6 | I3: the generator reads `node.members`, so `AIEmbeddingConfig extends AIProviderConfig` loses `apiKey`/`baseUrl`/`defaultModel`/`allowedModels`/`apiVersion`, refusing every valid embedding config while the diff guard reads green | **Accepted — the review's best finding** | Verified at `define_config.ts:111` and `:52-63`; `apiKey` is required and read at `validate_config.ts:2389`. The generator now resolves heritage clauses transitively, and the anti-empty-parse test becomes an **anti-incomplete-parse** test with a named control: the generated `embedding` list must contain `apiKey`. The repo already ships the null mutant for free — `behavior_ai_config.spec.ts:266-278` passes an embedding block with `apiKey`, `baseUrl`, `defaultModel`, `dimension`, and must stay green. |
| 7 | I3: the presence rule keys on `function assert*Config(`; `assertRateLimit` (`:2355`), `assertProfile` (`:419`), `assertObligation` (`:455`), `assertToolDefinition` (`:1997`) escape it | **Accepted** | Rule re-keyed on the **parameter's declared type**: a function whose parameter is typed by an interface reachable from `AiConfig` (including `AiConfig['rateLimit']`, which is how `assertRateLimit` spells it) must call `assertKnownKeys`. Function names stop being load-bearing. `config.ai.rateLimit` is the live instance and is now covered by I1 (the two unbounded fields) and I3 (no key walk) together. |
| 8 | I3: `extract.schemas` and `models.tasks` are `Record<string, …>`; totality needs an exemption list, which is the free choice the invariant exists to delete | **Rebutted, with a change** | Verified both (`define_config.ts:637`, `:1182`). The exemption is not written by a person, it is **computed from the declaration**: the generator emits a key list for a field whose type resolves to an interface, and marks a field open when its type is a `Record<string, …>`/index-signature form. Nobody maintains a list; a host who converts a block from an interface to a `Record` silently loses its key walk and that is what the generator diff shows. What the objection does buy, and I take it: the generated artefact must record the open fields **explicitly** (`{ kind: 'open', reason: 'Record<string, ExtractSchema>' }`) rather than omitting them, so an interface that fails to parse is distinguishable from one that is legitimately open. |
| 9 | I3 hardwires the provider vocabulary: `AI_CONFIG_KEYS` names `'claude'`/`'deepseek'`/`'kimi'` while `AIProviderName` admits `(string & {})`, and a generated+scanned list makes it a red build to relax | **Rebutted** | Two facts refute it. (a) `claude`, `deepseek` and `kimi` are declared **members of `interface AiConfig`** (`define_config.ts:1549-1553`), not values of `AIProviderName`; the interface is already the closed list, and the shipped spec `ai_config_keys_match_interface.spec.ts` already fails in both directions, so adding a provider block today is a two-file edit blocked by a green spec. Generating the list makes it a **one**-file edit — strictly looser, not tighter. (b) The open half of `AIProviderName` lives in `allowedProviders`, and it is exercised in this repo right now: `examples/api/config/multitenancy.ts:304` runs `allowedProviders: ['mock']` with no top-level `mock` block, because `assertProviderBlock` is called only for `BUILTIN_PROVIDERS` (`validate_config.ts:296-300`). A registered non-builtin provider never had a config block key and the generator does not give it one. |
| 10 | I3's second mutant ("add a field to `AIEmbeddingConfig`") is only real for a field on the interface itself; a field added to `AIProviderConfig` never enters the parse | **Accepted** | Fixed by finding 6 (heritage resolution) and pinned directly: the mutant is now *add a field to `AIProviderConfig`* and the contract spec must go red for `embedding`, `claude`, `deepseek` and `kimi` at once. That is a strictly better mutant than the one I wrote, because it kills the incomplete-parse failure and the stale-list failure with one edit. |
| 11 | I4: nothing makes `AiHostSeam` the only way to declare a host callback; the declaration half is a scan, and the document assigned the compile error to exactly the half that is not one | **Accepted** | Verified: `InjectionClassifier` is a bare `export type … = (ctx, tenant, input) => …` at `define_config.ts:1348-1352` and that spelling stays legal. `AiHostSeam` is **dropped** as a type constructor. What survives is the half that genuinely is compile-forced and is already D5-I6's shape: a **required** `signal` in the callback's third argument object, which makes `injection_gate.ts:56` stop compiling until a signal is in scope. The corpus is D5-I6's derived `HOST_CALLBACKS` table; the declaration half is named as a scan. |
| 12 | I4's totality rule drags synchronous seams (`RedactOutput`, `summarizeArgs`, `handler`) in with nonsensical timeouts, or needs an exemption list that restores "somebody remembered" | **Rebutted, with a change** | The objection assumes an exemption *list*. D5-I6's script is a **total table where absence is the failure** ("classified as raced or exempt-with-a-reason"), so nothing is remembered — but a free-text reason is still a free choice, and that half of the objection lands. My contribution to D5-I6's script: the classification becomes `{ kind: 'raced'; timeoutField: string } | { kind: 'synchronous' }`, and `kind: 'synchronous'` is **machine-checked against the declared return type** — legal only when the AST's return type contains no `Promise`. Verified this discriminates correctly on the three named seams: `RedactOutput` is `=> string \| null` (`define_config.ts:1269-1273`) and `summarizeArgs` is `=> string` (`:1449`), both legally synchronous; `AIToolHostDefinition.handler` is `=> Promise<unknown>` (`:1423`) and therefore cannot be exempted by anybody's judgement. |
| 13 | I5: "an operation the host EXPLICITLY named" is not derivable — `resolveAiRouteOperations(undefined)` returns the full set, indistinguishable from a host naming all seven; under the naive reading this repo's own demo trips the warning on every boot | **Accepted** | Verified at `mount_gate.ts:353` and confirmed live: `examples/api/start/routes.ts:88` omits `operations`, `examples/api/config/multitenancy.ts:303-395` declares no `extract` block, so `routes.ts:126` returns early on every e2e run today. Fixed by making the signal exist: `resolveAiRouteOperations` returns `{ mounted, named: 'all' \| ReadonlySet<AiRouteOperation> }`. The demo's silence becomes I5's null mutant. |
| 14 | I5: "no test anywhere has executed a successful mount" is false — the demo mounts for real and ten e2e specs drive it | **Accepted** | Verified: 3 hits in the package's single integration spec plus `examples/api/start/routes.ts:88`, and ten specs under `examples/api/tests/@integration/e2e/ai/`. The inert-guard report's sentence and R8's "no harness at all" are **withdrawn**. The true and narrower statement, which is now what the plan carries: no spec asserts on a mount *outcome*, and the skip path is executed silently by the demo on every run. This makes I5 cheaper, not more expensive — the harness exists. |
| 15 | I5's guard does not exist in the form named: `TRIP_MATRIX` is `Record<AiGuardId, TripRecipe>` (one recipe per guard id), the registry carries no reason list, and the matrix asserts only a 64-char bound on metadata | **Accepted** | Verified at `security_ai_guard_emission_matrix.spec.ts:562`, `:600-609`, `:1393-1397` and `ai_guard_registry.ts:39-70`. Rather than stop citing it, I build the missing control, because this domain triples the vocabulary and 87 `emitAiGuardEvent(` call sites across the package carry 92 free-form reason literals today: **`reasons` becomes a required field on `AiGuardRegistryEntryShape`**, and `emitAiGuardEvent` is narrowed to `Id extends AiGuardId` with `metadata.reason?: ReasonOf<Id>`. The registry is already `as const satisfies` (`:892`), so the lookup type resolves. A typo, a duplicate or a reason on the wrong guard stops compiling. |
| 16 | I5: the mutant names `operations_none_registered` while the mechanism adds only `operation_skipped`; and `guard.ai_route_mount` is `failMode:'closed'`/`severity:'high'`, the wrong posture for a permissive skip notice | **Accepted** | Both real. The reason names are reconciled (`operations_none_registered` for the throw, `operation_skipped` for the notice), and the posture problem is fixed by **not reusing the guard**: a permissive notice gets its own registry entry `guard.ai_route_mount_incomplete` (`failMode: 'open'`, `severity: 'medium'`), leaving `guard.ai_route_mount` closed/high for refusals only. |
| 17 | I6: `options` stays in scope at `routes.ts:168` and the conceded `as any` is precisely what makes `(group as any).use(options.middleware)` compile — "cannot be written" is false | **Accepted** | Verified: `;(group as any).use(options.middleware)` at `routes.ts:168` inside a function whose parameter is `options`. The claim is downgraded in the document's own words to **two call sites, by construction, pinned by a scan**, and the scan is what carries it: `options.middleware` and `options.companion.handoffMiddleware` may appear in `routes.ts` only as arguments to the two `assert*MountAllowed` calls. |
| 18 | I6: the second raw sink is untouched — `routes.ts:96` is `;(handoff as any).use(options.companion!.handoffMiddleware)`, the one anonymous route this package mounts | **Accepted** | Verified verbatim at `routes.ts:96`. This is the worse half and I missed it. `assertCompanionMountAllowed`'s return widens the same way (`mount_gate.ts:299-302` → `{ warning?, chain }`), so both sinks consume a parsed chain. |
| 19 | I6: redefining `isAbsentAiMiddleware` as `!parse.ok` conflates "absent" with "malformed" at the published barrel — R6 reintroduced by the fix for R3 | **Accepted** | Verified the export at `src/index.ts:256`. `isAbsentAiMiddleware` now answers *only* its own question (`parse.ok === false && parse.reason === 'absent'`), and `parseAiMiddleware` is published beside it so a host pre-checking a chain can tell the two apart. `AiMiddlewareEntry` and `AiRouteMiddleware` are already exported (`index.ts:251-252`), so the parse's result type needs no new public surface. |
| 20 | I7 is refuted at the root: `handoffPerMinute` is not an absent bound — it resolves to a shipped default of 12, clamped at 240; the required-when-enabled field breaks every companion deployment to restate a number that exists | **Accepted** | Verified: `ai_companion_controller.ts:130-134` clamps against `DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE = 12` (`constants.ts:2223`) and `MAX_AI_COMPANION_HANDOFF_PER_MINUTE = 240` (`:2226`). **The required-when-enabled rule, the mount-time precondition and `acknowledgeUnlimitedHandoff` are all cut.** I also correct my own framing: the handoff route *does* consult the limiter (`ai_companion_controller.ts:336-340`, `op: AI_COMPANION_RATE_LIMIT_OP`) against the global `config.ai.rateLimit`; what is false is that `handoffPerMinute` governs it. |
| 21 | I7: after D8-I1 lands, the mount precondition asks a question whose answer is always yes | **Rebutted** | D8-I1's "never absent" property was **itself refuted and D8 has no `-final`**: its review shows `ai_companion_controller.ts:336` reads `(this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check(...)` with `rateLimiter?: AiRateLimiter` optional at `:157-158`, and `DISABLED_AI_RATE_LIMITER` is built with `policy: undefined` (`ai_rate_limiter.ts:146-149`) — verified all four anchors myself. So the prerequisite the refutation leans on does not exist yet. This does not save my precondition (finding 20 kills it on its own facts) but it changes what replaces it: I cannot defer the location to D8, and I must not classify `handoffPerMinute` as consumed on the strength of an unrepaired design. That is now a fix-order constraint. |
| 22 | I7's residue belongs to D3-I7's consumption scan | **Rebutted** | D3-I7 **retracted** the identifier-read scan in exactly this pass, for exactly this failure mode ("the first design proposed 'a build guard proves the identifier is read on a request path', which is green today on the very file it was written for"), and shipped an **import-graph reachability** scan instead. An import-graph scan cannot see `handoffPerMinute`: `ai_companion_controller.ts` is reachable. So nothing in the repaired corpus closes this location, and D10-I7 is rebuilt as a **per-field** classification generated from the same AST pass I3 needs — a different granularity from D3-I7's per-module one, and named as such so the two scans do not collide. |
| 23 | Coverage: `mount_gate.ts:299` over-attributed to I7 | **Accepted (partial)** | The row now claims only the **boot-time half** — the classification that makes `handoffPerMinute`'s unread state a build failure — and the coverage note names the wiring and the bucket key as D8's, with the bucket key additionally listed under Known-uncaught. |
| 24 | Coverage: `validate_config.ts:1969`'s primary site is `tool_gate.ts:96`; a boot bound does not address the silent drop | **Accepted** | The row stays with I1 for the boot bound (a static registry over 64 is a config bug boot can name) and the note now says plainly that the confirmed framing's *drop signal* is D4's, citing D4-I3 ("One registry, capped once"). I claim half a location and say which half. |
| 25 | Coverage: `validate_config.ts:2237`'s safety half is an absolute ceiling that depends on I1's sweep, which never names `retrieval` | **Accepted** | `MAX_AI_RETRIEVAL_MAX_LIMIT` is now named explicitly in I2's mechanism, not left to I1's sweep, and the mutant test pins `{ maxLimit: 5000 }` failing boot. Verified the gap: `MAX_RETRIEVAL_LIMIT = 50` (`constants.ts:680`) is documented as the *default for* `maxLimit`, not a ceiling on it, and `assertRetrievalConfig` (`:2237-2241`) applies `assertPositiveInteger` to all five knobs. |
| 26 | Missed: `config.ai.rateLimit` is a fourth unbounded, unwalked block no invariant reaches | **Accepted** | Verified. One nuance: `rateLimit` *is* in `AI_CONFIG_KEYS` (`validate_config.ts:213`) as a top-level name — what it lacks is a nested key list, so `windowSecond` inside the block boots clean. Now covered twice: I1's scan forbids the inline admission at `:2362` and requires ceilings for `limit` and `windowSeconds`; I3's re-keyed presence rule requires `assertKnownKeys` in `assertRateLimit`. |
| 27 | Missed: two false statements in the supporting material (the mount harness; four stale control greps) | **Accepted** | Harness: withdrawn, see finding 14. Greps re-run at `e861abd`: `emitAiGuardEvent` in `mount_gate.ts` is **9 calls on 10 lines** (my table said 6, the review said 10 lines); `aiCompanionGateRisk\|aiMembershipGateRisk` is **12**, not 6; `config.ai.preset` is **1**, not 2; `assertAiExtractReviewEvidenced` is the definition plus `routes.ts:6` and `routes.ts:131` and is **not** exported from `src/index.ts`. None changes a conclusion; all four are corrected here so they do not enter a plan. |
| 28 | Missed: `semanticCache.ttlMs` is validated by both helpers on adjacent lines, and the deletion must not leave it validated zero times | **Accepted** | Verified at `:1798-1801`. Deleting `assertPositiveInteger` leaves `assertBoundedInteger('semanticCache.ttlMs', …, MAX_AI_SEMANTIC_CACHE_TTL_MS)` doing the work, so the field stays validated — and the line above disappears, which is the cheapest possible demonstration of R14. It is now the **null mutant** for I1's scan: removing a redundant call must not turn any guard red. |
| 29 | Missed: `scripts/check-ai-invariant-*.mjs` carry no `--self-test`; the family convention is a pure exported auditor plus a focused unit spec | **Accepted** | Verified: 0 of 12 contain `self-test`; `check-ai-invariant-13.mjs:26-28` states the convention in its own comment. Every new scan in this document follows the AI family (pure exported auditor + focused unit spec), not the neighbourhood. |

## Invariants

### D10-I1: `validate_config.ts` admits a number through one of three helpers, and no other line in the file may decide what a number is

- **Statement**: `validate_config.ts` contains exactly three numeric admission helpers —
  `assertBoundedInteger(label, value, max)`, `assertRange(label, value, min, max)` and the
  shipped `assertFraction(label, value)`. `assertPositiveInteger`, `assertDocumentBound`,
  `assertBound` and `assertExtractBound` are deleted; the seven identical contract-version
  checks collapse into `assertContractVersion(at, value, ceiling)`. Every `max` argument is an
  identifier whose declaration is a `const` named `/^MAX_/`, never a literal. `Number.isInteger(`
  and `Number.isFinite(` appear nowhere in the file outside those four helper bodies. Lists a
  request path walks carry `assertBoundedList(label, list, max)` under the same rule, and
  `obligation.requires` gains the duplicate refusal `tasks.requires` already has at
  `:1735-1737`. Non-numeric admission that a runtime module also decides (the image-signature
  hex clause) is decided by a predicate the consuming module exports.
- **Altitude argument**: R14 is the root and the review sharpened it: the free choice is not
  between two helpers, it is between **six** admission shapes plus the option of writing the
  check inline, which 14 sites in this file do. Deleting one helper closes 25 call sites and
  leaves the property "coverage is whatever the last author reached for" intact. Collapsing to
  three shapes and forbidding the seventh option closes the six pack locations, the ~20 knobs
  the panel never filed, and the four unbounded inline sites the review found (`assertRateLimit`
  `:2362`, `clause.offset` `:845`, `profile.manifestVersion` `:430`, capability params `:550`)
  in one rule.
- **Mechanism** (**renaming the symbol**, plus **a source scan in `npm run check`**): the
  deletion of `assertPositiveInteger` is the rename — all 25 call sites fail to resolve and
  every one of them must name a ceiling to compile again. `assertBoundedInteger('x', v)` does
  not typecheck: the third parameter is required. New ceilings in `constants.ts`:
  `MAX_AI_OBLIGATION_REQUIREMENTS` (mirroring `MAX_TASK_REQUIREMENTS = 16`),
  `MAX_AI_TOOL_REGISTRY` (tied to `MAX_TOOL_DEFS = 64`, `constants.ts:909`),
  `MAX_AI_PROVIDER_CIRCUIT_SLOW_TTFB_MS`, `MAX_AI_IMAGE_CLAUSE_OFFSET`,
  `MAX_AI_RATE_LIMIT_WINDOW_SECONDS`, `MAX_AI_RATE_LIMIT_LIMIT`,
  `MAX_AI_PROFILE_MANIFEST_VERSION`; `providerCircuit.volumeThreshold` reuses
  `MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS` (`constants.ts:1370`) rather than a fresh number, since
  512 is what caps `entry.observations.length`. A new exported
  `isWholeByteHexClause(hex: string): boolean` in `gateway/image_gate.ts`, extracted from
  `matchesClauseAt` (`image_gate.ts:271-273`), is imported by `validate_config.ts:848-853`.
  `scripts/check-ai-config-bounds.mjs`, wired into `scripts/check.mjs`, carries three rules: no
  `Number.isInteger(`/`Number.isFinite(` outside the four helper bodies; no numeric literal in a
  `max`/`min` argument position; no re-introduced two-parameter admission helper. Pure exported
  auditor plus a focused unit spec, per the AI family convention at
  `check-ai-invariant-13.mjs:26-28` — **not** a `--self-test`, which none of the twelve carry.
- **Why the pattern becomes inexpressible**: for a knob validated through a helper it is a
  compile error, and that half is real — after the rename there is no two-argument admission
  helper to call. **Honest weak mechanism for the rest, in these words**: totality over the file
  is a source scan, not a type, because nothing in TypeScript stops an author writing
  `if (!Number.isInteger(x) || x <= 0) fail(...)` inline. What the scan buys is that the inline
  form is a red build rather than a code-review question, and what the helper collapse buys is
  that the scan needs **no exemption list**: the seven contract-version copies were the only
  legitimate inline population and they become one helper call each. The hex half is weaker
  still and I will not dress it up: importing the consumer's predicate is wiring. What keeps its
  residue small is that `image_gate.ts` then has exactly one exported hex-clause predicate and
  `matchesClauseAt` calls the same one.
- **Fail posture**: fail-closed at boot, breaking for a deployment running an out-of-range value
  today, and that is the point: `volumeThreshold: 1000` boots clean, reads healthy in
  `tenant:doctor`, and the breaker can never trip.
- **Mutant test**: POSITIVE (1) restore `assertPositiveInteger('providerCircuit.volumeThreshold', …)`
  at `:2176`; `behavior_provider_circuit_config.spec.ts` gains a case asserting
  `{ volumeThreshold: 513 }` throws naming both numbers, and it goes red — and deleting the third
  argument instead fails `npm run typecheck`. (2) Write `if (!Number.isInteger(x) || x <= 0) fail(...)`
  inline for a new knob anywhere in `validate_config.ts`: `check-ai-config-bounds` goes red.
  (3) Replace a ceiling identifier with the literal `512`: the same scan goes red. (4) Restore
  the parity-only hex test; a case asserting `{ mediaType: 'image/avif', match: [{ offset: 0, hex: '  ' }] }`
  throws goes red. **NULL mutant**: delete the redundant `assertPositiveInteger('semanticCache.ttlMs', …)`
  at `:1799`, leaving the bounded call at `:1800` — no guard may flag it; rename the local
  `declaredVersion` to `version` in `assertContractVersion`; reflow the argument list of
  `assertBoundedInteger`; and add a comment containing the string `Number.isInteger` to an
  unrelated docblock — the scan must stay silent on all four (it reads comment-stripped source).
- **Guard**: `scripts/check-ai-config-bounds.mjs` (pure exported auditor + focused unit spec) plus
  the four behavioural cases above.
- **Additive or breaking**: breaking at boot, deliberately. What additive cannot buy: an operator
  running a permanently inert breaker has no way to find out, because the doctor check reports it
  as enabled and the metric is flat at zero, which is exactly what a healthy breaker looks like.
- **Closes**: packages/ai/src/validate_config.ts:493, packages/ai/src/validate_config.ts:499,
  packages/ai/src/validate_config.ts:851, packages/ai/src/validate_config.ts:1969,
  packages/ai/src/validate_config.ts:2176

### D10-I2: The number that reaches the SQL `LIMIT` is minted by one resolver, and a pair of config values that must agree cannot both be written

- **Statement**: `RetrievalLimit` is a branded number whose only producer is
  `resolveRetrievalLimit(requested, retrieval)`, and it is the declared type of every carrier the
  value travels on: `RetrieveBody.limit` (`ai_retrieve_controller.ts:27`), `RetrievalRequest.limit`
  (`retrieval_service.ts:32`) and `VectorStoreService.search`'s `opts.limit`
  (`vector_store_service.ts:348`), which is bound into `... LIMIT ?` at `:375-376`. Relations that
  must hold between two host-writable numbers live in `AI_DERIVED_BOUND_RELATIONS` (D3-I6's table,
  which landed) and are evaluated **after** every block validates, on RESOLVED values, per the rule
  `assertCompanionConfig` already states at `:736-745`. Three relations join it: `ordering`
  (`retrieval.defaultLimit <= retrieval.maxLimit`, resolved), `derivation`
  (`embedding.maxEmbeddingTokens >= ceil(embedding.maxChunkChars / cost.charsPerTokenEstimate)`,
  resolved, cross-block) and `requires-block` (`semanticCache.maxDistance` present with
  `config.ai.embedding` absent is a `fail()`). `retrieval.maxLimit` gains an absolute ceiling
  `MAX_AI_RETRIEVAL_MAX_LIMIT`.
- **Altitude argument**: three pack locations, three panels, one decision — a derived quantity
  declared as a knob (R7). The review's correction raises the altitude rather than lowering it: the
  retrieval fix is not "clamp the fallback", it is that the number reaching the database has one
  producer, and the pair `defaultLimit`/`maxLimit` cannot be written into disagreement. Cluster 8
  makes the argument for the embedding pair: it moves `#32` to HIGH precisely because it is the boot
  arm of a critical, and *"fixing only #81 leaves a host free to re-open it by lowering
  `maxEmbeddingTokens`."*
- **Mechanism** (**a branded / nominal type** on the carriers, plus boot validation on a derived
  table):
  - **retrieval** — `RetrievalLimit = number & { readonly __aiRetrievalLimit: unique symbol }`, the
    symbol **not exported**, declared in `gateway/retrieval_limit.ts` alongside the single
    `resolveRetrievalLimit` that replaces the two copies at `ai_retrieve_controller.ts:207-213` and
    `ai_chat_controller.ts:1980-1982`. It applies `Math.min(…, maxLimit)` on BOTH branches. The
    brand sits on the carriers, not on a parameter of the resolver's callers, so it reaches every
    path: `search` has exactly one caller (`retrieval_service.ts:133-136`), so after the change no
    unminted number can reach `LIMIT ?`. `MAX_AI_RETRIEVAL_MAX_LIMIT` in `constants.ts` bounds
    `maxLimit` itself, closing the `{ defaultLimit: 5000, maxLimit: 5000 }` shape the ordering
    relation does not touch.
  - **embedding** — the `derivation` relation, with **D5-I3's divisor, not mine**: my first design
    divided by `MAX_AI_CHARS_PER_TOKEN`, and D5-I3's repaired form divides by
    `cost.charsPerTokenEstimate`, because a host on `charsPerTokenEstimate: 2` would otherwise have
    a currency side at chars/2 and a token side at chars/4. That makes this a **cross-block**
    relation, which is why it must be evaluated in the post-block pass and not inside
    `assertEmbeddingConfig` (verified: `assertEmbeddingConfig` runs at `:358`, `assertCostConfig` at
    `:364`, and neither receives the other's block).
    `DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK` becomes `Math.ceil(DEFAULT_MAX_CHUNK_CHARS / MAX_AI_CHARS_PER_TOKEN)`
    per D5-I3, replacing the free-standing `512` at `constants.ts:475`.
  - **semanticCache** — the `requires-block` relation, paired with an
    `acknowledgeInertSimilarityTier` boolean and a new `ai_semantic_cache` doctor check (there is
    none today: `grep -rln "semanticCache" packages/ai/src` → `constants.ts`, `define_config.ts`,
    `ai_chat_controller.ts`, `semantic_cache.ts`, `validate_config.ts`, none under `services/`,
    against 14 `*_check.ts` files that do exist there). Copy the shape of
    `ai_provider_circuit_check.ts:75-88`, the one shipped instance of a doctor check that reports a
    control as inert.
- **Why the pattern becomes inexpressible**: `store.search(tenant, q, { limit: body.limit, … })`
  does not compile once the carriers are branded, and neither does building a `RetrievalRequest`
  from a raw number — so the value reaching the database provably came from the resolver.
  **Honest weak mechanism, stated plainly: the brand forces the PATH, not the CLAMP.** It does not
  make `resolveRetrievalLimit` compute correctly, and it does not stop `x as RetrievalLimit`. What
  bounds the value is the boot half, and I am correcting my own text here: I called the ordering
  relation "for legibility rather than for safety" and that was wrong — with
  `defaultLimit <= maxLimit` refused on resolved values, the fallback branch **cannot** exceed
  `maxLimit`, so the boot relation is the safety mechanism and the clamp is belt-and-braces. For
  the embedding pair it is a boot refusal, not a type; D5-I3's derivation is what removes the second
  number from the reserve path. For `maxDistance` it is the weakest of the three and stays so: a
  boot check plus a doctor check, and a future author can add a fourth knob with a conditional
  consumer. The type-level alternative (moving `maxDistance` under `AIEmbeddingConfig`) is breaking
  and stays an open decision.
- **Fail posture**: fail-closed at boot for all three relations. The sharp edge D5-I3 flags and I
  inherit: honestly sizing the embedding token hold means a `sourceUrl` ingest at the shipped 1 MiB
  `ingestionMaxBytes` starts 402-ing where it answered 202.
- **Mutant test**: POSITIVE (1) delete the `ordering` relation — `behavior_ai_config.spec.ts` goes
  red on a case asserting `{ maxLimit: 5 }` with `defaultLimit` unset FAILS boot (resolved default 8
  against a resolved cap of 5; this is the review's `#34` shape and it is the case my original
  mutant could not reach). (2) Delete the `MAX_AI_RETRIEVAL_MAX_LIMIT` bound — a case asserting
  `{ defaultLimit: 5000, maxLimit: 5000 }` fails boot goes red. (3) Pass `body.limit` straight to
  `store.search`: `npm run typecheck` fails; writing `body.limit as unknown as RetrievalLimit`
  compiles and is caught by the cast rule in `check-ai-config-bounds.mjs`. (4) Restore the un-clamped
  fallback inside `resolveRetrievalLimit` — `behavior_retrieval_limit.spec.ts` goes red on
  `resolveRetrievalLimit(undefined, { defaultLimit: 200, maxLimit: 50 })`; **this spec constructs the
  resolver's arguments directly and does not go through `assertAiConfig`, deliberately, because a
  pure resolver is specified over its whole input domain and not over the domain boot admits** — a
  sentence that goes in the spec's docblock so a later simplification cannot quietly remove the
  mutant's only killer. (5) Delete the `derivation` relation — `behavior_ai_config.spec.ts:266-278`,
  rewritten, goes red asserting `{ maxEmbeddingTokens: 256 }` with the default `maxChunkChars` FAILS
  boot. (6) Delete the `requires-block` relation — `behavior_semantic_cache_config.spec.ts:38-41`,
  rewritten, goes red. **NULL mutant**: reorder the entries of `AI_DERIVED_BOUND_RELATIONS`; rename
  `fallback` to `configuredDefault` inside `resolveRetrievalLimit`; add `{ defaultLimit: 8, maxLimit: 8 }`
  as a fourth accepted config in an unrelated spec. No guard may go red, and boot must SUCCEED on
  `defaultLimit === maxLimit` (the boundary is `<=`, not `<`).
- **Guard**: `scripts/check-ai-bound-relations.mjs` (D3-I6's script, corpus extended to the three
  kinds here, plus the `as RetrievalLimit` cast rule) and the six specs above.
- **SPECS THAT CURRENTLY PIN THE DEFECT — both must be rewritten, visibly**:
  `behavior_ai_config.spec.ts:266-278` asserts `doesNotThrow` for `{ maxEmbeddingTokens: 256 }` with
  no `maxChunkChars`, an 8x under-reservation asserted as valid;
  `behavior_semantic_cache_config.spec.ts:38-41` asserts `doesNotThrow` for
  `{ enabled: true, maxDistance: 0.08 }` with `embedding` omitted (its `withCache` helper at
  `:20-27` takes `embedding` as an optional argument and these cases omit it). Neither merely misses
  its defect; each asserts the defect state is correct, so the fix reads as a regression until they
  move.
- **Additive or breaking**: the retrieval brand is additive at the public surface
  (`AIRetrievalConfig` is unchanged) and a behaviour change for a self-contradictory config; the
  embedding relation is breaking at boot and, via D5-I3's derived default, at runtime; the
  `maxDistance` relation is additive behind the paired acknowledgement.
- **Closes**: packages/ai/src/validate_config.ts:1802, packages/ai/src/validate_config.ts:2237,
  packages/ai/src/validate_config.ts:2309

### D10-I3: The accepted-key list of every config block is generated from the interface INCLUDING what it inherits, and a validator that receives a config-typed object consults one

- **Statement**: There is ONE `assertKnownKeys(path, value, keys)`; the nine hand-copied
  `for (const key of Object.keys(x))` walks are deleted in its favour. The lists are generated from
  the `define_config.ts` AST into `packages/ai/src/config_keys.generated.ts`, typed
  `Record<(typeof AI_CONFIG_BLOCKS)[number], KeySpec>` where
  `KeySpec = { kind: 'closed'; keys: readonly string[] } | { kind: 'open'; reason: string }`. The
  generator **resolves heritage clauses transitively**, so `AIEmbeddingConfig extends AIProviderConfig`
  contributes `apiKey`, `baseUrl`, `defaultModel`, `allowedModels` and `apiVersion`. A field whose
  type is an index-signature form (`Readonly<Record<string, …>>`) is emitted as `kind: 'open'` with
  the resolved type text as its reason, so an open key domain is recorded rather than omitted. A
  function in `validate_config.ts` whose parameter is **typed by** an interface reachable from
  `AiConfig` must call `assertKnownKeys`.
- **Altitude argument**: two pack locations, but the panel's own correction on `#27` enumerates the
  size: eleven further nested blocks have no walk, and I counted 9 walks against 8 lists. Patching
  two blocks leaves the property "coverage is whatever the last author remembered" exactly as it
  was. The review then found the two things that would have made the total version worse than the
  partial one — an incomplete parse and a name-keyed presence rule — and both are fixed here rather
  than during execution.
- **Mechanism** (**`Record<(typeof CLOSED_ARRAY)[number], V>`**, plus **a source scan in
  `npm run check`**): `AI_CONFIG_BLOCKS` is a closed `as const` array of the block names, so a new
  nested block with no `KeySpec` entry does not compile — the same construct
  `security_ai_guard_emission_matrix.spec.ts` uses for guard ids and `routes.ts:107` uses for mount
  sites. `scripts/generate-ai-config-keys.mjs` produces the file; `npm run check` regenerates and
  diffs. The AST technique is proven in-repo and is GENERALISED, not rewritten:
  `tests/@architecture/contracts/ai_config_keys_match_interface.spec.ts` already parses
  `define_config.ts` with `typescript`, already asserts both directions, and already carries an
  anti-empty-parse third test — that third test becomes an **anti-incomplete-parse** test, asserting
  by name that the generated `embedding` list contains `apiKey`, which is the exact symptom of the
  bug the review found. The presence rule lives in `check-ai-config-bounds.mjs` and is keyed on the
  parameter's declared type, not the function name, so `assertRateLimit` (`:2355`), `assertProfile`
  (`:419`), `assertObligation` (`:455`) and `assertToolDefinition` (`:1997`) are all in scope.
- **Why the pattern becomes inexpressible**: a new nested config block ships with a generated key
  list whether or not its author thought about it, because the `Record` over `AI_CONFIG_BLOCKS`
  does not compile without one; and drift between a list and its interface is a red check in both
  directions. **Honest weak mechanism: nothing forces a validator to consult the RIGHT list.**
  `assertKnownKeys('cost', cost, KEYS.embedding)` type-checks and the scan sees a call. What the
  scan buys is that a validator with no call at all is a red build, which is the failure that
  actually shipped nine times. What this does NOT close, and the design position at
  `define_config.ts:1798-1811` is right that it matters: a typo inside a fresh object literal handed
  straight to `defineAiConfig` is already a TypeScript excess-property error. This closes the residue
  that check loses — a block assembled in a variable, a spread, a `Record` value, a cast, or a
  plain-JS host — which is the residue the top-level walk was added for after `maxPromtChars` booted
  clean (`validate_config.ts:185-188`).
- **Fail posture**: fail-closed at boot. Breaking for a deployment carrying a typo, which is the one
  population that most needs to be told.
- **Mutant test**: POSITIVE (1) plant `cost: { priceBook, currency: 'USD', maxRequestMicro: 50_000 }`
  (singular) assembled in a variable; `behavior_ai_cost_config.spec.ts` gains a case asserting boot
  names the key and the accepted list, and it goes red when `assertKnownKeys` is removed from
  `assertCostConfig`. (2) Add a field to **`AIProviderConfig`** without regenerating: the contract
  spec goes red for `embedding`, `claude`, `deepseek` and `kimi` at once — the mutant that kills the
  incomplete-parse bug and the stale-list bug with one edit. (3) Delete the heritage resolution from
  the generator: the anti-incomplete-parse test goes red naming `apiKey`. (4) Add a nested block to
  `AiConfig` with no `AI_CONFIG_BLOCKS` entry: `npm run typecheck` fails. (5) Rename
  `assertRateLimit` to `assertRateLimitBlock` and delete its `assertKnownKeys` call: the presence
  rule goes red (it never read the name). **NULL mutant**: `behavior_ai_config.spec.ts:266-278` —
  an embedding block carrying `apiKey`, `baseUrl`, `defaultModel`, `dimension` and
  `maxEmbeddingTokens` — must stay GREEN through the whole change; reorder the generated keys within
  one block and regenerate: the diff guard must stay green (the generator emits sorted keys);
  rename the local `key` to `name` inside `assertKnownKeys`; add a docblock naming
  `assertKnownKeys` to a validator that does not need one.
- **Guard**: the generalised `ai_config_keys_match_interface.spec.ts` + the presence rule in
  `check-ai-config-bounds.mjs` + the generator diff in `npm run check`.
- **Additive or breaking**: breaking at boot for hosts with an existing typo. What additive cannot
  buy: `embedding.authorizeIngestion` is the one host authorization hook whose absence fails OPEN
  (`access_gate.ts:142-143`, `const hook = …; if (!hook) return`), so a swallowed typo there leaves
  no runtime symptom at all — the requests succeed, which is what the host expected them to do only
  for authorized writers. A warning would be ignorable; a refusal is not.
- **Closes**: packages/ai/src/validate_config.ts:1882, packages/ai/src/validate_config.ts:2278

### D10-I4: The injection classifier receives a deadline signal in its signature, and its failure domain has three members

- **Statement**: `InjectionClassifier`'s third argument object gains a **required**
  `readonly signal: AbortSignal`. `AIInjectionConfig` gains `classifierTimeoutMs`, bounded by
  `MAX_AI_INJECTION_TIMEOUT_MS`. The await at `gateway/injection_gate.ts:56` goes through the shipped
  `composeDeadlineSignal` + `raceDeadline` (`gateway/host_deadline.ts`), and the classifier's outcome
  reaches the gate as one total union — `{ verdict } | { failed: 'threw' | 'malformed' | 'timeout' }`
  — so `onError` is applied to the whole `failed` member (D3-I2 / D4-I8: a host hook's outcome is
  admitted by a total function, never reconstructed from a bare catch). The classifier is one entry
  in D5-I6's `HOST_CALLBACKS`, whose classification field becomes
  `{ kind: 'raced'; timeoutField: string } | { kind: 'synchronous' }`, with `kind: 'synchronous'`
  legal only for a field whose declared return type contains no `Promise`.
- **Altitude argument**: one pack location, and the panel corrected the claim that made it look
  singular — this is not "the ONLY host seam with no deadline". Nine call sites use
  `composeDeadlineSignal` (19 hits across 10 files) while six host callbacks are awaited bare:
  `authorizeAIAccess` (`access_gate.ts:63`, `:108`, `:147`), `retrievalFilter` (`access_gate.ts:211`),
  `authorizeTool` (`tool_gate.ts:416`), `resolveResidencyPosture` (`residency_gate.ts:93`),
  `cost.priceBook` (`cost_gate.ts:575`) and the classifier (`injection_gate.ts:56`). The design fact
  is that config carries exactly ten `*TimeoutMs` fields and a seam is raced iff its block happens to
  have one. The invariant is the CONFIG half of stopping that being a convention.
- **Mechanism** (**a field required at construction**, applied to a function parameter, plus D5-I6's
  derived-corpus scan): the required `signal` in the classifier's third argument object is the
  compile-forced half and it reaches the only place that matters —
  `classifier(ctx, tenant, { text, origin })` at `injection_gate.ts:56` stops compiling until a
  signal is in scope, which is what forces `enforceInjectionClassifier` to take one and forces its
  two callers (`ai_chat_controller.ts:559`, `:1624`) to thread the request signal. `classifierTimeoutMs`
  is bounded in `assertInjectionConfig` (`validate_config.ts:2202-2220`) through I1's
  `assertBoundedInteger`. A `timeout` member on the failure union so `onError` engages for a hang
  exactly as it does for a throw, and a `reason` on the existing guard emission so an operator can
  tell a stalled moderation endpoint from a broken one — with the reason drawn from D10-I5's typed
  vocabulary.
- **Why the pattern becomes inexpressible**: a call site that awaits this classifier with no
  `AbortSignal` anywhere in scope becomes a compile error, everywhere, by construction rather than by
  review — that is the half that is a type, and it is the same construct D5-I6 lands for
  `ModelPriceResolver`. **Honest weak mechanism, and this is the half I previously claimed was a
  type: making `AiHostSeam` "the only way to declare a host callback" forces nothing.** A bare
  `export type X = (ctx, tenant, input) => …` stays legal (that is exactly the spelling of
  `InjectionClassifier` today at `define_config.ts:1348-1352`), so `AiHostSeam` is **dropped** and the
  declaration half is D5-I6's scan over `define_config.ts`. What that scan buys, and what makes it
  more than an exemption list: absence from the table is the failure, and the one classification that
  could have been a free choice — "this seam does not need a deadline" — is machine-checked against
  the declared return type, so `AIToolHostDefinition.handler` (`:1423`, `=> Promise<unknown>`) cannot
  be exempted by anybody's judgement while `RedactOutput` (`:1269-1273`, `=> string | null`) and
  `summarizeArgs` (`:1449`, `=> string`) are exempt by their own signatures.
- **Fail posture**: fail-OPEN for the classifier specifically, and unchanged: the docblock at
  `define_config.ts:1341-1346` is right that the classifier is not the boundary and a moderation
  outage must not deny traffic. What changes is that a timeout REACHES that decision instead of being
  an unbounded wait. Fail-closed at boot for an out-of-range `classifierTimeoutMs`.
- **Mutant test**: POSITIVE (1) a classifier returning a promise that never settles, with
  `classifierTimeoutMs: 50` and `onError: 'open'`: a new `behavior_injection_gate.spec.ts` case
  asserts the request PROCEEDS within the deadline with `detectorFailed` set and reason
  `classifier_timeout`. Today it hangs forever — `injection_gate.ts:56` awaits bare inside the `for`
  at `:52`, and `detectorFailed` is set only on a throw (`:64`) or a failed `isVerdict` (`:61`), so
  `onError: 'open'` cannot engage. (2) Delete the `raceDeadline` at `:56`:
  `check-ai-host-seams-raced.mjs` fails. (3) Classify `AIToolHostDefinition.handler` as
  `{ kind: 'synchronous' }`: the same script fails on the declared `Promise` return. (4) Remove
  `signal` from the classifier's argument object: `npm run typecheck` fails at
  `injection_gate.ts:56`. **NULL mutant**: rename the local `raw` to `answer` in
  `enforceInjectionClassifier`; move the comment above the race; reorder the `HOST_CALLBACKS`
  entries; add a `classifierTimeoutMs` mention to an unrelated docblock. Nothing may go red.
- **Guard**: `scripts/check-ai-host-seams-raced.mjs` (D5-I6's script — do not build a second one; my
  contribution is the classification shape and its return-type rule) plus mutant specs (1) and (3).
- **Additive or breaking**: additive. Adding `signal` to the classifier's third argument object is
  backward compatible — an existing host function that ignores the property still satisfies the
  widened type — and `classifierTimeoutMs` is optional with a default. The behaviour change is that a
  hanging classifier now yields the fail-open outcome its own docblock promises instead of holding
  the request.
- **Closes**: packages/ai/src/define_config.ts:1367

### D10-I5: A mount reports what it registered, the mount walk knows what the host asked for, and a guard reason is a declared word

- **Statement**: the mount table's type changes from `Record<AiRouteOperation, () => void>`
  (`routes.ts:107`) to `Record<AiRouteOperation, () => AiMountOutcome>`, where
  `AiMountOutcome = { readonly registered: readonly string[] } | { readonly skipped: AiMountSkipReason }`
  and `AiMountSkipReason = 'extract_no_schemas' | 'companion_disabled'` is a closed union.
  `resolveAiRouteOperations` returns `{ mounted, named: 'all' | ReadonlySet<AiRouteOperation> }`, so
  "the host explicitly named this operation" is a value rather than an inference. An operation in
  `named` that returns `skipped` logs a warning and emits the new `guard.ai_route_mount_incomplete`;
  an accumulated `registered` set that is EMPTY throws with reason `operations_none_registered`,
  matching the refusal `resolveAiRouteOperations` already writes for an empty list. Separately and
  for the whole package: every `AI_GUARD_REGISTRY` entry declares a required `reasons` tuple, and
  `emitAiGuardEvent` is narrowed so a reason outside its guard's tuple does not compile.
- **Altitude argument**: one pack location, filed against the wrong altitude in every framing. All
  three lenses converge on "the conditional skip is deliberate and documented; the defect is only the
  missing diagnostic" — and the reason there is no diagnostic is not an omitted `logger.warn`, it is
  that the mount closure's return type cannot carry one and the mount walk cannot tell a named
  operation from a defaulted one. The review is right that both halves were missing, and it found the
  third: this domain adds four reason strings to a vocabulary that **no gate in the repo checks**,
  across 87 `emitAiGuardEvent(` call sites carrying 92 free-form reason literals. `guard.ai_route_mount`
  alone already has ten reasons and nothing pins one of them.
- **Mechanism** (**`Record<(typeof CLOSED_ARRAY)[number], V>`** and **a field required at
  construction**): `AiRouteOperation` is verified closed — a seven-member union with no
  `(string & {})` (`mount_gate.ts:29-36`) and `AI_ROUTE_OPERATIONS` is
  `as const satisfies readonly AiRouteOperation[]` (`:51-59`) — so `Record<AiRouteOperation, …>` is
  genuinely total here and the published-union trap does not apply. `AiMountOutcome` and
  `AiMountSkipReason` live in `routes/mount_gate.ts` (the pure module, so the union unit-tests without
  the router); the accumulation is `routes.ts:107-166`; the zero-registration refusal sits beside the
  existing one at `mount_gate.ts:366-375`. `reasons` becomes a required member of
  `AiGuardRegistryEntryShape` (`ai_guard_registry.ts:39-70`); the registry is already
  `as const satisfies` (`:892`), so `ReasonOf<Id> = Extract<AiGuardRegistryEntry, { id: Id }>['reasons'][number]`
  resolves, and `emitAiGuardEvent<Id extends AiGuardId>(id: Id, options: { metadata?: { reason?: ReasonOf<Id> } … })`
  narrows at the AI wrapper (`ai_guard_audit.ts:72`) without touching the kernel's
  `GuardEmitOptions`. `guard.ai_route_mount` keeps `failMode:'closed'`/`severity:'high'` for refusals;
  the permissive skip notice gets its own entry `guard.ai_route_mount_incomplete`
  (`failMode:'open'`, `severity:'medium'`), because the review is right that a high/closed guard is
  the wrong posture for a notice.
- **Why the pattern becomes inexpressible**: a mount closure that registers nothing and returns
  nothing does not typecheck — the union has no empty member, so the author must choose a named skip
  reason, and a new skip condition with no reason is a compile error until the union widens. A guard
  reason that is not declared on its guard's entry is a compile error at the emit site, and a guard
  registered with no `reasons` does not compile at all. **Honest weak mechanism: nothing stops an
  author returning `{ registered: ['/chat'] }` from a closure that registered nothing.** That residue
  is covered by the integration cases below and by nothing else.
- **Fail posture**: fail-closed for the zero-route end state (a throw, matching the empty-`operations`
  refusal it reproduces) and observable-but-permissive for a single skipped operation. The asymmetry
  is the panel's: a 404 for a feature the config has switched off is intended behaviour, so refusing
  the whole boot over one skipped operation would be the noise that gets guards disabled.
- **Mutant test**: POSITIVE (1) `multitenancyAiRoutes({ middleware: 'auth', operations: ['extract'] })`
  against a `config.ai` with no `extract.schemas` — a new integration spec, on an isolated router
  fixture, asserts the call THROWS and emits `guard.ai_route_mount` with reason
  `operations_none_registered`. (2) `operations: ['chat', 'extract']` on the same config asserts
  `/chat` mounts, one warning is logged, and exactly one `guard.ai_route_mount_incomplete` fires with
  reason `operation_skipped`. (3) Emit `guard.ai_route_mount` with the string `'operation_skiped'`:
  `npm run typecheck` fails. (4) Delete `reasons` from any registry entry: `npm run typecheck` fails.
  **NULL mutant** (and this one is already running in the repo): `examples/api/start/routes.ts:88`
  mounts with **no** `operations` against a demo config that declares no `extract` block
  (`examples/api/config/multitenancy.ts:303-395`), so `extract` is skipped on every e2e run. That
  boot must emit **no** warning and **no** `guard.ai_route_mount_incomplete`, because the host named
  nothing — if it does, `named` was not threaded and the diagnostic fires for operations nobody asked
  for. Also: reorder the entries of a `reasons` tuple, and rename the local `mount` to `mountTable` —
  neither may fail anything.
- **Guard**: the two integration cases (an isolated router fixture is a prerequisite of the
  invariant, not an afterthought), the two typecheck mutants, and the demo's silent-skip null mutant
  asserted as a case in `examples/api/tests/@integration/e2e/ai/`.
- **CORRECTION TO MY OWN INERT-GUARD REPORT**: I wrote "there is no test anywhere that has executed a
  successful mount" and R8 recorded "no harness at all". Both are **false and withdrawn**.
  `examples/api/start/routes.ts:88` mounts with a real chain and ten e2e specs drive the mounted
  routes. The true statement is narrower: no spec asserts on a mount *outcome*, and the skip path is
  executed silently by the demo on every run.
- **Additive or breaking**: additive at the public surface — `AiMountOutcome` is internal to `routes/`
  and `MultitenancyAiRoutesOptions` is unchanged. `reasons` is a required field on an internal
  registry shape (`AI_GUARD_REGISTRY` is not a host-authored value). Breaking at boot for the one
  deployment shape that today gets a silent pile of 404s.
- **Closes**: packages/ai/src/routes.ts:126

### D10-I6: BOTH middleware chains are ADMITTED by a total parse, and `routes.ts` may not name the raw option

- **Statement**: `isAbsentAiMiddleware`'s enumeration of absent shapes is replaced by
  `parseAiMiddleware(value: unknown): { ok: true; chain: readonly AiMiddlewareEntry[] } | { ok: false; reason: 'absent' | 'not_an_entry' }`,
  which ADMITS exactly the three shapes `AiMiddlewareEntry` names (a non-empty string, a function, an
  object carrying a `handle` function) and refuses everything else — `false`, `0`, `{}`, and the
  element-wise cases `[false]`, `[undefined]`, `[null]`, `['']`. **Both** raw sinks route through it:
  `assertAiMountAllowed` widens to carry the parsed chain for `routes.ts:168`, and
  `assertCompanionMountAllowed` widens the same way for `routes.ts:96` — the anonymous handoff route.
  `isAbsentAiMiddleware` stays exported and answers only its own question
  (`parse.ok === false && parse.reason === 'absent'`); `parseAiMiddleware` is published beside it.
- **Altitude argument**: one pack location with two filings (`#54` high, `#71` low), and the
  disagreement between them is the argument: one lens traced `RouteGroup.use(false)` into
  `@poppinss/middleware`'s `Runner.#invoke` and concluded the falsy entry reads as END OF CHAIN;
  another concluded the mount merely succeeds with a chain the router cannot run. Both are downstream
  of one decision — the package hand-rolled a shape check over a type owned by someone else (R3) and
  enumerated the values it thought were bad instead of the values it knows are good. Under a total
  parse the disagreement stops mattering. The review then found that my fix reached only the guarded
  group and left the **unauthenticated** route taking `false` / `[null]` straight from the host
  object, which is the strictly worse half.
- **Mechanism** (a total function, plus **a source scan in `npm run check`**): `parseAiMiddleware` in
  `routes/mount_gate.ts` replacing the predicate at `:135`; both refusal arms
  (`assertAiMountAllowed` `:175`, `assertCompanionMountAllowed` `:302`) route through it, keeping the
  existing `guard.ai_route_mount` reasons and adding `middleware_invalid` and
  `companion_middleware_invalid` to that guard's declared `reasons` tuple (D10-I5). A rule in
  `check-ai-config-bounds.mjs`: in `packages/ai/src/routes.ts`, the member expressions
  `options.middleware` and `options.companion.handoffMiddleware` may appear **only** as arguments to
  `assertAiMountAllowed(` / `assertCompanionMountAllowed(` — decidable, two identifiers, one file.
- **Why the pattern becomes inexpressible**: **I withdraw the claim that this is enforced by the type
  system alone; it was the strongest sentence in the first document and it is false.** `options` is
  the function parameter and stays in scope for the whole of `multitenancyAiRoutes`, and the `as any`
  the router's typings require (`;(group as any).use(...)`, `routes.ts:168`) is precisely the
  construct that makes `(group as any).use(options.middleware)` compile. "Cannot be written" is
  false; **"is not written, at two call sites, by construction, pinned by a scan"** is true, and that
  is the claim. What the parse does buy at the type level is real and narrower: the value handed to
  `group.use` is typed `readonly AiMiddlewareEntry[]`, so the sink no longer accepts `unknown`, and
  re-widening it takes a deliberate second `as any` that the scan sees.
- **Fail posture**: fail-closed, and this is the one location in the pack where fail-closed is not
  merely tidier. Under `acknowledgeNoMembershipGate: true` the mount gate's own warning
  (`mount_gate.ts:152-155`) states the host middleware chain is the only access control; a chain the
  router silently skips in that posture is an unauthenticated, cost-bearing mount. On the companion
  route it is worse: that route carries no principal at all by design.
- **Mutant test**: POSITIVE (1) restore the four-value enumeration:
  `security_ai_routes_mount_refusal.spec.ts` gains a case iterating
  `[false, 0, {}, [false], [undefined], [null], ['']]` and asserting each refuses with reason
  `middleware_invalid`, and it goes red. Verified this is a real mutant: the current spec at
  `:80-87` iterates exactly `[undefined, null, '', []]` against exactly the implementation's own
  enumeration (`mount_gate.ts:136-139`), a closed-world spec that can only confirm the
  implementation agrees with itself. (2) The same iteration against
  `companion.handoffMiddleware` must refuse with `companion_middleware_invalid` — the case that goes
  red on today's `routes.ts:96`. (3) `isAbsentAiMiddleware(false) === true` and
  `parseAiMiddleware(false)` reporting `reason: 'not_an_entry'` (not `'absent'`), both through the
  public barrel. (4) Write `;(group as any).use(options.middleware)` back at `routes.ts:168`: the
  scan rule goes red. **NULL mutant**: rename the local `parse` to `chainParse` in `routes.ts`; move
  the `assertCompanionMountAllowed` call three lines up; add a comment containing the words
  `options.middleware` above the group — none may fail the scan, which reads comment-stripped source
  and matches member expressions, not text.
- **Guard**: the rewritten refusal spec (the current one cannot fail on this), the barrel spec, and
  the raw-option scan rule.
- **Additive or breaking**: additive for every TypeScript host, because
  `AiRouteMiddleware = AiMiddlewareEntry | AiMiddlewareEntry[]` (`mount_gate.ts:16`) already excludes
  `false` at compile time — nothing that compiles today changes. Breaking only for a JS host or an
  `as any`, which is precisely the threat model the same file names for the sibling option at
  `mount_gate.ts:355-357` ("A JS host, or a value built from something that turned out not to be a
  list"). Publishing `parseAiMiddleware` adds a public symbol and moves the api-extractor golden.
- **Closes**: packages/ai/src/routes/mount_gate.ts:135

### D10-I7: Every field a config interface declares is classified by who reads it, and the classification does not compile away

- **Statement**: the same AST pass that generates I3's key lists generates
  `AI_CONFIG_FIELDS` — every fully-qualified field path reachable from `AiConfig`, heritage resolved
  — and `packages/ai/src/config_consumers.ts` declares
  `Record<(typeof AI_CONFIG_FIELDS)[number], FieldConsumer>` where
  `FieldConsumer = { kind: 'read'; module: string } | { kind: 'validate_only'; why: string } | { kind: 'resolved_only'; resolver: string; why: string }`.
  A field with no entry does not compile. A `kind: 'read'` entry whose named module does not mention
  the field's identifier is a red `npm run check`. **The required-when-enabled rule for
  `companion.handoffPerMinute`, the third mount-time precondition and `acknowledgeUnlimitedHandoff`
  are all deleted.**
- **Altitude argument**: R4 — a control resolved, clamped, validated, documented and read by nothing
  — is the severest pattern in this domain and I filed it three times (`handoffPerMinute`,
  `maxDistance`, `volumeThreshold`). My first answer was a mount-time question about one field, and
  the review killed it correctly: `handoffPerMinute` already resolves to a shipped default of 12
  (`ai_companion_controller.ts:130-134`, `constants.ts:2223`, ceiling 240 at `:2226`), so the rule
  would have broken every companion deployment to restate a number that exists. The altitude the
  location actually needs is one level up and one level earlier: not "did the host set this number"
  but "does anything read it", asked of every field at build time. That closes `handoffPerMinute` and
  the ~20 knobs nobody has checked, and it is the one question a config-domain invariant is the right
  owner of.
- **Mechanism** (**`Record<(typeof CLOSED_ARRAY)[number], V>`**, plus **a source scan in
  `npm run check`**): the `Record` over the generated `AI_CONFIG_FIELDS` is the compile-forced half —
  a new config field cannot be added without classifying it, and `handoffPerMinute` cannot stay
  unclassified. The scan half checks that a `kind: 'read'` entry's module mentions the identifier.
  **Boundary with D3-I7, stated so the two scans do not collide**: D3-I7 landed an IMPORT-GRAPH
  reachability scan over MODULES, and explicitly RETRACTED the identifier-read version for being
  green on the file it was written for. An import-graph scan cannot see this defect —
  `ai_companion_controller.ts` is reachable — so this is a per-FIELD classification at a different
  granularity, and its weak half is scoped much more narrowly than D3-I7's was (one named module per
  field, not "somewhere on a request path").
- **Why the pattern becomes inexpressible**: "a config field nobody classified" stops compiling, and
  that is the half that is a type. **Honest weak mechanism, said plainly: nothing forces the
  classification to be TRUE.** An author can write `{ kind: 'read', module: 'services/ai_rate_limiter.ts' }`
  for `handoffPerMinute` and the grep-level check will pass the day D8 wires it and pass wrongly the
  day somebody re-reads the global policy instead. What the mechanism buys is that the false
  statement has to be **written down as a sentence** next to three shipped docblocks that already
  assert it (`routes/operations/companion.ts:71-73`, `isthmus/ai_guard_registry.ts:838`,
  `ai_companion_controller.ts:330-334`), instead of being the absence of a thought; and that
  `{ kind: 'resolved_only' }` — clamped into a settings object and read by nothing, which is exactly
  `handoffPerMinute`'s state today — is a category the author has to choose on purpose.
- **Fail posture**: build-time only. Nothing about this invariant changes a boot or a request.
- **Mutant test**: POSITIVE (1) add a field to any config interface without a `config_consumers.ts`
  entry: `npm run typecheck` fails. (2) Classify `companion.handoffPerMinute` as
  `{ kind: 'read', module: 'src/services/ai_rate_limiter.ts' }` while that module does not mention
  the identifier: `check-ai-config-consumers` goes red — verified this is the state today
  (`grep -rn "handoffPerMinute" packages/ai/src` → `define_config.ts:867`, `validate_config.ts:655`,
  `:726-727`, `ai_companion_controller.ts:84`, `:130-131`, and no consumer). (3) Delete
  `settings.payloadMaxBytes`'s read site in the companion controller: the same scan goes red for a
  field that is genuinely consumed today, proving the scan is not vacuous. **NULL mutant**: reorder
  the entries of `config_consumers.ts`; rename a local inside `resolveCompanionSettings`; add a
  comment naming `handoffPerMinute` to `ai_rate_limiter.ts` — the last one must **not** turn the scan
  green, because the scan reads comment-stripped source; a comment is not a read.
- **Guard**: `scripts/check-ai-config-consumers.mjs` (pure exported auditor + focused unit spec, per
  the AI family convention) and the typecheck mutants.
- **Additive or breaking**: fully additive. Nothing in the config surface changes shape; the
  `handoffPerMinute` field keeps its type, its default and its ceiling.
- **Closes**: packages/ai/src/routes/mount_gate.ts:299

## Fix-order constraints

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| D10-I3's heritage-resolving generator, with the anti-incomplete-parse test naming `apiKey` | any `assertKnownKeys` call added to `assertEmbeddingConfig`, `assertToolDefinition`, or any other validator over an interface with an `extends` clause | This is the review's finding and it is the hardest ordering in the document. A generator that reads `node.members` emits an `embedding` list without `apiKey`, `baseUrl`, `defaultModel`, `allowedModels` or `apiVersion` (`define_config.ts:111` extends `:52`), so `assertKnownKeys('embedding', …)` **refuses every valid embedding config** — on the one block I3 names as its highest-consequence member — while the generator-diff guard reads green, because it diffs the generated file against a fresh run of the same incomplete parse. `AIToolHostDefinition extends AIToolDefinition` (`:1422`) is the second instance. Landing the walk before the parse is fixed is a boot-breaking regression protected by its own guard. |
| D10-I5's `reasons` field on `AI_GUARD_REGISTRY` and the narrowed `emitAiGuardEvent` | any new guard reason from D10-I5, D10-I6 or D10-I4 (`operation_skipped`, `operations_none_registered`, `middleware_invalid`, `companion_middleware_invalid`, `classifier_timeout`) | Today a reason is free-form metadata: the registry entry carries no enumeration (`ai_guard_registry.ts:39-70`), `TRIP_MATRIX` is keyed by guard id with one recipe each (`security_ai_guard_emission_matrix.spec.ts:562`), and the only assertion on a reason anywhere is a 64-character length bound (`:1393-1397`). Adding five reasons first means adding five strings that no gate in the repo can distinguish from typos, to a vocabulary that already has 92 members — and then retro-fitting the type over a corpus that is already wrong. |
| D10-I6 (parse BOTH chains) | D10-I5 (typed mount outcome) | I5 makes the mount report `registered: ['/chat', '/embed', …]` and log it. If `options.middleware` can still be `false` or `[null]` when it reaches `routes.ts:168`, that success line is emitted over a group whose chain the router either skips or cannot run — a confident success report printed on top of an illegible per-request failure, strictly worse than today's silence. I6 also widens what both `assert*MountAllowed` functions return and I5 edits both call sites; doing I6 second means editing them twice. |
| D10-I3 (unknown-key totality) | D10-I1 and D10-I2's new refusals for `cost`, `embedding`, `retrieval`, `tools`, `providerCircuit`, `rateLimit` | I1/I2 turn several currently-silent configs into boot aborts. In a block with no key walk, the cheapest way a host makes a boot abort go away is to mistype the field they were told to fix — `maxChunkChars` → `maxChunkChar` — which restores the default, passes boot, and leaves them believing they complied. The new refusal must not be evadable by the very typo class the sibling blocks already refuse. |
| D5-I3's reserve-site derivation (`estimateEmbeddingTokens`, closing `embedding_ingestion_service.ts:280`) | …and must land WITH D10-I2's embedding relation, not after it — **and D10-I2 must adopt D5-I3's divisor, `cost.charsPerTokenEstimate`, not `MAX_AI_CHARS_PER_TOKEN`** | Cluster 8: *"The two halves must be fixed together and the config half is the root."* The boot relation alone bounds `maxChunkChars` and does nothing for the `sourceUrl` path, which pushes the whole fetched document as ONE text with no `maxChunkChars` check at all (`embedding_ingestion_service.ts:144`). The divisor half is new and is mine to correct: my first design divided by `MAX_AI_CHARS_PER_TOKEN`, and D5-I3's repaired text shows why that is wrong — a host on `charsPerTokenEstimate: 2` would have a currency side at chars/2 and a token side at chars/4, which is D5-I3's own title violated by the boot check meant to enforce it. It also makes the relation cross-block, so it belongs in the post-block pass: `assertEmbeddingConfig` runs at `validate_config.ts:358` and `assertCostConfig` at `:364`, and neither receives the other's block. |
| D5-I6's `check-ai-host-seams-raced.mjs` and the race at `injection_gate.ts:56` | D10-I4's `classifierTimeoutMs` config field | Shipping the config field first produces a knob that is documented, bounded at boot, resolved, and read by nothing — R4, and specifically the R4 this pack already contains three times. A timeout field with no race is worse than no field, because the operator now believes the classifier is bounded. |
| A repaired D8-I1 (its "policy is never absent" claim was itself refuted, and D8 has no `-final`) | classifying `companion.handoffPerMinute` as `{ kind: 'read' }` in D10-I7's table | D8-I1's guarantee is defeated without a cast: `ai_companion_controller.ts:336` reads `(this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check(...)`, the dep is optional at `:157-158`, and `DISABLED_AI_RATE_LIMITER` is constructed with `policy: undefined` (`ai_rate_limiter.ts:146-149`). Classifying the field as read on the strength of a design that has not been repaired produces the exact failure D3-I7 retracted its first scan for: a green build over a field still read by nothing. Until D8 lands, the honest entry is `{ kind: 'resolved_only', resolver: 'gateway/ai_companion_controller.ts', why: '…' }`, which is true, is uncomfortable to write next to three docblocks that say otherwise, and is what an operator would want the build to keep saying. |
| Cluster 2's `#119` — key the handoff limiter on something an anonymous caller cannot vary (today `fingerprint: sessionId`, read from a client header at `ai_companion_controller.ts:318`, before `claimToken` at `:356` proves the session was minted) | any change that makes `handoffPerMinute` the handoff's live bound | Wiring the number in while the bucket key is a client-chosen header manufactures a brand-new R4: a control the build asserts is consumed, the doctor check reports as present, and N header rotations defeat by producing N buckets. Cluster 2 states it directly: *"wiring `handoffPerMinute` into the check buys nothing while the bucket key is `fingerprint: sessionId`."* |
| Cluster 2's `#72/#95` — `guard.ai_rate_limited` is left `broadcast` at `isthmus/ai_guard_registry.ts:219-232` | …the same change that makes the handoff limit fire | Once the limit actually fires, it fires from anonymous traffic on this exact route and exhausts the shared per-severity dispatch window — the precise harm the file's own line-838 argument says count-only telemetry exists to prevent for the sibling guard. |
| D10-I2's `maxDistance` refusal | (nothing) — but note it makes `#36`'s double-count unreachable rather than fixed | With `maxDistance` set and no embedding block, `ai_semantic_cache_miss` is emitted TWICE per shareable request (`ai_chat_controller.ts:519` and `:1728`), violating the invariant stated at `:512-516`. Refusing the config at boot removes the only configuration that reaches it, so the double-count survives as latent code with a now-false comment at `:1724`. Fix the gate at `ai_chat_controller.ts:740` in the same change, or the next config that reaches it re-opens the defect. |

## Location coverage

| Location (file:line) | Invariant | Note |
|---|---|---|
| packages/ai/src/define_config.ts:1367 | D10-I4 | Covered as the config/type arm, with the strength restated: the required `signal` is compile-forced, the "only way to declare a host callback" claim is withdrawn, and the declaration corpus is D5-I6's scan. My addition to that scan is the machine-checked `{ kind: 'synchronous' }` classification. The runtime arm and the other five unraced host callbacks (`access_gate.ts:63/108/147/211`, `tool_gate.ts:416`, `residency_gate.ts:93`, `cost_gate.ts:575`) are D5-I6's — do not duplicate. Panel-corrected: "the ONLY host seam with no deadline" is FALSE and must not survive into the plan. |
| packages/ai/src/routes.ts:126 | D10-I5 | Covered, and the two holes the review found are closed inside the invariant rather than deferred: `resolveAiRouteOperations` now returns `named` so "explicitly named" exists, and the reason vocabulary gets a real control (`reasons` required on every registry entry, `emitAiGuardEvent` narrowed) instead of a citation to an emission matrix that cannot host it. The conditional skip itself STAYS — all three lenses agree it is deliberate and documented (`mount_gate.ts:83-84`, `routes.ts:44-45`). The demo's silent skip is the null mutant. |
| packages/ai/src/routes/mount_gate.ts:135 | D10-I6 | Covered for both filings (#54, #71) **and for the second sink at `routes.ts:96`**, which the first design missed and which is the anonymous route. Inexpressibility downgraded from "the type system alone" to two call sites by construction plus a scan. What is NOT settled and does not need to be: whether `RouteGroup.use(false)` skips the chain or throws per request; under I6 the value never reaches the router. |
| packages/ai/src/routes/mount_gate.ts:299 | D10-I7 | Covered for the **boot-time half only**, and the invariant that covers it is a different one from the first design's: the mount precondition, the required field and the acknowledgement are cut, and what closes the location is the per-field consumer classification that makes `handoffPerMinute`'s unread state a compile error. The wiring (a per-op policy in `ai_rate_limiter.ts`) and the bucket key are D8's and are listed under Known-uncaught. The doctor line is D8-I5's; I do not claim it. |
| packages/ai/src/validate_config.ts:493 | D10-I1 | Covered by `assertBoundedList` + a new `MAX_AI_OBLIGATION_REQUIREMENTS`. Residue the panel names and I1 now closes in the same change: `obligation.requires` has no DUPLICATE check while the structurally identical `tasks.requires` refuses one at `:1735-1737` — one line, and it is the reason a 200,000-entry list is constructible at all. |
| packages/ai/src/validate_config.ts:499 | D10-I1 | Same defect as `:493`, filed twice with different lenses. Counted separately because the pack lists it separately; ONE bound closes both, and the plan must budget one fix. |
| packages/ai/src/validate_config.ts:851 | D10-I1 | Covered by importing `image_gate.ts`'s own predicate. Mechanism strength honestly lower than the numeric half (wiring, not a type) — the review agreed this admission is accurate and is not a finding. Direction of failure is fail-SAFE today and stays so; scope is the host's own added signature only, since host signatures are prepended to the built-in table at `image_gate.ts:140`. The adjacent `clause.offset` (`:845`) gains a ceiling under I1's scan. |
| packages/ai/src/validate_config.ts:1802 | D10-I2 | Covered as a `requires-block` relation. Weakest mechanism in this document and it stays weak: a boot check plus a new `ai_semantic_cache` doctor check, not a type. The type-level alternative (moving `maxDistance` under `AIEmbeddingConfig`) is breaking and is an open decision. The `#36` double-count is a separate runtime fix; see the fix-order table. |
| packages/ai/src/validate_config.ts:1882 | D10-I3 | Covered. Panel-corrected scope: TypeScript's excess-property check already catches this for a literal written inside `defineAiConfig` (`define_config.ts:1798-1811`), and `cost.priceBook`/`cost.currency` are required so a typo in either already aborts. The residue is the optional knobs in a block assembled outside a contextual type — the residue the top-level walk exists for. |
| packages/ai/src/validate_config.ts:1969 | D10-I1 | Covered for the STATIC half only, and I claim half a location rather than a whole one. The panel's impact lens is right that the primary site is `tool_gate.ts:96`: `resolveToolRegistry` (`tool_gate.ts:39-73`) merges the static registry with per-request `resolveTools` output, so the set reaching `.slice(0, MAX_TOOL_DEFS)` is only known at request time. The missing drop SIGNAL is **D4-I3's** ("One registry, capped once"), which landed in that domain's repaired set; a boot bound is still worth having, because a static registry over 64 is a config bug boot can name. |
| packages/ai/src/validate_config.ts:2176 | D10-I1 | Covered, with the ceiling being `MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS` itself rather than a fresh number. Collateral in the same change: `slowTtfbMs` on the next line (`:2177`) is also unbounded and silently disables the latency arm the same way — not a pack location, found by the same panel, closed by the same deletion. |
| packages/ai/src/validate_config.ts:2237 | D10-I2 | Covered by the single minting resolver, the `ordering` relation on RESOLVED values, and — the review's correction, now named explicitly rather than left to I1's sweep — a new absolute ceiling `MAX_AI_RETRIEVAL_MAX_LIMIT`, without which `{ defaultLimit: 5000, maxLimit: 5000 }` still boots and still runs a 5,000-row ANN scan per request. The three filings (#14, #26, #34) are ONE defect; the plan must not budget three items. |
| packages/ai/src/validate_config.ts:2278 | D10-I3 | Covered, and this is the block the review's inheritance finding would have broken: `assertEmbeddingConfig` reads the inherited `apiKey` at `validate_config.ts:2389` and it is REQUIRED, so the generator's heritage resolution is a prerequisite of the walk, not a refinement of it. The finding's real core after the panel's narrowing is the asymmetry: `authorizeIngestion` is the only host authorization hook whose absence is silently PERMISSIVE (`access_gate.ts:142-143`), so it is the one block where a swallowed key leaves no runtime symptom. |
| packages/ai/src/validate_config.ts:2309 | D10-I2 | Covered as the boot arm; the reserve arm is D5-I3, which landed. Cluster 8 raises this location medium → HIGH because without it the runtime fix is re-openable by configuration. Must land with D5-I3, never before or after it, **and with D5-I3's divisor** (`cost.charsPerTokenEstimate`), which makes it a cross-block relation evaluated in the post-block pass. |

## Known-uncaught

| Location or pattern | Why no mechanism closes it today | What would |
|---|---|---|
| `ai_companion_controller.ts:318-340` — the handoff limiter's bucket key is `fingerprint: sessionId`, a client-supplied header read before `claimToken` (`:356`) proves the session was ever minted | D8-I1 proposed a branded fingerprint and its own review defeated the guarantee without a cast (`DISABLED_AI_RATE_LIMITER` at the call site); D8 has no repaired design yet. Nothing in D10 reaches a request-path bucket key. | D8's brand plus the tenant-wide primary bucket, with the limiter dep made non-optional at this call site so `DISABLED_AI_RATE_LIMITER` is unreachable from the anonymous route. `caughtBy: {kind:'none'}` until D8 lands; ticket it against D8-I1. |
| `ai_companion_controller.ts:157-158` + `ai_rate_limiter.ts:146-149` — an optional limiter dep defaulting to one built with `policy: undefined` | Verified: no type, scan or spec in the repo forbids an optional dependency whose default is the disabled form of a control. It is the R4 root wearing a dependency-injection costume, and D10-I7's field classification does not see it (it classifies config fields, not deps). | A rule that a controller dep whose absence disables a *control* may not carry a default — i.e. make it required and let the container supply it. Decidable as a scan over `gateway/*_controller.ts` dep interfaces, but it is a request-path property and belongs to D8, not here. |
| `tool_gate.ts:96` — `.slice(0, MAX_TOOL_DEFS)` drops tools with no event or metric | D10-I1's boot bound covers the static registry only; `resolveToolRegistry` merges per-request `resolveTools` output, so the truncated set is a request-time fact. | D4-I3, which landed. Listed here so the location is not read as fully closed by I1. |
| `ai_chat_controller.ts:519` and `:1728` — `ai_semantic_cache_miss` emitted twice per shareable request in the inert configuration | D10-I2 removes the only configuration that reaches it, making the double-count unreachable rather than fixed, and leaves the comment at `:1724` false. | Gating `#nearReplay`'s call site at `:740` on `this.deps.retrieval !== undefined`, in the same change. Named in the fix-order table; not claimed by an invariant here. |
| `assertKnownKeys('cost', cost, KEYS.embedding)` — a validator consulting the wrong generated list | The presence rule sees a call; nothing checks the argument matches the block. Making the key lists nominally typed per block would work but would need a brand per block, which is 20+ non-exported symbols for a typo class nobody has hit. | A scan rule that the first argument's string literal and the `KEYS.<name>` member must be the same identifier. Cheap and decidable; deliberately deferred rather than claimed, because it is a rule about the fix rather than about the defect. |
| `x as RetrievalLimit` at any call site | The brand constrains the shape, not the cast. `check-ai-config-bounds.mjs` carries a cast rule for this type, which is a scan and can be evaded by an intermediate alias. | Nothing stronger exists in TypeScript. Honest bound, recorded. |
| A mount closure returning `{ registered: ['/chat'] }` having registered nothing | The union forces the author to *say* something; it cannot check the router. | Only the integration cases in D10-I5, which is why they are a prerequisite of the invariant rather than its garnish. |
| `AI_CONFIG_FIELDS` classified `{ kind: 'read' }` against a module that mentions the identifier in a dead branch | The scan is a comment-stripped identifier search in one named module. It proves mention, not consumption — the distinction that cost D3-I7 a rewrite. | Nothing decidable short of dataflow analysis. Stated in D10-I7's own mechanism as its honest weak half, not discovered later. |

## Honesty bound

- **What I verified myself, in the tree at `e861abd`, for this pass**: all 19 `Number.isInteger(`
  sites and the 3 `Number.isFinite(` sites in `validate_config.ts`, and which of them are inside the
  five helper bodies; the four peer bound helpers (`:947`, `:960`, `:1469`, plus the two at
  `:2621`/`:2629`) and the seven identical contract-version copies (`:803`, `:921`, `:1035`,
  `:1067`, `:1349`, `:1455`, `:1576`); that `semanticCache.maxDistance` (`:1809-1821`) re-implements
  `assertFraction` (`:2184-2192`) exactly and that `embedding.dimension` (`:2297-2308`) is bounded —
  both of which the review listed as ceiling-less; that `assertRateLimit` (`:2355-2366`) is inline
  and unbounded and that `rateLimit` IS in `AI_CONFIG_KEYS` at `:213` but has no nested key list;
  the double validation of `semanticCache.ttlMs` at `:1798-1801`; `AIEmbeddingConfig extends
  AIProviderConfig` (`define_config.ts:111`) with the five inherited fields and `apiKey` required and
  read at `:2389`; that `ai_config_keys_match_interface.spec.ts` reads `node.members` only; that
  `claude`/`deepseek`/`kimi` are declared members of `interface AiConfig` (`:1549-1553`) and that
  `assertProviderBlock` runs only for `BUILTIN_PROVIDERS` (`:296-300`), with
  `examples/api/config/multitenancy.ts:304` running `allowedProviders: ['mock']` as the live proof;
  `RetrievalRequest.limit` and its false docblock (`retrieval_service.ts:31-32`),
  `search(opts: { limit: number })` (`vector_store_service.ts:348`) binding into `LIMIT ?` at
  `:375-376`, and that `search` has exactly one caller; both raw middleware sinks (`routes.ts:96`,
  `:168`) and that `options` stays in scope; `resolveAiRouteOperations(undefined)` returning the full
  set (`mount_gate.ts:353`); the nine `emitAiGuardEvent(` calls on ten lines in `mount_gate.ts` and
  their ten reason strings; `AiGuardRegistryEntryShape` carrying no reason list (`:39-70`) and the
  registry being `as const satisfies` (`:892`); `TRIP_MATRIX` keyed by guard id
  (`security_ai_guard_emission_matrix.spec.ts:562`, recipe at `:600-609`, 64-char bound at
  `:1393-1397`); `handoffPerMinute`'s six sites and no consumer, with the default 12 / ceiling 240 at
  `constants.ts:2223`/`:2226` and the clamp at `ai_companion_controller.ts:130-134`; the handoff
  calling `check` with the GLOBAL policy at `:336-340`; `DISABLED_AI_RATE_LIMITER` at
  `ai_rate_limiter.ts:146-149` and the optional dep at `:157-158`; `RedactOutput`, `summarizeArgs`
  and `handler`'s declared return types; `extract.schemas` and `models.tasks` as
  `Readonly<Record<string, …>>`; that no `semanticCache` file exists under `services/` against 14
  `*_check.ts` files that do; that 0 of 12 `check-ai-invariant-*.mjs` carry a `--self-test`; the
  demo's mount at `examples/api/start/routes.ts:88` with no `operations` and no `extract` block, and
  the ten e2e specs; and the four stale control greps from my own "Already ships" table.
- **What I did NOT verify and am taking from a sibling or the panel**: the behaviour of
  `@adonisjs/http-server`'s `RouteGroup.use(false)` (D10-I6 is deliberately designed not to depend on
  it); the runtime call graph inside `ai_rate_limiter.ts` beyond the greps above (D8's domain);
  D5-I3's embedding arithmetic and its divisor argument, which I now adopt and did not re-derive;
  D3-I6's `AI_DERIVED_BOUND_RELATIONS` table shape and D3-I7's reachability scan, which I read in
  their repaired form and take as landed; D4-I3's tool-registry cap, which I cite for the runtime
  half of `:1969`; and the `#nearReplay` double-count, taken from two converging panel lenses. **I
  ran no test suite, no `npm run check`, no typecheck and no `npm run gate`** — every "goes red" here
  is reasoning over source that I read at the anchors I cite.
- **Where my mechanisms are weaker than they read** (all seven carry an explicitly labelled honest
  weak half): I1's numeric half is a compile error for helper call sites and a **scan** for the file;
  its hex half is wiring. I2's brand forces the PATH, not the clamp, and its safety comes from the
  boot relation — the `maxDistance` arm is a boot check plus a doctor check and nothing more. I3
  makes the key list total by construction and cannot make a validator consult the RIGHT one. I4's
  signal is a compile error and its raced-ness is a scan; the "one way to declare a host callback"
  claim is withdrawn. I5's union is a compile error for "returns nothing" and a spec for "returns a
  lie". I6 is a total function plus a scan, and its "the type system alone" claim is withdrawn. I7's
  classification is a compile error and its truth is a grep.
- **Counting**: seven invariants, fourteen locations, each appearing exactly once. Three locations are
  the same defect filed more than once (`:493`/`:499`; `:2237`'s three filings; `#54`/`#71` on
  `:135`) and must be budgeted as one fix each. Two locations are claimed for half of their confirmed
  framing and say so (`:1969` boot-only, `mount_gate.ts:299` boot-only). Of the 29 fatal findings in
  the review, 24 are accepted (two of them in part) and 5 are rebutted with evidence; every
  rebuttal changed the design rather than defending it.
