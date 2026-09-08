# 15 Async work and idempotency: one store, one keyspace, and a verdict the seam can produce

Wave 6. Nine locations, two high, four medium, three low, none critical, eight invariants, and
**fourteen ordering constraints, the densest set in the bundle**. The severity spread understates the
rail twice, because it sits directly under the GDPR erasure path and because its repair is what turns
a fail-closed compliance gate from a sentence into a mechanism for the first time.

**Wave 5 exists solely to make this wave safe, and must not be merged into it.** Today `bumpEpoch`
(`gateway/idempotency.ts:1090-1104`) verifies the purge by reading back through the same cache the
same call just wrote, so the epoch step cannot fail on a real Redis outage and
`AiComplianceService.#gateOpen` (`ai_compliance_service.ts:353`) has never closed. Repairing this rail
arms that gate, which is why `10-compliance-erasure.md` lands first and why section 5's opening row is
the fifth of the five orderings in `19-execution.md` section 1, **the only ordering mistake in the
bundle that cannot be undone after the fact**.

**The first design answered "the store cannot report a durable write" by adding a second store, and
the adversarial review showed that is worse than the bug.** The repaired design keeps one store, one
keyspace and one envelope, and widens the seam that already exists. Section 4 records what that cost.

## 1. What already ships

This rail rebuilds less than its size suggests. The doctrine it needs is written in the module
already, applied everywhere except at one method.

- **The single-writer rule exists and is stated.** `#writeEntry`'s docblock (`:1002-1004`) asserts it
  is "the only place a VALUE is written into this keyspace, under either policy, and therefore the
  only place the retention bound has to be remembered", with `assertResidualBound` applied there. N2
  does not invent that rule; it routes the one write that escaped it. **A field required at
  construction is this file's own precedent** too, stated for `AiIdempotencyScope.domain` at
  `:302-306`.
- **The deployment hazard of a changed address is already written down and correct**, at `:576-593`,
  and N3 keeps that paragraph while deleting only the injection enumeration at `:569-574`, the half
  with no mechanism behind it. **The last segment's boundary is already fixed** by `PRINTABLE_KEY`
  (`:164`), which is why a client-supplied `sessionId` alone cannot force a collision.
- **The failure vocabulary is already split by rail, deliberately.** `idempotency_store_unavailable`
  carries its reason at `ai_exception.ts:34-38`: it is the store rail, "deliberately not merged with
  `tool_action_unavailable`", so an operator chasing a dead Redis is not sent to the action ledger.
  Both codes are already 503 and retryable (`:34-38`, `:151-155`), which is what makes N2 additive.
  **The guard id N4 needs is registered and recipe'd**, `guard.ai_idempotency_key` at
  `ai_guard_registry.ts:140` with its recipe at `security_ai_guard_emission_matrix.spec.ts:623-627`,
  so the five-step guard act does not open here.
- **A real-stores purge harness exists, and it is this rail's regression guard.**
  `security_ai_purge_completeness_real_stores.spec.ts` resolves the container-built service (`:193`,
  `:196`), seeds through `save` (`:255`), purges (`:311`) and asserts `lookup` is null at `:329-332`
  because the epoch bump makes the pre-purge cached completion unreachable. It is one of eight
  `AiProvider(app).register` call sites across three files, with `behavior_ai_di_wiring.spec.ts` and
  `security_idempotency_cache_real_redis.spec.ts:60`.
- **Core already exports the factory this rail's mutant needs.** `buildCacheStack`
  (`packages/core/src/utils/cache.ts:34`) is re-exported from the public barrel at
  `packages/core/src/services/index.ts:57`, whose docblock at `:54` says it is the same factory the
  singleton runs through; it returns a fresh stack and never touches the `_cache` memo at `:60-71`.
- **The correct way to settle a rejection in a spec already ships**, `settleRejectionBookkeeping` at
  `client_disconnect_mid_tool_execution.spec.ts:108-110` with its reason at `:107`, and the repo has
  written the post-mortem for getting it wrong at
  `resilience_companion_tick_never_escapes.spec.ts:96-104`.
- **The correct status reader ships thirty lines from the loose one**, `readProgress`
  (`services/ingestion_queue.ts:244-255`), narrowing all four fields all or nothing with a docblock
  arguing for it, and `countOf` exists at `:298-300`. **A deliberate batch outcome is already pinned
  with its reason** at `behavior_batch_job_partial_failure.spec.ts:203-216`, and N6 does not touch it.
- **The constant-relation idiom ships** (`ai_confirmation_lifetime_relations.spec.ts:106-113`), the
  closed-set idiom ships (`ai_operation_descriptor_total.spec.ts`, cited by this module at
  `:320-326`), and **the brand idiom ships in core** at `packages/core/src/sdk/brands.ts:23-24` with
  its single-sanctioned-`as` rule at `:42-49`. It ships nowhere here: `unique symbol` returns three
  hits in `packages/core/src` and zero in `packages/ai/src`, so four of the eight invariants below are
  the first uses.

## 2. The gap

**A fail-closed write path whose only failure detector is a throw the wired cache does not produce.**
`AiIdempotencyStore.set` returns `void` (`gateway/idempotency.ts:514`), and the wired adapter is
bentocache: `CacheStack.set` writes L1 at `node_modules/bentocache/build/index.js:1558`, computes
`l2Success` at `:1562`, uses it only to gate the invalidation-bus publish at `:1564`, and returns
`true` at `:1568` regardless, so widening `set` to `Promise<boolean>` detects nothing and a
`saveDurable` that told a client to come back may have kept the answer in one pod's memory. Above it,
`bumpEpoch` (`:1090-1104`) reads its own write back through `this.#store.get(...)` at `:1096`, which
bentocache serves from the L1 that write just filled, so the erasure summary records `epoch: ok` while
nothing rotated on the shared tier.

**The one write that escaped the single writer.** `bumpEpoch` writes with a bare
`await this.#store.set(...)` at `:1095`, beside `#writeEntry` rather than through it, so it gets no
resilience seam, no AI-code mapping and no named lifetime: its TTL is an inline
`Math.max(24 * 60 * 60 * 1000, this.#ttlMs * 10)` at `:1093`, a hardwired duration and multiplier, and
the `set`-throws branch escapes as a raw `Error`. That escape is pinned as the contract by
`security_idempotency_epoch_readback.spec.ts:52` with `assert.rejects(..., /redis down/)`, so
`AiComplianceService.#step` records a failed erasure step with `aiCode === undefined`, and the code
constructed at `:1101` is `provider_unavailable`, naming the model vendor for a Redis fault.

**An address built by concatenation under a docblock that discharges the obligation in prose.**
`entryKey` (`:598`) joins its segments with a template literal, and the enumeration at `:569-574`
misdescribes `principal`, which is `String(raw)` off the host hook (`ai_chat_controller.ts:2059-2065`,
while `hashAuditPrincipal` at `:361` serves only the audit row), and omits `sessionId`, the one segment
a client writes, validated only for type and 1 to 200 length at `:2127-2133`. **The panel's correction
narrows the trigger and it is carried into the mutant:** the collision needs the host's
`resolvePrincipal` to return a newline-bearing value, because `PRINTABLE_KEY` fixes the final boundary.
The existing anti-inert case at `security_idempotency_key_hmac_scoped.spec.ts:66-78` puts its newline
in `headerKey`, the one segment whose boundary was never ambiguous, so it passes with the defect
present.

**A documented unconditional refusal that neither caller implements.**
`validateIdempotencyKeyHeader`'s contract at `:182-186` says an empty, oversized or non-printable key
is a malformed request: emit `guard.ai_idempotency_key` and reject with a 400. Chat gates the
validation on `confirmations.length === 0` (`ai_chat_controller.ts:379`); extract returns before
validating when `principal === null` (`ai_extract_controller.ts:1810`), and its own
`x-ai-extract-confirmation` header does not gate it at all. Both panel lenses corrected the filed
claim the same way: the confirmation skip is on the chat site, so these are two independent holes, and
the honest impact is the lost 400 and a counter reading zero on the endpoint being probed, not a
bypass, because without a principal the header is inert.

**A row whose clock restarts and an answer whose clock does not.** `appendSemanticIndex` (`:866-884`)
reads the whole ring, prepends, slices and writes the document back under a fresh `options.ttlMs`, so
a row's age is bounded by `min(maxEntries x inter-arrival, last append + ttlMs)`, up to roughly 48
minutes at the defaults and two hours at the `MAX_AI_SEMANTIC_CACHE_TTL_MS` ceiling, while the answer
it addresses was written once under a non-refreshed TTL at `ai_chat_controller.ts:1114-1116` and the
call site evaluates `resolveSemanticCacheTtlMs(ai?.semanticCache)` twice, at `:1115` and `:1132`. A
dead row at distance 0.01 then shadows a live one at 0.05 in `nearestNeighbour`
(`semantic_cache.ts:311-328`), `#nearReplay` receives `cached === null` and pays for an embedding and
the provider, and the depressed `near_hit` feeds the tuning loop at
`docs/guides/satellites/ai.md:766-770` a number that pushes an operator to widen the sharing ceiling
to compensate for a bug. **The panel took retention off this defect:** `AI_MAX_RESIDUAL_TTL_MS`
(`constants.ts:999`) holds, because the epoch bump orphans the ring and it is reaped within `ttlMs`.

**Three run outcomes carried by a nullable with two values.** `stopped: string | null`
(`jobs/ai_batch_job.ts:135`) must distinguish walked, stopped and cancelled, and the abort arm at
`:149-150` reads `deps.signal.aborted` and never assigns it, so a run cancelled mid-flight reaches
`:224-228` with `stopped === null` and emits `AI_BATCH_COMPLETED_METRIC` having fetched nothing,
embedded nothing and stored nothing.

**A signature that makes dropping a promise legal.** `AiMetricEmitter` is `(t, n, v) => void`, and in
TypeScript `=> void` is not "returns nothing", it is "return value ignored", the one signature that
makes assigning an async function legal and its rejection silent. `bridgeAiMetrics` is deliberately
transparent (`isthmus/ai_metric_counters.ts:364-370`) and its docblock at `:355-362` turns that into a
requirement on callers, honoured at exactly one wiring, `stream_extension.ts:424-430`, against 24 hits
for `bridgeAiMetrics|aiMetricSink` across `packages/ai/src` and `packages/ai/providers`, 11 of them
`aiMetricSink` inside `ai_provider.ts` alone (`:205`, `:289`, `:304`, `:368`, `:399`, `:444`, `:481`,
`:611`, `:639`, `:696`, `:997`). **The pack's anchor is not the reachable trigger and this document
says so:** through `jobs/index.ts:77` and `:121` the emitter is only ever called with the literal `1`,
so fixing that file alone fixes nothing reachable; the reachable path is
`embedding_ingestion_service.ts:437` emitting a provider-supplied `result.tokens` through the sink at
`ai_provider.ts:444`, on the synchronous `POST /ai/embed` path as much as in the worker.

**A reader that rebuilds a payload field by field so nothing unnarrowed escapes, then passes one field
through.** `readBatch` (`services/ingestion_queue.ts:270-296`) sends `total: v.total` through a bare
`typeof` gate at `:273` and `:290` while its three siblings go through `countOf` at `:291-293`, and the
same looseness sits at `readResult` (`:225-231`) and in the item loop at `:282-285`. **Panel-honest
reach:** no HTTP input produces it, since `summarizeBatch` always writes `total: items.length`
(`batch_offload.ts:319-334`) and BullMQ's JSON round trip turns `NaN` and `Infinity` into `null`, which
the `typeof` gate catches. What passes unnarrowed is a negative or non-integer from a hand-edited key
or a different build, exactly the threat model the surrounding narrowing was written against.

## 3. The invariants

N`n` is D9-I`n` in `analysis/D9-idempotency-queue-final.md`, so N3 is D9-I3 and other documents cross
reference by that id. All eight of the analysis's invariants are carried and none was dropped. The
analysis also carries two defect notes numbered D9-N1 and D9-N2; those are not invariants and are cited
below by their substance, so the letters do not collide.

### N1. One store, one keyspace, one envelope, and the shared tier is a verdict the seam returns rather than a throw the wired cache cannot produce

**Statement.** Every value this service reads or writes goes to the same store instance, the same
`cacheFor(tenant)` namespace and the same key, whatever the caller's durability needs.
`AiIdempotencyStore` gains two methods beside the two it has: `setShared`, returning
`AiSharedWrite = {tier:'shared'} | {tier:'local-only'; reason} | {tier:'unknown'; reason}`, and
`getShared`, returning
`AiSharedRead = {tier:'shared'; value: string | null} | {tier:'unreachable'; reason}`. A fail-closed
caller reaches those; a fail-open caller keeps `get` and `set` unchanged. `bumpEpoch` has no read-back:
it writes through `setShared` and refuses on anything but `'shared'`. `#currentEpoch` selects its read
method from `Record<FailurePolicy, StoreRead>`, so `'0'`, the value meaning never bumped, is reachable
only from a confirmed shared-tier `value: null`.

**Why a second store was rejected, and this is the decision the rail turns on.** Splitting the keyspace
by durability separates the writers from the readers. `ai_extract_controller.ts:1745` writes a `client`
entry with `save` and `:1693` reads that same entry with `lookupDurable`, both off one `#scope`
(`:1808-1818`, `domain: 'client'`), so a split makes every keyed `/ai/extract` retry a permanent miss
and a second paid extraction, the exact money bug the header exists to prevent. `bumpEpoch` would write
`EPOCH_KEY` durably while `#currentEpoch` reads it from the cache (`:1113-1119`), and the two can never
see each other's bytes, because `CacheStack.set` serialises an envelope of
`{value, logicalExpiration, tags, createdAt}` (`build/index.js:1551-1557`): the purge would rotate an
epoch nothing consults, where today it works whenever Redis is up. And `#read`/`#readMapped`
(`:681-745`) are shared by `lookup`, fail-open, and `lookupDurable`, fail-closed, over one store, so a
split by durability serves a read path split by policy, and nothing said how `#read` divides. That
unaddressed fork is the mechanical root of both regressions.

**Altitude.** One seam change replaces four patches: widening `set` to a boolean, a read-back retry in
`bumpEpoch`, a `suppressL2Errors` flag sprinkled at two call sites, and a per-caller "did it really
land" check in `saveDurable`. Two locations collapse here, `:514` and `:1096`, the latter filed twice
by two lenses, and the extraction rail's prerequisite hangs off the same seam.

**Mechanism**, from the foundation's catalogue: **a field required at construction**,
**`Record<(typeof CLOSED_ARRAY)[number], V>`**, and **a source scan in `npm run check`**. `getShared`
and `setShared` are required members of `AiIdempotencyStore`, so a store built without a deliberate
shared-tier answer does not compile, at any of the 50 mentions of the type or the 55 construction sites
of the service. `AI_SHARED_WRITE_TIERS = ['shared','local-only','unknown']` and
`AI_SHARED_READ_TIERS = ['shared','unreachable']` land as closed `as const` arrays and the consumption
sites read `Record<(typeof AI_SHARED_WRITE_TIERS)[number], WriteDecision>` and its read twin, keyed on
the closed array and never on a published union, per the foundation's second trap. `#writeEntry` keeps
its single-writer role and selects its store method from `Record<FailurePolicy, StoreWrite>`, as
`#read` and `#currentEpoch` do for reads. The adapter stops being an anonymous object literal inside
the container factory (`packages/ai/providers/ai_provider.ts:230-248`) and becomes
`bentoIdempotencyStore(namespaceFor)` in `packages/ai/providers/idempotency_store.ts`, with the factory
passing `cacheFor`; `setShared` is `namespaceFor(t).set({key, value, ttl, suppressL2Errors: false})` in
a try, mapping `E_L2_CACHE_ERROR` to `'local-only'` and any other rejection to `'unknown'`, and
`getShared` is the same shape, mapping a rejection to `'unreachable'` and `undefined` to
`{tier:'shared', value: null}`. **The reason the first design rejected this path is false on this
repo's stack, and it was checked rather than inherited:** `L2Cache`'s circuit breaker is constructed
only when `options.l2CircuitBreakerDuration` is truthy (`build/index.js:1332`), resolves to `null` by
default (`:1757`), and `buildCacheStack` (`packages/core/src/utils/cache.ts:43-51`) sets no such
option, so the early return handing back a fallback (`:1343-1345`) is unreachable here and
`#tryCacheOperation` with `suppressL2Errors: false` reaches `throw new errors.E_L2_CACHE_ERROR(err)` at
`:1355`. That option is public and typed (`SetCommonOptions`, `bento_cache-KhHDdh3u.d.ts:870`) and is
threaded through `defaultOptions.cloneWith(rawOptions)` at `:551`.

**Why the read-back is deleted rather than repaired, and what the deletion costs.** A write that
reports its own tier needs no verification, and this one cannot be made honest at all, since bentocache
exposes no L1-bypassing read: what is deleted is not a control but the appearance of one. **The cost is
real and is stated rather than waved through.** Afterwards no code path anywhere re-reads an epoch after
rotating it, so the peer-L1 staleness residue named in section 7 has no in-code detector, and three
shipped tests in `security_idempotency_epoch_readback.spec.ts` assert a mechanism that stops existing
and must be rewritten in the same change. What replaces it is that the confirmation moves from an
observation after the fact to a verdict produced by the operation: the fail-closed arm refuses on
anything but `'shared'`, the erasure step records `idempotency_store_unavailable` on a real outage
instead of `ok`, and the fault-injection spec below watches the production adapter fail against a dead
L2.

**Why the pattern becomes inexpressible.** An `AiIdempotencyStore` without `setShared` is a compile
error at every construction site, so "we have no way to tell" stops being a store shape, and
`setShared`'s result is consumed through a total `Record` over the closed tier array, so a fail-closed
write whose only detector is a throw has no expression: there is nothing to throw and nothing that
resolves to "landed" without saying which tier. **What this does not close**, three residues. The
adapter is hand-written, so a future adapter can return `{tier:'shared'}` unconditionally; what the
design buys is that the lie lives in one extracted, spec-reachable function instead of eleven call
sites, an **honest weak mechanism** in the foundation's words. Every member of `AiSharedWrite` is a
truthy object, so `if (await store.setShared(...))` is silently always true, the boolean-widening trap
wearing one costume, and the answer is a scan keeping `.setShared(` inside `#writeEntry` and
`bumpEpoch` with both consuming through the `Record`, which is weaker than a type. And
`Record<FailurePolicy, StoreRead>` is total only because `FailurePolicy` was verified closed at
`e861abd` (`packages/core/src/types/config.ts:341`, `'fail-open' | 'fail-closed'`, no `(string & {})`
member unlike `AiRouteCriterion`); there is no closed `as const` twin in core to key on instead, so
that totality is a fact about core's declaration rather than a construct this package owns, and a
contract-parity spec pinning the member set is what would make it one.

**Fail posture.** Fail-closed: `'local-only'`, `'unknown'` and `'unreachable'` all raise
`idempotency_store_unavailable`, 503 and retryable, on the argument the module writes at `:894-911`,
that there is no useful degraded mode for having told a client to come back for something that was not
kept. The cost lands on real deployments, since a single-pod installation that gets a working hold
today gets a 503 whenever Redis blips, and per the foundation's seventh discipline rule the hatch is
`ai.acknowledgeSinglePodIdempotency` plus an `ai:doctor` check, carried as an open decision.

**Mutant.** Plant, inside `bentoIdempotencyStore`, today's adapter wearing the new type:
`async setShared(...) { await ns.set({key, value, ttl}); return { tier: 'shared' } }`. A new spec
`@integration/fault_injection/idempotency_shared_tier_is_not_the_local_one.spec.ts`, gated on
`REQUIRE_FAULT_INFRA`, builds a private stack with
`buildCacheStack({ connection: { host: '127.0.0.1', port: <closed> } })`, hands its namespace to
`bentoIdempotencyStore`, constructs the service over it, and asserts that `bumpEpoch` rejects with
`aiCode === 'idempotency_store_unavailable'` and that `saveDurable` rejects. Building the stack rather
than faking the package's own seam is the point: the fault must enter below
`RemoteCache#tryCacheOperation`, where the package's existing fault idiom cannot reach. Red under the
mutant and red today. **Regression:** `security_ai_purge_completeness_real_stores.spec.ts` stays green
throughout, because it is the save, bump and lookup round trip a store split breaks. **Null mutant:**
rename the local `ns` to `cache` throughout `idempotency_store.ts`, reflow `setShared`'s try and catch
across three lines, add the comment `// never resolve 'shared' without the L2 ack`; all three guards
stay silent, because the scan strips comments the way `check-ai-invariant-14.mjs` does.

**Guard.** The fault-injection spec; the purge-completeness spec as the writer and reader pairing
regression, named in the runbook recipe; and `check-ai-idempotency-one-namespace`, asserting that
`cacheFor(` appears in `ai_provider.ts` only as the sole argument to `bentoIdempotencyStore(` and that
`.setShared(` and `.getShared(` appear in `idempotency.ts` only inside `#writeEntry`, `#read`,
`#currentEpoch` and `bumpEpoch`. `guard.ai_auto_purge_failed` is deliberately **not** listed: it is
already reachable, already recipe'd at `security_ai_guard_emission_matrix.spec.ts:783` and already
driven at `behavior_ai_compliance_service.spec.ts:329-338`, so claiming it would be a guard that guards
nothing new.

**Additive behind the public surface**, since none of `AiIdempotencyStore`,
`AiIdempotencyServiceOptions`, `AiIdempotencyService` or `AiIdempotencyScope` appears in any
`packages/ai/etc/*.api.md` or in `packages/ai/src/index.ts`. Breaking to 55 in-repo construction sites
across 35 files, deliberately, which is why the shared double lands first.

### N2. One writer into the idempotency keyspace, and one closed set of codes out of it, each naming the rail it belongs to

`bumpEpoch` writes through `#writeEntry`, the writer every other value goes through, and `#writeEntry`
takes a discriminated subject, so no caller can set an epoch TTL. No `AIException` constructed in
`idempotency.ts` names a code outside a literal declared in an architectural spec with a one-line
reason per member, and `provider_unavailable` is not in it. **Altitude:** one omission is the whole of
location `:1099` and more, so a single invariant closes the mis-named code, the untyped outage and the
hardwired pair, replacing a try around one call, a code swap at one line, and two constants extracted
by hand.

**Mechanism**: **a field required at construction** for the writer's subject and **a source scan in
`npm run check`** for the code space. The lifetime-and-policy pair becomes
`{ kind: 'content'; lifetime: AiEntryLifetime }`, to which `assertResidualBound` applies, and
`{ kind: 'epoch' }`, carrying no lifetime, so the epoch's exemption from the residual bound becomes a
named member of a union rather than a call nobody made.
`AI_IDEMPOTENCY_EPOCH_TTL_FLOOR_MS` and `AI_IDEMPOTENCY_EPOCH_TTL_MULTIPLE` land in `constants.ts`
beside `AI_MAX_RESIDUAL_TTL_MS` (`:999`), and the epoch lifetime is derived from them inside the
`'epoch'` arm. `tests/@architecture/contracts/ai_idempotency_code_space_closed.spec.ts` parses the
module for every `new AIException('<code>'` and asserts the set equals a spec literal:
`invalid_request`, `idempotency_key_reused`, `idempotency_store_unavailable`, `held_answer_too_large`
and `tool_action_unavailable`. The last is **declared, not blessed**: its reason is that
`remainingLifetimeMs` runs only on the review-hold path, whose sole producer of a `{notAfter}` lifetime
is `ai_extract_controller.ts:1447`, and that neither of its throws is a store outage. That reason is
guarded rather than asserted, by `check-ai-notafter-single-producer`, which fails the build if
`notAfter:` appears at more than one production construction site.

**Inexpressible:** passing an epoch TTL is a compile error, because the `'epoch'` member has no
lifetime field; writing `provider_unavailable` back at `:1101` is red on the next `npm run test`; and a
second caller of `remainingLifetimeMs` is red in `npm run check`. **What this does not close:** the
code-space half is a source scan over one file, so it constrains this module and nothing else, and a
code constructed elsewhere naming the wrong rail is out of reach. That is an **honest weak mechanism**
whose purchase is that this file's failure vocabulary stops being a habit, in the same shape as
`ai_operation_descriptor_total.spec.ts`. The subject union forces that an epoch TTL cannot be passed
in; it does not force the derived value to be sensible, which is what the constants and the relations
spec are for. **Fail posture:** fail-closed, unchanged in behaviour, with the failure now attributable,
since the one durable machine-readable fact about a failed erasure step stops naming the model vendor.

**Mutant.** Change the code back to `provider_unavailable` at `:1101` and the code-space spec goes red.
Make `setShared` return `{tier:'unknown'}` and assert that `AiComplianceService.purgeTenant` records
`{ step: 'epoch', status: 'failed', code: 'idempotency_store_unavailable' }`, with
`behavior_ai_compliance_service.spec.ts` as the harness; red today, because the outage arm records
`undefined`. Add a second `{ notAfter: ... }` site in `semantic_cache.ts` and the scan goes red. **Null
mutant:** rename `epochTtl` to `epochLifetimeMs`, reflow the `#writeEntry` call across four lines, add
the comment `// never construct provider_unavailable here`; all three guards stay silent, because the
scan strips comments and string literals before matching `new AIException('`. **Guard:** the code-space
spec, `check-ai-notafter-single-producer.mjs`, and a clause in the same scan asserting no numeric
duration literal inside `bumpEpoch`. **Additive**, since both codes are already 503 and retryable;
`PROVIDER_HEALTH_CODES` (`provider_circuit.ts:206-209`) contains `provider_unavailable`, but
`providerHealthCode` is consulted only on egress paths and `bumpEpoch` never runs through the circuit,
so no breaker behaviour moves.

### N3. A MAC preimage comes from one JSON-safe positional encoder, and `entryKey`, the sole minter of a current address, contains no ad-hoc joiner

`entryKey` and `operationMac` both build their preimage through a module-private
`macPreimage(parts: readonly AiMacSegment[]): string`, and `entryKey`'s body contains no template
literal and no string concatenation. Injectivity is a property of the encoder and of a property spec
over a hostile corpus, not a sentence in a docblock. **Altitude:** four confirmed framings landed on
this one line and every panel lens converged on the same corrected statement, so one encoder replaces a
newline rejection on `sessionId`, a newline rejection on the resolved principal, a boot-time contract
note on `config.ai.resolvePrincipal`, and a docblock correction. It is the rail's sharpest instance of
the right control and the wrong one living in one file twelve methods apart.

**Mechanism**: **a sole constructor plus a source scan**, with `aiMessage()` and
`check-ai-invariant-14.mjs` as the precedent.
`type AiMacSegment = string | number | null | readonly AiMacSegment[]`, and `macPreimage` returns
`JSON.stringify(parts)`. **This is a signature decision and not a rename**, which the first design got
wrong: `operationMac`'s canonical array (`:389-398`) is
`[string, string|null, number, [string,string][], string|null, string|null, string[], string|null]`
and does not fit `readonly (string | null)[]`, while widening to `readonly unknown[]` is rejected as
too loose, since `JSON.stringify` renders an array `undefined` as `null` and drops a function and so
reopens a boundary hazard the day an optional segment is appended. `AiMacSegment` types that array
exactly after the `?? null` and `Number(...)` normalisation already present, and forbids `undefined`,
objects and symbols. `entryKey` MACs
`macPreimage([scope.domain, scope.tenantId, scope.principal, scope.sessionId ?? null, scope.headerKey])`
and `operationMac` is refactored onto the same helper, which is what makes it a shared seam rather than
a second copy. The enumeration at `:569-574` is deleted rather than corrected, a promise with no
mechanism replaced by a mechanism with no promise to keep, while the deployment paragraph at `:576-593`
stays. `hashAuditPrincipal` is deliberately not used: it is an unkeyed SHA-256 (`audit_seam.ts:372-375`)
that `09-audit-chain.md` is already reworking, and routing the entry key through it would couple this
domain to that one while leaving `sessionId` unencoded.

**Why this is a build-time construct and not a compile-time one**, stated in those words because the
review was right that the first version delivered a property spec dressed as a type: nothing in
TypeScript makes `macPreimage` the only preimage constructor. What the construct buys is that
`JSON.stringify` escapes newlines, quotes and backslashes inside every element and emits an unambiguous
element boundary, so no value of any segment can shift a boundary; that a future segment is appended to
an array literal and inherits the escaping; and that the primary guard is a property spec over a
hostile corpus, which stays red for any future ad-hoc joiner rather than only for this one. **What this
does not close:** the encoder fixes injectivity, not size, and nothing bounds the length of the
host-supplied principal, which is a refusal on a value a host already deployed and so is recorded as
known-uncaught; and `legacyEntryKeyV1`, the transition reader, is a second address minter alive for
exactly one release, kept out of the scan's reach by construction rather than by an exemption that
would hollow the rule out, with nothing in the build knowing when the window closes. A dated comment is
not a mechanism, so the answer is a ticket deleting the function and the scan clause in the release
after. **Fail posture:** not a gate. It removes a collision rather than refusing on one, which is why
it beats a newline rejection on `sessionId` that would turn a legal 200-character session id into a 400
for hosts in production.

**Mutant.** Revert `entryKey`'s body to the template literal at `:598`. A new spec
`security_idempotency_key_preimage_is_injective.spec.ts` asserts that
`{principal: 'org7\nu42', sessionId: 'S'}` and `{principal: 'org7', sessionId: 'u42\nS'}`, at the same
tenant, domain and header key, produce different keys, plus a pairwise property over a hostile corpus
of newline, quote, backslash, NUL, `","` and `][` for both `entryKey` and `operationMac`. Red today,
and `security_idempotency_key_hmac_scoped.spec.ts:66-78` is not that spec and must not be counted as
coverage. **Null mutant:** rename the local `mac` to `digest`, reflow the `macPreimage([...])` argument
across five lines, add the comment `// no backtick joiner here, ever`; the scan and the property spec
both stay silent. **Guard:** the injectivity property spec as primary, plus
`check-ai-entrykey-no-joiner.mjs` asserting that `entryKey`'s body carries no backtick template and no
`+` on strings, as secondary. **Additive to every type and breaking to every stored address**, a
deployment event stated at `:576-593`: during a rolling deploy the two binaries cannot see each other's
entries, a cold cache for a `client` entry and a burned paid extraction for a `hold`, a fatal 403
`tool_confirmation_invalid` telling the user to submit the document again. It ships read before write
or behind a drained review window, and not in the same release as N1.

### N4. The scope is the branded carrier, three constructors mint it, and the client constructor validates a present header before any eligibility test

`AiIdempotencyScope` carries a non-exported `unique symbol` brand and is constructible only by
`clientScope`, `holdScope` and `semanticScope`. `clientScope`'s first statement validates a present
`Idempotency-Key`, unconditionally, before the `principal === null || suppressed` test that returns
null, and `validateIdempotencyKeyHeader` becomes module-private. **Altitude:** the documented refusal
is conditional at both call sites in two different ways, and each per-site fix would move one condition
without removing the ability to invent a third; branding the carrier removes the decision instead,
since a controller hands `clientScope` a raw header and a boolean and has nothing left to order. The
brand reaches all five scope literals in the tree, `ai_chat_controller.ts:383`,
`ai_extract_controller.ts:1331`, `:1525`, `:1812` and `semantic_cache.ts:146`, the complete list.

**Mechanism**: **a branded or nominal type over a non-exported `unique symbol`**, on the carrier, with
the idiom copied from `packages/core/src/sdk/brands.ts:23-24` and its single-sanctioned-`as` rule at
`:42-49`. `declare const SCOPE_BRAND: unique symbol`, not exported, with `AiIdempotencyScope` carrying
`readonly [SCOPE_BRAND]: 'AiIdempotencyScope'`, so the five object literals stop compiling.
`clientScope` is the only producer of `domain: 'client'` and mints the validated header first;
`holdScope({tenantId, principal, effectKey})` and `semanticScope({tenantId, operationMac})` are the
only producers of the other two domains and neither takes a client-supplied string.
**`derivedIdempotencyKey` is deleted from the design rather than guarded**, which is the review's
finding turned into a mechanism: branding the key left a one-line, fully typechecking restoration of
the bug, and with the carrier branded there is no field left to launder a key into.

**Inexpressible:** the ordering bug requires a controller to decide when to validate, and after this a
controller has nothing to decide; a structurally identical scope literal cannot be forged at a call
site, because the brand key is a non-exported symbol, where under a plain structural interface it
could, which is the foundation's fourth trap; and a third endpoint cannot invent a third order, because
there is no order left to invent. **What this does not close, in the review's own terms:** a brand
forces a shape, never a behaviour. It forces every call site to obtain a scope from `clientScope`; it
does not force `clientScope` to have validated anything, and the four-cell spec is the only thing
standing there. **Fail posture:** fail-closed at both endpoints, a 400 `invalid_request` plus exactly
one `guard.ai_idempotency_key` emission for a present, malformed header, whatever else the request
looks like, on the doctrine the file states at `:123-126`. Per the panel the impact is the guard signal
and the doctrine rather than a security hole, since without a principal the header is inert.

**Mutant.** Plant `if (input.principal === null) return null` above the mint inside `clientScope`. A
new spec `security_idempotency_header_validated_before_eligibility.spec.ts` drives both controllers,
whose harnesses exist as `behavior_extract_controller.spec.ts` and
`behavior_chat_controller_preflight_statuses.spec.ts`, with no resolvable principal plus a 10 KB
non-printable header, and with a valid principal plus a confirmation header plus a non-printable key,
asserting a 400 and exactly one guard capture in each of the four cells. Red today in two of four.
**Null mutant:** rename `clientScope`'s parameter `input` to `args`, reflow the destructuring, add the
comment `// the mint must precede the principal test`; all four cells stay green and the un-export scan
stays silent. **Guard:** the four-cell spec, plus the un-export itself, which is the mechanism, since it
forces `security_idempotency_header_tamper_rejected.spec.ts` and the recipe at
`security_ai_guard_emission_matrix.spec.ts:623-627` off the raw function and onto the entry point,
closing in the same change the hole that kept both green while `/ai/extract` never reached the
function. **Additive behind the public surface**, since neither symbol appears in any
`packages/ai/etc/*.api.md`, and breaking to two in-repo specs and five construction sites,
deliberately.

### N5. The shared answer and the row that addresses it are written by one call, and a row carries the deadline that call stamped on it

`rememberShareable(scope, entry, draft, { ttlMs, maxEntries })` writes the shared answer and appends
the index row in one method, off one `ttlMs` and one clock read. `AiSemanticIndexEntry.notAfter` is
required and minted only inside that method; a caller hands in an `AiSemanticIndexDraft` that has no
such field; `parseSemanticIndex` drops rows whose `notAfter` has passed; and no signature anywhere
restarts a row's clock. **Altitude:** two facts that must agree are computed at a call site that
evaluates the same TTL resolver twice, so collapsing the pair at `ai_chat_controller.ts:1114-1133` into
one seam call replaces a per-site fix at each, which is the difference between installing the right
pattern at the seam that owns it and installing it at the site that happens to call it.

**Mechanism**: **a field required at construction**, plus a clock seam. `AiSemanticIndexEntry` gains
`readonly notAfter: number`, required, and `AiSemanticIndexDraft = Omit<AiSemanticIndexEntry, 'notAfter'>`
is what a caller may build, so no call site can stamp or restart a row's deadline. `rememberShareable`
reads the clock once, computes `notAfter = now() + ttlMs`, and writes both the answer and the ring
under a plain `{ttlMs}` duration rather than a deadline, so `remainingLifetimeMs` gains no caller.
`AiIdempotencyServiceOptions.now?: () => number` is threaded into `resolveEntryLifetimeMs`, which calls
`Date.now()` directly at `:110` today, so the module has one clock and the mutant is drivable at all.
`AI_SEMANTIC_INDEX_VERSION` bumps, so rows without `notAfter` are a plain miss under the module's own
versioning rule at `:1160`, affordable because the ring is cold within one `ttlMs`.

**Inexpressible:** there is no `ttlMs` argument on an append, because there is no append, and a row
without `notAfter` is not an `AiSemanticIndexEntry`; filing a row whose deadline differs from its
answer's requires a second `ttlMs` parameter on `rememberShareable`, a visible design act rather than
an oversight. **What this does not close:** the expiry filter is behaviour and not a type, since
nothing at the type level forces a reader to apply it, so it is an **honest weak mechanism** whose whole
enforcement is the mutant spec, and what it buys is that a dead row never occupies a ring slot and
never reaches `nearestNeighbour`. The read-modify-write lost update on the ring (`:842-849`) is
untouched, an accepted trade with a written argument, and retention is deliberately not claimed.
**Fail posture:** fail-open, unchanged, and deliberately not made throwable, because this runs after a
response the client already received (`:851-853`) and is awaited unguarded at
`ai_chat_controller.ts:1123` after the SSE stream has ended, so the one thing the mechanism must not do
is add a failure mode, which is exactly what routing it through `remainingLifetimeMs` would have done.

**Mutant.** Revert to a fixed container `ttlMs` and delete the expiry filter. A new spec
`behavior_semantic_index_rows_do_not_outlive_answers.spec.ts` drives 30 `rememberShareable` calls
against the shared Map double with `now: () => base + i * 60_000` and `ttlMs = 120_000`, and asserts
that `readSemanticIndex` returns at most 2 rows and none already expired. Red today, where the ring
holds 24. `security_semantic_cache_keyspace_separated.spec.ts:133` and `:153` assert only that the
configured TTL is within `AI_MAX_RESIDUAL_TTL_MS`, a statement about a constant rather than about a
row's age, so they are green with the defect planted and must not be counted as coverage. **Null
mutant:** rename the local `next` to `surviving`, reflow the `.slice(0, maxEntries)` chain, add the
comment `// rows never outlive their answer`; the spec and `check-ai-notafter-single-producer` both
stay silent. **Guard:** the spec above, plus an extension of
`tests/@architecture/contracts/ai_confirmation_lifetime_relations.spec.ts`, which already pins
`AI_MAX_RESIDUAL_TTL_MS` relations at `:106-113`, with the row-versus-container relation. **Additive**,
since `AiSemanticIndexEntry` is internal and absent from every api report; `appendSemanticIndex` leaves
the class surface, breaking to one production call site and to the specs that drive it.

### N6. A run reports its ending from a total map over the endings it can observe, and "we were cancelled" is a member of that vocabulary

`runAiBatchJob` computes a `BatchRunEnding` discriminated union and emits
`BATCH_RUN_METRIC[ending.kind]` from a `Record` over the closed ending array. There is no nullable
whose absence can be read as success. **Altitude:** one nullable carries three outcomes at two places,
the run-level emit and the skip arm's `const reason = stopped ?? 'request_aborted'`, and both become
readings of one ending value, so "why this item was skipped" and "how the run ended" stop being two
interpretations of one field. **Panel-honest scope:** the claim's second instance, all N items failing
with a non-stop code such as `doc_fetch_blocked`, is by design and pinned with a written reason at
`behavior_batch_job_partial_failure.spec.ts:203-216`. Do not fix it. The run stays distinguishable
through `AI_BATCH_ITEM_SKIPPED_METRIC` (`:158`), the published progress (`:159`) and the returned
summary; what is wrong is only the run-level counter, whose constants' own docblock presents them as
partitioning outcomes.

**Mechanism**: **`Record<(typeof CLOSED_ARRAY)[number], V>`**, plus a named constant and its binding.
`BATCH_RUN_ENDINGS = ['walked','stopped','cancelled'] as const`, a `BatchRunEnding` union carrying the
stop code on its `'stopped'` member, and
`BATCH_RUN_METRIC: Record<(typeof BATCH_RUN_ENDINGS)[number], string>` mapping them to
`AI_BATCH_COMPLETED_METRIC`, `AI_BATCH_FAILED_METRIC` and a new `AI_BATCH_ABORTED_METRIC` at
`constants.ts:660`, the anchor corrected because `:658` and `:659` are the two existing constants. The
new metric also lands as a binding in `FAMILY_BINDINGS` (`ai_metric_counters.ts:274`) as
`{ family: 'ai_ingestion_total', labels: { outcome: 'batch_aborted' } }`, because `countAiMetric`
returns early on an unmapped name at `:340-342` and an unbound counter is inert on the fleet rail while
reporting itself as emitted.

**Inexpressible:** the `Record` over the closed array is exhaustive, so a fourth ending is a compile
error at the map and there is no `switch` with a `default:` arm to absorb it, which the foundation's
fourth non-construct would have done; and the arm observing `deps.signal.aborted` must produce an
ending value to reach the next statement, so no `null` falls through as clean. **What this does not
close:** it does not stop someone writing `{ kind: 'walked' }` in the abort arm, which is what the
mutant is for, and the family-binding guard scans `AI_*_METRIC` **constants**, so an inline metric name
string passed to `countAiMetric` never reaches it and stays silently inert on the fleet rail, recorded
as known-uncaught with a ticket for a scan requiring the first argument of `countAiMetric(` and
`emitMetric(` to be an identifier. **Fail posture:** not a gate, an observability partition, argued
from the constants' own contract, that completed, failed and skipped partition a finished batch's items
and the run-level pair must likewise partition run outcomes.

**Mutant.** Plant `{ kind: 'walked' }` in the abort arm. A new spec
`behavior_batch_job_cancelled_run_is_not_completed.spec.ts` drives `runAiBatchJob` with `deps.signal`
aborted after item 1 of 3 and asserts that `ai_batch_job_aborted` is present, `ai_batch_job_completed`
absent and `ai_batch_item_skipped` fired twice. Red today. The spec must abort mid-run, because
`TenantLivenessWatcher.acquire` mints a fresh `AbortController` on every call
(`tenant_liveness_watcher.ts:72-81`) and only `revoke()` aborts it (`:94-103`), so a pre-aborted signal
is a scenario production cannot reach. **Null mutant:** rename the local `ending` to `runEnding`,
reorder the three members in the type declaration, add the comment
`// 'walked' is never the abort arm's answer`; the spec and the binding guard stay silent. **Guard:**
the spec above, plus a new architectural spec `ai_metric_constants_bound_to_a_family.spec.ts` asserting
that every `AI_*_METRIC` constant in `constants.ts` is a key of `FAMILY_BINDINGS` or listed in an
allowlist with a written reason, today `ai_memory_undecryptable` and `ai_auto_purge_failures`, already
named at `ai_runbook_covers_guards.spec.ts:145-150`; it does not exist today, since `FAMILY_BINDINGS`
returns zero hits across `packages/ai/tests` and `scripts`. **Additive**, since `BatchRunEnding` is
local to the job module and the new metric name is a new series, though
`ai_runbook_covers_guards.spec.ts:166` will require a runbook entry for it, the intended cost.

### N7. A metric emitter is a branded synchronous function only `bridgeAiMetrics` can mint, so there is no promise at any wiring site to drop

`AiMetricEmitter` is a branded function type over a non-exported `unique symbol` and `bridgeAiMetrics`
is its sole minter: it counts on the fleet rail first and then swallows the backend's outcome itself.
`AiBatchJobDeps.emitMetric` and `AiIngestionJobDeps.emitMetric` are `AiMetricEmitter`, so
`emitMetric: (t, n, v) => metrics.emitMetric(t, n, v)` does not compile at any wiring site, whatever
anything is named. **Altitude:** a docblock requirement on callers, honoured at one site out of 24, is
a control at the consumption site instead of at the seam that owns it, and the brand moves it to the
seam once and reaches every site a rename cannot escape, which is why the first design's scan was
withdrawn: keyed on the literal `metrics.emitMetric(`, a differently named service defeats it
textually.

**Mechanism**: **a branded or nominal type over a non-exported `unique symbol`**, on the carrier, in
two halves at two seams. First, in `isthmus/ai_metric_counters.ts`,
`declare const EMITTER_BRAND: unique symbol`, not exported, with
`AiMetricEmitter = ((tenantId: string, name: string, value: number) => void) & { readonly [EMITTER_BRAND]: 'AiMetricEmitter' }`.
`bridgeAiMetrics` **loses its `<TReturn>` generic**, which the review was right to say collapses the
generic at every construction site and which the first design's "additive at the type level" line
glossed over, and returns an emitter whose body counts through `countAiMetric` and then wraps the
backend call in `void Promise.resolve(...).catch(() => {})` inside a try. Counting first keeps the
fleet number correct when the backend is down, which its docblock already argues for, and the
transparency paragraph is deleted with its evidence recorded. Second, the value domain is admitted
where it enters rather than where it is emitted, at `providers/wire/openai_embeddings.ts:52`, which
admits `12.5` into a counter `assertMetricValue` (`metrics_validation.ts:30-37`) requires to be an
integer; that half is `08-cost-quota.md`'s Q1 (D5-I1) and is referenced rather than restated here.

**Inexpressible:** a plain arrow function is not assignable to a branded function type, so no wiring
site can build its own emitter closure and the only route to an `AiMetricEmitter` is the minter whose
body owns the catch, with a new service wired through `aiMetricSink(metrics)` inheriting it and no
promise anywhere to forget. **What this does not close:** the brand forces a shape and not a behaviour,
so it forces every site to obtain its emitter from the minter and does not force `bridgeAiMetrics` to
keep the `.catch()`, which is what the mutant spec is for; and half one alone converts a fatal
unhandled rejection into a swallowed one while leaving the count wrong, which is why the ordering below
pairs it with the admission half. **Fail posture:** fail-open, by an explicit policy attached to the
seam rather than to a caller's memory. A metrics-backend failure must never reach a request and, the
load-bearing half, must never take a BullMQ worker down, because a thrown job is a retried job and
retrying a half-finished batch is a money bug (`jobs/ai_batch_job.ts:41-53`).

**Mutant.** Revert `bridgeAiMetrics`' body to `return emit(tenantId, name, value)`. A new spec
`behavior_metric_sink_swallows_a_rejecting_backend.spec.ts` builds an emitter over an `emit` returning
a rejected promise, installs a `process.on('unhandledRejection')` capture, calls the emitter, awaits
`settleRejectionBookkeeping()` and asserts that nothing was captured and that `countAiMetric`'s fleet
counter still moved. **The settle must be the promoted helper and not a microtask loop**, because Node
emits `unhandledRejection` in its per-tick bookkeeping after the microtask queue drains and this repo
has already written the post-mortem at `resilience_companion_tick_never_escapes.spec.ts:96-104`. This
is the anti-inert spec for the class: of the 36 specs mentioning `emitMetric` today, zero make one
reject or throw. **Null mutant:** rename `bridgeAiMetrics`' parameter `emit` to `sink`, reflow the try
and catch across four lines, add the comment `// the caller must never see this promise`; the spec
stays green and the type still compiles at all 24 sites. **Guard:** the mutant spec, the only thing
constraining behaviour, plus the brand itself, which constrains construction at all 24 sites and
replaces the deleted name-keyed scan.

**Breaking**, corrected from the first design's "additive at the type level".
`AiBatchJobDeps.emitMetric` and `AiIngestionJobDeps.emitMetric` are in the public golden
(`packages/ai/etc/ai.jobs.api.md:28`, `:78`) and `bridgeAiMetrics` is not, so the brand must be exported
from `/jobs` alongside its minter, the api-extractor golden moves, and a host that hand builds a deps
object must wrap through `bridgeAiMetrics`. Every host going through `processAiBatchJob` or
`processAiIngestionJob`, the package's own wiring, is unaffected. Section 8 carries the golden movement
as an open decision, because `03-public-surface.md` counts exactly one deliberate break.

### N8. Every count a status endpoint hands a client is a value only the narrowing constructor can produce, and that constructor requires a whole number

`countOf` requires `Number.isInteger(value) && value >= 0` and returns `ReportedCount`, a branded
`number`. Every count field of `BatchSummary`, `BatchProgress` and `IngestionJobResult` is
`ReportedCount`, so `total: v.total` does not compile, and `BatchItemReport.index` is
`ReportedCount | null` so an unidentifiable item reports `null`, never `-1` and never `0`. **Altitude:**
at least six fields across three readers in one file are the same omission and the correct reader is
thirty lines away, so a per-field `typeof` patch leaves the seventh field free to be added loose next
month while the brand makes the loose spelling not compile.

**Mechanism**: **a branded or nominal type over a non-exported `unique symbol`**, plus **a source scan
in `npm run check`**. A new `packages/ai/src/services/reported_count.ts` holds the non-exported brand
symbol, the `ReportedCount` type and `countOf` as its one sanctioned assertion site, the idiom copied
from `packages/core/src/sdk/brands.ts:23-24` and its single-`as` rule at `:42-49`, and `countOf` moves
out of `ingestion_queue.ts:298` so `summarizeBatch` mints through it too. **`countOf`'s predicate is
tightened to `Number.isInteger(value) && value >= 0`**, and the first design's row claiming the
predicate already ships is retracted, because `countOf(1.5)` returns `1.5` today and no spec asserting
integrality could discriminate anything; the tightening is safe because the only in-repo writers are
`summarizeBatch`'s `items.length` and the three item tallies, all integers. Every count field of
`BatchSummary` (`ingestion_queue.ts:73`), of `BatchProgress` (declared at `batch_offload.ts:272`,
minted by `progressOf` at `ai_batch_job.ts:309`, spread at `jobs/index.ts:122`) and of
`IngestionJobResult` becomes `ReportedCount`, filled only through `countOf`, the spread staying
read-compatible because `ReportedCount` is assignable to `number`. **`index` is removed from the
branded set**, because `ingestion_queue.ts:282` reads a deliberate `-1` sentinel that a non-negative
count would silently turn into a real item 0, colliding with a real item 0 in the list a client uses to
know which of its fifty documents to resubmit.

**Inexpressible:** a raw `number` is not assignable to `ReportedCount`, so `total: v.total` is a
compile error and a fifth count added later cannot be filled from `v.<field>` directly, while
`ReportedCount` is assignable to `number` so every consumer and `JSON.stringify` are unaffected; the
only route back is `v.total as ReportedCount`, which the scan names. **What this does not close:** the
brand forces provenance, that the value came from `countOf`, while integrality is a property of
`countOf`'s body, which is why the tightening lands as its own commit with its own spec rather than
being implied by the brand; the scan constrains construction and not behaviour, so a `Math.floor`
reintroduced inside `countOf` itself is invisible to it, the known price of the `check-ai-invariant-14`
idiom; and the reach is honestly narrow, since BullMQ's JSON round trip already kills `NaN` and
`Infinity`. **Fail posture:** fail-open toward a substituted `0` for the counts, deliberately not
`readProgress`'s all-or-nothing `null`, because the two readers answer different questions, a missing
progress object being honestly "no progress yet" while a missing batch summary would drop the `items`
list a client needs; `index` is the exception and fails toward `null`.

**Mutant.** Plant `total: v.total as ReportedCount` and `check-ai-no-count-cast` goes red. Revert
`countOf` to `Number.isFinite` and a new spec `behavior_ingestion_status_narrows_every_count.spec.ts`,
feeding `readBatch` an item with `index: 'x'` and `inserted: 1.5` under `total: -1` and feeding
`readResult` `{ count: -1, inserted: 1.5, dimension: -3 }`, asserts that every reported count satisfies
`Number.isInteger(n) && n >= 0` and that the corrupt item's `index` is `null`. Red today for `total`,
`count`, `inserted` and `dimension`, and red under the reverted predicate for `inserted: 1.5`, the
discrimination the first design could not produce. **Null mutant:** rename `readBatch`'s local `v` to
`raw`, reflow the returned object literal, add the comment `// no bare v.total here`; the scan and the
spec both stay silent. **Guard:** `check-ai-no-count-cast.mjs`, asserting that `as ReportedCount`
appears only inside `reported_count.ts`, plus the spec above, which is what holds `countOf`'s predicate.

**Additive and breaking in parts.** `BatchSummary` and `IngestionJobResult` are internal, so branding
them is free. `BatchProgress` is public (`packages/ai/etc/ai.jobs.api.md:115`), read-compatible but
construction-breaking, so `countOf` is re-exported from `/jobs` as the supported constructor. And
`BatchItemReport.index` moving from `number` to `number | null` is a response-contract change on
`GET /ai/embed/jobs/:id`, the intended one: today a corrupt item reports `-1`, which no client is
documented to expect either.

## 4. What the adversarial review changed

One invariant came back clean. Four had mutants that could not go red as specified or, in one case,
could never go green at all.

**A second store was worse than the bug.** The first design kept `AiIdempotencyStore` as it is and
pointed `saveDurable`, `lookupDurable` and `bumpEpoch` at a redis-direct durable seam. The reviewer
read the callers, found `ai_extract_controller.ts:1745` writing what `:1693` reads, and showed the
split guarantees a permanent replay miss and a second paid extraction on every keyed `/ai/extract`
retry, while pointing `bumpEpoch` at a store `#currentEpoch` never reads. The mechanism was replaced
entirely rather than patched. **The instructive part is that the first design's own diagnosis contained
the counter-evidence**: it had already established that `#read`/`#readMapped` are shared by a fail-open
and a fail-closed caller over one store, and never asked how a store split by durability serves a read
path split by policy.

**A spec that falsified the design was never cited, because a control grep was mis-transcribed.** The
first design called `security_idempotency_cache_real_redis.spec.ts` the only harness exercising the
production wiring rather than a double, on a grep reported as one hit. The command returns eight hits
in three files, and one of them is the real-stores purge spec that seeds through `save`, purges and
asserts the pre-purge entry is unreachable: simultaneously the natural host for this rail's mutant and
the spec the split would have turned red, and now N1's regression guard. Ten of the first design's
control counts did not reproduce; every symbol and every absence claim did, so the substance survived
and the transcription did not, and this is the one divergence that changed a conclusion.

**A mutant judged unrunnable was runnable, and finding out why moved the design.** The reviewer was
right that pointing the Redis connection at a closed port is dead as specified, since `cacheFor`
resolves a module-level memo (`packages/core/src/utils/cache.ts:60-71`) with no reset or swap and the
integration suite boots one app, then concluded a core seam is required. That half is **rebutted with
evidence**: `buildCacheStack` is exported from core's `/services` barrel and returns a fresh stack that
never touches the memo. What actually blocked the mutant was that the production adapter is an
anonymous object literal inside the container factory that no spec can obtain, so the design extracts
it and the mutant runs the real adapter with no core change. A wrong diagnosis of a real problem
produced the right fix only because the fix was re-derived rather than accepted.

**Three mechanisms would have shipped a green guard over a live defect.** The first design routed
`appendSemanticIndex` through `remainingLifetimeMs`, which throws on a backwards clock step, out of a
call documented as best-effort and awaited unguarded after the SSE stream has ended; the repaired form
writes a plain duration, and the same mistake is now a build failure because
`check-ai-notafter-single-producer` lands first. N8's spec asserted integrality over inputs including
`inserted: 1.5` while `countOf` tested only `Number.isFinite`, so it was red before the fix, after the
fix and under the mutant, and the row forbidding the repair is retracted. And N7's anti-inert spec was
itself inert, settling two microtask turns before asserting no `unhandledRejection` was captured, when
Node emits that event in its per-tick bookkeeping after the microtask queue drains, which this repo had
already written a post-mortem about thirty lines from this domain's own fault tier. Alongside those, an
empty guard was deleted rather than reworded: `guard.ai_auto_purge_failed` is already reachable,
already recipe'd and already driven, so listing it was the fifth step of the guard act being skipped in
writing.

**Two findings were rebutted with evidence, and both rebuttals still moved the design.** The reviewer
read `remainingLifetimeMs`'s `tool_action_unavailable` as a mis-naming that N2's code-space spec would
force an author to bless in writing. It is not: `notAfter` returns six hits across `packages/ai/src`
and `packages/ai/providers`, the only production producer of a `{notAfter}` lifetime is the review-hold
mint at `ai_extract_controller.ts:1447`, so `remainingLifetimeMs` runs only on the confirmation path
and neither of its throws is a store outage. Rather than exempting it, the design declares it as a
member of the closed set **with its reason guarded**, and that guard is the same scan that makes the
first design's own N5 regression a build failure. A rebuttal that leaves the claim exactly where it was
is a rebuttal that has not been finished.

## 5. Fix order

Fourteen constraints, generated into `FIXORDER.md`, three of them crossing rails.

**The trigger's name was corrected by the cross-rail reconciliation and both documents carry the
corrected name.** `10-compliance-erasure.md` ordered itself before "the L2-authoritative `bumpEpoch`
read-back"; N1 **deletes** that read-back rather than making it authoritative, because the wired cache
exposes no L1-bypassing read. The substance is unchanged and holds for the reason it always held, and
`19-execution.md` section 3 records the correction.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **`10-compliance-erasure.md`'s G5 and G6, landed together as wave 5**: `#gateOpen` (`ai_compliance_service.ts:353`) scoped to the Redis-resident steps, and `includeDeleted: true` at `tenant_ai_purge.ts:94` | **N1** | Because `bumpEpoch` cannot fail today the gate has never closed, so the defect is latent and repairing this rail is what arms it. Land N1 first and any Redis blip during `TenantDeleted` (`:289-298`) abandons `backoffice.ai_extraction_feedback` and `backoffice.ai_action_ledger`, converting a silent compliance lie into permanent retention in a shared schema, while the remedy exits 1 on the soft-deleted tenant. |
| `packages/ai/tests/helpers/idempotency_store_double.ts` plus `check-ai-idempotency-store-doubles` | **N1's seam widening** | `new AiIdempotencyService(` is 55 hits in 35 files and `AiIdempotencyStore` is mentioned 50 times. Widen the interface first and 55 files each grow a hand-written four-method literal in one commit, every one a fresh double whose `getShared` merely reflects `setShared`, the inert-double class this rail diagnoses. Collapse them onto one double first and the seam change edits one helper. |
| Extract `bentoIdempotencyStore(namespaceFor)` out of the container factory (`ai_provider.ts:231-238`) | **N1's mutant spec** | The mutant needs the production adapter over a dead L2, and an anonymous object literal inside a container factory cannot be obtained by any spec. That, not the absence of a core seam, is why the first design's mutant was unrunnable. |
| **N1** | **N2** | N2 routes the epoch write through the writer's fail-closed arm, and that arm cannot report anything until the seam can. Landing N2 first only moves a raw `#store.set` from one method to another and leaves the mis-named code on an unreachable branch. |
| **N1** | The rewrite of `security_idempotency_epoch_readback.spec.ts` | Same change, not before and not after, and mandatory rather than tidy, because the read-back those three tests assert is deleted. Left after, the plan ships a green suite asserting a mechanism that no longer exists; done before, there is nothing for it to assert. |
| **N1's shared-tier seam** (cross-rail) | Any move of the extract 200-answer write off `idempotency.save` | Carried as a guard rather than a live ordering: `06-extraction.md`'s X6 deliberately does not move the write and names this prerequisite as "D9-I1's durable seam", which is this seam under the wording the reconciliation flagged. A fourth fail-closed caller added before the seam can report a tier would rest on a detector the wired adapter cannot produce. |
| `check-ai-notafter-single-producer` | **N5** | The first design routed `appendSemanticIndex` through `remainingLifetimeMs`, adding a typed throw to a call documented as best-effort and awaited unguarded after the stream has ended. That was caught by a human. Land the scan first and the same mistake is a build failure. |
| `08-cost-quota.md`'s Q1 (D5-I1), the whole-number admission of `usage.total_tokens` at `openai_embeddings.ts:52` (cross-rail) | **N7's first half** | Neither order is unsafe, but stopping after N7 alone converts a fatal unhandled rejection into a swallowed one and leaves `ai_embedding_tokens_total` silently wrong for BYOK endpoints, trading a crash for a bad number, the worse of the two for a metric an operator bills from. Land both in one wave, the admission first. |
| Promote `settleRejectionBookkeeping` to `tests/helpers/` | **N7's mutant spec** | A hand-rolled microtask settle passes with the bug planted, and this repo has the written post-mortem at `resilience_companion_tick_never_escapes.spec.ts:96-104`. Writing the spec first means writing the inert version first. |
| Tighten `countOf` to `Number.isInteger`, with its own spec | **N8's branding** | Brand first and `ReportedCount` certifies a predicate that returns `1.5` unchanged, the contradiction the review found: the mutant is red before, after and under the mutant. The predicate has to be true before a type is allowed to mean it. |
| The dual-address `hold` read (`legacyEntryKeyV1`, single caller, `lookupDurable` only) | **N3's write change** | `idempotency.ts:576-593` states the constraint and it is not optional: the MAC preimage moves every address at once, and during a rolling deploy the miss path for a `hold` is a fatal 403 `tool_confirmation_invalid`, so every 428 approval in flight burns an extraction the tenant already paid for. The alternative the same docblock offers is to drain the review window, since holds live at most 360 seconds. |
| **N3 ships in its own release** | N1 and N2 | Not a correctness ordering, a rollback one. N3 changes stored addresses and N1 changes how those addresses are written; bundled, a rollback of either drags the other and the hold keyspace is unreadable in both directions. |
| The `FAMILY_BINDINGS` entry for `ai_batch_job_aborted` | **N6's emission** | `countAiMetric` returns early on an unmapped name (`ai_metric_counters.ts:340-342`), so a counter emitted before it is bound is inert on the fleet rail while reporting itself as emitted. Same commit, or N6's proposed guard is the thing that catches it. |
| The rewrite of `security_idempotency_header_tamper_rejected.spec.ts` and the `guard.ai_idempotency_key` recipe at `security_ai_guard_emission_matrix.spec.ts:624` | **N4's un-export** | Both call `validateIdempotencyKeyHeader` directly, so un-exporting it breaks them, and the four-step guard act must stay intact through the change. Rewrite them onto `clientScope` in the same commit, which is also what closes the hole that kept them green while `/ai/extract` never reached the function. |

## 6. Acceptance

The red-first spec is the fault-injection one, because it states the gap in one sentence: the wired
store cannot tell a shared write from a local one.
`@integration/fault_injection/idempotency_shared_tier_is_not_the_local_one.spec.ts`, gated on
`REQUIRE_FAULT_INFRA`, builds a private stack against a closed port, hands its namespace to the
extracted production adapter, and asserts that `bumpEpoch` and `saveDurable` both reject with
`idempotency_store_unavailable`. It fails today, for exactly the reason this rail exists. Green means
all of the following.

- `security_ai_purge_completeness_real_stores.spec.ts` stays green throughout and is named in the
  runbook recipe as this wave's regression guard, while the three tests in
  `security_idempotency_epoch_readback.spec.ts` are rewritten in the same commit as N1, announced in
  the PR description per `19-execution.md` section 5, because they assert a mechanism that is deleted.
- `AiComplianceService.purgeTenant` records
  `{ step: 'epoch', status: 'failed', code: 'idempotency_store_unavailable' }` when the shared write
  answers `'unknown'`, where it records `undefined` today.
- `check-ai-idempotency-one-namespace`, `check-ai-notafter-single-producer`,
  `check-ai-entrykey-no-joiner`, `check-ai-no-count-cast` and `check-ai-idempotency-store-doubles` are
  registered in `scripts/check.mjs`, each with its positive mutant red and its null mutant silent.
- `security_idempotency_key_preimage_is_injective.spec.ts` is red first, with the newline in the
  principal and not in the header key, and covers both `entryKey` and `operationMac`.
- `security_idempotency_header_validated_before_eligibility.spec.ts` is green in all four cells, with
  exactly one `guard.ai_idempotency_key` capture per cell and both rewritten callers reaching the guard
  through `clientScope`.
- `behavior_semantic_index_rows_do_not_outlive_answers.spec.ts` returns at most two live rows where the
  ring holds 24 today, driven through the injected clock.
- `behavior_batch_job_cancelled_run_is_not_completed.spec.ts` aborts mid-run and shows
  `ai_batch_job_aborted` present with `ai_batch_job_completed` absent, and
  `ai_metric_constants_bound_to_a_family.spec.ts` exists where nothing scans `FAMILY_BINDINGS` today.
- `behavior_metric_sink_swallows_a_rejecting_backend.spec.ts` uses the promoted helper, a plain arrow
  assigned to `AiBatchJobDeps.emitMetric` fails to compile, and
  `behavior_ingestion_status_narrows_every_count.spec.ts` is red first for `total`, `count`, `inserted`
  and `dimension` with the corrupt item reporting `index: null`.
- The api-extractor golden for `/jobs` is refreshed in the same change that brands the emitter and the
  counts, via `api-extractor run --local`. Nine locations close here, and `COVERAGE.md` still reads 183
  of 183.

## 7. Honesty bound

This wave makes the write side of the epoch honest and leaves the read side as it is. Bentocache
publishes the peer-L1 invalidation only when the L2 write succeeded (`build/index.js:1564-1566`) and
the bus is the same Redis, while `getShared` reads L1 first and there is no L1-bypassing read anywhere
in bentocache's public surface, so after a successful L2 rotation with the bus down a peer pod can
serve a pre-purge epoch for up to the epoch's TTL. That is the named residue of N1, closing it needs a
core `l2For(tenant)` read seam beside `cacheFor(tenant)`, which is a core change and a ticket, and the
mutant spec must not pretend otherwise.

The bentocache claims this design rests on were read from `node_modules/bentocache/build/index.js` at
1.6.1 and re-verified rather than inherited. **If a host pins a bentocache that sets
`l2CircuitBreakerDuration`, the reading "an `E_L2_CACHE_ERROR` means the shared write failed" becomes
"or the breaker was open", and `'unknown'` is then the honest answer.** That is why the verdict has
three members rather than two, and it is the whole argument against shipping a boolean here.

Two claims were never executed and one is load bearing. That the injected fault traverses
`RemoteCache#tryCacheOperation` is argued from bentocache's source and from `buildCacheStack`'s
exported shape, not from an observed rejection. And whether a stack pointed at a closed port fails fast
rather than hanging on ioredis reconnection was not verified at all; if it retries indefinitely the
spec needs an explicit `connectTimeout` and `maxRetriesPerRequest`, which
`CacheStackOptions.connection` (`packages/core/src/utils/cache.ts:14-24`) does not currently accept.
That would be a small core change and it is not designed here.

Five of this rail's guards are source scans, and a source scan constrains construction rather than
behaviour; each is paired with a behavioural mutant spec for that reason, and if only the scan lands
the invariant is a convention again. Two mechanisms are labelled honest weak in place and not only
here: N1's hand-written adapter, which a future author can make lie in one line, and N5's expiry
filter, which is behaviour and not a type. N2's code-space scan covers one file, and N3 is a build-time
construct and says so rather than claiming inexpressibility. On retention this rail sides with the
impact lens, since the published bound holds because the epoch bump orphans the semantic ring, so N5 is
argued on the call-site invariant and the hit rate. The `-1` sentinel becoming `null` in N8 is a
response-contract change and is named as one rather than counted as a fix. Of the sibling rails only
`06-extraction.md`'s material was read directly, which is what confirms that its X6 does not move the
200-answer write; the cross-references to `08-cost-quota.md`, `09-audit-chain.md` and `04-carrier.md`
were named from titles, so if a sibling defines its invariant more narrowly than its title suggests,
that cross-reference is the first thing to check.

And the bound binding the whole bundle applies here without exception. **Every claim in this document
that a guard goes red, that a spec stays green, or that a mutant is caught was read from spec source
during the design pass. Not one was verified by planting the mutant and watching the run.** Converting
those readings into observations is work item one of `18-verification.md`, and until that is done the
mechanism half of this rail is a set of hypotheses with file and line numbers attached.

## 8. Open decisions owned by the user

1. **Does the single-pod hatch ship with wave 6?** N1 makes fail-closed real for the first time, so a
   single-pod deployment that gets a working hold today starts getting a 503 whenever Redis blips, and
   per the foundation's seventh discipline rule the hatch is `ai.acknowledgeSinglePodIdempotency` plus
   an `ai:doctor` check, never a silent relaxation. Recommended: ship the hatch in the same wave,
   because otherwise the first operator to meet the new posture discovers it in production and reaches
   for the nearest config field, which is how a fail-closed default becomes fail-open by accident.
2. **Which rollout does N3 take?** Either the dual-address `hold` read, with `legacyEntryKeyV1` alive
   for exactly one release, or draining the review window, since holds live at most 360 seconds.
   Recommended: the dual-address read with a deletion ticket filed in the same PR, because the drain is
   an operational act the library cannot enforce and a host that skips it burns a paid extraction per
   in-flight approval. The cost is a second address minter in the tree for one release, which is why
   the ticket is part of the recommendation.
3. **Are N7's and N8's movements of the `/jobs` golden accepted?** `03-public-surface.md` counts
   exactly one deliberate break and `05-egress.md` already carries a further movement of published text
   as its own open decision, while this rail proposes two more: branding `AiBatchJobDeps.emitMetric`
   and `AiIngestionJobDeps.emitMetric`, which forces a hand-built deps object through
   `bridgeAiMetrics`, and moving `BatchItemReport.index` to `number | null` on
   `GET /ai/embed/jobs/:id`. Recommended: take both, export `bridgeAiMetrics` and `countOf` from
   `/jobs` beside their branded types, refresh the golden in the same change, and reconcile the
   bundle's break count in `03-public-surface.md` rather than leaving three documents each counting
   one.
4. **Does the core `l2For(tenant)` read seam get a ticket now?** It is the only thing that would close
   the peer-L1 staleness residue. Recommended: a ticket, not this wave, since it is a core change, the
   write-side lie is what this rail was asked to close, and pulling a core seam into wave 6 entangles
   the erasure ordering with a change no other consumer has asked for.
5. **Does `CacheStackOptions.connection` gain `connectTimeout` and `maxRetriesPerRequest`?** The
   fault-injection spec needs a closed port to fail fast rather than hang. Recommended: yes, as a small
   core change in the same PR as the spec, since a chaos spec that hangs is a chaos spec that gets
   skipped, and the tier is already non-gating.
6. **Are the two new epoch constants host-tunable?** Recommended: non-tunable, carrying "Not
   host-tunable" in their JSDoc per the third discipline rule, because the epoch's lifetime is a
   correctness property of the purge rather than an operator preference, and a host that shortens it
   below the entry TTL makes purged entries reachable again.
