import { getConfig } from '../config.js'
import { IMMUTABLE_TABLES } from './immutable_tables.js'
import {
  AUDIT_APPEND_COVERS,
  AUDIT_APPEND_LEGACY_SIGNATURE,
  AUDIT_APPEND_SIGNATURE,
  AUDIT_CHAINS_SIGNATURE,
  AUDIT_TAIL_SIGNATURE,
  auditAppendFunction,
  auditAppendFunctionDdl,
  auditChainPrivilegeStatements,
  auditChainsFunction,
  auditChainsFunctionDdl,
  auditTailFunction,
  auditTailFunctionDdl,
  chainTablesWithOwnWriter,
} from './unpublished/audit_append.js'
import {
  WORM_APPEND_SIGNATURE,
  WORM_CHAINS_SIGNATURE,
  WORM_TAIL_SIGNATURE,
  wormAppendFunction,
  wormAppendFunctionDdl,
  wormChainPrivilegeStatements,
  wormChainsFunction,
  wormChainsFunctionDdl,
  wormTailFunction,
  wormTailFunctionDdl,
} from './unpublished/worm_append.js'

/**
 * WRM-11's install, as the two statement lists the migration sol publishes renders from.
 *
 * WHY THIS MODULE EXISTS RATHER THAN THE STUB CALLING `unpublished/audit_append.ts`. The append
 * function's DDL and its privilege statements live in `audit/unpublished/`, which no entry publishes,
 * and a migration stub is a file on the HOST'S disk importing `@adonisjs-lasagna/sol/audit`. So a
 * stub cannot reach them, and MFT-07 is explicit that a published entry does not re-export from
 * outside the directory it owns. This module is the published face: it owns no statement text of its
 * own and delegates every one of them, so there is still exactly one place each statement is written.
 *
 * THE SCHEMA IS READ HERE AND NOT PASSED BY THE STUB, which is ISO-10's rule and the same arrangement
 * `renderRegisteredRelationPolicies` has. A migration runs when the host runs it, and the configured
 * schema name is readable then; a stub that interpolated a schema would have whatever `configure`
 * saw baked into the host's repository, and ISO-10 exists because that is how three places came to
 * disagree about one name in the old core.
 *
 * THE RUNTIME ROLES ARE THE CALLER'S AND CANNOT BE DERIVED HERE, which is the one parameter. A grant
 * names a role as SYNTAX, and the role the application serves with is a deployment fact: on a host
 * that split the chain owner off, as WRM-11 asks, the credential RUNNING this migration is the owner
 * and is precisely not the role being granted to. The stub asks each serving connection
 * `SELECT session_user` through `sessionUserOf`, which is the same question ISO-13's own migration
 * asks to seed its designated-role set, so the answer comes from the connection the request path
 * actually holds rather than from a name somebody typed.
 */

/**
 * Every statement that installs WRM-11's append route and privilege shape, in order.
 *
 * READ THE ORDER AT THE OUTER LEVEL TOO. The function is created once, before any grant, because the
 * grants name it. Then each observed runtime role gets its own privilege block, because a host whose
 * shared plane runs on a second connection has two serving roles and granting to one of them would
 * leave the other unable to append at all, which is a fail-closed break of every audit write on that
 * connection rather than a leak.
 *
 * A HOST WITH NO OBSERVED ROLE GETS THE FUNCTION AND NO GRANTS, and that is deliberate rather than an
 * oversight: `sessionUserOf` answers `undefined` when a connection will not say who it is, and the
 * alternative to omitting the grant is guessing a role name into a `GRANT`, which either fails the
 * migration or grants to the wrong role. The function with no grant is fail-closed, the application's
 * first audit write fails loudly with a privilege error naming the function, and ISO-15's boot read
 * reports the chain privileges it finds. Inventing a name would be the R6 shape: "I could not learn
 * the role" written into the tree as if it were an answer.
 */
export function renderAuditChainInstall(runtimeRoles: readonly string[] = []): readonly string[] {
  const schema = getConfig().backofficeSchemaName
  // THE LEDGER'S THREE FUNCTIONS JOIN THE AUDIT LOG'S ONE, which is WRM-11's ledger half landing in
  // wave 8 after wave 4 declared it rather than landed it. All four are created before any grant,
  // because every grant below names a function, and the ledger's tail read is created before its
  // append for no reason the engine cares about and one a reader does: the append's own body reads
  // the same tail, so a reader meeting the tail function first meets the simpler of the pair.
  //
  // THE ROSTER IS THE THIRD AND IT ARRIVED ON 2026-12-03, from the integration tier's first run
  // rather than from this document: `verify` reads the table directly and therefore could not tell
  // "no rows" from "no rows I may see", so it answered `empty` over a populated chain on the
  // connection a host serves with. `sol_worm_chains` is what lets it answer `unreadable` instead,
  // and it is beside the tail read because it is the tail read enumerated.
  const out: string[] = [
    // WAVE 4's UNCHAINED APPEND IS DROPPED BEFORE THIS ONE IS CREATED, and the order is the whole
    // correctness of this function. `CREATE OR REPLACE FUNCTION` with a DIFFERENT argument list
    // does not replace anything: PostgreSQL overloads on the argument types, so a host that took
    // wave 4's migration and then this one would hold TWO functions of this name, and a
    // six-argument call would resolve to the one that writes a row with no chain columns at all.
    // That is an unchained row in a chained table, written by the published service, with every
    // gate green. The drop is `IF EXISTS`, so a fresh host runs it against nothing.
    `DROP FUNCTION IF EXISTS ${auditAppendFunction(schema)}(${AUDIT_APPEND_LEGACY_SIGNATURE})`,
    auditAppendFunctionDdl(schema),
    auditTailFunctionDdl(schema),
    auditChainsFunctionDdl(schema),
    wormTailFunctionDdl(schema),
    wormChainsFunctionDdl(schema),
    wormAppendFunctionDdl(schema),
  ]
  for (const role of [...new Set(runtimeRoles)]) {
    out.push(...auditChainPrivilegeStatements(schema, role))
    out.push(...wormChainPrivilegeStatements(schema, role))
  }
  return out
}

/**
 * The down statements: drop the append function and nothing else.
 *
 * IT DOES NOT RESTORE THE WRITE PRIVILEGES IT REVOKED, and that is the correct asymmetry. A `down`
 * that granted `INSERT`, `UPDATE` and `DELETE` on a chain table back to the runtime role would be a
 * migration whose rollback hands the application the ability to rewrite its own audit trail, and an
 * operator rolling a migration back is not asking for that. Dropping the function leaves the table
 * readable and unwritable, which is a state an operator can inspect and repair deliberately; the
 * reverse would be a privilege escalation reachable with `migration:rollback`.
 */
export function dropAuditChainInstall(): readonly string[] {
  const schema = getConfig().backofficeSchemaName
  return [
    `DROP FUNCTION IF EXISTS ${auditAppendFunction(schema)}(${AUDIT_APPEND_SIGNATURE})`,
    // WAVE 4's SIGNATURE IS DROPPED HERE TOO, because a host that rolled this migration back after
    // taking BOTH would otherwise be left with the unchained function alone, which is the one state
    // worse than having neither: the service's call would resolve to it and write unchained rows.
    `DROP FUNCTION IF EXISTS ${auditAppendFunction(schema)}(${AUDIT_APPEND_LEGACY_SIGNATURE})`,
    `DROP FUNCTION IF EXISTS ${auditTailFunction(schema)}(${AUDIT_TAIL_SIGNATURE})`,
    `DROP FUNCTION IF EXISTS ${auditChainsFunction(schema)}(${AUDIT_CHAINS_SIGNATURE})`,
    `DROP FUNCTION IF EXISTS ${wormAppendFunction(schema)}(${WORM_APPEND_SIGNATURE})`,
    `DROP FUNCTION IF EXISTS ${wormTailFunction(schema)}(${WORM_TAIL_SIGNATURE})`,
    `DROP FUNCTION IF EXISTS ${wormChainsFunction(schema)}(${WORM_CHAINS_SIGNATURE})`,
  ]
}

// @sol-invariant WRM-11 derivation
// WRM-11's derivation, which is the catalogue's seventh construct: the grants, the policies and the
// append functions are rendered for exactly the members of `IMMUTABLE_TABLES`, so a third chained
// table is covered on the day it joins the array and never by a list somebody remembered to extend.
// The anchor named `audit/chain_table_grants.ts` until 2026-12-01, a file no wave was going to write,
// and read as declared debt for eleven weeks while this function was already here; `anchor-debt.json`
// could not tell a path waiting for a wave from a path waiting for nobody, which is ANC-08's subject
// one step in. What this function cannot answer is MEMBERSHIP, and `immutable_tables.ts` says so
// where the array is declared: nothing forces a table a host gave triggers to by hand into it.
/**
 * The chain tables this install covers, and the ones carrying their own append route.
 *
 * Published so the stub's docblock can be checked against the code rather than trusted, and so a
 * host reading its own migration can see which of `13-audit-worm.md`'s relations this file is about.
 * `worm_ledger` is the member with its own writer today, which `AUDIT_APPEND_COVERS` records.
 */
export function auditChainInstallSubject(): {
  readonly covered: readonly string[]
  readonly ownWriter: readonly string[]
  readonly declared: readonly string[]
} {
  return {
    covered: AUDIT_APPEND_COVERS,
    ownWriter: chainTablesWithOwnWriter(),
    declared: IMMUTABLE_TABLES,
  }
}
// @sol-invariant-end WRM-11
