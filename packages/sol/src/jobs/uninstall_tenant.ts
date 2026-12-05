import { Job } from '@adonisjs/queue'
import app from '@adonisjs/core/services/app'
import { jobLogger } from './unpublished/job_logger.js'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import { admitTenantScope, OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import { MAX_SCOPE_HORIZON_MS } from '../scope/horizon.js'
import { DateTime } from 'luxon'
import { queue } from '../observability/queue.js'
import { breaker } from '../observability/breaker.js'
import HookRegistry from '../sdk/hook_registry.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { orphanedSchemaReport } from '../isolation/unpublished/orphaned_schema_report.js'
import TenantLogContext from '../observability/tenant_log_context.js'
import TenantDeleted from '../events/tenant_deleted.js'

export interface UninstallTenantPayload {
  tenantId: string
}

/**
 * Background queue job that tears down a tenant by its identifier. Running inside a tenant
 * log context, it loads the tenant from the repository, fires the before-destroy hooks, then
 * destroys the tenant queue and circuit breaker, drops the tenant schema through the active
 * isolation driver, soft-deletes the tenant by stamping deletedAt, runs the after-destroy
 * hooks, and dispatches a TenantDeleted event. On failure it logs the error against the tenant.
 */
export default class UninstallTenant extends Job<UninstallTenantPayload> {
  static options = { name: 'lasagna.UninstallTenant' }

  async execute(): Promise<void> {
    // The logger is acquired HERE and not imported at the top of this module, which is EGR-06:
    // `@adonisjs/core/services/logger` awaits `app.booted` at ITS top level, so importing it in
    // a process with no application throws and took the whole `/jobs` entry with it. One line
    // per method, so every call site below reads exactly as it did.
    const logger = await jobLogger()
    const { tenantId } = this.payload
    // LIF-02, the same inversion as `install_tenant.ts`: resolve, be admitted, then bind.
    const repo = await resolveTenantRepository()
    const tenant = await repo.findByIdOrFail(tenantId, true)
    const logCtx = await app.container.make(TenantLogContext)
    // An uninstall is the operation that must work on a tenant nothing else will serve, which is
    // the case LIF-03 is written for and the reason this set is the wide one.
    const scope = admitTenantScope({
      tenant,
      entry: 'job',
      accepts: OPERATIONAL_ADMITS,
      // SCP-01: the operational horizon rather than the five-minute default. This path binds a
      // scope to the AsyncLocalStorage store and then runs host hooks and possibly a migration
      // inside it, any of which can query models for longer than an ordinary request. The cap still
      // applies, so even this expires; what it buys is that the expiry is an hour and not five
      // minutes, and that the declaration is visible here rather than inferred from a timeout.
      horizonMs: MAX_SCOPE_HORIZON_MS,
    })
    return logCtx.run(scope, async () => {
      const hooks = await app.container.make(HookRegistry)

      logger.info({ tenantId: tenant.id }, 'Uninstalling tenant schema')
      await hooks.run('before', 'destroy', { tenant })

      await queue.destroy(tenant.id)
      await breaker.destroy(tenant.id)

      // Invariant A: deletedAt and status move together. Stamp the timestamp AND
      // flip status to 'deleted' so the two lifecycle axes never diverge (an
      // active-but-deleted tenant is exactly what tripped the doctor).
      //
      // AND IT IS STAMPED BEFORE THE STORAGE IS DROPPED, which is finding 2 of the round of
      // 2026-11-06 and the reverse of what this function did. The order was `driver.destroy(tenant)`
      // and then this save, so ANY failure in between left exactly the state the comment above calls
      // the one that tripped the doctor: an `active` row whose schema is gone, which resolves, routes
      // and then fails every query. SCP-01's per-statement horizon made that reachable without any
      // infrastructure fault at all, because this save is a BACKOFFICE-plane write (sol's own stub
      // has `Tenant extends BackofficeBaseModel`) and a provisioning job that outlived its hour is
      // refused here, after the drop; but the horizon only made it likely. A connection blip, a
      // deadlock or a SIGKILL between the two statements did the same thing, and the ordering is what
      // closes all four.
      //
      // WHICH WAY TO BE WRONG, SAID PLAINLY, because stamping first is not free. If `driver.destroy`
      // now fails, the row says deleted and the storage lingers: an orphaned schema, which costs
      // disk and cannot serve traffic because tenant resolution refuses a deleted tenant.
      //
      // THIS PARAGRAPH USED TO SAY THAT STATE "is what the doctor's orphan check already looks for",
      // and that was false, which is root 14 of the round of 2026-11-07. `schema_drift_check.ts`
      // records every `isDeleted` tenant's schema as EXPECTED and continues, so `schema_orphan`
      // cannot fire for a deleted row whose schema is present; `tenant_lifecycle_check` reports it
      // only after the retention window and only at severity `info`. So the mitigation this ordering
      // was chosen on did not exist, and it is the catch below that supplies it rather than a sweep.
      // The other order fails into a tenant that still
      // resolves and whose data is gone. The first is a cleanup task and the second is an outage, and
      // `deleted` here means lifecycle-deleted rather than erased, which this job's own docblock says
      // ("soft-deletes the tenant by stamping deletedAt") and which is why the first reading is also
      // the honest one.
      tenant.deletedAt = DateTime.now()
      tenant.status = 'deleted'
      await tenant.save()

      const driver = await getActiveDriver()
      // THE ORPHAN IS A NAMED OUTCOME AND NOT A GENERIC FAILURE, which is root 14 of the round of
      // 2026-11-07 and the half the reordering above left owing.
      //
      // The comment above says an orphaned schema "is what the doctor's orphan check already looks
      // for", and that is not true of the state this order creates: `schema_drift_check.ts` records
      // every `isDeleted` tenant's schema as EXPECTED and continues, so `schema_orphan` can never
      // fire for a deleted row whose schema is still present, and `tenant_lifecycle_check` surfaces
      // it only after the retention window and only at severity `info`. Meanwhile
      // `commands/destroy_tenant.ts` has had this exact order since before the reorder and treats a
      // failed drop as a named outcome: an operator message naming `--include-orphans`, an audit row
      // carrying `orphanSchema: true`, and a non-zero exit. The JOB reached the same state and wrote
      // none of the three, so the one path a host reaches by queue rather than by hand reported
      // nothing but "Failed to uninstall tenant".
      //
      // It rethrows, so the job still fails and `failed()` still runs: what changes is that the
      // state is recorded by the thing that created it, which is the only place that knows the row
      // was already stamped.
      try {
        await driver.destroy(tenant)
      } catch (dropError: unknown) {
        // THE TEXT AND THE FLAG COME FROM ONE PLACE, which is this pass's correction to root 14's
        // own repair rather than to the round's finding: that repair wrote the job a second,
        // hand-written copy of the sentence `commands/destroy_tenant.ts` had already carried for
        // months, and two copies of a diagnostic drift. `orphaned_schema_report.ts` carries both
        // halves and the reason it imports nothing, which is what finally gave this outcome a case.
        const report = orphanedSchemaReport(tenant, dropError)
        logger.error(report.log, report.message)
        throw dropError
      }
      logger.info({ tenantId: tenant.id }, 'Tenant uninstalled successfully')

      await hooks.run('after', 'destroy', { tenant })
      await TenantDeleted.dispatch(tenant)
    })
  }

  async failed(error: Error): Promise<void> {
    // The logger is acquired HERE and not imported at the top of this module, which is EGR-06:
    // `@adonisjs/core/services/logger` awaits `app.booted` at ITS top level, so importing it in
    // a process with no application throws and took the whole `/jobs` entry with it. One line
    // per method, so every call site below reads exactly as it did.
    const logger = await jobLogger()
    logger.error(
      { tenantId: this.payload.tenantId, error: error.message },
      'Failed to uninstall tenant'
    )
  }
}

export { UninstallTenant }
