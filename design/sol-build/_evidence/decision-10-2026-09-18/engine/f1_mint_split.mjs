// Probe f1: what 08-scope.md section 7's decision 10 actually buys, measured rather than argued.
//
// The proposal, in the decision's own words: "EXECUTE on the open and close functions goes to a third
// role; a platform.connectionName under the existing platform block names the connection that holds
// it; that connection is registered only in the processes the host designates; and a boot that carries
// it in a process the host did not designate is refused. Request-path code in a tenant-facing process
// then meets 42501 on the function rather than an engine that admits its read."
//
// Six questions this run answers, and it was written to REFUTE the last sentence of that quote:
//   B  does the split hold at all, and what does PostgreSQL grant before anybody writes a GRANT
//   C  does the split stop the READ, or only the MINT
//   D  the variant the decision did not name: the designated role inside ISO-13's own clause
//   E  who may create the third role, and what happens when the serving role does it
//   F  the boot read that makes the state detectable, and a single-process host
//   G  whether ISO-15's axis 4, as written, can see a host that granted the mint back to the runtime
//
// Harness copied from e3_open_attenuation.mjs: check/sqlstate/refusal, one printed line per assertion,
// non-zero exit if any claim did not hold. The fixture DDL is copied from that probe rather than
// written "of the same shape", which is the defect check-record-closing-round.mjs exists for.
//
//   node f1_mint_split.mjs
//
// Isolation: database probe_f1, roles app_rt_f1, sol_owner_f1, prov_f1, sol_mint_f1, app_cr_f1.
// Dropped at the start and at the end. It never names xt_review, app_rt, sol_owner, k_bypass or
// probe_e1..e5.
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_f1'
const RT = 'app_rt_f1'
const OWNER = 'sol_owner_f1'
const PROV = 'prov_f1'
const MINT = 'sol_mint_f1'
const CR = 'app_cr_f1'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TENANT_GUC = 'app.backoffice_tenant_id'
const PLATFORM_GUC = 'app.platform_session'
const MAX_HORIZON_MS = 3600000
const OPEN_SIG = 'central.sol_platform_session_open(text,text,text,text[],text,integer)'
const CLOSE_SIG = 'central.sol_platform_session_close(text)'

let failures = 0
const established = []
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  established.push({ id, claim, ok, actual })
  out(`${ok ? 'ok  ' : 'FAIL'} F1-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
}
async function sqlstate(fn) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return e.code ?? String(e.message)
  }
}
async function refusal(fn, reason) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return `${e.code}${reason.test(String(e.message)) ? ' (reason matches)' : ` (other reason: ${e.message})`}`
  }
}
async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
}
const newToken = () => randomBytes(32).toString('hex')

// ---------------------------------------------------------------------------------------------------
// Fixture, copied from e3_open_attenuation.mjs and extended with the third role
// ---------------------------------------------------------------------------------------------------

async function dropEverything() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of [RT, OWNER, PROV, MINT, CR, `${MINT}_by_prov`, `${MINT}_by_cr`]) {
    await root.query(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP OWNED BY ${r}'; END IF; END $$`
    )
    await root.query(`DROP ROLE IF EXISTS ${r}`)
  }
  return root
}

async function freshDatabase() {
  const root = await dropEverything()
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${PROV} LOGIN NOSUPERUSER NOBYPASSRLS CREATEROLE`)
  await root.query(`CREATE ROLE ${CR} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION CREATEROLE`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    CREATE SCHEMA central AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice, central TO ${RT}, ${PROV}, ${CR};

    SET ROLE ${OWNER};
    CREATE TABLE backoffice.tenant_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL, value int NOT NULL);

    CREATE TABLE central.sol_platform_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      token_sha256 bytea NOT NULL UNIQUE,
      principal_kind text NOT NULL CHECK (principal_kind IN ('operator', 'system')),
      principal_id text NOT NULL CHECK (principal_id <> ''),
      grants text[] NOT NULL CHECK (cardinality(grants) > 0),
      reason text NOT NULL CHECK (reason <> ''),
      opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      expires_at timestamptz NOT NULL
    );
    CREATE TABLE central.sol_platform_session_closures (
      session_id uuid PRIMARY KEY REFERENCES central.sol_platform_sessions (id),
      closed_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    RESET ROLE;

    INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ('${A}', 1), ('${A}', 2), ('${B}', 10);
    GRANT SELECT ON backoffice.tenant_metrics TO ${RT};
  `)
  return su
}

async function installPolicies(su) {
  await su.query(`
    ALTER TABLE backoffice.tenant_metrics ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.tenant_metrics FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS backoffice_tenant_isolation ON backoffice.tenant_metrics;
    CREATE POLICY backoffice_tenant_isolation ON backoffice.tenant_metrics
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    DROP POLICY IF EXISTS backoffice_platform_read ON backoffice.tenant_metrics;
    CREATE POLICY backoffice_platform_read ON backoffice.tenant_metrics FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('shared-plane:read', 'tenant_metrics')));
  `)
}

// ISO-13's check half and SCP-05's open/close, verbatim in substance from e3.
// `designated` is the variant of section D: false reproduces the decision exactly as written.
async function installFunctions(su, { designated = false } = {}) {
  const designatedClause = designated
    ? `
      IF session_user <> '${MINT}' THEN
        RAISE EXCEPTION 'a cross-tenant read runs on a designated connection, not as % (relation %)', session_user, relation USING ERRCODE = '42501';
      END IF;`
    : ''
  // Created BY THE OWNER, not by the superuser connection that drives this probe. A first version of
  // this fixture created them as `postgres`, which makes every one of them a superuser-owned definer
  // function: the exact live bypass ISO-15's E1-4b measured. D0 caught it by answering `postgres`.
  await su.query(`
    SET ROLE ${OWNER};
    CREATE OR REPLACE FUNCTION central.sol_platform_session_claim() RETURNS text
    LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
    AS $fn$ SELECT NULLIF(pg_catalog.current_setting('${PLATFORM_GUC}', true), '') $fn$;

    CREATE OR REPLACE FUNCTION central.sol_platform_read_allowed(required_grant text, relation text)
    RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE
      claim text := central.sol_platform_session_claim();
      s record;
    BEGIN
      IF claim IS NULL THEN RETURN false; END IF;
      IF claim !~ '^[0-9a-f]{64}\\.[0-9]+$' THEN
        RAISE EXCEPTION 'platform claim is malformed (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF split_part(claim, '.', 2) <> ((extract(epoch from now()) * 1000000)::bigint)::text THEN
        RAISE EXCEPTION 'platform claim was not set in this transaction (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'platform reads run at read committed, not % (relation %)', current_setting('transaction_isolation'), relation USING ERRCODE = '42501';
      END IF;${designatedClause}
      SELECT * INTO s FROM central.sol_platform_sessions WHERE token_sha256 = sha256(convert_to(split_part(claim, '.', 1), 'UTF8'));
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no platform session holds this claim (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF s.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'platform session % expired at % (relation %)', s.id, s.expires_at, relation USING ERRCODE = '42501';
      END IF;
      IF EXISTS (SELECT 1 FROM central.sol_platform_session_closures c WHERE c.session_id = s.id) THEN
        RAISE EXCEPTION 'platform session % was closed (relation %)', s.id, relation USING ERRCODE = '42501';
      END IF;
      IF NOT (s.grants @> ARRAY['shared-plane:read', required_grant]) THEN
        RAISE EXCEPTION 'platform session % lacks grant % for relation %', s.id, required_grant, relation USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END $fn$;

    CREATE OR REPLACE FUNCTION central.sol_platform_session_open(
      p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer
    ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE sid uuid;
    BEGIN
      IF p_token !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'a platform session token is 64 hex characters' USING ERRCODE = '22023';
      END IF;
      INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
      VALUES (sha256(convert_to(p_token, 'UTF8')), p_kind, p_principal, p_grants, p_reason,
              clock_timestamp() + make_interval(secs => LEAST(GREATEST(p_horizon_ms, 1), ${MAX_HORIZON_MS}) / 1000.0))
      RETURNING id INTO sid;
      RETURN sid;
    END $fn$;

    CREATE OR REPLACE FUNCTION central.sol_platform_session_close(p_token text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    BEGIN
      INSERT INTO central.sol_platform_session_closures (session_id)
      SELECT id FROM central.sol_platform_sessions WHERE token_sha256 = sha256(convert_to(p_token, 'UTF8'))
      ON CONFLICT DO NOTHING;
    END $fn$;

    -- What SESSION_USER and CURRENT_USER answer inside a definer function, which decides which one a
    -- policy clause may lean on.
    CREATE OR REPLACE FUNCTION central.sol_who() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
    AS $fn$ SELECT session_user || '/' || current_user $fn$;
    RESET ROLE;
  `)
}

async function openSession(conn, opts = {}) {
  const { kind = 'system', id = 'sweep', grants = ['shared-plane:read'], reason = 'r', horizonMs = 60000 } = opts
  const token = newToken()
  const sid = (
    await conn.query(`SELECT central.sol_platform_session_open($1, $2, $3, $4, $5, $6) AS id`, [
      token,
      kind,
      id,
      grants,
      reason,
      horizonMs,
    ])
  ).rows[0].id
  return { token, sid }
}

async function inPlatform(conn, session, fn) {
  await conn.query('BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY')
  try {
    await conn.query(`SELECT set_config($1, $2 || '.' || ((extract(epoch from now()) * 1000000)::bigint)::text, true)`, [
      PLATFORM_GUC,
      session.token,
    ])
    const r = await fn()
    await conn.query('COMMIT')
    return r
  } catch (e) {
    await conn.query('ROLLBACK')
    throw e
  }
}

async function inTenant(conn, tenant, fn) {
  await conn.query('BEGIN')
  try {
    await conn.query('SELECT set_config($1, $2, true)', [TENANT_GUC, tenant])
    const r = await fn()
    await conn.query('COMMIT')
    return r
  } catch (e) {
    await conn.query('ROLLBACK')
    throw e
  }
}

const countAll = async (conn) => Number((await conn.query('SELECT count(*)::int AS n FROM backoffice.tenant_metrics')).rows[0].n)
const tenantsSeen = async (conn) =>
  (await conn.query('SELECT DISTINCT tenant_id::text AS t FROM backoffice.tenant_metrics ORDER BY 1')).rows.map((r) => r.t)

// ---------------------------------------------------------------------------------------------------

async function main() {
  const su = await freshDatabase()
  await installFunctions(su, { designated: false })
  await installPolicies(su)

  out('')
  out('=== A. The floor: the runtime role carries no attribute that would make any of this vacuous ===')
  const attrs = (
    await su.query(`SELECT rolsuper, rolbypassrls, rolreplication, rolcreaterole FROM pg_roles WHERE rolname = $1`, [RT])
  ).rows[0]
  check('A1', 'the runtime role is NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE', attrs, {
    rolsuper: false,
    rolbypassrls: false,
    rolreplication: false,
    rolcreaterole: false,
  })

  const app = await connect(RT)
  check('A2', 'the runtime role reads its own tenant through the tenant policy and sees one tenant',
    await inTenant(app, A, () => tenantsSeen(app)), [A])

  out('')
  out('=== B. What PostgreSQL grants before anybody writes a GRANT, which decides whether the split is a no-op ===')
  const acl = (
    await su.query(
      `SELECT p.proacl::text AS acl FROM pg_catalog.pg_proc p
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'central' AND p.proname = 'sol_platform_session_open'`
    )
  ).rows[0]
  check('B1', 'a freshly created function carries a null ACL, which is PUBLIC EXECUTE and no GRANT anybody wrote', acl.acl, null)
  check('B1b', 'so the runtime role opens a session with no GRANT in the migration at all', typeof (await openSession(app)).sid, 'string')
  check('B1c', 'and has_function_privilege agrees before the revoke',
    (await su.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS y`, [RT, OPEN_SIG])).rows[0].y, true)

  await su.query(`
    REVOKE ALL ON FUNCTION ${OPEN_SIG} FROM PUBLIC;
    REVOKE ALL ON FUNCTION ${CLOSE_SIG} FROM PUBLIC;
  `)
  const root2 = await connect('postgres', 'postgres')
  await root2.query(`CREATE ROLE ${MINT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root2.end()
  await su.query(`
    GRANT USAGE ON SCHEMA backoffice, central TO ${MINT};
    GRANT EXECUTE ON FUNCTION ${OPEN_SIG} TO ${MINT};
    GRANT EXECUTE ON FUNCTION ${CLOSE_SIG} TO ${MINT};
    GRANT SELECT ON backoffice.tenant_metrics TO ${MINT};
  `)

  check('B2', 'after the revoke, request-path code on the runtime connection meets 42501 on the mint',
    await refusal(() => openSession(app), /permission denied for function/), '42501 (reason matches)')
  const mint = await connect(MINT)
  check('B2b', 'the designated connection opens it', typeof (await openSession(mint)).sid, 'string')
  check('B2c', 'and the runtime role is refused the close function too',
    await refusal(() => app.query(`SELECT central.sol_platform_session_close($1)`, [newToken()]), /permission denied for function/),
    '42501 (reason matches)')
  check('B3', 'the revoke did not touch the read path: the runtime role still reads its own tenant',
    await inTenant(app, B, () => tenantsSeen(app)), [B])
  check('B3b', 'and the ISO-13 check function stays executable by the runtime role, which the policy needs',
    (await su.query(`SELECT has_function_privilege($1, 'central.sol_platform_read_allowed(text,text)', 'EXECUTE') AS y`, [RT])).rows[0].y,
    true)

  out('')
  out('=== C. Does the split stop the MINT or the READ? The decision claims the read ===')
  const s1 = await openSession(mint, { grants: ['shared-plane:read'], reason: 'fleet sweep' })
  check('C1', 'the designated connection reads every tenant inside its own session',
    await inPlatform(mint, s1, () => tenantsSeen(mint)), [A, B])
  check('C2', 'THE SAME CLAIM, PRESENTED ON THE RUNTIME CONNECTION, READS EVERY TENANT TOO',
    await inPlatform(app, s1, () => tenantsSeen(app)), [A, B])
  check('C2b', 'and the row count it reads is the whole table, not a subset', await inPlatform(app, s1, () => countAll(app)), 3)
  out('    ^ C2 is the finding: the decision as written moves the MINT and not the READ. The claim is a')
  out('      bearer token with fleet reach, and the only thing keeping it inside the designated process')
  out('      is a TypeScript private field, not the engine.')

  out('')
  out("=== D. The variant the decision did not name: the designated role inside ISO-13's own clause ===")
  check('D0', 'inside a SECURITY DEFINER function session_user is the CALLER and current_user is the owner',
    (await app.query('SELECT central.sol_who() AS w')).rows[0].w, `${RT}/${OWNER}`)
  check('D0b', 'and on the designated connection it is the designated role',
    (await mint.query('SELECT central.sol_who() AS w')).rows[0].w, `${MINT}/${OWNER}`)

  await installFunctions(su, { designated: true })
  check('D1', 'with the clause, the stolen claim on the runtime connection reads nothing and says why',
    await refusal(() => inPlatform(app, s1, () => tenantsSeen(app)), /a cross-tenant read runs on a designated connection/),
    '42501 (reason matches)')
  check('D1b', 'while the designated connection still reads every tenant', await inPlatform(mint, s1, () => tenantsSeen(mint)), [A, B])
  check('D1c', 'and the runtime role own per-tenant read is untouched by the clause',
    await inTenant(app, A, () => tenantsSeen(app)), [A])
  check('D2', 'session_user is not forgeable: SET SESSION AUTHORIZATION is refused to a non-superuser',
    await sqlstate(() => app.query(`SET SESSION AUTHORIZATION ${MINT}`)), '42501')

  await su.query(`GRANT ${MINT} TO ${RT}`)
  check('D3', 'and SET ROLE, which a member CAN do, moves current_user and leaves session_user alone',
    await (async () => {
      await app.query(`SET ROLE ${MINT}`)
      const w = (await app.query(`SELECT session_user || '/' || current_user AS w`)).rows[0].w
      await app.query('RESET ROLE')
      return w
    })(), `${RT}/${MINT}`)
  check('D3b', 'so a member reaches the MINT through SET ROLE, which is why D2 and not D3 is the control',
    await (async () => {
      await app.query(`SET ROLE ${MINT}`)
      const r = await sqlstate(() => openSession(app))
      await app.query('RESET ROLE')
      return r
    })(), 'no-error')
  check('D3c', 'but even as a member with SET ROLE the READ stays refused, because session_user did not move',
    await (async () => {
      await app.query(`SET ROLE ${MINT}`)
      const r = await refusal(() => inPlatform(app, s1, () => tenantsSeen(app)), /a cross-tenant read runs on a designated connection/)
      await app.query('RESET ROLE')
      return r
    })(), '42501 (reason matches)')
  await su.query(`REVOKE ${MINT} FROM ${RT}`)

  out('')
  out('=== E. Who creates the third role, and what the serving role does if it is the one that has to ===')
  const prov = await connect(PROV)
  await prov.query(`CREATE ROLE ${MINT}_by_prov NOLOGIN`)
  const provGrant = (
    await su.query(
      `SELECT r.rolname AS grantor, m.admin_option, m.set_option, m.inherit_option
         FROM pg_catalog.pg_auth_members m
         JOIN pg_catalog.pg_roles r ON r.oid = m.grantor
        WHERE m.roleid = (SELECT oid FROM pg_roles WHERE rolname = '${MINT}_by_prov')
          AND m.member = (SELECT oid FROM pg_roles WHERE rolname = '${PROV}')`
    )
  ).rows[0]
  // The design says "the creator of a role becomes a member of it with admin option, and the grantor of
  // that automatic grant is the cluster's bootstrap superuser". Measured on 17.3, and the shape is
  // narrower than the reading this probe was written with: admin YES, set NO, inherit NO.
  check('E1', 'PG17 makes the CREATOR a member with ADMIN only: not SET, not INHERIT, granted by the bootstrap superuser',
    provGrant, { grantor: 'postgres', admin_option: true, set_option: false, inherit_option: false })
  check('E1c', 'so the creator cannot SET ROLE to what it created, on the automatic grant alone',
    await sqlstate(() => prov.query(`SET ROLE ${MINT}_by_prov`)), '42501')
  check('E1d', 'but ADMIN lets it grant ITSELF the SET option in one statement, which is the escalation',
    await sqlstate(() => prov.query(`GRANT ${MINT}_by_prov TO ${PROV} WITH SET OPTION`)), 'no-error')
  check('E1e', 'and then SET ROLE is allowed, which is why ISO-15 axis 2 reads MEMBER and not USAGE',
    await sqlstate(async () => {
      await prov.query(`SET ROLE ${MINT}_by_prov`)
      await prov.query('RESET ROLE')
    }), 'no-error')
  check('E1b', 'the direction is creator-is-member-of-created, so the created role reaches nothing',
    (await su.query(`SELECT pg_has_role('${MINT}_by_prov', '${PROV}', 'MEMBER') AS y`)).rows[0].y, false)
  check('E2', 'a serving role with no CREATEROLE cannot create the third role at all',
    await sqlstate(() => app.query(`CREATE ROLE ${MINT}_by_app NOLOGIN`)), '42501')

  const cr = await connect(CR)
  await cr.query(`CREATE ROLE ${MINT}_by_cr LOGIN`)
  // USAGE on the schema as well as EXECUTE on the function. A first version of this section granted
  // only EXECUTE and read 42501, which looked like the split holding and was a missing schema grant:
  // two privileges stand between request-path code and the mint, and only one of them is the split.
  await su.query(`
    GRANT USAGE ON SCHEMA central TO ${MINT}_by_cr;
    GRANT EXECUTE ON FUNCTION ${OPEN_SIG} TO ${MINT}_by_cr;
  `)
  check('E3', 'a serving role WITH CREATEROLE is MEMBER of the mint role it created and not USAGE of it',
    (await su.query(`SELECT pg_has_role('${CR}', '${MINT}_by_cr', 'MEMBER') AS m, pg_has_role('${CR}', '${MINT}_by_cr', 'USAGE') AS u`)).rows[0],
    { m: true, u: false })
  const crConn = await connect(CR)
  check('E3b', 'so its first SET ROLE is refused, which reads like the split holding',
    await sqlstate(() => crConn.query(`SET ROLE ${MINT}_by_cr`)), '42501')
  check('E3b2', 'and then it grants itself SET on its own admin option and mints: the split is VOID, not refused',
    await (async () => {
      await crConn.query(`GRANT ${MINT}_by_cr TO ${CR} WITH SET OPTION`)
      await crConn.query(`SET ROLE ${MINT}_by_cr`)
      const r = await sqlstate(() => openSession(crConn))
      await crConn.query('RESET ROLE')
      return r
    })(), 'no-error')
  check('E3c', 'ISO-15 axis 1 already refuses that host: rolcreaterole is must-be-false and it is true',
    (await su.query(`SELECT rolcreaterole FROM pg_roles WHERE rolname = '${CR}'`)).rows[0].rolcreaterole, true)
  check('E3d', 'and the ISO-15 axis 2 transitive read names the mint role from the serving role',
    (await su.query(
      `SELECT array_agg(rolname::text ORDER BY rolname)::text[] AS reached FROM pg_roles
        WHERE pg_has_role('${CR}', oid, 'MEMBER') AND rolname <> '${CR}'`
    )).rows[0].reached, [`${MINT}_by_cr`])
  check('E3e', 'the same read over the properly bootstrapped runtime role is empty',
    (await su.query(
      `SELECT coalesce(array_agg(rolname::text ORDER BY rolname), '{}')::text[] AS reached FROM pg_roles
        WHERE pg_has_role('${RT}', oid, 'MEMBER') AND rolname <> '${RT}'`
    )).rows[0].reached, [])
  check('E3f', 'and over the designated role itself, which is what its own process boot reads',
    (await su.query(
      `SELECT coalesce(array_agg(rolname::text ORDER BY rolname), '{}')::text[] AS reached FROM pg_roles
        WHERE pg_has_role('${MINT}', oid, 'MEMBER') AND rolname <> '${MINT}'`
    )).rows[0].reached, [])

  out('')
  out('=== F. The boot read that makes the posture detectable, and the single-process host ===')
  check('F1', 'has_function_privilege answers the question directly, false after the revoke',
    (await su.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS y`, [RT, OPEN_SIG])).rows[0].y, false)
  check('F1b', 'and true for the designated role',
    (await su.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS y`, [MINT, OPEN_SIG])).rows[0].y, true)
  await su.query(`GRANT ${MINT} TO ${RT}`)
  check('F1c', 'it follows role membership, so an indirect grant does not hide from it',
    (await su.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS y`, [RT, OPEN_SIG])).rows[0].y, true)
  await su.query(`REVOKE ${MINT} FROM ${RT}`)
  check('F2', 'a signature that does not exist raises rather than answering false',
    await sqlstate(() => su.query(`SELECT has_function_privilege($1, 'central.sol_platform_session_open(text)', 'EXECUTE')`, [RT])), '42883')
  check('F2b', 'and an unknown privilege name raises 22023, the trap has_table_privilege already carries',
    await sqlstate(() => su.query(`SELECT has_function_privilege($1, $2, 'EXEC')`, [RT, OPEN_SIG])), '22023')

  out('    the single-process host: designated and serving are one role, so both controls are void')
  await su.query(`GRANT EXECUTE ON FUNCTION ${OPEN_SIG} TO ${RT}`)
  await installFunctions(su, { designated: false })
  check('F3', 'with one role for both, the boot read answers true and the mint is open to request code',
    [
      (await su.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS y`, [RT, OPEN_SIG])).rows[0].y,
      typeof (await openSession(app)).sid,
    ], [true, 'string'])
  const s2 = await openSession(app)
  check('F3b', 'and that session reads every tenant from the process that serves tenant traffic',
    await inPlatform(app, s2, () => tenantsSeen(app)), [A, B])
  out('    ^ F3 is why a boot refusal here needs a flag: a one-container host cannot leave this state.')

  out('')
  out('=== G. Can ISO-15 axis 4, as it is written, see the host of F3? ===')
  const axis4 = async (role) =>
    (
      await su.query(
        `SELECT coalesce(array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text), '{}') AS fns
           FROM pg_catalog.pg_proc p
          WHERE p.prosecdef AND has_function_privilege($1, p.oid, 'EXECUTE')
            AND p.pronamespace = 'central'::regnamespace`,
        [role]
      )
    ).rows[0].fns
  const observedRt = await axis4(RT)
  const observedMint = await axis4(MINT)
  check('G1', 'in the F3 posture the runtime role observed set CONTAINS the open function',
    observedRt.some((f) => f.startsWith('central.sol_platform_session_open(')), true)
  check('G1b', 'and the designated role observed set contains it too, which is correct for that role',
    observedMint.some((f) => f.startsWith('central.sol_platform_session_open(')), true)
  out('    a recorded allowlist shared by both roles therefore permits the F3 host in silence: the')
  out('    signature is on the list because the DESIGNATED role legitimately needs it. The two-way')
  out('    comparison only names it if the recorded set is keyed BY ROLE, which ISO-15 does not say.')
  await su.query(`REVOKE EXECUTE ON FUNCTION ${OPEN_SIG} FROM ${RT}`)
  const observedRtAfter = await axis4(RT)
  check('G2', 'keyed by role, the same read separates the two postures cleanly',
    [observedRt.length - observedRtAfter.length, observedRtAfter.some((f) => f.startsWith('central.sol_platform_session_open('))],
    [1, false])

  out('')
  out('=== H. The residue the decision must write when it is taken ===')
  const s3 = await openSession(mint, { kind: 'operator', id: 'oncall-1', grants: ['shared-plane:read'], reason: 'incident' })
  check('H1', 'code executing inside the designated process opens a session as any principal it names',
    (await su.query('SELECT principal_kind, principal_id FROM central.sol_platform_sessions WHERE id = $1', [s3.sid])).rows[0],
    { principal_kind: 'operator', principal_id: 'oncall-1' })
  check('H2', 'and reads the live claim back verbatim inside the same transaction, so any code there reuses it',
    await (async () => {
      await mint.query('BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY')
      await mint.query(`SELECT set_config($1, $2 || '.x', true)`, [PLATFORM_GUC, s3.token])
      const back = (await mint.query(`SELECT current_setting($1, true) AS v`, [PLATFORM_GUC])).rows[0].v
      await mint.query('ROLLBACK')
      return back === `${s3.token}.x`
    })(), true)

  out('')
  out('=== Residue: this probe touched nothing outside its own database and roles ===')
  const strays = (
    await su.query(
      `SELECT coalesce(array_agg(rolname::text ORDER BY rolname), '{}')::text[] AS r FROM pg_roles
        WHERE rolname IN ('xt_review','app_rt','sol_owner','k_bypass')`
    )
  ).rows[0].r
  check('Z1', 'no role of the review of 2026-09-16 or of the hardening pass exists on this cluster', strays, [])

  for (const c of [app, mint, prov, cr, crConn]) await c.end()
  await su.end()
  const root = await dropEverything()
  await root.end()

  out('')
  out(`${established.length} assertions, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('HARNESS FAILURE', e)
  process.exit(2)
})
