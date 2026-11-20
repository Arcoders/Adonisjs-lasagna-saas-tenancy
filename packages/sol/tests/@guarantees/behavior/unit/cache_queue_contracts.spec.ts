import { test } from '@japa/runner'
import {
  SERVED_CACHE_READ_MODES,
  createCache,
  resetCacheAnnouncementForTesting,
  resetCacheFallbackForTesting,
} from '../../../../src/adapters/cache_bentocache.js'
import { createQueue } from '../../../../src/adapters/queue_bullmq.js'
import {
  CACHE_READ_MODES,
  CACHE_WRITE_TIERS,
  TENANT_CACHE_PREFIX,
} from '../../../../src/contracts/cache.js'
import { DEFAULT_ACTIVE_JOB_LIMIT } from '../../../../src/contracts/queue.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * CTR-02'S CACHE AND QUEUE CONTRACTS, AND CTR-09'S STALENESS VOCABULARY.
 *
 * Neither had a spec of any kind before this file, which is the same thing that was true of the
 * tracer in item 1 and the breaker in item 2. Measured on 2026-11-10: nothing under `tests/` named
 * `TenantQueueService`, `cacheFor`, `getCache`, `closeAll`, `withTempQueue` or
 * `__setNamespaceFactoryForTests`, so the queue's handle LRU, its shutdown path, the cache's tenant
 * namespacing and the bootstrapper's whole test seam were all carried into this repository and run
 * by nothing.
 *
 * WHAT THIS TIER CAN AND CANNOT WITNESS, which matters more here than for the other two contracts
 * because both libraries want a server. There is no integration or fault-injection tier in this
 * package: the runner selects `@guarantees/**\/unit` and `@architecture/**` only, and `auditSuite`
 * refuses a spec no run selects. So the engine behind each contract is a STAND-IN here, injected
 * through the adapters' seams, and what these cases prove is that the contract's own logic is right:
 * the envelope that separates a miss from a stored null, the mode catalogue, the tenant prefix, the
 * fail-closed refusal, the handle map. What they do NOT prove is that `bentocache@1.6.1` and
 * `bullmq@5` behave as the adapters assume against a real Redis, and nothing in this repository
 * proves that today. The one place that claim is anchored, CTR-09's poisoned-L1 mutant, needs the
 * fault-injection tier, and `12-contracts.md` records it as owed rather than met.
 */

const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_schema',
  isolation: { driver: 'schema-pg' },
  cache: { ttl: 60_000, redis: { host: '127.0.0.1', port: 6379 } },
  queue: {
    tenantQueuePrefix: 'tenant_jobs_',
    attempts: 3,
    redis: { host: '127.0.0.1', port: 6379 },
    maxOpenQueues: 100,
    queueIdleGraceMs: 30_000,
  },
} as unknown as MultitenancyConfig

/**
 * A stand-in for the library's cache provider, honouring the prefix the adapter writes.
 *
 * IT MODELS TWO LAYERS AND TWO STORES, because that is what CTR-09's second mode is about and a
 * one-map fake cannot tell the two modes apart at all. `store` is the shared layer, the L2 every
 * process sees, and it keeps that name because every case written before the mode existed asserts
 * against it. `local` is the one layer this process has in front of it. The configured store reads
 * local first and writes both; the shared store reads and writes only the shared layer, and
 * `failShared` makes its reads throw the way a dead Redis does.
 *
 * WHAT A FAKE OF THIS SHAPE CAN AND CANNOT PROVE, since it encodes the thing under question. The
 * four behaviours it models are readings of `bentocache@1.6.1`'s compiled build, recorded line by
 * line in the adapter's module docblock: the local layer is constructed only when a store declares
 * one, a read of a store with none consults and populates nothing local, a remote fault throws
 * rather than falls back exactly when there is no local layer to fall back on, and both stores
 * address one keyspace. What these cases prove is that the ADAPTER routes each mode to the store it
 * names and lets a fault out rather than swallowing it. That the library behaves as modelled is
 * owed to the fault-injection tier, which this package still does not have.
 */
function fakeProvider() {
  const store = new Map<string, unknown>()
  const local = new Map<string, unknown>()
  /**
   * The four faults a case can inject, and the last two are CTR-10's.
   *
   * `failShared` is a dead Redis: the shared store throws and the configured one swallows, which is
   * the asymmetry CTR-09 rests on. `failConfigured` is the state no read can reach and only a write
   * can, a process whose own local layer refuses, which is the only way `unknown` happens.
   * `failSharedWriteOnly` is narrower than `failShared` and exists to drive ONE case: the shared
   * store's write fails for a reason of its own while the remote leg of the configured stack
   * succeeded, so the bytes are shared and the verdict says `local-only`. That is the false NEGATIVE
   * the contract declares, and a case that pins a declared wrong answer is worth more than one that
   * pretends it cannot happen. `ackShared` and `ackConfigured` drive the `false` return arms, which
   * no reading of `bentocache@1.6.1` says the library produces and which the adapter is
   * conservative about anyway.
   */
  const state = {
    failShared: false,
    failConfigured: false,
    failSharedWriteOnly: false,
    ackShared: true,
    ackConfigured: true,
  }

  const sharedLayer = {
    namespace(ns: string) {
      return {
        ...sharedLayer,
        async clear() {
          for (const key of [...store.keys()]) if (key.startsWith(`${ns}:`)) store.delete(key)
        },
      }
    },
    async get<T>({ key }: { key: string }): Promise<T> {
      // No local layer to fall back on, so a fault leaves rather than resolving to a value.
      if (state.failShared) throw new Error('E_L2_CACHE_ERROR')
      return store.get(key) as T
    },
    async set({ key, value }: { key: string; value: unknown }) {
      if (state.failShared || state.failSharedWriteOnly) throw new Error('E_L2_CACHE_ERROR')
      store.set(key, value)
      return state.ackShared
    },
    async delete({ key }: { key: string }) {
      return store.delete(key)
    },
    async clear() {
      store.clear()
    },
  }

  const configured = {
    namespace(ns: string) {
      return {
        ...configured,
        async clear() {
          for (const map of [local, store]) {
            for (const key of [...map.keys()]) if (key.startsWith(`${ns}:`)) map.delete(key)
          }
        },
      }
    },
    async get<T>({ key }: { key: string }): Promise<T> {
      // The library answers `undefined` for a key it does not hold, which is exactly the ambiguity
      // the adapter's envelope exists to resolve. Local first, and the shared fault is swallowed
      // here because there IS a local layer to answer from.
      if (local.has(key)) return local.get(key) as T
      if (state.failShared) return undefined as T
      const found = store.get(key)
      if (found !== undefined) local.set(key, found)
      return found as T
    },
    async set({ key, value }: { key: string; value: unknown }) {
      if (state.failConfigured) throw new Error('the local layer refused the write')
      local.set(key, value)
      if (!state.failShared) store.set(key, value)
      return state.ackConfigured
    },
    async delete({ key }: { key: string }) {
      local.delete(key)
      return store.delete(key)
    },
    async clear() {
      local.clear()
      store.clear()
    },
  }

  const api = {
    ...configured,
    use(name: 'cache' | 'shared') {
      return name === 'shared' ? sharedLayer : configured
    },
  }
  return { api, store, local, state }
}

/** A stand-in for one engine queue handle, recording what the adapter asked of it. */
function fakeEngine() {
  const calls = {
    added: [] as { name: string; payload: unknown; opts: Record<string, unknown> }[],
    closed: 0,
    obliterated: 0,
    getActiveArgs: [] as [number, number][],
  }
  const counts = { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 }
  const active: { id: string; timestamp: number; processedOn: number | null }[] = []
  const handle = {
    async add(name: string, payload: unknown, opts: Record<string, unknown>) {
      calls.added.push({ name, payload, opts })
      return {}
    },
    async getJobCounts() {
      return counts
    },
    async getActive(start: number, end: number) {
      calls.getActiveArgs.push([start, end])
      return active
    },
    async close() {
      calls.closed++
    },
    async obliterate() {
      calls.obliterated++
    },
  }
  return { handle, calls, counts, active }
}

test.group('CTR-02 and CTR-09: the tenant cache', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    resetCacheFallbackForTesting()
    resetCacheAnnouncementForTesting()
    return () => {
      __resetConfigForTests()
      resetCacheFallbackForTesting()
      resetCacheAnnouncementForTesting()
    }
  })

  test('a value written through a tenant cache reads back under that tenant prefix', async ({
    assert,
  }) => {
    const { api, store } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })

    await cache.cacheFor('t1').write('settings', { theme: 'dark' })
    const found = await cache.cacheFor('t1').read<{ theme: string }>('settings', 'local-first')

    assert.isTrue(found.hit)
    assert.deepEqual(found.hit ? found.value : null, { theme: 'dark' })
    assert.deepEqual(
      [...store.keys()],
      [`${TENANT_CACHE_PREFIX}t1:settings`],
      'the key carries the one tenant prefix the contract declares'
    )
  })

  test('A STORED NULL IS A HIT AND A MISSING KEY IS A MISS, which is CTR-09 fourth mechanism', async ({
    assert,
  }) => {
    const { api } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    const t = cache.cacheFor('t1')

    await t.write('no-profile', null)
    const stored = await t.read<null>('no-profile', 'local-first')
    const absent = await t.read<null>('never-written', 'local-first')

    assert.isTrue(stored.hit, 'a cached null is a real answer and must not read as a miss')
    assert.equal(stored.hit ? stored.value : 'wrong', null)
    assert.isFalse(absent.hit, 'and a key nobody wrote is a miss')
    // `T | undefined` could not tell these two apart, so a caller caching a negative lookup to
    // protect a slow query would recompute it for ever and get no protection at all.
  })

  test('a stored undefined is also a hit', async ({ assert }) => {
    const { api } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    await cache.cacheFor('t1').write('explicit', undefined)
    const found = await cache.cacheFor('t1').read<undefined>('explicit', 'local-first')
    assert.isTrue(found.hit, 'the envelope is what makes even this distinguishable from a miss')
  })

  test('two tenants cannot read each other, because neither can address the other prefix', async ({
    assert,
  }) => {
    const { api } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })

    await cache.cacheFor('t1').write('secret', 'one')
    await cache.cacheFor('t2').write('secret', 'two')

    const first = await cache.cacheFor('t1').read<string>('secret', 'local-first')
    const second = await cache.cacheFor('t2').read<string>('secret', 'local-first')
    assert.equal(first.hit ? first.value : null, 'one')
    assert.equal(second.hit ? second.value : null, 'two')
  })

  test('a crafted tenant id is refused rather than escaping the prefix', ({ assert }) => {
    const { api } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    // The guard lives inside the adapter, which is the only place a namespace is built, so it
    // cannot be skipped by a caller that reaches the cache another way.
    assert.throws(() => cache.cacheFor('t1:*'))
    assert.throws(() => cache.cacheFor('../other'))
  })

  test('forget drops one key and clear drops only that tenant', async ({ assert }) => {
    const { api, store } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })

    await cache.cacheFor('t1').write('a', 1)
    await cache.cacheFor('t1').write('b', 2)
    await cache.cacheFor('t2').write('a', 3)

    await cache.cacheFor('t1').forget('a')
    assert.isFalse((await cache.cacheFor('t1').read('a', 'local-first')).hit)
    assert.isTrue((await cache.cacheFor('t1').read('b', 'local-first')).hit)

    await cache.cacheFor('t1').clear()
    assert.deepEqual(
      [...store.keys()],
      [`${TENANT_CACHE_PREFIX}t2:a`],
      "t2's entry survives t1's clear"
    )
  })

  test('the process-wide cache has no way to address a tenant namespace', async ({ assert }) => {
    const { api } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    // CTR-09 expected `getCache().namespace('tenant:' + id)` to survive as a one-liner caught by a
    // scan. There is no `namespace` member on this type at all, so inside this package the
    // compiler closes it; this case is the runtime half of that claim.
    assert.notProperty(cache.shared, 'namespace')
    await cache.shared.write('process-wide', 1)
    assert.isTrue((await cache.shared.read('process-wide')).hit)
  })

  test('the mode vocabulary is closed and the adapter serves every member of it', ({ assert }) => {
    // This case read `assert.notInclude([...CACHE_READ_MODES], 'shared-only')` until 2026-11-20,
    // pinning the absence under CTR-09's guard field: the mode lands in the wave that lands a
    // consumer entering it and is deleted rather than tagged if none ever does. The AI satellite's
    // `bumpEpoch` is that consumer and landed with it, so the pin moves to the state that now
    // holds. The second assertion is the one worth having: `SERVED_CACHE_READ_MODES` is derived
    // from the adapter's catalogue, so this compares the contract against the thing that can
    // actually be missing an entry. Until the same day it was literally `= CACHE_READ_MODES`, and
    // an assertion like this one would have compared the array with itself.
    assert.deepEqual([...CACHE_READ_MODES], ['local-first', 'shared-only'])
    assert.deepEqual([...SERVED_CACHE_READ_MODES], [...CACHE_READ_MODES])
  })

  test('SHARED-ONLY PASSES THE LOCAL LAYER, which is CTR-09 first mutant', async ({ assert }) => {
    const { api, store, local } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    const key = `${TENANT_CACHE_PREFIX}t1:epoch`

    // A poisoned local layer: the state a process is in whenever it wrote a value the shared layer
    // never took, which is the whole subject of the AI's purge read-back.
    local.set(key, { v: 'stale-local' })
    store.set(key, { v: 'real-shared' })

    const localFirst = await cache.cacheFor('t1').read<string>('epoch', 'local-first')
    const sharedOnly = await cache.cacheFor('t1').read<string>('epoch', 'shared-only')

    assert.equal(localFirst.hit ? localFirst.value : null, 'stale-local')
    assert.equal(
      sharedOnly.hit ? sharedOnly.value : null,
      'real-shared',
      'the mode is worth nothing unless the local value cannot supply the answer'
    )
    // The null arm CTR-09 asks for: the two paths are distinguishable in the environment the case
    // runs in, rather than merely differently named.
    assert.notEqual(localFirst.hit ? localFirst.value : null, sharedOnly.hit ? sharedOnly.value : 0)
  })

  test('a shared-only read leaves nothing behind for the next local read', async ({ assert }) => {
    const { api, store, local } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    store.set(`${TENANT_CACHE_PREFIX}t1:k`, { v: 'from-shared' })

    await cache.cacheFor('t1').read<string>('k', 'shared-only')

    assert.lengthOf(
      [...local.keys()],
      0,
      'a mode that warmed the local layer would answer its own next question'
    )
  })

  test('A DEAD SHARED LAYER REJECTS A SHARED-ONLY READ while local-first answers', async ({
    assert,
  }) => {
    const { api, local, state } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    local.set(`${TENANT_CACHE_PREFIX}t1:k`, { v: 'local-copy' })
    state.failShared = true

    const localFirst = await cache.cacheFor('t1').read<string>('k', 'local-first')
    assert.equal(localFirst.hit ? localFirst.value : null, 'local-copy')

    // Section 4's fifth row, fail-closed, and the adapter catching this would be the defect: a
    // caller asking what the fleet can see must not be told "nothing" when the answer is "I could
    // not look".
    await assert.rejects(() => cache.cacheFor('t1').read('k', 'shared-only'))
  })
})

/**
 * CTR-10, THE WRITE THAT NAMES ITS TIER, and the case to read first is the second one.
 *
 * Every case here drives a state the ordinary `write` cannot distinguish, which is the whole of the
 * invariant: `write` resolves on all of them. The adapter's three answers are a conjunction over two
 * stores, so the fault matrix is small and complete, and the one answer the method is allowed to get
 * wrong has a case of its own rather than a sentence.
 */
// @sol-invariant CTR-10 spec
test.group('CTR-10: the write that names its tier', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    resetCacheFallbackForTesting()
    resetCacheAnnouncementForTesting()
    return () => {
      __resetConfigForTests()
      resetCacheFallbackForTesting()
      resetCacheAnnouncementForTesting()
    }
  })

  test('the tier vocabulary is closed and every member of it is reachable from this file', ({
    assert,
  }) => {
    // The second half is the one that matters: a closed vocabulary with an unreachable member is a
    // word nobody can produce, which is the shape this repository withdraws rather than ships. The
    // three cases below produce these three in order.
    assert.deepEqual([...CACHE_WRITE_TIERS], ['shared', 'local-only', 'unknown'])
  })

  test('both stores acknowledge and the answer is `shared`, with the configured stack written too', async ({
    assert,
  }) => {
    const { api, store, local } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })

    const result = await cache.cacheFor('t1').writeShared('epoch', 'e2', { ttlMs: 60_000 })

    assert.deepEqual(result, { tier: 'shared' })
    const key = `${TENANT_CACHE_PREFIX}t1:epoch`
    assert.deepEqual(store.get(key), { v: 'e2' })
    assert.deepEqual(
      local.get(key),
      { v: 'e2' },
      'the configured stack is written FIRST, so a tier-reporting write keeps the local warm and ' +
        'the bus publish the ordinary one buys'
    )
  })

  test('A DEAD SHARED LAYER ANSWERS `local-only` WHILE `write` RESOLVES, which is the whole gap', async ({
    assert,
  }) => {
    const { api, store, local, state } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    state.failShared = true
    const key = `${TENANT_CACHE_PREFIX}t1:epoch`

    // The control, and the reason this invariant exists rather than a comment: the ordinary write
    // resolves with nothing to read, having landed the bytes in one process and nowhere else.
    await cache.cacheFor('t1').write('epoch', 'e2')
    assert.deepEqual(local.get(key), { v: 'e2' })
    assert.isFalse(store.has(key), 'the remote fault was swallowed because there was a local layer')

    const result = await cache.cacheFor('t1').writeShared('epoch', 'e3')

    assert.equal(result.tier, 'local-only')
    assert.include(
      result.tier === 'local-only' ? result.reason : '',
      'E_L2_CACHE_ERROR',
      "the shared store's own sentence is what an operator chasing a refused purge reads"
    )
  })

  test('A CONFIGURED STACK THAT REFUSES ANSWERS `unknown`, which no read can reach', async ({
    assert,
  }) => {
    const { api, state } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    state.failConfigured = true

    const result = await cache.cacheFor('t1').writeShared('epoch', 'e2')

    // `unknown` and `local-only` are different facts and this is the one that says the caller does
    // not know whether its retry is a retry or a first attempt.
    assert.equal(result.tier, 'unknown')
    assert.include(result.tier === 'unknown' ? result.reason : '', 'refused the write')
  })

  test('THE FALSE NEGATIVE THE CONTRACT DECLARES, pinned rather than argued away', async ({
    assert,
  }) => {
    const { api, store, state } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    // The configured stack's remote leg succeeds, so the bytes ARE shared, and then the shared
    // store's own write fails. The verdict is `local-only` while the fact is `shared`.
    state.failSharedWriteOnly = true

    const result = await cache.cacheFor('t1').writeShared('epoch', 'e2')

    assert.equal(result.tier, 'local-only')
    assert.deepEqual(
      store.get(`${TENANT_CACHE_PREFIX}t1:epoch`),
      { v: 'e2' },
      'the bytes are on the shared tier and the answer says they may not be, which is the direction ' +
        'this method is allowed to be wrong in: a fail-closed caller retries an idempotent re-put'
    )
  })

  test('a store that does not acknowledge is never read as having stored', async ({ assert }) => {
    const { api, state } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })

    state.ackShared = false
    const sharedRefused = await cache.cacheFor('t1').writeShared('k', 1)
    assert.equal(sharedRefused.tier, 'local-only')

    state.ackShared = true
    state.ackConfigured = false
    const configuredRefused = await cache.cacheFor('t1').writeShared('k', 1)
    assert.equal(configuredRefused.tier, 'unknown')
  })

  test('WITHOUT THE PEER THE ANSWER IS `local-only` AND NOT A REJECTION, which keeps CTR-01', async ({
    assert,
  }) => {
    const announced: string[] = []
    const cache = createCache({ loadLibrary: async () => null, announce: (m) => announced.push(m) })

    const result = await cache.cacheFor('t1').writeShared('epoch', 'e2')

    // A write that threw here would turn an optional peer into a hard dependency for anybody who
    // wanted a tier, which is the whole of CTR-01. The caller decides, and the AI's fail-closed one
    // refuses, which is what its single-pod hatch is for.
    assert.equal(result.tier, 'local-only')
    assert.include(result.tier === 'local-only' ? result.reason : '', 'not installed')
    const found = await cache.cacheFor('t1').read<string>('epoch', 'local-first')
    assert.equal(
      found.hit ? found.value : null,
      'e2',
      'and the answer is true of where the bytes are: the fallback map took them'
    )
    assert.lengthOf(announced, 1, 'the degradation is announced on this path too')
  })

  test('THE SHARED TIER IS REPORTED AS PRESENCE AND NEVER AS HEALTH', async ({ assert }) => {
    // THE CASE THE CLOSING ROUND OF 2026-11-20 ADDED THIS MEMBER FOR, and the second assertion is
    // the one that matters. Four lenses found the same defect independently: a `shared-only` read on
    // a host with no peer answers a MISS, which is indistinguishable from "this key is not there",
    // and the AI satellite's fail-closed reader read that as "no purge has ever happened". So its
    // keyspace was pinned to the never-bumped epoch, a purge reported success, and a paid,
    // PII-bearing review hold stayed collectable for ever.
    //
    // One predicate answers it, and it reports the peer's PRESENCE. A dead Redis is a present layer
    // that cannot be reached, which is what the write's tier and the read's rejection are for, and a
    // caller that read this as health would rebuild the defect with the arrow reversed.
    const { api, state } = fakeProvider()
    const withPeer = createCache({ loadLibrary: async () => api })
    assert.equal(await withPeer.cacheFor('t1').sharedTier(), 'present')

    state.failShared = true
    assert.equal(
      await withPeer.cacheFor('t1').sharedTier(),
      'present',
      'a dead shared layer is a PRESENT one that cannot be reached, and this member must not ' +
        'conflate the two: that conflation is the same defect in the other direction'
    )

    const withoutPeer = createCache({ loadLibrary: async () => null })
    assert.equal(await withoutPeer.cacheFor('t1').sharedTier(), 'absent')
  })

  test('the ordinary write is unchanged, which is the null arm of the whole invariant', async ({
    assert,
  }) => {
    const { api, state } = fakeProvider()
    const cache = createCache({ loadLibrary: async () => api })
    state.failShared = true

    // Not a rejection and not a result object: `write` still resolves to nothing on a dead shared
    // layer, because for a cache that is the right posture and CTR-10 does not move it.
    assert.isUndefined(await cache.cacheFor('t1').write('k', 1))
  })
})
// @sol-invariant-end CTR-10

test.group('CTR-02: the cache without its optional peer', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    resetCacheFallbackForTesting()
    resetCacheAnnouncementForTesting()
    return () => {
      __resetConfigForTests()
      resetCacheFallbackForTesting()
      resetCacheAnnouncementForTesting()
    }
  })

  test('it still caches, in process, which is section 4 fail-open row', async ({ assert }) => {
    const said: string[] = []
    const cache = createCache({ loadLibrary: async () => null, announce: (m) => said.push(m) })

    await cache.cacheFor('t1').write('a', 'value')
    const found = await cache.cacheFor('t1').read<string>('a', 'local-first')
    assert.isTrue(found.hit)
    assert.equal(found.hit ? found.value : null, 'value')
  })

  test('THE DEGRADATION IS ANNOUNCED, which is what makes this a third posture', async ({
    assert,
  }) => {
    const said: string[] = []
    const cache = createCache({ loadLibrary: async () => null, announce: (m) => said.push(m) })

    await cache.cacheFor('t1').read('a', 'local-first')
    assert.lengthOf(said, 1, 'the operator is told')
    assert.include(said[0]!, 'STALE', 'and told what goes wrong, not just that something did')
    assert.include(said[0]!, 'npm i bentocache')
  })

  test('and announced ONCE, so it does not become a line per read', async ({ assert }) => {
    const said: string[] = []
    const cache = createCache({ loadLibrary: async () => null, announce: (m) => said.push(m) })

    await cache.cacheFor('t1').read('a', 'local-first')
    await cache.cacheFor('t1').write('a', 1)
    await cache.cacheFor('t2').read('b', 'local-first')
    await cache.cacheFor('t2').forget('b')
    assert.lengthOf(said, 1, 'an operator who filters a repeated line has not been told anything')
  })

  test('SHARED-ONLY MISSES HERE while local-first hits, which is CTR-09 second mutant', async ({
    assert,
  }) => {
    const said: string[] = []
    const cache = createCache({ loadLibrary: async () => null, announce: (m) => said.push(m) })

    await cache.cacheFor('t1').write('a', 'value')
    const localFirst = await cache.cacheFor('t1').read<string>('a', 'local-first')
    const sharedOnly = await cache.cacheFor('t1').read<string>('a', 'shared-only')

    assert.isTrue(localFirst.hit, 'the in-process map is the whole of this host cache')
    assert.isFalse(
      sharedOnly.hit,
      'and it is not a shared layer, so the mode answers a miss rather than this value'
    )
    // The miss is attributable to the absent shared layer rather than to an empty store, which is
    // why both reads are in one case against one written key. And it still announces: a process
    // entering the mode on a host with no peer is exactly the operator who needs to be told.
    assert.lengthOf(said, 1)
  })

  test('a stored null is still a hit on the degraded store', async ({ assert }) => {
    const cache = createCache({ loadLibrary: async () => null, announce: () => {} })
    await cache.cacheFor('t1').write('n', null)
    const found = await cache.cacheFor('t1').read<null>('n', 'local-first')
    assert.isTrue(found.hit, 'the envelope is applied on both paths or the two postures disagree')
  })

  test('the degraded store honours a TTL against the injected clock', async ({ assert }) => {
    let clock = 1_000_000
    const cache = createCache({
      loadLibrary: async () => null,
      announce: () => {},
      now: () => clock,
    })

    await cache.cacheFor('t1').write('a', 'value', { ttlMs: 5_000 })
    assert.isTrue((await cache.cacheFor('t1').read('a', 'local-first')).hit)

    clock += 5_001
    assert.isFalse(
      (await cache.cacheFor('t1').read('a', 'local-first')).hit,
      'an expired entry is a miss and not a stale hit'
    )
  })

  test('a write with no TTL does not expire', async ({ assert }) => {
    let clock = 1_000_000
    const cache = createCache({
      loadLibrary: async () => null,
      announce: () => {},
      now: () => clock,
    })
    await cache.cacheFor('t1').write('forever', 1)
    clock += 10_000_000
    assert.isTrue((await cache.cacheFor('t1').read('forever', 'local-first')).hit)
  })
})

test.group('CTR-02: the tenant queue', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    return () => __resetConfigForTests()
  })

  test('a dispatch reaches the engine with the options the contract declares', async ({
    assert,
  }) => {
    const engine = fakeEngine()
    const queue = createQueue({
      createQueue: () => engine.handle as never,
      getLogger: async () => null,
    })

    await queue.dispatch('t1', 'send-digest', { userId: 7 }, { jobId: 'fixed', delay: 250 })

    assert.lengthOf(engine.calls.added, 1)
    assert.equal(engine.calls.added[0]!.name, 'send-digest')
    assert.deepEqual(engine.calls.added[0]!.payload, { userId: 7 })
    assert.deepEqual(
      engine.calls.added[0]!.opts,
      { jobId: 'fixed', delay: 250 },
      'the translation is explicit, so a field the contract does not carry cannot pass through'
    )
  })

  test('an option the contract does not declare cannot reach the engine', async ({ assert }) => {
    const engine = fakeEngine()
    const queue = createQueue({
      createQueue: () => engine.handle as never,
      getLogger: async () => null,
    })

    // The cast is the point: a caller reaching past the contract still cannot smuggle a field
    // through, because the adapter copies the four it knows rather than spreading the object.
    await queue.dispatch('t1', 'j', {}, { jobId: 'a', repeat: { every: 1000 } } as never)
    assert.deepEqual(Object.keys(engine.calls.added[0]!.opts), ['jobId'])
  })

  test('the queue name comes from the configured prefix and needs no engine', ({ assert }) => {
    const queue = createQueue({ loadLibrary: async () => null })
    assert.equal(queue.queueNameFor('t1'), 'tenant_jobs_t1')
  })

  test('warm opens one handle per tenant and reuses it', async ({ assert }) => {
    let built = 0
    const engine = fakeEngine()
    const queue = createQueue({
      createQueue: () => {
        built++
        return engine.handle as never
      },
      getLogger: async () => null,
    })

    await queue.warm('t1')
    await queue.warm('t1')
    await queue.dispatch('t1', 'j', {})
    assert.equal(
      built,
      1,
      'the persistent handle is built once, which is what bounds the connections'
    )
    assert.equal(queue.openHandleCount, 1)
  })

  test('inspect asks for active jobs only when something is active', async ({ assert }) => {
    const engine = fakeEngine()
    const queue = createQueue({
      createQueue: () => engine.handle as never,
      getLogger: async () => null,
    })

    await queue.inspect('t1')
    assert.lengthOf(engine.calls.getActiveArgs, 0, 'an idle queue costs one round trip and not two')

    engine.counts.active = 2
    engine.active.push({ id: 'a', timestamp: 10, processedOn: 20 })
    const seen = await queue.inspect('t1')
    assert.lengthOf(engine.calls.getActiveArgs, 1)
    assert.deepEqual(engine.calls.getActiveArgs[0], [0, DEFAULT_ACTIVE_JOB_LIMIT - 1])
    assert.deepEqual(seen.activeJobs, [{ id: 'a', timestamp: 10, processedOn: 20 }])
  })

  test('a job that has not been picked up reports processedOn as null', async ({ assert }) => {
    const engine = fakeEngine()
    engine.counts.active = 1
    engine.active.push({ id: 'b', timestamp: 10, processedOn: null })
    const queue = createQueue({
      createQueue: () => engine.handle as never,
      getLogger: async () => null,
    })
    const seen = await queue.inspect('t1')
    assert.equal(
      seen.activeJobs[0]!.processedOn,
      null,
      'stall detection turns on this distinction, so it is a state and not a missing field'
    )
  })

  test('an inspection closes its short-lived handle', async ({ assert }) => {
    const engine = fakeEngine()
    const queue = createQueue({
      createQueue: () => engine.handle as never,
      getLogger: async () => null,
    })
    await queue.inspect('t1')
    assert.equal(
      engine.calls.closed,
      1,
      'a polled path that leaks a handle exhausts Redis maxclients'
    )
    assert.equal(queue.openHandleCount, 0, 'and it never joins the persistent map')
  })

  test('closeAll drops every persistent handle and the map with it', async ({ assert }) => {
    const engine = fakeEngine()
    const queue = createQueue({
      createQueue: () => engine.handle as never,
      getLogger: async () => null,
    })
    await queue.warm('t1')
    await queue.warm('t2')
    assert.equal(queue.openHandleCount, 2)

    await queue.closeAll()
    assert.equal(queue.openHandleCount, 0)
    assert.equal(engine.calls.closed, 2, 'this is the socket that used to survive a SIGTERM')
  })

  test('destroy obliterates unconditionally, even for a tenant this process never dispatched to', async ({
    assert,
  }) => {
    const engine = fakeEngine()
    const queue = createQueue({
      createQueue: () => engine.handle as never,
      getLogger: async () => null,
    })

    await queue.destroy('never-seen')
    assert.equal(
      engine.calls.obliterated,
      1,
      'the worker running an uninstall may have restarted since install, so a map-only destroy ' +
        'would orphan the durable keys'
    )
    assert.equal(engine.calls.closed, 1)
    assert.equal(queue.openHandleCount, 0)
  })
})

test.group('CTR-02: the queue without its optional peer', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    return () => __resetConfigForTests()
  })

  /** No `createQueue` seam, so the adapter has to resolve the library and finds nothing. */
  const peerless = () => createQueue({ loadLibrary: async () => null, getLogger: async () => null })

  test('A DISPATCH REFUSES RATHER THAN RESOLVING, which is the only fail-closed row in section 4', async ({
    assert,
  }) => {
    let error: unknown = null
    try {
      await peerless().dispatch('t1', 'j', {})
    } catch (err) {
      error = err
    }
    assert.isNotNull(
      error,
      'a job reported as enqueued and never enqueued is work the system believes it did'
    )
    assert.include(
      String((error as Error).message),
      'npm i bullmq',
      'and the message names the fix'
    )
  })

  test('so does warming, and so does an inspection', async ({ assert }) => {
    const queue = peerless()
    let warmFailed = false
    let inspectFailed = false
    try {
      await queue.warm('t1')
    } catch {
      warmFailed = true
    }
    try {
      await queue.inspect('t1')
    } catch {
      inspectFailed = true
    }
    assert.isTrue(warmFailed)
    assert.isTrue(inspectFailed, 'answering an empty inspection would report a healthy queue')
  })

  test('closeAll is the one member that resolves anyway', async ({ assert }) => {
    // With no engine nothing was ever opened, so there is nothing to close, and refusing here would
    // turn a missing optional peer into a process that cannot shut down cleanly.
    await peerless().closeAll()
    assert.equal(peerless().openHandleCount, 0)
  })

  test('and the queue name still answers, because it is a prefix and not a connection', ({
    assert,
  }) => {
    assert.equal(peerless().queueNameFor('t1'), 'tenant_jobs_t1')
  })
})
