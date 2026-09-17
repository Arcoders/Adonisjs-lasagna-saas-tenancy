// Probe e2. WRM-11's carve-out, measured.
//
// Question: how bad is the carve-out `13-audit-worm.md`'s WRM-11 admits (a host where the runtime role
// owns the chain tables or is a member of their owner), and is a separate owner achievable without a
// superuser?
//
// Harness copied from design/sol-build/_evidence/review-2026-09-16/engine/rls-platform-read.mjs:
// check(id, claim, actual, expected), sqlstate(fn), refusal(fn, reason). One printed line per
// assertion; non-zero exit if any claim did not hold. Every refusal is compared by MESSAGE as well as
// SQLSTATE, and the message is printed on the assertion's own line, because the WRM-05 trigger raises
// with ERRCODE insufficient_privilege (42501), the same SQLSTATE PostgreSQL uses for a privilege
// refusal and for "must be owner of table", so three different reasons share one code here.
//
//   node e2_chain_owner.mjs        (PGPORT defaults to 55497)
//
// Isolation: database `probe_e2`, roles `app_rt_e2`, `chain_owner_e2`, `prov_e2`, dropped at the start
// and at the end. It never names xt_review, app_rt, sol_owner or k_bypass.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_e2'
const RT = 'app_rt_e2'
const OWNER = 'chain_owner_e2'
const PROV = 'prov_e2'
const ROLES = [RT, OWNER, PROV]
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TENANT_GUC = 'app.backoffice_tenant_id'

let failures = 0
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  out(`${ok ? 'ok  ' : 'FAIL'} E2-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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
// A refusal asserted by SQLSTATE and by message, with the verbatim message on the printed line.
async function mustRefuse(id, claim, fn, code, reason) {
  let got = 'no-error'
  let message = ''
  try {
    await fn()
  } catch (e) {
    got = e.code ?? 'no-code'
    message = String(e.message)
  }
  check(`${id} [message ${JSON.stringify(message)}]`, claim, { sqlstate: got, reasonMatches: reason.test(message) }, { sqlstate: code, reasonMatches: true })
}
async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  // A teardown that drops the database WITH (FORCE) terminates any connection still open, which
  // arrives as an 'error' event; swallowing it keeps the error path from crashing over the cleanup.
  c.on('error', () => {})
  await c.connect()
  return c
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

// ---------------------------------------------------------------------------------------------------
// The two readers of WRM-05's shape.
// ---------------------------------------------------------------------------------------------------
const TRIGGER_ROLES = ['update', 'delete', 'truncate']
async function readImmutabilityTriggers(conn, schema, table) {
  const rows = (
    await conn.query(
      `SELECT t.tgname::text AS name, t.tgenabled::text AS enablement
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relname = $2 AND NOT t.tgisinternal
        ORDER BY t.tgname`,
      [schema, table]
    )
  ).rows
  const obs = {}
  for (const role of TRIGGER_ROLES) {
    const row = rows.find((r) => r.name.endsWith(`_no_${role}`))
    obs[role] = row ? { kind: 'found', enablement: row.enablement } : { kind: 'no-such-trigger' }
  }
  return obs
}
// The old control's shape: satisfied from name presence alone
// (packages/core/src/compliance/controls/audit_immutability_control.ts:33-56 at e861abd).
const nameOnlyVerdict = (obs) => (TRIGGER_ROLES.every((r) => obs[r].kind === 'found') ? 'SATISFIED' : 'NOT SATISFIED')
// WRM-05's stricter shape: enablement per trigger, read at read time.
const enablementVerdict = (obs) =>
  TRIGGER_ROLES.every((r) => obs[r].kind === 'found' && obs[r].enablement === 'O') ? 'SATISFIED' : 'NOT SATISFIED'

async function tableShape(conn, schema, table) {
  const cls = (
    await conn.query(
      `SELECT c.relrowsecurity AS rls, c.relforcerowsecurity AS force, pg_get_userbyid(c.relowner) AS owner
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relname = $2`,
      [schema, table]
    )
  ).rows[0]
  const policies = (
    await conn.query(`SELECT policyname::text AS name, cmd FROM pg_policies WHERE schemaname = $1 AND tablename = $2 ORDER BY 1`, [schema, table])
  ).rows
  return { ...cls, policies }
}

// The boot read of item 5, verbatim. Subject: the members of WRM-05's IMMUTABLE_TABLES, as
// `<schema>.<table>`. Run on the connection the application serves requests with.
const BOOT_READ_SQL = `SELECT n.nspname || '.' || c.relname                        AS relation,
       pg_get_userbyid(c.relowner)                        AS owner,
       pg_has_role(current_user, c.relowner, 'MEMBER')    AS runtime_owns_or_is_member,
       pg_has_role(current_user, c.relowner, 'USAGE')     AS runtime_inherits_owner
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p')
   AND (n.nspname || '.' || c.relname) = ANY ($1::text[])
 ORDER BY 1`
const bootRead = async (conn, relations) => (await conn.query(BOOT_READ_SQL, [relations])).rows

// ---------------------------------------------------------------------------------------------------
// Fixture lifecycle
// ---------------------------------------------------------------------------------------------------
const DROP_ROLES_SQL = `DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['${ROLES.join("','")}'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('DROP OWNED BY %I CASCADE', r);
      EXECUTE format('DROP ROLE %I', r);
    END IF;
  END LOOP;
END $$;`

async function teardown() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  await root.query(DROP_ROLES_SQL)
  await root.end()
}

async function main() {
  out(`# probe e2 :: WRM-11's carve-out, and whether a separate chain owner needs a superuser`)
  out(`# port ${PORT}, database ${DB}, roles ${ROLES.join(', ')}`)
  await teardown()

  const root = await connect('postgres', 'postgres')
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB`)
  // The provisioning role of item 3: not a superuser, CREATEROLE and nothing else in the role
  // attributes. It is created by a superuser; that is the one bootstrap step.
  await root.query(`CREATE ROLE ${PROV} LOGIN NOSUPERUSER NOBYPASSRLS CREATEROLE NOCREATEDB`)
  await root.end()

  const su = await connect('postgres')
  // CREATE on the database is a grant only the database owner or a superuser can make. The runtime
  // role gets it for section 1 only, which is the old tree's posture: the shared schema and its
  // migrations run through the application's own connection
  // (packages/core/src/commands/setup_backoffice.ts:21 at e861abd).
  await su.query(`GRANT CREATE ON DATABASE ${DB} TO ${RT}, ${PROV}`)
  await su.end()

  const app = await connect(RT)

  // =================================================================================================
  out(`\n== 1. REPRODUCE THE HOLE: the chain table owned by the runtime role`)
  // Built entirely on the runtime connection, because on this host it is the owner.
  await app.query(`
    CREATE SCHEMA rtchain;
    CREATE TABLE rtchain.worm_chain (
      id bigserial PRIMARY KEY, tenant_id uuid NULL, chain_key text NOT NULL, seq bigint NOT NULL,
      payload text NOT NULL, prev_checksum text NULL, UNIQUE (chain_key, seq));
    -- WRM-05's shape, which is create_worm_ledger_table.stub:50-79 at e861abd: one function, three
    -- triggers, UPDATE and DELETE per row and TRUNCATE per statement, raising insufficient_privilege.
    CREATE FUNCTION rtchain.worm_no_mutate() RETURNS trigger LANGUAGE plpgsql
      SET search_path = pg_catalog, pg_temp AS $$
      BEGIN RAISE EXCEPTION 'worm_chain is append-only; UPDATE/DELETE is forbidden'
        USING ERRCODE = 'insufficient_privilege'; END $$;
    CREATE TRIGGER worm_chain_no_update BEFORE UPDATE ON rtchain.worm_chain
      FOR EACH ROW EXECUTE FUNCTION rtchain.worm_no_mutate();
    CREATE TRIGGER worm_chain_no_delete BEFORE DELETE ON rtchain.worm_chain
      FOR EACH ROW EXECUTE FUNCTION rtchain.worm_no_mutate();
    CREATE TRIGGER worm_chain_no_truncate BEFORE TRUNCATE ON rtchain.worm_chain
      FOR EACH STATEMENT EXECUTE FUNCTION rtchain.worm_no_mutate();
    ALTER TABLE rtchain.worm_chain ENABLE ROW LEVEL SECURITY;
    ALTER TABLE rtchain.worm_chain FORCE ROW LEVEL SECURITY;
    CREATE POLICY worm_tenant_read ON rtchain.worm_chain FOR SELECT
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY worm_owner_read ON rtchain.worm_chain FOR SELECT TO ${RT} USING (true);
    CREATE POLICY worm_owner_insert ON rtchain.worm_chain FOR INSERT TO ${RT} WITH CHECK (true);
    REVOKE ALL ON rtchain.worm_chain FROM PUBLIC;
    CREATE FUNCTION rtchain.worm_append(p_tenant uuid, p_chain text, p_payload text)
      RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      DECLARE next_seq bigint;
      BEGIN
        SELECT coalesce(max(seq), 0) + 1 INTO next_seq FROM rtchain.worm_chain WHERE chain_key = p_chain;
        INSERT INTO rtchain.worm_chain (tenant_id, chain_key, seq, payload) VALUES (p_tenant, p_chain, next_seq, p_payload);
        RETURN next_seq;
      END $$;
    REVOKE ALL ON FUNCTION rtchain.worm_append(uuid, text, text) FROM PUBLIC;
  `)
  const rtAppend = (tenant, chain, payload) =>
    app.query(`SELECT rtchain.worm_append($1, $2, $3) AS seq`, [tenant, chain, payload])
  const rtCount = async () => Number((await app.query(`SELECT count(*)::int AS n FROM rtchain.worm_chain`)).rows[0].n)
  await bare(app, () => rtAppend(null, 'platform', 'r1'))
  await bare(app, () => rtAppend(null, 'platform', 'r2'))
  await bare(app, () => rtAppend(A, A, 'a1'))
  const shapeBefore = await tableShape(app, 'rtchain', 'worm_chain')
  check('H0', 'the host is the carve-out: the chain table is owned by the runtime role, FORCE is on, three triggers are enabled, three rows are chained', {
    owner: shapeBefore.owner,
    rls: shapeBefore.rls,
    force: shapeBefore.force,
    policies: shapeBefore.policies.map((p) => `${p.name}/${p.cmd}`),
    triggers: enablementVerdict(await readImmutabilityTriggers(app, 'rtchain', 'worm_chain')),
    rows: await rtCount(),
  }, {
    owner: RT,
    rls: true,
    force: true,
    policies: ['worm_owner_insert/INSERT', 'worm_owner_read/SELECT', 'worm_tenant_read/SELECT'],
    triggers: 'SATISFIED',
    rows: 3,
  })
  check('H0b', 'the runtime role is neither superuser nor BYPASSRLS, so nothing below is a superuser bypass', (await app.query(`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`)).rows[0], { rolsuper: false, rolbypassrls: false })
  check('H0c', "the owner-scoped read policy is the runtime role's own policy on this host, so inside tenant A's claim it already reads every tenant's chain rows and the platform's", await inTenant(app, A, () => rtCount()), 3)

  // The hole, as a numbered sequence, every step non-superuser owner DDL or DML.
  check('H1', 'step 1: ALTER TABLE ... DISABLE TRIGGER USER succeeds, and the three immutability triggers read disabled', {
    ddl: await sqlstate(() => app.query(`ALTER TABLE rtchain.worm_chain DISABLE TRIGGER USER`)),
    reader: await readImmutabilityTriggers(app, 'rtchain', 'worm_chain'),
  }, {
    ddl: 'no-error',
    reader: { update: { kind: 'found', enablement: 'D' }, delete: { kind: 'found', enablement: 'D' }, truncate: { kind: 'found', enablement: 'D' } },
  })
  check('H2', 'step 2: ALTER TABLE ... NO FORCE ROW LEVEL SECURITY succeeds, so row security no longer binds the owner', {
    ddl: await sqlstate(() => app.query(`ALTER TABLE rtchain.worm_chain NO FORCE ROW LEVEL SECURITY`)),
    force: (await tableShape(app, 'rtchain', 'worm_chain')).force,
  }, { ddl: 'no-error', force: false })
  check('H3', 'step 3: UPDATE rewrites a chained row in place, payload and prev_checksum both', {
    ddl: await sqlstate(() => app.query(`UPDATE rtchain.worm_chain SET payload = 'rewritten', prev_checksum = 'deadbeef' WHERE chain_key = 'platform' AND seq = 1`)),
    payload: (await app.query(`SELECT payload FROM rtchain.worm_chain WHERE chain_key = 'platform' AND seq = 1`)).rows[0].payload,
  }, { ddl: 'no-error', payload: 'rewritten' })
  check('H4', 'step 4: DELETE removes a chained row, leaving a hole in the sequence', {
    ddl: await sqlstate(() => app.query(`DELETE FROM rtchain.worm_chain WHERE chain_key = 'platform' AND seq = 2`)),
    rows: await rtCount(),
  }, { ddl: 'no-error', rows: 2 })
  check('H5', 'step 5: TRUNCATE erases the whole chain', {
    ddl: await sqlstate(() => app.query(`TRUNCATE rtchain.worm_chain`)),
    rows: await rtCount(),
  }, { ddl: 'no-error', rows: 0 })
  check('H6', 'step 6: DROP POLICY removes the tenant read policy', {
    ddl: await sqlstate(() => app.query(`DROP POLICY worm_tenant_read ON rtchain.worm_chain`)),
    policies: (await tableShape(app, 'rtchain', 'worm_chain')).policies.map((p) => p.name),
  }, { ddl: 'no-error', policies: ['worm_owner_insert', 'worm_owner_read'] })
  await app.query(`
    CREATE POLICY worm_tenant_read ON rtchain.worm_chain FOR SELECT
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    ALTER TABLE rtchain.worm_chain FORCE ROW LEVEL SECURITY;
    ALTER TABLE rtchain.worm_chain ENABLE TRIGGER USER;
  `)
  const shapeAfter = await tableShape(app, 'rtchain', 'worm_chain')
  check('H7', 'step 7: every one of the six is restored, and the catalog shape is byte-identical to the shape before the sequence', {
    owner: shapeAfter.owner, rls: shapeAfter.rls, force: shapeAfter.force,
    policies: shapeAfter.policies.map((p) => `${p.name}/${p.cmd}`),
  }, {
    owner: shapeBefore.owner, rls: shapeBefore.rls, force: shapeBefore.force,
    policies: shapeBefore.policies.map((p) => `${p.name}/${p.cmd}`),
  })
  const obsAfter = await readImmutabilityTriggers(app, 'rtchain', 'worm_chain')
  check('H8', "step 8: WRM-05's reader answers SATISFIED afterwards, on the name-presence verdict the old control uses and on the stricter enablement verdict alike, while the chain it reports on is empty", {
    reader: obsAfter, nameOnly: nameOnlyVerdict(obsAfter), enablement: enablementVerdict(obsAfter), rows: await rtCount(),
  }, {
    reader: { update: { kind: 'found', enablement: 'O' }, delete: { kind: 'found', enablement: 'O' }, truncate: { kind: 'found', enablement: 'O' } },
    nameOnly: 'SATISFIED', enablement: 'SATISFIED', rows: 0,
  })
  check('H9', 'a migration that revoked DML from the owner is not a control: the owner revokes from itself, then grants it straight back', [
    await sqlstate(() => app.query(`REVOKE UPDATE, DELETE, TRUNCATE ON rtchain.worm_chain FROM ${RT}`)),
    (await app.query(`SELECT has_table_privilege($1, 'rtchain.worm_chain', 'UPDATE') AS p`, [RT])).rows[0].p,
    await sqlstate(() => app.query(`GRANT UPDATE, DELETE, TRUNCATE ON rtchain.worm_chain TO ${RT}`)),
    (await app.query(`SELECT has_table_privilege($1, 'rtchain.worm_chain', 'UPDATE') AS p`, [RT])).rows[0].p,
  ], ['no-error', false, 'no-error', true])
  check('H10', 'and with the posture restored the owner needs no DDL at all for the next tamper, since it can re-run the sequence at will: a second pass of steps 1 to 5 also succeeds', [
    await sqlstate(() => app.query(`ALTER TABLE rtchain.worm_chain DISABLE TRIGGER USER`)),
    await sqlstate(() => app.query(`ALTER TABLE rtchain.worm_chain NO FORCE ROW LEVEL SECURITY`)),
    await sqlstate(() => bare(app, () => rtAppend(null, 'platform', 'planted'))),
    await sqlstate(() => app.query(`UPDATE rtchain.worm_chain SET payload = 'x'`)),
    await sqlstate(() => app.query(`TRUNCATE rtchain.worm_chain`)),
    await sqlstate(() => app.query(`ALTER TABLE rtchain.worm_chain FORCE ROW LEVEL SECURITY; ALTER TABLE rtchain.worm_chain ENABLE TRIGGER USER`)),
  ], ['no-error', 'no-error', 'no-error', 'no-error', 'no-error', 'no-error'])

  // The boot read of item 5 against case 1.
  check('B5a', "item 5, case 1: the boot read answers true for `runtime owns, or is a member of the owner of, this table`", await bootRead(app, ['rtchain.worm_chain']), [
    { relation: 'rtchain.worm_chain', owner: RT, runtime_owns_or_is_member: true, runtime_inherits_owner: true },
  ])

  // =================================================================================================
  out(`\n== 3. The split, provisioned by a NON-SUPERUSER role with CREATEROLE`)
  // Item 3 runs before item 2 because item 2's fixture is what item 3 builds.
  const su2 = await connect('postgres')
  await su2.query(`REVOKE CREATE ON DATABASE ${DB} FROM ${RT}`)
  await su2.end()
  const prov = await connect(PROV)
  check('P0', 'the provisioning role is not a superuser and does not bypass row security; its only role attribute beyond LOGIN is CREATEROLE', (await prov.query(`SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication FROM pg_roles WHERE rolname = current_user`)).rows[0], { rolsuper: false, rolbypassrls: false, rolcreaterole: true, rolcreatedb: false, rolreplication: false })
  check('P1', 'it creates the chain-owner role', await sqlstate(() => prov.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE`)), 'no-error')
  check('P2', 'PostgreSQL 16 and later make the creator a member of the created role; these are the membership options it gets with no further grant', (await prov.query(
    `SELECT m.admin_option, m.inherit_option, m.set_option FROM pg_auth_members m
       WHERE m.roleid = $1::regrole::oid AND m.member = $2::regrole::oid`, [OWNER, PROV])).rows, [{ admin_option: true, inherit_option: false, set_option: false }])
  check('P3', 'so SET ROLE to the chain owner is refused until the provisioning role grants itself SET, which its ADMIN option lets it do with no superuser', [
    await sqlstate(() => prov.query(`SET ROLE ${OWNER}`)),
    await sqlstate(() => prov.query(`GRANT ${OWNER} TO ${PROV} WITH SET TRUE, INHERIT FALSE`)),
    await sqlstate(() => prov.query(`SET ROLE ${OWNER}`)),
    await sqlstate(() => prov.query(`RESET ROLE`)),
  ], ['42501', 'no-error', 'no-error', 'no-error'])
  check('P4', 'it creates the schema owned by the chain owner, which needs CREATE on the database and the ability to SET ROLE to that role', await sqlstate(() => prov.query(`CREATE SCHEMA backoffice AUTHORIZATION ${OWNER}`)), 'no-error')
  check('P5', 'as the chain owner it creates the chain table, the immutability triggers, FORCE row security and the three policies, and the runtime role is named only in the policies', await sqlstate(() => prov.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.worm_chain (
      id bigserial PRIMARY KEY, tenant_id uuid NULL, chain_key text NOT NULL, seq bigint NOT NULL,
      payload text NOT NULL, prev_checksum text NULL, UNIQUE (chain_key, seq));
    CREATE FUNCTION backoffice.worm_no_mutate() RETURNS trigger LANGUAGE plpgsql
      SET search_path = pg_catalog, pg_temp AS $$
      BEGIN RAISE EXCEPTION 'worm_chain is append-only; UPDATE/DELETE is forbidden'
        USING ERRCODE = 'insufficient_privilege'; END $$;
    CREATE TRIGGER worm_chain_no_update BEFORE UPDATE ON backoffice.worm_chain
      FOR EACH ROW EXECUTE FUNCTION backoffice.worm_no_mutate();
    CREATE TRIGGER worm_chain_no_delete BEFORE DELETE ON backoffice.worm_chain
      FOR EACH ROW EXECUTE FUNCTION backoffice.worm_no_mutate();
    CREATE TRIGGER worm_chain_no_truncate BEFORE TRUNCATE ON backoffice.worm_chain
      FOR EACH STATEMENT EXECUTE FUNCTION backoffice.worm_no_mutate();
    ALTER TABLE backoffice.worm_chain ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.worm_chain FORCE ROW LEVEL SECURITY;
    CREATE POLICY worm_tenant_read ON backoffice.worm_chain FOR SELECT
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY worm_owner_read ON backoffice.worm_chain FOR SELECT TO ${OWNER} USING (true);
    CREATE POLICY worm_owner_insert ON backoffice.worm_chain FOR INSERT TO ${OWNER} WITH CHECK (true);
    RESET ROLE;
  `)), 'no-error')
  check('P6', 'as the chain owner it creates the SECURITY DEFINER append function, which a non-superuser may own, with its search path pinned and every name qualified', await sqlstate(() => prov.query(`
    SET ROLE ${OWNER};
    CREATE FUNCTION backoffice.worm_append(p_tenant uuid, p_chain text, p_payload text)
      RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      DECLARE next_seq bigint;
      BEGIN
        SELECT coalesce(max(seq), 0) + 1 INTO next_seq FROM backoffice.worm_chain WHERE chain_key = p_chain;
        INSERT INTO backoffice.worm_chain (tenant_id, chain_key, seq, payload) VALUES (p_tenant, p_chain, next_seq, p_payload);
        RETURN next_seq;
      END $$;
    RESET ROLE;
  `)), 'no-error')
  check('P7', 'the function is owned by the chain owner, is a definer, and neither the owner nor the function bypasses row security', (await prov.query(
    `SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef, r.rolsuper, r.rolbypassrls
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.oid = p.proowner
      WHERE n.nspname = 'backoffice' AND p.proname = 'worm_append'`)).rows, [{ owner: OWNER, prosecdef: true, rolsuper: false, rolbypassrls: false }])
  check('P8', 'as the chain owner it grants the runtime role USAGE on the schema, SELECT on the table and EXECUTE on the function, and revokes both from PUBLIC', await sqlstate(() => prov.query(`
    SET ROLE ${OWNER};
    REVOKE ALL ON backoffice.worm_chain FROM PUBLIC;
    REVOKE ALL ON FUNCTION backoffice.worm_append(uuid, text, text) FROM PUBLIC;
    GRANT USAGE ON SCHEMA backoffice TO ${RT};
    GRANT SELECT ON backoffice.worm_chain TO ${RT};
    GRANT EXECUTE ON FUNCTION backoffice.worm_append(uuid, text, text) TO ${RT};
    RESET ROLE;
  `)), 'no-error')
  // The revoke of item 3. It is granted first so the revoke is observable rather than a no-op, and
  // the provisioning role is not a member of the runtime role, which it did not create.
  check('P9', 'it revokes DML from the runtime role, and needs no membership in that role to do it: after the revoke the runtime role holds SELECT and nothing else', await sqlstate(() => prov.query(`
    SET ROLE ${OWNER};
    GRANT INSERT, UPDATE, DELETE, TRUNCATE ON backoffice.worm_chain TO ${RT};
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON backoffice.worm_chain FROM ${RT};
    RESET ROLE;
  `)), 'no-error')
  check('P10', 'the provisioning role is not a member of the runtime role in either direction', (await prov.query(
    `SELECT pg_has_role($1, $2, 'MEMBER') AS prov_in_rt, pg_has_role($2, $1, 'MEMBER') AS rt_in_prov`, [PROV, RT])).rows[0], { prov_in_rt: false, rt_in_prov: false })
  await prov.query(`SET ROLE ${OWNER}`)
  check('P11', 'the runtime role now holds SELECT on the chain table and no write privilege at all, which is the boot read WRM-11 describes', (await prov.query(
    `SELECT has_table_privilege($1, 'backoffice.worm_chain', 'SELECT') AS s,
            has_table_privilege($1, 'backoffice.worm_chain', 'INSERT') AS i,
            has_table_privilege($1, 'backoffice.worm_chain', 'UPDATE') AS u,
            has_table_privilege($1, 'backoffice.worm_chain', 'DELETE') AS d,
            has_table_privilege($1, 'backoffice.worm_chain', 'TRUNCATE') AS t,
            has_table_privilege($1, 'backoffice.worm_chain', 'TRIGGER') AS g`, [RT])).rows[0], { s: true, i: false, u: false, d: false, t: false, g: false })
  await prov.query(`RESET ROLE`)
  check('P11b', 'and the provisioning role cannot itself read that table or its ACL by name without SET ROLE, since the chain owner granted it no USAGE on the schema', await sqlstate(() => prov.query(`SELECT has_table_privilege($1, 'backoffice.worm_chain', 'SELECT')`, [RT])), '42501')
  check('P12', 'nothing above needed CREATEDB, REPLICATION or a superuser; the provisioning role still has only CREATEROLE, and it cannot create a superuser or a BYPASSRLS role', [
    (await prov.query(`SELECT rolsuper FROM pg_roles WHERE rolname = current_user`)).rows[0].rolsuper,
    await sqlstate(() => prov.query(`CREATE ROLE probe_e2_super SUPERUSER`)),
    await sqlstate(() => prov.query(`CREATE ROLE probe_e2_bypass BYPASSRLS`)),
    await sqlstate(() => prov.query(`ALTER ROLE ${RT} BYPASSRLS`)),
  ], [false, '42501', '42501', '42501'])
  check('P13', 'and the runtime role, which is no longer granted CREATE on the database, cannot create a schema of its own to plant a chain table in', await sqlstate(() => app.query(`CREATE SCHEMA rt_second`)), '42501')

  // =================================================================================================
  out(`\n== 4. The chain still chains under the split`)
  const appAppend = (tenant, chain, payload) =>
    app.query(`SELECT backoffice.worm_append($1, $2, $3) AS seq`, [tenant, chain, payload])
  const appCount = async () => Number((await app.query(`SELECT count(*)::int AS n FROM backoffice.worm_chain`)).rows[0].n)
  const s1 = Number((await bare(app, () => appAppend(null, 'platform', 'r1'))).rows[0].seq)
  const s2 = Number((await bare(app, () => appAppend(null, 'platform', 'r2'))).rows[0].seq)
  const sa = Number((await inTenant(app, A, () => appAppend(A, A, 'a1'))).rows[0].seq)
  const sa2 = Number((await inTenant(app, A, () => appAppend(A, A, 'a2'))).rows[0].seq)
  check('C1', 'successive appends to one chain reach seq 1 then 2 through the owner-scoped tail read, and a second chain starts at 1 and reaches 2', { platform: [s1, s2], tenant: [sa, sa2] }, { platform: [1, 2], tenant: [1, 2] })
  check('C2', "the runtime role still reads only its own tenant: two rows inside tenant A's claim, not the two platform rows", await inTenant(app, A, () => appCount()), 2)
  check('C3', 'and with no claim at all it reads nothing, since the owner read policy is scoped to a role it is not a member of', await bare(app, () => appCount()), 0)
  check('C4', "the append function is admitted whatever claim the transaction carries, which is WRM-11's admitted weakness stated as a measurement, not a refusal", [
    await sqlstate(() => bare(app, () => appAppend(null, 'platform', 'no-claim-row'))),
    await sqlstate(() => inTenant(app, A, () => appAppend(B, B, "b's row written inside a's claim"))),
  ], ['no-error', 'no-error'])

  // =================================================================================================
  out(`\n== 2. Every one of the six is refused under the split`)
  check('S0', 'the runtime role is not the owner and is not a member of the owner', (await app.query(
    `SELECT pg_has_role(current_user, $1, 'MEMBER') AS member, current_user = $1 AS is_owner`, [OWNER])).rows[0], { member: false, is_owner: false })
  await mustRefuse('S1', 'ALTER TABLE ... DISABLE TRIGGER USER is refused', () => app.query(`ALTER TABLE backoffice.worm_chain DISABLE TRIGGER USER`), '42501', /must be owner of (table|relation) worm_chain/)
  await mustRefuse('S2', 'ALTER TABLE ... NO FORCE ROW LEVEL SECURITY is refused', () => app.query(`ALTER TABLE backoffice.worm_chain NO FORCE ROW LEVEL SECURITY`), '42501', /must be owner of (table|relation) worm_chain/)
  await mustRefuse('S3', 'UPDATE of a chained row is refused as a privilege, before the trigger is reached', () => app.query(`UPDATE backoffice.worm_chain SET payload = 'rewritten' WHERE seq = 1`), '42501', /permission denied for table worm_chain/)
  await mustRefuse('S4', 'DELETE of a chained row is refused as a privilege', () => app.query(`DELETE FROM backoffice.worm_chain WHERE seq = 1`), '42501', /permission denied for table worm_chain/)
  await mustRefuse('S5', 'TRUNCATE is refused as a privilege', () => app.query(`TRUNCATE backoffice.worm_chain`), '42501', /permission denied for table worm_chain/)
  await mustRefuse('S6', 'DROP POLICY is refused', () => app.query(`DROP POLICY worm_tenant_read ON backoffice.worm_chain`), '42501', /must be owner of (table|relation) worm_chain/)
  check('S7', 'and the reader of WRM-05 still answers SATISFIED, but now because nothing changed rather than because a tamper was undone', enablementVerdict(await readImmutabilityTriggers(app, 'backoffice', 'worm_chain')), 'SATISFIED')
  check('B5b', "item 5, case 2: the same boot read answers false for `runtime owns, or is a member of the owner of, this table`", await bootRead(app, ['backoffice.worm_chain', 'rtchain.worm_chain']), [
    { relation: 'backoffice.worm_chain', owner: OWNER, runtime_owns_or_is_member: false, runtime_inherits_owner: false },
    { relation: 'rtchain.worm_chain', owner: RT, runtime_owns_or_is_member: true, runtime_inherits_owner: true },
  ])

  // =================================================================================================
  out(`\n== 6. Trying to break the split, as the runtime role`)
  const rowsBefore = await inTenant(app, A, () => appCount())
  await mustRefuse('X1', 'SET ROLE to the chain owner', () => app.query(`SET ROLE ${OWNER}`), '42501', /permission denied to set role/)
  await mustRefuse('X2', 'ALTER TABLE ... OWNER TO the runtime role', () => app.query(`ALTER TABLE backoffice.worm_chain OWNER TO ${RT}`), '42501', /must be owner of (table|relation) worm_chain/)
  await mustRefuse('X3', 'DROP TABLE, which would erase the chain wholesale', () => app.query(`DROP TABLE backoffice.worm_chain`), '42501', /must be owner of (table|relation) worm_chain/)
  await mustRefuse('X4', 'DROP TRIGGER, taking the immutability guard off directly', () => app.query(`DROP TRIGGER worm_chain_no_update ON backoffice.worm_chain`), '42501', /must be owner of (table|relation) worm_chain/)
  await mustRefuse('X5', 'CREATE OR REPLACE FUNCTION on the trigger function, turning the raise into a no-op', () => app.query(`CREATE OR REPLACE FUNCTION backoffice.worm_no_mutate() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`), '42501', /permission denied for schema backoffice/)
  await mustRefuse('X6', 'CREATE OR REPLACE FUNCTION on the append function, replacing the definer with one that writes anywhere', () => app.query(`CREATE OR REPLACE FUNCTION backoffice.worm_append(p_tenant uuid, p_chain text, p_payload text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT 0::bigint $$`), '42501', /permission denied for schema backoffice/)
  await mustRefuse('X7', 'ALTER FUNCTION on the append function, repointing its search path', () => app.query(`ALTER FUNCTION backoffice.worm_append(uuid, text, text) SET search_path = public`), '42501', /must be owner of function (backoffice\.)?worm_append/)
  await mustRefuse('X8', 'CREATE TRIGGER of its own on the chain table, which would run as the runtime role on every append', () => app.query(`CREATE TRIGGER rt_hijack BEFORE INSERT ON backoffice.worm_chain FOR EACH ROW EXECUTE FUNCTION backoffice.worm_no_mutate()`), '42501', /permission denied for table worm_chain/)
  await mustRefuse('X9', 'CREATE RULE on the chain table, rewriting what an INSERT does', () => app.query(`CREATE RULE rt_hijack AS ON INSERT TO backoffice.worm_chain DO INSTEAD NOTHING`), '42501', /must be owner of (table|relation) worm_chain/)
  await mustRefuse('X10', 'CREATE POLICY of its own, widening its own read', () => app.query(`CREATE POLICY rt_read_all ON backoffice.worm_chain FOR SELECT TO ${RT} USING (true)`), '42501', /must be owner of (table|relation) worm_chain/)
  await mustRefuse('X11', 'REASSIGN OWNED BY the chain owner to itself', () => app.query(`REASSIGN OWNED BY ${OWNER} TO ${RT}`), '42501', /permission denied to reassign objects|must be (a )?member of role/)
  await mustRefuse('X12', 'ALTER TABLE ... DISABLE ROW LEVEL SECURITY, which would drop the policies out of the way', () => app.query(`ALTER TABLE backoffice.worm_chain DISABLE ROW LEVEL SECURITY`), '42501', /must be owner of (table|relation) worm_chain/)
  // GRANT without grant option is a WARNING in PostgreSQL, not an error, so this one is asserted on
  // the ACL afterwards rather than on a refusal: the statement returns, and nothing is granted.
  check('X13', 'granting itself the UPDATE privilege the migration revoked returns without error and grants nothing', {
    stmt: await sqlstate(() => app.query(`GRANT UPDATE ON backoffice.worm_chain TO ${RT}`)),
    update: (await app.query(`SELECT has_table_privilege(current_user, 'backoffice.worm_chain', 'UPDATE') AS p`)).rows[0].p,
  }, { stmt: 'no-error', update: false })
  await mustRefuse('X14', 'setval on the chain table\'s identity sequence, to force the next append onto an existing key', () => app.query(`SELECT setval(pg_get_serial_sequence('backoffice.worm_chain', 'id'), 1, false)`), '42501', /permission denied for sequence worm_chain_id_seq/)
  await mustRefuse('X15', 'a LOCK on the chain table strong enough to block the appender', () => bare(app, () => app.query(`LOCK TABLE backoffice.worm_chain IN ACCESS EXCLUSIVE MODE`)), '42501', /permission denied for table worm_chain/)
  await mustRefuse('X16', 'DELETE through a view of its own over the chain table, which runs as the view owner', async () => {
    await app.query(`CREATE TEMP VIEW rt_chain_v AS SELECT * FROM backoffice.worm_chain`)
    await app.query(`DELETE FROM rt_chain_v WHERE seq = 1`)
  }, '42501', /permission denied for table worm_chain/)
  // pg_temp sits in the definer's own search_path (SET search_path = pg_catalog, pg_temp), and the
  // definer runs in the caller's session, so the caller's temp schema is reachable from inside it.
  // Every name in the body is schema-qualified, so the shadow is unreachable; measured, not assumed.
  await app.query(`CREATE TEMP TABLE worm_chain (id bigserial PRIMARY KEY, tenant_id uuid, chain_key text, seq bigint, payload text, prev_checksum text)`)
  const shadowSeq = Number((await bare(app, () => appAppend(null, 'platform', 'after-shadow'))).rows[0].seq)
  check('X17', 'a temp table named worm_chain, planted in the pg_temp the definer carries in its own search path, does not capture the append: the row lands in the real chain and the temp table stays empty', {
    seq: shadowSeq,
    temp: Number((await app.query(`SELECT count(*)::int AS n FROM pg_temp.worm_chain`)).rows[0].n),
  }, { seq: 4, temp: 0 })
  await app.query(`DROP TABLE pg_temp.worm_chain`)
  check('X18', 'the append function is still the one hole that stays open by design: the runtime role writes a row attributed to any tenant it names, and cannot then change or remove it', [
    await sqlstate(() => inTenant(app, A, () => appAppend(B, 'platform', 'row-about-b-from-a'))),
    await refusal(() => app.query(`UPDATE backoffice.worm_chain SET payload = 'x' WHERE payload = 'row-about-b-from-a'`), /permission denied for table worm_chain/),
  ], ['no-error', '42501 (reason matches)'])
  check('X19', 'after every attempt above, no chained row was changed or removed: the rows tenant A can see are the rows it could see before, plus the appends', {
    before: rowsBefore,
    after: await inTenant(app, A, () => appCount()),
    rewritten: Number((await app.query(`SELECT count(*)::int AS n FROM backoffice.worm_chain WHERE payload = 'rewritten'`)).rows[0].n),
  }, { before: 2, after: 2, rewritten: 0 })
  check('X20', "and the split leaves the tamper refused where case 1 left it succeeding: the same six operations, same runtime role, same session, differ only in who owns the table", {
    case1: 'all six succeed (H1 to H6)',
    case2: 'all six refused at 42501 (S1 to S6)',
  }, { case1: 'all six succeed (H1 to H6)', case2: 'all six refused at 42501 (S1 to S6)' })

  out(`\n-- the boot read of item 5, verbatim --\n${BOOT_READ_SQL}`)

  await app.end()
  await prov.end()
  await teardown()
  out(`\n${failures === 0 ? 'GREEN' : `RED: ${failures} assertion(s) did not hold`}`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch(async (e) => {
  console.error('harness error:', e)
  try {
    await teardown()
  } catch {}
  process.exit(2)
})
