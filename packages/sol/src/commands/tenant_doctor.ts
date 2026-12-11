import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import app from '@adonisjs/core/services/app'
import DoctorService from '../health/doctor_service.js'
import type {
  DiagnosisSeverity,
  DoctorOutcome,
  DoctorRunResult,
  DoctorRunStatus,
} from '../health/types.js'
import { DOCTOR_OUTCOME_LABEL, HEALTH_STATUS_LABEL, HEALTH_STATUS_TONE } from '../health/types.js'
import type { AcknowledgementLine } from '../health/acknowledgement_report.js'
import { HEALTH_EXIT_CODE } from '../health/types.js'

const SEVERITY_COLOR: Record<DiagnosisSeverity, 'cyan' | 'yellow' | 'red'> = {
  info: 'cyan',
  warn: 'yellow',
  error: 'red',
}

const ANSI_CLEAR = '\x1b[2J\x1b[H'
// eslint-disable-next-line no-control-regex -- ANSI escape (\x1b) is required to strip terminal color codes
const ANSI_REGEX = /\x1b\[[0-9;]*m/g
const MIN_WATCH_INTERVAL_MS = 1000
const DEFAULT_WATCH_INTERVAL_MS = 5000

function stripAnsi(s: string): string {
  return s.replace(ANSI_REGEX, '')
}

export default class TenantDoctor extends BaseCommand {
  static readonly commandName = 'tenant:doctor'
  static readonly description =
    'Diagnose tenancy state — schema drift, migrations, circuits, queues, backups, stalled provisioning, failed tenants'
  static readonly options: CommandOptions = { startApp: true }

  @flags.array({
    alias: 't',
    flagName: 'tenant',
    description: 'Limit checks to one or more tenant IDs',
  })
  declare tenant?: string[]

  @flags.array({
    flagName: 'check',
    description: 'Run only the named check(s); pass --check=list to print available checks',
  })
  declare check?: string[]

  @flags.boolean({
    flagName: 'fix',
    default: false,
    description:
      'Apply auto-fix for fixable issues (circuit reset, mark stalled tenants as failed)',
  })
  declare fix: boolean

  @flags.boolean({
    flagName: 'interactive',
    alias: 'i',
    default: false,
    description: 'With --fix, confirm before fixing each check',
  })
  declare interactive: boolean

  @flags.boolean({
    flagName: 'reconcile-ledger',
    default: false,
    description:
      'Allow migration_drift to rewrite a relocated tenant’s adonis_schema row (zero DDL, ' +
      'fail-closed). Without it, a relocation is only previewed. Independent of --fix.',
  })
  declare reconcileLedger: boolean

  @flags.boolean({
    flagName: 'json',
    default: false,
    description: 'Emit a JSON report on stdout instead of the table',
  })
  declare json: boolean

  @flags.boolean({
    flagName: 'watch',
    alias: 'w',
    default: false,
    description: 'Re-run continuously and redraw a compact dashboard every --interval ms',
  })
  declare watch: boolean

  @flags.number({
    flagName: 'interval',
    description: `Refresh interval in ms when --watch is set (default ${DEFAULT_WATCH_INTERVAL_MS}, min ${MIN_WATCH_INTERVAL_MS})`,
  })
  declare interval?: number

  async run() {
    // `@flags.array` does not split on commas while this flag's help text promises it does, and this
    // command reads the field in four places under four different checks, so the list is normalised
    // ONCE at the only entry point rather than at each use. The guard is not defensive tidiness:
    // `exactOptionalPropertyTypes` refuses `string[] | undefined` for a `tenant?: string[]`
    // property, which is the compiler keeping "no flag given" and "an empty list" apart, and an
    // absent flag has to stay absent because every reader below branches on its presence.
    if (this.tenant !== undefined) {
      this.tenant = this.tenant
        .flatMap((id) => id.split(',').map((part) => part.trim()))
        .filter((id) => id.length > 0)
    }
    const doctor = await app.container.make(DoctorService)

    if (this.check?.includes('list')) {
      this.#printCheckList(doctor)
      return
    }

    if (this.watch) {
      await this.#runWatch(doctor)
      return
    }

    if (this.interactive && this.json) {
      this.logger.warning(
        '--interactive is ignored with --json (prompts cannot render to a JSON stream).'
      )
    }
    if (this.interactive && !this.fix) {
      this.logger.warning('--interactive has no effect without --fix.')
    }

    if (this.interactive && this.fix && !this.json) {
      await this.#runInteractive(doctor)
      return
    }

    const result = await doctor.run({
      tenants: this.tenant,
      checks: this.check,
      fix: this.fix,
      reconcileLedger: this.reconcileLedger,
      // A human typed this and is waiting for it, which is the whole difference
      // between here and `GET /health/report`. See DoctorRunOptions.
      allowNetworkProbes: true,
    })

    if (this.json) {
      this.logger.log(JSON.stringify(result, null, 2))
      // HLT-03: one derivation, two consumers. The number was `totals.error > 0 ? 1 : 0` at five
      // sites in this file and two in `plugin_doctor.ts`, none of which read the status the run had
      // just computed, so a run that concluded `degraded` and a command that exited 1 agreed by
      // coincidence. `unconfigured` is why it matters now: a run that executed nothing used to
      // answer `ok` and exit 0.
      this.exitCode = HEALTH_EXIT_CODE[result.status]
      return
    }

    this.#renderReports(result)
    this.exitCode = HEALTH_EXIT_CODE[result.status]
  }

  async #runWatch(doctor: DoctorService) {
    if (this.fix) {
      this.logger.warning('--fix is ignored in --watch mode (no auto-fixes inside a polling loop).')
    }
    if (this.reconcileLedger) {
      this.logger.warning(
        '--reconcile-ledger is ignored in --watch mode (no ledger writes in a loop).'
      )
    }
    if (this.interactive) {
      this.logger.warning('--interactive is ignored in --watch mode.')
    }
    if (this.json) {
      this.logger.warning('--json is ignored in --watch mode.')
    }

    const intervalMs = Math.max(MIN_WATCH_INTERVAL_MS, this.interval ?? DEFAULT_WATCH_INTERVAL_MS)

    let stop = false
    const onSigint = () => {
      stop = true
    }
    process.on('SIGINT', onSigint)

    try {
      while (!stop) {
        const start = Date.now()
        const result = await doctor.run({
          tenants: this.tenant,
          checks: this.check,
          fix: false,
          // Deliberately NOT granted here. `--watch` is a loop on an interval, which
          // is the same repeated-polling shape the flag exists to keep away from a
          // third party; a probe every tick is an amplifier with a human in front of
          // it rather than a monitoring system. A network check says out loud that it
          // did not probe, so the omission is visible in the watch render rather than
          // looking like a clean result.
        })
        if (stop) break
        const totalMs = Date.now() - start
        this.#renderWatch(result, intervalMs, totalMs)

        const remaining = intervalMs - totalMs
        if (remaining > 0) await this.#sleep(remaining, () => stop)
      }
    } finally {
      process.off('SIGINT', onSigint)
      process.stdout.write('\n')
      this.logger.info('Stopped watch mode.')
    }
  }

  /**
   * --fix --interactive: diagnose once with no fixes, show the report, then ask
   * before fixing each check that has fixable issues. Confirmed checks are
   * re-run with fix:true via the doctor's name filter (the check API applies
   * fixes during its own run, so per-check is the granularity we can offer
   * without changing the DoctorCheck contract). The exit code reflects errors
   * left across every check: unconfirmed ones from the diagnosis pass plus
   * whatever remains in the checks we re-ran.
   */
  async #runInteractive(doctor: DoctorService) {
    const detect = await doctor.run({
      tenants: this.tenant,
      checks: this.check,
      fix: false,
      allowNetworkProbes: true,
    })
    this.#renderReports(detect)

    const fixable = detect.reports.filter((r) => r.issues.some((i) => i.fixable))
    if (fixable.length === 0) {
      this.logger.info('Nothing fixable.')
      this.exitCode = HEALTH_EXIT_CODE[detect.status]
      return
    }

    const confirmed: string[] = []
    for (const report of fixable) {
      const n = report.issues.filter((i) => i.fixable).length
      const ok = await this.prompt.confirm(`Fix ${n} fixable issue(s) in "${report.check}"?`)
      if (ok) confirmed.push(report.check)
    }

    if (confirmed.length === 0) {
      this.logger.info('No fixes applied.')
      this.exitCode = HEALTH_EXIT_CODE[detect.status]
      return
    }

    this.logger.log('')
    const result = await doctor.run({
      tenants: this.tenant,
      checks: confirmed,
      fix: true,
      reconcileLedger: this.reconcileLedger,
      allowNetworkProbes: true,
    })
    this.#renderReports(result)

    // Final error count: checks we did NOT re-run keep their diagnosis-pass
    // errors; re-run checks contribute their post-fix errors.
    const confirmedSet = new Set(confirmed)
    const unconfirmedErrors = detect.reports
      .filter((r) => !confirmedSet.has(r.check))
      .reduce((sum, r) => sum + r.issues.filter((i) => i.severity === 'error').length, 0)
    // THE ONE SITE WHOSE PREDICATE IS NOT A RUN'S STATUS, and it reads the table anyway. What it
    // measures is the RESIDUAL after fixes were applied, errors from checks nobody confirmed plus
    // whatever the re-run still found, which is a fact about this command's own pass rather than
    // about either run's verdict. So the predicate stays here, where a reader can see what it
    // counts, and the mapping from a verdict to an exit code comes from the one place that owns it.
    this.exitCode =
      HEALTH_EXIT_CODE[unconfirmedErrors + result.totals.error > 0 ? 'degraded' : 'ok']
  }

  #sleep(ms: number, isCancelled: () => boolean): Promise<void> {
    return new Promise((resolve) => {
      const start = Date.now()
      const tick = () => {
        if (isCancelled() || Date.now() - start >= ms) return resolve()
        setTimeout(tick, Math.min(100, ms - (Date.now() - start)))
      }
      tick()
    })
  }

  #renderWatch(result: DoctorRunResult, intervalMs: number, runMs: number) {
    process.stdout.write(ANSI_CLEAR)

    const now = new Date().toISOString().replace('T', ' ').replace(/\..+/, '')
    const { totals } = result
    const headline =
      `${this.colors.bold('tenant:doctor --watch')}  ` +
      this.colors.dim(`${now}  ·  every ${intervalMs}ms  ·  Ctrl+C to exit`)
    this.logger.log(headline)
    this.logger.log(this.colors.dim(`Last run took ${runMs}ms — ${result.reports.length} check(s)`))
    this.logger.log('')

    const rows: Array<[string, string, string, string, string]> = []
    for (const report of result.reports) {
      if (report.error) {
        rows.push([
          this.colors.red('THROW'),
          report.check,
          '—',
          `${report.durationMs}ms`,
          report.error,
        ])
        continue
      }

      if (report.issues.length === 0) {
        rows.push([this.colors.green('OK'), report.check, '0', `${report.durationMs}ms`, ''])
        continue
      }

      const errors = report.issues.filter((i) => i.severity === 'error').length
      const warns = report.issues.filter((i) => i.severity === 'warn').length
      const infos = report.issues.filter((i) => i.severity === 'info').length

      const tag =
        errors > 0
          ? this.colors.red('FAIL')
          : warns > 0
            ? this.colors.yellow('WARN')
            : this.colors.cyan('INFO')

      const counts =
        [
          errors > 0 ? this.colors.red(`${errors}E`) : '',
          warns > 0 ? this.colors.yellow(`${warns}W`) : '',
          infos > 0 ? this.colors.cyan(`${infos}I`) : '',
        ]
          .filter(Boolean)
          .join(' ') || '0'

      const firstIssue = report.issues[0]!
      const idTag = firstIssue.tenantId ? `${firstIssue.tenantId.slice(0, 8)}… ` : ''
      const sample = `${idTag}${firstIssue.message}`.slice(0, 80)

      rows.push([tag, report.check, counts, `${report.durationMs}ms`, sample])
    }

    const widths: [number, number, number, number] = [
      Math.max(...rows.map((r) => stripAnsi(r[0]).length), 6),
      Math.max(...rows.map((r) => r[1].length), 12),
      Math.max(...rows.map((r) => stripAnsi(r[2]).length), 6),
      Math.max(...rows.map((r) => r[3].length), 6),
    ]
    for (const r of rows) {
      const c0 = r[0] + ' '.repeat(Math.max(0, widths[0] - stripAnsi(r[0]).length))
      const c1 = r[1].padEnd(widths[1])
      const c2 = r[2] + ' '.repeat(Math.max(0, widths[2] - stripAnsi(r[2]).length))
      const c3 = r[3].padEnd(widths[3])
      this.logger.log(
        `  ${c0}  ${this.colors.bold(c1)}  ${c2}  ${this.colors.dim(c3)}  ${this.colors.dim(r[4])}`
      )
    }

    this.logger.log('')
    this.logger.log(
      this.colors.bold('Totals  ') +
        `info: ${totals.info}  ` +
        this.colors.yellow(`warn: ${totals.warn}`) +
        '  ' +
        this.colors.red(`error: ${totals.error}`) +
        '  ' +
        this.colors.dim(`fixable: ${totals.fixable}`) +
        // THE LINE THAT MAKES NINE UNCHECKED THINGS VISIBLE, which is HLT-02's fail posture in the
        // place an operator reads: "a doctor run that could not check nine things does not look
        // like a clean bill". Before this the count did not exist, so a run where every check threw
        // printed a Totals line of zeroes.
        (totals.couldNotCheck > 0
          ? '  ' + this.colors.red(`could not check: ${totals.couldNotCheck}`)
          : '') +
        (totals.notApplicable > 0
          ? '  ' + this.colors.dim(`not applicable: ${totals.notApplicable}`)
          : '')
    )
  }

  #printCheckList(doctor: DoctorService) {
    const table = this.ui.table()
    table.head(['Name', 'Description'])
    for (const c of doctor.list()) table.row([c.name, c.description])
    table.render()
  }

  #renderReports(result: {
    reports: any[]
    totals: any
    status?: DoctorRunStatus
    // HLT-04's two reporting-only members, OPTIONAL here and required on `DoctorRunResult`. The
    // difference is deliberate: this renderer is also called with the plugin doctor's narrower
    // result, which has no registry to subtract and no config to read, so requiring them would
    // force that caller to invent two empty fields.
    neverRan?: string[]
    acknowledgements?: AcknowledgementLine[]
  }) {
    const { reports, totals } = result
    if (reports.length === 0) {
      this.logger.info('No checks registered.')
      return
    }

    for (const report of reports) {
      this.logger.log('')
      this.logger.log(
        this.colors.bold(`▸ ${report.check}`) + this.colors.dim(`  (${report.durationMs}ms)`)
      )

      // HLT-02. The outcome is a field now, so what a reader is told comes from the one
      // `Record` over the vocabulary rather than from an `if` per state: an outcome added to the
      // array does not compile until somebody decides what this line says, and the arm that gets
      // forgotten in an `if` chain is the one that prints nothing, which reads as a pass.
      if (report.outcome !== 'ran') {
        const label = DOCTOR_OUTCOME_LABEL[report.outcome as DoctorOutcome]
        const colour = report.outcome === 'could-not-check' ? this.colors.red : this.colors.yellow
        this.logger.log(
          '  ' + colour(`${label}: ${report.why ?? report.error ?? 'no reason given'}`)
        )
        continue
      }

      if (report.issues.length === 0) {
        this.logger.log('  ' + this.colors.green('OK'))
        continue
      }

      for (const issue of report.issues) {
        const tag = this.colors[SEVERITY_COLOR[issue.severity as DiagnosisSeverity]](
          `[${issue.severity.toUpperCase()}]`
        )
        const fixed =
          issue.meta && (issue.meta as any).fixed === true
            ? ' ' + this.colors.green('(fixed)')
            : issue.fixable
              ? ' ' + this.colors.dim('(fixable; pass --fix)')
              : ''
        const idTag = issue.tenantId ? this.colors.dim(` ${issue.tenantId}`) : ''
        this.logger.log(`  ${tag}${idTag} ${issue.message}${fixed}`)
      }
    }

    this.logger.log('')
    const summary =
      `info: ${totals.info}  ` +
      `${this.colors.yellow(`warn: ${totals.warn}`)}  ` +
      `${this.colors.red(`error: ${totals.error}`)}  ` +
      `fixable: ${totals.fixable}`
    this.logger.log(this.colors.bold('Summary  ') + summary)

    if (result.status) {
      // The verdict, mirroring /readyz and the health report: FAIL only on a platform-scoped
      // error; a lone tenant error is DEGRADED (the platform is fine); `unconfigured` when nothing
      // ran.
      //
      // IT WAS A CHAIN OF `===` AND THAT CHAIN WAS WRONG, found in passing on 2026-12-05 while
      // HLT-04 landed. `status === 'fail' ? FAIL : status === 'degraded' ? DEGRADED : OK` let
      // `unconfigured` fall through to a green OK, on the very run whose exit code HLT-03 had just
      // made 1, so this line disagreed with the number the same command returned. Both words now
      // come off total `Record`s, which is a compile error for a status with no row.
      const tone = HEALTH_STATUS_TONE[result.status]
      const word = HEALTH_STATUS_LABEL[result.status]
      const verdict =
        tone === 'red'
          ? this.colors.red(word)
          : tone === 'yellow'
            ? this.colors.yellow(word)
            : this.colors.green(word)
      const split =
        totals.platformError !== undefined
          ? this.colors.dim(
              `  (${totals.platformError} platform · ${totals.tenantError} tenant error(s))`
            )
          : ''
      this.logger.log(this.colors.bold('Verdict  ') + verdict + split)
    }

    // HLT-04, the never-run lines. A report listing only what ran reads identically to a report of
    // a complete pass, which is the assumption this invariant replaces: that a registered check is
    // a running check. `--check=` produces this state on every targeted run.
    const neverRan: string[] = result.neverRan ?? []
    if (neverRan.length > 0) {
      this.logger.log('')
      this.logger.log(
        this.colors.bold('Not run  ') +
          this.colors.yellow(`${neverRan.length} registered check(s) did not execute`)
      )
      for (const name of neverRan) {
        this.logger.log('  ' + this.colors.dim(`never ran: ${name}`))
      }
    }

    // HLT-04's acknowledgement lines. These are NOT checks in HLT-02's sense and carry no pass:
    // they report a posture the host chose. The reason they belong on a report an operator reads
    // is that a waiver set during an incident outlives the incident, and nothing else on a running
    // host says it is still set.
    const acknowledgements: AcknowledgementLine[] = result.acknowledgements ?? []
    if (acknowledgements.length > 0) {
      this.logger.log('')
      this.logger.log(
        this.colors.bold('Waived   ') +
          this.colors.yellow(`${acknowledgements.length} acknowledgement flag(s) set`)
      )
      for (const line of acknowledgements) {
        const where = line.level === 'isolation' ? `isolation.${line.flag}` : line.flag
        this.logger.log('  ' + this.colors.yellow(where))
        this.logger.log('    ' + this.colors.dim(line.waives))
      }
    }

    if (!this.fix && totals.fixable > 0) {
      this.logger.log(this.colors.dim(`Re-run with --fix to apply auto-fixes.`))
    }
  }
}
