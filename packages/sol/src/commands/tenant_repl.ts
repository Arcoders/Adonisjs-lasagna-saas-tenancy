import { BaseCommand, args } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import AuditLogService from '../audit/audit_log_service.js'
import TenantQueueService from '../observability/unpublished/tenant_queue_service.js'
import CircuitBreakerService from '../observability/unpublished/circuit_breaker_service.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { admitTenantScope, OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import TenantLogContext from '../observability/tenant_log_context.js'

export default class TenantRepl extends BaseCommand {
  static readonly commandName = 'tenant:repl'
  static readonly description =
    'Open a REPL with tenant, db, audit, queue, circuit and logCtx preloaded'
  static readonly options: CommandOptions = { startApp: true, staysAlive: true }

  @args.string({ description: 'Tenant ID to load into the REPL context' })
  declare tenantId: string

  async run() {
    const repo = await resolveTenantRepository()
    const tenant = await repo.findById(this.tenantId, true)

    if (!tenant) {
      this.logger.error(`Tenant "${this.tenantId}" not found`)
      this.exitCode = 1
      await this.terminate()
      return
    }

    const driver = await getActiveDriver()
    // LIF-02. An operator loading a tenant into a REPL is most often looking at one that is
    // suspended, failed or half provisioned, which is exactly when a REPL earns its keep.
    const scope = admitTenantScope({ tenant, entry: 'command', accepts: OPERATIONAL_ADMITS })
    const db = await driver.connect(scope)
    const cb = await this.app.container.make(CircuitBreakerService)
    const queue = await this.app.container.make(TenantQueueService)
    const logCtx = await this.app.container.make(TenantLogContext)

    const repl = await this.app.container.make('repl')

    repl.notify(
      `Loaded tenant ${this.colors.cyan(tenant.id)} (${tenant.name}) — status: ${tenant.status}`
    )
    repl.notify(`Available: ${this.colors.dim('tenant, db, audit, queue, circuit, logCtx')}`)

    repl.start({
      tenant,
      db,
      audit: new AuditLogService(),
      // The feature-flag, webhook, branding and metrics services live in their own packages
      // and the kernel never imports a satellite package, so the REPL does not preload them.
      queue,
      circuit: cb,
      logCtx,
    })

    repl.server!.on('exit', async () => {
      await this.terminate()
    })
  }
}
