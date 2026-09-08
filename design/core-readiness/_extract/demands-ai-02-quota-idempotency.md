# Core demands from the AI rebuild's cost/quota and async/idempotency rails

Read in full: `design/ai-rebuild/08-cost-quota.md` (Q1-Q9), `design/ai-rebuild/15-async-idempotency.md`
(N1-N8), `design/ai-rebuild/analysis/D5-cost-and-quota-final.md` and the core-bearing rows of
`analysis/D9-idempotency-queue-final.md`. Verified against the tree at HEAD `e861abd` by opening the
files, not by grep alone: `packages/core/src/services/quota_service.ts` (in full for the
`QuotaReservation` declaration, `reserve`, `settle`, `release`), `packages/core/src/services/quota/keys.ts`
(the three Lua programs and every key builder), `packages/core/src/utils/cache.ts` (all 97 lines),
`packages/core/src/services/telemetry_service.ts:55-95`, `packages/core/src/internal.ts` (all 92 lines),
`packages/core/src/sdk/brands.ts`, `packages/core/src/types/config.ts:255-345`,
`packages/core/src/services/index.ts:40-80`, `packages/core/package.json`'s `exports` and
`typesVersions` maps, all four `packages/core/etc/*.api.md` goldens and all four
`packages/core/api-extractor*.json` configs, `scripts/check-api-report.mjs`,
`scripts/check-quota-key-tenant-scoped.mjs`, the 71 `scripts/check-*.mjs` filenames,
`docs/reference/services.md:36-56` and `docs/guides/satellites/quotas.md`. On the consumer side:
`packages/ai/src/gateway/cost_gate.ts`, `stream_extension.ts`, `idempotency.ts:1085-1120`,
`packages/ai/src/services/ingestion_offload.ts:205-230`, `embedding_ingestion_service.ts`,
`retrieval_service.ts`, `batch_offload.ts` and `packages/ai/providers/ai_provider.ts:225-250`. The Conto
side was read where it touches the same core seams: `conto-universal-monetization/01-context-and-defects.md`
sections 3-4 and `14-execution-plan.md` sections 3-4.

One correction to the source design has to come first, because two rows below depend on it. **The AI
package can name `QuotaReservation` and does.** `packages/core/src/services/index.ts:67` re-exports the
type from the `/services` barrel, and `packages/ai` imports it in five files
(`cost_gate.ts:18`, `stream_extension.ts:6`, `batch_offload.ts:15`, `embedding_ingestion_service.ts:22`,
plus the payload types). `08-cost-quota.md` section 2's stated root, "reachable through
`QuotaService.reserve` and not importable ... the AI package hand-rolled a fourth copy of the shape
because it could not name the type", is false as written. The real blockers are two, and both survive: a
TypeScript interface emits no runtime validator, and importing a **value** from `/services`
top-level-`await`s `app.booted` through `@adonisjs/redis`, which is why `stream_extension.ts:2-5` carries
a comment explaining that the import is type-only. The demand is not the export. It is a runtime parser
on a boot-safe surface.

| # | What core must provide | Demanded by | Core anchor today | Status | Additive or breaking | Why the satellite cannot do it itself |
|---|---|---|---|---|---|---|
| 1 | A total runtime parser for `QuotaReservation` shipped beside `reserve()`, admitting the inert handle as a named member, on a surface a bare unit runner can import (`/internal` or `/sdk`, not `/services`). | `08-cost-quota.md` Q4 and acceptance bullet 4; `analysis/D5-cost-and-quota-final.md` D5-I4 | Type at `packages/core/src/services/quota_service.ts:101-109`; inert handle minted at `:509-517`; live handle at `:589-597`. No runtime validator exists anywhere in `packages/core/src`. | `partially exists` | Additive (a new module plus one `/internal` or `/sdk` export; no existing shape moves) | Core mints both members and is the only place that knows which field combinations are legal. `packages/ai/src/services/ingestion_offload.ts:212-222` proves the copy fails in both directions: it requires a non-empty `id`, which rejects core's documented inert handle, and it never reads `day`, `ttl` or `op`, the three fields core's key builders and TTL arithmetic use. Any satellite-owned parser re-derives a contract it does not own and drifts the day core adds an eighth field. |
| 2 | An api-extractor config and golden for the `/services` subpath. | `08-cost-quota.md` section 2 ("a forgotten export in core's own api-extractor golden"); `15-async-idempotency.md` N1's `FailurePolicy` totality residue | `packages/core/etc/saas-tenancy.api.md:584` carries `(ae-forgotten-export) The symbol "QuotaReservation" needs to be exported by the entry point index.d.ts`. The four `api-extractor*.json` configs pin `index.d.ts`, `models/mixins/index.d.ts`, `sdk/plugin.d.ts` and `sdk/index.d.ts` only. `scripts/check-api-report.mjs:36-47` walks every `api-extractor*.json` per package, so this is a per-entry opt-in core has not taken for `/services`. | `absent` | Additive (a new config file and a new committed report; no code moves) | `/services` is where 37 of the AI package's core imports resolve, including every type on both rails: `QuotaReservation`, `FailurePolicy`, `buildCacheStack`, `CacheStackOptions`, `DoctorCheck`, `AuditLogEntry`. A satellite cannot pin core's published surface; 15 of core's 19 subpaths have no golden and can move silently under it. |
| 3 | A typed, catchable exception for `reserve()`'s `worstCase` precondition instead of a bare `Error`. | `08-cost-quota.md` Q2 and open decision 3; `analysis/D5-cost-and-quota-final.md` D5-I2 fail posture | `packages/core/src/services/quota_service.ts:493-498`: `const worst = Math.floor(worstCase); if (!(worst > 0)) throw new Error('QuotaService.reserve: worstCase must be a positive integer, got ...')`. Twenty-eight typed exception classes exist in `packages/core/src/exceptions/`, none of them this one. | `exists but is wrong` | Additive (a new subclass of `Error`; a caller matching on the message keeps matching) | The only discriminator a satellite has is a message regex over prose, which is not a contract. The design's own consequence is recorded at `analysis/D5-cost-and-quota-final.md`'s D5-I2 fail posture: the untyped throw surfaces as a permanent `rate_limit_unavailable` 503, so the satellite restates the precondition rather than catching it. |
| 4 | The reserve admission predicate itself, exported, or at minimum the exact normalisation `Math.floor(worstCase) > 0` stated on a stable surface, so a caller's pre-check agrees with the one that throws. | `08-cost-quota.md` Q2 ("The package's `hasCostToHold` admits `worstCaseMicros > 0`, which is a different test") | Core's test at `quota_service.ts:493-494`. The satellite's copy at `packages/ai/src/gateway/cost_gate.ts:675-677`: `return plan !== null && plan.worstCaseMicros > 0`. | `exists but is not exported` | Additive | A restated precondition is a copy with no oracle. The two disagree today on the whole interval `(0, 1)`: a sub-micro request fee passes `hasCostToHold` at `cost_gate.ts:698` and then floors to zero inside `reserve`, converting a priced call into an untyped throw. The satellite cannot make its copy agree with a predicate it cannot read. |
| 5 | A result value from `settle()` reporting what was committed and whether the Lua clamped, rather than a trace-span event on whatever span happens to be active. | `08-cost-quota.md` Q9 and section 1 ("the token rail has none"); `analysis/D5-cost-and-quota-final.md` D5-I9; independently `conto-universal-monetization/01-context-and-defects.md` section 4 `N4` | The clamp is `packages/core/src/services/quota/keys.ts:247` (`if used > worst then used = worst end`). Core **does** compute the flag: `quota_service.ts:663-666` emits `OBS_EVENT.settle` with `[OBS_ATTR.clamped]: Number.isFinite(worst) && requested > worst`. But `settle(...)` is declared `Promise<void>` at `:625`, and `TelemetryService.addEventOnActive` (`telemetry_service.ts:70-75`) is `trace.getActiveSpan()?.addEvent(...)`, a silent no-op when no span is active, which is every queue-worker settle. | `partially exists` | Additive (widening a `Promise<void>` return; existing callers that ignore it keep compiling) | The clamp happens inside core's Lua, against the `worst` stored in Redis at reserve time, and the Lua's `{delta, used, worst}` return is consumed and discarded inside `settle`. No caller can observe it, and no counter anywhere records it: `AI_TOKENS_CLAMPED` returns zero hits across `packages/ai/src` against seven for `AI_COST_ESTIMATE_CLAMPED_METRIC`. Both satellites are reduced to guessing from outside. |
| 6 | The clamp comparison as core performs it, that is the `Math.max(0, Math.floor(cumulativeUsed))` normalisation at `quota_service.ts:627` applied before the comparison, exported or documented, so a caller's own clamp detector cannot disagree with the Lua's. | Hidden demand, surfaced from `08-cost-quota.md` section 1's claim that "the currency rail has had a clamp counter since it was written" | Core: `quota_service.ts:627` then `keys.ts:247`. The satellite's re-implementation is `packages/ai/src/gateway/cost_gate.ts:751`: `if (micros > held)`, emitting `AI_COST_ESTIMATE_CLAMPED_METRIC`. | `exists but is not exported` | Additive | This is the `QuotaReservation` copy defect one layer down, in a predicate instead of a shape, and it is wrong in both directions. Core floors and zero-floors `cumulativeUsed` first, so `micros = held + 0.4` fires the satellite's counter while core clamps nothing; and a negative `cumulativeUsed`, which core does clamp to `0`, is never counted by the satellite because `micros > held` is false. The satellite is counting a different event than the one core performs, and it cannot know that without core's normalisation. |
| 7 | A `settle()` outcome that distinguishes "the hold was reaped by TTL" from "the hold settled", instead of returning `{-1, 0, 0}` into the same array shape as a real settle. | `conto-universal-monetization/01-context-and-defects.md` section 4 `N4` ("a reaped hold emits `delta: -1`, and a rail that summed deltas would bill negative"); reached from the other side by `08-cost-quota.md` Q9 | `packages/core/src/services/quota/keys.ts:231-233` returns `{-1, 0, 0}` on a missing or malformed record; `quota_service.ts:662-666` guards only on `Array.isArray(res)`. | `exists but is wrong` | Additive | Same root as row 5 and a second symptom of it that I verified independently while reading the branch: on the reaped-hold return `worst` is `0`, so `Number.isFinite(0) && requested > 0` makes core's own `clamped` attribute **true** for a settle in which nothing was clamped. Core's one existing clamp signal is a false positive on the reaped path, and neither satellite can see the return that would tell them. |
| 8 | An event or return value carrying the committed delta on the `reserve`/`settle` rail, matching what `QuotaTracked` already does for `track`/`consume`. | `conto-universal-monetization/01-context-and-defects.md` section 3 item 2 and section 4 `N4`; `14-execution-plan.md` section 3 | `QuotaTracked` is dispatched at exactly two sites, `quota_service.ts:317` (`track`) and `:443` (`consume`). `packages/core/src/types/config.ts:261-264`'s `emitTracked` docblock scopes itself to "every `track`/`consume` call". `settle` dispatches nothing. | `absent` | Additive (a second dispatch site behind the existing `emitTracked` flag) | Conto's whole metering rail reads consumption off this event, and all thirteen AI spend sites are `reserve`/`settle`. Conto's workaround (`14-execution-plan.md` section 3) is to poll `getUsage()` and persist its own per-period watermarks, which is a satellite reconstructing a number core already computed and threw away, and which then inherits row 14's undeclared 48-hour deadline. |
| 9 | One published contract type for the reserve/settle/release triple, importable without dragging `@adonisjs/redis` into a bare unit runner. | Hidden demand. `08-cost-quota.md` Q2 depends on it (its choke scan has to tell the two rails apart); `conto-universal-monetization/14-execution-plan.md` section 3 plans the fifth copy by name | Core publishes the class `QuotaService` (`services/index.ts:62`) and the handle type, but no interface for the three methods. `packages/ai` re-declares the identical three-method shape four times: `cost_gate.ts:226-228`, `stream_extension.ts:49-51`, `embedding_ingestion_service.ts:27-29`, `retrieval_service.ts:20-22`. | `absent` | Additive (a new exported interface that `QuotaService` already structurally satisfies) | The reason for every copy is written down in the tree: `stream_extension.ts:2-5` says importing a **value** from `/services` eagerly loads `@adonisjs/redis`'s top-level `app.booted`, which throws in a bare unit runner, and `packages/core/src/internal.ts:22-25` states the same hazard as core's own policy. So a satellite that wants the shape must retype it, and four retypings of one contract is four places for it to drift. Conto's `14-execution-plan.md` section 3 cites `stream_extension.ts:45-48` as the pattern it will copy, making this a demand both designs make in the same words without noticing. |
| 10 | An L2-only, L1-bypassing tenant-scoped read seam beside `cacheFor(tenant)`, the `l2For(tenant)` of the design's own naming. | `15-async-idempotency.md` section 7 and open decision 4; `analysis/D9-idempotency-queue-final.md` known-uncaught row on peer-L1 staleness | `packages/core/src/utils/cache.ts:93-97`, where `cacheFor` returns `getCache().namespace('tenant:<id>')` off the memoised singleton at `:60-72`. Nothing in `cache.ts` exposes a layer-selective read. The AI adapter that would consume it is the anonymous literal at `packages/ai/providers/ai_provider.ts:230-238`, whose `get` is `cacheFor(tenantId).get({key})`. | `absent` | Additive | This is why `15-async-idempotency.md` N1 **deletes** `bumpEpoch`'s read-back at `packages/ai/src/gateway/idempotency.ts:1096` rather than repairing it: the read-back is served from the L1 the write at `:1095` just filled, so it can never fail, and `AiComplianceService.#gateOpen` has never closed. The satellite receives only the namespace object core hands it; `buildCacheStack` gives it a **different** L1, not a bypass of the shared one, so no satellite-side construction reaches core's live L1-backed read. The design's own honesty bound names this as the residue it cannot close. |
| 11 | `CacheStackOptions.connection` accepting `connectTimeout` and `maxRetriesPerRequest` and threading them to the redis driver. | `15-async-idempotency.md` section 7 and open decision 5 | `packages/core/src/utils/cache.ts:14-24`, where `connection` declares `host`, `port`, `username?`, `password?`, `db?` and nothing else; `buildCacheStack` destructures exactly those five at `:35-42` and hands the result to `redisDriver({connection})` at `:48`, so any extra key is dropped. | `partially exists` | Additive (two optional fields on an existing options interface) | `buildCacheStack` **is** exported (`services/index.ts:57`) and the design correctly rebuts the claim that a core seam is needed to build a private stack. What is not reachable is the ioredis behaviour: the driver is constructed inside `buildCacheStack`, so a satellite pointing a stack at a closed port cannot make it fail fast. The fault-injection spec the whole rail's acceptance rests on is the one that hangs, and the design states it never verified this and has no way to. |
| 12 | `FailurePolicy` shipped with a closed `as const` twin, or its member set pinned by a contract, so a consumer's total `Record` over it stays total. | `15-async-idempotency.md` N1 ("that totality is a fact about core's declaration rather than a construct this package owns, and a contract-parity spec pinning the member set is what would make it one") | `packages/core/src/types/config.ts:341`, `export type FailurePolicy = 'fail-open' \| 'fail-closed'`. Verified closed: no `(string & {})` member. Re-exported from `/services` at `services/index.ts:17`. Zero hits across all four `packages/core/etc/*.api.md`. | `partially exists` | Additive (a new `as const` array whose element type equals the existing union) | The AI rail's `Record<FailurePolicy, StoreRead>` and `Record<FailurePolicy, StoreWrite>` are exhaustive only while core's union has exactly two members, and no construct in `packages/ai` can prevent core from widening it. Because `/services` has no golden (row 2), widening it today moves nothing a gate would notice. The satellite can write a parity spec that fails loudly, but only core can make the set a thing that cannot quietly grow. |
| 13 | The `reserve`/`settle`/`release` rail documented in core's own reference, including the inert handle's semantics and the clamp. | `08-cost-quota.md` Q4 ("so the inert-handle semantics live once, next to the code that mints them") | The semantics exist in one place only, the JSDoc at `quota_service.ts:90-99`. `docs/reference/services.md:40-52` tabulates thirteen `QuotaService` methods and omits all three of `reserve`, `settle` and `release`. `docs/guides/satellites/quotas.md` returns zero hits for `reserve`, `settle`, `release` and `inert`. The only prose describing the inert handle to a consumer is the **AI satellite's** own page, `docs/guides/satellites/ai.md:123`. | `partially exists` | Additive | This is the mechanism by which the copy in row 1 became possible and stayed unnoticed: a satellite became the sole published author of a core return-value contract. The repo's documentation gates cover ace commands, top-level config options and packages (per `CLAUDE.md`), not service methods, so nothing failed. A satellite documenting core's contract on its own page is the disease, not the cure. |
| 14 | `periodToday()` and `ROLLING_TTL_SECONDS` reachable from a published surface, or the period boundary and the counter's lifetime stated as a contract. | `conto-universal-monetization/14-execution-plan.md` section 3 and its `R2b` | `packages/core/src/services/quota/keys.ts:11` (`ROLLING_TTL_SECONDS = 60*60*48`), `:37-39` (`periodToday()`, `yyyy-MM-dd` UTC), `:101` (`DEFAULT_RESERVATION_TTL_MS`). The module is re-exported from **no** barrel: zero hits for `quota/keys` in `src/index.ts`, `src/services/index.ts`, `src/internal.ts` and `src/sdk/index.ts`. | `exists but is not exported` | Additive | Conto's watermark rail keys on `(tenant, quota, period)` and its stated invariant `R2b` is that the usage sweep must run "at a cadence under 48 h or it loses a day of counter". That 48 is `ROLLING_TTL_SECONDS` transcribed into a satellite's prose, and the day boundary is `periodToday`'s format transcribed into a satellite's key. Both are re-derived constants: core can change either and the only thing that breaks is a downstream billing number, silently. |

## Notes

**What I could not verify.** Three things, all named rather than dropped.

*The bentocache readings.* `15-async-idempotency.md` N1 rests on `CacheStack.set` computing `l2Success`
at `node_modules/bentocache/build/index.js:1562` and returning `true` at `:1568` regardless, on
`suppressL2Errors` being a public typed option, and on the L2 circuit breaker resolving to `null`
because `buildCacheStack` sets no `l2CircuitBreakerDuration`. I verified the last clause from core's
side, since `cache.ts:43-51` sets `default`, one store, L1, L2 and bus and nothing else, but I did not
open `node_modules` to re-verify bentocache's internals. Rows 10 and 11 do not depend on those readings;
row 10 depends only on core exposing no layer-selective read, which I read in full.

*Whether a stack pointed at a closed port fails fast.* The design says this was never executed and I did
not execute it either. It is the load-bearing assumption under row 11 and under the rail's red-first
acceptance spec.

*The count of `.reserve(` sites.* `analysis/D5-cost-and-quota-final.md`'s verification section reports
seven `.reserve(` and nine `.settle(` sites. I verified the four re-declared rail interfaces and the
reserve and settle call sites named in rows 4, 5, 6 and 9 by opening those files; I did not re-run the
whole-tree count, so row 9's "four copies" is a floor I read, not the design's total.

**Where the two designs demand the same thing in different words.** Three places, and one of them is
invisible from either side alone.

Rows 5, 7 and 8 are one demand read from two rails. `08-cost-quota.md` Q9 asks for the clamp to become
observable so an under-reservation stops being silently absorbed; `conto-universal-monetization`'s `N4`
asks for the committed delta so a usage rail has something to bill from. Both are blocked by the same
sentence of core: `settle()` is `Promise<void>` and the Lua's `{delta, used, worst}` is consumed and
discarded at `quota_service.ts:662-666`. If they are answered separately, the AI package gets a counter
in `packages/ai` and Conto gets a polling watermark in `packages/conto`, and core still has no seam,
which is exactly the three-implementations shape `08-cost-quota.md` section 2 diagnoses one level up. One
return value on `settle()` answers all three rows.

Row 9 is a demand both designs make without either noticing the other made it. `packages/ai` has four
copies of the reserve/settle/release interface and `conto-universal-monetization/14-execution-plan.md`
section 3 explicitly plans a fifth, citing the AI package's copy as the pattern to follow and calling it
"structurally satisfied by core's QuotaService". Two satellites independently concluding they must
retype a core contract is the strongest evidence in this file that the contract belongs in core.

Row 2 is the shared substrate under rows 1, 11 and 12. Every type both rails import from core arrives
through `/services`, and `/services` has no golden. `QuotaReservation`'s `ae-forgotten-export` warning is
not a bug in the golden; it is the main entry point's honest report that the type is not on it. Fixing
the warning by adding the type to `index.ts` without opting `/services` into a golden would move the
warning and pin nothing.

**Demands that look like core's and are not.** Four, with reasons.

*The shared-tier verdict itself* (`AiSharedWrite` / `AiSharedRead`, `15-async-idempotency.md` N1). The
first design claimed a core seam was required; the analysis rebuts that with evidence I re-verified,
since `buildCacheStack` is exported at `services/index.ts:57` and returns a fresh stack that never
touches the `_cache` memo at `cache.ts:60-72`. What actually blocked the rail was that the AI adapter is
an anonymous object literal inside its own container factory (`packages/ai/providers/ai_provider.ts:230-238`)
that no spec can obtain. That is entirely inside the satellite. Only the *read* half (row 10) and the
*timeout* half (row 11) are core's.

*The brand idiom.* N4, N7 and N8 all copy `packages/core/src/sdk/brands.ts:23-24` and its
single-sanctioned-`as` rule at `:42-49`. `Branded<B>` is not exported, only the seven concrete identifier
types are, so each satellite redeclares `declare const X: unique symbol`. That is three lines a satellite
can write correctly on its own, the domains are unrelated (core's brand is a *validated identifier slug*,
the AI's are a metric emitter and a count), and a shared generic would couple two packages for no
guarantee. Not a core demand.

*`ReportedCount` / `countOf`* (N8) and the whole-micros mint (Q1). These bound values the satellite mints
and reads, never values that cross core's boundary. `countOf` lives at
`packages/ai/src/services/ingestion_queue.ts:298-300` today and moves to a new module in the same
package. Satellite-owned.

*The `check-ai-*` scans.* All five new guards named in `15-async-idempotency.md` section 6 and the two in
`08-cost-quota.md` are file-scoped scans over `packages/ai/src`. `scripts/` is repo-level, but a scan
whose subject is one package's source is that package's guard and belongs in its plan, not in core's.

**One thing worth flagging for the later design session, which is not a row.** `08-cost-quota.md` Q4 and
`analysis/D5-cost-and-quota-final.md` D5-I4 both place the proposed `reservation_codec.ts` on
`packages/core/src/internal.ts`, and give a correct reason: putting it in `quota_service.ts` would drag
`TelemetryService`, `ResilienceService`, `getConfig` and two exception classes into a bare unit runner
and break `/internal`'s boot-safety policy. But `/internal`'s own docblock states the rule that
"anything a third-party satellite legitimately needs must ALSO live on a stable surface, so no one is
forced onto this subpath" (`packages/core/src/internal.ts:13-20`). A parser for a handle that any host
with a queue payload must validate is a third-party need by that definition, so `/internal` alone would
put core in violation of a policy core wrote. `/sdk` is the surface that satisfies both constraints: it
is bare-safe, it already carries `createGuardAudit` and `ISTHMUS_BUDGETS` for exactly this reason
(`internal.ts:18-20`), and it is the one subpath in this file's scope that already has a golden.
