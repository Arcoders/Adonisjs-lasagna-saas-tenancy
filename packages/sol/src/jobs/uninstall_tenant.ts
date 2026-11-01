import { Job } from '@adonisjs/queue'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import { admitTenantScope, OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import { MAX_SCOPE_HORIZON_MS } from '../scope/horizon.js'
import { DateTime } from 'luxon'
import TenantQueueService from '../observability/unpublished/tenant_queue_service.js'
import CircuitBreakerService from '../observability/unpublished/circuit_breaker_service.js'
import HookRegistry from '../sdk/hook_registry.js'
import { getActiveDriver } from '../isolation/active_driver.js'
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

      await (await app.container.make(TenantQueueService)).destroy(tenant.id)
      await (await app.container.make(CircuitBreakerService)).destroy(tenant.id)

      const driver = await getActiveDriver()
      await driver.destroy(tenant)
      // Invariant A: deletedAt and status move together. Stamp the timestamp AND
      // flip status to 'deleted' so the two lifecycle axes never diverge (an
      // active-but-deleted tenant is exactly what tripped the doctor).
      tenant.deletedAt = DateTime.now()
      tenant.status = 'deleted'
      await tenant.save()
      logger.info({ tenantId: tenant.id }, 'Tenant uninstalled successfully')

      await hooks.run('after', 'destroy', { tenant })
      await TenantDeleted.dispatch(tenant)
    })
  }

  async failed(error: Error): Promise<void> {
    logger.error(
      { tenantId: this.payload.tenantId, error: error.message },
      'Failed to uninstall tenant'
    )
  }
}

export { UninstallTenant }
