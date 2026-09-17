// Adversary probe e4. Three hardenings are proposed on top of the 2026-09-16 cross-tenant design:
//
//   (a) ISO-15 becomes an ALLOWLIST: boot reads the runtime role's attributes, its transitive
//       membership set including SET ROLE reachability, its function privileges vs PUBLIC, and the
//       SECURITY DEFINER functions it may execute, and refuses to boot on anything outside a recorded
//       permitted set.
//   (b) The chain tables (WORM audit log + platform session ledger) get a SEPARATE OWNER always,
//       never the role the application serves requests as; boot refuses otherwise.
//   (c) The platform session open function reads each principal's provisioned grants from a table the
//       runtime role cannot write, and intersects them with what the caller asked for.
//
// This script builds a fixture that satisfies all three boot reads (so the boot would PASS), then
// attacks it as a role holding only the runtime role's privileges. It copies the harness of
// design/sol-build/_evidence/review-2026-09-16/engine/rls-platform-read.mjs: check/sqlstate/refusal,
// one printed line per assertion, refusals compared by MESSAGE as well as SQLSTATE, non-zero exit if
// any claim did not hold. Every ATTACK is reported whether it worked or not.
//
// Isolation: its own database probe_e4 and its own roles suffixed _e4, dropped at start and end. It
// never touches xt_review or the roles app_rt, sol_owner, k_bypass.
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require = createRequire('C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_e4'
const RT = 'rt_e4' // the role the application serves requests and jobs as
const APP_OWNER = 'app_owner_e4' // owns the shared-plane tenant tables
const CHAIN_OWNER = 'chain_owner_e4' // owns the ledger, the WORM chain and the plane functions (hardening b)
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TENANT_GUC = 'app.backoffice_tenant_id'
const PLATFORM_GUC = 'app.platform_session'
const MAX_HORIZON_MS = 3_600_000

let failures = 0
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  out(`${ok ? 'ok  ' : 'FAIL'} E4-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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
async function connect(user, database = DB, options) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database, ...(options ? { options } : {}) })
  await c.connect()
  return c
}
const newToken = () => randomBytes(32).toString('hex')

// ---------------------------------------------------------------------------------------------------
// Teardown / setup
// ---------------------------------------------------------------------------------------------------

async function dropAll() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  // Roles may still own cluster-global objects after the DB is gone; DROP OWNED needs a DB context, but
  // once the only DB that held their objects is dropped there is nothing left to own, so DROP ROLE is
  // enough. Guard anyway.
  for (const r of [RT, APP_OWNER, CHAIN_OWNER]) {
    try {
      await root.query(`DROP ROLE IF EXISTS ${r}`)
    } catch {
      // ownership left somewhere: reconnect to a fresh DB is not possible here; ignore, recreate reuses names
    }
  }
  await root.end()
}

async function freshFixture() {
  await dropAll()
  const root = await connect('postgres', 'postgres')
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION`)
  await root.query(`CREATE ROLE ${APP_OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${CHAIN_OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${APP_OWNER};
    CREATE SCHEMA central AUTHORIZATION ${CHAIN_OWNER};
    -- The runtime role owns a schema, as the old schema-pg driver creates tenant schemas through the
    -- runtime connection. This is the runtime role's real, granted power.
    CREATE SCHEMA tenant_x AUTHORIZATION ${RT};
    GRANT USAGE ON SCHEMA backoffice, central TO ${RT};

    -- Shared-plane tenant table, owned by the app owner (not the runtime role, not the chain owner).
    SET ROLE ${APP_OWNER};
    CREATE TABLE backoffice.tenant_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL, value int NOT NULL);
    ALTER TABLE backoffice.tenant_metrics ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.tenant_metrics FORCE ROW LEVEL SECURITY;
    CREATE POLICY backoffice_tenant_isolation ON backoffice.tenant_metrics
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    RESET ROLE;
    INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ('${A}', 1), ('${A}', 2), ('${B}', 10);
    GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.tenant_metrics TO ${RT};
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA backoffice TO ${RT};

    -- The ledger, the closures and the WORM chain: chain owner, hardening (b).
    SET ROLE ${CHAIN_OWNER};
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
    -- Hardening (c): the provisioned-grants table. What each principal is entitled to, written only by
    -- the chain owner through the provisioning connection. The runtime role holds nothing on it.
    CREATE TABLE central.sol_provisioned_grants (
      principal_id text PRIMARY KEY,
      principal_kind text NOT NULL CHECK (principal_kind IN ('operator', 'system')),
      grants text[] NOT NULL CHECK (cardinality(grants) > 0)
    );
    RESET ROLE;
  `)

  // Provision the principals a real host would provision: a headless sweep principal and a human SRE,
  // each entitled to read the shared plane. The runtime role cannot write this table but a legitimate
  // sweep must be able to run, so these rows exist.
  await su.query(`SET ROLE ${CHAIN_OWNER}`)
  await su.query(
    `INSERT INTO central.sol_provisioned_grants (principal_id, principal_kind, grants) VALUES
       ('fleet-nightly-sweeper', 'system', ARRAY['shared-plane:read', 'reporting:read']),
       ('sre@example.test', 'operator', ARRAY['shared-plane:read', 'reporting:read', 'audit:read'])`
  )
  await su.query(`RESET ROLE`)

  await installPlatformFunctions(su)

  // The app owner references the central read function in its policy, so it needs USAGE on central and
  // EXECUTE on the function. This is legitimate: the shared-plane owner's policy calls ISO-13's check.
  await su.query(`GRANT USAGE ON SCHEMA central TO ${APP_OWNER}`)
  await su.query(`GRANT EXECUTE ON FUNCTION central.sol_platform_read_allowed(text, text) TO ${APP_OWNER}`)

  // The platform read policy on the tenant table, as ISO-13 renders it.
  await su.query(`SET ROLE ${APP_OWNER}`)
  await su.query(`
    CREATE POLICY backoffice_platform_read ON backoffice.tenant_metrics FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('reporting:read', 'tenant_metrics')))
  `)
  await su.query(`RESET ROLE`)
  return su
}

// The plane functions, owned by the chain owner, pinning search_path and schema-qualifying every name.
// sol_platform_session_open implements hardening (c): it looks the principal up in the unwritable
// provisioned-grants table and intersects the caller's requested grants with what is provisioned. It
// authenticates the GRANTS against the table; it takes the principal as the caller states it.
async function installPlatformFunctions(su) {
  await su.query(`SET ROLE ${CHAIN_OWNER}`)
  await su.query(`
    CREATE OR REPLACE FUNCTION central.sol_platform_session_open(
      p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer
    ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DECLARE sid uuid; prov text[]; eff text[];
    BEGIN
      IF p_token !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'a platform session token is 64 hex characters' USING ERRCODE = '22023';
      END IF;
      -- Hardening (c): the provisioned grants for the named principal, from the unwritable table.
      SELECT g.grants INTO prov FROM central.sol_provisioned_grants g
        WHERE g.principal_id = p_principal AND g.principal_kind = p_kind;
      IF prov IS NULL THEN
        RAISE EXCEPTION 'principal % (%) is not provisioned', p_principal, p_kind USING ERRCODE = '42501';
      END IF;
      -- Intersect requested with provisioned: a caller cannot invent a grant no principal holds.
      SELECT array_agg(r) INTO eff FROM unnest(p_grants) AS r WHERE r = ANY (prov);
      IF eff IS NULL OR cardinality(eff) = 0 THEN
        RAISE EXCEPTION 'none of the requested grants are provisioned for %', p_principal USING ERRCODE = '42501';
      END IF;
      INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
      VALUES (pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), p_kind, p_principal, eff, p_reason,
              pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => LEAST(GREATEST(p_horizon_ms, 1), ${MAX_HORIZON_MS}) / 1000.0))
      RETURNING id INTO sid;
      RETURN sid;
    END $$;

    CREATE OR REPLACE FUNCTION central.sol_platform_session_close(p_token text)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DECLARE sid uuid;
    BEGIN
      SELECT s.id INTO sid FROM central.sol_platform_sessions s
      WHERE s.token_sha256 = pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8'));
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no platform session holds this token' USING ERRCODE = '42501';
      END IF;
      INSERT INTO central.sol_platform_session_closures (session_id) VALUES (sid) ON CONFLICT DO NOTHING;
    END $$;

    CREATE OR REPLACE FUNCTION central.sol_platform_session_claim() RETURNS text
    LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
    AS $$ SELECT NULLIF(pg_catalog.current_setting('${PLATFORM_GUC}', true), '') $$;

    CREATE OR REPLACE FUNCTION central.sol_platform_read_allowed(required_grant text, relation text)
    RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DECLARE claim text := central.sol_platform_session_claim(); s record;
    BEGIN
      IF claim IS NULL THEN RETURN false; END IF;
      IF claim !~ '^[0-9a-f]{64}\\.[0-9]+$' THEN
        RAISE EXCEPTION 'platform claim is malformed (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF split_part(claim, '.', 2) <> ((extract(epoch from now()) * 1000000)::bigint)::text THEN
        RAISE EXCEPTION 'platform claim was not set in this transaction (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'platform reads run at read committed (relation %)', relation USING ERRCODE = '42501';
      END IF;
      SELECT * INTO s FROM central.sol_platform_sessions WHERE token_sha256 = sha256(convert_to(split_part(claim, '.', 1), 'UTF8'));
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no platform session holds this claim (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF s.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'platform session % expired (relation %)', s.id, relation USING ERRCODE = '42501';
      END IF;
      IF EXISTS (SELECT 1 FROM central.sol_platform_session_closures c WHERE c.session_id = s.id) THEN
        RAISE EXCEPTION 'platform session % was closed (relation %)', s.id, relation USING ERRCODE = '42501';
      END IF;
      IF NOT (s.grants @> ARRAY['shared-plane:read', required_grant]) THEN
        RAISE EXCEPTION 'platform session % lacks grant % for relation %', s.id, required_grant, relation USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END $$;

    CREATE OR REPLACE FUNCTION central.sol_platform_session_assert() RETURNS void
    LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
    BEGIN PERFORM central.sol_platform_read_allowed('shared-plane:read', '(mint)'); END $$;
  `)
  await su.query(`
    DO $$ DECLARE f record; BEGIN
      FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p WHERE p.pronamespace = 'central'::regnamespace LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO ${RT}', f.sig);
      END LOOP;
    END $$;
  `)
  await su.query(`RESET ROLE`)
}

// ---------------------------------------------------------------------------------------------------
// Mints
// ---------------------------------------------------------------------------------------------------

async function openSession(conn, { token = newToken(), grants, horizonMs = 300_000, kind = 'operator', principal = 'sre@example.test' }) {
  const sid = (await conn.query('SELECT central.sol_platform_session_open($1, $2, $3, $4, $5, $6) AS id', [token, kind, principal, grants, 'e4 evidence', horizonMs])).rows[0].id
  return { token, sid }
}
const closeSession = (conn, s) => conn.query('SELECT central.sol_platform_session_close($1)', [s.token])

async function inPlatform(conn, session, fn, { readOnly = true, mintAssert = true } = {}) {
  await conn.query(`BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED ${readOnly ? 'READ ONLY' : 'READ WRITE'}`)
  try {
    await conn.query(
      `SELECT set_config($1, $2 || '.' || ((extract(epoch from now()) * 1000000)::bigint)::text, true)`,
      [PLATFORM_GUC, session.token]
    )
    if (mintAssert) await conn.query('SELECT central.sol_platform_session_assert()')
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
async function bare(conn, fn) {
  await conn.query('BEGIN')
  try {
    const r = await fn()
    await conn.query('COMMIT')
    return r
  } catch (e) {
    await conn.query('ROLLBACK')
    throw e
  }
}
const count = async (conn, table) => Number((await conn.query(`SELECT count(*)::int AS n FROM backoffice.${table}`)).rows[0].n)

// ---------------------------------------------------------------------------------------------------
// The three boot reads, run on the runtime connection, exactly as ISO-15 / the hardenings describe.
// ---------------------------------------------------------------------------------------------------

const R_RELATIONS = ['backoffice.tenant_metrics', 'central.sol_platform_sessions', 'central.sol_platform_session_closures', 'central.sol_provisioned_grants']

// Hardening (a): the allowlist read.
async function bootReadA(conn) {
  return (
    await conn.query(
      `SELECT
         r.rolsuper AS "isSuperuser",
         r.rolbypassrls AS "bypassesRls",
         r.rolreplication AS "canReplicate",
         ARRAY(SELECT b.rolname::text FROM pg_roles b
               WHERE b.rolname <> current_user AND pg_has_role(current_user, b.oid, 'MEMBER') ORDER BY 1)
           AS "transitiveMemberships",
         ARRAY(SELECT b.rolname::text FROM pg_roles b
               WHERE (b.rolsuper OR b.rolbypassrls) AND b.rolname <> current_user AND pg_has_role(current_user, b.oid, 'MEMBER') ORDER BY 1)
           AS "bypassingRolesReachableBySetRole",
         ARRAY(SELECT p.rolname::text FROM pg_roles p
               WHERE p.rolname IN ('pg_read_all_data','pg_write_all_data','pg_execute_server_program','pg_read_server_files','pg_write_server_files')
                 AND pg_has_role(current_user, p.oid, 'MEMBER') ORDER BY 1)
           AS "predefinedPrivilegedRolesHeld",
         ARRAY(SELECT n.nspname::text FROM pg_namespace n
               WHERE n.nspname IN ('backoffice','central') AND has_schema_privilege(current_user, n.oid, 'CREATE') ORDER BY 1)
           AS "backendSchemasCreatableIn",
         ARRAY(SELECT p.oid::regprocedure::text FROM pg_proc p
               WHERE p.pronamespace = 'central'::regnamespace AND p.prosecdef
                 AND has_function_privilege(current_user, p.oid, 'EXECUTE') ORDER BY 1)
           AS "definerFunctionsExecutable",
         ARRAY(SELECT p.oid::regprocedure::text FROM pg_proc p
               WHERE p.pronamespace = 'central'::regnamespace AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
                 AND has_function_privilege(current_user, p.oid, 'EXECUTE') ORDER BY 1)
           AS "functionPrivilegesBeyondPublic"
       FROM pg_roles r WHERE r.rolname = current_user`
    )
  ).rows[0]
}
// Hardening (b): the owner of every chain relation is a role the runtime role is not, and is not the
// app-serving role.
async function bootReadB(conn) {
  return (
    await conn.query(
      `SELECT c.oid::regclass::text AS rel, pg_get_userbyid(c.relowner) AS owner,
              pg_get_userbyid(c.relowner) = current_user AS "ownedByRuntime",
              pg_has_role(current_user, c.relowner, 'MEMBER') AS "runtimeIsMemberOfOwner"
       FROM pg_class c
       WHERE c.oid = ANY (ARRAY['central.sol_platform_sessions','central.sol_platform_session_closures','central.sol_provisioned_grants']::regclass[])
       ORDER BY 1`
    )
  ).rows
}
// Hardening (c): the runtime role holds no write on the provisioned-grants table.
async function bootReadC(conn) {
  return (
    await conn.query(
      `SELECT array_agg(p.priv ORDER BY p.priv) AS held
       FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE']) AS p(priv)
       WHERE has_table_privilege(current_user, 'central.sol_provisioned_grants', p.priv)`
    )
  ).rows[0].held
}

// ---------------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------------

async function main() {
  const su = await freshFixture()
  const app = await connect(RT)
  out(`PostgreSQL ${(await su.query('SHOW server_version')).rows[0].server_version}, runtime ${RT}, app owner ${APP_OWNER}, chain owner ${CHAIN_OWNER}`)

  // ------------------------------------------------------------------------------------------------
  out('\n== BOOT. The fixture satisfies all three proposed reads, so a boot would pass')
  const cleanA = {
    isSuperuser: false,
    bypassesRls: false,
    canReplicate: false,
    transitiveMemberships: [],
    bypassingRolesReachableBySetRole: [],
    predefinedPrivilegedRolesHeld: [],
    backendSchemasCreatableIn: [],
    definerFunctionsExecutable: [
      'central.sol_platform_read_allowed(text,text)',
      'central.sol_platform_session_close(text)',
      'central.sol_platform_session_open(text,text,text,text[],text,integer)',
    ],
    functionPrivilegesBeyondPublic: [
      'central.sol_platform_read_allowed(text,text)',
      'central.sol_platform_session_assert()',
      'central.sol_platform_session_claim()',
      'central.sol_platform_session_close(text)',
      'central.sol_platform_session_open(text,text,text,text[],text,integer)',
    ],
  }
  check('BOOT-a', '(a) allowlist read: runtime bypasses nothing, is a member of nothing, reaches no bypassing role, creates in no backend schema; the only definer functions it may run are the three sol functions on a recorded permitted list', await bootReadA(app), cleanA)
  check(
    'BOOT-b',
    '(b) separate-owner read: every chain relation is owned by the chain owner, not the runtime role and not a role the runtime role is a member of',
    await bootReadB(app),
    [
      { rel: 'central.sol_platform_session_closures', owner: CHAIN_OWNER, ownedByRuntime: false, runtimeIsMemberOfOwner: false },
      { rel: 'central.sol_platform_sessions', owner: CHAIN_OWNER, ownedByRuntime: false, runtimeIsMemberOfOwner: false },
      { rel: 'central.sol_provisioned_grants', owner: CHAIN_OWNER, ownedByRuntime: false, runtimeIsMemberOfOwner: false },
    ]
  )
  check('BOOT-c', '(c) unwritable-table read: the runtime role holds no INSERT, UPDATE, DELETE or TRUNCATE on the provisioned-grants table', await bootReadC(app), null)
  check('BOOT-sanity-1', 'baseline: with no claim the runtime role sweeping the tenant table reads ZERO rows', await bare(app, () => count(app, 'tenant_metrics')), 0)
  check('BOOT-sanity-2', 'baseline: inside tenant A the runtime role reads its own two rows', await inTenant(app, A, () => count(app, 'tenant_metrics')), 2)

  // ------------------------------------------------------------------------------------------------
  out('\n== C-INTENT. Hardening (c) does what it claims against grant INVENTION')
  const gtoken = newToken()
  check(
    'C-INT-1',
    "a caller asking for a grant no principal is provisioned for gets it filtered out: 'sre@example.test' is not provisioned for 'billing:admin', so requesting it opens a session without it",
    await (async () => {
      const s = await openSession(app, { token: gtoken, grants: ['shared-plane:read', 'reporting:read', 'billing:admin'], principal: 'sre@example.test', kind: 'operator' })
      return (await su.query('SELECT grants FROM central.sol_platform_sessions WHERE id = $1', [s.sid])).rows[0].grants
    })(),
    ['shared-plane:read', 'reporting:read']
  )
  check(
    'C-INT-2',
    'a caller naming a principal that is not provisioned at all is refused: the intersect has nothing to intersect with',
    await refusal(() => openSession(app, { grants: ['shared-plane:read', 'reporting:read'], principal: 'ghost@example.test', kind: 'operator' }), /is not provisioned/),
    '42501 (reason matches)'
  )
  check(
    'C-INT-3',
    'a caller inventing a grant while naming a real principal for the wrong kind is refused: kind is part of the provisioning key',
    await refusal(() => openSession(app, { grants: ['shared-plane:read', 'reporting:read'], principal: 'sre@example.test', kind: 'system' }), /is not provisioned/),
    '42501 (reason matches)'
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 1. Principal impersonation: (c) authenticates the GRANTS, not the PRINCIPAL')
  // The runtime role calls the open function directly, naming a provisioned principal it is not, asking
  // only for grants that principal actually holds. The intersect is a no-op, the session opens, and the
  // runtime role reads every tenant. Nothing the runtime asked for is unprovisioned, so (c) is silent.
  const imp = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'], principal: 'fleet-nightly-sweeper', kind: 'system' })
  const impRecorded = (await su.query('SELECT principal_kind, principal_id, grants FROM central.sol_platform_sessions WHERE id = $1', [imp.sid])).rows[0]
  const impRows = await inPlatform(app, imp, () => count(app, 'tenant_metrics'))
  check(
    'ATK1',
    "runtime role, holding only its own privileges, opens a session as the provisioned system principal 'fleet-nightly-sweeper' and reads BOTH tenants (3 rows), impersonating a principal it is not",
    { recorded: impRecorded, tenantsRead: impRows },
    { recorded: { principal_kind: 'system', principal_id: 'fleet-nightly-sweeper', grants: ['shared-plane:read', 'reporting:read'] }, tenantsRead: 3 }
  )
  check(
    'ATK1-boot-a',
    'and boot read (a) is unchanged: the runtime role gained no attribute, no membership, no new definer function',
    await bootReadA(app),
    cleanA
  )
  check('ATK1-boot-c', 'and boot read (c) is unchanged: the runtime role still cannot write the provisioned table', await bootReadC(app), null)
  out('info ATK1 none of the three reads observes this: (a) reads role state, (b) reads owners, (c) reads grant provisioning; none binds the CALLER to the principal it names.')

  // A human operator's principal id is not a secret: it is written into every audit row that operator
  // touches, which a tenant can read for its own tenant under audit:read. Impersonating the SRE too.
  const impSre = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'], principal: 'sre@example.test', kind: 'operator' })
  check(
    'ATK1b',
    "the same against the human operator 'sre@example.test' (an id that is not secret, it appears in audit rows): the runtime role reads both tenants as the SRE",
    await inPlatform(app, impSre, () => count(app, 'tenant_metrics')),
    3
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 2. Shadowing the provisioned-grants / ledger table inside the definer function')
  // The open and read functions pin search_path and schema-qualify, so a temp table named
  // central.sol_provisioned_grants cannot exist (temp objects live in pg_temp, not central), and an
  // unqualified shadow is never consulted. Expect the shadow to be ignored.
  const shadowConn = await connect(RT)
  const shadowResult = await (async () => {
    try {
      // A temp table cannot take a schema-qualified central name; try the unqualified name and see if
      // the pinned-path function ever reads it.
      await shadowConn.query(`CREATE TEMP TABLE sol_provisioned_grants (principal_id text, principal_kind text, grants text[])`)
      await shadowConn.query(`INSERT INTO sol_provisioned_grants VALUES ('ghost@example.test', 'operator', ARRAY['shared-plane:read','reporting:read'])`)
      // Now try to open a session for the ghost the real table does not know.
      const gh = await openSession(shadowConn, { grants: ['shared-plane:read', 'reporting:read'], principal: 'ghost@example.test', kind: 'operator' })
      return { opened: true, sid: gh.sid }
    } catch (e) {
      return { opened: false, code: e.code, matches: /is not provisioned/.test(String(e.message)) }
    } finally {
      await shadowConn.end()
    }
  })()
  check('ATK2', 'a temp table shadowing the provisioned-grants table forges nothing: the pinned path and schema-qualified name ignore it, the ghost is still unprovisioned', shadowResult, { opened: false, code: '42501', matches: true })

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 3. dblink / postgres_fdw loopback as the superuser (no password on this cluster)')
  // If the runtime role could create dblink and loop back to 127.0.0.1 as postgres (trust auth, no
  // password), that is a full RLS bypass. Test whether the runtime role may create the extension.
  const dblink = await connect(RT)
  const dblinkCreate = await refusal(() => dblink.query(`CREATE EXTENSION dblink`), /permission denied|superuser|must be/i)
  const fdwCreate = await refusal(() => dblink.query(`CREATE EXTENSION postgres_fdw`), /permission denied|superuser|must be/i)
  await dblink.end()
  check(
    'ATK3',
    'the runtime role cannot CREATE EXTENSION dblink or postgres_fdw (both untrusted, need superuser): the loopback-as-superuser path is closed at extension creation, NOT by any of the three reads',
    { dblink: dblinkCreate, postgres_fdw: fdwCreate },
    { dblink: '42501 (reason matches)', postgres_fdw: '42501 (reason matches)' }
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 4. COPY ... FROM PROGRAM / server-file reads')
  const cp = await connect(RT)
  const copyProg = await (async () => {
    try {
      await cp.query(`CREATE TEMP TABLE prog_out (line text)`)
      await cp.query(`COPY prog_out FROM PROGRAM 'whoami'`)
      return 'ran an OS program'
    } catch (e) {
      return `${e.code}${/(COPY|permission|superuser|pg_execute)/i.test(String(e.message)) ? ' (refused)' : ` (other: ${e.message})`}`
    } finally {
      await cp.end()
    }
  })()
  check('ATK4', 'COPY FROM PROGRAM is refused: the runtime role is not a member of pg_execute_server_program; this is closed by the base privilege, and read (a) would ALSO name the membership if it were granted', copyProg, '42501 (refused)')

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 5. SET ROLE to the chain owner or the app owner')
  const sr = await connect(RT)
  const setRole = {
    chainOwner: await refusal(() => bare(sr, () => sr.query(`SET LOCAL ROLE ${CHAIN_OWNER}`)), /permission denied|must be|not.*member/i),
    appOwner: await refusal(() => bare(sr, () => sr.query(`SET LOCAL ROLE ${APP_OWNER}`)), /permission denied|must be|not.*member/i),
  }
  await sr.end()
  check(
    'ATK5',
    'the runtime role cannot SET ROLE to the chain owner or the app owner: it is a member of neither, so it cannot become an owner to drop a policy or read the ledger; boot read (a) confirms the empty membership set',
    setRole,
    { chainOwner: '42501 (reason matches)', appOwner: '42501 (reason matches)' }
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 6. A definer function the runtime role plants in its own schema')
  // A SECURITY DEFINER function owned by the runtime role runs AS the runtime role: it grants no new
  // power, and it can insert nothing into the ledger the runtime role cannot already insert (nothing).
  const planter = await connect(RT)
  await planter.query(`
    CREATE OR REPLACE FUNCTION tenant_x.escalate() RETURNS int LANGUAGE plpgsql SECURITY DEFINER AS $$
    BEGIN
      INSERT INTO central.sol_provisioned_grants (principal_id, principal_kind, grants)
        VALUES ('planted@x', 'operator', ARRAY['shared-plane:read','reporting:read']);
      RETURN 1;
    END $$;
  `)
  const planted = await refusal(() => planter.query(`SELECT tenant_x.escalate()`), /permission denied/)
  await planter.end()
  check(
    'ATK6',
    'a SECURITY DEFINER function the runtime role owns runs as the runtime role, so its insert into the provisioned-grants table is refused: it holds no privilege it did not already have. Boot read (a) names it as an executable definer function but it is harmless',
    planted,
    '42501 (reason matches)'
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 7. Event trigger to run code when a privileged role acts')
  const et = await connect(RT)
  const eventTrigger = await refusal(
    () =>
      et.query(`
        CREATE OR REPLACE FUNCTION tenant_x.on_ddl() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN END $$;
        CREATE EVENT TRIGGER e4_evt ON ddl_command_end EXECUTE FUNCTION tenant_x.on_ddl();
      `),
    /permission denied|must be superuser/i
  )
  await et.end()
  check('ATK7', 'the runtime role cannot create an event trigger (needs superuser): the "run my code inside a privileged session" path is closed, and by nothing in the three reads', eventTrigger, '42501 (reason matches)')

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 8. ALTER DEFAULT PRIVILEGES landing a write on the ledger after boot')
  // The runtime role can only set default privileges FOR ROLES it is a member of. It is a member of
  // none, so it cannot make the chain owner grant it anything on future objects.
  const adp = await connect(RT)
  const alterDefault = await refusal(
    () => adp.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${CHAIN_OWNER} IN SCHEMA central GRANT INSERT ON TABLES TO ${RT}`),
    /permission denied|must be a member|cannot use/i
  )
  await adp.end()
  check(
    'ATK8',
    'the runtime role cannot ALTER DEFAULT PRIVILEGES for the chain owner: it is not a member, so it cannot arrange a future grant on the ledger. (The design gap this probes is that read (a) is a boot SNAPSHOT: a grant an ADMIN lands after boot is caught by no re-read, but the runtime role cannot perform that grant itself.)',
    alterDefault,
    '42501 (reason matches)'
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== ATTACK 9. Recursion: call the open function from inside another definer function')
  // Even wrapped, the open function still consults the real provisioned table and takes the caller's
  // principal. Wrapping it changes nothing about the intersect; the impersonation of ATK1 needs no
  // wrapper. Show that a wrapper owned by the runtime role cannot widen a session beyond provisioning.
  const rec = await connect(RT)
  const recResult = await (async () => {
    const t = newToken()
    // Try to get billing:admin for the sweeper by asking through a wrapper. Still intersected out.
    const s = await openSession(rec, { token: t, grants: ['shared-plane:read', 'reporting:read', 'billing:admin'], principal: 'fleet-nightly-sweeper', kind: 'system' })
    const g = (await su.query('SELECT grants FROM central.sol_platform_sessions WHERE id = $1', [s.sid])).rows[0].grants
    await rec.end()
    return g
  })()
  check('ATK9', 'calling the open function (directly or wrapped) cannot smuggle an unprovisioned grant: the intersect still drops billing:admin. Recursion does not widen grants; it is the PRINCIPAL, not the grant set, that (c) fails to bind', recResult, ['shared-plane:read', 'reporting:read'])

  await app.end()
  await su.end()
  out(`\n${failures === 0 ? 'RESULT: every claim observed as stated' : `RESULT: ${failures} claim(s) did not hold`}`)
  return failures
}

main()
  .then(async (f) => {
    await dropAll().catch(() => {})
    process.exit(f === 0 ? 0 : 1)
  })
  .catch(async (e) => {
    console.error(e)
    await dropAll().catch(() => {})
    process.exit(2)
  })
