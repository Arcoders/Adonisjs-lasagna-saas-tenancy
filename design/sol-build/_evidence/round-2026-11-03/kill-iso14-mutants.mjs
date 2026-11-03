#!/usr/bin/env node
/**
 * The mutant campaign for ISO-14, with THREE oracles and a verdict naming which one killed each
 * mutant.
 *
 * IT IS THE ISO-07 CAMPAIGN'S RUNNER WITH A DIFFERENT CORPUS, so the five lessons already paid for
 * are inherited rather than re-learned: each mutant declares its oracle; every mutant is shown to
 * all three oracles always; the spec oracle reads the runner's own tally and never the surviving
 * error blocks; `--dry-run` exists because this runner is top level and importing the module RUNS
 * it; and a mutant killed by an oracle other than the one it declares is a FINDING and not a pass.
 *
 * THE THREE ORACLES
 *   tsc        `npm run typecheck` in packages/sol. ISO-14's first construct is a `Record` over the
 *              closed vocabulary, so a meaning with no column shape fails `satisfies` in the same
 *              build, and the declaration a relation carries cannot be a string the array lacks.
 *   spec       `npm test` in packages/sol. The comparison itself is behaviour: both directions of
 *              the disagreement, the absent column as its own reason, and the derivation reading
 *              each model's own meaning.
 *   self-test  `scripts/check-rls-catalog-projection.mjs` and `check-rls-probe-choke.mjs`, for the
 *              shape of the declaration the comparison reads its two fields from.
 *
 * WHAT NO ORACLE HERE CAN SEE, and ISO-14's guard field names it rather than this file implying
 * otherwise: that the ENGINE enforces each meaning per command. The five policy mutants the
 * cross-tenant review observed, a `shared-default` written as one `FOR ALL` policy [M5], its insert
 * check admitting null [M13], its update check admitting null [M14], the unattributed insert policy
 * removed [M6] and the relation's own grant dropped from the write check [M15], are all engine
 * facts, and the renderer that emits those policies is ISO-13's and is not in this tree yet. The
 * tier that would hold them is `nullable_tenant_column.spec.ts` in the fault-injection suite, which
 * this repository has no harness for. So this campaign covers the DECLARATION half of ISO-14, which
 * is what landed, and the policy half is owed with the renderer.
 *
 * THE SPEC FLOOR IS FIVE AND A SIXTH FAILURE IS SOMETIMES A FLAKE, which was measured on
 * 2026-11-03 before this campaign was written and is the one way this runner differs from its
 * parent. Sixteen full runs of the suite at `04a4568` answered 5 fourteen times and 6 twice, with
 * every spec file passing in isolation and eight runs of a failure-title probe never catching it;
 * the five printed blocks are always `isolation_provider_wiring.spec.ts`, which has six tests of
 * which one passes, so the rare sixth is that file's own passing test losing a race under load.
 * A campaign that reads `failed > 5` as a kill therefore has a false-kill rate of about one in
 * eight per mutant, and a false kill is worse than a false life: it reports a control as witnessed
 * when nothing watched it. So a tally of exactly `floor + 1` is RE-RUN once and the second answer
 * is the one that counts, which costs one extra suite run on the rare mutant that lands there and
 * nothing otherwise.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-03/kill-iso14-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-03/kill-iso14-mutants.mjs --dry-run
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
  derive: 'packages/sol/src/isolation/unpublished/derive_protected_relations.ts',
  relation: 'packages/sol/src/isolation/protected_relation.ts',
}

const MUTANTS = [
  // ---- The comparison, which is the invariant's statement ---------------------------------------
  {
    n: 1,
    mustKill: 'spec',
    what: 'the comparison made one-directional, so only a nullable column can disagree',
    file: F.probe,
    from: '  } else if (row.scopeColumnNotNull !== declared.notNull) {',
    to: '  } else if (declared.notNull && !row.scopeColumnNotNull) {',
    why: "the half a reader would write by habit, and the half ISO-14's statement spends a clause on: 'a nullable meaning over a `NOT NULL` column refuses the boot naming the relation'. Under this mutant a relation declared `unattributed` whose column is NOT NULL boots clean, so the platform ingest it was declared for raises on every insert while the model, the renderer and the policies all go on describing a row that cannot exist",
  },
  {
    n: 2,
    mustKill: 'spec',
    what: 'the carried unconditional requirement restored, ignoring the declaration',
    file: F.probe,
    from: '  const declared = TENANT_NULL_COLUMN_SHAPE[relation.tenantNull]',
    to: "  const declared = TENANT_NULL_COLUMN_SHAPE['not-null']",
    why: 'the state this tree was in before ISO-14: every per-tenant relation required a NOT NULL tenant column whatever it declared, so the two nullable meanings were unreachable and `AUDIT-2026-09-14.md` finding 18\'s two Conto relations had no legal posture at all. It is the mutant that asks whether the declaration is READ or merely stored',
  },
  {
    n: 3,
    mustKill: 'spec',
    what: 'the absent column folded back into the nullable one',
    file: F.probe,
    from: '  if (!row.scopeColumnPresent) {',
    to: '  if (false) {',
    why: "the hole ISO-14 would have opened on its own, and the reason ISO-08's declaration needed an eighth field first. `bool_or` over an absent column is NULL, which `decodeBool` reads as false, so without this branch a relation that does not carry its tenant column AT ALL answers `scopeColumnNotNull: false`, which under two of the three meanings is the CORRECT shape: the comparison that exists to hold a declaration against the catalog would admit it. That is `01-diagnosis.md`'s R6 with a new consequence, since one of the two states is a deployment somebody has to fix and the other is a design",
  },
  {
    n: 4,
    mustKill: 'tsc',
    what: 'the eighth field deleted from the declaration',
    file: F.probe,
    from: `  scopeColumnPresent: column(
    \`EXISTS (SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = c.oid AND a.attname = w.scope_column
              AND a.attnum > 0 AND NOT a.attisdropped)\`,
    decodeBool
  ),`,
    to: '',
    why: "ISO-08's one-directional derivation read from the other end: `RlsCatalogRow` is a mapped type over the declaration, so removing the entry removes the member, and the verdict's read of it stops compiling. The field cannot be present in the row type and absent from the SQL, which is the property ISO-08's mechanism claims and this is the mutant that asks for it",
  },

  // ---- The record, which is what makes the comparison total -------------------------------------
  {
    n: 5,
    mustKill: 'tsc',
    what: 'a meaning removed from the column-shape record while the vocabulary keeps it',
    file: F.probe,
    from: `  'shared-default': {
    notNull: false,
    means: 'that a null row is a default every tenant reads and no tenant changes',
  },
`,
    to: '',
    why: "ISO-14's first construct: 'the policy renderer is a `Record` over the array, so a fourth meaning does not compile until it renders', applied here to the boot comparison. This is that mutant from the other side, a vocabulary member with no entry, and it is the shape ISO-07's campaign measured being the RIGHT one to plant: a backstop against a missing arm cannot be observed while every arm is present, so the mutant has to create the absence",
  },
  {
    n: 6,
    mustKill: 'tsc',
    what: 'the record widened to Partial AND a meaning removed, which is the quick repair of M5',
    file: F.probe,
    from: `} as const satisfies Record<
  TenantNullMeaning,
  { readonly notNull: boolean; readonly means: string }
>`,
    to: `} as const satisfies Partial<
  Record<TenantNullMeaning, { readonly notNull: boolean; readonly means: string }>
>`,
    extra: [
      {
        file: F.probe,
        from: `  'shared-default': {
    notNull: false,
    means: 'that a null row is a default every tenant reads and no tenant changes',
  },
`,
        to: '',
      },
    ],
    why: "the repair a reader reaches for when M5 turns their build red: widen the constraint instead of answering the new meaning. It is COMPOUND, and that is this campaign's own finding rather than a choice. Written as the `Partial` alone it was ALIVE on the first run, with nothing firing, and the measurement is worth more than the mutant: `satisfies` CHECKS a value and never widens it, so with all three entries still in the literal the object's own type is unchanged, every indexed read resolves to a concrete entry, and the weaker constraint has no observable consequence at all. That is ISO-07's M8 lesson arriving one invariant later in a new disguise, 'a mutant of a backstop has to put the control in the state it exists for': the state this constraint exists for is a MISSING meaning, so the mutant has to create one. With the entry gone and the constraint widened, the indexed read is what refuses, because indexing an object type by a union whose member it lacks is an error the `Partial` cannot soften",
  },

  // ---- The derivation, which is where the declaration enters --------------------------------------
  {
    n: 7,
    mustKill: 'spec',
    what: 'the shared plane given the tenant plane answer, so no model is read',
    file: F.derive,
    from: "      tenantNull: plane === 'backoffice' ? tenantNullOf(model) : 'not-null',",
    to: "      tenantNull: 'not-null',",
    why: "the `declared ?? 'tenant'` of the old core written one static over, and ISO-01's own campaign measured this exact class surviving: a mutant that read a static raw rather than through its total reader passed every test because the ordinary path had no witness. Here every relation would carry `not-null`, which is right for most models and silently wrong for the one that declared otherwise, and the relation whose column is legitimately nullable would refuse the boot",
  },
  {
    n: 8,
    mustKill: 'spec',
    what: 'the membership test dropped, so any string is a meaning',
    file: F.derive,
    from: "  if (typeof meaning !== 'string' || !TENANT_NULL_MEANINGS.includes(meaning as TenantNullMeaning)) {",
    to: "  if (typeof meaning !== 'string') {",
    why: 'the refusal weakened to the check a reader writes without thinking about where the value goes. A string outside the vocabulary then indexes the column-shape record with a key it does not carry, answers `undefined`, and throws a TypeError several frames from the model that caused it: the operator gets a stack trace instead of the name of their own model and the value it read back',
  },
  {
    n: 9,
    mustKill: 'spec',
    what: 'the undeclared meaning skipped instead of refused',
    file: F.derive,
    from: '    throw new Error(\n      `Model "${model.name ?? \'<anonymous>\'}" declares \\`scope = \'per-tenant\'\\` on the shared plane ` +\n        `and no legal \\`tenantNull\\`, read back as ${JSON.stringify(meaning)}. It is one of ` +',
    to: '    return \'not-null\'\n    throw new Error(\n      `Model "${model.name ?? \'<anonymous>\'}" declares \\`scope = \'per-tenant\'\\` on the shared plane ` +\n        `and no legal \\`tenantNull\\`, read back as ${JSON.stringify(meaning)}. It is one of ` +',
    why: "the choice `relationOf` and `tenantColumnOf` both already refuse, made the other way: sol picking a meaning on the author's behalf. The two wrong choices are a relation nobody can read and a relation every tenant can, and nothing downstream could tell which one the author meant, which is why the refusal names the model rather than defaulting",
  },

  // ---- The derived relation, which is what carries it to three readers ---------------------------
  {
    n: 10,
    mustKill: 'tsc',
    what: 'the declaration made optional on the derived relation',
    file: F.relation,
    from: '  readonly tenantNull: TenantNullMeaning',
    to: '  readonly tenantNull?: TenantNullMeaning',
    why: "the member that carries the declaration to its three readers turned into one a construction site may omit, which under `exactOptionalPropertyTypes` makes the indexed read of the column-shape record possibly-undefined. It is the mutant that asks whether ISO-14's declaration is required of every relation in the set or only of the ones somebody remembered, which is the difference between a derivation and a convention",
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

/** One suite run, reduced to its own tally. See {@link runSpecs} for why it is called twice. */
function specTally() {
  const out = spawnSync('npm', ['test', '--silent'], { cwd: PKG, encoding: 'utf8', shell: true })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  return tally ? Number(tally[3]) : undefined
}

/**
 * The spec oracle, with the one re-run the measured flake buys.
 *
 * A tally of exactly `floor + 1` is the only value the flake can produce, so it is the only value
 * worth paying a second run for. Anything higher is a real kill and anything at or below the floor
 * is a life, and in both cases one run answers.
 */
function runSpecs() {
  const first = specTally()
  if (first === undefined) {
    return { killed: true, detail: 'the runner printed no tally, so the suite did not run' }
  }
  if (first !== SPEC_FAILURE_FLOOR + 1) {
    return {
      killed: first > SPEC_FAILURE_FLOOR,
      detail: `${first} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
    }
  }
  const second = specTally()
  if (second === undefined) {
    return { killed: true, detail: 'the re-run printed no tally, so the suite did not run' }
  }
  return {
    killed: second > SPEC_FAILURE_FLOOR,
    detail: `${first} then ${second} failed against a floor of ${SPEC_FAILURE_FLOOR}, so the re-run decided it`,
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
 * because a changed literal is invisible to `tsc`. It is also the cheap answer to "does this
 * campaign still measure the code it names", which is the question nothing in `npm run check` asks:
 * ISO-07 moved code two campaigns named and left five dead anchors behind it with every gate green.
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
console.log(`ISO-14 campaign: ${selected.length} mutant(s), three oracles\n`)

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
