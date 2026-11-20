import { test } from '@japa/runner'
import { clientScopeFor } from '../../../helpers/idempotency_doubles.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  type AiIdempotencyScope,
  type AiIdempotencyStore,
} from '../../../../src/async/idempotency.js'
import {
  resolveSemanticCacheTtlMs,
  semanticCacheScope,
} from '../../../../src/cost/semantic_cache.js'
import {
  AI_MAX_RESIDUAL_TTL_MS,
  AI_SEMANTIC_CACHE_SHARED_PRINCIPAL,
  DEFAULT_AI_SEMANTIC_CACHE_TTL_MS,
} from '../../../../src/config/constants.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The shared cache is addressed by the ASK, which means its address is a value the
 * client can compute the inputs of. That makes ONE question load-bearing above all
 * others: can a client reach a shared entry by sending its address as an
 * `Idempotency-Key`?
 *
 * The question is not hypothetical. It is exactly the defect the `hold` domain was
 * added for: the human-review hold stored its answer under the confirmation token's
 * MAC, and the client is handed that token in the clear, so re-sending the same body
 * with `Idempotency-Key: <that MAC>` addressed the held answer through the ordinary
 * replay path and collected it with no ledger claim and no release audit row. The
 * shared cache has the same shape and would have the same hole without the domain
 * segment, so these cases assert the separation directly rather than trusting it.
 */

const TENANT = '11111111-1111-4111-8111-111111111111'
const MAC_KEY = deriveAiIdempotencyMacKey('a'.repeat(32))

function service(): AiIdempotencyService {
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
  return new AiIdempotencyService({ store, macKey: MAC_KEY })
}

const OP_MAC = 'f'.repeat(64)

/**
 * The one client scope this file forges with, through N4's mint.
 *
 * It took `Partial<AiIdempotencyScope>` overrides and spread them over a literal, which is the
 * shape the brand makes impossible: the brand key is a non-exported symbol, so a spread cannot
 * carry it and a `Partial` of a branded type makes the brand optional, which is the one way a
 * forged scope could still have typechecked. The only override any case here used was none at all,
 * so the parameter goes with the literal.
 */
function clientScope(): AiIdempotencyScope {
  return clientScopeFor({
    tenantId: TENANT,
    principal: 'user-1',
    sessionId: null,
    headerKey: OP_MAC,
  })
}

test.group('semantic cache keyspace separation', () => {
  test('a client cannot address a shared entry by sending its MAC as the key', ({ assert }) => {
    const svc = service()
    const shared = svc.entryKey(semanticCacheScope({ tenantId: TENANT, operationMac: OP_MAC }), '0')
    // The client sends the operation MAC verbatim as its Idempotency-Key, which is the
    // strongest thing it could do: every other field of the scope it also controls.
    const forged = svc.entryKey(clientScope(), '0')
    assert.notEqual(
      shared,
      forged,
      'a client that guessed the operation MAC must land in its OWN keyspace, where it ' +
        'can only ever collect its own work. The domain segment leads the MAC for this reason'
    )
  })

  test('two different principals share one address', ({ assert }) => {
    // The whole saving, asserted directly: this is what makes it a SHARED cache rather
    // than a second per-caller one, and it is only sound because the request was proven
    // principal-invariant before either side of it ran.
    const svc = service()
    const first = svc.entryKey(semanticCacheScope({ tenantId: TENANT, operationMac: OP_MAC }), '0')
    const second = svc.entryKey(semanticCacheScope({ tenantId: TENANT, operationMac: OP_MAC }), '0')
    assert.equal(first, second)

    // And the scope really does carry no principal of its own.
    const scope = semanticCacheScope({ tenantId: TENANT, operationMac: OP_MAC })
    assert.equal(scope.principal, AI_SEMANTIC_CACHE_SHARED_PRINCIPAL)
    assert.equal(scope.domain, 'semantic')
    assert.equal(scope.sessionId, null)
  })

  test("a different tenant never reaches another tenant's shared entry", ({ assert }) => {
    const svc = service()
    const ours = svc.entryKey(semanticCacheScope({ tenantId: TENANT, operationMac: OP_MAC }), '0')
    const theirs = svc.entryKey(
      semanticCacheScope({
        tenantId: '22222222-2222-4222-8222-222222222222',
        operationMac: OP_MAC,
      }),
      '0'
    )
    assert.notEqual(ours, theirs)
  })

  test('a different ask is a different address', ({ assert }) => {
    const svc = service()
    const a = svc.entryKey(semanticCacheScope({ tenantId: TENANT, operationMac: OP_MAC }), '0')
    const b = svc.entryKey(
      semanticCacheScope({ tenantId: TENANT, operationMac: 'e'.repeat(64) }),
      '0'
    )
    assert.notEqual(a, b)
  })

  test('rotating the epoch makes every shared entry unreachable', ({ assert }) => {
    // This is the whole erasure story for the shared cache, so it is asserted rather
    // than assumed: entries live under the rotatable epoch segment, and every purge
    // path rotates it as its first step. A per-user erasure cannot select a shared
    // entry, so dropping all of them is the only honest answer.
    const svc = service()
    const scope = semanticCacheScope({ tenantId: TENANT, operationMac: OP_MAC })
    assert.notEqual(svc.entryKey(scope, 'epoch-1'), svc.entryKey(scope, 'epoch-2'))
  })

  test('the shared TTL defaults once, and sits under the published retention bound', ({
    assert,
  }) => {
    assert.equal(resolveSemanticCacheTtlMs(undefined), DEFAULT_AI_SEMANTIC_CACHE_TTL_MS)
    assert.equal(resolveSemanticCacheTtlMs({ enabled: true }), DEFAULT_AI_SEMANTIC_CACHE_TTL_MS)
    assert.equal(resolveSemanticCacheTtlMs({ enabled: true, ttlMs: 45_000 }), 45_000)
    // The default must be servable without tripping the write-time bound, or the
    // feature would be off by construction the first time anybody enabled it.
    assert.isAtMost(DEFAULT_AI_SEMANTIC_CACHE_TTL_MS, AI_MAX_RESIDUAL_TTL_MS)
  })

  test('a shared write over the retention bound is refused, not clamped', async ({ assert }) => {
    // The bound is the number the docs publish to a DPO, so a writer that quietly
    // clamped would leave the published figure true and the operator's intent lost.
    const svc = service()
    const scope = semanticCacheScope({ tenantId: TENANT, operationMac: OP_MAC })
    await assert.rejects(
      () =>
        svc.save(
          scope,
          {
            v: 5,
            kind: 'sse',
            op: OP_MAC,
            frames: ['data: hi\n\n'],
            lastEventId: undefined,
            result: { tokensSettled: 1, fragments: 1 },
          },
          { ttlMs: AI_MAX_RESIDUAL_TTL_MS + 1 }
        ),
      /AI_MAX_RESIDUAL_TTL_MS/
    )
  })
})
