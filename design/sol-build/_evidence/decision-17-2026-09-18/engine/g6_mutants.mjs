// Probe g6: the panel's mutation lens, reproduced and adjudicated.
//
// The lens handed `DERIVATION_V1` sixteen declared relations carrying thirteen planted crossings and
// got back ONE finding, and that finding was a key that is correct. This probe plants the same shapes
// in its own fixture and measures three things per shape: that the engine crosses the tenant boundary,
// that the first derivation answers nothing, and that the second answers by name. A record that showed
// only the repaired query would prove nothing about the repair.
//
// Two of the lens's findings are adjudicated the other way here, by running them, which is what the
// closing round of 2026-09-18 learned to do before applying a report:
//   R1  the NULLS NOT DISTINCT collision needs a policy ISO-14 does not render
//   R2  the key that separates on a column the policy does not read is real and is ISO-13's subject,
//       not this derivation's, and the derivation stays silent on purpose
//
//   node g6_mutants.mjs
//
// Isolation: database probe_g6, roles app_rt_g6, sol_owner_g6.
import { createRequire } from 'node:module'
import { DERIVATION_V1, derivationV2 } from './derivation.mjs'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_g6'
const RT = 'app_rt_g6'
const OWNER = 'sol_owner_g6'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TENANT_GUC = 'app.backoffice_tenant_id'
const V2 = derivationV2('backoffice')

let failures = 0
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  out(`${ok ? 'ok  ' : 'FAIL'} G6-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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
async function asTenant(conn, tenant, fn) {
  await conn.query('BEGIN')
  try {
    await conn.query(`SELECT set_config($1, $2, true)`, [TENANT_GUC, tenant])
    const r = await fn()
    await conn.query('COMMIT')
    return r
  } catch (e) {
    await conn.query('ROLLBACK')
    throw e
  }
}

let su
let app

/** Every finding either derivation produces for one object, as `kind` strings. */
async function findings(sql, object) {
  const rows = (await app.query(sql)).rows
  // The sequential-surrogate line is an inventory fact about a relation and not a finding about the
  // object under test, so it is filtered here and asserted where it is the subject, in section JJ.
  return rows.filter((r) => r.obj.includes(object)).map((r) => r.finding)
    .filter((k) => k !== 'surrogate-key-sequential').sort()
}
async function v1(object) {
  try {
    return await findings(DERIVATION_V1, object)
  } catch (e) {
    return [`RAISED ${e.code}`]
  }
}
async function v2(object) {
  try {
    return await findings(V2, object)
  } catch (e) {
    return [`RAISED ${e.code}`]
  }
}

/** Declare a relation the way ISO-01's registration would, per-tenant unless `tenantCol` is null. */
async function declare(relname, tenantCol = 'tenant_id', tenantNull = 'not-null') {
  await su.query(`INSERT INTO public.sol_declared (relname, tenant_col, tenant_null) VALUES ($1, $2, $3)`,
    [relname, tenantCol, tenantNull])
}
/** The tenant policy every per-tenant relation of this fixture carries, copied from g1. */
async function policy(relname) {
  await su.query(`
    ALTER TABLE ${relname} ENABLE ROW LEVEL SECURITY;
    ALTER TABLE ${relname} FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON ${relname}
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    GRANT SELECT, INSERT, UPDATE, DELETE ON ${relname} TO ${RT};
  `)
}

async function fixture() {
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of [RT, OWNER]) {
    await root.query(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP OWNED BY ${r}'; END IF; END $$`
    )
    await root.query(`DROP ROLE IF EXISTS ${r}`)
  }
  await root.query(`CREATE DATABASE ${DB}`)
  await root.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE NOCREATEDB`)
  await root.query(`CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS`)
  await root.end()

  su = await connect('postgres')
  await su.query(`
    CREATE EXTENSION IF NOT EXISTS btree_gist;
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice TO ${RT};
    CREATE TABLE public.sol_declared (relname text PRIMARY KEY, tenant_col name NULL, tenant_null text NULL);
    GRANT SELECT ON public.sol_declared TO ${RT};
    SET ROLE ${OWNER};
    -- The shape ISO-17 asks for, so the null mutants have a subject.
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
    RESET ROLE;
  `)
  await declare('backoffice.good_parent')
  await declare('backoffice.good_child')
  await policy('backoffice.good_parent')
  await policy('backoffice.good_child')
  await su.query(`INSERT INTO backoffice.good_parent (tenant_id, slug) VALUES ('${A}', 'a'), ('${B}', 'b')`)
}

async function main() {
  await fixture()
  app = await connect(RT)

  out('')
  out('=== P. The two derivations over a schema that is already right ===')
  check('P0', 'the first derivation answers nothing over the good pair, and so does the second',
    [await v1('good_'), await v2('good_')], [[], []])

  out('')
  out('=== M1. A caller-supplied column whose default merely MENTIONS a generator ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m1 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      slug text NOT NULL DEFAULT gen_random_uuid()::text,
      CONSTRAINT m1_slug_key UNIQUE (slug));
    RESET ROLE;`)
  await declare('backoffice.m1')
  await policy('backoffice.m1')
  await asTenant(app, B, () => app.query(`INSERT INTO backoffice.m1 (tenant_id, slug) VALUES ($1, 'acme')`, [B]))
  check('M1a', 'the engine crosses: A cannot take the slug B holds',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.m1 (tenant_id, slug) VALUES ($1, 'acme')`, [A]))),
    '23505')
  check('M1b', 'v1 is silent, because its exemption fired on the text of a default',
    await v1('m1_slug_key'), [])
  check('M1c', 'v2 names it, because only a PRIMARY key one column wide is ever exempt',
    await v2('m1_slug_key'), ['unique-key-fleet-wide'])

  out('')
  out('=== M2. GENERATED BY DEFAULT AS IDENTITY on a secondary unique key ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m2 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      invoice_no bigint GENERATED BY DEFAULT AS IDENTITY,
      CONSTRAINT m2_invoice_key UNIQUE (invoice_no));
    RESET ROLE;`)
  await declare('backoffice.m2')
  await policy('backoffice.m2')
  await asTenant(app, B, () => app.query(`INSERT INTO backoffice.m2 (tenant_id, invoice_no) VALUES ($1, 9001)`, [B]))
  check('M2a', 'the engine crosses: A cannot write the invoice number B wrote',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.m2 (tenant_id, invoice_no) VALUES ($1, 9001)`, [A]))),
    '23505')
  check('M2b', 'v1 is silent', await v1('m2_invoice_key'), [])
  check('M2c', 'v2 names it', await v2('m2_invoice_key'), ['unique-key-fleet-wide'])

  out('')
  out('=== M3. A default that is a STRING LITERAL containing the word nextval ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m3 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      external_key text NOT NULL DEFAULT 'nextval-pending',
      CONSTRAINT m3_external_key UNIQUE (external_key));
    RESET ROLE;`)
  await declare('backoffice.m3')
  await policy('backoffice.m3')
  await asTenant(app, B, () => app.query(`INSERT INTO backoffice.m3 (tenant_id, external_key) VALUES ($1, 'ERP-77')`, [B]))
  check('M3a', 'the engine crosses',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.m3 (tenant_id, external_key) VALUES ($1, 'ERP-77')`, [A]))),
    '23505')
  check('M3b', 'v1 is silent, because an unanchored regex matched a literal', await v1('m3_external_key'), [])
  check('M3c', 'v2 names it', await v2('m3_external_key'), ['unique-key-fleet-wide'])

  out('')
  out('=== M4. The tenant column as an INCLUDE payload, which is not a key column ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m4 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      email text NOT NULL,
      note text NULL);
    CREATE UNIQUE INDEX m4_include_email ON backoffice.m4 (email) INCLUDE (tenant_id, note);
    RESET ROLE;`)
  await declare('backoffice.m4')
  await policy('backoffice.m4')
  await asTenant(app, B, () => app.query(`INSERT INTO backoffice.m4 (tenant_id, email) VALUES ($1, 'x@y.z')`, [B]))
  check('M4a', 'the engine crosses',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.m4 (tenant_id, email) VALUES ($1, 'x@y.z')`, [A]))),
    '23505')
  check('M4b', 'v1 is silent, because it read the payload columns as if they were key columns',
    await v1('m4_include_email'), [])
  check('M4c', 'v2 names it, because it reads indkey only up to indnkeyatts',
    await v2('m4_include_email'), ['unique-key-fleet-wide'])

  out('')
  out('=== M5. A composite key whose two column lists are TRANSPOSED ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m5_parent (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL,
      CONSTRAINT m5_parent_tenant_id_key UNIQUE (tenant_id, id));
    CREATE TABLE backoffice.m5_child (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      parent_id uuid NOT NULL,
      CONSTRAINT m5_child_fkey FOREIGN KEY (parent_id, tenant_id)
        REFERENCES backoffice.m5_parent (tenant_id, id));
    RESET ROLE;`)
  await declare('backoffice.m5_parent')
  await declare('backoffice.m5_child')
  await policy('backoffice.m5_parent')
  await policy('backoffice.m5_child')
  // The transposition makes the engine compare the child's parent_id against the parent's TENANT
  // column and the child's tenant_id against the parent's id. So the row that satisfies A's write is
  // one of B's whose id happens to be A's tenant uuid, which B creates in the ordinary course.
  await su.query(`INSERT INTO backoffice.m5_parent (id, tenant_id) VALUES ('${A}', '${B}')`)
  check('M5a', 'the engine crosses: A writes a child whose reference resolves to a row of B\'s',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.m5_child (tenant_id, parent_id) VALUES ($1, $2)`, [A, B]))
    ),
    'no-error')
  check('M5b', 'and A reads no row of that parent at all',
    await asTenant(app, A, async () => (await app.query(`SELECT count(*)::int AS n FROM backoffice.m5_parent`)).rows[0].n),
    0)
  check('M5c', 'v1 is silent, because it tested the two lists for a name and never for a position',
    await v1('m5_child_fkey'), [])
  check('M5d', 'v2 names it', await v2('m5_child_fkey'), ['reference-without-tenant'])

  out('')
  out('=== M6 and M7. A relation no model registered, on both ends of a reference ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.sat_parent (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      slug text NOT NULL,
      CONSTRAINT sat_parent_slug_key UNIQUE (slug));
    CREATE TABLE backoffice.m6_child (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      sat_id bigint NOT NULL REFERENCES backoffice.sat_parent (id));
    CREATE TABLE backoffice.sat_child (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      parent_id bigint NOT NULL REFERENCES backoffice.good_parent (id) ON DELETE CASCADE);
    RESET ROLE;`)
  await declare('backoffice.m6_child')
  await policy('backoffice.m6_child')
  await policy('backoffice.sat_parent')
  await policy('backoffice.sat_child')
  const satRow = Number(
    (await su.query(`INSERT INTO backoffice.sat_parent (tenant_id, slug) VALUES ('${B}', 'b-sat') RETURNING id`)).rows[0].id
  )
  check('M6a', 'the engine crosses through the unregistered parent: A references a row of B\'s',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.m6_child (tenant_id, sat_id) VALUES ($1, $2)`, [A, satRow]))
    ),
    'no-error')
  check('M6b', 'v1 is silent on both the reference and the unregistered relation\'s own key',
    [await v1('m6_child_sat_id_fkey'), await v1('sat_parent_slug_key')], [[], []])
  check('M6c', 'v2 names the relation nobody declared', await v2('sat_parent'), ['relation-not-declared'])
  check('M6d', 'and names the reference into it, read from the declared child’s end',
    await v2('m6_child_sat_id_fkey'), ['reference-to-undeclared-relation'])
  // The cascade, through an unregistered CHILD of a declared parent.
  const goodB = Number((await su.query(`SELECT id FROM backoffice.good_parent WHERE slug = 'b'`)).rows[0].id)
  await asTenant(app, A, () => app.query(`INSERT INTO backoffice.sat_child (tenant_id, parent_id) VALUES ($1, $2)`, [A, goodB]))
  const before = await asTenant(app, A, async () =>
    (await app.query(`SELECT count(*)::int AS n FROM backoffice.sat_child`)).rows[0].n)
  await asTenant(app, B, () => app.query(`DELETE FROM backoffice.good_parent WHERE slug = 'b'`))
  const after = await asTenant(app, A, async () =>
    (await app.query(`SELECT count(*)::int AS n FROM backoffice.sat_child`)).rows[0].n)
  check('M7a', 'the cross-tenant WRITE of G1-D4 reproduces through an unregistered child', [before, after], [1, 0])
  check('M7b', 'v1 is silent', await v1('sat_child'), [])
  check('M7c', 'v2 names the relation and the reference out of it, which is the only shape the one',
    await v2('sat_child'), ['reference-from-undeclared-relation', 'relation-not-declared'])

  out('')
  out('=== M8. The constraint lives on a PARTITION ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m8 (
      id bigint GENERATED ALWAYS AS IDENTITY,
      tenant_id uuid NOT NULL,
      region text NOT NULL,
      email text NOT NULL,
      PRIMARY KEY (id, region)) PARTITION BY LIST (region);
    CREATE TABLE backoffice.m8_eu PARTITION OF backoffice.m8 FOR VALUES IN ('eu');
    CREATE UNIQUE INDEX m8_eu_email ON backoffice.m8_eu (email);
    RESET ROLE;`)
  await declare('backoffice.m8')
  await policy('backoffice.m8')
  await su.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.m8_eu TO ${RT}`)
  await asTenant(app, B, () => app.query(`INSERT INTO backoffice.m8 (tenant_id, region, email) VALUES ($1, 'eu', 'p@q.r')`, [B]))
  check('M8a', 'the engine crosses inside the partition',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.m8 (tenant_id, region, email) VALUES ($1, 'eu', 'p@q.r')`, [A]))),
    '23505')
  check('M8b', 'v1 is silent, because the index hangs off the partition and not the declared relation',
    await v1('m8_eu_email'), [])
  check('M8c', 'v2 names it, because the declared set is closed over pg_inherits before it is used',
    await v2('m8_eu_email'), ['unique-key-fleet-wide'])

  out('')
  out('=== M9. An exclusion constraint carrying the tenant column with the WRONG operator ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m9 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      room int NOT NULL,
      during tstzrange NOT NULL,
      CONSTRAINT m9_excl EXCLUDE USING gist (tenant_id WITH <>, room WITH =, during WITH &&));
    RESET ROLE;`)
  await declare('backoffice.m9')
  await policy('backoffice.m9')
  await asTenant(app, A, () => app.query(`INSERT INTO backoffice.m9 (tenant_id, room, during) VALUES ($1, 7, tstzrange('2026-10-01','2026-10-02'))`, [A]))
  check('M9a', 'it does not constrain inside the tenant: A double-books its own room',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.m9 (tenant_id, room, during) VALUES ($1, 7, tstzrange('2026-10-01','2026-10-02'))`, [A]))),
    'no-error')
  check('M9b', 'and it constrains ACROSS tenants, which is the defect inverted',
    await sqlstateOf(() => asTenant(app, B, () => app.query(`INSERT INTO backoffice.m9 (tenant_id, room, during) VALUES ($1, 7, tstzrange('2026-10-01','2026-10-02'))`, [B]))),
    '23P01')
  check('M9c', 'v1 is silent, because it read the columns and never the operators', await v1('m9_excl'), [])
  check('M9d', 'v2 names it', await v2('m9_excl'), ['exclusion-without-tenant-equality'])

  out('')
  out('=== M12. A referential action that rewrites the tenant column ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m12_parent (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      CONSTRAINT m12_parent_tenant_id_key UNIQUE (tenant_id, id));
    CREATE TABLE backoffice.m12_child (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NULL,
      parent_id bigint NULL,
      note text NOT NULL,
      CONSTRAINT m12_child_fkey FOREIGN KEY (tenant_id, parent_id)
        REFERENCES backoffice.m12_parent (tenant_id, id) ON DELETE SET NULL);
    RESET ROLE;`)
  await declare('backoffice.m12_parent')
  await declare('backoffice.m12_child', 'tenant_id', 'shared-default')
  await policy('backoffice.m12_parent')
  await su.query(`
    ALTER TABLE backoffice.m12_child ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.m12_child FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.m12_child
      USING (tenant_id IS NULL OR (tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.m12_child TO ${RT};`)
  const aParent = Number(
    (await su.query(`INSERT INTO backoffice.m12_parent (tenant_id) VALUES ('${A}') RETURNING id`)).rows[0].id
  )
  await asTenant(app, A, () => app.query(`INSERT INTO backoffice.m12_child (tenant_id, parent_id, note) VALUES ($1, $2, 'A private note')`, [A, aParent]))
  await asTenant(app, A, () => app.query(`DELETE FROM backoffice.m12_parent WHERE id = $1`, [aParent]))
  check('M12a', 'A deleting its OWN parent makes the engine rewrite A\'s tenant column to null',
    (await su.query(`SELECT tenant_id IS NULL AS stripped, note FROM backoffice.m12_child`)).rows.map((r) => [r.stripped, r.note]),
    [[true, 'A private note']])
  check('M12b', 'and tenant B now reads the row, under a shared-default policy that admits a null tenant',
    await asTenant(app, B, async () => (await app.query(`SELECT note FROM backoffice.m12_child`)).rows.map((r) => r.note)),
    ['A private note'])
  check('M12c', 'v1 is silent, because it never read the referential action', await v1('m12_child_fkey'), [])
  check('M12d', 'v2 refuses it on every meaning, because the composite key is what put the tenant in it',
    await v2('m12_child_fkey'), ['reference-action-writes-tenant'])
  out('    ^ M12 is the prescribed remedy turned into the delivery mechanism: the composite key is')
  out('      exactly the shape ISO-17 asks for, and ON DELETE SET NULL with no column list strips the')
  out('      attribution off a row and drops it in the pool a shared-default relation shows everybody.')

  out('')
  out('=== M13 and M14. A false positive, and a declared relation that is gone ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.m13 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      email text NOT NULL,
      CONSTRAINT m13_trailing_key UNIQUE (email, tenant_id));
    RESET ROLE;`)
  await declare('backoffice.m13')
  await policy('backoffice.m13')
  await asTenant(app, B, () => app.query(`INSERT INTO backoffice.m13 (tenant_id, email) VALUES ($1, 'shared@x.y')`, [B]))
  check('M13a', 'the key separates: A takes the same address B holds',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.m13 (tenant_id, email) VALUES ($1, 'shared@x.y')`, [A]))),
    'no-error')
  check('M13b', 'v1 reports it anyway, which is the only finding the lens\'s whole run produced',
    await v1('m13_trailing_key'), ['unique-key-without-tenant'])
  check('M13c', 'v2 is silent, because it reads every key column and not all but the last',
    await v2('m13_trailing_key'), [])
  await su.query(`DROP TABLE backoffice.m13`)
  check('M14a', 'a declared relation that no longer exists takes the WHOLE of v1 down with 42P01',
    await v1('anything'), ['RAISED 42P01'])
  check('M14b', 'and is a finding of its own in v2, which resolves names rather than casting them',
    await v2('backoffice.m13'), ['declared-relation-missing'])
  // Left in place, v1 raises for every section below this one, which is M14a's point and not a
  // property the sections after it should inherit.
  await su.query(`DELETE FROM public.sol_declared WHERE relname = 'backoffice.m13'`)

  out('')
  out('=== S. The audit chain sol itself owns, which three lenses found this pass reporting ===')
  await su.query(`
    SET ROLE ${OWNER};
    -- WRM-10's shape, copied from 13-audit-worm.md: the uniqueness is (chain_key, seq) and the
    -- chain key is rendered tenant:<id> or platform, so the tenant is IN the key and not AS a column.
    CREATE TABLE backoffice.worm_ledger (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NULL,
      chain_key text NOT NULL,
      seq bigint NOT NULL,
      CONSTRAINT worm_ledger_chain_seq_uq UNIQUE (chain_key, seq));
    RESET ROLE;
    ALTER TABLE backoffice.worm_ledger ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.worm_ledger FORCE ROW LEVEL SECURITY;
    -- ISO-13: a member of IMMUTABLE_TABLES carries a FOR SELECT tenant policy under every meaning,
    -- and WRM-11 appends through a definer function, so the runtime role holds SELECT and nothing else.
    CREATE POLICY t ON backoffice.worm_ledger FOR SELECT
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    GRANT SELECT ON backoffice.worm_ledger TO ${RT};`)
  await declare('backoffice.worm_ledger', 'tenant_id', 'unattributed')
  check('S1', 'v1 reports the chain table sol itself owns, on every host, which three lenses measured',
    await v1('worm_ledger'), ['unique-key-without-tenant'])
  check('S2', 'and the repair it points at is refused by WRM-09, whose boot check reads exactly (chain_key, seq)',
    (await su.query(`SELECT count(*)::int AS n FROM pg_constraint c
       WHERE c.conrelid = 'backoffice.worm_ledger'::regclass AND c.contype = 'u'
         AND (SELECT array_agg(a.attname ORDER BY a.attname) FROM unnest(c.conkey) k
                JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k) = ARRAY['chain_key','seq']::name[]`)).rows[0].n,
    1)
  check('S3', 'v2 is silent, and not by naming the table: the runtime role cannot INSERT, so no caller collides',
    await v2('worm_ledger'), [])
  check('S4', 'the exemption is a privilege read and nothing else, so granting INSERT brings the line back',
    await (async () => {
      await su.query(`GRANT INSERT ON backoffice.worm_ledger TO ${RT}`)
      const r = await v2('worm_ledger')
      await su.query(`REVOKE INSERT ON backoffice.worm_ledger FROM ${RT}`)
      return r
    })(),
    ['unique-key-fleet-wide'])
  out('    ^ S3 with S4: the qualifier the statement always carried, a key A CALLER CAN COLLIDE WITH, is')
  out('      derivable. The first version wrote the qualifier in prose and implemented every unique index.')

  out('')
  out('=== T. The staged path failing, which the derivation read as success ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.t1 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      email text NOT NULL);
    RESET ROLE;`)
  await declare('backoffice.t1')
  await policy('backoffice.t1')
  await su.query(`INSERT INTO backoffice.t1 (tenant_id, email) VALUES ('${A}', 'dup@x.y'), ('${B}', 'dup@x.y')`)
  const concurrent = await sqlstateOf(() =>
    su.query(`CREATE UNIQUE INDEX CONCURRENTLY t1_email_uq ON backoffice.t1 (email)`))
  check('T1', 'a concurrent build of the key the host is repairing fails on rows the host already holds',
    concurrent, '23505')
  check('T2', 'and leaves an index that is unique, live and NOT valid',
    (await su.query(`SELECT indisunique, indislive, indisvalid FROM pg_index WHERE indexrelid = 'backoffice.t1_email_uq'::regclass`)).rows
      .map((r) => [r.indisunique, r.indislive, r.indisvalid]),
    [[true, true, false]])
  check('T3', 'v1 reads that invalid index as a key and reports it as if it constrained',
    await v1('t1_email_uq'), ['unique-key-without-tenant'])
  check('T4', 'v2 names it for what it is, an index that enforces nothing',
    await v2('t1_email_uq'), ['unique-index-invalid'])
  check('T5', 'and it does enforce nothing, which is why the kind is its own',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.t1 (tenant_id, email) VALUES ($1, 'dup@x.y')`, [A]))),
    'no-error')

  out('')
  out('=== R. The two findings this probe adjudicates the OTHER way ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.r1 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NULL,
      slug text NOT NULL,
      CONSTRAINT r1_key UNIQUE NULLS NOT DISTINCT (tenant_id, slug));
    RESET ROLE;
    ALTER TABLE backoffice.r1 ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.r1 FORCE ROW LEVEL SECURITY;
    -- ISO-14's shared-default rendering: a tenant READS a null row and may not WRITE one.
    CREATE POLICY r_sel ON backoffice.r1 FOR SELECT
      USING (tenant_id IS NULL OR (tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    CREATE POLICY r_ins ON backoffice.r1 FOR INSERT
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    GRANT SELECT, INSERT ON backoffice.r1 TO ${RT};`)
  await declare('backoffice.r1', 'tenant_id', 'shared-default')
  check('R1', 'the NULLS NOT DISTINCT collision needs a tenant able to WRITE a null row, and ISO-14 gives none',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.r1 (tenant_id, slug) VALUES (NULL, 'shared')`))),
    '42501')
  out('    ^ R1 refutes the severity and not the observation. The lens wrote its own policy with one')
  out('      USING clause and no write check, which is the mutant ISO-14 already carries as M13 and M14')
  out('      of its own block. Under the rendering ISO-14 requires, the branch is unreachable by a')
  out('      tenant, and what a null tenant costs is stated in ISO-17 rather than checked here.')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.r2 (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      owner_id uuid NOT NULL,
      slug text NOT NULL,
      CONSTRAINT r2_key UNIQUE (tenant_id, slug));
    RESET ROLE;
    ALTER TABLE backoffice.r2 ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.r2 FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.r2
      USING ((owner_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((owner_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    GRANT SELECT, INSERT ON backoffice.r2 TO ${RT};`)
  await declare('backoffice.r2')
  await asTenant(app, B, () => app.query(`INSERT INTO backoffice.r2 (tenant_id, owner_id, slug) VALUES ($1, $1, 'secret')`, [B]))
  check('R2a', 'a key that carries the declared column while the POLICY reads another is an oracle again',
    await sqlstateOf(() => asTenant(app, A, () => app.query(`INSERT INTO backoffice.r2 (tenant_id, owner_id, slug) VALUES ($1, $2, 'secret')`, [B, A]))),
    '23505')
  check('R2b', 'and v2 stays silent on purpose: the key carries the column ISO-01 declared',
    await v2('r2_key'), [])
  out('    ^ R2 is real and it is not this derivation\'s subject. The relation\'s policy disagrees with')
  out('      the declaration, which is the boot comparison ISO-13 already owns: a derived relation')
  out('      whose policies disagree with the renderer refuses the boot. Adding a second policy reader')
  out('      here would be a second mechanism for one fact.')

  out('')
  out('=== Z. Residue ===')
  await app.end()
  await su.end()
  const root = await connect('postgres', 'postgres')
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of [RT, OWNER]) {
    await root.query(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP OWNED BY ${r}'; END IF; END $$`
    )
    await root.query(`DROP ROLE IF EXISTS ${r}`)
  }
  check('Z1', 'this run left neither its roles nor its database behind',
    [
      Number((await root.query(`SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN ('${RT}', '${OWNER}')`)).rows[0].n),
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
