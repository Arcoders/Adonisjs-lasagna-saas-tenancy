import { randomUUID } from 'node:crypto'
import { QuotaExceededException, reservationId } from '@adonisjs-lasagna/sol/metering'
import type {
  LimitOutcome,
  MeteringRail,
  QuotaReservation,
  SettleOutcome,
  UsageOutcome,
} from '@adonisjs-lasagna/sol/metering'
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
import type { PlanDefinition, PlansConfig, QuotaServiceSeams } from './types.js'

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
 * Whether this host named any quotas at all, and which ones, for the MTR-06 and MTR-07 reads.
 *
 * It is not exported, because nothing outside this engine asks the question: `getLimit` and
 * `getUsage` already publish their answers through sol's `LimitOutcome` and `UsageOutcome`, and a
 * second vocabulary over the same axis on the public surface would be the two-vocabularies defect
 * `12-contracts.md`'s CTR-08 is named after. The argument for the two members is on the private
 * method that returns it.
 */
type QuotaNameAuthority =
  | { readonly kind: 'unconfigured' }
  | { readonly kind: 'declared'; readonly names: ReadonlySet<string> }

/**
 * Per-tenant usage quotas, with a reservation rail for work whose cost is not known until it is
 * done.
 *
 * ## The surface is the five methods plus the one wave 10 brought a caller for
 *
 * `reserve`, `settle`, `release`, `getLimit` and `getUsage` were the measured demand on
 * 2026-11-11: the AI satellite declares three structural seams over exactly these,
 * `CostQuotaRail`, `CostBudgetQuota` and `StreamQuota`, and calls nothing else. `getPlanFor` was
 * PRIVATE on that measurement, as `#planFor`, on the stated reason that plan resolution is here
 * only because `getLimit` cannot answer without it. **That reason expired on 2026-12-08 rather
 * than being overruled**: `src/middleware/enforce_rate_limit_middleware.ts`, a `departs` row of
 * this package, reads the resolved plan's `rateLimit` through `quota.getPlanFor(tenant)`, so the
 * method now has a caller in this tree and the narrowing would have cost that row a protocol
 * change for nothing. `assignPlan`, `track`, `consume`, `check`, `setUsage`, `snapshot` and
 * `reset` stay out, and they are the admin console's and billing's.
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
 * Every key in `settle` and `release` is built from the handle's OWN `(tenantId, period, quota)`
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
export class QuotaService implements MeteringRail {
  readonly #seams: QuotaServiceSeams
  readonly #now: () => number

  constructor(seams: QuotaServiceSeams) {
    this.#seams = seams
    this.#now = seams.now ?? (() => Date.now())
  }

  /**
   * What ceiling a quota has on the tenant's plan, and whether the name is one this host defines
   * at all.
   *
   * THIS IS THE ENGINE HALF OF MTR-06 AND THE DERIVATION IS THE HALF THAT LIVES HERE. Sol's
   * `/metering` publishes `LimitOutcome` with its `unknown-quota` member and can only make
   * the answer expressible; it holds no plan definitions to measure a name against, because
   * `11-config-boot.md`'s CFG-03 moved `plans` out of its config type. The set of names this host
   * defines is derivable from the plans block, so that is what the private derivation below reads
   * and this method answers from.
   *
   * The frozen behaviour it replaces folded three answers into one number. An unrecognised name
   * resolved to `Infinity`, `Infinity` is read as unlimited, and a typo in a quota name therefore
   * bought unlimited spend on both the counter and the hold path with nothing to see. A plan that
   * declares no ceiling for a name it knows about still answers `unlimited`, because that host
   * decided not to enforce one, and the two answers are now different values.
   */
  async getLimit(tenant: TenantModelContract, quota: string): Promise<LimitOutcome> {
    const { plan } = await this.getPlanFor(tenant)
    const value = plan.limits[quota]
    if (typeof value === 'number' && Number.isFinite(value)) return { kind: 'limited', value }

    const authority = this.#quotaNames()
    if (authority.kind === 'unconfigured') return { kind: 'unlimited' }
    return authority.names.has(quota) ? { kind: 'unlimited' } : { kind: 'unknown-quota' }
  }

  /**
   * Which quota names this host defines, or the fact that it defines none because it declared no
   * plans block at all. It is what `unknown-quota` is measured against.
   *
   * ## The two states are separate because collapsing them bricks an install
   *
   * The obvious shape is a bare set, and it is wrong in a way a spec caught rather than a review.
   * A host with no `plans` block falls back to {@link DEFAULT_PLANS}, whose one plan declares no
   * limits, so a bare set would be EMPTY and every quota name on that host would answer
   * `unknown-quota`. MTR-06 makes `unknown-quota` fail-closed on the reserve path, so installing
   * this satellite without configuring it would refuse every reservation, which is precisely the
   * breaking install {@link DEFAULT_PLANS} exists to prevent and says so in its own docblock.
   *
   * `unconfigured` is therefore not a missing answer. A host that named no quotas cannot MISNAME
   * one, so there is no typo for MTR-06 to catch and the honest answer to "what is the ceiling"
   * is `unlimited`, which is what a host that has not asked for quotas has decided. MTR-06's
   * subject is the host that DID configure a budget and spelled a name wrong, and that host has a
   * declared set to be wrong against.
   *
   * ## What is in the declared set
   *
   * Every plan's `limits` keys and every `operatorCeiling` key. The second half is not an
   * afterthought: an operator ceiling is a real budget for a name, so a quota that only a shared
   * ceiling constrains is defined even though no plan mentions it, and folding it to
   * `unknown-quota` would refuse the very spend the ceiling exists to bound.
   *
   * ## Two smaller decisions
   *
   * It is PRIVATE. `20-execution.md`'s wave 7 names the other direction as this package's work
   * item, a scan that holds every quota name a consumer mints against the names some plan
   * defines, run from the workspace root. A scan reads a host's configuration from disk and
   * cannot call a method on a constructed engine, so publishing this for its sake would be
   * surface whose only reader is a guard, which `check-config-has-reader.mjs` states is not a
   * reader at all.
   *
   * It is NOT memoised. The plans block is read fresh on every call throughout this engine so a
   * config reload is never cached past, and a set cached here would be the one place that
   * remembered the old configuration.
   */
  #quotaNames(): QuotaNameAuthority {
    const declared = this.#seams.plans()
    if (!declared) return { kind: 'unconfigured' }

    const names = new Set<string>()
    for (const definition of Object.values(declared.definitions)) {
      for (const name of Object.keys(definition.limits)) names.add(name)
    }
    for (const name of Object.keys(declared.operatorCeiling ?? {})) names.add(name)
    return { kind: 'declared', names }
  }

  /**
   * The current usage for a quota: today's committed counter, falling back to an externally
   * reported snapshot for a quota that is a level rather than a flow, such as seats or stored
   * bytes.
   *
   * `rollingKey` IS `committedKey` for today, so what this reads is what `settle` commits.
   * The two are the same keyspace and that is deliberate: a usage read that looked at a
   * different key from the one the rail charges would report zero spent forever.
   *
   * ## MTR-07, and this read is where the ledger's one untouched critical row lived
   *
   * It used to return a bare number and it was the one read in this engine that did not pass
   * through the resilience runner. A store it could not reach returned `0` with no policy, no
   * degraded event and no log, and the admission check downstream computed
   * `current + amount <= limit` over that zero and admitted a tenant already at its ceiling. The
   * runner is here now and the fallback is the `unavailable` member rather than a number, so the
   * two states that shared the representation are two values.
   *
   * ## Why the posture is `fail-open` and not `fail-open-announced`
   *
   * The announced posture exists for a degradation a host must not be able to silence, and a
   * usage read is not louder than the path that commits the money: `settle` and `release` on this
   * same engine are `fail-open`, and making a read announce while a charge does not would be a
   * posture chosen by whichever method was written last. What the caller gets is the honest
   * answer, and MTR-07 puts the decision there: a consumer deciding whether work may proceed
   * refuses on `unavailable`, and a consumer that displays usage shows it as unknown and records
   * no zero.
   *
   * An unknown name is answered before the store is touched, because `unknown-quota` is a fact
   * about this host's configuration and reaching Redis could not change it. A host that declared
   * no plans block names no quotas and so cannot misname one, which is the distinction the
   * private name authority carries and the reason this reads its `kind` rather than a bare set.
   */
  async getUsage(tenant: TenantModelContract, quota: string): Promise<UsageOutcome> {
    const authority = this.#quotaNames()
    if (authority.kind === 'declared' && !authority.names.has(quota)) {
      return { kind: 'unknown-quota' }
    }

    return this.#seams.resilience.run<UsageOutcome>({
      dependency: 'redis',
      operation: 'quota.getUsage',
      policy: 'fail-open',
      tenantId: tenant.id,
      fallback: () => ({ kind: 'unavailable', dependency: 'redis' }),
      run: async () => {
        const redis = await this.#seams.redis()
        // The clock is the injected one, so the day a usage read looks at is the same day a
        // reserve files its hold under. Two clocks here would make a spec unable to pin either.
        const rolling = await redis.get(rollingKey(tenant.id, quota, new Date(this.#now())))
        if (rolling !== null) return { kind: 'read', value: Number(rolling) || 0 }
        const snapshot = await redis.get(snapshotKey(tenant.id, quota))
        // An unwritten counter is zero, which is a value this store really holds and not an
        // absence: it is the difference `unavailable` above exists to carry.
        return { kind: 'read', value: snapshot !== null ? Number(snapshot) || 0 : 0 }
      },
    })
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
    const ceiling = await this.getLimit(tenant, quota)

    // MTR-06's posture on the reserve path, and it is the half of that invariant with teeth. A
    // name no plan and no operator ceiling defines used to resolve to `Infinity`, which reads as
    // unlimited, so a misspelled quota name bought unbounded spend and nothing anywhere said a
    // word. Refusing here is fail-closed by decision: the alternative is that the one typo a
    // reviewer cannot see is the one that costs money.
    if (ceiling.kind === 'unknown-quota') {
      throw new Error(
        `QuotaService.reserve: no plan and no operator ceiling defines the quota "${quota}", ` +
          `so this host has no budget to hold against it. Refusing rather than treating an ` +
          `undefined name as unlimited.`
      )
    }

    const tLimit = ceiling.kind === 'limited' ? ceiling.value : Number.POSITIVE_INFINITY
    const oLimit = plans.operatorCeiling?.[quota] ?? Number.POSITIVE_INFINITY
    const tenantEnforced = ceiling.kind === 'limited'
    const opEnforced = Number.isFinite(oLimit)

    // Nothing to enforce: no per-tenant limit and no operator ceiling. Return the inert member
    // and touch no store, so a host that declared no limit for this quota pays no round trip.
    // MTR-01 is what makes this a member rather than a held handle with its id blanked out.
    if (!tenantEnforced && !opEnforced) {
      return { kind: 'inert', tenantId: tenant.id, quota, worstCase: worst }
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

    return {
      kind: 'held',
      id: reservationId(id),
      tenantId: tenant.id,
      quota,
      period: day,
      worstCase: worst,
      ttlMs: resTtl,
      operatorCeiling: opEnforced,
    }
  }

  /**
   * Reconcile a hold against what was really used.
   *
   * `cumulativeUsed` is the TOTAL used so far for this reservation, not a delta, so it only
   * grows across a stream. The script commits the forward delta since the previous settle and
   * clamps the total to `[0, worstCase]`, which is why a misreporting provider can never settle
   * past the hold and a repeated or smaller total is a no-op.
   */
  async settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<SettleOutcome> {
    if (reservation.kind === 'inert') return { kind: 'inert' }

    // Coerce defensively. A non-finite total stringifies to "NaN", which Lua's `tonumber`
    // rejects, aborting the script; under fail-open that abort would be swallowed as a phantom
    // outage and silently drop the charge, which is a cost dodge. Garbage counts as zero used.
    const requested = Number.isFinite(cumulativeUsed) ? Math.max(0, Math.floor(cumulativeUsed)) : 0

    return this.#seams.resilience.run<SettleOutcome>({
      dependency: 'redis',
      operation: 'quota.settle',
      policy: 'fail-open',
      tenantId: reservation.tenantId,
      fallback: () => ({ kind: 'unavailable', dependency: 'redis' }),
      run: async () => {
        const redis = await this.#seams.redis()
        const answer = await redis.eval(
          QUOTA_SETTLE_LUA,
          6,
          committedKey(reservation.tenantId, reservation.period, reservation.quota),
          holdsKey(reservation.tenantId, reservation.period, reservation.quota),
          amtKey(reservation.tenantId, reservation.period, reservation.quota),
          opCommittedKey(reservation.period, reservation.quota),
          opHoldsKey(reservation.period, reservation.quota),
          opAmtKey(reservation.period, reservation.quota),
          String(requested),
          String(this.#now()),
          String(reservation.ttlMs),
          String(ROLLING_TTL_SECONDS),
          reservation.operatorCeiling ? '1' : '0',
          reservation.id
        )

        // A store that answered something this engine does not understand is a store it could not
        // read, so the throw goes to the runner above and comes back as `unavailable`. Folding it
        // into `reaped` or into a settle of zero would put an unparseable answer in a member that
        // means something specific, which is the conflation MTR-03 exists to end.
        if (!Array.isArray(answer) || answer.length < 3) {
          throw new Error(
            `QuotaService.settle: the settle script answered ${JSON.stringify(answer)}, ` +
              `which is not the [delta, used, worst] triple it is defined to return.`
          )
        }

        const delta = Number(answer[0])
        const worst = Number(answer[2])

        // The script answers `-1` for a hold that is no longer in the container, which is the
        // expiry having reclaimed an orphan left by a crashed process. The frozen engine could
        // not report it at all: `settle` returned `void`, and the one telemetry attribute it
        // emitted computed `clamped` as `requested > worst` over a `worst` of zero, so every real
        // usage on a reaped hold reported a clamp that had not happened.
        if (delta === -1) return { kind: 'reaped' }

        // What did not fit under the hold. The script clamps `used` to `worst` before it commits
        // anything, so the overspill is what the caller asked for minus the ceiling it held, and
        // nothing clamped is zero rather than a flag the reaped member would have to borrow.
        return { kind: 'settled', committedDelta: delta, clampedBy: Math.max(0, requested - worst) }
      },
    })
  }

  /**
   * Return the unused remainder of a hold and drop it, answering how much was freed.
   *
   * Idempotent: a second call finds no member and frees zero, so a streaming `finally` is safe
   * under a double abort, where a client disconnect and a timeout both fire.
   *
   * THIS IS THE ONE METHOD ON THE RAIL THAT STILL ANSWERS TWO STATES WITH ONE VALUE, and it is
   * named here rather than quietly left. A release that freed nothing and a release that could
   * not reach the store both answer `0`, which is exactly the conflation MTR-03 removed from
   * `settle` and MTR-07 removed from `getUsage`. `14-metering.md` gives `release` no outcome
   * union, so closing it would be inventing an invariant rather than executing one, and the cost
   * of leaving it is bounded in a way the other two were not: the hold's own TTL reclaims an
   * unreleased remainder on its own, so an unreported failure here delays budget coming back and
   * never admits work. If that ever stops being true, this is the paragraph that says where to
   * look.
   */
  async release(reservation: QuotaReservation): Promise<number> {
    if (reservation.kind === 'inert') return 0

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
          holdsKey(reservation.tenantId, reservation.period, reservation.quota),
          amtKey(reservation.tenantId, reservation.period, reservation.quota),
          opHoldsKey(reservation.period, reservation.quota),
          opAmtKey(reservation.period, reservation.quota),
          reservation.id,
          reservation.operatorCeiling ? '1' : '0'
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
   * Resolve the tenant's plan: the host's resolver, then the assignment table, then the declared
   * default.
   *
   * THERE IS STILL NO MODE AND THERE ARE NOW THREE SOURCES IN ONE ORDER, which is the user's
   * decision of 2026-12-08 about `src/services/quota/plan_storage.ts` and is the paragraph that
   * replaces this method's original one. The frozen engine had a `storage` field whose `'auto'`
   * value probed `to_regclass` for a `tenant_plans` table and memoised the answer, and sol deleted
   * the whole block in `044cf63` because a host could select a mode that silently did nothing. The
   * MODE is what this package refuses to re-declare; the READ the mode gated is the part that was
   * worth having, and it arrives as {@link QuotaServiceSeams.assignments} with no field for a host
   * to get wrong. A host picks between the first two sources by writing a `getPlan` or not writing
   * one.
   *
   * A named plan missing from `definitions` THROWS wherever the name came from, which now covers a
   * name read out of the table as well as one a resolver returned: that is a host whose assignment
   * rows and whose config have drifted apart, and carrying on would enforce a limit nobody wrote.
   *
   * IT IS PUBLIC SINCE 2026-12-08 AND IT WAS `#planFor` BEFORE THAT, which the class docblock
   * argues above: the narrowing's stated reason was that nothing in this tree called it, and
   * `enforceRateLimit()` does. The name is the FROZEN one, so the landed middleware's call site is
   * byte-identical to the one the frozen monorepo wrote and the row records no pair for it.
   */
  async getPlanFor(tenant: TenantModelContract): Promise<{ name: string; plan: PlanDefinition }> {
    const plans = this.#plans()
    const resolved =
      (await plans.getPlan?.(tenant)) ??
      (await this.#seams.assignments?.(tenant)) ??
      plans.defaultPlan
    const plan = plans.definitions[resolved]
    if (!plan) {
      throw new Error(
        `QuotaService: plan "${resolved}" is not declared in config.plans.definitions`
      )
    }
    return { name: resolved, plan }
  }
}

/**
 * The default binding the frozen service declared, restored on 2026-12-06 with the other two, for
 * the reason recorded in `packages/compliance/src/compliance_report_service.ts`.
 *
 * The two rows that import it by default are `src/middleware/enforce_quota_middleware.ts` and
 * `src/middleware/enforce_rate_limit_middleware.ts`, and until 2026-12-08 this paragraph said of
 * BOTH that the binding is the smaller half of what they need and that each is a change of protocol
 * wearing a carry's clothes. **That is true of one of the two and was never true of the other**,
 * which is worth the correction because the two rows were costed together and are not alike.
 * `enforce_quota_middleware.ts` speaks `consume` and `track`, while this service speaks `reserve`,
 * `settle` and `release`, and `consume` is a DECLARED DROP on this row's own census, so it really is
 * a protocol change and is still pending. `enforce_rate_limit_middleware.ts` speaks `getPlanFor` and
 * nothing else, which this service had under a private name, so it landed on 2026-12-08 against this
 * binding with the method made public and no protocol moved.
 *
 * The barrel reaches this module with `export *`, which does not re-export a default, so no
 * published surface moves.
 */
export default QuotaService
