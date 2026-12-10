import type { RowScopeBound, TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The vocabulary of the metrics sink and, since 2026-12-08, of its drain. This module imports
 * nothing AT RUN TIME, so it can be read by a process that has not booted an AdonisJS app and by a
 * spec that wants the shapes without the service. The two `import type` lines are erased by the
 * compiler, which is what keeps that true while letting a seam name a tenant and a row-scope
 * brand; a value import of either would end it.
 *
 * The counter store is a seam rather than a direct `@adonisjs/redis` touch because the
 * frozen kernel's metrics service imported the redis singleton in its module body, which
 * makes the module unimportable in a bare process. That is the class `EGR-06` repairs in
 * sol's wave 9, and the cheapest way not to inherit it was to not write it again.
 */

/**
 * The three counters the request path writes and the drain reads back, as a closed vocabulary.
 *
 * IT IS A TUPLE RATHER THAN THREE STRINGS AT THREE CALL SITES, and the reason is the one thing a
 * type can do for this keyspace. `flushBuiltInCounters` maps a counter name to a COLUMN of
 * `tenant_metrics` in a total three-arm branch, so a fourth name would be written by the sink,
 * read by the drain and then dropped on the floor between the `mget` and the row: a counter
 * nobody can see, which is the absence conflated with an answer that `01-diagnosis.md` counts 39
 * instances of, with the absence on the reading side. With the vocabulary closed, a fourth
 * built-in counter cannot be emitted until the drain can read it.
 *
 * WHAT HOLDS THE AGREEMENT IS A WITNESS AND NOT A TYPE, which is worth saying where the names
 * live. The drain's branch compares a key segment it parses by position against three string
 * literals of its own, so nothing compiles the two halves against each other, and deriving them
 * from this tuple would mean editing `src/flusher.ts`, a landed row whose body rule 1 of
 * `scripts/check-satellite-carried-diff.mjs` reverses to its frozen blob. So
 * `tests/@guarantees/behavior/unit/track_metrics_middleware.spec.ts` writes through the sink and
 * flushes through the drain, and the row it asserts is what ties the two.
 */
export const BUILT_IN_METRICS = ['requests', 'errors', 'bandwidth'] as const

/** One of the three names {@link BUILT_IN_METRICS} admits, and the sink takes no other. */
export type BuiltInMetric = (typeof BUILT_IN_METRICS)[number]

/**
 * The one write the sink performs: add `amount` to a counter and arm its expiry.
 *
 * Both halves are one operation on purpose. A crash between the increment and the expiry
 * leaves a counter with no TTL, which is a key that never leaves the keyspace, so a store
 * that can do them in one round trip should.
 */
export interface MetricCounterStore {
  increment(key: string, amount: number, ttlSeconds: number): Promise<void>
}

/**
 * The READ half of the store, which only the drain needs, and it is a second interface rather than
 * two more methods on the one above.
 *
 * The sink is on the request path and the drain is a command's: a host that only emits needs a
 * store that can `increment` and nothing else, and folding `scan` into {@link MetricCounterStore}
 * would make the in-process fallback owe a keyspace walk it has no reason to have. It is
 * `FlushRedis` from the frozen `src/services/metrics/flusher.ts`, moved here with its argument
 * intact: the seam is STRUCTURAL so that no module of this package imports
 * `@adonisjs/redis/services/main`, whose top level awaits `app.booted()` and would make its
 * importer unusable in a process with no app.
 */
export interface MetricCounterDrain {
  scan(cursor: string, ...args: Array<string | number>): Promise<[string, string[]]>
  mget(...keys: string[]): Promise<Array<string | null>>
}

/**
 * What the drain needs of sol in order to write a tenant's rows INSIDE that tenant's own claim,
 * which is the user's decision of 2026-12-08 about `src/services/metrics/flusher.ts`.
 *
 * WHY IT IS A SEAM AND NOT TWO CALLS IN THE FLUSHER. The two members are `tenancy.run` and
 * `withBackofficeRls`, both published by sol, and the flusher could call them directly. What that
 * would cost is the only unit test this row can have: the write path would need a registry, a
 * database and a booted app to assert that one tenant's rows go in under one claim. With the seam
 * the production wiring is the provider's four lines and the assertion is a fake's.
 *
 * AND THE ADMISSION SET IS THE WIRING'S DECISION, which is why `tenants` is a question and not a
 * list. A counter exists for whatever state its tenant is in, and sol's `OPERATIONAL_ADMITS` is
 * internal to the kernel, so the provider writes the set out and argues it there.
 */
export interface FlushTenancy {
  /**
   * The tenants the registry answers for, out of the ids read off the counter keys. An id this
   * drops is a counter nobody can write, because a claim is opened for a tenant and not for a
   * string.
   */
  tenants(ids: readonly string[]): Promise<readonly TenantModelContract[]>
  /**
   * Run `fn` inside that tenant's claim, with the shared plane's row-scope precondition
   * established, which is ISO-09's brand and the only thing a write to these relations is admitted
   * under.
   */
  write(
    tenant: TenantModelContract,
    fn: (bound: RowScopeBound<'backoffice'>) => Promise<void>
  ): Promise<void>
}

/**
 * The one cross-tenant READ the monthly rollup cannot do without, and it is a seam for the same
 * reason {@link FlushTenancy} is: what stands behind it is a platform session, so a spec that
 * could not fake it could not test the rollup at all.
 *
 * WHY THE ROLLUP NEEDS A FLEET READ WHEN THE FLUSH DOES NOT. The flush learns which tenants to
 * write from the counter KEYS, which it is already reading, so it never asks a question about the
 * fleet. The rollup's source is `tenant_metrics` itself, and under ISO-13's policy a claim sees one
 * tenant's rows: a tenant cannot be discovered from inside its own claim, because the claim is
 * opened FOR a tenant whose id you must already have. So the discovery is cross-tenant by
 * construction and the two halves of the run are different kinds of access, which is why the
 * provider wires this one through `runAsPlatform` with `shared-plane:read`, the grant
 * `TenantMetric.platformRead` declares, and the WRITE half through a claim per tenant.
 */
export interface MetricsFleetRead {
  /**
   * One row per tenant that has any daily metric, carrying the earliest period it has, which is
   * what the default recompute window starts from.
   *
   * The earliest period is read PER TENANT rather than for the fleet, and that is cheaper and not
   * merely different: a fleet-wide minimum would make every tenant's recompute start at the oldest
   * tenant's first metric, so a tenant onboarded last month would run a statement per month since
   * the fleet began, each one writing nothing. The rows those statements would produce are the same
   * rows, because the aggregate groups by tenant and a month with no daily row yields none.
   */
  earliestPeriodByTenant(): Promise<ReadonlyArray<{ tenantId: string; minPeriod: string }>>
}

/**
 * What a rollup run did, in four numbers that do not collapse into each other.
 *
 * THE FOUR ARE SEPARATE BECAUSE THREE OF THEM ARE WAYS OF WRITING NOTHING, and folding them into
 * one "tenants skipped" is the absence-as-a-value shape `01-diagnosis.md` counts 39 instances of in
 * the old core. An operator who runs the rollup and sees nothing written needs to know which of the
 * three it was: an id the registry no longer answers for is a data problem, a tenant whose only
 * metrics are in the still-open month is the design working as intended, and zero of everything is
 * a flush that has never run.
 */
export interface RollupOutcome {
  /** Tenants whose rollup ran, which is one claim each. */
  readonly tenants: number
  /** Upsert statements run, which is one per month bucket per tenant. */
  readonly statements: number
  /**
   * Ids `tenant_metrics` carries that the registry does not answer for, so no claim can be opened
   * and their daily rows stay unrolled. The frozen statement wrote these rows anyway, under no
   * claim, where nothing could read them back.
   */
  readonly unknownTenants: number
  /**
   * Tenants with daily rows but no CLOSED month inside the window, which is every tenant whose
   * metrics are all in the month still being flushed. The open month is excluded on purpose, so
   * this number is the rule working rather than a failure.
   */
  readonly noClosedMonth: number
}

/**
 * What a `MetricsService` is constructed from. Every one of these is injected rather than
 * reached for, so a spec sees the whole surface the service touches.
 */
export interface MetricsServiceSeams {
  /** Where counters go. */
  readonly store: MetricCounterStore
  /**
   * The clock the period is derived from, as a UTC date. Injected because the period is
   * part of the key, so a spec that cannot fix the clock cannot assert the key.
   */
  readonly now?: () => Date
  /**
   * Where a fail-open degradation is announced. A dropped metric that announces nothing is
   * indistinguishable from a tenant that emitted none, which is the state an operator
   * investigating a gap in a dashboard is trying to tell apart.
   */
  readonly onWarn?: (message: string, error?: unknown) => void
  /**
   * Where counters are read back FROM, which is the drain's half and is absent on a process that
   * only emits. `flush` refuses rather than reporting a flush of nothing when it is absent, because
   * "there were no counters" and "nobody gave me a way to look" are the two answers
   * `01-diagnosis.md` counts 39 collapsed instances of in the old core.
   */
  readonly drain?: MetricCounterDrain
  /**
   * How the drain reaches one tenant's claim. Absent for the same reason as `drain` and refused the
   * same way: a flush with no claim to write under has nowhere to put a row that the engine will
   * accept.
   */
  readonly tenancy?: FlushTenancy
  /**
   * How the monthly rollup asks which tenants have daily rows at all. Absent on a process that only
   * emits, and `recomputeMonthlyRollup` refuses rather than reporting a rollup of nothing.
   *
   * IT IS WIRED ON A HOST WITH NO REDIS AND `drain` IS NOT, which is the one place these two seams
   * come apart. The rollup reads `tenant_metrics` and writes `tenant_metrics_monthly`: both are
   * database relations, so a host that never installed the optional peer can still roll up
   * everything earlier flushes wrote. Wiring the rollup only beside the counter store would have
   * made that host's rollup refuse for want of a seam it does not use.
   */
  readonly fleetRead?: MetricsFleetRead
}
