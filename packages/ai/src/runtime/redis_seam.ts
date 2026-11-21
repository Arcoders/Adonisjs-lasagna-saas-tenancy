/**
 * Structural types for the host's ioredis connection (the `@adonisjs/redis`
 * `'redis'` binding), injected as a seam so no AI module value-imports ioredis or
 * the eager core `/services` barrel, and so a command typo is a compile error
 * instead of hiding behind `Promise<any>`.
 *
 * Each consumer is typed with only the slice it uses (interface segregation), so a
 * test double implements the commands that consumer issues rather than ioredis:
 * {@link AiRedisMemory} for the conversation-memory list ops, {@link AiRedisCompanion}
 * for the companion session, {@link AiRedisLock} for the purge dedup lock,
 * {@link AiRedisProbe} for the read-only doctor probe.
 *
 * The two slices that own erasable data share one base, `RedisKeyspaceReader`, and
 * that overlap is deliberate rather than an accident of convenience: it is the exact
 * surface the shared prefix-correct sweep takes, so a family that could not be swept
 * correctly cannot compile against it. Everything else stays disjoint.
 * {@link AiRedisLike} is their union, the full surface the real binding provides.
 *
 * ioredis's `Redis` (and the RedisManager that proxies to it) satisfies every slice
 * structurally, and the signatures are deliberately the Promise-returning, callback-free
 * overloads the satellite issues. **That sentence was false for as long as it had no
 * checker**, which is why it now names one:
 * `tests/@architecture/contracts/contracts_host_redis_binding_is_checked.spec.ts` asserts
 * it at compile time against the real client. The slices declared `set` with a variadic
 * `...args: Array<string | number>` tail, which no ioredis overload is assignable to,
 * because ioredis's `set` ends in an optional `Callback` and a variadic admitting `string`
 * sits in that position. Nothing noticed, for the reason the import below carries.
 */

// Type-only, and load-bearing: it is what puts `redis` into `ContainerBindings` for
// this package's program. Without it `app.container.make('redis')` resolves to `never`,
// `never` is assignable to every type, and so every binding site in `ai_provider.ts` is
// checked against NOTHING. That is how the claim above ("satisfies every slice") stayed
// green while it was false, and how the companion bus came to be handed a two-argument
// `subscribe` against a three-argument seam. It is `import type` rather than a value
// import so nothing here loads ioredis or the eager core barrel, which is the whole
// reason this seam exists; verified by the build emitting no require for it.
import type {} from '@adonisjs/redis/redis_provider'

import type { RedisKeyspaceReader } from './redis_keyspace.js'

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

/**
 * The list + pipeline + tombstone-SET slice the conversation memory uses, on top of
 * the sweep surface every purgeable family shares.
 *
 * Extending {@link RedisKeyspaceReader} rather than re-declaring `scan`/`mget`/`del`/
 * `unlink`/`options` is what makes "this family can be swept correctly" a compile-time
 * fact: the shared sweep in `redis_keyspace.ts` takes that type, so a slice that
 * dropped one of those commands would fail to typecheck at the purge rather than
 * return a cheerful zero at runtime.
 */
export interface AiRedisMemory extends RedisKeyspaceReader {
  /** Read a session's memory turns (`LRANGE key 0 -1`). */
  lrange(key: string, start: number, stop: number): Promise<string[]>
  /** Open a pipeline for the atomic memory append (RPUSH + LTRIM + PEXPIRE). */
  pipeline(): AiRedisPipeline
  /** SET a tombstone key with `PX ttl` (the erasure re-population guard). */
  set(key: string, value: string, px: 'PX', ttlMs: number): Promise<'OK'>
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
 *
 * It widens {@link RedisKeyspaceReader} for the same reason the memory slice does: a
 * companion session is a family somebody has a right to have erased, and the erasure
 * needs `SCAN` to find records the phone-facing key layout cannot address directly
 * plus `MGET` to read the owner out of each one. Inheriting that surface rather than
 * listing it keeps the two purgeable families provably sweepable by the same code.
 * `del` therefore arrives from that base already typed `Promise<number>`, which the
 * companion needs for more than a purge: the removed count IS its single-use fence
 * (`AiCompanionSessionStore.claimToken`), because Redis executes the delete
 * single-threaded and exactly one racing caller can observe `1`. Widening that return
 * to `unknown`, as {@link AiRedisLock} deliberately does for a lock that ignores it,
 * would lose the whole guarantee to a cast.
 */
export interface AiRedisCompanion extends RedisKeyspaceReader {
  get(key: string): Promise<string | null>
  /**
   * `SET key value PX ttl`, with `NX` on a mint and `XX` on a read-modify-write.
   *
   * Three overloads rather than one variadic, because a variadic tail of
   * `string | number` is what made this seam unsatisfiable by the real client: ioredis
   * declares `set` with a trailing optional `callback`, and a variadic that admits a
   * `string` in the callback's position is not a signature any of its overloads can
   * be assigned to. The NX and XX tokens come AFTER `PX ttl` because that is the one
   * ordering ioredis types; `SET key value NX PX ttl` is accepted by the server and
   * declared by nobody, which is the form `purge_lease.ts` used to issue.
   */
  set(key: string, value: string, px: 'PX', ttlMs: number): Promise<'OK'>
  set(key: string, value: string, px: 'PX', ttlMs: number, nx: 'NX'): Promise<'OK' | null>
  set(key: string, value: string, px: 'PX', ttlMs: number, xx: 'XX'): Promise<'OK' | null>
  zrem(key: string, ...members: string[]): Promise<number>
  pipeline(): AiRedisZPipeline
  publish(channel: string, message: string): Promise<number>
  subscribe(
    channel: string,
    handler: (message: string) => void,
    options?: { onSubscription?: (count: number) => void; onError?: (error: unknown) => void }
  ): void
  unsubscribe(channel: string, handler?: (message: string) => void): Promise<unknown>
}

/**
 * The `SET NX PX` / `EVAL` / `DEL` slice the per-tenant purge LEASE uses.
 *
 * `eval` arrived with G7 and it is what makes release safe. The lease used to be released
 * with `del(key)`, by NAME, so a holder whose lease had already expired deleted whichever
 * lease had replaced it: A acquires, A's TTL lapses, B acquires, A finishes and deletes
 * B's. `eval` carries a compare-and-delete, so a release only removes a key whose value
 * is still the releaser's own token.
 */
export interface AiRedisLock {
  /** `SET key token PX ttl NX`: the acquire. See {@link AiRedisCompanion.set} on the order. */
  set(key: string, value: string, px: 'PX', ttlMs: number, nx: 'NX'): Promise<'OK' | null>
  /**
   * Lua, for the compare-and-delete and the compare-and-renew. Typed loosely because
   * every client spells the numkeys/keys/argv split differently and this seam is the slice
   * a HOST satisfies: narrowing it would be this package inventing a signature for
   * somebody else's client.
   */
  eval(script: string, numkeys: number, ...args: Array<string | number>): Promise<unknown>
  /** The lease ignores the removed count, so the return is left unconstrained. */
  del(key: string): Promise<unknown>
}

/** The `PING` + `options.keyPrefix` slice the read-only `ai_compliance` doctor probe uses. */
export interface AiRedisProbe {
  ping(): Promise<unknown>
  options?: { keyPrefix?: unknown }
}

/** The full host connection surface: every slice, satisfied by the real `'redis'` binding. */
export type AiRedisLike = AiRedisMemory & AiRedisLock & AiRedisProbe & AiRedisCompanion
