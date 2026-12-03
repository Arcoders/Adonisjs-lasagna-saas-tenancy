// Probe w6. WRM-05's hardening half: the renderer's own output installed against a real engine, and
// the boot verdict read off the catalog it produces.
//
// Question: w4 measured what the ENGINE does and w5 measured that the reader REPORTS it. This asks the
// third question, which is the only one that can fail in a way the other two cannot see: does the
// renderer emit statements that (1) run, (2) produce `tgenabled = 'A'` with no WHEN clause at the
// level each command needs, (3) are idempotent, (4) repair a host whose triggers are the carried
// `'O'`, and (5) leave the boot verdict `refusing`. Every claim is expected to HOLD.
//
// IT INSTALLS THE RENDERER'S OUTPUT AND NOTHING ELSE, which is the rule this wave's other probes
// follow and the reason it exists: `renderImmutabilityTriggers` is what a host's migration and
// `sol:audit:harden` both call, so a mutant of the DDL can only redden a probe that installs what the
// renderer emits. `npm run build:all` is a precondition and this probe REFUSES with exit 2 without it.
//
// AND THE CARRIED STUB'S TEXT IS HERE ON PURPOSE, as the BEFORE state. The repair's whole subject is a
// host that took the old stub, so the probe creates the triggers the way that stub did, measures the
// verdict as `weak`, runs the renderer, and measures it as `refusing`. A probe that only ever
// installed the new output would prove the new output is fine and say nothing about the repair.
//
//   node w6_trigger_harden.mjs            (PGPORT defaults to 55497)
//
// Isolation: database `probe_w6` and roles `owner_w6`, `rt_w6`, dropped at the start and at the end.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const BUILD = 'C:/LASAGNA/packages/sol/build/src'
const NEEDED = [
  'audit/immutability_trigger_install.js',
  'audit/immutability_triggers.js',
  'audit/unpublished/immutability_trigger_boot.js',
  'config.js',
]
for (const mod of NEEDED) {
  if (!existsSync(`${BUILD}/${mod}`)) {
    console.error(
      `w6: ${BUILD}/${mod} is absent, so this probe would have to hand-write the statements it ` +
        `exists to judge. Run \`npm run build:all\` first. Refusing rather than measuring something else.`
    )
    process.exit(2)
  }
}

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const { renderImmutabilityTriggers, renderAllImmutabilityTriggers, dropImmutabilityTriggers } =
  await import(pathToFileURL(`${BUILD}/audit/immutability_trigger_install.js`).href)
const { readImmutabilityTriggers } = await import(
  pathToFileURL(`${BUILD}/audit/immutability_triggers.js`).href
)
const { IMMUTABLE_TABLES } = await import(pathToFileURL(`${BUILD}/audit/immutable_tables.js`).href)
const { refuseUnhardenedTriggers } = await import(
  pathToFileURL(`${BUILD}/audit/unpublished/immutability_trigger_boot.js`).href
)
const { setConfig } = await import(pathToFileURL(`${BUILD}/config.js`).href)

const PORT = Number(process.env.PGPORT ?? 55497)
const SUPER = process.env.PGUSER ?? 'postgres'
const DB = 'probe_w6'
const OWNER = 'owner_w6'
const RT = 'rt_w6'
const BACKOFFICE = 'backoffice'

let failures = 0
let claims = 0
const red = []
function check(id, claim, actual, expected, note = '') {
  claims++
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) {
    failures++
    red.push(`W6-${id} ${claim}`)
  }
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} W6-${id} ${claim} :: got ${JSON.stringify(actual)}` +
      `${ok ? '' : `, expected ${JSON.stringify(expected)}`}${note ? `  [${note}]` : ''}`
  )
}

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

/** The `?`-to-`$n` adapter the reader's Lucid-shaped surface needs, kept to that one translation. */
function lucidLike(client) {
  return {
    async rawQuery(sql, bindings = []) {
      let i = 0
      const pgSql = sql.replace(/\?/g, () => `$${++i}`)
      if (i !== bindings.length) {
        throw new Error(`w6: ${bindings.length} binding(s) for ${i} placeholder(s)`)
      }
      return client.query(pgSql, [...bindings])
    },
  }
}

/** Exactly what the carried stub wrote: no ENABLE ALWAYS, so every trigger reads `'O'`. */
function carriedStubTriggers(schema, table) {
  return [
    `CREATE OR REPLACE FUNCTION ${schema}.${table}_no_mutate()
       RETURNS TRIGGER AS $$
       BEGIN
         RAISE EXCEPTION '${table} is append-only; UPDATE/DELETE is forbidden'
           USING ERRCODE = 'insufficient_privilege';
       END;
       $$ LANGUAGE plpgsql;`,
    `CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${schema}.${table}
       FOR EACH ROW EXECUTE FUNCTION ${schema}.${table}_no_mutate();`,
    `CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${schema}.${table}
       FOR EACH ROW EXECUTE FUNCTION ${schema}.${table}_no_mutate();`,
    `CREATE TRIGGER ${table}_no_truncate BEFORE TRUNCATE ON ${schema}.${table}
       FOR EACH STATEMENT EXECUTE FUNCTION ${schema}.${table}_no_mutate();`,
  ]
}

const su = await connect(SUPER, 'postgres')
await su.query(`DROP DATABASE IF EXISTS ${DB}`)
await su.query(`DROP ROLE IF EXISTS ${OWNER}`)
await su.query(`DROP ROLE IF EXISTS ${RT}`)
await su.query(`CREATE ROLE ${OWNER} LOGIN NOSUPERUSER NOBYPASSRLS CREATEDB`)
await su.query(`CREATE ROLE ${RT} LOGIN NOSUPERUSER NOBYPASSRLS`)
await su.query(`CREATE DATABASE ${DB} OWNER ${OWNER}`)
await su.end()

const owner = await connect(OWNER)
const db = lucidLike(owner)
await owner.query(`CREATE SCHEMA ${BACKOFFICE} AUTHORIZATION ${OWNER}`)
// `getConfig()` is what the renderer reads the schema from, which is ISO-10's rule, so the probe sets
// it rather than passing a schema the renderer would ignore.
setConfig({ backofficeSchemaName: BACKOFFICE })

const tables = [...IMMUTABLE_TABLES]
for (const table of tables) {
  await owner.query(`
    CREATE TABLE ${BACKOFFICE}.${table} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NULL,
      action text NOT NULL
    )`)
}

const verdictNow = async () =>
  refuseUnhardenedTriggers(await readImmutabilityTriggers(db, BACKOFFICE), BACKOFFICE, false)

const shapes = async () => {
  const matrix = await readImmutabilityTriggers(db, BACKOFFICE)
  return tables.map((t) =>
    ['update', 'delete', 'truncate'].map((r) => {
      const o = matrix[t][r]
      return o.kind === 'found'
        ? [o.enablement, o.timing, o.level, o.conditional]
        : [o.kind]
    })
  )
}

// ---------------------------------------------------------------------------
// 1. THE STATE OF A HOST THAT HAS NOT RUN THE MIGRATION, and the state of one that has run only the
// carried stub. The boot refuses the first and reports the second.
// ---------------------------------------------------------------------------
let v
const noTriggers = await attempt(async () => verdictNow())
check(
  '01',
  'a chain table with no trigger at all refuses the boot, and the message names the command',
  [noTriggers.outcome, /sol:audit:harden/.test(noTriggers.detail)],
  ['E_ISOLATION_CONFIG', true],
  noTriggers.detail.slice(0, 90)
)

for (const table of tables) {
  for (const sql of carriedStubTriggers(BACKOFFICE, table)) await owner.query(sql)
}
check(
  '02',
  "the carried stub's triggers read 'O' at the level each command needs",
  await shapes(),
  tables.map(() => [
    ['O', 'before', 'row', false],
    ['O', 'before', 'row', false],
    ['O', 'before', 'statement', false],
  ])
)
v = await verdictNow()
check(
  '03',
  "and the boot does NOT refuse them: the verdict is 'weak' over all six slots",
  [v.kind, v.kind === 'weak' ? v.notes.length : -1],
  ['weak', 6],
  'the state of every host that took either stub, which a refusal would brick'
)

// ---------------------------------------------------------------------------
// 2. THE RENDERER'S OUTPUT, RUN. This is the claim nothing else in the repository can make.
// ---------------------------------------------------------------------------
const statements = renderAllImmutabilityTriggers()
const install = await attempt(async () => {
  await owner.query('BEGIN')
  for (const statement of statements) await owner.query(statement)
  await owner.query('COMMIT')
})
check(
  '04',
  "every statement the renderer emits for both tables runs in one transaction",
  [install.outcome, statements.length],
  ['ok', 20],
  install.detail.slice(0, 120)
)
check(
  '05',
  "after it, every slot reads 'A' with no WHEN clause and the level its command needs",
  await shapes(),
  tables.map(() => [
    ['A', 'before', 'row', false],
    ['A', 'before', 'row', false],
    ['A', 'before', 'statement', false],
  ]),
  'which is the repair: ENABLE ALWAYS is what the carried stubs never emitted'
)
v = await verdictNow()
check(
  '06',
  "and the boot verdict is 'refusing', which is the only clean arm",
  v.kind,
  'refusing',
  'so the renderer satisfies the check that reads the catalog it produced'
)

// ---------------------------------------------------------------------------
// 3. IDEMPOTENCE, which is what makes the command a repair rather than a migration.
// ---------------------------------------------------------------------------
const again = await attempt(async () => {
  await owner.query('BEGIN')
  for (const statement of statements) await owner.query(statement)
  await owner.query('COMMIT')
})
v = await verdictNow()
check(
  '07',
  'running the whole install a second time succeeds and leaves the verdict clean',
  [again.outcome, v.kind, JSON.stringify(await shapes())],
  [
    'ok',
    'refusing',
    JSON.stringify(
      tables.map(() => [
        ['A', 'before', 'row', false],
        ['A', 'before', 'row', false],
        ['A', 'before', 'statement', false],
      ])
    ),
  ],
  again.detail.slice(0, 90)
)

// ---------------------------------------------------------------------------
// 4. THE TRIGGERS ACTUALLY REFUSE, which no projection can say. `'A'` has to beat the replica session
// that `'O'` did not.
// ---------------------------------------------------------------------------
await owner.query(
  `INSERT INTO ${BACKOFFICE}.${tables[0]} (tenant_id, action) VALUES (NULL, 'genesis')`
)
await owner.query(
  `INSERT INTO ${BACKOFFICE}.${tables[0]} (tenant_id, action) VALUES (NULL, 'genesis')`
)
const ordinary = await attempt(() =>
  owner.query(`UPDATE ${BACKOFFICE}.${tables[0]} SET action = 'rewritten'`)
)
check(
  '08',
  'an ordinary UPDATE over two rows is refused by the rendered trigger',
  ordinary.outcome,
  '42501',
  ordinary.detail.slice(0, 80)
)

const suDb = await connect(SUPER)
await suDb.query(`SET session_replication_role = 'replica'`)
const replica = await attempt(() =>
  suDb.query(`UPDATE ${BACKOFFICE}.${tables[0]} SET action = 'rewritten'`)
)
const truncated = await attempt(() => suDb.query(`TRUNCATE ${BACKOFFICE}.${tables[0]}`))
const left = (
  await owner.query(`SELECT count(*)::int AS n FROM ${BACKOFFICE}.${tables[0]}`)
).rows[0].n
check(
  '09',
  'and so is the replica session that bypassed the carried stub, with both rows surviving',
  [replica.outcome, truncated.outcome, left],
  ['42501', '42501', 2],
  'the whole point of ENABLE ALWAYS, now coming from the renderer rather than by hand'
)
await suDb.query(`SET session_replication_role = 'origin'`)

// ---------------------------------------------------------------------------
// 5. THE RENDERER REPAIRS THE THREE SHAPES A READ OF `tgenabled` ALONE CANNOT SEE.
// ---------------------------------------------------------------------------
await owner.query(
  `DROP TRIGGER ${tables[1]}_no_update ON ${BACKOFFICE}.${tables[1]}`
)
await owner.query(`
  CREATE TRIGGER ${tables[1]}_no_update BEFORE UPDATE ON ${BACKOFFICE}.${tables[1]}
    FOR EACH ROW WHEN (false) EXECUTE FUNCTION ${BACKOFFICE}.${tables[1]}_no_mutate()`)
await owner.query(
  `ALTER TABLE ${BACKOFFICE}.${tables[1]} ENABLE ALWAYS TRIGGER ${tables[1]}_no_update`
)
await owner.query(
  `ALTER TABLE ${BACKOFFICE}.${tables[1]} DISABLE TRIGGER ${tables[1]}_no_delete`
)
await owner.query(
  `ALTER TABLE ${BACKOFFICE}.${tables[1]} ENABLE REPLICA TRIGGER ${tables[1]}_no_truncate`
)
const tampered = await attempt(async () => verdictNow())
check(
  '10',
  'an inert, a disabled and a replica-only trigger each refuse the boot in one message',
  [
    tampered.outcome,
    /WHEN clause/.test(tampered.detail),
    /DISABLED/.test(tampered.detail),
    /REPLICA/.test(tampered.detail),
  ],
  ['E_ISOLATION_CONFIG', true, true, true],
  'three different repairs, each named'
)
const repaired = await attempt(async () => {
  await owner.query('BEGIN')
  for (const statement of renderImmutabilityTriggers(tables[1])) await owner.query(statement)
  await owner.query('COMMIT')
})
v = await verdictNow()
check(
  '11',
  'the renderer for that one table repairs all three and the verdict goes clean',
  [repaired.outcome, v.kind],
  ['ok', 'refusing'],
  'the WHEN clause is why each trigger is dropped rather than left in place'
)

// ---------------------------------------------------------------------------
// 6. THE DOWN STATEMENTS, and that they leave the OTHER table alone.
// ---------------------------------------------------------------------------
const down = await attempt(async () => {
  for (const statement of dropImmutabilityTriggers(tables[1])) await owner.query(statement)
})
const afterDown = await shapes()
check(
  '12',
  "down drops that table's three triggers and touches nothing on the other",
  [down.outcome, afterDown[0], afterDown[1]],
  [
    'ok',
    [
      ['A', 'before', 'row', false],
      ['A', 'before', 'row', false],
      ['A', 'before', 'statement', false],
    ],
    [['no-such-trigger'], ['no-such-trigger'], ['no-such-trigger']],
  ],
  down.detail.slice(0, 80)
)
check(
  '13',
  'and the boot then refuses, because that table admits a mutation again',
  (await attempt(async () => verdictNow())).outcome,
  'E_ISOLATION_CONFIG',
  'which is the asymmetry: down removes a guard and the boot says so'
)

// ---------------------------------------------------------------------------
// 7. THE ACKNOWLEDGEMENT, which must admit the boot and NOT make the state clean.
// ---------------------------------------------------------------------------
const acknowledged = refuseUnhardenedTriggers(
  await readImmutabilityTriggers(db, BACKOFFICE),
  BACKOFFICE,
  true
)
check(
  '14',
  'with the flag set the boot is admitted and the mutable slots are still REPORTED',
  [
    acknowledged.kind,
    acknowledged.kind === 'weak' ? acknowledged.notes.length : -1,
    acknowledged.kind === 'weak' ? /NOTHING in the database refuses/.test(acknowledged.notes.join(' ')) : false,
  ],
  ['weak', 3, true],
  'a flag admits a boot and never makes a state clean'
)

console.log('')
if (failures === 0) {
  console.log(`w6: all ${claims} claims held.`)
} else {
  console.log(`w6: ${failures} of ${claims} claim(s) did not hold:`)
  for (const line of red) console.log(`  - ${line}`)
}

await owner.end()
await suDb.end()
const cleanup = await connect(SUPER, 'postgres')
await cleanup.query(`DROP DATABASE IF EXISTS ${DB}`)
await cleanup.query(`DROP ROLE IF EXISTS ${OWNER}`)
await cleanup.query(`DROP ROLE IF EXISTS ${RT}`)
await cleanup.end()
process.exit(failures === 0 ? 0 : 1)
