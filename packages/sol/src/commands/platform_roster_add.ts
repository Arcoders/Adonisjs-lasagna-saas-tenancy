import { BaseCommand, args, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'
import { getConfig } from '../config.js'
import { centralTable } from '../isolation/unpublished/central_table.js'

/**
 * SCP-05's roster writer, and the reason the roster needs one at all.
 *
 * THE MIGRATION SEEDS THE SYSTEM PRINCIPALS AND NOTHING SEEDS THE OPERATORS. sol's own system call
 * sites are named in `platform-sessions.ledger.json`, so the migration can seed them from a file a
 * reviewer already reads; an operator principal is a fact about the host's own people and sol cannot
 * know one. Without this command the roster would be an admission control with an initial population
 * and no write path, which is close to what the hardening pass's closing round found and rejected:
 * an admission control whose benefit against reading tenant data it measures at ZERO [E3-D4], placed
 * in front of every cross-tenant read the platform performs, with no way to provision anybody.
 *
 * PROVISIONING IS ONE INSERT WITH NO DEPLOY AND NO MIGRATION, which is what makes the roster usable
 * during an incident rather than a change request [E3-C2]. It runs as the OWNER on the provisioning
 * connection, which is the only writer, for the same reason `sol:platform:revoke` does: the runtime
 * role holds no privilege on this relation, and if it did, any request could grant itself anything.
 *
 * THE ROSTER IS A CEILING PER PRINCIPAL AND NOT A DECISION PER SESSION [E3-C1]. The host's own
 * `platform.authorize` still narrows below it, and the session carries the intersection of three
 * things: what the call asked for, what the authorizer returned, and what the roster holds. So adding
 * a grant here does not grant it; it makes it reachable.
 *
 * WHAT IT CANNOT DO: deprovisioning does not close a session already open [E3-C2b]. Removing a row
 * stops the next session and `sol:platform:revoke` ends the current one, which is why the two commands
 * are separate and why this one's success message says so.
 */
export default class PlatformRosterAdd extends BaseCommand {
  static readonly commandName = 'sol:platform:roster:add'
  static readonly description =
    "Provision a platform principal and the grants it may hold, as the roster's owner"
  static readonly options: CommandOptions = { startApp: true }

  @args.string({ description: 'The principal: an operator id, or a system call site name' })
  declare principal: string

  @flags.array({
    description:
      'The grants this principal MAY hold, over the PlatformGrantRegistry vocabulary. Repeatable.',
  })
  declare grant: string[]

  @flags.string({ description: 'operator or system. Defaults to operator.' })
  declare kind: string

  @flags.string({ description: 'A note recorded beside the row, for whoever reads it next' })
  declare note: string

  @flags.string({ description: 'The provisioning connection to run as' })
  declare connection: string

  async run() {
    const kind = this.kind || 'operator'
    if (kind !== 'operator' && kind !== 'system') {
      this.logger.error(`--kind must be operator or system, got "${kind}".`)
      this.exitCode = 1
      return
    }

    if (!this.grant || this.grant.length === 0) {
      // A roster row with no grants makes every grant unreachable for this principal while reading as
      // a provisioned one, which is worse than no row: the refusal it produces would say
      // `roster-missing` about a principal the roster does carry.
      this.logger.error(
        'At least one --grant is required. A principal with no grants holds nothing and its ' +
          'sessions open with the empty set.'
      )
      this.exitCode = 1
      return
    }

    const connectionName = this.connection || getConfig().centralConnectionName

    // THE GRANT NAMES ARE NOT VALIDATED AGAINST THE REGISTRY HERE, and that is a real limit rather
    // than an oversight. `PlatformGrant` is `keyof PlatformGrantRegistry`, which is closed at each
    // consumer's COMPILE time over the augmentations that compilation includes, so the set this
    // process can see is the set the host's own build declares and a satellite installed elsewhere
    // declares grants this command would reject. A misspelling therefore lands as a row that matches
    // nothing, and what makes it visible is the `refused` audit row naming the withheld grant rather
    // than a check here. The engine cannot carry the vocabulary either, which the hardening pass
    // measured [E3-R1c].
    await db.connection(connectionName).rawQuery(
      // QUALIFIED since 2026-11-03, for the reason `central_table.ts` carries: unqualified, this
      // write landed in whichever schema headed the provisioning connection's `search_path`.
      `INSERT INTO ${centralTable('sol_platform_roster')} (principal_kind, principal_name, grants, note)
         VALUES (?, ?, ?, NULLIF(?, ''))
         ON CONFLICT (principal_kind, principal_name)
         DO UPDATE SET grants = EXCLUDED.grants, note = EXCLUDED.note`,
      [kind, this.principal, this.grant, this.note || '']
    )

    this.logger.success(
      `${kind} "${this.principal}" may hold: ${this.grant.join(', ')}. ` +
        `The host's platform.authorize still narrows below this, and a session already open is ` +
        `unaffected by this change.`
    )
  }
}
