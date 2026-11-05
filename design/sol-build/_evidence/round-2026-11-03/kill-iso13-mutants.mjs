#!/usr/bin/env node
/**
 * ISO-13's mutant campaign: twenty ways to break the shared plane's engine backstop, and what sees
 * each one.
 *
 * WHAT A CAMPAIGN IS FOR HERE, because the specs already pass. A green suite says the code does what
 * the specs assert. It says nothing about whether the specs assert the INVARIANT, and ISO-13 is the
 * block where that gap is most expensive: almost everything it claims is a property of PostgreSQL, and
 * this tree has no PostgreSQL. So every mutant below asks one question, "if I delete this, does
 * anything in the repository notice", and the answer is a measurement rather than a belief.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol. The compile-time half.
 *   spec       `npm test`, read off the runner's own tally and never off the error blocks. That
 *              distinction is not cosmetic: japa's printer crashes on this tree after four or five
 *              blocks, and counting the blocks that survive answers five over a run with seventeen
 *              failures, which is how twelve red tests once survived a whole cadence.
 *   self-test  `check-rls-scope-choke.mjs`, both halves: its own planted-violation suite, and a real
 *              run over the package. The second half is what catches a mutant in the RENDERER, since
 *              rules 4 and 5 judge the statements the renderer emits.
 *
 * THE BASELINE IS FIVE FAILURES AND THEY ARE DECLARED. `isolation_provider_wiring.spec.ts` carries
 * five wave-1 specs the user decided stay red; a mutant is killed by `spec` when the failure count
 * RISES above that floor, not when it is non-zero.
 *
 * THE RUNNER NEEDS A BUILD, which is a condition this campaign states rather than discovers. Rules 4
 * and 5 of the scan import `build/src/isolation/plane_migration.js`, so a mutant in the renderer is
 * invisible to them until the build is refreshed. The runner therefore rebuilds before each oracle
 * pass, which is what makes the renderer mutants meaningful and is why a run of this file is slow.
 *
 * NEVER PUT THIS BEHIND A `timeout` AND NEVER KILL IT. The handler at the bottom restores the tree on
 * every signal a process can catch, and `SIGKILL` is not one of them. A campaign killed with `-9`
 * leaves live mutations that `tsc`, `npm run check` and `check-carried-diff` all read as green, and
 * the only signal is a suite failure count that looks like the commit's own work. That happened on
 * 2026-11-03 and cost five disabled isolation controls.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-03/kill-iso13-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-03/kill-iso13-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  mints: 'packages/sol/src/isolation/unpublished/platform_transaction.ts',
  renderer: 'packages/sol/src/isolation/plane_migration.ts',
  designated: 'packages/sol/src/isolation/designated_roles.ts',
  writes: 'packages/sol/src/isolation/unpublished/designated_role_writes.ts',
}

const MUTANTS = [
  // ---- The mint's three statements and their order ---------------------------------------------
  {
    n: 1,
    mustKill: 'self-test',
    what: 'the claim made session-level, by writing false as set_config third argument',
    file: F.mints,
    from: "(extract(epoch from pg_catalog.now()) * 1000000)::bigint::text, true)`,",
    to: "(extract(epoch from pg_catalog.now()) * 1000000)::bigint::text, false)`,",
    why: "transaction-local is the whole mechanism of the claim. Written `false` the setting stays on the connection after the commit, so whatever borrows that pooled connection next carries a platform claim it never asked for. The engine's stamp check refuses it on the NEXT transaction [N11b], which bounds the damage and does not remove it: inside the mint's own transaction the claim is live, and ISO-13's second scan subject exists because the frozen monorepo bound this flag as a parameter at `services/isolation/rls.ts:91`",
  },
  {
    n: 2,
    mustKill: 'spec',
    what: 'the mode statement dropped, so the read mint opens a read-write transaction',
    file: F.mints,
    from: `      await trx.rawQuery(
        mode === 'read'
          ? 'set transaction isolation level read committed read only'
          : 'set transaction isolation level read committed'
      )`,
    to: '',
    why: "ISO-13 opens the read mint `READ COMMITTED READ ONLY` and the engine is what enforces both halves: a write inside it fails `25006` [N3] and the level cannot be changed after the first statement [N12]. Without the statement the transaction runs at whatever the host defaulted to, and the resolver's read-committed check is what then refuses the claim, so the failure is a refusal rather than a leak. What the mutant measures is whether anything in this tree notices the statement is gone, because on a host whose default IS read committed the refusal never fires and the read-only half is simply absent",
  },
  {
    n: 3,
    mustKill: 'spec',
    what: "the mint's assert dropped, so an empty relation answers zero rows in silence",
    file: F.mints,
    from:
      "      await trx.rawQuery(`select ${qualifiedCentral('sol_platform_session_assert')}()`)",
    to: '',
    why: "the R6 shape this bundle is named after, with a security consequence. A row policy is not evaluated over a relation that yields no row, so an expired, closed or ungranted session sweeping an empty relation reads zero rows and raises NOTHING [N18]; with the assert it is refused before any read [N18b]. An operator reads zero rows as 'no data' and nobody investigates, which is exactly the silence the assert exists to break",
  },
  {
    n: 4,
    mustKill: 'spec',
    what: 'the claim set BEFORE the mode, which is the order swap',
    file: F.mints,
    from: `      await setPlatformClaim(trx, args.secret)
      // The assert reads the ledger through the plane's own definer function, so a refusal here is
      // the engine's \`42501\` with its own message rather than a comparison this module performed.
      await trx.rawQuery(\`select \${qualifiedCentral('sol_platform_session_assert')}()\`)`,
    to: `      await trx.rawQuery(\`select \${qualifiedCentral('sol_platform_session_assert')}()\`)
      await setPlatformClaim(trx, args.secret)`,
    why: "the order is load bearing in both directions and getting it wrong is silent in both. An assert that runs before the claim always refuses, which is loud; this mutant is the other one, and it is why the order is pinned by a spec rather than by a comment. PostgreSQL admits `SET TRANSACTION` only before the transaction's first query, so a claim issued first makes the mode statement fail, and a read mint that got that far would have spent a statement as a read-write transaction carrying a platform claim",
  },

  // ---- The claim's name, which is ISO-13's first scan subject -----------------------------------
  {
    n: 5,
    mustKill: 'self-test',
    what: "the claim's name exported, which is how the next satellite sets it itself",
    file: F.mints,
    from: "const PLATFORM_CLAIM = 'app.platform_session'",
    to: "export const PLATFORM_CLAIM = 'app.platform_session'",
    why: "the mints are the one door because nothing else in sol spells the name in a position that sets it, and a published constant is how that stops being true with every gate green. What a holder of the name alone can do is bounded, since the value the engine admits carries a secret no caller can read, and what it buys is a satellite that sets the claim ITSELF and skips the mode and the assert",
  },
  {
    n: 6,
    mustKill: 'self-test',
    what: 'a second set site inside the mints module',
    file: F.mints,
    from: '/** The Lucid db service, resolved lazily so this module imports no connection at load time. */',
    to: `async function resetPlatformClaim(trx: TransactionClientContract): Promise<void> {
  await trx.rawQuery(\`reset \${PLATFORM_CLAIM}\`)
}

/** The Lucid db service, resolved lazily so this module imports no connection at load time. */`,
    why: "the count inside this module is ONE set site and exactly TWO exported functions reaching it, which is the shape the module's own docblock argues for against the invariant's wording of two sites. A second site is where the name, the statement and the stamp start being spelled twice, and a rename applied to one of them leaves the mints presenting claims under two names with nothing able to see it",
  },

  // ---- The renderer's policies, which is ISO-13's third scan subject ----------------------------
  {
    n: 7,
    mustKill: 'spec',
    what: 'the platform read policy written FOR ALL',
    file: F.renderer,
    from: `    out.push(
      \`CREATE POLICY \${PLANE_POLICY_NAMES.platformRead} ON \${ref} FOR SELECT \` +
        \`USING ((SELECT \${c}.\${quoteIdent('sol_platform_read_allowed')}(\${quoteLiteral(grant)}, \${quoteLiteral(relation)})))\`
    )`,
    to: `    out.push(
      \`CREATE POLICY \${PLANE_POLICY_NAMES.platformRead} ON \${ref} FOR ALL \` +
        \`USING ((SELECT \${c}.\${quoteIdent('sol_platform_read_allowed')}(\${quoteLiteral(grant)}, \${quoteLiteral(relation)})))\`
    )`,
    why: "the one thing a platform claim must never reach. `FOR SELECT` is what keeps a claim from writing: even in a read-write transaction a claimed session reads every row of the fixture and updates and deletes none [N4, N4b]. Written `FOR ALL`, the same policy let a claim UPDATE tenant B's row [M1], which is a cross-tenant write from a read capability",
  },
  {
    n: 8,
    mustKill: 'self-test',
    what: 'the scalar subquery unwrapped, leaving a bare call per row',
    file: F.renderer,
    from: "        `USING ((SELECT ${c}.${quoteIdent('sol_platform_read_allowed')}(${quoteLiteral(grant)}, ${quoteLiteral(relation)})))`",
    to: "        `USING (${c}.${quoteIdent('sol_platform_read_allowed')}(${quoteLiteral(grant)}, ${quoteLiteral(relation)}))`",
    why: "ISO-13's [P1] measured the difference and it is why the wrapping is part of the mechanism rather than a style: wrapped, PostgreSQL plans an `InitPlan` and called the function twice over 20,003 rows; bare, it called it 20,004 times. On a fleet-wide sweep that is a definer function entered once per row, which is the difference between a sweep and an outage",
  },
  {
    n: 9,
    mustKill: 'self-test',
    what: "the policy's literal argument replaced by a column read, so the subquery correlates",
    file: F.renderer,
    from: "        `USING ((SELECT ${c}.${quoteIdent('sol_platform_read_denied')}(${quoteLiteral(relation)})))`",
    to: "        `USING ((SELECT ${c}.${quoteIdent('sol_platform_read_denied')}(${quoteIdent(declaration.tenantColumn)})))`",
    why: "the subtler half of [P1]: a wrap whose argument reads the row is no longer an `InitPlan`, because it cannot be evaluated once for the statement, and it called the function 20,004 times exactly like the bare form. It also changes what the function is asked, from a relation name to a row's tenant, which no plane function has a signature for",
  },
  {
    n: 10,
    mustKill: 'spec',
    what: 'the write policies emitted for every meaning, not only unattributed',
    file: F.renderer,
    from: `  const writable =
    declaration.tenantNull === 'unattributed' &&
    !immutable &&
    declaration.platformRead.denied === undefined`,
    to: `  const writable = !immutable && declaration.platformRead.denied === undefined`,
    why: "the write policies exist for ONE meaning. `not-null` has no null row to write, and `shared-default` has rows every tenant READS, so a platform session able to insert one would be planting a row the whole fleet then reads as a default. That is a write to every tenant's view of the world from a read capability, and ISO-14's three meanings are the only thing separating them",
  },
  {
    n: 11,
    mustKill: 'spec',
    what: "an immutable relation's tenant policy written FOR ALL, as the old stub had it",
    file: F.renderer,
    from: "        `CREATE POLICY ${PLANE_POLICY_NAMES.tenant} ON ${target} FOR SELECT USING (${predicate})`",
    to: "        `CREATE POLICY ${PLANE_POLICY_NAMES.tenant} ON ${target} FOR ALL USING (${predicate}) WITH CHECK (${predicate})`",
    why: "this is the state the old stub was in for both of its tables. A tenant half that admits writes lets a tenant append its own row past WRM-11's append function the moment the insert privilege comes back [M8b, M16], and the whole purpose of those two relations is that their rows cannot be written twice: it is the audit chain and the WORM ledger",
  },
  {
    n: 12,
    mustKill: 'spec',
    what: "the owner-read policy dropped, which breaks WRM-11's append under FORCE",
    file: F.renderer,
    from: `      out.push(\`DROP POLICY IF EXISTS \${PLANE_POLICY_NAMES.ownerRead} ON \${target}\`)
      out.push(
        \`CREATE POLICY \${PLANE_POLICY_NAMES.ownerRead} ON \${target} FOR SELECT TO CURRENT_USER USING (true)\`
      )`,
    to: '',
    why: "the finding the review's third panel made, observed at A10, A11 and mutant M17. WRM-11's append function runs as the OWNER and numbers the chain by READING ITS TAIL, and `FORCE ROW LEVEL SECURITY` binds the owner too, so without an owner-read policy the tail read returns nothing and the chain breaks after its first append. It is the one policy in this renderer whose role list is not the default, and it looks like a privilege leak until you know why it is there",
  },
  {
    n: 13,
    mustKill: 'spec',
    what: 'the grant moved onto every partition instead of the parent alone',
    file: F.renderer,
    from: `    out.push(
      immutable
        ? \`GRANT SELECT ON \${ref} TO \${quoteIdent(role)}\`
        : \`GRANT SELECT, INSERT, UPDATE, DELETE ON \${ref} TO \${quoteIdent(role)}\`
    )
  }`,
    to: `    for (const target of [ref, ...(options.partitions ?? []).map((p) => partitionRef(backofficeSchema, p))]) {
      out.push(
        immutable
          ? \`GRANT SELECT ON \${target} TO \${quoteIdent(role)}\`
          : \`GRANT SELECT, INSERT, UPDATE, DELETE ON \${target} TO \${quoteIdent(role)}\`
      )
    }
  }`,
    why: "the half of the partition story a policy cannot carry. With privileges on the parent only, a direct read or delete of a leaf is a privilege refusal [N22]; with a privilege granted on the leaf and the leaf's row security removed, tenant B's leaf is READ AND EMPTIED with no claim at all [M11]. The grant is what makes the leaf's own policy the second layer rather than the only one. RE-POINTED 2026-11-05 and the property is untouched: the repair of finding 3 narrowed the immutable arm of this very ternary from `GRANT SELECT, INSERT` to `GRANT SELECT`, because WRM-11 requires the runtime role to hold no insert on a chain table, so the text this mutant quotes moved under it. The anchor is now the `out.push` alone rather than the whole `for`, since a docblock explaining that narrowing sits between the loop header and the push, and an anchor that spans prose is one the next edit to the prose breaks again",
  },

  // ---- The renderer's plane functions, which is ISO-13's fourth scan subject --------------------
  {
    n: 14,
    mustKill: 'self-test',
    what: 'SECURITY DEFINER dropped from the resolver',
    file: F.renderer,
    from: `    \`CREATE OR REPLACE FUNCTION \${c}.\${quoteIdent('sol_platform_session_resolve')}()
     RETURNS text[]
     LANGUAGE plpgsql
     STABLE
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp`,
    to: `    \`CREATE OR REPLACE FUNCTION \${c}.\${quoteIdent('sol_platform_session_resolve')}()
     RETURNS text[]
     LANGUAGE plpgsql
     STABLE
     SET search_path = pg_catalog, pg_temp`,
    why: "the ledger is reachable only through definer functions, because the runtime role holds no privilege on either relation [N16] and that no-privilege end state is what the migration writes out as an explicit REVOKE. Without `SECURITY DEFINER` the resolver runs as the CALLER, so every platform read raises `42501` on the ledger instead of answering: the backstop fails closed, which is the safe direction and is still the whole capability gone with no boot refusal naming it",
  },
  {
    n: 15,
    mustKill: 'self-test',
    what: 'the pinned search path dropped from the claim function',
    file: F.renderer,
    from: `    \`CREATE OR REPLACE FUNCTION \${c}.\${quoteIdent('sol_platform_claim')}()
     RETURNS text
     LANGUAGE sql
     STABLE
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp`,
    to: `    \`CREATE OR REPLACE FUNCTION \${c}.\${quoteIdent('sol_platform_claim')}()
     RETURNS text
     LANGUAGE sql
     STABLE
     SECURITY DEFINER`,
    why: "the pinned path is what makes every body in this renderer mean what it says. PostgreSQL searches the temporary schema first for a relation name unless the path places it, so with no `SET` clause a temporary table shadowing the ledger FORGES a session, the fleet is read, and the real ledger holds no row for it [M7a]; and an operator the runtime role defines in a schema it owns answers the grant check [M7b]",
  },
  {
    n: 16,
    mustKill: 'self-test',
    what: 'the secret digest reverted to pgcrypto, which the ledger stub does not use',
    file: F.renderer,
    from:
      "        WHERE s.secret = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_secret, 'UTF8')), 'hex');",
    to: "        WHERE s.secret = encode(digest(v_secret, 'sha256'), 'hex');",
    why: "THE DEFECT THIS CAMPAIGN'S OWN SUBJECT SHIPPED WITH, found on 2026-11-03 when the scan asked rule 5 for a qualified name. `digest` is pgcrypto, while SCP-05's `create_platform_session_ledger.stub` writes and compares the digest with `sha256(convert_to(...))` precisely so the ledger needs no extension. On a host without pgcrypto every platform read failed HERE, at the mint's own assert, with 'function digest(text, unknown) does not exist': the whole of ISO-13's read path, dead, on a default host, with every gate in this repository green",
  },
  {
    n: 17,
    mustKill: 'self-test',
    what: 'split_part unqualified again in the resolver body',
    file: F.renderer,
    from: `       v_secret := pg_catalog.split_part(v_claim, '.', 1);`,
    to: `       v_secret := split_part(v_claim, '.', 1);`,
    why: "ISO-13 requires every name in a plane function's body qualified. The pinned path puts `pg_temp` after `pg_catalog`, so an exact-signature shadow loses and this one is not reachable today; the invariant asks for the property rather than for the reasoning, because the reasoning depends on a path ordering a later edit can change and the property does not",
  },

  // ---- The designated set, which is the clause of 2026-09-18 -----------------------------------
  {
    n: 18,
    mustKill: 'spec',
    what: 'the seeding reading a configured name instead of asking the engine',
    file: F.designated,
    from: "  const result = await connection.rawQuery('SELECT session_user AS role_name')",
    to: "  const result = await connection.rawQuery('SELECT current_user AS role_name')",
    why: "`session_user` and not `current_user`, and inside a definer function they are different roles: `current_user` is the OWNER and `session_user` is the caller [F1-D0]. Seeded from `current_user` the set names the owner, which no serving connection answers, so the host boots clean, serves tenants normally, and refuses every cross-tenant read at its first sweep [F6-N1, F6-N2, F6-N3]. It is also the half that makes `SET ROLE` ineffective as an escape [F1-D3]",
  },
  {
    n: 19,
    mustKill: 'spec',
    what: 'the designation upserting, so a withdrawal is silently reversed',
    file: F.writes,
    from: `    \`VALUES (?, ?) ON CONFLICT (role_name) WHERE withdrawn_at IS NULL DO NOTHING \` +`,
    to: `    \`VALUES (?, ?) ON CONFLICT (role_name) WHERE withdrawn_at IS NULL DO UPDATE SET reason = EXCLUDED.reason \` +`,
    why: "the one behaviour a blanket upsert gets wrong, and it is about authority rather than about rows. A withdrawal is an operator's decision recorded as a row; the partial index excludes it, so an upsert run by the next migration inserts a fresh LIVE row and re-designates a role somebody deliberately removed from the set that admits cross-tenant reads",
  },
  {
    n: 20,
    mustKill: 'spec',
    what: 'the withdrawal spelled as a DELETE, which the engine refuses and the record loses',
    file: F.writes,
    from: `    \`UPDATE \${qualified(centralSchema)} \` +
    \`SET withdrawn_at = clock_timestamp(), withdrawn_by = session_user \` +
    \`WHERE role_name = ? AND withdrawn_at IS NULL \` +`,
    to: `    \`DELETE FROM \${qualified(centralSchema)} \` +
    \`WHERE role_name = ? AND withdrawn_at IS NULL \` +`,
    why: "the relation is append-only and the engine enforces it with a trigger that refuses a DELETE or a TRUNCATE to the OWNER included, so this mutant fails loudly against a real engine. What it measures here is whether anything in the repository knows the withdrawal is an update: a DELETE makes a withdrawal indistinguishable from a designation that never happened, and 'who designated this role, who withdrew it and when' is the whole reason the relation keeps history [F6-R1, F6-R2, F6-R3]",
  },
]

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), text)

/** A fresh build, because rules 4 and 5 of the scan judge what the renderer EMITS. */
function rebuild() {
  spawnSync('npm', ['run', '--silent', 'build:all'], { cwd: ROOT, encoding: 'utf8', shell: true })
}

function runTsc() {
  const out = spawnSync('npm', ['run', '--silent', 'typecheck'], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
  })
  return out.status !== 0
}

/** The runner's own tally, which is the only honest read of this suite. See the docblock. */
function tally(output) {
  const line = /sol test harness: \d+ tests, \d+ passed, (\d+) failed/.exec(output ?? '')
  return line ? Number(line[1]) : undefined
}

function runSpecs() {
  const once = spawnSync('npm', ['test'], { cwd: ROOT, encoding: 'utf8', shell: true })
  const first = tally(`${once.stdout ?? ''}${once.stderr ?? ''}`)
  if (first === undefined) {
    return { killed: true, detail: 'no tally, so the suite did not reach a clean end' }
  }
  if (first <= SPEC_FAILURE_FLOOR) return { killed: false, detail: `${first} failed, at the floor` }
  const again = spawnSync('npm', ['test'], { cwd: ROOT, encoding: 'utf8', shell: true })
  const second = tally(`${again.stdout ?? ''}${again.stderr ?? ''}`)
  if (second === undefined) return { killed: true, detail: 'the re-run printed no tally' }
  return {
    killed: second > SPEC_FAILURE_FLOOR,
    detail: `${first} then ${second} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
  }
}

/**
 * ISO-13's own scan, both halves.
 *
 * The real run matters as much as the self-test and more for the renderer mutants: rules 4 and 5 judge
 * the statements the built renderer emits, so a mutant in `plane_migration.ts` is caught by the gate
 * going red over the PACKAGE, not by its planted-violation suite.
 */
function runSelfTests() {
  const scan = join('scripts', 'check-rls-scope-choke.mjs')
  const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
  if (suite.status !== 0) return { killed: true, detail: 'check-rls-scope-choke --self-test failed' }
  const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
  if (real.status !== 0) return { killed: true, detail: 'check-rls-scope-choke went red over the package' }
  return { killed: false, detail: 'the scan is green both ways' }
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
const restore = () => {
  for (const [rel, text] of originals) write(rel, text)
}

if (process.argv.includes('--dry-run')) {
  let missing = 0
  for (const mutant of selected) {
    for (const edit of [{ file: mutant.file, from: mutant.from }, ...(mutant.extra ?? [])]) {
      if (!read(edit.file).includes(edit.from)) {
        console.log(`MISSING  M${mutant.n}  ${edit.file}  ${JSON.stringify(edit.from.slice(0, 70))}`)
        missing += 1
      }
    }
  }
  console.log(
    missing === 0
      ? `dry run: all ${selected.length} mutant(s) still name code that is there`
      : `dry run: ${missing} target(s) absent, so the campaign has stopped measuring what it names`
  )
  process.exit(missing === 0 ? 0 : 1)
}

/**
 * Restore on every signal a run of this file actually receives, and not on `SIGINT` alone.
 *
 * `SIGINT` is ctrl-c. What killed the run of 2026-11-03 was a `timeout`, which sends `SIGTERM`, and
 * nothing was listening: the handler that exists to keep the tree clean was one signal short of the
 * signal that arrived, and it left five live mutations in four files with every gate green. `SIGKILL`
 * cannot be covered by anything, which is the honest residual: after a `-9` the only repair is the
 * diff.
 */
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restore()
    rebuild()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restore()
  rebuild()
  console.error(`restored the tree after an uncaught error: ${error?.message ?? error}`)
  process.exit(1)
})

const results = []
console.log(`ISO-13 campaign: ${selected.length} mutant(s), three oracles\n`)

for (const mutant of selected) {
  const edits = [{ file: mutant.file, from: mutant.from, to: mutant.to }, ...(mutant.extra ?? [])]
  let applicable = true
  for (const edit of edits) {
    const source = read(edit.file)
    if (!source.includes(edit.from)) {
      applicable = false
      break
    }
    write(edit.file, source.replace(edit.from, edit.to))
  }

  if (!applicable) {
    restore()
    results.push({ ...mutant, verdict: 'NO LONGER APPLICABLE' })
    console.log(`  M${mutant.n}  NO LONGER APPLICABLE  ${mutant.what}`)
    continue
  }

  const killers = []
  const details = []
  if (runTsc()) {
    killers.push('tsc')
    details.push('typecheck failed')
  }
  // The build comes after the typecheck and before the other two, so a mutant that does not compile
  // is reported by `tsc` rather than by a stale build quietly passing the scan.
  rebuild()
  const spec = runSpecs()
  if (spec.killed) {
    killers.push('spec')
    details.push(spec.detail)
  }
  const gate = runSelfTests()
  if (gate.killed) {
    killers.push('self-test')
    details.push(gate.detail)
  }

  restore()
  rebuild()

  const detail = `${killers.length === 0 ? 'nothing fired' : killers.join(' + ')}: ${details.join('; ')}`
  const verdict =
    killers.length === 0
      ? 'ALIVE'
      : killers.includes(mutant.mustKill)
        ? 'killed'
        : `KILLED WITHOUT ITS OWN ORACLE (${killers.join(' + ')}, needs ${mutant.mustKill})`
  results.push({ ...mutant, verdict, killers, detail })
  console.log(`  M${mutant.n}  ${verdict.padEnd(44)} ${mutant.what}${detail ? `  [${detail}]` : ''}`)
}

const alive = results.filter((r) => r.verdict === 'ALIVE')
const wrong = results.filter((r) => r.verdict.startsWith('KILLED WITHOUT'))
const stale = results.filter((r) => r.verdict === 'NO LONGER APPLICABLE')

console.log(
  `\n${results.length} mutant(s): ${results.filter((r) => r.verdict === 'killed').length} killed by the named oracle, ${alive.length} alive, ${wrong.length} mis-attributed, ${stale.length} no longer applicable`
)
for (const r of [...alive, ...wrong, ...stale]) {
  console.log(`\nFINDING  M${r.n}  ${r.verdict}\n  ${r.what}\n  why it matters: ${r.why}`)
}
process.exit(alive.length + wrong.length + stale.length === 0 ? 0 : 1)
