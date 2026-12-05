import type { TenantModelContract, TenantRepositoryContract } from '../types/contracts.js'
import type { AcknowledgementLine } from './acknowledgement_report.js'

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
  /**
   * Exercise the subject and return what was found, or a {@link DoctorInconclusive} saying why it
   * could not be exercised. HLT-02.
   *
   * The inconclusive arm is a WIDENING, so a check that returns issues is unchanged. What it adds
   * is that both states a check can be in are named by the contract, and the alternative measured
   * on the shipped code is the one to remember: a check that threw set an `error` string nothing
   * aggregated, so a run in which every check failed reported `ok`.
   */
  run(
    ctx: DoctorContext
  ): Promise<DiagnosisIssue[] | DoctorInconclusive> | DiagnosisIssue[] | DoctorInconclusive
}

/**
 * What a doctor check DID, which is a different axis from what it found.
 *
 * ## HLT-02, AND THE DEFECT IS A FALSE GREEN THAT NO DOCUMENT NAMES
 *
 * **Observed 2026-12-05**: a run in which every registered check THREW reported
 * `status: 'ok'` with every total at zero. The per-check report carried the error string, so a
 * human reading the rendered output saw it, and the verdict the run returned and the exit code the
 * command answered both said the system was fine. A doctor that could not reach the database at all
 * said nothing was wrong with it. That is this document's own sentence about `could-not-check`,
 * "a doctor run that could not check nine things does not look like a clean bill", and it was true
 * of the shipped code in the worst direction.
 *
 * ## WHY THESE THREE AND NOT THE FOUR THE INVARIANT LISTS
 *
 * HLT-02's statement writes the union as `pass | fail | not-applicable | could-not-check`. `pass`
 * and `fail` are not members here, and the reason is that they are not facts about what the check
 * DID: a check reports a list of `DiagnosisIssue`, which can be empty, and whether that reads as a
 * pass or a failure is the severity and scope of what is in it, which is what the totals and the
 * run's status already derive. Folding them in would have given the reporter two places to decide
 * the same thing. What was MISSING is the other two, and they are missing in the same way: there
 * was no representation at all for "I did not look", so not looking was indistinguishable from
 * looking and finding nothing.
 *
 * ## A CHECK SAYS THIS BY RETURNING IT OR BY THROWING IT, and the divergence from the invariant's
 * ## own shape is recorded rather than hidden
 *
 * The invariant's mechanism is a RETURNED object union replacing `DiagnosisIssue[]` outright. That
 * is a BREAKING change to the `run` signature of every check, which is 22 modules in sol and 20
 * more in the AI satellite, and each of the latter would owe a declared carry edit: 42
 * implementations rewritten. What it would buy over this arrangement is nothing the type system can
 * see, because its stated inexpressibility, "pass is only constructible after exercising", is not
 * delivered by a returned `{ kind: 'pass' }` either. A check that read a config key constructs one
 * just as easily. **What actually delivers that half is already true in this tree and is worth
 * stating because it means the breaking change was never where the invariant's value was**:
 * {@link DoctorContext} hands a check `tenants`, `repo` and the two permission flags and NO config,
 * so the family the Altitude field names cannot form through this seam, and the one instance it
 * names by hand, `readOnlyConfigured`, was replaced by `12-plugins.md`'s PLT-03 in wave 5.
 *
 * So the return type is WIDENED rather than replaced, and both routes exist on purpose:
 *
 * - **Returning** a {@link DoctorInconclusive} is the route that makes the two states DISCOVERABLE.
 *   A check author reading `Promise<DiagnosisIssue[]>` had no way to learn that `not-applicable`
 *   exists, which is the one real thing a thrown-only design loses, and a state nobody can find is
 *   a state nobody reports. The widening is additive, so all 42 implementations still compile.
 * - **Throwing** {@link DoctorCheckInconclusive} is the route a check needs when it discovers four
 *   frames down a helper that it cannot look. Returning would mean threading the fact back up
 *   through every intermediate signature, which is how a check comes to swallow it instead.
 *
 * Two routes for one fact is the shape this bundle normally punishes, and what makes it payable is
 * that they NORMALISE AT ONE CHOKE: `doctor_service.ts` maps both into the same `outcome` field,
 * which is the only place either is read. Nothing downstream can tell which route a check took.
 */
export const DOCTOR_OUTCOMES = ['ran', 'not-applicable', 'could-not-check'] as const

/** What a check did, as the element type of {@link DOCTOR_OUTCOMES}. */
export type DoctorOutcome = (typeof DOCTOR_OUTCOMES)[number]

/**
 * How each outcome is announced, total over the vocabulary.
 *
 * HLT-02's Guard field in one declaration: "A `Record` over the closed kind array in the reporter".
 * An outcome added to the array does not compile until somebody decides what a reader is told about
 * it, which is the half a reporter cannot be trusted to remember: the arm that gets forgotten is
 * the one that prints nothing, and a check whose line is missing reads as a check that passed.
 *
 * `ran` carries an empty label on purpose. Its line is the issues the check found, which the
 * reporter already renders, and a label there would be a word on every clean line.
 */
export const DOCTOR_OUTCOME_LABEL: Record<DoctorOutcome, string> = {
  'ran': '',
  'not-applicable': 'not applicable here',
  'could-not-check': 'COULD NOT CHECK',
}

/**
 * RETURNED by a check that cannot report on its subject, in place of the issues it would have found.
 *
 * This is the half of HLT-02 that the signature carries, so the two states are discoverable from
 * the contract rather than from a docblock: a check author writing against
 * `Promise<DiagnosisIssue[] | DoctorInconclusive>` is told that not looking is a thing one reports.
 *
 * `why` is REQUIRED, which is the point: "I did not look" with no reason is the absence this
 * invariant exists to make unreportable. `outcome` excludes `ran` by construction, because a check
 * that ran returns its issues and has nothing to say here, and a `ran` with a `why` would be a
 * third way to spell a clean pass.
 */
export interface DoctorInconclusive {
  readonly outcome: Exclude<DoctorOutcome, 'ran'>
  readonly why: string
}

/**
 * Whether a check's return value is a {@link DoctorInconclusive} rather than its issues.
 *
 * The narrowing the normalisation choke reads. It tests the FIELD and not `Array.isArray`, which
 * is the same judgement from the other side and would call any non-array inconclusive, including a
 * check that returned `undefined` by falling off the end of its function. That one is a mistake and
 * must land as `could-not-check` through the choke's own else arm, with a reason saying so, rather
 * than being read as a deliberate report.
 */
export function isDoctorInconclusive(value: unknown): value is DoctorInconclusive {
  if (typeof value !== 'object' || value === null) return false
  const outcome = (value as { outcome?: unknown }).outcome
  return (
    typeof outcome === 'string' &&
    outcome !== 'ran' &&
    (DOCTOR_OUTCOMES as readonly string[]).includes(outcome) &&
    typeof (value as { why?: unknown }).why === 'string'
  )
}

/**
 * Thrown by a check that cannot report on its subject, naming WHICH of the two states it is in.
 *
 * `not-applicable` is a check whose subject does not exist on this host: a pgvector check on a host
 * with no vector extension has nothing to say and saying nothing is correct. `could-not-check` is a
 * check whose subject exists and could not be read: the database was unreachable, a permission was
 * missing, a probe was not granted. The difference matters to the person reading the report, which
 * is why it is a field and not a message.
 *
 * `why` is REQUIRED, which is the whole point of the class: "I did not look" with no reason is the
 * absence this invariant exists to make unreportable.
 */
export class DoctorCheckInconclusive extends Error {
  readonly outcome: Exclude<DoctorOutcome, 'ran'>
  readonly why: string

  constructor(outcome: Exclude<DoctorOutcome, 'ran'>, why: string) {
    super(`${outcome}: ${why}`)
    this.name = 'DoctorCheckInconclusive'
    this.outcome = outcome
    this.why = why
  }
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
  /**
   * What the check DID, which is HLT-02's member and is required.
   *
   * It is not optional, and that is the mechanism: every report carries it, so a reporter cannot
   * read past a check that did not run, and a check that threw is `could-not-check` rather than a
   * clean line with an `error` string nothing aggregates.
   */
  outcome: DoctorOutcome
  /** Why the check did not run, present exactly when the `outcome` above is not `ran`. */
  why?: string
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
 * The word a human reads for each status, and the tone to print it in.
 *
 * ## FOUND IN PASSING WHILE HLT-04 LANDED, AND IT IS HLT-01's OWN CLASS
 *
 * **Observed 2026-12-05**, in `tenant_doctor.ts`'s verdict line: it read
 * `status === 'fail' ? FAIL : status === 'degraded' ? DEGRADED : OK`, so `unconfigured` fell
 * through the chain and printed a green **OK**, on the same run whose exit code
 * {@link HEALTH_EXIT_CODE} had just made 1. An operator saw "Verdict OK" from a command that
 * failed, which is worse than either answer alone, because the two disagree in the one place a
 * human is looking.
 *
 * HLT-01 added `unconfigured` to the vocabulary and HLT-03 put both numeric mappings behind total
 * `Record`s, and this chain of `===` survived both because no `Record` reaches a renderer: it is
 * the exact weakness `scripts/check-health-exit-codes.mjs` exists for, one surface over. A `Record`
 * here is a compile error for a status with no word, and that is the whole repair.
 */
export const HEALTH_STATUS_LABEL: Record<HealthStatus, string> = {
  ok: 'OK',
  degraded: 'DEGRADED',
  unconfigured: 'UNCONFIGURED',
  fail: 'FAIL',
}

/**
 * How each status is coloured, as a word rather than a function, so this module stays free of the
 * command's `colors` object and the table can be read by any consumer. `unconfigured` is yellow
 * rather than red: nothing is broken, nothing was measured, and an operator needs to tell those
 * apart at a glance from a run that found real failures.
 */
export const HEALTH_STATUS_TONE: Record<HealthStatus, 'green' | 'yellow' | 'red'> = {
  ok: 'green',
  degraded: 'yellow',
  unconfigured: 'yellow',
  fail: 'red',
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
    /**
     * Checks that could not look at their subject, which DRIVE the verdict rather than decorate it.
     *
     * HLT-02. Before this the count did not exist and a throwing check contributed no issue, so a
     * run where every check failed to reach the database returned `ok` and exited 0.
     */
    couldNotCheck: number
    /** Checks whose subject does not exist on this host, which are not a fault and not a pass. */
    notApplicable: number
  }
  /**
   * Registered checks this run did NOT execute, named rather than left to inference.
   *
   * HLT-04. A `--check=` filter, or a registry a satellite half-populated, leaves checks that
   * exist and did not run, and a report listing only what ran reads identically to a report of a
   * complete pass. Its own weakness is stated in the invariant: this makes an omission visible, it
   * does not prevent one.
   */
  neverRan: string[]
  /**
   * Every acknowledgement flag the host has set, with what each one waives.
   *
   * HLT-04's extension of 2026-09-14, widened on 2026-09-17 to both config levels. Each flag is a
   * deliberate waiver of a guarantee sol would otherwise refuse to boot without, and the reason it
   * belongs in a report is that a waiver set during an incident outlives the incident while
   * nothing on a running host says it is still set.
   */
  acknowledgements: AcknowledgementLine[]
}
