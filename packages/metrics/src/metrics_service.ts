import { isSafeIdentifier } from '@adonisjs-lasagna/sol/sdk'
import type {
  BuiltInMetric,
  FlushTenancy,
  MetricCounterDrain,
  MetricCounterStore,
  MetricsFleetRead,
  MetricsServiceSeams,
  RollupOutcome,
} from './types.js'

/**
 * How long a counter lives once written, in seconds. Forty eight hours, which is two
 * periods, so a drain that runs once a day still finds yesterday's counter after a missed
 * run. The number is the frozen kernel's and it is kept because the drain that reads these
 * keys is the one being written against it.
 */
export const COUNTER_TTL_SECONDS = 172_800

/** The keyspace prefix host-defined metrics live under. */
export const CUSTOM_METRIC_PREFIX = 'custom_metrics'

/** The keyspace prefix the three built-in counters live under, which is the drain's `metrics:*`. */
export const BUILT_IN_METRIC_PREFIX = 'metrics'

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
 * The built-in counter's key, in the same four positional slots as {@link counterKey} and under
 * the other prefix.
 *
 * THE TWO BUILDERS ARE SEPARATE FUNCTIONS OVER THE SAME SHAPE ON PURPOSE. The slots are what both
 * drains parse by position, so the shape is shared and the argument above applies to this key
 * whole. What the PREFIX decides is which relation the counter ends up in:
 * `flushBuiltInCounters` scans `metrics:*` into `tenant_metrics`, whose columns are three counts,
 * and `flushCustomCounters` scans `custom_metrics:*` into `tenant_custom_metrics`, whose rows are
 * a name and a value. One builder taking the prefix as a parameter would put that decision at the
 * call site, where a wrong argument is a counter written into a keyspace whose drain writes a
 * different table.
 */
export function builtInKey(tenantId: string, name: BuiltInMetric, period: string): string {
  return `${BUILT_IN_METRIC_PREFIX}:${tenantId}:${period}:${name}`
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
 * SINK: `emitMetric` writes a per-tenant counter that expires in forty eight hours. **THE DRAIN
 * ARRIVED ON 2026-12-08 AND THIS PARAGRAPH SAID IT WAS NOT HERE**, which is the correction worth
 * leaving in place: `flush` and `flushCustomMetrics` below delegate to `src/flusher.ts`, the
 * `departs` row the user decided the write route for that day, so a counter written here is read
 * back by a first-party reader for the first time. **THE MONTHLY ROLLUP'S EXECUTOR ARRIVED THE SAME
 * WEEK AND THIS PARAGRAPH NAMED IT AS MISSING TWICE**, which is the correction to leave in place
 * rather than tidy away: `recomputeMonthlyRollup` below is the glue `src/rollup.ts` has described
 * since it landed, and it is the first path in this package whose two halves are different kinds of
 * access, a platform read to find the tenants and a claim per tenant to write their months. **AND
 * THE BUILT-IN COUNTERS' WRITER ARRIVED ON 2026-12-10, WHICH IS THE THIRD THING THIS PARAGRAPH HAS
 * NAMED AS MISSING AND THEN HAD TO TAKE BACK**: `emitBuiltIn` below writes the `metrics:*`
 * keyspace `flush` walks, so this package's sink and its drain now meet at both ends instead of
 * one.
 *
 * So the surface is `emitMetric`, `emitBuiltIn`, the two flushes and the rollup. The measured
 * demand is worth repeating because the two sinks do not have the same one: eight of the nine
 * calls across the frozen consumers are `emitMetric`, the ninth is `metrics.list` in the admin
 * console, and its only consumer in this tree is the AI satellite, which emits and never reads,
 * while the built-in sink has exactly one caller in the frozen tree and the same one here,
 * `src/middleware/track_metrics_middleware.ts`. The flushes and the rollup are the HOST's and the
 * two commands' caller, not a consumer this tree already has.
 */
export class MetricsService {
  readonly #store: MetricCounterStore
  readonly #now: () => Date
  readonly #onWarn: (message: string, error?: unknown) => void
  readonly #drain: MetricCounterDrain | undefined
  readonly #tenancy: FlushTenancy | undefined
  readonly #fleetRead: MetricsFleetRead | undefined

  constructor(seams: MetricsServiceSeams) {
    this.#store = seams.store
    this.#now = seams.now ?? (() => new Date())
    this.#onWarn = seams.onWarn ?? ((message, error) => console.warn(`[metrics] ${message}`, error))
    this.#drain = seams.drain
    this.#tenancy = seams.tenancy
    this.#fleetRead = seams.fleetRead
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

  /**
   * Record one of the three built-in counters, as in `emitBuiltIn(tenantId, 'requests')`.
   *
   * IT IS THE FIRST-PARTY WRITER OF THE KEYSPACE `flush` WALKS, and until it landed that keyspace
   * had a reader and nothing that wrote to it. Its one caller is
   * `src/middleware/track_metrics_middleware.ts`, which is also the only production caller the
   * frozen kernel's two built-in methods ever had, measured over the frozen tree: three call
   * sites in that middleware and the rest of the matches in its specs.
   *
   * THE NAME NEEDS NO VALIDATION WHERE `emitMetric`'s DOES, which is the whole reason this is a
   * second method rather than a third argument. {@link BuiltInMetric} is a closed vocabulary, so
   * a name the drain cannot map to a column has no representation here, and `assertMetricName`
   * would be a run-time check of something the compiler has already refused.
   *
   * The two postures are `emitMetric`'s and they are its for the same reasons. The value is
   * validated FAIL-LOUD, because a non-integer byte count is a defect at the call site that
   * throwing names. The tenant id is dropped FAIL-OPEN with a warning, because an id that is not
   * a safe identifier would go into a positional slot the drain attributes by position, and the
   * store write is fail-open because a counter that can break the request it measures is worse
   * than a counter that is missing.
   */
  async emitBuiltIn(tenantId: string, name: BuiltInMetric, amount: number = 1): Promise<void> {
    assertMetricValue(amount)

    if (!isSafeIdentifier(tenantId)) {
      this.#onWarn(
        `dropped the built-in counter "${name}": the tenant id is not a safe identifier, so it ` +
          `cannot be written into a positional key slot a drain attributes by position.`
      )
      return
    }

    const key = builtInKey(tenantId, name, periodOf(this.#now()))
    try {
      await this.#store.increment(key, amount, COUNTER_TTL_SECONDS)
    } catch (error) {
      this.#onWarn(
        `dropped the built-in counter "${name}" for tenant ${tenantId}: the store refused it.`,
        error
      )
    }
  }

  /**
   * Flush the built-in `metrics:*` counters for a period into `tenant_metrics`.
   *
   * IT REFUSES RATHER THAN RETURNING, which is the opposite posture to `emitMetric` above and is
   * the one each failure deserves. A missing counter is worse than a broken request on the emit
   * path, so that one is fail-open; a flush is a command's work, nothing is serving a user behind
   * it, and a flush that reports success over a process with no drain is exactly the absence
   * conflated with an answer that this whole design is named after. The message names which seam
   * is absent.
   */
  async flush(period?: string): Promise<void> {
    const { drain, tenancy } = this.#flushSeams('flush')
    const { flushBuiltInCounters } = await import('./flusher.js')
    await flushBuiltInCounters(drain, tenancy, period ?? periodOf(this.#now()))
  }

  /**
   * The same for the host-defined `custom_metrics:*` counters, into `tenant_custom_metrics`. Run
   * beside `flush()` by the `tenant:metrics:flush` command, which is a pending row of this wave.
   */
  async flushCustomMetrics(period?: string): Promise<void> {
    const { drain, tenancy } = this.#flushSeams('flushCustomMetrics')
    const { flushCustomCounters } = await import('./flusher.js')
    await flushCustomCounters(drain, tenancy, period ?? periodOf(this.#now()))
  }

  /**
   * Recompute the per-tenant monthly rollup of `tenant_metrics` into `tenant_metrics_monthly`, one
   * month bucket per statement so each statement's working set stays bounded, and one claim per
   * tenant because ISO-13's policy admits a row only under its own tenant's claim.
   *
   * Idempotent, so it is safe on a cron that fires twice: the statement overwrites rather than
   * accumulating. Omitted bounds run from each tenant's first metric through the last COMPLETED
   * month, which keeps a partial open month out of the rollup.
   *
   * IT RETURNS WHAT IT DID WHERE THE FROZEN METHOD RETURNED `void`, and that is the one deliberate
   * widening. Three of {@link RollupOutcome}'s four numbers are ways of having written nothing, and
   * a command that cannot tell them apart can only print "done" over a fleet whose flush has never
   * run.
   */
  async recomputeMonthlyRollup(
    options: { since?: string | undefined; until?: string | undefined } = {}
  ): Promise<RollupOutcome> {
    const { fleetRead, tenancy } = this.#rollupSeams()
    const { recomputeMonthlyRollupForFleet } = await import('./rollup_runner.js')
    return recomputeMonthlyRollupForFleet(fleetRead, tenancy, {
      ...options,
      asOf: periodOf(this.#now()),
    })
  }

  /**
   * The two seams a flush cannot do without, read together so the refusal names both and a caller
   * cannot get half of them.
   *
   * THE IMPORT OF THE FLUSHER IS LAZY AND THAT IS NOT LAZINESS. `src/flusher.ts` imports the two
   * models, which import sol's model base and therefore Lucid, so a static import here would put
   * that graph in the module body of the service every emitting caller loads on the request path.
   * The AI satellite imports this service to emit and nothing else.
   */
  #flushSeams(method: string): { drain: MetricCounterDrain; tenancy: FlushTenancy } {
    if (!this.#drain || !this.#tenancy) {
      throw new Error(
        `MetricsService.${method}() needs both the drain and the tenancy seam, and this service ` +
          `was built with ${this.#drain ? 'no tenancy' : this.#tenancy ? 'no drain' : 'neither'}. ` +
          `The provider wires both when @adonisjs/redis is installed, so a process reaching this ` +
          `either built the service itself or is running on the in-process fallback store, which ` +
          `keeps counters in one process and has no keyspace to walk.`
      )
    }
    return { drain: this.#drain, tenancy: this.#tenancy }
  }

  /**
   * The two seams the rollup cannot do without, refused on the same footing as the flush's and
   * SEPARATELY from them, which is the half worth stating.
   *
   * The rollup needs no counter store and no drain: it reads one database relation and writes
   * another, so a host that never installed `@adonisjs/redis` can roll up everything earlier
   * flushes wrote. Folding the two refusals into one would have made that host's rollup refuse for
   * want of a keyspace it does not read, which is a mechanism answering a question it was not
   * asked.
   */
  #rollupSeams(): { fleetRead: MetricsFleetRead; tenancy: FlushTenancy } {
    if (!this.#fleetRead || !this.#tenancy) {
      throw new Error(
        `MetricsService.recomputeMonthlyRollup() needs both the fleet read and the tenancy seam, ` +
          `and this service was built with ` +
          `${this.#fleetRead ? 'no tenancy' : this.#tenancy ? 'no fleet read' : 'neither'}. The ` +
          `provider wires both unconditionally, so a process reaching this built the service ` +
          `itself. The rollup asks which tenants have daily rows, which is one question about ` +
          `every tenant at once and therefore a platform session, and then writes each tenant's ` +
          `months inside that tenant's own claim.`
      )
    }
    return { fleetRead: this.#fleetRead, tenancy: this.#tenancy }
  }
}

/**
 * The default binding the frozen service declared, restored on 2026-12-06 for the same reason as
 * the one in `packages/compliance/src/compliance_report_service.ts`: the reimplementation dropped
 * it and the census could not say so, because rule 7 of
 * `scripts/check-satellite-carried-diff.mjs` filtered the name out of the frozen declarations.
 *
 * Two pending rows of wave 10 import this module by default, `src/commands/tenant_metrics_flush.ts`
 * and `src/commands/tenant_metrics_rollup.ts`. **THE SECOND OBSTACLE THIS PARAGRAPH NAMED IS GONE
 * AND A THIRD ONE IS NOT**: all three methods those bodies call now exist, `flush`,
 * `flushCustomMetrics` and `recomputeMonthlyRollup`, so what is left is that both frozen bodies say
 * `new MetricsService()` and this class takes seams, which the provider wires. A command asks the
 * container for it instead, the way the frozen compliance command already asked for its own
 * service.
 *
 * The barrel reaches this module with `export *`, which does not re-export a default, so no
 * published surface moves.
 */
export default MetricsService
