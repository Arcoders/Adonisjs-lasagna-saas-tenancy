import { getConfig } from '../config.js'
import { assertSafeIdentifier } from '../sdk/guarded_identifier.js'
import {
  CACHE_READ_MODES,
  TENANT_CACHE_PREFIX,
  type CacheReadMode,
  type CacheReadResult,
  type CacheWriteOptions,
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

/** The slice of the library's cache provider this adapter uses. Narrow on purpose. */
interface CacheProviderLike {
  namespace(namespace: string): CacheProviderLike
  get<T>(options: { key: string }): Promise<T>
  set(options: { key: string; value: unknown; ttl?: number }): Promise<boolean>
  delete(options: { key: string }): Promise<boolean>
  clear(options?: { prefix?: string }): Promise<void>
}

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
      }
      return new core.BentoCache({
        default: 'cache',
        stores: {
          cache: core
            .bentostore()
            .useL1Layer(memory.memoryDriver({ maxSize: l1MaxSizeBytes }))
            .useL2Layer(redis.redisDriver({ connection }))
            .useBus(redis.redisBusDriver({ connection })),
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
 * How each read mode is served, as a `Record` over the closed array.
 *
 * THIS IS CTR-09'S FIRST MECHANISM and the reason it is a `Record` and not a `switch` with a
 * default: adding a member to `CACHE_READ_MODES` fails to compile HERE until a reader exists for it,
 * where a default arm would silently serve the new mode as whatever the default happened to be. The
 * one entry today reads through the full stack, local layer first, which is what `local-first` names.
 * When `shared-only` lands with its consumer it is a second entry built on a stack with no local
 * driver at all, which CTR-09 measured as structural in `bentocache@1.6.1` rather than optional:
 * `CacheStack` constructs a local cache only inside `if (drivers.l1Driver)` and one branch is
 * written explicitly for `l2 && !l1`.
 */
type ModeReader = (namespaced: string) => Promise<CacheReadResult<unknown>>

function createCache(seams: CacheSeams = {}): {
  cacheFor: (tenant: { id: string } | string) => TenantCache
  shared: SharedCache
} {
  const now = seams.now ?? (() => Date.now())
  const load = seams.loadLibrary ?? loadBentocache

  /** Read one fully qualified key through whichever store this process has. */
  async function readKey(key: string): Promise<CacheReadResult<unknown>> {
    const library = await load()
    if (library === null) {
      announceDegradation(seams.announce)
      const hit = sharedFallback(now).get(key)
      return hit.found ? { hit: true, value: (hit.value as Envelope<unknown>).v } : { hit: false }
    }
    const stored = await library.get<Envelope<unknown> | undefined>({ key })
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
    await library.set({ key, value: envelope, ...(options?.ttlMs ? { ttl: options.ttlMs } : {}) })
  }

  async function forgetKey(key: string): Promise<void> {
    const library = await load()
    if (library === null) {
      announceDegradation(seams.announce)
      sharedFallback(now).delete(key)
      return
    }
    await library.delete({ key })
  }

  const MODE_READERS: Record<CacheReadMode, ModeReader> = {
    'local-first': (namespaced) => readKey(namespaced),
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
          // lookup is total over the closed array by construction.
          const reader = MODE_READERS[mode]
          return (await reader(`${prefix}${key}`)) as CacheReadResult<T>
        },
        write<T>(key: string, value: T, options?: CacheWriteOptions): Promise<void> {
          return writeKey(`${prefix}${key}`, value, options)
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
          await library.namespace(namespaceFor(id)).clear()
        },
      }
    },

    shared: {
      read<T>(key: string): Promise<CacheReadResult<T>> {
        return readKey(key) as Promise<CacheReadResult<T>>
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

/** The modes this adapter serves, exported so a case can assert the catalogue is total. */
export const SERVED_CACHE_READ_MODES: readonly CacheReadMode[] = CACHE_READ_MODES

export { createCache }
