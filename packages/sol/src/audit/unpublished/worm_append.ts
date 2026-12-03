import { qualifyBackofficeTable } from '../../isolation/backoffice_table.js'
import { WORM_LEDGER_TABLE } from '../immutable_tables.js'

/**
 * WRM-11's append route for `worm_ledger`, which is the half wave 4 declared and did not land.
 *
 * `AUDIT_APPEND_COVERS` said so out loud, which is the only reason it was findable: the array read
 * `['tenant_audit_logs']`, `chainTablesWithOwnWriter()` answered `worm_ledger`, and the privilege
 * statements named one table. So the ledger reached its rows with a direct `SELECT` for the tail and
 * a direct `INSERT` as the RUNTIME role, which is exactly the shape WRM-11 removes, and the
 * asymmetry was declared rather than smoothed over. That declaration is the argument for declaring
 * one.
 *
 * TWO FUNCTIONS AND NOT ONE, BY THE USER'S DECISION OF 2026-12-02, and the fork is worth the
 * paragraph because the document does not settle it for this table. WRM-11's text resolves the
 * question for `tenant_audit_logs`, which is UNCHAINED until WRM-03 and whose function therefore
 * "takes the row as the unchained writer writes it today". The ledger is chained, and sol computes
 * the checksum in TypeScript over a canonical text whose SECOND field is `seq`, so a caller cannot
 * compute a checksum for a `seq` a function has not chosen yet. The shape
 * `_evidence/hardening-2026-09-17/engine/e2_chain_owner.mjs` proved, claims P7 to C3, has the
 * function read the tail itself and assign `seq` inside, with no tail read exposed at all, and that
 * shape needs the checksum computed in plpgsql. The two options not taken are recorded with their
 * prices: a plpgsql canonicaliser puts the canonical serialisation in the tree TWICE with WRM-08's
 * byte golden pinning only one of them, which is the drift that invariant exists to prevent; and
 * taking `seq` out of the checksum would mean swapping two rows of one chain is no longer a checksum
 * break, leaving only the gap check and the `prev_checksum` link to catch it.
 *
 * SO THE LEAK IS PRICED RATHER THAN HIDDEN, and it is the price of this decision. `sol_worm_tail` is
 * a definer read the runtime role may call for a chain it NAMES, so it reports that chain's length,
 * and WRM-11's own sentence worries about exactly this: a tail function the runtime role may call
 * "would report every chain's length". What it returns is a `seq` and a checksum and never a row's
 * contents, so what leaks is how many audit rows a tenant has and the hash linking them, not what
 * they say. That is cross-tenant METADATA on a relation whose rows the row policy still protects, it
 * is one query per chain rather than a sweep, and it buys the single canonicaliser WRM-08's whole
 * mechanism rests on. A reader who disagrees with that trade should read the two options above.
 *
 * AND THE APPEND RE-READS THE TAIL AND REFUSES IF IT MOVED, which is what keeps the two round trips
 * from being a hole. Between the tail read and the append another writer could have appended, and
 * the caller's `seq` and `prev_checksum` would then describe a chain that no longer exists: the
 * insert would either collide on `UNIQUE (chain_key, seq)` or, worse, land with a `prev_checksum`
 * pointing at a row that is no longer the predecessor, which `verify` reports as a `prev_link`
 * break for ever. The advisory lock the writer takes makes that near-unreachable, so this is a
 * correctness backstop and not a hot path; it is here because "near-unreachable" is not "cannot
 * happen", and a replica or a missed lock is the state the writer's own retry exists for.
 */

/** The bare name of the ledger's tail read, unqualified. */
export const WORM_TAIL_FUNCTION_NAME = 'sol_worm_tail'

/** The bare name of the ledger's chain roster, unqualified. */
export const WORM_CHAINS_FUNCTION_NAME = 'sol_worm_chains'

/** The bare name of the ledger's append function, unqualified. */
export const WORM_APPEND_FUNCTION_NAME = 'sol_worm_append'

/** The SQLSTATE the append raises when the chain moved under the caller. */
export const WORM_CHAIN_MOVED_SQLSTATE = '40001'

/** The qualified, quoted name of the ledger's tail read in the given shared schema. */
export function wormTailFunction(schema: string): string {
  return qualifyBackofficeTable(schema, WORM_TAIL_FUNCTION_NAME)
}

/** The qualified, quoted name of the ledger's append function in the given shared schema. */
export function wormAppendFunction(schema: string): string {
  return qualifyBackofficeTable(schema, WORM_APPEND_FUNCTION_NAME)
}

/** The qualified, quoted name of the ledger's chain roster in the given shared schema. */
export function wormChainsFunction(schema: string): string {
  return qualifyBackofficeTable(schema, WORM_CHAINS_FUNCTION_NAME)
}

/** The append function's argument types, in order, as a `GRANT` and a `DROP` must spell them. */
export const WORM_APPEND_SIGNATURE =
  'uuid, uuid, text, bigint, text, text, text, text, text, text, text, jsonb, timestamptz'

/** The tail read's argument types, for the same reason. */
export const WORM_TAIL_SIGNATURE = 'text'

/** The chain roster takes no argument, which a `GRANT` and a `DROP` still have to spell. */
export const WORM_CHAINS_SIGNATURE = ''

/**
 * The tail read's DDL, as one statement.
 *
 * `LANGUAGE sql` AND NOT `plpgsql`, because it is one `SELECT` and a plpgsql wrapper would add a
 * block for nothing. `STABLE` rather than `VOLATILE`: it writes nothing, and the writer calls it
 * inside the same transaction as the append, where a stable function may be folded but is still
 * executed against the transaction's own snapshot.
 *
 * IT RETURNS NO ROW CONTENTS, which is the whole of what bounds the leak this module's docblock
 * prices. `seq` and `checksum` are the two values the caller needs to link the next row, and neither
 * says anything about what any audit row records.
 */
export function wormTailFunctionDdl(schema: string): string {
  const table = qualifyBackofficeTable(schema, WORM_LEDGER_TABLE)
  const fn = wormTailFunction(schema)
  return [
    `CREATE OR REPLACE FUNCTION ${fn}(p_chain_key text)`,
    `RETURNS TABLE (seq bigint, checksum text)`,
    `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $sol_worm_tail$`,
    `  SELECT w.seq, w.checksum::text`,
    `    FROM ${table} w`,
    `   WHERE w.chain_key = p_chain_key`,
    `   ORDER BY w.seq DESC`,
    `   LIMIT 1`,
    `$sol_worm_tail$`,
  ].join('\n')
}

/**
 * The chain roster's DDL: one row per chain, each carrying that chain's tail.
 *
 * IT EXISTS BECAUSE `verify` COULD NOT TELL "NO ROWS" FROM "NO ROWS I MAY SEE", observed in the
 * integration tier's first run on 2026-12-03. `verify` reads the table with a direct `SELECT`, and a
 * member of `IMMUTABLE_TABLES` is reachable by the runtime role only through ISO-13's tenant policy,
 * so a walk on the connection a host SERVES with, outside any claim, saw no row and returned
 * `{ kind: 'empty' }`, the verdict that means the chain has no rows. Measured both ways: two rows
 * written by the writer verify `intact` through the owner and `empty` through the runtime role. That
 * is WRM-02's own argument one layer out, since that invariant replaced `{ ok: true }` because the
 * value meaning intact was standing in for "I could not measure".
 *
 * AND THE WORSE HALF IS NOT THE EMPTY TABLE. A session carrying ONE tenant's claim sees that
 * tenant's chain and no other, so a fleet-wide walk would have reported `intact` over one chain of
 * however many exist, which is a green tick an auditor reads as "the whole ledger verifies". A
 * verdict for the empty case alone would have left that one standing, which is why this function
 * answers the ROSTER rather than a count.
 *
 * `DISTINCT ON` AND NOT A `GROUP BY max(seq)`, because the tail's checksum has to come from the same
 * ROW as the tail's seq. `max(seq)` with `max(checksum)` is two aggregates over one chain and the
 * second one is the largest hex string, which is a value no row need carry.
 *
 * THE LEAK IS THE ONE W3-09 ALREADY PRICED, widened from one chain to all of them and not past what
 * the tail read already gives: a caller learns which chains exist and how long each is, and never
 * what any row says. `sol_worm_tail` already reports any chain's length to a caller that NAMES it,
 * so what this adds is the enumeration, and the alternative to the enumeration is the verdict
 * `verify` cannot reach without it.
 *
 * THE OUT COLUMNS ARE NAMED `chain`, `tail_seq` AND `tail_checksum` rather than after the table's
 * own columns, because in a `LANGUAGE sql` function the OUT names are visible where the body's
 * column references are and `chain_key` on both sides is an ambiguity the engine is entitled to
 * refuse.
 */
export function wormChainsFunctionDdl(schema: string): string {
  const table = qualifyBackofficeTable(schema, WORM_LEDGER_TABLE)
  const fn = wormChainsFunction(schema)
  return [
    `CREATE OR REPLACE FUNCTION ${fn}()`,
    `RETURNS TABLE (chain text, tail_seq bigint, tail_checksum text)`,
    `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $sol_worm_chains$`,
    `  SELECT DISTINCT ON (w.chain_key) w.chain_key::text, w.seq, w.checksum::text`,
    `    FROM ${table} w`,
    `   ORDER BY w.chain_key, w.seq DESC`,
    `$sol_worm_chains$`,
  ].join('\n')
}

/**
 * The append function's DDL, as one statement.
 *
 * EVERY NAME IN THE BODY IS QUALIFIED AND THE PATH IS PINNED, which is WRM-11's wording and is what
 * keeps a definer function from resolving a relation a caller planted in a schema earlier on its
 * path. Case E2-X17 of the chain-owner probe measures the residual: a temp table named like the real
 * one, planted in the `pg_temp` the definer carries, does NOT capture the append.
 *
 * IT RETURNS THE ROW IT WROTE, for the reason `sol_audit_append` does: the runtime role holds
 * `SELECT` on the table but only through the row policy, so a caller that wrote a row for another
 * tenant and then read it back would get nothing and the write would be indistinguishable from a
 * failure. Returning the row makes the append its own receipt.
 *
 * THE RE-READ IS THE FIRST THING IT DOES AND THE REFUSAL NAMES BOTH VALUES. `coalesce(tail, 0) + 1`
 * is the `seq` this chain's next row must have and `coalesce(tail.checksum, '')` is the link it must
 * carry, so a caller whose tail read is stale is refused with `40001` rather than writing a row whose
 * `prev_checksum` points at something that is no longer its predecessor. That second outcome is the
 * one worth refusing for: a collision on `UNIQUE (chain_key, seq)` is loud and the writer retries it,
 * while a wrong link verifies as a `prev_link` break for ever and is indistinguishable from tampering.
 */
export function wormAppendFunctionDdl(schema: string): string {
  const table = qualifyBackofficeTable(schema, WORM_LEDGER_TABLE)
  const fn = wormAppendFunction(schema)
  return [
    `CREATE OR REPLACE FUNCTION ${fn}(`,
    `  p_id uuid,`,
    `  p_tenant_id uuid,`,
    `  p_chain_key text,`,
    `  p_seq bigint,`,
    `  p_format text,`,
    `  p_checksum text,`,
    `  p_prev_checksum text,`,
    `  p_action text,`,
    `  p_subject_hash text,`,
    `  p_category text,`,
    `  p_reason text,`,
    `  p_metadata jsonb,`,
    `  p_occurred_at timestamptz`,
    `) RETURNS TABLE (`,
    `  id uuid,`,
    `  tenant_id uuid,`,
    `  chain_key text,`,
    `  seq bigint,`,
    `  format text,`,
    `  checksum text,`,
    `  prev_checksum text,`,
    `  created_at timestamptz`,
    `) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $sol_worm_append$`,
    `DECLARE`,
    `  v_tail_seq bigint;`,
    `  v_tail_checksum text;`,
    `BEGIN`,
    `  SELECT w.seq, w.checksum INTO v_tail_seq, v_tail_checksum`,
    `    FROM ${table} w`,
    `   WHERE w.chain_key = p_chain_key`,
    `   ORDER BY w.seq DESC`,
    `   LIMIT 1;`,
    `  IF coalesce(v_tail_seq, 0) + 1 <> p_seq`,
    `     OR coalesce(v_tail_checksum, '') <> coalesce(p_prev_checksum, '') THEN`,
    `    RAISE EXCEPTION`,
    `      'sol_worm_append: the chain % moved under this append. The caller read a tail of seq % with link % and the chain now holds seq % with link %. The row is NOT written, because a row whose prev_checksum names something that is no longer its predecessor verifies as a prev_link break for ever and is indistinguishable from tampering.',`,
    `      p_chain_key, p_seq - 1, coalesce(p_prev_checksum, '(genesis)'), coalesce(v_tail_seq, 0), coalesce(v_tail_checksum, '(genesis)')`,
    `      USING ERRCODE = '${WORM_CHAIN_MOVED_SQLSTATE}';`,
    `  END IF;`,
    `  RETURN QUERY`,
    `  INSERT INTO ${table} (`,
    `    id, tenant_id, chain_key, seq, format, checksum, prev_checksum,`,
    `    action, subject_hash, category, reason, metadata, occurred_at`,
    `  ) VALUES (`,
    `    p_id, p_tenant_id, p_chain_key, p_seq, p_format, p_checksum, p_prev_checksum,`,
    `    p_action, p_subject_hash, p_category, p_reason, p_metadata, p_occurred_at`,
    `  ) RETURNING`,
    `    ${table}.id,`,
    `    ${table}.tenant_id,`,
    `    ${table}.chain_key::text,`,
    `    ${table}.seq,`,
    `    ${table}.format::text,`,
    `    ${table}.checksum::text,`,
    `    ${table}.prev_checksum::text,`,
    `    ${table}.created_at;`,
    `END $sol_worm_append$`,
  ].join('\n')
}

/**
 * Every statement that installs the ledger's privilege shape for one runtime role, in order.
 *
 * The same order and the same reasons as `auditChainPrivilegeStatements`: the functions exist before
 * the grants name them, `EXECUTE` is revoked from `PUBLIC` because PostgreSQL grants it there with no
 * `GRANT` anybody wrote, and the role ends with `SELECT` on the table, `EXECUTE` on the two
 * functions, and nothing else.
 */
export function wormChainPrivilegeStatements(schema: string, runtimeRole: string): string[] {
  const table = qualifyBackofficeTable(schema, WORM_LEDGER_TABLE)
  const tail = wormTailFunction(schema)
  const chains = wormChainsFunction(schema)
  const append = wormAppendFunction(schema)
  const role = quoteRoleForWorm(runtimeRole)
  return [
    `REVOKE ALL ON FUNCTION ${tail}(${WORM_TAIL_SIGNATURE}) FROM PUBLIC`,
    `REVOKE ALL ON FUNCTION ${chains}(${WORM_CHAINS_SIGNATURE}) FROM PUBLIC`,
    `REVOKE ALL ON FUNCTION ${append}(${WORM_APPEND_SIGNATURE}) FROM PUBLIC`,
    `GRANT EXECUTE ON FUNCTION ${tail}(${WORM_TAIL_SIGNATURE}) TO ${role}`,
    `GRANT EXECUTE ON FUNCTION ${chains}(${WORM_CHAINS_SIGNATURE}) TO ${role}`,
    `GRANT EXECUTE ON FUNCTION ${append}(${WORM_APPEND_SIGNATURE}) TO ${role}`,
    `REVOKE ALL ON ${table} FROM PUBLIC`,
    `REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ${table} FROM ${role}`,
    `GRANT SELECT ON ${table} TO ${role}`,
  ]
}

/**
 * A role name, quoted for a `GRANT` or a `REVOKE`.
 *
 * The same guard `audit_append.ts` carries, and it is DUPLICATED rather than shared on purpose, which
 * is a divergence from discipline rule 3 and is named here rather than left to be noticed: the two
 * modules are both `unpublished/` siblings, so a third module holding one `quoteRole` would be the
 * right answer, and extracting it would edit a carried body for no behaviour. It is the smaller of
 * the two debts and it is written down.
 */
function quoteRoleForWorm(role: string): string {
  if (role.length === 0) {
    throw new Error(
      `WRM-11's privilege statements need the name of the role the application serves with, and the ` +
        `configured name is empty. The grants and revokes name that role as SYNTAX, because ` +
        `PostgreSQL admits no binding for a role in a GRANT, so there is nothing sol can substitute ` +
        `for an absent name.`
    )
  }
  return `"${role.replace(/"/g, '""')}"`
}
