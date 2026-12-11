import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import app from '@adonisjs/core/services/app'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import type { TenantModelContract } from '../types/contracts.js'
import HookRegistry from '../sdk/hook_registry.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { admitTenantScope, OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import TenantMigrated from '../events/tenant_migrated.js'
import { migrationTaskError } from './migration_task_error.js'

export default class RollbackTenantMigrations extends BaseCommand {
  static readonly commandName = 'migration:tenant:rollback'
  static readonly description = 'Rollback the last tenant migration'
  static readonly options: CommandOptions = { startApp: true }

  @flags.array({
    alias: 't',
    flagName: 'tenant',
    required: false,
    description: 'Tenant(s) id(s) to rollback. If not provided, all tenants will be rolled back',
  })
  declare tenantsIds?: string[]

  @flags.boolean({ default: false, flagName: 'dry-run', description: 'View SQL without running' })
  declare dryRun: boolean

  @flags.boolean({
    default: false,
    flagName: 'disable-locks',
    description: 'Disable migration locks',
  })
  declare disableLocks: boolean

  @flags.boolean({ default: false, flagName: 'verbose' })
  declare verbose: boolean

  async run() {
    const repo = await resolveTenantRepository()
    const tenants =
      this.tenantsIds && this.tenantsIds.length > 0
        ? // `@flags.array` does not split on commas while this flag's help text promises it does.
          await repo.whereIn(
            this.tenantsIds
              .flatMap((id) => id.split(',').map((part) => part.trim()))
              .filter((id) => id.length > 0),
            true
          )
        : await repo.all({ includeDeleted: true })

    for (const tenant of tenants) {
      await this.migrateTenant(tenant)
    }
  }

  private async migrateTenant(tenant: TenantModelContract) {
    const tasks = this.ui.tasks({ verbose: this.verbose })
    const hooks = await app.container.make(HookRegistry)

    const driver = await getActiveDriver()

    await tasks
      .add(`Rolling back tenant "${tenant.name}": schema (${tenant.schemaName})`, async (task) => {
        try {
          // LIF-02. Operational: see `run_tenant_migrations.ts` for the measurement.
          const scope = admitTenantScope({
            tenant,
            entry: 'command',
            accepts: OPERATIONAL_ADMITS,
          })
          task.update('Connecting to the tenant database')
          await driver.connect(scope, { bypassSoftCap: true })

          if (!this.dryRun) {
            await hooks.run('before', 'migrate', { tenant, direction: 'down' })
          }

          task.update('Rolling back last migration')
          await driver.migrate(scope, {
            direction: 'down',
            disableLocks: this.disableLocks,
            dryRun: this.dryRun,
          })

          if (!this.dryRun) {
            await hooks.run('after', 'migrate', { tenant, direction: 'down' })
            await TenantMigrated.dispatch(tenant, 'down')
          }

          return 'completed'
        } catch (error) {
          return migrationTaskError(task, error)
        }
      })
      .run()
  }
}
