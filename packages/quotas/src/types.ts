import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * `QuotaReservation` WAS DECLARED HERE AND IT IS GONE, which is the debt retiring rather than a
 * deletion.
 *
 * From 2026-11-11 this package carried the reservation type against the design, by a decision the
 * user took with the measurement in front of them: `03-abi.md` section 3 gives sol's `/metering`
 * entry the quota contract and `02-boundary.md` refuses in writing the arrangement where the
 * engine's package owns it, because a package three satellites must install in order to name one
 * type is a second kernel. The declaration was admitted only while sol's golden did not publish
 * the name, held by `check-satellite-contract-debt.mjs` against a row in `contract-debt.json`, so
 * that it could not outlive its reason in silence.
 *
 * It did not. `14-metering.md`'s MTR-01 landed the union with the inert case as a member, the gate
 * went red on the golden that now declares it, and the row and this declaration went together.
 * What the engine returns is imported from `@adonisjs-lasagna/sol/metering` and the flat record
 * with its `id: ''` inert handle no longer exists anywhere.
 */

/**
 * One plan's numeric allowances, keyed by quota name.
 *
 * `rateLimit` does NOT land here. The frozen definition carries it for the `enforceRateLimit`
 * middleware, which is a `departs` row of `CARRY-MANIFEST.md` naming this package and is wave
 * 10's, so a field here would be one no code reads.
 */
export interface PlanDefinition {
  limits: Record<string, number>
}

/**
 * The host's plan configuration, read through sol's resolved config under the `plans` key.
 *
 * THREE FIELDS OF THE FROZEN BLOCK DO NOT LAND, each because its reader is wave 10's, and the
 * first one is a decision rather than a trim. `storage` offered three modes, of which `'auto'`
 * probed at boot for a `tenant_plans` table; that table and its
 * probe depart to this package, and sol DELETED the whole block in `044cf63` precisely because a
 * host could set `'auto'`, typecheck clean, boot clean and get nothing. Re-declaring it here
 * before the table exists would rebuild that trap inside the package that caused it. So this
 * satellite has exactly one resolution mode, `getPlan` then `defaultPlan`, and it is not a mode
 * the host selects.
 *
 * `emitTracked` STAYS OUT NOW THAT THE EVENT HAS LANDED, which is a measurement rather than the
 * same omission. On 2026-11-11 this line read that the field was left out "with the `QuotaTracked`
 * event it announces", and that event is `src/events/quota_tracked.ts` as of 2026-12-06. What is
 * still absent is the DISPATCH: the landed rail is `reserve`, `settle` and `release`, where the
 * frozen prose named `track` and `consume`, so a host setting `emitTracked: true` would turn on
 * nothing. That is a published config key with no reader, which
 * `scripts/check-config-has-reader.mjs` refuses by name, so the field arrives with the dispatch and
 * not with the class.
 */
export interface PlansConfig {
  /** The plan every tenant gets when `getPlan` returns nothing. Must be a key of `definitions`. */
  defaultPlan: string
  /** Every plan the host declares, by name. */
  definitions: Record<string, PlanDefinition>
  /** The host's per-tenant plan resolver. Must return a name from `definitions`, or nothing. */
  getPlan?: (tenant: TenantModelContract) => string | undefined | Promise<string | undefined>
  /**
   * A tenant-independent cap per quota name, checked in the SAME atomic step as the per-tenant
   * budget so both must fit or nothing is held. It is what guards a shared managed provider
   * account from one tenant exhausting it, which is denial of wallet rather than denial of
   * service. Absent for a quota means no ceiling.
   */
  operatorCeiling?: Record<string, number>
  /**
   * The worst-case lifetime of a single hold in milliseconds, before expiry reclaims an orphan
   * left by a crashed process. A live stream refreshes its hold on every settle, so this bounds
   * only a crashed stream's stranded budget.
   */
  reservationTtlMs?: number
}

/**
 * WITHDRAWN, AND THE ABSENCE IS THE POINT. The frozen backup and reporting satellites each publish
 * a `MultitenancyConfigWith<X>` intersection beside their augmentation, and here it would be
 * redundant: the augmentation below puts `plans` on `MultitenancyConfig` itself wherever this
 * package is imported, so the intersection would name a shape the base type already has. Published
 * surface with no measured demand is withdrawn, by the decision of 2026-09-22, and the measurement
 * is that nothing in this tree reads it, the provider included: it reads `getConfig().plans`,
 * which is typed by the augmentation and by nothing else.
 */

/**
 * Augment sol's open `SatelliteConfigRegistry` so `getConfig().plans` is typed wherever this
 * satellite is imported. The augmentation lives in this package's compilation only, so sol
 * (which never imports this package) keeps a `plans`-free public type. This is the mechanism
 * `11-config-boot.md` section 1 names and the one the frozen backup satellite already used; it
 * replaces the hard `plans` block sol deleted.
 */
declare module '@adonisjs-lasagna/sol/types' {
  interface SatelliteConfigRegistry {
    /** The quotas satellite's plans. See {@link PlansConfig}. */
    plans?: PlansConfig
  }
}

/** The minimum of the Redis client the engine uses: one scripted round trip per operation. */
export interface QuotaRedis {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>
  get(key: string): Promise<string | null>
}

/** How the engine runs an operation under a declared failure posture. */
export interface QuotaResilience {
  run<T>(opts: {
    dependency: string
    operation: string
    policy: 'fail-closed' | 'fail-open' | 'fail-open-announced'
    tenantId?: string
    fallback: () => T | Promise<T>
    run: () => Promise<T>
  }): Promise<T>
}

/** What a refusal reports, for whoever announces it. */
export interface QuotaRefusal {
  tenantId: string
  quota: string
  limit: number
  current: number
  attempted: number
  /** `'tenant'` when the per-tenant budget refused, `'operator'` when the shared ceiling did. */
  scope: 'tenant' | 'operator'
}

/** Everything a `QuotaService` is constructed from. */
export interface QuotaServiceSeams {
  /** The Redis client. Required: this engine's guarantee is one atomic script per operation. */
  readonly redis: () => Promise<QuotaRedis>
  /** The failure-posture runner. Satisfied by sol's published `ResilienceService`. */
  readonly resilience: QuotaResilience
  /** The plans block, read fresh on every call so a config reload is not cached past. */
  readonly plans: () => PlansConfig | undefined
  /**
   * Where a refusal is announced. The frozen engine dispatched `TenantQuotaExceeded` here; that
   * event is a `departs` row naming this package, demanded by billing and the demo API rather
   * than by the AI, so it is wave 10's and this seam is where it plugs in. Absent means the
   * refusal is reported only by the exception the caller receives.
   */
  readonly onRefused?: (refusal: QuotaRefusal) => void | Promise<void>
  /** The clock, injected so a spec can assert a hold's expiry score. */
  readonly now?: () => number
}
