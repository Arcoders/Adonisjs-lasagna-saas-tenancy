import { test } from '@japa/runner'
import { buildTestTenant } from '@adonisjs-lasagna/sol/testing'
import { QuotaExceededException, reservationId } from '@adonisjs-lasagna/sol/metering'
import type { QuotaReservation } from '@adonisjs-lasagna/sol/metering'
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
    // `seats` is a level rather than a flow and `burst_tokens` is declared by one plan and not
    // the other, which is what lets the cases below tell `unlimited` from `unknown-quota`: the
    // name a host knows about and set no ceiling for, against the name no plan mentions at all.
    free: { limits: { ai_cost_micros: 500, seats: 25 } },
    pro: { limits: { ai_cost_micros: 9000, burst_tokens: 1000 } },
  },
}

test.group('quotas | the limit comes from the resolved plan', () => {
  test('the default plan applies when the host resolver returns nothing', async ({ assert }) => {
    const { redis } = fakeRedis()
    assert.deepEqual(await service(PLANS, redis).getLimit(tenant, 'ai_cost_micros'), {
      kind: 'limited',
      value: 500,
    })
  })

  test('the host resolver wins over the default', async ({ assert }) => {
    const { redis } = fakeRedis()
    const plans: PlansConfig = { ...PLANS, getPlan: () => 'pro' }
    assert.deepEqual(await service(plans, redis).getLimit(tenant, 'ai_cost_micros'), {
      kind: 'limited',
      value: 9000,
    })
  })

  test('a name this host declares, on a plan that sets no ceiling for it, is unlimited', async ({
    assert,
  }) => {
    // `burst_tokens` is a quota this configuration knows about; the resolved plan simply does not
    // bound it. That is a decision not to enforce, and it is the answer the member means.
    const { redis } = fakeRedis()
    assert.deepEqual(await service(PLANS, redis).getLimit(tenant, 'burst_tokens'), {
      kind: 'unlimited',
    })
  })

  test('a name no plan and no ceiling declares is unknown-quota and not unlimited', async ({
    assert,
  }) => {
    // MTR-06. The frozen engine answered `Infinity` here, `Infinity` reads as unlimited, and a
    // typo in a quota name therefore bought unbounded spend with nothing anywhere to see it. The
    // two answers are different values now, and the reserve path below refuses on this one.
    const { redis } = fakeRedis()
    assert.deepEqual(await service(PLANS, redis).getLimit(tenant, 'ai_cost_mikros'), {
      kind: 'unknown-quota',
    })
  })

  test('a host with no plans block enforces nothing rather than refusing', async ({ assert }) => {
    // THE CASE THAT KEEPS MTR-06 FROM BRICKING AN INSTALL, and it is the reason the engine's name
    // authority has two members rather than being a bare set. A host that wrote no `plans` block
    // falls back to DEFAULT_PLANS, which declares no limits, so a set-shaped derivation would be
    // EMPTY and every name on that host would answer `unknown-quota`, which is fail-closed on the
    // reserve path. A host that named no quotas cannot MISNAME one, so there is no typo to catch.
    const { redis } = fakeRedis()
    assert.deepEqual(await service(undefined, redis).getLimit(tenant, 'ai_cost_micros'), {
      kind: 'unlimited',
    })
    assert.deepEqual(await service(undefined, redis).getLimit(tenant, 'anything_at_all'), {
      kind: 'unlimited',
    })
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
    assert.deepEqual(await service(PLANS, redis).getUsage(tenant, 'ai_cost_micros'), {
      kind: 'read',
      value: 137,
    })
    assert.equal(gets[0], `quota:acme:${DAY}:ai_cost_micros`)
  })

  test('the snapshot answers for a quota that is a level rather than a flow', async ({
    assert,
  }) => {
    const { redis, gets } = fakeRedis({ get: { 'quota:acme:snap:seats': '12' } })
    assert.deepEqual(await service(PLANS, redis).getUsage(tenant, 'seats'), {
      kind: 'read',
      value: 12,
    })
    assert.deepEqual(gets, [`quota:acme:${DAY}:seats`, 'quota:acme:snap:seats'])
  })

  test('neither present reads zero, which is a counter nobody has touched', async ({ assert }) => {
    // MTR-07'S NULL MUTANT, and it has to stay green. An unwritten counter is zero because usage
    // IS the counter's value, and the whole point of the `unavailable` member next door is that
    // it stops meaning the same thing as this.
    const { redis } = fakeRedis()
    assert.deepEqual(await service(PLANS, redis).getUsage(tenant, 'ai_cost_micros'), {
      kind: 'read',
      value: 0,
    })
  })

  test('a store that cannot be reached is unavailable and not a counter of zero', async ({
    assert,
  }) => {
    // THE LEDGER'S F4, which the audit of 2026-09-14 found was the one critical row no invariant
    // touched. This read used to bypass the resilience runner entirely, so an unreachable store
    // answered `0` with no policy, no degraded event and no log, and the admission check
    // downstream computed `current + amount <= limit` over that zero and admitted a tenant
    // already at its ceiling.
    const seen: Array<{ operation: string; policy: string }> = []
    const resilience: QuotaResilience = {
      run: async (opts) => {
        seen.push({ operation: opts.operation, policy: opts.policy })
        try {
          return await opts.run()
        } catch {
          return opts.fallback()
        }
      },
    }
    const redis: QuotaRedis = {
      async eval() {
        return null
      },
      async get() {
        throw new Error('ECONNREFUSED')
      },
    }
    const svc = new QuotaService({
      redis: async () => redis,
      resilience,
      plans: () => PLANS,
      now: () => AT,
    })

    assert.deepEqual(await svc.getUsage(tenant, 'ai_cost_micros'), {
      kind: 'unavailable',
      dependency: 'redis',
    })
    assert.deepEqual(seen, [{ operation: 'quota.getUsage', policy: 'fail-open' }])
  })

  test('a name no plan declares is answered before the store is touched', async ({ assert }) => {
    const { redis, gets } = fakeRedis()
    assert.deepEqual(await service(PLANS, redis).getUsage(tenant, 'ai_cost_mikros'), {
      kind: 'unknown-quota',
    })
    assert.lengthOf(gets, 0)
  })

  test('a host with no plans block reads usage rather than calling every name unknown', async ({
    assert,
  }) => {
    const { redis } = fakeRedis()
    assert.deepEqual(await service(undefined, redis).getUsage(tenant, 'anything_at_all'), {
      kind: 'read',
      value: 0,
    })
  })
})

test.group('quotas | a hold is placed, refused, or inert', () => {
  test('nothing to enforce returns the inert member and touches no store', async ({ assert }) => {
    // MTR-01. This used to assert `id === ''` and `day === ''`, which is the absence conflated
    // with a value that the union removes: the inert member has no `id` and no `period` field at
    // all now, so the state is read off `kind` and cannot be forged by blanking a string.
    const { redis, evals } = fakeRedis()
    const reservation = await service(PLANS, redis).reserve(tenant, 'burst_tokens', 10)

    assert.deepEqual(reservation, {
      kind: 'inert',
      tenantId: 'acme',
      quota: 'burst_tokens',
      worstCase: 10,
    })
    assert.lengthOf(evals, 0)
  })

  test('a quota name this host declares nowhere is refused rather than held inertly', async ({
    assert,
  }) => {
    // MTR-06 ON THE RESERVE PATH, and it is the breaking half. The frozen engine answered this
    // with the inert handle, because an unrecognised name resolved to `Infinity` and `Infinity`
    // is nothing to enforce, so a misspelled quota spent without a budget and without a trace.
    const { redis, evals } = fakeRedis()
    await assert.rejects(
      () => service(PLANS, redis).reserve(tenant, 'ai_cost_mikros', 10),
      /no plan and no operator ceiling defines the quota "ai_cost_mikros"/
    )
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

  test('a placed hold carries the period, the ttl and the arguments the script needs', async ({
    assert,
  }) => {
    const { redis, evals } = fakeRedis({ eval: [1, 50, 0] })
    const reservation = await service(PLANS, redis).reserve(tenant, 'ai_cost_micros', 50)

    // The narrowing is the assertion. Reading `period` off the union without establishing the
    // member does not compile, which is what MTR-01 buys over a flat record whose `day` was
    // sometimes the empty string.
    assert.equal(reservation.kind, 'held')
    if (reservation.kind !== 'held') return
    assert.equal(reservation.tenantId, 'acme')
    assert.equal(reservation.quota, 'ai_cost_micros')
    assert.equal(reservation.period, DAY)
    assert.equal(reservation.worstCase, 50)
    assert.equal(reservation.ttlMs, DEFAULT_RESERVATION_TTL_MS)
    assert.isFalse(reservation.operatorCeiling)
    assert.isNotEmpty(reservation.id)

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

    assert.equal(reservation.kind, 'held')
    if (reservation.kind !== 'held') return
    assert.isTrue(reservation.operatorCeiling)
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
    assert.equal(reservation.kind, 'held')
    if (reservation.kind !== 'held') return
    assert.isTrue(reservation.operatorCeiling)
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

test.group('quotas | a settle answers what it did, and a reaped hold is its own answer', () => {
  /** A held member to settle, built once so each case differs only in what the script answers. */
  function held(): QuotaReservation {
    return {
      kind: 'held',
      id: reservationId('hold-1'),
      tenantId: 'acme',
      quota: 'ai_cost_micros',
      period: DAY,
      worstCase: 50,
      ttlMs: DEFAULT_RESERVATION_TTL_MS,
      operatorCeiling: false,
    }
  }

  test('a commit reports the delta it charged and clamps nothing', async ({ assert }) => {
    // The script answers `{delta, used, worst}`, so a settle of 30 under a hold of 50 charged 30
    // and clamped nothing. `clampedBy` is a number and not a flag precisely so that this case
    // says zero rather than false.
    const { redis } = fakeRedis({ eval: [30, 30, 50] })
    assert.deepEqual(await service(PLANS, redis).settle(held(), 30), {
      kind: 'settled',
      committedDelta: 30,
      clampedBy: 0,
    })
  })

  test('a total over the hold is clamped, and the overspill is the number', async ({ assert }) => {
    // The script clamps `used` to `worst` before it commits, so a caller asking to settle 80
    // against a hold of 50 charges 50 and 30 did not fit. A misreporting provider can never
    // settle past the hold, and now the caller can also count what it was refused.
    const { redis, evals } = fakeRedis({ eval: [50, 50, 50] })
    assert.deepEqual(await service(PLANS, redis).settle(held(), 80), {
      kind: 'settled',
      committedDelta: 50,
      clampedBy: 30,
    })
    assert.equal(evals[0]!.args[6], '80')
  })

  test('a reaped hold is reaped and never a settle carrying a clamp', async ({ assert }) => {
    // MTR-03'S MUTANT, AND IT IS THE CURRENT DEFECT WRITTEN DOWN. The script answers `{-1, 0, 0}`
    // for a hold the expiry already reclaimed. The frozen engine returned `void` and emitted one
    // telemetry attribute computing `clamped` as `requested > worst` over a `worst` of ZERO, so
    // every real usage on a reaped hold reported a clamp that never happened, and no consumer of
    // that attribute existed anywhere to notice.
    const { redis } = fakeRedis({ eval: [-1, 0, 0] })
    assert.deepEqual(await service(PLANS, redis).settle(held(), 40), { kind: 'reaped' })
  })

  test('a script answering something else is unavailable rather than a settle of zero', async ({
    assert,
  }) => {
    // A store that answered something this engine does not understand is a store it could not
    // read. Folding it into `reaped`, or into a commit of zero, would put an unparseable answer
    // into a member that means something specific, which is the conflation being removed.
    const resilience: QuotaResilience = {
      run: async (opts) => {
        try {
          return await opts.run()
        } catch {
          return opts.fallback()
        }
      },
    }
    const { redis } = fakeRedis({ eval: 'OK' })
    const svc = new QuotaService({
      redis: async () => redis,
      resilience,
      plans: () => PLANS,
      now: () => AT,
    })

    assert.deepEqual(await svc.settle(held(), 40), { kind: 'unavailable', dependency: 'redis' })
  })
})
