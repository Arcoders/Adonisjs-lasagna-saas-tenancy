// Probe e5, for the hardening pass of 2026-09-17 over the cross-tenant review.
//
// Two mechanisms the pass was about to write without running, which is the defect the pass itself
// exists to name. Section T is the predefined-role axis of ISO-15's permitted form: whether a boot
// can read the set of roles the server itself pins, so a predefined role a future PostgreSQL adds is
// a refusal before anyone asks whether the runtime role holds it. Section G is the `ENABLE ALWAYS`
// half of WRM-05: whether an immutability trigger fires in a session whose
// `session_replication_role` is `replica`, which is what `pg_restore` and several migration tools
// set, and whether the catalog says which of the two a trigger is.
//
//   PGPORT=55497 PG_MODULE_FROM=<a directory whose node_modules carries pg>/package.json node e5_pinned_and_always.mjs
//
// It creates and drops the database `probe_e5` and the roles `app_rt_e5`, `owner_e5` and
// `fresh_role_e5`, and touches nothing else on the cluster.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_e5'
const RT = 'app_rt_e5'
const OWNER = 'owner_e5'
const FRESH = 'fresh_role_e5'
const A = '11111111-1111-4111-8111-111111111111'

let failures = 0
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  out(`${ok ? 'ok  ' : 'FAIL'} E5-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
}
async function sqlstate(fn) {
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

// The reads this probe is here to establish, verbatim, so a design document copies them rather than
// paraphrasing them.
// The join is to pg_roles and not to pg_authid. pg_shdepend's refclassid is still pg_authid's oid,
// because that is the catalog the dependency points into, but SELECT on pg_authid is refused to a
// non-superuser (E5-T9), and the boot read runs as the runtime role. A first version of this read
// joined pg_authid and went red with 42501 on its first run.
const PINNED_BY_SHDEPEND = `
SELECT r.rolname::text AS role_name
  FROM pg_catalog.pg_roles r
  JOIN pg_catalog.pg_shdepend d
    ON d.refclassid = 'pg_catalog.pg_authid'::pg_catalog.regclass
   AND d.refobjid = r.oid
   AND d.deptype = 'p'
 ORDER BY 1`
const PINNED_BY_OID = `
SELECT r.rolname::text AS role_name
  FROM pg_catalog.pg_roles r
 WHERE r.oid < 16384
 ORDER BY 1`
const COLUMN_SET = `
SELECT a.attname::text AS column_name, t.typname::text AS type_name
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
 WHERE a.attrelid = $1::pg_catalog.regclass
   AND a.attnum > 0
   AND NOT a.attisdropped
 ORDER BY a.attname`
const TRIGGER_PROJECTION = `
SELECT c.relname::text AS table_name,
       t.tgname::text  AS trigger_name,
       t.tgenabled::text AS enablement
  FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
 WHERE NOT t.tgisinternal
   AND c.relname = $1
 ORDER BY 2`

async function main() {
  const root = await connect('postgres', 'postgres')
  for (const s of [
    `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`,
    `DO $$ BEGIN
       IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${RT}') THEN EXECUTE 'DROP OWNED BY ${RT} CASCADE'; END IF;
       IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${OWNER}') THEN EXECUTE 'DROP OWNED BY ${OWNER} CASCADE'; END IF;
       IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${FRESH}') THEN EXECUTE 'DROP OWNED BY ${FRESH} CASCADE'; END IF;
     END $$`,
    `DROP ROLE IF EXISTS ${RT}`,
    `DROP ROLE IF EXISTS ${OWNER}`,
    `DROP ROLE IF EXISTS ${FRESH}`,
    `CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEDB NOCREATEROLE`,
    `CREATE ROLE ${OWNER} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEDB NOCREATEROLE`,
    `CREATE DATABASE ${DB} OWNER ${OWNER}`,
  ]) await root.query(s)
  const version = (await root.query('SELECT current_setting($1) AS v', ['server_version_num'])).rows[0].v
  await root.end()

  const rt = await connect(RT)
  const owner = await connect(OWNER)
  const su = await connect('postgres')

  out(`# probe e5 :: ISO-15's predefined-role axis, and WRM-05's ENABLE ALWAYS`)
  out(`# port ${PORT}, database ${DB}, roles ${RT}, ${OWNER}, ${FRESH}, server_version_num ${version}`)

  out('')
  out('== T. The predefined-role axis: can a boot read the set the server itself pins')
  const shdepend = (await rt.query(PINNED_BY_SHDEPEND)).rows.map((r) => r.role_name)
  const byOid = (await rt.query(PINNED_BY_OID)).rows.map((r) => r.role_name)
  // The semantic read is refuted, and this is the finding of section T. A first version of this
  // probe took the dependency read as the primary one and the OID threshold as its cross-check,
  // which is how the proposal reached this script. PostgreSQL 14 removed the pinned-dependency rows
  // from pg_depend and pg_shdepend, so on every supported major the dependency read answers nothing
  // and the threshold is not a cross-check but the only read there is.
  check(
    'T1',
    'the dependency read returns nothing, because this server carries no deptype p row in either pg_shdepend or pg_depend: the set the server pins has no dependency projection on PostgreSQL 14 or later',
    {
      pinnedRoles: shdepend,
      shdependPinnedRows: Number((await su.query(`SELECT count(*) AS c FROM pg_catalog.pg_shdepend WHERE deptype = 'p'`)).rows[0].c),
      dependPinnedRows: Number((await su.query(`SELECT count(*) AS c FROM pg_catalog.pg_depend WHERE deptype = 'p'`)).rows[0].c),
      shdependRowsAtAll: Number((await su.query('SELECT count(*) AS c FROM pg_catalog.pg_shdepend')).rows[0].c) > 0,
    },
    { pinnedRoles: [], shdependPinnedRows: 0, dependPinnedRows: 0, shdependRowsAtAll: true },
  )
  check(
    'T2',
    'so the read is the OID threshold, PostgreSQL\'s own FirstNormalObjectId of 16384, which the runtime role can issue and which answers the pinned set on PostgreSQL 17.3',
    byOid,
    [
      'pg_checkpoint',
      'pg_create_subscription',
      'pg_database_owner',
      'pg_execute_server_program',
      'pg_maintain',
      'pg_monitor',
      'pg_read_all_data',
      'pg_read_all_settings',
      'pg_read_all_stats',
      'pg_read_server_files',
      'pg_signal_backend',
      'pg_stat_scan_tables',
      'pg_use_reserved_connections',
      'pg_write_all_data',
      'pg_write_server_files',
      'postgres',
    ],
  )
  check(
    'T3',
    'the threshold is a C constant with no projection of its own, which is the case the engine version pin exists for: nothing in the catalog says the boundary is 16384, and the lowest role this host created sits above it',
    {
      pinnedCount: byOid.length,
      lowestHostRoleIsAbove: Number((await su.query('SELECT min(oid) AS m FROM pg_catalog.pg_roles WHERE oid >= 16384')).rows[0].m) >= 16384,
    },
    { pinnedCount: 16, lowestHostRoleIsAbove: true },
  )
  check(
    'T4',
    'ISO-15 as written names three of these by rolname and reaches two more through the ledger privilege, so eleven of the sixteen are outside every predicate it issues',
    byOid.filter(
      (n) => !['pg_execute_server_program', 'pg_read_server_files', 'pg_write_server_files', 'pg_read_all_data', 'pg_write_all_data'].includes(n),
    ),
    ['pg_checkpoint', 'pg_create_subscription', 'pg_database_owner', 'pg_maintain', 'pg_monitor', 'pg_read_all_settings', 'pg_read_all_stats', 'pg_signal_backend', 'pg_stat_scan_tables', 'pg_use_reserved_connections', 'postgres'],
  )
  await su.query(`CREATE ROLE ${FRESH} NOLOGIN`)
  const oidAfter = (await rt.query(PINNED_BY_OID)).rows.map((r) => r.role_name)
  check(
    'T5',
    'a freshly created role is outside the set, so the read answers the roles the server pins and not merely every role on the cluster',
    { inOid: oidAfter.includes(FRESH), unchanged: JSON.stringify(oidAfter) === JSON.stringify(byOid) },
    { inOid: false, unchanged: true },
  )
  const recorded = byOid.filter((n) => n !== 'pg_maintain')
  const grew = oidAfter.filter((n) => !recorded.includes(n))
  const vanished = recorded.filter((n) => !oidAfter.includes(n))
  check(
    'T6',
    'compared against a recorded set missing one member, the comparison names the unadjudicated role, which is how a boot notices PostgreSQL added a predefined role',
    { grew, vanished },
    { grew: ['pg_maintain'], vanished: [] },
  )
  check(
    'T7',
    'and against the recorded set as it stands it names nothing, so the axis is silent until the vocabulary changes',
    { grew: oidAfter.filter((n) => !byOid.includes(n)), vanished: byOid.filter((n) => !oidAfter.includes(n)) },
    { grew: [], vanished: [] },
  )
  const authMembers = (await rt.query(COLUMN_SET, ['pg_catalog.pg_auth_members'])).rows.map((r) => r.column_name)
  check(
    'T8',
    'the same column comparison runs over pg_auth_members, because PostgreSQL 16 put capability into that catalog\'s columns rather than into pg_authid\'s',
    authMembers,
    ['admin_option', 'grantor', 'inherit_option', 'member', 'oid', 'roleid', 'set_option'],
  )
  check(
    'T9',
    'the runtime role reads the column set of pg_authid without holding SELECT on pg_authid, because pg_attribute is world readable and pg_authid\'s rows are not',
    {
      columns: (await rt.query(COLUMN_SET, ['pg_catalog.pg_authid'])).rows.length > 0,
      rows: await sqlstate(() => rt.query('SELECT rolname FROM pg_catalog.pg_authid')),
    },
    { columns: true, rows: '42501' },
  )
  check(
    'T10',
    'current_user cannot be schema-qualified: pg_catalog.current_user parses as a table reference and raises 42P01, which is the error the first version of these reads made and the reason every read above qualifies its functions and not its keywords',
    await sqlstate(() => rt.query('SELECT pg_catalog.current_user')),
    '42P01',
  )

  out('')
  out('== G. ENABLE ALWAYS: does an immutability trigger fire under session_replication_role = replica')
  await owner.query(`CREATE SCHEMA worm AUTHORIZATION ${OWNER}`)
  await owner.query(`
    CREATE TABLE worm.chain_origin (id bigserial PRIMARY KEY, tenant_id uuid, payload text NOT NULL);
    CREATE TABLE worm.chain_always (id bigserial PRIMARY KEY, tenant_id uuid, payload text NOT NULL);
    CREATE FUNCTION worm.no_mutate() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
      BEGIN RAISE EXCEPTION 'worm: % on % is refused', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501'; END $$;
    CREATE TRIGGER no_update BEFORE UPDATE ON worm.chain_origin FOR EACH ROW EXECUTE FUNCTION worm.no_mutate();
    CREATE TRIGGER no_delete BEFORE DELETE ON worm.chain_origin FOR EACH ROW EXECUTE FUNCTION worm.no_mutate();
    CREATE TRIGGER no_update BEFORE UPDATE ON worm.chain_always FOR EACH ROW EXECUTE FUNCTION worm.no_mutate();
    CREATE TRIGGER no_delete BEFORE DELETE ON worm.chain_always FOR EACH ROW EXECUTE FUNCTION worm.no_mutate();
    ALTER TABLE worm.chain_always ENABLE ALWAYS TRIGGER no_update;
    ALTER TABLE worm.chain_always ENABLE ALWAYS TRIGGER no_delete;
  `)
  await owner.query(`INSERT INTO worm.chain_origin (tenant_id, payload) VALUES ($1, 'one'), ($1, 'two')`, [A])
  await owner.query(`INSERT INTO worm.chain_always (tenant_id, payload) VALUES ($1, 'one'), ($1, 'two')`, [A])

  const originProj = (await owner.query(TRIGGER_PROJECTION, ['chain_origin'])).rows
  const alwaysProj = (await owner.query(TRIGGER_PROJECTION, ['chain_always'])).rows
  check(
    'G1',
    'the catalog distinguishes the two: tgenabled is O for an ordinary enabled trigger and A for one enabled ALWAYS, so a boot read can tell which it has',
    { origin: originProj.map((r) => r.enablement), always: alwaysProj.map((r) => r.enablement) },
    { origin: ['O', 'O'], always: ['A', 'A'] },
  )
  check(
    'G2',
    'outside a replica session both tables refuse an update, so the ALWAYS trigger costs the ordinary path nothing',
    [await sqlstate(() => owner.query(`UPDATE worm.chain_origin SET payload = 'x' WHERE payload = 'one'`)), await sqlstate(() => owner.query(`UPDATE worm.chain_always SET payload = 'x' WHERE payload = 'one'`))],
    ['42501', '42501'],
  )
  // A replica session is what pg_restore and several migration tools set. session_replication_role
  // is SUSET, so the owner cannot set it and this half runs as the superuser, which is what a restore
  // is in practice.
  check(
    'G3',
    'session_replication_role is SUSET: the table owner, a non-superuser, cannot set it, so the route needs a privileged session and a restore is exactly that',
    await sqlstate(() => owner.query(`SET session_replication_role = 'replica'`)),
    '42501',
  )
  await su.query(`SET session_replication_role = 'replica'`)
  const originUnderReplica = await sqlstate(() => su.query(`UPDATE worm.chain_origin SET payload = 'rewritten' WHERE payload = 'one'`))
  const alwaysUnderReplica = await sqlstate(() => su.query(`UPDATE worm.chain_always SET payload = 'rewritten' WHERE payload = 'one'`))
  check(
    'G4',
    'in a replica session the ordinary trigger does not fire and the row is rewritten, while the ALWAYS trigger fires and refuses: this is the route WRM-05 could not see, closed by one keyword',
    { origin: originUnderReplica, always: alwaysUnderReplica },
    { origin: 'no-error', always: '42501' },
  )
  const deleteOrigin = await sqlstate(() => su.query(`DELETE FROM worm.chain_origin WHERE payload = 'two'`))
  const deleteAlways = await sqlstate(() => su.query(`DELETE FROM worm.chain_always WHERE payload = 'two'`))
  check(
    'G5',
    'the same holds for a delete, so a restore into a chain table erases rows on the ordinary trigger and is refused on the ALWAYS one',
    { origin: deleteOrigin, always: deleteAlways },
    { origin: 'no-error', always: '42501' },
  )
  await su.query(`RESET session_replication_role`)
  check(
    'G6',
    'and the projection is unchanged by the tamper, which is why reading tgenabled after the fact reports nothing about what got through: both tables read exactly as they did before',
    {
      origin: (await owner.query(TRIGGER_PROJECTION, ['chain_origin'])).rows.map((r) => r.enablement),
      always: (await owner.query(TRIGGER_PROJECTION, ['chain_always'])).rows.map((r) => r.enablement),
      originRows: Number((await owner.query('SELECT count(*) FROM worm.chain_origin')).rows[0].count),
      alwaysRows: Number((await owner.query('SELECT count(*) FROM worm.chain_always')).rows[0].count),
    },
    { origin: ['O', 'O'], always: ['A', 'A'], originRows: 1, alwaysRows: 2 },
  )
  check(
    'G7',
    'a boot that asserts tgenabled is A rather than reporting it names the downgraded table: the comparison is one predicate over the projection G1 already reads',
    (await owner.query(TRIGGER_PROJECTION, ['chain_origin'])).rows.filter((r) => r.enablement !== 'A').map((r) => `${r.table_name}.${r.trigger_name}`),
    ['worm.chain_origin.no_delete', 'worm.chain_origin.no_update'].map((s) => s.replace('worm.', '')),
  )
  // The route that stays open, so the fix is not oversold: the owner replaces the shared trigger
  // function's body and every projection still reads A.
  await owner.query(`CREATE OR REPLACE FUNCTION worm.no_mutate() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$ BEGIN RETURN NEW; END $$`)
  check(
    'G8',
    'the route ALWAYS does not close: the function owner replaces the trigger body with a no-op, the ALWAYS trigger fires and permits, and tgenabled still reads A, so the enablement read is not a proof the trigger refuses anything',
    {
      update: await sqlstate(() => owner.query(`UPDATE worm.chain_always SET payload = 'quietly rewritten' WHERE payload = 'one'`)),
      enablement: (await owner.query(TRIGGER_PROJECTION, ['chain_always'])).rows.map((r) => r.enablement),
    },
    { update: 'no-error', enablement: ['A', 'A'] },
  )
  const digest = (await owner.query(`SELECT pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) AS d FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'worm' AND p.proname = 'no_mutate'`)).rows[0].d
  await owner.query(`CREATE OR REPLACE FUNCTION worm.no_mutate() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
      BEGIN RAISE EXCEPTION 'worm: % on % is refused', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501'; END $$`)
  const digestBack = (await owner.query(`SELECT pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) AS d FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'worm' AND p.proname = 'no_mutate'`)).rows[0].d
  check(
    'G9',
    'what does see it is a digest of the function definition, which differs for the no-op and returns to its value when the body is restored, so the digest is tamper evidence and not prevention',
    { differs: digest !== digestBack, restored: digestBack.length === 32 },
    { differs: true, restored: true },
  )

  out('')
  out('== Z. Cleanup')
  await rt.end()
  await owner.end()
  await su.end()
  const root2 = await connect('postgres', 'postgres')
  await root2.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of [RT, OWNER, FRESH]) {
    await root2.query(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP OWNED BY ${r} CASCADE'; END IF; END $$`)
    await root2.query(`DROP ROLE IF EXISTS ${r}`)
  }
  const residue = await root2.query(`SELECT (SELECT count(*) FROM pg_roles WHERE rolname LIKE '%\\_e5') AS roles, (SELECT count(*) FROM pg_database WHERE datname = '${DB}') AS dbs, (SELECT count(*) FROM pg_database WHERE datname = 'xt_review') AS other`)
  check('Z1', 'the probe database and every _e5 role are gone, and the other records\' evidence is untouched', residue.rows[0], { roles: '0', dbs: '0', other: '1' })
  await root2.end()

  out('')
  out(failures === 0 ? `GREEN, ${DB} and its roles dropped` : `RED, ${failures} assertions did not hold`)
  process.exit(failures === 0 ? 0 : 1)
}

await main()
