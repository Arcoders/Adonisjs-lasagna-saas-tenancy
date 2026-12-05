import type { TenantModelContract, TenantRepositoryContract } from '../types/contracts.js'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import type {
  DoctorCheck,
  DoctorContext,
  DoctorRunOptions,
  DoctorRunResult,
  DiagnosisReport,
  DiagnosisIssue,
  DiagnosisScope,
} from './types.js'
import type { HealthStatus } from './types.js'
import { DoctorCheckInconclusive, isDoctorInconclusive } from './types.js'
import { acknowledgementLines } from './acknowledgement_report.js'
import type { AcknowledgementLine } from './acknowledgement_report.js'

/**
 * The effective scope of an issue: an explicit `scope` wins; otherwise infer
 * `tenant` from a present `tenantId` and `platform` when there is none. This
 * keeps every existing check correct without edits (a tenant issue carries a
 * `tenantId`, an infra issue does not) while letting a check override when the
 * heuristic would be wrong.
 */
function effectiveScope(issue: DiagnosisIssue): DiagnosisScope {
  return issue.scope ?? (issue.tenantId ? 'tenant' : 'platform')
}

/**
 * Registry and runner for tenant diagnostic checks. Holds a named map of
 * DoctorCheck instances that callers register or unregister, then `run()`
 * fetches every tenant through keyset (cursor) pagination, applies any tenant
 * and check filters, executes each selected check against a shared context, and
 * aggregates the resulting issues into per-check reports plus severity totals
 * (info, warn, error, fixable). A check that throws is captured as a per-report
 * error rather than failing the whole run, and `fix` opts into attempted repairs.
 *
 * @see DoctorCheck
 * @see DoctorRunResult
 */
export default class DoctorService {
  readonly #checks = new Map<string, DoctorCheck>()

  register(check: DoctorCheck): this {
    this.#checks.set(check.name, check)
    return this
  }

  unregister(name: string): this {
    this.#checks.delete(name)
    return this
  }

  has(name: string): boolean {
    return this.#checks.has(name)
  }

  list(): DoctorCheck[] {
    return [...this.#checks.values()]
  }

  async run(
    options: DoctorRunOptions = {},
    repoOverride?: TenantRepositoryContract
  ): Promise<DoctorRunResult> {
    const repo = repoOverride ?? (await resolveTenantRepository())

    // Cursor-paginated (keyset) fetch instead of one unbounded `SELECT *`, so a
    // large tenant base does not spike memory or hold a giant result set open on
    // every doctor run. The checks still receive the full filtered list.
    const selectedTenantIds =
      options.tenants && options.tenants.length > 0 ? new Set(options.tenants) : null
    const tenants: TenantModelContract[] = []
    await repo.each(
      (t) => {
        if (!selectedTenantIds || selectedTenantIds.has(t.id)) tenants.push(t)
      },
      { includeDeleted: true }
    )

    const selectedNames =
      options.checks && options.checks.length > 0 ? new Set(options.checks) : null

    // `checks` is an ALLOW-list, and a name that matches nothing used to select
    // nothing and report `ok`: zero checks run, zero errors counted, exit 0. That is
    // the false-green shape this codebase spends its guards on, and it is worst
    // exactly where it is most likely, a CI gate whose check name went stale after a
    // rename. So an unknown name is loud. `--check=list` never reaches here; the
    // command answers it before the run.
    if (selectedNames) {
      const registered = new Set([...this.#checks.values()].map((c) => c.name))
      const unknown = [...selectedNames].filter((name) => !registered.has(name))
      if (unknown.length > 0) {
        throw new Error(
          `doctor: no registered check named ${unknown.map((n) => `"${n}"`).join(', ')}. ` +
            `Registered: ${[...registered].sort().join(', ') || '(none)'}.`
        )
      }
    }

    const checks = [...this.#checks.values()].filter(
      (c) => !selectedNames || selectedNames.has(c.name)
    )

    // `--reconcile-ledger` is a SEPARATE, surgical escalation from `--fix`: it gates only
    // the migration-drift check's zero-DDL ledger rewrite, so passing it alone reconciles
    // relocations WITHOUT triggering heals or other checks' status fixes. `--fix` still
    // gates every other repair (and heals behind-head migrations).
    const ctx: DoctorContext = {
      tenants,
      repo,
      attemptFix: options.fix === true,
      reconcileLedger: options.reconcileLedger === true,
      // `=== true` rather than a truthy read, so a caller that omits it (the admin
      // `/health/report` handler, a check's own unit test) gets the safe answer
      // rather than the convenient one. See DoctorRunOptions.allowNetworkProbes.
      allowNetworkProbes: options.allowNetworkProbes === true,
    }

    const reports: DiagnosisReport[] = []
    const totals = {
      info: 0,
      warn: 0,
      error: 0,
      fixable: 0,
      platformError: 0,
      tenantError: 0,
      couldNotCheck: 0,
      notApplicable: 0,
    }

    for (const check of checks) {
      const start = Date.now()
      const report: DiagnosisReport = {
        check: check.name,
        description: check.description,
        durationMs: 0,
        issues: [],
        // `ran` until something says otherwise, which is the only default that cannot lie: a check
        // that completes HAS run, and every other outcome is set from a throw below.
        outcome: 'ran',
      }

      try {
        const returned = await check.run(ctx)
        // THE NORMALISATION CHOKE, which is what makes HLT-02's two routes payable. A check either
        // returns a `DoctorInconclusive` or throws `DoctorCheckInconclusive`, and both land in the
        // same `outcome` field here, which is the only place either is read. Nothing downstream can
        // tell which route a check took, so the second route costs a reader nothing.
        if (isDoctorInconclusive(returned)) {
          report.outcome = returned.outcome
          report.why = returned.why
          if (returned.outcome === 'could-not-check') totals.couldNotCheck++
          else totals.notApplicable++
          continue
        }
        const issues = returned
        report.issues = issues
        for (const issue of issues) {
          totals[issue.severity]++
          if (issue.fixable) totals.fixable++
          if (issue.severity === 'error') {
            if (effectiveScope(issue) === 'platform') totals.platformError++
            else totals.tenantError++
          }
        }
      } catch (error: any) {
        report.error = error?.message ?? 'check threw'
        // HLT-02. A throw used to set that string and nothing else: no issue was added, so the
        // totals did not move and a run in which EVERY check threw returned `ok` and exited 0. The
        // outcome is a field now and it feeds the verdict below.
        //
        // A check that threw `DoctorCheckInconclusive` said which state it is in and why; anything
        // else that escaped is `could-not-check` with the thrown message as the reason, because a
        // check that crashed did not look at its subject whatever it meant to do. Folding the two
        // into one would lose the difference between "there is nothing here to check" and "I could
        // not read what is here", which are the two an operator acts on differently.
        if (error instanceof DoctorCheckInconclusive) {
          report.outcome = error.outcome
          report.why = error.why
        } else {
          report.outcome = 'could-not-check'
          // `report.error` is optional on the type and `exactOptionalPropertyTypes` refuses the
          // assignment, which is the compiler being right rather than in the way: the reason is
          // REQUIRED on a non-`ran` outcome, so an absent message has to become a sentence here and
          // not an empty field a reader would have to interpret.
          report.why = report.error ?? 'the check threw with no message'
        }
        if (report.outcome === 'could-not-check') totals.couldNotCheck++
        else totals.notApplicable++
      } finally {
        report.durationMs = Date.now() - start
        reports.push(report)
      }
    }

    // The verdict, over the ONE vocabulary this surface has rather than a union of its own: a
    // platform error fails the whole run; a tenant error alone only degrades it; warnings and infos
    // leave it ok. That is what lets /admin/health/report answer 200-degraded for one tenant's
    // problem and reserve 503 for genuine infrastructure failure.
    //
    // AND `unconfigured` IS HERE FOR THE SAME REASON IT IS IN `readiness()`, which is HLT-01's
    // defect found a second time, on the surface whose own spec calls this shape false-green. With
    // no checks registered the ternary below answered `ok`: no platform error, no tenant error,
    // nothing to act on. A run that executed NOTHING is not a clean bill, and `--check=` naming a
    // filter that matches no registered check is the way an operator reaches it without touching
    // the registry at all.
    // AND A CHECK THAT COULD NOT LOOK KEEPS THE RUN OFF `ok`, which is HLT-02 reaching the
    // verdict. It degrades rather than failing, and the distinction is the one this surface already
    // makes: a platform error is a fact about the platform being broken, while a check that could
    // not read its subject is an absence of information, which is not the same claim and must not
    // borrow its severity. What it must not be is `ok`, because `ok` is the answer a monitoring
    // system stops reading.
    const status: HealthStatus =
      reports.length === 0
        ? 'unconfigured'
        : totals.platformError > 0
          ? 'fail'
          : totals.tenantError > 0 || totals.couldNotCheck > 0
            ? 'degraded'
            : 'ok'

    // HLT-04, the two reporting-only halves. `neverRan` is every registered check this pass did
    // NOT execute, which a `--check=` filter produces on every targeted run and which a report
    // listing only what ran cannot be distinguished from a complete pass. It is derived by
    // difference from the registry rather than tracked, because the doctor runs its whole
    // selection in one pass: a timestamp per check would carry no fact this subtraction does not.
    const executed = new Set(reports.map((r) => r.check))
    const neverRan = [...this.#checks.keys()].filter((name) => !executed.has(name))

    // And the acknowledgement lines. A read, not a check: it reports a posture the host CHOSE, so
    // it carries no pass and cannot fail a run. A failure to read the config is swallowed here on
    // purpose and that is the one place in this method where swallowing is right: the lines are a
    // decoration on a report whose checks have already run, and a doctor that refuses to print
    // because it could not list waivers is worse than one that prints the checks.
    let acknowledgements: AcknowledgementLine[] = []
    try {
      acknowledgements = acknowledgementLines()
    } catch {
      acknowledgements = []
    }

    return { reports, status, totals, neverRan, acknowledgements }
  }
}

export { DoctorService }
