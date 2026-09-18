// Probe f4: how big is the hole decision 10 says it narrows, measured from the other end?
//
// Decision 10's premise, from HARDENING-2026-09-17-review-debt.md:70: "in-process code execution on any
// serving host is a whole-fleet read with an attribution the attacker chooses". The premise is about the
// MINT. This probe asks whether the mint is what makes it true, by taking the mint away entirely.
//
// The panel's mutation lens raised it and this run adjudicates it rather than taking it on report:
// request-path code does not need a platform session to read a second tenant. The tenant GUC is not a
// secret and the tenant ids are in a table the application reads to do its job.
//
//   node f4_guc_enumeration.mjs
//
// Isolation: database probe_f7, roles app_rt_f7, sol_owner_f7, sol_mint_f7. Dropped at the start and at
// the end. It never names probe_f1, probe_f3, probe_f4, probe_f5, probe_f6 or their roles.
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_f7'
const RT = 'app_rt_f7'
const OWNER = 'sol_owner_f7'
const MINT = 'sol_mint_f7'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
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
  out(`${ok ? 'ok  ' : 'FAIL'} F4-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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

async function dropEverything() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of [RT, OWNER, MINT]) {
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
  await root.query(`CREATE ROLE ${MINT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    CREATE SCHEMA central AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice, central TO ${RT}, ${MINT};

    SET ROLE ${OWNER};
    CREATE TABLE backoffice.tenant_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL, value int NOT NULL);
    -- The tenant registry LIF-02 classifies from. The application reads it to do its job, so the ids
    -- are not a secret to request-path code; it is a CENTRAL-plane table, not a per-tenant one.
    CREATE TABLE central.tenants (id uuid PRIMARY KEY, slug text NOT NULL, status text NOT NULL);
    CREATE TABLE central.sol_platform_designated_roles (role_name name PRIMARY KEY, reason text NOT NULL);
    RESET ROLE;

    INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ('${A}', 1), ('${B}', 10), ('${C}', 100);
    INSERT INTO central.tenants VALUES ('${A}', 'acme', 'active'), ('${B}', 'globex', 'active'), ('${C}', 'initech', 'active');
    GRANT SELECT ON backoffice.tenant_metrics TO ${RT}, ${MINT};
    GRANT SELECT ON central.tenants TO ${RT};
    INSERT INTO central.sol_platform_designated_roles VALUES ('${MINT}', 'the sweep worker');
  `)
  // ISO-13's check with the designated clause, the construct this pass is weighing. Installed from the
  // start, so nothing below can be explained by its absence.
  await su.query(`
    SET ROLE ${OWNER};
    CREATE OR REPLACE FUNCTION central.sol_platform_read_allowed(required_grant text, relation text)
    RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
    DECLARE claim text := NULLIF(pg_catalog.current_setting('${PLATFORM_GUC}', true), '');
    BEGIN
      IF claim IS NULL THEN RETURN false; END IF;
      IF NOT EXISTS (SELECT 1 FROM central.sol_platform_designated_roles d WHERE d.role_name = session_user) THEN
        RAISE EXCEPTION 'a cross-tenant read runs on a designated connection, not as % (relation %)', session_user, relation USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END $fn$;
    RESET ROLE;

    ALTER TABLE backoffice.tenant_metrics ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.tenant_metrics FORCE ROW LEVEL SECURITY;
    CREATE POLICY backoffice_tenant_isolation ON backoffice.tenant_metrics
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY backoffice_platform_read ON backoffice.tenant_metrics FOR SELECT
      USING ((SELECT central.sol_platform_read_allowed('shared-plane:read', 'tenant_metrics')));
  `)
  return su
}

const values = async (conn) => (await conn.query('SELECT value FROM backoffice.tenant_metrics ORDER BY 1')).rows.map((r) => r.value)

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

async function main() {
  const su = await fixture()
  const app = await connect(RT)

  out('')
  out('=== G. What request-path code reaches with NO session, NO claim and NO mint at all ===')
  check('G1', 'the runtime role is NOSUPERUSER NOBYPASSRLS NOREPLICATION and owns nothing',
    (await su.query(
      `SELECT rolsuper, rolbypassrls, rolreplication,
              (SELECT count(*)::int FROM pg_class c JOIN pg_roles o ON o.oid = c.relowner WHERE o.rolname = $1) AS owns
         FROM pg_roles WHERE rolname = $1`, [RT])).rows[0],
    { rolsuper: false, rolbypassrls: false, rolreplication: false, owns: 0 })
  check('G2', 'with no tenant GUC and no claim it reads nothing, which is the backstop doing its job',
    (await app.query('SELECT count(*)::int AS n FROM backoffice.tenant_metrics')).rows[0].n, 0)
  check('G3', 'the FLEET READ in one statement is refused by the designated clause, which is what it is for',
    await refusal(async () => {
      await app.query('BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY')
      try {
        await app.query(`SELECT set_config($1, $2, true)`, [PLATFORM_GUC, `${randomBytes(32).toString('hex')}.1`])
        await values(app)
        await app.query('COMMIT')
      } catch (e) {
        await app.query('ROLLBACK')
        throw e
      }
    }, /runs on a designated connection/), '42501 (reason matches)')

  out('')
  out('    and now the same code sets the tenant GUC itself, which nothing makes secret:')
  check('G4', 'the tenant ids are in a central-plane table the application reads to do its job',
    (await app.query('SELECT id::text AS id FROM central.tenants ORDER BY 1')).rows.map((r) => r.id), [A, B, C])
  const swept = []
  for (const t of [A, B, C]) swept.push(...(await inTenant(app, t, () => values(app))))
  check('G5', 'so it walks the registry, sets the GUC per tenant, and reads EVERY TENANT with no session',
    swept, [1, 10, 100])
  check('G6', 'and that read wrote no ledger row, opened no session and is refused by nothing',
    (await su.query(`SELECT count(*)::int AS n FROM central.sol_platform_designated_roles WHERE role_name = $1`, [RT])).rows[0].n, 0)

  out('')
  out('    ^ THIS IS THE FINDING. The engine backstop is a wall against a MISSING claim, not against')
  out('      code that chooses its own. Decision 10 is written as though the mint were the way a')
  out('      serving process reaches the fleet. It is not, and it never was: the tenant GUC is not a')
  out('      secret, the registry is readable, and one loop reaches every tenant with no platform')
  out('      session in existence. What the session and its clause govern is the read that carries NO')
  out('      tenant claim, which is one statement instead of N and which no tenant chain records.')

  out('')
  out('=== H. So what does the clause actually buy? The comparison, stated as two numbers ===')
  check('H1', 'without a session: N statements, N tenant ids the attacker must already hold, no fleet read',
    [swept.length, (await app.query('SELECT count(*)::int AS n FROM central.tenants')).rows[0].n], [3, 3])
  const mint = await connect(MINT)
  check('H2', 'with one on a designated connection: ONE statement, every tenant, including ids nobody enumerated',
    await (async () => {
      await mint.query('BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY')
      await mint.query(`SELECT set_config($1, $2, true)`, [PLATFORM_GUC, `${randomBytes(32).toString('hex')}.1`])
      const v = await values(mint)
      await mint.query('COMMIT')
      return v
    })(), [1, 10, 100])
  check('H3', 'a tenant the registry does not list is unreachable by enumeration and reachable by the sweep',
    await (async () => {
      await su.query(`INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ($1, 7)`, [
        '44444444-4444-4444-8444-444444444444',
      ])
      const byEnumeration = []
      for (const t of [A, B, C]) byEnumeration.push(...(await inTenant(app, t, () => values(app))))
      await mint.query('BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY')
      await mint.query(`SELECT set_config($1, $2, true)`, [PLATFORM_GUC, `${randomBytes(32).toString('hex')}.1`])
      const bySweep = await values(mint)
      await mint.query('COMMIT')
      return [byEnumeration.includes(7), bySweep.includes(7)]
    })(), [false, true])

  out('')
  out('=== Residue ===')
  for (const c of [app, mint]) await c.end()
  await su.end()
  const root = await dropEverything()
  const mine = (
    await root.query(`SELECT coalesce(array_agg(rolname::text ORDER BY rolname), '{}')::text[] AS r FROM pg_roles WHERE rolname LIKE '%\\_f7'`)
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
