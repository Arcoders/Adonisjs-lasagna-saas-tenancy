// Probe g2: the answer, run against the same engine that produced g1's five results.
//
// The keys carry the tenant column. A uniqueness constraint on a per-tenant shared-plane relation is
// `(tenant_column, natural_key)`, and a foreign key between two per-tenant relations is
// `(tenant_column, parent_id) REFERENCES parent (tenant_column, id)`, which needs `UNIQUE
// (tenant_column, id)` on the parent. Nothing here is a policy, because no policy is consulted on
// either path: that is what g1 measured.
//
//   F  the four leaks of g1, re-run against the composite shape
//   G  what the composite shape costs: the integrity it must still enforce inside one tenant
//   H  what survives it, stated as residue rather than argued away
//
//   node g2_keys_carry_tenant.mjs
//
// Same fixture, roles and policies as g1, so the only variable between the two runs is the shape of
// the keys. Isolation: database probe_g2, roles app_rt_g2, sol_owner_g2.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_g2'
const RT = 'app_rt_g2'
const OWNER = 'sol_owner_g2'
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
  out(`${ok ? 'ok  ' : 'FAIL'} G2-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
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
    return `${e.code}: ${e.message}${e.detail ? ` | ${e.detail}` : ''}`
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
    CREATE TABLE backoffice.workspaces (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      slug text NOT NULL,
      label text NOT NULL,
      -- the natural key, per tenant rather than per fleet
      CONSTRAINT workspaces_tenant_slug_key UNIQUE (tenant_id, slug),
      -- the target a tenant-carrying foreign key needs, and the only new index this design asks for
      CONSTRAINT workspaces_tenant_id_key UNIQUE (tenant_id, id)
    );
    CREATE TABLE backoffice.documents (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL,
      workspace_id bigint NOT NULL,
      title text NOT NULL,
      CONSTRAINT documents_workspace_fkey FOREIGN KEY (tenant_id, workspace_id)
        REFERENCES backoffice.workspaces (tenant_id, id)
    );
    RESET ROLE;

    INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES
      ('${A}', 'alpha', 'A first'),
      ('${B}', 'beta', 'B first'),
      ('${B}', 'gamma', 'B second');
    INSERT INTO backoffice.documents (tenant_id, workspace_id, title)
      SELECT tenant_id, id, 'doc for ' || slug FROM backoffice.workspaces;

    GRANT SELECT, INSERT, UPDATE, DELETE ON backoffice.workspaces, backoffice.documents TO ${RT};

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
  const bWorkspace = Number((await su.query(`SELECT id FROM backoffice.workspaces WHERE slug = 'beta'`)).rows[0].id)
  const aWorkspace = Number((await su.query(`SELECT id FROM backoffice.workspaces WHERE slug = 'alpha'`)).rows[0].id)

  out('')
  out('=== F. The four leaks of g1, against the composite shape ===')
  const attrs = (await app.query(`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = session_user`)).rows[0]
  check('F0', 'the same posture as g1: an ordinary runtime role that owns nothing',
    [attrs.rolsuper, attrs.rolbypassrls], [false, false])
  check('F1', 'G1-B1 closes: tenant A takes a slug tenant B holds, because the namespace is per tenant',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'beta', 'A second')`, [A]))
    ),
    'no-error')
  check('F1b', 'and A still cannot take a slug A itself holds, so the constraint did not stop constraining',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'alpha', 'A duplicate')`, [A]))
    ),
    '23505')

  const crossTenant = await messageOf(() =>
    asTenant(app, A, () => app.query(`INSERT INTO backoffice.documents (tenant_id, workspace_id, title) VALUES ($1, $2, 'A points at B')`, [A, bWorkspace]))
  )
  const nowhere = await messageOf(() =>
    asTenant(app, A, () => app.query(`INSERT INTO backoffice.documents (tenant_id, workspace_id, title) VALUES ($1, 9999, 'A points at nothing')`, [A]))
  )
  check('F2', 'G1-C2 closes: a reference to another tenant\'s row is refused',
    crossTenant.slice(0, 5), '23503')
  check('F3', 'G1-C3 closes as an ORACLE: the two refusals are one string, so the answer carries no bit',
    crossTenant === nowhere, true)
  out(`    ^ both read: ${crossTenant}`)
  out('      A cannot tell a row of B\'s from a row of nobody\'s, which is the whole of the fix on this')
  out('      path. It works because the engine redacts the key under row security, which g1-B3b')
  out('      measured, so the composite key and the redaction close it together.')

  check('F4', 'G1-D1 closes: B deletes its own workspace, with A\'s row still in the table',
    await asTenant(app, B, async () => {
      await app.query(`DELETE FROM backoffice.documents WHERE workspace_id = $1`, [bWorkspace])
      return sqlstateOf(() => app.query(`DELETE FROM backoffice.workspaces WHERE slug = 'beta'`))
    }),
    'no-error')

  // The cascade, on the composite key, from the other end.
  await su.query(`
    ALTER TABLE backoffice.documents DROP CONSTRAINT documents_workspace_fkey;
    ALTER TABLE backoffice.documents ADD CONSTRAINT documents_workspace_fkey
      FOREIGN KEY (tenant_id, workspace_id) REFERENCES backoffice.workspaces (tenant_id, id) ON DELETE CASCADE;
    INSERT INTO backoffice.documents (tenant_id, workspace_id, title) VALUES ('${A}', ${aWorkspace}, 'A second doc');
  `)
  const aBefore = await asTenant(app, A, async () => (await app.query(`SELECT count(*)::int AS n FROM backoffice.documents`)).rows[0].n)
  check('F5', 'G1-D4 closes: B deleting its remaining workspace touches nothing of A\'s under CASCADE',
    await asTenant(app, B, async () => {
      await app.query(`DELETE FROM backoffice.workspaces WHERE slug = 'gamma'`)
      return 'deleted'
    }),
    'deleted')
  const aAfter = await asTenant(app, A, async () => (await app.query(`SELECT count(*)::int AS n FROM backoffice.documents`)).rows[0].n)
  check('F5b', 'A\'s documents are untouched, which is the cross-tenant write gone',
    [aBefore, aAfter], [2, 2])

  out('')
  out('=== G. What the constraint must still do, inside one tenant ===')
  check('G1', 'a tenant\'s own reference is accepted, so the foreign key still does its job',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.documents (tenant_id, workspace_id, title) VALUES ($1, $2, 'A points at A')`, [A, aWorkspace]))
    ),
    'no-error')
  check('G2', 'and deleting its own parent cascades to its own children only',
    await asTenant(app, A, async () => {
      await app.query(`DELETE FROM backoffice.workspaces WHERE slug = 'alpha'`)
      return (await app.query(`SELECT count(*)::int AS n FROM backoffice.documents WHERE workspace_id = $1`, [aWorkspace])).rows[0].n
    }),
    0)
  // Section F and G2 emptied both tenants, so the two assertions below are re-seeded rather than
  // run over nothing: an UPDATE matching no row answers `no-error` and proves the opposite of what
  // it reads like, which is how this probe first wrote G3.
  const reseed = await su.query(`
    INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ('${A}', 'a-live', 'A live') RETURNING id
  `)
  const aLive = Number(reseed.rows[0].id)
  await su.query(`INSERT INTO backoffice.documents (tenant_id, workspace_id, title) VALUES ('${A}', ${aLive}, 'A live doc')`)
  check('G3pre', 'tenant A holds exactly one document again, so the next assertion has a subject',
    await asTenant(app, A, async () => (await app.query(`SELECT count(*)::int AS n FROM backoffice.documents`)).rows[0].n),
    1)
  check('G3', 'a tenant cannot re-point its own row at another tenant by rewriting its tenant column',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`UPDATE backoffice.documents SET tenant_id = $1 WHERE tenant_id = $2`, [B, A]))
    ),
    '42501')
  check('G4', 'and a write claiming to be another tenant is refused by the policy before any key is read',
    await sqlstateOf(() =>
      asTenant(app, A, () => app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'stolen', 'x')`, [B]))
    ),
    '42501')

  out('')
  out('=== H. What survives, recorded as residue and not argued away ===')
  // B's two workspaces are gone by now, so the probe needs a live row of B's to be a probe at all.
  const bLive = Number(
    (await su.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ('${B}', 'b-live', 'B live') RETURNING id`)).rows[0].id
  )
  check('H0', 'tenant A reads none of the row the next assertion probes for',
    await asTenant(app, A, async () => (await app.query(`SELECT count(*)::int AS n FROM backoffice.workspaces WHERE id = $1`, [bLive])).rows[0].n),
    0)
  const explicit = await sqlstateOf(() =>
    asTenant(app, A, () =>
      app.query(`INSERT INTO backoffice.workspaces (id, tenant_id, slug, label) OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'probe', 'x')`, [bLive, A])
    )
  )
  check('H1', 'the surrogate primary key is still one namespace, so an explicit id probes existence',
    explicit, '23505')
  out('    ^ H1 is the oracle g1-B1 measured, moved from the natural key to the surrogate one. A')
  out('      composite primary key would break every foreign key that names the parent by id alone,')
  out('      and sol declares no id type, so what closes H1 is an unguessable id and nothing here.')
  const seqGap = await (async () => {
    const first = Number((await asTenant(app, A, async () =>
      (await app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'seq-1', 'x') RETURNING id`, [A])).rows[0])).id)
    await asTenant(app, B, async () => {
      for (let i = 0; i < 4; i++) {
        await app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, $2, 'y')`, [B, `b-${i}`])
      }
    })
    const second = Number((await asTenant(app, A, async () =>
      (await app.query(`INSERT INTO backoffice.workspaces (tenant_id, slug, label) VALUES ($1, 'seq-2', 'x') RETURNING id`, [A])).rows[0])).id)
    return second - first - 1
  })()
  check('H2', 'the identity sequence is still fleet-wide, so G1-E2 is untouched by any key shape',
    seqGap, 4)
  await su.query(`ANALYZE backoffice.workspaces`)
  check('H3', 'and so is the catalog\'s row count, which no constraint reaches',
    Number((await app.query(`SELECT reltuples::int AS n FROM pg_class WHERE oid = 'backoffice.workspaces'::regclass`)).rows[0].n) > 0,
    true)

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
