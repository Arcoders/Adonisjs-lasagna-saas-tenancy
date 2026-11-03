#!/usr/bin/env node
/**
 * The mutant campaign for ISO-07, with THREE oracles and a verdict naming which one killed each
 * mutant.
 *
 * IT IS THE ISO-06 CAMPAIGN'S RUNNER WITH A DIFFERENT CORPUS, and the five lessons already paid for
 * are built into it: each mutant declares its oracle; every mutant is shown to all three oracles
 * always; the spec oracle reads the runner's own tally and never the surviving error blocks;
 * `--dry-run` exists because this runner is top level and importing the module RUNS it; and a mutant
 * killed by an oracle other than the one it declares is a FINDING and not a pass, which is how the
 * ISO-06 campaign found that `DRIVER_CATALOG`'s property was a fact about the source.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol. ISO-07's mechanism is a result OBJECT, and the
 *              two things it genuinely forces are the compiler's: a string comparison against a
 *              verdict does not compile, and a fourth verdict breaks the closed switch.
 *   spec       `npm test` in packages/sol. Totality, the three arms, `not-found` being a failure and
 *              the relation kinds reaching the query are behaviour.
 *   self-test  `scripts/check-rls-catalog-projection.mjs` and `check-rls-probe-choke.mjs`, for the
 *              shape of the declaration the report is built from.
 *
 * WHAT NO ORACLE HERE CAN SEE, and ISO-07's guard field says it rather than this file claiming
 * otherwise: that `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` really apply to a
 * partitioned parent, which is the fact the whole invariant rests on. "The defect cannot be
 * reproduced against `sqlite-memory`, which has no `pg_class`, so a probe spec that runs only in the
 * unit tier is two paths indistinguishable in the environment where the check runs. The tier is part
 * of the guard, not an implementation detail of it." This repository has no integration tier, so
 * mutant 7 below is the nearest thing available: it watches the relation kinds stop reaching the
 * query, which is one step short of watching the engine disagree.
 *
 * ITS FIRST RUN RAISED THREE FINDINGS AND ALL THREE WERE IN THE CAMPAIGN RATHER THAN IN THE CODE,
 * which is the pattern every step of this wave has repeated. M8 removed `assertNever` and nothing
 * fired, because a backstop against a fourth arm cannot be observed while there are three: a
 * control's mutant has to put the control in the state it exists for, so M8 is now the fourth arm
 * and the complement was measured by hand. M4 was written through a cast, `undefined as never`,
 * which the compiler cannot refuse because a cast checks nothing, so M4 is now the deleted arm and
 * the cast is M14 with the oracle it actually has. And M7 was expected to need a spec and was killed
 * by `tsc`, because an object literal carrying properties the interface does not declare is an
 * excess-property error: the one-accessor property is the type's, which is stronger than what was
 * expected of it.
 *
 * THE BASELINE IS FIVE FAILURES AND THEY ARE DECLARED. `isolation_provider_wiring.spec.ts` carries
 * five wave-1 specs the user decided stay red; a mutant is killed by `spec` when the failure count
 * RISES above that floor, never when it is merely non-zero.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-02/kill-iso07-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-02/kill-iso07-mutants.mjs --dry-run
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
}

const MUTANTS = [
  // ---- The relation kinds, which are the defect's own subject -----------------------------------
  {
    n: 1,
    mustKill: 'spec',
    what: "the partitioned parent dropped from PROBED_RELKINDS",
    file: F.probe,
    from: "export const PROBED_RELKINDS = ['r', 'p'] as const",
    to: "export const PROBED_RELKINDS = ['r'] as const",
    why: "the blind spot restored, and `06-isolation.md` section 7's decision 4 is the record of refusing it: defaulting to `['r']` 'keeps the demand's additive framing and keeps the blind spot, which means the first partitioned money table anybody creates is unprotected and passing'",
  },
  {
    n: 2,
    mustKill: 'spec',
    what: "the relation kind pinned back to the literal in the query",
    file: F.probe,
    from: '     WHERE n.nspname = ? AND c.relkind = ANY(?) AND c.relname = ANY(?)`',
    to: "     WHERE n.nspname = ? AND c.relkind = 'r' AND c.relname = ANY(?)`",
    why: "ISO-07's guard field is explicit that this is the mutant the constant cannot stop: 'a named constant with a host override does not stop anybody writing `relkind = \\'r\\'` into the query a second time'. Here the constant still reads `['r', 'p']` and the query ignores it, which is the drift in its purest form",
  },
  {
    n: 3,
    mustKill: 'spec',
    what: 'the host override ignored, the constant always used',
    file: F.probe,
    from: '  const catalog = await connection.rawQuery(CATALOG_SQL, [',
    to: '  relkinds = PROBED_RELKINDS\n  const catalog = await connection.rawQuery(CATALOG_SQL, [',
    why: "the override `06-isolation.md` section 7's decision 4 says 'exists for the case where somebody has a reason'. A parameter nothing reads is the R4 shape this bundle is named after: resolved, validated, documented and read by nobody",
  },

  // ---- Totality, which is the invariant's statement ---------------------------------------------
  {
    n: 4,
    mustKill: 'tsc',
    what: 'the not-found arm deleted, so an absent row reaches the verdict',
    file: F.probe,
    from: "      if (row === undefined) return { kind: 'not-found' }\n",
    to: '',
    why: "ISO-07's statement is that `verdictFor` is 'a total function that answers `{ kind: \\'not-found\\' }` by construction'. With the arm gone the map's `undefined` reaches `verdictOf`, whose parameter is not optional, so the compiler refuses it. That is what 'by construction' means here: the absent answer has nowhere to go",
  },
  {
    n: 5,
    mustKill: 'spec',
    what: 'a relation that was never asked about answered as protected',
    file: F.probe,
    from: "      if (row === undefined) return { kind: 'not-found' }",
    to: "      if (row === undefined) return { kind: 'protected', row: rows[0]! }",
    why: 'the carried behaviour with the sign flipped: an unexamined relation reported as protected, which is what reading an empty result as a pass amounted to. A probe handed the wrong schema would report every relation protected',
  },
  {
    n: 6,
    mustKill: 'spec',
    what: 'not-found treated as a pass by the assertion',
    file: F.probe,
    from: "      case 'not-found':\n        throw new IsolationConfigException(",
    to: "      case 'not-found':\n        break\n        throw new IsolationConfigException(",
    why: "ISO-07's fail posture: 'a relation that was declared and cannot be found is either a typo or a relation kind the probe does not cover, and both are reasons to stop'. This is the exact state the carried probe shipped, since an absent row was an absent array element",
  },
  {
    n: 7,
    mustKill: 'tsc',
    what: 'the rows exposed on the report again, so a collection is back at the call site',
    file: F.probe,
    from: '  return {\n    verdictFor(relation: ProtectedRelation): RlsVerdict {',
    to: '  return {\n    rows,\n    heldRoles,\n    verdictFor(relation: ProtectedRelation): RlsVerdict {',
    why: "ISO-07's inexpressibility field: 'there is no result collection at the call site: the report exposes a total function and the array it was built from is not reachable'. THE ORACLE NAMED HERE IS A CORRECTION this campaign's first run made: `spec` was declared and `tsc` fired, because an object literal with properties the interface does not declare is an excess-property error, so the one-accessor property is the TYPE's and not a test's. That is stronger than what was expected of it",
  },

  // ---- The closed switch and the discriminated object --------------------------------------------
  {
    n: 8,
    mustKill: 'tsc',
    what: 'a fourth verdict arm added, with the switch untouched',
    file: F.probe,
    from: "export type RlsVerdict =\n  | { readonly kind: 'protected'; readonly row: RlsCatalogRow }",
    to: "export type RlsVerdict =\n  | { readonly kind: 'unreadable'; readonly reason: string }\n  | { readonly kind: 'protected'; readonly row: RlsCatalogRow }",
    why: "ISO-07's mechanism: the verdict 'is consumed through a closed `switch` plus `assertNever`, so a fourth verdict breaks every consumer that has not decided what it means'. THIS MUTANT REPLACES ONE THAT COULD NOT BE KILLED and the replacement is the lesson: the first version removed `assertNever` and left the three arms, which nothing saw, because the backstop only bites when a fourth arm exists. A control's mutant has to put the control in the state it exists for. The complement was measured by hand rather than asserted: with `assertNever` in place this arm is TS2345, 'not assignable to parameter of type never', and with it replaced by a bare `break` the identical arm typechecks CLEAN, which is what names `assertNever` as the control and not the switch",
  },
  {
    n: 9,
    mustKill: 'tsc',
    what: 'the verdict turned back into a string union',
    file: F.probe,
    from: "export type RlsVerdict =\n  | { readonly kind: 'protected'; readonly row: RlsCatalogRow }",
    to: "export type RlsVerdict =\n  | 'protected'\n  | { readonly kind: 'protected'; readonly row: RlsCatalogRow }",
    why: "ISO-07 says `RlsVerdict` is a discriminated object 'never a string union', and names what the object forces: a caller cannot write `verdict === 'protected'`, because an object type and a string literal have no overlap. Admitting the string arm makes that comparison legal again and the spec's `@ts-expect-error` stops erroring",
  },
  {
    n: 10,
    mustKill: 'spec',
    what: 'the protected arm carrying no row, so ISO-09\'s guard loses its subject',
    file: F.probe,
    from: "  return missing.length > 0 ? { kind: 'unprotected', row, missing } : { kind: 'protected', row }",
    to: "  return missing.length > 0 ? { kind: 'unprotected', row, missing } : { kind: 'protected', row: { ...row, policyQuals: [] } }",
    why: "the `protected` arm carries the row because ISO-09's catalog guard asks a SECOND question off it, whether each policy reads the setting this plane declares, and that question is live precisely when the relation is otherwise protected. A row with the qualifiers emptied makes the guard refuse every host instead",
  },

  // ---- The six facts, now the verdict's --------------------------------------------------------
  {
    n: 11,
    mustKill: 'spec',
    what: 'the verdict reporting protected whenever a row exists',
    file: F.probe,
    from: "  return missing.length > 0 ? { kind: 'unprotected', row, missing } : { kind: 'protected', row }",
    to: "  return { kind: 'protected', row }",
    why: 'the move ISO-07 made is where a decision gets lost: the six facts were the assertion\'s while the probe returned rows, and a verdict that ignores them reports every relation the catalog knows about as protected',
  },
  {
    n: 12,
    mustKill: 'spec',
    what: 'the missing list truncated to its first reason',
    file: F.probe,
    from: "  return missing.length > 0 ? { kind: 'unprotected', row, missing } : { kind: 'protected', row }",
    to: "  return missing.length > 0 ? { kind: 'unprotected', row, missing: missing.slice(0, 1) } : { kind: 'protected', row }",
    why: 'a refusal that names one of three faults costs an operator three deploys to find out, and the four facts were written to be reported together for that reason',
  },

  // ---- The caller ------------------------------------------------------------------------------
  {
    n: 13,
    mustKill: 'spec',
    what: "the report built over the wrong relation names, so every verdict is not-found",
    file: F.verify,
    from: '        group.rows.map((relation) => relation.relation),',
    to: '        [],',
    why: "ISO-07's own words on what stays a runtime property: 'a probe handed the wrong schema answers `not-found` for everything, which is why ISO-06's null mutant asserts a positive verdict and not only a failure'. This is that mutant from the other side, and it is why not-found had to be a failure",
  },
  {
    n: 14,
    mustKill: 'spec',
    what: 'an undefined verdict returned through a cast',
    file: F.probe,
    from: "      if (row === undefined) return { kind: 'not-found' }",
    to: '      if (row === undefined) return undefined as never',
    why: "the same hole as M4 written so the compiler cannot refuse it, and it is here because M4's oracle would otherwise be read as covering both. A cast asserts a shape and checks nothing, so `as never` defeats the totality the type gives: ISO-02's campaign recorded the same lesson about a narrowing written through a cast, which 'the narrowing neither refutes nor says it refutes'. What sees this one is the spec that reads the not-found answer back",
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
  for (const name of ['check-rls-catalog-projection.mjs', 'check-rls-probe-choke.mjs']) {
    const scan = join('scripts', name)
    const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
    if (suite.status !== 0) return { killed: true, detail: `${name} --self-test failed` }
    const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
    if (real.status !== 0) return { killed: true, detail: `${name} went red` }
  }
  return { killed: false, detail: 'both gates are green' }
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
 * because a changed literal is invisible to `tsc`.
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
console.log(`ISO-07 campaign: ${selected.length} mutant(s), three oracles\n`)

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
