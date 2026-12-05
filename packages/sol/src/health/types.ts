import type { TenantModelContract, TenantRepositoryContract } from '../types/contracts.js'

/**
 * String-literal union classifying the seriousness of a doctor diagnosis issue, with three
 * ascending levels: informational notices, non-blocking warnings, and hard errors. It types
 * the `severity` field on each `DiagnosisIssue` and drives the per-level counters tallied in
 * a `DoctorRunResult` totals object.
 */
export type DiagnosisSeverity = 'info' | 'warn' | 'error'

/**
 * Whether an issue is confined to a single tenant or affects the whole platform.
 * This is what separates "one tenant needs attention" (the report stays reachable,
 * HTTP 200) from "the infrastructure is down" (HTTP 503): a `tenant`-scoped error
 * degrades, a `platform`-scoped error fails. When a check omits it, the doctor
 * infers `tenant` from a present `tenantId` and `platform` otherwise.
 */
export type DiagnosisScope = 'platform' | 'tenant'

/**
 * Describes a single problem surfaced by a doctor check during a diagnostic run.
 * Carries a stable machine-readable `code` for programmatic handling, a
 * `severity` of info, warn, or error, and a human-readable `message`. It
 * optionally records the `tenantId` the issue concerns, a `scope` (platform vs
 * tenant, driving the degraded-vs-down verdict), a `fixable` flag set when the
 * parent check can auto-repair it, and a `meta` map of extra structured detail
 * rendered in JSON output mode.
 */
export interface DiagnosisIssue {
  /** Stable code for programmatic handling, e.g. `schema_missing`. */
  code: string
  severity: DiagnosisSeverity
  /** Human-readable message. */
  message: string
  /** Tenant the issue is about, if applicable. */
  tenantId?: string | undefined
  /**
   * Whether this issue is tenant-confined or platform-wide. Drives the run's
   * tri-state verdict (a platform error fails the report; a tenant error only
   * degrades it). Optional: when omitted the doctor infers `tenant` if `tenantId`
   * is set, else `platform`.
   */
  scope?: DiagnosisScope | undefined
  /** True when the parent check declares it can auto-fix this issue. */
  fixable?: boolean
  /** Extra structured detail (rendered in --json mode). */
  meta?: Record<string, unknown>
}

/**
 * Shared run context handed to every doctor check's `run()` method during a diagnostic
 * pass. It carries the tenants in scope for the run (filtered by `--tenant` when provided),
 * the bound tenant repository the check can query, and the `attemptFix` flag that signals
 * whether the user requested `--fix` so each check can decide how to handle its issues.
 */
export interface DoctorContext {
  /** Tenants in scope for this run (filtered by --tenant if provided). */
  tenants: TenantModelContract[]
  repo: TenantRepositoryContract
  /** Whether the user requested --fix; checks decide what to do per issue. */
  attemptFix: boolean
  /**
   * Whether the user requested `--reconcile-ledger`: opt-in escalation that lets the
   * migration-drift check rewrite a relocated tenant's `adonis_schema` row (zero DDL,
   * via the VERIFY-THEN-COMMIT reconcile). Plain `--fix` only PREVIEWS a relocation and
   * never writes the ledger. Implies `attemptFix`. Optional (defaults to false when a
   * caller — e.g. a check unit test — omits it); the doctor service always sets it.
   */
  reconcileLedger?: boolean
  /**
   * Whether this run may make outbound network calls. See
   * {@link DoctorRunOptions.allowNetworkProbes}: off unless the run granted it, so a
   * check that forgets to look reads the safe answer rather than the convenient one.
   *
   * A check that dials MUST consult it and report that it did not probe, rather than
   * skipping in silence. A diagnosis that says nothing about an endpoint is
   * indistinguishable from one that found nothing wrong with it.
   */
  allowNetworkProbes?: boolean
}

/**
 * Contract for a single pluggable doctor diagnostic. Each check carries a stable
 * name that users can target via `--check=<name>`, a short description for help
 * listings, and a `run` method that receives a DoctorContext and returns the
 * diagnosis issues it found, either synchronously or as a promise.
 */
export interface DoctorCheck {
  /** Stable name; user-targetable via `--check=<name>`. */
  readonly name: string
  /** Short description shown in `--help` style listings. */
  readonly description: string
  run(ctx: DoctorContext): Promise<DiagnosisIssue[]> | DiagnosisIssue[]
}

/**
 * Captures the result of running a single doctor check during a diagnosis pass.
 * It records the check's stable name and description, the wall-clock duration in
 * milliseconds, the list of issues the check produced, and an optional error string
 * set when the check itself threw rather than completing normally. A run aggregates
 * one of these per check into a DoctorRunResult.
 */
export interface DiagnosisReport {
  check: string
  description: string
  durationMs: number
  issues: DiagnosisIssue[]
  error?: string
}

/**
 * Options bag passed to the doctor service's `run` method that narrows and configures a diagnostic pass.
 * The optional `tenants` field restricts the run to the listed tenant ids, `checks` limits execution to the
 * named diagnostic checks, and `fix` toggles auto-fix mode so checks attempt to repair the issues they find.
 * All fields are optional, and omitting them runs every registered check across every tenant in report-only mode.
 */
export interface DoctorRunOptions {
  tenants?: string[] | undefined
  checks?: string[] | undefined
  fix?: boolean
  /**
   * Opt-in `--reconcile-ledger`: allow the migration-drift check to rewrite a relocated
   * tenant's ledger row (zero DDL). Implies `fix`. Off by default so plain `--fix` never
   * writes the ledger, only previews a relocation.
   */
  reconcileLedger?: boolean
  /**
   * Whether this run may make OUTBOUND network calls on behalf of a check.
   *
   * Off by default, and the default is the point. The check registry is not only a
   * CLI: `GET /health/report` on the admin surface runs every registered check on
   * every request, so a check that dials a third party turns one poll from a
   * monitoring system into one call per provider per poll, forever, with no
   * breaker in front of it. A satellite author cannot see that from inside their
   * own check, and the first one to reach for the network would not find out until
   * a vendor bill or a rate limit said so.
   *
   * So reaching the network is something a run GRANTS rather than something a
   * check decides. `tenant:doctor` grants it, because a human typed it and is
   * waiting — except under `--watch`, which is a loop on an interval and so is the
   * same repeated-polling shape this flag exists to keep away from a third party.
   * The admin HTTP surface never grants it.
   */
  allowNetworkProbes?: boolean
}

/**
 * What a health or diagnosis run concluded, as ONE closed vocabulary.
 *
 * ## HLT-01 AND HLT-03, AND THE SECOND MAPPING THEY DELETE IS NOT WHERE THE DOCUMENT SAID
 *
 * HLT-03's altitude is "a second, independent mapping from health to an outcome, which is how the
 * command and the probe came to disagree", and it names `health:check` as the command. **Measured
 * 2026-12-05: that command is a SUPPLY-CHAIN audit.** `lasagna:health-check` runs `npm audit` and
 * flags native addons and install scripts; it never reads `HealthService` at all, and the frozen
 * monorepo's copy is the same file. The inventory's claim about its exit code, which
 * `16-health-doctor.md` gap three carries as "read from the inventory, not re-observed", is about a
 * command whose name matched.
 *
 * The second mapping is real and it was in the DOCTOR. `DoctorRunStatus` was declared separately as
 * `'ok' | 'degraded' | 'fail'` with a docblock saying it mirrors `/readyz`, two vocabularies over
 * one axis with nothing holding them level, and SEVEN sites in `tenant_doctor.ts` and
 * `plugin_doctor.ts` derived an exit code from `totals.error > 0` without reading that status at
 * all. So the aggregate a run computed and the number an operator's CI read were two answers to one
 * question.
 *
 * ## `unconfigured` IS THE MEMBER, AND IT CLOSES THE SAME DEFECT IN TWO PLACES
 *
 * `HealthService.readiness()` had `total === 0 ||` in the branch that answers `ok`, so a process
 * that registered no checks, or whose registration failed at boot, served 200 from `/readyz` and a
 * load balancer routed traffic to it. **And the doctor had it too**: its aggregate reads
 * `platformError > 0 ? 'fail' : tenantError > 0 ? 'degraded' : 'ok'`, which answers `ok` over ZERO
 * checks, on the surface whose own spec calls that shape false-green and closed it once already.
 * One vocabulary with one honest member closes both.
 */
export const HEALTH_STATUSES = ['ok', 'degraded', 'unconfigured', 'fail'] as const

/** What a health or diagnosis run concluded, as the element type of {@link HEALTH_STATUSES}. */
export type HealthStatus = (typeof HEALTH_STATUSES)[number]

/**
 * The HTTP status the unauthenticated probe answers with, total over the vocabulary.
 *
 * A status added later is a compile error HERE rather than a silent 200, which is HLT-01's
 * mechanism. `degraded` stays 200 because one tenant's problem is not an unready pod, which is the
 * distinction `/admin/health/report` exists to make; `unconfigured` is 503 because an unconfigured
 * probe is the one state where the reassuring answer is produced by the ABSENCE of information
 * rather than by information, and removing the instance from rotation is the safe direction.
 *
 * The flag section 7's first decision recommends, `acknowledgeNoReadinessChecks`, is NOT here: that
 * decision is still the user's, so what landed is its recommended default and not its hatch.
 */
export const HEALTH_HTTP_STATUS: Record<HealthStatus, number> = {
  ok: 200,
  degraded: 200,
  unconfigured: 503,
  fail: 503,
}

/**
 * The process exit code a command answers with, total over the same vocabulary.
 *
 * ONE DERIVATION, TWO CONSUMERS, which is HLT-03's mechanism in four words. `degraded` is 1 because
 * that is what the seven hand-written ternaries already produced for a tenant-scoped error, so no
 * host's CI changes meaning; `unconfigured` is 1 because a run that measured nothing is not a pass,
 * which is HLT-03's statement.
 */
export const HEALTH_EXIT_CODE: Record<HealthStatus, number> = {
  ok: 0,
  degraded: 1,
  unconfigured: 1,
  fail: 1,
}

/**
 * The verdict of a whole doctor run, which is {@link HealthStatus} and no longer its own union.
 *
 * It used to be declared here as `'ok' | 'degraded' | 'fail'` under a docblock saying it mirrors
 * `/readyz`, and "mirrors" is the word that made it a second vocabulary: nothing held the two
 * level, and a member added to one was a member missing from the other. The name stays, because it
 * is what the golden publishes and what `tenant_doctor.ts` reads, and what it means now is the one
 * vocabulary above. It gains `unconfigured` with it, which is additive in form and is the whole
 * point: a doctor run over zero registered checks answered `ok`.
 */
export type DoctorRunStatus = HealthStatus

/**
 * Aggregated outcome returned by the doctor service after a diagnostic run completes. It holds
 * the per-check `DiagnosisReport` entries collected during the run alongside a `totals` tally that
 * counts how many issues were classified as info, warn, error, and how many are flagged fixable,
 * plus a scope split of the errors (`platformError`/`tenantError`) and the derived tri-state
 * `status`, giving callers and the CLI a single object to render or inspect.
 */
export interface DoctorRunResult {
  reports: DiagnosisReport[]
  /**
   * The run's tri-state verdict: `fail` if any platform-scoped error, else
   * `degraded` if any tenant-scoped error, else `ok`.
   */
  status: DoctorRunStatus
  totals: {
    info: number
    warn: number
    error: number
    fixable: number
    /** Error-severity issues scoped to the platform (drive `fail`). */
    platformError: number
    /** Error-severity issues scoped to a single tenant (drive `degraded`). */
    tenantError: number
  }
}
