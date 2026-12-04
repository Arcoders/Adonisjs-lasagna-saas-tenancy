import { qualifyBackofficeTable } from '../../isolation/backoffice_table.js'
import { IMMUTABLE_TABLES } from '../immutable_tables.js'
import { WORM_CHAIN_MOVED_SQLSTATE } from './worm_append.js'

/**
 * WRM-11's append route, as the one name every caller and every migration spells the same way.
 *
 * `13-audit-worm.md`'s WRM-11 states that "a row reaches a chain table through one append function the
 * table's owner defines, the runtime role holds no write privilege on the table, and the engine admits
 * the append whatever claim the writing transaction carries". This module is the TypeScript half of
 * that: the function's qualified name, and the DDL that creates it. The privilege half is the
 * migration's and the role half is ISO-15's.
 *
 * WHY A MODULE AND NOT A LITERAL AT EACH SITE. There are three readers: `audit_log_service.ts` calls
 * the function, the migration stub creates it, and the boot read names it in a refusal. A name written
 * three times is discipline rule 3's axis declared three times, and the failure it produces is the
 * worst kind available here: a service calling `sol_audit_append` while the migration created
 * `sol_append_audit` is a host whose every audit write throws at runtime with every gate green.
 *
 * THE SCHEMA IS A PARAMETER AND NOT `getConfig()`, which ISO-10 requires of anything a migration
 * renders. A migration runs when the host runs it and reads the configured schema then; a module that
 * resolved the name at import time would bake whatever the configuration said when the process
 * started, and the stub that creates the function has no booted configuration at all.
 */

/** The bare name of the append function for `tenant_audit_logs`, unqualified. */
export const AUDIT_APPEND_FUNCTION_NAME = 'sol_audit_append'

/**
 * The SQLSTATE this chain's append raises when the chain moved under the caller.
 *
 * It is the LEDGER's constant re-exported under this chain's name rather than a second
 * `'40001'`: serialization_failure is the engine's word for what happened and both chains mean
 * the same thing by it, so a reader of either module meets one value. `worm_append.ts` declares
 * it, because that is where the first of the two appends was written.
 */
export const AUDIT_CHAIN_MOVED_SQLSTATE = WORM_CHAIN_MOVED_SQLSTATE

/** The bare name of this chain's tail read, unqualified. WRM-03 is why it exists. */
export const AUDIT_TAIL_FUNCTION_NAME = 'sol_audit_tail'

/** The bare name of this chain's roster, unqualified. WRM-02's sixth verdict is why it exists. */
export const AUDIT_CHAINS_FUNCTION_NAME = 'sol_audit_chains'

/**
 * The append function's argument types, in order, as a `GRANT` and a `DROP` must spell them.
 *
 * THIRTEEN WHERE WAVE 4 HAD SIX, which is WRM-03 and is the one change in this module a host can be
 * hurt by if it is done carelessly. `CREATE OR REPLACE FUNCTION` with a DIFFERENT argument list does
 * not replace anything: PostgreSQL overloads on the argument types, so a host that took wave 4's
 * migration and then this one would hold TWO functions of this name, and `audit_log_service.ts`'s
 * old six-argument call would resolve to the one that writes a row with no chain columns at all.
 * That is an unchained row in a chained table, written by the published service, with every gate
 * green. So {@link AUDIT_APPEND_LEGACY_SIGNATURE} is dropped before this one is created, and the
 * order is the whole correctness of `renderAuditChainInstall`.
 */
export const AUDIT_APPEND_SIGNATURE =
  'uuid, uuid, text, bigint, text, text, text, text, text, text, jsonb, text, timestamptz'

/**
 * Wave 4's unchained append, by its argument types, so it can be dropped rather than shadowed.
 *
 * It is a CONSTANT and not a literal at the drop site because two places name it, the install and
 * the down statements, and a signature spelled twice is discipline rule 3's axis declared twice in
 * the one place where getting it wrong leaves a function nobody can see behind one everybody calls.
 */
export const AUDIT_APPEND_LEGACY_SIGNATURE = 'uuid, text, text, text, jsonb, text'

/** The tail read's argument types, for the same reason. */
export const AUDIT_TAIL_SIGNATURE = 'text'

/** The roster takes no argument, which a `GRANT` and a `DROP` still have to spell. */
export const AUDIT_CHAINS_SIGNATURE = ''

/**
 * The qualified, quoted name of the append function in the given shared schema.
 *
 * It goes through {@link qualifyBackofficeTable} rather than interpolating, so the schema is checked
 * by the same identifier guard every other name in this package passes through. A function is not a
 * table, and the quoting rule is identical, which is why that helper is reused rather than copied.
 */
export function auditAppendFunction(schema: string): string {
  return qualifyBackofficeTable(schema, AUDIT_APPEND_FUNCTION_NAME)
}

/** The qualified, quoted name of this chain's tail read in the given shared schema. */
export function auditTailFunction(schema: string): string {
  return qualifyBackofficeTable(schema, AUDIT_TAIL_FUNCTION_NAME)
}

/** The qualified, quoted name of this chain's roster in the given shared schema. */
export function auditChainsFunction(schema: string): string {
  return qualifyBackofficeTable(schema, AUDIT_CHAINS_FUNCTION_NAME)
}

/**
 * Every statement that installs WRM-11's privilege shape for one chain table, in order.
 *
 * READ THE ORDER, because it is the whole correctness of this function. The append function is
 * created first, because the grant below it names the function. Then `EXECUTE` is revoked from
 * `PUBLIC`, because PostgreSQL grants `EXECUTE` on a new function to `PUBLIC` with no `GRANT` anybody
 * writes, which the hardening of 2026-09-17 measured as a live bypass in its own right
 * (`_evidence/hardening-2026-09-17/engine/e1_iso15_allowlist.txt`, cases E1-4b through E1-4d). Then
 * the runtime role is granted `EXECUTE` and `SELECT` and nothing else, and every write privilege is
 * revoked from it and from `PUBLIC`.
 *
 * WHAT THIS CANNOT DO ON A SINGLE-CREDENTIAL HOST, stated here because the statements look like they
 * work and the measurement says they do not. If the role running this migration also owns the table,
 * the revoke is not a control: PostgreSQL lets an owner revoke from itself and grant itself straight
 * back, with no DDL and no privilege it did not already have. That is case E2-H9 of
 * `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt`, measured as part of the pass that
 * decided WRM-11's posture, and cases E2-H1 through E2-H10 walk the whole tamper sequence such a host
 * can run at will and then undo. What makes these statements a control is an OWNER THAT IS NOT THE
 * RUNTIME ROLE, which needs a provisioning credential sol cannot manufacture: cases E2-P0 through
 * E2-P13 measure that the split needs nothing more than a non-superuser role holding `CREATEROLE`, and
 * E2-S1 through E2-S7 and E2-X1 through E2-X20 measure that under the split every one of the twenty
 * tampers is refused at `42501`. A host that has not split declares the posture with
 * `acknowledgeServingRoleOwnsAuditChain`, which ISO-15's boot read already refuses without,
 * and `node ace doctor` reports it on every run. So this is defence in depth against a bug on a
 * single-credential host and a real boundary on a split one, and the difference is the host's to make
 * rather than sol's to claim.
 */
export function auditChainPrivilegeStatements(schema: string, runtimeRole: string): string[] {
  const table = qualifyBackofficeTable(schema, 'tenant_audit_logs')
  const fn = auditAppendFunction(schema)
  const role = quoteRole(runtimeRole)
  const tail = auditTailFunction(schema)
  const chains = auditChainsFunction(schema)
  return [
    `REVOKE ALL ON FUNCTION ${fn}(${AUDIT_APPEND_SIGNATURE}) FROM PUBLIC`,
    `REVOKE ALL ON FUNCTION ${tail}(${AUDIT_TAIL_SIGNATURE}) FROM PUBLIC`,
    `REVOKE ALL ON FUNCTION ${chains}(${AUDIT_CHAINS_SIGNATURE}) FROM PUBLIC`,
    `GRANT EXECUTE ON FUNCTION ${fn}(${AUDIT_APPEND_SIGNATURE}) TO ${role}`,
    `GRANT EXECUTE ON FUNCTION ${tail}(${AUDIT_TAIL_SIGNATURE}) TO ${role}`,
    `GRANT EXECUTE ON FUNCTION ${chains}(${AUDIT_CHAINS_SIGNATURE}) TO ${role}`,
    `REVOKE ALL ON ${table} FROM PUBLIC`,
    `REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ${table} FROM ${role}`,
    `GRANT SELECT ON ${table} TO ${role}`,
  ]
}

// @sol-invariant WRM-11 choke
// WRM-11's choke at the engine: one `SECURITY DEFINER` function per chain table is the only route to
// a row, which is what makes the runtime role's lost `INSERT` privilege a boundary rather than a
// convention. The anchor named `audit/chain_table_grants.ts` until 2026-12-01; it is here because
// MFT-07 keeps the DDL out of a published entry's directory and `audit_chain_install.ts` is the
// published face a host's migration stub imports.
//
// WHAT THE CHOKE NEEDED AND DID NOT HAVE UNTIL 2026-12-01. `FORCE ROW LEVEL SECURITY` binds the
// table's owner inside a definer function exactly as outside one, and the engine admits an `INSERT`
// only under a policy applicable to `INSERT`, so with ISO-13's renderer emitting three `FOR SELECT`
// policies on a member and nothing else, THIS function's own insert was refused `42501` on every
// default host (**observed**, `_evidence/wave8-2026-12-01/RESULT.txt`, W1-10). The choke was total and
// closed in the wrong direction, and WRM-04's bare catch is what made it silent.
/**
 * The append function's own DDL, as one statement.
 *
 * `SECURITY DEFINER` with `SET search_path = pg_catalog, pg_temp` and every name in the body
 * qualified, which is WRM-11's wording and is what keeps a definer function from resolving a relation
 * a caller planted in a schema earlier on its path. Case E2-X17 of the chain-owner probe measures the
 * residual: a temp table named like the real one, planted in the `pg_temp` the definer carries, does
 * NOT capture the append, because the body names the relation in full.
 *
 * IT RETURNS THE ROW IT WROTE, which `audit_log_service.ts` depends on and which is not decoration.
 * The runtime role holds `SELECT` on the table, so it could read the row back, but only through the
 * row policy, and an unattributed row is one no tenant claim matches. So a caller that wrote a
 * platform row and then read it back would get nothing, and the write would be indistinguishable from
 * a failure. Returning the row makes the append its own receipt.
 *
 * The body is `VOLATILE` by omission and deliberately not marked otherwise: it writes.
 */
export function auditAppendFunctionDdl(schema: string): string {
  const table = qualifyBackofficeTable(schema, 'tenant_audit_logs')
  const fn = auditAppendFunction(schema)
  return [
    `CREATE OR REPLACE FUNCTION ${fn}(`,
    `  p_id uuid,`,
    `  p_tenant_id uuid,`,
    `  p_chain_key text,`,
    `  p_seq bigint,`,
    `  p_format text,`,
    `  p_checksum text,`,
    `  p_prev_checksum text,`,
    `  p_actor_type text,`,
    `  p_actor_id text,`,
    `  p_action text,`,
    `  p_metadata jsonb,`,
    `  p_ip_address text,`,
    `  p_created_at timestamptz`,
    `) RETURNS TABLE (`,
    `  id uuid,`,
    `  tenant_id uuid,`,
    `  chain_key text,`,
    `  seq bigint,`,
    `  format text,`,
    `  checksum text,`,
    `  prev_checksum text,`,
    `  actor_type text,`,
    `  actor_id text,`,
    `  action text,`,
    `  metadata jsonb,`,
    `  ip_address text,`,
    `  created_at timestamptz`,
    `) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $sol_audit_append$`,
    `DECLARE`,
    `  v_tail_seq bigint;`,
    `  v_tail_checksum text;`,
    `BEGIN`,
    `  SELECT a.seq, a.checksum INTO v_tail_seq, v_tail_checksum`,
    `    FROM ${table} a`,
    `   WHERE a.chain_key = p_chain_key`,
    `   ORDER BY a.seq DESC`,
    `   LIMIT 1;`,
    `  IF coalesce(v_tail_seq, 0) + 1 <> p_seq`,
    `     OR coalesce(v_tail_checksum, '') <> coalesce(p_prev_checksum, '') THEN`,
    `    RAISE EXCEPTION`,
    `      'sol_audit_append: the chain % moved under this append. The caller read a tail of seq % with link % and the chain now holds seq % with link %. The row is NOT written, because a row whose prev_checksum names something that is no longer its predecessor verifies as a prev_link break for ever and is indistinguishable from tampering.',`,
    `      p_chain_key, p_seq - 1, coalesce(p_prev_checksum, '(genesis)'), coalesce(v_tail_seq, 0), coalesce(v_tail_checksum, '(genesis)')`,
    `      USING ERRCODE = '${AUDIT_CHAIN_MOVED_SQLSTATE}';`,
    `  END IF;`,
    `  RETURN QUERY`,
    `  INSERT INTO ${table} (`,
    `    id, tenant_id, chain_key, seq, format, checksum, prev_checksum,`,
    `    actor_type, actor_id, action, metadata, ip_address, created_at`,
    `  ) VALUES (`,
    `    p_id, p_tenant_id, p_chain_key, p_seq, p_format, p_checksum, p_prev_checksum,`,
    `    p_actor_type, p_actor_id, p_action, p_metadata, p_ip_address, p_created_at`,
    `  ) RETURNING`,
    `    ${table}.id,`,
    `    ${table}.tenant_id,`,
    `    ${table}.chain_key::text,`,
    `    ${table}.seq,`,
    `    ${table}.format::text,`,
    `    ${table}.checksum::text,`,
    `    ${table}.prev_checksum::text,`,
    `    ${table}.actor_type,`,
    `    ${table}.actor_id,`,
    `    ${table}.action,`,
    `    ${table}.metadata,`,
    `    ${table}.ip_address,`,
    `    ${table}.created_at;`,
    `END $sol_audit_append$`,
  ].join('\n')
}

/**
 * This chain's tail read, as one statement.
 *
 * THE SAME SHAPE AS THE LEDGER'S AND FOR THE SAME DECIDED REASON. Sol computes the checksum in
 * TypeScript over a canonical text whose SECOND field is `seq`, so nobody can compute a checksum for
 * a position the function has not chosen yet: the caller reads the tail through this function,
 * computes, and appends through the other, which re-reads the tail and refuses with
 * `${AUDIT_CHAIN_MOVED_SQLSTATE}` if the chain moved in between. The two options not taken are
 * recorded in `worm_append.ts`'s header with their prices, and they are the same two here.
 *
 * IT RETURNS NO ROW CONTENTS, which bounds the leak exactly as the ledger's does: `seq` and
 * `checksum` are the two values a caller needs to link the next row, and neither says anything about
 * what any audit row records.
 */
export function auditTailFunctionDdl(schema: string): string {
  const table = qualifyBackofficeTable(schema, 'tenant_audit_logs')
  const fn = auditTailFunction(schema)
  return [
    `CREATE OR REPLACE FUNCTION ${fn}(p_chain_key text)`,
    `RETURNS TABLE (seq bigint, checksum text)`,
    `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $sol_audit_tail$`,
    `  SELECT a.seq, a.checksum::text`,
    `    FROM ${table} a`,
    `   WHERE a.chain_key = p_chain_key`,
    `   ORDER BY a.seq DESC`,
    `   LIMIT 1`,
    `$sol_audit_tail$`,
  ].join('\n')
}

/**
 * This chain's roster: one row per chain, each carrying that chain's tail.
 *
 * WRM-02's sixth verdict is what it is for, and `worm_append.ts`'s sibling carries the measurement:
 * `verify` reads its chain with a direct `SELECT`, which the row policy filters, so without a
 * definer roster it cannot tell "no rows" from "no rows I may see" and answered `empty` over a
 * populated chain. This relation needs it MORE than the ledger does, because its tenant column is
 * nullable: a session carrying one tenant's claim sees neither the platform chain nor any other
 * tenant's, so a fleet-wide walk over an audit log is the case the verdict was found on.
 *
 * `DISTINCT ON` AND NOT A `GROUP BY max(seq)`, because the tail's checksum has to come from the same
 * ROW as the tail's seq, and `max(checksum)` is the largest hex string, which is a value no row need
 * carry. The OUT columns are named `chain`, `tail_seq` and `tail_checksum` rather than after the
 * table's own, because in a `LANGUAGE sql` function the OUT names are visible where the body's
 * column references are and `chain_key` on both sides is an ambiguity the engine may refuse.
 */
export function auditChainsFunctionDdl(schema: string): string {
  const table = qualifyBackofficeTable(schema, 'tenant_audit_logs')
  const fn = auditChainsFunction(schema)
  return [
    `CREATE OR REPLACE FUNCTION ${fn}()`,
    `RETURNS TABLE (chain text, tail_seq bigint, tail_checksum text)`,
    `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $sol_audit_chains$`,
    `  SELECT DISTINCT ON (a.chain_key) a.chain_key::text, a.seq, a.checksum::text`,
    `    FROM ${table} a`,
    `   ORDER BY a.chain_key, a.seq DESC`,
    `$sol_audit_chains$`,
  ].join('\n')
}
// @sol-invariant-end WRM-11

/**
 * A role name, quoted for use in a `GRANT` or a `REVOKE`.
 *
 * A role is not an identifier this package generated, it is a string from the host's database
 * configuration, so it is quoted and its own quotes are doubled rather than being passed through an
 * identifier guard that would refuse legal role names. There is no binding form for a role in a
 * `GRANT`, which is why this exists at all: PostgreSQL takes a role there as syntax and not as data.
 */
function quoteRole(role: string): string {
  if (role.length === 0) {
    throw new Error(
      `WRM-11's privilege statements need the name of the role the application serves with, and the ` +
        `configured name is empty. The grants and revokes below name that role as SYNTAX, because ` +
        `PostgreSQL admits no binding for a role in a GRANT, so there is nothing sol can substitute ` +
        `for an absent name.`
    )
  }
  return `"${role.replace(/"/g, '""')}"`
}

/**
 * The chain tables this module installs a route for, held against the document's own array.
 *
 * IT READ `['tenant_audit_logs']` UNTIL 2026-12-02 AND THAT DECLARATION IS WHY THE GAP WAS FINDABLE.
 * WRM-11 names two members, wave 4 landed an append function for one of them, and this array said so:
 * `chainTablesWithOwnWriter()` answered `worm_ledger`, which reached its rows with a direct `SELECT`
 * for the tail and a direct `INSERT` as the RUNTIME role, the exact shape the invariant removes. Wave
 * 8 landed the ledger's own route in `worm_append.ts`, so both members are covered and
 * `chainTablesWithOwnWriter()` is EMPTY.
 *
 * WHAT THE EMPTY ANSWER NOW MEANS, said plainly because an empty list is the easiest thing in this
 * file to misread: not "no table needs checking" but "every member of `IMMUTABLE_TABLES` has a
 * declared append route". The function stays because a THIRD member joining the array would make it
 * answer that member's name, which is what turns the addition into a red run here instead of a table
 * with no append route at all, and that is the property the array was declared for in the first place.
 */
export const AUDIT_APPEND_COVERS = ['tenant_audit_logs', 'worm_ledger'] as const

/**
 * The members of `IMMUTABLE_TABLES` whose append route is NOT declared anywhere.
 *
 * Empty as of 2026-12-02. The name is kept rather than inverted because what a caller wants to know
 * is still "which chain table has no route", and a function called
 * `chainTablesWithoutDeclaredRoute` returning the same empty array would be a rename with no
 * behaviour behind it.
 */
export function chainTablesWithOwnWriter(): readonly string[] {
  return IMMUTABLE_TABLES.filter(
    (table) => !(AUDIT_APPEND_COVERS as readonly string[]).includes(table)
  )
}
