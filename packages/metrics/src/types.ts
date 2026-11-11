/**
 * The vocabulary of the metrics sink. This module imports NOTHING, so it can be read by a
 * process that has not booted an AdonisJS app and by a spec that wants the shapes without
 * the service.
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
}
