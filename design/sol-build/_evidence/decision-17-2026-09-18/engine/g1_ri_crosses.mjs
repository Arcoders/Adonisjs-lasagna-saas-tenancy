// Probe g1: the defect of `06-isolation.md` section 7's decision 17, measured from zero.
//
// PostgreSQL applies a unique index and a referential-integrity check with row security bypassed.
// The closing round of 2026-09-18 reported five consequences of that on a per-tenant shared-plane
// relation and nothing was committed, so this probe is the first evidence of them in this bundle.
// Everything here runs as an ordinary runtime role, inside ONE tenant's claim, with no platform
// session in existence and the designated set empty, which assertion A4 states in those words.
//
//   A  the posture: the role is not privileged, the claim confines its reads, and no session exists
//   B  a global natural key: the namespace is shared with every tenant, and 23505 answers existence
//   C  a foreign key to another tenant's row is ACCEPTED, and a key to nothing is refused, which is
//      the same oracle with the sign flipped
//   D  the referenced tenant can then no longer delete its own row, and under ON DELETE CASCADE its
//      delete destroys the other tenant's rows: a cross-tenant WRITE with no claim of the other
//   E  two volume channels beside them: pg_class.reltuples, and the sequence behind a surrogate key
//
//   node g1_ri_crosses.mjs
//
// The tenant policy, FORCE ROW LEVEL SECURITY and the role attributes are copied from
// ../../decision-10-2026-09-18/engine/f6_round_findings.mjs rather than written afresh.
// Isolation: database probe_g1, roles app_rt_g1, sol_owner_g1.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_g1'
const RT = 'app_rt_g1'
const OWNER = 'sol_owner_g1'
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
  out(`${ok ? 'ok  ' : 'FAIL'} G1-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
}
async function sqlstateOf(fn) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return e.code ?? String(e.message)
  }
}
async function detailOf(fn) {
  try {
    await fn()
    return 'no-error'
  } catch (e) {
    return `${e.code}: ${e.detail ?? e.message}`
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
    CREATE SCHEMA central AUTHORIZATION ${OWNER};
    GRANT USAGE ON SCHEMA backoffice, central TO ${RT};

    SET ROLE ${OWNER};
    -- Two per-tenant shared-plane relations written the way a satellite writes them today: a
    -- surrogate primary key, a tenant column, a natural key that is unique across the table, and a
    -- foreign key that names the parent's surrogate id alone.
    CREATE TABLE backoffice.workspaces (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      slug text NOT NULL UNIQUE,
      label text NOT NULL
    );
    CREATE TABLE backoffice.documents (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      workspace_id bigint NOT NULL REFERENCES backoffice.workspaces (id),
      title text NOT NULL
    );
    -- A relation with no row security, so the probe can tell what the engine redacts BECAUSE of row
    -- security from what it never prints at all.
    CREATE TABLE backoffice.open_slugs (slug text NOT NULL UNIQUE);
    -- The session ledger, so the probe can assert that no session is in existence.
    CREATE TABLE central.sol_platform_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      token_sha256 bytea NOT NULL UNIQUE,
      grants text[] NOT NULL,
      opened_by name NOT NULL DEFAULT session_user,
      expires_at timestamptz NOT NULL
    );
    CREATE TABLE central.sol_platform_designated_roles (
      role_name name NOT NULL,
      reason text NOT NULL CHECK (reason <> ''),
      withdrawn_at timestamptz NULL
    );
    RESET ROLE;

    INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES
      ('${A}', 'alpha', 'A first'),
      ('${B}', 'beta', 'B first'),
      ('${B}', 'gamma', 'B second');
    INSERT INTO backoffice.documents (tenant_id, workspace_id, title)
      SELECT tenant_id, id, 'doc for ' || slug FROM backoffice.workspaces;

    INSERT INTO backoffice.open_slugs (slug) VALUES ('beta');

    GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.workspaces, backoffice.documents TO ${RT};
    GRANT SELECT, INSERT ON backoffice.open_slugs TO ${RT};
    GRANT SELECT ON central.sol_platform_sessions, central.sol_platform_designated_roles TO ${RT};

    ALTER TABLE backoffice.workspaces ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.workspaces FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.workspaces
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
    ALTER TABLE backoffice.documents ENABLE ROW LEVEL SECURITY;
    ALTER TABLE backoffice.documents FORCE ROW LEVEL SECURITY;
    CREATE POLICY t ON backoffice.documents
      USING ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''))
      WITH CHECK ((tenant_id)::text = nullif(current_setting('${TENANT_GUC}', true), ''));
  `)
  return su
}

// Everything a tenant does runs inside its own claim, set locally in a transaction, exactly as
// ISO-11's `withTenantRls` sets it.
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

  out('')
  out('=== A. The posture every assertion below runs in ===')
  const attrs = (
    await app.query(
      `SELECT rolsuper, rolbypassrls, rolreplication, rolcreaterole FROM pg_roles WHERE rolname = session_user`
    )
  ).rows[0]
  check('A1', 'the runtime role is not a superuser, not BYPASSRLS, not REPLICATION, not CREATEROLE',
    [attrs.rolsuper, attrs.rolbypassrls, attrs.rolreplication, attrs.rolcreaterole], [false, false, false, false])
  check('A2', 'the runtime role does not own what the policies protect',
    (await app.query(`SELECT pg_get_userbyid(relowner) AS o FROM pg_class WHERE oid = 'backoffice.workspaces'::regclass`)).rows[0].o,
    OWNER)
  check('A3', 'inside tenant A\'s claim the engine shows A one workspace and none of B\'s three rows',
    await asTenant(app, A, async () => (await app.query(`SELECT slug FROM backoffice.workspaces ORDER BY 1`)).rows.map((r) => r.slug)),
    ['alpha'])
  check('A4', 'no platform session exists and no role is designated, so nothing below uses either',
    [
      Number((await app.query(`SELECT count(*)::int AS n FROM central.sol_platform_sessions`)).rows[0].n),
      Number((await app.query(`SELECT count(*)::int AS n FROM central.sol_platform_designated_roles`)).rows[0].n),
    ],
    [0, 0])

  out('')
  out('=== B. A global natural key shares one namespace with every tenant ===')
  check('B1', 'tenant A cannot take a slug tenant B holds, though A cannot read the row that holds it',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'beta', 'A second')`, [A]))
    ),
    '23505')
  check('B2', 'and a slug nobody holds is accepted, which is what makes the refusal an answer',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'delta', 'A third')`, [A]))
    ),
    'no-error')
  check('B3', 'the refusal carries NO key value, because the engine redacts it where row security applies',
    await detailOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'gamma', 'A fourth')`, [A]))
    ),
    '23505: duplicate key value violates unique constraint "workspaces_slug_key"')
  check('B3b', 'and the same violation on a relation with no row security DOES carry it, which is what',
    await detailOf(() => app.query(`INSERT INTO backoffice.open_slugs (slug) VALUES ('beta')`)),
    '23505: Key (slug)=(beta) already exists.')
  out('    ^ B3 with B3b: the redaction is caused by row security and by nothing else. So the leak is')
  out('      one BIT per probe, existence, and not the other tenant\'s value. The engine already')
  out('      narrowed this path and the design had not noticed either half.')
  check('B4', 'A still reads only its own rows, so the probe is an oracle and not a read',
    await asTenant(app, A, async () => (await app.query(`SELECT count(*)::int AS n FROM backoffice.workspaces`)).rows[0].n),
    2)

  out('')
  out('=== C. A foreign key to another tenant\'s row is accepted ===')
  const bWorkspace = Number(
    (await su.query(`SELECT id FROM backoffice.workspaces WHERE slug = 'beta'`)).rows[0].id
  )
  check('C1', 'tenant A cannot see B\'s workspace by any read',
    await asTenant(app, A, async () => (await app.query(`SELECT count(*)::int AS n FROM backoffice.workspaces WHERE id = $1`, [bWorkspace])).rows[0].n),
    0)
  check('C2', 'and yet A may write a row of its own that REFERENCES it',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.documents (tenant_id, workspace_id, title) VALUES ($1, $2, 'A points at B')`, [A, bWorkspace]))
    ),
    'no-error')
  check('C3', 'while the same write naming an id that exists for nobody is refused',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.documents (tenant_id, workspace_id, title) VALUES ($1, 9999, 'A points at nothing')`, [A]))
    ),
    '23503')
  out('    ^ C2 against C3 is the existence oracle: one statement, two answers, over the primary keys')
  out('      of a relation the caller cannot read a single row of.')

  out('')
  out('=== D. What the accepted reference then does to the OTHER tenant ===')
  // B deletes every document B can see first, so what pins the workspace afterwards is A's row and
  // nothing of B's. Without this step the refusal is B's own referencing row and proves nothing.
  check('D0', 'B removes every referencing row B can read, and then reads none',
    await asTenant(app, B, async () => {
      await app.query(`DELETE FROM backoffice.documents WHERE workspace_id = $1`, [bWorkspace])
      return (await app.query(`SELECT count(*)::int AS n FROM backoffice.documents WHERE workspace_id = $1`, [bWorkspace])).rows[0].n
    }),
    0)
  check('D1', 'B still cannot delete its own workspace, pinned by a row B cannot read',
    await sqlstateOf(() => asTenant(app, B, () => app.query(`DELETE FROM backoffice.workspaces WHERE slug = 'beta'`))),
    '23503')
  check('D2', 'and the refusal names A\'s relation back at B while redacting the key, as B3 found',
    await detailOf(() => asTenant(app, B, () => app.query(`DELETE FROM backoffice.workspaces WHERE slug = 'beta'`))),
    '23503: Key is still referenced from table "documents".')
  out('    ^ D1 is a denial of service one tenant inflicts on another by writing a row of its own,')
  out('      and the message tells B which relation holds it, which B has no read of.')

  // The same two relations, with the cascade the parent's own author wrote.
  await su.query(`
    ALTER TABLE backoffice.documents DROP CONSTRAINT documents_workspace_id_fkey;
    ALTER TABLE backoffice.documents ADD CONSTRAINT documents_workspace_id_fkey
      FOREIGN KEY (workspace_id) REFERENCES backoffice.workspaces (id) ON DELETE CASCADE;
  `)
  const aDocsBefore = await asTenant(app, A, async () =>
    (await app.query(`SELECT count(*)::int AS n FROM backoffice.documents`)).rows[0].n
  )
  check('D3', 'under ON DELETE CASCADE the same delete now succeeds for B',
    await sqlstateOf(() => asTenant(app, B, () => app.query(`DELETE FROM backoffice.workspaces WHERE slug = 'beta'`))),
    'no-error')
  const aDocsAfter = await asTenant(app, A, async () =>
    (await app.query(`SELECT count(*)::int AS n FROM backoffice.documents`)).rows[0].n
  )
  check('D4', 'and it destroyed a row of tenant A, inside tenant B\'s claim, with no session and no grant',
    [aDocsBefore, aDocsAfter], [2, 1])
  out('    ^ D4 is the cross-tenant WRITE. B named only its own row; the engine deleted A\'s.')

  out('')
  out('=== E. Two volume channels beside the four above ===')
  await su.query(`ANALYZE backoffice.workspaces`)
  const fleetRows = Number((await su.query(`SELECT count(*)::int AS n FROM backoffice.workspaces`)).rows[0].n)
  check('E1', 'pg_class.reltuples hands the runtime role the fleet-wide row count, with no claim set',
    Number((await app.query(`SELECT reltuples::int AS n FROM pg_class WHERE oid = 'backoffice.workspaces'::regclass`)).rows[0].n),
    fleetRows)
  const firstId = Number(
    (await asTenant(app, A, async () =>
      (await app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'epsilon-1', 'x') RETURNING id`, [A])).rows[0]
    )).id
  )
  await asTenant(app, B, async () => {
    for (let i = 0; i < 5; i++) {
      await app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, $2, 'y')`, [B, `b-fill-${i}`])
    }
  })
  const secondId = Number(
    (await asTenant(app, A, async () =>
      (await app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'epsilon-2', 'x') RETURNING id`, [A])).rows[0]
    )).id
  )
  check('E2', 'the identity sequence is fleet-wide, so A\'s own two ids count B\'s five inserts between them',
    secondId - firstId - 1, 5)
  out('    ^ E1 and E2 are volume and not rows, and neither is closed by a key shape. They are')
  out('      recorded here because the design says nothing about either today.')

  out('')
  out('=== Z. Residue ===')
  const own = (
    await su.query(`SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN ('${RT}', '${OWNER}')`)
  ).rows[0].n
  check('Z1', 'this run created exactly its own two roles', Number(own), 2)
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
  check('Z2', 'and left neither of them nor its database behind',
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
