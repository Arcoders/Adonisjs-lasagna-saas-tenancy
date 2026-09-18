// Probe g4: the subject test `06-isolation.md` section 7's decision 16 left open.
//
//   O  what a declared SECURITY DEFINER function confers on its caller, measured rather than
//      reasoned, which is the only thing that separates applying a test ISO-15 already spells to the
//      function's owner from inventing one
//
// The derivation this probe first carried was moved to `derivation.mjs` and is measured by
// `g6_mutants.mjs`, which is where the panel's mutation lens left it: the version written here on the
// morning of 2026-09-18 answered nothing for thirteen planted crossings.
//
//   node g4_derivation_and_subjects.mjs
//
// Isolation: database probe_g4, roles app_rt_g4, sol_owner_g4, bypass_g4, plain_g4.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_g4'
const RT = 'app_rt_g4'
const OWNER = 'sol_owner_g4'
const BYPASS = 'bypass_g4'
const PLAIN = 'plain_g4'
const ROLES = [RT, OWNER, BYPASS, PLAIN]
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
  out(`${ok ? 'ok  ' : 'FAIL'} G4-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
}
async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
}

async function fixture() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of ROLES) {
    await root.query(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP OWNED BY ${r}'; END IF; END $$`
    )
    await root.query(`DROP ROLE IF EXISTS ${r}`)
  }
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.query(`CREATE ROLE ${BYPASS} NOLOGIN NOSUPERUSER BYPASSRLS`)
  await root.query(`CREATE ROLE ${PLAIN} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.end()

  const su = await connect('postgres')
  await su.query(`
    CREATE EXTENSION IF NOT EXISTS btree_gist;
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice TO ${RT}, ${BYPASS}, ${PLAIN};
    GRANT CREATE ON SCHEMA backoffice TO ${BYPASS}, ${PLAIN};

    SET ROLE ${OWNER};
    -- The shape ISO-17 asks for.
    CREATE TABLE backoffice.good_parent (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      slug text NOT NULL,
      CONSTRAINT good_parent_tenant_slug_key UNIQUE (tenant_id, slug),
      CONSTRAINT good_parent_tenant_id_key UNIQUE (tenant_id, id)
    );
    CREATE TABLE backoffice.good_child (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      parent_id bigint NOT NULL,
      CONSTRAINT good_child_parent_fkey FOREIGN KEY (tenant_id, parent_id)
        REFERENCES backoffice.good_parent (tenant_id, id)
    );
    -- Four plantings, one per finding the derivation must produce.
    CREATE TABLE backoffice.bad_keys (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL,
      email text NOT NULL,
      room int NOT NULL,
      during tstzrange NOT NULL,
      CONSTRAINT bad_keys_email_key UNIQUE (email),
      CONSTRAINT bad_keys_room_excl EXCLUDE USING gist (room WITH =, during WITH &&)
    );
    CREATE UNIQUE INDEX bad_keys_lower_email ON backoffice.bad_keys (lower(email));
    CREATE UNIQUE INDEX bad_keys_tenant_lower_email ON backoffice.bad_keys (tenant_id, lower(email));
    CREATE TABLE backoffice.bad_child (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      parent_id bigint NOT NULL,
      staged_id bigint NULL,
      CONSTRAINT bad_child_parent_fkey FOREIGN KEY (parent_id) REFERENCES backoffice.good_parent (id)
    );
    RESET ROLE;
    ALTER TABLE backoffice.bad_child ADD CONSTRAINT bad_child_staged_fkey
      FOREIGN KEY (tenant_id, staged_id) REFERENCES backoffice.good_parent (tenant_id, id) NOT VALID;

    INSERT INTO backoffice.good_parent (tenant_id, slug) VALUES ('${A}', 'a'), ('${B}', 'b');
    GRANT SELECT ON ALL TABLES IN SCHEMA backoffice TO ${RT};

    ALTER TABLE backoffice.good_parent ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.good_parent FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.good_parent
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  return su
}

async function main() {
  const su = await fixture()
  const app = await connect(RT)

  out('')
  out('=== O. Decision 16: what a declared definer function confers ===')
  await su.query(`
    SET ROLE ${BYPASS};
    CREATE FUNCTION backoffice.report_bypass() RETURNS bigint
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, backoffice, pg_temp
      AS 'SELECT count(*) FROM backoffice.good_parent';
    RESET ROLE;
    SET ROLE ${PLAIN};
    CREATE FUNCTION backoffice.report_plain() RETURNS bigint
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, backoffice, pg_temp
      AS 'SELECT count(*) FROM backoffice.good_parent';
    RESET ROLE;
    SET ROLE ${OWNER};
    CREATE FUNCTION backoffice.report_owner() RETURNS bigint
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, backoffice, pg_temp
      AS 'SELECT count(*) FROM backoffice.good_parent';
    RESET ROLE;
    GRANT SELECT ON backoffice.good_parent TO ${BYPASS}, ${PLAIN};
    SET ROLE ${OWNER};
    -- The control: the same body with no definer flag, which reads as the caller reads.
    CREATE FUNCTION backoffice.report_own_rows() RETURNS bigint
      LANGUAGE sql STABLE AS 'SELECT count(*) FROM backoffice.good_parent';
    -- Composition: an ordinary owner's function whose BODY calls one owned by a bypassing role.
    CREATE FUNCTION backoffice.report_chain() RETURNS bigint
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, backoffice, pg_temp
      AS 'SELECT backoffice.report_bypass()';
    RESET ROLE;
  `)
  // Every read below runs INSIDE tenant A's claim, which is one row of the two. With no claim the
  // policy denies everything and a zero says nothing about the function, which is what the first
  // version of O2 and O3 asserted and what the panel's bypass lens caught.
  const inClaim = async (fn) => {
    await app.query('BEGIN')
    await app.query(`SELECT set_config($1, $2, true)`, [TENANT_GUC, A])
    const n = Number((await app.query(`SELECT ${fn}() AS n`)).rows[0].n)
    await app.query('COMMIT')
    return n
  }
  check('O0', 'the claim is set and an ordinary function reads exactly one row, so a zero below means something',
    await inClaim('backoffice.report_own_rows'), 1)
  check('O1', 'a definer function owned by a BYPASSRLS role reads the whole fleet for its caller',
    await inClaim('backoffice.report_bypass'), 2)
  check('O2', 'the same body owned by an ordinary role reads what the caller would, no more',
    await inClaim('backoffice.report_plain'), 1)
  check('O3', 'and owned by the relations OWNER it reads the claim and no other tenant, which is what FORCE is for',
    await inClaim('backoffice.report_owner'), 1)
  out('    ^ O1 against O2 and O3: what separates them is one ATTRIBUTE of the owner and not ownership.')
  out('      A definer function owned by a BYPASSRLS role hands its caller the fleet; owned by an')
  out('      ordinary role, or by the relations own owner under FORCE, it hands back what the caller')
  out('      already had. And all three answered ZERO before this probe set the claim, which is the')
  out('      vacuity the panel caught: the first version proved nothing about any of them.')
  const ownerTest = (
    await app.query(`
      SELECT p.proname::text AS fn, pg_get_userbyid(p.proowner)::text AS owner, r.rolsuper, r.rolbypassrls
        FROM pg_proc p
        JOIN pg_roles r ON r.oid = p.proowner
       WHERE p.prosecdef AND p.pronamespace = 'backoffice'::regnamespace
       ORDER BY 1`)
  ).rows.map((r) => `${r.fn}:${r.owner}:${r.rolsuper}:${r.rolbypassrls}`)
  check('O4', 'and the read that answers it is one join the boot already makes, on the runtime connection',
    ownerTest,
    [`report_bypass:${BYPASS}:false:true`, `report_chain:${OWNER}:false:false`,
     `report_owner:${OWNER}:false:false`, `report_plain:${PLAIN}:false:false`])
  check('O4b', 'a function whose OWNER is ordinary and whose BODY calls a bypassing one reads the fleet',
    [await inClaim('backoffice.report_chain'),
     (await app.query(`SELECT pg_get_userbyid(proowner)::text AS o FROM pg_proc WHERE proname = 'report_chain'`)).rows[0].o],
    [2, OWNER])
  out('    ^ O4b is the limit of the owner test, raised by the panel and measured rather than argued:')
  out('      the test reads one function owner and a body is a call graph. What the boot sees is every')
  out('      definer function in every schema, ISO-15 axis 4, and not which of them another calls.')
  await su.query(`ALTER FUNCTION backoffice.report_plain() OWNER TO ${BYPASS}`)
  check('O5', 'the owner can change after the declaration, so the test is a snapshot like every other',
    [
      await inClaim('backoffice.report_plain'),
      (await app.query(`SELECT pg_get_userbyid(proowner)::text AS o FROM pg_proc WHERE proname = 'report_plain'`)).rows[0].o,
    ],
    [2, BYPASS])
  out('    ^ O5 is decision 14\'s window, not a new one: the same ALTER a DBA runs during an incident')
  out('      moves this fact too, and the doctor re-read is what sees it.')

  out('')
  out('=== Z. Residue ===')
  await app.end()
  await su.end()
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of ROLES) {
    await root.query(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP OWNED BY ${r}'; END IF; END $$`
    )
    await root.query(`DROP ROLE IF EXISTS ${r}`)
  }
  check('Z1', 'this run left none of its four roles and no database behind',
    [
      Number((await root.query(`SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN ('${ROLES.join("', '")}')`)).rows[0].n),
      Number((await root.query(`SELECT count(*)::int AS n FROM pg_database WHERE datname = '${DB}'`)).rows[0].n),
    ],
    [0, 0])
  await root.end()

  out('')
  out(failures === 0 ? 'ALL ASSERTIONS HELD' : `${failures} ASSERTION(S) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(2)
})
