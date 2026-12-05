import type { HealthStatus } from './types.js'
/**
 * What a single health check answered, as a closed array so a reader can be held total over it.
 *
 * ## `not-applicable` IS HLT-01's HOLE FOUND ONE LEVEL DOWN, and HLT-02's widening is what found it
 *
 * This was the binary `'pass' | 'fail'` until 2026-12-05, and the third member is the same defect
 * HLT-01 closed in the aggregate, at the per-check level where nothing had looked for it.
 * `readReplicasCheck` reused the `replica_lag` doctor check, whose own comment at
 * `unpublished/replica_lag_check.ts` read "No replicas configured, nothing to check; not an issue"
 * above a `return []`, so the readiness probe reported `read_replicas: pass` on a host that has no
 * read replicas. A check that looked at nothing was spelled exactly like a check that looked and
 * was satisfied, which is the absence-folded-into-a-value shape this design is built against, and
 * it was ADMITTED in a comment rather than hidden.
 *
 * **A `not-applicable` check leaves the aggregate alone rather than passing it**: it is excluded
 * from both the numerator and the denominator in `readiness()`, so it cannot manufacture an `ok`.
 * That matters in the direction nobody would check: making it `fail` instead would 503 every
 * single-node host for not having a replica, and making it `pass` is the defect. What falls out for
 * free is the honest answer to a host where NOTHING was applicable: the denominator reaches zero
 * and HLT-01's first arm answers `unconfigured`, not `ok`.
 */
export const CHECK_STATUSES = ['pass', 'fail', 'not-applicable'] as const

/**
 * What each status DOES to the readiness arithmetic, total over the vocabulary.
 *
 * The aggregation read `status !== 'not-applicable'` and `status === 'pass'` directly, which is
 * correct today and silent tomorrow: a fourth member would land in "applicable and not passed"
 * without anybody choosing that, and an `unknown` or `skipped` added here would quietly degrade
 * every host carrying one. Three roles, named, so a new status is a compile error until somebody
 * says which of them it is.
 *
 * `abstains` is the one that needs the word: it is out of the numerator AND the denominator, so it
 * cannot manufacture an `ok` and cannot degrade a host for a dependency it does not use.
 */
export const CHECK_STATUS_ROLE: Record<CheckStatus, 'passes' | 'fails' | 'abstains'> = {
  'pass': 'passes',
  'fail': 'fails',
  'not-applicable': 'abstains',
}

/**
 * What a single health check answered, as the element type of {@link CHECK_STATUSES}. It is the
 * status field carried by `CheckResult` and the public `PublicCheckResult`. A check that throws or
 * times out is recorded as `'fail'`, because a check that crashed is not a check that abstained.
 */
export type CheckStatus = (typeof CHECK_STATUSES)[number]

/**
 * Describes the outcome of running a single registered health check. It carries
 * a pass or fail `status`, the wall-clock `durationMs` the check took, an optional
 * human-readable `message`, optional structured `meta`, and a `critical` flag set
 * when the check was registered with `critical: true`. Health check functions
 * resolve with this shape, and the readiness report aggregates one per check.
 */
export interface CheckResult {
  status: CheckStatus
  durationMs: number
  message?: string
  meta?: Record<string, unknown>
  /** Present (and `true`) when the check was registered with `critical: true`. */
  critical?: boolean
}

/**
 * Signature for a custom readiness check registered with `HealthService.addCheck`. The
 * function takes no arguments and returns a `CheckResult` either synchronously or as a
 * promise, reporting `pass` or `fail` along with optional timing, message, and metadata.
 * The service runs it under a timeout, and any throw or rejection is recorded as a failure.
 */
export type HealthCheckFn = () => Promise<CheckResult> | CheckResult

/**
 * Options accepted by `HealthService.addCheck` when registering a custom readiness
 * check. It carries a single optional `critical` flag: when set, a failure of that
 * one check forces the aggregate readiness status to `fail` (and a 503 from
 * `/readyz`) even if every other registered check passes, marking a dependency the
 * process cannot serve any request without.
 */
export interface AddCheckOptions {
  /**
   * A failed critical check forces the aggregate readiness status to `fail`
   * (HTTP 503 from `/readyz`) even when every other check passes. Use it for
   * dependencies without which the pod cannot serve a single request.
   */
  critical?: boolean
}

/**
 * Full readiness result returned by `HealthService.readiness()`, aggregating
 * every registered check into one snapshot. It carries the overall `status`
 * (`ok` when all checks pass, `degraded` when only non-critical checks fail,
 * `fail` when all fail or any critical check fails), the process `uptime` in
 * seconds, and a `checks` map of each check name to its detailed `CheckResult`.
 * This is the authenticated, internals-bearing report that `toPublicHealthReport`
 * projects down before exposure on unauthenticated probes.
 */
export interface HealthReport {
  /**
   * Registered checks that have NOT run in this process, named rather than assumed.
   *
   * HLT-04. Its altitude is "the assumption that a registered check is a running check", and its
   * own weakness is stated in the invariant: this makes an omission VISIBLE, it does not prevent
   * one. What makes it worth having is that the alternative is silence, and silence here reads as
   * health: a registry holding a check nobody runs looks exactly like a registry whose checks all
   * pass.
   *
   * It is empty after any `readiness()` call, because that call runs every registered check. The
   * state it reports is a process that has registered checks and never been probed, which is the
   * one a host notices through `/health/report` rather than through `/readyz`.
   */
  neverRan: string[]
  /**
   * What the run concluded, over the one closed vocabulary this surface has.
   *
   * It was `'ok' | 'degraded' | 'fail'` written out here, which is where HLT-01's defect lived: the
   * union had no room for "nothing ran", so `total === 0` was folded into `ok`. The vocabulary is
   * `HEALTH_STATUSES` now, shared with the doctor's own verdict, and the probe's HTTP mapping and
   * every command's exit code are total `Record`s over it.
   */
  status: HealthStatus
  uptime: number
  checks: Record<string, CheckResult>
}

/**
 * The redacted shape of a single health check as exposed on the unauthenticated
 * `/readyz` and `/healthz` probe surface. It carries only the binary `status`
 * (`pass` or `fail`) and an optional non-identifying `critical` flag, deliberately
 * omitting the `message`, `meta`, and `durationMs` fields of the full `CheckResult`
 * so an anonymous caller cannot read raw error strings, tenant ids, or internal
 * timing. The `toPublicHealthReport` projection produces these entries.
 */
export interface PublicCheckResult {
  status: CheckStatus
  /** Present (and `true`) only when the check is critical (non-identifying). */
  critical?: boolean
}

/**
 * Redaction-safe shape of a health report that is returned by `toPublicHealthReport`
 * and exposed on the unauthenticated `/readyz` and `/healthz` probes. It keeps only
 * the aggregate `status`, the process `uptime`, and a map of per-check results reduced
 * to a status and criticality flag, deliberately dropping the per-check `meta`,
 * `message`, and `durationMs` fields so anonymous callers cannot enumerate tenants or
 * read internal error and timing details.
 */
export interface PublicHealthReport {
  status: HealthReport['status']
  uptime: number
  checks: Record<string, PublicCheckResult>
}

/**
 * Project a full {@link HealthReport} down to the binary up/down signal that is
 * safe to expose on the UNAUTHENTICATED `/readyz` and `/healthz` probes.
 *
 * The full report's per-check `meta` can carry OPEN-circuit tenant ids (the same
 * ids `/metrics` is gated to hide), `message` carries raw DB/Redis error strings,
 * and `durationMs` is an internal timing signal. None of that belongs on an
 * anonymous probe, so this keeps only the aggregate status, the uptime, and each
 * check's status and criticality. That is all a Kubernetes probe needs, and it
 * gives an attacker nothing to enumerate tenants or read internals with. The
 * detailed report stays behind auth (the admin `/health/report` Doctor surface).
 */
export function toPublicHealthReport(report: HealthReport): PublicHealthReport {
  const checks: Record<string, PublicCheckResult> = {}
  for (const [name, result] of Object.entries(report.checks)) {
    checks[name] = result.critical
      ? { status: result.status, critical: true }
      : { status: result.status }
  }
  return { status: report.status, uptime: report.uptime, checks }
}

const DEFAULT_TIMEOUT_MS = 2000

interface RegisteredCheck {
  fn: HealthCheckFn
  critical: boolean
}

/**
 * A registry-backed health probe service that holds a map of named readiness
 * checks and aggregates them into liveness and readiness reports. It exposes
 * `addCheck`, `removeCheck`, `hasCheck`, and `isCritical` to manage checks,
 * `liveness()` for a pure process-alive signal that never touches external
 * dependencies, and `readiness()` which runs every registered check with a
 * per-check timeout and folds the results into an `ok`, `degraded`, or `fail`
 * status. A failed check marked `critical` forces the aggregate to `fail`,
 * while non-critical failures only degrade it, and rejecting or timed-out
 * checks are treated as failures.
 */
export default class HealthService {
  readonly #startedAt = Date.now()
  readonly #checks = new Map<string, RegisteredCheck>()
  /** When each registered check last ran in this process. HLT-04's last-run timestamp. */
  readonly #lastRunAt = new Map<string, number>()

  /**
   * Register a custom readiness check. The function should resolve with a
   * `CheckResult`. Throwing or rejecting is treated as `fail`. Pass
   * `{ critical: true }` to make a failure of this check alone unready the
   * process regardless of the other checks.
   */
  addCheck(name: string, check: HealthCheckFn, options: AddCheckOptions = {}): this {
    this.#checks.set(name, { fn: check, critical: options.critical === true })
    return this
  }

  removeCheck(name: string): this {
    this.#checks.delete(name)
    // The timestamp goes with the check. Keeping it would make a re-registered check look like one
    // that had already run, which is the assumption this invariant exists to remove.
    this.#lastRunAt.delete(name)
    return this
  }

  /** When the named check last ran in this process, or `undefined` if it never has. */
  lastRunAt(name: string): number | undefined {
    return this.#lastRunAt.get(name)
  }

  hasCheck(name: string): boolean {
    return this.#checks.has(name)
  }

  /** Whether the named check is registered with `critical: true`. */
  isCritical(name: string): boolean {
    return this.#checks.get(name)?.critical === true
  }

  /**
   * Liveness: process is alive. Never depends on external services.
   */
  liveness(): { status: 'ok'; uptime: number } {
    return { status: 'ok', uptime: this.#uptime() }
  }

  /**
   * Readiness: runs every registered check. `ok` if all pass, `fail` if all
   * fail OR any critical check fails, `degraded` if only non-critical checks
   * fail.
   */
  async readiness(timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<HealthReport> {
    const entries = [...this.#checks.entries()]
    const results: Record<string, CheckResult> = {}

    await Promise.all(
      entries.map(async ([name, { fn, critical }]) => {
        const result = await this.#runWithTimeout(fn, timeoutMs)
        // HLT-04's timestamp, written after the run and not before it: a check that was STARTED and
        // timed out has run, and one the runner never reached has not, which is the distinction the
        // never-run line carries.
        this.#lastRunAt.set(name, Date.now())
        results[name] = critical ? { ...result, critical: true } : result
      })
    )

    // A check that abstained is out of BOTH the numerator and the denominator, which is the whole
    // content of `not-applicable` and is why `total` is no longer `entries.length`. Counting it as
    // registered-but-not-passed would degrade every host that does not use an optional dependency;
    // counting it as passed is the defect {@link CHECK_STATUSES} records.
    //
    // Both numbers come off {@link CHECK_STATUS_ROLE} rather than comparing the status here, so a
    // status member added without a role decided for it does not compile.
    const applicable = Object.values(results).filter(
      (r) => CHECK_STATUS_ROLE[r.status] !== 'abstains'
    )
    const total = applicable.length
    const passed = applicable.filter((r) => CHECK_STATUS_ROLE[r.status] === 'passes').length
    const criticalFailed = entries.some(
      ([name, { critical }]) => critical && results[name]!.status === 'fail'
    )
    // HLT-01. `total === 0` used to sit in the arm that answers `ok`, so an application that
    // registered no checks, or whose registration failed at boot, served 200 from `/readyz` and a
    // load balancer routed traffic to it. `ok` is now unreachable with an empty map, because the
    // branch that produced it IS the `unconfigured` branch, and the probe maps that to 503.
    //
    // IT IS FIRST, ahead of the critical check, and the order is not arbitrary: with no checks
    // registered there is no critical one to have failed, so the two arms cannot both apply, and
    // reading the honest one first is what makes the empty case impossible to reach by accident.
    const status: HealthStatus =
      total === 0
        ? 'unconfigured'
        : criticalFailed
          ? 'fail'
          : passed === total
            ? 'ok'
            : passed === 0
              ? 'fail'
              : 'degraded'

    return {
      status,
      uptime: this.#uptime(),
      checks: results,
      neverRan: [...this.#checks.keys()].filter((name) => !this.#lastRunAt.has(name)),
    }
  }

  async #runWithTimeout(fn: HealthCheckFn, timeoutMs: number): Promise<CheckResult> {
    const start = Date.now()
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => fn()),
        new Promise<CheckResult>((_, reject) =>
          setTimeout(() => reject(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs)
        ),
      ])
      const durationMs = Date.now() - start
      return { ...result, durationMs }
    } catch (error: any) {
      return {
        status: 'fail',
        durationMs: Date.now() - start,
        message: error?.message ?? 'check threw',
      }
    }
  }

  #uptime(): number {
    return Math.floor((Date.now() - this.#startedAt) / 1000)
  }
}

export { HealthService }
