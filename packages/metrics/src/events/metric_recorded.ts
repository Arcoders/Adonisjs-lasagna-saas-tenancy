import { BaseEvent } from '@adonisjs/core/events'

/**
 * Shape of the data carried by the `MetricRecorded` event when a custom named
 * metric is recorded. It identifies the tenant, the host-defined metric name as
 * a safe identifier, the integer value for this emit, and the UTC daily period
 * bucket (YYYY-MM-DD) the value was accumulated into.
 */
export interface MetricRecordedPayload {
  tenantId: string
  /** The host-defined metric name (safe identifier). */
  name: string
  /** The integer amount recorded for this emit. */
  value: number
  /** The period bucket the value was recorded into (YYYY-MM-DD, UTC). */
  period: string
}

/**
 * The event a drain dispatches once a custom named metric is recorded, which host code and other
 * satellites subscribe to with `emitter.on(MetricRecorded, handler)` in order to mirror a value
 * into another store or to raise an alert. Emission is best-effort wherever it happens: a throwing
 * listener never breaks the caller.
 *
 * NOTHING IN THIS TREE DISPATCHES IT, AND THAT IS WHY THE FROZEN SENTENCE HAD TO GO. The kernel's
 * version of this docblock said the event was emitted by `MetricsService.emitMetric()`, and the
 * reimplementation of 2026-11-11 is the SINK: it writes a counter that expires in forty eight
 * hours and dispatches nothing, which its own docblock says in those words. The drain, which is
 * the flush command and the rollup, are rows this wave has not landed. A class carrying a sentence
 * about a dispatcher that does not exist is prose standing in for a control, which the opening
 * convention of `CLAUDE.md` refuses, so the claim is written as the debt it is. It is the shape
 * `events/tenant_anonymized.ts` already carries in the compliance satellite, written there on
 * 2026-11-11 for the same reason and about a command of this same wave.
 */
export default class MetricRecorded extends BaseEvent {
  constructor(readonly payload: MetricRecordedPayload) {
    super()
  }
}
