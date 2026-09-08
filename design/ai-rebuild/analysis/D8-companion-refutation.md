# D8-companion — adversarial review

## Verdict summary

The diagnosis survives almost intact — I re-read every anchor it cites and found the
defect analysis accurate, including the two hardest premises (`handoffPerMinute` has
zero consumers; `RedisManager.subscribe.length === 2` against
`AbstractConnection.subscribe.length === 3`). What does not survive is the confidence
of three mechanisms. **The single strongest objection is that D8-I1 attaches its
"never absent" guarantee to the POLICY while leaving the LIMITER optional**:
`ai_companion_controller.ts:158` types `rateLimiter?: AiRateLimiter` and `:336` reads
`(this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check(...)`, so the claim
"`check`'s `if (!policy) return` cannot be reached on the anonymous route in any
configuration" is defeated without writing a single cast — and the design never
mentions `DISABLED_AI_RATE_LIMITER` (`ai_rate_limiter.ts:146-149`), the one object in
the package built specifically to have no policy. The domain's own headline ("every
bound is attached to the wrong noun") is reproduced inside its own fix. Three further
hard findings: D8-I3's `CompanionLease` proof-carrying argument is a bare structural
interface that four existing test files will teach the repo to fabricate in one line;
D8-I2's named mutant test cannot go green with D8-I2 applied, because it floods by
guard ID while the fix moves the property to the emission; and D8-I6's boot assertion
is located in a module the repo documents as unable to host it, against a function
that is in the public api-extractor golden.

## Per-invariant findings

### D8-I1: A request-rate bound is a property of the OPERATION, and its bucket is a value the caller cannot produce.

- **Inexpressibility holds**: **NO** — two bypasses, neither needing a cast.
  1. `packages/ai/src/gateway/ai_companion_controller.ts:336` is
     `await (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({...})`, and the
     dep is declared optional at `ai_companion_controller.ts:157-158`
     (`/** The per-key request rate limiter. Default: a disabled limiter. */
     rateLimiter?: AiRateLimiter`). `DISABLED_AI_RATE_LIMITER`
     (`packages/ai/src/services/ai_rate_limiter.ts:146-149`) is constructed with
     `policy: undefined`. Under the proposed redesign that constructor argument becomes
     a total `Record<AiRateLimitOp, ResolvedRateLimitPolicy>`, and the design says
     nothing about how the shared disabled limiter is rebuilt. Either it is handed a
     real record (in which case it stops being disabled and silently starts limiting
     chat/embed/extract/retrieve for every call site that omits the dep — a behaviour
     change on four ops the invariant claims are "unchanged"), or the optionality is
     preserved somewhere and the anonymous route can once again reach a no-op limiter.
     The invariant's stated property is about the policy; the reachable hole is the
     limiter.
  2. The brand's admitted residual — `sessionFingerprint(headerValue)` still compiles —
     is stated honestly and I do not count it against them. But the compensating
     control, the tenant-wide primary bucket, is the part I refute below under
     hardwiring, and it is the only half of the mechanism that actually closes `:339`.
- **Rebuilds something that ships**: no. `AiRateLimiter` and `CompanionSettings` appear
  in none of `packages/ai/etc/*.api.md` (control grep: `grep -rn
  "AiRateLimiter\|AiCompanionLimiter\|CompanionLease\|resolveCompanionSettings"
  packages/ai/etc/` → 0 hits, against the known-positive `grep -n "assertAiConfig"
  packages/ai/etc/ai.api.md` → 1 hit at :738, so the search works). Their own cited
  control grep is void, however: they write `grep -n "AiRateLimiter"
  packages/ai/index.ts` → 0 hits, and **`packages/ai/index.ts` does not exist** (`ls
  packages/ai/` shows no `index.ts`; the barrel is `packages/ai/src/index.ts`). The
  conclusion is right; the proof is a grep against a missing file, which is exactly the
  empty-grep failure mode this corpus keeps finding.
- **Hardwires something**: **YES**, twice.
  1. `AI_COMPANION_HANDOFF_WINDOW_SECONDS = 60` is a package constant with no config
     field, on the one op whose four sibling ops get a host-settable
     `config.ai.rateLimit.windowSeconds`. A deployment that wants a 10-minute companion
     window cannot express it, and the invariant does not argue why this window alone
     is not the operator's.
  2. `AI_COMPANION_TENANT_HANDOFF_FACTOR` (proposed 20) is a decision weight, and the
     R7 justification for making it derived rather than configured is misapplied. R7
     bites when one quantity is a FUNCTION of another and an independent pair is
     incoherent — the shipped `leaseTtlMs = heartbeatMs *
     AI_COMPANION_LEASE_TTL_FACTOR` (`ai_companion_controller.ts:138`) is that shape,
     because a lease shorter than its refresh interval is meaningless. A per-session
     rate and a per-tenant rate are not that shape: they bound two different
     populations, exactly as `maxStreamsPerUser` and a hypothetical tenant stream cap
     would. Deriving the tenant ceiling as `handoffPerMinute * 20` makes the PRIMARY
     bound — the one the anonymous caller cannot vary, and therefore the only one that
     bites — a fixed multiple of a number that says nothing about how many phones the
     tenant runs. At defaults a tenant is capped at 240 handoffs/min fleet-wide
     (`MAX_AI_COMPANION_HANDOFF_PER_MINUTE = 240`, constants.ts:2226); an operator who
     tightens `handoffPerMinute` to 1 to harden one phone silently caps their whole
     warehouse at 20/min. The invariant's Open Decision 1 names the lockout TRADE but
     never that the ceiling's MAGNITUDE is unsizable by construction.
- **Mutant is real**: yes. (a) is the strongest mutant in this document: rewriting
  `security_companion_handoff_is_bounded.spec.ts:81-85` to post `handoffPerMinute + 1`
  handoffs with FRESH random session ids does go red against the session-only bucket —
  I confirmed the current file asserts the inverse property at :81-85 with the comment
  "the bucket is keyed on tenant and session, neither of which the caller picks", and
  that the fixture builds a REAL `AiRateLimiter` over a recording consumer (:41-53), so
  the key shape is genuinely under test. (b) is real too.
- **Finding**: The "no configuration can reach the early return" claim is false as
  stated (`ai_companion_controller.ts:336` + `ai_rate_limiter.ts:146-149`), and the
  design must say what happens to `DISABLED_AI_RATE_LIMITER` under a total policy
  record — the honest fix is to make `rateLimiter` a REQUIRED dep on this controller,
  which is a real, unbudgeted change to `routes/operations/companion.ts` and to every
  companion test harness. Separately, the derived tenant ceiling is an R7 misdiagnosis
  that produces a fleet-wide bound no operator can size. Minor accuracy: the claimed
  "five call sites written out five times as `provider.keyFingerprint ??
  provider.name`" is four — `ai_retrieve_controller.ts:90` passes
  `this.deps.retrieval.providerFingerprint`, a different derivation.

### D8-I2: A guard emission reachable without a principal is counted, never broadcast — and that is decided by the emission's reachability, not by the guard's identity.

- **Inexpressibility holds**: partly, and their split is accurate. The total
  `AI_RATE_LIMIT_OP_AUDIENCE` record IS prevention for the limiter; the controller half
  is honestly labelled DETECTION. Verified premises: `guard.ai_rate_limited` is
  `severity: 'warn'` with no `dispatchPolicy` (`ai_guard_registry.ts:219-232`),
  `aiGuardDispatchPolicy` defaults to `'broadcast'` (:926), `ISTHMUS_BUDGETS.warn = 50`
  (`packages/core/src/sdk/guard_audit.ts:57-62`), 30 entries in the AI registry carry
  `severity: 'warn'` so 29 others share that window, and the `dispatch` option really
  is honoured at `guard_audit.ts:309` with zero consumers in `packages/ai/src` today.
- **Rebuilds something that ships**: no. Control grep: `grep -rn "dispatch: false"
  packages/ai/src` → 0, proved non-vacuous by the paired `grep -rn "dispatchPolicy"
  packages/ai/src packages/core/src` → 9 hits (ai_guard_registry.ts:64/835/926,
  core registry.ts:62/87, guarded_identifier.ts:20, sdk/guard_audit.ts:136/307/309).
- **Hardwires something**: no.
- **Mutant is real**: **NO** — and this is the sharpest inert-guard finding in the
  domain. The named mutant is "flip `companion_handoff` to `'principal'` in the audience
  record; the generalised `security_ai_guard_emission_matrix.spec.ts:1471` flood test
  must go red". But the generalisation described is "derive the id set from the
  anonymous-reachability scan, flood each, assert `captured.length === 0`". Flooding an
  id means calling `emitAiGuardEvent('guard.ai_rate_limited', { tenantId })` directly,
  as the existing case does at :1489-1493 — and D8-I2's whole point is that the
  count-only decision now lives in the EMISSION's option bag, computed inside
  `AiRateLimiter.check`, not in the registry entry the id resolves to. A spec that
  emits by id therefore broadcasts and asserts `captured.length === 0` fails **with the
  fix correctly applied**, not with the mutant planted. This is D8-I2's own R14 biting
  its own guard: the spec takes its subject from an id, and the property has stopped
  being a property of ids. To be authorable the case must drive
  `AiRateLimiter.check(...)` (or `emitAnonymousAiGuardEvent`) over a consumer that
  returns `count > limit`, which is a materially different spec from the one named.
- **Finding**: The named mutant test is not merely inert, it is inverted. Also, the
  anonymous-emission inventory is incomplete: `#refusePayload`
  (`ai_companion_controller.ts:690-696`) emits `guard.ai_companion_payload_rejected`,
  which is registered `severity: 'warn'` with NO `dispatchPolicy`
  (`ai_guard_registry.ts:877-883`) and is reachable ONLY from the handoff — the
  anonymous route — via `#admitPayload` (:614/:622/:634/:640) and `#askHost`
  (:670/:673). It is a second broadcasting warn guard on the route the invariant says
  has one. The proposed `check-ai-anonymous-guard-dispatch.mjs` scan, following
  "same-package callees one level (the controller's private methods)", reaches
  `#refusePayload` and must fail on it at introduction, since it is neither registered
  count-only nor routed through `emitAnonymousAiGuardEvent`. The invariant decides
  nothing about it, so its guard cannot land green as written. (Mitigation the analysis
  could have claimed and did not: reaching `#refusePayload` requires a token that
  survived `claimToken`, so it is not an unauthenticated flood vector — but a
  deployment whose `authorizeHandoff` denies broadly emits one broadcast warn per
  legitimate phone, which is the same window exhaustion at lower volume.) Finally, the
  scan's stated entry point `src/routes/routes.ts` does not exist; the file is
  `packages/ai/src/routes.ts`.

### D8-I3: The stream cap is a lease on a STREAM, and no companion state is written before a lease is held.

- **Inexpressibility holds**: **the identity half yes, the ordering half NO.**
  The identity half is genuinely strong: `acquire` takes `sessionId: string`
  (`companion_limiter.ts:92-98`) and is fed `opened.sessionId`
  (`ai_companion_controller.ts:247`); a rename plus a brand makes that a compile error,
  and two streams can never share a ZSET member.
  The ordering half is not. `open(options & { lease: CompanionLease })` claims
  `AiCompanionSessionStore.open` "takes a `CompanionLease` it cannot fabricate", but
  `CompanionLease` is a bare structural interface —
  `packages/ai/src/services/companion_limiter.ts:67-70`:
  `export interface CompanionLease { refresh(): Promise<void>; release(): Promise<void> }`.
  Any object literal satisfies it. `store.open({ ..., lease: { refresh: async () => {},
  release: async () => {} } })` typechecks with no cast, and the invariant itself says
  the parameter is "unused at runtime", so the fabrication has zero runtime cost and
  leaves no trace. Worse, the change forces that literal to be written in four existing
  files that call `store.open` outside the controller —
  `packages/ai/tests/@guarantees/behavior/unit/behavior_companion_session_lifecycle.spec.ts:171`,
  `packages/ai/tests/@guarantees/security/unit/security_companion_token_is_single_use.spec.ts:99`,
  `packages/ai/tests/@guarantees/security/integration/security_ai_purge_completeness_real_stores.spec.ts:256`,
  `packages/ai/tests/@integration/fault_injection/companion_redis_down_mid_session.spec.ts:136`.
  Once four copies of a fake lease exist in the repo, the fifth in production code is a
  copy-paste and nothing objects. The comparison to `redis_seam.ts`'s
  `del: Promise<number>` is not apt: there the type carries a value the RUNTIME
  produces and consumes, so widening it loses a real guarantee; here the type carries
  nothing. To be a real proof the lease must be branded (a `unique symbol` field only
  `acquire` can produce), which the invariant does not propose.
- **Rebuilds something that ships**: no. The "Already ships" rows for the ADD-THEN-CHECK
  pipeline and the PEXPIRE re-arm are accurate — I read `companion_limiter.ts:120-159`
  and both are argued in the docblock at :26-42.
- **Hardwires something**: no.
- **Mutant is real**: yes, both. (a) acquiring twice with one session id and two minted
  stream ids at `cap: 1` genuinely cannot pass today, and I confirmed every case in
  `performance_companion_stream_cap_holds.spec.ts` passes distinct session ids
  ('s1'/'s2'/'s3' at :110-116, 'session-a/b/c' in the real-Redis sibling at :206-217),
  including the case at :268 self-labelled "ANTI-INERT". (b) works because the fake
  separates ZSET storage from string storage —
  `companion_doubles.ts:38` (`readonly values`) vs `:40` (`readonly sets`) — so
  `harness.redis.values.size` really is unchanged across a lease-only refusal. The
  line-order clause on `check-ai-invariant-9.mjs` is the house technique
  (`check-ai-invariant-7.mjs:16` states "the scan enforces line order, not mere
  presence") and does catch the named reorder.
- **Finding**: `CompanionLease` is not a proof-carrying argument, it is a shape any
  caller can type in one line, and the change itself mints four in-repo examples of
  doing so. Brand it or drop the claim.

### D8-I4: Every companion refusal leaves through one exit that renders it, counts it and attributes it.

- **Inexpressibility holds**: **NO**, on three counts.
  1. The stated guard — "no `throw new AIException` may appear in
     `src/gateway/ai_companion_controller.ts` outside `#refuse`" — cannot be satisfied.
     Two of the throw sites the invariant itself lists are in MODULE-LEVEL functions
     that cannot call an ECMAScript `#`-private method: `parseAttachBody`
     (`ai_companion_controller.ts:794-805`, throw at :801) and `resolveHandoffTenant`
     (`:829-841`, throw at :836). Either they move into the class (unstated, and
     `resolveHandoffTenant` is deliberately a free function per its docblock at
     :820-828) or the guard needs carve-outs, at which point it is a two-entry
     allowlist rather than a rule.
  2. The subject half is called "strong". It is not: `#refuse(code, { sessionId,
     channel })` must accept `sessionId: string | null`, because `:534`
     (`handle_unverified`) legitimately passes `null` and the invariant says so. A
     required parameter of a nullable type is a PROMPT, not a prevention — the exact
     bug (`sha256('')` for a refusal that knew a session) is re-writable in one
     keystroke at any future post-resolution branch by passing `null`. That is the same
     strength class the invariant honestly labels DETECTION elsewhere, and it should be
     labelled that way here.
  3. Scope is undercounted. The file has **14** `throw new AIException` sites
     (:257, :365, :374, :381, :413, :472, :534, :548, :555, :570, :696, :747, :801,
     :836), not "eight independent `throw` statements". Four of them (:365-:413) are
     inside `handoff`'s existing try and are already rendered and counted by the catch
     at :445-460; forcing them through a channel record is neither argued nor needed.
- **Rebuilds something that ships**: no. `#refusePayload` really is the shipped
  correct version (definition + 9 call sites; `grep -c "#refusePayload"` → 10).
- **Hardwires something**: no. `CompanionRefusalCode` closes a vocabulary that is
  already closed by `STATUS_BY_CODE` in `ai_exception.ts`.
- **Mutant is real**: yes, all three. (b) in particular goes red today because
  `#auditFailure` writes `sessionHash: companionSourceHash(sessionId ?? '')`
  (`ai_companion_controller.ts:741`) off an ambient `let sessionId` declared at :200 and
  assigned only at :241.
- **Finding**: beyond the three above, **D8-I4 collides with D8-I1 and the fix-order
  table does not name it.** D8-I4's mechanism is "one `try` from `resolveHandoffTenant`
  to the response, with … `renderAndAuditRefusal(ctx, tenant, error, subject)` for the
  post-tenant zone". The rate-limit refusal (`ai_companion_controller.ts:335-351`) is
  POST-tenant — the tenant is resolved at :328 — so merging the two try blocks routes
  it into the auditing zone. That reintroduces exactly the harm the docblock at :342-349
  exists to prevent ("A row per refused request would turn the limiter into an
  amplifier for database writes, which is the exact harm it is here to prevent"), and
  it becomes live the moment D8-I1 makes the limiter bite. The deliberate no-audit
  exception on the rate-limit path is a THIRD zone, and the invariant's two-zone type
  cannot express it.

### D8-I5: There is one resolver for the companion's bounds, and every reader derives from it.

- **Inexpressibility holds**: yes, and the split is accurate. The pre-filter half is
  genuinely strong — I checked the arithmetic: `maxBase64CharsFor(M) = 4*ceil(M/3)`; at
  M = 262144 that is 349528, which is exactly the padded encoding of 262144 bytes, so
  the boundary payload is admitted and the authoritative check at :622 decides. It can
  over-admit by at most two bytes' worth of characters and can never over-refuse, which
  is the stated property. The single-resolver half is honestly labelled DETECTION.
- **Rebuilds something that ships**: no. `validate_config.ts:735-742` really does
  restate `?? DEFAULT_AI_COMPANION_SESSION_TTL_MS` / `?? DEFAULT_AI_COMPANION_TOKEN_TTL_MS`
  by hand for its cross-field rule, and `ai_companion_check.ts:52-62` really does gate
  on `!== undefined` and interpolate the string `'the default'`. Control grep:
  `grep -rn "resolveCompanionSettings" packages/ai/src` → 4 hits, ALL inside
  `gateway/ai_companion_controller.ts` (:77 docblock, :104 definition, :194, :308) —
  neither the doctor nor the validator calls it. Non-vacuous by the paired
  `grep -rn "payloadMaxBytes" packages/ai/src` → hits including the consuming
  comparisons.
- **Hardwires something**: no.
- **Mutant is real**: yes. Confirmed no spec posts a boundary payload — the only
  `payloadMaxBytes` reference in the whole test tree is
  `security_companion_handoff_is_bounded.spec.ts:337` (`payloadMaxBytes: 32`, posting an
  over-length PNG), so mutant (a) is a genuinely new case that goes red on the restored
  `ceil(len*3/4)`. Mutant (b) is real too.
- **Finding**: CLEAN on the four questions. One implementability objection worth
  carrying into the plan, because it is not free: `resolveCompanionSettings` lives in
  `gateway/ai_companion_controller.ts`, which value-imports `gate_chain.js`,
  `companion_token.js`, `image_gate.js`, `audit_seam.js`, `companion_session.js` and
  `ai_rate_limiter.js` (`ai_companion_controller.ts:1-45`). Making
  `validate_config.ts` call it gives the package's "eager, pure validation" module
  (its own docblock at :245-251) a value edge onto the heaviest module in the package —
  and `validate_config.ts` is reached from `config_preset.ts:3` and from the public
  barrel (`src/index.ts:169`), i.e. from a host's config file at boot. The invariant
  should say that `resolveCompanionSettings` MOVES to a small leaf module (e.g.
  `src/services/companion_settings.ts`) rather than that three readers import the
  controller. Same applies to `ai_companion_check.ts`.

### D8-I6: A host binding is proven at boot to accept the arguments the seam's contract depends on.

- **Inexpressibility holds**: they say outright "it does not, and I will not pretend
  otherwise", and that admission is **accurate** — a three-parameter `subscribe` that
  ignores `options` passes the check. Graded as honest, not a finding. I confirmed both
  load-bearing premises independently:
  `node_modules/@adonisjs/redis/build/redis_manager-2C4xe3wf.js:964` is
  `subscribe(channel, handler)` (arity 2, declared
  `subscribe(channel: string, handler: PubSubChannelHandler): void` at
  `build/src/redis_manager.d.ts:110`), and `:778` is
  `subscribe(channel, handler, options)` (arity 3, no default value, declared
  `subscribe(channel, handler, options?: PubSubOptions): void` at
  `build/src/connections/abstract_connection.d.ts:158`). `unsubscribe` is 1 vs 2. The
  seam's third parameter is optional (`redis_seam.ts:112`), so the 2-arity function is
  assignable — the "TypeScript structurally cannot catch it" claim holds.
- **Rebuilds something that ships**: **YES** — the "Already ships" table misses the one
  row that matters most to this invariant. `packages/ai/providers/ai_provider.ts:1236`
  is `assertCryptoPeerForAtRest(app, ai)`, an existing container-aware, async,
  boot-time gate that routes a fail-closed abort through `failAiConfig`. And
  `validate_config.ts:171-176` documents that seam in exactly these terms:
  "*so the provider's boot-time crypto-peer check (which needs container access this
  pure validator lacks) routes a fail-closed abort through the SAME
  `guard.ai_config_invalid` emission + throw*". D8-I6 proposes putting a
  container-resolving check into `validate_config.ts` — the module whose own docblock
  says it cannot do that. Control grep: `grep -rn "failAiConfig" packages/ai` → 7 hits
  (validate_config.ts:177 definition, ai_provider.ts:39/390/1245/1274,
  config_preset.ts:3/35), proved non-vacuous by `grep -rn "assertAiConfig"` → the
  definition plus provider call at :704 plus a dozen spec sites.
  Two consequences the invariant states wrongly:
  * "**additive at the public surface**" is **false** as located. `assertAiConfig` is in
    the api-extractor golden — `packages/ai/etc/ai.api.md:738`:
    `export function assertAiConfig(config: AiConfig | undefined): void;`. Adding a
    container argument and making it async is a BREAKING public signature change plus a
    golden regeneration.
  * mutant (b) — "*a new `behavior_validate_config` case passing a two-argument
    `subscribe` stub must go red*" — **is unauthorable**. `assertAiConfig` takes
    `(config: AiConfig | undefined)`; there is no parameter a subscribe stub can arrive
    through. The mutant only exists once the check moves to the provider, which is a
    different mechanism from the one written.
- **Hardwires something**: **YES**. `subscribe.length >= 3` and `unsubscribe.length >= 2`
  are bare arity literals in a branch with no `DEFAULT_*`/`MAX_*` pair — and worse, they
  hardwire a fact about a third party's *parameter list formatting*, not its behaviour.
  `Function.prototype.length` stops at the first defaulted parameter, so the day
  `@adonisjs/redis` ships `subscribe(channel, handler, options = {})` — a
  behaviour-preserving patch-level tidy — a **fail-closed boot gate refuses to start
  every companion-enabled deployment in the fleet**. That is a supply-chain-triggered
  outage bought to detect a metric inversion. It is also, precisely, R3 (a hand-rolled
  shape check over a foreign type) — the root cause this analysis marks confirmed for
  this very defect, reproduced in its own fix.
- **Mutant is real**: (a) yes — I confirmed
  `resilience_companion_bus_real_redis.spec.ts` asserts only `redis.publish(...) === 1/0`
  (:103, :110, :169, :175, :181) and listener delivery, never `bus.attached()` and never
  an `ai_companion_bus` outcome, so a case reading `subscribed` is genuinely new and
  genuinely red against the manager binding. (b) no — unauthorable as located, per
  above. The `FakeRedis.subscribe` change is a correct and important catch: the double
  at `companion_doubles.ts:157-174` really does implement the three-argument shape and
  call `options?.onSubscription?.(set.size)`, so the whole unit tier is structurally
  incapable of exhibiting the class.
- **Finding**: the WIRING half (`.connection()`) is sound and by itself closes
  `companion_bus.ts:147` — I checked that both `RedisConnection` and
  `RedisClusterConnection` merge `IORedisBaseCommands`
  (`build/src/connections/redis_connection.d.ts`, `redis_cluster_connection.d.ts` tail),
  which carries `scan`/`mget`/`del`/`unlink`/`zrem`/`pipeline`/`publish`, so
  `GetConnectionType<...>` should still satisfy `AiRedisCompanion`. The BOOT-ASSERTION
  half should be rewritten: put it in `ai_provider.ts` beside
  `assertCryptoPeerForAtRest`, route it through `failAiConfig`, and drop the arity
  predicate in favour of a behavioural one (subscribe to a throwaway channel at boot and
  require `onSubscription` within the timeout, or simply let mutant (a)'s runtime
  outcome be the whole control). As written the invariant is a public breaking change,
  an unauthorable mutant, and a fail-closed dependency on an upstream's parameter list.

## Coverage quality audit

The row-per-location table is complete and every anchor exists; I did not re-count. On
quality:

- **`:336` and `:130` (D8-I1) — substantively covered but by a weakened mechanism.**
  The "policy is never absent" property is the whole of what these two rows claim, and
  it is defeated at `ai_companion_controller.ts:336` by the optional dep. Until the
  design says `rateLimiter` becomes required, these two rows read "fully covered" for a
  property the mechanism does not deliver.
- **`:339` (D8-I1) — nominal.** The brand is admitted not to close it; what closes it is
  the tenant-wide primary bucket, whose magnitude I argue above is underivable from
  `handoffPerMinute`. The row says "fully covered by the brand plus the tenant-wide
  primary bucket"; the honest reading is "covered by a bound whose size no operator can
  set correctly".
- **`:241` (D8-I4) — nominal on the subject half.** The row says "fully covered", and
  the mechanism is a required parameter of type `string | null`. That is detection at
  the review stage, not prevention. The three named branches (:548, :555, :570) get
  fixed; the fourth author does not get stopped.
- **`companion_bus.ts:147` (D8-I6) — covered by the wiring only.** The row's second
  sentence ("the binding mismatch cannot boot") rests on the boot assertion, which as
  located cannot be written. The wiring alone does close the location, so this is a
  claim-strength problem rather than a coverage hole.
- **`:328` (D8-I4) — correctly narrow.** The row honours the panel's refutation and
  covers only the response-shape break. Clean.
- **`:482` (D6-I7) — the deferral is correct, but one of the two "facts D6's pack could
  not see" is wrong.** See below.

## What the analysis MISSED

1. **`guard.ai_companion_payload_rejected` is a second broadcasting `warn` guard on the
   anonymous route.** Registry entry at `ai_guard_registry.ts:877-883`: `severity:
   'warn'`, no `dispatchPolicy`, so it broadcasts. It is emitted only from
   `#refusePayload` (`ai_companion_controller.ts:694`), reachable only from `handoff`.
   D8-I2's altitude argument names one anonymous emission; there are two, and D8-I2's
   own proposed callee-graph scan reaches this one and must fail on it at introduction.
   The invariant decides nothing about it.

2. **D8-I4 collides with D8-I1's deliberate no-audit rate-limit path, and the fix-order
   table is silent.** Detailed under D8-I4. Merging `handoff`'s two try blocks routes a
   rate-limit refusal into `renderAndAuditRefusal`, turning a now-biting limiter into
   the database-write amplifier `ai_companion_controller.ts:342-349` argues it exists to
   prevent. This is the same class of "the obvious order is worse" the table is built
   to record, and it is the one instance the table misses.

3. **The `Referenced, not duplicated` section hands D6-I7 a construction the panel
   already ruled out.** Fact #2 says "the correct construction is one field away in the
   same record: `owner` is `companionUserMac(macKey, tenantId, principal)`, a keyed,
   tenant-scoped MAC … The companion already demonstrates D6-I7's construction." But
   that MAC key is `deriveAiCompanionMacKey(appKey)` (`ai_companion_controller.ts:752`,
   via `#macKey()`), i.e. **APP_KEY-derived and therefore rotating** — the controller
   says so itself at :560-564 ("It matters on the day the MAC key is rotated while
   sessions are live"). The pack's own panel correction on #122 rules exactly this out:
   "*Any fix must keep the digest RECOMPUTABLE from a plain principal, because
   `tenant:ai:purge --principal` re-derives it to count and scope a DSAR erasure …; a
   fixed non-rotating HKDF domain satisfies that, **a per-APP_KEY MAC does not***."
   Offering it to D6 as new evidence risks steering D6-I7 into the failure its own
   fix-order constraint (`D6-audit-chain.md:447`) exists to prevent. Fact #1 (the digest
   is also in the Redis record, `companion_session.ts:168`) is correct and useful.

4. **A false control grep.** `grep -n "AiRateLimiter" packages/ai/index.ts` is cited as
   proof that `AiRateLimiter` is not a public host type. That file does not exist. The
   conclusion happens to be true (`packages/ai/etc/ai.api.md` contains none of these
   symbols), but the stated proof is a grep over nothing — the corpus's own recurring
   failure mode, appearing inside a document whose Honesty bound claims "control greps
   run, with the empty results proved by a paired known-positive".

5. **`resolveCompanionSettings`'s location is load-bearing and unaddressed.** D8-I5
   assigns three new readers to a function that lives inside the controller's import
   graph. The relocation is the difference between the invariant being implementable and
   being an import-graph regression on a module the package calls "pure" and the public
   barrel re-exports.

6. **Minor anchor drift, none of it load-bearing** (recorded so the plan does not chase
   it): `AI_COMPANION_LEASE_TTL_FACTOR` is consumed at controller **:138**, not :136;
   `acknowledgeNoCompanionGate` in `validate_config.ts` is at **:649**, not :647;
   `#auditFailure`'s empty hash is at **:741**; the `AiRateLimiter` singleton begins at
   `ai_provider.ts:256`; the bus binding is at **:306**; `src/routes/routes.ts` is
   `src/routes.ts`.

## What I did not verify

I read source only. **I ran no build, no typecheck, no `npm run test`, no
`npm run gate -- ai` and no `npm run check`.** Every assignability and arity claim above
is read off declarations and shipped JavaScript
(`node_modules/@adonisjs/redis/build/redis_manager-2C4xe3wf.js:778/964`,
`build/src/redis_manager.d.ts:110`, `build/src/connections/abstract_connection.d.ts:158`,
`build/src/connections/redis_connection.d.ts`, `.../redis_cluster_connection.d.ts`), not
executed — in particular I did NOT run `RedisManager.prototype.subscribe.length` or
`AbstractConnection.prototype.subscribe.length`, and my claim that a future
`options = {}` default would drop the arity to 2 follows from the language spec rather
than from an experiment.

I did not verify by execution that `.connection()` typechecks against `AiRedisCompanion`
in this repo's tsconfig; I inferred it from the `IORedisBaseCommands` declaration merge
on both connection classes and from `GetConnectionType`'s definition
(`build/src/types.d.ts:293`). If `RedisConnections` is not augmented in a host app,
`connection()` with no argument may infer a `keyof` union and that inference should be
checked before D8-I6's wiring is written — it is the one place where D8-I6's remaining
sound half could still need a cast.

I did not read every sibling analysis. I read `D6-audit-chain.md` (D6-I7 and its
fix-order row) because D8 defers `:482` to it. I did not read D1 to confirm that D1-I7
("a documented bound has a named consumer") exists in the form D8-I1's Guard section
assumes.

Control greps I relied on, each paired with a known positive:
`resolveCompanionSettings` → 4 hits (all in the controller) against `payloadMaxBytes` →
multiple hits including the consuming comparisons; `dispatch: false` in `packages/ai/src`
→ 0 against `dispatchPolicy` → 9 hits across both packages; symbols in
`packages/ai/etc/` → 0 for `AiRateLimiter`/`CompanionLease`/`resolveCompanionSettings`
against `assertAiConfig` → 1 hit at `ai.api.md:738`.
