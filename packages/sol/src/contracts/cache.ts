/**
 * CTR-02's cache contract and CTR-09's staleness vocabulary, and it imports NOTHING.
 *
 * THE CACHE IS THE ONLY ONE OF THE THREE LIBRARIES THAT ACTUALLY REACHED A GOLDEN, which is why
 * this contract is the one with a measurable before and after. `/observability` published
 * `buildCache(): BentoCache<{ cache: BentoStore }>` and `buildCacheStack(): BentoCache<...>`, so
 * `bentocache::BentoCache` and `bentocache::BentoStore` are the two `classOne` rows in
 * `packages/sol/abi-foreign-types.json`, each marked as a row this wave empties. A consumer of that
 * signature had a hard dependency on bentocache, and a third party's GENERIC was frozen as sol's
 * specification: `BentoCache<{ cache: BentoStore }>` names the library's store type inside a type
 * argument, so even the store layout was part of the published surface. Emptying those two rows
 * takes `classOneCeiling` from three to one, and the one that remains is `luxon::DateTime`, which
 * CTR-03 and `03-abi.md` section 7 both keep as permanent.
 *
 * WHAT IS WITHDRAWN RATHER THAN TRANSLATED, on the measurement the user's decision of 2026-09-22
 * asks for. `buildCache` and `buildCacheStack` are both published today and NEITHER appears in
 * `CROSSWALK.md`, which measures import sites across the workspace sol replaces: it lands `getCache`
 * with three sites and `cacheFor` with one, and lists no row for either builder. So they are
 * published surface with no measured demand and they go, the same way the tracer's three annotation
 * helpers went in item 1. `CacheStackOptions` and `CacheInstance` go with them, having no consumer
 * once the builders leave, and `CacheNamespace` is replaced by {@link TenantCache}.
 *
 * THERE WERE TWO TENANT PREFIXES AND NOW THERE IS ONE, which is a defect this contract closes
 * rather than a rename. `cacheFor` namespaced on `tenant:<id>` and `tenantCache()`, through
 * `CACHE_NAMESPACE_PREFIX` in `scope/cache_bootstrapper.ts`, namespaced on `tenant_<id>`. Both are
 * tenant-scoped caches for the same tenant and they did not share a namespace, so a value written
 * through one was invisible to the other and each tenant quietly had two caches. {@link TENANT_CACHE_PREFIX}
 * is the single answer and it is `tenant:`, which is the spelling CTR-09's own block quotes and the
 * one belonging to `cacheFor`, the call this invariant is about. Nothing is published from the
 * bootstrapper and no golden carried either prefix, so the cost is that entries cached under
 * `tenant_` on a running host are not read after an upgrade, which for a cache is a miss and not a
 * loss.
 */

/**
 * The namespace prefix for every tenant-scoped cache entry, and the only one.
 *
 * It lives in the contract rather than beside an implementation because CTR-09's scan has to be
 * able to say "a tenant-prefixed namespace built outside the adapter is a violation", and a rule
 * like that needs one spelling to point at.
 */
export const TENANT_CACHE_PREFIX = 'tenant:'

/**
 * The staleness a tenant-scoped read is willing to accept, closed so no read can leave it unstated.
 *
 * TWO MEMBERS, AND THE SECOND LANDED ON 2026-11-20 WITH THE ENTRANT THAT EARNS IT. CTR-09's guard
 * field is the rule this array answers to: "`shared-only` lands in the wave that lands a consumer
 * that enters it, it carries no `@publishedFor` tag, and if no consumer enters it the mode is
 * deleted rather than tagged". The entrant is the AI satellite's `bumpEpoch`, which rotates a
 * tenant's idempotency epoch on a GDPR purge and then reads the epoch back to confirm the rotation
 * landed. Sol still has no reader of its own that needs the mode, so the rule has not expired: if
 * that read-back ever leaves `packages/ai`, this member is deleted rather than tagged, and the
 * deletion is cheap because the adapter's catalogue makes it a compile error to leave a reader
 * behind.
 *
 * WHAT THIS DOCBLOCK SAID FOR NINE DAYS, BECAUSE THE CORRECTION IS WORTH MORE THAN THE MODE. It
 * said the entrant was "the `AiIdempotencyStore` literal in the AI satellite, which this repository
 * has not carried yet, so the mode is NOT here". The satellite was carried on 2026-11-11 and the
 * literal has been sitting in `packages/ai/src/boot/ai_provider.ts` ever since, calling this
 * contract's `read` with `'local-first'`. So the condition sol itself set for landing the mode was
 * met for nine days while two documents went on reading as though it were not, and nobody noticed,
 * because a condition written as a measurement goes stale the moment the thing it measured moves.
 * That is the third time in this repository that a finished piece of work outlived its own
 * description, which is the subject of `CLAUDE.md`'s opening section. The reading to carry from it
 * is that a contingency naming another package's state is a claim about today and has to be
 * re-measured, not inherited.
 *
 * WHY THE SECOND MODE COULD BE ADDITIVE, which is the half the one-member version got right. The
 * argument is required and has no default, so a read cannot inherit a staleness nobody chose, and
 * the adapter's catalogue is a `Record` over this array, so adding a member fails to compile until
 * a reader for it exists. Landing `shared-only` was therefore one tuple member, one catalogue entry
 * and one store, with the compiler naming the one place that had to change.
 */
export const CACHE_READ_MODES = ['local-first', 'shared-only'] as const

/** The staleness a read accepts. A caller cannot invent one, which is what closes the vocabulary. */
export type CacheReadMode = (typeof CACHE_READ_MODES)[number]

/**
 * What a tenant-scoped read answers, and the reason it is an object.
 *
 * `T | undefined` cannot tell a MISS from a stored `null` or a stored `undefined`, so a caller that
 * cached "this user has no profile" reads it back as "nothing is cached" and recomputes it for ever,
 * and a caller that caches a negative lookup to protect a slow query gets no protection at all.
 * That is `01-diagnosis.md`'s R6 shape, an absence folded into a real answer, and CTR-09's fourth
 * mechanism is this object. A discriminated union rather than `{ hit, value? }` so the compiler
 * refuses to read `value` until `hit` has been checked.
 */
export type CacheReadResult<T> = { readonly hit: true; readonly value: T } | { readonly hit: false }

/** What a caller may say about a write. */
export interface CacheWriteOptions {
  /** Time to live in milliseconds. Absent means the store's configured default. */
  ttlMs?: number
}

/**
 * Which tier of the cache took a write, closed so a writer cannot leave it unstated.
 *
 * CTR-10's vocabulary, and the write half of what {@link CACHE_READ_MODES} did for reads. A plain
 * `Promise<void>` from {@link TenantCache.write} says "no error reached you", which on this stack
 * conflates two outcomes a fail-closed caller must tell apart: the bytes are on the shared tier the
 * rest of the fleet reads, or they are in this one process's memory and nowhere else. Measured on
 * `bentocache@1.6.1`, the second is what a dead L2 produces on the configured stack, silently and by
 * design, because `RemoteCache#tryCacheOperation` swallows a remote fault into a fallback exactly
 * when the stack has a local layer to fall back on. So "it wrote" was never a fact about the fleet,
 * and a caller whose correctness rests on one, which here means a GDPR purge rotating a cache epoch,
 * had nothing to read.
 *
 * THREE MEMBERS AND NOT A BOOLEAN, which is the whole argument against the cheap version.
 * `local-only` and `unknown` are different facts and lead to different operator actions: the first
 * says the shared tier refused a write this process is holding, the second says the write cannot be
 * accounted for at all, so the caller does not know whether a retry is a retry or a first attempt.
 * Folding them loses the distinction at the one moment it is worth money. A boolean also wears the
 * widening trap: every member here is a truthy object, so a `Record` over this array is what a
 * consumer reads it through, never an `if`.
 */
// @sol-invariant CTR-10 result
export const CACHE_WRITE_TIERS = ['shared', 'local-only', 'unknown'] as const

/**
 * THERE IS DELIBERATELY NO `CacheWriteTier` ALIAS BESIDE THIS ARRAY, which is where the symmetry
 * with {@link CacheReadMode} stops and the reason is worth the four lines it costs.
 *
 * A read mode is an INPUT: `read` takes one, so the alias has a position in a signature and a host
 * needs the name to write that argument's type. A tier is only ever an OUTPUT, and the output's type
 * is {@link CacheWriteResult}, so an alias naming the three words has no position anywhere. The one
 * thing a consumer does with the words is key a total `Record` on them, and the foundation's second
 * trap says that `Record` is keyed on `(typeof CACHE_WRITE_TIERS)[number]` and never on a published
 * union, because a union a later release widens does not fail to compile at the map. So the array is
 * the published surface and the alias would be a name with no reader, which this repository withdraws
 * rather than ships.
 */

/**
 * What a tier-reporting write answers.
 *
 * A result object rather than a rejection, and that is a deliberate asymmetry with
 * `read(key, 'shared-only')`, which rejects where the shared layer cannot be consulted. A read that
 * cannot reach the shared tier has no answer to give, so a rejection is the whole of it. A write
 * that cannot reach the shared tier HAS a partial outcome, the local copy, and a caller's next move
 * depends on which one happened, so the outcome is a value and not a control-flow accident. That is
 * CTR-09's fourth mechanism, the one that put a result object in front of `T | undefined`, applied
 * to the other direction.
 *
 * The two failing members carry a `reason` for the same purpose the read's `unreachable` does: it is
 * what an operator chasing a refused purge reads, and a caller that maps it into its own failure
 * vocabulary has something to put in the message beside the code.
 */
export type CacheWriteResult =
  | { readonly tier: 'shared' }
  | { readonly tier: 'local-only'; readonly reason: string }
  | { readonly tier: 'unknown'; readonly reason: string }
// The span covers the array AND the union, because the property CTR-10 asks for is that the two
// cannot drift: a member added to one and not the other is a tier a consumer's total `Record` cannot
// be made to decide about, which is the defect of the PAIR rather than of either declaration. It is
// the same span shape CTR-08's record anchor takes, and for the same reason.
// @sol-invariant-end CTR-10

/**
 * A tenant's cache, as handed back by `cacheFor`.
 *
 * Every key reaching it is already inside that tenant's namespace, which is what makes an accidental
 * cross-tenant read unspellable here: the handle has no way to address another tenant's prefix and
 * the prefix is applied by the adapter from a validated id.
 */
export interface TenantCache {
  /**
   * Read one key, stating the staleness accepted.
   *
   * The mode is required and the answer separates a miss from a stored null, which are CTR-09's
   * first and fourth mechanisms. The mode sits HERE, on the read, rather than on `cacheFor`, and
   * that is a divergence from CTR-09's mechanism paragraph worth naming: that paragraph says "every
   * existing call site of `cacheFor` fails to typecheck on arity". Measured first: `cacheFor` has no
   * caller at all inside sol, and the one caller any census here measures, the AI satellite's
   * `AiIdempotencyStore`, calls `cacheFor(tenantId).get` and `.set`. So the arity break lands on
   * `.get`, which is the READ, and putting the mode on the handle instead would have let one handle
   * serve many reads under a staleness chosen once somewhere else, which is the thing the required
   * argument exists to prevent.
   *
   * WHAT THE TWO MODES MEAN, in the terms a caller has to decide between.
   * `local-first` reads the process's own layer first and the shared layer only on a local miss,
   * which is what a cache is for. `shared-only` reads the shared layer and never the local one, so
   * what it answers is a fact about what the other processes in the fleet can see. The second is
   * not a faster or slower version of the first: it is the only way to ask a question whose answer
   * a value this process wrote a microsecond ago must not be allowed to supply.
   *
   * THREE OUTCOMES, AND A `shared-only` CALLER HAS TO HANDLE ALL THREE. A hit is the shared layer's
   * value. A miss is `{hit: false}`. And this promise REJECTS where the shared layer could not be
   * consulted at all, which on the stack serving `shared-only` is what a dead L2 produces by
   * default: measured against `bentocache@1.6.1`, `RemoteCache#tryCacheOperation` swallows an L2
   * fault into a fallback value only when the stack has a local layer to fall back on, so the stack
   * built without one throws `E_L2_CACHE_ERROR` instead, with no option passed and nothing
   * configured. That is why the fail-closed posture of section 4's fifth row is structural in the
   * same sense the bypass is, and why a `shared-only` caller gets a rejection rather than a cheerful
   * miss when Redis is down.
   *
   * THE ONE THING A MISS DOES NOT TELL YOU, stated here because it is the trap. A host without the
   * optional peer has no shared layer at all, and on that host every `shared-only` read is a miss,
   * by CTR-09's own fail posture: the one thing the mode must never do is answer with the local
   * value. So `{hit: false}` means "the shared layer has no value for this key, OR this process has
   * no shared layer", and a caller that treats a miss as a VALUE (the absence of a purge, say, or a
   * zero) has written the R6 shape the result object exists to remove. A miss is safe to compare
   * against something the caller itself wrote, which is what the entrant does, and unsafe to read as
   * an answer. Refusing the read instead was considered and rejected: a cache read that throws on a
   * host that simply has not installed `bentocache` would turn an optional peer into a hard
   * dependency, which is the whole of CTR-01.
   */
  read<T>(key: string, mode: CacheReadMode): Promise<CacheReadResult<T>>

  /** Write one key. */
  write<T>(key: string, value: T, options?: CacheWriteOptions): Promise<void>

  /**
   * Write one key and say which tier took it. CTR-10, and the write half of CTR-09's mode.
   *
   * It exists because {@link TenantCache.write} cannot answer the only question a fail-closed
   * writer has.
   * `write` resolves when no error reached the caller, and on the configured stack a dead shared
   * layer produces exactly that: the local layer takes the value, the remote fault is swallowed, and
   * the call resolves having landed the bytes in one process. For a cache that is the right posture
   * and it is why `write` keeps it. For a caller rotating a tenant's cache epoch on an erasure it is
   * the R6 shape, an absence of knowledge wearing the shape of success, and the one it costs money.
   *
   * WHAT IT DOES, in order, because the order is the mechanism. The configured stack is written
   * FIRST, so a tier-reporting write keeps what the ordinary one buys: the local layer is warmed and
   * the invalidation bus is given its chance to publish. Then the same key and the same value go
   * through the shared store, the one built with no local layer, whose dead-L2 posture is a rejection
   * rather than a fallback. The tier is the conjunction: both acknowledge and the answer is `shared`;
   * the configured stack acknowledges and the shared store refuses and the answer is `local-only`,
   * which is then literally true of where the bytes are; the configured stack refuses and the answer
   * is `unknown`, because a process whose own local write failed cannot account for anything.
   *
   * **A `shared` TIER IS NOT A PROMISE THAT THE OTHER PROCESSES HAVE BEEN TOLD, and an earlier
   * version of this paragraph said it was.** The closing round of 2026-11-20 measured the bus:
   * `CacheStack.set` gates its publish on its OWN L2 client's success (`index.js:1564`), and that
   * success is swallowed into a `false` the method then hides by returning `true` regardless. So
   * where the configured stack's remote leg fails while the shared store's succeeds, the bytes are
   * on the shared tier and no invalidation was published, and nothing in this method can observe the
   * difference. What a `shared` tier means is exactly what it says: the shared layer holds these
   * bytes, so a process that READS that layer will see them. A peer still holding an older value in
   * its own local layer learns nothing from this call, which is why a reader whose correctness
   * depends on the answer reads the shared layer rather than its own.
   *
   * THE SECOND WRITE IS THE SAME BYTES TO THE SAME KEY, which is only sound because both stores
   * address one keyspace: the key is `prefix:key` from the OPTIONS rather than from the store name,
   * neither store sets a prefix, so the shared store's write is an idempotent re-put of what the
   * first one already sent. The cost is one extra round trip on a path that runs on an erasure and
   * not on a request.
   *
   * THE ONE FALSE ANSWER IT CAN GIVE, stated rather than discovered later. Where the configured
   * stack's remote leg succeeds and the shared store's write then fails for a reason of its own, the
   * answer is `local-only` while the bytes are in fact shared. That is a false NEGATIVE, so a
   * fail-closed caller refuses and retries something that had already landed, which for an
   * idempotent re-put costs a round trip. The opposite error, reporting `shared` for bytes that are
   * not, is the one this method exists to make impossible, and it cannot happen without the shared
   * store's own acknowledgement.
   *
   * ON A HOST WITHOUT THE PEER the answer is `local-only` and never a rejection, which keeps CTR-01:
   * an optional peer does not become a hard dependency because a caller wanted a tier. The caller
   * decides what to do with that, and a fail-closed one refuses, which is the posture section 4c
   * records and the reason the AI satellite's single-pod hatch exists.
   */
  writeShared<T>(key: string, value: T, options?: CacheWriteOptions): Promise<CacheWriteResult>

  /**
   * Whether this process has a shared cache layer at all, which is a fact about the DEPLOYMENT.
   *
   * IT EXISTS BECAUSE THE CLOSING ROUND OF 2026-11-20 MEASURED WHAT HAPPENS WITHOUT IT, and four
   * lenses found the same thing independently. A `shared-only` READ on a host with no peer answers a
   * MISS, by CTR-09's fail posture, and a miss is indistinguishable from "the shared layer has no
   * value for this key". CTR-09's own method docblock names that as the trap and says a caller may
   * compare a miss against something it wrote itself and must never read it as an answer. The AI
   * satellite's first fail-closed reader did exactly the forbidden thing: it read the miss as "this
   * tenant's cache epoch has never been rotated", so on a host with no peer its fail-closed keyspace
   * was pinned to the never-bumped epoch and NO purge could ever move it, while a purge reported
   * success. A paid, PII-bearing answer stayed collectable after a certified erasure.
   *
   * The repair needs one fact and not a second vocabulary: whether a shared layer EXISTS. Where it
   * does, a fail-closed caller must not accept a local answer, because the fleet is real and cannot
   * see it. Where it does not, the local layer IS the fleet, sol has already announced that loudly
   * through {@link TenantCache.read}'s degraded posture, and refusing is a refusal to operate rather
   * than a control. One predicate, read by both the write and the read, is what keeps the two from
   * disagreeing about which layer this deployment's answers live in.
   *
   * It is `Promise`-shaped because the peer is resolved lazily, once per process, exactly as every
   * other member here resolves it. The answer cannot change during a process's life: it is the
   * presence of a package and a parseable configuration, not the reachability of a server. **A
   * caller must not read `'present'` as "the shared layer is up"**: that is what `writeShared`'s
   * tier and `read`'s rejection answer, and conflating the two would rebuild the defect above with
   * the arrow reversed.
   */
  sharedTier(): Promise<'present' | 'absent'>

  /** Drop one key. Resolves whether or not it was there. */
  forget(key: string): Promise<void>

  /** Drop every key in this tenant's namespace. */
  clear(): Promise<void>
}

/**
 * The process-wide cache, which is NOT tenant-scoped and cannot be made so.
 *
 * It deliberately has no `namespace` method, and that is stronger than CTR-09 predicted. That block
 * says the residue it cannot close is `getCache().namespace('tenant:' + id).get(key)` remaining one
 * line, caught "by the scan rather than by the compiler". With no such method on the published type
 * that line does not compile anywhere inside this package, so within sol the compiler does close it
 * and the scan's subject is the rest of the workspace, where a satellite may still carry the old
 * spelling against the old surface. A door that can be shut is worth shutting even when the
 * document that named it expected it to stay open.
 */
export interface SharedCache {
  /** Read one process-wide key. Shared across tenants, so the key must not be tenant data. */
  read<T>(key: string): Promise<CacheReadResult<T>>

  /** Write one process-wide key. */
  write<T>(key: string, value: T, options?: CacheWriteOptions): Promise<void>

  /** Drop one process-wide key. */
  forget(key: string): Promise<void>
}
