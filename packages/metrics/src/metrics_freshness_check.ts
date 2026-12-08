import { getConfig, runAsPlatform } from '@adonisjs-lasagna/sol'
import { mapDataAsOf, isStale, staleDays } from '@adonisjs-lasagna/sol/sdk'
import { DateTime } from 'luxon'
import type { DoctorCheck, DiagnosisIssue, DoctorInconclusive } from '@adonisjs-lasagna/sol/health'

const DEFAULT_THRESHOLD_DAYS = 2

/**
 * Opt-in check: warns when the backoffice `tenant_metrics` table has not been
 * flushed recently, i.e. the cross-tenant reports are running on stale data
 * (usually a `tenant:metrics:flush` cron that stopped). Deliberately NOT in
 * `builtInChecks`: a fresh install / test DB legitimately has no metrics yet and
 * would warn forever. Register it explicitly in your provider when you run the
 * metrics pipeline.
 *
 * IT READS INSIDE A PLATFORM SESSION SINCE 2026-12-08 AND THE FROZEN READ WOULD NOW ANSWER
 * `metrics_absent` ON EVERY HOST FOR EVER, which is the whole of this row and is worth the
 * paragraph because the defect is invisible. The frozen body asked the backoffice connection
 * for `MAX(period)` with no claim at all. Registering this package's four models on 2026-12-07
 * put `tenant_metrics` into ISO-05's protected set, so the relation now carries ISO-13's tenant
 * policy: a SELECT carrying no claim matches no row, `MAX` over no rows is null, `mapDataAsOf`
 * reports null, and the check announces that the table is empty on a host whose flush is
 * running perfectly. That is precisely the state the docblock above says this check exists to
 * find, reported for the wrong reason, on every host.
 *
 * So the read is a CROSS-TENANT read and says so: `runAsPlatform` with a `system` source and
 * the `shared-plane:read` grant, which is what `TenantMetric`'s `platformRead` declaration
 * admits, with a row in `packages/metrics/platform-sessions.ledger.json` carrying its reason.
 * A system source asks the host no question, so this works on a default host once the
 * migrations have run, and the designated-roles table ISO-13 reads is seeded by the migration
 * that creates it.
 *
 * AND AN UNREADABLE TABLE IS NOW `could-not-check` RATHER THAN AN `info` ISSUE. The frozen arm
 * returned a `DiagnosisIssue` whose severity made a failed read read as a note on a healthy
 * run, which is the absence conflated with an answer this design is named after. Wave 9 gave
 * the doctor the vocabulary for it, so the catch returns sol's `DoctorInconclusive` and the
 * reporter's own `Record` over `DOCTOR_OUTCOMES` is what says so to an operator.
 */
const metricsFreshnessCheck: DoctorCheck = {
  name: 'metrics_freshness',
  description: 'Warns when tenant_metrics has not been flushed within the freshness threshold.',

  async run(_ctx): Promise<DiagnosisIssue[] | DoctorInconclusive> {
    const cfg = getConfig()
    const threshold = DEFAULT_THRESHOLD_DAYS

    let asOf: string | null
    try {
      asOf = await runAsPlatform(
        { system: { entry: 'command', name: 'metrics-freshness' } },
        {
          grants: ['shared-plane:read'],
          reason:
            'The doctor reads the newest period in tenant_metrics across every tenant to say whether the flush is still running.',
        },
        (session) =>
          session.readTransaction(async (trx) => {
            // `tenant_metrics` is a fixed table of this package; the schema is the host's.
            const result = await trx.rawQuery(`SELECT MAX(period)::text AS as_of FROM ??.??`, [
              cfg.backofficeSchemaName,
              'tenant_metrics',
            ])
            return mapDataAsOf((result.rows as Array<{ as_of: unknown }>)?.[0])
          })
      )
    } catch (error: any) {
      return {
        outcome: 'could-not-check',
        why: `the platform read of tenant_metrics did not complete: ${error?.message ?? 'unknown'}`,
      }
    }

    const now = DateTime.utc().toFormat('yyyy-MM-dd')
    if (!isStale(asOf, now, threshold)) return []

    const aged = staleDays(asOf, now)
    return [
      {
        code: asOf ? 'metrics_stale' : 'metrics_absent',
        severity: 'warn',
        message: asOf
          ? `tenant_metrics last flushed ${asOf} (${aged}d ago; threshold ${threshold}d). Is tenant:metrics:flush running?`
          : 'tenant_metrics is empty. Has tenant:metrics:flush ever run?',
        meta: { asOf, thresholdDays: threshold, staleDays: aged },
      },
    ]
  },
}

/**
 * The named export MFT-07 forces beside the default, because the package barrel reaches this
 * module with `export *` and a star does not carry a default binding. The frozen tree published
 * this check the same way, as `export { default as metricsFreshnessCheck }` from
 * `src/services/doctor/checks/index.ts`, so the name a host registers has not moved.
 */
export { metricsFreshnessCheck }

export default metricsFreshnessCheck
