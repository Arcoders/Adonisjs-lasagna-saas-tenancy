import { randomUUID } from 'node:crypto'
import { QuotaExceededException } from '@adonisjs-lasagna/sol/metering'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  DEFAULT_RESERVATION_TTL_MS,
  QUOTA_RELEASE_LUA,
  QUOTA_RESERVE_LUA,
  QUOTA_SETTLE_LUA,
  RESERVATION_CONTAINER_TTL_MS,
  ROLLING_TTL_SECONDS,
  amtKey,
  committedKey,
  holdsKey,
  opAmtKey,
  opCommittedKey,
  opHoldsKey,
  periodToday,
  rollingKey,
  snapshotKey,
} from './keys.js'
import type { PlanDefinition, PlansConfig, QuotaReservation, QuotaServiceSeams } from './types.js'

/**
 * The plan a host that declared none gets: one plan, no limits, so nothing is enforced.
 *
 * It is a FALLBACK and not a default posture. A host with no `plans` block has not asked for
 * quotas, and refusing its requests for want of configuration it never wrote would make
 * installing this satellite a breaking change. A host that DID write a block and named a plan
 * that is not in it gets a throw, which is the opposite case and is a real misconfiguration.
 */
export const DEFAULT_PLANS: PlansConfig = {
  defaultPlan: '__default__',
  definitions: { __default__: { limits: {} } },
}

/**
 * Per-tenant usage quotas, with a reservation rail for work whose cost is not known until it is
 * done.
 *
 * ## The surface is the five methods and nothing else
 *
 * `reserve`, `settle`, `release`, `getLimit` and `getUsage`, which is the measured demand: the
 * AI satellite declares three structural seams over exactly these, `CostQuotaRail`,
 * `CostBudgetQuota` and `StreamQuota`, and calls nothing else. `getPlanFor`, `assignPlan`,
 * `track`, `consume`, `check`, `setUsage`, `snapshot` and `reset` are the admin console's and
 * billing's, and they are wave 10's with the rest of the frozen engine's twelve rows. Plan
 * resolution is here because `getLimit` cannot answer without it, and it is PRIVATE, so this
 * package publishes nothing that no consumer in this tree calls.
 *
 * ## Why a reservation rail at all
 *
 * The cost of an inference call is not known before it runs, so a counter incremented after the
 * fact admits work that has already been paid for. `reserve` holds the WORST case before the
 * call, `settle` commits what was really used as the stream reports it, and `release` returns
 * the remainder. The hold is what makes the budget a budget rather than a report.
 *
 * ## The postures are different per method and each is the one its failure deserves
 *
 * `reserve` is FAIL-CLOSED, which `02-boundary.md` states as the kernel-side policy: a cost gate
 * that cannot reach a meter refuses the request rather than admitting it unmetered, because
 * admitting unmetered work when the meter is missing turns an uninstalled dependency into free
 * inference. `settle` and `release` are FAIL-OPEN, because the budget guarantee is the up-front
 * hold and the hold's own TTL reclaims whatever a missed settle leaves behind, so a transient
 * outage must never break the streaming `finally` that is returning budget.
 *
 * ## A forged handle cannot charge another tenant, by construction
 *
 * Every key in `settle` and `release` is built from the handle's OWN `(tenantId, day, quota)`
 * through the key builders, and the hold is a member named by `reservation.id`. A handle whose
 * tenant id was swapped addresses a different namespace, so the hold is not found and the script
 * settles nothing. There is no cross-tenant charge to find, which is the property the frozen
 * docblock named `check-quota-key-tenant-scoped.mjs` for, a guard row that is still AWAITED and
 * whose subject arrives with this file.
 *
 * ## What is NOT here
 *
 * No spans. The frozen engine wrapped `reserve` and `release` in `TelemetryService.withSpan`;
 * sol now publishes `tracer` over a CLOSED array of three channel names, so a satellite cannot
 * add a channel of its own to it, and a satellite-owned diagnostics channel is wave 10's with
 * the rest. The observability lost is real and it is named here rather than quietly dropped.
 */
export class QuotaService {
  readonly #seams: QuotaServiceSeams
  readonly #now: () => number

  constructor(seams: QuotaServiceSeams) {
    this.#seams = seams
    this.#now = seams.now ?? (() => Date.now())
  }

  /**
   * The numeric limit for a quota on the tenant's plan, or `Infinity` when the plan declares
   * none, which is read as unlimited.
   *
   * INFINITY IS A KNOWN ANSWER HERE AND NOT AN UNKNOWN ONE, which is worth saying because
   * `14-metering.md`'s MTR-06 is the invariant that this is wrong: folding an unrecognised quota
   * NAME to unlimited means a typo in a quota name buys unlimited spend. MTR-06 replaces the
   * number with an outcome union carrying an `unknown-quota` member, in sol's `/metering`, in
   * wave 7. Until then this reproduces the frozen behaviour, because the AI's seam is typed
   * `Promise<number>` and changing it here would re-point the AI twice. It is the second half
   * of the same debt `QuotaReservation` carries.
   */
  async getLimit(tenant: TenantModelContract, quota: string): Promise<number> {
    const { plan } = await this.#planFor(tenant)
    const value = plan.limits[quota]
    return typeof value === 'number' && Number.isFinite(value) ? value : Number.POSITIVE_INFINITY
  }

  /**
   * The current usage for a quota: today's committed counter, falling back to an externally
   * reported snapshot for a quota that is a level rather than a flow, such as seats or stored
   * bytes.
   *
   * `rollingKey` IS `committedKey` for today, so what this reads is what `settle` commits.
   * The two are the same keyspace and that is deliberate: a usage read that looked at a
   * different key from the one the rail charges would report zero spent forever.
   */
  async getUsage(tenant: TenantModelContract, quota: string): Promise<number> {
    const redis = await this.#seams.redis()
    // The clock is the injected one, so the day a usage read looks at is the same day a reserve
    // files its hold under. Two clocks here would make a spec unable to pin either.
    const rolling = await redis.get(rollingKey(tenant.id, quota, new Date(this.#now())))
    if (rolling !== null) return Number(rolling) || 0
    const snapshot = await redis.get(snapshotKey(tenant.id, quota))
    return snapshot !== null ? Number(snapshot) || 0 : 0
  }

  /**
   * Hold `worstCase` against the tenant's daily budget and the operator ceiling, both or
   * neither, and return the handle that `settle` and `release` reconcile.
   *
   * Throws `QuotaExceededException` when either budget refuses. Throws whatever the resilience
   * runner raises for an outage, which under `fail-closed` is the dependency failure, so the
   * caller refuses the request.
   */
  async reserve(
    tenant: TenantModelContract,
    quota: string,
    worstCase: number
  ): Promise<QuotaReservation> {
    const worst = Math.floor(worstCase)
    if (!(worst > 0)) {
      throw new Error(
        `QuotaService.reserve: worstCase must be a positive integer, got ${worstCase}`
      )
    }

    const plans = this.#plans()
    const tLimit = await this.getLimit(tenant, quota)
    const oLimit = plans.operatorCeiling?.[quota] ?? Number.POSITIVE_INFINITY
    const tenantEnforced = Number.isFinite(tLimit)
    const opEnforced = Number.isFinite(oLimit)

    // Nothing to enforce: no per-tenant limit and no operator ceiling. Return the inert handle
    // and touch no store, so a host that declared no limit for this quota pays no round trip.
    if (!tenantEnforced && !opEnforced) {
      return { id: '', tenantId: tenant.id, quota, day: '', worstCase: worst, ttl: 0, op: false }
    }

    const now = this.#now()
    const day = periodToday(new Date(now))
    const id = randomUUID()
    const resTtl = plans.reservationTtlMs ?? DEFAULT_RESERVATION_TTL_MS

    const result = await this.#seams.resilience.run<[number, number, number, string?]>({
      dependency: 'redis',
      operation: 'quota.reserve',
      policy: 'fail-closed',
      tenantId: tenant.id,
      // Fail-closed never invokes the fallback: the runner rethrows the outage. It is present
      // to satisfy the type, and it throws rather than returning a value, because a fallback
      // that returned a placed hold would be a budget nobody checked.
      fallback: () => {
        throw new Error('quota.reserve: the fail-closed fallback must not be invoked')
      },
      run: async () => {
        const redis = await this.#seams.redis()
        return (await redis.eval(
          QUOTA_RESERVE_LUA,
          6,
          committedKey(tenant.id, day, quota),
          holdsKey(tenant.id, day, quota),
          amtKey(tenant.id, day, quota),
          opCommittedKey(day, quota),
          opHoldsKey(day, quota),
          opAmtKey(day, quota),
          String(tenantEnforced ? tLimit : -1),
          String(opEnforced ? oLimit : -1),
          String(worst),
          id,
          String(now),
          String(resTtl),
          String(RESERVATION_CONTAINER_TTL_MS)
        )) as [number, number, number, string?]
      },
    })

    const [ok, tEff, oEff, scope] = result

    if (ok === -1) {
      // A duplicate hold id is cryptographically impossible out of `randomUUID`, so reaching
      // this means a caller replayed a handle. Refuse rather than double-hold.
      throw new Error('QuotaService.reserve: duplicate reservation id')
    }

    if (ok === 0) {
      const overCeiling = scope === 'g'
      const limit = overCeiling ? oLimit : tLimit
      const current = overCeiling ? oEff : tEff
      await this.#seams.onRefused?.({
        tenantId: tenant.id,
        quota,
        limit,
        current,
        attempted: worst,
        scope: overCeiling ? 'operator' : 'tenant',
      })
      throw new QuotaExceededException({
        tenantId: tenant.id,
        quota,
        limit,
        current,
        attempted: worst,
      })
    }

    return { id, tenantId: tenant.id, quota, day, worstCase: worst, ttl: resTtl, op: opEnforced }
  }

  /**
   * Reconcile a hold against what was really used.
   *
   * `cumulativeUsed` is the TOTAL used so far for this reservation, not a delta, so it only
   * grows across a stream. The script commits the forward delta since the previous settle and
   * clamps the total to `[0, worstCase]`, which is why a misreporting provider can never settle
   * past the hold and a repeated or smaller total is a no-op.
   */
  async settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<void> {
    if (!reservation.id) return

    // Coerce defensively. A non-finite total stringifies to "NaN", which Lua's `tonumber`
    // rejects, aborting the script; under fail-open that abort would be swallowed as a phantom
    // outage and silently drop the charge, which is a cost dodge. Garbage counts as zero used.
    const requested = Number.isFinite(cumulativeUsed) ? Math.max(0, Math.floor(cumulativeUsed)) : 0

    await this.#seams.resilience.run<unknown>({
      dependency: 'redis',
      operation: 'quota.settle',
      policy: 'fail-open',
      tenantId: reservation.tenantId,
      fallback: () => null,
      run: async () => {
        const redis = await this.#seams.redis()
        return redis.eval(
          QUOTA_SETTLE_LUA,
          6,
          committedKey(reservation.tenantId, reservation.day, reservation.quota),
          holdsKey(reservation.tenantId, reservation.day, reservation.quota),
          amtKey(reservation.tenantId, reservation.day, reservation.quota),
          opCommittedKey(reservation.day, reservation.quota),
          opHoldsKey(reservation.day, reservation.quota),
          opAmtKey(reservation.day, reservation.quota),
          String(requested),
          String(this.#now()),
          String(reservation.ttl),
          String(ROLLING_TTL_SECONDS),
          reservation.op ? '1' : '0',
          reservation.id
        )
      },
    })
  }

  /**
   * Return the unused remainder of a hold and drop it, answering how much was freed.
   *
   * Idempotent: a second call finds no member and frees zero, so a streaming `finally` is safe
   * under a double abort, where a client disconnect and a timeout both fire.
   */
  async release(reservation: QuotaReservation): Promise<number> {
    if (!reservation.id) return 0

    return this.#seams.resilience.run<number>({
      dependency: 'redis',
      operation: 'quota.release',
      policy: 'fail-open',
      tenantId: reservation.tenantId,
      fallback: () => 0,
      run: async () => {
        const redis = await this.#seams.redis()
        const freed = (await redis.eval(
          QUOTA_RELEASE_LUA,
          4,
          holdsKey(reservation.tenantId, reservation.day, reservation.quota),
          amtKey(reservation.tenantId, reservation.day, reservation.quota),
          opHoldsKey(reservation.day, reservation.quota),
          opAmtKey(reservation.day, reservation.quota),
          reservation.id,
          reservation.op ? '1' : '0'
        )) as [number] | null
        return Number(freed?.[0]) || 0
      },
    })
  }

  /** The plans block, or the fallback for a host that declared none. */
  #plans(): PlansConfig {
    return this.#seams.plans() ?? DEFAULT_PLANS
  }

  /**
   * Resolve the tenant's plan: the host's resolver first, then the declared default.
   *
   * THERE IS ONE RESOLUTION MODE AND THE HOST DOES NOT SELECT IT. The frozen engine had a
   * `storage` field whose `'auto'` value probed for a `tenant_plans` table; that table departs
   * to this package and has not landed, and sol deleted the whole block because a host could
   * select a mode that silently did nothing. A named plan missing from `definitions` THROWS,
   * because that is a host that configured quotas and got the name wrong, which is the one case
   * where carrying on would enforce a limit nobody wrote.
   */
  async #planFor(tenant: TenantModelContract): Promise<{ name: string; plan: PlanDefinition }> {
    const plans = this.#plans()
    const resolved = (await plans.getPlan?.(tenant)) ?? plans.defaultPlan
    const plan = plans.definitions[resolved]
    if (!plan) {
      throw new Error(
        `QuotaService: plan "${resolved}" is not declared in config.plans.definitions`
      )
    }
    return { name: resolved, plan }
  }
}
