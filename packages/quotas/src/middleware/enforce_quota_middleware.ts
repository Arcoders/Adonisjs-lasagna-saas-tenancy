import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { QuotaExceededException } from '@adonisjs-lasagna/sol/metering'
import QuotaService from '../quota_service.js'

/**
 * Configuration options passed to the `enforceQuota` middleware factory. The optional
 * `amount` field sets how many units of the named quota each request consumes,
 * defaulting to 1, and the optional `enforce` field controls whether an overrun refuses the
 * request or lets it through, defaulting to true for hard enforcement.
 */
export interface EnforceQuotaOptions {
  amount?: number
  /**
   * When true (default), the `QuotaExceededException` the rail raises on an overrun propagates
   * and the request is refused. When false it is caught and the request proceeds, which is the
   * soft-warn flow, and the refusal is still RECORDED, because `QuotaService.reserve` announces
   * it through its `onRefused` seam before it throws.
   *
   * WHAT SOFT-WARN NO LONGER DOES, because the frozen option promised it and the promise is the
   * part a host would not re-derive. It called `track`, which committed the usage anyway, so an
   * overrunning tenant's counter kept climbing past the ceiling. The landed rail commits usage
   * only through a settle on a reservation, and a refused reserve places no reservation, so usage
   * stops being counted at the ceiling and what records the overrun is the event rather than the
   * counter.
   *
   * AND IT CATCHES A QUOTA REFUSAL AND NOT AN OUTAGE. Only `QuotaExceededException` is caught, so
   * a dependency failure under the `fail-closed` policy `reserve` holds against still refuses the
   * request: which way an outage falls is `resilience.redis.quota`'s decision, and a soft-warn
   * route that wants to survive one says so there rather than here.
   */
  enforce?: boolean
}

export type QuotaConsumer = Pick<QuotaService, 'reserve' | 'settle'>
export type QuotaServiceResolver = () => Promise<QuotaConsumer>

let resolveQuotaService: QuotaServiceResolver = () => app.container.make(QuotaService)

/**
 * Test-only: swap how the middleware resolves `QuotaService` so unit tests can
 * exercise the factory's branches without a booted container. Pass `undefined`
 * to restore the default. The package barrel star-exports this module, so this name IS
 * published, for the reason the rate-limit row argues one file over: rule 2 of
 * `check-barrel-covers-modules.mjs` admits no line in a barrel but `export *`, and a star carries
 * every name a module exports. The frozen sentence said the opposite and this tree makes it false.
 */
export function __setQuotaServiceResolverForTests(
  resolver: QuotaServiceResolver | undefined
): void {
  resolveQuotaService = resolver ?? (() => app.container.make(QuotaService))
}

/**
 * Middleware factory: enforces a quota on every request that reaches it. Resolves the tenant via
 * `request.tenant()` (TenantGuardMiddleware must run earlier) and charges the requested amount of
 * the named quota before the handler runs.
 *
 * IT IS A HOLD AND A SETTLE WHERE THE FROZEN BODY HAD ONE `consume`, which is a change of
 * PROTOCOL and not of spelling. The landed engine commits usage only through a `settle` on a
 * reservation `reserve` placed, so the charge is two calls, and the user's decision of 2026-12-10
 * is that both happen before `next()`. That is the frozen semantics exactly: the request is
 * refused before the handler runs and charged whether or not the handler then succeeds, which is
 * what a per-request counter means and what a plan's limits were sized against. Holding the
 * reservation ACROSS the handler and releasing it on failure was measured and declined, because
 * what counts as a failure is an invariant nobody here has measured, and a refund policy invented
 * in passing is worse than no refund.
 *
 * THREE THINGS THE RAIL DECIDES AND THIS MIDDLEWARE PASSES THROUGH, named because a host meets
 * them here and would otherwise meet them in production. A quota name no plan and no operator
 * ceiling defines REFUSES, which is MTR-06 fail-closed, so a typo costs a refused request rather
 * than buying unlimited spend, and it is not a `QuotaExceededException`, so `enforce: false` does
 * not swallow it. A quota with no tenant limit and no operator ceiling is `inert`: it touches no
 * store, so nothing is counted at all, where the frozen `track` counted usage on an unlimited
 * plan, and a host that wants that accounting declares a limit or an operator ceiling. And a
 * `settle` the store could not reach answers `unavailable` and leaves the HOLD in place, so the
 * budget stays held until the hold's own TTL reclaims it: the charge degrades to a temporary hold
 * rather than a permanent commit, which is `settle`'s declared fail-open posture and not this
 * middleware's choice.
 *
 * @example
 * ```ts
 *   router
 *     .get('/api/expensive', controllerHandler)
 *     .use(enforceQuota('apiCallsPerDay'))
 *
 *   router
 *     .post('/api/upload', uploadHandler)
 *     .use(enforceQuota('uploadsPerDay', { amount: 1 }))
 * ```
 */
export function enforceQuota(quota: string, options: EnforceQuotaOptions = {}) {
  const amount = options.amount ?? 1
  const enforce = options.enforce !== false

  return async function enforceQuotaMiddleware({ request }: HttpContext, next: NextFn) {
    const tenant = await request.tenant()
    const quotaSvc = await resolveQuotaService()

    try {
      // The hold and the commit, both before the handler. `settle` takes the TOTAL used against
      // the reservation and clamps it to what was held, so settling the amount that was held
      // commits exactly it, and an `inert` reservation settles to nothing without a round trip.
      const reservation = await quotaSvc.reserve(tenant, quota, amount)
      await quotaSvc.settle(reservation, amount)
    } catch (error) {
      // Soft-warn catches the quota refusal and nothing else, which is the `enforce` field's own
      // docblock in one line: the refusal is already recorded by the rail, and an outage is the
      // resilience policy's decision rather than this option's.
      if (enforce || !(error instanceof QuotaExceededException)) throw error
    }

    return next()
  }
}
