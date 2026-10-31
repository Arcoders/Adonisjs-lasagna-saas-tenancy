import { randomUUID } from 'node:crypto'

/**
 * The pipeline this counter drives, and nothing else it could reach.
 *
 * Four commands and an `exec`, declared here because the seam below used to be typed
 * `Promise<any>`: a satellite reading that signature learned nothing about what it had to pass,
 * and sol lost every check on what it called. `exec` carries ioredis's real contract, the one
 * the paragraph on {@link consumeRateLimit} is written about: it RESOLVES with per-command
 * `[error, value]` tuples rather than rejecting, which is why a value here is `unknown` and the
 * reading below is the code that judges it. The command methods return `unknown` because this
 * counter discards what they return and a client that chains is free to return itself.
 *
 * It is sol's own interface rather than an import, which is what `03-abi.md`'s ABI-03 asks of a
 * published signature, and the real `@adonisjs/redis` service satisfies it: that was measured by
 * compiling the service against this shape, not assumed.
 */
export interface RateLimitPipeline {
  zremrangebyscore(key: string, min: string | number, max: string | number): unknown
  zadd(key: string, score: number, member: string): unknown
  zcard(key: string): unknown
  expire(key: string, seconds: number): unknown
  exec(): Promise<[Error | null, unknown][] | null>
}

/** The one method the counter needs from a Redis client. */
export interface RateLimitRedis {
  pipeline(): RateLimitPipeline
}

/**
 * Input shape for {@link consumeRateLimit}, bundling everything the sliding-window
 * counter needs for a single hit. It carries an injectable `getRedis` accessor so
 * the primitive stays importable without a booted app, the bucket `key` whose
 * tenant or IP namespacing the caller owns, and the `windowSeconds` width of the
 * window being measured.
 */
export interface ConsumeRateLimitArgs {
  /**
   * Redis accessor, injected so this stays importable without a booted app
   * (the same seam the rate-limit middleware uses for its Redis stub).
   */
  getRedis: () => Promise<RateLimitRedis>
  /** The bucket key. The caller owns attribution (tenant/ip/name namespacing). */
  key: string
  windowSeconds: number
}

/**
 * Result returned by {@link consumeRateLimit} after recording one hit against a
 * sliding-window counter. It reports the number of requests counted in the
 * current window (this hit included) and the millisecond timestamp used as the
 * ZSET score, from which callers derive the reset time for headers or retry hints.
 */
export interface RateLimitReading {
  /** Requests counted in the current window, this hit included. */
  count: number
  /** Timestamp (ms) used as the ZSET score; callers derive the reset from it. */
  now: number
}

/**
 * Run the sliding-window counter for one hit against `key` and return the
 * current count. Lifted verbatim out of `RateLimitMiddleware` so the proven
 * outage detection is shared with the extension execution guard
 * (`./extensions/execute_extension.js`).
 *
 * ioredis does NOT reject `exec()` when the backend is unreachable. It
 * RESOLVES with per-command `[error, value]` tuples. So a Redis outage shows up
 * here as a missing result set, a per-command error, or a non-numeric ZCARD,
 * and we THROW in all three cases. Callers (middleware, executeExtension) own
 * the fail-open / fail-closed policy; this primitive never decides it.
 */
export async function consumeRateLimit(args: ConsumeRateLimitArgs): Promise<RateLimitReading> {
  const { getRedis, key, windowSeconds } = args
  const now = Date.now()
  const windowStart = now - windowSeconds * 1000

  const r = await getRedis()
  const pipeline = r.pipeline()
  pipeline.zremrangebyscore(key, '-inf', windowStart)
  // The member must be unique per request: the score (`now`) drives window
  // pruning, but two requests in the SAME millisecond would share the member
  // `${now}` and ZADD would de-duplicate them, so ZCARD undercounts. A random
  // suffix keeps every request a distinct member (also across processes).
  pipeline.zadd(key, now, `${now}-${randomUUID()}`)
  pipeline.zcard(key)
  pipeline.expire(key, windowSeconds)

  const results = await pipeline.exec()
  if (!results) throw new Error('rate-limit pipeline returned no results')
  const commandError = results.find((entry: [Error | null, unknown]) => entry?.[0])?.[0]
  if (commandError) throw commandError
  const zcard = results[2]?.[1]
  if (typeof zcard !== 'number') {
    throw new Error('rate-limit pipeline returned a non-numeric zcard result')
  }
  return { count: zcard, now }
}
