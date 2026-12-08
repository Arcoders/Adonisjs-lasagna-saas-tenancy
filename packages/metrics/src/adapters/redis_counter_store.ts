import type { MetricCounterDrain, MetricCounterStore } from '../types.js'

/**
 * The counter store backed by `@adonisjs/redis`.
 *
 * THE IMPORT IS LAZY AND IT IS LAZY FOR TWO REASONS, not one. The peer is OPTIONAL, so a
 * static import would make a host without it fail at module load rather than degrade; and
 * `@adonisjs/redis/services/main` resolves out of the container at import time, so a static
 * import would make this module unimportable in a process that has not booted an app. The
 * second reason is the one that bit the frozen kernel, whose metrics service imported the
 * redis singleton in its module body.
 *
 * `.catch(() => null)` is what distinguishes "not installed" from "installed and broken": a
 * missing module is an absence this function reports by returning `undefined`, while a
 * module that throws while loading is not something to swallow, so only the resolution
 * failure is caught.
 */
async function loadRedis(): Promise<unknown> {
  return import('@adonisjs/redis/services/main').then((module) => module.default).catch(() => null)
}

/**
 * The minimum of the redis manager this store uses. Declared here rather than taken from the
 * library's own types because the library is an optional peer: naming its types in a
 * published signature would make the optional peer required for anyone reading the
 * declarations.
 */
interface PipelineLike {
  incrby(key: string, amount: number): PipelineLike
  expire(key: string, seconds: number): PipelineLike
  exec(): Promise<unknown>
}

interface RedisLike {
  pipeline(): PipelineLike
  scan(cursor: string, ...args: Array<string | number>): Promise<[string, string[]]>
  mget(...keys: string[]): Promise<Array<string | null>>
}

/**
 * THE PREDICATE ASKS FOR ALL THREE METHODS AND NOT ONLY `pipeline`, which is the half the drain
 * added on 2026-12-08. A client that could increment and not scan would pass a one-method check and
 * then hand the flush a store it cannot read back, which is an absence arriving as a success one
 * layer later. Asking for the three here means the one `undefined` this module returns covers both
 * seams and the caller has one question to answer rather than two.
 */
function isRedisLike(value: unknown): value is RedisLike {
  if (typeof value !== 'object' || value === null) return false
  const client = value as Partial<RedisLike>
  return (
    typeof client.pipeline === 'function' &&
    typeof client.scan === 'function' &&
    typeof client.mget === 'function'
  )
}

/**
 * Build the redis-backed sink and drain, or report that the peer is not here.
 *
 * `undefined` means the optional peer is absent, which is a state the caller decides what to
 * do about. It is deliberately NOT a store that discards, because a store that accepts every
 * write and keeps none is an absence wearing the shape of a success, and the caller could
 * not tell the two apart.
 *
 * IT RETURNS BOTH HALVES FROM ONE CALL since 2026-12-08, over one client and one predicate, which
 * is the shape the drain forced and the better one anyway: two builders would be two chances for a
 * caller to hold a sink whose keyspace it cannot read.
 */
export async function createRedisCounterSeams(): Promise<
  { store: MetricCounterStore; drain: MetricCounterDrain } | undefined
> {
  const redis = await loadRedis()
  if (!isRedisLike(redis)) return undefined

  return {
    store: {
      async increment(key: string, amount: number, ttlSeconds: number): Promise<void> {
        // One round trip rather than two. A crash between the increment and the expiry would
        // otherwise leave a counter with no TTL, which is a key that never leaves the
        // keyspace, and the hot path pays a single hop either way.
        await redis.pipeline().incrby(key, amount).expire(key, ttlSeconds).exec()
      },
    },
    drain: {
      scan: (cursor, ...args) => redis.scan(cursor, ...args),
      mget: (...keys) => redis.mget(...keys),
    },
  }
}
