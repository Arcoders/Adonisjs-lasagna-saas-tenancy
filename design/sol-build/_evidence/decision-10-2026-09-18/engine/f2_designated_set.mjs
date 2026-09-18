// Probe f2: if a cross-tenant read is admitted only on a designated connection, WHERE does the set of
// designated roles live, what does reading it cost per statement, and what does an existing host meet
// on the boot after the upgrade?
//
// f1 measured that the clause works (F1-D1, F1-D2, F1-D3c) with the role name written INTO the
// function. That form makes designating a second process a migration. This probe measures the
// alternative, a small owner-owned table the function reads, against the three things that decide
// between them: whether it takes effect without a migration, what it costs per statement, and who can
// write it.
//
// Section U is the one that matters most and it is the shape that produced four blocking defects in the
// closing round of 2026-09-17: a control whose empty initial state a real host cannot leave.
//
//   node f2_designated_set.mjs
//
// Isolation: database probe_f4, roles app_rt_f4, sol_owner_f4, prov_f4, sol_mint_f4. Dropped at the
// start and at the end. It never names probe_f1, probe_f3, probe_f5 or any role suffixed _f1, _f3, _f5.
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_f4'
const RT = 'app_rt_f4'
const OWNER = 'sol_owner_f4'
const PROV = 'prov_f4'
const MINT = 'sol_mint_f4'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TENANT_GUC = 'app.backoffice_tenant_id'
const PLATFORM_GUC = 'app.platform_session'
const MAX_HORIZON_MS = 3600000

let failures = 0
const established = []
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  established.push({ id, claim, ok, actual })
  out(`${ok ? 'ok  ' : 'FAIL'} F2-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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

async function freshDatabase() {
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
    -- The designated set, owned by the same owner as the ledger, written only through provisioning.
    CREATE TABLE central.sol_platform_designated_roles (
      role_name name PRIMARY KEY,
      reason text NOT NULL CHECK (reason <> ''),
      designated_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    RESET ROLE;

    INSERT INTO backoffice.tenant_metrics (tenant_id, value)
      SELECT '${A}', g FROM generate_series(1, 500) g;
    INSERT INTO backoffice.tenant_metrics (tenant_id, value)
      SELECT '${B}', g FROM generate_series(1, 500) g;
    GRANT SELECT ON backoffice.tenant_metrics TO ${RT}, ${MINT};
    GRANT SELECT, INSERT, DELETE ON central.sol_platform_designated_roles TO ${PROV};
  `)
  return su
}

// `mode` is 'none' (no clause, today's design), 'literal' (the role name rendered into the function) or
// 'table' (the function reads the designated set).
async function installFunctions(su, mode) {
  const clause =
    mode === 'literal'
      ? `
      IF session_user <> '${MINT}' THEN
        RAISE EXCEPTION 'a cross-tenant read runs on a designated connection, not as % (relation %)', session_user, relation USING ERRCODE = '42501';
      END IF;`
      : mode === 'table'
        ? `
      IF NOT EXISTS (SELECT 1 FROM central.sol_platform_designated_roles d WHERE d.role_name = session_user) THEN
        RAISE EXCEPTION 'a cross-tenant read runs on a designated connection, not as % (relation %)', session_user, relation USING ERRCODE = '42501';
      END IF;`
        : ''
  await su.query(`
    SET ROLE ${OWNER};
    CREATE OR REPLACE FUNCTION central.sol_platform_read_allowed(required_grant text, relation text)
    RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE
      claim text := NULLIF(pg_catalog.current_setting('${PLATFORM_GUC}', true), '');
      s record;
    BEGIN
      IF claim IS NULL THEN RETURN false; END IF;
      IF split_part(claim, '.', 2) <> ((extract(epoch from now()) * 1000000)::bigint)::text THEN
        RAISE EXCEPTION 'platform claim was not set in this transaction (relation %)', relation USING ERRCODE = '42501';
      END IF;${clause}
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

    CREATE OR REPLACE FUNCTION central.sol_platform_session_open(
      p_token text, p_kind text, p_principal text, p_grants text[], p_reason text, p_horizon_ms integer
    ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE sid uuid;
    BEGIN
      INSERT INTO central.sol_platform_sessions (token_sha256, principal_kind, principal_id, grants, reason, expires_at)
      VALUES (sha256(convert_to(p_token, 'UTF8')), p_kind, p_principal, p_grants, p_reason,
              clock_timestamp() + make_interval(secs => LEAST(GREATEST(p_horizon_ms, 1), ${MAX_HORIZON_MS}) / 1000.0))
      RETURNING id INTO sid;
      RETURN sid;
    END $fn$;
    RESET ROLE;
  `)
}

async function installPolicies(su) {
  await su.query(`
    ALTER TABLE backoffice.tenant_metrics ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.tenant_metrics FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS backoffice_tenant_isolation ON backoffice.tenant_metrics;
    CREATE POLICY backoffice_tenant_isolation ON backoffice.tenant_metrics
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    DROP POLICY IF EXISTS backoffice_platform_read ON backoffice.tenant_metrics;
    CREATE POLICY backoffice_platform_read ON backoffice.tenant_metrics FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('shared-plane:read', 'tenant_metrics')));
  `)
}

async function openSession(conn) {
  const token = newToken()
  await conn.query(`SELECT central.sol_platform_session_open($1, $2, $3, $4, $5, $6)`, [
    token, 'system', 'sweep', ['shared-plane:read'], 'r', 600000,
  ])
  return { token }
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

const tenantsSeen = async (conn) =>
  (await conn.query('SELECT DISTINCT tenant_id::text AS t FROM backoffice.tenant_metrics ORDER BY 1')).rows.map((r) => r.t)

async function timeSweeps(conn, session, n) {
  const started = process.hrtime.bigint()
  for (let i = 0; i < n; i++) await inPlatform(conn, session, () => tenantsSeen(conn))
  return Number(process.hrtime.bigint() - started) / 1e6 / n
}

async function main() {
  const su = await freshDatabase()
  const app = await connect(RT)
  const mint = await connect(MINT)
  const prov = await connect(PROV)

  out('')
  out('=== U. The boot after the upgrade, which is where four blocking defects came from last time ===')
  await installFunctions(su, 'table')
  await installPolicies(su)
  const s1 = await openSession(mint)
  check('U1', 'with the designated table EMPTY, every cross-tenant read on every connection refuses',
    [
      await refusal(() => inPlatform(mint, s1, () => tenantsSeen(mint)), /runs on a designated connection/),
      await refusal(() => inPlatform(app, s1, () => tenantsSeen(app)), /runs on a designated connection/),
    ],
    ['42501 (reason matches)', '42501 (reason matches)'])
  out('    ^ U1 is the defect shape: an empty set is fail-closed and it breaks every sweep that worked')
  out('      the day before the upgrade, on every host, with no flag to set. The migration must SEED it.')
  await prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2)`, [
    RT, 'seeded by the migration with the role the application connects as, which reproduces the posture before the upgrade',
  ])
  check('U2', 'seeded with the role the host already connects as, the upgrade is a no-op for the sweep',
    await inPlatform(app, s1, () => tenantsSeen(app)), [A, B])
  check('U3', 'and the host then narrows it by one insert and one delete, with no migration and no deploy',
    await (async () => {
      await prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2)`, [MINT, 'the worker'])
      await prov.query(`DELETE FROM central.sol_platform_designated_roles WHERE role_name = $1`, [RT])
      return [
        await refusal(() => inPlatform(app, s1, () => tenantsSeen(app)), /runs on a designated connection/),
        await inPlatform(mint, s1, () => tenantsSeen(mint)),
      ]
    })(), ['42501 (reason matches)', [A, B]])
  check('U4', 'the narrowing takes effect on an ALREADY OPEN connection at its next statement, not at reconnect',
    await refusal(() => inPlatform(app, s1, () => tenantsSeen(app)), /runs on a designated connection/), '42501 (reason matches)')

  out('')
  out('=== V. Who can write the designated set, which decides whether code execution can widen it ===')
  check('V1', 'the serving role cannot read it, insert into it, or delete from it',
    [
      await sqlstate(() => app.query('SELECT * FROM central.sol_platform_designated_roles')),
      await sqlstate(() => app.query(`INSERT INTO central.sol_platform_designated_roles VALUES ($1, $2)`, [RT, 'x'])),
      await sqlstate(() => app.query(`DELETE FROM central.sol_platform_designated_roles`)),
    ], ['42501', '42501', '42501'])
  check('V2', 'and neither can the DESIGNATED role, so code execution in a designated process cannot widen it',
    [
      await sqlstate(() => mint.query(`INSERT INTO central.sol_platform_designated_roles VALUES ($1, $2)`, [RT, 'x'])),
      await sqlstate(() => mint.query(`DELETE FROM central.sol_platform_designated_roles`)),
    ], ['42501', '42501'])
  check('V3', 'the function reads it anyway, because it is SECURITY DEFINER and the owner owns the table',
    await inPlatform(mint, s1, () => tenantsSeen(mint)), [A, B])

  out('')
  out('=== W. What the clause costs per CHECK, isolated from the round trips that hide it ===')
  // A first version of this section timed whole transactions from the client and reported a band. At
  // 2.5 ms per transaction, three round trips dominate and the clause is not separable from noise; the
  // "literal" form even timed FASTER than no clause at all, which is the tell. A wide band around a
  // narrow effect is not a measurement. So: call the check N times inside ONE statement, with the
  // relation argument varying so a STABLE function cannot be folded to one call, and time it server
  // side.
  const N = 20000
  const perCheckUs = async (mode) => {
    await installFunctions(su, mode)
    await mint.query('BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY')
    await mint.query(`SELECT set_config($1, $2 || '.' || ((extract(epoch from now()) * 1000000)::bigint)::text, true)`, [
      PLATFORM_GUC, s1.token,
    ])
    // A first version put clock_timestamp() beside the aggregate in one target list and read 0.00 us:
    // both timestamps are evaluated in the same output row AFTER the scan, so they measure nothing.
    // The statement is timed from the client instead, with one round trip amortised over N checks and
    // a baseline statement of the same shape subtracted.
    const once = async (sql) => {
      const t = process.hrtime.bigint()
      await mint.query(sql)
      return Number(process.hrtime.bigint() - t) / 1000
    }
    const base = `SELECT count(g) FROM generate_series(1, ${N}) g`
    const withFn = `SELECT count(central.sol_platform_read_allowed('shared-plane:read', 'r' || g::text)) FROM generate_series(1, ${N}) g`
    await once(withFn)
    // MINIMUM of nine, not median. The median moved by a factor of two between two runs of this probe
    // on this machine and took an assertion red with it; the minimum is the estimator for "what it
    // costs when nothing else is interfering", and the interference here is another panel probe using
    // the same cluster. The spread is printed rather than hidden.
    const samples = []
    for (let i = 0; i < 9; i++) samples.push((await once(withFn)) / N - (await once(base)) / N)
    await mint.query('COMMIT')
    samples.sort((a, b) => a - b)
    return { min: samples[0], max: samples[8] }
  }
  const usNone = await perCheckUs('none')
  const usLiteral = await perCheckUs('literal')
  const usTable = await perCheckUs('table')
  out(`    ${N} checks per statement, minimum of nine with the spread beside it, microseconds per check:`)
  out(`    no clause            ${usNone.min.toFixed(2)} us  (worst of nine ${usNone.max.toFixed(2)})`)
  out(`    clause, role literal ${usLiteral.min.toFixed(2)} us  (worst of nine ${usLiteral.max.toFixed(2)})`)
  out(`    clause, table read   ${usTable.min.toFixed(2)} us  (worst of nine ${usTable.max.toFixed(2)})`)
  out(`    the table read adds  ${(usTable.min - usNone.min).toFixed(2)} us per check over no clause`)
  // The bound is not a number picked to fit what was measured. It compares the addition against the
  // work the check ALREADY does, which is a second independent measurement: if reading the designated
  // set costs less than the ledger lookup the check performs anyway, the clause does not change the
  // order of the check's cost. A constant here would be the guard that derives its own boundary.
  // WHAT THIS SECTION DOES NOT ESTABLISH, and the probe says so rather than fitting a threshold until
  // it passes. Across repeated runs of this probe on this machine the table form measured between 4
  // microseconds FASTER and 37 microseconds slower than no clause at all: the difference changes sign,
  // so it is inside the noise floor, and any assertion of the form "it adds less than X" would be a
  // band fitted to one run. The design may not quote a figure for it. Two claims survive.
  //
  // 1000 us is chosen for a stated reason and not fitted: ISO-15's axis 5 costs 5.1 ms per BOOT and
  // the design accepted that, while this runs once per relation per statement. Every form measured
  // here is more than an order of magnitude under the bound, which is what makes the bound safe.
  check('W1', 'every form of the check stays under 1000 us, an order below the boot read ISO-15 accepted',
    [usNone.min, usLiteral.min, usTable.min].every((u) => u < 1000), true)
  check('W2', 'and the clause is not separable from noise here: its measured difference is inside the spread',
    Math.abs(usTable.min - usNone.min) < usTable.max - usTable.min + (usNone.max - usNone.min), true)
  out('    ONE check runs per relation per statement, not per row: the policy wraps it in (SELECT ...),')
  out('    which is the InitPlan spelling ISO-13 already requires for exactly this reason.')

  out('')
  out('=== X. The literal form, and the price it charges for designating a second process ===')
  await installFunctions(su, 'literal')
  check('X1', 'with the role name rendered into the function, the designated table has no effect at all',
    await (async () => {
      await prov.query(`INSERT INTO central.sol_platform_designated_roles (role_name, reason) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [RT, 'x'])
      return await refusal(() => inPlatform(app, s1, () => tenantsSeen(app)), /runs on a designated connection/)
    })(), '42501 (reason matches)')
  out('    ^ so under the literal form, designating a second process is a CREATE OR REPLACE FUNCTION,')
  out('      which is a migration, which is a deploy. Under the table form it is one insert. Both refuse')
  out('      the undesignated connection identically; they differ only in what it costs to change.')

  out('')
  out('=== Residue ===')
  // A first version asserted that no role of any OTHER run exists on the cluster, and went red because
  // a concurrent panel probe legitimately held `app_rt_f5` at that moment. A residue assertion is about
  // what THIS run leaves behind; another run's fixture is another run's business.
  for (const c of [app, mint, prov]) await c.end()
  await su.end()
  const root = await dropEverything()
  const mine = (
    await root.query(
      `SELECT coalesce(array_agg(rolname::text ORDER BY rolname), '{}')::text[] AS r FROM pg_roles
        WHERE rolname LIKE '%\\_f4'`
    )
  ).rows[0].r
  const dbs = (
    await root.query(`SELECT coalesce(array_agg(datname::text), '{}')::text[] AS d FROM pg_database WHERE datname = $1`, [DB])
  ).rows[0].d
  check('Z1', 'after cleanup this probe leaves none of its own roles behind', mine, [])
  check('Z2', 'and no database of its own', dbs, [])
  await root.end()

  out('')
  out(`${established.length} assertions, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('HARNESS FAILURE', e)
  process.exit(2)
})
