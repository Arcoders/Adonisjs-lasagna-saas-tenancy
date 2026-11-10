import { test } from '@japa/runner'
import {
  createCache,
  resetCacheAnnouncementForTesting,
  resetCacheFallbackForTesting,
} from '../../../../src/adapters/cache_bentocache.js'
import { createQueue } from '../../../../src/adapters/queue_bullmq.js'
import { CACHE_READ_MODES, TENANT_CACHE_PREFIX } from '../../../../src/contracts/cache.js'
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

/** A stand-in for the library's cache provider, honouring the prefix the adapter writes. */
function fakeProvider() {
  const store = new Map<string, unknown>()
  const api = {
    namespace(ns: string) {
      return {
        ...api,
        async clear() {
          for (const key of [...store.keys()]) if (key.startsWith(`${ns}:`)) store.delete(key)
        },
      }
    },
    async get<T>({ key }: { key: string }): Promise<T> {
      // The library answers `undefined` for a key it does not hold, which is exactly the ambiguity
      // the adapter's envelope exists to resolve.
      return store.get(key) as T
    },
    async set({ key, value }: { key: string; value: unknown }) {
      store.set(key, value)
      return true
    },
    async delete({ key }: { key: string }) {
      return store.delete(key)
    },
    async clear() {
      store.clear()
    },
  }
  return { api, store }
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

  test('the mode vocabulary is closed, and shared-only is NOT in it yet', ({ assert }) => {
    // CTR-09's guard field: `shared-only` lands in the wave that lands a consumer that enters it,
    // carries no `@publishedFor` tag, and is deleted rather than tagged if none ever does. The one
    // entrant the ledger names is in the AI satellite, which this repository has not carried.
    assert.deepEqual([...CACHE_READ_MODES], ['local-first'])
    assert.notInclude([...CACHE_READ_MODES] as string[], 'shared-only')
  })
})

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
