import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { args } from '@adonisjs/core/ace'
import app from '@adonisjs/core/services/app'
import MetricsService from '../metrics_service.js'

export default class TenantMetricsFlush extends BaseCommand {
  static readonly commandName = 'tenant:metrics:flush'
  static readonly description = 'Flush Redis metric counters to the database for all tenants'
  static readonly options: CommandOptions = { startApp: true }

  @args.string({
    description: 'Period to flush (YYYY-MM-DD). Defaults to today (UTC)',
    required: false,
  })
  declare period?: string

  async run() {
    const service = await app.container.make(MetricsService)
    await service.flush(this.period)
    await service.flushCustomMetrics(this.period)
    await this.#announceFlushed()
    this.logger.success(`Metrics flushed${this.period ? ` for period ${this.period}` : ''}`)
  }

  /**
   * Announce the flush so a read-side cache can refresh. Best-effort: dispatched only after both
   * flushes succeed, and a throwing listener or an unbooted emitter must never fail the command.
   * Fired from the command rather than from `MetricsService.flush`, so it does not double-fire and
   * does not fire on standalone library use of `flush()`.
   *
   * THE FROZEN SENTENCE NAMED A SUBSCRIBER THAT DOES NOT EXIST, which is the correction
   * `src/events/metrics_flushed.ts` already carries at length: it offered "the reporting dashboard"
   * as the example, and there is no `reporting` package in this repository nor among the seven
   * `CARRY-MANIFEST.md` names. What this dispatch promises is an event a HOST may listen to, and
   * nothing in this tree listens to it today.
   */
  async #announceFlushed(): Promise<void> {
    try {
      const period = this.period ?? (await import('luxon')).DateTime.utc().toFormat('yyyy-MM-dd')
      const { default: MetricsFlushed } = await import('../events/metrics_flushed.js')
      await MetricsFlushed.dispatch({ period })
    } catch {
      // best-effort
    }
  }
}
