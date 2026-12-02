// Probe w3. WRM-11's ledger half: the two definer functions, the privileges, and what the route does
// not open.
//
// Question: wave 4 landed WRM-11's append route for `tenant_audit_logs` and DECLARED that it had not
// landed one for `worm_ledger`, which reached its rows with a direct `SELECT` for the tail and a
// direct `INSERT` as the RUNTIME role. `13-audit-worm.md`'s acceptance line for this step reads
// "`worm_ledger` reaches its rows through one definer function and a definer tail read, as
// `tenant_audit_logs` already does, and the runtime role holds `SELECT` on it and nothing else".
// Every claim below is expected to HOLD.
//
// TWO FUNCTIONS AND NOT ONE, BY THE USER'S DECISION OF 2026-12-02, and this probe is where the price
// of that decision is measured rather than argued. Sol computes the checksum in TypeScript over a
// canonical text whose second field is `seq`, so a caller cannot compute a checksum for a `seq` a
// function has not chosen yet; the shape `e2_chain_owner.mjs` proved, claims P7 to C3, has the
// function assign `seq` itself, which needs the checksum computed in plpgsql and would put the
// canonical serialisation in the tree twice. So the tail read is its own definer function the runtime
// role may call, and the append re-reads the tail and refuses if it moved. W3-09 is the leak that
// buys: the runtime role can ask any chain's length. W3-10 is the refusal that makes the two round
// trips safe, and W3-11 is the bound on the leak, that the tail read returns no row contents.
//
// IT INSTALLS THE RENDERER'S OWN OUTPUT AND NOT HAND-WRITTEN SQL, for the reason w1 and w2 give:
// `renderAuditChainInstall` is what a host's migration calls, so a mutant of the DDL can only turn
// red a probe that installs what the renderer emits. `npm run build:all` is a precondition and this
// probe REFUSES with exit 2 rather than writing the statements itself.
//
//   node w3_ledger_definer_route.mjs            (PGPORT defaults to 55497)
//
// Isolation: database `probe_w3` and roles `rt_w3`, `owner_w3`, dropped at the start and at the end.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const BUILD = 'C:/LASAGNA/packages/sol/build/src'
for (const mod of ['audit/audit_chain_install.js', 'audit/unpublished/worm_append.js', 'config.js']) {
  if (!existsSync(`${BUILD}/${mod}`)) {
    console.error(
      `w3: ${BUILD}/${mod} is absent, so this probe would have to hand-write the statements it ` +
        `exists to judge. Run \`npm run build:all\` first. Refusing rather than measuring something else.`
    )
    process.exit(2)
  }
}

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const { renderAuditChainInstall, auditChainInstallSubject } = await import(
  pathToFileURL(`${BUILD}/audit/audit_chain_install.js`).href
)
const worm = await import(pathToFileURL(`${BUILD}/audit/unpublished/worm_append.js`).href)
const { setConfig } = await import(pathToFileURL(`${BUILD}/config.js`).href)

const PORT = Number(process.env.PGPORT ?? 55497)
const SUPER = process.env.PGUSER ?? 'postgres'
const DB = 'probe_w3'
const RT = 'rt_w3'
const OWNER = 'owner_w3'
const ROLES = [RT, OWNER]
const BACKOFFICE = 'backoffice'
const TENANT_A = '11111111-1111-4111-8111-111111111111'
const TENANT_B = '22222222-2222-4222-8222-222222222222'

let failures = 0
const red = []
function check(id, claim, actual, expected, note = '') {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) {
    failures++
    red.push(`W3-${id} ${claim}`)
  }
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} W3-${id} ${claim} :: got ${JSON.stringify(actual)}` +
      `${ok ? '' : `, expected ${JSON.stringify(expected)}`}${note ? `  [${note}]` : ''}`
  )
}

async function attempt(fn) {
  try {
    const res = await fn()
    return { outcome: 'ok', detail: '', rows: res?.rows ?? [] }
  } catch (e) {
    return {
      outcome: e.code ?? 'error',
      detail: String(e.message).replace(/\s+/g, ' ').trim(),
      rows: [],
    }
  }
}

async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
}

/** Append through the route the writer uses: the definer tail read, then the definer append. */
async function appendThroughRoute(client, { chainKey, tenant, action, checksum }) {
  const tail = await client.query(
    `SELECT seq, checksum FROM ${worm.wormTailFunction(BACKOFFICE)}($1)`,
    [chainKey]
  )
  const prev = tail.rows[0]?.checksum ?? null
  const seq = String(BigInt(tail.rows[0]?.seq ?? 0) + 1n)
  return attempt(() =>
    client.query(
      `SELECT * FROM ${worm.wormAppendFunction(BACKOFFICE)}($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)`,
      [
        crypto.randomUUID(),
        tenant,
        chainKey,
        seq,
        '1',
        checksum ?? 'c'.repeat(64),
        prev,
        action,
        null,
        null,
        null,
        '{}',
        '2026-07-04T10:00:00.000Z',
      ]
    )
  )
}

async function main() {
  // ---- The static half ---------------------------------------------------------------------------
  setConfig({ backofficeSchemaName: BACKOFFICE, backofficeConnectionName: 'bo' })
  const statements = renderAuditChainInstall([RT])
  const text = statements.join('\n')
  check(
    '01',
    'the install renders all THREE functions, so the ledger has a route at all',
    [
      text.includes(`FUNCTION "${BACKOFFICE}"."sol_audit_append"`),
      text.includes(`FUNCTION "${BACKOFFICE}"."${worm.WORM_TAIL_FUNCTION_NAME}"`),
      text.includes(`FUNCTION "${BACKOFFICE}"."${worm.WORM_APPEND_FUNCTION_NAME}"`),
    ],
    [true, true, true]
  )
  check(
    '02',
    'both members of IMMUTABLE_TABLES have a declared append route and none is left over',
    auditChainInstallSubject().ownWriter,
    [],
    "wave 4 declared `worm_ledger` here and this is the declaration closing"
  )

  // ---- The engine half ---------------------------------------------------------------------------
  const admin = await connect(SUPER, 'postgres')
  await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of ROLES) await admin.query(`DROP ROLE IF EXISTS ${r}`)
  for (const r of ROLES) await admin.query(`CREATE ROLE ${r} LOGIN`)
  await admin.query(`CREATE DATABASE ${DB} OWNER ${OWNER}`)
  await admin.end()

  const su = await connect(SUPER)
  await su.query(`CREATE SCHEMA IF NOT EXISTS ${BACKOFFICE} AUTHORIZATION ${OWNER}`)
  await su.query(`GRANT USAGE ON SCHEMA ${BACKOFFICE} TO ${RT}`)
  const { rows: ownerRows } = await su.query(
    `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1`,
    [OWNER]
  )
  check(
    '03',
    'the owner is neither superuser nor BYPASSRLS, so the definer functions mean something',
    ownerRows[0],
    { rolsuper: false, rolbypassrls: false }
  )
  await su.end()

  const owner = await connect(OWNER)
  await owner.query(`
    CREATE TABLE ${BACKOFFICE}.worm_ledger (
      id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL,
      chain_key text NOT NULL,
      seq bigint NOT NULL,
      format text NOT NULL DEFAULT '1',
      checksum char(64) NOT NULL,
      prev_checksum char(64),
      action text NOT NULL,
      subject_hash char(64),
      category text,
      reason text,
      metadata jsonb NOT NULL DEFAULT '{}',
      occurred_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT worm_ledger_chain_seq_uq UNIQUE (chain_key, seq)
    )`)
  await owner.query(`
    CREATE TABLE ${BACKOFFICE}.tenant_audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid,
      actor_type text,
      actor_id text,
      action text NOT NULL,
      metadata jsonb,
      ip_address text,
      created_at timestamptz NOT NULL DEFAULT now()
    )`)
  // EVERY STATEMENT THE INSTALL RENDERS, AS THE OWNER, which is what a migration does.
  for (const stmt of statements) await owner.query(stmt)

  check(
    '04',
    'the two ledger functions are owned by the owner and are SECURITY DEFINER',
    (
      await owner.query(
        `SELECT p.proname, p.prosecdef, pg_get_userbyid(p.proowner) AS owner
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = $1 AND p.proname = ANY($2) ORDER BY p.proname`,
        [BACKOFFICE, [worm.WORM_APPEND_FUNCTION_NAME, worm.WORM_TAIL_FUNCTION_NAME]]
      )
    ).rows,
    [
      { proname: worm.WORM_APPEND_FUNCTION_NAME, prosecdef: true, owner: OWNER },
      { proname: worm.WORM_TAIL_FUNCTION_NAME, prosecdef: true, owner: OWNER },
    ]
  )
  check(
    '05',
    'each carries the pinned search_path, so a relation planted earlier on a path cannot capture it',
    (
      await owner.query(
        `SELECT p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = $1 AND p.proname = $2`,
        [BACKOFFICE, worm.WORM_APPEND_FUNCTION_NAME]
      )
    ).rows[0].proconfig,
    ['search_path=pg_catalog, pg_temp']
  )

  // THE THREE APPENDS WRM-11 ADMITS, through the route, as the runtime role.
  const rt = await connect(RT)
  const first = await appendThroughRoute(rt, {
    chainKey: `tenant:${TENANT_A}`,
    tenant: TENANT_A,
    action: 'a1',
    checksum: 'a'.repeat(64),
  })
  check('06', "the runtime role appends tenant A's row through the route, with no claim set", first.outcome, 'ok', first.detail)
  const second = await appendThroughRoute(rt, {
    chainKey: `tenant:${TENANT_A}`,
    tenant: TENANT_A,
    action: 'a2',
    checksum: 'b'.repeat(64),
  })
  check(
    '07',
    'a second append chains to seq 2 through the definer TAIL READ, which no claim admits either',
    [second.outcome, second.rows[0]?.seq],
    ['ok', '2'],
    second.detail
  )
  const other = await appendThroughRoute(rt, {
    chainKey: `tenant:${TENANT_B}`,
    tenant: TENANT_B,
    action: 'b1',
    checksum: 'd'.repeat(64),
  })
  check(
    '08',
    "a row about tenant B, written with no claim at all, starts B's own chain at 1",
    [other.outcome, other.rows[0]?.seq],
    ['ok', '1'],
    other.detail
  )

  // THE LEAK, MEASURED RATHER THAN ARGUED. This is the price of the two-function decision.
  const leak = await attempt(() =>
    rt.query(`SELECT seq, checksum FROM ${worm.wormTailFunction(BACKOFFICE)}($1)`, [
      `tenant:${TENANT_B}`,
    ])
  )
  check(
    '09',
    "the runtime role CAN read another chain's tail, which is the leak the two-function shape buys",
    [leak.outcome, leak.rows[0]?.seq],
    ['ok', '1'],
    'declared in worm_append.ts: what it reports is a length and a link, never a row'
  )
  check(
    '11',
    'and the tail read returns only seq and checksum, so no row CONTENTS leak with it',
    Object.keys(leak.rows[0] ?? {}).sort(),
    ['checksum', 'seq']
  )

  // THE REFUSAL that makes the two round trips safe.
  const stale = await attempt(() =>
    rt.query(
      `SELECT * FROM ${worm.wormAppendFunction(BACKOFFICE)}($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)`,
      [
        crypto.randomUUID(),
        TENANT_A,
        `tenant:${TENANT_A}`,
        '2',
        '1',
        'e'.repeat(64),
        'a'.repeat(64),
        'stale',
        null,
        null,
        null,
        '{}',
        '2026-07-04T10:00:00.000Z',
      ]
    )
  )
  check(
    '10',
    'a stale append, whose tail moved, is REFUSED with 40001 rather than written',
    [stale.outcome, /moved under this append/.test(stale.detail)],
    ['40001', true],
    stale.detail
  )

  // WHAT THE ROUTE DOES NOT OPEN: the runtime role still holds SELECT and nothing else.
  for (const [id, sql, claim] of [
    ['12', `INSERT INTO ${BACKOFFICE}.worm_ledger (id, tenant_id, chain_key, seq, checksum, action, occurred_at) VALUES (gen_random_uuid(), '${TENANT_A}', 'tenant:${TENANT_A}', 99, '${'f'.repeat(64)}', 'direct', now())`, 'a direct INSERT by the runtime role is refused'],
    ['13', `UPDATE ${BACKOFFICE}.worm_ledger SET action = 'tampered'`, 'a direct UPDATE is refused'],
    ['14', `DELETE FROM ${BACKOFFICE}.worm_ledger`, 'a direct DELETE is refused'],
    ['15', `TRUNCATE ${BACKOFFICE}.worm_ledger`, 'a TRUNCATE is refused'],
  ]) {
    const r = await attempt(() => rt.query(sql))
    check(id, claim, [r.outcome, /permission denied/i.test(r.detail)], ['42501', true], r.detail)
  }
  const read = await attempt(() => rt.query(`SELECT count(*)::int AS n FROM ${BACKOFFICE}.worm_ledger`))
  check('16', 'and it still holds SELECT, which is the one privilege WRM-11 leaves it', [read.outcome, read.rows[0]?.n], ['ok', 3], read.detail)
  await rt.end()
  await owner.end()

  const cleanup = await connect(SUPER, 'postgres')
  await cleanup.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of ROLES) await cleanup.query(`DROP ROLE IF EXISTS ${r}`)
  await cleanup.end()

  console.log('')
  if (failures === 0) {
    console.log(
      'w3: every claim held. The ledger reaches its rows through a definer tail read and a definer ' +
        'append, the runtime role holds SELECT and nothing else, a stale append is refused 40001, ' +
        "and W3-09 is the leak the two-function decision buys, bounded by W3-11."
    )
  } else {
    console.log(`w3: ${failures} claim(s) did not hold:`)
    for (const r of red) console.log(`  - ${r}`)
  }
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(`w3: the probe itself failed, so nothing was measured: ${e.message}`)
  process.exit(2)
})
