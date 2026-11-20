import { test } from '@japa/runner'
import type { CachedAiResponse } from '../../../../src/async/idempotency.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  semanticScope,
  type AiIdempotencyStore,
} from '../../../../src/async/idempotency.js'
import { encodeQueryVector } from '../../../../src/cost/semantic_cache.js'
import { AI_SEMANTIC_CACHE_SHARED_PRINCIPAL as SHARED } from '../../../../src/config/constants.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The similarity index is an optimisation, so every way it can fail resolves to "no
 * near hit" and the chat runs exactly as it would have without the feature.
 *
 * The reason this needs asserting rather than assuming is the direction of the mistake
 * it prevents. A cache that throws on a Redis blip refuses a request the deployment
 * could have served, and it refuses it for a reason no host consented to when they
 * enabled answer sharing. The idempotency read next door has the same posture and the
 * same rationale written on it.
 *
 * The read is deliberately NOT routed through the host's `resilience.idempotency.policy`
 * either. A host choosing `fail-closed` said something about REPLAYS, where refusing is
 * the honest answer to "did this already happen". This index answers "is there anything
 * like this lying around", and no request should become a 503 over that.
 */

const TENANT = '11111111-1111-4111-8111-111111111111'
const MAC_KEY = deriveAiIdempotencyMacKey('a'.repeat(32))

function service(store: AiIdempotencyStore, policy?: 'fail-open' | 'fail-closed') {
  return new AiIdempotencyService({
    store,
    macKey: MAC_KEY,
    ...(policy === undefined ? {} : { resiliencePolicy: policy }),
  })
}

const ENTRY = {
  mac: 'c'.repeat(64),
  model: 'embed-small',
  bucket: 'b'.repeat(64),
  vector: encodeQueryVector([1, 0]),
}

test.group('resilience | a broken index is a cache miss, never a refusal', () => {
  test('a store that throws on read resolves to no remembered questions', async ({ assert }) => {
    const idem = service({
      async get() {
        throw new Error('redis is down')
      },
      getShared: noSharedTier,
      setShared: noSharedWrite,
      hasSharedTier: claimsSharedTier,
      async set() {},
    })
    assert.deepEqual([...(await idem.readSemanticIndex(TENANT))], [])
  })

  test('even when the host configured the replay read fail-closed', async ({ assert }) => {
    // The one that would be easy to get wrong by reusing the neighbouring policy: a host
    // that wants a refused REPLAY on an outage has not asked for a refused CHAT because
    // an optimisation could not run.
    const idem = service(
      {
        async get() {
          throw new Error('redis is down')
        },
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        async set() {},
      },
      'fail-closed'
    )
    assert.deepEqual([...(await idem.readSemanticIndex(TENANT))], [])
  })

  test('a resilience SEAM that throws under fail-open is swallowed too', async ({ assert }) => {
    // The layer the mutation harness found unproven, and it is deliberate rather than
    // belt-and-braces by accident. `runResilientPassthrough` converts a fail-open throw
    // into the fallback, so with the default seam the catch inside `readSemanticIndex`
    // is unreachable and a spec using that seam proves nothing about it.
    //
    // But the seam is INJECTED. The kernel's `ResilienceService` is a collaborator this
    // package does not own, and the whole posture of this module is that a promise made
    // here does not rest on somebody else honouring their contract. `#writeEntry` carries
    // the same swallow for the same reason, with the reasoning written on it. So this
    // case injects a seam that breaks that contract and asserts the promise survives it.
    const idem = new AiIdempotencyService({
      store: {
        async get() {
          return undefined
        },
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        async set() {},
      },
      macKey: MAC_KEY,
      runResilient: async () => {
        throw new Error('the seam itself is broken')
      },
    })

    assert.deepEqual([...(await idem.readSemanticIndex(TENANT))], [])
    await assert.doesNotReject(() =>
      idem.rememberShareable(
        semanticScope({ tenantId: TENANT, principal: SHARED, operationMac: ENTRY.mac }),
        sharedAnswer(),
        ENTRY,
        { ttlMs: 60_000, maxEntries: 8 }
      )
    )
  })

  test('and a seam that breaks only AFTER the epoch read is swallowed as well', async ({
    assert,
  }) => {
    // Two guards sit in front of this read: the best-effort epoch accessor and the catch
    // around the index read itself. A seam that breaks for EVERYTHING only proves the
    // first one, because the epoch resolves to null and the second never runs. This case
    // reaches past it.
    //
    // The discrimination is by call ORDER rather than by operation label, because both
    // reads are the same `idempotency.lookup` operation on the same dependency: the
    // epoch read goes first, the index read second. A per-operation circuit could not
    // tell them apart either, which is what makes "the epoch answered and the next read
    // did not" a real thing that happens rather than a contrivance.
    let calls = 0
    const idem = new AiIdempotencyService({
      store: {
        async get() {
          return undefined
        },
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        async set() {},
      },
      macKey: MAC_KEY,
      runResilient: async (options) => {
        calls += 1
        if (calls === 1) return (await options.run()) as never
        throw new Error('the seam broke after the epoch read')
      },
    })

    assert.deepEqual([...(await idem.readSemanticIndex(TENANT))], [])
  })

  test('a store that throws on write does not fail the response already sent', async ({
    assert,
  }) => {
    const idem = service({
      async get() {
        return undefined
      },
      getShared: noSharedTier,
      setShared: noSharedWrite,
      hasSharedTier: claimsSharedTier,
      async set() {
        throw new Error('redis is down')
      },
    })
    await assert.doesNotReject(() =>
      idem.rememberShareable(
        semanticScope({ tenantId: TENANT, principal: SHARED, operationMac: ENTRY.mac }),
        sharedAnswer(),
        ENTRY,
        { ttlMs: 60_000, maxEntries: 8 }
      )
    )
  })

  test('a corrupt payload is dropped whole rather than read in part', async ({ assert }) => {
    // Half an index is worse than none: comparing a question against the rows that
    // happened to parse is a distance computed over a document nobody wrote.
    const map = new Map<string, string>()
    const store: AiIdempotencyStore = {
      async get(tenantId, key) {
        return map.get(`${tenantId}:${key}`)
      },
      getShared: noSharedTier,
      setShared: noSharedWrite,
      hasSharedTier: claimsSharedTier,
      async set(tenantId, key, value) {
        map.set(`${tenantId}:${key}`, value)
      },
    }
    const idem = service(store)
    await idem.rememberShareable(
      semanticScope({ tenantId: TENANT, principal: SHARED, operationMac: ENTRY.mac }),
      sharedAnswer(),
      ENTRY,
      { ttlMs: 60_000, maxEntries: 8 }
    )

    const key = [...map.keys()].find((k) => k.includes('sem'))!
    for (const corrupt of [
      'not json at all',
      JSON.stringify({ v: 999, entries: [ENTRY] }),
      JSON.stringify({ v: 1, entries: [{ mac: 'x'.repeat(64) }] }),
      JSON.stringify({ v: 1, entries: [ENTRY, { mac: '', model: '', bucket: '', vector: '' }] }),
    ]) {
      map.set(key, corrupt)
      assert.deepEqual(
        [...(await idem.readSemanticIndex(TENANT))],
        [],
        `a payload this shape must read as nothing: ${corrupt.slice(0, 40)}`
      )
    }
  })
})

/**
 * The shared answer every remembered question now points at.
 *
 * N5 replaced `appendSemanticIndex` with `rememberShareable`, which writes the answer and the row
 * in one call off one clock read, so a case that wants a row in the ring has to supply the answer
 * the row addresses. That is not ceremony: a row pointing at nothing is exactly the state the
 * deadline exists to prevent, one step earlier.
 */
function sharedAnswer(): CachedAiResponse {
  return {
    v: 5,
    kind: 'sse',
    op: 'f'.repeat(64),
    frames: ['id: 1\nevent: token\ndata: hola\n\n'],
    lastEventId: '1',
    sessionToken: undefined,
    result: { tokensSettled: 11, fragments: 1 },
  }
}
