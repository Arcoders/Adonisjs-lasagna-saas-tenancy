// Probe w4. WRM-05's subject: what `pg_trigger` says about the chain tables' immutability triggers,
// and the three routes past them that a reader of a trigger's NAME cannot see.
//
// Question: `13-audit-worm.md`'s WRM-05 replaces a control that reports `satisfied` from a trigger's
// presence with a reader that reports per-table, per-trigger ENABLEMENT, and its extensions of
// 2026-09-17 add a boot check over the trigger's SHAPE. Both rest on engine facts this repository has
// never measured on this cluster: what `tgenabled`, `tgtype` and `tgqual` hold for the triggers the
// two published stubs create, what `ENABLE ALWAYS` changes, and whether the three routes the
// invariant names are real here. Every claim below is expected to HOLD.
//
// IT INSTALLS THE TWO STUBS' OWN TRIGGER TEXT, VERBATIM, AND THAT IS NOT THE RULE THIS WAVE'S OTHER
// PROBES FOLLOW. w1, w2 and w3 install a renderer's output, because `renderPoliciesFor` and
// `renderAuditChainInstall` are published for exactly that and a mutant of a renderer can only redden
// a probe that installs what it emits. There is no renderer for these triggers: they are hand-written
// in `stubs/migrations/create_tenant_audit_logs_table.stub` and
// `stubs/migrations/create_worm_ledger_table.stub`, which is the state WRM-05's stub generator
// replaces. So the text below is copied from those two files and the copy is this measurement's own
// limit, stated here rather than discovered: this probe measures the triggers a host HAS today, and
// the probe that measures the generator's output is its sibling, taken after the generator exists.
//
// AND THE TWO STUBS DO NOT SHARE ONE FUNCTION, which `13-audit-worm.md` says twice that they do.
// WRM-05's statement reads that `create_worm_ledger_table` installs "the same three plus the
// `worm_ledger_no_mutate` function they share", and the honesty bound reads that "both stubs point
// their three triggers at one shared function". In this tree each stub declares its own:
// `tenant_audit_logs_no_mutate` and `worm_ledger_no_mutate`. The claims below are taken over ONE
// table because the shape is per table either way, and the correction is recorded in the invariant.
//
//   node w4_trigger_shape.mjs            (PGPORT defaults to 55497)
//
// Isolation: database `probe_w4` and roles `owner_w4` and `rt_w4`, dropped at the start and at the end.
import { createRequire } from 'node:module'

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')

const PORT = Number(process.env.PGPORT ?? 55497)
const SUPER = process.env.PGUSER ?? 'postgres'
const DB = 'probe_w4'
const OWNER = 'owner_w4'
const RT = 'rt_w4'
const BACKOFFICE = 'backoffice'

let failures = 0
let claims = 0
const red = []
function check(id, claim, actual, expected, note = '') {
  claims++
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) {
    failures++
    red.push(`W4-${id} ${claim}`)
  }
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} W4-${id} ${claim} :: got ${JSON.stringify(actual)}` +
      `${ok ? '' : `, expected ${JSON.stringify(expected)}`}${note ? `  [${note}]` : ''}`
  )
}

/**
 * Run a statement and report its outcome AND how many rows it touched.
 *
 * THE ROW COUNT IS NOT DECORATION AND THE FIRST CUT OF THIS PROBE PROVED IT. Three claims came back
 * green-shaped over an EMPTY table: a `BEFORE UPDATE FOR EACH ROW` trigger is not asked about a
 * statement that matches no row, so `UPDATE ... SET action = 'x'` succeeds and the trigger is never
 * consulted. Read as `outcome === 'ok'` alone, that is indistinguishable from a trigger that
 * PERMITTED the write, which is the inert-witness shape this repository counts instances of: a claim
 * whose subject was absent reading as a claim whose subject answered. Every claim here about a
 * row-level trigger asserts the count as well, and `seed` is what guarantees there is a subject, so a
 * statement that reached no row cannot pass for one that was allowed through.
 */
async function attempt(fn) {
  try {
    const res = await fn()
    return { outcome: 'ok', detail: '', rows: res?.rows ?? [], count: res?.rowCount ?? 0 }
  } catch (e) {
    return {
      outcome: e.code ?? 'error',
      detail: String(e.message).replace(/\s+/g, ' ').trim(),
      rows: [],
      count: 0,
    }
  }
}

async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
}

/**
 * The projection WRM-05's reader is specified over: one row per trigger, with the columns the
 * invariant's extensions name. `tgtype` is returned RAW, because a bitmask is what the catalog stores
 * and decoding it is the reader's job rather than the query's.
 */
const TRIGGER_SQL = `
  SELECT t.tgname AS name,
         t.tgenabled::text AS tgenabled,
         t.tgtype AS tgtype,
         t.tgqual IS NOT NULL AS has_when,
         md5(p.prosrc) AS body_digest
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE n.nspname = $1 AND c.relname = $2 AND NOT t.tgisinternal
   ORDER BY t.tgname`

/** The statements `create_tenant_audit_logs_table.stub` defers, with the schema interpolated. */
function stubTriggers(schema, table) {
  return [
    `CREATE OR REPLACE FUNCTION ${schema}.${table}_no_mutate()
       RETURNS TRIGGER AS $$
       BEGIN
         RAISE EXCEPTION '${table} is append-only; UPDATE/DELETE is forbidden'
           USING ERRCODE = 'insufficient_privilege';
       END;
       $$ LANGUAGE plpgsql;`,
    `CREATE TRIGGER ${table}_no_update
       BEFORE UPDATE ON ${schema}.${table}
       FOR EACH ROW EXECUTE FUNCTION ${schema}.${table}_no_mutate();`,
    `CREATE TRIGGER ${table}_no_delete
       BEFORE DELETE ON ${schema}.${table}
       FOR EACH ROW EXECUTE FUNCTION ${schema}.${table}_no_mutate();`,
    `CREATE TRIGGER ${table}_no_truncate
       BEFORE TRUNCATE ON ${schema}.${table}
       FOR EACH STATEMENT EXECUTE FUNCTION ${schema}.${table}_no_mutate();`,
  ]
}

const su = await connect(SUPER, 'postgres')
await su.query(`DROP DATABASE IF EXISTS ${DB}`)
await su.query(`REVOKE SET ON PARAMETER session_replication_role FROM ${RT}`).catch(() => {})
await su.query(`DROP ROLE IF EXISTS ${OWNER}`)
await su.query(`DROP ROLE IF EXISTS ${RT}`)
// The owner is neither superuser nor BYPASSRLS, which is the host ISO-15 admits and the only one on
// which any of this means anything.
await su.query(`CREATE ROLE ${OWNER} LOGIN NOSUPERUSER NOBYPASSRLS CREATEDB`)
await su.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS`)
await su.query(`CREATE DATABASE ${DB} OWNER ${OWNER}`)
await su.end()

const owner = await connect(OWNER)
await owner.query(`CREATE SCHEMA ${BACKOFFICE} AUTHORIZATION ${OWNER}`)

// One chained table, the shape `tenant_audit_logs` has after WRM-03 extends it, which is all these
// claims need: a primary key and one column an UPDATE can move.
await owner.query(`
  CREATE TABLE ${BACKOFFICE}.chained (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NULL,
    action text NOT NULL,
    seq bigint NOT NULL
  )`)
for (const sql of stubTriggers(BACKOFFICE, 'chained')) await owner.query(sql)

const readTriggers = async (client = owner) =>
  (await client.query(TRIGGER_SQL, [BACKOFFICE, 'chained'])).rows

/**
 * Put exactly `n` rows in the chain, whatever is there now, so a statement under test has a subject.
 *
 * It is a function and not two inserts because the claims below delete and truncate deliberately, and
 * the first cut of this probe left three later claims running over the table an earlier one had
 * emptied. A seed before each group, which asserts what it seeded, is the cheapest thing that cannot
 * drift. It runs as the OWNER with the triggers in whatever state the previous group left them, which
 * is why it deletes through a path the `delete` trigger permits only when that trigger is disabled:
 * every caller below seeds while the delete trigger is absent or disabled, or seeds by inserting into
 * an already empty table.
 */
async function seed(n) {
  const { rows: before } = await owner.query(
    `SELECT count(*)::int AS n FROM ${BACKOFFICE}.chained`
  )
  if (before[0].n !== 0) {
    await owner.query(`ALTER TABLE ${BACKOFFICE}.chained DISABLE TRIGGER chained_no_delete`)
    await owner.query(`DELETE FROM ${BACKOFFICE}.chained`)
    await owner.query(`ALTER TABLE ${BACKOFFICE}.chained ENABLE ALWAYS TRIGGER chained_no_delete`)
  }
  for (let i = 1; i <= n; i++) {
    await owner.query(
      `INSERT INTO ${BACKOFFICE}.chained (tenant_id, action, seq) VALUES (NULL, 'genesis', $1)`,
      [i]
    )
  }
  const { rows } = await owner.query(`SELECT count(*)::int AS n FROM ${BACKOFFICE}.chained`)
  if (rows[0].n !== n) {
    throw new Error(`w4: seed asked for ${n} rows and the table holds ${rows[0].n}`)
  }
}

// ---------------------------------------------------------------------------
// 1. WHAT THE STUBS' TRIGGERS READ AS. The claims the reader's vocabulary rests on.
// ---------------------------------------------------------------------------
let rows = await readTriggers()
check('01', 'the stub creates exactly three triggers on a chain table', rows.map((r) => r.name), [
  'chained_no_delete',
  'chained_no_truncate',
  'chained_no_update',
])
check(
  '02',
  "every one of them reads tgenabled 'O', which is what CREATE TRIGGER gives",
  rows.map((r) => r.tgenabled),
  ['O', 'O', 'O'],
  "'O' is one of TRIGGER_ENABLEMENTS' four members"
)
check(
  '03',
  'their tgtype bitmasks are BEFORE DELETE ROW, BEFORE TRUNCATE STATEMENT and BEFORE UPDATE ROW',
  rows.map((r) => Number(r.tgtype)),
  [11, 34, 19],
  'ROW=1 BEFORE=2 INSERT=4 DELETE=8 UPDATE=16 TRUNCATE=32'
)
check('04', 'and none of the three carries a WHEN clause', rows.map((r) => r.has_when), [
  false,
  false,
  false,
])

// ---------------------------------------------------------------------------
// 2. THE INVARIANT'S OWN TEXT, TESTED. WRM-05's boot check is specified as requiring a trigger per
// mutating command that is `BEFORE` and `FOR EACH ROW`. A TRUNCATE trigger cannot be per-row, so that
// specification is not satisfiable as written and the shape read has to key the level per command.
// ---------------------------------------------------------------------------
const rowTruncate = await attempt(() =>
  owner.query(`
    CREATE TRIGGER chained_row_truncate
      BEFORE TRUNCATE ON ${BACKOFFICE}.chained
      FOR EACH ROW EXECUTE FUNCTION ${BACKOFFICE}.chained_no_mutate()`)
)
check(
  '05',
  'a TRUNCATE trigger declared FOR EACH ROW is REFUSED by the engine',
  rowTruncate.outcome,
  '0A000',
  rowTruncate.detail
)

// ---------------------------------------------------------------------------
// 3. ROUTE ONE: THE REPLICA SESSION. An `O` trigger does not fire where
// `session_replication_role` is `replica`, and no projection of pg_trigger can see it happened.
// ---------------------------------------------------------------------------
for (let i = 1; i <= 2; i++) {
  await owner.query(
    `INSERT INTO ${BACKOFFICE}.chained (tenant_id, action, seq) VALUES (NULL, 'genesis', $1)`,
    [i]
  )
}
const blocked = await attempt(() =>
  owner.query(`UPDATE ${BACKOFFICE}.chained SET action = 'rewritten'`)
)
check(
  '06',
  "with tgenabled 'O' an ordinary UPDATE over two rows is refused by the trigger",
  blocked.outcome,
  '42501',
  blocked.detail
)

// WHO CAN ENTER THE REPLICA SESSION AT ALL, measured FIRST because the first cut of this probe
// assumed the table's owner could and it cannot. `session_replication_role` is `SUSET`, so the route
// needs a superuser session, which is what `pg_restore` and several migration tools are. That is
// stronger than the frozen pass's E5-G3, which measured it of a non-superuser role generally; here it
// is measured of the role that OWNS the chain table, which is the one an operator would expect to.
const ownerSets = await attempt(() => owner.query(`SET session_replication_role = 'replica'`))
check(
  '07',
  "the chain table's own non-superuser OWNER cannot set session_replication_role",
  ownerSets.outcome,
  '42501',
  ownerSets.detail
)

const suDb = await connect(SUPER)
await suDb.query(`SET session_replication_role = 'replica'`)
const slipped = await attempt(() =>
  suDb.query(`UPDATE ${BACKOFFICE}.chained SET action = 'rewritten' RETURNING action`)
)
check(
  '08',
  "in a superuser session whose replication role is 'replica' the UPDATE rewrites both rows",
  [slipped.outcome, slipped.count, slipped.rows[0]?.action],
  ['ok', 2, 'rewritten'],
  'the route WRM-05 names, re-observed on this cluster'
)
const deleted = await attempt(() => suDb.query(`DELETE FROM ${BACKOFFICE}.chained`))
check(
  '09',
  'and so does a DELETE of the whole chain',
  [deleted.outcome, deleted.count],
  ['ok', 2],
  deleted.detail
)
await suDb.query(`SET session_replication_role = 'origin'`)

rows = await readTriggers()
check(
  '10',
  'after which every trigger still reads exactly what it read before',
  rows.map((r) => [r.tgenabled, Number(r.tgtype), r.has_when]),
  [
    ['O', 11, false],
    ['O', 34, false],
    ['O', 19, false],
  ],
  'no projection of pg_trigger can see that some past session had the role set'
)

// ---------------------------------------------------------------------------
// 4. WHAT `ENABLE ALWAYS` CHANGES, which is the renderer's answer to route one.
// ---------------------------------------------------------------------------
for (const name of ['chained_no_update', 'chained_no_delete', 'chained_no_truncate']) {
  await owner.query(`ALTER TABLE ${BACKOFFICE}.chained ENABLE ALWAYS TRIGGER ${name}`)
}
rows = await readTriggers()
check(
  '11',
  "ENABLE ALWAYS on an existing 'O' trigger moves tgenabled to 'A' and nothing else",
  rows.map((r) => [r.tgenabled, Number(r.tgtype), r.has_when]),
  [
    ['A', 11, false],
    ['A', 34, false],
    ['A', 19, false],
  ],
  'so the command is a repair a host can run on a table it already published'
)

const again = await attempt(() =>
  owner.query(`ALTER TABLE ${BACKOFFICE}.chained ENABLE ALWAYS TRIGGER chained_no_update`)
)
const afterAgain = (await readTriggers()).map((r) => r.tgenabled)
check(
  '12',
  'running it a second time succeeds and changes nothing, so the artefact is idempotent',
  [again.outcome, afterAgain],
  ['ok', ['A', 'A', 'A']],
  again.detail
)

await seed(2)
await suDb.query(`SET session_replication_role = 'replica'`)
const refusedAlways = await attempt(() =>
  suDb.query(`UPDATE ${BACKOFFICE}.chained SET action = 'rewritten'`)
)
const truncAlways = await attempt(() => suDb.query(`TRUNCATE ${BACKOFFICE}.chained`))
const survived = (await owner.query(`SELECT count(*)::int AS n FROM ${BACKOFFICE}.chained`)).rows[0]
  .n
check(
  '13',
  "with tgenabled 'A' the replica session's UPDATE and TRUNCATE are refused and both rows survive",
  [refusedAlways.outcome, truncAlways.outcome, survived],
  ['42501', '42501', 2],
  'which is why the renderer emits ENABLE ALWAYS rather than relying on CREATE TRIGGER'
)
await suDb.query(`SET session_replication_role = 'origin'`)

// ---------------------------------------------------------------------------
// 5. WHAT A PER-TRIGGER READER BUYS, which is the whole of WRM-05's own half: one trigger disabled on
// one table is a state the old control's projection could not represent.
// ---------------------------------------------------------------------------
await seed(3)
await owner.query(`ALTER TABLE ${BACKOFFICE}.chained DISABLE TRIGGER chained_no_delete`)
rows = await readTriggers()
check(
  '14',
  "disabling one trigger reads 'D' for that one and leaves the other two at 'A'",
  rows.map((r) => [r.name, r.tgenabled]),
  [
    ['chained_no_delete', 'D'],
    ['chained_no_truncate', 'A'],
    ['chained_no_update', 'A'],
  ],
  'the state a control reporting one status per table cannot report'
)
const deletedWhileDisabled = await attempt(() =>
  owner.query(`DELETE FROM ${BACKOFFICE}.chained WHERE seq = 1`)
)
const updatedWhileDisabled = await attempt(() =>
  owner.query(`UPDATE ${BACKOFFICE}.chained SET action = 'x'`)
)
const leftAfterDisable = (
  await owner.query(`SELECT count(*)::int AS n FROM ${BACKOFFICE}.chained`)
).rows[0].n
check(
  '15',
  "the 'D' trigger does not fire, removing one of three rows, while the 'A' update trigger still does",
  [
    deletedWhileDisabled.outcome,
    deletedWhileDisabled.count,
    updatedWhileDisabled.outcome,
    leftAfterDisable,
  ],
  ['ok', 1, '42501', 2],
  'so enablement per trigger is the property, not presence per table'
)
await owner.query(`ALTER TABLE ${BACKOFFICE}.chained ENABLE ALWAYS TRIGGER chained_no_delete`)

// ---------------------------------------------------------------------------
// 6. ROUTE TWO: THE INERT TRIGGER. Present, enabled ALWAYS, correctly digested, and it permits.
// This is what the boot's SHAPE read is for and what a read of `tgenabled` alone cannot see.
// ---------------------------------------------------------------------------
const bodyBefore = (await readTriggers())[0].body_digest
await owner.query(`DROP TRIGGER chained_no_update ON ${BACKOFFICE}.chained`)
await owner.query(`
  CREATE TRIGGER chained_no_update
    BEFORE UPDATE ON ${BACKOFFICE}.chained
    FOR EACH ROW WHEN (false) EXECUTE FUNCTION ${BACKOFFICE}.chained_no_mutate()`)
await owner.query(`ALTER TABLE ${BACKOFFICE}.chained ENABLE ALWAYS TRIGGER chained_no_update`)
rows = await readTriggers()
const inert = rows.find((r) => r.name === 'chained_no_update')
check(
  '16',
  "a trigger recreated WHEN (false) still reads 'A' and its function's digest is unchanged",
  [inert.tgenabled, Number(inert.tgtype), inert.body_digest === bodyBefore],
  ['A', 19, true],
  'so enablement and a function digest together say nothing about whether it fires'
)
check(
  '17',
  'and tgqual is the one column that distinguishes it',
  inert.has_when,
  true,
  'which is why the boot reads tgtype and tgqual and not tgenabled alone'
)
await seed(2)
const inertUpdate = await attempt(() =>
  owner.query(`UPDATE ${BACKOFFICE}.chained SET action = 'rewritten' RETURNING action`)
)
check(
  '18',
  'the inert trigger permits the UPDATE it was created to refuse, over both rows',
  [inertUpdate.outcome, inertUpdate.count, inertUpdate.rows[0]?.action],
  ['ok', 2, 'rewritten'],
  inertUpdate.detail
)

// ---------------------------------------------------------------------------
// 7. ROUTE THREE: THE REPLACED BODY. Every projection above reads clean and the trigger permits, which
// is why the digest is a doctor REPORT and not a boot refusal.
// ---------------------------------------------------------------------------
await owner.query(`DROP TRIGGER chained_no_update ON ${BACKOFFICE}.chained`)
await owner.query(`
  CREATE TRIGGER chained_no_update
    BEFORE UPDATE ON ${BACKOFFICE}.chained
    FOR EACH ROW EXECUTE FUNCTION ${BACKOFFICE}.chained_no_mutate()`)
await owner.query(`ALTER TABLE ${BACKOFFICE}.chained ENABLE ALWAYS TRIGGER chained_no_update`)
await owner.query(`
  CREATE OR REPLACE FUNCTION ${BACKOFFICE}.chained_no_mutate()
    RETURNS TRIGGER AS $$ BEGIN RETURN NEW; END; $$ LANGUAGE plpgsql`)
rows = await readTriggers()
check(
  '19',
  "with the function's body replaced by RETURN NEW every trigger still reads 'A' with no WHEN clause",
  rows.map((r) => [r.tgenabled, r.has_when]),
  [
    ['A', false],
    ['A', false],
    ['A', false],
  ]
)
await seed(2)
const bodySwap = await attempt(() =>
  owner.query(`UPDATE ${BACKOFFICE}.chained SET action = 'rewritten' RETURNING action`)
)
check(
  '20',
  'and the UPDATE rewrites both rows, while the digest is the only column that moved',
  [bodySwap.outcome, bodySwap.count, (await readTriggers())[0].body_digest === bodyBefore],
  ['ok', 2, false],
  'the route the digest watches, which is why WRM-05 reports it rather than refusing a boot on it'
)

// ---------------------------------------------------------------------------
// 8. WHO ELSE CAN REACH ROUTE ONE, AND THE ONE WAY A HOST OPENS IT WIDER. `GRANT SET ON PARAMETER`
// exists from PostgreSQL 15, so a host that granted it has handed the route to request-path code, and
// `ENABLE ALWAYS` is then the only thing in the way. Recorded because nothing in sol can see such a
// grant and WRM-05's reader cannot report it.
// ---------------------------------------------------------------------------
await owner.query(`GRANT USAGE ON SCHEMA ${BACKOFFICE} TO ${RT}`)
await owner.query(`GRANT SELECT, UPDATE, DELETE ON ${BACKOFFICE}.chained TO ${RT}`)
const rt = await connect(RT)
const setRole = await attempt(() => rt.query(`SET session_replication_role = 'replica'`))
check(
  '21',
  'an ordinary runtime role cannot set session_replication_role either',
  setRole.outcome,
  '42501',
  setRole.detail
)

const suGrant = await connect(SUPER)
await suGrant.query(`GRANT SET ON PARAMETER session_replication_role TO ${RT}`)
await suGrant.end()
const setRoleGranted = await attempt(() => rt.query(`SET session_replication_role = 'replica'`))
check(
  '22',
  'GRANT SET ON PARAMETER hands the route to a non-superuser, which is a grant sol cannot see',
  setRoleGranted.outcome,
  'ok',
  setRoleGranted.detail
)

// THE FUNCTION BODY IS PUT BACK FIRST, because claim 20 replaced it with `RETURN NEW` and a trigger
// whose body permits is not what this claim is about. A probe that left that mutation in place would
// have measured claim 20 a second time under a different name.
await owner.query(`
  CREATE OR REPLACE FUNCTION ${BACKOFFICE}.chained_no_mutate()
    RETURNS TRIGGER AS $$
    BEGIN
      RAISE EXCEPTION 'chained is append-only; UPDATE/DELETE is forbidden'
        USING ERRCODE = 'insufficient_privilege';
    END;
    $$ LANGUAGE plpgsql`)
await seed(2)
const grantedUpdate = await attempt(() =>
  rt.query(`UPDATE ${BACKOFFICE}.chained SET action = 'rewritten'`)
)
const survivedGrant = (
  await owner.query(`SELECT count(*)::int AS n FROM ${BACKOFFICE}.chained`)
).rows[0].n
check(
  '23',
  "and the ALWAYS triggers still refuse it, which is the whole value of 'A' over 'O'",
  [grantedUpdate.outcome, survivedGrant],
  ['42501', 2],
  grantedUpdate.detail
)
await rt.end()

console.log('')
if (failures === 0) {
  console.log(`w4: all ${claims} claims held.`)
} else {
  console.log(`w4: ${failures} of ${claims} claim(s) did not hold:`)
  for (const line of red) console.log(`  - ${line}`)
}

await owner.end()
await suDb.end()
const cleanup = await connect(SUPER, 'postgres')
// THE PARAMETER GRANT HAS TO GO BEFORE THE ROLE DOES, and it is a cluster-wide privilege rather than
// a database one, so dropping the database does not take it along: `DROP ROLE` answers `2BP01`,
// "privileges for parameter session_replication_role". Worth the lines because a probe that cannot
// clean up after itself is one nobody runs twice.
await cleanup.query(`REVOKE SET ON PARAMETER session_replication_role FROM ${RT}`)
await cleanup.query(`DROP DATABASE IF EXISTS ${DB}`)
await cleanup.query(`DROP ROLE IF EXISTS ${OWNER}`)
await cleanup.query(`DROP ROLE IF EXISTS ${RT}`)
await cleanup.end()
process.exit(failures === 0 ? 0 : 1)
