import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import app from '@adonisjs/core/services/app'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import type { TenantModelContract } from '../types/contracts.js'
import HookRegistry from '../sdk/hook_registry.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { admitTenantScope, OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import { discoverSatellites, satelliteMigrationDirs } from '../sdk/configure_kit.js'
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

    const extraMigrationPaths = await this.#satellitePerTenantMigrationDirs()
    let succeeded = 0
    let failed = 0

    for (const tenant of tenants) {
      const ok = await this.migrateTenant(tenant, extraMigrationPaths)
      if (ok) succeeded++
      else failed++
    }

    // THE TALLY IS NEW TOO, and it was the only one of the five with none: this command looped and
    // returned, so an operator reading a thousand-tenant rollback counted red task blocks by eye and
    // a script had nothing to parse. The exit code below is the same absence one surface down.
    this.logger.info(`Done: ${succeeded} succeeded, ${failed} failed`)
    // R6, repaired 2026-12-11: the tally said a tenant failed and the PROCESS said success, so a
    // deploy step reading this command's status was told the opposite of what it printed.
    if (failed > 0) this.exitCode = 1
  }

  /**
   * Per-tenant migration directories contributed by installed satellites, folded in since
   * 2026-12-11 for the reason `tenant_healer.ts` states about its own call, where the field is
   * called MANDATORY "or a healed tenant would silently lose" these tables: without them a rollback cannot find a satellite migration's `down()`, which is what
   * `tenant_migrate_rollback.ts` says directly above its own fold while this command had none
   *
   * Manifests are read as JSON and no satellite code is imported. The dirs are identical for every
   * tenant, so this resolves once before the loop.
   */
  async #satellitePerTenantMigrationDirs(): Promise<string[]> {
    const hostRoot = this.app.makePath()
    const satellites = await discoverSatellites(hostRoot, (m) => this.logger.warning(m))
    const dirs = satelliteMigrationDirs(hostRoot, satellites)
    if (dirs.length > 0) {
      this.logger.info(`Folding ${dirs.length} satellite per-tenant migration dir(s) into the run.`)
    }
    return dirs
  }

  private async migrateTenant(
    tenant: TenantModelContract,
    extraMigrationPaths: string[]
  ): Promise<boolean> {
    const tasks = this.ui.tasks({ verbose: this.verbose })
    let ok = true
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
            extraMigrationPaths,
          })

          if (!this.dryRun) {
            await hooks.run('after', 'migrate', { tenant, direction: 'down' })
            await TenantMigrated.dispatch(tenant, 'down')
          }

          return 'completed'
        } catch (error) {
          ok = false
          return migrationTaskError(task, error)
        }
      })
      .run()

    return ok
  }
}
