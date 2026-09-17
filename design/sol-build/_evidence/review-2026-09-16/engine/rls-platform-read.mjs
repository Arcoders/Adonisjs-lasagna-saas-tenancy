// Engine evidence for the cross-tenant review of 2026-09-16, third version (after panel 1), extended
// after panel 2.
//
// Runs against a real PostgreSQL and asserts every engine-level claim the review makes, as a runtime
// role that is neither superuser nor BYPASSRLS, over tables and functions owned by a role that is
// neither either, because a superuser owner bypasses row security even under FORCE and would prove
// nothing (panel 1, bypass-3). Each assertion prints one line; the run exits non-zero if any claim
// did not hold. Where two constructs share a SQLSTATE, the assertion also reads the message, so no
// refusal passes for another refusal's reason (panel 1, instruments-13). Section M plants mutants of
// the proposed design, one construct at a time, and asserts that the property the construct carries
// breaks.
//
//   PGPORT=55497 node rls-platform-read.mjs
//
// The `pg` driver is resolved from the old monorepo (PG_MODULE_FROM), because this repository has no
// package.json on purpose. The script drops and recreates the database `xt_review` and the roles
// `app_rt`, `sol_owner` and `k_bypass`; do not point it at a cluster that holds them for another
// purpose. It needs PostgreSQL 16 or later, for `GRANT ... WITH INHERIT FALSE` in section K.
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'xt_review'
const RT = 'app_rt'
const OWNER = 'sol_owner'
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
  out(`${ok ? 'ok  ' : 'FAIL'} ${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
}
// The SQLSTATE, or 'no-error'.
async function sqlstate(fn) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return e.code ?? String(e.message)
  }
}
// The SQLSTATE and whether the message carries the expected reason.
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
// Fixture
// ---------------------------------------------------------------------------------------------------

async function freshDatabase() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  await root.query(`CREATE DATABASE ${DB}`)
  for (const r of [RT, OWNER]) await root.query(`DROP ROLE IF EXISTS ${r}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    CREATE SCHEMA central AUTHORIZATION ${OWNER};
    -- A schema the runtime role owns, as the old schema-pg driver creates tenant schemas through the
    -- runtime connection (packages/core/src/services/isolation/schema_pg_driver.ts:78 at e861abd).
    CREATE SCHEMA tenant_x AUTHORIZATION ${RT};
    GRANT USAGE ON SCHEMA backoffice, central TO ${RT};

    SET ROLE ${OWNER};
    CREATE TABLE backoffice.tenant_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL, value int NOT NULL);
    CREATE TABLE backoffice.sso_configs (id serial PRIMARY KEY, tenant_id uuid NOT NULL, client_secret text NOT NULL);
    CREATE TABLE backoffice.processed_events (id serial PRIMARY KEY, tenant_id uuid NULL, payload text NOT NULL);
    CREATE TABLE backoffice.feature_defaults (id serial PRIMARY KEY, tenant_id uuid NULL, flag text NOT NULL);
    CREATE TABLE backoffice.empty_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL);
    CREATE TABLE backoffice.metrics_p (tenant_id uuid NOT NULL, v int NOT NULL) PARTITION BY LIST (tenant_id);
    CREATE TABLE backoffice.metrics_p_a PARTITION OF backoffice.metrics_p FOR VALUES IN ('${A}');
    CREATE TABLE backoffice.metrics_p_b PARTITION OF backoffice.metrics_p FOR VALUES IN ('${B}');
    -- Per-tenant through its parent, as the old stub creates tenant_webhook_deliveries: no tenant column.
    CREATE TABLE backoffice.webhook_deliveries (id serial PRIMARY KEY, webhook_id int NOT NULL);
    CREATE TABLE backoffice.chain_nullable (tenant_id uuid NULL, seq bigint NOT NULL, UNIQUE (tenant_id, seq));
    CREATE TABLE backoffice.chain_keyed (chain_key text NOT NULL, tenant_id uuid NULL, seq bigint NOT NULL, UNIQUE (chain_key, seq));
    CREATE TABLE backoffice.chain_nulls_not_distinct (tenant_id uuid NULL, seq bigint NOT NULL, UNIQUE NULLS NOT DISTINCT (tenant_id, seq));
    CREATE TABLE backoffice.audit_logs (
      id serial PRIMARY KEY, tenant_id uuid NULL, actor_type text NOT NULL, actor_id text NULL, action text NOT NULL
    );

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
    CREATE FUNCTION central.sol_no_mutate() RETURNS trigger LANGUAGE plpgsql
      SET search_path = pg_catalog, pg_temp AS $$
      BEGIN RAISE EXCEPTION 'relation % is append-only', TG_TABLE_NAME USING ERRCODE = 'P0001'; END $$;
    CREATE TRIGGER sessions_no_mutate BEFORE UPDATE OR DELETE ON central.sol_platform_sessions
      FOR EACH ROW EXECUTE FUNCTION central.sol_no_mutate();
    CREATE TRIGGER sessions_no_truncate BEFORE TRUNCATE ON central.sol_platform_sessions
      FOR EACH STATEMENT EXECUTE FUNCTION central.sol_no_mutate();
    CREATE TRIGGER closures_no_mutate BEFORE UPDATE OR DELETE ON central.sol_platform_session_closures
      FOR EACH ROW EXECUTE FUNCTION central.sol_no_mutate();
    CREATE TRIGGER closures_no_truncate BEFORE TRUNCATE ON central.sol_platform_session_closures
      FOR EACH STATEMENT EXECUTE FUNCTION central.sol_no_mutate();
    RESET ROLE;

    INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ('${A}', 1), ('${A}', 2), ('${B}', 10);
    INSERT INTO backoffice.sso_configs (tenant_id, client_secret) VALUES ('${A}', 'secret-a'), ('${B}', 'secret-b');
    INSERT INTO backoffice.processed_events (tenant_id, payload) VALUES (NULL, 'unattributed'), ('${A}', 'a'), ('${B}', 'b');
    INSERT INTO backoffice.feature_defaults (tenant_id, flag) VALUES (NULL, 'default'), ('${A}', 'a'), ('${B}', 'b');
    INSERT INTO backoffice.metrics_p VALUES ('${A}', 1), ('${B}', 2);
    INSERT INTO backoffice.audit_logs (tenant_id, actor_type, actor_id, action)
      VALUES ('${A}', 'system', NULL, 'seed-a'), ('${B}', 'system', NULL, 'seed-b'), (NULL, 'system', NULL, 'seed-platform');

    -- The runtime role's privileges. The shared plane's ordinary tables: full DML. The partitioned
    -- relation: its parent only, never a leaf (panel 1, bypass-1). The audit table: select only, the
    -- append goes through its function (WRM-11). The session ledger: nothing at all (panel 1,
    -- instruments-1 and bypass-4).
    GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.tenant_metrics, backoffice.sso_configs,
      backoffice.processed_events, backoffice.feature_defaults, backoffice.empty_metrics, backoffice.metrics_p TO ${RT};
    GRANT SELECT, INSERT ON backoffice.chain_nullable, backoffice.chain_keyed, backoffice.chain_nulls_not_distinct TO ${RT};
    GRANT SELECT ON backoffice.audit_logs TO ${RT};
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA backoffice TO ${RT};
  `)
  return su
}

// The old stub's policy, in substance: packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub,
// lines 57-63 at e861abd.
async function installOldPolicy(su, table) {
  await su.query(`
    ALTER TABLE backoffice.${table} ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.${table} FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS backoffice_tenant_isolation ON backoffice.${table};
    CREATE POLICY backoffice_tenant_isolation ON backoffice.${table}
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
}

// The platform machinery. Every function is owned by the table owner, pins its search path, and names
// every relation with its schema. The ledger is reached only through SECURITY DEFINER functions, so
// the runtime role holds no privilege on it. A claim is `<64-hex secret>.<microsecond stamp of now()>`:
// the ledger stores only the secret's sha256, so no id and no stored value is a claim, and the stamp
// ties the claim to the transaction that set it, so a claim set for a session, by a startup option or
// by a role default is refused in every later transaction. `opts` plants the mutants of section M.
async function installPlatformFunctions(su, opts = {}) {
  const clock = opts.transactionClock ? 'now()' : 'clock_timestamp()'
  const sessions = opts.unqualified ? 'sol_platform_sessions' : 'central.sol_platform_sessions'
  const closures = opts.unqualified ? 'sol_platform_session_closures' : 'central.sol_platform_session_closures'
  const pathClause = opts.noPath ? '' : 'SET search_path = pg_catalog, pg_temp'
  const stampCheck = opts.noStampCheck
    ? ''
    : `IF split_part(claim, '.', 2) <> ((extract(epoch from now()) * 1000000)::bigint)::text THEN
        RAISE EXCEPTION 'platform claim was not set in this transaction (relation %)', relation USING ERRCODE = '42501';
      END IF;`
  const isolationCheck = opts.noIsolationCheck
    ? ''
    : `IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'platform reads run at read committed, not % (relation %)', current_setting('transaction_isolation'), relation USING ERRCODE = '42501';
      END IF;`
  const closureCheck = opts.noClosureCheck ? 'true' : `NOT EXISTS (SELECT 1 FROM ${closures} c WHERE c.session_id = s.id)`
  await su.query(`
    CREATE OR REPLACE FUNCTION central.sol_platform_session_open(
      p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer
    ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DECLARE sid uuid;
    BEGIN
      IF p_token !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'a platform session token is 64 hex characters' USING ERRCODE = '22023';
      END IF;
      INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
      VALUES (pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), p_kind, p_principal, p_grants, p_reason,
              pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => LEAST(GREATEST(p_horizon_ms, 1), ${MAX_HORIZON_MS}) / 1000.0))
      RETURNING id INTO sid;
      RETURN sid;
    END $$;

    -- Closing takes the secret, not the id, so code that read a session id from an audit row cannot
    -- close another principal's session.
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

    -- False when no claim is present, which is every tenant-path statement. Raises when a claim is
    -- present and does not admit the read, so a claimed read never returns zero rows in silence where
    -- a row policy runs. 42501 is insufficient_privilege.
    CREATE OR REPLACE FUNCTION central.sol_platform_read_allowed(required_grant text, relation text)
    RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER ${pathClause} AS $$
    DECLARE
      claim text := central.sol_platform_session_claim();
      s record;
    BEGIN
      IF claim IS NULL THEN RETURN false; END IF;
      IF claim !~ '^[0-9a-f]{64}\\.[0-9]+$' THEN
        RAISE EXCEPTION 'platform claim is malformed (relation %)', relation USING ERRCODE = '42501';
      END IF;
      ${stampCheck}
      ${isolationCheck}
      SELECT * INTO s FROM ${sessions} WHERE token_sha256 = sha256(convert_to(split_part(claim, '.', 1), 'UTF8'));
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no platform session holds this claim (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF s.expires_at <= ${clock} THEN
        RAISE EXCEPTION 'platform session % expired at % (relation %)', s.id, s.expires_at, relation USING ERRCODE = '42501';
      END IF;
      IF NOT (${closureCheck}) THEN
        RAISE EXCEPTION 'platform session % was closed (relation %)', s.id, relation USING ERRCODE = '42501';
      END IF;
      IF NOT (s.grants @> ARRAY['shared-plane:read', required_grant]) THEN
        RAISE EXCEPTION 'platform session % lacks grant % for relation %', s.id, required_grant, relation USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END $$;

    -- The mint's own check, run once right after the claim is set: it refuses an expired or closed
    -- session even over an empty relation, where no row policy is evaluated.
    CREATE OR REPLACE FUNCTION central.sol_platform_session_assert() RETURNS void
    LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
    BEGIN
      PERFORM central.sol_platform_read_allowed('shared-plane:read', '(mint)');
    END $$;

    CREATE OR REPLACE FUNCTION central.sol_platform_read_denied(relation text)
    RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
    BEGIN
      IF central.sol_platform_session_claim() IS NOT NULL THEN
        RAISE EXCEPTION 'relation % declares platformRead denied', relation USING ERRCODE = '42501';
      END IF;
      RETURN false;
    END $$;

    -- Unattributed rows only: the write grant AND the relation's own grant.
    CREATE OR REPLACE FUNCTION central.sol_platform_unattributed_write_allowed(required_grant text, relation text)
    RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
      SELECT central.sol_platform_session_claim() IS NOT NULL
         AND central.sol_platform_read_allowed('shared-plane:write-unattributed', relation)
         AND ${opts.noRelationGrant ? 'true' : 'central.sol_platform_read_allowed(required_grant, relation)'}
    $$;
  `)
  await su.query(`
    DO $$ DECLARE f record; BEGIN
      FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p WHERE p.pronamespace = 'central'::regnamespace LOOP
        EXECUTE format('ALTER FUNCTION %s OWNER TO ${OWNER}', f.sig);
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO ${RT}', f.sig);
      END LOOP;
    END $$;
  `)
}

async function installPlatformReadPolicy(su, table, grant, opts = {}) {
  const cmd = opts.forAll ? 'ALL' : 'SELECT'
  const expr = opts.bareCall
    ? `central.sol_platform_read_allowed('${grant}', '${table}')`
    : opts.correlatedWrap
      ? `(SELECT central.sol_platform_read_allowed('${grant}', tableoid::regclass::text))`
      : `(SELECT central.sol_platform_read_allowed('${grant}', '${table}'))`
  await su.query(`
    DROP POLICY IF EXISTS backoffice_platform_read ON backoffice.${table};
    CREATE POLICY backoffice_platform_read ON backoffice.${table} FOR ${cmd} USING (${expr});
  `)
}

async function installPlatformDeniedPolicy(su, table) {
  await su.query(`
    DROP POLICY IF EXISTS backoffice_platform_read ON backoffice.${table};
    CREATE POLICY backoffice_platform_read ON backoffice.${table} FOR SELECT
      USING ((SELECT central.sol_platform_read_denied('${table}')));
  `)
}

// ---------------------------------------------------------------------------------------------------
// The mints, as sol would issue them
// ---------------------------------------------------------------------------------------------------

async function openSession(conn, { grants, horizonMs = 300_000, kind = 'operator', id = 'alice@example.test' }) {
  const token = newToken()
  const sid = (await conn.query('SELECT central.sol_platform_session_open($1, $2, $3, $4, $5, $6) AS id', [token, kind, id, grants, 'review evidence', horizonMs])).rows[0].id
  return { token, sid }
}
const closeSession = (conn, s) => conn.query('SELECT central.sol_platform_session_close($1)', [s.token])

// The mint: read committed, read only unless asked otherwise, the claim bound to this transaction's
// now(), and the assert before anything is read. `claimOverride` and `local` exist for the attacks.
async function inPlatform(conn, session, fn, { readOnly = true, local = true, mintAssert = true, isolation = 'READ COMMITTED', claimOverride } = {}) {
  await conn.query(`BEGIN TRANSACTION ISOLATION LEVEL ${isolation} ${readOnly ? 'READ ONLY' : 'READ WRITE'}`)
  try {
    if (claimOverride !== undefined) {
      await conn.query('SELECT set_config($1, $2, $3)', [PLATFORM_GUC, claimOverride, local])
    } else {
      await conn.query(
        `SELECT set_config($1, $2 || '.' || ((extract(epoch from now()) * 1000000)::bigint)::text, ${local ? 'true' : 'false'})`,
        [PLATFORM_GUC, session.token]
      )
    }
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

async function asOwner(su, fn) {
  await su.query(`SET ROLE ${OWNER}`)
  try {
    return await fn()
  } finally {
    await su.query('RESET ROLE')
  }
}

const count = async (conn, table) => Number((await conn.query(`SELECT count(*)::int AS n FROM backoffice.${table}`)).rows[0].n)

// The catalog reads a boot comparison needs, run on the runtime connection.
const policyRead = async (conn, table) =>
  (
    await conn.query(
      `SELECT policyname::text, cmd, permissive, qual, with_check FROM pg_policies
       WHERE schemaname = 'backoffice' AND tablename = $1 ORDER BY policyname`,
      [table]
    )
  ).rows
const policyFunctions = async (conn, table, policy) =>
  (
    await conn.query(
      `SELECT p.oid::regprocedure::text AS fn FROM pg_policy pol
       JOIN pg_depend d ON d.classid = 'pg_policy'::regclass AND d.objid = pol.oid AND d.refclassid = 'pg_proc'::regclass
       JOIN pg_proc p ON p.oid = d.refobjid
       WHERE pol.polrelid = ('backoffice.' || $1)::regclass AND pol.polname = $2 ORDER BY 1`,
      [table, policy]
    )
  ).rows.map((r) => r.fn)
const planeFunctions = async (conn) =>
  (
    await conn.query(
      `SELECT p.proname::text, p.prosecdef, p.proconfig, position($1 in p.prosrc) > 0 AS "namesClaim"
       FROM pg_proc p WHERE p.pronamespace = 'central'::regnamespace
         AND p.proname IN ('sol_platform_read_allowed', 'sol_platform_session_claim') ORDER BY 1`,
      [PLATFORM_GUC]
    )
  ).rows

// A temporary ledger holding a live session of the forger's own, readable by the owner, because a
// SECURITY DEFINER function runs as the owner in the forger's session and sees the forger's pg_temp.
// The columns are spelled out because the runtime role cannot read the real ledger's definition
// through LIKE, which needs SELECT on it.
async function shadowLedger(conn, token) {
  await conn.query(`CREATE TEMP TABLE sol_platform_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_sha256 bytea NOT NULL, principal_kind text NOT NULL,
    principal_id text NOT NULL, grants text[] NOT NULL, reason text NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL)`)
  await conn.query(`CREATE TEMP TABLE sol_platform_session_closures (session_id uuid, closed_at timestamptz)`)
  await conn.query(
    `INSERT INTO sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
     VALUES (sha256(convert_to($1, 'UTF8')), 'operator', 'forger', ARRAY['shared-plane:read', 'reporting:read'], 'forged', now() + interval '1 hour')`,
    [token]
  )
  await conn.query(`GRANT SELECT ON sol_platform_sessions, sol_platform_session_closures TO ${OWNER}`)
}

// An operator the runtime role can define in a schema it owns, that answers true for any two arrays.
async function plantOperator(conn) {
  await conn.query(`CREATE OR REPLACE FUNCTION tenant_x.always_true(text[], text[]) RETURNS boolean LANGUAGE sql AS 'SELECT true'`)
  await conn.query(`DROP OPERATOR IF EXISTS tenant_x.@> (text[], text[])`)
  await conn.query(`CREATE OPERATOR tenant_x.@> (LEFTARG = text[], RIGHTARG = text[], FUNCTION = tenant_x.always_true)`)
  await conn.query(`GRANT USAGE ON SCHEMA tenant_x TO PUBLIC`)
  await conn.query(`SET search_path = tenant_x, pg_catalog, public`)
}

// ---------------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------------

async function main() {
  const su = await freshDatabase()
  let app = await connect(RT)
  out(`PostgreSQL ${(await su.query('SHOW server_version')).rows[0].server_version}, runtime role ${RT}, owner ${OWNER}`)

  // ------------------------------------------------------------------------------------------------
  out('\n== O. The backoffice policy as the old stub ships it, and as ISO-09 installs it by default')
  await installOldPolicy(su, 'tenant_metrics')
  // Keyed by role rather than ordered by name, so a copy with renamed roles compares the same way.
  const roles = Object.fromEntries(
    (await su.query(`SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname IN ('${RT}', '${OWNER}')`)).rows.map(
      (r) => [r.rolname === RT ? 'runtime' : 'owner', { rolsuper: r.rolsuper, rolbypassrls: r.rolbypassrls }]
    )
  )
  check('O0', 'neither the runtime role nor the owner is superuser or BYPASSRLS, so a zero below is the policy', [roles.runtime, roles.owner], [
    { rolsuper: false, rolbypassrls: false },
    { rolsuper: false, rolbypassrls: false },
  ])
  check('O0b', 'FORCE binds the owner too: the owner reads zero rows without a claim', await asOwner(su, () => count(su, 'tenant_metrics')), 0)
  check('O1', 'tenant A inside its GUC sees its own two rows', await inTenant(app, A, () => count(app, 'tenant_metrics')), 2)
  check('O2', 'a cross-tenant sweep with the GUC unset sees ZERO rows', await bare(app, () => count(app, 'tenant_metrics')), 0)
  check(
    'O3',
    "the stub comment's advice, reset the GUC to '' for sweeps, also sees ZERO rows",
    await bare(app, async () => {
      await app.query(`SELECT set_config($1, '', true)`, [TENANT_GUC])
      return count(app, 'tenant_metrics')
    }),
    0
  )
  check('O4', 'only a superuser sees every tenant', await count(su, 'tenant_metrics'), 3)
  check(
    'O5',
    'with the old policy alone, no spelling available to the runtime role reads both tenants',
    [await bare(app, () => count(app, 'tenant_metrics')), await inTenant(app, A, () => count(app, 'tenant_metrics')), await inTenant(app, B, () => count(app, 'tenant_metrics'))],
    [0, 2, 1]
  )
  check(
    'O6',
    'the old stub loops over a relation with no tenant column, as it does over tenant_webhook_deliveries, and the policy fails to create',
    await refusal(() => installOldPolicy(su, 'webhook_deliveries'), /column "tenant_id" does not exist/),
    '42703 (reason matches)'
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== N. The platform read clause (ISO-13) and the session ledger (SCP-05)')
  await installPlatformFunctions(su)
  await installPlatformReadPolicy(su, 'tenant_metrics', 'reporting:read')
  const live = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'] })

  check('N1', 'no claim: the sweep still sees zero rows', await bare(app, () => count(app, 'tenant_metrics')), 0)
  check('N2', 'a live, granted session in the read mint sees every tenant', await inPlatform(app, live, () => count(app, 'tenant_metrics')), 3)
  check('N3', 'the read mint cannot write', await refusal(() => inPlatform(app, live, () => app.query(`UPDATE backoffice.tenant_metrics SET value = value + 1`)), /read-only transaction/), '25006 (reason matches)')
  check(
    'N4',
    'a claim in a read-write transaction reads all and writes no tenant row',
    await inPlatform(
      app,
      live,
      async () => ({
        select: await count(app, 'tenant_metrics'),
        update: (await app.query(`UPDATE backoffice.tenant_metrics SET value = value + 1`)).rowCount,
        delete: (await app.query(`DELETE FROM backoffice.tenant_metrics`)).rowCount,
      }),
      { readOnly: false }
    ),
    { select: 3, update: 0, delete: 0 }
  )
  check(
    'N4b',
    'and an insert for tenant B under the claim alone violates the tenant policy',
    await refusal(() => inPlatform(app, live, () => app.query(`INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ($1, 99)`, [B]), { readOnly: false }), /row-level security/),
    '42501 (reason matches)'
  )
  const expired = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'], horizonMs: 1 })
  await new Promise((r) => setTimeout(r, 20))
  check('N5', 'the row policy refuses an expired session', await refusal(() => inPlatform(app, expired, () => count(app, 'tenant_metrics'), { mintAssert: false }), /expired at/), '42501 (reason matches)')
  const closed = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'] })
  await closeSession(app, closed)
  check('N6', 'the row policy refuses a closed session', await refusal(() => inPlatform(app, closed, () => count(app, 'tenant_metrics'), { mintAssert: false }), /was closed/), '42501 (reason matches)')
  const narrow = await openSession(app, { grants: ['shared-plane:read'] })
  check('N7', 'the row policy refuses a session without the relation grant', await refusal(() => inPlatform(app, narrow, () => count(app, 'tenant_metrics'), { mintAssert: false }), /lacks grant reporting:read/), '42501 (reason matches)')
  check('N8', 'an unknown secret is refused', await refusal(() => inPlatform(app, { token: newToken() }, () => count(app, 'tenant_metrics'), { mintAssert: false }), /no platform session holds this claim/), '42501 (reason matches)')
  check('N9', 'a malformed claim is refused rather than cast', await refusal(() => inPlatform(app, live, () => count(app, 'tenant_metrics'), { mintAssert: false, claimOverride: 'not-a-claim' }), /malformed/), '42501 (reason matches)')
  const auditId = live.sid
  const storedHash = (await su.query('SELECT encode(token_sha256, $1) AS h FROM central.sol_platform_sessions WHERE id = $2', ['hex', auditId])).rows[0].h
  check(
    'N9b',
    "neither the session's id, which audit rows carry, nor the hash the ledger stores is a claim",
    [
      await refusal(() => inPlatform(app, { token: auditId.replace(/-/g, '').padEnd(64, '0') }, () => count(app, 'tenant_metrics'), { mintAssert: false }), /no platform session holds this claim/),
      await refusal(() => inPlatform(app, { token: storedHash }, () => count(app, 'tenant_metrics'), { mintAssert: false }), /no platform session holds this claim/),
    ],
    ['42501 (reason matches)', '42501 (reason matches)']
  )
  check('N10', 'the tenant path is unchanged', await inTenant(app, A, () => count(app, 'tenant_metrics')), 2)
  await inPlatform(app, live, () => count(app, 'tenant_metrics'))
  check(
    'N11',
    'a transaction-local claim does not survive COMMIT on a pooled connection',
    await bare(app, async () => ({ claim: (await app.query(`SELECT current_setting($1, true) AS v`, [PLATFORM_GUC])).rows[0].v, rows: await count(app, 'tenant_metrics') })),
    { claim: '', rows: 0 }
  )
  await inPlatform(app, live, () => count(app, 'tenant_metrics'), { local: false })
  check(
    'N11b',
    'a claim set for the session survives COMMIT and is refused in the next transaction, because its stamp is not that transaction\'s',
    await refusal(() => bare(app, () => count(app, 'tenant_metrics')), /not set in this transaction/),
    '42501 (reason matches)'
  )
  await app.query(`RESET ${PLATFORM_GUC}`)
  const startup = await connect(RT, DB, `-c ${PLATFORM_GUC}=${live.token}.1700000000000000`)
  check('N11c', 'a claim given as a connection startup option is refused the same way', await refusal(() => bare(startup, () => count(startup, 'tenant_metrics')), /not set in this transaction/), '42501 (reason matches)')
  await startup.end()
  check(
    'N12',
    'read only and read committed cannot be changed once the mint has run its first statement',
    [
      await sqlstate(() => inPlatform(app, live, () => app.query('SET TRANSACTION READ WRITE'))),
      await sqlstate(() => inPlatform(app, live, () => app.query('SET LOCAL transaction_read_only = off'))),
      await sqlstate(() => inPlatform(app, live, () => app.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'))),
    ],
    ['25001', '25001', '25001']
  )
  check(
    'N12b',
    'a claim in a repeatable-read transaction is refused, so a snapshot cannot hide a closure',
    await refusal(() => inPlatform(app, live, () => count(app, 'tenant_metrics'), { isolation: 'REPEATABLE READ', mintAssert: false }), /read committed/),
    '42501 (reason matches)'
  )
  const slow = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'], horizonMs: 400 })
  check(
    'N13',
    'a session that expires during a long transaction is refused at the next statement',
    await refusal(
      () =>
        inPlatform(app, slow, async () => {
          await count(app, 'tenant_metrics')
          await new Promise((r) => setTimeout(r, 700))
          return count(app, 'tenant_metrics')
        }),
      /expired at/
    ),
    '42501 (reason matches)'
  )
  const closing = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'] })
  const other = await connect(RT)
  check(
    'N13b',
    'a session closed from another connection is refused at the next statement of the one reading',
    await refusal(
      () =>
        inPlatform(app, closing, async () => {
          await count(app, 'tenant_metrics')
          await closeSession(other, closing)
          return count(app, 'tenant_metrics')
        }),
      /was closed/
    ),
    '42501 (reason matches)'
  )
  await other.end()
  await installOldPolicy(su, 'sso_configs')
  await installPlatformDeniedPolicy(su, 'sso_configs')
  const all = await openSession(app, { grants: ['shared-plane:read', 'reporting:read', 'shared-plane:write-unattributed', 'events:ingest', 'audit:read'] })
  check('N14', 'a relation declared platformRead denied refuses any claim, for that reason', await refusal(() => inPlatform(app, all, () => count(app, 'sso_configs'), { mintAssert: false }), /declares platformRead denied/), '42501 (reason matches)')
  check('N14b', 'and still serves its tenant', await inTenant(app, A, () => count(app, 'sso_configs')), 1)
  check(
    'N15',
    'permissive policies OR together: a transaction carrying both claims reads every tenant, so the tenant mint never sets the platform claim',
    await inPlatform(app, live, async () => {
      await app.query('SELECT set_config($1, $2, true)', [TENANT_GUC, A])
      return count(app, 'tenant_metrics')
    }),
    3
  )
  check(
    'N16',
    'the runtime role holds no privilege on either ledger relation: select, insert, update, delete and truncate are each refused on both',
    await (async () => {
      const got = new Set()
      const statements = [
        `SELECT 1 FROM central.sol_platform_sessions`,
        `INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at) VALUES ('\\x00', 'system', 'x', ARRAY['a'], 'r', now())`,
        `UPDATE central.sol_platform_sessions SET reason = 'x'`,
        `DELETE FROM central.sol_platform_sessions`,
        `TRUNCATE central.sol_platform_sessions CASCADE`,
        `SELECT 1 FROM central.sol_platform_session_closures`,
        `INSERT INTO central.sol_platform_session_closures (session_id) VALUES (gen_random_uuid())`,
        `UPDATE central.sol_platform_session_closures SET closed_at = now()`,
        `DELETE FROM central.sol_platform_session_closures`,
        `TRUNCATE central.sol_platform_session_closures`,
      ]
      for (const q of statements) got.add(await refusal(() => app.query(q), /permission denied/))
      return { statements: statements.length, outcomes: [...got] }
    })(),
    { statements: 10, outcomes: ['42501 (reason matches)'] }
  )
  check(
    'N16b',
    'the owner, who holds every privilege, is refused updates, deletes and truncates on both ledger tables by trigger',
    await asOwner(su, async () => {
      const got = []
      for (const q of [
        `UPDATE central.sol_platform_sessions SET expires_at = now() + interval '1 day'`,
        `DELETE FROM central.sol_platform_sessions`,
        `TRUNCATE central.sol_platform_sessions CASCADE`,
        `UPDATE central.sol_platform_session_closures SET closed_at = now() + interval '1 day'`,
        `DELETE FROM central.sol_platform_session_closures`,
        `TRUNCATE central.sol_platform_session_closures`,
      ]) {
        got.push(await refusal(() => su.query(q), /is append-only/))
      }
      got.push((await su.query(`SELECT count(*)::int AS n FROM central.sol_platform_session_closures`)).rows[0].n > 0)
      return got
    }),
    ['P0001 (reason matches)', 'P0001 (reason matches)', 'P0001 (reason matches)', 'P0001 (reason matches)', 'P0001 (reason matches)', 'P0001 (reason matches)', true]
  )
  const hostile = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'], kind: 'system', id: 'hostile' })
  check(
    'N17',
    'honest bound: any code with the runtime role can open a session through the function, for a principal and grants it names, and read what they admit; the ledger records what it named',
    {
      recorded: (await su.query('SELECT principal_id, grants FROM central.sol_platform_sessions WHERE id = $1', [hostile.sid])).rows,
      tenantsRead: await inPlatform(app, hostile, () => count(app, 'tenant_metrics')),
    },
    { recorded: [{ principal_id: 'hostile', grants: ['shared-plane:read', 'reporting:read'] }], tenantsRead: 3 }
  )
  await su.query(`INSERT INTO backoffice.empty_metrics (tenant_id) VALUES ('${A}')`)
  await su.query(`DELETE FROM backoffice.empty_metrics`)
  await installOldPolicy(su, 'empty_metrics')
  await installPlatformReadPolicy(su, 'empty_metrics', 'reporting:read')
  const expired2 = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'], horizonMs: 1 })
  await new Promise((r) => setTimeout(r, 20))
  check('N18', 'without the mint check, an expired claim over an EMPTY relation reads zero rows and raises nothing', await sqlstate(() => inPlatform(app, expired2, () => count(app, 'empty_metrics'), { mintAssert: false })), 'no-error')
  check('N18b', 'with the mint check, the same claim is refused before anything is read', await refusal(() => inPlatform(app, expired2, () => count(app, 'empty_metrics')), /expired at/), '42501 (reason matches)')
  const slow3 = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'], horizonMs: 400 })
  check(
    'N18c',
    'residue: a session that expires mid-transaction and then reads an EMPTY relation gets zero rows silently',
    await sqlstate(() =>
      inPlatform(app, slow3, async () => {
        await new Promise((r) => setTimeout(r, 700))
        return count(app, 'empty_metrics')
      })
    ),
    'no-error'
  )
  const shadow = await connect(RT)
  const forgedToken = newToken()
  await shadowLedger(shadow, forgedToken)
  check('N19', 'qualified names: a temporary table shadowing the ledger forges nothing', await refusal(() => inPlatform(shadow, { token: forgedToken }, () => count(shadow, 'tenant_metrics'), { mintAssert: false }), /no platform session holds this claim/), '42501 (reason matches)')
  await shadow.end()
  const hijack = await connect(RT)
  await plantOperator(hijack)
  const narrow2 = await openSession(hijack, { grants: ['shared-plane:read'] })
  check('N19b', 'a pinned search path: an operator the runtime role defines in its own schema cannot answer the grant check', await refusal(() => inPlatform(hijack, narrow2, () => count(hijack, 'tenant_metrics'), { mintAssert: false }), /lacks grant reporting:read/), '42501 (reason matches)')
  await hijack.end()
  const long = await openSession(app, { grants: ['shared-plane:read'], horizonMs: 36_000_000 })
  const span = (await su.query('SELECT extract(epoch from expires_at - opened_at) * 1000 AS ms FROM central.sol_platform_sessions WHERE id = $1', [long.sid])).rows[0].ms
  check('N20', 'a requested horizon of ten hours is capped at the maximum by the ledger function', Number(span) <= MAX_HORIZON_MS + 1000, true)
  check('N21', 'closing a session twice is not an error', [await sqlstate(() => closeSession(app, long)), await sqlstate(() => closeSession(app, long))], ['no-error', 'no-error'])
  const victim = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'] })
  check(
    'N21b',
    "a session's id, which audit rows carry, does not close it: closing takes the secret",
    {
      byId: await refusal(() => closeSession(app, { token: victim.sid }), /no platform session holds this token/),
      stillReads: await inPlatform(app, victim, () => count(app, 'tenant_metrics')),
    },
    { byId: '42501 (reason matches)', stillReads: 3 }
  )

  out('\n== N (partitions and owners)')
  await su.query(`
    ALTER TABLE backoffice.metrics_p ENABLE ROW LEVEL SECURITY; ALTER TABLE backoffice.metrics_p FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.metrics_p USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY backoffice_platform_read ON backoffice.metrics_p FOR SELECT USING ((SELECT central.sol_platform_read_allowed('reporting:read', 'metrics_p')));
  `)
  for (const leaf of ['metrics_p_a', 'metrics_p_b']) {
    await su.query(`
      ALTER TABLE backoffice.${leaf} ENABLE ROW LEVEL SECURITY; ALTER TABLE backoffice.${leaf} FORCE ROW LEVEL SECURITY;
      CREATE POLICY t ON backoffice.${leaf} USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
        WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    `)
  }
  check(
    'N22',
    'a partitioned relation with privileges on its parent only: the parent serves the claim, the leaves refuse direct access',
    {
      parentInA: await inTenant(app, A, () => count(app, 'metrics_p')),
      routedInsert: await inTenant(app, A, async () => (await app.query(`INSERT INTO backoffice.metrics_p VALUES ($1, 9)`, [A])).rowCount),
      platformViaParent: await inPlatform(app, all, () => count(app, 'metrics_p')),
      leafRead: await refusal(() => bare(app, () => count(app, 'metrics_p_b')), /permission denied/),
      leafDelete: await refusal(() => bare(app, () => app.query('DELETE FROM backoffice.metrics_p_b')), /permission denied/),
    },
    { parentInA: 1, routedInsert: 1, platformViaParent: 3, leafRead: '42501 (reason matches)', leafDelete: '42501 (reason matches)' }
  )
  await su.query(`GRANT SELECT, DELETE ON backoffice.metrics_p_b TO ${RT}`)
  check('N22b', 'a leaf privilege granted by mistake still meets the leaf\'s own policy: zero rows and zero deletes with no claim', await bare(app, async () => [await count(app, 'metrics_p_b'), (await app.query('DELETE FROM backoffice.metrics_p_b')).rowCount]), [0, 0])
  await su.query(`REVOKE ALL ON backoffice.metrics_p_b FROM ${RT}`)
  const catalog = (await su.query(`
    SELECT c.relname, c.relispartition, c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) AS owner
    FROM pg_class c WHERE c.relnamespace = 'backoffice'::regnamespace AND c.relname LIKE 'metrics_p%' ORDER BY 1`)).rows
  check(
    'N22c',
    'the catalog a boot probe reads: every leaf carries row security and the owner is the unprivileged role',
    catalog.map((r) => [r.relname, r.relispartition, r.relrowsecurity, r.relforcerowsecurity, r.owner]),
    [
      ['metrics_p', false, true, true, OWNER],
      ['metrics_p_a', true, true, true, OWNER],
      ['metrics_p_b', true, true, true, OWNER],
    ]
  )
  await su.query(`SET ROLE ${OWNER}; CREATE VIEW backoffice.metrics_view AS SELECT * FROM backoffice.tenant_metrics; RESET ROLE; GRANT SELECT ON backoffice.metrics_view TO ${RT}`)
  check('N23', 'a view owned by the unprivileged owner reads zero rows with no claim, because FORCE binds its owner', await bare(app, () => count(app, 'metrics_view')), 0)

  // ------------------------------------------------------------------------------------------------
  out('\n== K. Who keeps the backstop (ISO-15): the catalog reads a boot runs on the runtime connection')
  const R_RELATIONS = [
    'backoffice.tenant_metrics',
    'backoffice.sso_configs',
    'backoffice.metrics_p',
    'backoffice.metrics_p_a',
    'backoffice.metrics_p_b',
    'central.sol_platform_sessions',
    'central.sol_platform_session_closures',
  ]
  const ownerProbe = async (conn) =>
    (
      await conn.query(
        `SELECT
           r.rolsuper AS "connectionIsSuperuser",
           r.rolbypassrls AS "connectionBypassesRls",
           r.rolreplication AS "connectionCanReplicate",
           ARRAY(SELECT c.oid::regclass::text FROM pg_class c
                 WHERE c.oid = ANY ($1::regclass[]) AND pg_has_role(current_user, c.relowner, 'MEMBER')
                 ORDER BY 1) AS "relationsOwnedByConnection",
           ARRAY(SELECT c.oid::regclass::text FROM pg_class c JOIN pg_roles o ON o.oid = c.relowner
                 WHERE c.oid = ANY ($1::regclass[]) AND (o.rolsuper OR o.rolbypassrls)
                 ORDER BY 1) AS "relationsWithBypassingOwner",
           ARRAY(SELECT c.oid::regclass::text FROM pg_class c JOIN pg_roles o ON o.oid = c.relowner
                 WHERE c.relnamespace = ANY ($2::regnamespace[]) AND c.relkind IN ('v', 'm')
                   AND (o.rolsuper OR o.rolbypassrls)
                 ORDER BY 1) AS "viewsWithBypassingOwner",
           ARRAY(SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_roles o ON o.oid = p.proowner
                 WHERE p.pronamespace = ANY ($2::regnamespace[])
                   AND (pg_has_role(current_user, p.proowner, 'MEMBER') OR o.rolsuper OR o.rolbypassrls)
                 ORDER BY 1) AS "functionsOwnedByConnectionOrBypassing",
           ARRAY(SELECT n.nspname::text FROM pg_namespace n
                 WHERE n.oid = ANY ($2::regnamespace[]) AND has_schema_privilege(current_user, n.oid, 'CREATE')
                 ORDER BY 1) AS "schemasTheConnectionCanCreateIn",
           ARRAY(SELECT b.rolname::text FROM pg_roles b
                 WHERE (b.rolsuper OR b.rolbypassrls) AND b.rolname <> current_user
                   AND pg_has_role(current_user, b.oid, 'MEMBER')
                 ORDER BY 1) AS "bypassingRolesTheConnectionCanBecome",
           ARRAY(SELECT l.rel || ':' || p.priv FROM unnest($3::text[]) AS l(rel)
                 CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p(priv)
                 WHERE has_table_privilege(current_user, l.rel, p.priv)
                 ORDER BY 1) AS "ledgerPrivilegesTheConnectionHolds",
           ARRAY(SELECT p.rolname::text FROM pg_roles p
                 WHERE p.rolname IN ('pg_execute_server_program', 'pg_read_server_files', 'pg_write_server_files')
                   AND pg_has_role(current_user, p.oid, 'MEMBER')
                 ORDER BY 1) AS "osReachingRolesTheConnectionHolds"
         FROM pg_roles r WHERE r.rolname = current_user`,
        [R_RELATIONS, ['backoffice', 'central'], ['central.sol_platform_sessions', 'central.sol_platform_session_closures']]
      )
    ).rows[0]
  const clean = {
    connectionIsSuperuser: false,
    connectionBypassesRls: false,
    connectionCanReplicate: false,
    relationsOwnedByConnection: [],
    relationsWithBypassingOwner: [],
    viewsWithBypassingOwner: [],
    functionsOwnedByConnectionOrBypassing: [],
    schemasTheConnectionCanCreateIn: [],
    bypassingRolesTheConnectionCanBecome: [],
    ledgerPrivilegesTheConnectionHolds: [],
    osReachingRolesTheConnectionHolds: [],
  }
  check('K1', 'the fixture as the design requires it: the runtime connection bypasses nothing and owns nothing the backstop relies on', await ownerProbe(app), clean)
  const member = await connect(RT)
  await su.query(`GRANT ${OWNER} TO ${RT}`)
  const asMember = await ownerProbe(member)
  check(
    'K2',
    'the runtime role made a member of the owner role: the same read names every relation, every plane function and both schemas',
    {
      relations: asMember.relationsOwnedByConnection.length,
      functions: asMember.functionsOwnedByConnectionOrBypassing.length > 0,
      schemas: asMember.schemasTheConnectionCanCreateIn,
    },
    { relations: R_RELATIONS.length, functions: true, schemas: ['backoffice', 'central'] }
  )
  check(
    'K3',
    'and that membership is the whole backstop gone: with no claim, the member turns FORCE off, reads every tenant, and reads the ledger',
    await bare(member, async () => {
      await member.query('ALTER TABLE backoffice.tenant_metrics NO FORCE ROW LEVEL SECURITY')
      return {
        tenantsRead: await count(member, 'tenant_metrics'),
        ledgerRowsRead: Number((await member.query('SELECT count(*)::int AS n FROM central.sol_platform_sessions')).rows[0].n) > 0,
      }
    }),
    { tenantsRead: 3, ledgerRowsRead: true }
  )
  await su.query(`ALTER TABLE backoffice.tenant_metrics FORCE ROW LEVEL SECURITY; REVOKE ${OWNER} FROM ${RT}`)
  await member.end()
  const afterRevoke = await connect(RT)
  check('K4', 'membership revoked: the read is clean again and the sweep reads zero rows', { probe: await ownerProbe(afterRevoke), rows: await bare(afterRevoke, () => count(afterRevoke, 'tenant_metrics')) }, { probe: clean, rows: 0 })
  await afterRevoke.end()
  const asSuperuser = await ownerProbe(su)
  check('K5', 'a superuser connection answers true, which a boot refuses unless the host acknowledged it', [asSuperuser.connectionIsSuperuser, asSuperuser.schemasTheConnectionCanCreateIn], [true, ['backoffice', 'central']])

  check(
    'K6',
    "the runtime connection reads a relation's policies as the boot compares them: command, permissiveness, qualifier and check",
    await policyRead(app, 'tenant_metrics'),
    [
      {
        policyname: 'backoffice_platform_read',
        cmd: 'SELECT',
        permissive: 'PERMISSIVE',
        qual: "( SELECT central.sol_platform_read_allowed('reporting:read'::text, 'tenant_metrics'::text) AS sol_platform_read_allowed)",
        with_check: null,
      },
      {
        policyname: 'backoffice_tenant_isolation',
        cmd: 'ALL',
        permissive: 'PERMISSIVE',
        qual: "((tenant_id)::text = NULLIF(current_setting('app.backoffice_tenant_id'::text, true), ''::text))",
        with_check: "((tenant_id)::text = NULLIF(current_setting('app.backoffice_tenant_id'::text, true), ''::text))",
      },
    ]
  )
  check(
    'K7',
    "and the functions behind them: the policy's dependency names the check function, and the catalog carries each function's definer flag, pinned path and whether its body names the claim",
    { dependsOn: await policyFunctions(app, 'tenant_metrics', 'backoffice_platform_read'), functions: await planeFunctions(app) },
    {
      dependsOn: ['central.sol_platform_read_allowed(text,text)'],
      functions: [
        { proname: 'sol_platform_read_allowed', prosecdef: true, proconfig: ['search_path=pg_catalog, pg_temp'], namesClaim: false },
        { proname: 'sol_platform_session_claim', prosecdef: false, proconfig: ['search_path=pg_catalog, pg_temp'], namesClaim: true },
      ],
    }
  )

  // A role the runtime role can become is as good as its own attributes: membership without
  // inheritance still admits SET ROLE.
  await su.query(`
    DROP ROLE IF EXISTS k_bypass;
    CREATE ROLE k_bypass NOLOGIN NOSUPERUSER BYPASSRLS;
    GRANT USAGE ON SCHEMA backoffice TO k_bypass;
    GRANT SELECT ON backoffice.tenant_metrics TO k_bypass;
    GRANT k_bypass TO ${RT} WITH INHERIT FALSE;
  `)
  const becomer = await connect(RT)
  check(
    'K8',
    'the runtime role granted a BYPASSRLS role without inheritance: the read names it, and SET ROLE to it reads every tenant with no claim',
    {
      named: (await ownerProbe(becomer)).bypassingRolesTheConnectionCanBecome,
      tenantsRead: await bare(becomer, async () => {
        await becomer.query('SET LOCAL ROLE k_bypass')
        return count(becomer, 'tenant_metrics')
      }),
    },
    { named: ['k_bypass'], tenantsRead: 3 }
  )
  await becomer.end()
  await su.query(`REVOKE k_bypass FROM ${RT}; REVOKE ALL ON backoffice.tenant_metrics FROM k_bypass; REVOKE USAGE ON SCHEMA backoffice FROM k_bypass; DROP ROLE k_bypass`)

  // The predefined data roles grant table privileges no GRANT on the ledger names.
  await su.query(`GRANT pg_read_all_data, pg_write_all_data TO ${RT}`)
  const dataRole = await connect(RT)
  const planted = newToken()
  check(
    'K9',
    'the runtime role granted pg_read_all_data and pg_write_all_data: the read lists ledger privileges, and a direct insert opens a ten-year session the open function would have capped, which then reads every tenant',
    {
      privileges: (await ownerProbe(dataRole)).ledgerPrivilegesTheConnectionHolds,
      inserted: await sqlstate(() =>
        dataRole.query(
          `INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
           VALUES (sha256(convert_to($1, 'UTF8')), 'operator', 'nobody', ARRAY['shared-plane:read', 'reporting:read'], 'planted', now() + interval '10 years')`,
          [planted]
        )
      ),
      tenantsRead: await inPlatform(dataRole, { token: planted }, () => count(dataRole, 'tenant_metrics')),
    },
    {
      privileges: [
        'central.sol_platform_session_closures:DELETE',
        'central.sol_platform_session_closures:INSERT',
        'central.sol_platform_session_closures:SELECT',
        'central.sol_platform_session_closures:UPDATE',
        'central.sol_platform_sessions:DELETE',
        'central.sol_platform_sessions:INSERT',
        'central.sol_platform_sessions:SELECT',
        'central.sol_platform_sessions:UPDATE',
      ],
      inserted: 'no-error',
      tenantsRead: 3,
    }
  )
  await dataRole.end()
  await su.query(`REVOKE pg_read_all_data, pg_write_all_data FROM ${RT}`)
  const afterData = await connect(RT)
  check('K10', 'the data roles revoked: the read is clean again', await ownerProbe(afterData), clean)
  await afterData.end()

  // REPLICATION opens a protocol that row security does not govern (panel 2, behaviour-2).
  const replicationConnect = async () => {
    const c = new Client({ host: '127.0.0.1', port: PORT, user: RT, database: DB, replication: 'database' })
    try {
      await c.connect()
      const r = await c.query('IDENTIFY_SYSTEM')
      return r.rows.length === 1 ? 'replication connection answered IDENTIFY_SYSTEM' : 'unexpected answer'
    } catch (e) {
      return `${e.code}${/start WAL sender/i.test(String(e.message)) ? ' (reason matches)' : ` (other reason: ${e.message})`}`
    } finally {
      await c.end().catch(() => {})
    }
  }
  const withoutReplication = await replicationConnect()
  await su.query(`ALTER ROLE ${RT} REPLICATION`)
  const replicator = await connect(RT)
  check(
    'K11',
    'the runtime role given REPLICATION: the read reports it, and a replication-protocol connection that was refused before now opens',
    { before: withoutReplication, reported: (await ownerProbe(replicator)).connectionCanReplicate, after: await replicationConnect() },
    { before: '42501 (reason matches)', reported: true, after: 'replication connection answered IDENTIFY_SYSTEM' }
  )
  await replicator.end()
  await su.query(`ALTER ROLE ${RT} NOREPLICATION`)

  // The predefined roles that reach the operating system grant bypass-equivalent power with no table
  // privilege and no role attribute any check above names (panel 3, attack-1). COPY ... FROM PROGRAM
  // runs as the server's OS account.
  const osProgram = async (conn) => {
    try {
      await conn.query(`CREATE TEMP TABLE prog_out (line text)`)
      await conn.query(`COPY prog_out FROM PROGRAM 'whoami'`)
      const line = (await conn.query(`SELECT line FROM prog_out LIMIT 1`)).rows[0]?.line
      await conn.query(`DROP TABLE prog_out`)
      return typeof line === 'string' && line.length > 0 ? 'ran an OS program' : 'no output'
    } catch (e) {
      return `${e.code}${/(COPY|permission|superuser|pg_execute)/i.test(String(e.message)) ? ' (refused)' : ` (other: ${e.message})`}`
    }
  }
  const withoutOsRole = await osProgram(app)
  await su.query(`GRANT pg_execute_server_program, pg_read_server_files TO ${RT}`)
  const osRole = await connect(RT)
  const osNamed = (await ownerProbe(osRole)).osReachingRolesTheConnectionHolds
  const osRan = await osProgram(osRole)
  await osRole.end()
  await su.query(`REVOKE pg_execute_server_program, pg_read_server_files FROM ${RT}`)
  const osClean = await connect(RT)
  const osCleanNamed = (await ownerProbe(osClean)).osReachingRolesTheConnectionHolds
  await osClean.end()
  check(
    'K12',
    'the runtime role granted pg_execute_server_program: no attribute above names it, but the read reports the membership, a COPY FROM PROGRAM that was refused before now runs an OS program, and the read is clean again once revoked',
    { before: withoutOsRole, named: osNamed, after: osRan, cleanAfterRevoke: osCleanNamed },
    { before: '42501 (refused)', named: ['pg_execute_server_program', 'pg_read_server_files'], after: 'ran an OS program', cleanAfterRevoke: [] }
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== U. A nullable tenant column (ISO-14, audit finding 18)')
  await su.query(`
    ALTER TABLE backoffice.processed_events ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.processed_events FORCE ROW LEVEL SECURITY;
    CREATE POLICY t_all ON backoffice.processed_events
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY p_read ON backoffice.processed_events FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('events:ingest', 'processed_events')));
    CREATE POLICY p_insert_unattributed ON backoffice.processed_events FOR INSERT
      WITH CHECK (tenant_id IS NULL AND (SELECT central.sol_platform_unattributed_write_allowed('events:ingest', 'processed_events')));
    CREATE POLICY p_delete_unattributed ON backoffice.processed_events FOR DELETE
      USING (tenant_id IS NULL AND (SELECT central.sol_platform_unattributed_write_allowed('events:ingest', 'processed_events')));
  `)
  check('U1', 'unattributed: tenant A sees its row and not the null row', await inTenant(app, A, () => count(app, 'processed_events')), 1)
  check('U2', 'unattributed: a session granted the relation reads all three, the null row included', await inPlatform(app, all, () => count(app, 'processed_events')), 3)
  check('U3', 'unattributed: a tenant cannot write a null row', await refusal(() => inTenant(app, A, () => app.query(`INSERT INTO backoffice.processed_events (tenant_id, payload) VALUES (NULL, 'x')`)), /row-level security/), '42501 (reason matches)')
  check(
    'U4',
    'unattributed write mint: inserts and deletes null rows, deletes no tenant row, updates nothing',
    await inPlatform(
      app,
      all,
      async () => ({
        insertNull: (await app.query(`INSERT INTO backoffice.processed_events (tenant_id, payload) VALUES (NULL, 'ingested')`)).rowCount,
        deleteNull: (await app.query(`DELETE FROM backoffice.processed_events WHERE tenant_id IS NULL AND payload = 'ingested'`)).rowCount,
        deleteB: (await app.query(`DELETE FROM backoffice.processed_events WHERE tenant_id = $1`, [B])).rowCount,
        updateNull: (await app.query(`UPDATE backoffice.processed_events SET payload = 'y' WHERE tenant_id IS NULL`)).rowCount,
      }),
      { readOnly: false }
    ),
    { insertNull: 1, deleteNull: 1, deleteB: 0, updateNull: 0 }
  )
  check('U5', 'unattributed write mint: an insert for a tenant is refused', await refusal(() => inPlatform(app, all, () => app.query(`INSERT INTO backoffice.processed_events (tenant_id, payload) VALUES ($1, 'z')`, [B]), { readOnly: false }), /row-level security/), '42501 (reason matches)')
  const noWrite = await openSession(app, { grants: ['shared-plane:read', 'events:ingest'] })
  check('U6', 'unattributed write mint: a session without the write grant is refused for that reason', await refusal(() => inPlatform(app, noWrite, () => app.query(`INSERT INTO backoffice.processed_events (tenant_id, payload) VALUES (NULL, 'w')`), { readOnly: false }), /lacks grant shared-plane:write-unattributed/), '42501 (reason matches)')
  const noRelation = await openSession(app, { grants: ['shared-plane:read', 'shared-plane:write-unattributed'] })
  check('U7', "unattributed write mint: a session without the relation's grant is refused for that reason", await refusal(() => inPlatform(app, noRelation, () => app.query(`INSERT INTO backoffice.processed_events (tenant_id, payload) VALUES (NULL, 'w')`), { readOnly: false, mintAssert: false }), /lacks grant events:ingest/), '42501 (reason matches)')

  await su.query(`
    ALTER TABLE backoffice.feature_defaults ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.feature_defaults FORCE ROW LEVEL SECURITY;
    CREATE POLICY t_read ON backoffice.feature_defaults FOR SELECT
      USING (tenant_id IS NULL OR (tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY t_insert ON backoffice.feature_defaults FOR INSERT
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY t_update ON backoffice.feature_defaults FOR UPDATE
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY t_delete ON backoffice.feature_defaults FOR DELETE
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  check('D1', 'shared-default: tenant A reads the default and its own row', await inTenant(app, A, () => count(app, 'feature_defaults')), 2)
  check(
    'D2',
    'shared-default: tenant A cannot delete or update the default, and can delete its own row',
    await inTenant(app, A, async () => ({
      deleteDefault: (await app.query(`DELETE FROM backoffice.feature_defaults WHERE tenant_id IS NULL`)).rowCount,
      updateDefault: (await app.query(`UPDATE backoffice.feature_defaults SET flag = 'hijack' WHERE tenant_id IS NULL`)).rowCount,
      deleteOwn: (await app.query(`DELETE FROM backoffice.feature_defaults WHERE tenant_id = $1`, [A])).rowCount,
    })),
    { deleteDefault: 0, updateDefault: 0, deleteOwn: 1 }
  )
  await su.query(`INSERT INTO backoffice.feature_defaults (tenant_id, flag) VALUES ('${A}', 'a-again')`)
  check(
    'D3',
    'shared-default: tenant A cannot plant a new default, and cannot turn its own row into one',
    [
      await refusal(() => inTenant(app, A, () => app.query(`INSERT INTO backoffice.feature_defaults (tenant_id, flag) VALUES (NULL, 'planted')`)), /row-level security/),
      await refusal(() => inTenant(app, A, () => app.query(`UPDATE backoffice.feature_defaults SET tenant_id = NULL WHERE tenant_id = $1`, [A])), /row-level security/),
    ],
    ['42501 (reason matches)', '42501 (reason matches)']
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== A. The audit table under the backstop (WRM-11)')
  await installOldPolicy(su, 'audit_logs')
  await su.query(`GRANT INSERT ON backoffice.audit_logs TO ${RT}`)
  const auditInsert = (conn, tenant) =>
    conn.query(`INSERT INTO backoffice.audit_logs (tenant_id, actor_type, actor_id, action) VALUES ($1, 'admin', 'alice', 'admin:tenant:suspend')`, [tenant])
  check('A1', "old policy: an admin row for tenant A written outside A's claim, as the old admin writes it, is refused", await refusal(() => bare(app, () => auditInsert(app, A)), /row-level security/), '42501 (reason matches)')
  check('A2', 'old policy: a row with no tenant, a bypass or a platform row, is refused', await refusal(() => bare(app, () => auditInsert(app, null)), /row-level security/), '42501 (reason matches)')
  check('A3', "old policy: the only admitted spelling is a row inside its own tenant's claim", await sqlstate(() => inTenant(app, A, () => auditInsert(app, A))), 'no-error')
  await su.query(`
    REVOKE INSERT ON backoffice.audit_logs FROM ${RT};
    DROP POLICY backoffice_tenant_isolation ON backoffice.audit_logs;
    CREATE POLICY audit_tenant_read ON backoffice.audit_logs FOR SELECT
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY backoffice_platform_read ON backoffice.audit_logs FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('audit:read', 'audit_logs')));
    CREATE POLICY audit_append ON backoffice.audit_logs FOR INSERT TO ${OWNER} WITH CHECK (true);
    CREATE FUNCTION central.sol_audit_append(p_tenant uuid, p_actor_type text, p_actor_id text, p_action text)
    RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      INSERT INTO backoffice.audit_logs (tenant_id, actor_type, actor_id, action) VALUES (p_tenant, p_actor_type, p_actor_id, p_action)
    $$;
    ALTER FUNCTION central.sol_audit_append(uuid, text, text, text) OWNER TO ${OWNER};
    REVOKE ALL ON FUNCTION central.sol_audit_append(uuid, text, text, text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION central.sol_audit_append(uuid, text, text, text) TO ${RT};
  `)
  const append = (conn, tenant, action) => conn.query(`SELECT central.sol_audit_append($1, 'admin', 'alice', $2)`, [tenant, action])
  check(
    'A4',
    "append function: a row for tenant A outside any claim, a row with no tenant, and a row for B inside A's claim are written",
    [
      await sqlstate(() => bare(app, () => append(app, A, 'outside-claim'))),
      await sqlstate(() => bare(app, () => append(app, null, 'platform-row'))),
      await sqlstate(() => inTenant(app, A, () => append(app, B, 'bypass-released-b'))),
    ],
    ['no-error', 'no-error', 'no-error']
  )
  check('A5', 'the runtime role cannot insert into the audit table directly, as a privilege refusal', await refusal(() => inTenant(app, A, () => auditInsert(app, A)), /permission denied/), '42501 (reason matches)')
  check('A6', "tenant A reads its own audit rows only, not B's and not the platform rows", await inTenant(app, A, () => count(app, 'audit_logs')), 3)
  check('A7', 'a session granted audit:read reads all seven audit rows', await inPlatform(app, all, () => count(app, 'audit_logs')), 7)
  check(
    'A8',
    'the runtime role holds no UPDATE or DELETE on the audit table',
    [
      await refusal(() => inTenant(app, A, () => app.query(`UPDATE backoffice.audit_logs SET action = 'x'`)), /permission denied/),
      await refusal(() => inTenant(app, A, () => app.query(`DELETE FROM backoffice.audit_logs`)), /permission denied/),
    ],
    ['42501 (reason matches)', '42501 (reason matches)']
  )
  check('A9', "an audit row cannot be written inside the read mint, so the audit writer uses its own transaction", await refusal(() => inPlatform(app, all, () => append(app, null, 'swept')), /read-only transaction/), '25006 (reason matches)')

  // A chain table is appended through a definer function that reads the chain's tail to number the next
  // row (WRM-03, WRM-10). The tail read runs as the owner, and FORCE binds the owner (O0b), so the
  // chain table needs an owner-scoped read policy or the tail read sees nothing and every append
  // collides at seq 1 (panel 3, advocate-1). The owner read does not widen what the runtime role reads.
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.worm_chain (
      id bigserial PRIMARY KEY, tenant_id uuid NULL, chain_key text NOT NULL, seq bigint NOT NULL,
      payload text, UNIQUE (chain_key, seq));
    RESET ROLE;
    ALTER TABLE backoffice.worm_chain ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.worm_chain FORCE ROW LEVEL SECURITY;
    CREATE POLICY worm_tenant_read ON backoffice.worm_chain FOR SELECT
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY worm_platform_read ON backoffice.worm_chain FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('audit:read', 'worm_chain')));
    CREATE POLICY worm_owner_read ON backoffice.worm_chain FOR SELECT TO ${OWNER} USING (true);
    CREATE POLICY worm_owner_insert ON backoffice.worm_chain FOR INSERT TO ${OWNER} WITH CHECK (true);
    REVOKE ALL ON backoffice.worm_chain FROM PUBLIC;
    GRANT SELECT ON backoffice.worm_chain TO ${RT};
    CREATE FUNCTION central.sol_worm_append(p_tenant uuid, p_chain text, p_payload text)
      RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      DECLARE next_seq bigint;
      BEGIN
        SELECT coalesce(max(seq), 0) + 1 INTO next_seq FROM backoffice.worm_chain WHERE chain_key = p_chain;
        INSERT INTO backoffice.worm_chain (tenant_id, chain_key, seq, payload) VALUES (p_tenant, p_chain, next_seq, p_payload);
        RETURN next_seq;
      END $$;
    ALTER FUNCTION central.sol_worm_append(uuid, text, text) OWNER TO ${OWNER};
    REVOKE ALL ON FUNCTION central.sol_worm_append(uuid, text, text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION central.sol_worm_append(uuid, text, text) TO ${RT};
  `)
  const wormAppend = (conn, tenant, chain, payload) => conn.query(`SELECT central.sol_worm_append($1, $2, $3) AS seq`, [tenant, chain, payload])
  const p1seq = Number((await bare(app, () => wormAppend(app, null, 'platform', 'r1'))).rows[0].seq)
  const p2seq = Number((await bare(app, () => wormAppend(app, null, 'platform', 'r2'))).rows[0].seq)
  const taSeq = Number((await inTenant(app, A, () => wormAppend(app, A, A, 'a1'))).rows[0].seq)
  check('A10', 'the chained append reads the tail through the owner-scoped read policy, so two appends to one chain get seq 1 then 2, and a second chain starts at 1 (advocate-1)', { platform: [p1seq, p2seq], tenantChain: taSeq }, { platform: [1, 2], tenantChain: 1 })
  check('A11', "the owner read policy does not widen the runtime role: in tenant A's claim it reads its own chain row only, not the two platform rows", await inTenant(app, A, () => count(app, 'worm_chain')), 1)

  // ------------------------------------------------------------------------------------------------
  out('\n== W. The WORM chain key for rows with no tenant (WRM-10)')
  check(
    'W1',
    'UNIQUE(tenant_id, seq) over a nullable tenant admits two rows at seq 1 of the null chain',
    await sqlstate(async () => {
      await app.query(`INSERT INTO backoffice.chain_nullable VALUES (NULL, 1)`)
      await app.query(`INSERT INTO backoffice.chain_nullable VALUES (NULL, 1)`)
    }),
    'no-error'
  )
  check('W1b', 'and both rows are there', Number((await app.query(`SELECT count(*)::int AS n FROM backoffice.chain_nullable WHERE seq = 1`)).rows[0].n), 2)
  check(
    'W2',
    'an explicit chain key refuses the duplicate',
    await refusal(async () => {
      await app.query(`INSERT INTO backoffice.chain_keyed VALUES ('platform', NULL, 1)`)
      await app.query(`INSERT INTO backoffice.chain_keyed VALUES ('platform', NULL, 1)`)
    }, /duplicate key/),
    '23505 (reason matches)'
  )
  check(
    'W3',
    'UNIQUE NULLS NOT DISTINCT refuses it too, on PostgreSQL 15 and later only',
    await sqlstate(async () => {
      await app.query(`INSERT INTO backoffice.chain_nulls_not_distinct VALUES (NULL, 1)`)
      await app.query(`INSERT INTO backoffice.chain_nulls_not_distinct VALUES (NULL, 1)`)
    }),
    '23505'
  )
  const conkey = (await su.query(`
    SELECT array_agg(a.attname::text ORDER BY a.attname) AS cols, c.contype FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'backoffice.chain_keyed'::regclass AND c.contype = 'u' GROUP BY c.contype`)).rows[0]
  check('W4', 'a boot check reads the constraint by its columns and type, not by its name', conkey, { cols: ['chain_key', 'seq'], contype: 'u' })

  // ------------------------------------------------------------------------------------------------
  out('\n== P. Where the session check runs (the call counts are asserted, the times are printed)')
  await su.query(`INSERT INTO backoffice.tenant_metrics (tenant_id, value) SELECT CASE WHEN g % 2 = 0 THEN '${A}'::uuid ELSE '${B}'::uuid END, g FROM generate_series(1, 20000) g`)
  await su.query(`ANALYZE backoffice.tenant_metrics`)
  const fleetSize = await count(su, 'tenant_metrics')
  out(`info P the fleet now holds ${fleetSize} rows across tenants A and B`)
  priorTracking = (await su.query(`SELECT setting, source FROM pg_settings WHERE name = 'track_functions'`)).rows[0]
  await su.query(`ALTER SYSTEM SET track_functions = 'all'`)
  await su.query(`SELECT pg_reload_conf()`)
  await new Promise((r) => setTimeout(r, 300))
  await app.end()
  const calls = {}
  for (const shape of ['wrapped', 'bare', 'correlatedWrap']) {
    await installPlatformReadPolicy(su, 'tenant_metrics', 'reporting:read', { bareCall: shape === 'bare', correlatedWrap: shape === 'correlatedWrap' })
    await new Promise((r) => setTimeout(r, 1500))
    await su.query('SELECT pg_stat_reset()')
    const meas = await connect(RT)
    const t0 = process.hrtime.bigint()
    const n = await inPlatform(meas, live, () => count(meas, 'tenant_metrics'))
    const ms = Number(process.hrtime.bigint() - t0) / 1e6
    await meas.end()
    await new Promise((r) => setTimeout(r, 1500))
    calls[shape] = (await su.query(`SELECT coalesce(sum(calls), 0)::int AS n FROM pg_stat_user_functions WHERE funcname = 'sol_platform_read_allowed'`)).rows[0].n
    out(`info P ${shape}: ${n} rows, sol_platform_read_allowed called ${calls[shape]} times (one of them the mint check), ${ms.toFixed(1)} ms`)
  }
  check(
    'P1',
    'wrapped with literal arguments, the check runs once for the statement plus once for the mint; a bare call, or a wrap whose argument reads the row, runs once per row',
    calls,
    { wrapped: 2, bare: 20004, correlatedWrap: 20004 }
  )
  await restoreTracking(su)
  await installPlatformReadPolicy(su, 'tenant_metrics', 'reporting:read')
  app = await connect(RT)
  const plan = await inPlatform(app, live, async () => (await app.query(`EXPLAIN (COSTS OFF) SELECT count(*) FROM backoffice.tenant_metrics`)).rows.map((r) => r['QUERY PLAN']))
  out('info P plan of the platform read:\n    ' + plan.join('\n    '))

  // ------------------------------------------------------------------------------------------------
  out('\n== M. Mutants: each property above must BREAK when its construct is removed')
  const fleet = async (conn, s, opts) => {
    try {
      return await inPlatform(conn, s, () => count(conn, 'tenant_metrics'), opts)
    } catch (e) {
      return `ERR ${e.code} ${e.message}`
    }
  }
  // M1
  await installPlatformReadPolicy(su, 'tenant_metrics', 'reporting:read', { forAll: true })
  const m1 = await inPlatform(app, live, async () => (await app.query(`UPDATE backoffice.tenant_metrics SET value = value WHERE tenant_id = $1`, [B])).rowCount, { readOnly: false })
  check('M1', "platform policy FOR ALL: a claim updates every one of tenant B's rows, so FOR SELECT is load-bearing (N4)", m1, fleetSize - Number((await su.query(`SELECT count(*)::int AS n FROM backoffice.tenant_metrics WHERE tenant_id = $1`, [A])).rows[0].n))
  check('M1b', "and the boot's policy read sees the command it would compare (K6)", (await policyRead(app, 'tenant_metrics')).find((p) => p.policyname === 'backoffice_platform_read')?.cmd, 'ALL')
  await installPlatformReadPolicy(su, 'tenant_metrics', 'reporting:read')
  // M2
  await installPlatformFunctions(su, { noStampCheck: true })
  await inPlatform(app, live, () => count(app, 'tenant_metrics'), { local: false })
  const m2 = await bare(app, () => count(app, 'tenant_metrics')).catch((e) => `ERR ${e.code}`)
  check('M2', 'stamp check removed: a claim set for the session reads every row of every tenant in the next transaction, so the stamp is load-bearing (N11b)', m2, fleetSize)
  await app.query(`RESET ${PLATFORM_GUC}`)
  await installPlatformFunctions(su)
  // M3
  await installPlatformFunctions(su, { transactionClock: true })
  const slow2 = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'], horizonMs: 400 })
  const m3 = await sqlstate(() =>
    inPlatform(app, slow2, async () => {
      await count(app, 'tenant_metrics')
      await new Promise((r) => setTimeout(r, 700))
      return count(app, 'tenant_metrics')
    })
  )
  check('M3', 'now() instead of clock_timestamp(): the expired session keeps reading inside its transaction (N13)', m3, 'no-error')
  await installPlatformFunctions(su)
  // M4
  await installPlatformFunctions(su, { noClosureCheck: true })
  check('M4', 'closure check removed: a closed session reads again (N6)', typeof (await fleet(app, closed)) === 'number', true)
  await installPlatformFunctions(su)
  // M5
  await su.query(`
    DROP POLICY t_read ON backoffice.feature_defaults; DROP POLICY t_insert ON backoffice.feature_defaults;
    DROP POLICY t_update ON backoffice.feature_defaults; DROP POLICY t_delete ON backoffice.feature_defaults;
    CREATE POLICY t_all ON backoffice.feature_defaults
      USING (tenant_id IS NULL OR (tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  check('M5', 'shared-default as one FOR ALL policy: tenant A deletes the default every tenant reads (D2)', await inTenant(app, A, async () => (await app.query(`DELETE FROM backoffice.feature_defaults WHERE tenant_id IS NULL`)).rowCount), 1)
  // The four shared-default policies as ISO-14 renders them, with one of the two write checks swapped
  // for a spelling that admits null.
  const sharedDefault = ({ insertAdmitsNull = false, updateAdmitsNull = false }) => `
    DROP POLICY IF EXISTS t_all ON backoffice.feature_defaults;
    DROP POLICY IF EXISTS t_read ON backoffice.feature_defaults; DROP POLICY IF EXISTS t_insert ON backoffice.feature_defaults;
    DROP POLICY IF EXISTS t_update ON backoffice.feature_defaults; DROP POLICY IF EXISTS t_delete ON backoffice.feature_defaults;
    CREATE POLICY t_read ON backoffice.feature_defaults FOR SELECT
      USING (tenant_id IS NULL OR (tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY t_insert ON backoffice.feature_defaults FOR INSERT
      WITH CHECK (${insertAdmitsNull ? 'tenant_id IS NULL OR ' : ''}(tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY t_update ON backoffice.feature_defaults FOR UPDATE
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK (${updateAdmitsNull ? 'tenant_id IS NULL OR ' : ''}(tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY t_delete ON backoffice.feature_defaults FOR DELETE
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `
  await su.query(`INSERT INTO backoffice.feature_defaults (tenant_id, flag) VALUES (NULL, 'default')`)
  const plant = () => inTenant(app, A, () => app.query(`INSERT INTO backoffice.feature_defaults (tenant_id, flag) VALUES (NULL, 'planted by A')`))
  const orphan = () => inTenant(app, A, () => app.query(`UPDATE backoffice.feature_defaults SET tenant_id = NULL WHERE tenant_id = $1`, [A]))
  const bReads = async () => (await inTenant(app, B, () => app.query(`SELECT flag FROM backoffice.feature_defaults WHERE tenant_id IS NULL ORDER BY flag`))).rows.map((r) => r.flag)
  // M13
  await su.query(sharedDefault({ insertAdmitsNull: true }))
  check(
    'M13',
    'shared-default insert check that admits null: tenant A plants a default that tenant B reads, while the update check still holds (D3)',
    { plant: await sqlstate(plant), orphan: await refusal(orphan, /row-level security/), bReads: await bReads() },
    { plant: 'no-error', orphan: '42501 (reason matches)', bReads: ['default', 'planted by A'] }
  )
  // M14
  await su.query(sharedDefault({ updateAdmitsNull: true }))
  check(
    'M14',
    'shared-default update check that admits null: tenant A turns its own row into a default that tenant B reads, while the insert check still holds (D3)',
    { plant: await refusal(plant, /row-level security/), orphan: await sqlstate(orphan), bReads: await bReads() },
    { plant: '42501 (reason matches)', orphan: 'no-error', bReads: ['a-again', 'default', 'planted by A'] }
  )
  // M6
  await su.query(`DROP POLICY p_insert_unattributed ON backoffice.processed_events`)
  check('M6', 'unattributed insert policy removed: the platform ingest is refused (U4)', await refusal(() => inPlatform(app, all, () => app.query(`INSERT INTO backoffice.processed_events (tenant_id, payload) VALUES (NULL, 'm6')`), { readOnly: false }), /row-level security/), '42501 (reason matches)')
  await su.query(`CREATE POLICY p_insert_unattributed ON backoffice.processed_events FOR INSERT
    WITH CHECK (tenant_id IS NULL AND (SELECT central.sol_platform_unattributed_write_allowed('events:ingest', 'processed_events')))`)
  // M15
  await installPlatformFunctions(su, { noRelationGrant: true })
  check('M15', "relation-grant half removed: a session without the relation's grant writes a null row (U7)", await sqlstate(() => inPlatform(app, noRelation, () => app.query(`INSERT INTO backoffice.processed_events (tenant_id, payload) VALUES (NULL, 'm15')`), { readOnly: false, mintAssert: false })), 'no-error')
  await installPlatformFunctions(su)
  // M7a
  await installPlatformFunctions(su, { unqualified: true })
  const shadow2 = await connect(RT)
  const forged2 = newToken()
  await shadowLedger(shadow2, forged2)
  const m7a = await fleet(shadow2, { token: forged2 }, { mintAssert: false })
  const forgedRows = (await su.query('SELECT count(*)::int AS n FROM central.sol_platform_sessions WHERE token_sha256 = sha256(convert_to($1, $2))', [forged2, 'UTF8'])).rows[0].n
  check('M7a', 'unqualified relation names under the pinned path: a temporary table forges a session, the fleet is read, and the real ledger holds no row for it (N19)', { fleetRead: m7a, ledgerRows: forgedRows }, { fleetRead: fleetSize, ledgerRows: 0 })
  await shadow2.end()
  await installPlatformFunctions(su)
  // M7b
  await installPlatformFunctions(su, { noPath: true })
  const hijack2 = await connect(RT)
  await plantOperator(hijack2)
  const narrow3 = await openSession(hijack2, { grants: ['shared-plane:read'] })
  check('M7b', 'no pinned search path: the runtime role\'s own operator answers the grant check and a session without reporting:read reads the fleet (N19b)', await fleet(hijack2, narrow3, { mintAssert: false }), fleetSize)
  check('M7c', "and the boot's function read sees the missing path (K7)", (await planeFunctions(app)).find((f) => f.proname === 'sol_platform_read_allowed')?.proconfig, null)
  await hijack2.end()
  await installPlatformFunctions(su)
  // M8 and M9
  await su.query(`GRANT INSERT ON backoffice.audit_logs TO ${RT}`)
  check('M8', "the audit insert privilege handed back alone: the owner-scoped policy still refuses, as row security (A5)", await refusal(() => inTenant(app, A, () => auditInsert(app, B)), /row-level security/), '42501 (reason matches)')
  check('M8b', "and tenant A's own row inside its own claim is refused the same way, because the tenant policy on a chain table is SELECT only (A5)", await refusal(() => inTenant(app, A, () => auditInsert(app, A)), /row-level security/), '42501 (reason matches)')
  // M16: the stub's FOR ALL tenant policy on the chain table, with the privilege handed back (panel 2).
  await su.query(`
    DROP POLICY audit_tenant_read ON backoffice.audit_logs;
    CREATE POLICY audit_tenant_all ON backoffice.audit_logs
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  check('M16', "privilege handed back AND the chain table's tenant policy written FOR ALL, as the old stub writes it: tenant A writes its own audit row with no function in the way (A5)", await sqlstate(() => inTenant(app, A, () => auditInsert(app, A))), 'no-error')
  await su.query(`
    DROP POLICY audit_tenant_all ON backoffice.audit_logs;
    CREATE POLICY audit_tenant_read ON backoffice.audit_logs FOR SELECT
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  await su.query(`DROP POLICY audit_append ON backoffice.audit_logs; CREATE POLICY audit_append ON backoffice.audit_logs FOR INSERT WITH CHECK (true)`)
  check('M9', 'privilege handed back AND the insert policy for everyone: tenant A writes a row attributed to tenant B (A5)', await sqlstate(() => inTenant(app, A, () => auditInsert(app, B))), 'no-error')
  // M17: the chain table's owner-scoped read policy removed (panel 3, advocate-1). The definer tail
  // read then runs as the owner under FORCE with no policy that admits it, sees nothing, and the second
  // append to a chain computes seq 1 again and collides.
  await su.query(`DROP POLICY worm_owner_read ON backoffice.worm_chain`)
  check(
    'M17',
    "chain owner-read policy removed: the definer tail read sees nothing under FORCE and the second append to a chain collides at seq 1, so the owner read is load-bearing (A10)",
    await refusal(async () => {
      await bare(app, () => wormAppend(app, null, 'm17', 'x'))
      await bare(app, () => wormAppend(app, null, 'm17', 'x'))
    }, /duplicate key/),
    '23505 (reason matches)'
  )
  await su.query(`CREATE POLICY worm_owner_read ON backoffice.worm_chain FOR SELECT TO ${OWNER} USING (true)`)
  // M10
  await installPlatformFunctions(su, { noIsolationCheck: true })
  const rr = await openSession(app, { grants: ['shared-plane:read', 'reporting:read'] })
  const other2 = await connect(RT)
  const m10 = await inPlatform(
    app,
    rr,
    async () => {
      const first = await count(app, 'tenant_metrics')
      await closeSession(other2, rr)
      return { first, afterClose: await count(app, 'tenant_metrics') }
    },
    { isolation: 'REPEATABLE READ', mintAssert: false }
  ).catch((e) => `ERR ${e.code}`)
  check('M10', 'isolation check removed: in a repeatable-read transaction a session closed from another connection keeps reading, because the snapshot hides the closure (N12b)', m10, { first: fleetSize, afterClose: fleetSize })
  await other2.end()
  await installPlatformFunctions(su)
  // M11a is the other single layer (N22b is the first): leaf row security off, no leaf privilege.
  await su.query(`ALTER TABLE backoffice.metrics_p_b NO FORCE ROW LEVEL SECURITY; ALTER TABLE backoffice.metrics_p_b DISABLE ROW LEVEL SECURITY`)
  check(
    'M11a',
    "leaf row security off alone: the missing leaf privilege still refuses direct access (N22)",
    [
      await refusal(() => bare(app, () => count(app, 'metrics_p_b')), /permission denied/),
      await refusal(() => bare(app, () => app.query('DELETE FROM backoffice.metrics_p_b')), /permission denied/),
    ],
    ['42501 (reason matches)', '42501 (reason matches)']
  )
  // M11
  await su.query(`GRANT SELECT, DELETE ON backoffice.metrics_p_b TO ${RT}`)
  check('M11', 'leaf privilege granted AND leaf row security off: with no claim, tenant B\'s leaf is read and emptied directly (N22)', await bare(app, async () => [await count(app, 'metrics_p_b'), (await app.query('DELETE FROM backoffice.metrics_p_b')).rowCount]), [1, 1])
  // M12
  await su.query(`CREATE VIEW backoffice.metrics_view_su AS SELECT * FROM backoffice.tenant_metrics; GRANT SELECT ON backoffice.metrics_view_su TO ${RT}`)
  check('M12', 'the same view owned by a superuser: with no claim it reads every tenant (N23)', await bare(app, () => count(app, 'metrics_view_su')), fleetSize)
  check('M12b', "and the boot's owner read names that view, which is how a boot refuses it (K1)", (await ownerProbe(app)).viewsWithBypassingOwner, ['backoffice.metrics_view_su'])

  await app.end()
  await su.end()
  out(`\n${failures === 0 ? 'RESULT: every engine claim observed as stated' : `RESULT: ${failures} claim(s) did not hold`}`)
  return failures
}

// Section P turns function tracking on for the whole cluster; put back what the cluster had before,
// an ALTER SYSTEM value included, whatever happened.
let priorTracking = null
async function restoreTracking(conn) {
  if (priorTracking === null) return
  if (priorTracking.source === 'configuration file') {
    await conn.query(`ALTER SYSTEM SET track_functions = '${priorTracking.setting}'`)
  } else {
    await conn.query(`ALTER SYSTEM RESET track_functions`)
  }
  await conn.query(`SELECT pg_reload_conf()`)
  priorTracking = null
}
async function resetTracking() {
  const root = await connect('postgres', 'postgres')
  await restoreTracking(root)
  await root.end()
}

main()
  .then(async (f) => {
    await resetTracking()
    process.exit(f === 0 ? 0 : 1)
  })
  .catch(async (e) => {
    console.error(e)
    await resetTracking().catch(() => {})
    process.exit(2)
  })
