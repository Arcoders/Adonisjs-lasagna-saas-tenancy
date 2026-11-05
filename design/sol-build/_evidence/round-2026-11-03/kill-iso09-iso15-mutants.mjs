#!/usr/bin/env node
/**
 * ISO-09's default install and ISO-15's role read: the two invariants that decide whether the engine
 * backstop is THERE and whether it MEANS anything.
 *
 * WHY THESE TWO SHARE A CAMPAIGN. They are the two halves of one question an operator cannot answer
 * from outside the database. ISO-09 decides whether a fresh host gets the shared plane's policies at
 * all, which `AUDIT-2026-09-14.md` finding 1 measured it not doing: the backstop migration sat on the
 * opt-in side, so `node ace configure` produced a shared schema holding every tenant's rows with no
 * policy on it and a clean boot. ISO-15 decides whether those policies are EVALUATED, because a
 * serving role that is a superuser, bypasses row security, or is a member of the relations' owner
 * walks through every one of them. A host can pass either and fail the other, and in both cases every
 * gate in this repository is green, so these are the mutants that ask what notices.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol. ISO-09's first construct is a type, so this is a
 *              real oracle here and not a formality.
 *   spec       `npm test`, read off the runner's own tally and never off the error blocks.
 *   self-test  `check-rls-scope-choke.mjs`, both ways. It is in the set because rules 4 and 5 judge
 *              the renderer's output, and the renderer reads `PLANE_ROW_SCOPE`.
 *
 * THIS ONE REBUILDS BETWEEN MUTANTS, unlike the ISO-03 and ISO-12 campaign, and the reason is the
 * same distinction stated there: rules 4 and 5 of the scan import the BUILT renderer, and the renderer
 * imports `plane_row_scope.js`, so a mutant in that record is invisible to them until the build is
 * refreshed. A campaign that skipped it would report the scan green over a stale artefact.
 *
 * NEVER PUT THIS BEHIND A `timeout` AND NEVER KILL IT. The handler below restores on every signal a
 * process can catch; `SIGKILL` is not one of them.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-03/kill-iso09-iso15-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-03/kill-iso09-iso15-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const SPEC_FAILURE_FLOOR = 5

const F = {
  record: 'packages/sol/src/isolation/plane_row_scope.ts',
  plan: 'packages/sol/src/isolation/unpublished/default_migration_plan.ts',
  verdict: 'packages/sol/src/isolation/unpublished/runtime_role_verdict.ts',
  shape: 'packages/sol/src/isolation/runtime_role_shape.ts',
}

const MUTANTS = [
  // ---- ISO-09: the record and the default plan --------------------------------------------------
  {
    n: 1,
    mustKill: 'spec',
    what: 'the shared plane dropped from the default plan, which is the audit own finding 1',
    file: F.plan,
    from: `  for (const plane of planes) {
    const entry = PLANE_ROW_SCOPE[plane]
    if (!entry.rowScope) continue
    out.push(entry.installedBy)
  }`,
    to: '',
    why: "`AUDIT-2026-09-14.md` finding 1, restored exactly. The backstop migration leaves the plan, so `node ace configure` gives a fresh host a shared schema holding every tenant's rows with NO row policy on it, and the boot is clean because there is nothing to compare against: ISO-09's whole fourth construct exists because that state was reachable and silent",
  },
  {
    n: 2,
    mustKill: 'spec',
    what: "ISO-13's two migrations dropped from the plan, so the policies name functions nobody created",
    file: F.plan,
    from: `  out.push('create_platform_session_ledger')
  out.push('create_platform_plane_functions')`,
    to: '',
    why: "the renderer writes every per-tenant shared relation a platform policy that CALLS a plane function, so without this migration each of those policies names a function that does not exist and every read of the relation fails. It is fail-closed and it is a host that cannot serve, which is the right direction and the wrong outcome: the two belong in the same plan because one is unusable without the other. RE-POINTED 2026-11-05 for indentation only: the plan's ordering repair replaced the `if (planes.length > 0)` wrapper with an early return, so the two pushes are no longer nested and the anchor lost two spaces. The property is identical",
  },
  {
    n: 3,
    mustKill: 'spec',
    what: 'the plan ordering reversed, so the functions migration runs before the ledger it reads',
    file: F.plan,
    from: `  out.push('create_platform_session_ledger')
  out.push('create_platform_plane_functions')`,
    to: `  out.push('create_platform_plane_functions')
  out.push('create_platform_session_ledger')`,
    why: "the plane functions read the two ledger relations, so on a fresh host the functions migration fails at the relation that is not there yet. A host meets this as a failed `migration:run` with a message about a missing relation, which is recoverable and is still an hour of somebody's day, and the order is a fact about dependency rather than about taste. RE-POINTED 2026-11-05 for indentation only, with M2, and the spec that kills it is now stronger than when this mutant was written: the ordering test used to assert that the plane's own backstop came BEFORE these two, which was the real defect, and it now asserts four dependency edges each of which is a statement that fails outright if it runs early",
  },
  {
    n: 4,
    mustKill: 'spec',
    what: 'unanimity weakened to existence, so a plane one driver row-scopes joins the plan',
    file: F.plan,
    from: '  const perDriver: Array<Set<string>> = []',
    to: '  const perDriver: Array<Set<string>> = []\n  // weakened',
    extra: [
      {
        file: F.plan,
        from: 'function postgresRowScopePlanes(',
        to: 'function postgresRowScopePlanesUnused(',
      },
      {
        file: F.plan,
        from: '  const planes = postgresRowScopePlanes(UNREAD_BY_PROTECTION)',
        to: "  const planes = ['tenant', 'backoffice']",
      },
    ],
    why: "the whole content of the derivation, inverted. The tenant plane is row-scoped by `rowscope-pg` and walled by a schema or a database under the other two, so publishing its migration to every host creates a policy reading `app.tenant_id` on a `schema-pg` host, which that driver NEVER SETS: every tenant-plane read then returns zero rows, fail-closed and silent, which is the exact failure mode this document exists to end",
  },
  {
    n: 5,
    mustKill: 'tsc',
    what: 'a plane removed from the record while the plane array keeps it',
    file: F.record,
    from: `  central: {
    rowScope: false,`,
    to: `  centralRenamed: {
    rowScope: false,`,
    why: "ISO-09's first construct: `PLANE_ROW_SCOPE` is `as const satisfies Record<Plane, PlaneRowScope>`, so a plane in `ISOLATION_PLANES` with no entry does not compile and a fourth plane fails this object in the same build. It is the pairing that makes the record TOTAL rather than a lookup table that happens to have three keys",
  },
  {
    n: 6,
    // `mustKill` WAS `self-test` AND THE CAMPAIGN CORRECTED IT UPWARD. The oracle is `tsc`, and that
    // is a stronger answer than the one predicted: `PlatformReadClause` is a discriminated union, so
    // the `refused` arm carries no `claim` and no `functions`, and every reader that narrowed on
    // `kind === 'admitted'` to reach them stops compiling. The clause cannot be flipped in the record
    // without the code that depends on it failing to build, which is ISO-09's first construct doing
    // the work a scan was expected to do.
    mustKill: 'tsc',
    what: "the shared plane's platform clause flipped to refused, so no relation gets a platform policy",
    file: F.record,
    from: `    platformReadClause: {
      kind: 'admitted',
      claim: 'app.platform_session',
      functions: PLATFORM_READ_FUNCTIONS,
    },`,
    to: `    platformReadClause: {
      kind: 'refused',
      reason: 'flipped by a mutant',
    },`,
    why: "the clause is what makes a cross-tenant read EXIST on the shared plane. Flipped to refused, ISO-13's whole capability has no door: the renderer has no claim to name, the policies have no function to call, and a legitimate sweep on a default host is back to the contradiction section 2c records, choosing between reading nothing and declining the backstop",
  },
  {
    n: 7,
    // `mustKill` WAS `self-test` AND THE CAMPAIGN CORRECTED IT UPWARD, for a reason worth more than
    // the mutant. `PlatformReadClause` declares `readonly claim: 'app.platform_session'` as a LITERAL
    // TYPE, not as `string`, so a different name does not satisfy the union and the record does not
    // compile. The claim's name is therefore pinned by the type system in the one place it is written,
    // and the boot guard that compares the catalog against it is a second control rather than the
    // only one. That also narrows what the published record costs: a reader can READ the name through
    // `PLANE_ROW_SCOPE`, and nobody can CHANGE it there without the build failing.
    mustKill: 'tsc',
    what: "the claim's name changed in the record, so the boot guard and the mint disagree",
    file: F.record,
    from: "      claim: 'app.platform_session',",
    to: "      claim: 'app.platform_claim',",
    why: "the record is what `guard.rls_guc_name` compares the database against: it reads the body of `sol_platform_claim` out of the catalog and refuses when the name it finds is not this one. Renamed here alone, the renderer writes a function reading one name while the mint sets another, so every policy consults a setting nothing sets and every cross-tenant read returns zero rows with no error. ISO-09's catalog guard exists for exactly this and the name has to be in ONE place for the comparison to be a comparison",
  },

  // ---- ISO-15: layer one, the facts that mean the backstop is not evaluated ---------------------
  {
    n: 8,
    mustKill: 'spec',
    what: 'the superuser fact dropped, so the strongest role passes the boot',
    file: F.verdict,
    from: '  if (facts.connectionIsSuperuser) {',
    to: '  if (false) {',
    why: "a superuser walks through every row policy in `06-isolation.md` and can drop any of them, so with this fact unread every construct in the document is decoration on that host. It is the single most consequential line in the invariant and the mutant asks the simplest possible question of the suite",
  },
  {
    n: 9,
    mustKill: 'spec',
    what: 'the BYPASSRLS fact dropped',
    file: F.verdict,
    from: '  if (facts.connectionBypassesRls) {',
    to: '  if (false) {',
    why: "`BYPASSRLS` means no policy on any plane is evaluated for that role. Unlike superuser it is a narrow, deliberate-looking grant that an operator might add to fix a reporting job, which makes it the likelier real-world state and the one a boot read has to name",
  },
  {
    n: 10,
    mustKill: 'spec',
    what: 'the owner-membership fact dropped, which is FORCE not binding a member [K2, K3]',
    file: F.verdict,
    from: '  if (planeOwned.length > 0) {',
    to: '  if (false) {',
    why: "the fact a reader is least likely to know, which is why ISO-15 reads it. `FORCE ROW LEVEL SECURITY` binds the table's owner, and it does NOT bind a MEMBER of the owning role [K2, K3]: a serving role granted the owner role for convenience has the entire backstop gone while every policy is still listed in the catalog and every `\\d` shows row security enabled",
  },
  {
    n: 11,
    mustKill: 'spec',
    what: 'the flag applied to every finding, so a facts with no flag becomes acknowledgeable',
    file: F.verdict,
    from: `  const refused = findings.filter(
    (finding) => finding.flag === undefined || config[finding.flag] !== true
  )`,
    to: `  const refused = findings.filter(
    (finding) => finding.flag !== undefined && config[finding.flag] !== true
  )`,
    why: "the facts that carry NO flag are the ones ISO-15 says are not a weaker posture sol can offer but the guarantee absent: `REPLICATION`, which streams the write-ahead log and carries every tenant's rows past every policy, and a role reaching the operating system. Under this mutant a finding with no flag is filtered out of `refused` entirely, so it never refuses and never warns: the most serious two facts in the invariant become invisible rather than merely acknowledgeable",
  },
  {
    n: 12,
    mustKill: 'spec',
    what: 'the acknowledged findings swallowed instead of returned',
    file: F.verdict,
    from: `  const acknowledged = findings.filter(
    (finding) => finding.flag !== undefined && config[finding.flag] === true
  )`,
    to: '  const acknowledged = []',
    why: "a flag admits and must not silence, which is the difference between a host that decided and a host that forgot. The findings are RETURNED so the provider can warn and `16-health-doctor.md`'s line can list them; swallowed, a host that acknowledged away its own backstop has nothing left saying so, and `11-config-boot.md`'s CFG-05 is explicit that there is no relaxed posture to hide behind",
  },

  // ---- ISO-15: layer two, whether sol's own reads still mean what they meant --------------------
  {
    n: 13,
    mustKill: 'spec',
    what: 'the comparison made one-directional, so only an unknown name is a finding',
    file: F.verdict,
    from: `    unadjudicated: observed.filter((item) => !rec.has(item) && !dec.has(item)),
    vanished: recorded.filter((item) => !obs.has(item)),`,
    to: `    unadjudicated: observed.filter((item) => !rec.has(item) && !dec.has(item)),
    vanished: [],`,
    why: "the VANISHED direction is the one an engine upgrade breaks things in, and it is the half a reader would not write. `ROLE_ATTRIBUTE_VERDICTS` is keyed on catalog column names; if PostgreSQL removes or renames one, sol's read stops asking the question it was recorded as asking and answers false for it, silently. With `vanished` empty, a host whose role catalog lost a column boots clean while the fact that column carried is no longer read at all",
  },
  {
    n: 14,
    mustKill: 'spec',
    what: 'the recorded set read from the observed facts, so the comparison agrees with itself',
    file: F.verdict,
    // RE-POINTED 2026-11-03 WITH ISO-16, and the move is what this mutant is worth keeping for. The
    // recorded set used to be `adjudicated(ROLE_ATTRIBUTE_VERDICTS)` read unconditionally; ISO-16 made
    // it the major's own baseline and moved the call inside the adjudicated branch, so the old string
    // named code that no longer exists. `scripts/check-mutant-campaigns.mjs` turned that red in the
    // same commit, which is the whole reason that gate was written an hour earlier: ISO-07 did this to
    // five anchors on 2026-11-02 and nothing noticed for a day.
    from: "    say('axis1', compare(facts.roleColumns, baseline.roleColumns, declared))",
    to: "    say('axis1', compare(facts.roleColumns, facts.roleColumns, declared))",
    why: "a comparison whose expectation is its own input is not a comparison, and this is the shape `iso15_facts.ts` warns about in its own docblock: the recorded sets are sol's, so a fixture that answered its own list would pass layer two by agreeing with itself rather than with the record. Here the mutant does it in the production code, where every axis then reports clean on every host forever",
  },
  {
    n: 15,
    mustKill: 'spec',
    what: 'axis 6 given a non-empty recorded set, so a role-level setting reads as adjudicated',
    file: F.verdict,
    from: "  say('axis6', compare(facts.roleSettingNames, [], declared))",
    to: "  say('axis6', compare(facts.roleSettingNames, ADJUDICATED_ROLE_SETTINGS_NAMES, declared))",
    extra: [
      {
        file: F.verdict,
        from: 'function compare(',
        to: 'const ADJUDICATED_ROLE_SETTINGS_NAMES = Object.keys(ADJUDICATED_ROLE_SETTINGS)\n\nfunction compare(',
      },
    ],
    why: "axis 6's recorded set is EMPTY on purpose, and the empty list is the mechanism: no role-level setting is adjudicated, so every one of them is a finding. `ALTER ROLE ... SET` outlives every transaction, so a setting on the serving role is a standing change to how its statements resolve, and `search_path` in particular is what the plane functions pin for themselves. With the six named settings pre-adjudicated, the ones ISO-15 most wants reported become the ones it reports nothing about",
  },
  {
    n: 16,
    mustKill: 'spec',
    what: 'the named-setting widening dropped, so a refusal names a setting without saying what it does',
    file: F.verdict,
    from: `    return named
      ? { ...finding, fact: \`\${finding.fact} This setting matters because \${named[1]}\` }
      : finding`,
    to: '    return finding',
    why: "the weakest mutant in this campaign and it is here for the boundary rather than for the risk: it changes a message and not a verdict. ISO-15 asks that the six adjudicated settings carry what they confer, because a reader meeting `search_path` in a boot refusal needs to know what it does and not only that nobody declared it. If the suite does not notice this, the widening is prose and the invariant's field should say so",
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

function runSelfTests() {
  const scan = join('scripts', 'check-rls-scope-choke.mjs')
  const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
  if (suite.status !== 0) return { killed: true, detail: 'check-rls-scope-choke --self-test failed' }
  const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
  if (real.status !== 0) {
    return { killed: true, detail: 'check-rls-scope-choke went red over the package' }
  }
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
 * nothing was listening, which left five live mutations in four files with every gate green. `SIGKILL`
 * cannot be covered: after a `-9` the only repair is the diff.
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
console.log(`ISO-09 and ISO-15 campaign: ${selected.length} mutant(s), three oracles\n`)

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
