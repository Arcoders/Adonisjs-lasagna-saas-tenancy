import { BaseCommand, args, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import { auditCliAction } from './audit_cli_action.js'
import InstallTenant from '../jobs/install_tenant.js'
import TenantCreated from '../events/tenant_created.js'

export default class CreateTenant extends BaseCommand {
  static readonly commandName = 'tenant:create'
  static readonly description = 'Create a new tenant and queue schema provisioning'
  static readonly options: CommandOptions = { startApp: true }

  @args.string({ description: 'Tenant name' })
  declare name: string

  @args.string({ description: 'Tenant contact email' })
  declare email: string

  @flags.string({ description: 'Acting admin id recorded in the audit log (default: system)' })
  declare admin?: string

  async run() {
    const repo = await resolveTenantRepository()

    const task = this.ui.tasks()
    let createdTenantId: string | null = null
    // The dispatch's own outcome, because `createdTenantId` answers a DIFFERENT question. See the
    // tail of this method for what reading the row's existence as the job's existence cost.
    let dispatched = false

    await task
      .add(`Creating tenant "${this.name}"`, async (t) => {
        try {
          const tenant = await repo.create({
            name: this.name,
            email: this.email,
            status: 'provisioning',
          })
          createdTenantId = tenant.id
          await TenantCreated.dispatch(tenant)
          t.update(`Tenant created — ID: ${tenant.id}`)
          return 'completed'
        } catch (error) {
          return t.error(error.message)
        }
      })
      .add('Queuing schema provisioning', async (t) => {
        if (!createdTenantId) return t.error('Tenant creation failed; skipping dispatch')
        try {
          await InstallTenant.dispatch({ tenantId: createdTenantId })
          dispatched = true
          t.update('Install job dispatched')
          return 'completed'
        } catch (error) {
          return t.error(error.message)
        }
      })
      .run()

    if (createdTenantId === null) return

    // THE CONDITION USED TO BE `if (createdTenantId)` AND THE SENTENCE BELOW IT IS ABOUT THE JOB,
    // so a failed dispatch printed `Schema provisioning queued` and exited 0: the operator was told
    // the work was on a queue when nothing had been enqueued, with a line of task output above it
    // as the only contrary signal. That is the R6 shape, an absence reported as a value, and it had
    // shipped. It was found by the first spec in this repository that RUNS this command, because no
    // gate here can read a sentence against the condition that guards it.
    //
    // WHAT A FAILED DISPATCH DOES NOW, by the user's decision of 2026-12-11: the row is reverted,
    // the operator is told the truth, and `exitCode` is 1 so a script cannot read success.
    //
    // **THE REVERT IS A SOFT DELETE AND NOT A ROW REMOVAL, because the published contract has no
    // delete.** `TenantRepositoryContract` offers `create`, the finders and `each`, and the only
    // write a model exposes is `save()` over `status` and `deletedAt`. So the revert is the same
    // pair `tenant:destroy` writes, under the same invariant it names: `deletedAt` and `status`
    // move together. The row survives and is unreachable, which is the semantics the rest of this
    // kernel already gives a destroyed tenant, and a host that wants it gone runs
    // `tenant:purge-expired` as it would for any other soft-deleted tenant. Reaching around the
    // contract to hard-delete would make this command the only writer in the package that does.
    if (!dispatched) {
      const { DateTime } = await import('luxon')
      try {
        const tenant = await repo.findByIdOrFail(createdTenantId)
        tenant.deletedAt = DateTime.now()
        tenant.status = 'deleted'
        await tenant.save()
        this.logger.error(
          `Tenant "${this.name}" was created and its provisioning job could NOT be queued, ` +
            `so the tenant has been soft-deleted and nothing is pending. Fix the queue and run ` +
            `"node ace tenant:create" again.`
        )
      } catch (revertError) {
        // Worse than the failure it is handling, so it gets its own sentence rather than the
        // generic one: the row exists, nothing will provision it, and the revert did not land
        // either, so the operator has to act by hand and needs the id to do it with.
        this.logger.error(
          `Tenant "${this.name}" (${createdTenantId}) was created, its provisioning job could NOT ` +
            `be queued, AND the automatic revert failed: ${revertError.message}. The tenant is ` +
            `live and unprovisioned; soft-delete it with "node ace tenant:destroy ${createdTenantId}".`
        )
      }
      await auditCliAction(this.logger, {
        tenantId: createdTenantId,
        action: 'admin:tenant:create',
        adminId: this.admin,
        metadata: { name: this.name, status: 'deleted', dispatched: false, reverted: true },
      })
      this.exitCode = 1
      return
    }

    // The task UI owns the create/dispatch flow; record the attributed audit
    // row only once the tenant id is known and the row really exists.
    await auditCliAction(this.logger, {
      tenantId: createdTenantId,
      action: 'admin:tenant:create',
      adminId: this.admin,
      metadata: { name: this.name, status: 'provisioning' },
    })
    this.logger.info('Schema provisioning queued. Run "node ace queue:work" to process it.')
  }
}
