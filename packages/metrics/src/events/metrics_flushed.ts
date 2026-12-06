import { BaseEvent } from '@adonisjs/core/events'

/**
 * The data a `MetricsFlushed` event carries: the flushed period bucket as a UTC `YYYY-MM-DD`
 * string and, when the flush computed it, the count of distinct tenants written, so a read-side
 * listener can react to fresh data rather than re-deriving what was written.
 */
export interface MetricsFlushedPayload {
  /** The period bucket that was flushed (YYYY-MM-DD, UTC). */
  period: string
  /** Distinct tenants written in this flush, when the command computed it. */
  tenantCount?: number
}

/**
 * The event the `tenant:metrics:flush` command dispatches once BOTH the built-in and the custom
 * counters are written to the backoffice tables, which is what lets a read-side cache react to
 * fresh data. Best-effort: a throwing listener never fails the flush.
 *
 * NEITHER HALF OF THE FROZEN SENTENCE SURVIVED A MEASUREMENT, AND BOTH HALVES ARE ROWS RATHER THAN
 * DESIGN. `src/commands/tenant_metrics_flush.ts` is a pending `departs` row of this wave whose
 * frozen body calls `flush`, `flushCustomMetrics` and `recomputeMonthlyRollup` on a service that
 * answers none of the three, so the dispatcher lands with the drain and not before this class. And
 * the frozen docblock named a `reporting` satellite as the subscriber that clears its dashboard
 * cache: there is no such package in this repository and none among the seven that
 * `CARRY-MANIFEST.md` names, so a reader following that sentence was sent to a tree that does not
 * exist, which is the one thing `CLAUDE.md` opens by forbidding.
 */
export default class MetricsFlushed extends BaseEvent {
  constructor(readonly payload: MetricsFlushedPayload) {
    super()
  }
}
