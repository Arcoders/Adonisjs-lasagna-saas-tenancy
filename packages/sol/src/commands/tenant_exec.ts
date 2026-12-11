import { BaseCommand, args, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import type { TenantModelContract, TenantStatus } from '../types/contracts.js'
import { tenancy } from '../tenancy.js'
import { OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import { MAX_PLATFORM_SESSION_HORIZON_MS } from '../scope/horizon.js'
import type { PlatformSession } from '../types/platform_session.js'

/**
 * Run an arbitrary ace command in the context of one or more tenants. The
 * generic counterpart to `tenants:run` in `stancl/tenancy` for Laravel.
 *
 * For each tenant matching the filter, the inner command runs inside
 * `session.enterTenant(tenant, ..., fn)` so the active isolation driver routes
 * connections, AsyncLocalStorage logging is set, and any registered
 * bootstrappers fire. It used to be `tenancy.run`, and SCP-05 is why it is not:
 * this is a platform principal entering a tenant's data, so the authority is
 * recorded once per invocation and the entry once per tenant. It therefore needs
 * sol's central-plane session ledger to exist, which is one migration.
 *
 * Selection:
 *   --tenant=<id>     repeat or pass a comma list to target specific tenants
 *   (no flag)         iterate ALL tenants via `repo.each()` (memory-safe)
 *   --status=active   restrict to one or more statuses
 *
 * @example
 *   node ace tenant:exec list:routes
 *   node ace tenant:exec --tenant=abc make:migration users
 *   node ace tenant:exec --status=active --continue-on-error db:seed
 *   node ace tenant:exec --dry-run db:wipe --force
 */
export default class TenantExec extends BaseCommand {
  static readonly commandName = 'tenant:exec'
  static readonly description = 'Run any ace command inside one or more tenant contexts'
  static readonly options: CommandOptions = { startApp: true }

  @args.string({ description: 'Ace command to run for each tenant (e.g. db:seed)' })
  declare command: string

  @args.spread({
    description: 'Arguments and flags forwarded verbatim to the inner command',
    required: false,
  })
  declare commandArgs?: string[]

  @flags.array({
    alias: 't',
    flagName: 'tenant',
    required: false,
    description: 'Tenant ID(s) to target. Omit to iterate every tenant',
  })
  declare tenantsIds?: string[]

  @flags.array({
    flagName: 'status',
    required: false,
    description: 'Filter by status (active|provisioning|suspended|failed|deleted). Repeatable',
  })
  declare statuses?: string[]

  @flags.boolean({
    flagName: 'include-deleted',
    default: false,
    description: 'Include soft-deleted tenants in the iteration',
  })
  declare includeDeleted: boolean

  @flags.number({
    flagName: 'limit',
    required: false,
    description: 'Stop after N tenants (debugging / partial rollouts)',
  })
  declare limit?: number

  @flags.number({
    flagName: 'batch-size',
    required: false,
    description: 'Cursor batch size for whole-population iteration (default 100)',
  })
  declare batchSize?: number

  @flags.boolean({
    flagName: 'continue-on-error',
    default: false,
    description: 'Keep going when a tenant fails (default: stop on first failure)',
  })
  declare continueOnError: boolean

  @flags.boolean({
    flagName: 'dry-run',
    default: false,
    description: 'Print which tenants would run the command without executing it',
  })
  declare dryRun: boolean

  /**
   * One platform session per invocation, and the whole sweep inside it.
   *
   * THIS COMMAND IS THE ONE OPERATOR PATH SOL ROUTES ITSELF, which is SCP-05's fifth honest limit in
   * its own words: a host's jobs are the host's, and a job that calls `tenancy.run` records an
   * operator's work as the tenant's own unless it enters through `enterTenant`. So the command that
   * ships with sol and runs arbitrary code inside arbitrary tenants cannot be left to that rule.
   *
   * THE SOURCE IS A LITERAL AT THE CALL SITE AND THE SCAN REQUIRES IT. `check-platform-sessions.mjs`
   * rule 3 refuses a source held in a variable or built at runtime, because a system source's
   * grants and reason are chosen by the code that opens it and its line in
   * `platform-sessions.ledger.json` is the only review it gets. That line is `tenant-exec`, and it
   * carries exactly the one grant below.
   *
   * ONE SESSION FOR THE WHOLE SWEEP AND NOT ONE PER TENANT, which is section 7's decision 6: one
   * session per unit of work, and the unit of work here is the operator's command, not each tenant
   * it reaches. Each tenant still gets its own `tenant-entered` row naming it, so the trail is per
   * tenant while the authority is per invocation. The horizon is the platform maximum rather than
   * the five-minute default for the same reason this command used to ask for the scope maximum: the
   * command it runs is arbitrary and the operator chose it. A sweep that outlives an hour is
   * refused at its next entry and re-run, which is the outcome decision 6 names.
   *
   * IT OPENS EVEN FOR `--dry-run`, deliberately. A dry run enters no tenant and writes no
   * `tenant-entered` row, so the session row it leaves is accurate and nearly free; what it buys is
   * that an operator whose roster row does not carry `tenant:enter` finds out from a dry run instead
   * of from the first real one. The cost is the one SCP-05's additive field prices: this command
   * needs the central-plane migration to have run, on every path including the one that changes
   * nothing.
   */
  async run() {
    return tenancy.runAsPlatform(
      { system: { entry: 'command', name: 'tenant-exec' } },
      {
        grants: ['tenant:enter'],
        reason: `node ace tenant:exec ${this.command} ${(this.commandArgs ?? []).join(' ')}`.trim(),
        horizonMs: MAX_PLATFORM_SESSION_HORIZON_MS,
      },
      (session) => this.#sweep(session)
    )
  }

  async #sweep(session: PlatformSession) {
    const repo = await resolveTenantRepository()

    const allowedStatuses = this.#parseStatuses()
    let succeeded = 0
    let failed = 0
    let visited = 0
    let aborted = false

    const handle = async (tenant: TenantModelContract): Promise<boolean> => {
      visited++
      if (this.dryRun) {
        this.logger.info(
          `[dry-run] ${tenant.id} (${tenant.name}) → ace ${this.command} ${(this.commandArgs ?? []).join(' ')}`.trim()
        )
        return true
      }
      try {
        // SCP-05. It enters through the SESSION and no longer through `tenancy.run`, so the scope
        // carries the session as its actor, this tenant's own trail gets a `tenant-entered` row
        // naming the operator, and every statement inside is held against the ledger: an owner who
        // revokes the session mid-sweep stops the next statement rather than the next tenant.
        //
        // THE HORIZON IS NO LONGER NAMED HERE and that is not a loss. It used to ask for
        // `MAX_SCOPE_HORIZON_MS` per tenant; the scope now gets whatever is left of the session's
        // own hour, which is the bound SCP-05 states and is strictly tighter across a long sweep,
        // because the old spelling gave every tenant a fresh hour.
        await session.enterTenant(
          tenant,
          // LIF-02. Wide on purpose and narrowed by the operator instead: this command already
          // selects with `--status` and `--include-deleted`, so refusing here would make
          // `--status=suspended` unspellable, which is a flag it ships today. A platform session
          // widens who may enter and never which states may be entered, so this set still decides.
          {
            accepts: OPERATIONAL_ADMITS,
            bypassSoftCap: true,
          },
          async () => {
            const result = await this.kernel.exec(this.command, this.commandArgs ?? [])
            if (result.exitCode != null && result.exitCode !== 0) {
              throw new Error(`exit code ${result.exitCode}`)
            }
          }
        )
        this.logger.success(`${tenant.id} (${tenant.name}) ✓`)
        return true
      } catch (error: any) {
        this.logger.error(`${tenant.id} (${tenant.name}) ✗ ${error.message}`)
        return false
      }
    }

    if (this.tenantsIds && this.tenantsIds.length > 0) {
      // `@flags.array` does not split on commas while this flag's help text promises it does.
      const tenants = await repo.whereIn(
        this.tenantsIds
          .flatMap((id) => id.split(',').map((part) => part.trim()))
          .filter((id) => id.length > 0),
        this.includeDeleted
      )
      const filtered = allowedStatuses
        ? tenants.filter((t) => allowedStatuses.has(t.status))
        : tenants
      for (const tenant of filtered) {
        if (this.#hitLimit(visited)) break
        const ok = await handle(tenant)
        if (ok) succeeded++
        else {
          failed++
          if (!this.continueOnError) {
            aborted = true
            break
          }
        }
      }
    } else {
      // Whole-population path. Uses the cursor-paginated each() helper
      // so we don't load every tenant into memory at once.
      try {
        await repo.each(
          async (tenant) => {
            if (this.#hitLimit(visited)) {
              throw new Error('__limit_reached__')
            }
            const ok = await handle(tenant)
            if (ok) succeeded++
            else {
              failed++
              if (!this.continueOnError) {
                aborted = true
                throw new Error('__abort_on_error__')
              }
            }
          },
          {
            batchSize: this.batchSize,
            statuses: allowedStatuses ? ([...allowedStatuses] as TenantStatus[]) : undefined,
            includeDeleted: this.includeDeleted,
          }
        )
      } catch (error: any) {
        // Internal sentinels. Re-throw real errors.
        if (error?.message !== '__abort_on_error__' && error?.message !== '__limit_reached__') {
          throw error
        }
      }
    }

    this.logger.info(
      `Done: ${succeeded} succeeded, ${failed} failed, ${visited} visited` +
        (aborted ? ' (aborted on first failure — pass --continue-on-error to walk past)' : '')
    )
    if (failed > 0) this.exitCode = 1
  }

  #hitLimit(visited: number): boolean {
    return this.limit != null && this.limit >= 0 && visited >= this.limit
  }

  #parseStatuses(): Set<string> | undefined {
    if (!this.statuses || this.statuses.length === 0) return undefined
    return new Set(this.statuses.flatMap((s) => s.split(',').map((x) => x.trim())))
  }
}
