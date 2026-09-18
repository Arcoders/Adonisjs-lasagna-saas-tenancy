// Probe f6: the behaviour-only closing round's findings, adjudicated by running them.
//
// The round raised eleven findings against the clause this pass wrote. Four of them are claims about
// what the engine does and are answered here rather than on the lens's report. The rest are readings of
// the documents and are adjudicated in the record.
//
//   N  the seeding trusts a NAME from configuration while the clause compares session_user, so a host
//      whose application authenticates as something else is seeded wrong, boots clean and fails at its
//      first sweep. And the fix: seed from the session_user the application's own connection reports.
//   P  a newly designated role needs SELECT on the shared plane, so designating one is not "one insert",
//      and its failure carries the SAME sqlstate as the clause's own refusal
//   Q  the clause was written on the READ function only, so the unattributed WRITE path still admits an
//      undesignated connection
//   R  a withdrawal that is a DELETE leaves no answer to "who changed this, and when"; an append-only
//      designation with a withdrawal column answers it and reads the same
//
//   node f6_round_findings.mjs
//
// Isolation: database probe_f9, roles app_rt_f9, app_real_f9, sol_owner_f9, sol_mint_f9, prov_f9.
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_f9'
const CONFIGURED = 'app_rt_f9' // the name in config/database.ts
const ACTUAL = 'app_real_f9' // the role the application actually authenticates as
const OWNER = 'sol_owner_f9'
const PROV = 'prov_f9'
const MINT = 'sol_mint_f9'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const PLATFORM_GUC = 'app.platform_session'
const TENANT_GUC = 'app.backoffice_tenant_id'

let failures = 0
const established = []
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  established.push({ id, claim, ok, actual })
  out(`${ok ? 'ok  ' : 'FAIL'} F6-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
}
async function refusal(fn, reason) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return `${e.code}${reason.test(String(e.message)) ? ' (reason matches)' : ` (other reason: ${e.message})`}`
  }
}
async function sqlstateOf(fn) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return e.code ?? String(e.message)
  }
}
async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
}

async function dropEverything() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of [CONFIGURED, ACTUAL, OWNER, PROV, MINT]) {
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
  for (const r of [CONFIGURED, ACTUAL, MINT]) {
    await root.query(`CREATE ROLE ${r} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  }
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${PROV} LOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    CREATE SCHEMA central AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice, central TO ${CONFIGURED}, ${ACTUAL}, ${PROV}, ${MINT};

    SET ROLE ${OWNER};
    CREATE TABLE backoffice.tenant_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL, value int NOT NULL);
    -- ISO-14's unattributed relation: a null tenant_id is inbound work not yet attributed.
    CREATE TABLE backoffice.inbound (id serial PRIMARY KEY, tenant_id uuid NULL, payload text NOT NULL);
    CREATE TABLE central.sol_platform_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      token_sha256 bytea NOT NULL UNIQUE,
      grants text[] NOT NULL,
      opened_by name NOT NULL DEFAULT session_user,
      expires_at timestamptz NOT NULL
    );
    -- APPEND-ONLY designation: a withdrawal is a row and not a DELETE, so "who changed this" survives.
    CREATE TABLE central.sol_platform_designated_roles (
      role_name name NOT NULL,
      reason text NOT NULL CHECK (reason <> ''),
      designated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      designated_by name NOT NULL DEFAULT session_user,
      withdrawn_at timestamptz NULL,
      withdrawn_by name NULL
    );
    CREATE UNIQUE INDEX sol_designated_live ON central.sol_platform_designated_roles (role_name) WHERE withdrawn_at IS NULL;
    RESET ROLE;

    INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ('${A}', 1), ('${B}', 10);
    INSERT INTO backoffice.inbound (tenant_id, payload) VALUES (NULL, 'unclaimed-1'), (NULL, 'unclaimed-2');
    GRANT SELECT ON backoffice.tenant_metrics TO ${CONFIGURED}, ${ACTUAL};
    GRANT SELECT, INSERT, DELETE ON backoffice.inbound TO ${CONFIGURED}, ${ACTUAL};
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA backoffice TO ${CONFIGURED}, ${ACTUAL}, ${MINT};
    GRANT SELECT, INSERT, UPDATE ON central.sol_platform_designated_roles TO ${PROV};
  `)

  await su.query(`
    SET ROLE ${OWNER};
    CREATE OR REPLACE FUNCTION central.sol_designated() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
      SELECT EXISTS (
        SELECT 1 FROM central.sol_platform_designated_roles d
         WHERE d.role_name = session_user AND d.withdrawn_at IS NULL)
    $fn$;

    CREATE OR REPLACE FUNCTION central.sol_platform_read_allowed(required_grant text, relation text)
    RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE claim text := NULLIF(pg_catalog.current_setting('${PLATFORM_GUC}', true), '');
    BEGIN
      IF claim IS NULL THEN RETURN false; END IF;
      IF NOT central.sol_designated() THEN
        RAISE EXCEPTION 'a cross-tenant read runs on a designated connection, not as % (relation %)', session_user, relation USING ERRCODE = '42501';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM central.sol_platform_sessions s
                      WHERE s.token_sha256 = sha256(convert_to(split_part(claim, '.', 1), 'UTF8'))
                        AND s.expires_at > clock_timestamp()) THEN
        RAISE EXCEPTION 'no platform session holds this claim (relation %)', relation USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END $fn$;

    -- ISO-13's OTHER platform function. Section Q asks what the clause did and did not reach.
    CREATE OR REPLACE FUNCTION central.sol_platform_unattributed_write_allowed(required_grant text, relation text, designated boolean)
    RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE claim text := NULLIF(pg_catalog.current_setting('${PLATFORM_GUC}', true), '');
    BEGIN
      IF claim IS NULL THEN RETURN false; END IF;
      IF designated AND NOT central.sol_designated() THEN
        RAISE EXCEPTION 'an unattributed write runs on a designated connection, not as % (relation %)', session_user, relation USING ERRCODE = '42501';
      END IF;
      RETURN EXISTS (SELECT 1 FROM central.sol_platform_sessions s
                      WHERE s.token_sha256 = sha256(convert_to(split_part(claim, '.', 1), 'UTF8'))
                        AND s.expires_at > clock_timestamp());
    END $fn$;

    CREATE OR REPLACE FUNCTION central.sol_open(p_token text, p_grants text[]) RETURNS void
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
      INSERT INTO central.sol_platform_sessions (token_sha256, grants, expires_at)
      VALUES (sha256(convert_to(p_token, 'UTF8')), p_grants, clock_timestamp() + interval '10 minutes')
    $fn$;
    RESET ROLE;

    ALTER TABLE backoffice.tenant_metrics ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.tenant_metrics FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.tenant_metrics
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY p ON backoffice.tenant_metrics FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('shared-plane:read', 'tenant_metrics')));

    ALTER TABLE backoffice.inbound ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.inbound FORCE ROW LEVEL SECURITY;
  `)
  return su
}

// ISO-13 renders, for an `unattributed` relation, an INSERT and a DELETE policy admitting a null row
// only, beside the SELECT policy every per-tenant shared-plane relation carries. `designated` says
// whether the WRITE function carries the clause the read function got on 2026-09-18.
async function installUnattributedPolicy(su, designated) {
  await su.query(`
    DROP POLICY IF EXISTS u_sel ON backoffice.inbound;
    DROP POLICY IF EXISTS u_del ON backoffice.inbound;
    DROP POLICY IF EXISTS u_ins ON backoffice.inbound;
    CREATE POLICY u_sel ON backoffice.inbound FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('shared-plane:read', 'inbound')));
    CREATE POLICY u_del ON backoffice.inbound FOR DELETE
      USING (tenant_id IS NULL AND (SELECT central.sol_platform_unattributed_write_allowed('shared-plane:write-unattributed', 'inbound', ${designated})));
    CREATE POLICY u_ins ON backoffice.inbound FOR INSERT
      WITH CHECK (tenant_id IS NULL AND (SELECT central.sol_platform_unattributed_write_allowed('shared-plane:write-unattributed', 'inbound', ${designated})));
  `)
}

async function mint(conn, grants) {
  const token = randomBytes(32).toString('hex')
  await conn.query(`SELECT central.sol_open($1, $2)`, [token, grants])
  return token
}

async function inPlatform(conn, token, fn, readOnly = true) {
  await conn.query(`BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED ${readOnly ? 'READ ONLY' : 'READ WRITE'}`)
  try {
    await conn.query(`SELECT set_config($1, $2 || '.1', true)`, [PLATFORM_GUC, token])
    const r = await fn()
    await conn.query('COMMIT')
    return r
  } catch (e) {
    await conn.query('ROLLBACK')
    throw e
  }
}

const tenants = async (conn) =>
  (await conn.query('SELECT DISTINCT tenant_id::text AS t FROM backoffice.tenant_metrics ORDER BY 1')).rows.map((r) => r.t)

async function main() {
  const su = await fixture()
  const prov = await connect(PROV)
  const app = await connect(ACTUAL) // the application, authenticating as the role it really has
  const worker = await connect(MINT)

  out('')
  out('=== N. The seeding trusts a NAME, and the clause compares session_user ===')
  await prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2)`, [
    CONFIGURED, 'seeded from the name the configuration carries',
  ])
  const token = await mint(app, ['shared-plane:read'])
  check('N1', 'the application authenticates as a role the configuration does not name',
    [(await app.query('SELECT session_user AS u')).rows[0].u, CONFIGURED], [ACTUAL, CONFIGURED])
  check('N2', 'so the seeded upgrade is NOT a no-op: every cross-tenant read refuses, on a host that did nothing',
    await refusal(() => inPlatform(app, token, () => tenants(app)), /runs on a designated connection/), '42501 (reason matches)')
  check('N3', 'the tenant path keeps working, so nothing before the first sweep says a word',
    await (async () => {
      await app.query('BEGIN')
      await app.query('SELECT set_config($1,$2,true)', [TENANT_GUC, A])
      const t = await tenants(app)
      await app.query('COMMIT')
      return t
    })(), [A])
  out('    ^ N2 is the round finding, confirmed: the design refuses to trust a connection NAME two')
  out('      bullets away in 11-config-boot.md and this clause trusted one.')
  await prov.query(`UPDATE central.sol_platform_designated_roles SET withdrawn_at = clock_timestamp(), withdrawn_by = session_user WHERE role_name = $1`, [CONFIGURED])
  // The fix: the migration opens the application's own connection and asks the engine who it is.
  // A first version left this connection open and it was terminated by the closing DROP DATABASE
  // ... WITH (FORCE), which emits an unhandled 'error' on the client and takes the process down after
  // every assertion had already passed.
  const probeConn = await connect(ACTUAL)
  const observed = (await probeConn.query('SELECT session_user AS u')).rows[0].u
  await probeConn.end()
  await prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2)`, [
    observed, 'seeded from the session_user the application connection reports, not from a name',
  ])
  check('N4', 'seeded from the OBSERVED session_user, the upgrade is the no-op it was claimed to be',
    await inPlatform(app, token, () => tenants(app)), [A, B])

  out('')
  out('=== P. What designating a NEW role actually costs ===')
  check('P1', 'the worker role is designated by one insert, exactly as the record priced it',
    await (async () => {
      await prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2)`, [MINT, 'the sweep worker'])
      return (await prov.query(`SELECT count(*)::int AS n FROM central.sol_platform_designated_roles WHERE role_name = $1 AND withdrawn_at IS NULL`, [MINT])).rows[0].n
    })(), 1)
  check('P2', 'and its sweep still fails, because being designated is not being GRANTED the plane',
    await sqlstateOf(() => inPlatform(worker, token, () => tenants(worker))), '42501')
  check('P3', 'the two failures are the SAME sqlstate and an operator cannot tell them apart by code alone',
    await (async () => {
      const notDesignated = await sqlstateOf(() => inPlatform(app, token, () => tenants(app)).then(() => {
        throw Object.assign(new Error('x'), { code: 'no-error' })
      }))
      const notGranted = await sqlstateOf(() => inPlatform(worker, token, () => tenants(worker)))
      return [notGranted, notDesignated === 'no-error' ? 'designated reads fine' : notDesignated]
    })(), ['42501', 'designated reads fine'])
  check('P4', 'granting the plane is what completes it, and that is a migration and not an insert',
    await (async () => {
      await su.query(`GRANT SELECT ON backoffice.tenant_metrics TO ${MINT}`)
      return await inPlatform(worker, token, () => tenants(worker))
    })(), [A, B])

  out('')
  out('=== Q. The clause was written on the READ function only. The round said that leaves the ===')
  out('===    unattributed WRITE path open. Half of that is true and the engine refutes the other half ===')
  await installUnattributedPolicy(su, false)
  const wToken = await mint(app, ['shared-plane:read', 'shared-plane:write-unattributed'])
  await prov.query(`UPDATE central.sol_platform_designated_roles SET withdrawn_at = clock_timestamp() WHERE role_name = $1 AND withdrawn_at IS NULL`, [observed])
  check('Q1', 'REFUTED half: the DELETE reaches nothing, because a DELETE ... WHERE must SEE its rows and the read clause already refuses',
    await refusal(() => inPlatform(app, wToken, () => app.query('DELETE FROM backoffice.inbound WHERE tenant_id IS NULL'), false),
      /a cross-tenant read runs on a designated connection/), '42501 (reason matches)')
  check('Q2', 'CONFIRMED half: an INSERT needs no visibility, so an undesignated connection injects unattributed work',
    (await inPlatform(app, wToken, () => app.query(`INSERT INTO backoffice.inbound (tenant_id, payload) VALUES (NULL, 'injected')`), false)).rowCount, 1)
  await installUnattributedPolicy(su, true)
  check('Q3', 'with the clause on the write function too, the same insert is refused and says why',
    await refusal(() => inPlatform(app, wToken, () => app.query(`INSERT INTO backoffice.inbound (tenant_id, payload) VALUES (NULL, 'injected-2')`), false),
      /an unattributed write runs on a designated connection/), '42501 (reason matches)')
  check('Q4', 'and the designated connection still performs it, so the path is narrowed and not removed',
    await (async () => {
      await su.query(`GRANT SELECT, INSERT, DELETE ON backoffice.inbound TO ${MINT}`)
      await prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [MINT, 'the sweep worker'])
      return (await inPlatform(worker, wToken, () => worker.query(`INSERT INTO backoffice.inbound (tenant_id, payload) VALUES (NULL, 'by the worker')`), false)).rowCount
    })(), 1)

  out('')
  out('=== R. A withdrawal that is a row, not a DELETE ===')
  check('R1', 'the history answers who designated a role, who withdrew it and when, after the withdrawal',
    (
      await prov.query(
        `SELECT role_name::text AS r, designated_by::text AS d, (withdrawn_at IS NOT NULL) AS gone
           FROM central.sol_platform_designated_roles ORDER BY designated_at`)
    ).rows.map((x) => `${x.r}/${x.d}/${x.gone}`),
    [`${CONFIGURED}/${PROV}/true`, `${ACTUAL}/${PROV}/true`, `${MINT}/${PROV}/false`])
  check('R2', 'a withdrawn row does not designate, and the partial unique index still admits a re-designation',
    await (async () => {
      await prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2)`, [observed, 're-designated after an incident'])
      const live = (await prov.query(`SELECT count(*)::int AS n FROM central.sol_platform_designated_roles WHERE role_name = $1 AND withdrawn_at IS NULL`, [observed])).rows[0].n
      const rows = (await prov.query(`SELECT count(*)::int AS n FROM central.sol_platform_designated_roles WHERE role_name = $1`, [observed])).rows[0].n
      return [live, rows]
    })(), [1, 2])
  check('R3', 'and two live rows for one role are refused by the index, so the set cannot say two things at once',
    await sqlstateOf(() => prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2)`, [observed, 'again'])), '23505')

  out('')
  out('=== Residue ===')
  for (const c of [prov, app, worker]) await c.end()
  await su.end()
  const root = await dropEverything()
  const mine = (
    await root.query(`SELECT coalesce(array_agg(rolname::text ORDER BY rolname), '{}')::text[] AS r FROM pg_roles WHERE rolname LIKE '%\\_f9'`)
  ).rows[0].r
  check('Z1', 'after cleanup this probe leaves none of its own roles behind', mine, [])
  await root.end()

  out('')
  out(`${established.length} assertions, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('HARNESS FAILURE', e)
  process.exit(2)
})
