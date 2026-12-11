import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { getConfig } from '../config.js'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import type { TenantModelContract } from '../types/contracts.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { admitTenantScope } from '../scope/active_tenant_scope.js'

export default class TenantSeed extends BaseCommand {
  static readonly commandName = 'tenant:seed'
  static readonly description =
    'Run Lucid seeders against one or more tenant schemas (delegates to db:seed per tenant)'
  static readonly options: CommandOptions = { startApp: true }

  @flags.array({
    alias: 't',
    flagName: 'tenant',
    description: 'Tenant ID(s) to seed; omit to seed every active tenant',
  })
  declare tenant?: string[]

  @flags.array({
    alias: 'f',
    flagName: 'files',
    description: 'Cherry-pick seeder file(s) by relative path; passed through to db:seed',
  })
  declare files?: string[]

  @flags.boolean({
    flagName: 'continue-on-error',
    default: false,
    description: 'Keep seeding remaining tenants when one fails (default: stop on first failure)',
  })
  declare continueOnError: boolean

  async run() {
    const repo = await resolveTenantRepository()

    const allActive = await repo.all({ statuses: ['active'] })
    // `@flags.array` does not split on commas while this flag's help text promises it does.
    const asked = this.tenant
      ?.flatMap((id) => id.split(',').map((part) => part.trim()))
      .filter((id) => id.length > 0)
    const tenants = asked?.length ? allActive.filter((t) => asked.includes(t.id)) : allActive

    if (tenants.length === 0) {
      this.logger.info('No matching active tenants found.')
      return
    }

    let succeeded = 0
    let failed = 0

    for (const tenant of tenants) {
      const ok = await this.#seedTenant(tenant)
      if (ok) succeeded++
      else failed++
      if (!ok && !this.continueOnError) break
    }

    this.logger.info(`Done: ${succeeded} succeeded, ${failed} failed`)
    if (failed > 0) this.exitCode = 1
  }

  async #seedTenant(tenant: TenantModelContract): Promise<boolean> {
    const connName = `${getConfig().tenantConnectionNamePrefix}${tenant.id}`

    try {
      const driver = await getActiveDriver()
      // LIF-02. Narrow on purpose: this command already selects `statuses: [`active`]`, so the
      // only tenant it can be handed is a serving one and a wider set would be a declaration
      // nobody needs. `bypassSoftCap` stays: don't let request-path backpressure refuse a seed.
      const scope = admitTenantScope({ tenant, entry: 'command', accepts: ['serve'] })
      await driver.connect(scope, { bypassSoftCap: true })
    } catch (error: any) {
      this.logger.error(`Could not open connection for ${tenant.id}: ${error.message}`)
      return false
    }

    this.logger.log('')
    this.logger.log(this.colors.bold(`▸ Seeding ${tenant.id} (${tenant.name})`))

    const argv: string[] = ['--connection', connName]
    if (this.files?.length) {
      for (const f of this.files) argv.push('--files', f)
    }

    const result = await this.kernel.exec('db:seed', argv)
    return result.exitCode === 0
  }
}
