import { BaseCommand, args, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'
import { getConfig } from '../config.js'
import {
  designateRoleSql,
  liveDesignatedRolesSql,
  withdrawRoleSql,
} from '../isolation/unpublished/designated_role_writes.js'

/**
 * ISO-13's designation, and the reason it is a command rather than a configuration field.
 *
 * WHAT THE SET DOES. A platform claim is admitted only on a connection whose `session_user` names a
 * live row of `sol_platform_designated_roles`, and that clause is carried by all three functions a
 * claim reaches: the read, the unattributed write and the mint's own assert. So this relation is what
 * decides which PROCESSES may read across tenants, as opposed to which principals may, which is the
 * roster's question.
 *
 * WHY A COMMAND. The relation is owned by the owner of the session ledger and the runtime role holds
 * no privilege on it at all, which its migration writes out as an explicit `REVOKE ALL` rather than
 * assuming, for the reason SCP-05's own ledger gives: `ALTER DEFAULT PRIVILEGES` on the schema grants
 * DML on a relation created after it, and a host that set one would otherwise leave request-path code
 * able to designate ITSELF. So the writer runs on the provisioning connection, which is registered
 * only in the `console` environment and never in a web or worker process, and that is a property of
 * where the connection is registered rather than of anything this file does. It is the same shape
 * section 7's decision 9 gave revocation, and the reason is the one ISO-13 states: an act with no
 * interface is performed with hand-written SQL by whoever has the owner's credentials.
 *
 * A WITHDRAWAL IS AN UPDATE AND NEVER A DELETE. The relation is append-only and the engine enforces
 * it with a trigger that refuses a `DELETE` or `TRUNCATE` to the owner included, so "who designated
 * this role, who withdrew it and when" survives the withdrawal [F6-R1, F6-R2, F6-R3].
 *
 * WHAT THIS COMMAND CANNOT TELL YOU, said plainly because an operator narrowing a host needs to know.
 * The set stores a role NAME, so a rename or a rotation orphans a row and a REUSED name silently
 * designates a new role. Nothing here can see that; `16-health-doctor.md`'s HLT-04 reports a
 * designated role that no longer exists, which is the half of the problem that is detectable.
 *
 * AND WHAT DESIGNATING IS NOT: it is not granting. A role that is designated but was never granted the
 * shared plane fails its sweep with the same `42501` the clause itself raises [F6-P2, F6-P3, F6-P4],
 * which is why the renderer grants the plane to every live designated role in the same pass as the
 * runtime role. A role designated after that migration ran needs the grant too.
 */
export default class PlatformDesignate extends BaseCommand {
  static readonly commandName = 'sol:platform:designate'
  static readonly description =
    'Designate a database role as one a cross-tenant read may be presented on, or withdraw it'
  static readonly options: CommandOptions = { startApp: true }

  @args.string({
    description:
      'The database role, as `SELECT session_user` answers it on the connection that will sweep',
    required: false,
  })
  declare role: string

  @flags.string({ description: 'Why this role may read across tenants, recorded on the row' })
  declare reason: string

  @flags.boolean({
    description: 'Withdraw the role instead, which updates the row and never deletes it',
  })
  declare withdraw: boolean

  @flags.boolean({ description: 'List the live designations and write nothing' })
  declare list: boolean

  @flags.string({
    description:
      'The provisioning connection to run as. Defaults to the central connection, which is right ' +
      'only where that connection is the owner.',
  })
  declare connection: string

  async run() {
    const config = getConfig()
    const connectionName = this.connection || config.centralConnectionName
    const schema = config.centralSchemaName
    const conn = db.connection(connectionName)

    if (this.list) {
      const rows = rowsOf(await conn.rawQuery(liveDesignatedRolesSql(schema)))
      if (rows.length === 0) {
        // AN EMPTY SET IS NOT A NARROWED HOST, IT IS A REFUSED ONE, and the difference is worth a
        // sentence here because it is invisible from outside: with no live row every cross-tenant read
        // on this host is refused [F2-U1], whatever session is open and whatever grants it holds.
        this.logger.warning(
          `No live designation on "${connectionName}". Every read across tenants on this host is ` +
            `refused, whatever session is open: the clause admits a claim only on a connection whose ` +
            `session_user names a live row. Designate the role your sweeps connect as.`
        )
        return
      }
      for (const row of rows) {
        this.logger.info(`${String(row.role_name)}  ${String(row.reason ?? '')}`)
      }
      return
    }

    if (!this.role) {
      this.logger.error('A role is required: sol:platform:designate <role> --reason "..."')
      this.exitCode = 1
      return
    }

    if (this.withdraw) {
      const withdrawn = rowsOf(await conn.rawQuery(withdrawRoleSql(schema), [this.role]))
      if (withdrawn.length === 0) {
        // Idempotent, and reported as the state rather than as an error: the postcondition the
        // operator wanted, that this role cannot be swept from, already holds. The two reasons it can
        // be empty are named so they do not have to be guessed.
        this.logger.info(
          `"${this.role}" holds no live designation on "${connectionName}". It was never designated, ` +
            `or it was already withdrawn. Either way a claim presented on it is refused.`
        )
        return
      }
      this.logger.success(
        `"${this.role}" is withdrawn. Its next read across tenants is refused. The row stays, with ` +
          `who designated it and who withdrew it.`
      )
      return
    }

    if (!this.reason) {
      // Required, for the reason SCP-05's revoke command gives about its own: the most privileged
      // rows the platform writes are exactly where an optional justification leaves a fact with no
      // cause, and this row says which processes may read every tenant.
      this.logger.error(
        'A --reason is required: the row records why this role may read across tenants, and a reader ' +
          'of the set has to be able to tell a deliberate narrowing from sol own seeding.'
      )
      this.exitCode = 1
      return
    }

    const inserted = rowsOf(await conn.rawQuery(designateRoleSql(schema), [this.role, this.reason]))
    if (inserted.length === 0) {
      // `DO NOTHING` and not an upsert, so this branch covers two states and names both: the role is
      // already live, or it carries a withdrawn row and the partial index admits a fresh designation.
      // Neither is an error and the exit code stays 0.
      this.logger.info(
        `"${this.role}" is already designated on "${connectionName}", so nothing was written. Its ` +
          `existing row keeps the reason and the operator it was designated with.`
      )
      return
    }

    this.logger.success(
      `"${this.role}" may now have a cross-tenant read presented on it. Being designated is not ` +
        `being GRANTED: if this role was not granted the shared plane, its sweep still fails with ` +
        `42501. Run the plane migration again, or grant it, before relying on this.`
    )
  }
}

/** Lucid returns a bare array on some drivers and a `rows` envelope on others. */
function rowsOf(result: unknown): Array<Record<string, unknown>> {
  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] })?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}
