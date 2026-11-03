import { BaseCommand, args, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'
import { getConfig } from '../config.js'
import { centralTable } from '../isolation/unpublished/central_table.js'

/**
 * SCP-05's revocation, and the reason it is a command rather than a method.
 *
 * ENDING ANOTHER PRINCIPAL'S SESSION IS NOT A RUNTIME OPERATION, which is section 7's decision 9 and
 * is argued from the role rather than from taste. The runtime role is what every request and job runs
 * as, so a `revoke(id)` the runtime role could call would let any request end any operator's session
 * from an id it read out of an audit row. The holder ends its own session through the object that
 * carries the secret, and everyone else goes through this command, which runs on the provisioning
 * connection `06-isolation.md`'s ISO-15 names, as the relations' OWNER.
 *
 * THE CONNECTION IS REGISTERED ONLY IN THE `console` ENVIRONMENT, never in a web or worker process,
 * which the review's third panel is why (panel 3, advocate-5): without that, request and job code
 * could open it and act as the owner, and ISO-15 refuses a serving boot that carries it. So this
 * command cannot be reached from a request path at all, and that is a property of where the connection
 * is registered rather than of anything this file does.
 *
 * WHAT IT DOES NOT DO, said plainly because an operator reaching for it during an incident needs to
 * know. Revocation is per STATEMENT, not retroactive: it stops the next statement on the shared plane
 * and, through the adapter's check, in an operator's tenant scope, and it does not recall rows already
 * returned to the application. It also does not deprovision the principal, so the same principal
 * opens a new session immediately; removing it from the roster is what stops that, and even then a
 * session already open is unaffected [E3-C2b]. The one-hour maximum is what bounds a session nobody
 * can reach.
 *
 * THE ALTERNATIVE KEPT VISIBLE, per section 7, is a revoke function the runtime role may call when its
 * own transaction carries a platform claim with a revoke grant. It would put revocation in the admin's
 * hands at request time and would add a fifth kernel grant, and it waits for a measured need.
 */
export default class PlatformRevoke extends BaseCommand {
  static readonly commandName = 'sol:platform:revoke'
  static readonly description = "Revoke a platform session by id, as the session ledger's owner"
  static readonly options: CommandOptions = { startApp: true }

  @args.string({ description: 'The platform session id, as an audit row carries it' })
  declare id: string

  @flags.string({ description: 'Why it is being revoked, recorded on the closure row' })
  declare reason: string

  @flags.string({
    description:
      'The provisioning connection to run as. Defaults to the central connection, which is right ' +
      'only where that connection is the owner.',
  })
  declare connection: string

  async run() {
    if (!this.reason) {
      // Required, for the reason SCP-02 makes `unscoped`'s reason required: the most privileged rows
      // the platform writes are exactly where an optional justification leaves a fact with no cause.
      this.logger.error(
        'A --reason is required: the closure row records why the session was ended.'
      )
      this.exitCode = 1
      return
    }

    const connectionName = this.connection || getConfig().centralConnectionName

    // The closure is written by the OWNER, directly against the relation, which is the one write path
    // in this design that does not go through a definer function. It does not need one: the owner is
    // already the role those functions run as, and a function would only re-enter the same privilege
    // from a connection no serving process holds.
    const result = await db.connection(connectionName).rawQuery(
      // BOTH RELATIONS ARE QUALIFIED, which `check-rls-scope-choke.mjs`'s landing is what surfaced.
      // They were unqualified until 2026-11-03, so this write landed in whichever schema headed the
      // provisioning connection's `search_path`: the same absence-class defect ISO-10 closed in two
      // stubs and wave 4 found as a fourth in SCP-05's ledger stub. No gate can see it, because
      // ISO-10's scan looks for a hardcoded NAME and this shape is the absence of one.
      `INSERT INTO ${centralTable('sol_platform_session_closures')}
         (session_id, cause, reason, closed_at, closed_by)
         SELECT s.id, 'revoked', ?, clock_timestamp(), session_user
           FROM ${centralTable('sol_platform_sessions')} s
          WHERE s.id = ?
       ON CONFLICT (session_id) DO NOTHING
       RETURNING session_id`,
      [this.reason, this.id]
    )

    const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] })?.rows) ?? []
    if (rows.length === 0) {
      // Three states collapse into this one message and the message names all three, because an
      // operator who typed an id and got "nothing happened" has to be able to tell them apart without
      // reading the ledger: no such session, or one already closed. Neither is an error, so the exit
      // code stays 0: the postcondition the operator wanted, that this session is not open, holds.
      this.logger.info(
        `No open session ${this.id} on "${connectionName}". It does not exist, or it was already ` +
          `closed or revoked. Either way it is not open.`
      )
      return
    }

    this.logger.success(
      `Session ${this.id} is revoked. Its next statement on any connection fails.`
    )
  }
}
