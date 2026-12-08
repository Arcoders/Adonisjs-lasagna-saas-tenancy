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
}
