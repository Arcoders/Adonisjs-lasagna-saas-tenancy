import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import app from '@adonisjs/core/services/app'
import { getConfig } from '../config.js'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import type { TenantModelContract } from '../types/contracts.js'
import HookRegistry from '../sdk/hook_registry.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { admitTenantScope, OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import { discoverSatellites, satelliteMigrationDirs } from '../sdk/configure_kit.js'
import TenantMigrated from '../events/tenant_migrated.js'
import { migrationTaskError } from './migration_task_error.js'

/**
 * Drop and recreate the per-tenant storage, then re-run all migrations from
 * scratch. The DESTRUCTIVE counterpart to `tenant:migrate`. Equivalent to
 * Laravel's `tenants:migrate-fresh`.
 *
 * For `rowscope-pg` this falls back to a `delete-all` since storage is
 * shared (the driver's `reset()` issues `DELETE FROM ... WHERE tenant_id`
 * for every configured table); migrations then become a no-op.
 */
export default class TenantMigrateFresh extends BaseCommand {
  static readonly commandName = 'tenant:migrate:fresh'
  static readonly description =
    'Drop and recreate per-tenant storage, then re-run migrations. DESTRUCTIVE.'
  static readonly options: CommandOptions = { startApp: true }

  @flags.array({
    alias: 't',
    flagName: 'tenant',
    required: false,
    description: 'Tenant ID(s) to refresh. Omit to refresh every tenant',
  })
  declare tenantsIds?: string[]

  @flags.boolean({
    alias: 'y',
    default: false,
    flagName: 'force',
    description: 'Skip the confirmation prompt (required for non-interactive runs)',
  })
  declare force: boolean

  @flags.boolean({
    default: false,
    flagName: 'seed',
    description: 'Run seeders after migrations finish for each tenant',
  })
  declare seed: boolean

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

    if (tenants.length === 0) {
      this.logger.info('No tenants found.')
      return
    }

    if (!this.force) {
      const confirmed = await this.prompt.confirm(
        `Refreshing ${tenants.length} tenant(s) will DROP and recreate their storage. ` +
          `All data outside the schema is lost. Continue?`
      )
      if (!confirmed) {
        this.logger.info('Aborted.')
        return
      }
    }

    const hooks = await app.container.make(HookRegistry)
    const driver = await getActiveDriver()
    const extraMigrationPaths = await this.#satellitePerTenantMigrationDirs()
    let succeeded = 0
    let failed = 0

    for (const tenant of tenants) {
      const ok = await this.#refreshOne(tenant, driver, hooks, extraMigrationPaths)
      if (ok) succeeded++
      else failed++
    }

    this.logger.info(`Done: ${succeeded} succeeded, ${failed} failed`)
    if (failed > 0) this.exitCode = 1
  }

  async #refreshOne(
    tenant: TenantModelContract,
    driver: Awaited<ReturnType<typeof getActiveDriver>>,
    hooks: HookRegistry,
    extraMigrationPaths: string[]
  ): Promise<boolean> {
    const tasks = this.ui.tasks({ verbose: this.verbose })

    let ok = true
    await tasks
      .add(`Refreshing "${tenant.name}" (${tenant.schemaName})`, async (task) => {
        try {
          // LIF-02. Operational, and `reset` takes the scope for the same reason `connect` does:
          // it re-opens the tenant connection on the way through.
          const scope = admitTenantScope({
            tenant,
            entry: 'command',
            accepts: OPERATIONAL_ADMITS,
          })
          task.update('Resetting storage...')
          await driver.reset(scope)

          await hooks.run('before', 'migrate', { tenant, direction: 'up' })
          task.update('Running migrations...')
          await driver.migrate(scope, {
            direction: 'up',
            disableLocks: this.disableLocks,
            extraMigrationPaths,
          })
          await hooks.run('after', 'migrate', { tenant, direction: 'up' })
          await TenantMigrated.dispatch(tenant, 'up')

          if (this.seed) {
            task.update('Seeding...')
            const exit = await this.#runSeeder(tenant)
            if (exit !== 0) {
              throw new Error(`db:seed exited with code ${exit}`)
            }
          }

          return 'completed'
        } catch (error: any) {
          ok = false
          return migrationTaskError(task, error)
        }
      })
      .run()

    return ok
  }

  /**
   * Per-tenant migration directories contributed by installed satellites, folded in since
   * 2026-12-11 for the reason `tenant_healer.ts` states about its own call, where the field is
   * called MANDATORY "or a healed tenant would silently lose" these tables: this command RESETS the storage before it migrates, so a refreshed tenant came back
   * without its satellite tables at all, which is the worst of the three omissions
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

  async #runSeeder(tenant: TenantModelContract): Promise<number> {
    const connName = `${getConfig().tenantConnectionNamePrefix}${tenant.id}`
    const result = await this.kernel.exec('db:seed', ['--connection', connName])
    return result.exitCode ?? 0
  }
}
