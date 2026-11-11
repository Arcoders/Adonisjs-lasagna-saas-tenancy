import { test } from '@japa/runner'
import { buildTestTenant } from '@adonisjs-lasagna/sol/testing'
import { QuotaExceededException } from '@adonisjs-lasagna/sol/metering'
import { QuotaService, DEFAULT_PLANS } from '../../../../src/quota_service.js'
import {
  DEFAULT_RESERVATION_TTL_MS,
  committedKey,
  periodToday,
  rollingKey,
} from '../../../../src/keys.js'
import type { PlansConfig, QuotaRedis, QuotaResilience } from '../../../../src/types.js'

/**
 * WHAT THIS TIER CANNOT WITNESS, said before the first assertion. The engine's guarantee is in
 * three Lua scripts, and Lua runs in Redis. There is no integration tier in this repository,
 * so nothing here proves that the reserve script is atomic, that its reap is exclusive at the
 * boundary, or that a settle clamps. What these specs pin is the TypeScript half: which keys are
 * built from which fields, which arguments reach the script, which posture each call runs under,
 * and every branch that decides without asking the store.
 */

/** A store that records what it was asked and answers with whatever the case needs. */
function fakeRedis(answers: { eval?: unknown; get?: Record<string, string | null> } = {}) {
  const evals: Array<{ script: string; numKeys: number; args: (string | number)[] }> = []
  const gets: string[] = []
  const redis: QuotaRedis = {
    async eval(script, numKeys, ...args) {
      evals.push({ script, numKeys, args })
      return answers.eval ?? [1, 0, 0]
    },
    async get(key) {
      gets.push(key)
      return answers.get?.[key] ?? null
    },
  }
  return { redis, evals, gets }
}

/** A runner that just runs, so a spec sees the real call rather than a posture decision. */
const passthrough: QuotaResilience = { run: async (opts) => opts.run() }

function service(plans: PlansConfig | undefined, redis: QuotaRedis) {
  return new QuotaService({
    redis: async () => redis,
    resilience: passthrough,
    plans: () => plans,
    now: () => AT,
  })
}

// LATE IN THE UTC DAY ON PURPOSE. 22:30 UTC is already tomorrow in several zones a server runs
// in, so a day derived from local time rather than UTC answers a different literal here, and the
// assertions below name the literal rather than recomputing it.
const AT = Date.parse('2026-11-11T22:30:00.000Z')
const DAY = '2026-11-11'

const tenant = buildTestTenant({ id: 'acme' })

const PLANS: PlansConfig = {
  defaultPlan: 'free',
  definitions: {
    free: { limits: { ai_cost_micros: 500 } },
    pro: { limits: { ai_cost_micros: 9000 } },
  },
}

test.group('quotas | the limit comes from the resolved plan', () => {
  test('the default plan applies when the host resolver returns nothing', async ({ assert }) => {
    const { redis } = fakeRedis()
    assert.equal(await service(PLANS, redis).getLimit(tenant, 'ai_cost_micros'), 500)
  })

  test('the host resolver wins over the default', async ({ assert }) => {
    const { redis } = fakeRedis()
    const plans: PlansConfig = { ...PLANS, getPlan: () => 'pro' }
    assert.equal(await service(plans, redis).getLimit(tenant, 'ai_cost_micros'), 9000)
  })

  test('a quota the plan does not declare is unlimited', async ({ assert }) => {
    // This is the frozen behaviour and it is also MTR-06's subject: an unrecognised quota NAME
    // folds to unlimited, so a typo buys unlimited spend. It is reproduced here deliberately,
    // because the AI's seam is typed `Promise<number>`, and the service docblock says so.
    const { redis } = fakeRedis()
    assert.equal(
      await service(PLANS, redis).getLimit(tenant, 'typoed_quota'),
      Number.POSITIVE_INFINITY
    )
  })

  test('a host with no plans block enforces nothing rather than refusing', async ({ assert }) => {
    const { redis } = fakeRedis()
    assert.equal(
      await service(undefined, redis).getLimit(tenant, 'ai_cost_micros'),
      Number.POSITIVE_INFINITY
    )
    assert.equal(DEFAULT_PLANS.defaultPlan, '__default__')
  })

  test('a named plan missing from definitions throws, because that host did configure quotas', async ({
    assert,
  }) => {
    const { redis } = fakeRedis()
    const plans: PlansConfig = { ...PLANS, getPlan: () => 'enterprise' }
    await assert.rejects(
      () => service(plans, redis).getLimit(tenant, 'ai_cost_micros'),
      /plan "enterprise" is not declared/
    )
  })
})

test.group('quotas | the period is the UTC day', () => {
  test('an instant late in the UTC day does not roll into tomorrow', ({ assert }) => {
    // THIS IS THE SPEC MUTANT M9 NEEDED. Without it the only witness computed its expectation
    // with the same expression the code used, so swapping the UTC derivation for a local one
    // changed both sides at once and nothing failed.
    assert.equal(periodToday(new Date('2026-11-11T23:59:59.999Z')), '2026-11-11')
    assert.equal(periodToday(new Date('2026-11-12T00:00:00.000Z')), '2026-11-12')
  })

  test('the committed key for an instant is the rolling key for it', ({ assert }) => {
    assert.equal(
      rollingKey('acme', 'cost', new Date('2026-11-11T22:30:00.000Z')),
      committedKey('acme', '2026-11-11', 'cost')
    )
  })
})

test.group('quotas | a usage read looks where a settle writes', () => {
  test("today's committed counter answers first", async ({ assert }) => {
    const { redis, gets } = fakeRedis({ get: { [`quota:acme:${DAY}:ai_cost_micros`]: '137' } })
    assert.equal(await service(PLANS, redis).getUsage(tenant, 'ai_cost_micros'), 137)
    assert.equal(gets[0], `quota:acme:${DAY}:ai_cost_micros`)
  })

  test('the snapshot answers for a quota that is a level rather than a flow', async ({
    assert,
  }) => {
    const { redis, gets } = fakeRedis({ get: { 'quota:acme:snap:seats': '12' } })
    assert.equal(await service(PLANS, redis).getUsage(tenant, 'seats'), 12)
    assert.deepEqual(gets, [`quota:acme:${DAY}:seats`, 'quota:acme:snap:seats'])
  })

  test('neither present reads zero, which is a counter nobody has touched', async ({ assert }) => {
    const { redis } = fakeRedis()
    assert.equal(await service(PLANS, redis).getUsage(tenant, 'ai_cost_micros'), 0)
  })
})

test.group('quotas | a hold is placed, refused, or inert', () => {
  test('nothing to enforce returns the inert handle and touches no store', async ({ assert }) => {
    const { redis, evals } = fakeRedis()
    const reservation = await service(PLANS, redis).reserve(tenant, 'unlimited_thing', 10)

    assert.equal(reservation.id, '')
    assert.equal(reservation.day, '')
    assert.equal(reservation.worstCase, 10)
    assert.isFalse(reservation.op)
    assert.lengthOf(evals, 0)
  })

  test('a worst case that is not a positive integer is refused before any store call', async ({
    assert,
  }) => {
    const { redis, evals } = fakeRedis()
    const svc = service(PLANS, redis)

    await assert.rejects(() => svc.reserve(tenant, 'ai_cost_micros', 0), /positive integer/)
    await assert.rejects(() => svc.reserve(tenant, 'ai_cost_micros', -5), /positive integer/)
    await assert.rejects(
      () => svc.reserve(tenant, 'ai_cost_micros', Number.NaN),
      /positive integer/
    )
    assert.lengthOf(evals, 0)
  })

  test('a placed hold carries the day, the ttl and the arguments the script needs', async ({
    assert,
  }) => {
    const { redis, evals } = fakeRedis({ eval: [1, 50, 0] })
    const reservation = await service(PLANS, redis).reserve(tenant, 'ai_cost_micros', 50)

    assert.equal(reservation.tenantId, 'acme')
    assert.equal(reservation.quota, 'ai_cost_micros')
    assert.equal(reservation.day, DAY)
    assert.equal(reservation.worstCase, 50)
    assert.equal(reservation.ttl, DEFAULT_RESERVATION_TTL_MS)
    assert.isFalse(reservation.op)

    const call = evals[0]!
    assert.equal(call.numKeys, 6)
    assert.deepEqual(call.args.slice(0, 6), [
      `quota:acme:${DAY}:ai_cost_micros`,
      `quota:acme:${DAY}:ai_cost_micros:holds`,
      `quota:acme:${DAY}:ai_cost_micros:amt`,
      `quota:op:${DAY}:ai_cost_micros`,
      `quota:op:${DAY}:ai_cost_micros:holds`,
      `quota:op:${DAY}:ai_cost_micros:amt`,
    ])
    // The tenant limit is passed, the operator ceiling is -1 for "disabled", and the clock is
    // the injected one, so the expiry score the script computes is assertable.
    assert.deepEqual(call.args.slice(6, 9), ['500', '-1', '50'])
    assert.equal(call.args[10], String(AT))
  })

  test('an operator ceiling is passed and marked on the handle', async ({ assert }) => {
    const { redis, evals } = fakeRedis({ eval: [1, 50, 50] })
    const plans: PlansConfig = { ...PLANS, operatorCeiling: { ai_cost_micros: 100_000 } }
    const reservation = await service(plans, redis).reserve(tenant, 'ai_cost_micros', 50)

    assert.isTrue(reservation.op)
    assert.equal(evals[0]!.args[7], '100000')
  })

  test('a ceiling alone is enough to enforce, with no per-tenant limit', async ({ assert }) => {
    // Both-or-neither is the script's rule, but the DECISION to call it at all is here, and a
    // quota with only a ceiling has to reach the store or the ceiling is unenforced.
    const { redis, evals } = fakeRedis({ eval: [1, 0, 50] })
    const plans: PlansConfig = { ...PLANS, operatorCeiling: { ungated: 100 } }
    const reservation = await service(plans, redis).reserve(tenant, 'ungated', 50)

    assert.lengthOf(evals, 1)
    assert.equal(evals[0]!.args[6], '-1')
    assert.isTrue(reservation.op)
  })

  test('a refusal throws QuotaExceededException and announces the tenant scope', async ({
    assert,
  }) => {
    const refusals: unknown[] = []
    const { redis } = fakeRedis({ eval: [0, 480, 0, 't'] })
    const svc = new QuotaService({
      redis: async () => redis,
      resilience: passthrough,
      plans: () => PLANS,
      now: () => AT,
      onRefused: (r) => {
        refusals.push(r)
      },
    })

    await assert.rejects(() => svc.reserve(tenant, 'ai_cost_micros', 50), QuotaExceededException)
    assert.deepEqual(refusals, [
      {
        tenantId: 'acme',
        quota: 'ai_cost_micros',
        limit: 500,
        current: 480,
        attempted: 50,
        scope: 'tenant',
      },
    ])
  })

  test('a ceiling refusal reports the OPERATOR limit and not the tenant one', async ({
    assert,
  }) => {
    // Reporting the tenant's limit for a ceiling refusal would tell a tenant under its own
    // budget that it was over budget, which is a false report of sol's own behaviour.
    const refusals: Array<{ scope: string; limit: number; current: number }> = []
    const { redis } = fakeRedis({ eval: [0, 10, 99_000, 'g'] })
    const svc = new QuotaService({
      redis: async () => redis,
      resilience: passthrough,
      plans: () => ({ ...PLANS, operatorCeiling: { ai_cost_micros: 100_000 } }),
      now: () => AT,
      onRefused: (r) => {
        refusals.push({ scope: r.scope, limit: r.limit, current: r.current })
      },
    })

    await assert.rejects(() => svc.reserve(tenant, 'ai_cost_micros', 5_000))
    assert.deepEqual(refusals, [{ scope: 'operator', limit: 100_000, current: 99_000 }])
  })

  test('a replayed hold id is refused rather than double held', async ({ assert }) => {
    const { redis } = fakeRedis({ eval: [-1] })
    await assert.rejects(
      () => service(PLANS, redis).reserve(tenant, 'ai_cost_micros', 50),
      /duplicate reservation id/
    )
  })
})
