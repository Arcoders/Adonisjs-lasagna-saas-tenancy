/**
 * Structural types for the host's ioredis connection (the `@adonisjs/redis`
 * `'redis'` binding), injected as a seam so no AI module value-imports ioredis or
 * the eager core `/services` barrel, and so a command typo is a compile error
 * instead of hiding behind `Promise<any>`.
 *
 * The three request-path Redis consumers use DISJOINT command slices, so rather than
 * one wide type that would force every test double to implement commands it never
 * calls, each seam is typed with only the slice it uses (interface segregation):
 * {@link AiRedisMemory} for the conversation-memory list ops, {@link AiRedisLock} for
 * the purge dedup lock, {@link AiRedisProbe} for the read-only doctor probe.
 * {@link AiRedisLike} is their union, the full surface the real binding provides.
 * ioredis's `Redis` (and the RedisManager that proxies to it) satisfies every slice
 * structurally; the signatures are deliberately the Promise-returning, callback-free
 * overloads the satellite issues.
 */

/**
 * The pipeline surface the memory append relies on: RPUSH + LTRIM + PEXPIRE chained,
 * then EXEC. ioredis's `ChainableCommander` satisfies it. `exec` RESOLVES (never
 * rejects) on a backend fault, surfacing per-command `[error, value]` tuples, which
 * is why the memory service inspects them by hand rather than trusting a throw.
 */
export interface AiRedisPipeline {
  rpush(key: string, ...values: string[]): AiRedisPipeline
  ltrim(key: string, start: number, stop: number): AiRedisPipeline
  pexpire(key: string, milliseconds: number): AiRedisPipeline
  exec(): Promise<Array<[Error | null, unknown]> | null>
}

/** The list + SCAN + pipeline + tombstone-SET slice the conversation memory uses. */
export interface AiRedisMemory {
  /** Read a session's memory turns (`LRANGE key 0 -1`). */
  lrange(key: string, start: number, stop: number): Promise<string[]>
  /** Read the tenant/user purge tombstones (`MGET`); a missing key reads as `null`. */
  mget(...keys: string[]): Promise<Array<string | null>>
  /** Open a pipeline for the atomic memory append (RPUSH + LTRIM + PEXPIRE). */
  pipeline(): AiRedisPipeline
  /** Delete session/tombstone keys; the purge reads the removed count. */
  del(...keys: string[]): Promise<number>
  /**
   * UNLINK (lazy delete). Optional because not every backend exposes it, so the
   * purge feature-detects it (`typeof redis.unlink === 'function'`) and falls back
   * to DEL.
   */
  unlink?(...keys: string[]): Promise<number>
  /** Cursor scan, always called as `SCAN cursor MATCH pattern COUNT n`. */
  scan(
    cursor: string | number,
    matchToken: 'MATCH',
    pattern: string,
    countToken: 'COUNT',
    count: number
  ): Promise<[cursor: string, elements: string[]]>
  /** SET a tombstone key with `PX ttl` (the erasure re-population guard). */
  set(key: string, value: string, ...args: Array<string | number>): Promise<'OK' | null>
  /** Connection options; the prefix-aware purge reads `options.keyPrefix` off it. */
  options?: { keyPrefix?: unknown }
}

/**
 * The sorted-set pipeline the companion stream lease uses: trim the expired
 * members, add this one, count what is left, and re-arm the key's own TTL.
 *
 * The PEXPIRE is not optional and it is not decoration. `ZADD` against an existing
 * key leaves that key's TTL exactly where it was, so a lease refreshed only by ZADD
 * lets Redis drop the whole set while every stream in it is still live — and the
 * cap silently stops existing one lease window after the last acquire. The pipeline
 * is issued in one shape by both the acquire and the refresh for that reason.
 */
export interface AiRedisZPipeline {
  zremrangebyscore(key: string, min: string | number, max: string | number): AiRedisZPipeline
  zadd(key: string, score: string | number, member: string): AiRedisZPipeline
  zcard(key: string): AiRedisZPipeline
  pexpire(key: string, milliseconds: number): AiRedisZPipeline
  exec(): Promise<Array<[Error | null, unknown]> | null>
}

/**
 * The companion session slice: a versioned record under a TTL, a single-use token
 * burned by DEL, a lease sorted set, and the pub/sub pair.
 *
 * `del` is typed as `Promise<number>` here and deliberately not borrowed from
 * {@link AiRedisLock}, whose own `del` leaves the return unconstrained because a
 * lock ignores it. The removed count IS the fence: exactly one caller can observe
 * `1` for a given key, because Redis executes the command single-threaded, and
 * typing it as `unknown` would lose the entire single-use guarantee to a cast.
 *
 * `subscribe` and `unsubscribe` are the framework connection's own, and their
 * shapes are copied verbatim rather than tidied: `subscribe` returns void and
 * registers its handler only once the round trip lands, which is a race the bus
 * above this seam has to sequence rather than wish away.
 */
export interface AiRedisCompanion {
  get(key: string): Promise<string | null>
  /** Always called as `SET key value PX ttl` (plus `NX` on a mint). */
  set(key: string, value: string, ...args: Array<string | number>): Promise<'OK' | null>
  /** The removed count, which is the single-use fence. Never widened. */
  del(...keys: string[]): Promise<number>
  zrem(key: string, ...members: string[]): Promise<number>
  pipeline(): AiRedisZPipeline
  publish(channel: string, message: string): Promise<number>
  subscribe(
    channel: string,
    handler: (message: string) => void,
    options?: { onSubscription?: (count: number) => void; onError?: (error: unknown) => void }
  ): void
  unsubscribe(channel: string, handler?: (message: string) => void): Promise<unknown>
  /** Connection options; the prefix-aware purge reads `options.keyPrefix` off it. */
  options?: { keyPrefix?: unknown }
}

/** The `SET NX PX` / `DEL` slice the per-tenant purge dedup lock uses. */
export interface AiRedisLock {
  set(key: string, value: string, ...args: Array<string | number>): Promise<'OK' | null>
  /** The lock ignores the removed count, so the return is left unconstrained. */
  del(key: string): Promise<unknown>
}

/** The `PING` + `options.keyPrefix` slice the read-only `ai_compliance` doctor probe uses. */
export interface AiRedisProbe {
  ping(): Promise<unknown>
  options?: { keyPrefix?: unknown }
}

/** The full host connection surface: every slice, satisfied by the real `'redis'` binding. */
export type AiRedisLike = AiRedisMemory & AiRedisLock & AiRedisProbe & AiRedisCompanion
