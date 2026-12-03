// Probe w5. WRM-05's reader, driven against a real catalog over every state w4 measured.
//
// Question: w4 measured what `pg_trigger` holds. This probe asks whether
// `readImmutabilityTriggers()` REPORTS it, which is a different question and the only one a fake
// cannot answer: a fake has no catalog, so a projection that named a column wrongly, bound its
// parameters in an order the driver reads differently, or decoded `tgtype` with the wrong bit would
// pass every unit assertion in this repository. That is the lesson w3 paid for in this same wave,
// where `RETURN QUERY` compared `char(64)` against `text` and three appends that could not write a
// row on any host read green over 980 tests.
//
// IT IMPORTS THE BUILT MODULE AND REFUSES WITHOUT IT, which is the rule this wave's other probes
// follow: a mutant of the reader can only redden a probe that runs the reader. Every claim is
// expected to HOLD.
//
//   node w5_trigger_reader.mjs            (PGPORT defaults to 55497)
//
// Isolation: database `probe_w5` and role `owner_w5`, dropped at the start and at the end.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const BUILD = 'C:/LASAGNA/packages/sol/build/src'
const MODULE = `${BUILD}/audit/immutability_triggers.js`
if (!existsSync(MODULE)) {
  console.error(
    `w5: ${MODULE} is absent, so this probe would have to re-implement the projection it exists to ` +
      `judge. Run \`npm run build:all\` first. Refusing rather than measuring something else.`
  )
  process.exit(2)
}

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const {
  readImmutabilityTriggers,
  IMMUTABILITY_TRIGGER_ROLES,
  TRIGGER_ENABLEMENTS,
  REQUIRED_TRIGGER_LEVEL,
  parseTriggerType,
} = await import(pathToFileURL(MODULE).href)
// `IMMUTABLE_TABLES` comes from its OWN module and is deliberately not re-exported by the reader:
// wave 4 landed it with its first reader and the reader imports it, so taking it from anywhere else
// here would be this probe inventing a second spelling of the array it is testing against.
const { IMMUTABLE_TABLES } = await import(
  pathToFileURL(`${BUILD}/audit/immutable_tables.js`).href
)

const PORT = Number(process.env.PGPORT ?? 55497)
const SUPER = process.env.PGUSER ?? 'postgres'
const DB = 'probe_w5'
const OWNER = 'owner_w5'
const BACKOFFICE = 'backoffice'

let failures = 0
let claims = 0
const red = []
function check(id, claim, actual, expected, note = '') {
  claims++
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) {
    failures++
    red.push(`W5-${id} ${claim}`)
  }
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} W5-${id} ${claim} :: got ${JSON.stringify(actual)}` +
      `${ok ? '' : `, expected ${JSON.stringify(expected)}`}${note ? `  [${note}]` : ''}`
  )
}

async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
}

/**
 * The reader takes a `rawQuery(sql, bindings)` surface with `?` placeholders, which is Lucid's and not
 * node-postgres'. This adapter is the ONE thing in this probe that stands in for production, and it
 * is kept to the single translation the interface implies so that a defect in the reader cannot hide
 * here: `?` becomes `$1`, `$2` in order, and nothing else is touched.
 */
function lucidLike(client) {
  return {
    async rawQuery(sql, bindings = []) {
      let i = 0
      const pgSql = sql.replace(/\?/g, () => `$${++i}`)
      if (i !== bindings.length) {
        throw new Error(
          `w5: the reader passed ${bindings.length} binding(s) for ${i} placeholder(s), which is a ` +
            `defect in the query rather than in this adapter`
        )
      }
      return client.query(pgSql, [...bindings])
    },
  }
}

function stubTriggers(schema, table) {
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
await su.query(`CREATE ROLE ${OWNER} LOGIN NOSUPERUSER NOBYPASSRLS CREATEDB`)
await su.query(`CREATE DATABASE ${DB} OWNER ${OWNER}`)
await su.end()

const owner = await connect(OWNER)
const db = lucidLike(owner)
await owner.query(`CREATE SCHEMA ${BACKOFFICE} AUTHORIZATION ${OWNER}`)

const roles = [...IMMUTABILITY_TRIGGER_ROLES]
const tables = [...IMMUTABLE_TABLES]
const kinds = (matrix) => tables.map((t) => roles.map((r) => matrix[t][r].kind))

// ---------------------------------------------------------------------------
// 1. BEFORE ANY TABLE EXISTS. The fourth member of the union is the whole subject here: the design's
// three-member version answers `no-such-trigger` for a host that has not run the migration, which is
// true and sends an operator to the wrong repair.
// ---------------------------------------------------------------------------
let matrix = await readImmutabilityTriggers(db, BACKOFFICE)
check(
  '01',
  'with neither chain table created, every slot reads no-such-relation',
  kinds(matrix),
  tables.map(() => roles.map(() => 'no-such-relation')),
  'and not no-such-trigger, which is the repair `migration:run` rather than `sol:audit:harden`'
)
check(
  '02',
  'and the matrix is total over both arrays with no extra keys',
  [Object.keys(matrix).sort(), Object.keys(matrix[tables[0]]).sort()],
  [[...tables].sort(), [...roles].sort()]
)

// ---------------------------------------------------------------------------
// 2. ONE TABLE CREATED AND NO TRIGGERS. The two absences separate, which is the point of claim 1.
// ---------------------------------------------------------------------------
for (const table of tables) {
  await owner.query(`
    CREATE TABLE ${BACKOFFICE}.${table} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NULL,
      action text NOT NULL
    )`)
}
matrix = await readImmutabilityTriggers(db, BACKOFFICE)
check(
  '03',
  'with both tables created and no triggers, every slot reads no-such-trigger',
  kinds(matrix),
  tables.map(() => roles.map(() => 'no-such-trigger')),
  'the state `sol:audit:harden` repairs'
)

// ---------------------------------------------------------------------------
// 3. THE STUBS' OWN TRIGGERS, read. The three columns and the per-command level.
// ---------------------------------------------------------------------------
for (const table of tables) {
  for (const sql of stubTriggers(BACKOFFICE, table)) await owner.query(sql)
}
matrix = await readImmutabilityTriggers(db, BACKOFFICE)
check(
  '04',
  'every slot is found once the stubs have run',
  kinds(matrix),
  tables.map(() => roles.map(() => 'found'))
)
check(
  '05',
  "and every one reads enablement 'O', timing 'before' and no WHEN clause",
  tables.map((t) => roles.map((r) => [matrix[t][r].enablement, matrix[t][r].timing, matrix[t][r].conditional])),
  tables.map(() => roles.map(() => ['O', 'before', false])),
  'which is what CREATE TRIGGER gives and is the state the harden command moves'
)
check(
  '06',
  'the LEVEL is per command: row for update and delete, statement for truncate',
  tables.map((t) => roles.map((r) => matrix[t][r].level)),
  tables.map(() => roles.map((r) => REQUIRED_TRIGGER_LEVEL[r])),
  'the engine refuses a per-row TRUNCATE trigger [W4-05], so a uniform FOR EACH ROW is unsatisfiable'
)
check(
  '07',
  "the two tables' functions have DIFFERENT digests, so they are not one shared function",
  matrix[tables[0]].update.bodyDigest === matrix[tables[1]].update.bodyDigest,
  false,
  "13-audit-worm.md says twice that both stubs share `worm_ledger_no_mutate`; in this tree each declares its own"
)

// ---------------------------------------------------------------------------
// 4. ONE TRIGGER DISABLED ON ONE TABLE. The state the old control's projection could not represent,
// reported by this one.
// ---------------------------------------------------------------------------
await owner.query(`ALTER TABLE ${BACKOFFICE}.${tables[0]} DISABLE TRIGGER ${tables[0]}_no_delete`)
matrix = await readImmutabilityTriggers(db, BACKOFFICE)
check(
  '08',
  "disabling one trigger on one table moves exactly that slot to 'D'",
  tables.map((t) => roles.map((r) => matrix[t][r].enablement)),
  [
    ['O', 'D', 'O'],
    ['O', 'O', 'O'],
  ],
  'per table and per trigger, which is WRM-05 in one claim'
)

// ---------------------------------------------------------------------------
// 5. `ENABLE ALWAYS` AND THE REPLICA MODE, both of which are members of the vocabulary rather than a
// boolean, which is the cheaper fix WRM-05 forecloses.
// ---------------------------------------------------------------------------
await owner.query(`ALTER TABLE ${BACKOFFICE}.${tables[0]} ENABLE ALWAYS TRIGGER ${tables[0]}_no_delete`)
await owner.query(`ALTER TABLE ${BACKOFFICE}.${tables[0]} ENABLE REPLICA TRIGGER ${tables[0]}_no_update`)
matrix = await readImmutabilityTriggers(db, BACKOFFICE)
check(
  '09',
  "ENABLE ALWAYS reads 'A' and ENABLE REPLICA reads 'R', distinctly",
  [matrix[tables[0]].delete.enablement, matrix[tables[0]].update.enablement],
  ['A', 'R'],
  "a boolean computed as `tgenabled !== 'D'` would call the 'R' one enabled while it does not fire on a primary"
)
check(
  '10',
  'and all four members of the vocabulary have now been read from a real catalog',
  [...new Set([
    ...tables.flatMap((t) => roles.map((r) => matrix[t][r].enablement)),
    'D',
  ])].sort(),
  [...TRIGGER_ENABLEMENTS].sort(),
  "'D' from claim 8, 'A' and 'R' from claim 9, 'O' from claim 5"
)

// ---------------------------------------------------------------------------
// 6. THE INERT TRIGGER, which the reader has to report as `found` with `conditional` true, because it
// IS there and IS enabled and does not fire.
// ---------------------------------------------------------------------------
await owner.query(`DROP TRIGGER ${tables[1]}_no_update ON ${BACKOFFICE}.${tables[1]}`)
await owner.query(`
  CREATE TRIGGER ${tables[1]}_no_update BEFORE UPDATE ON ${BACKOFFICE}.${tables[1]}
    FOR EACH ROW WHEN (false) EXECUTE FUNCTION ${BACKOFFICE}.${tables[1]}_no_mutate()`)
await owner.query(`ALTER TABLE ${BACKOFFICE}.${tables[1]} ENABLE ALWAYS TRIGGER ${tables[1]}_no_update`)
matrix = await readImmutabilityTriggers(db, BACKOFFICE)
check(
  '11',
  "the WHEN (false) trigger reads found, 'A', and conditional true",
  [
    matrix[tables[1]].update.kind,
    matrix[tables[1]].update.enablement,
    matrix[tables[1]].update.conditional,
  ],
  ['found', 'A', true],
  'present, enabled always, correctly digested and inert: the state the shape read exists for'
)

// ---------------------------------------------------------------------------
// 7. A TRIGGER THAT FIRES ON TWO COMMANDS OCCUPIES TWO SLOTS, which falls out of keying on `tgtype`.
// ---------------------------------------------------------------------------
await owner.query(`DROP TRIGGER ${tables[1]}_no_delete ON ${BACKOFFICE}.${tables[1]}`)
await owner.query(`DROP TRIGGER ${tables[1]}_no_update ON ${BACKOFFICE}.${tables[1]}`)
await owner.query(`
  CREATE TRIGGER ${tables[1]}_no_write BEFORE UPDATE OR DELETE ON ${BACKOFFICE}.${tables[1]}
    FOR EACH ROW EXECUTE FUNCTION ${BACKOFFICE}.${tables[1]}_no_mutate()`)
matrix = await readImmutabilityTriggers(db, BACKOFFICE)
check(
  '12',
  'one BEFORE UPDATE OR DELETE trigger fills both the update and the delete slot',
  [matrix[tables[1]].update.kind, matrix[tables[1]].delete.kind, matrix[tables[1]].truncate.kind],
  ['found', 'found', 'found'],
  'a reader that filed it once would report no-such-trigger for whichever command it did not pick'
)

// ---------------------------------------------------------------------------
// 8. A TRIGGER ON SOMETHING ELSE IS NOT ONE OF THESE, which the old control's name scope could not
// say and which keying on `tgtype` answers for free.
// ---------------------------------------------------------------------------
await owner.query(`
  CREATE TRIGGER ${tables[0]}_on_insert BEFORE INSERT ON ${BACKOFFICE}.${tables[0]}
    FOR EACH ROW EXECUTE FUNCTION ${BACKOFFICE}.${tables[0]}_no_mutate()`)
await owner.query(`ALTER TABLE ${BACKOFFICE}.${tables[0]} DISABLE TRIGGER ${tables[0]}_no_truncate`)
matrix = await readImmutabilityTriggers(db, BACKOFFICE)
check(
  '13',
  'a BEFORE INSERT trigger fills no slot, and the disabled truncate guard is still reported',
  [matrix[tables[0]].truncate.kind, matrix[tables[0]].truncate.enablement],
  ['found', 'D'],
  'so a trigger that refuses an append cannot be read as the one that refuses a truncate'
)

// ---------------------------------------------------------------------------
// 9. A READ THAT CANNOT HAPPEN, which must fill every slot rather than throw or return a partial.
// ---------------------------------------------------------------------------
const broken = {
  async rawQuery() {
    throw new Error('relation "pg_trigger" does not exist')
  },
}
matrix = await readImmutabilityTriggers(broken, BACKOFFICE)
check(
  '14',
  'a read that throws fills every slot with unreadable and carries the reason',
  [kinds(matrix), matrix[tables[0]].update.why],
  [tables.map(() => roles.map(() => 'unreadable')), 'relation "pg_trigger" does not exist'],
  'fail-closed on absence of information, carried by the type rather than by prose'
)

// ---------------------------------------------------------------------------
// 10. THE BITMASK DECODER against the engine's own numbers, which is the one place a wrong constant
// would be invisible in every other claim above.
// ---------------------------------------------------------------------------
const { rows: typeRows } = await owner.query(
  `SELECT t.tgname AS name, t.tgtype AS tgtype
     FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relname = $2 AND NOT t.tgisinternal
    ORDER BY t.tgname`,
  [BACKOFFICE, tables[1]]
)
check(
  '15',
  "the decoder reproduces the engine's own tgtype for every trigger on the ledger table",
  typeRows.map((r) => {
    const p = parseTriggerType(r.tgtype)
    return [r.name, p.kind, p.timing, p.level, [...p.firesOn].sort()]
  }),
  [
    [`${tables[1]}_no_truncate`, 'known', 'before', 'statement', ['truncate']],
    [`${tables[1]}_no_write`, 'known', 'before', 'row', ['delete', 'update']],
  ]
)
check(
  '16',
  'and a tgtype that is not an integer is unknown rather than decoded as firing on nothing',
  [
    parseTriggerType(undefined).kind,
    parseTriggerType(null).kind,
    parseTriggerType('nineteen').kind,
    parseTriggerType(19.5).kind,
    parseTriggerType(-1).kind,
  ],
  ['unknown', 'unknown', 'unknown', 'unknown', 'unknown'],
  'Number(undefined) is NaN and NaN & 1 is 0, which would report an AFTER statement trigger on nothing'
)

console.log('')
if (failures === 0) {
  console.log(`w5: all ${claims} claims held.`)
} else {
  console.log(`w5: ${failures} of ${claims} claim(s) did not hold:`)
  for (const line of red) console.log(`  - ${line}`)
}

await owner.end()
const cleanup = await connect(SUPER, 'postgres')
await cleanup.query(`DROP DATABASE IF EXISTS ${DB}`)
await cleanup.query(`DROP ROLE IF EXISTS ${OWNER}`)
await cleanup.end()
process.exit(failures === 0 ? 0 : 1)
