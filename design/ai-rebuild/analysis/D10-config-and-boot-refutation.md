# D10-config-and-boot — adversarial review

## Verdict summary

The diagnosis survives almost intact — the 25/22 helper split, the 9 walks over 8 key
lists, the six unraced host callbacks, the three inert specs and the `handoffPerMinute`
R4 all reproduce exactly against `e861abd`. The *mechanisms* survive much less well.
D10-I7 is refuted outright: `handoffPerMinute` already resolves to a shipped default of
12 (`ai_companion_controller.ts:130-134`, `constants.ts:2223`) and the sibling domain it
declares a fix-order dependency on, D8-I1, makes that default the `companion_handoff`
policy that "can never be absent in any configuration" — so I7's required-when-enabled
field breaks every companion deployment to force an explicit copy of a number that
already exists, and its mount-time precondition can never fire once its own prerequisite
lands. Four more invariants overclaim inexpressibility at a level a future author defeats
without a cast: I1's deletion leaves at least four inline numeric admissions in the same
file (`assertRateLimit` at `validate_config.ts:2362-2363` is a ceiling-less positive-integer
check that no proposed control touches), I4's `AiHostSeam` is enforced by a scan and not by
a type, I6's parsed chain does not remove `options` from scope at `routes.ts:168` and
never touches the second raw sink at `routes.ts:96` — the anonymous companion route — and
I3's generator, reusing a technique that reads `node.members`, would emit an
`EMBEDDING_KEYS` missing every field `AIEmbeddingConfig extends AIProviderConfig` inherits,
refusing the required `apiKey` while the diff guard reads green.

## Per-invariant findings

### D10-I1: Nothing is admitted at boot against a domain wider than its consumer's; `assertPositiveInteger` does not exist

- **Inexpressibility holds**: **NO.** The compile error only covers authors who reach for
  the helper. Four numeric admissions in the very same file are written inline and are
  untouched by the deletion, by the type, and by the proposed scan (whose stated residue
  rule is "a re-introduced local helper with a two-parameter signature" — an inline `if`
  is not a helper):
  - `packages/ai/src/validate_config.ts:2362-2363` — `assertRateLimit` admits
    `rateLimit.limit` and `rateLimit.windowSeconds` with
    `if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) fail(...)`.
    Both are ceiling-less today, neither appears in I1's list of ~20 unbounded knobs, and
    `windowSeconds: 86_400` boots clean.
  - `packages/ai/src/validate_config.ts:847-849` — `clause.offset` on a host image
    signature: non-negative integer, no ceiling, walked per upload.
  - `packages/ai/src/validate_config.ts:1809-1821` — `semanticCache.maxDistance`, inline.
  - `packages/ai/src/validate_config.ts:2297-2308` — `embedding.dimension`, inline, with
    its ceiling written into the branch rather than passed to a helper.

  The statement "`validate_config.ts` exports exactly one numeric admission helper" is also
  false about the post-change file: three more peer bound helpers survive untouched —
  `assertDocumentBound` (`:947`), `assertBound` (`:960`) and `assertExtractBound` (`:1469`),
  all `(key, value, min, max)`. They happen to be strong, so this is a scope error rather
  than a hole, but R14's root ("two peer validators offered as a free choice") is in fact
  *six* admission shapes, and deleting one of them does not make the property total.
- **Rebuilds something that ships**: no. `MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS = 512`
  (`constants.ts:1370`), `MAX_TOOL_DEFS = 64` (`:909`) and the two exported ceilings at
  `validate_config.ts:131,143` all reproduce; no existing scan covers `validate_config.ts`
  bounds (`grep -ln "validate_config" scripts/*.mjs` → `check-ai-invariant-9`, `-10`,
  `check-corpus-pathspecs`, none of which bounds anything). Control grep:
  `grep -rn "function assertBoundedInteger" packages/ai/src/validate_config.ts` → 1 hit at
  `:2627`.
- **Hardwires something**: no. Ceilings are named constants, and the reuse of
  `MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS` for `volumeThreshold` is the right shape. One
  precision: the "third parameter must be an identifier imported from `constants.ts`" rule
  is stricter than the shipped precedent — `MAX_TASK_REQUIREMENTS = 16` is a module-local
  const at `validate_config.ts:1524`, not a `constants.ts` export.
- **Mutant is real**: yes for all three. (a) restoring `assertPositiveInteger` at `:2176`
  and asserting `{ volumeThreshold: 513 }` throws does go red — 512 is the real boundary
  (`provider_circuit.ts` prune/evaluate against `constants.ts:1370`). (b) `hex: '  '` is
  admitted today by `:850-853` and refused by `image_gate.ts:272`, so the case is real.
  (c) a literal-in-third-argument rule is decidable.
- **Finding**: the deletion is correct and worth doing, but the claim "'a knob with no
  ceiling' cannot be written" is false as stated. Either the invariant must forbid inline
  numeric admission in `validate_config.ts` (a scan rule that flags
  `!Number.isInteger(` / `typeof … !== 'number'` outside the four sanctioned helpers), or
  it must be restated as "every call site that *used a helper* now carries a ceiling",
  which is a much smaller claim than the six pack locations it is credited with closing.

### D10-I2: Two config values that must agree are ONE derived value; where both must stay writable, the relation is judged on RESOLVED values in one table

- **Inexpressibility holds**: **NO for the half they call strongest.** The brand is claimed
  to stop a raw number reaching the SQL `LIMIT`, but the mechanism names only
  `resolveRetrievalLimit` in `packages/ai/src/gateway/`. The two types between the gateway
  and the SQL stay plain `number` and are named nowhere:
  `packages/ai/src/services/retrieval_service.ts:32` (`readonly limit: number` on the
  retrieval request) and `packages/ai/src/services/vector_store_service.ts:348`
  (`opts: { limit: number; filter?: RetrievalScope }`), whose value is bound straight into
  `... LIMIT ?` at `vector_store_service.ts:375-376`. Until both are branded, any caller of
  `store.search` passes an unclamped number and it compiles. (The ordinary brand caveat —
  `x as RetrievalLimit` — is secondary; the missing propagation is the real gap.)
  The embedding and `maxDistance` halves are honestly graded as a boot refusal and a
  boot-plus-doctor check, and that grading is accurate.
- **Rebuilds something that ships**: no. `assertCompanionConfig`'s resolved-value rule at
  `validate_config.ts:736-745` and `assertSemanticIndexFits` at `:1846` both reproduce, and
  I2 correctly extends rather than reinvents them. `semanticCache` appears in no file under
  `services/`, so the claim that no doctor check exists holds. Control grep:
  `grep -rln "semanticCache" packages/ai/src` → `constants.ts`, `define_config.ts`,
  `ai_chat_controller.ts`, `semantic_cache.ts`, `validate_config.ts` — five files, none in
  `services/`; positive control `grep -rn "_inert" packages/ai/src/services/` → 1 hit at
  `ai_provider_circuit_check.ts:81`.
- **Hardwires something**: no — `DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK` becoming a
  derivation of `DEFAULT_MAX_CHUNK_CHARS` / `MAX_AI_CHARS_PER_TOKEN` removes a literal
  rather than adding one. All three constants verified at `constants.ts:475`, `:665`, `:1414`.
- **Mutant is real**: yes, with one caveat worth stating in the plan. Mutant (a)'s config
  `{ defaultLimit: 200, maxLimit: 50 }` is precisely what I2's own `ordering` relation
  refuses at boot, so the spec that kills the un-clamped-fallback mutant has to construct
  the resolver's arguments directly and bypass `assertAiConfig`. That is legitimate for a
  pure resolver spec, but it means the behavioural half of I2 is only killable in a state
  the boot half makes unreachable — if someone later "simplifies" the spec to go through
  `assertAiConfig`, the mutant stops dying and nothing says so. Mutants (b) and (c) are
  real; both target specs that today assert the defect state (verified:
  `behavior_ai_config.spec.ts:266-278` and `behavior_semantic_cache_config.spec.ts:38-41`).
- **Finding**: brand the whole path or drop the "does not compile" claim. As written, the
  strongest sentence in this document ("a call site cannot pass a limit that skipped the
  clamp — the bug does not compile") is true only inside `gateway/`.

### D10-I3: Every config interface has an unknown-key refusal, and the accepted-key list is derived from the interface rather than typed by hand

- **Inexpressibility holds**: **NO, twice, and one of them breaks working deployments.**
  1. The generator reuses a technique that reads an interface's own `node.members`
     (`ai_config_keys_match_interface.spec.ts:11-19`). `AIEmbeddingConfig extends
     AIProviderConfig` (`define_config.ts:111`), so a generated `EMBEDDING_KEYS` omits
     `apiKey` (`:54`), `baseUrl` (`:55`), `defaultModel` (`:57`), `allowedModels` (`:60`)
     and `apiVersion` (`:62`) — every one of which `assertEmbeddingConfig` reads today
     (`validate_config.ts:2286`, `:2291`, `:2296`, `:2315`, `:2328`), and `apiKey` is
     REQUIRED. `assertKnownKeys('embedding', …)` against that list refuses every valid
     embedding config, on the one block I3 names as its highest-consequence member. The
     generator-diff guard stays green throughout, because it diffs the generated file
     against a fresh run of the same incomplete parse: an existence check that finds the
     symbol, not the form.
  2. The presence rule is stated as "every `function assert*Config(` taking an object
     parameter contains an `assertKnownKeys(` call". Four object-taking validators in this
     file are not named `assert*Config`: `assertRateLimit` (`:2355`), `assertProfile`
     (`:419`), `assertObligation` (`:455`) and `assertToolDefinition` (`:1997`). A future
     nested block declared through a validator named anything else is exactly as free of a
     key walk as `cost` is today. `config.ai.rateLimit` is a live instance: it has no key
     walk now and the proposed rule would not require one.
  3. `extract.schemas` (`define_config.ts:637`) and `models.tasks` (`:1182`) are
     `Record<string, …>` — a totality rule over "every interface reachable from `AiConfig`"
     needs an explicit exemption for legitimately open key domains, and an exemption list is
     the free choice the invariant exists to delete.
- **Rebuilds something that ships**: no. The AST spec at
  `packages/ai/tests/@architecture/contracts/ai_config_keys_match_interface.spec.ts`
  reproduces exactly as described, third anti-empty-parse test included, and I3 correctly
  generalises rather than rewrites it. 9 walks / 8 lists confirmed
  (`grep -n "for (const key of Object.keys" packages/ai/src/validate_config.ts` → 9;
  `grep -n "_KEYS" …` → 8 lists).
- **Hardwires something**: **YES, and it freezes an existing one.** `AI_CONFIG_KEYS`
  hardcodes `'claude'`, `'deepseek'`, `'kimi'` (`validate_config.ts:197-199`) while
  `AIProviderName = 'claude' | 'deepseek' | 'kimi' | (string & {})`
  (`define_config.ts:42`) explicitly admits a provider name the market has not produced
  yet. Generating the list from the interface preserves that, and the new scan makes it a
  red build to relax. Not I3's defect, but a generated+scanned key list is where a growing
  vocabulary becomes permanent, and the invariant never says so.
- **Mutant is real**: yes for the `cost` case; the second mutant ("add a field to
  `AIEmbeddingConfig` without regenerating: the contract spec must go red") is only real
  for a field declared on `AIEmbeddingConfig` itself — a field added to `AIProviderConfig`
  never enters the parse and the spec stays green.
- **Finding**: the mechanism as specified is a boot-breaking regression on the embedding
  block plus a presence rule with four escapes in the current file. Fixable (resolve
  heritage clauses; key the presence rule on "takes an object typed by a config interface"
  rather than on the function name), but it must be fixed in the plan, not discovered
  during execution.

### D10-I4: A host callback is declared through one seam form that carries its deadline and its fail posture

- **Inexpressibility holds**: **NO.** The claim is "Once `AiHostSeam` is the only way to
  declare a host callback, a new seam CANNOT be declared without a signal … the type
  constructor requires both." Nothing makes it the only way. `InjectionClassifier` is a
  bare `export type X = (ctx, tenant, input) => …` at `define_config.ts:1348-1352`; that
  spelling stays legal after the change, and the only thing that would catch it is the
  proposed `check-ai-config-bounds.mjs` rule — a scan. The document's own honest split
  ("half is a compile error and half is not") assigns the compile error to the declaration
  half, and that is the half that is actually a scan.
  Worse, the totality rule as stated ("every function-typed field in `define_config.ts`
  appears in `AI_HOST_SEAMS`") collides with seams for which a deadline is meaningless:
  `RedactOutput` is synchronous (`define_config.ts:1269-1273`, returns `string | null`) and
  is a per-fragment hook on the stream path; `AIToolHostDefinition.handler` (`:1423`) and
  `summarizeArgs` (`:1449`) are function-typed config fields with entirely different
  lifetimes. Either they are dragged into `AI_HOST_SEAMS` with nonsensical `*TimeoutMs`
  fields, or the scan needs an exemption list — which restores exactly the "somebody
  remembered" property I4 exists to remove.
- **Rebuilds something that ships**: no. `composeDeadlineSignal` reproduces at 19 hits
  across 10 files (9 consumers plus `host_deadline.ts`), so wiring the classifier into the
  existing seam rather than building a timeout inside `injection_gate.ts` is right, and
  `check-ai-invariant-9.mjs:83` really does declare `const RACED = /\braceDeadline\s*\(/`
  for one seam. Control grep: `grep -rln "composeDeadlineSignal" packages/ai/src` → 10
  files.
- **Hardwires something**: no; `MAX_AI_INJECTION_TIMEOUT_MS` in `constants.ts` is the house
  shape.
- **Mutant is real**: yes, and it is the best mutant in the document. A classifier returning
  a never-settling promise hangs today — `injection_gate.ts:56` awaits it bare inside the
  `for` loop at `:52`, `detectorFailed` is set only on a throw (`:64`) or a failed
  `isVerdict` (`:61`), so `onError: 'open'` cannot engage. A spec asserting the request
  proceeds within 50 ms with `detectorFailed` set goes red on today's code and green after.
- **Finding**: restate the strength honestly. The declaration half is a scan over
  `define_config.ts`, not a type, and the scan needs a principled exemption for synchronous
  and non-request-path function fields before it can be written at all.

### D10-I5: A mount reports what it registered; `void` is not a mount outcome

- **Inexpressibility holds**: yes for the narrow claim (a closure that returns nothing stops
  compiling), and the "returns a lie" residue is admitted. But the *behaviour* the statement
  specifies is not derivable from the data in scope: "an operation the host EXPLICITLY named
  that returns `skipped` logs a warning and emits `guard.ai_route_mount`". `routes.ts` sees
  only `mounted: ReadonlySet<AiRouteOperation>`, and `resolveAiRouteOperations(undefined)`
  returns the full set (`mount_gate.ts:353`) — indistinguishable from a host that named all
  seven. So either the warning fires for operations nobody named, or `options.operations !==
  undefined` has to be threaded through, which the mechanism never mentions. Under the first
  reading this repo's own demo trips it on every boot: `examples/api/start/routes.ts:88`
  omits `operations`, `examples/api/config/multitenancy.ts` declares no `extract` block, so
  `hasExtractSchemas` is false and `routes.ts:126` returns early on every e2e run.
- **Rebuilds something that ships**: no for the outcome type. But the claim under it is
  **false**: the inert-guard report says "there is no test anywhere that has executed a
  successful mount" and that I5's mutant "is the first test in this repo that ever executes
  a successful mount". `examples/api/start/routes.ts:88` mounts with a real chain
  (`middleware.tenantGuard()` + a marker) and ten specs under
  `examples/api/tests/@integration/e2e/ai/` drive the mounted routes. What is true is
  narrower and should be the sentence in the plan: no spec asserts on the mount *outcome*,
  and no spec covers the skip path — which the demo executes silently on every run.
  Control grep: `grep -rn "multitenancyAiRoutes" packages/ai/tests examples/api --include=*.ts`
  → 3 hits in the package's single integration spec, plus `examples/api/start/routes.ts:88`.
- **Hardwires something**: no; `AiMountSkipReason` as a closed union is the right shape.
- **Mutant is real**: the behavioural half yes, the **guard half is inert**. I5's guard is
  "the emission-matrix recipe for the new reason". The emission matrix is
  `const TRIP_MATRIX: Record<AiGuardId, TripRecipe>`
  (`security_ai_guard_emission_matrix.spec.ts:562`) — one recipe per guard *id*, and
  `guard.ai_route_mount` already has one (`:600-609`). There is no place to add a recipe for
  a new *reason*, and the matrix asserts nothing about `metadata.reason` beyond a 64-char
  length bound (`:1393-1397`). The registry entry at `ai_guard_registry.ts:107-121` carries
  no reason enumeration either — reasons are free-form metadata. So the reason vocabulary
  D10-I5, I6 and I7 all extend has zero guard coverage in this repo, and the named guard
  stays green with any reason string at all. This is the "structural scan asserting a guard
  is WIRED while the thing that breaks is delegated elsewhere" form.
  Two smaller inconsistencies: the mutant test asserts reason `operations_none_registered`
  while the mechanism only adds `operation_skipped`; and `guard.ai_route_mount` is
  registered `failMode: 'closed'`, `severity: 'high'` (`ai_guard_registry.ts:110,113`),
  which is the wrong posture for a permissive skip notice.
- **Finding**: the type change is sound; the diagnostic half is under-specified (no
  "explicitly named" signal exists) and its guard does not exist in the form named. Either
  build a reason-vocabulary control (a closed union per guard id, pinned by a spec) as part
  of this invariant, or stop citing the emission matrix as its guard.

### D10-I6: The middleware chain is ADMITTED by a total parse of the entry shapes, and the raw option never reaches the router

- **Inexpressibility holds**: **NO**, and this is the invariant the document singles out as
  "the only one whose central claim is enforced by the type system alone".
  1. `options` is the function parameter and stays in scope for the whole of
     `multitenancyAiRoutes`; it is used at `routes.ts:96` and `:168` today. Nothing about
     `assertAiMountAllowed` returning a parsed chain deletes `options.middleware` from
     scope, and the `as any` cast the claim concedes is needed
     (`;(group as any).use(...)`, `routes.ts:168`) is precisely the construct that makes
     `(group as any).use(options.middleware)` compile. "cannot be written" is false; "is
     not written" is true.
  2. The second sink is untouched. `packages/ai/src/routes.ts:96` is
     `;(handoff as any).use(options.companion!.handoffMiddleware)` — the raw option handed
     to the router for `POST {prefix}/companion/handoff`, the one anonymous route this
     package mounts. `assertCompanionMountAllowed` returns `{ warning?: string }`
     (`mount_gate.ts:299-302`) and I6's mechanism widens only `assertAiMountAllowed`'s
     return. So after I6 the guarded group is safe and the *unauthenticated* route still
     takes `false` / `[null]` straight from the host object — the strictly worse half of the
     defect, and the one D10-I7 spends a whole invariant on.
  3. Redefining `isAbsentAiMiddleware` as `(m) => !parseAiMiddleware(m).ok` fixes the
     `false` answer but conflates the parse's two failure members: a host pre-checking a
     malformed chain through the barrel (`src/index.ts:256`) is told it is "absent". That is
     R6 — absence conflated with a value — reintroduced at the public surface by the fix for
     R3. Export the parse, not a boolean.
- **Rebuilds something that ships**: no. The four refusals and their reasons reproduce
  (`grep -c "operations_" packages/ai/src/routes/mount_gate.ts` → 3; the JS-host threat
  model is at `:355-357`), and I6 correctly reuses them.
- **Hardwires something**: no.
- **Mutant is real**: yes. `security_ai_routes_mount_refusal.spec.ts:80-87` iterates exactly
  `[undefined, null, '', []]` against exactly the implementation's own enumeration
  (`mount_gate.ts:136-138`), so an admit-list case over
  `[false, 0, {}, [false], [undefined], [null], '']` does go red on today's code, and
  `isAbsentAiMiddleware(false) === true` through the barrel is a real second case.
- **Finding**: the mechanism must also route `routes.ts:96` through the parse (widen
  `assertCompanionMountAllowed`'s return the same way), and the inexpressibility claim
  should be downgraded from "the type system alone" to "one call site, by construction,
  pinned by a spec".

### D10-I7: A route mounts only if every control its own documentation names is installed AND consumed; a bound nothing reads is a boot refusal

- **Inexpressibility holds**: **NO — the invariant is refuted at the root, not at the edge.**
  `companion.handoffPerMinute` is not an absent bound. It is optional in config and
  *defaulted in the resolver*: `resolveCompanionSettings` clamps it to
  `DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE` (`ai_companion_controller.ts:130-134`;
  `constants.ts:2223` → 12, ceiling 240 at `:2226`). The confirmed defect is that the
  resolved value is read by nothing — verified,
  `grep -rn "handoffPerMinute" packages/ai/src` → declaration `define_config.ts:867`,
  key list `validate_config.ts:655`, bound `:726-729`, settings field
  `ai_companion_controller.ts:84`, clamp `:130-131`, and no consumer.
  Now read D8: **D8-I1 resolves `companion_handoff` to a policy that is never absent —
  "`handoffPerMinute` (default 12) over `AI_COMPANION_HANDOFF_WINDOW_SECONDS` — so
  `check`'s `if (!policy) return` cannot be reached on the anonymous route in any
  configuration"** (`D8-companion.md:33`, mechanism at `:38`). D10-I7's fix-order table
  makes D8's bucket-key fix a prerequisite. After that prerequisite lands, I7's third
  precondition asks a question whose answer is always yes, and its required-when-enabled
  rule refuses a configuration that is already safe. I7 itself concedes the break is
  "every such deployment today". That is a breaking boot change with zero safety delta,
  bought by a knob (`acknowledgeUnlimitedHandoff`) that grants a posture the design no
  longer permits — a box, not a control, on a bound that is now unconditional.
  The doctor line is duplicated too: D8-I5 already proposes that
  `ai_companion_check.ts:52-62` drop its `!== undefined` gate and interpolate
  `settings.handoffPerMinute` (`D8-companion.md:100`, coverage row `:203`).
- **Rebuilds something that ships**: partly YES, against a sibling design rather than the
  tree: the per-op policy, the doctor row and the "never absent" property are all D8-I1/I5's,
  and the only residue I7 owns is a mount-time precondition that its own prerequisite makes
  unreachable. Control grep as above; positive control
  `grep -c "emitAiGuardEvent" packages/ai/src/routes/mount_gate.ts` → 10 lines (the table
  claims 6; see below).
- **Hardwires something**: no.
- **Mutant is real**: technically yes (a new mount case would go red against today's gate),
  but it pins a refusal that should not exist after D8-I1. The second mutant
  ("delete the limiter's read: `check-ai-config-consumed.mjs` must fail") tests D3-I7's
  unbuilt script against D8-I1's wiring — neither half is this invariant's.
- **Finding**: **cut the required-when-enabled field, the mount precondition and the
  acknowledgement.** What survives, and is worth keeping, is the general rule — "a control
  which is validated, clamped and stored but never consumed must not reach a release" — as
  a contribution to D3-I7's consumption scan corpus. If the mount gate must ask a third
  question, the honest one is not "did the host set a number that already has a default"
  but "is the companion op's policy resolved and consumed", which is a property of D8's
  wiring and is answerable by the scan, not by the host.

## Coverage quality audit

Not re-counting: every row was machine-checked. On quality, four rows are nominal:

- **`packages/ai/src/routes/mount_gate.ts:299` → D10-I7.** Covered by the invariant I refute
  above. After D8-I1 the confirmed framing ("the shipped default installs no bound") is
  false, and what remains — three docblocks asserting a control nothing reads — is closed by
  D8-I1 + D3-I7, not by anything I7 adds. The location is covered by a sibling domain and
  this row over-attributes it.
- **`packages/ai/src/validate_config.ts:1969` → D10-I1.** The analysis concedes "STATIC half
  only", but the panel's *impact* lens says plainly "the primary site is `tool_gate.ts:96`,
  not `validate_config.ts:1969`". A boot ceiling on `tools.registry.length` does not address
  the confirmed framing (a silent drop with no event) at all, since `resolveToolRegistry`
  merges `resolveTools` output at request time. This row is covered by an invariant that
  addresses a different sentence; it should be reassigned to D4 with a boot-bound footnote.
- **`packages/ai/src/validate_config.ts:2237` → D10-I2.** The ordering relation is described
  in I2's own mechanism as "for legibility rather than for safety". The safety half — an
  absolute ceiling on `defaultLimit` *and* `maxLimit`, without which
  `{ defaultLimit: 5000, maxLimit: 5000 }` still boots and still runs a 5,000-row ANN scan
  per request, exactly the panel's "reachable through `maxLimit` alone" — depends entirely
  on I1's deletion sweep, and I1's mechanism never names `retrieval`. If the plan budgets
  this location to I2 alone, the ceiling is lost.
- **`packages/ai/src/routes.ts:126` → D10-I5.** Covered as a type change, but the diagnostic
  the panel's three lenses converged on ("the operation the host EXPLICITLY named") is not
  implementable from the data the mount walk holds (`mount_gate.ts:353`), and the guard named
  for the new reason cannot exist in the emission matrix as built.

`validate_config.ts:851` (the hex clause) and `define_config.ts:1367` (the classifier) are
covered with accurate, self-declared weakness — wiring rather than a type for the first, a
hard dependency on D5-I6 landing first for the second. Per the brief those admissions are
correct and are not findings.

## What the analysis MISSED

1. **`config.ai.rateLimit` is the domain's fourth unbounded-and-unwalked block and no
   invariant reaches it.** `assertRateLimit` (`validate_config.ts:2355-2366`) admits
   `limit` and `windowSeconds` with an inline positive-integer check, no ceiling, and no
   unknown-key walk; `rateLimit` is in no `_KEYS` list. I1 deletes a helper this function
   never called; I3's presence rule keys on `function assert*Config(` and this function is
   not named that. It is also the policy the whole companion rate-limit argument rests on.
2. **The second raw middleware sink.** `routes.ts:96` hands
   `options.companion!.handoffMiddleware` to the router with an `as any`, for the anonymous
   route. Neither I6 (which parses only the group chain) nor I7 (which asks about rate
   limits) touches it, and the pack's own #54/#71 framings apply to it verbatim.
3. **No control exists for the guard *reason* vocabulary this domain triples.** I5, I6 and I7
   add `operation_skipped`, `operations_none_registered`, `middleware_invalid` and
   `companion_no_rate_limit`. `AI_GUARD_REGISTRY` entries carry no reason list
   (`ai_guard_registry.ts:107-121`), the emission matrix is keyed by guard id
   (`security_ai_guard_emission_matrix.spec.ts:562`) and asserts only that metadata strings
   are ≤ 64 chars (`:1393-1397`). A reason typo, a duplicate, or a reason emitted with the
   wrong posture is invisible to every gate in the repo.
4. **A provider-name vocabulary hardwired at the top level.** `AI_CONFIG_KEYS` names
   `'claude'`, `'deepseek'`, `'kimi'` (`validate_config.ts:197-199`) while `AIProviderName`
   admits `(string & {})` (`define_config.ts:42`). I3 would generate that same triple into a
   checked-in file and put a scan behind it.
5. **Interface inheritance is invisible to the AST technique the whole of I3 rests on.**
   `AIEmbeddingConfig extends AIProviderConfig` (`define_config.ts:111`) — see I3 above. The
   same applies to `AIToolHostDefinition extends AIToolDefinition` (`:1422`).
6. **Two false statements in the supporting material.** (a) The inert-guard report's "there
   is no test anywhere that has executed a successful mount" and R8's "no harness at all" are
   wrong: `examples/api/start/routes.ts:88` mounts the routes for real and ten e2e specs
   drive them. (b) Four of the twelve "Already ships" control greps do not reproduce at
   `e861abd`: `emitAiGuardEvent` in `mount_gate.ts` is **10** lines, not 6;
   `aiCompanionGateRisk|aiMembershipGateRisk` is **12** hits, not 6;
   `grep -c "config.ai.preset" validate_config.ts` is **1**, not 2; and
   `assertAiExtractReviewEvidenced`'s three hits are the definition plus two in `routes.ts`
   (`:6` import, `:131` call) — it is **not** exported from `src/index.ts`. None of these
   changes the row's conclusion, but this is the stale-ledger failure mode the brief warns
   about, and the numbers should be re-run before they enter a plan.
7. **`assertPositiveInteger` appears twice on one field.** `semanticCache.ttlMs` is validated
   by both helpers on adjacent lines (`validate_config.ts:1799-1800`). Harmless, but it is a
   second, cheaper piece of evidence for R14 than the 25/22 split, and the deletion must not
   leave the field validated zero times.
8. **`scripts/check-ai-invariant-*.mjs` carry no `--self-test`.** The analysis says the new
   scan should have one "as the sibling scans carry". The self-test convention exists in
   `scripts/` broadly (10+ files) but in none of the twelve `check-ai-invariant-*` scans; the
   AI family's convention is a pure exported auditor plus a focused unit spec
   (`check-ai-invariant-13.mjs:26-28`). Follow the family, not the neighbourhood.

## What I did not verify

I read, in full: both D10 documents; `packages/ai/src/validate_config.ts` at every anchor
cited plus the helper region `:2600-2660`, `:387-530`, `:640-760`, `:840-1005`, `:1500-1620`,
`:1680-1850`, `:1880-2380`; `packages/ai/src/routes.ts:80-190`;
`packages/ai/src/routes/mount_gate.ts:1-60, 92-215, 295-389`;
`packages/ai/src/gateway/injection_gate.ts:40-70`; `packages/ai/src/gateway/image_gate.ts:128-285`;
`packages/ai/src/services/vector_store_service.ts:335-380`;
`packages/ai/src/services/retrieval_service.ts` (limit flow only);
`packages/ai/src/gateway/ai_companion_controller.ts:120-140`;
`packages/ai/src/isthmus/ai_guard_registry.ts:95-130`; the three inert specs; the emission
matrix's structure and its `ai_route_mount` recipe; `ai_config_keys_match_interface.spec.ts`
in full; `scripts/check-ai-invariant-9.mjs:70-100`; `scripts/check-ai-invariant-13.mjs:15-28`;
and the D8, D3 and D5 analyses at the points D10 cites them.

I ran greps and `sed` reads only. **I ran no test suite, no `npm run check`, no `npm run
gate`, and no typecheck** — so every "goes red" judgment above is reasoning over source, not
an executed mutant. I did not verify `@adonisjs/http-server`'s or `@poppinss/middleware`'s
handling of `use(false)` (the analysis deliberately does not depend on it, and I agree that
is the right call). I did not re-derive the `#nearReplay` double-count at
`ai_chat_controller.ts:740`/`:1728`, D5-I3's embedding arithmetic, or the runtime call graph
inside `ai_rate_limiter.ts`; for D8-I1's shape I relied on `D8-companion.md` as written
rather than re-verifying its claims against the tree. I did not run the e2e suite that I cite
as executing a successful mount — I verified the mount call site, the ten spec files and the
absence of an `extract` block in the demo config, not that the suite currently passes.
