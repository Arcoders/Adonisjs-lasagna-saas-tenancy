import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import app from '@adonisjs/core/services/app'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import type { TenantModelContract } from '../types/contracts.js'
import HookRegistry from '../sdk/hook_registry.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { admitTenantScope, OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import { discoverSatellites, satelliteMigrationDirs } from '../sdk/configure_kit.js'
import { resolveMigrationConcurrency } from '../isolation/unpublished/operational_budget.js'
import { mapWithConcurrency } from '../sdk/concurrency.js'
import TenantMigrated from '../events/tenant_migrated.js'
import { migrationTaskError } from './migration_task_error.js'

export default class RunTenantMigrations extends BaseCommand {
  static readonly commandName = 'migration:tenant:run'
  static readonly description = 'Migrate the tenant schema'
  static readonly options: CommandOptions = { startApp: true }

  @flags.array({
    alias: 't',
    flagName: 'tenant',
    required: false,
    description: 'Tenant(s) id(s) to migrate. If not provided, all tenants will be migrated',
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

  @flags.number({
    flagName: 'concurrency',
    required: false,
    description:
      'Migrate up to N tenants in parallel (default 1 = sequential). Clamped to the ' +
      'operational connection budget so it can never exceed the absolute connection ceiling.',
  })
  declare concurrency?: number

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

    // F1 — a bounded, cap-aware migration worker pool. Concurrency is clamped to
    // the operational connection budget (S2), so a parallel run can never open more
    // connections than the budget allows or breach the absolute ceiling. Default 1
    // keeps the interactive, sequential UX unchanged; `--concurrency N` opts in.
    const extraMigrationPaths = await this.#satellitePerTenantMigrationDirs()
    const concurrency = resolveMigrationConcurrency(this.concurrency)
    if (concurrency <= 1) {
      let failed = 0
      for (const tenant of tenants) {
        const ok = await this.migrateTenant(tenant, extraMigrationPaths)
        if (!ok) failed++
      }
      // R6, repaired 2026-12-11, and this one was the same command disagreeing with ITSELF: only
      // `migrateBatch` set the exit code, under a docblock saying it did so "so a CI/deploy step
      // still fails loudly", while the DEFAULT concurrency of 1 reaches this branch instead. So the
      // path a deploy actually takes was the one that exited 0 over a failed migration. The message
      // is the batch path's, word for word, because the two branches now answer the same way.
      if (failed > 0) {
        this.exitCode = 1
        this.logger.error(`${failed} tenant(s) failed to migrate`)
      }
      return
    }

    await this.migrateBatch(tenants, concurrency, extraMigrationPaths)
  }

  /**
   * Per-tenant migration directories contributed by installed satellites, folded in since
   * 2026-12-11 for the reason `tenant_healer.ts` states about its own call, where the field is
   * called MANDATORY "or a healed tenant would silently lose" these tables: this command passed no such field at all while `tenant:migrate`, which its own
   * description calls an alias for it, has always passed one, so the two left different databases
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

  /**
   * The per-tenant migration core, shared by the sequential (interactive) and the
   * parallel (batch) paths. Reports progress through `update` and THROWS on
   * failure; each caller decides how to render and isolate that.
   */
  private async migrateCore(
    tenant: TenantModelContract,
    update: (message: string) => void,
    extraMigrationPaths: string[]
  ): Promise<void> {
    const hooks = await app.container.make(HookRegistry)
    const driver = await getActiveDriver()

    // LIF-02. An operational command admits a tenant in any state, because four of the shipped
    // migration commands select with `includeDeleted: true` and no status filter and migrating a
    // provisioning tenant is how it becomes active.
    const scope = admitTenantScope({ tenant, entry: 'command', accepts: OPERATIONAL_ADMITS })
    update('Connecting to the tenant database')
    await driver.connect(scope, { bypassSoftCap: true })

    if (!this.dryRun) {
      await hooks.run('before', 'migrate', { tenant, direction: 'up' })
    }

    update('Running migrations')
    await driver.migrate(scope, {
      direction: 'up',
      disableLocks: this.disableLocks,
      dryRun: this.dryRun,
      extraMigrationPaths,
    })

    if (!this.dryRun) {
      await hooks.run('after', 'migrate', { tenant, direction: 'up' })
      await TenantMigrated.dispatch(tenant, 'up')
    }
  }

  private async migrateTenant(
    tenant: TenantModelContract,
    extraMigrationPaths: string[]
  ): Promise<boolean> {
    const tasks = this.ui.tasks({ verbose: this.verbose })
    let ok = true

    await tasks
      .add(`Migrating tenant "${tenant.name}": schema (${tenant.schemaName})`, async (task) => {
        try {
          await this.migrateCore(tenant, (message) => task.update(message), extraMigrationPaths)
          return 'completed'
        } catch (error) {
          ok = false
          return migrationTaskError(task, error)
        }
      })
      .run()

    return ok
  }

  /**
   * Run the batch through the bounded pool. Per-tenant failure isolation: one
   * tenant's failure is captured, never aborts the batch, and the run's exit code
   * reflects any failure so a CI/deploy step still fails loudly. Results preserve
   * input order for a deterministic summary.
   */
  private async migrateBatch(
    tenants: TenantModelContract[],
    concurrency: number,
    extraMigrationPaths: string[]
  ) {
    this.logger.info(`Migrating ${tenants.length} tenant(s) with concurrency ${concurrency}`)

    const outcomes = await mapWithConcurrency(tenants, concurrency, async (tenant) => {
      try {
        await this.migrateCore(
          tenant,
          (message) => (this.verbose ? this.logger.info(`[${tenant.name}] ${message}`) : undefined),
          extraMigrationPaths
        )
        this.logger.success(`migrated "${tenant.name}" (${tenant.schemaName})`)
        return { tenant, ok: true as const }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.logger.error(`failed "${tenant.name}" (${tenant.schemaName}): ${message}`)
        return { tenant, ok: false as const }
      }
    })

    const failed = outcomes.filter((o) => !o.ok)
    this.logger.info(`Migrated ${outcomes.length - failed.length}/${outcomes.length} tenant(s)`)
    if (failed.length > 0) {
      this.exitCode = 1
      this.logger.error(`${failed.length} tenant(s) failed to migrate`)
    }
  }
}
