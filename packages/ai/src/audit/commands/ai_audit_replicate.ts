import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { getConfig } from '@adonisjs-lasagna/sol'
import AiAuditReplicator from '../ai_audit_replicator.js'
import {
  replicationStanding,
  tenantsByStanding,
  unprotectedRows,
  worstReplicationStanding,
} from '../audit_replication.js'

/**
 * Replicate the append-only AI audit chain to the host's off-site destination, and
 * record what is provably there.
 *
 * The chain is already hash-linked and trigger-protected, and a superuser can still
 * drop all of it. This command does not stop that; it moves the evidence. After a run,
 * the checkpoint states: every row of this tenant up to seq N exists off this box under
 * receipt R, with chain head C. That is the sentence an auditor asks for, and it is one
 * a loose file export cannot produce.
 *
 * Fail-closed, and it is the ordinary case that makes this worth stating: a sink that
 * throws, hangs past its deadline, or hands back an unusable receipt exits non-zero and
 * does NOT advance the checkpoint. Re-running resumes from the last confirmed mark, so
 * a bad afternoon costs a repeated batch rather than a hole. Deliberately not
 * transactional across tenants either: one tenant's failing destination must not
 * un-confirm another tenant's rows that genuinely landed.
 *
 * Scheduling is yours. `node ace tenant:ai:audit:replicate || alert` in the same cron
 * that runs `tenant:ai:audit:verify`; the window of unprotected rows is that interval,
 * which is the honest cost of not replicating inside the request.
 */
export default class AiAuditReplicate extends BaseCommand {
  static readonly commandName = 'tenant:ai:audit:replicate'
  static readonly description =
    'Replicate the AI audit chain off-site in chain order and advance a receipted high-water mark (fail-closed)'
  static readonly options: CommandOptions = { startApp: true }

  @flags.string({
    flagName: 'tenant',
    description: 'Replicate a single tenant (uuid); omit for every tenant with audit rows',
  })
  declare tenant?: string

  async run() {
    const ai = getConfig().ai
    if (!ai || ai.audit?.enabled === false) {
      this.logger.log(
        'AI audit is disabled (config.ai.audit.enabled = false); there is no chain to replicate.'
      )
      return
    }

    const replicator = await this.app.container.make(AiAuditReplicator)
    if (!replicator.configured) {
      // Not a failure, and said out loud rather than exited quietly. An operator who
      // scheduled this before wiring the sink should learn it here, not from an audit.
      this.logger.error(
        'No replication sink is configured, so nothing can be replicated off-site. ' +
          'Set config.ai.audit.replication.sink to a function (batch) => Promise<{ receipt }> ' +
          'that writes to storage you control. This library cannot verify that destination is ' +
          'immutable; that part stays yours.'
      )
      this.exitCode = 1
      return
    }

    // A named tenant is replicated whether or not it currently has rows; without one,
    // the tenant list comes from the chain itself rather than from the tenant table.
    // Replication is about rows that exist, and a tenant with no audit row has nothing
    // to put off-site.
    const positions = await replicator.positions()
    const tenants =
      this.tenant !== undefined ? [this.tenant] : positions.map((position) => position.tenantId)

    if (tenants.length === 0) {
      this.logger.log('No tenant has AI audit rows yet; nothing to replicate.')
      return
    }

    let failures = 0
    let totalRows = 0
    for (const tenantId of tenants) {
      const result = await replicator.replicateTenant(tenantId)
      totalRows += result.rows
      if (result.failure !== null) {
        failures++
        // The confirmed mark is reported on the failure line too. It is the number that
        // says how much IS protected, which is the first thing an operator reading this
        // at 3am needs, and the number the next run will resume from.
        this.logger.error(
          `tenant ${tenantId}: replication STOPPED at seq ${result.replicatedSeq} — ${result.failure}. ` +
            `${result.rows} row(s) landed in this run; the checkpoint was not advanced past the failed batch.`
        )
        continue
      }
      if (result.rows === 0) {
        this.logger.log(`tenant ${tenantId}: already up to date at seq ${result.replicatedSeq}.`)
        continue
      }
      this.logger.success(
        `tenant ${tenantId}: replicated ${result.rows} row(s) in ${result.batches} batch(es) ` +
          `up to seq ${result.replicatedSeq} (receipt ${result.receipt}).`
      )
    }

    // The lag AFTER the run, read fresh rather than derived from what this run did: rows
    // committed while the run was walking are real lag, and a number computed from this
    // run's own arithmetic would report zero while the chain had already moved on.
    const remaining = await replicator.positions()
    const counts = tenantsByStanding(remaining)
    if (counts.behind > 0) {
      const worst = worstReplicationStanding(
        remaining.filter((position) => replicationStanding(position).kind === 'behind')
      )
      this.logger.log(
        `${counts.behind} tenant(s) still behind, worst lag ${unprotectedRows(worst)} row(s). ` +
          'Rows written since the last confirmed batch are not off-site yet.'
      )
    }
    // ABOVE HEAD IS REPORTED BY THIS COMMAND TOO, and it exits 1 for it. The run itself did
    // nothing wrong, which is why it is not counted among `failures`, but a mark above the
    // surviving head means rows this command previously confirmed are no longer in the database it
    // just read. A replication command that notices that and says nothing is the signal the whole
    // feature exists to provide, withheld at the one moment it is being looked at.
    if (counts.above_head > 0) {
      this.logger.error(
        `${counts.above_head} tenant(s) have a replication mark ABOVE their surviving chain head: ` +
          'rows confirmed off-site under a stored receipt are gone from this database. The ' +
          'off-site copy is the evidence now. Run `node ace tenant:doctor` for the per-tenant ' +
          'breakdown and re-walk the exported segment before anything else touches this chain.'
      )
      this.exitCode = 1
    }

    if (failures > 0) {
      this.logger.error(
        `${failures} tenant(s) failed to replicate; ${totalRows} row(s) landed overall. ` +
          'Re-run to resume from the last confirmed mark (a repeated batch is harmless, a gap is not).'
      )
      this.exitCode = 1
    }
  }
}
