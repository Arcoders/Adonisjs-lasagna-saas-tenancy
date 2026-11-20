# D9-idempotency-queue (final)

## Headline

The first design answered "the store cannot report a durable write" by adding a SECOND store, and
the review is right that this is worse than the bug: `ai_extract_controller.ts:1745` writes a
`client` entry with `save` and `:1693` reads the same entry with `lookupDurable`, so splitting the
two by durability makes every keyed `/ai/extract` retry a permanent miss and a second paid
extraction, and `bumpEpoch` would rotate an epoch that `#currentEpoch` never reads. This pass
keeps ONE store and ONE keyspace and widens the SEAM instead: `AiIdempotencyStore` gains
`getShared` / `setShared` beside `get` / `set`, against the same `cacheFor(tenant)` namespace, the
same key and the same bentocache envelope, returning a three-member tier verdict. That was
possible only because the first design's own reason for rejecting bentocache turned out to be
false on this repo's stack — `L2Cache`'s circuit breaker is constructed only when
`l2CircuitBreakerDuration` is set (`node_modules/bentocache/build/index.js:1332`), it resolves to
`null` by default (`:1757`), and `buildCacheStack` (`packages/core/src/utils/cache.ts:43-51`) sets
none, so the "returns the fallback before the try" path is unreachable here and
`suppressL2Errors: false` genuinely raises `E_L2_CACHE_ERROR`. The second-largest change is that
`bumpEpoch`'s read-back is DELETED rather than repaired: a write that reports its own tier does
not need a verification, and a verification answered by the L1 the same call populated cannot be
repaired at all, because bentocache exposes no L1-bypassing read. Three findings are rebutted with
evidence and each rebuttal moved the design: `remainingLifetimeMs`'s `tool_action_unavailable`
turns out to be correctly named and its correctness is now pinned by a scan that would have caught
D9-I5's own regression; and the mutant IS runnable without a core change, because
`buildCacheStack` is exported from core's `/services` barrel and builds a fresh stack.

## Findings ledger

| # | Reviewer finding (short) | Accepted / Rebutted | What changed, or the evidence that refutes it |
|---|---|---|---|
| 1 | D9-I1 splits writers from readers: `save` on the cache, `lookupDurable` on the durable seam, same `#scope`, `domain:'client'` — a permanent replay miss on a paid extraction | **Accepted** | Verified: `ai_extract_controller.ts:1693` is `await this.deps.idempotency.lookupDurable(scope, this.#opMac(body), …)` and `:1743-1749` is `await this.deps.idempotency.save(scope, this.#entry(body, response), …)`, both off `this.#scope(ctx, tenantId, principal)` (`:1808-1818`, `domain: 'client'`). The mechanism is replaced entirely: ONE store, ONE keyspace, the SEAM widened with `getShared`/`setShared` beside `get`/`set`. There is no second store to be out of step with. |
| 2 | `bumpEpoch` would write `EPOCH_KEY` durably while `#currentEpoch` reads it from the cache; bentocache serialises an envelope so a raw `SET`/`GET` can never see those bytes | **Accepted** | Verified at `build/index.js:1551-1557` (`{value, logicalExpiration, tags, createdAt}` serialised by `this.options.serializer`) and at `idempotency.ts:1113-1119` (`run: () => this.#store.get(tenantId, EPOCH_KEY)`). Same repair: `setShared` and `getShared` go through the SAME `cacheFor(tenant)` namespace as `set`/`get`, so writer and reader share the envelope by construction. |
| 3 | `#read`/`#readMapped` are shared by `lookup` (fail-open) and `lookupDurable` (fail-closed) over one `#store` and one `#currentEpoch(policy)`; the design split the store by DURABILITY while the read path splits by POLICY, and never said how `#read` divides | **Accepted** | This was the mechanical root and it is now explicit: `#read` and `#currentEpoch` select their store method from `Record<FailurePolicy, StoreRead>`, a total map over a union I checked is closed (`packages/core/src/types/config.ts:341` — `'fail-open' \| 'fail-closed'`, no `(string & {})` member, unlike `AiRouteCriterion`). `fail-open` ⇒ `get`, `fail-closed` ⇒ `getShared`. Adding a third policy is a compile error at the map. |
| 4 | The "Already ships" row calling `security_idempotency_cache_real_redis.spec.ts` "the ONLY existing harness" is false — 8 call sites in 3 files, and `security_ai_purge_completeness_real_stores.spec.ts` is never mentioned | **Accepted** | Re-ran: `grep -rn "AiProvider(app).register" packages/ai/tests` → 8 hits in `behavior_ai_di_wiring.spec.ts` (6), `security_ai_purge_completeness_real_stores.spec.ts:193`, `security_idempotency_cache_real_redis.spec.ts:60`. The purge spec resolves the container-built service (`:196`), seeds with `save` (`:255`), purges (`:311`) and asserts `lookup` is null at `:329-332` with the reason "the epoch bump makes the pre-purge cached completion unreachable". It is now D9-I1's **regression** guard (the spec the split would have broken) and is named in the row and in the mutant. |
| 5 | The mutant ("point the redis connection at a closed port") is unrunnable: `cacheFor` resolves a module-level singleton with no reset or swap, and the integration suite boots one app, so breaking that L2 breaks every cache-using spec in the process | **Accepted** | Verified: `packages/core/src/utils/cache.ts:60-71` — `let _cache: CacheInstance \| null`, `getCache()` memoises, `cacheFor` calls it. The mutant as specified is dead and is replaced (see row 6). |
| 6 | …therefore "making the mutant real requires a CORE seam that Open decision #1 does not list" | **Rebutted** | `buildCacheStack(options)` is exported from `packages/core/src/utils/cache.ts:34` **and re-exported from the public barrel** `packages/core/src/services/index.ts:57`, with the docblock at `:54` saying it is "the same factory the singleton runs through" and that core's own multi-pod coherency spec builds through it. It returns a FRESH `BentoCache` and never touches `_cache`. A spec can build one against a closed port and hand its namespace to the production adapter. What actually blocked the mutant is that the production adapter is an anonymous object literal inside the container factory (`ai_provider.ts:231-238`) that no spec can obtain — so the design now EXTRACTS it as `bentoIdempotencyStore(namespaceFor)` and the factory passes `cacheFor`. No core change. |
| 7 | "The three tests in `security_idempotency_epoch_readback.spec.ts` stay GREEN under the mutant" cannot hold once `durable` is a required option — they would not compile | **Accepted** | Correct, and the contradiction is now gone twice over: there is no new required option, and `bumpEpoch`'s read-back is DELETED, so those three tests must be rewritten in the same change (they assert a read-back that no longer exists). The fix-order row says so and no longer claims they stay green. |
| 8 | Guard (c) — `guard.ai_auto_purge_failed` "already exists and now becomes reachable" — is a no-op: already reachable, already recipe'd, already driven | **Accepted** | Verified against `security_ai_guard_emission_matrix.spec.ts:783` and `behavior_ai_compliance_service.spec.ts:329-338`. Guard (c) is DELETED from D9-I1's guard list rather than reworded. Deleting an empty guard is the point; keeping it would have been the promise without the evidence. |
| 9 | The 55-site blast radius of a required option: `new AiIdempotencyService(` → 55 hits in 34 files, each becoming a fresh Map-backed double with the R13 property the analysis condemns | **Accepted** | Re-ran: **55 hits in 35 files**; `AiIdempotencyStore` appears 50 times in the package. Two changes. (a) No new constructor option at all — the widening is on the store INTERFACE. (b) The 55 sites are collapsed onto ONE double before the seam changes: `packages/ai/tests/helpers/idempotency_store_double.ts`, plus a source scan `check-ai-idempotency-store-doubles` forbidding an `AiIdempotencyStore` object literal anywhere in `packages/ai/tests` outside that file. This is now fix-order row 2 and is the only reason the seam change is a one-file edit. |
| 10 | D9-I2's code-space spec lands on `remainingLifetimeMs` (`idempotency.ts:84`, `:99`), which constructs `tool_action_unavailable` from inside this module — forcing the author to bless a mis-name in writing or go red on a line the invariant never mentions | **Rebutted** | It is not a mis-name. `grep -rn "notAfter" packages/ai/src packages/ai/providers` → 6 hits, of which the only production PRODUCER of a `{notAfter}` lifetime is `ai_extract_controller.ts:1447` (`notAfter: minted.expiresAt`) — the review-hold mint. So `remainingLifetimeMs` runs only on the confirmation path, and neither of its two throws is a dead Redis: one is an expired capability ("the confirmation expired before it could be issued", `:87`), the other a backwards wall clock (`:98-102`). `idempotency_store_unavailable`'s own written reason (`ai_exception.ts:34-38`) is that it is the store rail. **Design change it forces**: the code-space spec's literal declares `tool_action_unavailable` with that reason, and it is paired with a NEW scan `check-ai-notafter-single-producer` pinning `notAfter:` to exactly one production construction site — so the reason stops being a sentence and becomes falsifiable the day a second producer appears. |
| 11 | (MISSED 2) The same `tool_action_unavailable` construction, filed as a defect no framing raised and no invariant addresses | **Rebutted** | Same evidence as row 10. It is addressed, not ignored: it is a declared member of the closed set with a reason, and the reason is guarded. And it is load-bearing for row 22 below — `check-ai-notafter-single-producer` is precisely the guard that makes the first design's D9-I5 (routing `appendSemanticIndex` through `remainingLifetimeMs`) a build failure rather than something a reviewer had to catch. |
| 12 | D9-I2 is wholly contingent on D9-I1's durable writer, so "Fully covered" for `:1099` inherits that contingency | **Accepted** | Still contingent, and the fix-order row is kept. What changed is that the thing it is contingent on is now a widening of the existing seam rather than a second store, so the contingency no longer carries the split-brain risk that made the inheritance fatal. |
| 13 | "`operationMac` is refactored onto the same helper — the change there is a rename" is false: its canonical array is `[string, string\|null, number, [string,string][], string\|null, string\|null, string[], string\|null]`, none of it assignable to `readonly (string \| null)[]` | **Accepted** | Verified at `idempotency.ts:389-398`. Widening to `readonly unknown[]` (the reviewer's own suggestion) is rejected as too loose — `JSON.stringify` turns an array `undefined` into `null` and drops a function, so `unknown[]` reopens a boundary hazard on a new segment. The parameter is `readonly AiMacSegment[]` where `type AiMacSegment = string \| number \| null \| readonly AiMacSegment[]`, which types `operationMac`'s array EXACTLY after the `?? null` / `Number(...)` normalisation already in the code, and forbids `undefined`, objects and symbols. The write-up now says plainly that this is a signature decision, not a rename. |
| 14 | D9-I3's statement ("`entryKey` contains no template literal", with a scan) and its own fix-order row (a dual-address hold read, which needs the old joiner alive) are mutually exclusive in the transition release | **Accepted** | The statement is narrowed to what is actually true and enforceable: **`entryKey` — the sole minter of a CURRENT address — contains no ad-hoc joiner**, and the scan targets `entryKey`'s body, not the module. The transition reader is a separately named, single-caller `legacyEntryKeyV1`, listed under Known-uncaught with a deletion ticket, so the contradiction is resolved by admitting a second minter exists for one release rather than by a guard that quietly permits it. |
| 15 | D9-I3's "Why the pattern becomes inexpressible" delivers a property spec, not a type | **Accepted** | The section is retitled honestly and the catalogue construct is named for what it is: **a sole constructor plus a source scan**, precedent `aiMessage()` + `check-ai-invariant-14.mjs`. It is not a compile-time forcing function and no longer claims to be. |
| 16 | The brand is leaky by one exported constructor: `derivedIdempotencyKey(mac)` takes an arbitrary `string`, so `headerKey: derivedIdempotencyKey(ctx.request.header('idempotency-key')!)` inside a `domain:'client'` literal restores the bug and typechecks | **Accepted** | Control: `grep -rn "derivedIdempotencyKey" packages/ai` → 0 hits, confirming it was a proposed construct, not shipped. It is deleted from the design. The brand moves from the KEY to the CARRIER: `AiIdempotencyScope` itself is branded and mintable only by `clientScope` / `holdScope` / `semanticScope`. A scope literal does not compile anywhere, so there is no field left to fill with a laundered key. |
| 17 | `semanticCacheScope` (`semantic_cache.ts:141-152`) builds a scope literal with `headerKey: options.operationMac` and is named nowhere in the mechanism | **Accepted** | Verified (`semantic_cache.ts:146`, `domain: 'semantic'`). It becomes `semanticScope(...)`. The carrier brand reaches it because the brand is on the thing that travels. |
| 18 | The two inline `hold` scope literals at `ai_extract_controller.ts:1331` and `:1525` are the same story | **Accepted** | Verified — `grep -rn "domain: '" packages/ai/src` returns exactly five literals (`ai_chat_controller.ts:383`, `ai_extract_controller.ts:1331`, `:1525`, `:1812`, `semantic_cache.ts:146`), which is the complete list the three constructors must cover, and it is now in the mechanism. |
| 19 | "The container's TTL is derived from its rows" is arithmetically a no-op: `max(notAfter)` is always the just-prepended row's `now + resolveSemanticCacheTtlMs(...)` | **Accepted** | Correct. That half of the statement is DELETED, not reworded. The container keeps a `ttlMs`; what changes is that no call site supplies it and no call site supplies a row's expiry either. |
| 20 | The row's `notAfter` computed at the call site from a value the caller picks is R12 — the right pattern installed at a call site instead of at the seam that owns it | **Accepted** | This is the finding that reshaped D9-I5. The two calls at `ai_chat_controller.ts:1114-1133` (`save(sharedScope, …, {ttlMs})` then `appendSemanticIndex(…, {ttlMs, maxEntries})`, with `resolveSemanticCacheTtlMs(ai?.semanticCache)` evaluated TWICE) collapse into one `rememberShareable(sharedScope, entry, draft, { ttlMs, maxEntries })`. One number, one clock read, both inside the seam. |
| 21 | The mutant is not runnable: "an injected clock advancing 60 s per append" does not exist — `resolveEntryLifetimeMs` calls `Date.now()` directly at `:110` and the options carry no clock seam | **Accepted** | Verified at `idempotency.ts:110`. `AiIdempotencyServiceOptions.now?: () => number` is added and `resolveEntryLifetimeMs` is retyped to take it, so the module has ONE clock. Without this the spec is a fiction; with it the mutant is drivable in a unit harness. |
| 22 | Moving `appendSemanticIndex` from `{ttlMs}` to `{notAfter}` makes it throwable on a backwards clock step, out of a call the module documents as best-effort (`:851-853`) and which is `await`ed unguarded at `ai_chat_controller.ts:1123` after the SSE stream has ended | **Accepted, and it is the sharpest finding in the review** | Verified: `#writeEntry` resolves the lifetime before the try (`:1041`) and `remainingLifetimeMs` throws typed on `remaining <= 0` and on `remaining > AI_MAX_RESIDUAL_TTL_MS`. `rememberShareable` therefore writes the container under a plain `{ttlMs}` and stamps each row's `notAfter` arithmetically; `remainingLifetimeMs` gains NO new caller, which is what `check-ai-notafter-single-producer` (row 10) now enforces at build time. |
| 23 | `AI_BATCH_ABORTED_METRIC` is placed at "constants.ts:658-662", but :658 and :659 are the two existing constants | **Accepted** | Verified: `:658` is `AI_BATCH_COMPLETED_METRIC`, `:659` is `AI_BATCH_FAILED_METRIC`. The anchor is corrected to `constants.ts:660`. |
| 24 | `AiMetricEmitter = (t,n,v) => void` still accepts an async function, so a new wiring site can write `emitMetric: (t,n,v) => metrics.emitMetric(t,n,v)` and typecheck; the only defence is a scan keyed on the literal `metrics.emitMetric(`, defeated by a rename | **Accepted** | This is D9-N2 turned back on the fix and the scan is the wrong tool. `AiMetricEmitter` becomes a **branded function type** over a non-exported `unique symbol`, minted only by `bridgeAiMetrics`. A bare arrow is no longer assignable to `AiBatchJobDeps.emitMetric` at any site, whatever anything is named. The name-keyed scan is deleted. |
| 25 | The mutant spec re-invents `settleRejectionBookkeeping()`, which already ships thirty lines from this domain's fault tier | **Accepted** | Verified at `client_disconnect_mid_tool_execution.spec.ts:108-110` (5 × `setImmediate` then a 20 ms timer) with the written reason at `:107`. It is a private function in one spec, so it is promoted to `packages/ai/tests/helpers/settle_rejection_bookkeeping.ts` and both call sites import it. |
| 26 | The anti-inert spec is itself inert: "settles two microtask turns" is strictly weaker than the `setImmediate` loop this repo has already written a post-mortem about | **Accepted** | `resilience_companion_tick_never_escapes.spec.ts:96-104` says it in the file: "A `setImmediate` loop is the wrong tool and it fails silently … The first version of this file did exactly that and let a mutant through." The spec now calls the promoted helper. This is the finding that would have shipped a green anti-inert spec. |
| 27 | Site counts understated: `aiMetricSink` is called at 11 places in `ai_provider.ts`, and `bridgeAiMetrics\|aiMetricSink` is 24 hits, not "nine container factories" / 20 | **Accepted** | Carried as filed. The count matters because the brand's blast radius is the number of sites that must obtain their emitter from the minter, and understating it understated the change. |
| 28 | `bridgeAiMetrics` is generic `<TReturn>`; making it total collapses the generic at all six construction sites, which "additive at the type level" glosses over | **Accepted** | Verified at `ai_metric_counters.ts:364-366`. The line is retracted. `AiBatchJobDeps.emitMetric` / `AiIngestionJobDeps.emitMetric` are in the public golden (`ai.jobs.api.md:28`, `:78`) and `bridgeAiMetrics` is NOT (`grep bridgeAiMetrics packages/ai/etc/*.api.md` → 0), so branding the field is **breaking** for a host that hand-builds a deps object, and the minter must be exported from `/jobs` alongside it. Stated as breaking, with the cost named. |
| 29 | The D9-I8 mutant can never go green: `countOf(1.5)` returns `1.5`, so a spec asserting `Number.isInteger(n)` is red before, after and under the mutant — and the obvious repair is forbidden by this invariant's own "Already ships: the predicate is right" row | **Accepted** | Verified at `ingestion_queue.ts:298-300` (`Number.isFinite(value) && value >= 0`). The two halves did contradict. The already-ships row is **retracted**: `countOf` is tightened to `Number.isInteger(value) && value >= 0`, which is safe because the only in-repo writer is `summarizeBatch`'s `total: items.length` and the three item counts, all integers. Tightening lands one commit BEFORE the branding, so the brand never certifies a predicate that admits `1.5`. |
| 30 | Branding `readBatch`'s per-item `index` through `countOf` destroys a deliberate sentinel: `:284` reads `index: … : -1`, and a non-negative count turns a corrupt item into item 0, colliding with a real item 0 | **Accepted** | Verified at `ingestion_queue.ts:282`. `index` is removed from the branded set. `BatchItemReport.index` becomes `ReportedCount \| null` and the reader substitutes `null`, not `-1` and not `0` — an unidentifiable item now says so instead of impersonating one, which is the same argument `readProgress`'s all-or-nothing docblock makes. The response contract moves; that is named under Additive-or-breaking. |
| 31 | `BatchProgress` has three unlisted mint sites: declared at `batch_offload.ts:272`, constructed at `ai_batch_job.ts:309` (`progressOf`, arithmetic) and spread at `jobs/index.ts:122` | **Accepted** | Verified — `grep -rn "BatchProgress\|progressOf" packages/ai/src` returns exactly those plus the reader. All three are named in the mechanism; `progressOf` mints through `countOf` and `jobs/index.ts:122`'s `{ ...progress }` spread is read-compatible because `ReportedCount` is assignable to `number`. |
| 32 | (MISSED 1) There is no invariant about cross-store readability — no statement says "an entry written by one method is addressable by the method that reads it", which is the property the mechanism broke twice | **Accepted** | It is now the first clause of D9-I1's statement and carries its own mechanism (one seam, one namespace factory, a source scan pinning `cacheFor(` to a single argument position) and its own regression guard (`security_ai_purge_completeness_real_stores.spec.ts`, the save→bump→lookup round trip against real stores). |
| 33 | (MISSED 5) Control-grep counts do not reproduce on ten rows; every symbol and every absence claim does | **Accepted** | Re-ran the ones that change a conclusion. `AiProvider(app).register` in tests: **8**, not 1 (row 4 — this one changed a conclusion). `new AiIdempotencyService(`: **55 in 35 files** (row 9). `idempotency_store_unavailable` in `packages/ai/src`: **12**. `AiEntryLifetime\|remainingLifetimeMs` in `idempotency.ts`: **8**. `notAfter` in `packages/ai/src` + `providers`: **6**. Every count in this document was re-run at `e861abd`; where I quote a number I ran the command. |

## Invariants

### D9-I1: One store, one keyspace, one envelope — and the shared tier is a three-member verdict the seam itself returns, not a throw the wired cache cannot produce

- **Statement**: Every value this service reads or writes goes to the SAME store instance,
  the same `cacheFor(tenant)` namespace and the same key, whatever the caller's durability
  needs. `AiIdempotencyStore` gains two methods beside the two it has — `setShared` returning
  `AiSharedWrite = {tier:'shared'} | {tier:'local-only';reason} | {tier:'unknown';reason}` and
  `getShared` returning `AiSharedRead = {tier:'shared'; value: string|null} | {tier:'unreachable';reason}`
  — and a fail-closed caller reaches those. `bumpEpoch` has no read-back: it writes through
  `setShared` and refuses on anything but `'shared'`. `#currentEpoch` selects its read method
  from `Record<FailurePolicy, StoreRead>`, so `'0'` (never bumped) is reachable only from a
  CONFIRMED shared-tier `value: null`.
- **Altitude argument**: this is still cluster 10's "one seam change replaces four patches", but
  the seam is the one that already exists rather than a second one beside it. Two pack locations
  collapse here (`idempotency.ts:514`, `:1096` — the latter filed twice, as #61 and #65) plus
  D3's #22. It replaces: a boolean widening of `set` (which detects nothing — `CacheStack.set`
  returns `true` at `build/index.js:1568` regardless of `l2Success` computed at `:1562`); a
  read-back retry in `bumpEpoch`; a `suppressL2Errors` flag sprinkled at two call sites; and a
  per-caller "did it really land" check in `saveDurable`. Same root as D5-I5 ("a seam that can
  fail to answer returns a three-member verdict") and D6-I2, applied to a *store*. The review's
  own missed invariant — "an entry written by one method is addressable by the method that reads
  it" — is the first clause above, and it is what makes the one-store form mandatory rather than
  merely tidier.
- **Mechanism** (**a field required at construction**, plus `Record<(typeof CLOSED_ARRAY)[number], V>`, plus **a source scan in `npm run check`**):
  - `packages/ai/src/gateway/idempotency.ts` — `AiIdempotencyStore` grows `getShared` and
    `setShared` as REQUIRED members. A store built without a deliberate shared-tier answer does
    not compile, at all 50 mentions and 55 construction sites. That is the same trade
    `AiIdempotencyScope.domain` made and the file states the doctrine at `:302-306`.
  - `const AI_SHARED_WRITE_TIERS = ['shared','local-only','unknown'] as const` and
    `const AI_SHARED_READ_TIERS = ['shared','unreachable'] as const`, with the consumption sites
    reading `Record<(typeof AI_SHARED_WRITE_TIERS)[number], WriteDecision>` and
    `Record<(typeof AI_SHARED_READ_TIERS)[number], ReadDecision>`. Keyed on the closed `as const`
    twin, never on the published union — the `AiRouteCriterion` trap. A fourth tier is a compile
    error at the map.
  - `#writeEntry` keeps its single-writer role and selects the store method from
    `Record<FailurePolicy, StoreWrite>`; `#read` and `#currentEpoch` do the same for reads. I
    verified `FailurePolicy` is closed (`packages/core/src/types/config.ts:341`,
    `'fail-open' | 'fail-closed'`, no `(string & {})`), so this Record is total. `fail-open` ⇒
    `set`/`get`, unchanged best-effort behaviour. `fail-closed` ⇒ `setShared`/`getShared`.
  - `bumpEpoch` writes with `setShared` and DELETES `const confirmed = await this.#store.get(...)`
    at `:1096`. The read-back existed only because the write could not report; it is not
    repairable, because bentocache exposes no L1-bypassing read (there is no `skipL1Read` option
    in `bentocache/build/bento_cache-*.d.ts`), so keeping it would keep a verification that
    constructs its own answer.
  - `packages/ai/providers/ai_provider.ts:230-248` — the adapter stops being an anonymous object
    literal and becomes `bentoIdempotencyStore(namespaceFor)` in
    `packages/ai/providers/idempotency_store.ts`; the factory passes `cacheFor`. `setShared` is
    `namespaceFor(t).set({key, value, ttl, suppressL2Errors: false})` in a try, mapping
    `E_L2_CACHE_ERROR` to `{tier:'local-only'}` and any other rejection to `{tier:'unknown'}`;
    `getShared` is the same with `suppressL2Errors: false`, mapping a rejection to
    `{tier:'unreachable'}` and `undefined` to `{tier:'shared', value: null}`.
  - **The reason the first design rejected this path is false on this repo's stack, and I checked
    rather than inherited it.** `L2Cache`'s circuit breaker is constructed only when
    `options.l2CircuitBreakerDuration` is truthy (`build/index.js:1332`); it resolves through
    `resolveTtl(this.#options.l2CircuitBreakerDuration, null)` (`:1757`), and
    `buildCacheStack` (`packages/core/src/utils/cache.ts:43-51`) sets no such option. So the
    "returns the fallback before the try" early return at `:1343-1345` is unreachable here, and
    `#tryCacheOperation` with `suppressL2Errors: false` reaches `throw new errors.E_L2_CACHE_ERROR(err)`
    at `:1355`. `suppressL2Errors` is public and typed (`SetCommonOptions` at
    `bento_cache-KhHDdh3u.d.ts:870`) and is threaded by `Cache.get`/`Cache.set` through
    `defaultOptions.cloneWith(rawOptions)` (`build/index.js:551`). If a host pins a bentocache
    that sets `l2CircuitBreakerDuration`, `'unknown'` is the honest answer and the seam has a
    member for it — which is the point of a three-member verdict rather than a boolean.
- **Why the pattern becomes inexpressible**: an `AiIdempotencyStore` without `setShared` is a
  compile error at every construction site, so "we have no way to tell" cannot be a store shape
  any more. `await this.#store.setShared(...)` evaluates to `AiSharedWrite`, and the fail-closed
  arm consumes it through a total `Record` over the closed tier array — so today's bug (a
  fail-closed write whose only failure detector is a throw) has no expression: there is nothing
  to throw and nothing that resolves to "landed" without saying which tier. `bumpEpoch` cannot
  construct "the purge rotated" without a `'shared'` verdict, and there is no read-back left to
  satisfy out of L1. Two honest limits, both named rather than buried. **Honest weak mechanism**:
  the adapter is hand-written, so a future adapter could return `{tier:'shared'}` unconditionally
  — what that buys is that the lie now lives in ONE extracted, spec-reachable function instead of
  in eleven call sites, and the fault-injection mutant below runs the real one. And every member
  of `AiSharedWrite` is a truthy object, so `if (await store.setShared(...))` is silently
  always-true (the boolean-widening trap, one costume over); the answer is that `.setShared(` is
  scanned to appear only inside `#writeEntry` and `bumpEpoch`, and both consume through the
  `Record`.
- **Fail posture**: fail-closed. `'local-only'`, `'unknown'` and `'unreachable'` all raise
  `idempotency_store_unavailable` (503, retryable). The argument is already written at
  `idempotency.ts:894-911`: there is no useful degraded mode for "we told the client to come back
  for something we did not keep". A single-pod deployment now gets a 503 whenever Redis blips
  where today it gets a working hold; the house rule for a relaxed fail-closed default is a paired
  `acknowledge<X>` plus a doctor check, so the hatch would be `ai.acknowledgeSinglePodIdempotency`
  plus an `ai:doctor` check. Open decision, unchanged.
- **Mutant test**: POSITIVE — plant, in `bentoIdempotencyStore`, `async setShared(...) { await ns.set({key,value,ttl}); return { tier: 'shared' } }` (today's adapter wearing the new type).
  New fault-injection spec
  `@integration/fault_injection/idempotency_shared_tier_is_not_the_local_one.spec.ts`, gated on
  `REQUIRE_FAULT_INFRA`: build a private stack with
  `buildCacheStack({ connection: { host: '127.0.0.1', port: <closed> } })` — exported from core's
  `/services` barrel, a fresh instance that never touches the `_cache` singleton — hand
  `(t) => stack.namespace(\`tenant:${t}\`)` to `bentoIdempotencyStore`, construct
  `AiIdempotencyService` over it, and assert `bumpEpoch` REJECTS with
  `aiCode === 'idempotency_store_unavailable'` and `saveDurable` REJECTS. The fault enters BELOW
  `RemoteCache#tryCacheOperation`, which is the whole of D9-N1. Red under the mutant, red today.
  REGRESSION — `security_ai_purge_completeness_real_stores.spec.ts` (save at `:255`, purge at
  `:311`, `lookup` null at `:329-332`) must stay GREEN: it is the round trip a store split
  breaks, and it runs against real Redis through the container-built service.
  NULL MUTANT — rename the local `ns` to `cache` throughout `idempotency_store.ts`, reflow
  `setShared`'s try/catch across three lines, and add the comment
  `// never resolve 'shared' without the L2 ack`. All three guards must stay silent; the scan
  strips comments the way `check-ai-invariant-14.mjs` does.
- **Guard**: (a) the fault-injection spec above; (b) `security_ai_purge_completeness_real_stores.spec.ts`
  as the writer/reader-pairing regression guard, named in the runbook recipe; (c) a source scan
  `check-ai-idempotency-one-namespace` asserting `cacheFor(` appears in `ai_provider.ts` only as
  the sole argument to `bentoIdempotencyStore(`, and that `.setShared(` / `.getShared(` appear in
  `idempotency.ts` only inside `#writeEntry`, `#read`, `#currentEpoch` and `bumpEpoch`.
  `guard.ai_auto_purge_failed` is NOT listed: it is already reachable, already recipe'd at
  `security_ai_guard_emission_matrix.spec.ts:783` and already driven at
  `behavior_ai_compliance_service.spec.ts:329-338`, so claiming it would be a guard that guards
  nothing new.
- **Additive or breaking**: additive behind the public surface — `AiIdempotencyStore`,
  `AiIdempotencyServiceOptions`, `AiIdempotencyService` and `AiIdempotencyScope` appear in no
  `packages/ai/etc/*.api.md` and are not re-exported from `packages/ai/src/index.ts` (only
  `AiOperationName` is, at `:136`). Breaking to 55 in-repo construction sites, deliberately —
  which is why the shared double lands first (fix-order row 2).
- **Closes**: packages/ai/src/gateway/idempotency.ts:514, packages/ai/src/gateway/idempotency.ts:1096

### D9-I2: One writer into the idempotency keyspace, and one closed set of codes out of it, each member naming the rail it belongs to

- **Statement**: `bumpEpoch` writes through `#writeEntry`, the same private writer every other
  value goes through. `#writeEntry` takes a discriminated subject, so there is no argument with
  which any caller can set an epoch TTL. No `AIException` constructed in `idempotency.ts` names a
  code outside a literal declared in an architectural spec with a one-line reason per member;
  `provider_unavailable` is not in it.
- **Altitude argument**: `#writeEntry`'s docblock (`:1002-1004`) asserts it is "the only place a
  VALUE is written into this keyspace, under either policy, and therefore the only place the
  retention bound has to be remembered" — and `bumpEpoch` writes `EPOCH_KEY` beside it with a
  bare `await this.#store.set(...)` at `:1095`. That one omission is the whole of location `:1099`
  and more: the epoch write gets no resilience seam, no AI-code mapping (a raw `Error` escapes —
  `security_idempotency_epoch_readback.spec.ts:52` PINS that with `assert.rejects(..., /redis down/)`,
  so `AiComplianceService.#step` records a failed erasure step with `aiCode === undefined`), and
  its lifetime is an inline `Math.max(24 * 60 * 60 * 1000, this.#ttlMs * 10)` at `:1093` — a
  hardwired duration and a hardwired multiplier the house rules forbid. One invariant closes the
  mis-named code, the un-mapped outage and the hardwired pair.
- **Mechanism** (**a field required at construction** for the writer's subject, plus **a source scan in `npm run check`** for the code space):
  - `#writeEntry`'s lifetime-plus-policy pair becomes a discriminated subject:
    `{ kind: 'content'; lifetime: AiEntryLifetime }` (to which `assertResidualBound` applies) and
    `{ kind: 'epoch' }` carrying no lifetime at all. The epoch's exemption from the residual
    bound becomes a named member of a union rather than a call nobody made, and the epoch's TTL
    cannot be passed in.
  - `AI_IDEMPOTENCY_EPOCH_TTL_FLOOR_MS` and `AI_IDEMPOTENCY_EPOCH_TTL_MULTIPLE` land in
    `packages/ai/src/constants.ts` beside `AI_MAX_RESIDUAL_TTL_MS` (`:999`), and the epoch
    lifetime is derived from them inside `#writeEntry`'s `'epoch'` arm.
  - The refusal code is `idempotency_store_unavailable` (`ai_exception.ts:34-38`, whose written
    reason is "Its own rail, deliberately not merged with `tool_action_unavailable`: that one is
    the action ledger, and an operator chasing a dead Redis should not be sent to look at the
    ledger"). `provider_unavailable` disappears from this file.
  - `tests/@architecture/contracts/ai_idempotency_code_space_closed.spec.ts` parses
    `idempotency.ts` for every `new AIException('<code>'` and asserts the set equals a literal in
    the spec, one reason per member. The declared set is `invalid_request`,
    `idempotency_key_reused`, `idempotency_store_unavailable`, `held_answer_too_large` and
    `tool_action_unavailable`. The last is declared, not blessed: its reason is that
    `remainingLifetimeMs` runs only on the review-hold path, whose sole producer of a
    `{notAfter}` lifetime is `ai_extract_controller.ts:1447`, and neither of its throws is a store
    outage. That reason is guarded, not asserted: `check-ai-notafter-single-producer` fails the
    build if `notAfter:` appears at more than one production construction site.
- **Why the pattern becomes inexpressible**: writing `provider_unavailable` back at `:1101` is red
  on the next `npm run test`. Passing an epoch TTL is a compile error, because the `'epoch'` member
  has no lifetime field. Giving `remainingLifetimeMs` a second caller is red in `npm run check`.
  **Honest weak mechanism**: the code-space half is a source scan over ONE file, so it constrains
  this module and nothing else. What it buys is that this file's failure vocabulary stops being a
  habit — it is the same shape as `ai_operation_descriptor_total.spec.ts`, which this file already
  relies on and cites at `:320-326`.
- **Fail posture**: fail-closed, unchanged in behaviour; what changes is that the failure is now
  attributable. The one durable machine-readable fact about a failed erasure step stops naming
  the model vendor.
- **Mutant test**: POSITIVE (1) change the code back to `provider_unavailable` at `:1101` — the
  code-space spec goes red. (2) Make `setShared` return `{tier:'unknown'}` and assert
  `AiComplianceService.purgeTenant` records
  `{ step: 'epoch', status: 'failed', code: 'idempotency_store_unavailable' }`;
  `behavior_ai_compliance_service.spec.ts` is the harness, and today it records `undefined` for
  the outage arm, so that assertion is red today. (3) Add
  `{ notAfter: Date.now() + 1000 }` at a second call site in `semantic_cache.ts` —
  `check-ai-notafter-single-producer` goes red.
  NULL MUTANT — rename `epochTtl` to `epochLifetimeMs`, reflow the `#writeEntry` call across four
  lines, and add the comment `// never construct provider_unavailable here`. All three guards
  stay silent (the scan strips comments and string literals before matching
  `new AIException('`).
- **Guard**: `ai_idempotency_code_space_closed.spec.ts` (new architectural contract spec);
  `check-ai-notafter-single-producer.mjs` (new, in `npm run check`); plus a clause in the same
  scan asserting no numeric duration literal appears inside `bumpEpoch`.
- **Additive or breaking**: additive. Both codes are already 503 and retryable
  (`ai_exception.ts:34-38`, `:151-155`); `PROVIDER_HEALTH_CODES` (`provider_circuit.ts:206-209`)
  contains `provider_unavailable` but `providerHealthCode` is consulted only on egress paths and
  `bumpEpoch` is never called through the circuit, so no breaker behaviour moves.
- **Closes**: packages/ai/src/gateway/idempotency.ts:1099

### D9-I3: A MAC preimage is produced by one JSON-safe positional encoder; `entryKey`, the sole minter of a current address, contains no ad-hoc joiner

- **Statement**: `entryKey` and `operationMac` both build their preimage through a module-private
  `macPreimage(parts: readonly AiMacSegment[]): string`. `entryKey`'s body contains no template
  literal and no `+` concatenation. Injectivity is a property of the encoder and of a property
  spec over a hostile corpus, not a sentence in a docblock.
- **Altitude argument**: four confirmed framings (#25, #55, #63, #69) landed on this one line and
  every panel lens converged on the same corrected statement: the collision needs the HOST's
  `resolvePrincipal` to return a newline-bearing value, a client-supplied `sessionId` alone cannot
  do it (because `headerKey` is newline-free by `PRINTABLE_KEY`, `:164`, which fixes the final
  boundary), and both callers must present the same `Idempotency-Key`. What is UNCONDITIONALLY
  true is that the docblock at `:569-574` discharges the delimiter-injection obligation with an
  enumeration that misdescribes `principal` ("the principal is a hash" — it is `String(raw)` off
  the host hook, `ai_chat_controller.ts:2059-2065`, while `hashAuditPrincipal` is computed at
  `:361` and used only for the audit row) and omits `sessionId`, the one segment a client writes,
  validated only for type and 1..200 length at `:2127-2133`. One encoder replaces: a newline
  rejection on `sessionId`, a newline rejection on the resolved principal, a boot-time contract
  note on `config.ai.resolvePrincipal`, and a docblock correction. **R12 at its purest: the
  correct and the incorrect version of one control, in one file, twelve methods apart.**
- **Mechanism** (**a sole constructor plus a source scan**; precedent `aiMessage()` + `check-ai-invariant-14.mjs`):
  - `type AiMacSegment = string | number | null | readonly AiMacSegment[]` and a module-private
    `macPreimage(parts: readonly AiMacSegment[]): string` returning `JSON.stringify(parts)`.
    **This is a signature decision, not a rename** — the review is right that `operationMac`'s
    canonical array (`:389-398`) is `[string, string|null, number, [string,string][], string|null,
    string|null, string[], string|null]` and would not fit `readonly (string|null)[]`.
    `readonly unknown[]` is rejected as the widening: `JSON.stringify` renders an array
    `undefined` as `null` and drops a function, so `unknown[]` reopens a boundary hazard the day
    someone appends an optional field. `AiMacSegment` types `operationMac`'s array exactly after
    the `?? null` and `Number(...)` normalisation already present, and forbids `undefined`,
    objects and symbols.
  - `entryKey` MACs
    `macPreimage([scope.domain, scope.tenantId, scope.principal, scope.sessionId ?? null, scope.headerKey])`.
    `operationMac` is refactored onto the same helper, which is what makes it a SHARED seam rather
    than a second copy.
  - The docblock's four-clause enumeration at `:569-574` is DELETED, not corrected. A promise with
    no mechanism is replaced by a mechanism with no promise to keep. The deployment-event
    paragraph at `:576-593` stays: it is true and it is the fix-order constraint.
  - Deliberately NOT `hashAuditPrincipal`: it is an unkeyed SHA-256 (`audit_seam.ts:372-375`) that
    D6-I7 is already reworking, and routing the entry key through it would couple this domain to
    that one while leaving `sessionId` unencoded.
- **Why this is a build-time construct and not a compile-time one** — stated in these words rather
  than as an inexpressibility claim, because the review is right that the first version delivered
  a property spec dressed as a type: nothing in TypeScript makes `macPreimage` the only preimage
  constructor. What the construct buys is that `JSON.stringify` escapes newlines, quotes and
  backslashes inside every element and emits an unambiguous element boundary, so no value of any
  segment can shift a boundary; a future segment is appended to an array literal and inherits the
  escaping; and the PRIMARY guard is a property spec over a hostile corpus, which stays red for
  any future ad-hoc joiner and not merely for this one.
- **Fail posture**: not a gate. It removes a collision rather than refusing on one, so no new
  refusal and no new failure mode — which is the reason to prefer it over a newline rejection on
  `sessionId`, which would turn a legal 200-char session id into a 400 for hosts in production.
- **Mutant test**: POSITIVE — revert `entryKey`'s body to the template literal at `:598`. New spec
  `security_idempotency_key_preimage_is_injective.spec.ts` asserts that
  `{principal: 'org7\nu42', sessionId: 'S'}` and `{principal: 'org7', sessionId: 'u42\nS'}` (same
  tenant, same domain, same header key) produce DIFFERENT keys, plus a pairwise property over a
  hostile corpus (`\n`, `"`, `\\`, NUL, `","`, `][`) for both `entryKey` and `operationMac`.
  **Red today.** `security_idempotency_key_hmac_scoped.spec.ts:66-78` is NOT that spec: its
  self-declared "ANTI-INERT" case smuggles `'hold\nx'` through `headerKey`, the LAST segment,
  whose boundary was never ambiguous, so it passes with the defect present.
  NULL MUTANT — rename the local `mac` to `digest` in `entryKey`, reflow the `macPreimage([...])`
  argument across five lines, and add the comment
  `// no backtick joiner here, ever`. The scan (which strips comments and matches only inside
  `entryKey`'s body) and the property spec must both stay silent.
- **Guard**: the injectivity property spec above (primary); plus `check-ai-entrykey-no-joiner.mjs`
  asserting `entryKey`'s body contains no backtick template and no `+` on strings (secondary, and
  scoped to that one function so the transition-release `legacyEntryKeyV1` is out of its reach by
  construction rather than by exemption).
- **Additive or breaking**: additive to every type, **breaking to every stored address**. That is
  a deployment event and the file says so at `:576-593`: during a rolling deploy the two binaries
  cannot see each other's entries, which is a cold cache for a `client` entry and a burned paid
  extraction for a `hold` (403 `tool_confirmation_invalid`, "submit the document again"). See the
  fix-order table: this ships read-before-write or behind a drained review window, and NOT in the
  same release as D9-I1.
- **Closes**: packages/ai/src/gateway/idempotency.ts:598

### D9-I4: The SCOPE is the branded carrier — three constructors mint it, a scope literal compiles nowhere, and the `client` constructor validates a present header before any eligibility test

- **Statement**: `AiIdempotencyScope` carries a non-exported `unique symbol` brand and is
  constructible only by `clientScope`, `holdScope` and `semanticScope`, all exported from
  `idempotency.ts`. `clientScope`'s FIRST statement validates a present `Idempotency-Key` —
  unconditionally, before `principal === null || suppressed ⇒ null`.
  `validateIdempotencyKeyHeader` is module-private.
- **Altitude argument**: the function's contract (`:182-186`) is unconditional — "Empty, oversized
  or non-printable keys are a malformed request: emit `guard.ai_idempotency_key` and reject with a
  400" — and NEITHER mirror implements it. Chat gates it on `confirmations.length === 0`
  (`ai_chat_controller.ts:379`); extract returns before validating when `principal === null`
  (`ai_extract_controller.ts:1810`) and its own `x-ai-extract-confirmation` header does not gate
  it at all. Both panel lenses corrected the filed claim the same way: the tool-confirmation skip
  is on the CHAT site, so these are two independent holes and the correct statement is "the
  documented refusal is conditional at both sites". **The review's finding is what fixed the
  mechanism**: branding the KEY leaves `derivedIdempotencyKey(raw)` as a one-line, fully
  type-checking restoration of the bug, and reaches only the `client` domain. Branding the CARRIER
  reaches all five literals — `ai_chat_controller.ts:383`, `ai_extract_controller.ts:1331`,
  `:1525`, `:1812`, `semantic_cache.ts:146` — because the scope is the thing that travels.
- **Mechanism** (**a branded / nominal type over a non-exported `unique symbol`**, on the carrier; idiom copied from `packages/core/src/sdk/brands.ts:23-24` and its single-sanctioned-`as` rule at `:42-49`):
  - `declare const SCOPE_BRAND: unique symbol` (not exported) and
    `export interface AiIdempotencyScope { readonly [SCOPE_BRAND]: 'AiIdempotencyScope'; … }`.
    The five object literals stop compiling.
  - `clientScope({ header, tenantId, principal, sessionId, suppressed }): AiIdempotencyScope | null`
    — mints the validated header FIRST, then applies `principal === null || suppressed ⇒ null`.
    It is the ONLY producer of `domain: 'client'`.
  - `holdScope({ tenantId, principal, effectKey })` and
    `semanticScope({ tenantId, operationMac })` are the only producers of `'hold'` and
    `'semantic'`. Neither takes a client-supplied string.
  - `validateIdempotencyKeyHeader` stops being exported. `derivedIdempotencyKey` is deleted from
    the design: with the carrier branded there is no field to launder a key into.
- **Why the pattern becomes inexpressible**: the ordering bug requires a controller to decide
  WHEN to validate, and after this a controller has nothing to decide — it hands `clientScope` the
  raw header and a boolean. A structurally identical scope literal cannot be forged at a call
  site, because the brand is a non-exported symbol. A third endpoint added later cannot invent a
  third order, because there is no order left to invent. **Honest limit, in the review's own
  terms**: a brand forces a SHAPE, never a BEHAVIOUR. It forces every call site to obtain a scope
  from `clientScope`; it does not force `clientScope` to have validated anything. That is exactly
  what the four-cell spec below is for, and it is the only thing standing there.
- **Fail posture**: fail-closed at both endpoints — 400 `invalid_request` plus one
  `guard.ai_idempotency_key` emission for a present, malformed header, whatever else the request
  looks like. The doctrine is the file's own at `:123-126`. Per the panel, the impact is the guard
  signal and the doctrine, not a security hole: without a principal the header is inert, so
  nothing malformed is cached or replayed; what is lost is the documented 400 and a counter that
  reads zero on the endpoint being probed.
- **Mutant test**: POSITIVE — plant `if (input.principal === null) return null` above the mint
  inside `clientScope`. New spec
  `security_idempotency_header_validated_before_eligibility.spec.ts` drives BOTH controllers (the
  harnesses exist: `behavior_extract_controller.spec.ts`,
  `behavior_chat_controller_preflight_statuses.spec.ts`) with (a) no resolvable principal plus a
  10 KB non-printable header, and (b) a valid principal plus a confirmation header plus a
  non-printable key, asserting a 400 and exactly one `guard.ai_idempotency_key` capture in each of
  the four cells. **Red today in two of four.**
  NULL MUTANT — rename `clientScope`'s parameter `input` to `args`, reflow the destructuring, and
  add the comment `// the mint must precede the principal test`. All four cells stay green and the
  un-export scan stays silent.
- **Guard**: the four-cell spec above; plus the un-export, which is itself the mechanism — it
  forces `security_idempotency_header_tamper_rejected.spec.ts` and the recipe at
  `security_ai_guard_emission_matrix.spec.ts:623-627` off the raw function and onto the entry
  point, closing the R8 hole in the same change. Those two spec rewrites are not optional cleanup;
  they are the reason the guard was green while `/ai/extract` never reached the function. No new
  guard id: `guard.ai_idempotency_key` is registered at `ai_guard_registry.ts:140`
  (control: `grep -n "'guard.ai_idempotency" …` → 2 hits).
- **Additive or breaking**: additive behind the public surface —
  `grep -rn "AiIdempotencyScope\|validateIdempotencyKeyHeader" packages/ai/etc/*.api.md` → 0 hits
  (control: `grep -n emitMetric packages/ai/etc/ai.jobs.api.md` → 2 hits, so the search works).
  Breaking to two in-repo specs and to five construction sites, deliberately.
- **Closes**: packages/ai/src/gateway/idempotency.ts:187

### D9-I5: The shared answer and the row that addresses it are written by ONE call, and a row carries the deadline that call stamped on it

- **Statement**: `rememberShareable(scope, entry, draft, { ttlMs, maxEntries })` writes the shared
  answer and appends the index row in one method, off one `ttlMs` and one clock read.
  `AiSemanticIndexEntry.notAfter` is required and is minted only inside that method; callers hand
  in an `AiSemanticIndexDraft` that has no such field. `parseSemanticIndex` drops rows whose
  `notAfter` has passed. There is no signature anywhere that restarts a row's clock.
- **Altitude argument**: `appendSemanticIndex` reads the whole ring, prepends, slices and writes
  the whole document back under a fresh `options.ttlMs` (`:866-884`), so a row's age is
  `min(maxEntries × inter-arrival, last-append + ttlMs)` — up to ~48 min at the defaults and ~2 h
  at the `MAX_AI_SEMANTIC_CACHE_TTL_MS` ceiling — while the answer it addresses was written ONCE
  under a non-refreshed TTL at `ai_chat_controller.ts:1114-1116`. **The review's two corrections
  reshaped this invariant and both are accepted.** "The container's TTL is derived from its rows"
  is arithmetically a no-op — `max(notAfter)` is always the just-prepended row's
  `now + resolveSemanticCacheTtlMs(...)` — so that clause is deleted. And computing `notAfter` at
  the call site would have been R12 again, the exact root this document confirms four times
  against other code; the call site currently evaluates `resolveSemanticCacheTtlMs(ai?.semanticCache)`
  TWICE, at `:1115` and `:1132`, which is the drift. Collapsing the two calls is what makes the
  two facts one expression *at the seam*. Retention is NOT the defect: `AI_MAX_RESIDUAL_TTL_MS`
  (`constants.ts:999`) is "the longest ANY entry this package writes can outlive a PURGE", the
  purge is the epoch bump, and after `bumpEpoch` appends go to `semanticIndexKey(newEpoch)` while
  the orphaned ring is reaped within `ttlMs`. What breaks is the invariant written at
  `ai_chat_controller.ts:1118-1119` and the hit rate: a dead row at distance 0.01 shadows a live
  one at 0.05 (`nearestNeighbour`, `semantic_cache.ts:311-328`), `#nearReplay` gets
  `cached === null` and pays for an embedding AND the provider, and that depressed `near_hit`
  feeds the documented tuning loop (`docs/guides/satellites/ai.md:766-770`) a number that pushes
  an operator to widen the sharing ceiling to compensate for a bug.
- **Mechanism** (**a field required at construction**, plus a clock seam):
  - `AiSemanticIndexEntry` gains `readonly notAfter: number`, REQUIRED. A new
    `AiSemanticIndexDraft = Omit<AiSemanticIndexEntry, 'notAfter'>` is what a caller may build, so
    no call site can stamp or restart a row's deadline.
  - `rememberShareable` replaces the `save(sharedScope, …, {ttlMs})` +
    `appendSemanticIndex(…, {ttlMs, maxEntries})` pair at `ai_chat_controller.ts:1114-1133`. It
    reads the clock once, computes `notAfter = now() + ttlMs`, writes the answer under `{ttlMs}`
    and the ring under `{ttlMs}` — a plain duration, NOT a deadline. `remainingLifetimeMs` gains
    no caller, which is the review's finding 22 and is enforced by
    `check-ai-notafter-single-producer` from D9-I2.
  - `AiIdempotencyServiceOptions.now?: () => number` (default `Date.now`), threaded into
    `resolveEntryLifetimeMs` (which calls `Date.now()` directly at `:110` today) so the module has
    ONE clock and the mutant below is drivable.
  - `parseSemanticIndex` and the pre-slice filter both drop rows whose `notAfter <= now()`.
    **Honest weak mechanism**: this filter is behaviour, not a type — nothing at the type level
    forces a reader to apply it. What it buys is that a dead row never occupies a ring slot and
    never reaches `nearestNeighbour`, and the mutant spec is what holds it.
  - `AI_SEMANTIC_INDEX_VERSION` bumps, so rows without `notAfter` are a plain miss — the module's
    own versioning rule (`:1160`), affordable because the ring is cold within one `ttlMs`.
- **Why the pattern becomes inexpressible**: there is no `ttlMs` argument on an append (there is
  no append), and a row without `notAfter` is not an `AiSemanticIndexEntry`. Filing a row whose
  deadline differs from the answer's requires a second `ttlMs` parameter on `rememberShareable`,
  which is a visible design act rather than an oversight.
- **Fail posture**: fail-open, unchanged, and deliberately NOT made throwable. This is a cache
  that runs after a response the client already received (`:851-853`) and is `await`ed unguarded
  at `ai_chat_controller.ts:1123` after `#finishSse` has ended the stream, so the one thing the
  mechanism must not do is add a failure mode — which is precisely what routing it through
  `remainingLifetimeMs` would have done.
- **Mutant test**: POSITIVE — revert to a fixed container `ttlMs` and delete the expiry filter.
  New spec `behavior_semantic_index_rows_do_not_outlive_answers.spec.ts` drives 30
  `rememberShareable` calls against the shared Map double with
  `now: () => base + i * 60_000` and `ttlMs = 120_000`, and asserts `readSemanticIndex` returns at
  most 2 rows and none already expired. **Red today (the ring holds 24).** Control:
  `security_semantic_cache_keyspace_separated.spec.ts:133,153` asserts only that the CONFIGURED
  TTL is within `AI_MAX_RESIDUAL_TTL_MS` — a statement about a constant, not about a row's age —
  so it is green with the defect planted and must not be counted as coverage.
  NULL MUTANT — rename the local `next` to `surviving` in `rememberShareable`, reflow the
  `.slice(0, maxEntries)` chain, and add the comment `// rows never outlive their answer`. The
  spec and `check-ai-notafter-single-producer` must both stay silent.
- **Guard**: the spec above; plus extending
  `tests/@architecture/contracts/ai_confirmation_lifetime_relations.spec.ts` (which already pins
  `AI_MAX_RESIDUAL_TTL_MS` relations at `:106-113`) with the row-vs-container relation.
- **Additive or breaking**: additive; `AiSemanticIndexEntry` is internal (used only by
  `idempotency.ts` and `semantic_cache.ts`, absent from every api report). `appendSemanticIndex`
  is removed from the class surface, which is breaking to its in-repo callers and specs — one
  production call site (`ai_chat_controller.ts:1123`) and the specs that drive it.
- **Closes**: packages/ai/src/gateway/idempotency.ts:878

### D9-I6: A run reports its ending from a total map over the endings it can observe, and "we were cancelled" is a member of that vocabulary

- **Statement**: `runAiBatchJob` computes a `BatchRunEnding` discriminated union and emits
  `BATCH_RUN_METRIC[ending.kind]` from a `Record<BatchRunEnding['kind'], string>`. There is no
  nullable whose absence can be read as success.
- **Altitude argument**: `stopped: string | null` (`ai_batch_job.ts:135`) is asked to distinguish
  three run outcomes with two values. The abort arm at `:149-150` reads `deps.signal.aborted` and
  never assigns `stopped`, so a run cancelled mid-flight reaches `:224-228` with `stopped === null`
  and emits `AI_BATCH_COMPLETED_METRIC` having fetched nothing, embedded nothing and stored
  nothing. Same root as D2-I3 and D4-I5. **Panel-honest scope**: the claim's second instance — all
  N items failing with a non-stop code such as `doc_fetch_blocked` — is BY DESIGN and is pinned at
  `behavior_batch_job_partial_failure.spec.ts:203-216` with a written reason ("a batch that walked
  its whole list is a completed batch, whatever the list turned out to hold"). Do not "fix" it.
  The run stays distinguishable through `AI_BATCH_ITEM_SKIPPED_METRIC` (`:158`), the published
  progress (`:159`) and the returned summary; what is wrong is only the RUN-level counter, whose
  constants' own docblock presents them as partitioning outcomes.
- **Mechanism** (`Record<(typeof CLOSED_ARRAY)[number], V>`, plus a named constant and its binding):
  - `const BATCH_RUN_ENDINGS = ['walked','stopped','cancelled'] as const` and
    `type BatchRunEnding = { kind: 'walked' } | { kind: 'stopped'; code: string } | { kind: 'cancelled' }`,
    with `const BATCH_RUN_METRIC: Record<(typeof BATCH_RUN_ENDINGS)[number], string>` mapping them
    to `AI_BATCH_COMPLETED_METRIC`, `AI_BATCH_FAILED_METRIC` and `AI_BATCH_ABORTED_METRIC`. Keyed
    on the closed `as const` twin, not on the union, so the Record and the vocabulary cannot drift.
    The skip arm's `const reason = stopped ?? 'request_aborted'` becomes a total map over the
    ending, so "why this item was skipped" and "how the run ended" stop being two readings of one
    nullable.
  - `AI_BATCH_ABORTED_METRIC = 'ai_batch_job_aborted'` at `packages/ai/src/constants.ts:660`
    (the anchor is corrected: `:658` and `:659` are the two existing constants), **and** a binding
    in `FAMILY_BINDINGS` (`ai_metric_counters.ts:274`) as
    `{ family: 'ai_ingestion_total', labels: { outcome: 'batch_aborted' } }`. Without the binding,
    `countAiMetric` returns early on an unmapped name (`:340-342`) and the new counter is inert on
    the fleet rail.
- **Why the pattern becomes inexpressible**: `Record<(typeof BATCH_RUN_ENDINGS)[number], string>`
  is exhaustive, so a fourth ending is a compile error at the map, and there is no `switch` with a
  `default:` arm to absorb it. The arm that observes `deps.signal.aborted` must produce an ending
  value to reach the next statement; there is no `null` left to fall through as "clean". Honest:
  it does not stop someone writing `{ kind: 'walked' }` in the abort arm — that is what the mutant
  is for.
- **Fail posture**: not a gate; an observability partition. The argument is the constants' own
  contract: `completed + failed + skipped` partitions a finished batch's items, and the run-level
  pair must likewise partition run outcomes.
- **Mutant test**: POSITIVE — plant `{ kind: 'walked' }` in the abort arm. New spec
  `behavior_batch_job_cancelled_run_is_not_completed.spec.ts` drives `runAiBatchJob` with a
  `deps.signal` aborted **after item 1 of 3** and asserts `ai_batch_job_aborted` is present,
  `ai_batch_job_completed` is ABSENT, and `ai_batch_item_skipped` fired twice. **Red today.** The
  spec MUST abort mid-run: `TenantLivenessWatcher.acquire` mints a fresh `AbortController` on
  every call (`tenant_liveness_watcher.ts:72-81`) and only `revoke()` aborts it (`:94-103`), so a
  pre-aborted signal is a scenario production cannot reach.
  NULL MUTANT — rename the local `ending` to `runEnding`, reorder the three members of
  `BatchRunEnding` in the type declaration, and add the comment
  `// 'walked' is never the abort arm's answer`. Both the spec and
  `ai_metric_constants_bound_to_a_family.spec.ts` stay silent.
- **Guard**: the spec above; plus a new architectural spec
  `ai_metric_constants_bound_to_a_family.spec.ts` asserting every `AI_*_METRIC` constant in
  `constants.ts` is a key of `FAMILY_BINDINGS` or listed in the spec's allowlist with a written
  reason (today `ai_memory_undecryptable` and `ai_auto_purge_failures` are the deliberate
  exceptions, already named at `ai_runbook_covers_guards.spec.ts:145-150`). That guard does not
  exist today — control: `grep -rln "FAMILY_BINDINGS" packages/ai/tests scripts` → 0.
- **Additive or breaking**: additive — `BatchRunEnding` is local to the job module; the new metric
  name is a new series, and `ai_runbook_covers_guards.spec.ts:166` will require a runbook entry
  for it, which is the intended cost.
- **Closes**: packages/ai/src/jobs/ai_batch_job.ts:226

### D9-I7: A metric emitter is a branded synchronous function only `bridgeAiMetrics` can mint, so there is no promise at any wiring site to drop

- **Statement**: `AiMetricEmitter` is a branded function type over a non-exported `unique symbol`.
  `bridgeAiMetrics` is its sole minter; it counts on the fleet rail and then swallows the
  backend's outcome itself. `AiBatchJobDeps.emitMetric` and `AiIngestionJobDeps.emitMetric` are
  `AiMetricEmitter`, so `emitMetric: (t, n, v) => metrics.emitMetric(t, n, v)` does not compile at
  any wiring site, whatever anything is named.
- **Altitude argument**: `bridgeAiMetrics` is deliberately TRANSPARENT (`ai_metric_counters.ts:364-370`)
  and its docblock (`:355-362`) makes discarding the returned promise a REQUIREMENT ON CALLERS:
  "Callers like the streaming spine deliberately write `void Promise.resolve(emit(...)).catch(() => {})`".
  That requirement is honoured at exactly one site (`stream_extension.ts:424-430`) out of the
  package's wirings — `jobs/index.ts:77` and `:121`, `routes/operations/{chat.ts:79, embed.ts:46,
  companion.ts:32}`, and `aiMetricSink` (`ai_provider.ts:1157-1159`), which is itself a bare
  `bridgeAiMetrics` called at **11** places in `ai_provider.ts` (`:205, :289, :304, :368, :399,
  :444, :481, :611, :639, :696, :997`); `grep -rn "bridgeAiMetrics\|aiMetricSink" packages/ai/src
  packages/ai/providers` → **24** hits. R11 (docblock as control) on R12 (the right pattern at a
  consumption site instead of at the seam), plus D9-N2: **`=> void` in TypeScript is not "returns
  nothing", it is "return value ignored"** — the one signature that makes assigning an async
  function legal and dropping its rejection silent. **The review's finding is what killed the
  first mechanism**: a source scan keyed on the literal `metrics.emitMetric(` is defeated by a
  rename, and `=> void` still accepts an async arrow. A brand on the emitter — the value that
  TRAVELS into every deps object — reaches every site a rename cannot escape.
  **Panel-honest scope, and it matters**: through `jobs/index.ts:77` and `:121`, `deps.emitMetric`
  is only ever called with the literal `1` (`ai_ingestion_job.ts:152,:165`;
  `ai_batch_job.ts:110,:158,:212,:217,:224,:262,:265`), so those two sites cannot trip
  `assertMetricValue` on their own. The reachable trigger is `embedding_ingestion_service.ts:437`
  emitting a provider-supplied `result.tokens`, fed by the sink at `ai_provider.ts:444`, and it
  fires on the SYNCHRONOUS `POST /ai/embed` path too. **Fixing `jobs/index.ts` alone fixes nothing
  reachable.**
- **Mechanism** (**a branded / nominal type over a non-exported `unique symbol`**, on the carrier), two halves at two seams:
  1. `packages/ai/src/isthmus/ai_metric_counters.ts` — `declare const EMITTER_BRAND: unique symbol`
     (not exported) and
     `export type AiMetricEmitter = ((tenantId: string, name: string, value: number) => void) & { readonly [EMITTER_BRAND]: 'AiMetricEmitter' }`.
     `bridgeAiMetrics` **loses its `<TReturn>` generic** — the review is right that this collapses
     the generic at every construction site and that "additive at the type level" was wrong — and
     returns an `AiMetricEmitter` whose body is
     `countAiMetric(name, value); try { void Promise.resolve(emit(tenantId, name, value)).catch(() => {}) } catch { /* best-effort */ }`.
     Counting first keeps the fleet number correct when the backend is down, which its own docblock
     already argues for. The transparency paragraph is deleted with its evidence recorded.
  2. The value domain is admitted where it ENTERS, not where it is emitted:
     `packages/ai/src/providers/wire/openai_embeddings.ts:52` reads
     `typeof totalTokens === 'number' && Number.isFinite(totalTokens) ? totalTokens : 0`, which
     admits `12.5` into a counter `assertMetricValue` (`metrics_validation.ts:30-37`) requires to
     be an integer. **This is D5-I1's invariant**, referenced rather than restated. Half 1 alone
     converts a fatal unhandled rejection into a swallowed one — correct, because a telemetry
     write is declared non-load-bearing everywhere in this package — while half 2 is what stops
     the count from being WRONG.
- **Why the pattern becomes inexpressible**: a plain arrow function is not assignable to a branded
  function type, so no wiring site in this package can build its own emitter closure; the only
  route to an `AiMetricEmitter` is `bridgeAiMetrics`, whose body owns the catch. A new service
  wired with `aiMetricSink(metrics)` inherits it and there is no promise anywhere to forget.
  Honest limit, stated plainly: the brand forces a SHAPE, not a BEHAVIOUR — it forces every site
  to obtain its emitter from the minter, and it does not force `bridgeAiMetrics` to keep the
  `.catch()`. That is what the mutant spec below is for.
- **Fail posture**: fail-open, by explicit policy attached to the seam rather than to a caller's
  memory. A metrics-backend failure must never reach a request, and — the load-bearing half —
  must never take a BullMQ worker down, because a thrown job is a RETRIED job and retrying a
  half-finished batch is a money bug (`ai_batch_job.ts:41-53`).
- **Mutant test**: POSITIVE — revert `bridgeAiMetrics`' body to `return emit(tenantId, name, value)`.
  New spec `behavior_metric_sink_swallows_a_rejecting_backend.spec.ts` builds an emitter over an
  `emit` that returns a rejected promise, installs a `process.on('unhandledRejection')` capture,
  calls the emitter, `await settleRejectionBookkeeping()`, and asserts nothing was captured AND
  that `countAiMetric`'s fleet counter still moved. **The settle MUST be the promoted helper, not
  a microtask loop**: Node emits `unhandledRejection` in its per-tick bookkeeping after the
  microtask queue drains, and this repo has already written the post-mortem —
  `resilience_companion_tick_never_escapes.spec.ts:96-104`: "A `setImmediate` loop is the wrong
  tool and it fails silently … The first version of this file did exactly that and let a mutant
  through." So `settleRejectionBookkeeping` is promoted from
  `client_disconnect_mid_tool_execution.spec.ts:108-110` (5 × `setImmediate` then a 20 ms timer)
  into `packages/ai/tests/helpers/settle_rejection_bookkeeping.ts` and both call sites import it.
  This is the anti-inert spec: today, of 36 specs that mention `emitMetric`, ZERO make one reject
  or throw (`grep -rn "emitMetric.*reject\|emitMetric.*throw" packages/ai/tests` → 0; control
  `grep -rn "emitMetric" packages/ai/tests | wc -l` → 36).
  NULL MUTANT — rename `bridgeAiMetrics`' parameter `emit` to `sink`, reflow the try/catch across
  four lines, and add the comment `// the caller must never see this promise`. The spec must stay
  green and the type must still compile at all 24 sites.
- **Guard**: the mutant spec above (the only thing that constrains behaviour); plus the brand
  itself, which constrains construction at every one of the 24 sites and replaces the deleted
  `check-ai-metric-sink-single-constructor` scan — a scan keyed on a method name was the review's
  finding and is not rescued by rewording.
- **Additive or breaking**: **breaking**, corrected from the first design's "additive at the type
  level". `AiBatchJobDeps.emitMetric` and `AiIngestionJobDeps.emitMetric` are in the public golden
  (`packages/ai/etc/ai.jobs.api.md:28`, `:78`) and `bridgeAiMetrics` is not
  (`grep bridgeAiMetrics packages/ai/etc/*.api.md` → 0), so the brand must be exported from
  `/jobs` alongside its minter, the api-extractor golden moves, and a host that hand-builds a deps
  object must now wrap through `bridgeAiMetrics`. Every host that goes through
  `processAiBatchJob` / `processAiIngestionJob` — the package's own wiring — is unaffected.
- **Closes**: packages/ai/src/jobs/index.ts:77

### D9-I8: Every count a status endpoint hands a client is a value of a type only the narrowing constructor can produce, and that constructor requires a whole number

- **Statement**: `countOf` requires `Number.isInteger(value) && value >= 0` and returns
  `ReportedCount`, a branded `number`. Every count field of `BatchSummary`, `BatchProgress` and
  `IngestionJobResult` is `ReportedCount`. `total: v.total` does not compile. `BatchItemReport.index`
  is `ReportedCount | null` and an unidentifiable item reports `null`, never `-1` and never `0`.
- **Altitude argument**: `readBatch` (`ingestion_queue.ts:270-296`) rebuilds the summary field by
  field precisely so nothing read out of Redis reaches a client unnarrowed, then passes
  `total: v.total` through on a bare `typeof` gate (`:273`, `:290`) while its three siblings go
  through `countOf` (`:291-293`). The same looseness sits at `readResult` (`:225-231`) for `count`,
  `inserted` and `dimension`, and inside `readBatch`'s item loop for `index` and `inserted`
  (`:282-285`) — so the fix is at least six fields, and the correct reader is thirty lines away:
  `readProgress` (`:244-255`) narrows all four all-or-nothing and its docblock argues for exactly
  that. R12 in one file, again. **Panel-honest reach**: no HTTP input produces it —
  `summarizeBatch` (`batch_offload.ts:319-334`) always writes `total: items.length` — and BullMQ
  JSON-round-trips `job.returnvalue`, so `NaN`/`Infinity` become `null` and are caught by the
  `typeof` gate. What passes unnarrowed is a negative or non-integer number from a hand-edited key
  or a different build, which is precisely the threat model the surrounding narrowing was written
  against.
- **Mechanism** (**a branded / nominal type over a non-exported `unique symbol`**, plus **a source scan in `npm run check`**):
  - New `packages/ai/src/services/reported_count.ts`:
    `declare const BRAND: unique symbol` (not exported),
    `export type ReportedCount = number & { readonly [BRAND]: 'ReportedCount' }`, and
    `export function countOf(value: unknown): ReportedCount` as its ONE sanctioned assertion site
    — the idiom copied from `packages/core/src/sdk/brands.ts:23-24` and its single-`as` rule at
    `:42-49`. `countOf` moves out of `ingestion_queue.ts:298` so `summarizeBatch` mints through it
    too.
  - **`countOf`'s predicate is tightened to `Number.isInteger(value) && value >= 0`.** The first
    design's "Already ships — the predicate is right, D9-I8 does not write a new one" row is
    RETRACTED: the review is correct that the two halves contradicted, since `countOf(1.5)` returns
    `1.5` today and no spec asserting integrality could discriminate anything. The tightening is
    safe because the only in-repo writer is `summarizeBatch`'s `items.length` and the three item
    tallies, all integers.
  - Every count field of `BatchSummary` (`ingestion_queue.ts:73`), `BatchProgress`
    (declared `batch_offload.ts:272`, minted by `progressOf` at `ai_batch_job.ts:309`, spread at
    `jobs/index.ts:122`) and `IngestionJobResult` is `ReportedCount`; `readBatch`, `readResult`,
    `readProgress` and `progressOf` fill them only through `countOf`. The spread at
    `jobs/index.ts:122` is read-compatible because `ReportedCount` is assignable to `number`.
  - **`index` is removed from the branded set.** `ingestion_queue.ts:282` reads
    `index: typeof item.index === 'number' ? item.index : -1`, a deliberate sentinel that a
    non-negative count would silently turn into a real item 0. `BatchItemReport.index` becomes
    `ReportedCount | null` and the reader substitutes `null` — the same argument `readProgress`'s
    all-or-nothing docblock makes, applied to one field instead of a whole object.
- **Why the pattern becomes inexpressible**: a raw `number` is not assignable to `ReportedCount`,
  so `total: v.total` is a compile error and a fifth count added later cannot be filled from
  `v.<field>` directly. `ReportedCount` IS assignable to `number`, so every consumer and
  `JSON.stringify` are unaffected. The only route back is `v.total as ReportedCount`, which the
  scan names. Honest, in the review's own terms: the brand forces the SHAPE — that the value came
  from `countOf` — and the integrality is a property of `countOf`'s body, which is why the
  tightening has to land as its own commit with its own spec rather than being implied by the
  brand.
- **Fail posture**: fail-open toward a substituted `0` for the counts, deliberately NOT
  `readProgress`'s all-or-nothing `null`, because the two readers answer different questions: a
  missing progress object is honestly "no progress yet", while a missing batch summary would drop
  the `items` list a client needs to know which of its fifty documents to resubmit. `index` is the
  exception and fails toward `null`, for the reason above.
- **Mutant test**: POSITIVE (1) plant `total: v.total as ReportedCount` — `check-ai-no-count-cast`
  goes red. (2) Revert `countOf` to `Number.isFinite` — new spec
  `behavior_ingestion_status_narrows_every_count.spec.ts` feeds `readBatch`
  `{ items: [{ index: 'x', outcome: 'failed', inserted: 1.5 }], total: -1, completed: 0, failed: 0, skipped: 0 }`
  and `readResult` `{ count: -1, inserted: 1.5, dimension: -3 }`, and asserts every reported count
  satisfies `Number.isInteger(n) && n >= 0` and that the corrupt item's `index` is `null`.
  **Red today** for `total`, `count`, `inserted` and `dimension`; **red under mutant (2)** for
  `inserted: 1.5`, which is the discrimination the first design could not produce.
  NULL MUTANT — rename `readBatch`'s local `v` to `raw`, reflow the returned object literal, and
  add the comment `// no bare v.total here`. Both the scan and the spec stay silent.
- **Guard**: `check-ai-no-count-cast.mjs` — a source scan asserting `as ReportedCount` appears only
  inside `reported_count.ts`, the same discipline `brands.ts` states for its one sanctioned
  assertion; plus the spec above, which is what holds `countOf`'s predicate.
- **Additive or breaking**: `BatchSummary` and `IngestionJobResult` are internal to
  `ingestion_queue.ts` (absent from every `packages/ai/etc/*.api.md`), so branding them is free.
  `BatchProgress` IS public (`ai.jobs.api.md:115`) and read-compatible but construction-breaking,
  so `countOf` is re-exported from `/jobs` as the supported constructor. `BatchItemReport.index`
  changing from `number` to `number | null` is a **response-contract change** on
  `GET /ai/embed/jobs/:id`, and it is the intended one: today a corrupt item reports `-1`, which
  no client is documented to expect either.
- **Closes**: packages/ai/src/services/ingestion_queue.ts:290

## Fix-order constraints

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| #1007 — scope `AiComplianceService.#gateOpen` (`ai_compliance_service.ts:353`) to the Redis-resident steps only; and #1008 — pass `includeDeleted: true` at `tenant_ai_purge.ts:94` | **D9-I1** | Cluster 11, unchanged and re-confirmed by reading. Because `bumpEpoch` cannot fail today, `#gateOpen` has never closed, so #1007 is latent. Repairing the rail is precisely what turns it into a real fail-closed gate. Land D9-I1 first and any Redis blip during `TenantDeleted` (`:289-298`) abandons the two Postgres deletes the cache epoch does not protect — `backoffice.ai_extraction_feedback` and `backoffice.ai_action_ledger` — converting a silent compliance lie into permanent retention of tool output in a shared schema; and the runbook's remedy, `tenant:ai:purge`, exits 1 on the now soft-deleted tenant (`tenant_ai_purge.ts:93-99`). |
| `packages/ai/tests/helpers/idempotency_store_double.ts` + `check-ai-idempotency-store-doubles` | **D9-I1's seam widening** | **New, and it is the review's 55-site finding turned into an ordering.** `new AiIdempotencyService(` is 55 hits in 35 files and `AiIdempotencyStore` is mentioned 50 times. Widen the interface first and 55 files each grow a hand-written four-method literal in one commit, every one of them a fresh R13 double whose `getShared` reflects `setShared`. Collapse them onto one double first — with a single injectable outage switch — and the seam change edits one helper. |
| Extract `bentoIdempotencyStore(namespaceFor)` out of the container factory (`ai_provider.ts:231-238`) | **D9-I1's mutant spec** | The mutant needs the PRODUCTION adapter over a dead L2. An anonymous object literal inside a container factory cannot be obtained by any spec, which is the real reason the first design's mutant was unrunnable — not the absence of a core seam. `buildCacheStack` already exists and is exported (`packages/core/src/services/index.ts:57`). |
| **D9-I1** | **D9-I2** | D9-I2 routes the epoch write through the writer and the writer's fail-closed arm; that arm cannot report anything until the seam can. Landing D9-I2 first would only move a raw `#store.set` from one method to another and leave the mis-named code on an unreachable branch. |
| **D9-I1** | The rewrite of `security_idempotency_epoch_readback.spec.ts` | Same change, not before and not after — and now mandatory rather than merely tidy, because the read-back those three tests assert is DELETED. Left after, the plan ships a green suite asserting a mechanism that no longer exists; done before, there is nothing for it to assert. The first design's claim that these three "stay GREEN under the mutant" is retracted. |
| **D9-I1's shared-tier seam** | Any move of the extract 200-answer write off `idempotency.save` (D3's #22) | Carried, and now a guard rather than a live ordering: `D3-extraction-final.md:178` confirms D3-I6 deliberately does NOT move the write, and its own prerequisite row already reads "D9-I1's durable seam". A fourth fail-closed caller added before the seam can report would rest on a detector the wired adapter cannot produce. |
| `check-ai-notafter-single-producer` | **D9-I5** | The first design's D9-I5 routed `appendSemanticIndex` through `remainingLifetimeMs`, adding a typed throw to a call the module documents as best-effort and `await`s unguarded after the SSE stream has ended. That is the review's sharpest finding and it was caught by a human. Land the scan first and the same mistake is a build failure. |
| D5-I1 (whole-number admission of `usage.total_tokens` at `openai_embeddings.ts:52`) | **D9-I7** half 1 | Neither order is unsafe, but stopping after D9-I7 alone converts a fatal unhandled rejection into a swallowed one and leaves `ai_embedding_tokens_total` silently WRONG for BYOK endpoints — trading a crash for a bad number, which is the worse of the two for a metric an operator bills from. Land both in one wave, the admission first. |
| Promote `settleRejectionBookkeeping` to `tests/helpers/` | **D9-I7's mutant spec** | A hand-rolled microtask settle passes with the bug planted; this repo has the written post-mortem at `resilience_companion_tick_never_escapes.spec.ts:96-104`. Writing the spec first means writing the inert version first. |
| Tighten `countOf` to `Number.isInteger` (with its own spec) | **D9-I8's branding** | Brand first and `ReportedCount` certifies a predicate that returns `1.5` unchanged, which is exactly the contradiction the review found: the mutant is red before, after and under the mutant. The predicate has to be true before a type is allowed to mean it. |
| The dual-address `hold` read (`legacyEntryKeyV1`, single caller, `lookupDurable` only) | **D9-I3**'s write change | `idempotency.ts:576-593` states the constraint and it is not optional: changing the MAC preimage moves every address at once, and during a rolling deploy the miss path for a `hold` is `tool_confirmation_invalid` — 403, fatal, "submit the document again". Every 428 approval in flight burns an extraction the tenant already paid for. The alternative the same docblock offers: drain the review window (holds live at most `AI_MAX_RESIDUAL_TTL_MS` = 360 s). |
| **D9-I3** ships in its OWN release | D9-I1 / D9-I2 | Not a correctness ordering, a rollback one. D9-I3 changes stored addresses and D9-I1 changes how those addresses are written; bundled, a rollback of either drags the other and the hold keyspace is unreadable in both directions. |
| The `FAMILY_BINDINGS` entry for `ai_batch_job_aborted` | **D9-I6**'s emission | `countAiMetric` returns early on an unmapped name (`ai_metric_counters.ts:340-342`), so a new counter emitted before it is bound is inert on the fleet rail while reporting itself as emitted. Same commit, or the guard proposed in D9-I6 is the thing that catches it. |
| The rewrite of `security_idempotency_header_tamper_rejected.spec.ts` and the `guard.ai_idempotency_key` recipe at `security_ai_guard_emission_matrix.spec.ts:624` | **D9-I4**'s un-export | Both call `validateIdempotencyKeyHeader` directly; un-exporting it breaks them, and the four-step guard act (registry literal, `emitAiGuardEvent` before the throw, emission-matrix recipe, `no_silent_ai_guard` green) must stay intact through the change. Rewrite them onto `clientScope` in the same commit — which is also what closes the R8 hole that kept them green while `/ai/extract` never reached the function. |

## Location coverage

| Location (file:line) | Invariant | Note |
|---|---|---|
| packages/ai/src/gateway/idempotency.ts:187 | D9-I4 | Fully covered, both holes (extract's principal gate at `ai_extract_controller.ts:1810`, chat's confirmation gate at `:379`). Strengthened since the first design: the brand moved from the KEY to the SCOPE, so all five scope literals are covered rather than the `client` domain only, and the `derivedIdempotencyKey` escape hatch the review found is deleted rather than documented. The panel's severity reading stands: the impact is the lost 400 and the blind `guard.ai_idempotency_key` counter, not a bypass. |
| packages/ai/src/gateway/idempotency.ts:514 | D9-I1 | Fully covered, and by a different mechanism from the first design. Widening `set` to `Promise<boolean>` is still REJECTED on evidence re-verified here (`CacheStack.set` computes `l2Success` at `build/index.js:1562`, uses it only to gate the bus publish at `:1564`, and returns `true` at `:1568`). What changed is that the fix no longer adds a store: `getShared`/`setShared` join `get`/`set` on the same seam, the same namespace and the same key. |
| packages/ai/src/gateway/idempotency.ts:598 | D9-I3 | Fully covered; #25/#55/#63/#69 are one defect counted once. The panel-corrected trigger (a host `resolvePrincipal` returning a newline-bearing value; `sessionId` alone cannot collide because `headerKey` is newline-free) is preserved in the mutant, which puts the newline in the PRINCIPAL. Residual, uncovered: the encoder does not bound the principal's LENGTH, and `legacyEntryKeyV1` is a deliberate second minter for one release — both in Known-uncaught. |
| packages/ai/src/gateway/idempotency.ts:878 | D9-I5 | Covered, and narrowed by the review: the "derived container TTL" half is deleted as arithmetically inert, and what closes the defect is the required `notAfter` on the row plus the expiry filter, both moved into a single `rememberShareable` seam so the two facts are one expression at the seam rather than at the call site. Deliberately NOT covered: the read-modify-write lost update on the ring (`:842-849`) is an accepted trade with a written argument. The retention leg is dropped on the impact lens's argument. |
| packages/ai/src/gateway/idempotency.ts:1096 | D9-I1 | Fully covered; #61 and #65 are one defect at one line. **REPAIRED on 2026-11-20 by B3, and the premise this row carried was false.** It read "the read-back is DELETED rather than repaired, because bentocache exposes no L1-bypassing read and a verification answered by the L1 the same call populated cannot be made honest". The second clause is right and the first is not: `bentocache@1.6.1` builds a local cache only for a store that declares an L1 layer, so a store declaring none IS an L1-bypassing read, and sol's CTR-09 now serves exactly that as the `shared-only` mode. So the read-back stands and is honest, `bumpEpoch` confirms through `getShared`, and the deletion this row planned is not needed. D9-I1's OTHER location, `:514`, is UNTOUCHED and open: the write seam (`setShared`) is still owed with the consumer that enters it. The compliance-relevant half the impact lens named, the epoch step recording `ok` while `#gateOpen` admits every downstream delete, is what made cluster 11's ordering binding and is what the repair closes. |
| packages/ai/src/gateway/idempotency.ts:1099 | D9-I2 | Covered, plus the sibling the pack did not file: the `set`-throws branch escapes `bumpEpoch` as a RAW `Error` with no `aiCode`, pinned as such by `security_idempotency_epoch_readback.spec.ts:52`. Still contingent on D9-I1, as the review says, but the contingency is now a widened seam rather than a second store. The review's `remainingLifetimeMs` collision is answered by declaring `tool_action_unavailable` with a guarded reason, not by exempting it. |
| packages/ai/src/jobs/ai_batch_job.ts:226 | D9-I6 | Covered for the abort arm only, and graded CLEAN by the review. The claim's second instance (all N items failing with a non-stop code) is explicitly NOT covered because both panel lenses ruled it by design and `behavior_batch_job_partial_failure.spec.ts:203-216` pins it with a written reason. The constants anchor is corrected to `constants.ts:660`. |
| packages/ai/src/jobs/index.ts:77 | D9-I7 | Covered as a member of the class, and the write-up states plainly that this anchor is NOT the reachable trigger: through `:77` and `:121` the emitter is only ever called with the literal `1`. The reachable path is `embedding_ingestion_service.ts:437` via the sink at `ai_provider.ts:444`, on the HTTP `POST /ai/embed` path as much as in the worker. The guard is now the brand plus a mutant spec that uses the repo's existing settle helper; the name-keyed scan the review defeated is deleted. |
| packages/ai/src/services/ingestion_queue.ts:290 | D9-I8 | Covered, and widened per the panel to `readResult`'s `count`/`inserted`/`dimension` (`:225-231`) and `readBatch`'s per-item `inserted` (`:285`). `index` is deliberately NOT branded — the review is right that a non-negative count destroys the `-1` sentinel — and becomes `ReportedCount \| null`. `countOf`'s predicate is tightened, which the first design's "already ships" row forbade. Reachability is honestly narrow: BullMQ's JSON round trip kills `NaN`/`Infinity`. REFUTED #108 is not designed against; this closes #85 and #92. |

## Known-uncaught

| Location or pattern | Why no mechanism closes it today | What would |
|---|---|---|
| A peer pod's L1 holding a pre-purge epoch after `bumpEpoch` succeeds on L2 but the invalidation bus is down | bentocache publishes the peer-L1 invalidation only when `l2Success` (`build/index.js:1564-1566`), and the bus is the same Redis. `#currentEpoch`'s `getShared` reads L1 first and there is no `skipL1Read` option anywhere in bentocache's public surface, so a stale epoch can be served for up to the epoch's TTL. This is the residue of D9-I1: the WRITE is now honest, the READ still is not. | A core `l2For(tenant)` read seam beside `cacheFor(tenant)` — an L2-only `get` — so a fail-closed epoch read can bypass L1 entirely. That is a core change and belongs to a ticket, not to this domain. Until then D9-I1 closes the write-side lie and leaves the read-side staleness open, and the mutant spec must not pretend otherwise. |
| A future `bentoIdempotencyStore` (or a host-supplied store) returning `{ tier: 'shared' }` unconditionally | The seam forces a verdict to be PRODUCED, never that it be computed correctly — a brand forces a shape, not a behaviour, and this is that same limit on a return union. | Nothing at the type level. The fault-injection spec against a `buildCacheStack` pointed at a closed port is the only thing standing there, plus `check-ai-idempotency-one-namespace` keeping `cacheFor(` in one argument position. Recorded as a known-uncaught pattern in the mutant corpus rather than claimed as covered. |
| `legacyEntryKeyV1` — a second, ad-hoc address minter alive for exactly one release during D9-I3's rollout | `check-ai-entrykey-no-joiner` is scoped to `entryKey`'s body by design, precisely so the transition reader is not smuggled past it by an exemption. Nothing in the build knows when the release window closes; a dated comment is not a mechanism. | A ticket that deletes the function and the scan clause in the release after, plus a `@deprecated` marker so `npm run check`'s dead-code pass reports it. Stated as a ticket, not as a guard. |
| `entryKey` does not bound the length of the host-supplied principal | Nothing in `AiIdempotencyScope`, `define_config.ts:1584-1595` or `assertAiConfig` bounds it; the encoder fixes injectivity, not size. | A length bound on `clientScope`'s `principal` argument, which is a refusal on a value a host already deployed. Carried from the first design: a cost bound, not a correctness one, and no framing in the pack raised it. |
| An inline metric NAME string passed to `countAiMetric` that is not in `FAMILY_BINDINGS` | `ai_metric_constants_bound_to_a_family.spec.ts` (D9-I6) scans `AI_*_METRIC` CONSTANTS. A literal `'ai_something'` written inline at a call site is not a constant and never reaches the spec, so it is silently inert on the fleet rail. | A source scan asserting every argument in position 1 of `countAiMetric(` / `emitMetric(` is an identifier, never a string literal. Not designed here because no pack location touches it. `caughtBy: {kind:'none'}`, with a ticket. |

## Honesty bound

- **I did not run the test suite, the build or `npm run gate`.** Every "red today" and "green under
  the mutant" is a reading of source plus the Node and bentocache semantics cited. Each names an
  exact file and line so it is falsifiable in one command.
- **Every control grep in this document was re-run against the live tree at `e861abd`**, because
  the review found ten of the first design's counts did not reproduce. Where I quote a number I
  ran the command; where the review's number and mine differ I say which I ran.
- **The bentocache claims are read from `node_modules/bentocache/build/index.js` at 1.6.1** and I
  verified the ones the whole design now rests on rather than inheriting them: `CacheStack.set`
  writes L1 at `:1558`, computes `l2Success` at `:1562`, gates only the bus publish on it at
  `:1564` and returns `true` at `:1568`; `#tryCacheOperation` returns the fallback at `:1352` when
  `suppressL2Errors` is undefined and an L1 backup exists and throws `E_L2_CACHE_ERROR` at `:1355`
  otherwise; `L2Cache.set` passes `false` as its fallback at `:1379`; the circuit breaker is
  constructed only when `l2CircuitBreakerDuration` is truthy (`:1332`) and defaults to `null`
  (`:1757`); `suppressL2Errors` is in the public `SetCommonOptions`
  (`bento_cache-KhHDdh3u.d.ts:870`) and reaches the stack through `defaultOptions.cloneWith`
  (`:551`). **If a host pins a bentocache that sets `l2CircuitBreakerDuration`, D9-I1's
  `'unknown'` member is the honest answer and the design is unaffected — but the "an
  `E_L2_CACHE_ERROR` means the shared write failed" reading becomes "or the breaker was open",
  which is why the verdict has three members and not two.**
- **I did not run the proposed fault-injection spec against a live Redis**, so "the fault
  traverses `RemoteCache#tryCacheOperation`" is argued from the bentocache source and from
  `buildCacheStack`'s exported shape, not from an observed rejection. That is the single most
  load-bearing unexecuted claim in this document.
- **I did not verify that a `buildCacheStack` pointed at a closed port fails fast rather than
  hanging on ioredis reconnection.** If it retries indefinitely the spec needs an explicit
  `connectTimeout` / `maxRetriesPerRequest`, which `CacheStackOptions.connection`
  (`packages/core/src/utils/cache.ts:14-24`) does not currently accept — that would be a small
  core change and I have not designed it.
- **I did not verify that the container's `'redis'` binding is resolvable when
  `AiIdempotencyService` is constructed**, and I no longer need to: the one-store design never
  reaches for it, which removes the first design's riskiest untested assumption.
- **Three of my guards are source scans, and a source scan constrains construction, not
  behaviour**: `check-ai-idempotency-one-namespace`, `check-ai-notafter-single-producer` and
  `check-ai-no-count-cast` (plus `check-ai-entrykey-no-joiner` and
  `check-ai-idempotency-store-doubles`). Each is paired with a behavioural mutant spec for exactly
  that reason; if only the scan lands, the invariant is a convention again.
- **Two mechanisms are labelled honest-weak in place, not only here**: D9-I1's hand-written
  adapter (a future adapter can return `{tier:'shared'}` unconditionally) and D9-I5's expiry
  filter (behaviour, not a type).
- **On the #67 retention leg I side with the impact lens against the mechanism lens**, unchanged:
  the published DPO bound holds because the epoch bump orphans the ring and it is reaped within
  `ttlMs`. D9-I5 is argued on the call-site invariant and the hit rate, not on retention.
- **Of the sibling analyses I read `D3-extraction-final.md`** — specifically its ledger row 22 and
  its fix-order row at `:178`, which confirm D3-I6 does not move the 200-answer write and that
  D3's prerequisite is "D9-I1's durable seam". My cross-references to D5-I5, D5-I1, D6-I2, D6-I7,
  D2-I3 and D4-I5 are named from titles and their bodies are unchecked; if a sibling defines its
  invariant more narrowly than its title suggests, that cross-reference is the first thing to
  check. In particular D9-I7 half 2 is deferred to D5-I1 and I have not read D5's final body.
