// Probe f3: does the engine clause keep the capability decision 8 REQUIRES in a serving process?
//
// The panel's first finding is that decision 10 refuses the mint in the process 08-scope.md's decision 8
// puts it in: "a host entering a tenant from the central domain, a signup flow or a provider webhook,
// does so through a ledgered system session" (08-scope.md:845-846), and SCP-05 names "a provider webhook
// looking a customer up by the provider's id" as a system source (08-scope.md:361-363). Both are HTTP in
// a serving process.
//
// The replacement construct puts the restriction on the READ rather than on the MINT. This probe tests
// the claim that whole recommendation rests on, which f1 and f2 did not measure:
//
//   with the clause installed and the serving role NOT designated,
//     Y  the serving process can still mint, and the mint still leaves its ledger row
//     Y  the serving process can still do the per-tenant work of a webhook
//     Y  the serving process CANNOT do an unattributed fleet read
//     Z  but it CAN iterate tenants one at a time, which is the residue, and each entry is recorded
//
//   node f3_webhook_survives.mjs
//
// Isolation: database probe_f6, roles app_rt_f6, sol_owner_f6, prov_f6, sol_mint_f6. Dropped at the
// start and at the end. It never names probe_f1, probe_f3, probe_f4, probe_f5 or their roles.
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_f6'
const RT = 'app_rt_f6'
const OWNER = 'sol_owner_f6'
const PROV = 'prov_f6'
const MINT = 'sol_mint_f6'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TENANT_GUC = 'app.backoffice_tenant_id'
const PLATFORM_GUC = 'app.platform_session'

let failures = 0
const established = []
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  established.push({ id, claim, ok, actual })
  out(`${ok ? 'ok  ' : 'FAIL'} F3-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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

async function dropEverything() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of [RT, OWNER, PROV, MINT]) {
    await root.query(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP OWNED BY ${r}'; END IF; END $$`
    )
    await root.query(`DROP ROLE IF EXISTS ${r}`)
  }
  return root
}

async function fixture() {
  const root = await dropEverything()
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${PROV} LOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${MINT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    CREATE SCHEMA central AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice, central TO ${RT}, ${PROV}, ${MINT};

    SET ROLE ${OWNER};
    CREATE TABLE backoffice.customers (id serial PRIMARY KEY, tenant_id uuid NOT NULL, provider_ref text NOT NULL);
    CREATE TABLE central.sol_platform_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      token_sha256 bytea NOT NULL UNIQUE,
      principal_kind text NOT NULL, principal_id text NOT NULL,
      grants text[] NOT NULL, reason text NOT NULL,
      opened_by name NOT NULL DEFAULT session_user,
      opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      expires_at timestamptz NOT NULL
    );
    CREATE TABLE central.sol_platform_session_entries (
      session_id uuid NOT NULL REFERENCES central.sol_platform_sessions (id),
      tenant_id uuid NOT NULL,
      entered_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE TABLE central.sol_platform_designated_roles (role_name name PRIMARY KEY, reason text NOT NULL);
    RESET ROLE;

    INSERT INTO backoffice.customers (tenant_id, provider_ref) VALUES ('${A}', 'cus_aaa'), ('${B}', 'cus_bbb');
    GRANT SELECT ON backoffice.customers TO ${RT}, ${MINT};
    GRANT SELECT, INSERT, DELETE ON central.sol_platform_designated_roles TO ${PROV};
  `)

  // The clause, installed from the start. The designated set holds the worker role and NOT the serving
  // role, which is the posture a host reaches after it narrows.
  await su.query(`
    SET ROLE ${OWNER};
    CREATE OR REPLACE FUNCTION central.sol_platform_read_allowed(required_grant text, relation text)
    RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE claim text := NULLIF(pg_catalog.current_setting('${PLATFORM_GUC}', true), ''); s record;
    BEGIN
      IF claim IS NULL THEN RETURN false; END IF;
      IF NOT EXISTS (SELECT 1 FROM central.sol_platform_designated_roles d WHERE d.role_name = session_user) THEN
        RAISE EXCEPTION 'a cross-tenant read runs on a designated connection, not as % (relation %)', session_user, relation USING ERRCODE = '42501';
      END IF;
      SELECT * INTO s FROM central.sol_platform_sessions WHERE token_sha256 = sha256(convert_to(split_part(claim, '.', 1), 'UTF8'));
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no platform session holds this claim (relation %)', relation USING ERRCODE = '42501';
      END IF;
      IF s.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'platform session % expired (relation %)', s.id, relation USING ERRCODE = '42501';
      END IF;
      IF NOT (s.grants @> ARRAY['shared-plane:read', required_grant]) THEN
        RAISE EXCEPTION 'platform session % lacks grant % for relation %', s.id, required_grant, relation USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END $fn$;

    -- The mint. NOT restricted by EXECUTE here: the whole point of the replacement construct is that the
    -- restriction is on the read, so a serving process keeps the capability decision 8 requires.
    CREATE OR REPLACE FUNCTION central.sol_platform_session_open(
      p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer
    ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE sid uuid;
    BEGIN
      INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
      VALUES (sha256(convert_to(p_token, 'UTF8')), p_kind, p_principal, p_grants, p_reason,
              clock_timestamp() + make_interval(secs => p_horizon_ms / 1000.0))
      RETURNING id INTO sid;
      RETURN sid;
    END $fn$;

    -- enterTenant's engine half: the entry row that makes iteration detectable.
    CREATE OR REPLACE FUNCTION central.sol_platform_enter(p_token text, p_tenant uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    BEGIN
      INSERT INTO central.sol_platform_session_entries (session_id, tenant_id)
      SELECT id, p_tenant FROM central.sol_platform_sessions WHERE token_sha256 = sha256(convert_to(p_token, 'UTF8'));
    END $fn$;
    RESET ROLE;

    ALTER TABLE backoffice.customers ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.customers FORCE ROW LEVEL SECURITY;
    CREATE POLICY backoffice_tenant_isolation ON backoffice.customers
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY backoffice_platform_read ON backoffice.customers FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('shared-plane:read', 'customers')));
  `)
  const prov = await connect(PROV)
  await prov.query(`INSERT INTO central.sol_platform_designated_roles VALUES ($1, $2)`, [MINT, 'the sweep worker'])
  await prov.end()
  return su
}

async function mint(conn, grants, principal) {
  const token = newToken()
  const sid = (
    await conn.query(`SELECT central.sol_platform_session_open($1, 'system', $2, $3, 'r', 600000) AS id`, [token, principal, grants])
  ).rows[0].id
  return { token, sid }
}

async function inPlatform(conn, session, fn) {
  await conn.query('BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY')
  try {
    await conn.query(`SELECT set_config($1, $2 || '.' || ((extract(epoch from now()) * 1000000)::bigint)::text, true)`, [
      PLATFORM_GUC, session.token,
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

const refs = async (conn) => (await conn.query('SELECT provider_ref FROM backoffice.customers ORDER BY 1')).rows.map((r) => r.provider_ref)

async function main() {
  const su = await fixture()
  const app = await connect(RT)
  const worker = await connect(MINT)

  out('')
  out('=== Y. The webhook of decision 8, in a serving process, with the clause installed ===')
  const s = await mint(app, ['shared-plane:read', 'tenant:enter'], 'stripe-webhook')
  check('Y1', 'the serving process still MINTS: the clause is on the read, so decision 8 keeps its capability',
    typeof s.sid, 'string')
  check('Y2', 'and the mint still leaves the ledger row stamped with the role that opened it, so the trace survives',
    (await su.query('SELECT principal_id, opened_by::text FROM central.sol_platform_sessions WHERE id = $1', [s.sid])).rows[0],
    { principal_id: 'stripe-webhook', opened_by: RT })
  check('Y3', 'the webhook does its per-tenant work on the serving connection, which is what it is for',
    await inTenant(app, A, () => refs(app)), ['cus_aaa'])
  check('Y4', 'but the UNATTRIBUTED FLEET READ from the serving connection is refused and says why',
    await refusal(() => inPlatform(app, s, () => refs(app)), /runs on a designated connection/), '42501 (reason matches)')
  check('Y5', 'while the designated worker reads the fleet in one statement, which is what a sweep is',
    await inPlatform(worker, s, () => refs(worker)), ['cus_aaa', 'cus_bbb'])

  out('')
  out('=== Z. The residue this construct does NOT close, measured so it is written and not discovered ===')
  await app.query(`SELECT central.sol_platform_enter($1, $2)`, [s.token, A])
  const seenA = await inTenant(app, A, () => refs(app))
  await app.query(`SELECT central.sol_platform_enter($1, $2)`, [s.token, B])
  const seenB = await inTenant(app, B, () => refs(app))
  check('Z1', 'a serving process iterates tenants one at a time and reads them all: this stays open BY DESIGN',
    [...seenA, ...seenB], ['cus_aaa', 'cus_bbb'])
  // The round found this assertion's PROSE overstated, and it was right. Iteration is recorded only for
  // code that chooses to call the enter function, which is what this probe does. An attacker sets the
  // tenant GUC directly and is recorded by nothing, which f4's G5 and G6 measure on the same cluster.
  check('Z2', 'iteration through the ENTER function is recorded, one row per tenant; setting the GUC directly is not, see f4 G6',
    (await su.query('SELECT tenant_id::text AS t FROM central.sol_platform_session_entries WHERE session_id = $1 ORDER BY 1', [s.sid])).rows.map((r) => r.t),
    [A, B])
  out('    ^ Y4 against Z1 is the whole honest size of the construct: it closes the one-statement fleet')
  out('      read that writes nothing, and it does not close attributed iteration, because decision 8')
  out('      requires exactly that capability in exactly that process.')

  out('')
  out('=== Residue ===')
  for (const c of [app, worker]) await c.end()
  await su.end()
  const root = await dropEverything()
  const mine = (
    await root.query(`SELECT coalesce(array_agg(rolname::text ORDER BY rolname), '{}')::text[] AS r FROM pg_roles WHERE rolname LIKE '%\\_f6'`)
  ).rows[0].r
  check('R1', 'after cleanup this probe leaves none of its own roles behind', mine, [])
  await root.end()

  out('')
  out(`${established.length} assertions, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('HARNESS FAILURE', e)
  process.exit(2)
})
