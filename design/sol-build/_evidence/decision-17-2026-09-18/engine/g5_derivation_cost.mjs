// Probe g5: what the boot read costs, on a schema the size of a real host's.
//
// The derivation of g4 runs once per boot. A boot read that takes a second on a fleet-sized schema is
// a different proposal from one that takes ten milliseconds, and the design should quote a measured
// number or none at all. Three cost measurements were thrown away by the pass of 2026-09-18 for
// measuring the wrong thing, so this one states its shape: the query is run twenty times against a
// warm catalog and the MINIMUM is reported, beside the count of relations and constraints it read.
//
//   node g5_derivation_cost.mjs
//
// Isolation: database probe_g5, role sol_owner_g5.
import { createRequire } from 'node:module'
import { derivationV2 } from './derivation.mjs'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const PORT = Number(process.env.PGPORT ?? 55497)
const DB = 'probe_g5'
const RT = 'app_rt_g5'
const OWNER = 'sol_owner_g5'
const RELATIONS = 200

let failures = 0
function out(s) {
  console.log(s)
}
function check(id, claim, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures++
  out(`${ok ? 'ok  ' : 'FAIL'} G5-${id} ${claim} :: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`)
}
async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
}

const DERIVATION = derivationV2('backoffice')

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
  await su.query(`CREATE SCHEMA backoffice AUTHORIZATION ${OWNER}; GRANT USAGE ON SCHEMA backoffice TO ${RT};`)
  let ddl = ''
  for (let i = 0; i < RELATIONS; i++) {
    // Half the relations are written the way ISO-17 asks, half the old way, so the run measures a
    // query that finds work rather than one that finds nothing.
    const good = i % 2 === 0
    ddl += `
      CREATE TABLE backoffice.rel_${i} (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        tenant_id uuid NOT NULL,
        code text NOT NULL,
        parent_id bigint NULL,
        ${good ? `CONSTRAINT rel_${i}_tenant_code_key UNIQUE (tenant_id, code),` : `CONSTRAINT rel_${i}_code_key UNIQUE (code),`}
        CONSTRAINT rel_${i}_tenant_id_key UNIQUE (tenant_id, id)
      );`
  }
  await su.query(ddl)
  let fks = ''
  for (let i = 1; i < RELATIONS; i++) {
    const good = i % 2 === 0
    fks += good
      ? `ALTER TABLE backoffice.rel_${i} ADD CONSTRAINT rel_${i}_parent_fkey
           FOREIGN KEY (tenant_id, parent_id) REFERENCES backoffice.rel_${i - 1} (tenant_id, id);`
      : `ALTER TABLE backoffice.rel_${i} ADD CONSTRAINT rel_${i}_parent_fkey
           FOREIGN KEY (parent_id) REFERENCES backoffice.rel_${i - 1} (id);`
  }
  await su.query(fks)
  await su.query(`
    CREATE TABLE public.sol_declared (relname text PRIMARY KEY, tenant_col name NULL, tenant_null text NULL);
    INSERT INTO public.sol_declared (relname, tenant_col, tenant_null)
      SELECT c.oid::regclass::text, 'tenant_id', 'not-null' FROM pg_class c
       WHERE c.relnamespace = 'backoffice'::regnamespace AND c.relkind = 'r';
    GRANT SELECT ON public.sol_declared TO ${RT};
    GRANT SELECT ON ALL TABLES IN SCHEMA backoffice TO ${RT};
    ANALYZE;
  `)
  return su
}

async function main() {
  const su = await fixture()
  const app = await connect(RT)

  out('')
  out('=== T. The boot read, on two hundred relations ===')
  const counts = (
    await su.query(`
      SELECT (SELECT count(*)::int FROM public.sol_declared) AS rels,
             (SELECT count(*)::int FROM pg_constraint c
                JOIN public.sol_declared d ON d.relname::regclass = c.conrelid) AS cons,
             (SELECT count(*)::int FROM pg_index i
                JOIN public.sol_declared d ON d.relname::regclass = i.indrelid) AS idx`)
  ).rows[0]
  check('T1', 'the schema is the size the measurement claims', [counts.rels, counts.idx >= 600], [RELATIONS, true])
  const rows = (await app.query(DERIVATION)).rows
  const findings = rows.filter((r) => r.finding !== 'surrogate-key-sequential').length
  check('T2', 'the derivation finds the hundred references planted wrong and NOT the hundred keys,',
    findings, 100)
  await su.query(`GRANT INSERT ON ALL TABLES IN SCHEMA backoffice TO ${RT}`)
  check('T2b', 'because a key a caller cannot collide with is not a namespace, and INSERT brings all two hundred back',
    (await app.query(DERIVATION)).rows.filter((r) => r.finding !== 'surrogate-key-sequential').length, 200)
  await su.query(`REVOKE INSERT ON ALL TABLES IN SCHEMA backoffice FROM ${RT}`)
  const times = []
  for (let i = 0; i < 20; i++) {
    const t0 = process.hrtime.bigint()
    await app.query(DERIVATION)
    times.push(Number(process.hrtime.bigint() - t0) / 1e6)
  }
  times.sort((a, b) => a - b)
  const min = times[0]
  const median = times[10]
  out(`    minimum ${min.toFixed(1)} ms, median ${median.toFixed(1)} ms over twenty runs, ${counts.rels} relations, ${counts.cons} constraints, ${counts.idx} indexes`)
  check('T3', 'one boot read over a fleet-sized schema costs under a quarter of a second at the median',
    median < 250, true)
  out('    ^ The number worth quoting is the ORDER and not the figure: this is one catalog query on a')
  out('      warm cache on one machine, and a boot already issues ISO-06\'s probe and ISO-15\'s six axes.')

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
