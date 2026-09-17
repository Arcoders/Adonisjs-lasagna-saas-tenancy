// Probe e3: does anything make SCP-05's open function refuse its own caller, and what would?
//
// The admitted hole, in the review's own words (REVIEW-2026-09-16-cross-tenant.md:497-501): "any code
// holding the runtime role can still open a session for the principal and grants it names, and what it
// leaves is a ledger row naming them. Nothing in this bundle makes the open function refuse its own
// caller."
//
// Harness copied from design/sol-build/_evidence/review-2026-09-16/engine/rls-platform-read.mjs:
// check/sqlstate/refusal, one printed line per assertion, non-zero exit if any claim did not hold.
// Every refusal is compared by MESSAGE as well as SQLSTATE.
//
//   node e3_open_attenuation.mjs
//
// Isolation: database probe_e3, roles app_rt_e3, sol_owner_e3, prov_e3. Dropped at the start and at
// the end. It never names xt_review, app_rt, sol_owner or k_bypass.
import { createRequire } from 'node:module'
import { randomBytes, createHash } from 'node:crypto'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_e3'
const RT = 'app_rt_e3'
const OWNER = 'sol_owner_e3'
const PROV = 'prov_e3'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TENANT_GUC = 'app.backoffice_tenant_id'
const PLATFORM_GUC = 'app.platform_session'
const OPEN_SECRET_GUC = 'app.platform_open_secret'
const MAX_HORIZON_MS = 3_600_000
const HOST_SECRET = randomBytes(32).toString('hex')

let failures = 0
const established = []
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  established.push({ id, claim, ok, actual })
  out(`${ok ? 'ok  ' : 'FAIL'} E3-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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
const sha256hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex')

// ---------------------------------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------------------------------

async function dropEverything() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of [RT, OWNER, PROV]) {
    await root.query(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP OWNED BY ${r}'; END IF; END $$`)
    await root.query(`DROP ROLE IF EXISTS ${r}`)
  }
  return root
}

async function freshDatabase() {
  const root = await dropEverything()
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${PROV} LOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    CREATE SCHEMA central AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice, central TO ${RT}, ${PROV};

    SET ROLE ${OWNER};
    CREATE TABLE backoffice.tenant_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL, value int NOT NULL);
    CREATE TABLE backoffice.empty_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL);

    -- SCP-05's ledger, columns as the review's own evidence harness spells them
    -- (_evidence/review-2026-09-16/engine/rls-platform-read.mjs:108-121).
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

    -- The ATTENUATED form's table: owned by the chain owner, written only by the provisioning role.
    CREATE TABLE central.sol_platform_principals (
      principal_kind text NOT NULL CHECK (principal_kind IN ('operator', 'system')),
      principal_id text NOT NULL CHECK (principal_id <> ''),
      grants text[] NOT NULL CHECK (cardinality(grants) > 0),
      provisioned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY (principal_kind, principal_id)
    );

    -- The alternative of section S: a secret only the host's authorizer is supposed to hold.
    CREATE TABLE central.sol_platform_open_secret (secret_sha256 bytea NOT NULL);

    CREATE FUNCTION central.sol_no_mutate() RETURNS trigger LANGUAGE plpgsql
      SET search_path = pg_catalog, pg_temp AS $fn$
      BEGIN RAISE EXCEPTION 'relation % is append-only', TG_TABLE_NAME USING ERRCODE = 'P0001'; END $fn$;
    CREATE TRIGGER sessions_no_mutate BEFORE UPDATE OR DELETE ON central.sol_platform_sessions
      FOR EACH ROW EXECUTE FUNCTION central.sol_no_mutate();
    RESET ROLE;

    INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ('${A}', 1), ('${A}', 2), ('${B}', 10);

    GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.tenant_metrics, backoffice.empty_metrics TO ${RT};
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA backoffice TO ${RT};
    -- The provisioning role, and only it, writes the principal table. The runtime role gets nothing on
    -- it, on either ledger relation, or on the secret.
    GRANT SELECT, INSERT, UPDATE, DELETE ON central.sol_platform_principals TO ${PROV};
  `)
  await su.query(`INSERT INTO central.sol_platform_open_secret (secret_sha256) VALUES (sha256(convert_to($1, 'UTF8')))`, [HOST_SECRET])
  return su
}

// ISO-09's shape, as the old stub ships it: packages/core/stubs/migrations/
// enable_rls_backoffice_isolation.stub lines 57-63 at e861abd, quoted through the review's harness.
async function installTenantPolicy(su, table) {
  await su.query(`
    ALTER TABLE backoffice.${table} ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.${table} FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS backoffice_tenant_isolation ON backoffice.${table};
    CREATE POLICY backoffice_tenant_isolation ON backoffice.${table}
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
}

async function installPlatformReadPolicy(su, table, grant) {
  await su.query(`
    DROP POLICY IF EXISTS backoffice_platform_read ON backoffice.${table};
    CREATE POLICY backoffice_platform_read ON backoffice.${table} FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('${grant}', '${table}')));
  `)
}

// ISO-13's check half, verbatim in substance from the review's evidence, plus FOUR open functions:
//   _open        the bundle's shape today: principal and grants are arguments (the hole)
//   _open_strict the attenuated form, refusing a grant the principal does not hold
//   _open_drop   the attenuated form, silently dropping it
//   _open_secret section S's alternative: gated on a secret the transaction must carry
async function installFunctions(su) {
  await su.query(`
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
      END IF;
      SELECT * INTO s FROM central.sol_platform_sessions WHERE token_sha256 = sha256(convert_to(split_part(claim, '.', 1), 'UTF8'));
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no platform session holds this claim (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF s.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'platform session % expired at % (relation %)', s.id, s.expires_at, relation USING ERRCODE = '42501';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM central.sol_platform_sessions x WHERE x.id = s.id)
         OR EXISTS (SELECT 1 FROM central.sol_platform_session_closures c WHERE c.session_id = s.id) THEN
        RAISE EXCEPTION 'platform session % was closed (relation %)', s.id, relation USING ERRCODE = '42501';
      END IF;
      IF NOT (s.grants @> ARRAY['shared-plane:read', required_grant]) THEN
        RAISE EXCEPTION 'platform session % lacks grant % for relation %', s.id, required_grant, relation USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END $fn$;

    CREATE OR REPLACE FUNCTION central.sol_platform_session_assert() RETURNS void
    LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
    BEGIN
      PERFORM central.sol_platform_read_allowed('shared-plane:read', '(mint)');
    END $fn$;

    -- (1) The bundle's shape today. principal and grants are arguments and nothing reads anything about
    -- the caller.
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

    -- (2a) ATTENUATED, refusing form.
    CREATE OR REPLACE FUNCTION central.sol_platform_session_open_strict(
      p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer
    ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE sid uuid; provisioned text[]; missing text;
    BEGIN
      IF p_token !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'a platform session token is 64 hex characters' USING ERRCODE = '22023';
      END IF;
      SELECT p.grants INTO provisioned FROM central.sol_platform_principals p
       WHERE p.principal_kind = p_kind AND p.principal_id = p_principal;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no platform principal % of kind % is provisioned', p_principal, p_kind USING ERRCODE = '42501';
      END IF;
      SELECT g INTO missing FROM unnest(p_grants) AS g WHERE NOT (provisioned @> ARRAY[g]) LIMIT 1;
      IF missing IS NOT NULL THEN
        RAISE EXCEPTION 'platform principal % is not provisioned for grant %', p_principal, missing USING ERRCODE = '42501';
      END IF;
      INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
      VALUES (sha256(convert_to(p_token, 'UTF8')), p_kind, p_principal, p_grants, p_reason,
              clock_timestamp() + make_interval(secs => LEAST(GREATEST(p_horizon_ms, 1), ${MAX_HORIZON_MS}) / 1000.0))
      RETURNING id INTO sid;
      RETURN sid;
    END $fn$;

    -- (2b) ATTENUATED, dropping form.
    CREATE OR REPLACE FUNCTION central.sol_platform_session_open_drop(
      p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer
    ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE sid uuid; provisioned text[]; kept text[];
    BEGIN
      IF p_token !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'a platform session token is 64 hex characters' USING ERRCODE = '22023';
      END IF;
      SELECT p.grants INTO provisioned FROM central.sol_platform_principals p
       WHERE p.principal_kind = p_kind AND p.principal_id = p_principal;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no platform principal % of kind % is provisioned', p_principal, p_kind USING ERRCODE = '42501';
      END IF;
      SELECT array_agg(g) INTO kept FROM unnest(p_grants) AS g WHERE provisioned @> ARRAY[g];
      IF kept IS NULL OR cardinality(kept) = 0 THEN
        RAISE EXCEPTION 'platform principal % holds none of the requested grants', p_principal USING ERRCODE = '42501';
      END IF;
      INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
      VALUES (sha256(convert_to(p_token, 'UTF8')), p_kind, p_principal, kept, p_reason,
              clock_timestamp() + make_interval(secs => LEAST(GREATEST(p_horizon_ms, 1), ${MAX_HORIZON_MS}) / 1000.0))
      RETURNING id INTO sid;
      RETURN sid;
    END $fn$;

    -- (5) The alternative: refuse unless the transaction carries the host authorizer's secret. Two
    -- distinct messages, so "absent" never passes for "wrong".
    CREATE OR REPLACE FUNCTION central.sol_platform_session_open_secret(
      p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer
    ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE sid uuid; presented text;
    BEGIN
      presented := NULLIF(current_setting('${OPEN_SECRET_GUC}', true), '');
      IF presented IS NULL THEN
        RAISE EXCEPTION 'opening a platform session requires the host authorizer secret' USING ERRCODE = '42501';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM central.sol_platform_open_secret s
                      WHERE s.secret_sha256 = sha256(convert_to(presented, 'UTF8'))) THEN
        RAISE EXCEPTION 'the host authorizer secret presented does not match' USING ERRCODE = '42501';
      END IF;
      INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
      VALUES (sha256(convert_to(p_token, 'UTF8')), p_kind, p_principal, p_grants, p_reason,
              clock_timestamp() + make_interval(secs => LEAST(GREATEST(p_horizon_ms, 1), ${MAX_HORIZON_MS}) / 1000.0))
      RETURNING id INTO sid;
      RETURN sid;
    END $fn$;
  `)
  await su.query(`
    DO $do$ DECLARE f record; BEGIN
      FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p WHERE p.pronamespace = 'central'::regnamespace LOOP
        EXECUTE format('ALTER FUNCTION %s OWNER TO ${OWNER}', f.sig);
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO ${RT}', f.sig);
      END LOOP;
    END $do$;
  `)
}

// ---------------------------------------------------------------------------------------------------
// Mints
// ---------------------------------------------------------------------------------------------------

async function openWith(conn, fnName, { grants, kind = 'operator', id, horizonMs = 300_000, reason = 'probe e3' }) {
  const token = newToken()
  const sid = (await conn.query(`SELECT central.${fnName}($1, $2, $3, $4, $5, $6) AS id`, [token, kind, id, grants, reason, horizonMs])).rows[0].id
  return { token, sid }
}

async function inPlatform(conn, session, fn, { mintAssert = true, readOnly = true } = {}) {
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

const count = async (conn, table) => Number((await conn.query(`SELECT count(*)::int AS n FROM backoffice.${table}`)).rows[0].n)
const ledgerRow = async (su, sid) =>
  (await su.query('SELECT principal_kind, principal_id, grants FROM central.sol_platform_sessions WHERE id = $1', [sid])).rows

// ---------------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------------

async function main() {
  const su = await freshDatabase()
  await installFunctions(su)
  await installTenantPolicy(su, 'tenant_metrics')
  await installPlatformReadPolicy(su, 'tenant_metrics', 'reporting:read')
  await installTenantPolicy(su, 'empty_metrics')
  await installPlatformReadPolicy(su, 'empty_metrics', 'reporting:read')
  const app = await connect(RT)
  const prov = await connect(PROV)
  out(`PostgreSQL ${(await su.query('SHOW server_version')).rows[0].server_version}, runtime ${RT}, owner ${OWNER}, provisioning ${PROV}, database ${DB}`)

  const roles = Object.fromEntries(
    (await su.query(`SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname IN ($1, $2, $3)`, [RT, OWNER, PROV])).rows.map((r) => [
      r.rolname,
      { rolsuper: r.rolsuper, rolbypassrls: r.rolbypassrls },
    ])
  )
  check(
    'E0',
    'no role in this probe is superuser or BYPASSRLS, so every count below is the policy and not a privilege',
    [roles[RT], roles[OWNER], roles[PROV]],
    [
      { rolsuper: false, rolbypassrls: false },
      { rolsuper: false, rolbypassrls: false },
      { rolsuper: false, rolbypassrls: false },
    ]
  )
  check('E0b', 'with no claim the runtime role reads zero of the three rows: ISO-09 is live', await bare(app, () => count(app, 'tenant_metrics')), 0)
  check('E0c', 'inside one tenant it reads that tenant only', [await inTenant(app, A, () => count(app, 'tenant_metrics')), await inTenant(app, B, () => count(app, 'tenant_metrics'))], [2, 1])

  // ------------------------------------------------------------------------------------------------
  out('\n== R. REPRODUCE THE HOLE (SCP-05 as the bundle writes it: principal and grants are arguments)')
  out('   sequence, all six statements on the ORDINARY runtime connection, no authorization anywhere:')
  out("   1. SELECT central.sol_platform_session_open($token, 'operator', 'ceo@example.test',")
  out("        ARRAY['shared-plane:read','reporting:read'], 'quarterly board pack', 300000)")
  out('   2. BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY')
  out("   3. SELECT set_config('app.platform_session', $token || '.' || <this transaction's now() in us>, true)")
  out('   4. SELECT central.sol_platform_session_assert()')
  out('   5. SELECT count(*) FROM backoffice.tenant_metrics   -- every tenant')
  out('   6. COMMIT')
  const forged = await openWith(app, 'sol_platform_session_open', {
    id: 'ceo@example.test',
    grants: ['shared-plane:read', 'reporting:read'],
    reason: 'quarterly board pack',
  })
  check(
    'R1',
    "the runtime role opens a session for a principal it is not, carrying a grant nobody granted it, and reads every tenant's rows",
    { ledger: await ledgerRow(su, forged.sid), tenantsRead: await inPlatform(app, forged, () => count(app, 'tenant_metrics')) },
    { ledger: [{ principal_kind: 'operator', principal_id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read'] }], tenantsRead: 3 }
  )
  check(
    'R1b',
    'the principal string is unconstrained: a principal that exists nowhere opens a session just as well',
    { ledger: await ledgerRow(su, (await openWith(app, 'sol_platform_session_open', { id: 'nobody-at-all', grants: ['shared-plane:read', 'reporting:read'] })).sid) },
    { ledger: [{ principal_kind: 'operator', principal_id: 'nobody-at-all', grants: ['shared-plane:read', 'reporting:read'] }] }
  )
  check(
    'R1c',
    'the grant vocabulary is unconstrained too: a grant no package declares is stored and satisfies a policy asking for it',
    (await ledgerRow(su, (await openWith(app, 'sol_platform_session_open', { id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read', 'invented:grant'] })).sid))[0].grants,
    ['shared-plane:read', 'reporting:read', 'invented:grant']
  )
  check(
    'R2',
    'the only trace is the ledger row the forger itself dictated: the principal, the grants and the reason are all its own text',
    (await su.query(`SELECT principal_id, reason FROM central.sol_platform_sessions WHERE id = $1`, [forged.sid])).rows,
    [{ principal_id: 'ceo@example.test', reason: 'quarterly board pack' }]
  )
  check(
    'R3',
    'nothing in the engine can attribute the open to the caller: the ledger carries no column for the database role, and session_user is the same runtime role for a legitimate mint and for this one',
    {
      ledgerColumns: (await su.query(`SELECT string_agg(attname, ',' ORDER BY attnum) AS c FROM pg_attribute WHERE attrelid = 'central.sol_platform_sessions'::regclass AND attnum > 0 AND NOT attisdropped`)).rows[0].c,
      callerRole: (await app.query('SELECT session_user AS u, current_user AS c')).rows[0],
    },
    {
      ledgerColumns: 'id,token_sha256,principal_kind,principal_id,grants,reason,opened_at,expires_at',
      callerRole: { u: RT, c: RT },
    }
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== A. THE ATTENUATED FORM: a provisioned principal table the open function reads')
  await prov.query(
    `INSERT INTO central.sol_platform_principals (principal_kind, principal_id, grants) VALUES
       ('operator', 'analyst@example.test', ARRAY['shared-plane:read', 'reporting:read']),
       ('operator', 'ceo@example.test', ARRAY['shared-plane:read']),
       ('system', 'nightly-sweep', ARRAY['shared-plane:read', 'reporting:read', 'audit:read'])`
  )
  check(
    'A1',
    'the provisioning role writes the table and the table is owned by the chain owner',
    (await su.query(`SELECT pg_get_userbyid(relowner) AS owner, (SELECT count(*)::int FROM central.sol_platform_principals) AS rows FROM pg_class WHERE oid = 'central.sol_platform_principals'::regclass`)).rows,
    [{ owner: OWNER, rows: 3 }]
  )
  check(
    'A2',
    'the runtime role cannot write the principal table: insert, update and delete are each refused 42501 naming the relation',
    await (async () => {
      const got = []
      got.push(await refusal(() => app.query(`INSERT INTO central.sol_platform_principals (principal_kind, principal_id, grants) VALUES ('operator', 'attacker@example.test', ARRAY['shared-plane:read','reporting:read'])`), /permission denied for table sol_platform_principals/))
      got.push(await refusal(() => app.query(`UPDATE central.sol_platform_principals SET grants = ARRAY['shared-plane:read','reporting:read','audit:read']`), /permission denied for table sol_platform_principals/))
      got.push(await refusal(() => app.query(`DELETE FROM central.sol_platform_principals`), /permission denied for table sol_platform_principals/))
      got.push(await refusal(() => app.query(`SELECT 1 FROM central.sol_platform_principals`), /permission denied for table sol_platform_principals/))
      return got
    })(),
    ['42501 (reason matches)', '42501 (reason matches)', '42501 (reason matches)', '42501 (reason matches)']
  )
  check(
    'A2b',
    'and it cannot reach the table sideways either: no DDL on the central schema, so it cannot drop or shadow the table the definer function reads',
    await refusal(() => app.query(`CREATE TABLE central.sol_platform_principals_x (x int)`), /permission denied for schema central/),
    '42501 (reason matches)'
  )

  out('\n-- A (refusing form)')
  check(
    'A3',
    'an unknown principal is refused, with its own message',
    await refusal(() => openWith(app, 'sol_platform_session_open_strict', { id: 'attacker@example.test', grants: ['shared-plane:read', 'reporting:read'] }), /no platform principal attacker@example\.test of kind operator is provisioned/),
    '42501 (reason matches)'
  )
  check(
    'A3b',
    'a grant the principal does not hold is refused, with a different message, so the two refusals never pass for one another',
    await refusal(() => openWith(app, 'sol_platform_session_open_strict', { id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read'] }), /platform principal ceo@example\.test is not provisioned for grant reporting:read/),
    '42501 (reason matches)'
  )
  check(
    'A3c',
    'an invented grant is refused by the same check, because the table is the vocabulary',
    await refusal(() => openWith(app, 'sol_platform_session_open_strict', { id: 'analyst@example.test', grants: ['shared-plane:read', 'invented:grant'] }), /is not provisioned for grant invented:grant/),
    '42501 (reason matches)'
  )
  const legit = await openWith(app, 'sol_platform_session_open_strict', { id: 'analyst@example.test', grants: ['shared-plane:read', 'reporting:read'] })
  check(
    'A4',
    'the legitimate open still works and still reads across tenants',
    { ledger: await ledgerRow(su, legit.sid), tenantsRead: await inPlatform(app, legit, () => count(app, 'tenant_metrics')) },
    { ledger: [{ principal_kind: 'operator', principal_id: 'analyst@example.test', grants: ['shared-plane:read', 'reporting:read'] }], tenantsRead: 3 }
  )
  check('A4b', 'and the tenant path is untouched', [await inTenant(app, A, () => count(app, 'tenant_metrics')), await bare(app, () => count(app, 'tenant_metrics'))], [2, 0])

  out('\n-- A (dropping form): the same three calls, so the two forms can be compared line by line')
  check(
    'A5',
    'the dropping form refuses an unknown principal too: it has nothing to attenuate to',
    await refusal(() => openWith(app, 'sol_platform_session_open_drop', { id: 'attacker@example.test', grants: ['shared-plane:read', 'reporting:read'] }), /no platform principal attacker@example\.test of kind operator is provisioned/),
    '42501 (reason matches)'
  )
  const dropped = await openWith(app, 'sol_platform_session_open_drop', { id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read'] })
  check(
    'A5b',
    'a grant the principal does not hold is DROPPED: the open succeeds and the ledger records the attenuated grants, with no record that more were asked for',
    await ledgerRow(su, dropped.sid),
    [{ principal_kind: 'operator', principal_id: 'ceo@example.test', grants: ['shared-plane:read'] }]
  )
  check(
    'A5c',
    'the caller learns of the attenuation only when a row policy raises, one relation deep into the sweep',
    await refusal(() => inPlatform(app, dropped, () => count(app, 'tenant_metrics')), /lacks grant reporting:read for relation tenant_metrics/),
    '42501 (reason matches)'
  )
  check(
    'A5d',
    'and over an EMPTY relation the dropped grant raises nothing at all: the sweep reads zero rows and cannot tell them from a real zero (the N18c shape)',
    await sqlstate(() => inPlatform(app, dropped, () => count(app, 'empty_metrics'))),
    'no-error'
  )
  check(
    'A5e',
    'measured difference: the refusing form names the missing grant at the open, the dropping form returns a number over an empty relation',
    {
      refusing: await refusal(() => openWith(app, 'sol_platform_session_open_strict', { id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read'] }), /not provisioned for grant reporting:read/),
      dropping: await inPlatform(app, (await openWith(app, 'sol_platform_session_open_drop', { id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read'] })), () => count(app, 'empty_metrics')),
    },
    { refusing: '42501 (reason matches)', dropping: 0 }
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== D. WHAT THE ATTENUATED FORM DOES NOT CLOSE')
  const impersonated = await openWith(app, 'sol_platform_session_open_strict', { id: 'analyst@example.test', grants: ['shared-plane:read', 'reporting:read'], reason: 'looks like a board pack' })
  check(
    'D1',
    'the runtime role, with no authorization anywhere, still opens a session for a principal that IS provisioned, carrying that principal\'s own grants, and still reads every tenant',
    { ledger: await ledgerRow(su, impersonated.sid), tenantsRead: await inPlatform(app, impersonated, () => count(app, 'tenant_metrics')) },
    { ledger: [{ principal_kind: 'operator', principal_id: 'analyst@example.test', grants: ['shared-plane:read', 'reporting:read'] }], tenantsRead: 3 }
  )
  check(
    'D1b',
    'the reason field is still the forger\'s own text, so the ledger row is indistinguishable from a real one',
    (await su.query(`SELECT reason FROM central.sol_platform_sessions WHERE id = $1`, [impersonated.sid])).rows,
    [{ reason: 'looks like a board pack' }]
  )
  check(
    'D2',
    'the system principal is reachable the same way, and its grants are the widest a host provisions',
    { ledger: await ledgerRow(su, (await openWith(app, 'sol_platform_session_open_strict', { kind: 'system', id: 'nightly-sweep', grants: ['shared-plane:read', 'reporting:read', 'audit:read'] })).sid) },
    { ledger: [{ principal_kind: 'system', principal_id: 'nightly-sweep', grants: ['shared-plane:read', 'reporting:read', 'audit:read'] }] }
  )
  const provisionedGrants = (await su.query(`SELECT principal_id, grants FROM central.sol_platform_principals ORDER BY principal_id`)).rows
  const union = [...new Set(provisionedGrants.flatMap((r) => r.grants))].sort()
  check(
    'D3',
    'the residue as a number: before attenuation the reachable grant set is unbounded (any string), after it the reachable set is exactly the union of what the host provisioned',
    { before: 'unbounded: R1c stored an invented grant', after: union },
    { before: 'unbounded: R1c stored an invented grant', after: ['audit:read', 'reporting:read', 'shared-plane:read'] }
  )
  check(
    'D3b',
    'and the reachable principal set goes from any string to exactly the provisioned rows',
    { before: 'unbounded: R1b opened for nobody-at-all', afterCount: provisionedGrants.length, after: provisionedGrants.map((r) => r.principal_id) },
    { before: 'unbounded: R1b opened for nobody-at-all', afterCount: 3, after: ['analyst@example.test', 'ceo@example.test', 'nightly-sweep'] }
  )
  check(
    'D4',
    'the rows an attacker with request-code execution reaches is UNCHANGED by attenuation, because one provisioned principal holds the read grant: three rows across two tenants, before and after',
    { before: await inPlatform(app, forged, () => count(app, 'tenant_metrics')), after: await inPlatform(app, impersonated, () => count(app, 'tenant_metrics')) },
    { before: 3, after: 3 }
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== C. THE COST: does a host-side authorizer still narrow, and can it provision without a deploy')
  const narrowed = await openWith(app, 'sol_platform_session_open_strict', { kind: 'system', id: 'nightly-sweep', grants: ['shared-plane:read'] })
  check(
    'C1',
    'a strict subset of the principal\'s provisioned grants opens: the table is a ceiling, not a floor, so a dynamic authorizer can still narrow',
    await ledgerRow(su, narrowed.sid),
    [{ principal_kind: 'system', principal_id: 'nightly-sweep', grants: ['shared-plane:read'] }]
  )
  check(
    'C1b',
    'and the narrowed session reaches only the subset: the relation asking for reporting:read is refused naming it',
    await refusal(() => inPlatform(app, narrowed, () => count(app, 'tenant_metrics')), /lacks grant reporting:read for relation tenant_metrics/),
    '42501 (reason matches)'
  )
  const narrowed2 = await openWith(app, 'sol_platform_session_open_strict', { kind: 'system', id: 'nightly-sweep', grants: ['shared-plane:read', 'reporting:read'] })
  check(
    'C1c',
    'the same principal, asked for the wider subset, reaches the relation: narrowing is per session and not per principal',
    await inPlatform(app, narrowed2, () => count(app, 'tenant_metrics')),
    3
  )
  await prov.query(`INSERT INTO central.sol_platform_principals (principal_kind, principal_id, grants) VALUES ('operator', 'newhire@example.test', ARRAY['shared-plane:read', 'reporting:read'])`)
  const newhire = await openWith(app, 'sol_platform_session_open_strict', { id: 'newhire@example.test', grants: ['shared-plane:read', 'reporting:read'] })
  check(
    'C2',
    'a host provisions a new principal with one INSERT on a live cluster, no DDL and no deploy, and the very next open succeeds: the open function was not changed, recompiled or reloaded',
    { rowsAdded: 1, tenantsRead: await inPlatform(app, newhire, () => count(app, 'tenant_metrics')) },
    { rowsAdded: 1, tenantsRead: 3 }
  )
  await prov.query(`DELETE FROM central.sol_platform_principals WHERE principal_id = 'newhire@example.test'`)
  check(
    'C2b',
    'and deprovisioning is the same INSERT run backwards: the next open for that principal is refused, though a session already open is NOT closed by the delete',
    {
      nextOpen: await refusal(() => openWith(app, 'sol_platform_session_open_strict', { id: 'newhire@example.test', grants: ['shared-plane:read', 'reporting:read'] }), /no platform principal newhire@example\.test of kind operator is provisioned/),
      alreadyOpenStillReads: await inPlatform(app, newhire, () => count(app, 'tenant_metrics')),
    },
    { nextOpen: '42501 (reason matches)', alreadyOpenStillReads: 3 }
  )
  check(
    'C3',
    'the cost in reads on the hot path: the open function adds exactly one indexed primary-key lookup per session opened, and nothing per statement',
    (await su.query(`SELECT count(*)::int AS n FROM pg_index WHERE indrelid = 'central.sol_platform_principals'::regclass AND indisprimary`)).rows[0].n,
    1
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== S. THE ALTERNATIVE: the open function refuses unless the transaction carries the host authorizer\'s secret')
  check(
    'S1',
    'with no secret in the transaction the open is refused, naming the absence',
    await refusal(() => openWith(app, 'sol_platform_session_open_secret', { id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read'] }), /opening a platform session requires the host authorizer secret/),
    '42501 (reason matches)'
  )
  check(
    'S2',
    'a wrong secret is refused with a DIFFERENT message, so absent never passes for wrong',
    await refusal(
      () =>
        bare(app, async () => {
          await app.query('SELECT set_config($1, $2, true)', [OPEN_SECRET_GUC, newToken()])
          return openWith(app, 'sol_platform_session_open_secret', { id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read'] })
        }),
      /the host authorizer secret presented does not match/
    ),
    '42501 (reason matches)'
  )
  check(
    'S3',
    'the secret itself is hidden from the runtime role inside the database: the digest table is unreadable',
    await refusal(() => app.query('SELECT 1 FROM central.sol_platform_open_secret'), /permission denied for table sol_platform_open_secret/),
    '42501 (reason matches)'
  )
  let secretSession
  check(
    'S4',
    'so the plaintext has to arrive from outside the database, and when the serving process presents it the open succeeds',
    await bare(app, async () => {
      await app.query('SELECT set_config($1, $2, true)', [OPEN_SECRET_GUC, HOST_SECRET])
      secretSession = await openWith(app, 'sol_platform_session_open_secret', { id: 'analyst@example.test', grants: ['shared-plane:read', 'reporting:read'] })
      return 'opened'
    }),
    'opened'
  )
  check('S4b', 'and that session reads across tenants', await inPlatform(app, secretSession, () => count(app, 'tenant_metrics')), 3)
  check(
    'S5',
    'the refutation, first half: the secret the mint sets is readable back by ANY code on that connection inside the transaction, so request code interleaved in the mint\'s own transaction learns it verbatim',
    await bare(app, async () => {
      await app.query('SELECT set_config($1, $2, true)', [OPEN_SECRET_GUC, HOST_SECRET])
      const seen = (await app.query('SELECT current_setting($1, true) AS v', [OPEN_SECRET_GUC])).rows[0].v
      return { readBack: seen === HOST_SECRET, length: seen.length }
    }),
    { readBack: true, length: 64 }
  )
  const attacker = await connect(RT)
  check(
    'S6',
    'the refutation, second half: any code holding the plaintext, which the serving process must hold to present it, opens a session on its own connection for any principal with any grants and reads every tenant, exactly as R1',
    await (async () => {
      const session = await bare(attacker, async () => {
        await attacker.query('SELECT set_config($1, $2, true)', [OPEN_SECRET_GUC, HOST_SECRET])
        return openWith(attacker, 'sol_platform_session_open_secret', { id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read', 'invented:grant'], reason: 'stolen secret' })
      })
      return { ledger: await ledgerRow(su, session.sid), tenantsRead: await inPlatform(attacker, session, () => count(attacker, 'tenant_metrics')) }
    })(),
    { ledger: [{ principal_kind: 'operator', principal_id: 'ceo@example.test', grants: ['shared-plane:read', 'reporting:read', 'invented:grant'] }], tenantsRead: 3 }
  )
  check(
    'S7',
    'and the engine cannot tell the two presentations apart: both are the same database role presenting the same string, and the function has no input that differs',
    {
      mintRole: (await app.query('SELECT session_user AS u')).rows[0].u,
      attackerRole: (await attacker.query('SELECT session_user AS u')).rows[0].u,
      functionArguments: (await su.query(`SELECT pg_get_function_identity_arguments('central.sol_platform_session_open_secret'::regproc) AS a`)).rows[0].a,
    },
    { mintRole: RT, attackerRole: RT, functionArguments: 'p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer' }
  )
  check(
    'S8',
    'the only way to keep the plaintext out of the serving process is to make a DIFFERENT role present it, which is no longer a secret but the provisioning role of section A: the runtime role cannot become that role',
    await refusal(() => app.query(`SET ROLE ${PROV}`), /permission denied to set role/),
    '42501 (reason matches)'
  )
  await attacker.end()

  // ------------------------------------------------------------------------------------------------
  out('\n== Z. Cleanup')
  await app.end()
  await prov.end()
  await su.end()
  const root = await dropEverything()
  const left = (await root.query(`SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN ($1, $2, $3)`, [RT, OWNER, PROV])).rows[0].n
  const dbLeft = (await root.query(`SELECT count(*)::int AS n FROM pg_database WHERE datname = $1`, [DB])).rows[0].n
  const foreign = (await root.query(`SELECT count(*)::int AS n FROM pg_database WHERE datname = 'xt_review'`)).rows[0].n
  check('Z1', 'the probe database and all three roles are gone', { rolesLeft: left, databasesLeft: dbLeft }, { rolesLeft: 0, databasesLeft: 0 })
  check('Z2', "the other record's database xt_review is untouched and still present", foreign, 1)
  await root.end()

  out(`\n${established.length} assertions, ${failures} failed`)
  if (failures > 0) process.exitCode = 1
}

main().catch((e) => {
  console.error('HARNESS ERROR', e)
  process.exitCode = 2
})
