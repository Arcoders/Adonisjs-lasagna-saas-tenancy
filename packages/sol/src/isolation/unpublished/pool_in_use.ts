import type { ConnectionManagerContract } from '@adonisjs/lucid/types/database'
import { assertNever } from '../../sdk/assert_never.js'

/**
 * What a connection's pool is doing right now, as a closed vocabulary.
 *
 * LEDGER ROW F85 IS THE ABSENCE OF THE LAST MEMBER. This reader used to answer `boolean`, and it
 * answered `false` for four different facts: no query is in flight, the connection is registered but
 * was never opened, the manager does not have it at all, and the pool could not be read because the
 * internals moved between versions or the read threw. Eviction treats `false` as "evictable", so a
 * version bump in Lucid or knex silently converted the authoritative in-flight check into a no-op and
 * eviction fell back to the grace window alone. The old docblock stated that trade deliberately,
 * which is the shape this bundle counts 39 times in the old core: an absence folded into the same
 * representation as a real answer.
 *
 * The four knowable members are answers. `unreadable` is the absence, and it is the one a caller must
 * not read as idle.
 */
export const POOL_ACTIVITY = ['busy', 'idle', 'unopened', 'unregistered', 'unreadable'] as const

export type PoolActivity = (typeof POOL_ACTIVITY)[number]

/**
 * Classify what the connection named `name` is doing, total over {@link POOL_ACTIVITY}.
 *
 * THE ACCESSOR IS LUCID'S OWN AND THAT IS WHAT PINS IT. The reader used to walk
 * `node.connection.client.client.pool` through an `any`, three levels into knex, inside a `try` that
 * mapped every failure to `false`. `ConnectionNode` carries `connection?: ConnectionContract` and
 * `ConnectionContract` carries `pool: null | Pool<any>` and `readPool`, so every step below is typed
 * and a rename in Lucid is a COMPILE failure in this file rather than a silent `unreadable` at
 * runtime. `FINDINGS.md`'s row asks for the reachability to be pinned "with a spec that fails when
 * the internals move"; the typecheck is the stronger form of that ask and the spec beside it
 * witnesses the classification instead.
 *
 * BOTH POOLS ARE CONSULTED. A host that configures Lucid's own read/write replicas on the tenant
 * template gets a second pool on the same connection, and `readPool` is the same object as `pool`
 * when it configures none. A query in flight on the read pool is live work exactly as one on the
 * write pool is, and reading only `pool` would have severed it.
 *
 * The `try` stays, and it no longer maps a failure to an answer: a throw is `unreadable`, which
 * callers refuse to act on. `pool` is a getter in Lucid and `numUsed` is tarn's, so a JavaScript-level
 * patch can still make either throw where the compiler saw a method.
 */
export function poolActivity(manager: ConnectionManagerContract, name: string): PoolActivity {
  try {
    const node = manager.get(name)
    if (!node) return 'unregistered'
    const connection = node.connection
    // Registered and never opened, or already closed: Lucid has no knex client for it, so there is
    // no socket and nothing can be in flight. This is knowledge and not ignorance, which is why it
    // is its own member and not `unreadable`.
    if (!connection) return 'unopened'
    const pools = [connection.pool, connection.readPool]
    if (pools.every((pool) => pool === null || pool === undefined)) return 'unopened'
    let used = 0
    for (const pool of pools) {
      if (pool === null || pool === undefined) continue
      if (typeof pool.numUsed !== 'function') return 'unreadable'
      used += pool.numUsed()
    }
    return used > 0 ? 'busy' : 'idle'
  } catch {
    return 'unreadable'
  }
}

/**
 * Release the connection named `name` when, and only when, it is provably not serving work. Returns
 * `true` when the connection is gone from the manager and `false` when the release was declined, which
 * is the vocabulary `ConnectionLru`'s `release` option already speaks: a declined release puts the
 * entry back with a refreshed heartbeat and is retried once it goes idle.
 *
 * WHY THE POLICY IS HERE AND NOT IN EACH POOL'S CLOSURE, which is ledger row F86's lesson applied
 * before it can repeat. That row is a guard that one of two structurally identical paths carried, and
 * the two release closures in this package (the per-tenant drivers' and the read replica's) were two
 * copies of this decision sitting in two files. One copy is one place for the next version bump to
 * change.
 *
 * `unreadable` DECLINES, and that is the behaviour change F85 buys. "Could not read the pool" is not
 * "idle", so a process whose Lucid internals moved stops shedding connections instead of severing live
 * queries, and the price is named rather than hidden: a pool that can no longer be read fills up, the
 * absolute ceiling refuses new tenants with a 503 and a warning that says which pool and why, and
 * nobody's in-flight query is cut. A version bump therefore produces a loud refusal with a cause
 * instead of the quiet severing the old `false` produced, and the compile-time pin above means it is
 * CI rather than production that meets it first.
 */
export async function releaseWhenIdle(
  manager: ConnectionManagerContract,
  name: string
): Promise<boolean> {
  const activity = poolActivity(manager, name)
  switch (activity) {
    case 'unregistered':
      // Nothing to close. The registry's entry is stale, and reporting the release as done is what
      // lets it drop the entry rather than retry it for ever.
      return true
    case 'busy':
    case 'unreadable':
      return false
    case 'idle':
    case 'unopened':
      await manager.release(name)
      return true
    default:
      return assertNever(activity, 'pool activity')
  }
}
