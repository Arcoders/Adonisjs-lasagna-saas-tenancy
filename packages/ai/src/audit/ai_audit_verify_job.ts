import { reportScheduledVerify } from './ai_audit_anomaly_watcher.js'
import type { AiAuditVerifyResult } from './audit_chain_verify.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The worker half of the scheduled chain verify, which is the FIFTH dead consumption path.
 *
 * `config.ai.audit.verify.schedule` was declared in `define_config.ts`, boot-validated through
 * `fail()` in `validate_config.ts`, documented as emitting the critical guard on a break, and read
 * by NOTHING: the provider had no scheduler wiring at all. It is the one of the five a host would
 * trust most, because a host that wired it believes a cron is watching their chain.
 *
 * `reportScheduledVerify` was the other half of the same hole. It emits
 * `guard.ai_audit_chain_broken`, the only critical guard in this package's registry, and before this
 * job its callers were two SPEC files and nothing else. So the guard was registered, documented and
 * unreachable, which is this repository's R4 on the one signal that says the audit trail has been
 * tampered with.
 *
 * ## What this job does NOT do
 *
 * It does not throw on a break. The verdict is already reported through the guard, the metric and
 * the operator's doctor run, and a thrown job is a RETRIED job: BullMQ would re-walk the whole chain
 * of a tenant whose chain is broken, repeatedly, which spends the database on a fact already known.
 * The host-owned path stays the recommended one, `node ace tenant:ai:audit:verify --json || alert`,
 * and that one exits non-zero because an exit code is what a cron can read.
 *
 * It also makes no decision about `unanchored`. Whether a deployment with no anchor should be an
 * alert is a posture the operator sets in config, and the command is where it is read, because the
 * command is where an exit code means something.
 */

/** What the scheduler dispatches, which is one tenant per tick. */
export interface AiAuditVerifyJobPayload {
  readonly tenantId: string
}

export interface AiAuditVerifyJobDeps {
  /**
   * Re-establish the tenancy scope around the work. A queue boundary carries no request and
   * therefore no ContextSeal: whatever scope the dispatching tick had died with it, and a verify
   * that assumed an ambient scope would read whichever tenant the worker happened to touch last.
   */
  readonly runScoped: <T>(tenant: TenantModelContract, fn: () => Promise<T>) => Promise<T>
  readonly resolveTenant: (tenantId: string) => Promise<TenantModelContract | null>
  readonly verifyChain: (tenantId: string) => Promise<AiAuditVerifyResult>
  readonly emitMetric?: (tenantId: string, name: string, value: number) => void
  readonly warn?: (message: string) => void
}

/** What the job stores as its return value, so a failed tick is readable in BullMQ. */
export interface AiAuditVerifyJobResult {
  readonly tenantId: string
  readonly verdict: AiAuditVerifyResult['verdict'] | 'skipped'
  readonly checked: number
}

export async function runAiAuditVerifyJob(
  deps: AiAuditVerifyJobDeps,
  payload: AiAuditVerifyJobPayload
): Promise<AiAuditVerifyJobResult> {
  const tenant = await deps.resolveTenant(payload.tenantId)
  if (!tenant) {
    // A tenant that left between the tick and the work is not a fault: the scheduler fans out to
    // the tenants that were active when it fired, and a deleted tenant's chain is not this job's
    // subject. Reported rather than thrown, for the reason the docblock gives about retries.
    deps.warn?.(
      `[ai] scheduled audit verify skipped: tenant ${payload.tenantId} could not be resolved`
    )
    return { tenantId: payload.tenantId, verdict: 'skipped', checked: 0 }
  }

  const result = await deps.runScoped(tenant, () => deps.verifyChain(payload.tenantId))
  reportScheduledVerify(result, {
    ...(deps.emitMetric ? { emitMetric: deps.emitMetric } : {}),
  })
  return { tenantId: payload.tenantId, verdict: result.verdict, checked: result.checked }
}
