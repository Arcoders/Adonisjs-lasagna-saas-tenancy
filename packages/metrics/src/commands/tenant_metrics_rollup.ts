import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import app from '@adonisjs/core/services/app'
import MetricsService from '../metrics_service.js'

/**
 * Recompute the per-tenant monthly rollup from `tenant_metrics`. Idempotent and safe to re-run,
 * because the statement overwrites rather than accumulating; pair it with `tenant:metrics:flush` on
 * a schedule, flushing daily and rolling up once the month closes.
 *
 * THE FROZEN DOCBLOCK NAMED ITS READER AND THERE IS NONE, which is the same correction
 * `src/models/tenant_metric_monthly.ts` carries: it said the `reporting` satellite reads the rollup
 * for whole-month windows under `config.reporting.rollups.enabled`, and there is no such package in
 * this repository, none among the seven `CARRY-MANIFEST.md` names, and no such config block in sol.
 * What the rollup is FOR survives that deletion: one row per tenant and month in a table some
 * thirty times smaller than the daily base, which is what makes a whole-month read cheap for
 * whoever comes to read it.
 *
 * AND IT RUNS ONE TENANT AT A TIME, which a reader of the frozen body would not expect. The
 * discovery read is a platform session, because a claim is opened FOR a tenant and the ids have to
 * exist first; each tenant's months are then recomputed inside that tenant's own claim, because
 * ISO-13's policy admits a row into the rollup only under the claim it belongs to.
 */
export default class TenantMetricsRollup extends BaseCommand {
  static readonly commandName = 'tenant:metrics:rollup'
  static readonly description =
    'Recompute the per-tenant monthly rollup of tenant_metrics (for fast whole-month reporting)'
  static readonly options: CommandOptions = { startApp: true }

  @flags.string({
    description: 'Start date (ISO YYYY-MM-DD). Default: the first recorded metric',
  })
  declare since?: string

  @flags.string({
    description: 'End date (ISO YYYY-MM-DD). Default: the end of the last completed month',
  })
  declare until?: string

  async run() {
    const service = await app.container.make(MetricsService)
    const outcome = await service.recomputeMonthlyRollup({ since: this.since, until: this.until })
    const windowLabel =
      this.since || this.until ? ` for ${this.since ?? '…'}…${this.until ?? '…'}` : ''
    this.logger.success(
      `Monthly rollup recomputed${windowLabel}: ${outcome.tenants} tenant(s), ` +
        `${outcome.statements} statement(s)`
    )

    // THE THREE WAYS OF HAVING WRITTEN NOTHING ARE REPORTED SEPARATELY, and that is what the
    // outcome exists for. An operator who runs this and sees no rows needs to know which one it
    // was: an id the registry has lost, a tenant whose metrics are all in the month still being
    // flushed, or a flush that has never run. One "skipped" number would be the absence conflated
    // with an answer that this whole design is named after.
    if (outcome.unknownTenants > 0) {
      this.logger.warning(
        `${outcome.unknownTenants} tenant id(s) in tenant_metrics are unknown to the registry, so ` +
          `their daily rows were not rolled up: a claim is opened for a tenant and not for a string.`
      )
    }
    if (outcome.noClosedMonth > 0) {
      this.logger.info(
        `${outcome.noClosedMonth} tenant(s) have daily rows only in the month still being flushed, ` +
          `which the rollup leaves alone until it closes.`
      )
    }
    if (outcome.tenants === 0 && outcome.unknownTenants === 0 && outcome.noClosedMonth === 0) {
      this.logger.info(
        'tenant_metrics holds no daily row at all, so there was nothing to roll up. Has ' +
          'tenant:metrics:flush ever run?'
      )
    }
  }
}
