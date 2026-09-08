# 14 The companion: the anonymous surface, and the bound that never bit

Wave 9. Twelve locations, two critical, three high, four medium, three low, and six invariants. The two
criticals are two of the five in the whole corpus, and they are one defect written down twice in one
file: `companion.handoffPerMinute` is resolved and clamped at `ai_companion_controller.ts:130`, and the
check that would enforce it at `:336` runs against a limiter the route is allowed not to have. That is
why `COVERAGE.md` gives both rows to the same invariant, P1.

**This rail owns the third of the five orderings in `19-execution.md` section 1**, and it is the one
whose second half a reader will not predict. The first half is ordinary: enforce
`companion.handoffPerMinute` before changing the bucket key and you ship a guard that one header
rotation defeats, because the bucket is keyed on a session id the anonymous caller supplies. The second
half is that making the bound bite is also what arms a denial-of-observability primitive.
`guard.ai_rate_limited` is `severity: 'warn'` with no `dispatchPolicy` (`ai_guard_registry.ts:219-232`)
so it broadcasts, `ISTHMUS_BUDGETS.warn` is 50 emissions per 10 seconds per process
(`packages/core/src/sdk/guard_audit.ts:57-62`), and 30 AI registry entries carry that severity, so 29
other AI guards share the window. Today the guard never fires here, because the bound is inert. The
moment it bites it fires from unauthenticated traffic at a rate the caller chooses, and the caller can
hold `guard.ai_output_dlp_blocked`, `guard.ai_tool_denied` and `guard.ai_rowscope_refused` off the
broadcast channel for every tenant on the pod. The registry already makes that argument, in this file,
for the sibling guard on this very route (`ai_guard_registry.ts:838`).

So one of the six invariants closes no location. P2 exists because landing P1 without it is the one
outcome the analysis calls worse than the status quo, and the adversarial review made that worse still
by finding a second broadcasting `warn` guard on the same route the first design had not seen.

## 1. What already ships

Three of the six invariants are a shipped pattern moved one level up rather than a new one:

- **The limiter's Redis pipeline is correct.** The add-then-check ordering and the PEXPIRE re-arm
  (`companion_limiter.ts:120-159`) are both argued in the docblock at `:26-42` and survive untouched. P3
  changes what the sorted-set member **is**, never how it is written.
- **The one-emission-site pattern is already here, eleven lines from where it is missing.**
  `#refusePayload` (`ai_companion_controller.ts:690-696`, definition plus nine call sites) carries the
  docblock "One emission site for every payload refusal, so the guard cannot be forgotten". P4 is that
  sentence applied to the seam that owns it instead of to one call site.
- **The registry already knows the answer for an anonymous guard.**
  `guard.ai_companion_token_invalid` carries `dispatchPolicy: 'count-only'` at
  `ai_guard_registry.ts:835`, and `:838` argues why: a caller who can trip a guard at will must not be
  able to spend a shared window. The kernel seam P2 needs ships too: the `dispatch` option is declared
  at `packages/core/src/sdk/guard_audit.ts:158-167` and honoured at `:307-309`, with the counters and
  the per-tenant `ai_guard_rejections` bridge (`:293-301`) untouched by it. Zero call sites in
  `packages/ai/src` today.
- **The genuinely derived relation here is the lease TTL**, `leaseTtlMs = heartbeatMs *
  AI_COMPANION_LEASE_TTL_FACTOR` (`ai_companion_controller.ts:138`). A lease shorter than its own
  refresh interval is meaningless, so that pair really is function-of shaped and stays derived. Section
  4 records how the first design mistook a second pair for the same shape.
- **Five companion bounds are already boot-validated** through `assertBoundedInteger` at
  `validate_config.ts:706-731`, with a cross-field `fail()` rule beside them at `:735-742`. P1 and P5
  add to that set; neither invents the pattern.
- **The bus's fail-open posture is deliberate and correct.** `companion_bus.ts:84-93` argues that a
  subscription which never lands still leaves the caller's reconcile read delivering the payload one
  heartbeat later. P6 does not change that; it changes only whether the metric tells the truth about it.
  Relatedly, `ai_companion_check.ts:16-20` declines a detached-subscriber doctor check because "the
  signal for that is a metric every pod exports", which is the right call about a metric that currently
  cannot report the good case.
- **A refusal before membership is deliberately uncaught.** `gate_chain.ts:286-292` argues that a
  request refused before membership "is not a request that happened", and every AI route behaves that
  way. P4 preserves it rather than sweeping it into the new choke.
- **Two test-side facts P3 leans on ship already**: `check-ai-invariant-7.mjs:16` states "the scan
  enforces line order, not mere presence", which is the clause P3 adds to `check-ai-invariant-9.mjs`;
  and `companion_doubles.ts:38` holds `values` while `:40` holds `sets`, so "a refused attach wrote
  nothing" is an assertion the harness can make.

## 2. The gap

**The bound is dead three times over, and each death is independent.** `companion.handoffPerMinute` is
resolved, clamped, boot-validated and documented, and nothing reads it: `grep -rn "handoffPerMinute"
packages/ai/src` returns 7 hits, all declaration, clamp, validation and config, and zero call sites
(control positive: `payloadMaxBytes` returns 14 hits including the consuming comparisons at `:614` and
`:622`, so the search works). That is `:130`, and it is critical because the knob is published at
`define_config.ts:861-866` and `docs/reference/configuration.md:432`, so an operator can read the
number, set it, watch the doctor report it, and be protected by nothing. Wiring it in would not help.
The bucket at `:339` is keyed on `fingerprint: sessionId`, read from a client header at `:318`, before
`claimToken` at `:356` has proved the session was ever minted, so N header rotations are N virgin
buckets. And `:336` reads `(this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check(...)` against a dep
declared optional at `:157`, where `DISABLED_AI_RATE_LIMITER` (`ai_rate_limiter.ts:146-149`) has the
stub consumer `async () => ({ count: 0 })` at `:147`, so `count > policy.limit` is unreachable whatever
policy it holds.

**The panel's correction moved the mechanism, not the diagnosis.** The first design asserted that
`check`'s early `if (!policy) return` (`ai_rate_limiter.ts:100-101`) "cannot be reached in any
configuration" once the policy record is total. The review defeated that without a cast, and the repair
is sharper than the review: the reason a companion policy still buys nothing is the stub consumer, one
line below the object the review pointed at. The guarantee had been attached to the policy while the
reachable hole was the limiter, which is this domain's own headline reproduced inside its own fix.

**The flood** is the opening section and is not repeated, with one addition the review found.
`#refusePayload` emits `guard.ai_companion_payload_rejected` at `ai_companion_controller.ts:692`,
registered `severity: 'warn'` with no `dispatchPolicy` at `ai_guard_registry.ts:877-883`, reachable only
from `handoff` and therefore only from the anonymous route. Reaching it needs a token that survived
`claimToken`, so it is not an unauthenticated flood vector; but a deployment whose `authorizeHandoff`
denies broadly emits one broadcast `warn` per legitimate phone, the same window exhaustion at lower
volume.

**The lease is on the wrong noun, and one choice produces both symptoms.**
`AiCompanionLimiter.acquire` takes `sessionId: string` (`companion_limiter.ts:92-98`) and is fed
`opened.sessionId` at `ai_companion_controller.ts:247`. Because the member is the session rather than
the stream, a resume admits N streams against a cap of 2 and one tab's close ZREMs the member all N are
counted by (`companion_limiter.ts:145`); and because the member is `opened.sessionId`, `acquire` cannot
run until `#openOrResume` has returned, so a refused attach has already written two Redis keys and
minted a pairing token (`:240`). The ordering defect is not fixable while the identity defect stands.

**The refusal path has fourteen exits and one accident holding it together.**
`grep -c "throw new AIException" packages/ai/src/gateway/ai_companion_controller.ts` returns 14, at
`:257`, `:365`, `:374`, `:381`, `:413`, `:472`, `:534`, `:548`, `:555`, `:570`, `:696`, `:747`, `:801`
and `:836`. An ambient `let sessionId` is declared at `:200` and assigned only at `:241`, and
`#auditFailure` reads it at `:733` as `companionSourceHash(sessionId ?? '')`, so a refusal that knew
which session it was refusing writes the digest of the empty string. Several refusals move no counter,
while `ai_metric_counters.ts:310-311` documents that every other way an attach can be turned away is a
guard. And "a rate-limit refusal writes no audit row", argued at `:342-349` because "a row per refused
request would turn the limiter into an amplifier for database writes", is enforced by nothing but the
physical position of a `return` at `:350`, outside the second `try`. The panel's correction: the first
design counted eight throws and proposed merging the two `try` blocks.

**One fact has four readers and three answers.** `resolveCompanionSettings` has four occurrences, all
inside `ai_companion_controller.ts` (`:77` docblock, `:104` definition, `:194`, `:308`), so neither the
doctor nor the validator calls it. `ai_companion_check.ts:52-62` gates on `!== undefined` and
interpolates the literal string `'the default'`, so a deployment that configures nothing gets a doctor
row with no numbers in it. `validate_config.ts:735-742` restates `?? DEFAULT_AI_COMPANION_SESSION_TTL_MS`
by hand. And `#admitPayload` at `:614` restates `payloadMaxBytes` as `Math.ceil(len * 3 / 4)`, which
rounds a payload of exactly the maximum up past the authoritative check at `:622`.

**The subscription can never report that it landed.** `RedisManager.subscribe(channel, handler)` is
arity 2 (`build/src/redis_manager.d.ts:110`) and is bound at `ai_provider.ts:306` into a seam declaring
`subscribe(channel, handler, options?)` (`redis_seam.ts:112`), whose three-argument form is the
connection's own (`build/src/connections/abstract_connection.d.ts:158`). The third parameter is
optional, so the two-parameter function is assignable and **TypeScript structurally cannot catch this**.
The handler still lands, so delivery works and `wake()` fires; but `onSubscription` and `onError` are
dropped, the landing promise settles only through
`setTimeout(() => done(false, 'lost'), AI_COMPANION_SUBSCRIBE_TIMEOUT_MS)`, and
`ai_companion_bus_total{outcome="lost"}` fires on 100 per cent of subscriptions while `subscribed` is
unreachable (`companion_bus.ts:147`). The docblock at `redis_seam.ts:85-88` calls these shapes the
framework connection's own "copied verbatim", which is true of the shape and false of the object.

## 3. The invariants

P`n` is D8-I`n` in `analysis/D8-companion-final.md`, so P3 is D8-I3 and other documents cross reference
by that id. All six of the analysis's invariants are here; P2 closes no location, and the twelfth
location, `ai_companion_controller.ts:482`, is covered by another rail and accounted for at the end of
this section.

### P1. A request-rate bound is a property of the operation, its policy is a constructor field the limiter cannot be built without, and its bucket is a value the caller cannot produce

**Statement.** `AiRateLimiter` is constructed with `policies: AiRateLimitPolicies`, in which the three
companion ops are **non-optional fields** and the four BYOK ops stay
`ResolvedRateLimitPolicy | undefined`; `check` takes `op: AiRateLimitOp` and
`fingerprint: AiRateLimitFingerprint`, a branded string with three server-derived producers; and
**`AiCompanionControllerDeps.rateLimiter` becomes a required field**, so the
`?? DISABLED_AI_RATE_LIMITER` fallback at `:336` is deleted and the route can no longer reach the one
object in the package built to have no policy and a `{ count: 0 }` consumer. The handoff consults
`companion_handoff_tenant` first, keyed on a value no caller can vary and bounded by the new
`config.ai.companion.handoffPerTenantPerMinute`, then `companion_handoff`, keyed on the presented
session and bounded by `handoffPerMinute`.

**Altitude.** Three locations (`:130`, `:336`, `:339`) and six findings are one decision. A per-defect
plan writes three patches, "read `settings.handoffPerMinute`", "pass a limit", "hash the session id",
and cluster 2 says in writing that the first two buy nothing while the third is unfixed. The same
constructor also replaces **two** by-hand fingerprint conventions across five call sites:
`ai_chat_controller.ts:626`, `:958` and `ai_extract_controller.ts:482` write
`provider.keyFingerprint ?? provider.name`, while `ai_embed_controller.ts:165` and
`ai_retrieve_controller.ts:90` read a `providerFingerprint` field.

**Mechanism**, three catalogue constructs each doing a different job. **A field required at
construction** makes `rateLimiter: AiRateLimiter` non-optional at `ai_companion_controller.ts:157`;
`routes/operations/companion.ts:46` already passes one and `tests/helpers/companion_doubles.ts` must
default it. **`Record<(typeof CLOSED_ARRAY)[number], V>`** carries the policy map over
`AI_BYOK_RATE_LIMIT_OPS = ['chat','embed','extract','retrieve'] as const` and
`AI_BOUNDED_RATE_LIMIT_OPS = ['companion_handoff','companion_handoff_tenant','companion_attach'] as const`
in `services/ai_rate_limiter.ts`, `AiRateLimitPolicies` being the intersection of a `Record` over the
first allowing `undefined` and a `Record` over the second requiring a policy; `AiRateLimitOp` is the
union of those two closed tuples and carries no `(string & {})` tail, which is what keeps this out of
the foundation's second trap, and it replaces `op: string`, whose docblock at `constants.ts:2229` says
"Free-form by contract". **A branded type** carries the bucket key,
`AiRateLimitFingerprint = string & { readonly [fingerprintBrand]: true }` over a module-private
`unique symbol`, with exactly three producers, `providerKeyFingerprint(provider)`,
`principalFingerprint(userMac)` and `tenantWideFingerprint()`, and `aiRateLimitKey` narrowed to it.
Constants land as `AI_COMPANION_HANDOFF_RATE_DENOMINATOR_SECONDS` (renamed from
`AI_COMPANION_HANDOFF_WINDOW_SECONDS`, carrying the argument for a fixed denominator) plus a `DEFAULT_*`
and `MAX_*` pair for the new field, asserted through `assertBoundedInteger` beside the five at
`validate_config.ts:706-731`, with a cross-field `fail()` refusing
`handoffPerMinute > handoffPerTenantPerMinute`.

**Why the pattern becomes inexpressible.** `fingerprint: sessionId` at `:339`, where `sessionId` came
from a header as `string | null`, is a compile error, and `grep -rn "as AiRateLimitFingerprint"
packages/ai/src` must stay at zero under the brand-integrity rule `check-ai-invariant-16.mjs` already
owns. Adding a seventh op without classifying it is a compile error on the policy map, and constructing
the companion controller without a limiter is a compile error on the deps object.

**What it does not close, and there are two residues.** `sessionFingerprint(headerValue)` still
compiles: **a brand forces a derivation's shape, never its provenance**, which is why the tenant-wide
bucket is the primary bound and gets its own mutant. It is known-uncaught with `caughtBy: {kind:'none'}`
and a ticket, narrowed only by `scripts/check-ai-rate-limit-fingerprints.mjs`, which requires a
`fingerprint:` property inside a `.check(` argument to be a producer call rather than a bare identifier
or member expression. Second, **re-marking `rateLimiter` optional and restoring the `??` still
compiles**: the compiler enforces the required field at every construction site, but nothing stops a
future author relaxing the declaration, so that half rests on a build-time oracle,
`contracts_companion_deps_require_a_limiter.spec.ts` under `@architecture/contracts`, a ts-morph pass
asserting the member has no question token. It is named here so the next author does not read "required
field" as covering both.

**Fail posture.** Fail-closed, and no longer optionally so for the companion ops. The early
`if (!policy) return` at `ai_rate_limiter.ts:100-101` survives for the four BYOK ops, where an absent
`config.ai.rateLimit` legitimately means no per-key limit; the type makes it unreachable for the three
bounded ops. The outage arm is unchanged: a limiter store failure still yields `rate_limit_unavailable`
and a 503 under `DEFAULT_AI_RESILIENCE_RATELIMIT_POLICY`.

**Mutant.** (a) Delete the tenant-wide bucket:
`security_companion_handoff_is_bounded.spec.ts` gains a case posting `handoffPerTenantPerMinute + 1`
handoffs each with a fresh random session id, which must go red asserting a 429; that file asserts the
inverse property today at `:81-85` over a real `AiRateLimiter` on a recording consumer (`:41-53`), so it
is rewritten and announced per `19-execution.md` section 5. (b) Re-mark the dep optional and restore the
`??`: it still compiles, so the contract spec is the oracle and goes red. (c) Delete the
`companion_handoff` field from `AiRateLimitPolicies`: `npm run gate -- ai` fails at
`resolveAiRateLimitPolicies` and at every construction site. (d) Configure `handoffPerMinute: 50`
against `handoffPerTenantPerMinute: 10`: a new `behavior_validate_config` case goes red on a
`guard.ai_config_invalid` refusal naming both fields. **Null mutant:** rename the local `settings` to
`bounds` inside `handoff`, move the `readSessionId` call three lines up, add
`// the bucket used to be fingerprint: sessionId` above `:339`. Nothing goes red, because the
brand-integrity scan keys on `as` expressions and the ts-morph pass reads a question token.

**Guard.** The brand, the required policy fields and the required dep at compile time; the contract spec
as the oracle for the third; `check-ai-invariant-16.mjs` extended to `AiRateLimitFingerprint`;
`scripts/check-ai-rate-limit-fingerprints.mjs` in `npm run check`; and the rewritten bounded-handoff
spec.

**Breaking inside the package, additive at the public surface.** `AiRateLimiter`, `AiCompanionLimiter`,
`CompanionLease` and `resolveCompanionSettings` appear nowhere in `packages/ai/etc/ai.api.md` (0 hits,
control positive `assertAiConfig` at `:738`). `config.ai.rateLimit` keeps its shape,
`handoffPerTenantPerMinute` is a new optional field, and `handoffPerMinute` starts meaning what
`define_config.ts:861-866` has said all along.

**This is the invariant `13-config-boot.md` depends on.** That rail rebuts a reviewer finding on the
ground that the companion rail "has no repaired design", and so declines to classify
`companion.handoffPerMinute` as `{ kind: 'read' }` in its per-field consumer table. The rebuttal is
withdrawn: the required constructor field removes the optional fallback it rested on.
`19-execution.md` section 3 records the reconciliation and `13-config-boot.md` carries the corrected
rows.

### P2. A guard emission reachable without a principal is counted, never broadcast, decided by the emission for a shared id and by the registry for a route-bound one

No emission reachable from the anonymous handoff may consume a severity dispatch window. For
`guard.ai_rate_limited`, reachable from four authenticated routes as well as the anonymous one, the
decision is computed per emission from a total audience record; for `guard.ai_companion_token_invalid`
and `guard.ai_companion_payload_rejected`, reachable only from that route, it belongs in the registry
entry, where one of the two already is. **Altitude:** zero locations, and the most important thing in
this rail, because the property belongs to a route rather than to a guard id and the registry reasoned
correctly about it once (`ai_guard_registry.ts:838`) without applying the reasoning to the two
neighbours. **Mechanism:** **`Record<(typeof CLOSED_ARRAY)[number], V>`** for the shared id, as
`AI_RATE_LIMIT_OP_AUDIENCE` declared `as const satisfies Record<AiRateLimitOp, 'principal' |
'anonymous'>` over P1's closed op union, with the `emitAiGuardEvent('guard.ai_rate_limited', ...)` call
at `ai_rate_limiter.ts:128` gaining `dispatch: AI_RATE_LIMIT_OP_AUDIENCE[params.op] === 'principal'`, so
the boolean is computed from the record rather than remembered at the call site; a **registry entry**
for the route-bound half, `guard.ai_companion_payload_rejected` (`:877-883`) gaining
`dispatchPolicy: 'count-only'` to match its sibling at `:835`, where `guard_audit.ts:307-309` applies
the policy centrally "so it can never be forgotten at a call site"; and **a source scan in
`npm run check`**, `scripts/check-ai-anonymous-guard-dispatch.mjs`, which starts from the routes
declared outside the guarded group (`packages/ai/src/routes.ts:93` and the `handoff` export in
`src/routes/operations/companion.ts`), follows same-package callees one level, collects every
`emitAiGuardEvent(` id literal it reaches, and fails unless each is registered `count-only` or emitted
with a computed `dispatch`.

**Inexpressible, and the split is exact:** the audience record is prevention for the limiter, since
adding an op without classifying its audience is a compile error and no per-call-site decision is left
to forget, and the registry entries are prevention at the emitter, since the kernel applies
`dispatchPolicy` itself. **For a new emission site added inside `handoff` tomorrow it is detection, and
this is an honest weak mechanism in the foundation's words:** the callee-graph scan buys a CI failure at
introduction over a deliberately tiny, closed surface, the way `check-ai-invariant-9`'s egress scan is
honest. **What it does not close, and this residue has a named closer rather than an open ticket:** a
route added later that the scan's entry list does not name, or a callee two levels deep, is invisible to
it, and closing that needs reach declared where a route is mounted rather than a one-level walk from a
hand-written entry list. That is exactly `12-conformance-and-guards.md`'s K5, so the row is
known-uncaught with the mechanism that retires it already designed in another rail, and the paragraphs
that close P2 say who owns the property on the day K5 lands. **Fail posture:** fail-closed toward silence
of the broadcast channel and loudness of the counter, the trip staying fully recorded through the
counters and the per-tenant `ai_guard_rejections` bridge (`guard_audit.ts:293-301`), so a count-only trip
touches no window and cannot amplify. **Mutant:** (a) flip `companion_handoff` to `'principal'` in the
audience record, and a new `security_ai_guard_emission_matrix.spec.ts` case must go red, driving
`AiRateLimiter.check({ op: 'companion_handoff', ... })` over a consumer returning `count > limit`
fifty-one times and asserting `captured.length === 0` plus that a co-severity `warn` guard still
dispatches afterwards; (b) delete `dispatchPolicy: 'count-only'` from
`guard.ai_companion_payload_rejected`, and a case flooding `#refusePayload` through fifty-one over-sized
handoffs goes red on the same two assertions. **Null mutant:** reorder the keys of the audience record,
rename the local `params` to `args` inside `check`, add `// broadcast is the registry default` above the
emission; nothing goes red, because the scan reads call graphs and not comments. **Guard:**
`check-ai-anonymous-guard-dispatch.mjs`, the two emission-matrix cases, and the shipped
`no_silent_ai_guard.spec.ts` registry-contract group, unchanged and not weakened, since it pins that
emitted ids are registered and that is orthogonal to how they dispatch. **Additive:**
`guard.ai_rate_limited` keeps broadcasting for chat, embed, extract and retrieve, which is where an
operator wants it, while `guard.ai_companion_payload_rejected` stops, which is dashboard-visible and
belongs in the release note. **Closes no location**, on purpose: it is a co-landing constraint on P1 from
cluster 2, and if it is rejected, P1 must be rejected with it.

**Where P2 ends and K5 begins, because the two deliver the same guarantee by different mechanisms in
different waves.** `12-conformance-and-guards.md`'s K5 declares reach at the mount:
`AI_ROUTE_REACH: Record<AiRouteOperation, AiRouteReach>` beside the mount record `routes.ts:107` already
has, `mountUnauthenticated` as the only way to register a route outside the authenticated group, a
`FenceCrossed` brand minted solely by the wrapper of `store.claimToken`, and `insideAnonymousReach()`
ORed into the suppression path `emitAiGuardEvent` already has. Everything the handoff emits **before the
fence** is then count-only by construction, at any callee depth and for any anonymous route mounted
later, which is precisely what P2's callee-graph scan cannot see. **So K5 owns the pre-fence half of this
property the day it lands, and `check-ai-anonymous-guard-dispatch.mjs` retires into it**: it is not
written at all if K5 lands first or in the same change, and it is deleted, in that change and named in
its description, if it shipped as a bridge first. The handoff's own numbered sequence is what makes the
split exact, and the controller states it at `:294-300`: the rate limit is step 3 and the burn is step 4,
so `guard.ai_rate_limited` from this route is pre-fence, and so is `guard.ai_companion_token_invalid` on
a failed burn, the fence being precisely what was not crossed. Both documents also claim to be the first
consumer of the kernel's `dispatch` flag, which is true of whichever lands first and false of the other:
`grep -rn "dispatch: false" packages/ai/src packages/core/src` returns zero today.

**Two halves of P2 survive K5, for two different reasons, and neither is duplication.**
`guard.ai_companion_payload_rejected` is emitted from `#refusePayload` at step 6, past the burn, and K5's
scope ends at the fence on purpose: its own rebuttal argues that a post-fence guard is not anonymously
floodable and should broadcast, and that argument is right about an attacker and silent about the case
this rail found, a deployment whose `authorizeHandoff` denies broadly emitting one broadcast `warn` per
legitimate phone. The registry entry at `:877-883` is the only mechanism for that one, so it stays and it
is the reason the P2 row in section 5 says "both halves". `AI_RATE_LIMIT_OP_AUDIENCE` stays because its
decision is compile-forced from a total record over the op union, while K5's is ambient: the first of
K5's own three residues is that its scope is `AsyncLocalStorage` state, and the limiter is
container-resolved, which is one of the two reasons K5 gives for why no static scan can decide
reachability from a route to this emission. Two mechanisms agreeing about the same emission from
opposite ends is worth its cost; a scan whose whole job is a residue another rail closes by construction
is not.

**The wave labels cannot both stand, and that collision is filed against the other document rather than
settled here.** This rail is wave 9, `19-execution.md` puts conformance in wave 11, and both documents'
fix-order tables say K5 lands first or in the same change as P1 and P2 and never after. The ordering
constraint is the fact and the wave label is the thing that has to move. What this document owes either
way is the consequence, so it is written down: if K5 arrives with this wave, the scan is redundant on
arrival and is never written; if it arrives in wave 11, the bundle knowingly ships a known-uncaught row
for two waves that it already knows how to close, and the scan is the bridge that narrows it in the
meantime.

### P3. The stream cap is a lease on a stream, and no companion state is written before a lease is held

**Statement.** `AiCompanionLimiter.acquire` takes a `CompanionStreamId` as the sorted-set member and
`AiCompanionSessionStore.open` takes a `CompanionLease`, both branded with non-exported `unique
symbol`s. Passing a session id where a stream id is wanted stops compiling, and writing a session record
without a lease minted by `acquire` stops compiling.

**Altitude.** Two locations (`ai_companion_controller.ts:240`, `companion_limiter.ts:145`) and five
findings are one decision read from two ends. Fixing the ordering alone is not merely harder, it is
impossible, because `acquire` is literally fed `opened.sessionId` at `:247`; fixing the identity makes
the ordering fix free.

**Mechanism**, **a branded type** on both carriers plus **renaming the symbol** plus **a source scan**
for the line order. `gateway/companion_token.ts` gains `CompanionStreamId` and `mintCompanionStreamId()`
beside the session mint, so both identities are minted in one file.
`services/companion_limiter.ts` takes `acquire({ tenantId, userMac, streamId, cap, leaseTtlMs })` with
`#stamp` and `#drop` keyed on `streamId`; the rename from `sessionId` makes every existing
`acquire({ sessionId: ... })` call site fail to resolve rather than silently carry forward, and the brand
makes the value it now wants unproducible from a header. `CompanionLease` gains
`readonly [leaseBrand]: true` over a module-private `unique symbol`, staying exported so callers can name
the type while no caller outside the module can make a value. `ai_companion_controller.ts:239-262`
reorders `perform` to mint a stream id, then `limiter.acquire`, then `#openOrResume(...,
admission.lease)`, then `runner.run`, so a refused attach returns before any Redis write and before any
pairing token exists, and `services/companion_session.ts:156-189` takes
`open(options & { lease: CompanionLease })`, whose parameter is unused at runtime, which is the point: it
is proof-carrying. The second half gives the attach route the `rateLimit` stage it leaves `null` at
`:231`, with `op: 'companion_attach'` and `fingerprint: principalFingerprint(auth.userMac)`;
`gate_chain.ts:322` already runs that stage before `perform`, hence before any write.

**Why the pattern becomes inexpressible.** Both halves are provenance claims and a brand delivers
provenance: a session id cannot be passed where a stream id is expected, so two streams can never share a
ZSET member, and `store.open` cannot be called without a value only `acquire` returns, so the write
cannot precede the admission.

**What it does not close, and this is the lesson the sibling rails paid for.** **A brand forces a shape,
never a behaviour.** `store.open` learns that some `acquire` returned ok; it does not learn that the
acquire was for this tenant, this principal or this stream, so a caller holding a live lease for tenant A
can still open a session for tenant B and the type will not object. Closing that means carrying
`tenantId` and `userMac` on the lease and comparing them in `open`, a runtime check rather than a type,
which re-couples two services the design keeps apart; known-uncaught, with a ticket. Nor does any of this
stop a principal under the cap opening, disconnecting and reopening: `lease.release()` in the runner's
finally (`companion_stream.ts:357`) hands the slot straight back while the session record lives out its
`sessionTtlMs`. That churn is bounded, not closed, by the new `companion_attach` window, a rate bound and
not a type, and an **honest weak mechanism**. It sits inside this invariant rather than deferred
precisely because the residual is the panel's.

**Fail posture.** Fail-closed, unchanged in kind and stronger in placement: `#stamp` still reads an
unreadable ZCARD as `Number.POSITIVE_INFINITY`, which is at the cap, and a rejected pipeline still leaves
through `companion_unavailable`; what changes is that a `companion_unavailable` during a Redis blip now
costs zero Redis keys instead of two.

**Mutant.** (a) Change the member back to the session id: a new case in
`performance_companion_stream_cap_holds.spec.ts`, "two concurrent attaches presenting the same handle are
not one stream", acquiring twice with one session id and two minted stream ids at `cap: 1`, must go red
asserting the second is refused; every existing case in that file passes distinct session ids (`'s1'`,
`'s2'`, `'s3'` at `:110-116`, `'session-a/b/c'` at `:206-217` in the real-Redis sibling) and is
structurally incapable of going red, including the case at `:268` that labels itself ANTI-INERT. (b) Move
`store.open` back ahead of `acquire`: the line-order clause on `check-ai-invariant-9.mjs` goes red, and a
new `security_companion_refused_attach_writes_nothing.spec.ts` driving an at-cap attach goes red asserting
`harness.redis.values.size` is unchanged across the refusal, which is meaningful because
`companion_doubles.ts:38` and `:40` keep string and ZSET storage apart. (c) In
`behavior_companion_session_lifecycle.spec.ts:171`, replace the acquired lease with
`{ refresh: async () => {}, release: async () => {} }`: `npm run gate -- ai` must fail on the missing
brand, where today that literal typechecks. **Null mutant:** rename `admission` to `slot` in `perform`,
reflow the `acquire` call across three lines, add `// the member used to be opened.sessionId` beside it;
nothing goes red, because the clause compares the line numbers of two call expressions and not the
presence of a phrase.

**Guard.** The two brands at compile time, plus `check-ai-invariant-9.mjs` extended with a companion
clause requiring the line of `limiter.acquire(` in `ai_companion_controller.ts` to be lower than the line
of `#openOrResume(`.

**Additive at the public surface, breaking for direct constructors.** Neither type is in `ai.api.md`.
`routes/operations/companion.ts` and four test files
(`behavior_companion_session_lifecycle.spec.ts:171`, `security_companion_token_is_single_use.spec.ts:99`,
`security_ai_purge_completeness_real_stores.spec.ts:256`, `companion_redis_down_mid_session.spec.ts:136`)
must each obtain a lease from a real `acquire` over the fake Redis rather than typing one, and that cost
is the mechanism working rather than a side effect of it. `config.ai.companion.maxStreamsPerUser` starts
meaning what `constants.ts:2107-2116` says it means.

### P4. Every companion refusal leaves through one exit, and what that exit does with it is a table entry, not a position in the file

**Statement.** None of the fourteen `throw new AIException` sites remains loose. Refusals are raised
through a module-level `companionRefusal(code, subject): never`, and `COMPANION_REFUSAL_DISPOSITION`
decides what the handler does with each: `'render'`, `'render+count'` or `'render+count+audit'`. A code
with no declared disposition is a compile error, and the deliberate no-audit rate-limit path becomes a
value rather than the position of a `return`.

**Altitude.** Three locations (`:241`, `:328`, `:472`) and three findings are one decision: the refusal
path was built as fourteen independent throws plus an ambient `let` plus two `try` blocks with a hole
between them, while the correct version sits eleven lines away in `#refusePayload`. The right pattern was
installed at a call site instead of at the seam that owns it.

**Mechanism**, **`Record<(typeof CLOSED_ARRAY)[number], V>`** plus **a sole constructor with a source
scan**. The refusal vocabulary lands as a closed `as const` array with `CompanionRefusalCode` derived
beside it, per the foundation's twelfth rule, and the disposition record keys on the array rather than on
the derived type; the vocabulary is package-internal and carries no `(string & {})` tail, so this is the
catalogue's first construct working as advertised and not its second trap. `rate_limited` and
`rate_limit_unavailable`, which the controller renders at `:341-350` without raising, map to
`'render+count'`. The four codes inside `handoff`'s existing try (`:365`, `:374`, `:381`, `:413`) map to
`'render+count+audit'` and name the counter and the row that already fire; they are not carved out,
because a carve-out list is the thing that rots and one line each keeps the record total. The four silent
ones, `companion_denied` at `:472`, `config_missing` at `:747`, the malformed-handle
`companion_session_invalid` at `:801` and the expired-session refusal at `:548`, stop being silent.
`companionRefusal` is **module-level** rather than a `#`-private method, so `parseAttachBody`
(`:794-805`) and `resolveHandoffTenant` (`:829-841`) can call it without moving into the class, since
`resolveHandoffTenant`'s docblock at `:820-828` argues it is deliberately a free function and that
argument stands; the scan therefore lands with zero carve-outs rather than a two-entry allowlist. The
ambient `let sessionId` is deleted and the subject becomes a required discriminated argument,
`RefusalSubject = { kind: 'session'; sessionId: string } | { kind: 'none' }`, with the three
post-resolution refusals at `:548`, `:555` and `:570` passing the resolved session and `:534`
(`handle_unverified`) passing `{ kind: 'none' }`, where `sha256('')` is the truth and the docblock at
`:730-733` is correct. Finally `ai_metric_counters.ts:310-311`'s escape hatch, that every other way an
attach can be turned away is a guard, becomes true.

**Why the pattern becomes inexpressible, in three parts.** The disposition half is strong: a new refusal
code is a compile error until it names what the exit does with it, so both "seven of the fourteen
refusals are counted by nothing" and "a rate-limit refusal starts writing audit rows" become unwritable.
**The three-zone record replaces the first design's two-zone type, which the review showed would have
reintroduced the write amplifier `:342-349` exists to prevent.** The subject half is not prevention and
is labelled **honest weak mechanism**: a required discriminated argument makes "no session" a named
branch instead of a nullable's default value, which is this corpus's own root cause applied to its own
fix, and what it buys is that a future author must type `{ kind: 'none' }` deliberately and carry a
`// refusal-subjectless-ok: <at least 20 characters>` comment past the scan. It does not stop them. The
exit half is **detection**: the scan makes a fifteenth bare throw a CI failure rather than a review
comment, and **what none of it closes** is an author who constructs and throws the exception by another
spelling, or one who supplies `{ kind: 'none' }` with a plausible sentence attached.

**Fail posture.** Fail-closed and unchanged; every code keeps its `STATUS_BY_CODE` status. Two things
change behaviourally: a refusal escaping to the framework renderer now answers
`{ error: 'companion_session_invalid' }` with the same 400 (`ai_exception.ts:349`), the contract every
other refusal on this route already honours, and four refusals become visible on a counter. Deliberately
unchanged: a core tenancy exception still escapes uncaught, per `gate_chain.ts:286-292`.

**Mutant.** (a) Change `rate_limited`'s disposition to `'render+count+audit'`, and a new
`security_companion_rate_limit_writes_no_row.spec.ts` driving a limited handoff must go red asserting
`harness.audit.rows.filter(r => r.stage === 'handoff')` is empty;
`security_companion_handoff_is_bounded.spec.ts:88-91` asserts this today only as a side effect of where
the `return` sits. (b) Point `companion_denied`'s disposition at `'render'`, and a new
`behavior_companion_attach_refusals_are_counted.spec.ts` iterating all fourteen sites and asserting each
moves either `ai_companion_sessions_total{outcome="refused"}` or `ai_guard_rejections` must go red. (c)
Restore the ambient `let`, and a new `security_companion_refusal_names_its_session.spec.ts` driving an
owner-mismatch attach must go red asserting the audit row's
`sessionHash === companionSourceHash(targetedSessionId)` and not `companionSourceHash('')`; it goes red
today because `#auditFailure` writes the empty-string form at `:733`. (d) Add a `{ kind: 'none' }`
subject at `:570` without the justification comment, and `check-ai-companion-refusals-are-choked.mjs`
goes red. **Null mutant:** rename `error` to `refusal` in the catch at `:445`, reorder the keys of
`COMPANION_REFUSAL_DISPOSITION`, add `// this used to be a bare throw new AIException` above
`companionRefusal`; nothing goes red, because the scan matches `throw new AIException` as a
NewExpression inside a ThrowStatement rather than as text.

**Guard.** The disposition record at compile time, plus
`scripts/check-ai-companion-refusals-are-choked.mjs`, which forbids `throw new AIException` in
`src/gateway/ai_companion_controller.ts` outside `companionRefusal` and requires every `kind: 'none'`
site to carry its justification. The shipped `no_silent_ai_guard.spec.ts` cannot do this job: it is a
file-level rule (`:53-60` continues as soon as `REGISTERED_FILES.has(rel)` and the source contains
`emitAiGuardEvent(`), which is why all fourteen sites are green today.

**Additive.** Every change is private to the controller; no public type, config key or HTTP status
moves. One response body changes shape, as described above.

### P5. There is one resolver for the companion's bounds, it lives in a leaf, and every field it resolves names the code that applies it

`resolveCompanionSettings` moves to `packages/ai/src/services/companion_settings.ts`, a leaf importing
only `constants.js` and type-only from `define_config.js`, read by the controller, the doctor check and
`validate_config.ts`; `COMPANION_BOUND_CONSUMERS: Record<keyof CompanionSettings, { file: string; symbol:
string }>` names, for each resolved field, the code that applies it, so a bound that is clamped,
documented and never read is a compile error waiting for an entry; and the base64 pre-filter becomes
`data.length > maxBase64CharsFor(settings.payloadMaxBytes)`, a function of the authoritative bound rather
than a second, differently rounded restatement of it. **Altitude:** two locations (`:614` and
`ai_companion_check.ts:52`), a third instance nobody filed (`validate_config.ts:735-742` restating the
TTL defaults by hand), and the corpus that would have caught `handoffPerMinute` in the first place.
**Mechanism**, **`Record<(typeof CLOSED_ARRAY)[number], V>`** in its `keyof` form over
`CompanionSettings`, a derived constant, and **two source scans**: the leaf holds `CompanionSettings`,
`resolveCompanionSettings`, `clamp`, `maxBase64CharsFor(maxBytes) { return 4 * Math.ceil(maxBytes / 3) }`
and the consumer table, and the move exists because `ai_companion_controller.ts:1-45` value-imports
`gate_chain.js`, `companion_token.js`, `image_gate.js`, `audit_seam.js`, `companion_session.js` and
`ai_rate_limiter.js` while `validate_config.ts:245-251` calls itself "eager, pure validation" and is
reached from `config_preset.ts:3` and the public barrel, meaning from a host's config file at boot;
`ai_companion_check.ts:52-62` drops its `!== undefined` gate, calls the resolver and interpolates
`tokenTtlMs`, `payloadMaxBytes`, `handoffPerMinute`, `handoffPerTenantPerMinute` and `maxStreamsPerUser`,
so the row becomes unconditional and every value in it is a number; and `validate_config.ts:735-742`
compares `settings.tokenTtlMs >= settings.sessionTtlMs` off the resolver, still refusing through
`fail()`, so the single `guard.ai_config_invalid` choke is unchanged.

**Inexpressible, in three parts, stated exactly.** The **consumer table is compile-forced**: `keyof
CompanionSettings` is closed by the interface, so adding a resolved bound without naming what applies it
does not compile, and `handoffPerMinute`, clamped, boot-validated, documented and read by nothing, could
not have shipped past it. The **pre-filter half is strong by arithmetic**: `maxBase64CharsFor(262144)` is
349528, exactly the padded encoding of 262144 bytes, so the boundary payload is admitted and `:622`
decides, and the pre-filter can over-admit by at most two bytes' worth of characters and can never
over-refuse. The **single-resolver half is detection** and an **honest weak mechanism**:
`check-ai-single-resolver.mjs` forbids a `DEFAULT_AI_COMPANION_*` constant appearing next to a `??`
anywhere in `packages/ai/src` outside the leaf, a grep-shaped rule over a six-constant family and exactly
as strong as that family is small, while `check-ai-validate-config-is-leaf.mjs` permits
`validate_config.ts` to value-import only `constants.js`, `isthmus/ai_guard_audit.js` and
`services/companion_settings.js`, preventing the import-graph regression rather than the restatement.
**What none of them closes:** an author who writes a fourth reading of a bound from a literal rather than
from a `DEFAULT_AI_COMPANION_*` constant is invisible to the scan, and the consumer table proves a field
has a named consumer, never that the named consumer is the only one. **Fail posture:** informational for
the doctor row, which is `severity: 'info'` and gates nothing, and fail-closed-but-looser for the
pre-filter, which stops refusing exactly-sized payloads; nothing here can refuse a boot that boots today,
except the new cross-field rule, which is P1's.

**Mutant.** (a) Restore `Math.ceil(len * 3 / 4)`, and a new
`behavior_companion_payload_boundary.spec.ts` posting a payload of exactly `payloadMaxBytes` (262144
bytes, 349528 base64 characters) must go red asserting a 202 rather than a 413; no spec posts a boundary
payload today, the only `payloadMaxBytes` reference in the whole test tree being
`security_companion_handoff_is_bounded.spec.ts:337`, which sets it to 32 and posts an over-length PNG.
(b) Restore the `!== undefined` gate, and a new `behavior_ai_companion_check.spec.ts` case running
against `{ companion: { enabled: true } }` must go red asserting exactly one `ai_companion_bounds` issue
whose message contains `120000` and `262144`. (c) Add `readonly reconnectGraceMs: number` to
`CompanionSettings` and resolve it: `npm run gate -- ai` must fail on `COMPANION_BOUND_CONSUMERS` until
it has an entry, and the architectural spec must fail if that entry names a file not containing its
symbol. (d) Add `import { runAiGateChain } from './gateway/gate_chain.js'` to `validate_config.ts`, and
`check-ai-validate-config-is-leaf.mjs` goes red. (e) Point `COMPANION_BOUND_CONSUMERS.handoffPerMinute`
at `gateway/ai_companion_controller.ts` while `13-config-boot.md`'s `config_consumers.ts` names
`src/services/ai_rate_limiter.ts` for `companion.handoffPerMinute`: the same architectural spec must go
red naming the field and both modules. That mutant cannot be planted before wave 10, because the second
record does not exist until B7 lands, which is the ordering the fix-order row records.
**Null mutant:** rename `maxBytes` to `ceiling` inside
`maxBase64CharsFor`, move `resolveCompanionSettings` to the bottom of the leaf, add
`// this used to be Math.ceil(len * 3 / 4)` above `:614`; nothing goes red, because the single-resolver
scan matches a `??` adjacent to a `DEFAULT_AI_COMPANION_*` identifier and not the words in a comment.
**Guard:** `COMPANION_BOUND_CONSUMERS` at compile time,
`tests/@architecture/contracts/ai_companion_bounds_have_consumers.spec.ts`,
`check-ai-single-resolver.mjs` and `check-ai-validate-config-is-leaf.mjs` in `npm run check`, plus the
shipped `ai_doc_counts_documented` and `docs_ai_surface_documented` docs specs, which already pin the
numbers in `docs/reference/configuration.md` against the constants. **Additive at the public surface:**
neither the resolver nor its type is in `ai.api.md`, so the move needs no golden regeneration; one doctor
row appears where none did, and one payload size stops being refused.

**The same spec carries the cross-record pin, and this is the half `13-config-boot.md` delegated here.**
That rail's B7 generates `AI_CONFIG_FIELDS` and declares `config_consumers.ts` over every fully
qualified path reachable from `AiConfig`, so seven `companion.` fields are classified twice, here by
`keyof CompanionSettings` and there by declared config path. Both corpora are kept, because each covers
fields the other cannot see, and pinned, because two peer tables offered as a free choice is the root
B1 exists to close. `ai_companion_bounds_have_consumers.spec.ts` therefore walks both sides: for every
key `k` of `CompanionSettings` that is also a declared `companion.<k>` path in `AI_CONFIG_FIELDS`, the
`config_consumers.ts` entry must be `{ kind: 'read' }` and its `module` must be the module
`COMPANION_BOUND_CONSUMERS[k].file` names, compared after normalizing both to package-relative paths
so a leading `src/` cannot defeat the assertion; and a key present on one side only must be one of three
exemptions named literally in the spec, `companion.authorizeHandoff` and
`companion.acknowledgeNoCompanionGate`, which are declared config that never becomes a resolved setting,
and `leaseTtlMs`, which is derived from the heartbeat at `ai_companion_controller.ts:138` and is not a
config field at all, so no corpus over `AiConfig` can reach it. A fourth one-sided key fails the spec
until somebody writes it down. The `{ kind: 'read' }` requirement is where this pin is sharper than
B7's sentence, and the reason is in the two records' vocabularies: `COMPANION_BOUND_CONSUMERS` has no
entry meaning "nothing applies this", so a shared key classified `resolved_only` on the config side is
already the disagreement the pin exists to catch. **This half is detection, not prevention**, and what
it buys is exactly what B7's own residue says: the two tables cannot disagree about which module reads
a field, never that either of them is true.

### P6. The pub/sub handle the bus subscribes through is a value only this package can mint, and minting it is the `.connection()` hop

**Statement.** `AiCompanionBusDeps.redis` stops being `() => Promise<AiRedisCompanion>` and becomes
`() => Promise<CompanionRedis>`, a branded type over a non-exported `unique symbol` whose sole producer
is `companionPubSub(manager: { connection(): AiRedisCompanion }): CompanionRedis`, and that producer
performs the `.connection()` hop itself. `RedisManager` cannot be handed to the bus because it is not
branded; a bare connection cannot be handed to `companionPubSub` because it has no `connection()`. The
landing callbacks therefore reach the object whose three-parameter `subscribe` the seam claims to have
copied.

**Altitude.** One location (`companion_bus.ts:147`), needing an invariant rather than a patch because
the defect is invisible to the compiler by construction: a two-parameter function is assignable to a
three-parameter signature and the seam's third parameter is optional besides. No amount of care at the
binding site is a mechanism, because the binding site is where the care was supposed to be.

**Mechanism**, **a branded type** on the carrier plus **a sole constructor with a source scan**.
`services/redis_seam.ts` declares the non-exported `unique symbol`, exports
`CompanionRedis = AiRedisCompanion & { readonly [companionPubSubBrand]: true }` and exports the mint,
and its docblock at `:85-88` becomes true, gaining one sentence naming the object the brand forces.
`packages/ai/providers/ai_provider.ts:306` becomes
`redis: async () => companionPubSub(await app.container.make('redis'))`, and nothing else moves:
`AiCompanionSessionStore` and the limiter keep the manager, because every command they use is forwarded
correctly. `packages/ai/tests/helpers/companion_doubles.ts:157-174` changes `FakeRedis.subscribe` to the
manager's two-argument shape by default with the three-argument form opt-in, and reaches the bus through
`companionPubSub({ connection: () => fake })` so the test tier goes through the same door; today the fake
calls `options?.onSubscription?.(set.size)`, so every unit bus spec observes a `subscribed` outcome
production can never produce and the unit tier is structurally incapable of exhibiting this class.

**Why the pattern becomes inexpressible.** The wrong object becomes unbindable:
`redis: () => app.container.make('redis')` does not compile, and there is no `as CompanionRedis` for it
to hide behind once `check-ai-invariant-16.mjs`'s brand-integrity rule covers this brand, whose one
exemption is the mint itself carrying a `// seam-narrow-ok:` comment.

**What it does not close, plainly.** **A brand forces a shape, never a behaviour.** A `.connection()`
whose `subscribe` accepts three arguments and ignores the third passes everything here and reproduces the
defect exactly. That residual has no compile-time or build-time mechanism at all; it is known-uncaught
with a `caughtBy: {kind:'none'}` corpus entry, and the only thing that sees it is mutant (a), at runtime,
against real Redis. The behavioural probe that would close it, subscribing to a throwaway channel at boot
and requiring `onSubscription` within the timeout, costs a round trip on every process start and can
hang, and is deferred deliberately.

**Fail posture.** Nothing here can refuse a boot. Runtime posture is unchanged and deliberately
fail-open, per `companion_bus.ts:84-93`. The only thing that changes is that the metric stops lying about
it.

**Mutant.** (a) Hand the mint an object whose `connection()` returns the manager:
`resilience_companion_bus_real_redis.spec.ts` gains a case, "a landed subscription reports itself as
landed", asserting `ai_companion_bus_total{outcome='subscribed'}` was emitted and
`bus.attached(channel) === true` after `settled()`, and it must go red; no existing case in that file
reads either, asserting only `redis.publish(...)` returning 1 or 0 (`:103`, `:110`, `:169`, `:175`,
`:181`) and listener delivery, both unaffected because `RedisManager` still forwards the handler
correctly. (b) Restore `redis: () => app.container.make('redis')` at `ai_provider.ts:306`, and
`npm run gate -- ai` must fail on the missing brand. (c) Restore `FakeRedis.subscribe`'s three-argument
default, and a new `resilience_companion_bus_double_matches_binding.spec.ts` asserting
`FakeRedis.prototype.subscribe.length === 2` must go red; that narrow arity assertion is safe here for
the one reason it was not safe at boot, which is that the function is ours. **Null mutant:** rename the
parameter of `companionPubSub` from `manager` to `redis`, move the brand declaration above the interface,
add `// the manager's subscribe takes two arguments` in `companion_bus.ts`; nothing goes red.

**Guard.** The brand at compile time, `check-ai-invariant-16.mjs` extended to `CompanionRedis`, and the
three specs above. **Additive at the public surface:** `CompanionRedis`, `companionPubSub` and
`AiCompanionBusDeps` appear nowhere in `ai.api.md` and `assertAiConfig` is untouched, so there is no
golden regeneration and no signature change; breaking for anything constructing `AiCompanionBus`
directly, which is the provider and the unit doubles.

**This is the seam `04-carrier.md` hands here, and it closes most of it.** C7 there is an honest weak
mechanism whose entire enforcement is one behavioural latency spec driven through a counting double, and
it says the real seam passes a three-argument callback the injected Redis manager silently drops. P6
closes the half that is closable: after it the object bound to the bus is the connection rather than the
manager, so the double stops modelling something production cannot do and C7's spec measures a path that
now exists. What P6 does not close, and what C7 therefore still cannot claim, is that the bound object
actually invokes the callback it receives. C7's guarantee is upgraded from "one spec through a double" to
"one spec through a double, over a production binding that can deliver the callback", and the remaining
gap is the known-uncaught row above, read only by mutant (a) against real Redis. `04-carrier.md`'s
fix-order row, requiring this wiring before C7's latency spec is trusted as the guarantee, stands
unchanged.

### The twelfth location: principal attribution at `ai_companion_controller.ts:482`

`hashAuditPrincipal(principal)` at `:482` is one call site of the unkeyed
`createHash('sha256').update(principal)` in `gateway/audit_seam.ts`, and the panel's mechanism lens
re-anchored the defect there. **`09-audit-chain.md`'s invariant A7 owns it**, and this rail writes no
second invariant. Two things pass between the rails and both are recorded rather than absorbed.

First, a fact A7's own pack could not see: the digest is written into **Redis**, not only into
`ai_audit_logs`. `store.open` persists `principalHash` inside the session record
(`companion_session.ts:168`, fields at `:159-166`), so a Redis dump is a third disclosure surface
alongside the audit export and the replica. A7's caveat that it does not retroactively protect digests
already written therefore has a fourth store, and this one expires within `sessionTtlMs`, making it the
cheapest of the four to wait out.

Second, a withdrawal. The first design offered `owner = companionUserMac(macKey, tenantId, principal)`
to the audit rail as "the correct construction, one field away". It is not: that MAC key is
`deriveAiCompanionMacKey(appKey)` (`ai_companion_controller.ts:752` via `#macKey()`), APP_KEY-derived and
therefore rotating, and the controller says so itself at `:560-564` ("It matters on the day the MAC key
is rotated while sessions are live"). The panel's correction rules that out, because
`tenant:ai:purge --principal` must re-derive the digest to scope an erasure. Reading A7 back, the same
objection points at the audit rail's own landing, which derives under
`deriveAiAuditPrincipalMacKey(appKey)`. That question is already the user's: `09-audit-chain.md`'s open
decision 3 asks what key material backs A7's MAC and recommends a stored per-deployment key handle
carried alongside `hashVersion`. This rail files no second decision on it.

## 4. What the adversarial review changed

This document is the fourth draft. The third was written against this rail's own adversarial review; the
fourth is written against a bundle-wide reconciliation pass that read all twenty one documents against
each other, against the analyses and against the tree. Four of the six invariants carried a mechanism
claim that did not survive the rail review, and two mechanisms were **deleted outright rather than
reworded**, which is the part worth recording, because a deleted overclaim with the invariant kept is the
move this bundle keeps having to choose. The reconciliation pass then changed four more things, recorded
at the end of this section.

**The guarantee was attached to the policy while the hole was the limiter.** Section 2 states the
defeat; the instructive part is the difference between the review's reason and the repair's. The review
argued that a total record would either force `DISABLED_AI_RATE_LIMITER` to start limiting the four BYOK
ops or preserve the optionality somewhere. The repair found a simpler answer one line lower, at
`ai_rate_limiter.ts:147`, where the disabled limiter's consumer returns `{ count: 0 }`, so no policy of
any shape can make it refuse. The fix is therefore not a smarter record but a required constructor field.

**A derived tenant ceiling no operator could size was deleted.** The first design set
`tenantCeiling = handoffPerMinute * 20` and justified it with the argument that justifies
`leaseTtlMs = heartbeatMs * AI_COMPANION_LEASE_TTL_FACTOR` at `:138`. The review's test is right and the
two cases fail it differently: a lease shorter than its own refresh interval is meaningless, so that pair
really is function-of shaped, while a per-session rate and a per-tenant rate bound two different
populations. Under the derivation, an operator who tightens `handoffPerMinute` to 1 to harden one phone
silently caps their whole warehouse at 20 handoffs per minute. The factor is gone,
`handoffPerTenantPerMinute` is a configured field, and the one relation that **is** function-of shaped, a
per-session bound above the per-tenant bound being unreachable and therefore incoherent, became the
cross-field `fail()` instead.

**A boot gate that read a third party's parameter-list formatting was deleted.** The first design proved
the bus wiring at boot with `subscribe.length >= 3`. `Function.prototype.length` stops at the first
defaulted parameter, so the day `@adonisjs/redis` ships `subscribe(channel, handler, options = {})`, a
behaviour-preserving upstream tidy, a fail-closed boot gate refuses to start every companion-enabled
process in the fleet. It was the corpus's own R3 reproduced inside the fix for R3. What replaced it brands
the carrier, so no arity is read, nothing upstream is depended on, and nothing can refuse a boot. The
arity assertion survives in exactly one place, mutant (c) of P6, against a function this repo owns.

**A mutant was not inert but inverted.** The first design generalised the flood case at
`security_ai_guard_emission_matrix.spec.ts:1471`, which emits by guard id. P2's whole point is that the
count-only decision for the shared id moves into the emission's option bag, so a spec emitting by id
broadcasts and its `captured.length === 0` assertion **fails with the fix correctly applied**. That is
this rail's own defect class biting its own guard: the spec took its subject from an id after the
property had stopped being a property of ids.

**A proof-carrying argument was forgeable, and the change would have taught the repo to forge it.**
`CompanionLease` was a bare structural interface at `companion_limiter.ts:66-70`, the foundation's fourth
trap, so `lease: { refresh: async () => {}, release: async () => {} }` typechecks with no cast. Four
existing files would have had to write that literal, and once four copies exist in the repo the fifth in
production code is a copy-paste nothing objects to. It is branded now. The analogy to `redis_seam.ts`'s
`del: Promise<number>` is withdrawn: there the type carries a value the runtime produces and consumes,
and here it carried nothing.

**A merge of two `try` blocks would have built the amplifier the file exists to avoid.** P4 was
originally specified to unify `handoff`'s two `try` blocks behind a two-zone type. The rate-limit refusal
is post-tenant, so the merge routes it into the auditing zone, and `:342-349` says in writing that a row
per refused request turns the limiter into a database-write amplifier. That becomes live the moment P1
makes the limiter bite, which is why the exit now carries a third state as a **value** rather than as a
placement, and why section 5 has a row for it.

**Three findings were rebutted with lines rather than defended.** The 60-second denominator stays fixed,
because the public field is named `handoffPerMinute` and a settable window would make its name a lie: 12
per minute under a 600-second window means twelve per ten minutes. What the review is genuinely right
about underneath, that the window is also the burst tolerance and that is unsettable, is now a
known-uncaught row instead of an unstated hardwire. The fingerprint call-site count is three of one form
plus two of a second, not the four the review proposed, which strengthens the case for a constructor:
there are two by-hand conventions, not one. And the review's own anchor correction was wrong:
`#auditFailure`'s empty-string hash is at `:733`, not `:741`, which sits inside `#macKey`'s throw;
`grep -n "companionSourceHash(sessionId"` returns `:329` and `:733`.

**The reconciliation pass caught a sentence about arithmetic in the first line of this file.** The
opening paragraph said the two criticals "sit six lines apart in one file". They are at `:130` and
`:336`, which is 206 lines apart, and the phrase appears in neither `analysis/D8-companion-final.md` nor
the refutation, so it was invented in the writing rather than inherited. The anchors themselves are
right: `round1-locations.json` carries a critical at each of those two lines and `COVERAGE.md` reproduces
them, and the rest of this rail's census, twelve locations, two critical, three high, four medium, three
low and six invariants, matches the ledger exactly. What the sentence was reaching for is true and is now
stated instead: the two criticals are one defect at two sites, the resolution at `:130` and the check
that cannot enforce it at `:336`, which is why both rows belong to P1. **`README.md`'s rail table repeats
the false form at its line 67 and is not corrected here**, because this pass edits one document; it is
named so the correction is routed rather than lost.

**A cross-rail duplication neither document had noticed.** P2 and `12-conformance-and-guards.md`'s K5
deliver the same guarantee for the anonymous route, by different mechanisms, in different waves, and each
was written while the other was being written. Section 3 now closes P2 with which mechanism owns the
property once K5 lands, why the callee-graph scan retires into it, which two halves of P2 survive and
why, and what it costs if the wave labels are taken literally. Nothing in K5 was edited to fit, and
nothing here is claimed on its behalf: the split is read off K5's own text and off the controller's
numbered sequence at `:294-300`. This is the same class as the reconciliation `19-execution.md` section 3
records against `13-config-boot.md`, two rails designed in the next process over from each other, each
correct read alone.

**A citation named a label that does not exist.** Section 5 pointed at
`12-conformance-and-guards.md`'s "I5". That document numbers its invariants K1 to K7 and the one meant is
K5; `I5` is the tail of the analysis id `D12-I5` with the rail prefix dropped, so it resolved against
nothing a reader could grep in the file it named. Every other cross-document citation here uses the
receiving document's own letter, `09-audit-chain.md`'s A7 and `04-carrier.md`'s C7, and this one now does
too.

**A delegated half had never been received.** `13-config-boot.md`'s open decision 4 ends "P5 in
`14-companion.md` owns the other half of this decision", and this document did not carry it:
`grep -n 'AI_CONFIG_FIELDS\|config_consumers\|B7' 14-companion.md` returned nothing, section 8 carried
five decisions and none of them was this one, and P5 shipped `COMPANION_BOUND_CONSUMERS` with no sign
that a second corpus over the same fields was being designed for the next wave. The overlap itself is
not a defect, and it was checked against the tree rather than argued: `AICompanionConfig` declares nine
members (`define_config.ts:815-868`), `CompanionSettings` declares eight
(`ai_companion_controller.ts:78-89`), seven names sit on both sides, and each corpus reaches something
the other cannot, `companion.authorizeHandoff` and `companion.acknowledgeNoCompanionGate` on the config
side and `leaseTtlMs`, derived at `:138` and never a config field, on the settings side. So neither
record is redundant and neither rail is wrong about the design. What was wrong is that only one side
recorded the coupling, and an unpinned pair of peer tables is the R14 root `13-config-boot.md`'s B1
exists to close, which is a pattern this bundle should not ship while closing it. P5's guard now carries
the pin, mutant (e) is the one that fails without it, the fix-order row records that it lands with B7 in
wave 10 rather than here in wave 9, and section 8 carries the decision from this end so the user reads
one decision with two signatures instead of a recommendation from one rail. Nothing in
`13-config-boot.md` was edited: its reading of the two domains is right, its recommendation is the one
adopted here, and it was the counterpart that was missing.

## 5. Fix order

Eight constraints, generated into `FIXORDER.md`, one crossing into another rail. The first two are the
wave-9 ordering from `19-execution.md` section 1 in its two halves.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| P1's required `rateLimiter` dep and its fingerprint brand | P1's per-op policy record, which is what reads `handoffPerMinute` | Two reasons, both evidence. With `fingerprint: sessionId`, N header rotations are N virgin buckets, so a configured limit is unreachable by construction. And with the dep still optional, `:336`'s `?? DISABLED_AI_RATE_LIMITER` reaches a limiter whose consumer is `async () => ({ count: 0 })` (`ai_rate_limiter.ts:147`), so `count > limit` is unreachable whatever the record holds. Landing the policy first ships an operator-visible "the bound is now enforced" that is false on two independent counts, which is worse than a knob everyone can see is dead, because it retires the suspicion. |
| P2, both halves | Any change that makes the handoff limiter actually refuse | `guard.ai_rate_limited` broadcasts by default (`ai_guard_registry.ts:219-232` and `:926`), and per the review's catch `guard.ai_companion_payload_rejected` is a second such guard on the same anonymous route (`:877-883`). `ISTHMUS_BUDGETS.warn` is 50 per 10 seconds per process and 30 AI guards share it. A now-biting limiter hands an unauthenticated caller the ability to silence `guard.ai_output_dlp_blocked`, `guard.ai_tool_denied` and `guard.ai_rowscope_refused` for every tenant on the pod, the exact harm `ai_guard_registry.ts:838` says count-only exists to prevent for the sibling guard on this very route. Same change, never a follow-up. |
| P4's disposition record | P1's limiter becoming real | Once the limiter bites, the rate-limit refusal at `:335-351` is a hot path, and its no-audit-row property is enforced only by the physical position of a `return` at `:350` outside the second `try`. Any tidy that merges the two `try` blocks routes it into the audit writer and turns the limiter into the database-write amplifier `:342-349` exists to prevent. Landing the disposition record first makes that property a table entry that survives the tidy. |
| P3's per-stream lease member and the lease brand | P3's ordering, `acquire` before `store.open` | Not a preference, an impossibility. `acquire` is fed `sessionId: opened.sessionId` (`:247`), a value that exists only after `#openOrResume` has returned, and on the resume branch only after `verifyCompanionHandle`. You cannot move the acquire ahead of the write while its member is the session id. Attempting the reorder first produces either a lease keyed on a value invented and thrown away, or a fix that only reorders the fresh-open branch. |
| P5's move of `resolveCompanionSettings` to `services/companion_settings.ts` | P5's three new readers, and P1's cross-field boot rule | `validate_config.ts:245-251` calls itself eager, pure validation and is reached from `config_preset.ts:3` and the public barrel, while the controller value-imports six modules including `gate_chain.js` and `ai_rate_limiter.js` (`:1-45`). Adding the reader first gives a host's config file a boot-time value edge onto the heaviest module in the package, and the leaf move afterwards is then a second refactor of code that already shipped. One ordering this row carries as a note rather than as a constraint of its own: the cross-record pin between `COMPANION_BOUND_CONSUMERS` and `13-config-boot.md`'s `config_consumers.ts` can only be asserted once both records exist, so it lands with B7 in wave 10 and not with P5 in wave 9, and mutant (e) is unplantable until then. It is a note because `FIXORDER.md` is generated from the analyses, which were not re-run and do not carry it; the constraint count stays eight and the row must not be hand-added there. |
| P6's brand and mint | The `FakeRedis.subscribe` two-argument change | The doubles reach the bus through the mint. Changing the fake's arity first leaves the unit tier red against a production binding that is still wrong, and the natural response to a red suite is to revert the fake, which is how this class survived to production in the first place (`companion_doubles.ts:157-174`). |
| P4's disposition record | The `ai_metric_families_documented.spec.ts` update | `ai_metric_counters.ts:310-311` currently documents that `refused` counts the cap and nothing else. Making four more sites observable without updating that sentence swaps a false code comment for a false published doc, which this corpus names as its own class. |
| **`09-audit-chain.md`'s A7 key derivation and its purge-rederivation fence, owned there** | Any companion change touching `principalHash` at `:482` | A7 states it: `tenant:ai:purge --principal` (`commands/tenant_ai_purge.ts:154`) re-derives the digest to scope an erasure, so a changed derivation makes erasure silently match zero rows. This rail must not touch `:482` ahead of that sequencing, and it writes no invariant there. |

Two constraints point **into** this wave from rails whose documents own them.
`12-conformance-and-guards.md`'s K5, reach declared at the mount, is a strict reduction in broadcast and
is safe to land alone, so it must land first or in the same change as P1 and P2, never after. Landing it
also decides who owns P2's guarantee and retires P2's callee-graph scan, per the paragraphs that close P2
in section 3, which is a second reason to land it here rather than in the wave its document sits in. And
`04-carrier.md`'s table requires P6's wiring before C7's latency spec is trusted as the guarantee, for
the reason section 3 gives under P6.

## 6. Acceptance

- `security_companion_handoff_is_bounded.spec.ts` is rewritten, red first, with a case posting
  `handoffPerTenantPerMinute + 1` handoffs each carrying a fresh random session id and asserting a 429.
  The rewrite is announced in its own PR description, per `19-execution.md` section 5, because the file
  asserts the inverse property today at `:81-85`.
- `security_companion_refused_attach_writes_nothing.spec.ts` exists and is red first, asserting
  `harness.redis.values.size` is unchanged across an at-cap refusal.
- `behavior_companion_payload_boundary.spec.ts` posts exactly 262144 bytes as 349528 base64 characters
  and is answered 202, red first against the current pre-filter.
- `resilience_companion_bus_real_redis.spec.ts` gains a case asserting
  `ai_companion_bus_total{outcome='subscribed'}` and `bus.attached(channel) === true` after `settled()`,
  red first.
- `contracts_companion_deps_require_a_limiter.spec.ts` asserts `AiCompanionControllerDeps.rateLimiter`
  has no question token.
- `security_companion_rate_limit_writes_no_row.spec.ts` and
  `behavior_companion_attach_refusals_are_counted.spec.ts` both exist, the first proving the no-audit path
  survives the exit unification and the second covering all fourteen throw sites.
- `check-ai-companion-refusals-are-choked.mjs`, `check-ai-single-resolver.mjs`,
  `check-ai-validate-config-is-leaf.mjs` and `check-ai-rate-limit-fingerprints.mjs` are registered in
  `scripts/check.mjs`, each with its positive mutant red and its null mutant silent, and
  `check-ai-invariant-9.mjs` and `check-ai-invariant-16.mjs` carry their new clauses.
- `check-ai-anonymous-guard-dispatch.mjs` is registered **only if K5 does not land with this wave**, and
  is deleted in the change that lands K5, per the ownership split under P2. Both of them in
  `npm run check` after that point is an acceptance failure and not a second opinion: the scan's only
  job is the residue K5 closes by construction, and a scan kept past its closer is how a checklist grows
  a rule nobody can explain.
- Adding an op to either rate-limit tuple fails typecheck; adding a field to `CompanionSettings` without
  a `COMPANION_BOUND_CONSUMERS` entry fails typecheck; a fabricated lease literal fails typecheck without
  an `as never` cast.
- `ai_companion_bounds_have_consumers.spec.ts` asserts, in this wave, that every
  `COMPANION_BOUND_CONSUMERS` entry names a file containing its symbol. Its cross-record half against
  `13-config-boot.md`'s `config_consumers.ts` is **acceptance for wave 10 and not for this one**, because
  the second record does not exist until B7 lands. It is not left to a checklist: `13-config-boot.md`'s
  open decision 4 already states that the spec walks both sides, so the pin rides on B7's acceptance in
  the change that creates the corpus it reads, and this bullet exists so a reader of this rail alone does
  not close wave 9 believing the pin shipped with it.
- `ai_metric_families_documented.spec.ts` is updated in the same change as P4, never afterwards.
- Twelve locations closed, eleven by invariants here and `:482` by `09-audit-chain.md`, and
  `COVERAGE.md` still reads 183 of 183.

## 7. Honesty bound

Four mechanisms here are **honest weak mechanisms** in those words, and none should be defended as
prevention: P2's callee-graph scan for a new emission site, which prevents nothing about a route its
entry list does not name and which exists only until K5 declares reach at the mount, after which it is
deleted rather than kept; P3's `companion_attach` window against open-abandon-reopen churn, which is a
rate bound and not a type; P4's `RefusalSubject` discriminant, which is a prompt with a paper trail
rather than a barrier; and P5's `check-ai-single-resolver.mjs`, a grep-shaped rule exactly as strong as
the six-constant family it walks. The compile-forced halves are the required `rateLimiter` field, the
two-shape policy map, the fingerprint, stream-id, lease and `CompanionRedis` brands, the audience record,
the refusal-disposition record and `COMPANION_BOUND_CONSUMERS`, and those are the ones that make the bug
unwritable.

Three residues have no mechanism at all today, each recorded with a `caughtBy: {kind:'none'}` corpus
entry and a ticket. A branded fingerprint minted from caller-supplied input,
`sessionFingerprint(headerValue)`, still compiles, because a brand forces a derivation's shape and never
its provenance; that is why the tenant-wide bucket is the primary bound. A lease acquired for tenant A can
still be passed to `store.open` for tenant B, because the brand proves the lease came from `acquire` and
carries no tenant the store could compare against. And a `.connection()` whose `subscribe` accepts three
arguments and ignores the third defeats P6 entirely, which is the residue that keeps `04-carrier.md`'s C7
an honest weak mechanism rather than a closed one.

Burst tolerance on the companion handoff is unsettable and stays that way: an operator can set the rate
but not how much of it may arrive at once, because the public field's name fixes the denominator. The
doctor row P5 adds is `severity: 'info'` and gates nothing, so a companion deployment whose bounds are
wrong becomes legible, not refused.

One premise rests on a language behaviour read and not executed: that `RedisManager` is assignable to
`{ connection(): AiRedisCompanion }` under this repo's tsconfig, since `connection()` with no argument
infers through `GetConnectionType<RedisConnections, keyof RedisConnections>` and may resolve to a union
or to `never` in a host that has not augmented `RedisConnections`. If it does not infer, `companionPubSub`
takes `{ connection(): unknown }` and narrows internally with one documented cast carrying a
`// seam-narrow-ok:` comment, which is where the brand-integrity rule already expects its single
exemption. That is one command to settle and it is the first thing to settle in this wave.

**And the bound that binds the whole bundle applies here without exception. Every claim in this document
that a guard goes red, that a spec stays green, or that a mutant is caught was read from spec source
during the design pass. Not one was verified by planting the mutant and watching the run.** Converting
those readings into observations is work item one of `18-verification.md`, and until it is done the
mechanism half of this rail is a set of hypotheses with file and line numbers attached.

## 8. Open decisions owned by the user

1. **Does P2 land, and land with P1?** Recommended yes, in the same pull request. Landing P1 alone is the
   one outcome this rail's analysis would call worse than the status quo, because it converts a dead knob
   into an unauthenticated way to spend the shared `warn` window and silence 29 other AI guards. If P2 is
   rejected, P1 must be rejected with it. The scope of what P2 has to carry depends on whether
   `12-conformance-and-guards.md`'s K5 travels in the same change: with K5, P2 is the audience record and
   one registry entry and no new scan; without it, P2 also writes the scan that K5 later deletes.
2. **What is the default for `handoffPerTenantPerMinute`?** The review deleted the derivation, so this
   number is genuinely the operator's. Recommended: a default set well above any legitimate single-tenant
   rate, since the failure mode of a tight tenant ceiling is a warehouse-wide lockout nobody can
   attribute, with P5's new unconditional doctor row making the effective number visible. It ships as a
   `DEFAULT_*` and `MAX_*` pair with its own `assertBoundedInteger`, per the foundation's third discipline
   rule.
3. **Is `guard.ai_companion_payload_rejected` allowed to stop broadcasting?** Recommended yes. It is a
   dashboard-visible change for a deployment alerting on that guard, so it belongs in the release note;
   the counter and the per-tenant rejection bridge are untouched, which is what `ai_guard_registry.ts:838`
   tells the operator to alert on anyway.
4. **Is the fixed 60-second denominator accepted, with burst tolerance recorded as uncaught?**
   Recommended yes. A settable window makes the published name `handoffPerMinute` false, and the honest
   alternative is a token-bucket policy with a separate burst field, a shape `AiRateLimiter` has for no op
   today. If burst control is wanted it is a new policy shape across all seven ops and a wave of its own,
   not a window field bolted onto this one.
5. **Is the `RedisManager` assignability premise confirmed before P6 is written?** Recommended yes, as the
   first act of the wave, taking the fallback in section 7 if it does not infer. It is the only place in
   this rail where a mechanism's shape depends on an inference nobody has run.
6. **Do `COMPANION_BOUND_CONSUMERS` and `13-config-boot.md`'s B7 `AI_CONFIG_FIELDS` classification stay
   two corpora, pinned to each other?** Recommended yes to both halves. This is the same decision
   `13-config-boot.md`'s open decision 4 puts to the user from the config end, written here so it reaches
   them with two signatures rather than as one rail's recommendation about another rail's table. They
   stay two because each covers fields the other cannot: `AI_CONFIG_FIELDS` alone carries
   `companion.authorizeHandoff` and `companion.acknowledgeNoCompanionGate`, declared config that never
   becomes a resolved setting, and `COMPANION_BOUND_CONSUMERS` alone carries `leaseTtlMs`, derived from
   the heartbeat at `ai_companion_controller.ts:138` and never a config field, so no corpus over
   `AiConfig` can see it. Seven names sit on both sides today and eight once P1 adds
   `handoffPerTenantPerMinute` and P5 resolves it. They are pinned because unpinned they are two peer
   tables offered as a free choice, which is the R14 root `13-config-boot.md`'s B1 exists to close:
   `config_consumers.ts` could name `services/ai_rate_limiter.ts` for `companion.handoffPerMinute` while
   `COMPANION_BOUND_CONSUMERS` names `gateway/ai_companion_controller.ts` for `handoffPerMinute`, and
   every guard in both rails would stay green. What the user owns is the cost and the timing: the pin
   lands in wave 10 with B7 rather than in this wave, and the three exemptions are a literal list in the
   spec, so a fourth one-sided field fails the spec until somebody writes it down and says why it is one.
