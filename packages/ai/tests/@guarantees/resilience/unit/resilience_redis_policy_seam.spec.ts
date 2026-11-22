import { test } from '@japa/runner'
import { Buffer } from 'node:buffer'
import ConversationMemoryService from '../../../../src/chat/conversation_memory_service.js'
import AiIdempotencyService from '../../../../src/async/idempotency.js'
import AiRateLimiter, {
  resolveAiRateLimitPolicies,
  providerKeyFingerprint,
} from '../../../../src/cost/ai_rate_limiter.js'
import AiCompanionSessionStore from '../../../../src/companion/companion_session.js'
import AiCompanionLimiter from '../../../../src/companion/companion_limiter.js'
import { mintCompanionStreamId } from '../../../../src/companion/companion_token.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import type { RunResilient } from '../../../../src/runtime/resilience_seam.js'
import type { CompanionResilienceRun } from '../../../../src/companion/companion_session.js'
import {
  AI_RESILIENCE_OP_COMPANION_READ,
  AI_RESILIENCE_OP_COMPANION_WRITE,
  AI_RESILIENCE_OP_IDEMPOTENCY_LOOKUP,
  AI_RESILIENCE_OP_MEMORY_LOAD,
  AI_RESILIENCE_OP_RATE_LIMIT,
} from '../../../../src/config/constants.js'
import {
  claimsSharedTier,
  clientScopeFor,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * Every request-path Redis read routes through ONE injected resilience
 * policy seam, so a dependency outage degrades by a named POLICY, not four
 * independent ad-hoc `try/catch` blocks. This pins the postures the seam must
 * preserve (memory `fail-open` to [], idempotency `fail-open` to null, rate-limit
 * and companion `fail-closed` to a 503) AND proves the posture is genuinely
 * config-driven: a `fail-closed` override flips a read from degrade to throw, and a
 * `fail-open` override flips the rate limiter from throw to allow.
 *
 * The companion arrives as TWO call sites rather than one, and the second is the
 * reason this group exists rather than each service owning its own case. The session
 * store was wired through the seam from the first commit; the stream cap was not, and
 * a cap that reads the same Redis a millisecond later answered the same outage with a
 * raw connection error. The gate chain re-throws a non-`AIException` untouched on
 * purpose, so one Redis going away produced a retryable 503 when a phone posted and
 * an unrendered 500 when the desktop attached.
 */

const MAC = Buffer.alloc(32, 7)
const DOWN = () => {
  throw new Error('redis down')
}

test.group('resilience: the four request-path reads share one policy seam', () => {
  test('default postures on an outage: memory [], idempotency null, rate-limit 503', async ({
    assert,
  }) => {
    // Memory read fails open to an empty history (no runResilient injected ⇒ the
    // passthrough default, which reproduces the kernel policy semantics).
    const memory = new ConversationMemoryService({
      getRedis: async () => DOWN(),
      macKey: MAC,
      encryptMemory: async (_t, p) => p,
      decryptMemory: async (_t, c) => c,
      config: {},
    })
    const { storageKey } = memory.mintSession('t-1', 'principal-1')
    assert.deepEqual(await memory.load('t-1', storageKey), [])

    // Idempotency read fails open to no replay.
    const idem = new AiIdempotencyService({
      store: {
        async get() {
          return DOWN()
        },
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        async set() {},
      },
      macKey: Buffer.alloc(32, 3),
    })
    assert.isNull(
      await idem.lookup(
        clientScopeFor({ tenantId: 't-1', principal: 'p', headerKey: 'k' }),
        'op-mac',
        {
          op: 'chat',
          kind: 'sse',
        }
      )
    )

    // Rate limit fails CLOSED to a 503 rate_limit_unavailable.
    const limiter = new AiRateLimiter({
      consume: async () => DOWN(),
      policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 5, windowSeconds: 60 } }),
    })
    let threw: unknown
    try {
      await limiter.check({
        op: 'chat',
        tenantId: 't-1',
        fingerprint: providerKeyFingerprint({ name: 'fp' }),
      })
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'rate_limit_unavailable')
    assert.equal((threw as AIException).httpStatus, 503)
  })

  test('a config fail-closed override flips the idempotency read from degrade to throw', async ({
    assert,
  }) => {
    const idem = new AiIdempotencyService({
      store: {
        async get() {
          return DOWN()
        },
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        async set() {},
      },
      macKey: Buffer.alloc(32, 3),
      resiliencePolicy: 'fail-closed',
    })
    await assert.rejects(() =>
      idem.lookup(clientScopeFor({ tenantId: 't-1', principal: 'p', headerKey: 'k' }), 'op-mac', {
        op: 'chat',
        kind: 'sse',
      })
    )
  })

  test('a config fail-open override flips the rate limiter from throw to allow', async ({
    assert,
  }) => {
    const limiter = new AiRateLimiter({
      consume: async () => DOWN(),
      policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 5, windowSeconds: 60 } }),
      resiliencePolicy: 'fail-open',
    })
    // A blind limiter that a host chose to fail OPEN admits the request (the fallback
    // count 0 is under the limit), instead of the default 503.
    await assert.doesNotReject(() =>
      limiter.check({
        op: 'chat',
        tenantId: 't-1',
        fingerprint: providerKeyFingerprint({ name: 'fp' }),
      })
    )
  })

  test('each read routes through the seam with its own operation label', async ({ assert }) => {
    const labels: string[] = []
    const spy: RunResilient = async (opts) => {
      labels.push(opts.operation)
      // Simulate the store op succeeding (the point is the routing, not the outage).
      return opts.run()
    }
    // The companion services take a NARROWER runner: their policy and fallback are
    // chosen once at wiring rather than named per call, so `RunResilient` (which
    // demands both on every call) is not assignable to it. Two spies, one list.
    const companionSpy = async <T>(opts: CompanionResilienceRun<T>): Promise<T> => {
      labels.push(opts.operation)
      return opts.run()
    }

    const memory = new ConversationMemoryService({
      getRedis: async () =>
        ({
          async lrange() {
            return []
          },
        }) as never,
      runResilient: spy,
      macKey: MAC,
      encryptMemory: async (_t, p) => p,
      decryptMemory: async (_t, c) => c,
      config: {},
    })
    const { storageKey } = memory.mintSession('t-2', 'principal-2')
    await memory.load('t-2', storageKey)

    const idem = new AiIdempotencyService({
      store: {
        async get() {
          return null
        },
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        async set() {},
      },
      macKey: Buffer.alloc(32, 3),
      runResilient: spy,
    })
    await idem.lookup(
      clientScopeFor({ tenantId: 't-2', principal: 'p', headerKey: 'k' }),
      'op-mac',
      {
        op: 'chat',
        kind: 'sse',
      }
    )

    const limiter = new AiRateLimiter({
      consume: async () => ({ count: 1 }),
      policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 5, windowSeconds: 60 } }),
      runResilient: spy,
    })
    await limiter.check({
      op: 'chat',
      tenantId: 't-2',
      fingerprint: providerKeyFingerprint({ name: 'fp' }),
    })

    const companionStore = new AiCompanionSessionStore({
      redis: async () =>
        ({
          async get() {
            return null
          },
        }) as never,
      runResilient: companionSpy,
    })
    await companionStore.read({ tenantId: 't-2', sessionId: 'session-2' })

    const companionCap = new AiCompanionLimiter({
      redis: async () =>
        ({
          pipeline() {
            const chain: Record<string, unknown> = {}
            for (const method of ['zremrangebyscore', 'zadd', 'zcard', 'pexpire']) {
              chain[method] = () => chain
            }
            chain.exec = async () => [
              [null, 1],
              [null, 1],
              [null, 1],
              [null, 1],
            ]
            return chain
          },
        }) as never,
      runResilient: companionSpy,
    })
    await companionCap.acquire({
      tenantId: 't-2',
      userMac: 'mac',
      streamId: mintCompanionStreamId(),
      cap: 2,
      leaseTtlMs: 1_000,
    })

    assert.include(labels, AI_RESILIENCE_OP_MEMORY_LOAD)
    assert.include(labels, AI_RESILIENCE_OP_IDEMPOTENCY_LOOKUP)
    assert.include(labels, AI_RESILIENCE_OP_RATE_LIMIT)
    assert.include(labels, AI_RESILIENCE_OP_COMPANION_READ)
    // The cap's own touch, which is a WRITE label: it stamps a lease before it counts
    // one. A cap that read the count through a read label would still be routed, so
    // this asserts the label the operator will actually see on the degraded log line.
    assert.include(labels, AI_RESILIENCE_OP_COMPANION_WRITE)
  })

  test('the companion cap answers an outage with the code the session store uses', async ({
    assert,
  }) => {
    // The two halves of one pairing read one Redis. When the cap was the only Redis
    // touch on the request path outside the seam, the same outage was a 503 the
    // client was told to retry on the phone's POST and an unrendered 500 on the
    // desktop's attach a second later. Same fact, same backend, two answers.
    const cap = new AiCompanionLimiter({
      redis: async () => DOWN(),
      runResilient: undefined,
    })
    let threw: unknown
    try {
      await cap.acquire({
        tenantId: 't-3',
        userMac: 'mac',
        streamId: mintCompanionStreamId(),
        cap: 2,
        leaseTtlMs: 1_000,
      })
    } catch (error) {
      threw = error
    }
    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'companion_unavailable')
    assert.equal((threw as AIException).httpStatus, 503)
  })

  test('a cap that could not COUNT still refuses on the cap, not on the outage', async ({
    assert,
  }) => {
    // The distinction the routing must not erase. `exec` resolves with per-command
    // tuples on a backend fault rather than rejecting, and an unreadable count there
    // is read as being at the cap, because admitting unbounded sockets because it
    // could not count is the one outcome the control exists to prevent. That is a
    // different fact from no backend at all, and the two carry different advice.
    const cap = new AiCompanionLimiter({
      redis: async () =>
        ({
          pipeline() {
            const chain: Record<string, unknown> = {}
            for (const method of ['zremrangebyscore', 'zadd', 'zcard', 'pexpire']) {
              chain[method] = () => chain
            }
            chain.exec = async () => [
              [null, 1],
              [null, 1],
              [new Error('CLUSTERDOWN'), null],
              [null, 1],
            ]
            return chain
          },
          async zrem() {
            return 0
          },
        }) as never,
    })
    const admission = await cap.acquire({
      tenantId: 't-4',
      userMac: 'mac',
      streamId: mintCompanionStreamId(),
      cap: 2,
      leaseTtlMs: 1_000,
    })
    assert.isFalse(admission.ok, 'an unreadable count admitted a stream')
  })
})
