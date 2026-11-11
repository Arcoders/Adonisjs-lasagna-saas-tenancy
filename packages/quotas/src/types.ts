import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * A placed hold against a tenant's budget, and the operator ceiling when one applies.
 *
 * ## THIS TYPE IS DECLARED IN THE WRONG PACKAGE, ON PURPOSE AND BY A RECORDED DECISION
 *
 * `03-abi.md` section 3 gives sol's `/metering` entry "the quota contract: the reservation
 * type, its parser, the rail interface, the failure vocabulary and the exception. No engine",
 * and `14-metering.md`'s MTR-01 makes the reservation a discriminated union with the inert case
 * as a member. `CROSSWALK.md` routes `QuotaReservation` to `/metering` accordingly, for six
 * type-only import sites in the AI satellite. None of that has landed: sol's `/metering`
 * publishes one thing today, `QuotaExceededException`, and the contract is wave 7's.
 *
 * `02-boundary.md` refuses this arrangement in writing, and the refusal is worth repeating
 * where the consequence lives: moving the contract out with the engine "makes `ai`, `billing`
 * and `conto` peer-depend on `@lasagna/quotas` in order to name `QuotaReservation`. A package
 * three satellites must install to interoperate is a second kernel, and it would be one nobody
 * designed."
 *
 * The user took the decision to land all three satellites now anyway, on 2026-11-11, with that
 * measurement in front of them. So THE DEBT IS DECLARED RATHER THAN DISGUISED, in
 * `contract-debt.json` beside this package, and `check-satellite-contract-debt.mjs` holds it:
 * the row is admitted only while sol's `/metering` golden does NOT declare this name, so the
 * day wave 7 publishes it, the run goes red and somebody has to delete this declaration and
 * re-point the readers. The debt cannot outlive its reason in silence, which is the one
 * property worth buying here.
 *
 * ## The shape itself
 *
 * It is a flat record and not yet MTR-01's union, because the AI's seams are written against
 * this shape and a union here would mean re-pointing them twice. An `id` of the empty string is
 * the INERT handle, returned when neither a per-tenant limit nor an operator ceiling applies,
 * and `settle` and `release` on it do nothing. That empty string is exactly the absence
 * conflated with a value that MTR-01 exists to remove, which is the second half of why this
 * declaration is debt rather than a design.
 */
export interface QuotaReservation {
  readonly id: string
  readonly tenantId: string
  readonly quota: string
  readonly day: string
  readonly worstCase: number
  readonly ttl: number
  readonly op: boolean
}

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
 * the host selects. `emitTracked` is left out with the `QuotaTracked` event it announces.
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
