import { test } from '@japa/runner'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  semanticScope,
  type AiIdempotencyStore,
  type CachedAiResponse,
} from '../../../../src/async/idempotency.js'
import { AI_SEMANTIC_CACHE_SHARED_PRINCIPAL as SHARED } from '../../../../src/config/constants.js'

/**
 * A ROW NEVER OUTLIVES THE ANSWER IT ADDRESSES, driven through the injected clock.
 *
 * N5's behavioural half, and the only enforcement its read side has: the expiry filter is behaviour
 * and not a type, since nothing at the type level forces a reader to apply it.
 *
 * THE DEFECT, in the terms it cost money in. `appendSemanticIndex` read the whole ring, prepended,
 * sliced and wrote the document back under a FRESH `options.ttlMs`, so a row's age was bounded by
 * `min(maxEntries x inter-arrival, last append + ttlMs)`: roughly 48 minutes at the defaults and two
 * hours at the ceiling. The answer it addressed was written once, under a TTL nothing refreshed, by a
 * separate call at a site that evaluated the same TTL resolver TWICE. So a dead row at distance 0.01
 * shadowed a live one at 0.05 in `nearestNeighbour`, `#nearReplay` received `cached === null`, and
 * the request paid for an embedding and the provider anyway.
 *
 * **AND THE WORST OF IT IS NOT THE WASTED CALL.** The depressed `near_hit` rate feeds the tuning
 * guidance in the operator docs, which reads a low hit rate as a reason to WIDEN the sharing
 * ceiling. So the defect's own symptom argues for loosening the bound that decides when one tenant's
 * answer may be handed to a stranger.
 *
 * RETENTION IS DELIBERATELY NOT THE CLAIM HERE, which the panel took off this defect:
 * `AI_MAX_RESIDUAL_TTL_MS` holds, because the epoch bump orphans the whole ring and it is reaped
 * within its own `ttlMs`. This file is about the hit rate and about a row never occupying a slot it
 * cannot honour.
 */

const TENANT = '11111111-1111-4111-8111-111111110009'
const macKey = deriveAiIdempotencyMacKey('semantic-index-deadline-app-key')
const TTL_MS = 120_000

/** A map-backed store: this spec's whole fleet, so a write into it is the shared tier. */
function mapStore() {
  const map = new Map<string, string>()
  const store: AiIdempotencyStore = {
    async get(tenantId, key) {
      return map.get(`${tenantId}:${key}`)
    },
    async getShared(tenantId, key) {
      return { tier: 'shared', value: map.get(`${tenantId}:${key}`) ?? null }
    },
    async hasSharedTier() {
      return true
    },
    async set(tenantId, key, value) {
      map.set(`${tenantId}:${key}`, value)
    },
    async setShared(tenantId, key, value) {
      map.set(`${tenantId}:${key}`, value)
      return { tier: 'shared' }
    },
  }
  return { store, map }
}

function answer(): CachedAiResponse {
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

test.group('behavior: semantic index rows do not outlive their answers', () => {
  test('THIRTY QUESTIONS A MINUTE APART LEAVE AT MOST TWO LIVE ROWS, not twenty-four', async ({
    assert,
  }) => {
    // The case the design specifies, and the number in its name is the point: with a 120 second TTL
    // and one question a minute, at most two rows can still be true. Before N5 the ring held
    // whatever `maxEntries` allowed, because every append refreshed every row's clock.
    const { store } = mapStore()
    const base = 1_770_000_000_000
    let now = base
    const svc = new AiIdempotencyService({ store, macKey, now: () => now })

    for (let i = 0; i < 30; i += 1) {
      now = base + i * 60_000
      await svc.rememberShareable(
        semanticScope({ tenantId: TENANT, principal: SHARED, operationMac: mac(i) }),
        answer(),
        { mac: mac(i), model: 'embed-small', bucket: 'b'.repeat(64), vector: 'AAAA' },
        { ttlMs: TTL_MS, maxEntries: 24 }
      )
    }

    const rows = await svc.readSemanticIndex(TENANT)
    assert.isAtMost(
      rows.length,
      2,
      'a 120s window and one question a minute admits two live rows; the ring held 24 before N5'
    )
    for (const row of rows) {
      assert.isAbove(row.notAfter, now, 'and not one of them has already expired')
    }
  })

  test('a row carries the deadline of the call that wrote it, not of the last append', async ({
    assert,
  }) => {
    // The mechanism, stated as a fact about one row rather than as a count. The first question's
    // deadline must not move when the second is remembered, which is exactly what the old
    // read-modify-write did to every row in the ring.
    const { store } = mapStore()
    const base = 1_770_000_000_000
    let now = base
    const svc = new AiIdempotencyService({ store, macKey, now: () => now })

    await svc.rememberShareable(
      semanticScope({ tenantId: TENANT, principal: SHARED, operationMac: mac(0) }),
      answer(),
      { mac: mac(0), model: 'embed-small', bucket: 'b'.repeat(64), vector: 'AAAA' },
      { ttlMs: TTL_MS, maxEntries: 24 }
    )
    const first = (await svc.readSemanticIndex(TENANT))[0]!

    now = base + 30_000
    await svc.rememberShareable(
      semanticScope({ tenantId: TENANT, principal: SHARED, operationMac: mac(1) }),
      answer(),
      { mac: mac(1), model: 'embed-small', bucket: 'b'.repeat(64), vector: 'AAAB' },
      { ttlMs: TTL_MS, maxEntries: 24 }
    )

    const after = await svc.readSemanticIndex(TENANT)
    const stillThere = after.find((row) => row.mac === mac(0))
    assert.isNotNull(stillThere ?? null, 'the first question is still inside its own window')
    assert.equal(
      stillThere!.notAfter,
      first.notAfter,
      'and its deadline did not move when the second question was remembered'
    )
    assert.equal(
      after.find((row) => row.mac === mac(1))!.notAfter,
      base + 30_000 + TTL_MS,
      'while the second carries the deadline of the call that wrote IT'
    )
  })

  test('an expired row is dropped on READ, which is where the hit rate was losing', async ({
    assert,
  }) => {
    const { store } = mapStore()
    const base = 1_770_000_000_000
    let now = base
    const svc = new AiIdempotencyService({ store, macKey, now: () => now })

    await svc.rememberShareable(
      semanticScope({ tenantId: TENANT, principal: SHARED, operationMac: mac(0) }),
      answer(),
      { mac: mac(0), model: 'embed-small', bucket: 'b'.repeat(64), vector: 'AAAA' },
      { ttlMs: TTL_MS, maxEntries: 24 }
    )
    assert.lengthOf(await svc.readSemanticIndex(TENANT), 1)

    // One millisecond past the deadline, with nothing else written. The row is still in the stored
    // document: what changed is that the reader will not hand it to `nearestNeighbour`, where a dead
    // row at a short distance shadows a live one further away.
    now = base + TTL_MS + 1
    assert.lengthOf(await svc.readSemanticIndex(TENANT), 0)
  })

  test('and ONE call writes both, which is what stops the two clocks diverging', async ({
    assert,
  }) => {
    // The altitude of the invariant, as an observation rather than a claim: the shared answer and
    // the row that addresses it are in the store after a single call, under one TTL that was
    // resolved once. The call site used to evaluate the resolver twice, three lines apart.
    const { store, map } = mapStore()
    const svc = new AiIdempotencyService({ store, macKey, now: () => 1_770_000_000_000 })

    await svc.rememberShareable(
      semanticScope({ tenantId: TENANT, principal: SHARED, operationMac: mac(0) }),
      answer(),
      { mac: mac(0), model: 'embed-small', bucket: 'b'.repeat(64), vector: 'AAAA' },
      { ttlMs: TTL_MS, maxEntries: 24 }
    )

    const keys = [...map.keys()]
    assert.lengthOf(keys, 2, `one answer and one index document, got: ${keys.join(', ')}`)
    assert.lengthOf(await svc.readSemanticIndex(TENANT), 1)
  })
})

/** A distinct 64-character MAC per question, so each one is its own row. */
function mac(i: number): string {
  return String(i).padStart(2, '0').repeat(32)
}
