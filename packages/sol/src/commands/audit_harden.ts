import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'
import {
  readImmutabilityTriggers,
  type TriggerCatalogReader,
} from '../audit/immutability_triggers.js'
import { renderAllImmutabilityTriggers } from '../audit/immutability_trigger_install.js'
import {
  digestDisagreements,
  matrixVerdicts,
  slotAddress,
} from '../audit/unpublished/immutability_trigger_verdict.js'
import { getConfig } from '../config.js'

/**
 * WRM-05's artefact: put every chain table's immutability triggers into the shape the boot refuses
 * without, on the connection whose credential can.
 *
 * WHY A COMMAND AND NOT A MIGRATION, which is the whole reason this file exists. Migrations ship as
 * STUBS published into a host's own repository, and WRM-05's verdict field says sol never republishes
 * one a host already took: a host that ran `create_tenant_audit_logs_table` months ago will never
 * receive a regenerated copy, so a shape requirement delivered as a stub edit reaches new hosts only.
 * Every existing host's triggers were created with `CREATE TRIGGER` and therefore read `tgenabled =
 * 'O'`, which does not fire in a session whose `session_replication_role` is `replica` (**observed**,
 * `_evidence/wave8-2026-12-01/RESULT-w4.txt`, W4-08 to W4-10). This is the artefact that moves them,
 * and `20-execution.md`'s twelfth ordering sequences it before the boot's refusal for exactly that
 * reason: a refusal with no route is an outage, not a control.
 *
 * WHY IT RUNS ON THE PROVISIONING CONNECTION. `ALTER TABLE ... ENABLE ALWAYS TRIGGER` and
 * `CREATE TRIGGER` are the table owner's to run, and after the split `20-execution.md`'s ordering 12
 * asks for, the owner's credentials live in the `console` environment and nowhere else. That is a
 * property of where the connection is registered rather than of anything this file does, which is the
 * same footing `sol:platform:designate` stands on.
 *
 * IT IS IDEMPOTENT AND THE IDEMPOTENCE IS MEASURED, not asserted: `ENABLE ALWAYS` applied to a trigger
 * already `'A'` succeeds and changes nothing (W4-11, W4-12), and every `CREATE TRIGGER` is preceded by
 * a `DROP TRIGGER IF EXISTS`. So running it twice is a no-op and running it on a half-repaired host
 * finishes the repair.
 *
 * ONE TRANSACTION, AND THAT CLOSES THE ONLY WINDOW THIS REPAIR HAS. Each trigger is dropped before it
 * is recreated, because `CREATE TRIGGER` has no `OR REPLACE` and a `WHEN` clause an attacker added
 * cannot be removed any other way, so between the two statements the table has no guard. `DROP
 * TRIGGER` takes an `ACCESS EXCLUSIVE` lock, so inside one transaction no other session can write in
 * that window; the transaction is therefore part of the control rather than tidiness.
 *
 * IT REPORTS WHAT IT CHANGED BY READING THE CATALOG BEFORE AND AFTER, which is the half a count of
 * statements cannot give. The statements are unconditional, so "17 statements ran" says nothing about
 * what was wrong; the two reads say which slots moved out of which state, which is what an operator
 * running this on a fleet needs. `--check` does the first read and stops, so a host can be inspected
 * without being changed.
 */
export default class AuditHarden extends BaseCommand {
  static readonly commandName = 'sol:audit:harden'
  static readonly description =
    "Put every chain table's immutability triggers into the shape WRM-05 requires, and report what moved"

  static readonly options: CommandOptions = { startApp: true }

  @flags.boolean({
    description: 'Read and report the current trigger shapes, and change nothing',
  })
  declare check: boolean

  @flags.string({
    description:
      'The provisioning connection to run as. Defaults to the backoffice connection, which is right ' +
      'only where that connection owns the chain tables.',
  })
  declare connection: string

  async run() {
    const config = getConfig()
    const connectionName = this.connection || config.backofficeConnectionName
    const schema = config.backofficeSchemaName
    const conn = db.connection(connectionName)
    const reader = conn as unknown as TriggerCatalogReader

    const before = await readImmutabilityTriggers(reader, schema)
    const report = (
      label: string,
      matrix: Awaited<ReturnType<typeof readImmutabilityTriggers>>
    ) => {
      for (const { table, role, observation, verdict } of matrixVerdicts(matrix)) {
        const where = slotAddress(schema, table, role)
        const state =
          observation.kind === 'found'
            ? `${observation.enablement} ${observation.timing} ${observation.level}${observation.conditional ? ' WHEN' : ''}`
            : observation.kind
        this.logger.info(`${label}  ${where}  ${state}  [${verdict.kind}]`)
      }
    }

    report('before', before)

    // THE UNREADABLE CASE STOPS THE COMMAND AND DOES NOT RUN THE DDL, which is the posture a repair
    // tool owes: the statements below would probably fail too, and an operator who cannot be told what
    // the catalog holds should not be told what was changed either.
    const unreadable = matrixVerdicts(before).filter(
      ({ observation }) => observation.kind === 'unreadable'
    )
    if (unreadable.length > 0) {
      this.logger.error(
        `sol could not read the trigger catalog on "${connectionName}": ` +
          `${unreadable.map(({ observation }) => (observation.kind === 'unreadable' ? observation.why : '')).join('; ')}. ` +
          `Nothing was changed.`
      )
      this.exitCode = 1
      return
    }

    const absent = matrixVerdicts(before).filter(
      ({ observation }) => observation.kind === 'no-such-relation'
    )
    if (absent.length > 0) {
      // A FRESH HOST IS NOT A BROKEN ONE. The install statements would fail on a relation that does
      // not exist, and the repair is the migration rather than this command.
      this.logger.error(
        `${absent.length} chain-table slot(s) name a relation this host does not have, so sol's ` +
          `migrations have not run here. Run them first; nothing was changed.`
      )
      this.exitCode = 1
      return
    }

    for (const { table, digests } of digestDisagreements(before)) {
      // REPORTED BEFORE THE REPAIR, because the repair replaces the function and the evidence with it.
      // A table's three triggers point at that table's single `_no_mutate`, so two digests on one
      // table is somebody having repointed a trigger, and after `CREATE OR REPLACE FUNCTION` runs
      // there is nothing left to see.
      this.logger.warning(
        `${schema}.${table}'s triggers point at ${digests.length} different function bodies, which ` +
          `sol's own install never produces: its three triggers share one function. Somebody has ` +
          `repointed or replaced one of them. This command is about to replace that function, so ` +
          `record these digests now if you want them: ${digests.join(', ')}`
      )
    }

    if (this.check) {
      this.logger.info('--check: nothing was changed.')
      return
    }

    const statements = renderAllImmutabilityTriggers()
    await conn.transaction(async (trx) => {
      for (const statement of statements) await trx.rawQuery(statement)
    })

    const after = await readImmutabilityTriggers(reader, schema)
    report('after ', after)

    const moved = matrixVerdicts(after).filter(({ table, role, verdict }) => {
      const was = matrixVerdicts(before).find((row) => row.table === table && row.role === role)
      return was !== undefined && was.verdict.kind !== verdict.kind
    })
    const still = matrixVerdicts(after).filter(({ verdict }) => verdict.kind !== 'refusing')

    if (still.length === 0) {
      this.logger.success(
        `Every chain-table trigger slot on "${connectionName}" now refuses its command: ` +
          `${moved.length} slot(s) moved, ${statements.length} statement(s) ran in one transaction.`
      )
      return
    }
    // NOT A SUCCESS AND NOT A CRASH. The statements ran and something still does not refuse, which is
    // a state an operator has to see rather than a line that scrolls past under a green tick.
    this.logger.warning(
      `${still.length} chain-table trigger slot(s) still do not refuse their command after the ` +
        `install: ${still.map(({ table, role, verdict }) => `${slotAddress(schema, table, role)} [${verdict.kind}]`).join(', ')}. ` +
        `${moved.length} slot(s) moved.`
    )
    this.exitCode = 1
  }
}
