#!/usr/bin/env node
/**
 * ISO-03's and ISO-12's mutant campaign: the shared plane's one door, and the sweep that is allowed
 * past it.
 *
 * WHY THE TWO INVARIANTS SHARE A CAMPAIGN AND NOT A FILE EACH. They are one subject read from two
 * ends. ISO-12 says every read of a shared-plane relation goes through a choke that filters it by the
 * scope that opened it, including the reads LUCID writes and the caller never sees; ISO-03 says the one
 * read that is allowed past that filter is a counted, reviewed sweep taking ISO-13's transaction. A
 * mutant in either reaches the other's mechanism, and splitting them would mean two campaigns whose
 * findings cross-reference each other.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol.
 *   spec       `npm test`, read off the runner's own tally and never off the error blocks, because
 *              japa's printer crashes after four or five and counting the survivors answered five over
 *              a run with seventeen failures.
 *   self-test  `check-backoffice-sweeps.mjs` and `check-no-hardcoded-backoffice.mjs`, each both ways:
 *              its planted-violation suite and a real run over the package.
 *
 * NO REBUILD BETWEEN MUTANTS, and that is measured rather than lazy. Every oracle here reads SOURCE:
 * the suite runs through `tsx` against `src/`, and both scans walk `src/` with ISO-10's derived subject
 * subtracting `build/` as the output directory. ISO-13's campaign does rebuild, because rules 4 and 5
 * of its scan import the BUILT renderer, and a campaign that skipped the rebuild there would measure a
 * stale artefact. The distinction is which artefact the oracle reads, and it is stated here so that a
 * reader adding a build-reading oracle to this file knows what it owes.
 *
 * NEVER PUT THIS BEHIND A `timeout` AND NEVER KILL IT. The handler below restores the tree on every
 * signal a process can catch; `SIGKILL` is not one. A campaign killed with `-9` leaves live mutations
 * that typecheck, `npm run check` and `check-carried-diff` all read as green.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-03/kill-iso03-iso12-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-03/kill-iso03-iso12-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const SPEC_FAILURE_FLOOR = 5

const F = {
  sweep: 'packages/sol/src/models/across_tenants.ts',
  choke: 'packages/sol/src/isolation/backoffice_table.ts',
  hooks: 'packages/sol/src/isolation/relation_scope_hooks.ts',
  relations: 'packages/sol/src/isolation/unpublished/shared_plane_relations.ts',
}

const MUTANTS = [
  // ---- ISO-03: the sweep ------------------------------------------------------------------------
  {
    n: 1,
    mustKill: 'spec',
    what: "the sweep's plane check dropped, so any model can be swept",
    file: F.sweep,
    from: "  if (plane !== 'backoffice') {",
    to: '  if (false) {',
    why: "a sweep is unfiltered BY DESIGN, so the plane check is the only thing deciding what it is unfiltered over. Dropped, `acrossTenants` builds an unfiltered query against a TENANT-plane model, whose rows live in a schema or a database per tenant under two of the three drivers and in one relation under `rowscope-pg`: on that driver it is a read of every tenant's rows from a capability whose whole premise is that the shared plane's policies decide what it may see",
  },
  {
    n: 2,
    mustKill: 'spec',
    what: 'the plane read off the static instead of through planeOf',
    file: F.sweep,
    from: '  const plane = planeOf(lucid)',
    to: "  const plane = (lucid as unknown as { plane?: string }).plane ?? 'backoffice'",
    why: "ISO-01's third control reaching ISO-03, and the mutant its own campaign watched survive. A subclass that writes `static plane: 'backoffice'` with no initializer compiles, passes `registerModel` and reads `undefined` at runtime; with `?? 'backoffice'` that model is swept as a shared-plane model while declaring nothing, and the refusal that should name it never fires. `planeOf` is total over the three planes and `undefined`, and its fourth arm throws naming the model",
  },
  {
    n: 3,
    mustKill: 'spec',
    what: 'the reason argument dropped from the refusal, so a wrong sweep says nothing about itself',
    file: F.sweep,
    from: '      `a shared-plane model, for the sweep: ${reason}`,',
    to: '      `a shared-plane model`,',
    why: "the reason is a required argument and the refusal is the only place it is READ. An argument nothing consumes is the R4 shape `01-diagnosis.md` counts 36 times, and the test is whether deleting its one reader leaves the suite green. It matters operationally too: a sweep that refused tells whoever reads the log which sweep it was",
  },

  // ---- ISO-12: the choke ------------------------------------------------------------------------
  {
    n: 4,
    mustKill: 'spec',
    what: 'the tenant filter dropped from the choke, returning the whole relation',
    file: F.choke,
    from: '  return trx.from(qualified).where(declaration.tenantColumn, scope.tenantId)',
    to: '  return trx.from(qualified)',
    why: "the defect ISO-12 exists for, in one line. The shared plane is one schema holding every tenant's rows, so a builder with no predicate hands the caller the fleet. On a host that applied the row-security backstop the engine's tenant policy catches it; on a host that declined that backstop, which `AUDIT-2026-09-14.md` made a flagged posture rather than an impossible one, nothing does",
  },
  {
    n: 5,
    mustKill: 'spec',
    what: "the filter column hard-coded to tenant_id instead of the model's own",
    file: F.choke,
    from: '  return trx.from(qualified).where(declaration.tenantColumn, scope.tenantId)',
    to: "  return trx.from(qualified).where('tenant_id', scope.tenantId)",
    why: "the mutant `FixtureInvoice` exists to catch, which is why that fixture renames its column to `owner_tenant_id`. A default that is right for most models and silently wrong for the one that renamed its column is ISO-01's whole subject, and the failure is not a refusal: it is a statement against a column the relation does not have, or worse, against one it has for another purpose",
  },
  {
    n: 6,
    mustKill: 'spec',
    what: 'the plane compare dropped, so a tenant-plane transaction reads a shared relation',
    file: F.choke,
    from: "  if (scope.plane !== 'backoffice') {",
    to: '  if (false) {',
    why: "nothing about the brand's CONTENTS could tell the two planes apart, since both carry the same tenant id and the same horizon: what separates them is the connection the transaction was opened on. Dropped, a tenant-plane transaction runs a shared-plane query on the tenant's own connection, where the shared schema is not, so the statement fails on a `schema-pg` host and succeeds on a `rowscope-pg` one against the wrong plane's policies",
  },
  {
    n: 7,
    mustKill: 'spec',
    what: 'the platform arm tested AFTER the scope arm, so a sweep inside a request is filtered',
    file: F.choke,
    from: `  const session = platformSessionOfClient(trx)
  if (session) return trx.from(qualified)

  const scope = scopeOfClient(trx)`,
    to: `  const scope = scopeOfClient(trx)
  const session = platformSessionOfClient(trx)
  if (scope === undefined && session) return trx.from(qualified)`,
    why: "the order is the corrected spelling the cross-tenant review's panel wrote after finding that the first version assumed a sweep runs inside no tenant's scope. A sweep legitimately runs with no scope, but a sweep performed INSIDE a request's scope, which is an ordinary thing for an admin endpoint to do, would come back filtered to that request's tenant: a declared fleet-wide read silently answering about one tenant, which is worse than a refusal because the caller believes the answer",
  },
  {
    n: 8,
    mustKill: 'spec',
    what: 'an undeclared relation read whole instead of refused',
    file: F.choke,
    from: '    throw new SharedPlaneRelationException({',
    to: '    return trx.from(qualifyBackofficeTable(getConfig().backofficeSchemaName, relation)) as never\n    throw new SharedPlaneRelationException({',
    why: "without a declaration sol does not know which column says whose row it is, and the three things it could do are refuse, read the relation whole, or filter on a guessed column. This is the first wrong one: one tenant gets every tenant's rows of a relation nobody declared, which is precisely the state ISO-12 was written to make unspellable",
  },

  // ---- ISO-12: the relation hooks, which cover the reads Lucid writes --------------------------
  {
    n: 9,
    mustKill: 'spec',
    what: 'the paginate count query left unfiltered, so the total is over every tenant',
    file: F.hooks,
    from: `    lucid.before('paginate', ([countQuery, pageQuery]) => {
      applyTenantFilter(countQuery, relation, column)
      applyTenantFilter(pageQuery, relation, column)
    })`,
    to: `    lucid.before('paginate', ([, pageQuery]) => {
      applyTenantFilter(pageQuery, relation, column)
    })`,
    why: "Lucid issues a second statement beside the page, and it is the one a reader never thinks about. Filtered on the page and not on the count, a tenant sees ten of its own rows and a total of four thousand, and the four thousand is the fleet: a row count is not a row, but it is a measurement of another tenant's volume delivered to a tenant's own screen",
  },
  {
    n: 10,
    mustKill: 'spec',
    what: "the 'find' hook dropped, so a lookup by id crosses tenants",
    file: F.hooks,
    from: "    lucid.before('find', (query) => applyTenantFilter(query, relation, column))",
    to: '',
    why: "`Model.find(id)` on a shared-plane relation with no tenant predicate returns another tenant's row whenever the id is guessable or leaked, which is the IDOR shape ISO-04 is about arriving through a different door. `fetch` covers multi-row reads and does not cover this one: Lucid raises a distinct event for the lookup path",
  },
  {
    n: 11,
    mustKill: 'spec',
    what: 'the missing scope answered with an empty filter instead of a refusal',
    file: F.hooks,
    from: '  const scope = tenancy.currentScope()\n  if (!scope) {',
    to: '  const scope = tenancy.currentScope()\n  if (false) {',
    why: "three answers are available when a per-tenant shared relation is read with no scope and no session, and two of them are wrong. This mutant takes the quiet one: `scope.tenantId` is then `undefined`, the predicate is `column = NULL`, and the query returns ZERO rows with no error, which an operator reads as 'no data' and nobody investigates. ISO-12 refuses instead, naming the relation, its column and both legitimate spellings",
  },
  {
    n: 12,
    mustKill: 'spec',
    what: 'the sweep arm reading the builder instead of its client, so a preload is refused',
    file: F.hooks,
    from: '  if (platformSessionOfClient(builder.client)) return',
    to: '  if (platformSessionOfClient(builder)) return',
    why: "the brand travels on the CLIENT and not on the builder, which is what makes one test cover `acrossTenants`, `backoffice.table`'s platform overload and any `preload` performed inside either: all three run on the transaction the mint opened, and a relationship builder inherits its parent's client while carrying no brand of its own. Read off the builder, a declared sweep's own preload is refused for carrying no tenant scope, and the refusal arrives in the middle of a legitimate fleet-wide read",
  },
  {
    n: 13,
    mustKill: 'spec',
    what: 'a model already hooked re-hooked, so every query carries two identical predicates',
    file: F.hooks,
    from: '    if (hooked.has(candidate as object)) continue',
    to: '    if (false) continue',
    why: "Lucid's `before` appends, so this is harmless for a read and is not harmless as a signal: two predicates mean boot ran twice and nothing said so. The count the function returns is what a boot reports, and a double registration makes that count a number nobody can interpret",
  },
  {
    n: 14,
    // WITHDRAWN AND REPLACED, and the reason is worth more than the mutant was. The first version of
    // M14 swapped `??` for `||` on the seam's reader and declared `mustKill: 'tsc'`. It came back
    // ALIVE, and chasing it showed the mutant was EQUIVALENT: the seam's type is
    // `readonly unknown[] | undefined`, an empty array is TRUTHY in JavaScript, so `[] || x` and
    // `[] ?? x` both answer `[]` and no observable behaviour differs. `??` is still the right
    // spelling, because it says what it means about a nullish value and the type is what keeps the
    // two states apart, but it is not load bearing and a campaign that claimed it was would be
    // measuring style. The seam's own docblock said otherwise and has been corrected: it claimed a
    // falsiness test would fold an injected empty list into no injection, which an empty array does
    // not do. So this slot now carries the mutant that DOES bite, the seam ignored altogether.
    mustKill: 'spec',
    what: 'the seam ignored, so an injected model list is silently replaced by the process registry',
    file: F.relations,
    from: '  return deriveSharedPlaneRelations(sharedPlaneRegistrySeam.models ?? registeredModels())',
    to: '  return deriveSharedPlaneRelations(registeredModels())',
    why: "the seam exists because the model registry is a process-global `Set` that only grows and has no reset, so a spec cannot otherwise establish a known registry. Ignored, every spec that injects a list is silently asserting about whatever the whole suite has registered, which includes ISO-01's shadow witness: the assertions would then pass or fail for reasons that have nothing to do with what they name. It is the worst kind of defect in a test seam, because the symptom is a GREEN suite measuring the wrong subject",
  },
]

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), text)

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
  for (const name of ['check-backoffice-sweeps.mjs', 'check-no-hardcoded-backoffice.mjs']) {
    const scan = join('scripts', name)
    const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
    if (suite.status !== 0) return { killed: true, detail: `${name} --self-test failed` }
    const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
    if (real.status !== 0) return { killed: true, detail: `${name} went red over the package` }
  }
  return { killed: false, detail: 'both scans are green both ways' }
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
 * cannot be covered by anything, which is the honest residual: after a `-9` the only repair is the diff.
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

const results = []
console.log(`ISO-03 and ISO-12 campaign: ${selected.length} mutant(s), three oracles\n`)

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
