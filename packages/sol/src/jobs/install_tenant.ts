import { Job } from '@adonisjs/queue'
import app from '@adonisjs/core/services/app'
import { jobLogger } from './unpublished/job_logger.js'
import { getConfig } from '../config.js'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import { admitTenantScope } from '../scope/active_tenant_scope.js'
import { MAX_SCOPE_HORIZON_MS } from '../scope/horizon.js'
import { queue } from '../observability/queue.js'
import HookRegistry from '../sdk/hook_registry.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { isProvisionableDriver } from '../isolation/driver.js'
import { healTenant } from '../lifecycle/tenant_healer.js'
import TenantLogContext from '../observability/tenant_log_context.js'
import TenantProvisioned from '../events/tenant_provisioned.js'

export interface InstallTenantPayload {
  tenantId: string
}

/**
 * Background queue job that provisions a single tenant's storage. It loads the tenant from the
 * repository, transitions its status from provisioning to active (or failed on error), runs the
 * registered before/after provision hooks, delegates schema creation to the active isolation driver
 * (skipping shared-storage drivers that own no per-tenant storage), initializes the tenant's queue,
 * and dispatches the TenantProvisioned event on success.
 */
export default class InstallTenant extends Job<InstallTenantPayload> {
  // Namespaced so a host app's own `InstallTenant` doesn't collide on
  // the global @adonisjs/queue Locator singleton.
  static options = { name: 'lasagna.InstallTenant' }

  async execute(): Promise<void> {
    const { tenantId } = this.payload
    // The logger is acquired HERE and not imported at the top of this module, which is EGR-06:
    // `@adonisjs/core/services/logger` awaits `app.booted` at ITS top level, so importing it in
    // a process with no application throws and took the whole `/jobs` entry with it. One line
    // per method, so every call site below reads exactly as it did.
    const logger = await jobLogger()
    // LIF-02. The store is the branded scope now, so this job cannot bind a context from a bare
    // tenant id any more: it has to resolve the tenant and be admitted first. That inversion is
    // the invariant working, and this is one of the ten sites `07-lifecycle.md` section 2
    // measured opening tenant storage with no lifecycle check at all.
    const repo = await resolveTenantRepository()
    const tenant = await repo.findByIdOrFail(tenantId)
    const logCtx = await app.container.make(TenantLogContext)
    const scope = admitTenantScope({
      tenant,
      entry: 'job',
      // An install runs ON a tenant that is being provisioned, and the status write below is
      // this job's own. `serve` is admitted too because a re-queued install over an
      // already-active tenant is idempotent by design and must not start refusing.
      accepts: ['serve', 'provisioning', 'failed'],
      // SCP-01: the operational horizon rather than the five-minute default. This path binds a
      // scope to the AsyncLocalStorage store and then runs host hooks and possibly a migration
      // inside it, any of which can query models for longer than an ordinary request. The cap still
      // applies, so even this expires; what it buys is that the expiry is an hour and not five
      // minutes, and that the declaration is visible here rather than inferred from a timeout.
      horizonMs: MAX_SCOPE_HORIZON_MS,
    })
    return logCtx.run(scope, async () => {
      const hooks = await app.container.make(HookRegistry)

      logger.info({ tenantId: tenant.id }, 'Provisioning tenant schema')
      // NOTE: `before:provision` runs on EVERY job attempt (BullMQ retries),
      // whereas `after:provision` only fires once the provision succeeds. Host
      // hooks here must be idempotent: a retried install re-runs them.
      await hooks.run('before', 'provision', { tenant })

      const driver = await getActiveDriver()
      try {
        tenant.status = 'provisioning'
        await tenant.save()
        if (isProvisionableDriver(driver)) {
          await driver.provision(scope)
        } else {
          // Shared-storage drivers (rowscope-pg) own no per-tenant storage to
          // create (the central tables already exist), so there is nothing to
          // provision. The tenant goes straight to active.
          logger.info(
            { tenantId: tenant.id, driver: driver.name },
            'Driver owns no per-tenant storage; skipping provision step'
          )
        }

        if (getConfig().isolation.migrateOnProvision === true) {
          // Opt-in: migrate + seed BEFORE the tenant goes active, so a freshly
          // onboarded tenant is never left active-but-unmigrated (the failure class
          // that produced a 503 on "Run doctor"). Fire the provision hooks + event
          // first because a seed migration can depend on them (e.g. the pgvector
          // extension); healTenant then sees the just-created schema and only
          // migrates + seeds — it does not re-provision or re-fire the provision
          // hooks. audit:false: the tenant creation is already audited by its own
          // create path. A failure here falls through to the catch → `failed`, never
          // a half-baked active.
          await queue.warm(tenant.id)
          logger.info({ tenantId: tenant.id }, 'Tenant queue initialized')
          await hooks.run('after', 'provision', { tenant })
          await TenantProvisioned.dispatch(tenant)
          const heal = await healTenant(tenant, { fireHooks: true, audit: false })
          // A duplicate-object collision is benign for RE-healing an existing tenant
          // (the object is already there), but on a FRESH provision it means the
          // migration runner aborted at the colliding migration and never ran the ones
          // after it — an active-but-unmigrated tenant, the exact 503 class this path
          // exists to prevent. So a collision here is a genuine failure: fall through to
          // the catch → `failed`, never a half-baked `active`.
          if (heal.collisions.length > 0) {
            throw new Error(
              `Provisioning migration collided on existing object(s) [${heal.collisions.join(', ')}]; ` +
                `the migration run was truncated, so the tenant is not fully migrated and will be marked failed.`
            )
          }
          tenant.status = 'active'
          await tenant.save()
          logger.info({ tenantId: tenant.id }, 'Tenant provisioned, migrated and active')
          return
        }

        tenant.status = 'active'
        await tenant.save()
      } catch (error) {
        // THE CAUSE SURVIVES THE BOOKKEEPING, which is the second half of finding 2 of the round of
        // 2026-11-06. This block was `tenant.status = 'failed'; await tenant.save(); throw error`,
        // and that save is a BACKOFFICE-plane write that can fail on its own account: SCP-01's
        // per-statement horizon refuses it outright on a provisioning run that outlived its hour, and
        // a connection fault does the same. When it threw, it threw INSTEAD of `error`, so the
        // operator and the `failed()` handler were told the scope had expired and never told what
        // the provisioning had actually done wrong, while the tenant kept the `provisioning` status
        // this block exists to move off. Losing the cause while reporting a symptom is the shape this
        // bundle counts 39 times.
        try {
          tenant.status = 'failed'
          await tenant.save()
        } catch (bookkeeping) {
          logger.error(
            {
              tenantId: tenant.id,
              error: (bookkeeping as Error)?.message ?? String(bookkeeping),
              cause: (error as Error)?.message ?? String(error),
            },
            'Tenant provisioning failed AND the failed status could not be recorded, so the tenant ' +
              'is still marked provisioning; the provisioning error is rethrown as the cause'
          )
        }
        throw error
      }
      logger.info({ tenantId: tenant.id }, 'Tenant provisioned successfully')
      await queue.warm(tenant.id)
      logger.info({ tenantId: tenant.id }, 'Tenant queue initialized')

      await hooks.run('after', 'provision', { tenant })
      await TenantProvisioned.dispatch(tenant)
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
      'Failed to install tenant'
    )
  }
}

export { InstallTenant }
