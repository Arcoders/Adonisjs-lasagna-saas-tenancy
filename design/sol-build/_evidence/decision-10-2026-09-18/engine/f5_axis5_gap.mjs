// Probe f5: the designated-role clause leans on session_user being unforgeable. One grant a DBA makes
// for a reporting job hands request-path code a BACKEND whose session_user is the designated role.
// Does ISO-15 name that capability?
//
// Raised by the panel's mutation lens, which ran it and reported that NEITHER of the two axes names it.
// This run adjudicates it independently, because it would change an invariant and a change to an
// invariant is not written on anybody's report. **The lens was wrong and A3 is where it was caught**:
// `dblink_connect_u` is itself `SECURITY DEFINER`, so ISO-15's axis 4, which has read every schema
// since 2026-09-17, names it and the boot refuses. No axis needs widening.
//
// What survives is smaller and is a reading of the document rather than a measurement, so it is stated
// in the record and not asserted here: ISO-15 spells the subject test for a declared ROLE ("holds no
// privilege on any relation in the subject, owns none of them, carries no privileged attribute, cannot
// become a role that does") and spells no test at all for a declared DEFINER FUNCTION, which is the
// entry a host with a reporting job would write. What such an entry confers is A6 to A10.
//
//   node f5_axis5_gap.mjs
//
// Isolation: database probe_f8, roles app_rt_f8, sol_owner_f8, sol_mint_f8. Dropped at the start and at
// the end.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_f8'
const RT = 'app_rt_f8'
const OWNER = 'sol_owner_f8'
const MINT = 'sol_mint_f8'

let failures = 0
const established = []
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  established.push({ id, claim, ok, actual })
  out(`${ok ? 'ok  ' : 'FAIL'} F5-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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

async function main() {
  const root = await dropEverything()
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${MINT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root.end()

  const su = await connect('postgres')
  const available = (await su.query(`SELECT count(*)::int AS n FROM pg_available_extensions WHERE name = 'dblink'`)).rows[0].n
  check('A1', 'dblink is available on this cluster, so the grant a DBA would make is reachable here', available, 1)
  const app = await connect(RT)
  check('A2', 'the runtime role cannot install it itself, which is the door that is closed',
    await sqlstate(() => app.query('CREATE EXTENSION dblink')), '42501')

  // The DBA installs it, which is ordinary, and grants the unrestricted connect to the reporting role.
  await su.query(`CREATE EXTENSION dblink SCHEMA public`)
  await su.query(`GRANT USAGE ON SCHEMA public TO ${RT}`)
  await su.query(`GRANT EXECUTE ON FUNCTION public.dblink_connect_u(text, text) TO ${RT}`)

  out('')
  out('=== The two ISO-15 axes that could name it, run as ISO-15 spells them ===')
  const axis4 = (
    await su.query(
      `SELECT coalesce(array_agg(p.oid::regprocedure::text ORDER BY 1), '{}')::text[] AS fns
         FROM pg_catalog.pg_proc p
        WHERE p.prosecdef AND pg_catalog.has_function_privilege($1, p.oid, 'EXECUTE')`, [RT])
  ).rows[0].fns
  // THE PANEL'S READING WAS WRONG HERE AND THIS ASSERTION IS WHERE IT WAS CAUGHT. The mutation lens
  // reported that neither axis names this capability. It is `SECURITY DEFINER` itself, so axis 4,
  // which ISO-15 reads over EVERY schema since 2026-09-17, names it and the boot refuses by default.
  check('A3', 'axis 4 DOES name it, because dblink_connect_u is itself SECURITY DEFINER: ISO-15 refuses this boot',
    [
      (await su.query(`SELECT prosecdef FROM pg_proc WHERE oid = 'public.dblink_connect_u(text,text)'::regprocedure`)).rows[0].prosecdef,
      axis4.some((f) => f.includes('dblink_connect_u')),
    ], [true, true])
  const axis5 = (
    await su.query(
      `SELECT coalesce(array_agg(p.oid::regprocedure::text ORDER BY 1), '{}')::text[] AS fns
         FROM pg_catalog.pg_proc p
        WHERE p.pronamespace = 'pg_catalog'::regnamespace
          AND pg_catalog.has_function_privilege($1, p.oid, 'EXECUTE')
          AND NOT pg_catalog.has_function_privilege(0, p.oid, 'EXECUTE')`, [RT])
  ).rows[0].fns
  check('A4', 'axis 5 reads pg_catalog only, and the extension is in public, so it does not name it either',
    axis5.some((f) => f.includes('dblink_connect_u')), false)
  // Recorded for completeness and NOT proposed as a change: axis 4 already answers, so widening axis 5
  // would buy a second naming of the same fact. `regprocedure` leaves the schema off when it is on the
  // search_path, which is why the expected value is unqualified.
  check('A5', 'axis 5 widened past pg_catalog would name it too, which is a second reading and not a fix',
    (
      await su.query(
        `SELECT coalesce(array_agg(p.oid::regprocedure::text ORDER BY 1), '{}')::text[] AS fns
           FROM pg_catalog.pg_proc p
          WHERE pg_catalog.has_function_privilege($1, p.oid, 'EXECUTE')
            AND NOT pg_catalog.has_function_privilege(0, p.oid, 'EXECUTE')
            AND p.pronamespace <> 'pg_catalog'::regnamespace`, [RT])
    ).rows[0].fns.filter((f) => f.includes('dblink_connect_u')), ['dblink_connect_u(text,text)'])

  out('')
  out('=== And what the grant actually confers: a backend that IS the designated role ===')
  check('A6', 'session_user on the runtime connection is the runtime role, as every read of layer one says',
    (await app.query('SELECT session_user AS u')).rows[0].u, RT)
  const viaDblink = await app.query(
    `SELECT public.dblink_connect_u('side', $1) AS r`, [`host=127.0.0.1 port=${PORT} dbname=${DB} user=${MINT}`]
  )
  check('A7', 'the runtime role opens a side connection AS THE DESIGNATED ROLE with no membership anywhere',
    viaDblink.rows[0].r, 'OK')
  check('A8', 'and session_user on that backend is the designated role, so the clause admits its reads',
    (await app.query(`SELECT * FROM public.dblink('side', 'SELECT session_user::text') AS t(u text)`)).rows[0].u, MINT)
  check('A9', 'no membership explains it: the runtime role reaches no role at all',
    (
      await su.query(
        `SELECT coalesce(array_agg(rolname::text ORDER BY 1), '{}')::text[] AS r FROM pg_roles
          WHERE pg_has_role($1, oid, 'MEMBER') AND rolname <> $1`, [RT])
    ).rows[0].r, [])
  await app.query(`SELECT public.dblink_disconnect('side')`)

  out('')
  out('    ^ ISO-15 axis 4 refuses this boot (A3), so nothing here is a hole in the invariant as written.')
  out('      What A6 to A10 measure is what a host DECLARES when it puts this signature in')
  out('      isolation.runtimeRolePermitted to keep a reporting job working, which is the entry ISO-15')
  out('      spells no subject test for. `dblink_connect_u` is the unrestricted variant, superuser-only')
  out('      by default precisely because it skips the password requirement, so this is not an artefact')
  out('      of the fixture trust auth: the plain `dblink` was refused 2F003 for want of a password.')
  check('A10', 'the restricted variant is refused for want of a password, which is what makes _u the finding',
    await sqlstate(() => app.query(`SELECT * FROM public.dblink($1, 'SELECT 1') AS t(x int)`, [
      `host=127.0.0.1 port=${PORT} dbname=${DB} user=${MINT}`,
    ])), '2F003')

  out('')
  out('=== Residue ===')
  await app.end()
  await su.end()
  const r2 = await dropEverything()
  const mine = (
    await r2.query(`SELECT coalesce(array_agg(rolname::text ORDER BY rolname), '{}')::text[] AS r FROM pg_roles WHERE rolname LIKE '%\\_f8'`)
  ).rows[0].r
  check('R1', 'after cleanup this probe leaves none of its own roles behind', mine, [])
  await r2.end()

  out('')
  out(`${established.length} assertions, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('HARNESS FAILURE', e)
  process.exit(2)
})
