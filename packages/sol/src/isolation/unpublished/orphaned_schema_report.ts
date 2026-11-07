/**
 * The named outcome of a schema drop that failed after the tenant row was already stamped.
 *
 * ROOT 14 OF THE ROUND OF 2026-11-07, AND THE HALF SECTION F LEFT OWING. The job and the command both
 * soft-delete the tenant first and drop its storage second, which is the ordering finding 2 of the
 * round of 2026-11-06 chose: the other order fails into a tenant that still resolves and whose data
 * is gone, which is an outage, while this one fails into a schema that outlived its tenant, which is a
 * cleanup task. What made the choice honest was supposed to be that the resulting state is reported,
 * and the round measured that the mitigation named for it does not exist: `schema_drift_check.ts`
 * records every `isDeleted` tenant's schema as EXPECTED and continues, so `schema_orphan` can never
 * fire for a deleted row whose schema is present, and `tenant_lifecycle_check` surfaces it only after
 * the retention window and only at severity `info`.
 *
 * WHY IT IS A MODULE AND NOT TWO BLOCKS, which is the part that is this pass's own and not the
 * round's. `commands/destroy_tenant.ts` has written the three outcomes since before the reorder and
 * the job wrote none; the repair of 2026-11-07 gave the job a second, hand-written copy of the same
 * sentence and the same flag. Two copies of a diagnostic drift, and the one that drifts is the one
 * nobody reads, so the text and the flag are declared once here and each caller keeps what is
 * genuinely its own: the command adds an audit row and a non-zero exit, the job rethrows so its
 * `failed()` still runs.
 *
 * AND WHY IT IMPORTS NOTHING AT ALL, which is the property that makes it testable and is deliberate.
 * `jobs/uninstall_tenant.ts` imports `@adonisjs/core/services/logger` in its module body, so that
 * module cannot be imported in a process that has not booted an application: it throws
 * `TypeError: Cannot read properties of undefined (reading 'booted')`, which is the state
 * `DECISION-2026-10-01-cross-entry-class.md` measured over the frozen tree and which `15-egress.md`'s
 * EGR-06 is scheduled to repair in wave 9. That is the real reason root 14 had no witness, rather
 * than a missing harness: there was nothing a unit tier could import. A function with no imports can
 * be driven by a case today, so the CONTENT of the diagnostic is witnessed now and what still waits
 * for EGR-06 is a case that drives the job itself and watches the catch fire.
 */

/** The command an operator runs to reclaim the schema, which is the actionable half of the message. */
export const ORPHAN_RECLAIM_COMMAND = 'node ace tenant:purge-expired --include-orphans'

/**
 * What a caller logs, and what it logs it with.
 *
 * `log` is the structured half and carries `orphanSchema: true`, which is the field an operator
 * filters on and the one thing that distinguishes this state from a generic uninstall failure.
 * `message` is the prose half and names the reclaim command, because a diagnostic that reports a
 * state nobody can act on is a line in a log file rather than an outcome.
 */
export interface OrphanedSchemaReport {
  readonly log: {
    readonly tenantId: string
    readonly error: string
    readonly orphanSchema: true
  }
  readonly message: string
}

/**
 * Build the report for a tenant whose row is stamped and whose storage is still there.
 *
 * The tenant is taken STRUCTURALLY rather than as `TenantModelContract`, so this module imports
 * nothing: the type would pull in the augmentation chain and with it the reason the job's module
 * cannot be loaded bare. Two fields are all it reads, and both callers have a real model in hand.
 */
export function orphanedSchemaReport(
  tenant: { readonly id: string; readonly name: string },
  dropError: unknown
): OrphanedSchemaReport {
  const error = dropError instanceof Error ? dropError.message : String(dropError)
  return {
    log: { tenantId: tenant.id, error, orphanSchema: true },
    message:
      `Tenant "${tenant.name}" was soft-deleted but its schema drop FAILED: ${error}. The schema ` +
      `is orphaned, and the tenant is already unreachable, so this is a cleanup task and not an ` +
      `outage. Reclaim it with: ${ORPHAN_RECLAIM_COMMAND}`,
  }
}
