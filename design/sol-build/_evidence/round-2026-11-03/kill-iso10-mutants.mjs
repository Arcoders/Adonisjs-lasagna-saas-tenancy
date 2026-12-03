#!/usr/bin/env node
/**
 * The mutant campaign for ISO-10, with THREE oracles and a verdict naming which one killed each
 * mutant.
 *
 * IT IS THE ISO-14 CAMPAIGN'S RUNNER WITH A DIFFERENT CORPUS, so the lessons already paid for are
 * inherited: each mutant declares its oracle; every mutant is shown to all three always; the spec
 * oracle reads the runner's own tally and never the surviving error blocks; `--dry-run` exists
 * because this runner is top level and importing the module RUNS it; a mutant killed by an oracle
 * other than the one it declares is a FINDING; and a spec tally of exactly `floor + 1` is re-run,
 * because the suite is intermittently 6 rather than 5 and a false kill reports a control as
 * witnessed when nothing watched it.
 *
 * A MUTANT CAN BE WITHDRAWN, ADDED 2026-11-05, AND THE STATE IS HELD IN BOTH DIRECTIONS. A mutant
 * declaring `withdrawn: '<reason>'` is never planted and never counted as a finding, because the
 * repair of finding 3 took M11's subject away: the shared-plane stub stopped declaring a policy at
 * all, so the defect that mutant wrote is no longer representable in that file. That is the outcome
 * an invariant wants, and until this state existed the format had no word for it. The two exits
 * without it were both dishonest. Re-pointing such a mutant at the code the fact moved to duplicates
 * whichever mutant already measures it there, and re-pointing it at the correct literal leaves a
 * mutant that kills nothing while the dry run reports the campaign healthy, which is the single
 * outcome a campaign must never be able to report. Writing no state at all loses the record that the
 * defect became unwritable, and the next person to move a subject faces the same two bad choices.
 *
 * WHAT STOPS IT BEING AN ESCAPE HATCH is the other direction, enforced by `--dry-run`: a withdrawn
 * mutant whose target text is PRESENT in the tree is red, reported as `RESURRECTED`. The claim a
 * withdrawal makes is a fact about the tree, so it is falsifiable by a run, which is the difference
 * between this and a comment. Without that half, any mutant whose target somebody moved could be
 * marked withdrawn rather than re-pointed and the dry run would go green over a campaign that had
 * stopped measuring, which is the R6 shape this repository is named after wearing a reason as a
 * disguise. The reason also prints on every run of the campaign, so it is read rather than archived.
 *
 * THE THREE ORACLES, AND FOR THIS INVARIANT THE INTERESTING ONE IS THE GATE'S OWN SELF-TEST.
 *   self-test  `scripts/check-no-hardcoded-backoffice.mjs --self-test` and then the gate over the
 *              real package. ISO-10's subject is arithmetic over a manifest, so most of what can go
 *              wrong is a term of that arithmetic quietly going missing, and the only thing that can
 *              see it is a suite that builds a package and asks.
 *   spec       `npm test` in packages/sol, which holds the two shipped RLS stubs: that neither
 *              carries a setting of its own, and that every sol import they make names a symbol an
 *              entry's golden publishes.
 *   tsc        `npm run typecheck`. ISO-10 has almost no compile-time half, which this campaign says
 *              out loud rather than planting a mutant and calling `tsc` its oracle: the templates
 *              are not compiled by anything in this repository, which is weak place 4 in the gate's
 *              own header, and the gate is a `.mjs` scan.
 *
 * WHAT NO ORACLE HERE CAN SEE. That a host which renamed its shared schema now gets its policies,
 * its append-only functions and its three triggers in the right place needs a real PostgreSQL and a
 * real `node ace configure` followed by `migration:run`, and this repository has neither an
 * integration tier nor a host fixture. So the rendering is held by the gate (no literal survives in
 * the subject), by the spec (the stubs name the published symbols), and by reading; that the engine
 * then puts the objects where the configuration says is owed to the tier that arrives with ISO-13's
 * fault injection, and it is a named gap rather than a covered one.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-03/kill-iso10-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-03/kill-iso10-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  gate: 'scripts/check-no-hardcoded-backoffice.mjs',
  rls: 'packages/sol/stubs/migrations/enable_rls_backoffice_isolation.stub',
  worm: 'packages/sol/stubs/migrations/create_worm_ledger_table.stub',
  tenants: 'packages/sol/stubs/migrations/create_tenants_table.stub',
}

const MUTANTS = [
  // ---- The subject, which is the invariant's statement -----------------------------------------
  {
    n: 1,
    mustKill: 'self-test',
    what: 'the subject taken from `files` alone, which is what an earlier version of the block said',
    file: F.gate,
    from: '  const compiled = []\n  for (const pattern of include) compiled.push(...expandInclude(dir, pattern))',
    to: '  const compiled = []',
    why: "ISO-10 names this one itself: 'Taking the subject from `files` alone, as an earlier version of this block said, loses every source the current guard covers, and in a job that runs `npm run check` before `npm run build` it can resolve to the stubs alone.' Rule 4 is the half that sees it, and the reason that rule is about COVERAGE rather than non-emptiness is that the surviving half is still non-empty and still green",
  },
  {
    n: 2,
    mustKill: 'self-test',
    what: 'the shipped half dropped, so no template is ever read',
    file: F.gate,
    from: '  const shipped = []\n  for (const entry of files) shipped.push(...walkEntry(dir, entry))',
    to: '  const shipped = []',
    why: 'the other direction of the same arithmetic, and the one the carried guard was in: `rel.includes(\'/stubs/\')` exempted every template, so the file ISO-10 names by line went through. Here the exemption is gone and the term is missing instead, which looks different in the source and is identical at the exit code',
  },
  {
    n: 3,
    mustKill: 'self-test',
    what: 'the outDir subtraction removed',
    file: F.gate,
    from: '  const underOut = (rel) => rel === outDir.rel || rel.startsWith(`${outDir.rel}/`)',
    to: '  const underOut = () => false',
    why: "ISO-10's third planted mutant, and the subtraction is 'not tidiness' in the block's own words: `files` resolves to build output as well as stubs, so without it every source that legitimately carries the literal appears twice, once at its source path and once at its compiled twin, the scan goes red on a file nobody wrote on any run that follows a build, and the cheap repair is an exclusion on the build directory, which is a substring test on a path, which is the exact defect this invariant spends its altitude on",
  },
  {
    n: 4,
    mustKill: 'self-test',
    what: 'a missing outDir treated as nothing to subtract rather than as a refusal',
    file: F.gate,
    from: '  return {\n    error:\n      `${dir} declares no \\`outDir\\` in tsconfig.build.json or tsconfig.json, or in anything they `',
    to: '  return { rel: "\\u0000none" }\n  return {\n    error:\n      `${dir} declares no \\`outDir\\` in tsconfig.build.json or tsconfig.json, or in anything they `',
    why: 'the R6 shape inside the reader that exists to prevent it. "There is nothing to subtract" and "I could not find out what to subtract" are two states, and folding the second into the first means a package whose build config stops declaring `outDir` is scanned over its own build output with every gate green until somebody runs a build and reads a violation in a file nobody wrote',
  },

  // ---- The patterns, which are over the uses the configuration owns ------------------------------
  {
    n: 5,
    mustKill: 'self-test',
    what: 'the schema pattern dropped, so a bare `const SCHEMA` literal is admitted',
    file: F.gate,
    from: "    re: /\\b(?:schema|schemaname|schema_name)\\s*[:=]\\s*['\"]backoffice['\"]|\\.withSchema\\(\\s*['\"]backoffice['\"]\\s*\\)|\"backoffice\"\\.\"?[a-z_]{2,}/i,",
    to: "    re: /\\u0000never/,",
    why: "the pattern that catches the exact line ISO-10 cites, `enable_rls_backoffice_isolation.stub:33`. The carried guard had no rule of this shape at all: its two patterns were a qualified reference in raw SQL and a connection wiring, so even with the stubs IN the subject that file would have passed, which is why the pattern set and the subject are two separate halves of this invariant",
  },
  {
    n: 6,
    mustKill: 'self-test',
    what: 'the word boundary dropped from the schema pattern, so supplying the config reads as baking it',
    file: F.gate,
    from: "    re: /\\b(?:schema|schemaname|schema_name)\\s*[:=]\\s*['\"]backoffice['\"]",
    to: "    re: /(?:schema|schemaname|schema_name)\\s*[:=]\\s*['\"]backoffice['\"]",
    why: "the mutant of the discrimination this whole rule set rests on, and it was ALIVE on its first run, which is this campaign's own finding. Without the boundary, `backofficeSchemaName: 'backoffice'` should match, and that line appears in the host's own config template and in six test fixtures, every one of them SUPPLYING the configuration rather than bypassing it: seven false positives, which is how a guard gets an exclusion list and then gets silenced. Nothing fired, because what admitted those seven was CASE and not the boundary. The alternatives were `schema|schemaName|SCHEMA|schema_name` and the substring in the real sites is `SchemaName`, which matches none of them, so the gate's own header was describing a mechanism the pattern did not have and this mutant is what refuted it. The repair is the pattern, not the mutant: it carries `i` now, which makes the boundary the real discriminator and incidentally covers `const Schema = 'backoffice'` and `SchemaName: 'backoffice'`, two spellings it had been missing in silence",
  },
  {
    n: 7,
    mustKill: 'self-test',
    what: 'the lookbehind dropped from the raw-SQL pattern, so a property access reads as a relation',
    file: F.gate,
    from: "    re: /(?<![.\\w$])backoffice\\.(?!(?:js|ts|mjs|cjs|json|d\\.ts)\\b)(?!table\\s*\\()[a-z_]{2,}/,",
    to: "    re: /\bbackoffice\\.(?!(?:js|ts|mjs|cjs|json|d\\.ts)\\b)(?!table\\s*\\()[a-z_]{2,}/,",
    why: "the carried pattern restored, and it is the one change this scan could not inherit. `backoffice` is a KEY of ISO-09's `PLANE_ROW_SCOPE` as well as a schema, so `PLANE_ROW_SCOPE.backoffice.guc` matches `\\b` exactly as a qualified relation does; on the first real run that was four false positives, in `rls.ts`, `row_scope.ts` and two specs. This mutant is the measurement, because without it the paragraph claiming the lookbehind is load-bearing is a claim",
  },
  {
    n: 15,
    mustKill: 'self-test',
    what: "ISO-12's member lookahead dropped, so the published choke's own call reads as a relation",
    file: F.gate,
    from: "    re: /(?<![.\\w$])backoffice\\.(?!(?:js|ts|mjs|cjs|json|d\\.ts)\\b)(?!table\\s*\\()[a-z_]{2,}/,",
    to: "    re: /(?<![.\\w$])backoffice\\.(?!(?:js|ts|mjs|cjs|json|d\\.ts)\\b)[a-z_]{2,}/,",
    why: "ISO-12 publishes its choke as a namespace object named `backoffice`, so every correct caller writes `backoffice.table(trx, name)` and that is textually what the raw-SQL pattern forbids. The lookbehind cannot reach it, because a namespace object at the start of an expression is preceded by no dot. Without this mutant the paragraph claiming the member lookahead is what admits the choke is a claim; with it, the discrimination case that admits such a call goes red. Its NARROWNESS is held by the sibling case in the same table, a qualified FUNCTION call, which must stay flagged: excluding every member followed by `(` was tried and refused, because it blinds the pattern to the 14 references per file ISO-10 had just repaired in the two WORM stubs",
  },
  {
    n: 8,
    mustKill: 'self-test',
    what: 'comment lines scanned as code, so prose naming the schema is a violation',
    file: F.gate,
    from: "    if (isComment(lines[i])) continue",
    to: "    if (false) continue",
    why: "the complement of M7 and the second half of the same lesson. The docblocks of both RLS stubs tell an operator which setting and which schema to look for, which is what documentation is for, and a rule that pushed that prose from one side of the file to the other to stay green would be the fourth finding of the ISO-08 round repeating: a rule that moves prose is a name taboo and not a control",
  },

  // ---- The exclusion table, which is the only list ISO-10 permits --------------------------------
  {
    n: 9,
    mustKill: 'self-test',
    what: 'the exclusion ratchet held in one direction only, so a stale (file, pattern) pair survives',
    file: F.gate,
    from: '      if (excused.get(rel)?.has(id)) continue',
    to: '      if (true) continue',
    why: 'the ratchet removed. Every ledger in this repository is held in both directions for the reason the carry measured once: a list that only grows is a list nobody prunes, and an entry whose file no longer carries the literal is an excuse standing over nothing, which is the state the next file that moves into that path inherits silently. RE-POINTED 2026-12-01, when the table went from file-keyed to (file, pattern)-keyed: the loop this mutant named is gone, and the ratchet it removes now lives one level in, on the pair rather than on the file. It is re-pointed rather than withdrawn because the property it measures is unchanged and is if anything stronger, since a file-keyed ratchet could not see an entry declaring two patterns where only one still fires',
  },
  {
    n: 10,
    mustKill: 'self-test',
    what: 'an exclusion admitted with no reason, which is a path exemption again',
    file: F.gate,
    from: "  [\n    'src/models/backoffice_base_model.ts',",
    to: "  [\n    'stubs/',\n    'no reason given',\n  ],\n  [\n    'src/models/backoffice_base_model.ts',",
    why: "the carried defect written in the new shape: a directory back in the exclusion table. It must not be admitted, and what refuses it is rule 6's other direction rather than a check on the string: `stubs/` is not a path the subject contains, so the entry is reported as this scan excusing a file it never reads. That is the same refusal a moved file gets, which is the right answer for both",
  },

  // ---- The rendering, which is the half the specs hold ------------------------------------------
  {
    n: 11,
    mustKill: 'spec',
    what: 'the shared plane stub spelling its own setting again',
    file: F.rls,
    from: 'const GUC = DEFAULT_BACKOFFICE_RLS_GUC',
    to: "const GUC = 'app.backoffice_tenant_id'",
    withdrawn:
      "the repair of finding 3 on 2026-11-05 took this mutant's subject away, which is a stronger " +
      'state than killing it. The shared-plane stub no longer declares a policy at all: it calls ' +
      '`renderRegisteredRelationPolicies()` and the setting is read from `PLANE_ROW_SCOPE` inside ' +
      'the renderer, so there is no `const GUC` in that file for a second spelling to be written ' +
      'into. The defect is not representable here rather than merely detected. The property it ' +
      'measured did not go unmeasured: M24 of `round-2026-11-02/kill-iso08-mutants.mjs` was ' +
      're-pointed to the renderer in the same commit and writes the wrong literal where the fact ' +
      'now lives. Re-pointing THIS mutant to the renderer as well would have been a duplicate of ' +
      'M24, and re-pointing it to the correct literal would have been a mutant that kills nothing ' +
      'while the dry run went green, which is the one outcome a campaign must not be able to report',
    why: "the second spelling of one fact put back, which is what ISO-10's second half deletes: 'The stub that creates the policy renders the name from the same record under ISO-10 rather than repeating it, so the three places core can disagree about `app.backoffice_tenant_id` become one place that cannot.' With the literal present, a rename in `PLANE_ROW_SCOPE` leaves the applied policy reading the old name while the setter sets the new one, and every read on that plane returns zero rows, fail-closed and silent",
  },
  {
    n: 12,
    mustKill: 'spec',
    what: 'a stub importing a name no entry publishes',
    file: F.rls,
    from: '  renderRegisteredRelationPolicies,\n  dropRegisteredRelationPolicies,',
    to: '  renderRegisteredRelationPoliciess,\n  dropRegisteredRelationPolicies,',
    why: 'weak place 4 of the gate made concrete: nothing in this repository COMPILES a stub, so a typo in a published name typechecks nowhere and ships, and the host finds out when their migration fails to import. The spec holding each import against the committed goldens is the cheapest real control at this tier, and ISO-10 is what made it reachable, because rendering the literals out is what gave these templates sol imports at all. RE-POINTED 2026-11-05, same property and same oracle: the repair of finding 3 replaced this stub\'s `DEFAULT_BACKOFFICE_RLS_GUC` import with the two renderer functions, so the name a typo has to break is now one of those. The mutation edits the IMPORT and leaves the call site spelt correctly, which is deliberate, because an import of a name no entry publishes is exactly the state the spec reads and a host meets as a module resolution failure on their first migration. RE-POINTED AGAIN 2026-11-06, same property and same oracle, and the gate is what required it: finding 11\'s repair added `registeredRelationPolicyCoverage` to this import, so the single-line form the anchor matched became a multi-line one and the dry run reported the target absent. The anchor is now the two indented lines, which is a narrower match than the old one and therefore a target that moves again the next time this list grows; that is the trade and the campaign gate is what notices',
  },
  {
    n: 13,
    mustKill: 'self-test',
    what: 'the WORM trigger DDL naming the schema outright again',
    file: F.worm,
    from: 'await db.rawQuery(\\`\n        CREATE OR REPLACE FUNCTION \\${schema}.',
    to: 'await db.rawQuery(\\`\n        CREATE OR REPLACE FUNCTION backoffice.',
    why: "the defect this scan FOUND rather than the one it was written for, put back in one of the two files it was found in. On a host that renamed its shared schema the append-only function guarding the WORM ledger is created somewhere nothing reads, or the statement fails, in the template whose entire purpose is that evidence cannot be rewritten. Nothing in the frozen tree could see it, because the carried guard exempted `/stubs/` wholesale",
    withdrawn:
      "WRM-05's trigger generator took this mutant's subject out of the stub on 2026-12-03, which is M11's state arriving for a second mutant in this campaign. The stub writes no DDL at all now: it calls `renderImmutabilityTriggers`, which `audit/unpublished/immutability_trigger_ddl.ts` implements with the schema as a PARAMETER, so the `${schema}.` this mutant flipped to a literal is not in that file for a literal to replace. The move was itself a repair rather than a tidy-up, because neither chain-table stub ever emitted the `ENABLE ALWAYS` WRM-05's extension of 2026-09-17 requires, and writing the DDL twice by hand is what let that be wrong in both for the life of the package. " +
      "AND THE WITHDRAWAL COSTS SOMETHING THAT A RE-POINT WOULD NOT, which is why it is written here rather than left to be inferred. This mutant's `mustKill` was the GATE's own self-test, and in the renderer the gate is EXCUSED for `raw-qualify` by a declared row, on the same footing and for the same reason as `audit_append.ts`'s: a module that renders DDL a migration runs cannot reach the choke, because the stub executes before any boot and has no configuration to read. So a hardcoded schema written in the renderer is caught by this gate by NOTHING, which was verified by planting it rather than assumed. What the property survives on is weaker and is named: `immutability_trigger_harden.spec.ts` renders the install once for a schema called `backoffice` and once for one called `renamed_plane` and asserts every statement carries the name it was given and never the other, and mutant 4 of WRM-05's own campaign is that assertion going red. A spec over one module is less than a scan over a package. " +
      "RE-POINTING WAS CONSIDERED AND IS WORSE, for M11's reason one step along: pointed at the renderer this mutant would be the same text edit as WRM-05's mutant 4 with an oracle that does not fire, since the gate is excused there, and a mutant whose oracle cannot fire while the dry run reports the campaign healthy is the single outcome a campaign must never be able to report. The repair that would make a re-point honest is narrowing the `raw-qualify` pattern to a QUOTED first argument, which would let three excuse rows leave this gate instead of one more joining it; that is a change to a pattern four modules depend on and it is named here rather than made in passing.",
  },
  {
    n: 14,
    mustKill: 'self-test',
    what: 'the tenants registry created in a hardcoded schema again',
    file: F.tenants,
    from: 'this.schema.withSchema(schema).createTable(this.tableName, (table) => {',
    to: "this.schema.withSchema('backoffice').createTable(this.tableName, (table) => {",
    why: 'the same defect in the table the whole package pivots on: `tenant:create`, `request.tenant()` and every command resolve tenants through this registry, so on a renamed-schema host the migration creates it where nothing will look for it. `.withSchema(` as a spelling is also one of the two patterns ISO-12 adds to this scan, so this mutant is the first half of that extension arriving early',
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
 * worth paying a second run for. The measurement is in the ISO-14 campaign's header.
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

/**
 * The gate oracle: its own suite AND the gate over the real package.
 *
 * Both, because they fail for different reasons. A mutant of a RULE turns the self-test red while
 * the real package may stay green, and a mutant of a shipped TEMPLATE leaves the self-test green
 * while the real run finds the literal. A campaign that ran only one of the two would have called
 * half of this corpus alive.
 */
function runSelfTests() {
  const scan = join('scripts', 'check-no-hardcoded-backoffice.mjs')
  const suite = spawnSync(process.execPath, [scan, '--self-test'], { cwd: ROOT, encoding: 'utf8' })
  if (suite.status !== 0) return { killed: true, detail: 'its own --self-test failed' }
  const real = spawnSync(process.execPath, [scan], { cwd: ROOT, encoding: 'utf8' })
  if (real.status !== 0) return { killed: true, detail: 'it went red over the real package' }
  return { killed: false, detail: 'the gate is green both ways' }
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

if (process.argv.includes('--dry-run')) {
  let missing = 0
  let resurrected = 0
  let withdrawn = 0
  for (const mutant of selected) {
    const edits = [{ file: mutant.file, from: mutant.from }, ...(mutant.extra ?? [])]

    // A WITHDRAWN MUTANT IS HELD IN THE OTHER DIRECTION, which is the whole reason this state is
    // worth having rather than a comment. The claim a withdrawal makes is that the defect is no
    // longer WRITABLE at this target, so the target text must be absent; if it is back, the
    // withdrawal is a false statement about the tree and the mutant has to measure again. Without
    // this half the state would be an escape hatch: any mutant whose target somebody moved could be
    // marked withdrawn instead of re-pointed, and the dry run would go green over a campaign that
    // had quietly stopped measuring, which is the exact failure the dry run exists to refuse.
    if (mutant.withdrawn) {
      withdrawn += 1
      const present = edits.filter((edit) => read(edit.file).includes(edit.from))
      if (present.length === 0) {
        console.log(`WITHDRAWN  M${mutant.n}  ${mutant.what}\n  ${mutant.withdrawn}`)
      } else {
        for (const edit of present) {
          console.log(
            `RESURRECTED  M${mutant.n}  ${edit.file}  ${JSON.stringify(edit.from.slice(0, 70))}`
          )
        }
        resurrected += 1
      }
      continue
    }

    for (const edit of edits) {
      if (!read(edit.file).includes(edit.from)) {
        console.log(`MISSING  M${mutant.n}  ${edit.file}  ${JSON.stringify(edit.from.slice(0, 70))}`)
        missing += 1
      }
    }
  }
  const live = selected.length - withdrawn
  const tally = withdrawn === 0 ? '' : ` and ${withdrawn} withdrawn with a reason`
  if (missing === 0 && resurrected === 0) {
    console.log(`dry run: all ${live} live mutant(s) still name code that is there${tally}`)
  } else {
    if (missing > 0) {
      console.log(
        `dry run: ${missing} target(s) absent, so the campaign has stopped measuring what it names`
      )
    }
    if (resurrected > 0) {
      console.log(
        `dry run: ${resurrected} withdrawn mutant(s) name code that is BACK, so the withdrawal is ` +
          `no longer true and the defect is writable again: re-point the mutant or delete the ` +
          `withdrawal, because a withdrawn mutant is never run and this one now measures nothing`
      )
    }
  }
  process.exit(missing === 0 && resurrected === 0 ? 0 : 1)
}

const results = []
console.log(`ISO-10 campaign: ${selected.length} mutant(s), three oracles\n`)

for (const mutant of selected) {
  // A WITHDRAWN MUTANT IS NOT PLANTED. Planting it would mean editing the tree to put back text the
  // withdrawal says is gone, and the three oracles would then be judging a file this campaign had
  // just rewritten rather than the one that ships. The dry run is what holds the claim honest.
  if (mutant.withdrawn) {
    results.push({ ...mutant, verdict: 'withdrawn' })
    console.log(`  M${mutant.n}  ${'withdrawn'.padEnd(44)} ${mutant.what}`)
    continue
  }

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
const gone = results.filter((r) => r.verdict === 'withdrawn')

console.log(
  `\n${results.length} mutant(s): ${results.filter((r) => r.verdict === 'killed').length} killed by the named oracle, ${alive.length} alive, ${wrong.length} mis-attributed, ${stale.length} no longer applicable, ${gone.length} withdrawn`
)
for (const r of [...alive, ...wrong, ...stale]) {
  console.log(`\nFINDING  M${r.n}  ${r.verdict}\n  ${r.what}\n  why it matters: ${r.why}`)
}
// A WITHDRAWAL IS PRINTED ON EVERY RUN AND IS NOT A FINDING. It is printed because the one thing
// that keeps this state from becoming a place to hide a broken mutant is that a reader sees the
// reason every time the campaign is asked anything, and the dry run refuses it if it stops being
// true. It is not a finding because the subject going away is the outcome an invariant wants.
for (const r of gone) {
  console.log(`\nWITHDRAWN  M${r.n}\n  ${r.what}\n  why it was withdrawn: ${r.withdrawn}`)
}
process.exit(alive.length + wrong.length + stale.length === 0 ? 0 : 1)
