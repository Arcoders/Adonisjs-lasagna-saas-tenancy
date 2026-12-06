import { isSafeIdentifier } from '@adonisjs-lasagna/sol/sdk'
import type { MetricCounterStore, MetricsServiceSeams } from './types.js'

/**
 * How long a counter lives once written, in seconds. Forty eight hours, which is two
 * periods, so a drain that runs once a day still finds yesterday's counter after a missed
 * run. The number is the frozen kernel's and it is kept because the drain that reads these
 * keys is the one being written against it.
 */
export const COUNTER_TTL_SECONDS = 172_800

/** The keyspace prefix host-defined metrics live under. */
export const CUSTOM_METRIC_PREFIX = 'custom_metrics'

/**
 * The UTC calendar day a counter is filed under. `toISOString` is UTC by definition, so the
 * period never moves with the server's zone, and the first ten characters are `yyyy-MM-dd`.
 */
export function periodOf(at: Date): string {
  return at.toISOString().slice(0, 10)
}

/**
 * The counter key, with the tenant id in a fixed positional slot.
 *
 * THE POSITION IS THE REASON THE TENANT ID IS GUARDED. A drain splits this key on `:` and
 * reads the tenant id out of slot 1, so a tenant id carrying a colon writes a counter that
 * a drain attributes to a DIFFERENT tenant, in a table whose rows are per tenant. That is a
 * cross-tenant write reachable from a metric name, which is why the check below drops
 * rather than escapes: an id that is not a safe identifier is a bug or an attack, and
 * neither should reach the keyspace.
 */
export function counterKey(tenantId: string, name: string, period: string): string {
  return `${CUSTOM_METRIC_PREFIX}:${tenantId}:${period}:${name}`
}

/**
 * A metric name is a safe identifier because it is BOTH a key segment and, in the reporting
 * satellite, an interpolated column-ish token in an aggregation query. Fail-loud: a bad name
 * is a programming error at the call site, and a silently dropped metric is a dashboard gap
 * nobody can trace back to the line that caused it.
 */
export function assertMetricName(name: string): void {
  if (!isSafeIdentifier(name)) {
    throw new Error(
      `Refusing to record a metric named ${JSON.stringify(name)}: a metric name must be a ` +
        `safe identifier, because it is used as a key segment and interpolated into an ` +
        `aggregation query.`
    )
  }
}

/**
 * A metric value is a finite integer. The counter is an integer increment, and a monetary
 * metric is carried in minor units (cents) so it never meets a float. `Number.isInteger` is
 * already false for `NaN` and both infinities, so finiteness needs no second clause.
 */
export function assertMetricValue(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error(
      `Refusing to record metric value ${JSON.stringify(value)}: expected a finite integer. ` +
        `Use integer minor units, cents for example, for a monetary metric.`
    )
  }
}

/**
 * The per-tenant metric sink.
 *
 * WHAT THIS IS, AND WHAT IT IS NOT, because the second half is the honest part. This is the
 * SINK: `emitMetric` writes a per-tenant counter that expires in forty eight hours. The
 * DRAIN is not here. The flush into `tenant_custom_metrics`, the monthly rollup, the three
 * models, the two ace commands, the middleware and the doctor's freshness check are the
 * fifteen remaining `departs` rows of `CARRY-MANIFEST.md` that name this package, and they
 * are wave 10's. Until they land, a counter written here expires unread by any first-party
 * reader, and the only way to see one is to look in the store. That is a weak mechanism and
 * it is said in those words rather than dressed up: what the sink buys today is that the
 * emitting call sites exist, are typed, and write a key the drain will be written against.
 *
 * The whole surface is `emitMetric`, which is what the measured demand is: eight of the nine
 * calls across the frozen consumers are `emitMetric`, the ninth is `metrics.list` in the
 * admin console, and the only consumer in this tree is the AI satellite, which emits and
 * never reads.
 */
export class MetricsService {
  readonly #store: MetricCounterStore
  readonly #now: () => Date
  readonly #onWarn: (message: string, error?: unknown) => void

  constructor(seams: MetricsServiceSeams) {
    this.#store = seams.store
    this.#now = seams.now ?? (() => new Date())
    this.#onWarn = seams.onWarn ?? ((message, error) => console.warn(`[metrics] ${message}`, error))
  }

  /**
   * Record a host-defined named metric, as in `emitMetric(tenantId, 'ai_tokens_in', 412)`.
   *
   * The two postures are deliberately different and each is the one its failure deserves.
   * The arguments are validated FAIL-LOUD, because a bad name or value is a defect in the
   * calling code and throwing names the line. The store write is FAIL-OPEN, because a
   * metric that can break the request it measures is worse than a metric that is missing,
   * and every caller in this tree emits best-effort off the reject path.
   */
  async emitMetric(tenantId: string, name: string, value: number = 1): Promise<void> {
    assertMetricName(name)
    assertMetricValue(value)

    if (!isSafeIdentifier(tenantId)) {
      this.#onWarn(
        `dropped metric "${name}": the tenant id is not a safe identifier, so it cannot be ` +
          `written into a positional key slot a drain attributes by position.`
      )
      return
    }

    const key = counterKey(tenantId, name, periodOf(this.#now()))
    try {
      await this.#store.increment(key, value, COUNTER_TTL_SECONDS)
    } catch (error) {
      this.#onWarn(`dropped metric "${name}" for tenant ${tenantId}: the store refused it.`, error)
    }
  }
}

/**
 * The default binding the frozen service declared, restored on 2026-12-06 for the same reason as
 * the one in `packages/compliance/src/compliance_report_service.ts`: the reimplementation dropped
 * it and the census could not say so, because rule 7 of
 * `scripts/check-satellite-carried-diff.mjs` filtered the name out of the frozen declarations.
 *
 * Two pending rows of wave 10 import this module by default, `src/commands/tenant_metrics_flush.ts`
 * and `src/commands/tenant_metrics_rollup.ts`. Neither can be carried on this line alone, and that
 * is worth knowing here rather than discovering twice: both call methods this service does not
 * have, `flush`, `flushCustomMetrics` and `recomputeMonthlyRollup`, whose paths are themselves
 * pending rows. The binding removes one obstacle of two.
 *
 * The barrel reaches this module with `export *`, which does not re-export a default, so no
 * published surface moves.
 */
export default MetricsService
