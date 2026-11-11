import { test } from '@japa/runner'
import { reservationId } from '@adonisjs-lasagna/sol/metering'
import type { QuotaReservation } from '@adonisjs-lasagna/sol/metering'
import { QuotaService } from '../../../../src/quota_service.js'
import { ROLLING_TTL_SECONDS } from '../../../../src/keys.js'
import type { PlansConfig, QuotaRedis, QuotaResilience } from '../../../../src/types.js'

function fakeRedis(answer: unknown = [5, 5, 50]) {
  const evals: Array<{ numKeys: number; args: (string | number)[] }> = []
  const redis: QuotaRedis = {
    async eval(_script, numKeys, ...args) {
      evals.push({ numKeys, args })
      return answer
    },
    async get() {
      return null
    },
  }
  return { redis, evals }
}

const passthrough: QuotaResilience = { run: async (opts) => opts.run() }
const PLANS: PlansConfig = { defaultPlan: 'free', definitions: { free: { limits: { cost: 500 } } } }

function service(redis: QuotaRedis) {
  return new QuotaService({
    redis: async () => redis,
    resilience: passthrough,
    plans: () => PLANS,
    now: () => 7_000,
  })
}

/** The held member of MTR-01's union, which is the only one that addresses a namespace. */
type HeldReservation = Extract<QuotaReservation, { kind: 'held' }>

function handle(overrides: Partial<HeldReservation> = {}): QuotaReservation {
  return {
    kind: 'held',
    id: reservationId('hold-1'),
    tenantId: 'acme',
    quota: 'cost',
    period: '2026-11-11',
    worstCase: 50,
    ttlMs: 120_000,
    operatorCeiling: false,
    ...overrides,
  }
}

/**
 * The inert member, which MTR-01 made a member rather than a held handle with its id blanked out.
 *
 * Writing it as `handle({ id: '' })` is what this spec used to do and it is now two kinds of
 * impossible: `id` is branded so the empty string is not one, and the inert member has no `id`
 * field at all to put it in.
 */
const inert: QuotaReservation = { kind: 'inert', tenantId: 'acme', quota: 'cost', worstCase: 50 }

test.group("quotas | a forged handle addresses its own namespace and nobody else's", () => {
  test('every settle key is derived from the handle, so a swapped tenant id misses', async ({
    assert,
  }) => {
    // THIS IS THE WHOLE CROSS-TENANT ARGUMENT. A handle is data the caller holds, so a caller
    // that swaps `tenantId` is the threat. Because every key below is BUILT from the handle's
    // own fields rather than looked up, the swap addresses a namespace where this hold does not
    // exist, and the script finds no member and settles nothing. There is no charge to another
    // tenant available, which is stronger than validating the handle would be.
    const { redis, evals } = fakeRedis()
    await service(redis).settle(handle({ tenantId: 'victim' }), 10)

    assert.deepEqual(evals[0]!.args.slice(0, 6), [
      'quota:victim:2026-11-11:cost',
      'quota:victim:2026-11-11:cost:holds',
      'quota:victim:2026-11-11:cost:amt',
      'quota:op:2026-11-11:cost',
      'quota:op:2026-11-11:cost:holds',
      'quota:op:2026-11-11:cost:amt',
    ])
    // The hold id is the last argument, and it is the member the script looks for inside that
    // namespace. `victim` has no member named `hold-1`, so the settle is a no-op.
    assert.equal(evals[0]!.args.at(-1), 'hold-1')
  })

  test('a swapped period and a swapped quota move the namespace the same way', async ({
    assert,
  }) => {
    const { redis, evals } = fakeRedis()
    await service(redis).settle(handle({ period: '2020-01-01', quota: 'other' }), 10)

    assert.equal(evals[0]!.args[0], 'quota:acme:2020-01-01:other')
  })

  test('release derives its four keys from the handle too', async ({ assert }) => {
    const { redis, evals } = fakeRedis([40])
    const freed = await service(redis).release(handle({ tenantId: 'victim' }))

    assert.equal(freed, 40)
    assert.equal(evals[0]!.numKeys, 4)
    assert.deepEqual(evals[0]!.args.slice(0, 4), [
      'quota:victim:2026-11-11:cost:holds',
      'quota:victim:2026-11-11:cost:amt',
      'quota:op:2026-11-11:cost:holds',
      'quota:op:2026-11-11:cost:amt',
    ])
  })
})

test.group('quotas | settle and release on the inert member do nothing', () => {
  test('nothing was held, so there is nothing to reconcile and the store is not touched', async ({
    assert,
  }) => {
    const { redis, evals } = fakeRedis()
    const svc = service(redis)

    assert.deepEqual(await svc.settle(inert, 100), { kind: 'inert' })
    assert.equal(await svc.release(inert), 0)
    assert.lengthOf(evals, 0)
  })
})

test.group('quotas | a misreported total cannot dodge the charge', () => {
  test('a non-finite total is sent as zero and not as the string NaN', async ({ assert }) => {
    // The reason is specific and it is a cost dodge rather than a type nicety. "NaN" is what a
    // non-finite number stringifies to, Lua's `tonumber` rejects it, the script aborts, and
    // under the fail-open posture that abort is swallowed as a phantom outage. The charge would
    // vanish and nothing would say so.
    const { redis, evals } = fakeRedis()
    const svc = service(redis)

    await svc.settle(handle(), Number.NaN)
    await svc.settle(handle(), Number.POSITIVE_INFINITY)

    assert.equal(evals[0]!.args[6], '0')
    assert.equal(evals[1]!.args[6], '0')
  })

  test('a negative total floors at zero and a fractional one truncates', async ({ assert }) => {
    const { redis, evals } = fakeRedis()
    const svc = service(redis)

    await svc.settle(handle(), -50)
    await svc.settle(handle(), 10.9)

    assert.equal(evals[0]!.args[6], '0')
    assert.equal(evals[1]!.args[6], '10')
  })

  test('the settle carries the clock, the hold ttl, the committed ttl and the op flag', async ({
    assert,
  }) => {
    const { redis, evals } = fakeRedis()
    await service(redis).settle(handle({ operatorCeiling: true }), 10)

    const args = evals[0]!.args
    assert.equal(args[7], '7000')
    assert.equal(args[8], '120000')
    assert.equal(args[9], String(ROLLING_TTL_SECONDS))
    assert.equal(args[10], '1')
  })
})

test.group('quotas | the postures are the ones each failure deserves', () => {
  test('reserve runs fail-closed and its fallback refuses to produce a hold', async ({
    assert,
  }) => {
    // Fail-open here would admit unmetered work, which 02-boundary.md calls turning an
    // uninstalled package into free inference. The fallback exists only to satisfy the runner's
    // type, so it must throw rather than return a handle.
    const seen: Array<{ operation: string; policy: string }> = []
    let fallback: (() => unknown) | undefined
    const resilience: QuotaResilience = {
      run: async (opts) => {
        seen.push({ operation: opts.operation, policy: opts.policy })
        fallback = opts.fallback as () => unknown
        return opts.run()
      },
    }
    const { redis } = fakeRedis([1, 50, 0])
    const svc = new QuotaService({
      redis: async () => redis,
      resilience,
      plans: () => PLANS,
      now: () => 7_000,
    })

    await svc.reserve({ id: 'acme' } as never, 'cost', 50)

    assert.deepEqual(seen, [{ operation: 'quota.reserve', policy: 'fail-closed' }])
    assert.throws(() => fallback!(), /must not be invoked/)
  })

  test('settle and release run fail-open, and their fallbacks are the harmless answers', async ({
    assert,
  }) => {
    const seen: Array<{ operation: string; policy: string; fallback: unknown }> = []
    const resilience: QuotaResilience = {
      run: async (opts) => {
        seen.push({ operation: opts.operation, policy: opts.policy, fallback: opts.fallback() })
        return opts.run()
      },
    }
    const { redis } = fakeRedis()
    const svc = new QuotaService({
      redis: async () => redis,
      resilience,
      plans: () => PLANS,
      now: () => 7_000,
    })

    await svc.settle(handle(), 10)
    await svc.release(handle())

    // MTR-03 changed what the settle fallback IS, and this assertion is where the change is
    // visible. It used to be `null`, which the caller never saw because `settle` returned
    // `Promise<void>`: an outage and a committed settle of zero were the same event. The
    // fail-open POSTURE is untouched, because fail-open has never meant the caller is told
    // nothing happened.
    assert.deepEqual(seen, [
      {
        operation: 'quota.settle',
        policy: 'fail-open',
        fallback: { kind: 'unavailable', dependency: 'redis' },
      },
      { operation: 'quota.release', policy: 'fail-open', fallback: 0 },
    ])
  })

  test('a release whose script answers nothing frees zero rather than NaN', async ({ assert }) => {
    const { redis } = fakeRedis(null)
    assert.equal(await service(redis).release(handle()), 0)
  })
})
