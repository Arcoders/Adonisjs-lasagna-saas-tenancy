// Probe w2. The owner-scoped `INSERT` policy as the renderer now emits it, and what it does not open.
//
// Question: `13-audit-worm.md`'s acceptance for this step reads "After the repair the three appends of
// WRM-11's statement succeed, a direct `INSERT`, `UPDATE` or `DELETE` by the runtime role is still
// refused, and the renderer's spec asserts the policy's presence where it asserted its absence". The
// third clause is `plane_migration.spec.ts`. The first two are this probe, and every claim below is
// expected to HOLD, which is what makes it the green half of a pair whose red half is already
// committed beside it.
//
// IT DOES NOT SUPERSEDE w1 AND IT DOES NOT REWRITE IT. `w1_immutable_insert_policy.mjs` and
// `RESULT.txt` are the verbatim measurement of the tree at `f909848`, before the repair, and they
// stay as they were. What they cost is stated in `README.txt` beside them rather than smoothed over:
// w1's claims W1-03 and W1-04 assert that NO rendered policy is applicable to an `INSERT`, which is
// the hole, so the repair falsifies those two and re-running w1 after it reports them red. A probe
// whose expectations describe a defect is correct for exactly as long as the defect lasts, and the
// honest way to carry that is a second probe plus a note, not an edit to the first one's claims.
//
// WHAT THE PLANT AT THE END BUYS, which is the half a green run cannot. Claims W2-04 to W2-06 would
// also pass on a host whose chain tables were never protected at all, so the last claim DROPS the
// rendered policy and watches the same definer append go back to `42501`. That is W1-10 reproduced
// against the repaired renderer rather than remembered from its run, and it is the reason this file
// is a measurement of the policy and not of the database being up.
//
// IT INSTALLS THE RENDERER'S OWN OUTPUT AND NOT HAND-WRITTEN SQL, for the reason `renderPoliciesFor`
// is published from `/isolation` at all: "a mutant of the renderer can only turn red a spec that
// installs what the renderer emits". The built package is imported, so `npm run build:all` is a
// precondition and this probe REFUSES with exit 2 rather than writing the statements itself.
//
//   node w2_owner_append_repair.mjs             (PGPORT defaults to 55497)
//
// Isolation: database `probe_w2` and roles `rt_w2`, `owner_w2`, `plat_w2`, dropped at the start and
// at the end, so it can run beside w1 without either touching the other's objects.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
// A WINDOWS ABSOLUTE PATH IS NOT AN ESM SPECIFIER, which killed w1's first run before it measured
// anything: `import('C:/...')` throws ERR_UNSUPPORTED_ESM_URL_SCHEME because the loader reads `c:`
// as a protocol.
import { pathToFileURL } from 'node:url'

const SOL_BUILD = 'C:/LASAGNA/packages/sol/build/src/isolation/plane_migration.js'
if (!existsSync(SOL_BUILD)) {
  console.error(
    `w2: ${SOL_BUILD} is absent, so this probe would have to hand-write the statements it exists to ` +
      `judge. Run \`npm run build:all\` first. Refusing rather than measuring something else.`
  )
  process.exit(2)
}

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const { renderPoliciesFor, renderPlatformPlaneObjects, PLANE_POLICY_NAMES } = await import(
  pathToFileURL(SOL_BUILD).href
)

const PORT = Number(process.env.PGPORT ?? 55497)
const SUPER = process.env.PGUSER ?? 'postgres'
const DB = 'probe_w2'
const RT = 'rt_w2'
const OWNER = 'owner_w2'
const PLAT = 'plat_w2'
const ROLES = [RT, OWNER, PLAT]
const BACKOFFICE = 'backoffice'
const CENTRAL = 'public'
const TENANT_A = '11111111-1111-4111-8111-111111111111'
const TENANT_B = '22222222-2222-4222-8222-222222222222'

// The two members of `IMMUTABLE_TABLES` as their models declare them, which is the same pair w1 used
// and for the same reason: `worm_ledger` is `not-null` and `tenant_audit_logs` is `unattributed`, and
// that disagreement is what makes "a row naming no tenant" a claim one of them can carry.
const WORM = {
  scope: 'per-tenant',
  relation: 'worm_ledger',
  tenantColumn: 'tenant_id',
  tenantNull: 'not-null',
  platformRead: { grant: 'audit:read' },
  model: 'WormLedgerModel',
}
const AUDIT = {
  scope: 'per-tenant',
  relation: 'tenant_audit_logs',
  tenantColumn: 'tenant_id',
  tenantNull: 'unattributed',
  platformRead: { grant: 'audit:read' },
  model: 'TenantAuditLog',
}
const ORDINARY = { ...AUDIT, relation: 'ordinary_shared_rows', model: 'OrdinaryModel' }

let failures = 0
const red = []
function check(id, claim, actual, expected, note = '') {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) {
    failures++
    red.push(`W2-${id} ${claim}`)
  }
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} W2-${id} ${claim} :: got ${JSON.stringify(actual)}` +
      `${ok ? '' : `, expected ${JSON.stringify(expected)}`}${note ? `  [${note}]` : ''}`
  )
}

/** Run `fn`, answering the outcome, the verbatim message and the row count, which claims 08 need. */
async function attempt(fn) {
  try {
    const res = await fn()
    return { outcome: 'ok', detail: '', rows: res?.rowCount ?? 0 }
  } catch (e) {
    return {
      outcome: e.code ?? 'error',
      detail: String(e.message).replace(/\s+/g, ' ').trim(),
      rows: -1,
    }
  }
}

function applicableToInsert(statements) {
  // A policy is applicable to an INSERT when it is `FOR ALL` or `FOR INSERT`. `FOR SELECT` and
  // `FOR DELETE` are not, and a `CREATE POLICY` with no `FOR` clause defaults to `FOR ALL`. This is
  // w1's own reader, copied rather than re-derived, so the two probes count the same thing.
  return statements.filter((s) => {
    if (!/^CREATE POLICY/i.test(s.trim())) return false
    const forClause = /\bFOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE)\b/i.exec(s)
    if (forClause === null) return true
    return /^(ALL|INSERT)$/i.test(forClause[1])
  })
}

const named = (statements) =>
  applicableToInsert(statements).map((s) => /^CREATE POLICY (\S+)/.exec(s.trim())?.[1])

async function connect(user, database = DB) {
  const c = new Client({ host: '127.0.0.1', port: PORT, user, database })
  await c.connect()
  return c
}

async function main() {
  // ---- The static half, which needs no database -----------------------------------------------
  const wormStatements = renderPoliciesFor(WORM, BACKOFFICE, CENTRAL)
  const auditStatements = renderPoliciesFor(AUDIT, BACKOFFICE, CENTRAL)
  const ordinaryStatements = renderPoliciesFor(ORDINARY, BACKOFFICE, CENTRAL)

  // WRM-11's statement as a countable property: "the table's only `INSERT` policy is scoped `TO` the
  // owner". Counting rather than finding is deliberate and it is what w1's claim 05 measured the need
  // for: a member that acquired a SECOND insert-applicable policy would satisfy any assertion written
  // as "the owner append is present".
  check(
    '01',
    "each member's only insert-applicable policy is the owner append, scoped TO the owner",
    [named(wormStatements), named(auditStatements)],
    [[PLANE_POLICY_NAMES.ownerAppend], [PLANE_POLICY_NAMES.ownerAppend]]
  )
  check(
    '02',
    'and the owner append is scoped TO CURRENT_USER WITH CHECK (true) on both',
    [...wormStatements, ...auditStatements].filter((s) =>
      new RegExp(
        `^CREATE POLICY ${PLANE_POLICY_NAMES.ownerAppend} .* FOR INSERT TO CURRENT_USER WITH CHECK \\(true\\)$`
      ).test(s.trim())
    ).length,
    2,
    'the role list is the whole control, so the role list is asserted and not only the presence'
  )
  check(
    '03',
    'a NON-member still gets its two, so the repair moved the immutable branch and nothing else',
    named(ordinaryStatements).sort(),
    [PLANE_POLICY_NAMES.platformInsert, PLANE_POLICY_NAMES.tenant].sort(),
    'w1-05 re-read after the change: the tenant policy is FOR ALL there and platformInsert is the second'
  )

  // ---- The engine half --------------------------------------------------------------------------
  const admin = await connect(SUPER, 'postgres')
  await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of ROLES) await admin.query(`DROP ROLE IF EXISTS ${r}`)
  for (const r of ROLES) await admin.query(`CREATE ROLE ${r} LOGIN`)
  await admin.query(`CREATE DATABASE ${DB} OWNER ${OWNER}`)
  await admin.end()

  const su = await connect(SUPER)
  await su.query(`CREATE SCHEMA IF NOT EXISTS ${BACKOFFICE} AUTHORIZATION ${OWNER}`)
  await su.query(`GRANT USAGE ON SCHEMA ${BACKOFFICE}, ${CENTRAL} TO ${RT}, ${PLAT}`)
  await su.query(`GRANT CREATE ON SCHEMA ${CENTRAL} TO ${OWNER}`)
  const { rows: ownerRows } = await su.query(
    `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1`,
    [OWNER]
  )
  // Asserted before anything else is claimed, because a superuser bypasses row security even under
  // FORCE and would read every claim below as green while proving nothing.
  check(
    '04',
    'the table owner is neither superuser nor BYPASSRLS, so FORCE actually binds it',
    ownerRows[0],
    { rolsuper: false, rolbypassrls: false }
  )
  await su.end()

  const owner = await connect(OWNER)
  for (const stmt of renderPlatformPlaneObjects(CENTRAL)) await owner.query(stmt)
  await owner.query(`
    CREATE TABLE ${BACKOFFICE}.worm_ledger (
      id bigserial PRIMARY KEY,
      tenant_id uuid NOT NULL,
      seq bigint NOT NULL,
      checksum text NOT NULL
    )`)
  await owner.query(`
    CREATE TABLE ${BACKOFFICE}.tenant_audit_logs (
      id bigserial PRIMARY KEY,
      tenant_id uuid,
      action text NOT NULL
    )`)
  await owner.query(`
    CREATE TABLE ${BACKOFFICE}.ordinary_shared_rows (
      id bigserial PRIMARY KEY,
      tenant_id uuid,
      note text
    )`)
  for (const stmt of [...wormStatements, ...auditStatements, ...ordinaryStatements]) {
    await owner.query(stmt)
  }
  await owner.query(`GRANT SELECT ON ALL TABLES IN SCHEMA ${BACKOFFICE} TO ${RT}`)

  // WRM-11's route: one `SECURITY DEFINER` function per table, owned by the table's owner. The audit
  // log's takes the row as the unchained writer writes it today, which is what section 5 says wave 4
  // landed; the ledger's reads its own tail, which is the A10/A11 shape and the reason the owner READ
  // policy exists. Both are here because the new INSERT policy sits beside that read and could have
  // broken it.
  await owner.query(`
    CREATE FUNCTION ${BACKOFFICE}.sol_audit_append_probe(p_tenant uuid, p_action text)
    RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = ${BACKOFFICE}, ${CENTRAL}, pg_temp
    AS $$
    DECLARE new_id bigint;
    BEGIN
      INSERT INTO ${BACKOFFICE}.tenant_audit_logs (tenant_id, action)
      VALUES (p_tenant, p_action) RETURNING id INTO new_id;
      RETURN new_id;
    END $$`)
  await owner.query(`
    CREATE FUNCTION ${BACKOFFICE}.sol_worm_append_probe(p_tenant uuid, p_checksum text)
    RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = ${BACKOFFICE}, ${CENTRAL}, pg_temp
    AS $$
    DECLARE next_seq bigint;
    BEGIN
      SELECT coalesce(max(seq), 0) + 1 INTO next_seq
        FROM ${BACKOFFICE}.worm_ledger WHERE tenant_id = p_tenant;
      INSERT INTO ${BACKOFFICE}.worm_ledger (tenant_id, seq, checksum)
      VALUES (p_tenant, next_seq, p_checksum);
      RETURN next_seq;
    END $$`)

  // THE THREE APPENDS WRM-11's STATEMENT ADMITS, each through the function and each with no claim or
  // the wrong claim, which is the whole point of "the engine admits the append whatever claim the
  // writing transaction carries".
  const outsideClaim = await attempt(() =>
    owner.query(`SELECT ${BACKOFFICE}.sol_audit_append_probe($1, 'outside-any-claim')`, [TENANT_A])
  )
  check(
    '05',
    "a row for tenant A written outside ANY claim goes through the function",
    outsideClaim.outcome,
    'ok',
    outsideClaim.detail
  )
  const nullTenant = await attempt(() =>
    owner.query(`SELECT ${BACKOFFICE}.sol_audit_append_probe(NULL, 'no-tenant')`)
  )
  check(
    '06',
    'a row naming NO tenant goes through, which is every bypass and platform-session row',
    nullTenant.outcome,
    'ok',
    nullTenant.detail
  )
  // The GUC name is read out of the RENDERED policy, so this probe cannot drift from the renderer it
  // judges, which is w1's arrangement kept.
  const guc = /current_setting\(\s*'([^']+)'/.exec(auditStatements.join('\n'))?.[1]
  check('07a', 'the rendered tenant policy names a GUC this probe can set', typeof guc, 'string')
  await owner.query(`SELECT set_config($1, $2, false)`, [guc, TENANT_A])
  const otherTenant = await attempt(() =>
    owner.query(`SELECT ${BACKOFFICE}.sol_audit_append_probe($1, 'b-inside-a')`, [TENANT_B])
  )
  check(
    '07',
    "a row for tenant B written inside tenant A's claim goes through, the third of the three",
    otherTenant.outcome,
    'ok',
    otherTenant.detail
  )
  await owner.query(`SELECT set_config($1, '', false)`, [guc])

  // AND THE LEDGER'S TAIL READ STILL NUMBERS THE CHAIN, which is A10 and A11 re-measured: the owner
  // READ and the owner APPEND are two policies on one table now, and a chain that numbered every row
  // 1 would be the failure mode the read policy was added in wave 4 to prevent.
  const first = await attempt(() =>
    owner.query(`SELECT ${BACKOFFICE}.sol_worm_append_probe($1, 'one') AS seq`, [TENANT_A])
  )
  const second = await attempt(() =>
    owner.query(`SELECT ${BACKOFFICE}.sol_worm_append_probe($1, 'two') AS seq`, [TENANT_A])
  )
  const { rows: chain } = await owner.query(
    `SELECT seq FROM ${BACKOFFICE}.worm_ledger WHERE tenant_id = $1 ORDER BY seq`,
    [TENANT_A]
  )
  check(
    '08',
    'two successive definer appends chain 1 then 2 through the owner tail read',
    [first.outcome, second.outcome, chain.map((r) => Number(r.seq))],
    ['ok', 'ok', [1, 2]],
    `${first.detail}${second.detail}`
  )

  // ---- What the repair does NOT open ------------------------------------------------------------
  // The runtime role handed BOTH the table privilege and the sequence's, which is the half whose
  // absence made w1's claim 13 pass for the wrong reason: without the sequence grant the insert never
  // reaches a policy and `42501` comes back from a privilege refusal instead. The message is asserted
  // as well as the code, because `42501` is the SQLSTATE for both.
  await owner.query(`GRANT INSERT ON ${BACKOFFICE}.worm_ledger TO ${RT}`)
  await owner.query(`GRANT USAGE, SELECT ON SEQUENCE ${BACKOFFICE}.worm_ledger_id_seq TO ${RT}`)
  const rt = await connect(RT)
  const rtInsert = await attempt(() =>
    rt.query(
      `INSERT INTO ${BACKOFFICE}.worm_ledger (tenant_id, seq, checksum) VALUES ($1, 99, 'rt')`,
      [TENANT_A]
    )
  )
  check(
    '09',
    "the runtime role WITH both privileges is still refused BY ROW SECURITY, since the policy is the owner's",
    [rtInsert.outcome, /row-level security/i.test(rtInsert.detail)],
    ['42501', true],
    rtInsert.detail
  )

  // THE UPDATE AND THE DELETE ARE NOT ERRORS AND ASSERTING `42501` THERE WOULD NEVER HOLD, which is
  // worth the paragraph because the acceptance line says "refused" of all three. Under row security a
  // command that no policy admits raises on an INSERT, whose `WITH CHECK` fails, and on an UPDATE or
  // a DELETE it makes the rows INVISIBLE instead: the command succeeds and affects none. So these two
  // are asserted on the effect, zero rows and a chain whose length did not move, and the privileges
  // are granted first so that what refuses them is the policy set and not a missing GRANT.
  await owner.query(`GRANT UPDATE, DELETE ON ${BACKOFFICE}.worm_ledger TO ${RT}`)
  const rtUpdate = await attempt(() =>
    rt.query(`UPDATE ${BACKOFFICE}.worm_ledger SET checksum = 'tampered'`)
  )
  const rtDelete = await attempt(() => rt.query(`DELETE FROM ${BACKOFFICE}.worm_ledger`))
  const { rows: afterTamper } = await owner.query(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE checksum = 'tampered')::int AS bad
       FROM ${BACKOFFICE}.worm_ledger`
  )
  check(
    '10',
    'the runtime role WITH update and delete privileges changes and removes nothing',
    [rtUpdate.rows, rtDelete.rows, afterTamper[0].n, afterTamper[0].bad],
    [0, 0, 2, 0],
    'row security hides the rows from an UPDATE or a DELETE rather than raising, so the effect is the assertion'
  )
  await rt.end()

  // And the OWNER's own update and delete are refused the same way, which is what says the new policy
  // is `FOR INSERT` and not `FOR ALL`. A policy written `FOR ALL TO CURRENT_USER WITH CHECK (true)`
  // would pass claims 05 to 08 identically and hand the migration role the ability to rewrite the
  // chain, so this is the claim that separates the repair from its lazier spelling.
  const ownerUpdate = await attempt(() =>
    owner.query(`UPDATE ${BACKOFFICE}.worm_ledger SET checksum = 'owner-tampered'`)
  )
  const ownerDelete = await attempt(() => owner.query(`DELETE FROM ${BACKOFFICE}.worm_ledger`))
  const { rows: afterOwner } = await owner.query(
    `SELECT count(*)::int AS n FROM ${BACKOFFICE}.worm_ledger`
  )
  check(
    '11',
    'the OWNER changes and removes nothing either, so the new policy is FOR INSERT and not FOR ALL',
    [ownerUpdate.rows, ownerDelete.rows, afterOwner[0].n],
    [0, 0, 2]
  )

  // ---- The plant -------------------------------------------------------------------------------
  // Everything above would also hold on a host whose chain tables carried no row security at all, so
  // the policy is removed and the same append is watched going back to the refusal w1 recorded. This
  // is W1-10 reproduced against the repaired renderer instead of remembered from its run.
  await owner.query(
    `DROP POLICY ${PLANE_POLICY_NAMES.ownerAppend} ON ${BACKOFFICE}.tenant_audit_logs`
  )
  const planted = await attempt(() =>
    owner.query(`SELECT ${BACKOFFICE}.sol_audit_append_probe($1, 'planted')`, [TENANT_A])
  )
  check(
    '12',
    'with the rendered policy DROPPED the same definer append is refused again, which is W1-10',
    [planted.outcome, /row-level security/i.test(planted.detail)],
    ['42501', true],
    planted.detail
  )

  await owner.end()
  const cleanup = await connect(SUPER, 'postgres')
  await cleanup.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of ROLES) await cleanup.query(`DROP ROLE IF EXISTS ${r}`)
  await cleanup.end()

  console.log('')
  if (failures === 0) {
    console.log(
      'w2: every claim held. The three appends WRM-11 admits go through the function, the runtime ' +
        'role is still refused with both privileges in hand, neither it nor the owner can change or ' +
        'remove a chained row, and dropping the one rendered policy puts W1-10 back.'
    )
  } else {
    console.log(`w2: ${failures} claim(s) did not hold:`)
    for (const r of red) console.log(`  - ${r}`)
    console.log(
      '\nEvery claim here is a POST-REPAIR expectation, so a red one is a regression of the repair ' +
        'and not a finding. Claim 12 red means the policy is no longer what refuses the runtime ' +
        'role; claims 05 to 07 red mean the renderer stopped emitting the owner append.'
    )
  }
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(`w2: the probe itself failed, so nothing was measured: ${e.message}`)
  process.exit(2)
})
