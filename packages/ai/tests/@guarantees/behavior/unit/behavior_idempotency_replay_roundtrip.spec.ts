import { test } from '@japa/runner'
import { clientScopeFor } from '../../../helpers/idempotency_doubles.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  deriveAiOperationMacKey,
  operationMac,
  type AiIdempotencyScope,
  type AiIdempotencyStore,
  type AiOperationDescriptor,
  type CachedJsonResponse,
  type CachedSseResponse,
} from '../../../../src/async/idempotency.js'

/**
 * The replay round trip against a Map-backed store double: save-then-lookup
 * returns the exact frames, the epoch bump invalidates, and every store
 * failure degrades to "no replay" (fail-open), except the epoch-unreadable
 * privacy edge which also yields no replay.
 *
 * Both stored shapes are exercised. A streamed answer round-trips its frames; a
 * one-shot answer round-trips its serialized body and its status. They share every
 * rail below them (the MAC, the epoch, the byte cap, the outage behaviour), which is
 * the point of one service holding both instead of a second cache growing next to it.
 */

interface FakeEntry {
  value: string
  ttlMs: number
}

function fakeStore() {
  const data = new Map<string, FakeEntry>()
  let failGet = false
  let failSet = false
  let failEpochOnly = false
  const store: AiIdempotencyStore = {
    async get(tenantId, key) {
      if (failGet) throw new Error('redis down')
      if (failEpochOnly && key === 'ai:idem:epoch') throw new Error('redis flaky')
      return data.get(`${tenantId}|${key}`)?.value
    },
    // The shared-tier read, modelled the way the real adapter maps it: a store that cannot answer
    // past the local layer reports `unreachable` rather than throwing, because the production
    // implementation catches sol's rejection and turns it into this verdict.
    async getShared(tenantId, key) {
      if (failGet || (failEpochOnly && key === 'ai:idem:epoch')) {
        return { tier: 'unreachable', reason: 'redis down' }
      }
      return { tier: 'shared', value: data.get(`${tenantId}|${key}`)?.value ?? null }
    },
    async set(tenantId, key, value, ttlMs) {
      if (failSet) throw new Error('redis down')
      data.set(`${tenantId}|${key}`, { value, ttlMs })
    },
    // The shared-tier write, modelled the way the real adapter maps it: this fake's map IS its
    // fleet, so a write that lands in it landed on the shared tier, and the outage switches answer
    // a TIER rather than throwing, because the production implementation catches sol's rejection
    // and turns it into one. `failSet` is `unknown` and not `local-only` on purpose: a store that
    // cannot write at all has not kept the value anywhere, and `local-only` would claim it had.
    async hasSharedTier() {
      return true
    },
    async setShared(tenantId, key, value, ttlMs) {
      if (failSet) return { tier: 'unknown', reason: 'redis down' }
      data.set(`${tenantId}|${key}`, { value, ttlMs })
      return { tier: 'shared' }
    },
  }
  return {
    store,
    data,
    setFailGet: (v: boolean) => (failGet = v),
    setFailSet: (v: boolean) => (failSet = v),
    setFailEpochOnly: (v: boolean) => (failEpochOnly = v),
  }
}

function makeService(store: AiIdempotencyStore, overrides: { maxBytes?: number } = {}) {
  return new AiIdempotencyService({
    store,
    macKey: deriveAiIdempotencyMacKey('app-key-under-test'),
    ttlMs: 60_000,
    ...(overrides.maxBytes !== undefined ? { maxBytes: overrides.maxBytes } : {}),
  })
}

const scope: AiIdempotencyScope = clientScopeFor({
  tenantId: 'tenant-a',
  principal: 'user-1',
  sessionId: 's1',
  headerKey: 'retry-1',
})

/** The one operation every round-trip case below replays: same ask, same MAC. */
const operation: AiOperationDescriptor = {
  op: 'chat',
  model: 'test-model',
  maxTokens: 256,
  messages: [{ role: 'user', content: 'hola' }],
  retrieve: undefined,
  schema: undefined,
  images: [],
  task: undefined,
}

const OP_MAC = operationMac(
  deriveAiOperationMacKey(deriveAiIdempotencyMacKey('app-key-under-test')),
  operation
)

const completed: CachedSseResponse = {
  v: 5,
  kind: 'sse',
  op: OP_MAC,
  frames: ['id: 1\nevent: token\ndata: hola\n\n', 'id: 2\nevent: token\ndata: mundo\n\n'],
  lastEventId: '2',
  result: { tokensSettled: 7, fragments: 2 },
}

/** What the caller of a streamed answer looks for. */
const SSE = { op: 'chat', kind: 'sse' } as const

/** The same ask under the one-shot operation, whose answer is a body rather than frames. */
const extraction: AiOperationDescriptor = { ...operation, op: 'extract' }

const EXTRACT_OP_MAC = operationMac(
  deriveAiOperationMacKey(deriveAiIdempotencyMacKey('app-key-under-test')),
  extraction
)

const extracted: CachedJsonResponse = {
  v: 5,
  kind: 'json',
  op: EXTRACT_OP_MAC,
  status: 200,
  body: '{"total":"19.99","currency":"EUR"}',
  result: { tokensSettled: 41, fragments: 0 },
}

/** What the caller of a one-shot answer looks for. */
const JSON_BODY = { op: 'extract', kind: 'json' } as const

test.group('idempotency replay round trip', () => {
  test('save then lookup returns the exact frames and result', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = makeService(store)

    await svc.save(scope, completed)
    const replay = await svc.lookup(scope, OP_MAC, SSE)

    assert.deepEqual(replay, completed)
  })

  test('a one-shot answer round-trips its body bytes and its status', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = makeService(store)

    await svc.save(scope, extracted)
    const replay = await svc.lookup(scope, EXTRACT_OP_MAC, JSON_BODY)

    assert.deepEqual(replay, extracted)
    // The bytes, not an object that re-serializes to something equivalent: a client
    // is free to hash what it received, and a replay it cannot hash the same way is
    // not the same answer.
    assert.equal(replay?.body, extracted.body)
  })

  test('two operations under one key never see each other', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = makeService(store)
    await svc.save(scope, completed)

    // `op` rides the operation MAC, so the same Idempotency-Key used for a different
    // KIND of ask is the reuse violation, surfaced rather than dissolved into a miss.
    await assert.rejects(
      () => svc.lookup(scope, EXTRACT_OP_MAC, JSON_BODY),
      /already used for a different operation/
    )
  })

  test('a different scope misses', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = makeService(store)
    await svc.save(scope, completed)

    assert.isNull(await svc.lookup({ ...scope, principal: 'user-2' }, OP_MAC, SSE))
    assert.isNull(await svc.lookup({ ...scope, headerKey: 'retry-2' }, OP_MAC, SSE))
  })

  test('bumping the epoch makes every prior entry unreachable', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = makeService(store)
    await svc.save(scope, completed)
    assert.deepEqual(await svc.lookup(scope, OP_MAC, SSE), completed)

    await svc.bumpEpoch(scope.tenantId)

    assert.isNull(await svc.lookup(scope, OP_MAC, SSE), 'post-bump lookups must miss')
    await svc.save(scope, completed)
    assert.deepEqual(
      await svc.lookup(scope, OP_MAC, SSE),
      completed,
      'the new epoch works normally'
    )
  })

  test('the epoch bump is per tenant', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = makeService(store)
    const otherTenant: AiIdempotencyScope = { ...scope, tenantId: 'tenant-b' }
    await svc.save(scope, completed)
    await svc.save(otherTenant, completed)

    await svc.bumpEpoch(scope.tenantId)

    assert.isNull(await svc.lookup(scope, OP_MAC, SSE))
    assert.deepEqual(
      await svc.lookup(otherTenant, OP_MAC, SSE),
      completed,
      'other tenants keep their cache'
    )
  })

  test('a store read failure degrades to no replay, never a throw', async ({ assert }) => {
    const fake = fakeStore()
    const svc = makeService(fake.store)
    await svc.save(scope, completed)

    fake.setFailGet(true)
    assert.isNull(await svc.lookup(scope, OP_MAC, SSE))
  })

  test('a store write failure never fails the save call', async ({ assert }) => {
    const fake = fakeStore()
    const svc = makeService(fake.store)
    fake.setFailSet(true)

    await svc.save(scope, completed)
    fake.setFailSet(false)
    assert.isNull(await svc.lookup(scope, OP_MAC, SSE), 'nothing was persisted, and nothing threw')
  })

  test('an unreadable epoch yields no replay AND no save (the privacy direction)', async ({
    assert,
  }) => {
    const fake = fakeStore()
    const svc = makeService(fake.store)
    await svc.save(scope, completed)

    fake.setFailEpochOnly(true)
    assert.isNull(await svc.lookup(scope, OP_MAC, SSE), 'cannot confirm the epoch, so no replay')

    await svc.save(scope, completed)
    assert.equal(
      [...fake.data.keys()].filter((k) => !k.endsWith('ai:idem:epoch')).length,
      1,
      'no second entry lands while the epoch is unreadable'
    )
  })

  test('an oversized response is simply not cached', async ({ assert }) => {
    const { store, data } = fakeStore()
    const svc = makeService(store, { maxBytes: 64 })

    await svc.save(scope, completed)
    assert.equal(data.size, 0, 'over the byte cap, the save is a no-op')
  })

  test('corrupt or foreign-shaped entries are misses, never throws', async ({ assert }) => {
    const fake = fakeStore()
    const svc = makeService(fake.store)
    const key = svc.entryKey(scope, '0')
    const result = { tokensSettled: 0, fragments: 0 }

    for (const raw of [
      'not json',
      '"a string"',
      '{}',
      // A v1 entry: no operation MAC, so it can never be proved to belong to this ask.
      JSON.stringify({ v: 1, frames: [], result }),
      // A v2 entry: it has a MAC but no kind, so nothing says which shape those bytes
      // are. Same clean miss as v1, and for the same reason the version exists.
      JSON.stringify({ v: 2, op: OP_MAC, frames: [], result }),
      // A v3 entry: well-formed, but its MAC was computed over a shorter descriptor
      // array, so believing it would mean replaying an answer to a question we can no
      // longer prove was the same one.
      JSON.stringify({ v: 3, kind: 'sse', op: OP_MAC, frames: [], result }),
      // The MAC field missing or empty is the unprovable case again.
      JSON.stringify({ v: 4, kind: 'sse', frames: [], result }),
      JSON.stringify({ v: 4, kind: 'sse', op: '', frames: [], result }),
      // A kind nothing here can read: a newer deploy's variant, seen by an older one.
      JSON.stringify({ v: 4, kind: 'batch', op: OP_MAC, result }),
      JSON.stringify({ v: 4, op: OP_MAC, frames: [], result }),
      JSON.stringify({ v: 4, kind: 'sse', op: OP_MAC, frames: [1], result }),
      JSON.stringify({ v: 4, kind: 'sse', op: OP_MAC }),
      JSON.stringify({
        v: 5,
        kind: 'sse',
        op: OP_MAC,
        frames: [],
        result: { tokensSettled: 'x', fragments: 0 },
      }),
      // The body variant's own shape checks: a non-integer status and a body that is
      // not already serialized are both unreplayable.
      JSON.stringify({ v: 4, kind: 'json', op: OP_MAC, status: 200.5, body: '{}', result }),
      JSON.stringify({ v: 4, kind: 'json', op: OP_MAC, status: 200, body: { a: 1 }, result }),
      JSON.stringify({ v: 4, kind: 'json', op: OP_MAC, body: '{}', result }),
    ]) {
      fake.data.set(`${scope.tenantId}|${key}`, { value: raw, ttlMs: 60_000 })
      assert.isNull(await svc.lookup(scope, OP_MAC, SSE), `should miss on: ${raw}`)
    }
  })

  test('an entry of another shape is a miss, never a half-read replay', async ({ assert }) => {
    const fake = fakeStore()
    const svc = makeService(fake.store)

    // Reachable only by writing it under the wrong caller's MAC by hand, which is
    // exactly the code-change case the narrowing exists for: `op` is inside the MAC,
    // so nothing a client sends can produce this. The caller that cannot write frames
    // gets nothing rather than an entry it would have to guess at.
    fake.data.set(`${scope.tenantId}|${svc.entryKey(scope, '0')}`, {
      value: JSON.stringify({ ...extracted, op: OP_MAC }),
      ttlMs: 60_000,
    })

    assert.isNull(await svc.lookup(scope, OP_MAC, SSE))
  })

  test('entries are written with the configured TTL and the epoch outlives them', async ({
    assert,
  }) => {
    const fake = fakeStore()
    const svc = makeService(fake.store)
    await svc.save(scope, completed)
    await svc.bumpEpoch(scope.tenantId)

    const entryTtls = [...fake.data.entries()]
      .filter(([k]) => !k.endsWith('ai:idem:epoch'))
      .map(([, v]) => v.ttlMs)
    const epochTtl = fake.data.get(`${scope.tenantId}|ai:idem:epoch`)?.ttlMs
    assert.deepEqual(entryTtls, [60_000])
    assert.isAtLeast(epochTtl!, 24 * 60 * 60 * 1000)
  })
})
