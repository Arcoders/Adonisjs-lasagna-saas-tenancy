import { getConfig } from '../config.js'
import { IMMUTABLE_TABLES, type ImmutableTable } from './immutable_tables.js'
import {
  dropImmutabilityTriggerStatements,
  immutabilityTriggerStatements,
} from './unpublished/immutability_trigger_ddl.js'

/**
 * WRM-05's generated install: the statements that put a chain table's immutability triggers into the
 * shape the boot check requires, published so a migration stub and `sol:audit:harden` render the same
 * text.
 *
 * WHY A PUBLISHED FACE OVER AN `unpublished/` RENDERER, which is the arrangement
 * `audit_chain_install.ts` already has and the reason is MFT-07's. The statement text lives in
 * `audit/unpublished/immutability_trigger_ddl.ts`, which no entry publishes, and a migration stub is a
 * file on the HOST'S disk importing `@adonisjs-lasagna/sol/audit`: it cannot reach an unpublished
 * sibling, and MFT-07 is explicit that a published entry does not re-export from outside the
 * directory it owns. This module owns no statement text of its own and delegates every one, so there
 * is still exactly one place each is written.
 *
 * THE SCHEMA IS READ HERE AND NOT PASSED BY THE CALLER, which is ISO-10's rule. A migration runs when
 * the host runs it and the configured schema is readable then; a stub that interpolated a schema would
 * have whatever `configure` saw baked into the host's repository, which is how three places came to
 * disagree about one name in the old core.
 *
 * WHAT REPLACES WHAT, said plainly because the two stubs it supersedes are already on every host's
 * disk. Both carried their own copy of the function and the three `CREATE TRIGGER` statements, and
 * neither emitted `ENABLE ALWAYS`, so on every host that took either stub the triggers do not fire in
 * a session whose `session_replication_role` is `replica` (**observed**,
 * `_evidence/wave8-2026-12-01/RESULT-w4.txt` W4-08 to W4-10). The stubs call this now, and a host that
 * published its copy months ago never receives a regenerated stub, which is why `sol:audit:harden`
 * exists and why the boot's refusal is paired with `isolation.acknowledgeUnhardenedAuditTriggers`
 * rather than shipped bare: a refusal on a state no artefact sol publishes can reach is an outage
 * rather than a control.
 */

/**
 * The install statements for one chain table, in the order they must run.
 *
 * `table: ImmutableTable` IS THE MEMBERSHIP FORCE AND THE ONLY ONE WRM-05 HAS. A stub asking for a
 * relation the array does not carry does not compile, so a table cannot receive triggers from sol
 * without joining `IMMUTABLE_TABLES` first, and the boot check then reads it because it reads the
 * array. The other direction is not forced and `immutable_tables.ts` says so where the array is
 * declared: nothing drags a table a host triggered by hand into it.
 *
 * RUN THEM IN A TRANSACTION. Each trigger is dropped before it is recreated, because `CREATE TRIGGER`
 * has no `OR REPLACE` and a `WHEN` clause somebody added cannot be removed otherwise, so between the
 * two there is an instant with no guard. `DROP TRIGGER` takes an `ACCESS EXCLUSIVE` lock on the table,
 * so inside one transaction no other session can write in that window; outside one, a host has a
 * window and this sentence is the only thing that says so.
 */
export function renderImmutabilityTriggers(table: ImmutableTable): readonly string[] {
  return immutabilityTriggerStatements(getConfig().backofficeSchemaName, table)
}

/**
 * The install statements for every member of `IMMUTABLE_TABLES`, which is what `sol:audit:harden`
 * runs and what makes the array the generator's own subject.
 *
 * It is a second function rather than a default parameter because the two callers want different
 * things and a reader should not have to work out which: a stub owns ONE table and renders that one,
 * and the command owns the posture and renders all of them.
 */
export function renderAllImmutabilityTriggers(): readonly string[] {
  const schema = getConfig().backofficeSchemaName
  return IMMUTABLE_TABLES.flatMap((table) => immutabilityTriggerStatements(schema, table))
}

/**
 * The down statements for one chain table: drop its three triggers and its function.
 *
 * It does NOT revoke anything, because this renderer grants nothing: the privilege shape is WRM-11's
 * and `dropAuditChainInstall` owns the asymmetry there, where a `down` that handed write privileges
 * back would be a privilege escalation reachable with `migration:rollback`. Dropping a trigger leaves
 * the table writable by whoever holds the privilege, which an operator rolling this back is asking
 * for, and WRM-11's own revokes are what still stand in a runtime role's way.
 */
export function dropImmutabilityTriggers(table: ImmutableTable): readonly string[] {
  return dropImmutabilityTriggerStatements(getConfig().backofficeSchemaName, table)
}
