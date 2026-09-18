// Probe g3: the four places the answer of g2 is awkward, measured before it is written down.
//
//   J  a NULLABLE tenant column, which ISO-14 admits twice: MATCH SIMPLE does not check a composite
//      key at all when one of its columns is null, so the answer of g2 has a hole exactly on the
//      relations ISO-14 exists for, and MATCH FULL is the spelling that closes it
//   K  a `shared-default` parent: the composite key REFUSES the reference ISO-14 admits, which is a
//      cost of the answer and not a defect of the engine; and what a platform-scoped parent does
//   L  the staged path a live host needs, since a host whose data already crosses the boundary
//      cannot add the constraint at all: NOT VALID, and what it does and does not enforce
//   M  the other constraint kinds that bypass row security the same way: an exclusion constraint, a
//      partial unique index, a unique index on an expression, and a self-referencing foreign key
//
//   node g3_edges_and_staging.mjs
//
// Isolation: database probe_g3, roles app_rt_g3, sol_owner_g3.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_g3'
const RT = 'app_rt_g3'
const OWNER = 'sol_owner_g3'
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
  out(`${ok ? 'ok  ' : 'FAIL'} G3-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
}
async function sqlstateOf(fn) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return e.code ?? String(e.message)
  }
}
async function messageOf(fn) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return `${e.code}: ${e.message}`
  }
}
async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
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

  const su = await connect('postgres')
  await su.query(`
    CREATE SCHEMA backoffice AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice TO ${RT};

    SET ROLE ${OWNER};
    -- An unattributed parent under ISO-14: the tenant column is NULLABLE, and a null row belongs
    -- to no tenant yet.
    CREATE TABLE backoffice.inbound (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NULL,
      payload text NOT NULL,
      CONSTRAINT inbound_tenant_id_key UNIQUE (tenant_id, id)
    );
    CREATE TABLE backoffice.inbound_lines (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NULL,
      inbound_id bigint NOT NULL,
      note text NOT NULL,
      CONSTRAINT lines_inbound_fkey FOREIGN KEY (tenant_id, inbound_id)
        REFERENCES backoffice.inbound (tenant_id, id)
    );
    -- A platform-scoped parent under ISO-01: no tenant column, no row policy, readable by anything
    -- on the shared connection.
    CREATE TABLE backoffice.plans (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      code text NOT NULL UNIQUE
    );
    CREATE TABLE backoffice.subscriptions (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      plan_id bigint NOT NULL REFERENCES backoffice.plans (id)
    );
    RESET ROLE;

    INSERT INTO backoffice.inbound (tenant_id, payload) VALUES ('${A}', 'A row'), ('${B}', 'B row'), (NULL, 'nobody yet');
    INSERT INTO backoffice.plans (code) VALUES ('free'), ('pro');

    GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.inbound, backoffice.inbound_lines, backoffice.subscriptions TO ${RT};
    GRANT SELECT ON backoffice.plans TO ${RT};

    ALTER TABLE backoffice.inbound ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.inbound FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.inbound
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    ALTER TABLE backoffice.inbound_lines ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.inbound_lines FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.inbound_lines
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    ALTER TABLE backoffice.subscriptions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.subscriptions FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.subscriptions
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  return su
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

async function main() {
  const su = await fixture()
  const app = await connect(RT)
  const bInbound = Number((await su.query(`SELECT id FROM backoffice.inbound WHERE payload = 'B row'`)).rows[0].id)

  out('')
  out('=== J. A nullable tenant column, and what MATCH SIMPLE does with it ===')
  check('J1', 'the composite key still refuses a tenant\'s reference to another tenant\'s row',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.inbound_lines (tenant_id, inbound_id, note) VALUES ($1, $2, 'A points at B')`, [A, bInbound]))
    ),
    '23503')
  // A null tenant is written by the platform's unattributed path, not by a tenant, so this insert
  // runs as the owner, which is what ISO-13's unattributed write transaction amounts to here.
  check('J2', 'but a row whose tenant is NULL may reference an id that exists for nobody at all',
    await sqlstateOf(() =>
      su.query(`INSERT INTO backoffice.inbound_lines (tenant_id, inbound_id, note) VALUES (NULL, 999999, 'dangling')`)
    ),
    'no-error')
  out('    ^ J2 is MATCH SIMPLE: with any key column null the constraint is not checked at all. The')
  out('      answer of g2, written without a word about nullability, silently stops enforcing on the')
  out('      two ISO-14 meanings that make the column nullable.')
  await su.query(`DELETE FROM backoffice.inbound_lines WHERE note = 'dangling'`)
  await su.query(`
    ALTER TABLE backoffice.inbound_lines DROP CONSTRAINT lines_inbound_fkey;
    ALTER TABLE backoffice.inbound_lines ADD CONSTRAINT lines_inbound_fkey
      FOREIGN KEY (tenant_id, inbound_id) REFERENCES backoffice.inbound (tenant_id, id) MATCH FULL;
  `)
  check('J3', 'under MATCH FULL the same write is refused, naming the mixture rather than the row',
    await messageOf(() =>
      su.query(`INSERT INTO backoffice.inbound_lines (tenant_id, inbound_id, note) VALUES (NULL, 999999, 'dangling')`)
    ),
    '23503: insert or update on table "inbound_lines" violates foreign key constraint "lines_inbound_fkey"')
  check('J4', 'but MATCH FULL also refuses the LEGITIMATE pair: an unattributed line under an unattributed row',
    await sqlstateOf(async () => {
      const nullRow = (await su.query(`SELECT id FROM backoffice.inbound WHERE tenant_id IS NULL`)).rows[0].id
      return su.query(`INSERT INTO backoffice.inbound_lines (tenant_id, inbound_id, note) VALUES (NULL, $1, 'unattributed pair')`, [nullRow])
    }),
    '23503')
  out('    ^ J4 is why MATCH FULL is not the answer either. MATCH FULL admits a key that is null in')
  out('      EVERY column and refuses one that mixes a null with a value, and a reference is always a')
  out('      value, so on a nullable tenant column MATCH FULL does not tighten the check: it forbids')
  out('      an unattributed row from referencing its own parent at all.')
  check('J5', 'and the unchecked branch is unreachable by a tenant, which is what makes MATCH SIMPLE bearable',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.inbound_lines (tenant_id, inbound_id, note) VALUES (NULL, $1, 'a tenant writing a null tenant')`, [bInbound]))
    ),
    '42501')
  out('    ^ J1 with J5: a TENANT cannot reach the branch MATCH SIMPLE stops checking, because the')
  out('      policy refuses it a null tenant column. What the hole costs is the integrity of rows the')
  out('      PLATFORM writes, under ISO-13\'s unattributed write, and not one tenant\'s isolation from')
  out('      another. That is a different bill and the design should say which one it is paying.')
  check('J6', 'a tenant reads none of these rows either way, so none of this moved a read',
    await asTenant(app, A, async () => (await app.query(`SELECT count(*)::int AS n FROM backoffice.inbound_lines`)).rows[0].n),
    0)

  out('')
  out('=== K. The reference the composite key forbids, and the parent that needs none ===')
  const sharedDefault = Number(
    (await su.query(`INSERT INTO backoffice.inbound (tenant_id, payload) VALUES (NULL, 'a default every tenant reads') RETURNING id`)).rows[0].id
  )
  check('K1', 'a tenant referencing a null-tenant parent row is refused by the composite key',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.inbound_lines (tenant_id, inbound_id, note) VALUES ($1, $2, 'A points at the default')`, [A, sharedDefault]))
    ),
    '23503')
  out('    ^ K1 is the cost. Under ISO-14\'s `shared-default` a tenant legitimately reads a null-tenant')
  out('      row, and a foreign key carrying the tenant column cannot express "my tenant or null".')
  out('      A relation that needs that reference keeps a single-column key and declares it, or the')
  out('      defaults move to a platform-scoped relation, which is what K2 measures.')
  check('K2', 'a foreign key to a PLATFORM-scoped parent needs no tenant column and leaks nothing new',
    await asTenant(app, A, async () => {
      const plan = (await app.query(`SELECT id FROM backoffice.plans WHERE code = 'pro'`)).rows[0].id
      return sqlstateOf(() => app.query(`INSERT INTO backoffice.subscriptions (tenant_id, plan_id) VALUES ($1, $2)`, [A, plan]))
    }),
    'no-error')
  check('K3', 'because the same caller reads every row of that parent anyway, with no claim at all',
    Number((await app.query(`SELECT count(*)::int AS n FROM backoffice.plans`)).rows[0].n),
    2)

  out('')
  out('=== L. The staged path, for a host whose rows already cross the boundary ===')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.legacy_parent (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      CONSTRAINT legacy_parent_tenant_id_key UNIQUE (tenant_id, id)
    );
    CREATE TABLE backoffice.legacy_child (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      parent_id bigint NOT NULL REFERENCES backoffice.legacy_parent (id)
    );
    RESET ROLE;
    INSERT INTO backoffice.legacy_parent (tenant_id) VALUES ('${A}'), ('${B}');
  `)
  const legacyB = Number((await su.query(`SELECT id FROM backoffice.legacy_parent WHERE tenant_id = '${B}'`)).rows[0].id)
  const legacyA = Number((await su.query(`SELECT id FROM backoffice.legacy_parent WHERE tenant_id = '${A}'`)).rows[0].id)
  await su.query(`INSERT INTO backoffice.legacy_child (tenant_id, parent_id) VALUES ('${A}', ${legacyB})`)
  check('L1', 'the host already holds a row that crosses the boundary, which is the defect itself',
    Number((await su.query(`SELECT count(*)::int AS n FROM backoffice.legacy_child c JOIN backoffice.legacy_parent p ON p.id = c.parent_id WHERE p.tenant_id <> c.tenant_id`)).rows[0].n),
    1)
  check('L2', 'so the constraint cannot be added at all: the migration fails on the data',
    await sqlstateOf(() =>
      su.query(`ALTER TABLE backoffice.legacy_child ADD CONSTRAINT legacy_child_tenant_fkey
                FOREIGN KEY (tenant_id, parent_id) REFERENCES backoffice.legacy_parent (tenant_id, id)`)
    ),
    '23503')
  check('L3', 'NOT VALID adds it over the same data',
    await sqlstateOf(() =>
      su.query(`ALTER TABLE backoffice.legacy_child ADD CONSTRAINT legacy_child_tenant_fkey
                FOREIGN KEY (tenant_id, parent_id) REFERENCES backoffice.legacy_parent (tenant_id, id) NOT VALID`)
    ),
    'no-error')
  await su.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.legacy_child, backoffice.legacy_parent TO ${RT};
    ALTER TABLE backoffice.legacy_child ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.legacy_child FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.legacy_child
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));`)
  check('L4', 'and a NOT VALID constraint still refuses the NEXT row that would cross, which is the point',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.legacy_child (tenant_id, parent_id) VALUES ($1, $2)`, [A, legacyB]))
    ),
    '23503')
  check('L5', 'the catalog says it is unvalidated, which is what a doctor line reads',
    (await su.query(`SELECT convalidated FROM pg_constraint WHERE conname = 'legacy_child_tenant_fkey'`)).rows[0].convalidated,
    false)
  check('L6', 'VALIDATE refuses until the host repairs the row that crosses',
    await sqlstateOf(() => su.query(`ALTER TABLE backoffice.legacy_child VALIDATE CONSTRAINT legacy_child_tenant_fkey`)),
    '23503')
  await su.query(`UPDATE backoffice.legacy_child SET parent_id = ${legacyA} WHERE tenant_id = '${A}'`)
  check('L7', 'and passes once it has, which is the whole of the migration a live host runs',
    await sqlstateOf(() => su.query(`ALTER TABLE backoffice.legacy_child VALIDATE CONSTRAINT legacy_child_tenant_fkey`)),
    'no-error')
  check('L8', 'the old single-column key is still there beside it, and removing it is a second step',
    Number((await su.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'backoffice.legacy_child'::regclass AND contype = 'f'`)).rows[0].n),
    2)

  out('')
  out('=== M. The other kinds of constraint that bypass row security the same way ===')
  const btreeGist = await sqlstateOf(() => su.query(`CREATE EXTENSION IF NOT EXISTS btree_gist`))
  check('M0', 'btree_gist is available on this cluster, which the tenant-carrying exclusion needs',
    btreeGist, 'no-error')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.bookings (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      room int NOT NULL,
      during tstzrange NOT NULL,
      EXCLUDE USING gist (room WITH =, during WITH &&)
    );
    RESET ROLE;
    INSERT INTO backoffice.bookings (tenant_id, room, during)
      VALUES ('${B}', 7, tstzrange('2026-10-01', '2026-10-02'));
    GRANT SELECT, INSERT ON backoffice.bookings TO ${RT};
    ALTER TABLE backoffice.bookings ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.bookings FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.bookings
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  check('M1', 'an exclusion constraint crosses the boundary exactly as a unique key does',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.bookings (tenant_id, room, during) VALUES ($1, 7, tstzrange('2026-10-01','2026-10-02'))`, [A]))
    ),
    '23P01')
  await su.query(`
    ALTER TABLE backoffice.bookings DROP CONSTRAINT bookings_room_during_excl;
    ALTER TABLE backoffice.bookings ADD CONSTRAINT bookings_tenant_room_during_excl
      EXCLUDE USING gist (tenant_id WITH =, room WITH =, during WITH &&);
  `)
  check('M2', 'and carrying the tenant column into it closes that exactly as the unique key does',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.bookings (tenant_id, room, during) VALUES ($1, 7, tstzrange('2026-10-01','2026-10-02'))`, [A]))
    ),
    'no-error')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.partial_keys (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      code text NOT NULL,
      deleted_at timestamptz NULL
    );
    CREATE UNIQUE INDEX partial_keys_live ON backoffice.partial_keys (code) WHERE deleted_at IS NULL;
    CREATE UNIQUE INDEX partial_keys_lower ON backoffice.partial_keys (lower(code));
    RESET ROLE;
    INSERT INTO backoffice.partial_keys (tenant_id, code) VALUES ('${B}', 'SHARED');
    GRANT SELECT, INSERT ON backoffice.partial_keys TO ${RT};
    ALTER TABLE backoffice.partial_keys ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.partial_keys FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.partial_keys
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  check('M3', 'a PARTIAL unique index leaks the same way, so the rule is about every unique index',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.partial_keys (tenant_id, code) VALUES ($1, 'SHARED')`, [A]))
    ),
    '23505')
  check('M4', 'and so does a unique index on an EXPRESSION, which no column list names',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.partial_keys (tenant_id, code, deleted_at) VALUES ($1, 'shared', clock_timestamp())`, [A]))
    ),
    '23505')
  await su.query(`
    SET ROLE ${OWNER};
    CREATE TABLE backoffice.folders (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      parent_id bigint NULL REFERENCES backoffice.folders (id),
      name text NOT NULL
    );
    RESET ROLE;
    INSERT INTO backoffice.folders (tenant_id, name) VALUES ('${B}', 'B root');
    GRANT SELECT, INSERT ON backoffice.folders TO ${RT};
    ALTER TABLE backoffice.folders ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.folders FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.folders
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  const bFolder = Number((await su.query(`SELECT id FROM backoffice.folders WHERE name = 'B root'`)).rows[0].id)
  check('M5', 'a SELF-referencing foreign key crosses the boundary too, inside one relation',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.folders (tenant_id, parent_id, name) VALUES ($1, $2, 'A child of B')`, [A, bFolder]))
    ),
    'no-error')
  out('    ^ M5 matters because a tree inside one relation reads like the safest shape there is, and')
  out('      the rule has to name it: the parent of a row is a row of the same tenant.')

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
