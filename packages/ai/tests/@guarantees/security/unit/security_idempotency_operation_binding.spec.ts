import { test } from '@japa/runner'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  deriveAiOperationMacKey,
  operationMac,
  type AiIdempotencyScope,
  type AiIdempotencyStore,
  type AiOperationDescriptor,
  type CachedSseResponse,
} from '../../../../src/async/idempotency.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  claimsSharedTier,
  clientScopeFor,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * Operation binding: a cached response replays only for the operation that
 * produced it.
 *
 * The defect this closes was invisible by construction. The entry key MACed
 * tenant + principal + session + header key and nothing about the request body,
 * so a client reusing one `Idempotency-Key` for a different prompt silently
 * received the first answer. No error, no metric, no guard: indistinguishable
 * from the feature working.
 *
 * The fix deliberately is NOT "fold the body into the key". That turns the
 * violation into a cache MISS, so both operations run and the client keeps
 * believing it has retry safety it does not have. The key stays over the sharing
 * scope, the operation MAC is stored INSIDE the entry, and a mismatch refuses.
 */

const APP_KEY = 'app-key-under-test'
const OP_KEY = deriveAiOperationMacKey(deriveAiIdempotencyMacKey(APP_KEY))

function fakeStore() {
  const data = new Map<string, string>()
  const store: AiIdempotencyStore = {
    async get(tenantId, key) {
      return data.get(`${tenantId}|${key}`)
    },
    getShared: noSharedTier,
    setShared: noSharedWrite,
    hasSharedTier: claimsSharedTier,
    async set(tenantId, key, value) {
      data.set(`${tenantId}|${key}`, value)
    },
  }
  return { store, data }
}

function service(store: AiIdempotencyStore): AiIdempotencyService {
  return new AiIdempotencyService({ store, macKey: deriveAiIdempotencyMacKey(APP_KEY) })
}

const scope: AiIdempotencyScope = clientScopeFor({
  tenantId: 'tenant-a',
  principal: 'user-1',
  sessionId: 's1',
  headerKey: 'retry-1',
})

const askOne: AiOperationDescriptor = {
  op: 'chat',
  model: 'model-a',
  maxTokens: 256,
  messages: [{ role: 'user', content: 'what is the refund policy' }],
  retrieve: undefined,
  schema: undefined,
  images: [],
  task: undefined,
}

function cached(op: string): CachedSseResponse {
  return {
    v: 5,
    kind: 'sse',
    op,
    frames: ['id: 1\nevent: token\ndata: thirty days\n\n'],
    lastEventId: '1',
    result: { tokensSettled: 3, fragments: 1 },
  }
}

/** Every lookup here replays frames, so every one of them declares that shape. */
const SSE = { op: 'chat', kind: 'sse' } as const

test.group('idempotency operation binding', () => {
  test('the same key with different messages is refused, never replayed', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = service(store)

    // Turn one: an ordinary answer lands in the cache.
    const macOne = svc.operationMac(askOne)
    await svc.save(scope, cached(macOne))
    assert.deepEqual(
      await svc.lookup(scope, macOne, SSE),
      cached(macOne),
      'the honest retry still replays'
    )

    // Turn two: the SAME Idempotency-Key, a different question. Before this wave
    // the caller received the refund-policy answer to a question about deleting an
    // account, with nothing to tell them apart.
    const askTwo: AiOperationDescriptor = {
      ...askOne,
      messages: [{ role: 'user', content: 'delete my account' }],
    }
    const macTwo = svc.operationMac(askTwo)

    await assert.rejects(
      () => svc.lookup(scope, macTwo, SSE),
      /already used for a different operation/
    )
  })

  test('the refusal is a 422 idempotency_key_reused, fatal', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = service(store)
    await svc.save(scope, cached(svc.operationMac(askOne)))

    const other = svc.operationMac({ ...askOne, model: 'model-b' })
    let caught: unknown
    try {
      await svc.lookup(scope, other, SSE)
    } catch (error) {
      caught = error
    }

    assert.instanceOf(caught, AIException)
    const failure = caught as AIException
    assert.equal(failure.aiCode, 'idempotency_key_reused')
    assert.equal(failure.httpStatus, 422)
    assert.isFalse(failure.isRetryable(), 'the same key with the same body will fail identically')
  })

  test('every client-supplied field moves the operation MAC', ({ assert }) => {
    const variants: AiOperationDescriptor[] = [
      { ...askOne, op: 'embedding' },
      { ...askOne, model: 'model-b' },
      { ...askOne, model: undefined },
      { ...askOne, maxTokens: 512 },
      { ...askOne, messages: [{ role: 'user', content: 'something else' }] },
      // Role matters as much as content: the same text as a system turn is a
      // different operation, and a positional array is what keeps it so.
      { ...askOne, messages: [{ role: 'system', content: 'what is the refund policy' }] },
      {
        ...askOne,
        messages: [...askOne.messages, { role: 'assistant', content: 'thirty days' }],
      },
      { ...askOne, retrieve: JSON.stringify(['policies', null]) },
    ]

    const macs = new Set([
      operationMac(OP_KEY, askOne),
      ...variants.map((variant) => operationMac(OP_KEY, variant)),
    ])
    assert.equal(macs.size, variants.length + 1, 'every variant must produce a distinct MAC')
  })

  test('message ORDER is bound, so two turns cannot be swapped into a replay', ({ assert }) => {
    const forward: AiOperationDescriptor = {
      ...askOne,
      messages: [
        { role: 'user', content: 'first' },
        { role: 'user', content: 'second' },
      ],
    }
    const reversed: AiOperationDescriptor = {
      ...askOne,
      messages: [...forward.messages].reverse(),
    }
    assert.notEqual(operationMac(OP_KEY, forward), operationMac(OP_KEY, reversed))
  })

  test('an identical operation replays: the fix does not break retry safety', async ({
    assert,
  }) => {
    const { store } = fakeStore()
    const svc = service(store)
    const mac = svc.operationMac(askOne)
    await svc.save(scope, cached(mac))

    // A byte-identical re-ask, rebuilt from scratch rather than reusing the object,
    // so this pins the CANONICALIZATION and not object identity.
    const rebuilt: AiOperationDescriptor = {
      op: 'chat',
      model: 'model-a',
      maxTokens: 256,
      messages: [{ role: 'user', content: 'what is the refund policy' }],
      retrieve: undefined,
      schema: undefined,
      images: [],
      task: undefined,
    }
    assert.deepEqual(await svc.lookup(scope, svc.operationMac(rebuilt), SSE), cached(mac))
  })

  test('the MAC is keyed, not a bare digest of the prompt', ({ assert }) => {
    // A bare SHA-256 of a short prompt is an offline-dictionary handle: an
    // attacker with store read access could recover the question by guessing.
    // Two hosts must therefore derive unrelated MACs for the same operation.
    const otherKey = deriveAiOperationMacKey(deriveAiIdempotencyMacKey('a-different-app-key'))
    assert.notEqual(operationMac(OP_KEY, askOne), operationMac(otherKey, askOne))

    // And the operation key must not be the entry key: one addresses the cache,
    // the other is a value inside it.
    assert.notEqual(
      deriveAiIdempotencyMacKey(APP_KEY).toString('hex'),
      OP_KEY.toString('hex'),
      'the two HKDF labels must derive different keys'
    )
  })

  test('an entry from any previous version is a plain miss, never a conflict', async ({
    assert,
  }) => {
    const { store, data } = fakeStore()
    const svc = service(store)
    const key = svc.entryKey(scope, '0')
    const frames = ['id: 1\nevent: token\ndata: stale\n\n']

    // v1 carries no operation MAC; v2 carries one but no response kind, so nothing
    // in it says which shape those bytes are. Neither can be PROVED to answer this
    // ask, and the rule that follows is the same for both. Treating them as
    // conflicts would 422 honest retries for one TTL after the deploy; treating them
    // as misses simply re-runs them, and the cache is cold within the minute.
    for (const stale of [
      { v: 1, frames, result: { tokensSettled: 1, fragments: 1, lastEventId: '1' } },
      {
        v: 2,
        op: svc.operationMac(askOne),
        frames,
        result: { tokensSettled: 1, fragments: 1, lastEventId: '1' },
      },
    ]) {
      data.set(`${scope.tenantId}|${key}`, JSON.stringify(stale))
      assert.isNull(
        await svc.lookup(scope, svc.operationMac(askOne), SSE),
        `should miss on v${stale.v}`
      )
    }
  })

  test('the operation MAC never appears in the entry key', async ({ assert }) => {
    const { store } = fakeStore()
    const svc = service(store)
    const mac = svc.operationMac(askOne)

    // The two are deliberately separate: keying by operation would silently
    // downgrade a violation into a miss.
    assert.notInclude(svc.entryKey(scope, '0'), mac)
  })
})
