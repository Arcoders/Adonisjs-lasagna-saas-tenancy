import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import redis from '@adonisjs/redis/services/main'
import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { getConfig, setConfig } from '@adonisjs-lasagna/sol'
import { QuotaService } from '@adonisjs-lasagna/quotas'
import { consumeRateLimit, executeExtension } from '@adonisjs-lasagna/sol/sdk'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import StreamExtensionService from '../../../../src/stream/stream_extension.js'
import AiRateLimiter, {
  resolveAiRateLimitPolicies,
  providerKeyFingerprint,
  aiRateLimitKey,
} from '../../../../src/cost/ai_rate_limiter.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { enforceCostGate, nextCallHold } from '../../../../src/cost/cost_gate.js'
import { AI_COST_QUOTA, AI_TOKENS_QUOTA } from '../../../../src/config/constants.js'
import {
  FakeStreamTarget,
  fragmentsProducer,
  testCircuit,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'

/**
 * Proof the AI cost governor actually BITES on real Redis, end to end through
 * the gateway spine (not FakeQuota, not QuotaService in isolation): with a
 * configured aiTokens budget, a stream whose worst case exceeds it resolves
 * `failed_preflight over_budget` with no bytes; the operator ceiling bites even
 * with no per-plan limit (denial of wallet); and the BYOK per-key rate limit
 * throttles at the window. These close the map's gap that every AI cost test used
 * FakeQuota, so nothing proved the wired aiTokens path meters.
 */
function fakeTenant(id: string): TenantModelContract {
  return { id, name: `ai-${id}` } as unknown as TenantModelContract
}

const day = () => DateTime.utc().toFormat('yyyy-MM-dd')
const opKeys = () => [
  `quota:op:${day()}:${AI_TOKENS_QUOTA}`,
  `quota:op:${day()}:${AI_TOKENS_QUOTA}:holds`,
  `quota:op:${day()}:${AI_TOKENS_QUOTA}:amt`,
]

test.group('AI cost governor bites on real Redis (integration)', (group) => {
  let svc: StreamExtensionService
  let tenantId: string
  let tenant: TenantModelContract
  let originalConfig: ReturnType<typeof getConfig>

  function budget(opts: { limit?: number; ceiling?: number } = {}): void {
    const limits = opts.limit === undefined ? {} : { [AI_TOKENS_QUOTA]: opts.limit }
    setConfig({
      ...originalConfig,
      plans: {
        defaultPlan: 'p',
        definitions: { p: { limits } },
        getPlan: () => 'p',
        ...(opts.ceiling !== undefined
          ? { operatorCeiling: { [AI_TOKENS_QUOTA]: opts.ceiling } }
          : {}),
      },
    } as never)
  }

  group.setup(async () => {
    // The real QuotaService against real Redis; no breaker (a breaker preflight
    // fast-fails a fake tenant with no schema, which would mask the quota rail
    // this spec isolates). The breaker path is proven separately.
    const quota = await app.container.make(QuotaService)
    svc = new StreamExtensionService({
      quota,
      circuit: testCircuit(),
      runExtension: executeExtension,
    })
  })

  group.each.setup(async () => {
    tenantId = randomUUID()
    tenant = fakeTenant(tenantId)
    originalConfig = getConfig()
  })

  group.each.teardown(async () => {
    await redis.del(...opKeys()).catch(() => {})
    // The tenant hold keys self-expire; delete the committed/holds this run left.
    const keys = await redis.keys(`quota:${tenantId}:*`).catch(() => [])
    if (keys.length) await redis.del(...keys).catch(() => {})
    setConfig(originalConfig)
  })

  test('a stream over the aiTokens budget resolves failed_preflight over_budget, no bytes', async ({
    assert,
  }) => {
    budget({ limit: 100 })
    const target = new FakeStreamTarget()

    const result = await svc.stream(target, fragmentsProducer([{ data: 'x', tokens: 1 }]), {
      label: 'ai:chat',
      tenant,
      quota: AI_TOKENS_QUOTA,
      worstCase: 200,
      timeoutMs: testStreamTimeout(),
      circuitKey: testCircuitKey,
      validateFragment: (f) => f,
    })

    assert.equal(result.outcome, 'failed_preflight')
    if (result.outcome === 'failed_preflight') assert.equal(result.error, 'over_budget')
    assert.isFalse(target.flushed, 'a pre-flight refusal leaves headers unsent')
    assert.equal(target.output, '')
  })

  test('a stream within the aiTokens budget completes and settles the used tokens', async ({
    assert,
  }) => {
    budget({ limit: 100 })
    const target = new FakeStreamTarget()

    const result = await svc.stream(
      target,
      fragmentsProducer([
        { data: 'hola', tokens: 2 },
        { data: 'mundo', tokens: 3 },
      ]),
      {
        label: 'ai:chat',
        tenant,
        quota: AI_TOKENS_QUOTA,
        worstCase: 50,
        timeoutMs: testStreamTimeout(),
        circuitKey: testCircuitKey,
        validateFragment: (f) => f,
      }
    )

    assert.equal(result.outcome, 'completed')
    if (result.outcome === 'completed') assert.equal(result.tokensSettled, 5)
    assert.isTrue(target.flushed)
  })

  test('the operator ceiling bites even with no per-plan limit (denial of wallet)', async ({
    assert,
  }) => {
    budget({ ceiling: 100 }) // no per-tenant limit; the fleet-wide ceiling is the only cap
    const target = new FakeStreamTarget()

    const result = await svc.stream(target, fragmentsProducer([{ data: 'x', tokens: 1 }]), {
      label: 'ai:chat',
      tenant,
      quota: AI_TOKENS_QUOTA,
      worstCase: 150,
      timeoutMs: testStreamTimeout(),
      circuitKey: testCircuitKey,
      validateFragment: (f) => f,
    })

    assert.equal(result.outcome, 'failed_preflight')
    if (result.outcome === 'failed_preflight') assert.equal(result.error, 'over_budget')
    assert.equal(await redis.zcard(opKeys()[1]!), 0, 'the operator hold was not committed')
  })
})

/**
 * The CURRENCY rail on the same real Redis, which is a different question from the token
 * rail above: it is a second quota, held before the first one, and given back if the first
 * one refuses. Every one of those steps runs through the kernel's Lua, and the release
 * path in particular cannot be proven with a fake, because what makes it matter is that a
 * real hold really disappears from a real key rather than sitting there until its TTL.
 */
test.group('AI currency governor bites on real Redis (integration)', (group) => {
  let svc: StreamExtensionService
  let tenantId: string
  let tenant: TenantModelContract
  let originalConfig: ReturnType<typeof getConfig>

  const costOpKeys = () => [
    `quota:op:${day()}:${AI_COST_QUOTA}`,
    `quota:op:${day()}:${AI_COST_QUOTA}:holds`,
    `quota:op:${day()}:${AI_COST_QUOTA}:amt`,
  ]

  /** Budget both rails independently, so a spec can make exactly one of them refuse. */
  function budget(limits: { tokens?: number; micros?: number }): void {
    setConfig({
      ...originalConfig,
      plans: {
        defaultPlan: 'p',
        definitions: {
          p: {
            limits: {
              ...(limits.tokens === undefined ? {} : { [AI_TOKENS_QUOTA]: limits.tokens }),
              ...(limits.micros === undefined ? {} : { [AI_COST_QUOTA]: limits.micros }),
            },
          },
        },
        getPlan: () => 'p',
      },
    } as never)
  }

  /** A configured governor with a flat, obvious price. */
  const COST_CONFIG = {
    priceBook: () => ({ inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 }),
    currency: 'TEST',
  }

  async function planFor(promptChars: number, maxOutputTokens: number) {
    return enforceCostGate(
      {
        tenant,
        provider: 'mock',
        model: 'mock-small',
        promptChars,
        maxOutputTokens,
        signal: new AbortController().signal,
      },
      { allowedProviders: ['mock'], cost: COST_CONFIG } as never
    )
  }

  group.setup(async () => {
    const quota = await app.container.make(QuotaService)
    svc = new StreamExtensionService({
      quota,
      circuit: testCircuit(),
      runExtension: executeExtension,
    })
  })

  group.each.setup(async () => {
    tenantId = randomUUID()
    tenant = fakeTenant(tenantId)
    originalConfig = getConfig()
  })

  group.each.teardown(async () => {
    await redis.del(...opKeys(), ...costOpKeys()).catch(() => {})
    const keys = await redis.keys(`quota:${tenantId}:*`).catch(() => [])
    if (keys.length) await redis.del(...keys).catch(() => {})
    setConfig(originalConfig)
  })

  test('a stream over the aiCostMicros budget refuses with zero tokens reserved', async ({
    assert,
  }) => {
    // The money gate is the tighter of the two and runs first, so a tenant out of budget
    // never places a token hold at all.
    budget({ tokens: 1_000_000, micros: 5 })
    const plan = await planFor(40_000, 1_000)
    const target = new FakeStreamTarget()

    const result = await svc.stream(target, fragmentsProducer([{ data: 'x', tokens: 1 }]), {
      label: 'ai:chat',
      tenant,
      quota: AI_TOKENS_QUOTA,
      worstCase: 1_000,
      cost: { plan: plan!, hold: nextCallHold(plan!, 1) },
      timeoutMs: testStreamTimeout(),
      circuitKey: testCircuitKey,
      validateFragment: (f) => f,
    })

    assert.equal(result.outcome, 'failed_preflight')
    if (result.outcome === 'failed_preflight') assert.equal(result.error, 'over_budget')
    assert.isFalse(target.flushed, 'a pre-flight refusal leaves headers unsent')
    assert.equal(
      await redis.zcard(`quota:${tenantId}:${day()}:${AI_TOKENS_QUOTA}:holds`),
      0,
      'no token hold was placed for a request the money gate already refused'
    )
  })

  test('a token refusal after the money is held gives the money back on the real key', async ({
    assert,
  }) => {
    // The flagship, against the real Lua. A fake can prove `release` was CALLED; only this
    // proves the hold actually left the key, which is the difference between a budget that
    // heals immediately and one that limps for the whole reservation TTL.
    budget({ tokens: 10, micros: 1_000_000 })
    const plan = await planFor(4_000, 1_000)
    const target = new FakeStreamTarget()

    const result = await svc.stream(target, fragmentsProducer([{ data: 'x', tokens: 1 }]), {
      label: 'ai:chat',
      tenant,
      quota: AI_TOKENS_QUOTA,
      worstCase: 1_000, // over the 10-token plan limit, so the SECOND reserve refuses
      cost: { plan: plan!, hold: nextCallHold(plan!, 1) },
      timeoutMs: testStreamTimeout(),
      circuitKey: testCircuitKey,
      validateFragment: (f) => f,
    })

    assert.equal(result.outcome, 'failed_preflight')
    if (result.outcome === 'failed_preflight') assert.equal(result.error, 'over_budget')
    assert.equal(
      await redis.zcard(`quota:${tenantId}:${day()}:${AI_COST_QUOTA}:holds`),
      0,
      'the currency hold was released, not left to expire against the tenant budget'
    )
  })

  test('a completed stream settles real micros against the currency quota', async ({ assert }) => {
    budget({ tokens: 1_000_000, micros: 1_000_000 })
    const plan = await planFor(4_000, 1_000)
    const target = new FakeStreamTarget()

    const result = await svc.stream(
      target,
      fragmentsProducer([
        { data: 'hola', tokens: 2 },
        { data: 'mundo', tokens: 3 },
      ]),
      {
        label: 'ai:chat',
        tenant,
        quota: AI_TOKENS_QUOTA,
        worstCase: 1_000,
        cost: { plan: plan!, hold: nextCallHold(plan!, 1) },
        timeoutMs: testStreamTimeout(),
        circuitKey: testCircuitKey,
        validateFragment: (f) => f,
      }
    )

    assert.equal(result.outcome, 'completed')
    const quota = await app.container.make(QuotaService)
    // MTR-07: the read answers a verdict, so the assertion establishes that the counter was
    // READ before it asserts what it said. Against a live Redis the old shape could not tell a
    // charge of zero from a store it had failed to reach, and this is the spec that would have
    // gone green on the second.
    const spent = await quota.getUsage(tenant, AI_COST_QUOTA)
    assert.equal(spent.kind, 'read')
    if (spent.kind !== 'read') return
    assert.isAbove(spent.value, 0, 'the tenant was charged for what the stream actually produced')
    assert.isBelow(spent.value, plan!.worstCaseMicros, 'and less than the worst case it held')
    assert.equal(
      await redis.zcard(`quota:${tenantId}:${day()}:${AI_COST_QUOTA}:holds`),
      0,
      'the remainder was released'
    )
  })
})

test.group('AI per-key rate limit bites on real Redis (integration)', (group) => {
  const tenantId = randomUUID()
  const fingerprint = providerKeyFingerprint({ name: 'fp-int' })
  const key = aiRateLimitKey('chat', tenantId, fingerprint)

  group.each.teardown(async () => {
    await redis.del(key).catch(() => {})
  })

  test('the window throttles: the limit-plus-one hit is a 429 and the bucket exists', async ({
    assert,
  }) => {
    const limiter = new AiRateLimiter({
      consume: (args) => consumeRateLimit({ getRedis: async () => redis, ...args }),
      policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 2, windowSeconds: 60 } }),
    })
    const hit = () => limiter.check({ op: 'chat', tenantId, fingerprint })

    await hit() // count 1
    await hit() // count 2 (== limit, allowed)

    let threw: unknown
    try {
      await hit() // count 3 (> limit)
    } catch (err) {
      threw = err
    }

    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'rate_limited')
    assert.equal((threw as AIException).httpStatus, 429)
    assert.isAbove(await redis.zcard(key), 0, 'the ext:ai bucket recorded the hits')
  })

  test('two tenants sharing a provider fingerprint get independent buckets', async ({ assert }) => {
    const fp = providerKeyFingerprint({ name: 'shared-fp-t2' })
    const t1 = randomUUID()
    const t2 = randomUUID()
    const k1 = aiRateLimitKey('chat', t1, fp)
    const k2 = aiRateLimitKey('chat', t2, fp)
    const limiter = new AiRateLimiter({
      consume: (args) => consumeRateLimit({ getRedis: async () => redis, ...args }),
      policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 1, windowSeconds: 60 } }),
    })
    try {
      await limiter.check({ op: 'chat', tenantId: t1, fingerprint: fp }) // t1 count 1, allowed
      let t1Threw: unknown
      try {
        await limiter.check({ op: 'chat', tenantId: t1, fingerprint: fp }) // t1 count 2 > limit
      } catch (err) {
        t1Threw = err
      }
      assert.instanceOf(t1Threw, AIException)
      assert.equal((t1Threw as AIException).aiCode, 'rate_limited')

      // Tenant 2 shares the fingerprint but its bucket is tenant-scoped: a fresh window.
      await limiter.check({ op: 'chat', tenantId: t2, fingerprint: fp }) // must NOT throw
      assert.notEqual(k1, k2, 'the two tenants key different buckets')
      assert.isAbove(await redis.zcard(k2), 0, 'tenant 2 has its own bucket')
    } finally {
      await redis.del(k1, k2).catch(() => {})
    }
  })
})
