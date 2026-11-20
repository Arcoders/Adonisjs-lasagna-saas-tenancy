import { getConfig } from '../config.js'
import { assertNever } from '../sdk/assert_never.js'
import { assertSafeIdentifier } from '../sdk/guarded_identifier.js'
import {
  TENANT_CACHE_PREFIX,
  type CacheReadMode,
  type CacheReadResult,
  type CacheWriteOptions,
  type CacheWriteResult,
  type SharedCache,
  type TenantCache,
} from '../contracts/cache.js'

/**
 * CTR-02's cache adapter, and the only file in this package that names `bentocache`.
 *
 * NO `import type` AT THE TOP AT ALL, which is the difference from the breaker's and the queue's
 * adapters and is worth the sentence. Those two name a library type in a position the compiler
 * needs: the breaker holds opossum's constructor and the queue holds `Queue` in a private map. Here
 * the library's objects never reach a field or a signature, because every one of them is consumed
 * inside the closure that builds it and what escapes is a `TenantCache` or a `SharedCache`. So this
 * module names `bentocache` in exactly three places and all three are dynamic `import()`
 * specifiers. The consequence is the one CTR-02 is for: there is no type-level path from this
 * package's surface to that library, not even an erased one.
 *
 * THREE SPECIFIERS AND NOT ONE, because the drivers ship as their own entry points.
 * `bentocache` carries `BentoCache` and `bentostore`, `bentocache/drivers/memory` the memory driver
 * and `bentocache/drivers/redis` the Redis store and bus. All three are loaded together and ALL
 * THREE must resolve, since a stack with the memory driver and no Redis one is not a degraded
 * version of the configured stack, it is a different stack with different correctness. A partial
 * resolution is therefore treated as absence.
 *
 * TWO STORES IN ONE PROVIDER, WHICH IS HOW CTR-09'S SECOND MODE IS SERVED. `local-first` reads the
 * configured stack, local layer first. `shared-only` reads a second store built with NO L1 LAYER AT
 * ALL, which is what makes the bypass structural rather than a flag the library may or may not
 * honour. Four readings of `bentocache@1.6.1`'s compiled build say the same thing from four sides
 * and all four are load-bearing here, so they are written down rather than remembered:
 *
 *   1. `CacheStackDrivers` declares `l1Driver` and `l2Driver` both optional (`:969-970`) and
 *      `CacheStack` constructs a local cache only inside `if (drivers.l1Driver)` (`index.js:1450`),
 *      so a store entry with no `useL1Layer` call produces a stack whose `l1` is `undefined`.
 *   2. `Cache#get` (`:561-574`) reads `this.#stack.l1?.get` first and, on an L2 hit, warms the local
 *      layer through `this.#stack.l1?.set`. Both are optional chains, so on the shared store the
 *      read consults no local layer AND populates none, which is the half a flag could not buy: a
 *      `shared-only` read does not leave a value behind for the next `local-first` read to hit.
 *   3. `RemoteCache#tryCacheOperation` (`:1352`) swallows an L2 fault into a fallback value when
 *      `suppressL2Errors` is undefined and the stack HAS a local backup, and throws
 *      `E_L2_CACHE_ERROR` otherwise. The flag is `!!this.l1`, passed at construction (`:1457`). So
 *      the two stores take opposite postures towards a dead Redis with nothing configured and no
 *      option passed: the configured stack serves its local value, and the shared store refuses.
 *      That is section 4's fifth row, fail-closed, and it is structural in the same sense as 1.
 *   4. A key is `prefix:key` from `BaseDriver.getItemKey`, and the prefix comes from the OPTIONS
 *      rather than from the store name (`index.js:1799-1810`). Neither store sets one, so both
 *      address the same Redis keys and a value written through the configured stack is what the
 *      shared store reads. Without that the mode would be a different keyspace wearing the name of
 *      a bypass, which would miss in silence for ever.
 *
 * The shared store takes NO BUS, and that is the one place these two stores differ for a reason
 * that is not about L1. A bus exists to tell other processes to drop a local copy; a store with no
 * local copy has nothing to be told and nothing to tell, and `CacheStack` only wires one up to a
 * cache it has (`:1459`). Giving it one would open a second Redis subscription that manages
 * nothing. Writes still go through the configured stack, so the invalidation the fleet depends on is
 * unchanged by the second store's existence.
 *
 * WHAT THE SENTENCE ABOVE USED TO CLAIM AND WHY IT WAS TOO STRONG, corrected by the closing round of
 * 2026-11-20. It read "which still publishes", as though a write through the configured stack were a
 * published invalidation. The publish is CONDITIONAL: `CacheStack.set` sets `l2Success` from its own
 * remote leg (`:1562`) and publishes only `if (this.l2 && l2Success || !this.l2)` (`:1564`), then
 * returns `true` regardless (`:1568`). So a remote leg that failed is swallowed twice over, once
 * into the local value and once into a publish that does not happen, and nothing a caller can read
 * says so. That is a property this adapter inherits rather than introduces, and it is the reason a
 * reader whose correctness depends on what the fleet can see reads the shared store instead of
 * trusting that it was told.
 *
 * THE DEGRADED STACK IS SECTION 4'S THIRD POSTURE, fail-open ANNOUNCED, and the announcement is the
 * mechanism rather than a courtesy. Without the peer the cache is an in-process map with expiry: one
 * pod stays correct, and several pods have no bus, so a write on one is invisible to the others and
 * every other pod serves a stale read until the entry expires. That is a correctness downgrade and
 * not a performance one, which is why this row is not an ordinary fail-open: the operator is told,
 * once, loudly, through {@link announceDegradation}. Section 4's own words are that fail-open with an
 * announcement is a third posture and not a softer fail-open, "because without it this row would be
 * a silent correctness downgrade, which is exactly the R6 family".
 *
 * EVERY VALUE IS STORED IN AN ENVELOPE, and that is what makes CTR-09's result object honest.
 * `bentocache`'s `get` answers `T`, resolving a missing key to `undefined` or to a `defaultValue`,
 * so a stored `null` and a stored `undefined` are indistinguishable from a miss at the library's
 * boundary. Its `defaultValue` is typed `Factory<T>`, so a sentinel would be at the mercy of whether
 * the library calls or returns it. Writing `{ v: value }` instead settles it without depending on
 * any of that: `undefined` back from the library is a MISS, and anything else is a hit whose value
 * is `v`, including when `v` is `null`. The cost is one wrapper object per entry in the serialised
 * payload, and the cost of not doing it is the R6 shape CTR-09's fourth mechanism exists to remove.
 */

/** What a stored value is wrapped in, so a miss and a stored null stay distinguishable. */
interface Envelope<T> {
  v: T
}

/** The slice of ONE of the library's stores this adapter uses. Narrow on purpose. */
interface CacheStoreLike {
  namespace(namespace: string): CacheStoreLike
  get<T>(options: { key: string }): Promise<T>
  set(options: { key: string; value: unknown; ttl?: number }): Promise<boolean>
  delete(options: { key: string }): Promise<boolean>
  clear(options?: { prefix?: string }): Promise<void>
}

/**
 * The slice of the library's cache provider this adapter uses.
 *
 * It carries `use` and nothing else of its own, because EVERY OTHER MEMBER IT HAS IS A PROXY TO ITS
 * DEFAULT STORE (`index.js:1856-1871`, each one `return this.use().<member>`). Before the second
 * store existed that proxy was convenient and invisible; with two stores it is the place a bug
 * would live, since `library.get(...)` reads whichever store the config happens to name as default
 * and says so nowhere. So this adapter never calls a proxied member: every path names its store
 * through `use`, including the configured one.
 */
interface CacheProviderLike extends CacheStoreLike {
  use(store: CacheStoreName): CacheStoreLike
}

/**
 * The two stores one process builds, and the only two names `use` is ever given.
 *
 * `cache` is the configured stack and the provider's default. `shared` is the L2-only one serving
 * `shared-only`. They are constants rather than literals at the call sites because the name appears
 * in the construction, in the catalogue and in the read, and three spellings of one string is how a
 * third store arrives by accident.
 */
const DEFAULT_STORE = 'cache'
const SHARED_STORE = 'shared'

type CacheStoreName = typeof DEFAULT_STORE | typeof SHARED_STORE

/** The seams a spec injects. `loadLibrary` is how a case reaches the degraded posture. */
export interface CacheSeams {
  /** Resolves the library's cache provider, or null when the peer is not installed. */
  loadLibrary?: () => Promise<CacheProviderLike | null>
  /** Current epoch milliseconds, for the in-memory fallback's expiry. */
  now?: () => number
  /** Where the degradation announcement goes. */
  announce?: (message: string) => void
}

const lazyLogger = () =>
  import('@adonisjs/core/services/logger').then((m) => m.default).catch(() => null)

/**
 * Say once, loudly, that the cache is degraded.
 *
 * Once per process, because the alternative is a line per read and an operator who filters it. The
 * flag is module state for the same reason the library memo is: a second cache object in one process
 * is still one process, and the operator needs the fact rather than a count of the objects that
 * noticed it.
 */
let announced = false

function announceDegradation(announce?: (message: string) => void): void {
  if (announced) return
  announced = true
  const message =
    '@adonisjs-lasagna/sol: the optional peer `bentocache` is not installed, so the tenant cache is ' +
    'an IN-PROCESS map with no shared layer and no invalidation bus. One process stays correct. ' +
    'Two or more will serve STALE reads to each other until entries expire, because a write on one ' +
    'is invisible to the rest. This is a correctness downgrade and not a performance one. Run ' +
    '`npm i bentocache` to restore the shared layer, or run a single process on purpose.'
  if (announce) {
    announce(message)
    return
  }
  void lazyLogger().then((l) => {
    if (l) l.warn(message)
    // No logger means no booted app, which is a unit test or a bare script rather than a serving
    // process, and `console.warn` is the only thing left that an operator could possibly see.
    else console.warn(message)
  })
}

/** Reset the announcement latch. For a case that needs to observe it firing again. */
export function resetCacheAnnouncementForTesting(): void {
  announced = false
}

/**
 * The lazy import, memoised so a process resolves the library once.
 *
 * All three specifiers are required and the memo holds the promise, so racing first reads share one
 * import. A partial resolution answers null for the reason the module docblock gives: a stack with a
 * local layer and no shared one is a different stack, not a degraded one, and building it silently
 * is how a fleet starts serving per-pod caches while believing it has a shared one.
 */
let libraryPromise: Promise<CacheProviderLike | null> | null = null

function loadBentocache(): Promise<CacheProviderLike | null> {
  libraryPromise ??= (async () => {
    // One `.catch(() => null)` per specifier, which is the shape CTR-02's statement names and the
    // shape CTR-01's scan can read without scope analysis. A single try/catch around all three
    // handles absence just as well and is invisible to a rule that looks at the import expression.
    const [core, memory, redis] = await Promise.all([
      import('bentocache').catch(() => null),
      import('bentocache/drivers/memory').catch(() => null),
      import('bentocache/drivers/redis').catch(() => null),
    ])
    if (
      !core?.BentoCache ||
      !core?.bentostore ||
      !memory?.memoryDriver ||
      !redis?.redisDriver ||
      !redis?.redisBusDriver
    ) {
      return null
    }
    // The try covers the CONSTRUCTION and nothing else, because a throw here is not absence: a
    // malformed Redis coordinate or a driver rejecting its options is a configuration fault, and
    // folding it into the same null as a missing package would announce a degradation whose real
    // cause is a typo in the host's config. It still answers null, because a cache that cannot be
    // built is a cache this process does not have, and the announcement says what to check.
    try {
      const { redis: conn, l1MaxSizeBytes } = cacheSettings()
      const connection = {
        host: conn.host,
        port: conn.port,
        username: conn.username ?? undefined,
        password: conn.password ?? undefined,
        db: conn.db ?? 0,
        connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      }
      return new core.BentoCache({
        default: DEFAULT_STORE,
        stores: {
          [DEFAULT_STORE]: core
            .bentostore()
            .useL1Layer(memory.memoryDriver({ maxSize: l1MaxSizeBytes }))
            .useL2Layer(redis.redisDriver({ connection }))
            .useBus(redis.redisBusDriver({ connection })),
          // CTR-09's `shared-only`. No `useL1Layer` call and no `useBus` call, for the reasons the
          // module docblock measures: the absent local layer is what makes the bypass structural and
          // what makes a dead L2 throw here while the stack above serves its local value.
          [SHARED_STORE]: core.bentostore().useL2Layer(redis.redisDriver({ connection })),
        },
      }) as unknown as CacheProviderLike
    } catch {
      return null
    }
  })()
  return libraryPromise
}

/** Forget the memoised import. For a case that needs the resolution to happen again. */
export function resetCacheLibraryMemoForTesting(): void {
  libraryPromise = null
}

/** The L1 budget, which was `buildCacheStack`'s one option and is now a constant with a reason. */
const DEFAULT_L1_MAX_BYTES = 5 * 1024 * 1024

/**
 * How long the client waits for a socket.
 *
 * It is CTR-10's and not the cache's, which is why it arrives with the tier-reporting write rather
 * than having been here all along. The AI bundle asked for it as an option on a
 * `CacheStackOptions.connection` that this contract withdrew, so this is where it lands instead.
 * Against a blackholed server, where packets are dropped rather than refused, ioredis waits its
 * default ten seconds per connect attempt; five bounds that at no measured cost, since nothing on a
 * local-network Redis needs longer to answer a SYN.
 *
 * **IT ARRIVED WITH A SECOND CONSTANT, `maxRetriesPerRequest: 1`, AND THAT ONE IS WITHDRAWN.** The
 * closing round of 2026-11-20 measured it from four sides and the argument for it did not survive:
 *
 *   - An ordinary `TenantCache.write` spanning a 1.5 second Redis blip went from **slow and
 *     correct** (1534 ms, the value on the shared tier, the bus publish sent) to **fast and silently
 *     wrong** (76 ms, nothing on the shared tier, NO publish, no return value and no announcement,
 *     because `write` answers `void` and `CacheStack.set` returns `true` regardless). That is host
 *     application code diverging its own fleet on a half-second hiccup, and it is not the AI path.
 *   - The window for a floating `MaxRetriesPerRequestError`, which is `bentocache`'s own un-awaited
 *     promise and is PRE-EXISTING, moved from about 11.3 seconds of outage to about half a second.
 *     Node's default for an unhandled rejection is fatal and nothing in this workspace registers a
 *     handler.
 *   - The AI satellite's 428 review hold, which mints AFTER the provider has been paid, went from
 *     riding out a two second blip to a 503 whose documented retry re-runs the extraction at full
 *     price.
 *
 * What it bought was real and is given up deliberately: a degraded `local-first` read answered in
 * 125 ms with it and 10831 ms without. The trade taken is that a cache read may be slow during an
 * outage, which is the posture every path in this product has always had, rather than every host
 * acquiring a new silent failure mode so that one fail-closed caller gets a faster refusal. The
 * bound a fail-closed caller still has is ioredis's own retry budget, which is the same budget the
 * rest of the cache has always run on.
 */
const REDIS_CONNECT_TIMEOUT_MS = 5_000

/** A failure's own sentence, for the `reason` CTR-10's two failing tiers carry. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function cacheSettings() {
  const cache = getConfig().cache
  return { redis: cache.redis, l1MaxSizeBytes: DEFAULT_L1_MAX_BYTES }
}

/**
 * The in-process cache a host without the peer gets.
 *
 * A map with per-key expiry, swept lazily on read rather than on a timer: a timer here would be a
 * libuv handle this package would then owe the shutdown path, and `shutdown_handles.ts` records
 * that the queue is the only thing owning one. The size is unbounded, which is declared rather than
 * hidden: the configured L1 budget is a byte ceiling the library enforces and nothing here can
 * measure a value's serialised size without serialising it, so a host running degraded is running
 * with its cache bounded by its TTLs. That is one more reason the announcement exists.
 */
function memoryStore(now: () => number) {
  const entries = new Map<string, { value: unknown; expiresAt: number | null }>()
  return {
    get(key: string): { found: boolean; value: unknown } {
      const entry = entries.get(key)
      if (!entry) return { found: false, value: undefined }
      if (entry.expiresAt !== null && entry.expiresAt <= now()) {
        entries.delete(key)
        return { found: false, value: undefined }
      }
      return { found: true, value: entry.value }
    },
    set(key: string, value: unknown, ttlMs?: number): void {
      entries.set(key, { value, expiresAt: ttlMs === undefined ? null : now() + ttlMs })
    },
    delete(key: string): void {
      entries.delete(key)
    },
    clearPrefix(prefix: string): void {
      for (const key of [...entries.keys()]) if (key.startsWith(prefix)) entries.delete(key)
    },
  }
}

/** One process's fallback store, shared by every handle so two tenants see one cache. */
let fallbackStore: ReturnType<typeof memoryStore> | null = null

function sharedFallback(now: () => number) {
  fallbackStore ??= memoryStore(now)
  return fallbackStore
}

/** Drop the fallback store. For a case that wants a cold cache. */
export function resetCacheFallbackForTesting(): void {
  fallbackStore = null
}

/**
 * What a process with no library answers for one mode, as a word rather than as a comment.
 *
 * `local-fallback` reads the in-process map, which is the whole of a degraded host's cache and the
 * right answer for a mode whose name promises a local layer first. `miss` is CTR-09's fail posture
 * for `shared-only`: a host with no peer has no shared layer, and the one thing that mode must never
 * do is answer with the local value, so it answers `{hit: false}`. Refusing instead would make an
 * optional peer a hard dependency for anybody entering the mode, which is the whole of CTR-01.
 */
type DegradedAnswer = 'local-fallback' | 'miss'

/**
 * How each read mode is served, as a `Record` over the closed array.
 *
 * THIS IS CTR-09'S FIRST MECHANISM and the reason it is a `Record` and not a `switch` with a
 * default: adding a member to `CACHE_READ_MODES` fails to compile HERE until a reader exists for it,
 * where a default arm would silently serve the new mode as whatever the default happened to be. A
 * mode names BOTH facts that distinguish it, which is the shape the second member taught: the store
 * that answers it, and what a process with no library answers. The first version of this catalogue
 * mapped a mode to a reader function and had to live inside the factory closure, which is why
 * `SERVED_CACHE_READ_MODES` below could only ever restate the contract instead of measuring the
 * adapter.
 */
const MODE_SERVICE: Record<CacheReadMode, { store: CacheStoreName; degraded: DegradedAnswer }> = {
  'local-first': { store: DEFAULT_STORE, degraded: 'local-fallback' },
  'shared-only': { store: SHARED_STORE, degraded: 'miss' },
}

/**
 * The modes this adapter serves, DERIVED FROM THE CATALOGUE rather than from the contract.
 *
 * It was `= CACHE_READ_MODES` until 2026-11-20, and its docblock said it was "exported so a case can
 * assert the catalogue is total". A case asserting that would have compared the contract's array
 * with itself: the value could not disagree with the thing it was meant to be checked against, so
 * the only honest result was a tautology, and the symbol had no reader anywhere in the workspace to
 * discover that with. A table is not proof of itself, which is the third instrument in this
 * repository to be caught restating its subject instead of measuring it. Reading the keys of
 * `MODE_SERVICE` makes the assertion worth making, because the catalogue is the thing that can
 * actually be missing an entry, and the compiler is what stops it.
 */
export const SERVED_CACHE_READ_MODES: readonly CacheReadMode[] = Object.keys(
  MODE_SERVICE
) as readonly CacheReadMode[]

function createCache(seams: CacheSeams = {}): {
  cacheFor: (tenant: { id: string } | string) => TenantCache
  shared: SharedCache
} {
  const now = seams.now ?? (() => Date.now())
  const load = seams.loadLibrary ?? loadBentocache

  /**
   * Read one fully qualified key through the store a mode names.
   *
   * The degraded arm is a total switch over `DegradedAnswer` and not an `if`, because this is the
   * one place where the two modes have to differ in a process that has no shared layer to differ
   * about, and a third mode arriving with a third answer must not inherit either of these two.
   */
  async function readKey(
    key: string,
    service: { store: CacheStoreName; degraded: DegradedAnswer }
  ): Promise<CacheReadResult<unknown>> {
    const library = await load()
    if (library === null) {
      announceDegradation(seams.announce)
      switch (service.degraded) {
        case 'local-fallback': {
          const hit = sharedFallback(now).get(key)
          return hit.found
            ? { hit: true, value: (hit.value as Envelope<unknown>).v }
            : { hit: false }
        }
        case 'miss':
          return { hit: false }
        default:
          return assertNever(service.degraded, 'cache degraded answer')
      }
    }
    const stored = await library.use(service.store).get<Envelope<unknown> | undefined>({ key })
    return stored === undefined ? { hit: false } : { hit: true, value: stored.v }
  }

  async function writeKey(key: string, value: unknown, options?: CacheWriteOptions): Promise<void> {
    const envelope: Envelope<unknown> = { v: value }
    const library = await load()
    if (library === null) {
      announceDegradation(seams.announce)
      sharedFallback(now).set(key, envelope, options?.ttlMs)
      return
    }
    // The configured stack, which is the only store the ordinary write goes through. Both stores
    // address the same keys, so this write is what a `shared-only` read answers with once the L2 has
    // it, and it is where the invalidation bus gets its chance to publish. Its chance and not its
    // promise: the publish is gated on this stack's own remote leg succeeding, and `set` hides that
    // by resolving `true` either way, which the module docblock measures.
    await library
      .use(DEFAULT_STORE)
      .set({ key, value: envelope, ...(options?.ttlMs ? { ttl: options.ttlMs } : {}) })
  }

  /**
   * Write one fully qualified key through both stores and report which tier acknowledged it.
   *
   * CTR-10's mechanism. The contract's own docblock carries the argument for the order and for the
   * three answers; what is worth saying at the code is why each branch is shaped the way it is.
   *
   * A `false` return is treated exactly like a rejection, in both positions. Measured on
   * `bentocache@1.6.1`, `CacheStack.set` computes `l2Success`, uses it only to gate the bus publish
   * and returns `true` regardless (`index.js:1562-1568`), so neither call is expected to answer
   * `false` at all and this is the conservative reading rather than a live branch: a library that
   * starts reporting a refused write through its return value must not be read as having stored
   * anything. That is the one direction this method is not allowed to get wrong.
   *
   * **THE `unknown` TIER IS EFFECTIVELY DEAD HERE AND THAT IS RECORDED RATHER THAN HIDDEN**, which
   * the closing round of 2026-11-20 measured from two sides. Reaching it needs the CONFIGURED
   * stack's `set` to reject or answer `false`, and with this library it does neither: it never
   * awaits the local write, it swallows every remote fault when an L1 exists, and `return true` is
   * its only exit. A ten megabyte value into a five megabyte L1 still resolved `true`. So the arm
   * stays because the reading above says it must, and the tier earns its place one layer up, in the
   * AI satellite's adapter, whose outer `catch` is the live producer of it.
   *
   * The degraded arm answers `local-only` rather than rejecting, which the contract argues from
   * CTR-01, and it writes the fallback map first so the answer stays true of where the bytes are.
   */
  async function writeSharedKey(
    key: string,
    value: unknown,
    options?: CacheWriteOptions
  ): Promise<CacheWriteResult> {
    const envelope: Envelope<unknown> = { v: value }
    const ttl = options?.ttlMs ? { ttl: options.ttlMs } : {}
    const library = await load()
    if (library === null) {
      announceDegradation(seams.announce)
      sharedFallback(now).set(key, envelope, options?.ttlMs)
      return {
        tier: 'local-only',
        reason:
          'the cache peer is not installed in this process, so there is no shared tier to write to',
      }
    }
    try {
      const stored = await library.use(DEFAULT_STORE).set({ key, value: envelope, ...ttl })
      if (!stored) {
        return {
          tier: 'unknown',
          reason: 'the configured cache stack did not acknowledge the write',
        }
      }
    } catch (error) {
      return { tier: 'unknown', reason: reasonOf(error) }
    }
    try {
      const stored = await library.use(SHARED_STORE).set({ key, value: envelope, ...ttl })
      if (!stored) {
        return { tier: 'local-only', reason: 'the shared store did not acknowledge the write' }
      }
    } catch (error) {
      return { tier: 'local-only', reason: reasonOf(error) }
    }
    return { tier: 'shared' }
  }

  async function forgetKey(key: string): Promise<void> {
    const library = await load()
    if (library === null) {
      announceDegradation(seams.announce)
      sharedFallback(now).delete(key)
      return
    }
    await library.use(DEFAULT_STORE).delete({ key })
  }

  /**
   * The namespace for a tenant, and the ONLY place in the package that builds one.
   *
   * The id goes through `assertSafeIdentifier` first, which is the guard the carried code already
   * applied in two places: a crafted id could otherwise escape the prefix or interpolate Redis
   * metacharacters, and then one tenant addresses another's keys. CTR-09's scan holds that this
   * function is the only builder, which is what makes the guard unavoidable rather than remembered.
   */
  function namespaceFor(id: string): string {
    assertSafeIdentifier(id, 'tenant id')
    return `${TENANT_CACHE_PREFIX}${id}`
  }

  return {
    cacheFor(tenant: { id: string } | string): TenantCache {
      const id = typeof tenant === 'string' ? tenant : tenant.id
      const prefix = `${namespaceFor(id)}:`
      return {
        async read<T>(key: string, mode: CacheReadMode): Promise<CacheReadResult<T>> {
          // The catalogue rather than a branch, so an unserved mode cannot reach a default. The
          // lookup is total over the closed array by construction. Nothing is caught here: where
          // the shared store cannot reach its L2 the library throws, and a caller that asked for
          // `shared-only` is asking a question a swallowed fault would answer wrongly.
          return (await readKey(`${prefix}${key}`, MODE_SERVICE[mode])) as CacheReadResult<T>
        },
        write<T>(key: string, value: T, options?: CacheWriteOptions): Promise<void> {
          return writeKey(`${prefix}${key}`, value, options)
        },
        writeShared<T>(
          key: string,
          value: T,
          options?: CacheWriteOptions
        ): Promise<CacheWriteResult> {
          return writeSharedKey(`${prefix}${key}`, value, options)
        },
        async sharedTier(): Promise<'present' | 'absent'> {
          // The peer's PRESENCE and never its reachability, which the contract says in those words.
          // `load()` answers null for an absent package or a configuration the drivers refuse, and
          // both of those are "this process has no shared layer"; a server that is down is a present
          // layer that cannot be reached, and that is what the write's tier and the read's rejection
          // are for. Reading this as health is how the defect the round found gets rebuilt backwards.
          return (await load()) === null ? 'absent' : 'present'
        },
        forget(key: string): Promise<void> {
          return forgetKey(`${prefix}${key}`)
        },
        async clear(): Promise<void> {
          const library = await load()
          if (library === null) {
            announceDegradation(seams.announce)
            sharedFallback(now).clearPrefix(prefix)
            return
          }
          // The configured stack clears the keys and its own local layer, and publishes so the
          // other processes drop theirs. The shared store needs no second clear: it holds no local
          // copy of anything and it addresses the very keys this call just removed.
          await library.use(DEFAULT_STORE).namespace(namespaceFor(id)).clear()
        },
      }
    },

    shared: {
      read<T>(key: string): Promise<CacheReadResult<T>> {
        // The process-wide cache has no mode and takes the configured stack's posture, which is the
        // posture it has always had: this is not tenant data and no caller of it is fail-closed.
        return readKey(key, MODE_SERVICE['local-first']) as Promise<CacheReadResult<T>>
      },
      write<T>(key: string, value: T, options?: CacheWriteOptions): Promise<void> {
        return writeKey(key, value, options)
      },
      forget(key: string): Promise<void> {
        return forgetKey(key)
      },
    },
  }
}

export { createCache }
