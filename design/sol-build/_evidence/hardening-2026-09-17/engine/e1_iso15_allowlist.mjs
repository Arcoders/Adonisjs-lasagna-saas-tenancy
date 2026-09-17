// Probe e1: is ISO-15's DENYLIST of privileged attributes and predefined roles detectably weaker
// than an ALLOWLIST of permitted ones, and can a boot read notice that PostgreSQL's own vocabulary
// grew?
//
// Harness copied from design/sol-build/_evidence/review-2026-09-16/engine/rls-platform-read.mjs:
// check(id, claim, actual, expected), sqlstate(fn), refusal(fn, reason), one printed line per
// assertion, non-zero exit if any claim did not hold. A refusal is compared by MESSAGE as well as
// SQLSTATE, so no refusal passes for another refusal's reason.
//
//   node e1_iso15_allowlist.mjs        (PGPORT defaults to 55497)
//
// Isolation: database probe_e1 and roles suffixed _e1, dropped at the start and at the end. It never
// touches xt_review, app_rt, sol_owner or k_bypass.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_e1'
const RT = 'app_rt_e1'
const OWNER = 'owner_e1'
const FUTURE = 'future_priv_e1'
const PRIVOWNER = 'priv_owner_e1'
const ROLES = [RT, OWNER, FUTURE, PRIVOWNER]
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TENANT_GUC = 'app.backoffice_tenant_id'

let failures = 0
const established = []
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  established.push({ id, ok, claim })
  out(`${ok ? 'ok  ' : 'FAIL'} ${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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

// ---------------------------------------------------------------------------------------------------
// The reads, verbatim, so a design document can copy them
// ---------------------------------------------------------------------------------------------------

// R1. The column set of a role-attribute catalog, so a boot can compare it against a recorded set
// and refuse a column it has never adjudicated.
const SQL_COLUMN_SET = `SELECT a.attname::text AS column_name, t.typname::text AS type_name
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
WHERE a.attrelid = $1::pg_catalog.regclass
  AND a.attnum > 0
  AND NOT a.attisdropped
ORDER BY a.attname`

// R2. Every role the runtime role is a member of, transitively, whether or not the membership
// inherits and whether or not it can only be reached by SET ROLE. 'MEMBER' is the widest of the
// three: it holds for a grant made WITH INHERIT FALSE and for one made WITH SET FALSE.
const SQL_MEMBERSHIP_ALLOWLIST = `SELECT r.rolname::text AS role_name,
       pg_catalog.pg_has_role(current_user, r.oid, 'USAGE') AS inherits_now,
       pg_catalog.pg_has_role(current_user, r.oid, 'SET') AS can_set_role,
       r.rolsuper, r.rolbypassrls, r.rolreplication
FROM pg_catalog.pg_roles r
WHERE r.rolname <> current_user
  AND pg_catalog.pg_has_role(current_user, r.oid, 'MEMBER')
ORDER BY 1`

// R3. Every function the runtime role may execute that PUBLIC may not: a non-default EXECUTE grant,
// with no role membership anywhere.
const SQL_NONDEFAULT_EXECUTE = `SELECT p.oid::pg_catalog.regprocedure::text AS signature,
       n.nspname::text AS schema_name,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner_name
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE pg_catalog.has_function_privilege(current_user, p.oid, 'EXECUTE')
  AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
ORDER BY 1`

// R4. Every SECURITY DEFINER function the runtime role may execute, in any schema, with its owner
// and that owner's privileged attributes, so a boot compares the set against a recorded allowlist.
const SQL_DEFINER_ALLOWLIST = `SELECT p.oid::pg_catalog.regprocedure::text AS signature,
       n.nspname::text AS schema_name,
       o.rolname::text AS owner_name,
       o.rolsuper AS owner_is_superuser,
       o.rolbypassrls AS owner_bypasses_rls,
       pg_catalog.pg_has_role(current_user, p.proowner, 'MEMBER') AS runtime_is_member_of_owner
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
JOIN pg_catalog.pg_roles o ON o.oid = p.proowner
WHERE p.prosecdef
  AND pg_catalog.has_function_privilege(current_user, p.oid, 'EXECUTE')
  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
ORDER BY 1`

// R5. Role-level GUC defaults. pg_roles.rolconfig carries only the database-independent settings
// (pg_roles joins pg_db_role_setting on setdatabase = 0), so the per-database ones need their own
// read.
const SQL_ROLCONFIG = `SELECT r.rolconfig FROM pg_catalog.pg_roles r WHERE r.rolname = current_user`
const SQL_ROLE_SETTINGS_ALL = `SELECT COALESCE(d.datname, '(all databases)') AS scope, s.setconfig
FROM pg_catalog.pg_db_role_setting s
LEFT JOIN pg_catalog.pg_database d ON d.oid = s.setdatabase
WHERE s.setrole = (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user)
ORDER BY 1`

// ISO-15's boot read as 06-isolation.md:1925-1942 states it and as the review's engine evidence ran
// it (rls-platform-read.mjs, the ownerProbe of section K), with this probe's schemas and relations.
const R_RELATIONS = ['backoffice.tenant_metrics', 'backoffice.secret_table', 'central.sol_platform_sessions']
const LEDGER = ['central.sol_platform_sessions']
const SQL_ISO15_DENYLIST = `SELECT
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
FROM pg_roles r WHERE r.rolname = current_user`

const CLEAN = {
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

const iso15 = async (conn) => (await conn.query(SQL_ISO15_DENYLIST, [R_RELATIONS, ['backoffice', 'central'], LEDGER])).rows[0]
const membership = async (conn) => (await conn.query(SQL_MEMBERSHIP_ALLOWLIST)).rows
const columnSet = async (conn, rel) => (await conn.query(SQL_COLUMN_SET, [rel])).rows

// ---------------------------------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------------------------------

async function dropEverything(root) {
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of ROLES) {
    await root.query(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN
      EXECUTE 'DROP OWNED BY ${r} CASCADE'; END IF; END $$`)
    await root.query(`DROP ROLE IF EXISTS ${r}`)
  }
}

async function freshDatabase() {
  const root = await connect('postgres', 'postgres')
  await dropEverything(root)
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`)
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${PRIVOWNER} NOLOGIN NOSUPERUSER BYPASSRLS`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    CREATE SCHEMA central AUTHORIZATION ${OWNER};
    -- A schema outside the two ISO-06 reads, which ISO-15's own "why this is honestly weak" names.
    CREATE SCHEMA hostile_e1 AUTHORIZATION ${PRIVOWNER};
    GRANT USAGE ON SCHEMA backoffice, central TO ${RT};
    GRANT USAGE ON SCHEMA hostile_e1 TO ${RT};
    GRANT USAGE ON SCHEMA backoffice TO ${PRIVOWNER};

    SET ROLE ${OWNER};
    CREATE TABLE backoffice.tenant_metrics (id serial PRIMARY KEY, tenant_id uuid NOT NULL, value int NOT NULL);
    -- A table the runtime role holds no privilege on at all: the capability a future predefined role
    -- will carry.
    CREATE TABLE backoffice.secret_table (id serial PRIMARY KEY, secret text NOT NULL);
    CREATE TABLE central.sol_platform_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_sha256 bytea NOT NULL);
    RESET ROLE;

    INSERT INTO backoffice.tenant_metrics (tenant_id, value) VALUES ('${A}', 1), ('${A}', 2), ('${B}', 10);
    INSERT INTO backoffice.secret_table (secret) VALUES ('one'), ('two');

    ALTER TABLE backoffice.tenant_metrics ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.tenant_metrics FORCE ROW LEVEL SECURITY;
    CREATE POLICY backoffice_tenant_isolation ON backoffice.tenant_metrics
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));

    GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.tenant_metrics TO ${RT};
    GRANT SELECT ON backoffice.tenant_metrics TO ${PRIVOWNER};
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA backoffice TO ${RT};
  `)
  return su
}

const countRows = async (conn, rel) => Number((await conn.query(`SELECT count(*)::int AS n FROM ${rel}`)).rows[0].n)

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

// ---------------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------------

async function main() {
  const su = await freshDatabase()
  let app = await connect(RT)
  const version = (await su.query('SHOW server_version')).rows[0].server_version
  out(`PostgreSQL ${version}, runtime role ${RT}, owner ${OWNER}, privileged owner ${PRIVOWNER}, database ${DB}`)

  check(
    'E1-0',
    'the runtime role is neither superuser nor BYPASSRLS nor REPLICATION, and the tenant policy holds: a sweep with no claim reads zero of three rows',
    {
      role: (await su.query(`SELECT rolsuper, rolbypassrls, rolreplication FROM pg_roles WHERE rolname = $1`, [RT])).rows[0],
      sweep: await bare(app, () => countRows(app, 'backoffice.tenant_metrics')),
      asSuperuser: await countRows(su, 'backoffice.tenant_metrics'),
      secretTable: await refusal(() => app.query('SELECT 1 FROM backoffice.secret_table'), /permission denied/),
    },
    {
      role: { rolsuper: false, rolbypassrls: false, rolreplication: false },
      sweep: 0,
      asSuperuser: 3,
      secretTable: '42501 (reason matches)',
    }
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== 1. The role-attribute vocabulary, and whether a boot can notice that it grew')
  const authidCols = await columnSet(app, 'pg_catalog.pg_authid')
  const rolesCols = await columnSet(app, 'pg_catalog.pg_roles')
  const RECORDED_AUTHID = [
    'oid', 'rolbypassrls', 'rolcanlogin', 'rolconnlimit', 'rolcreatedb', 'rolcreaterole', 'rolinherit',
    'rolname', 'rolpassword', 'rolreplication', 'rolsuper', 'rolvaliduntil',
  ]
  const RECORDED_ROLES = [
    'oid', 'rolbypassrls', 'rolcanlogin', 'rolconfig', 'rolconnlimit', 'rolcreatedb', 'rolcreaterole',
    'rolinherit', 'rolname', 'rolpassword', 'rolreplication', 'rolsuper', 'rolvaliduntil',
  ]
  check('E1-1a', `the columns pg_catalog.pg_authid declares on PostgreSQL ${version}`, authidCols.map((r) => r.column_name), RECORDED_AUTHID)
  check('E1-1b', `the columns pg_catalog.pg_roles declares on PostgreSQL ${version}`, rolesCols.map((r) => r.column_name), RECORDED_ROLES)
  check(
    'E1-1c',
    'the boolean-typed columns of pg_authid, which are the role attributes a boot must adjudicate one by one',
    authidCols.filter((r) => r.type_name === 'bool').map((r) => r.column_name),
    ['rolbypassrls', 'rolcanlogin', 'rolcreatedb', 'rolcreaterole', 'rolinherit', 'rolreplication', 'rolsuper']
  )
  // ISO-15 as written names three of those seven: rolsuper, rolbypassrls, rolreplication.
  const ISO15_NAMES = ['rolsuper', 'rolbypassrls', 'rolreplication']
  check(
    'E1-1d',
    "the attributes ISO-15's statement names, and the boolean attributes of pg_authid it does not adjudicate",
    {
      named: ISO15_NAMES,
      notAdjudicated: authidCols.filter((r) => r.type_name === 'bool' && !ISO15_NAMES.includes(r.column_name)).map((r) => r.column_name),
    },
    { named: ISO15_NAMES, notAdjudicated: ['rolcanlogin', 'rolcreatedb', 'rolcreaterole', 'rolinherit'] }
  )
  // The simulation: a recorded set with one column removed stands in for a PostgreSQL that added a
  // column, and the comparison must report it as unadjudicated.
  const compareColumnSet = (actual, recorded) => ({
    unadjudicated: actual.filter((c) => !recorded.includes(c)).sort(),
    vanished: recorded.filter((c) => !actual.includes(c)).sort(),
  })
  const doctored = RECORDED_AUTHID.filter((c) => c !== 'rolbypassrls')
  check(
    'E1-1e',
    'the comparison against a recorded set with one column removed reports that column as unadjudicated, which is how a boot notices PostgreSQL grew a role attribute',
    compareColumnSet(authidCols.map((r) => r.column_name), doctored),
    { unadjudicated: ['rolbypassrls'], vanished: [] }
  )
  check(
    'E1-1f',
    'and the same comparison against the recorded set as it stands reports nothing, so the check is silent until the vocabulary changes',
    compareColumnSet(authidCols.map((r) => r.column_name), RECORDED_AUTHID),
    { unadjudicated: [], vanished: [] }
  )
  check(
    'E1-1g',
    'a column recorded but absent is reported too, which is what a downgrade or a fork looks like',
    compareColumnSet(authidCols.map((r) => r.column_name).filter((c) => c !== 'rolreplication'), RECORDED_AUTHID),
    { unadjudicated: [], vanished: ['rolreplication'] }
  )

  // ------------------------------------------------------------------------------------------------
  out('\n== 2. A membership allowlist against a future predefined role')
  check('E1-2a', 'the fixture: the membership read names no role at all, and ISO-15 reads clean', { membership: await membership(app), iso15: await iso15(app) }, { membership: [], iso15: CLEAN })

  // A brand new role standing in for a predefined role a future PostgreSQL adds, carrying a real
  // capability: SELECT on a table the runtime role has no privilege on.
  await su.query(`
    CREATE ROLE ${FUTURE} NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA backoffice TO ${FUTURE};
    GRANT SELECT ON backoffice.secret_table TO ${FUTURE};
    GRANT ${FUTURE} TO ${RT};
  `)
  const futureConn = await connect(RT)
  const reached = await countRows(futureConn, 'backoffice.secret_table')
  const denylistUnderFuture = await iso15(futureConn)
  const allowlistUnderFuture = await membership(futureConn)
  check('E1-2b', `the runtime role really reaches the capability the new role carries: it reads ${reached} rows of a table it holds no privilege on`, reached, 2)
  check(
    'E1-2c',
    "and every ISO-15 read as written today stays CLEAN: rolsuper, rolbypassrls, rolreplication, relationsOwnedByConnection, relationsWithBypassingOwner, viewsWithBypassingOwner, functionsOwnedByConnectionOrBypassing, schemasTheConnectionCanCreateIn, bypassingRolesTheConnectionCanBecome, ledgerPrivilegesTheConnectionHolds and osReachingRolesTheConnectionHolds",
    denylistUnderFuture,
    CLEAN
  )
  check(
    'E1-2d',
    'while the membership allowlist NAMES the role, with the way it is reached',
    allowlistUnderFuture,
    [{ role_name: FUTURE, inherits_now: true, can_set_role: true, rolsuper: false, rolbypassrls: false, rolreplication: false }]
  )
  // The one denylist read that does follow membership is the ledger privilege read, and only for the
  // ledger relations.
  await su.query(`GRANT SELECT ON central.sol_platform_sessions TO ${FUTURE}`)
  const ledgerConn = await connect(RT)
  check(
    'E1-2e',
    "the boundary of the denylist: a future role that grants a privilege on the LEDGER is seen, because has_table_privilege follows membership, but the read names the privilege and never the role that carried it",
    {
      ledger: (await iso15(ledgerConn)).ledgerPrivilegesTheConnectionHolds,
      rest: (({ ledgerPrivilegesTheConnectionHolds, ...r }) => r)(await iso15(ledgerConn)),
    },
    {
      ledger: ['central.sol_platform_sessions:SELECT'],
      rest: (({ ledgerPrivilegesTheConnectionHolds, ...r }) => r)(CLEAN),
    }
  )
  await ledgerConn.end()
  await su.query(`REVOKE SELECT ON central.sol_platform_sessions FROM ${FUTURE}`)

  // Membership that neither inherits nor admits SET ROLE: the allowlist still names it, so it never
  // under-reports. (PostgreSQL 16 and later.)
  await su.query(`REVOKE ${FUTURE} FROM ${RT}; GRANT ${FUTURE} TO ${RT} WITH INHERIT FALSE, SET FALSE`)
  const inertConn = await connect(RT)
  check(
    'E1-2f',
    'a grant made WITH INHERIT FALSE, SET FALSE reaches no capability, and the allowlist names it anyway: the read over-reports rather than under-reports',
    {
      reaches: await refusal(() => inertConn.query('SELECT 1 FROM backoffice.secret_table'), /permission denied/),
      named: await membership(inertConn),
    },
    {
      reaches: '42501 (reason matches)',
      named: [{ role_name: FUTURE, inherits_now: false, can_set_role: false, rolsuper: false, rolbypassrls: false, rolreplication: false }],
    }
  )
  await inertConn.end()
  await su.query(`REVOKE ${FUTURE} FROM ${RT}; GRANT ${FUTURE} TO ${RT} WITH INHERIT FALSE`)
  const setRoleConn = await connect(RT)
  check(
    'E1-2g',
    'a grant made WITH INHERIT FALSE still reaches the capability through SET ROLE, and the allowlist names it with inherits_now false',
    {
      beforeSetRole: await refusal(() => setRoleConn.query('SELECT 1 FROM backoffice.secret_table'), /permission denied/),
      afterSetRole: await bare(setRoleConn, async () => {
        await setRoleConn.query(`SET LOCAL ROLE ${FUTURE}`)
        return countRows(setRoleConn, 'backoffice.secret_table')
      }),
      named: await membership(setRoleConn),
      iso15: await iso15(setRoleConn),
    },
    {
      beforeSetRole: '42501 (reason matches)',
      afterSetRole: 2,
      named: [{ role_name: FUTURE, inherits_now: false, can_set_role: true, rolsuper: false, rolbypassrls: false, rolreplication: false }],
      iso15: CLEAN,
    }
  )
  await setRoleConn.end()
  await su.query(`REVOKE ${FUTURE} FROM ${RT}`)
  await futureConn.end()
  const revokedConn = await connect(RT)
  check('E1-2h', 'the grant revoked: the allowlist is empty again and the capability is out of reach', { named: await membership(revokedConn), reaches: await refusal(() => revokedConn.query('SELECT 1 FROM backoffice.secret_table'), /permission denied/) }, { named: [], reaches: '42501 (reason matches)' })
  await revokedConn.end()

  // ------------------------------------------------------------------------------------------------
  out('\n== 3. A non-default EXECUTE grant on a privileged catalog function, with no membership')
  const fnPriv = async (conn) =>
    (
      await conn.query(
        `SELECT p.oid::regprocedure::text AS sig, has_function_privilege(current_user, p.oid, 'EXECUTE') AS executable
         FROM pg_proc p WHERE p.pronamespace = 'pg_catalog'::regnamespace AND p.proname IN ('pg_read_file', 'pg_ls_dir')
         ORDER BY 1`
      )
    ).rows
  check(
    'E1-3a',
    'on a stock cluster the runtime role can execute no overload of pg_read_file or pg_ls_dir, and the call is refused',
    {
      privileges: await fnPriv(app),
      call: await refusal(() => app.query(`SELECT pg_read_file('PG_VERSION')`), /permission denied for function pg_read_file/),
    },
    {
      privileges: [
        { sig: 'pg_ls_dir(text)', executable: false },
        { sig: 'pg_ls_dir(text,boolean,boolean)', executable: false },
        { sig: 'pg_read_file(text)', executable: false },
        { sig: 'pg_read_file(text,bigint,bigint)', executable: false },
        { sig: 'pg_read_file(text,bigint,bigint,boolean)', executable: false },
        { sig: 'pg_read_file(text,boolean)', executable: false },
      ],
      call: '42501 (reason matches)',
    }
  )
  check('E1-3b', 'and PUBLIC cannot execute it either, which is what makes a grant to the runtime role a deviation a comparison can see', (await app.query(`SELECT has_function_privilege('public', 'pg_catalog.pg_read_file(text)'::regprocedure, 'EXECUTE') AS p`)).rows[0].p, false)
  check('E1-3c', 'the baseline of the PUBLIC comparison read is empty on a stock cluster', (await app.query(SQL_NONDEFAULT_EXECUTE)).rows, [])

  await su.query(`GRANT EXECUTE ON FUNCTION pg_catalog.pg_read_file(text) TO ${RT}`)
  const fileConn = await connect(RT)
  const fileRead = await (async () => {
    try {
      const v = (await fileConn.query(`SELECT pg_read_file('PG_VERSION') AS v`)).rows[0].v
      return typeof v === 'string' && v.trim().length > 0 ? `read a server file (PG_VERSION = ${v.trim()})` : 'empty'
    } catch (e) {
      return `${e.code}: ${e.message}`
    }
  })()
  check(
    'E1-3d',
    'EXECUTE granted directly, with NO role membership: the runtime role really reads a server file',
    { read: fileRead, membership: await membership(fileConn) },
    { read: `read a server file (PG_VERSION = ${version.split('.')[0]})`, membership: [] }
  )
  check(
    'E1-3e',
    'and every ISO-15 read as written today stays clean, the membership read on pg_execute_server_program, pg_read_server_files and pg_write_server_files included',
    await iso15(fileConn),
    CLEAN
  )
  const named = (await fileConn.query(SQL_NONDEFAULT_EXECUTE)).rows
  check('E1-3f', 'while the PUBLIC comparison read NAMES the grant', named, [{ signature: 'pg_read_file(text)', schema_name: 'pg_catalog', owner_name: 'postgres' }])
  // Cost of that read.
  const cost = await (async () => {
    const total = Number((await fileConn.query(`SELECT count(*)::int AS n FROM pg_proc`)).rows[0].n)
    const inCatalog = Number((await fileConn.query(`SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'pg_catalog'::regnamespace`)).rows[0].n)
    const plan = (await fileConn.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${SQL_NONDEFAULT_EXECUTE}`)).rows[0]['QUERY PLAN'][0]
    const t0 = process.hrtime.bigint()
    for (let i = 0; i < 5; i++) await fileConn.query(SQL_NONDEFAULT_EXECUTE)
    const ms = Number(process.hrtime.bigint() - t0) / 5e6
    return { pgProcRows: total, pgCatalogRows: inCatalog, planMs: Number(plan['Execution Time'].toFixed(1)), avgMs: Number(ms.toFixed(1)) }
  })()
  out(`     cost of the PUBLIC comparison read: ${JSON.stringify(cost)}`)
  check('E1-3g', `the read is a single sequential scan of pg_proc: ${cost.pgProcRows} rows on this stock cluster, ${cost.pgCatalogRows} of them in pg_catalog, ${cost.planMs} ms in EXPLAIN ANALYZE and ${cost.avgMs} ms average over five runs`, { scannedRowsBelowFiveThousand: cost.pgProcRows < 5000, underFiftyMs: cost.avgMs < 50 }, { scannedRowsBelowFiveThousand: true, underFiftyMs: true })
  await fileConn.end()
  await su.query(`REVOKE EXECUTE ON FUNCTION pg_catalog.pg_read_file(text) FROM ${RT}`)
  const afterRevoke3 = await connect(RT)
  check('E1-3h', 'revoked: the comparison read is empty again and the file read is refused', { named: (await afterRevoke3.query(SQL_NONDEFAULT_EXECUTE)).rows, call: await refusal(() => afterRevoke3.query(`SELECT pg_read_file('PG_VERSION')`), /permission denied for function pg_read_file/) }, { named: [], call: '42501 (reason matches)' })
  await afterRevoke3.end()

  // ------------------------------------------------------------------------------------------------
  out('\n== 4. A SECURITY DEFINER function owned by a privileged role, in a schema ISO-15 does not read')
  check('E1-4a', 'the baseline: the definer allowlist names no function', (await app.query(SQL_DEFINER_ALLOWLIST)).rows, [])
  await su.query(`
    SET ROLE ${PRIVOWNER};
    CREATE FUNCTION hostile_e1.leak_metrics() RETURNS TABLE (tenant_id uuid, value int)
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
      AS $$ SELECT m.tenant_id, m.value FROM backoffice.tenant_metrics m $$;
    RESET ROLE;
    REVOKE ALL ON FUNCTION hostile_e1.leak_metrics() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION hostile_e1.leak_metrics() TO ${RT};
  `)
  const definerConn = await connect(RT)
  check(
    'E1-4b',
    'it is a real bypass: the runtime role reads zero rows from the table directly and every tenant through the function, with no claim and no membership',
    {
      direct: await bare(definerConn, () => countRows(definerConn, 'backoffice.tenant_metrics')),
      throughFunction: (await definerConn.query('SELECT count(*)::int AS n FROM hostile_e1.leak_metrics()')).rows[0].n,
      tenants: (await definerConn.query('SELECT DISTINCT tenant_id::text AS t FROM hostile_e1.leak_metrics() ORDER BY 1')).rows.map((r) => r.t),
      membership: await membership(definerConn),
    },
    { direct: 0, throughFunction: 3, tenants: [A, B], membership: [] }
  )
  check('E1-4c', 'and every ISO-15 read as written today stays clean, because the function lives outside the two schemas ISO-06 reads', await iso15(definerConn), CLEAN)
  check(
    'E1-4d',
    'while the definer allowlist NAMES it, with its schema, its owner and that owner rolbypassrls',
    (await definerConn.query(SQL_DEFINER_ALLOWLIST)).rows,
    [{ signature: 'hostile_e1.leak_metrics()', schema_name: 'hostile_e1', owner_name: PRIVOWNER, owner_is_superuser: false, owner_bypasses_rls: true, runtime_is_member_of_owner: false }]
  )
  // The same construct owned by the unprivileged table owner is NOT a bypass, because FORCE binds
  // the owner as well: the allowlist must therefore be a list of permitted functions, not a filter
  // on the owner's attributes.
  await su.query(`
    SET ROLE ${OWNER};
    CREATE FUNCTION central.owner_definer_metrics() RETURNS TABLE (tenant_id uuid, value int)
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
      AS $$ SELECT m.tenant_id, m.value FROM backoffice.tenant_metrics m $$;
    RESET ROLE;
    REVOKE ALL ON FUNCTION central.owner_definer_metrics() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION central.owner_definer_metrics() TO ${RT};
  `)
  check(
    'E1-4e',
    'a definer function owned by the unprivileged table owner reads zero rows, because FORCE binds the owner too, so owner attributes alone do not separate a bypass from a safe helper',
    (await definerConn.query('SELECT count(*)::int AS n FROM central.owner_definer_metrics()')).rows[0].n,
    0
  )
  check(
    'E1-4f',
    'the definer allowlist over both schemas names the safe helper beside the bypass, which is why a recorded allowlist of permitted signatures, and not an owner-attribute filter, is the mechanism',
    (await definerConn.query(SQL_DEFINER_ALLOWLIST)).rows.map((r) => [r.signature, r.owner_name, r.owner_bypasses_rls]),
    [
      ['central.owner_definer_metrics()', OWNER, false],
      ['hostile_e1.leak_metrics()', PRIVOWNER, true],
    ]
  )
  await definerConn.end()

  // ------------------------------------------------------------------------------------------------
  out('\n== 5. rolconfig')
  check('E1-5a', 'the fixture: the runtime role carries no role-level setting', { rolconfig: (await app.query(SQL_ROLCONFIG)).rows[0].rolconfig, settings: (await app.query(SQL_ROLE_SETTINGS_ALL)).rows }, { rolconfig: null, settings: [] })
  await su.query(`ALTER ROLE ${RT} SET search_path = pg_catalog, hostile_e1`)
  check(
    'E1-5b',
    'a role-level SET of search_path made by a superuser is visible to the runtime role itself in pg_roles.rolconfig',
    (await app.query(SQL_ROLCONFIG)).rows[0].rolconfig,
    ['search_path=pg_catalog, hostile_e1']
  )
  const selfSet = await connect(RT)
  check(
    'E1-5c',
    'a non-superuser role can set a role-level search_path on ITSELF, and the change is visible in rolconfig',
    {
      outcome: await sqlstate(() => selfSet.query(`ALTER ROLE ${RT} SET search_path = pg_catalog, pg_temp, hostile_e1`)),
      rolconfig: (await selfSet.query(SQL_ROLCONFIG)).rows[0].rolconfig,
    },
    { outcome: 'no-error', rolconfig: ['search_path=pg_catalog, pg_temp, hostile_e1'] }
  )
  check(
    'E1-5d',
    'session_preload_libraries cannot be set that way by a non-superuser: it is SUSET and the ALTER ROLE is refused',
    await refusal(() => selfSet.query(`ALTER ROLE ${RT} SET session_preload_libraries = 'x'`), /permission denied to set parameter "session_preload_libraries"/),
    '42501 (reason matches)'
  )
  check(
    'E1-5e',
    'and a superuser can, so the setting is reachable on a host whose runtime role was provisioned by one: it then shows in rolconfig',
    await (async () => {
      await su.query(`ALTER ROLE ${RT} SET session_preload_libraries = 'x'`)
      const r = (await app.query(SQL_ROLCONFIG)).rows[0].rolconfig
      await su.query(`ALTER ROLE ${RT} RESET session_preload_libraries`)
      return r
    })(),
    ['search_path=pg_catalog, pg_temp, hostile_e1', 'session_preload_libraries=x']
  )
  check(
    'E1-5f',
    'a PER-DATABASE role setting is NOT in pg_roles.rolconfig, because pg_roles joins pg_db_role_setting on setdatabase = 0: only the pg_db_role_setting read sees it',
    await (async () => {
      await su.query(`ALTER ROLE ${RT} IN DATABASE ${DB} SET search_path = pg_catalog, backoffice`)
      return {
        rolconfig: (await app.query(SQL_ROLCONFIG)).rows[0].rolconfig,
        settings: (await app.query(SQL_ROLE_SETTINGS_ALL)).rows,
      }
    })(),
    {
      rolconfig: ['search_path=pg_catalog, pg_temp, hostile_e1'],
      settings: [
        { scope: '(all databases)', setconfig: ['search_path=pg_catalog, pg_temp, hostile_e1'] },
        { scope: DB, setconfig: ['search_path=pg_catalog, backoffice'] },
      ],
    }
  )
  check(
    'E1-5g',
    'a non-superuser can set a per-database default on itself as well, so the invisible one is reachable without a superuser',
    await sqlstate(() => selfSet.query(`ALTER ROLE ${RT} IN DATABASE ${DB} SET search_path = pg_catalog, backoffice, hostile_e1`)),
    'no-error'
  )
  const settingConn = await connect(RT)
  check(
    'E1-5h',
    'and the setting really takes effect on a new session: the effective search_path is the per-database one, which is what makes an unqualified name in a plane function reachable',
    (await settingConn.query('SHOW search_path')).rows[0].search_path,
    'pg_catalog, backoffice, hostile_e1'
  )
  await settingConn.end()
  await selfSet.end()
  await su.query(`ALTER ROLE ${RT} IN DATABASE ${DB} RESET ALL; ALTER ROLE ${RT} RESET ALL`)
  const resetConn = await connect(RT)
  check('E1-5i', 'reset: nothing remains', { rolconfig: (await resetConn.query(SQL_ROLCONFIG)).rows[0].rolconfig, settings: (await resetConn.query(SQL_ROLE_SETTINGS_ALL)).rows }, { rolconfig: null, settings: [] })
  await resetConn.end()

  // ------------------------------------------------------------------------------------------------
  await app.end()
  await su.end()
  const root = await connect('postgres', 'postgres')
  await dropEverything(root)
  const residue = (await root.query(`SELECT rolname FROM pg_roles WHERE rolname LIKE '%\\_e1' ORDER BY 1`)).rows.map((r) => r.rolname)
  const dbs = (await root.query(`SELECT datname FROM pg_database WHERE datname = $1`, [DB])).rows.map((r) => r.datname)
  const untouched = (await root.query(`SELECT rolname FROM pg_roles WHERE rolname IN ('app_rt', 'sol_owner', 'k_bypass') ORDER BY 1`)).rows.map((r) => r.rolname)
  const untouchedDb = (await root.query(`SELECT datname FROM pg_database WHERE datname = 'xt_review'`)).rows.map((r) => r.datname)
  check('E1-9', 'cleanup: the probe database and every _e1 role are gone, and the other record\'s evidence is untouched', { residueRoles: residue, residueDbs: dbs, stillThere: { roles: untouched, db: untouchedDb } }, { residueRoles: [], residueDbs: [], stillThere: { roles: ['app_rt', 'sol_owner'], db: ['xt_review'] } })
  await root.end()

  out(`\n${established.filter((e) => e.ok).length} of ${established.length} assertions held; ${failures} failed`)
  if (failures > 0) process.exitCode = 1
}

main().catch(async (e) => {
  console.error('HARNESS ERROR', e)
  process.exitCode = 1
})
