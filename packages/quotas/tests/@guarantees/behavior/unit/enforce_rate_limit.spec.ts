import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  enforceRateLimit,
  __setRateLimitServiceResolverForTests,
  __setRateLimiterForTests,
} from '../../../../src/middleware/enforce_rate_limit_middleware.js'
import type { PlanDefinition } from '../../../../src/types.js'

/**
 * The witness for wave 10's `enforce_rate_limit_middleware` row, landed on 2026-12-08 as
 * `rewritten` for `kernel-api` and `docblock-rewrite`.
 *
 * WHAT IT IS FOR. The row's whole subject is a HANDOFF: it reads the resolved plan's `rateLimit`
 * through `QuotaService.getPlanFor`, range-checks the two numbers, and hands them to sol's
 * published `RateLimitMiddleware`. Every one of those three is invisible to the compiler.
 * `plan.rateLimit` is optional, so a plan without one typechecks at every call site and fails only
 * at the request; the range check is arithmetic on two numbers the types already admit; and the
 * handoff is an object literal whose fields the limiter reads at run time. So the three assertions
 * below are the only place the behaviour is held at all.
 *
 * WHAT THE PLANTS WERE, because a guard nobody has watched fail is not a guard. Four were made and
 * all four went red: the `options.windowSeconds ?? plan.rateLimit.windowSeconds` coalesce reversed,
 * so a per-route override was ignored; the `if (!plan.rateLimit)` refusal deleted, which reaches
 * the limiter with `undefined` and is the shape the frozen docblock says the throw exists to
 * prevent; the `windowSeconds <= 0` arm of the range check dropped, which is the `EXPIRE key 0`
 * that silently disables the limiter rather than enforcing it; and `prefix: options.prefix ?? 'rl'`
 * reduced to `options.prefix`, which hands the limiter an undefined bucket prefix.
 *
 * WHAT IT CANNOT WITNESS, named rather than implied. It never opens Redis, so what the limiter DOES
 * with the numbers is sol's own subject and is held in sol's suite. And it drives the two
 * `__set…ForTests` seams, which the barrel now publishes: that publication is the row's own
 * decision, argued in `packages/quotas/src/index.ts`, and it is what makes this file a unit test
 * rather than an integration one.
 */
type Handled = {
  limit: number
  windowSeconds: number
  prefix?: string
  failOpen?: boolean | undefined
  bypassInTestEnv?: boolean | undefined
}

/**
 * The two fakes. `ctx` is cast because the middleware reads exactly one member of it, the
 * `request.tenant()` macro sol installs, and building a real `HttpContext` would need a booted app
 * for no assertion's benefit. The cast is to the published type and not to `any`, so a second
 * member read by a later edit is a compile error here.
 */
function contextFor(tenant: TenantModelContract): HttpContext {
  return { request: { tenant: async () => tenant } } as unknown as HttpContext
}

const TENANT = { id: 'tenant-a' } as unknown as TenantModelContract
const NEXT: NextFn = (async () => {}) as unknown as NextFn

function withPlan(plan: PlanDefinition): Handled[] {
  const handled: Handled[] = []
  __setRateLimitServiceResolverForTests(async () => ({
    getPlanFor: async () => ({ name: 'pro', plan }),
  }))
  __setRateLimiterForTests(() => ({
    handle: async (_ctx, _next, options) => {
      handled.push(options as Handled)
      return undefined
    },
  }))
  return handled
}

test.group('quotas | the rate-limit middleware hands the plan to the limiter', (group) => {
  group.each.teardown(() => {
    __setRateLimitServiceResolverForTests(undefined)
    __setRateLimiterForTests(undefined)
  })

  test("the plan's own limit and window reach the limiter, with the default prefix", async ({
    assert,
  }) => {
    const handled = withPlan({ limits: {}, rateLimit: { limit: 120, windowSeconds: 60 } })

    await enforceRateLimit()(contextFor(TENANT), NEXT)

    assert.lengthOf(handled, 1)
    assert.equal(handled[0]!.limit, 120)
    assert.equal(handled[0]!.windowSeconds, 60)
    assert.equal(handled[0]!.prefix, 'rl')
  })

  test('a per-route windowSeconds overrides the plan and the limit still comes from the plan', async ({
    assert,
  }) => {
    const handled = withPlan({ limits: {}, rateLimit: { limit: 120, windowSeconds: 60 } })

    await enforceRateLimit({ windowSeconds: 300, prefix: 'upload' })(contextFor(TENANT), NEXT)

    assert.equal(handled[0]!.windowSeconds, 300)
    assert.equal(handled[0]!.limit, 120)
    assert.equal(handled[0]!.prefix, 'upload')
  })

  test('a plan declaring no rateLimit refuses the request and never reaches the limiter', async ({
    assert,
  }) => {
    const handled = withPlan({ limits: { tokens: 1 } })

    await assert.rejects(
      () => enforceRateLimit()(contextFor(TENANT), NEXT),
      /declares no `rateLimit` block/
    )
    assert.lengthOf(handled, 0)
  })

  test('a window of zero is refused at the boundary rather than disabling the limiter', async ({
    assert,
  }) => {
    const handled = withPlan({ limits: {}, rateLimit: { limit: 120, windowSeconds: 0 } })

    await assert.rejects(
      () => enforceRateLimit()(contextFor(TENANT), NEXT),
      /invalid rate limit \(limit=120, windowSeconds=0\)/
    )
    assert.lengthOf(handled, 0)
  })

  test('a limit of zero is refused too, which is the arm that would reject every request', async ({
    assert,
  }) => {
    const handled = withPlan({ limits: {}, rateLimit: { limit: 0, windowSeconds: 60 } })

    await assert.rejects(() => enforceRateLimit()(contextFor(TENANT), NEXT), /invalid rate limit/)
    assert.lengthOf(handled, 0)
  })
})
