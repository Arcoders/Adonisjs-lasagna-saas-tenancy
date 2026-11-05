#!/usr/bin/env node
/**
 * The mutant campaign for ISO-08 and for the half of ISO-09 this commit armed, with THREE oracles
 * and a verdict naming which one killed each mutant.
 *
 * IT IS THE ISO-05 CAMPAIGN'S RUNNER WITH A DIFFERENT CORPUS, and the three lessons already paid for
 * are built into it. The ISO-01 campaign found that "killed" cannot tell a mutant killed by the
 * control it is aimed at from one killed by an unrelated compile error, and the second reads as
 * success while the control stays unwitnessed, so each mutant DECLARES its oracle and a mutant killed
 * by a different one is a FINDING. The ISO-02 campaign found that stopping at the first oracle to fire
 * cannot tell one control from two, so every mutant is shown to ALL THREE, always, and `mustKill` is a
 * membership test. The ISO-05 campaign found that importing this module RUNS it, because the runner is
 * top level, so `--dry-run` exists to ask the cheap question and the expensive one stays the default.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol. ISO-08's mechanism is a mapped type, so the one
 *              direction it forces, a consumer reading a field the declaration does not carry, is the
 *              compiler's and only the compiler's.
 *   spec       `npm test` in packages/sol, counted off the runner's OWN tally and never off the error
 *              blocks. japa's printer crashes on this tree after four or five blocks and takes its own
 *              summary with it, so counting surviving blocks answers five over a run with seventeen
 *              failures, which is how twelve red tests survived a whole cadence on 2026-11-02.
 *   self-test  `scripts/check-rls-catalog-projection.mjs`, both its own suite and its run over the
 *              real package, for the three directions the mapped type does NOT force.
 *
 * FOUR OF ITS ANCHORS WERE RE-POINTED BY ISO-07 and the rule those four rows now carry is this
 * file's own: a mutant whose `from` is absent is a campaign that has stopped measuring the code it
 * names, which is reported as `NO LONGER APPLICABLE` and treated as a failure rather than a skip. So
 * when a later invariant moves the code, the anchors move in the same commit and the mutations do
 * not. The dry run is what makes that answerable in one second rather than one campaign.
 *
 * THE BASELINE IS FIVE FAILURES AND THEY ARE DECLARED. `isolation_provider_wiring.spec.ts` carries
 * five wave-1 specs the user decided stay red; a mutant is killed by `spec` when the failure count
 * RISES above that floor, never when it is merely non-zero.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-02/kill-iso08-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-02/kill-iso08-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  probe: 'packages/sol/src/isolation/rls_boot_probe.ts',
  verify: 'packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts',
  table: 'packages/sol/src/isolation/backoffice_table.ts',
  stub: 'packages/sol/stubs/migrations/enable_rls_backoffice_isolation.stub',
  // Added 2026-11-05 for M24. The shipped stub stopped declaring a policy when finding 3 was
  // repaired, so the text that names the shared plane's setting moved into the renderer the stub
  // calls, and a mutant about that setting has to edit the place the fact lives.
  renderer: 'packages/sol/src/isolation/plane_migration.ts',
}

/** The row type written out by hand, correct in every member, which is the mutant rule 4 exists for. */
const HAND_WRITTEN_ROW = `export interface RlsCatalogRow {
  readonly relation: string
  readonly rowSecurity: boolean
  readonly forceRowSecurity: boolean
  readonly scopeColumnNotNull: boolean
  readonly policyCount: number
  readonly policyRoles: readonly PolicyGrant[]
  readonly policyQuals: readonly PolicyQualifier[]
}`

const MAPPED_ROW = `export type RlsCatalogRow = {
  readonly [K in keyof typeof RLS_CATALOG_COLUMNS]: CatalogValue<(typeof RLS_CATALOG_COLUMNS)[K]>
}`

const POLICY_ROLES_ENTRY = `  policyRoles: column(
    \`(SELECT json_agg(json_build_object('policy', p.policyname, 'roles', p.roles))
            FROM pg_policies p
           WHERE p.schemaname = n.nspname AND p.tablename = c.relname)\`,
    decodeGrants
  ),
`

const POLICY_QUALS_ENTRY = `  policyQuals: column(
    \`(SELECT json_agg(json_build_object(
              'policy', p.policyname, 'qualifier', p.qual, 'check', p.with_check))
            FROM pg_policies p
           WHERE p.schemaname = n.nspname AND p.tablename = c.relname)\`,
    decodeQualifiers
  ),
`

/**
 * Every mutant: the file, the exact substring to replace, what to replace it with, and the ORACLE
 * that must kill it.
 *
 * A mutant whose `from` is absent is a campaign that stopped measuring the code it names, which this
 * file reports as `NO LONGER APPLICABLE` and treats as a failure rather than a skip.
 */
const MUTANTS = [
  // ---- The one direction the mapped type forces, which is the compiler's ------------------------
  {
    n: 1,
    mustKill: 'tsc',
    what: 'policyRoles removed from the declaration',
    file: F.probe,
    from: POLICY_ROLES_ENTRY,
    to: '',
    why: "ISO-08's first named mutant, in its own words: remove `policyRoles` from the declaration and the role comparison stops compiling, inside sol, in sol's own build. That is the whole of what a mapped type buys, and it is one-directional",
  },
  {
    n: 2,
    mustKill: 'tsc',
    what: 'policyQuals removed from the declaration',
    file: F.probe,
    from: POLICY_QUALS_ENTRY,
    to: '',
    why: "the same direction over the field ISO-09's catalog guard reads. `06-isolation.md` section 4 says ISO-08 lands before that guard is armed 'or the guard reads a column the query does not return', and this is the mutant that makes the sentence testable",
  },

  // ---- The three directions it does NOT force, which are the scan's -----------------------------
  {
    n: 3,
    mustKill: 'self-test',
    what: 'the row type hand-written as an interface, every member correct',
    file: F.probe,
    from: MAPPED_ROW,
    to: HAND_WRITTEN_ROW,
    why: 'the mutant the compiler CANNOT see, because a hand-written interface that happens to agree today typechecks exactly as the mapped type does. What it loses is the agreement tomorrow, which is where the carried module was when `policyRoles` went missing from one of the two files',
  },
  {
    n: 4,
    mustKill: 'self-test',
    what: 'the SELECT list spelled in the query instead of built from the declaration',
    file: F.probe,
    from: '    SELECT ${buildCatalogProjection()}',
    to: '    SELECT c.relname AS "relation", c.relrowsecurity AS "rowSecurity"',
    why: "ISO-08's altitude is 'adding a field to a type and remembering to add it to the SQL, in two files'. A hand-written list is that second file, and the mapped type says nothing about it: the type still derives from the declaration while the query no longer does",
  },
  {
    n: 5,
    mustKill: 'self-test',
    what: 'a second catalog read written in another module',
    file: F.table,
    from: 'export function backofficeTable(',
    to: 'export const probeAgain = `SELECT c.relrowsecurity FROM pg_class c`\n\nexport function backofficeTable(',
    why: 'the duplication `demands-conto-01` names as the single most expensive one in the demand set, and the reason ISO-06 publishes the probe at all. A second read decodes by hand, and the hand is where the field goes missing',
  },
  {
    n: 6,
    mustKill: 'self-test',
    what: 'an intersection widening the row type',
    file: F.probe,
    from: 'const CATALOG_FIELDS = Object.keys',
    to: 'export type WidenedRow = RlsCatalogRow & { readonly policyRoles: readonly string[] }\n\nconst CATALOG_FIELDS = Object.keys',
    why: "ISO-08's own guard field asks for exactly this scan, and its inexpressibility field says why: the intersection compiles and reintroduces the split, so the block does not pretend the type covers it. A consumer then reads a declared field at a type no decoder returns",
  },

  // ---- The projection, which is the derivation at run time --------------------------------------
  {
    n: 7,
    mustKill: 'spec',
    what: 'the projection aliasing to a lowercased name instead of the declared key',
    file: F.probe,
    from: 'return CATALOG_FIELDS.map((field) => `${RLS_CATALOG_COLUMNS[field].sql} AS "${field}"`).join(',
    to: 'return CATALOG_FIELDS.map((field) => `${RLS_CATALOG_COLUMNS[field].sql} AS "${field.toLowerCase()}"`).join(',
    why: 'the snake-case mapping ISO-08 deleted, put back as a lowercasing. Every field then decodes from a key the row does not carry, so a fully protected relation comes back with every boolean false and every policy list empty, which is a boot refusal on a correctly configured host',
  },
  {
    n: 8,
    mustKill: 'spec',
    what: 'the projection dropping the first declared field',
    file: F.probe,
    from: 'return CATALOG_FIELDS.map((field) =>',
    to: 'return CATALOG_FIELDS.slice(1).map((field) =>',
    why: 'a projection shorter than the declaration is the drift in its cheapest form: the row type still carries the field, the SELECT no longer produces it, and the decoder reads undefined',
  },
  {
    n: 9,
    mustKill: 'spec',
    what: 'the two fixed bindings swapped, so the scope column is asked of the schema',
    file: F.probe,
    from: '    scopeColumn,\n    schema,\n    [...relkinds],\n    tables,',
    to: '    schema,\n    scopeColumn,\n    [...relkinds],\n    tables,',
    why: "the defect the CTE was introduced to make impossible to reach by accident. The carried query bound the column positionally out of the SELECT list, so the binding order was a consequence of the declaration's key order and re-ordering two entries, which no reviewer reads as behavioural, asked for the schema under the column's parameter RE-POINTED BY ISO-07, which moved this code: the probe returns a report, the six facts became the verdict's, and the bindings gained the relation kinds. The mutation is the same one; only its anchor moved.",
  },

  // ---- The decoders, which are the type witness and the mapping at once -------------------------
  {
    n: 10,
    mustKill: 'spec',
    what: 'a NULL boolean decoded as true',
    file: F.probe,
    from: "const decodeBool = (raw: unknown): boolean => raw === true || raw === 't'",
    to: "const decodeBool = (raw: unknown): boolean => raw !== false",
    why: "`bool_or` over an absent column is NULL, and an absent tenant column is not a NOT NULL one. This mutant makes a relation with NO tenant column at all read as protected, which is the latent isolation hole `scopeColumnNotNull`'s own docblock exists for",
  },
  {
    n: 11,
    mustKill: 'spec',
    what: 'a json aggregate returned as text left unparsed',
    file: F.probe,
    from: '  const parsed = typeof raw === \'string\' ? (JSON.parse(raw) as unknown) : raw',
    to: '  const parsed = raw',
    why: 'some drivers hand json back as text. Unparsed, every policy list is empty, so the role comparison finds no grant and ISO-09\'s guard finds no setting, and a correctly installed host is refused at boot for a wire format',
  },
  {
    n: 12,
    mustKill: 'spec',
    what: 'the public pseudo-role decoded as an ordinary role named public',
    file: F.probe,
    from: '    if (roles.includes(PUBLIC_PSEUDO_ROLE)) return { policy, grant: \'public\' as const }',
    to: '    if (false) return { policy, grant: \'public\' as const }',
    why: "ISO-08 puts the `polroles = {0}` mapping in the declaration 'rather than left to each caller'. Without it, both shipped stubs' policies read as granted to a role named `public`, which no connection holds because `CREATE ROLE public` is refused, so every sol host fails the role comparison",
  },

  // ---- The role comparison, the reader ISO-08 exists to put behind the field ---------------------
  {
    n: 13,
    mustKill: 'spec',
    what: 'the role comparison always satisfied',
    file: F.probe,
    from: '  return grants.some(\n    (grant) => grant.grant === \'public\' || grant.roles.some((role) => heldRoles.includes(role))\n  )',
    to: '  return grants.length >= 0 || heldRoles.length < 0',
    why: 'the inert guard in its purest form, and the state the carried module was actually in: the field is declared, projected, typed and read by a comparison that cannot fail. A policy restricted to a role nothing in this process can be then reads exactly like a correct one',
  },
  {
    n: 14,
    mustKill: 'spec',
    what: 'an empty role read treated as every role held',
    file: F.probe,
    from: '  if (row.policyCount > 0 && !grantsAHeldRole(row.policyRoles, heldRoles)) {',
    to: '  if (row.policyCount > 0 && heldRoles.length > 0 && !grantsAHeldRole(row.policyRoles, heldRoles)) {',
    why: "ISO-08's fail posture is explicit: a roles read that returns nothing is 'no role held and therefore no policy grants, rather than every role held'. This mutant takes the other reading, so the one state where sol cannot see what it holds becomes the state where everything passes RE-POINTED BY ISO-07, which moved this code: the probe returns a report, the six facts became the verdict's, and the bindings gained the relation kinds. The mutation is the same one; only its anchor moved.",
  },
  {
    n: 15,
    mustKill: 'spec',
    what: 'the role comparison removed, leaving policyCount alone',
    file: F.probe,
    from: '  if (row.policyCount > 0 && !grantsAHeldRole(row.policyRoles, heldRoles)) {',
    to: '  if (false && !grantsAHeldRole(row.policyRoles, heldRoles)) {',
    why: "the carried behaviour restored: `policyCount >= 1` is satisfied by a policy that grants nothing to this connection, so 'at least one policy' stops meaning 'at least one policy that filters' RE-POINTED BY ISO-07, which moved this code: the probe returns a report, the six facts became the verdict's, and the bindings gained the relation kinds. The mutation is the same one; only its anchor moved.",
  },

  // ---- ISO-09's catalog GUC guard, which this commit armed ---------------------------------------
  {
    n: 16,
    mustKill: 'spec',
    what: 'the mismatching-setting refusal removed',
    file: F.probe,
    from: '  if (disagreeing.length > 0) {',
    to: '  if (disagreeing.length > 99) {',
    why: "the expensive silent failure ISO-09's guard field names: an upgrade renames the setting in the declaration, the applied policy still reads the old one, the setter now sets the new one, and every read on that plane returns zero rows fail-closed with no error",
  },
  {
    n: 17,
    mustKill: 'spec',
    what: 'the no-policy-reads-the-setting refusal removed',
    file: F.probe,
    from: '  if (!row.policyQuals.some((policy) => settingsReadBy(policy).includes(guc))) {',
    to: '  if (false && !row.policyQuals.some((policy) => settingsReadBy(policy).includes(guc))) {',
    why: "the other half of the same guard, and it cannot be folded into the first: a host override naming a setting no policy reads leaves no mismatching name to find, so the mismatch branch alone is blind to it",
  },
  {
    n: 18,
    mustKill: 'spec',
    what: 'the setting read out of USING only and not out of WITH CHECK',
    file: F.probe,
    from: '  for (const expression of [policy.qualifier, policy.check]) {',
    to: '  for (const expression of [policy.qualifier]) {',
    why: "a policy written `FOR INSERT` has no `USING` clause at all, so `polqual` is null and the whole tenant predicate lives in `polwithcheck`. Reading the qualifier alone makes the write-side policy of a correctly installed host name no setting, and the refusal above then fires on it",
  },
  {
    n: 19,
    mustKill: 'spec',
    what: "the guard comparing against a hardwired tenant-plane setting",
    file: F.probe,
    from: '        if (entry.rowScope) assertPolicyGucAgrees(relation, verdict.row, entry.guc)',
    to: "        if (entry.rowScope) assertPolicyGucAgrees(relation, verdict.row, 'app.tenant_id')",
    why: "the two planes declare two settings, and a guard that compares both against one refuses every shared-plane relation whose policy is correct. It is the same shape ISO-02 found in SCP-04's comparison, where one plane's expected value was used for both and the correct client was the one rejected RE-POINTED BY ISO-07, which moved this code: the probe returns a report, the six facts became the verdict's, and the bindings gained the relation kinds. The mutation is the same one; only its anchor moved.",
  },
  {
    n: 20,
    mustKill: 'spec',
    what: 'a policy reading no setting treated as a disagreement',
    file: F.probe,
    from: '      .filter((name) => name !== guc)',
    to: '      .filter((name) => name !== guc).concat(settingsReadBy(policy).length === 0 ? ["<none>"] : [])',
    why: "the permissiveness this guard takes on purpose. A rendered platform policy's qualifier names only its check function, which the cross-tenant review printed as `pg_policies` returns it, so refusing a policy that reads no setting refuses every host that installed ISO-13",
  },
  {
    n: 21,
    mustKill: 'spec',
    what: "the guard's isthmus emission removed",
    file: F.probe,
    from: "    emitIsthmusEvent('guard.rls_guc_name', {\n      metadata: {\n        plane: relation.plane,",
    to: "    void ('guard.rls_guc_name') || ({\n      metadata: {\n        plane: relation.plane,",
    why: "`guard.rls_guc_name` has a registry row, a bug class and a fail mode, and `emitIsthmusEvent` is a recorder of TRIPS whose contract is to be called on the line BEFORE the throw. A refusal that trips no guard leaves a subscriber unable to see that this control ever fired",
  },

  // ---- The second declared read -----------------------------------------------------------------
  {
    n: 22,
    mustKill: 'spec',
    what: 'the roles read replaced by an empty list',
    file: F.probe,
    from: '  const roles = await connection.rawQuery(HELD_ROLES_SQL)',
    to: '  const roles = { rows: [] as Record<string, unknown>[] }',
    why: "ISO-08 asks for the role set to be 'a second declared read in the same module ... issued on the same connection the probe runs on, at the same boot phase, so the comparison has a named source rather than an implied one'. An empty list is an implied source, and under the fail-closed reading it refuses every role-restricted policy on every host",
  },
  {
    n: 23,
    mustKill: 'spec',
    what: 'the roles read issued on a different connection from the catalog read',
    file: F.probe,
    from: '  const roles = await connection.rawQuery(HELD_ROLES_SQL)',
    to: "  const roles = await db.connection('primary').rawQuery(HELD_ROLES_SQL)",
    why: "a role set read on another connection answers about another `current_user`, so the comparison is between a policy on one host role and the memberships of a different one. This is why the two reads are one call and not two",
  },

  // ---- The null mutant's subject: what sol itself installs --------------------------------------
  {
    n: 24,
    mustKill: 'spec',
    what: 'the rendered backoffice policy reading a setting the plane does not declare',
    file: F.renderer,
    from: 'const guc = entry.rowScope ? entry.guc : undefined',
    to: "const guc = 'app.bo_tenant_id'",
    why: "the refusals above are only safe to ship if what sol ITSELF installs passes them, and the one way to know is to read the text the host will run. This is the disagreement the boot guard refuses, found one tier earlier and before a host ever applies it. RE-POINTED TWICE AND EACH TIME TO A STRONGER STATE, which is why the property has not moved. ISO-10 first took the stub's `const GUC = 'app.backoffice_tenant_id'` literal away, so the mutation had to overwrite a READ rather than a value. The repair of finding 3 on 2026-11-05 took the whole policy declaration out of the stub: the shared-plane stub now calls `renderRegisteredRelationPolicies()` and the setting is read from `PLANE_ROW_SCOPE` inside the renderer, so THIS is where the one spelling of that fact now lives and this is where a wrong one has to be written. `plane_migration.spec.ts` is the oracle, at the test asserting the tenant predicate reads `current_setting('app.backoffice_tenant_id', true)`, so what the mutant measures is the same sentence of the same spec it always was. M11 of `round-2026-11-03/kill-iso10-mutants.mjs` was withdrawn in the same commit rather than re-pointed here, because two mutants writing the same wrong literal into the same line measure one thing twice",
  },
]

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8')
}
function write(rel, text) {
  writeFileSync(join(ROOT, rel), text)
}

function runTsc() {
  const out = spawnSync('npm', ['run', 'typecheck', '--silent'], {
    cwd: PKG,
    encoding: 'utf8',
    shell: true,
  })
  return out.status !== 0
}

function runSpecs() {
  const out = spawnSync('npm', ['test', '--silent'], { cwd: PKG, encoding: 'utf8', shell: true })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  if (!tally) return { killed: true, detail: 'the runner printed no tally, so the suite did not run' }
  const failed = Number(tally[3])
  return {
    killed: failed > SPEC_FAILURE_FLOOR,
    detail: `${failed} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
  }
}

function runSelfTests() {
  const scan = join('scripts', 'check-rls-catalog-projection.mjs')
  const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
  if (suite.status !== 0) {
    return { killed: true, detail: 'check-rls-catalog-projection --self-test failed' }
  }
  const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
  return {
    killed: real.status !== 0,
    detail: real.status !== 0 ? 'check-rls-catalog-projection went red' : 'the gate is green',
  }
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

/**
 * Restore on every signal a run of this file actually receives, and not on `SIGINT` alone.
 *
 * `SIGINT` is what a person typing ctrl-c sends. What killed the run of 2026-11-03 was a `timeout`,
 * which sends `SIGTERM`, and nothing was listening: the handler that exists to keep the tree clean was
 * the one signal short of the signal that arrived, and it left five live mutations in four files with
 * every gate in the repository green. `SIGHUP` joins them because a run started from a shell that goes
 * away gets that one, and `uncaughtException` because an oracle that throws mid-campaign leaves the
 * same mess as a kill.
 *
 * WIDENED HERE ON 2026-11-03, AND THE REASON IS WHY THIS BLOCK IS LONG. The incident was repaired in
 * `kill-iso02-mutants.mjs` alone, which is where it happened, and the other six campaigns kept the
 * narrow handler: the same defect, unfixed, in six files, exactly as `--dry-run` was invented for the
 * later siblings and never retroported to the first. A repair applied only where the incident landed
 * is not a repair of the class.
 *
 * It cannot cover `SIGKILL`, which no process can, and that is the honest residual: a campaign killed
 * with `-9` leaves the tree mutated and the only repair is `git diff`. So the rule a reader should take
 * from this block is the one the tree cannot enforce: never put a campaign behind a timeout, and if one
 * is interrupted, read the diff before trusting any gate.
 */
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restore()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restore()
  console.error(`restored the tree after an uncaught error: ${error?.message ?? error}`)
  process.exit(1)
})

/**
 * `--dry-run` checks only that every mutation target is still present, and runs no oracle.
 *
 * It exists because this module's runner is TOP LEVEL, so anything that imports it runs the whole
 * campaign: on 2026-11-02 an attempt to read the ISO-05 mutant list by importing its file started a
 * 31-mutant run, and two such runs left two live mutations in the tree that a typecheck passed over,
 * because a changed literal is invisible to `tsc`. A flag is the honest way to ask the cheap question,
 * and the expensive question stays the default so nobody gets a dry run when they wanted a campaign.
 */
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

const results = []
console.log(`ISO-08 and ISO-09's catalog guard: ${selected.length} mutant(s), three oracles\n`)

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

  // ALL THREE, ALWAYS. Two controls seeing one mutant is stronger than one, and a campaign that
  // stops at the first cannot say so.
  const killers = []
  const details = []
  if (runTsc()) {
    killers.push('tsc')
    details.push('typecheck failed')
  }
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
