import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { QuotaExceededException, reservationId } from '@adonisjs-lasagna/sol/metering'
import type { QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  enforceQuota,
  __setQuotaServiceResolverForTests,
} from '../../../../src/middleware/enforce_quota_middleware.js'

/**
 * The witness for wave 10's `enforce_quota_middleware` row, landed on 2026-12-10 as `rewritten`
 * for `doc-comment`, `docblock-rewrite` and `satellite-api`. It is the last row the quotas
 * satellite owed.
 *
 * WHAT IT IS FOR. The row is a change of PROTOCOL: the frozen body called `consume`, one atomic
 * check-and-increment, and the landed engine has no such call, because it commits usage only
 * through a `settle` on a reservation `reserve` placed. So the charge is two calls now, and the
 * user's decision of 2026-12-10 is that both happen before `next()`, which reproduces the frozen
 * semantics, a request refused before the handler runs and charged whether or not it then
 * succeeds. Every part of that is invisible to the compiler: the two calls typecheck in either
 * order, settling a different number than was held typechecks, settling after the handler
 * typechecks, and the soft-warn branch is a `catch` whose predicate is an `instanceof`.
 *
 * WHAT THE PLANTS WERE, because a guard nobody has watched fail is not a guard. Five were made and
 * all five went red: the `settle` call deleted, which is a hold that expires and a request nobody
 * is charged for; the settle moved after `next()`, which charges a request the handler may never
 * have finished and leaves the hold open across it; `settle(reservation, amount)` settling `1`
 * instead of the held amount, which under-charges every route that passes an `amount`; the
 * `instanceof QuotaExceededException` test dropped so the soft-warn branch swallows everything,
 * which is a store outage becoming a free request; and the `enforce ||` arm dropped, which makes
 * every route soft-warn and silently stops refusing anybody.
 *
 * WHAT IT CANNOT WITNESS, named rather than implied. It never opens Redis, so what `reserve` and
 * `settle` DO with the numbers is the rail's own subject, held in `quota_rail.spec.ts` against the
 * fake store and in sol's suite against the scripts. Three behaviours this file asserts the
 * middleware passes through are therefore asserted as CALLS and not as outcomes: that an unknown
 * quota name refuses, that an `inert` reservation touches no store, and that an unreachable store
 * answers `unavailable` and leaves the hold standing.
 */
type Call =
  | { kind: 'reserve'; quota: string; worstCase: number }
  | { kind: 'settle'; reservation: QuotaReservation; cumulativeUsed: number }
  | { kind: 'next' }

const TENANT = { id: 'tenant-a' } as unknown as TenantModelContract

function contextFor(tenant: TenantModelContract = TENANT): HttpContext {
  return { request: { tenant: async () => tenant } } as unknown as HttpContext
}

const HELD: QuotaReservation = {
  kind: 'held',
  id: reservationId('11111111-1111-4111-8111-111111111111'),
  tenantId: 'tenant-a',
  quota: 'apiCallsPerDay',
  period: '2026-12-10',
  worstCase: 1,
  ttlMs: 60_000,
  operatorCeiling: false,
}

/**
 * The rail, recorded. `reserve` either answers the handle or throws what the real one throws, and
 * `settle` records the total it was given, which is the one number this row can get wrong without
 * the compiler noticing.
 */
function railThat(
  reserveAnswer: () => QuotaReservation,
  settleAnswer: SettleOutcome = { kind: 'settled', committedDelta: 1, clampedBy: 0 }
): Call[] {
  const calls: Call[] = []
  __setQuotaServiceResolverForTests(async () => ({
    async reserve(_tenant: TenantModelContract, quota: string, worstCase: number) {
      calls.push({ kind: 'reserve', quota, worstCase })
      return reserveAnswer()
    },
    async settle(reservation: QuotaReservation, cumulativeUsed: number) {
      calls.push({ kind: 'settle', reservation, cumulativeUsed })
      return settleAnswer
    },
  }))
  return calls
}

function nextInto(calls: Call[]): NextFn {
  return (async () => {
    calls.push({ kind: 'next' })
  }) as unknown as NextFn
}

const refusal = () =>
  new QuotaExceededException({
    tenantId: 'tenant-a',
    quota: 'apiCallsPerDay',
    limit: 10,
    current: 10,
    attempted: 1,
  })

test.group('quotas | the quota middleware holds and settles before the handler', (group) => {
  group.each.teardown(() => {
    __setQuotaServiceResolverForTests(undefined)
  })

  test('the charge is a reserve then a settle, and only then the handler', async ({ assert }) => {
    const calls = railThat(() => HELD)

    await enforceQuota('apiCallsPerDay')(contextFor(), nextInto(calls))

    assert.deepEqual(
      calls.map((c) => c.kind),
      ['reserve', 'settle', 'next']
    )
  })

  test('the settle commits the amount that was held, not a default of one', async ({ assert }) => {
    const calls = railThat(() => ({ ...HELD, worstCase: 7 }))

    await enforceQuota('uploadsPerDay', { amount: 7 })(contextFor(), nextInto(calls))

    assert.deepEqual(calls[0], { kind: 'reserve', quota: 'uploadsPerDay', worstCase: 7 })
    assert.equal(calls[1]?.kind === 'settle' ? calls[1].cumulativeUsed : undefined, 7)
  })

  test('the settle is handed back the very reservation the reserve answered', async ({
    assert,
  }) => {
    const inert: QuotaReservation = {
      kind: 'inert',
      tenantId: 'tenant-a',
      quota: 'apiCallsPerDay',
      worstCase: 1,
    }
    const calls = railThat(() => inert, { kind: 'inert' })

    await enforceQuota('apiCallsPerDay')(contextFor(), nextInto(calls))

    assert.strictEqual(calls[1]?.kind === 'settle' ? calls[1].reservation : undefined, inert)
  })

  test('with no amount it charges one unit', async ({ assert }) => {
    const calls = railThat(() => HELD)

    await enforceQuota('apiCallsPerDay')(contextFor(), nextInto(calls))

    assert.deepEqual(calls[0], { kind: 'reserve', quota: 'apiCallsPerDay', worstCase: 1 })
  })
})

test.group('quotas | enforce decides whether an overrun refuses the request', (group) => {
  group.each.teardown(() => {
    __setQuotaServiceResolverForTests(undefined)
  })

  test('by default the overrun propagates and the handler never runs', async ({ assert }) => {
    const calls = railThat(() => {
      throw refusal()
    })

    await assert.rejects(() => enforceQuota('apiCallsPerDay')(contextFor(), nextInto(calls)))
    assert.deepEqual(
      calls.map((c) => c.kind),
      ['reserve']
    )
  })

  test('enforce false lets the request through and settles nothing', async ({ assert }) => {
    const calls = railThat(() => {
      throw refusal()
    })

    await enforceQuota('apiCallsPerDay', { enforce: false })(contextFor(), nextInto(calls))

    assert.deepEqual(
      calls.map((c) => c.kind),
      ['reserve', 'next']
    )
  })

  test('enforce false still refuses on anything that is not a quota refusal', async ({
    assert,
  }) => {
    // Both shapes the rail raises past the quota refusal: the unknown-quota refusal of MTR-06,
    // which is a plain `Error`, and a dependency outage under `fail-closed`.
    for (const thrown of [
      new Error('QuotaService.reserve: no plan and no operator ceiling defines the quota "typo"'),
      new Error('redis: the fail-closed dependency is unavailable'),
    ]) {
      const calls = railThat(() => {
        throw thrown
      })

      await assert.rejects(
        () => enforceQuota('typo', { enforce: false })(contextFor(), nextInto(calls)),
        thrown.message
      )
      assert.deepEqual(
        calls.map((c) => c.kind),
        ['reserve']
      )
    }
  })

  test('enforce false does not swallow a settle that fails for another reason', async ({
    assert,
  }) => {
    const calls: Call[] = []
    __setQuotaServiceResolverForTests(async () => ({
      async reserve() {
        calls.push({ kind: 'reserve', quota: 'apiCallsPerDay', worstCase: 1 })
        return HELD
      },
      async settle(): Promise<SettleOutcome> {
        throw new Error('the settle script answered something this engine does not understand')
      },
    }))

    await assert.rejects(
      () => enforceQuota('apiCallsPerDay', { enforce: false })(contextFor(), nextInto(calls)),
      'the settle script answered something this engine does not understand'
    )
    assert.deepEqual(
      calls.map((c) => c.kind),
      ['reserve']
    )
  })
})
