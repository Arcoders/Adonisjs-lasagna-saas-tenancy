// Probe w1. The owner-scoped `INSERT` policy WRM-11's statement names and no renderer emits.
//
// Question: `13-audit-worm.md`'s WRM-11 reads "the table's only `INSERT` policy is scoped `TO` the
// owner". Wave 8 opened on the finding that no renderer in this tree emits one, DERIVED from the
// rendered statements and the engine's documented rule and never observed. This probe observes it.
//
// WHY IT IS RED FIRST AND WHAT THAT MEANS HERE. The claims below are written as the POST-REPAIR
// expectations, which is the acceptance line's shape: "under the rendered default install an append
// to each member of `IMMUTABLE_TABLES` is refused by row security, `sol_audit_append`'s own `INSERT`
// included. After the repair the three appends of WRM-11's statement succeed". So the append claims
// FAIL today and that failure is the measurement; the refusal each one met is printed verbatim
// beside it, so the finding is recorded rather than merely counted. The claims about the install's
// SHAPE, the owner's read and the runtime role's refusal hold both before and after, and they are
// here because a probe that only asserts the broken thing cannot tell a missing policy from a
// database that was never set up.
//
// IT INSTALLS THE RENDERER'S OWN OUTPUT AND NOT HAND-WRITTEN SQL. `renderPoliciesFor` is published
// from `/isolation` for exactly this, and its docblock says so: "a spec can install exactly what the
// renderer emits", because "a mutant of the renderer can only turn red a spec that installs what the
// renderer emits". The built package is imported rather than the source, since this is a `.mjs` probe;
// `npm run build:all` is therefore a precondition and the probe says so if the build is absent.
//
// WHAT THE SOURCE ALREADY SAYS ABOUT ITS OWN HOLE, which is the sharpest thing here and needs no
// database. `plane_migration.ts` gives a member of `IMMUTABLE_TABLES` an `ownerRead` policy,
// `FOR SELECT TO CURRENT_USER USING (true)`, and the comment above it explains why: "WRM-11's append
// function runs as the OWNER and numbers the chain by reading its tail, which `FORCE` would otherwise
// return nothing to (**observed**, A10, A11, mutant M17)". The identical argument applies to the
// INSERT that same function performs, and nobody applied it. The read half was observed and fixed;
// the write half was not.
//
// AND THE `!immutable` CONJUNCT IS WHAT STRIPS THE ONE POLICY THAT WOULD HAVE EXISTED.
// `writable = tenantNull === 'unattributed' && !immutable && platformRead.denied === undefined`.
// `tenant_audit_logs` declares `unattributed` and a granted platform read, so but for `!immutable` it
// would carry `platformInsert`. The comment's reasoning is right -- "a second route to them would be
// a second answer to who may write the evidence" -- and the first route was never given a policy
// either, so the table is left with none at all.
//
//   node w1_immutable_insert_policy.mjs          (PGPORT defaults to 55497)
//
// Isolation: database `probe_w1` and roles `rt_w1`, `owner_w1`, `plat_w1`, dropped at the start and
// at the end. It names no role any other probe or any host uses.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
// A WINDOWS ABSOLUTE PATH IS NOT AN ESM SPECIFIER. `import('C:/...')` throws
// ERR_UNSUPPORTED_ESM_URL_SCHEME, because the loader reads `c:` as a protocol; it has to be a
// `file://` URL. The first run of this probe died on exactly that before measuring anything.
import { pathToFileURL } from 'node:url'

const SOL_BUILD = 'C:/LASAGNA/packages/sol/build/src/isolation/plane_migration.js'
if (!existsSync(SOL_BUILD)) {
  console.error(
    `w1: ${SOL_BUILD} is absent, so this probe would have to hand-write the statements it exists to ` +
      `judge. Run \`npm run build:all\` first. Refusing rather than measuring something else.`
  )
  process.exit(2)
}

const require = createRequire(process.env.PG_MODULE_FROM ?? 'C:/multitenancy-package/package.json')
const { Client } = require('pg')
const { renderPoliciesFor, renderPlatformPlaneObjects } = await import(pathToFileURL(SOL_BUILD).href)

const PORT = Number(process.env.PGPORT ?? 55497)
const SUPER = process.env.PGUSER ?? 'postgres'
const DB = 'probe_w1'
const RT = 'rt_w1'
const OWNER = 'owner_w1'
const PLAT = 'plat_w1'
const ROLES = [RT, OWNER, PLAT]
const BACKOFFICE = 'backoffice'
const CENTRAL = 'public'
const TENANT_A = '11111111-1111-4111-8111-111111111111'

// The two members of `IMMUTABLE_TABLES`, as their models declare them. Faithful rather than
// convenient: `worm_ledger` is `not-null` and `tenant_audit_logs` is `unattributed`, which
// `worm_ledger_model.ts` calls "the only axis on which the two members of `IMMUTABLE_TABLES`
// disagree", and the disagreement is what makes the `!immutable` conjunct visible.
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
// The counterfactual: the same declaration as `tenant_audit_logs` on a relation that is NOT a member,
// so the probe can show that the renderer DOES emit an insert policy when `!immutable` admits it.
const ORDINARY = { ...AUDIT, relation: 'ordinary_shared_rows', model: 'OrdinaryModel' }

let failures = 0
const red = []
function check(id, claim, actual, expected, note = '') {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) {
    failures++
    red.push(`W1-${id} ${claim}`)
  }
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} W1-${id} ${claim} :: got ${JSON.stringify(actual)}` +
      `${ok ? '' : `, expected ${JSON.stringify(expected)}`}${note ? `  [${note}]` : ''}`
  )
}

/** Run `fn`, answering 'ok' or the SQLSTATE and the verbatim message, which is the finding's record. */
async function attempt(fn) {
  try {
    await fn()
    return { outcome: 'ok', detail: '' }
  } catch (e) {
    return { outcome: e.code ?? 'error', detail: String(e.message).replace(/\s+/g, ' ').trim() }
  }
}

function applicableToInsert(statements) {
  // A policy is applicable to an INSERT when it is `FOR ALL` or `FOR INSERT`. `FOR SELECT` and
  // `FOR DELETE` are not, and a `CREATE POLICY` with no `FOR` clause defaults to `FOR ALL`.
  return statements.filter((s) => {
    if (!/^CREATE POLICY/i.test(s.trim())) return false
    const forClause = /\bFOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE)\b/i.exec(s)
    if (forClause === null) return true
    return /^(ALL|INSERT)$/i.test(forClause[1])
  })
}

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

  check(
    '01',
    'the renderer emits FORCE ROW LEVEL SECURITY for a member, which binds the owner too',
    wormStatements.some((s) => /FORCE ROW LEVEL SECURITY/i.test(s)),
    true
  )
  check(
    '02',
    'a member gets an owner READ policy, because FORCE would otherwise hide the chain tail',
    wormStatements.some((s) => /FOR SELECT TO CURRENT_USER USING \(true\)/i.test(s)),
    true
  )
  check(
    '03',
    'and NO rendered policy for worm_ledger is applicable to an INSERT',
    applicableToInsert(wormStatements).length,
    0,
    'this is the finding, measured on the renderer rather than on the engine'
  )
  check(
    '04',
    'nor for tenant_audit_logs, though it declares `unattributed` and a granted platform read',
    applicableToInsert(auditStatements).length,
    0,
    'so the `!immutable` conjunct is the only reason'
  )
  // TWO AND NOT ONE, and the first run of this probe expected one and was WRONG. A non-member takes
  // the renderer's `else` branch, where the tenant policy is `FOR ALL` with a `WITH CHECK` rather
  // than `FOR SELECT`, and that policy is itself applicable to an INSERT; `platformInsert` is the
  // second. So a member loses TWO insert routes to the `immutable` branch, its tenant policy being
  // narrowed to `FOR SELECT` and its platform write skipped, which is a stronger statement of the
  // finding than the one this claim was written to make.
  check(
    '05',
    'while the SAME declaration on a non-member gets TWO insert-applicable policies',
    applicableToInsert(ordinaryStatements).map((s) => /FOR\s+(ALL|INSERT)/i.exec(s)?.[1]?.toUpperCase()).sort(),
    ['ALL', 'INSERT'],
    'the counterfactual: `!immutable` is load-bearing and the renderer is otherwise willing'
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

  // The owner must be neither superuser nor BYPASSRLS for any of this to mean anything, and that is
  // asserted rather than assumed: a probe run as a superuser-owned table reads every claim as green.
  const { rows: ownerRows } = await su.query(
    `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1`,
    [OWNER]
  )
  check(
    '06',
    'the table owner is neither superuser nor BYPASSRLS, so FORCE actually binds it',
    ownerRows[0],
    { rolsuper: false, rolbypassrls: false }
  )
  await su.end()

  // Everything from here runs AS THE OWNER, which is what a migration does.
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

  // WRM-11's append function: SECURITY DEFINER, owned by the owner. The point of the claim is that
  // `FORCE` binds the owner INSIDE a definer function exactly as outside it.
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

  // The owner's READ works, which is the half that was observed and fixed.
  const ownerRead = await attempt(() => owner.query(`SELECT count(*) FROM ${BACKOFFICE}.worm_ledger`))
  check('07', "the owner CAN read a member with no claim, via the ownerRead policy", ownerRead.outcome, 'ok')

  // The appends. These are WRM-11's three and they are the red-first claims.
  const wormAppend = await attempt(() =>
    owner.query(
      `INSERT INTO ${BACKOFFICE}.worm_ledger (tenant_id, seq, checksum) VALUES ($1, 1, 'abc')`,
      [TENANT_A]
    )
  )
  check(
    '08',
    'the OWNER can append to worm_ledger, which WRM-11 says its only insert policy admits',
    wormAppend.outcome,
    'ok',
    wormAppend.detail
  )

  const auditAppend = await attempt(() =>
    owner.query(
      `INSERT INTO ${BACKOFFICE}.tenant_audit_logs (tenant_id, action) VALUES ($1, 'probe')`,
      [TENANT_A]
    )
  )
  check(
    '09',
    'the OWNER can append to tenant_audit_logs',
    auditAppend.outcome,
    'ok',
    auditAppend.detail
  )

  const definerAppend = await attempt(() =>
    owner.query(`SELECT ${BACKOFFICE}.sol_audit_append_probe($1, 'probe')`, [TENANT_A])
  )
  check(
    '10',
    "sol_audit_append's own INSERT succeeds inside a SECURITY DEFINER function owned by the owner",
    definerAppend.outcome,
    'ok',
    definerAppend.detail
  )

  // THE COUNTERFACTUAL APPEND, AND THE FIRST VERSION OF THIS CLAIM WAS BADLY DESIGNED. It inserted a
  // NULL-tenant row with no claim set and expected success, which the tenant policy should refuse and
  // did: a `FOR ALL` policy's `WITH CHECK` is not satisfied by an unclaimed connection, and the
  // `platformInsert` half needs a platform session this probe never opens. So the refusal was correct
  // and the expectation was wrong, which would have read as a second finding beside the real one.
  // The claim now does what it was for: it enters a tenant's claim and writes that tenant's row, so a
  // success isolates the ONE variable this probe is about, membership of `IMMUTABLE_TABLES`.
  //
  // The GUC name is read out of the RENDERED policy rather than written here, so the probe cannot
  // drift from the renderer it is judging.
  const guc = /current_setting\(\s*'([^']+)'/.exec(ordinaryStatements.join('\n'))?.[1]
  check('11a', 'the rendered tenant policy names a GUC this probe can set', typeof guc, 'string')
  await owner.query(`SELECT set_config($1, $2, false)`, [guc, TENANT_A])
  const ordinaryAppend = await attempt(() =>
    owner.query(
      `INSERT INTO ${BACKOFFICE}.ordinary_shared_rows (tenant_id, note) VALUES ($1, 'x')`,
      [TENANT_A]
    )
  )
  check(
    '11',
    "and the owner CAN append a tenant's own row to a NON-member with the same declaration",
    ordinaryAppend.outcome,
    'ok',
    ordinaryAppend.detail
  )
  // The same write on a MEMBER, inside the same claim, is still refused. This is the claim that makes
  // 08 to 10 mean what they say: the refusal is not "no claim was set", it is the missing policy.
  const memberInClaim = await attempt(() =>
    owner.query(
      `INSERT INTO ${BACKOFFICE}.worm_ledger (tenant_id, seq, checksum) VALUES ($1, 9, 'in-claim')`,
      [TENANT_A]
    )
  )
  // PHRASED AS THE POST-REPAIR EXPECTATION LIKE EVERY OTHER CLAIM HERE, which the first version was
  // not: it read "is STILL refused" while expecting `ok`, so the line contradicted itself in a file
  // whose whole job is to be read. What it measures either way is the one thing claims 08 to 10
  // cannot settle on their own, that the refusal is the missing policy and not an absent claim.
  check(
    '11b',
    'and the same owner, inside that same claim, can append to a MEMBER',
    memberInClaim.outcome,
    'ok',
    memberInClaim.detail
  )
  await owner.query(`SELECT set_config($1, '', false)`, [guc])

  // THE REPAIR, APPLIED HERE SO THE PROBE NAMES THE FIX RATHER THAN ONLY THE HOLE. One policy
  // scoped TO the owner, which is WRM-11's own wording, and the appends above must then go through.
  await owner.query(
    `CREATE POLICY sol_chain_owner_append ON ${BACKOFFICE}.worm_ledger ` +
      `FOR INSERT TO CURRENT_USER WITH CHECK (true)`
  )
  const afterRepair = await attempt(() =>
    owner.query(
      `INSERT INTO ${BACKOFFICE}.worm_ledger (tenant_id, seq, checksum) VALUES ($1, 2, 'def')`,
      [TENANT_A]
    )
  )
  check(
    '12',
    'ADDING the owner-scoped INSERT policy makes the append go through, so the repair is this one policy',
    afterRepair.outcome,
    'ok',
    afterRepair.detail
  )

  // And the runtime role is still refused after the repair, which is what stops the policy being a
  // second route to the evidence: it is scoped TO the owner, so a grant to the runtime role is not
  // enough on its own.
  // THE SEQUENCE GRANT IS WHAT MAKES THIS CLAIM MEAN ANYTHING, and its absence made the first run of
  // this claim PASS FOR THE WRONG REASON. `42501` came back from "permission denied for sequence
  // worm_ledger_id_seq": the runtime role had the table privilege and not the sequence's, so the
  // insert never reached a policy and the assertion would have held with or without row security.
  // That is an inert assertion of the exact kind this repository's conventions are about, and it is
  // green either way, which is worse than red. With the sequence granted the only thing left to
  // refuse the write is the policy, and the message below is asserted as well as the code, because
  // `42501` is the SQLSTATE for a privilege refusal AND for row security.
  await owner.query(`GRANT INSERT ON ${BACKOFFICE}.worm_ledger TO ${RT}`)
  await owner.query(`GRANT USAGE, SELECT ON SEQUENCE ${BACKOFFICE}.worm_ledger_id_seq TO ${RT}`)
  const rt = await connect(RT)
  const rtAppend = await attempt(() =>
    rt.query(
      `INSERT INTO ${BACKOFFICE}.worm_ledger (tenant_id, seq, checksum) VALUES ($1, 3, 'ghi')`,
      [TENANT_A]
    )
  )
  check(
    '13',
    'the runtime role WITH both privileges is still refused BY ROW SECURITY after the repair',
    [rtAppend.outcome, /row-level security/i.test(rtAppend.detail)],
    ['42501', true],
    rtAppend.detail
  )
  await rt.end()
  await owner.end()

  const cleanup = await connect(SUPER, 'postgres')
  await cleanup.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`)
  for (const r of ROLES) await cleanup.query(`DROP ROLE IF EXISTS ${r}`)
  await cleanup.end()

  console.log('')
  if (failures === 0) {
    console.log('w1: every claim held. If 08, 09 and 10 are among them, the repair has landed.')
  } else {
    console.log(`w1: ${failures} claim(s) did not hold:`)
    for (const r of red) console.log(`  - ${r}`)
    console.log(
      '\nIf those are 08, 09 and 10, this is the RED-FIRST observation wave 8 opened on: under the ' +
        'rendered default install no policy admits an INSERT on a member of IMMUTABLE_TABLES, so ' +
        'every append is refused by row security, the one sol_audit_append performs as the owner ' +
        'included. Claim 12 shows the repair is a single owner-scoped policy and claim 13 shows it ' +
        'does not open a second route.'
    )
  }
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(`w1: the probe itself failed, so nothing was measured: ${e.message}`)
  process.exit(2)
})
