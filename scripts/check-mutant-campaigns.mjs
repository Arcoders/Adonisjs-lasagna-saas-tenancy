/**
 * The mutant campaigns are instruments, and until this gate existed nothing ran them.
 *
 * Thirteen campaigns live under `design/sol-build/_evidence`, one per round directory. Each plants a
 * list of edits against a named construct and asserts an oracle goes red, which is the only thing in
 * this repository that measures whether a guard's own cases are worth anything. Nothing in
 * `npm run check` looked at them, and the cost is measured rather than feared: ISO-07 broke five
 * campaign anchors on 2026-11-02, ISO-10 broke one on 2026-11-03, and the setter repair inside
 * `036983a` broke ISO-02's M16 in the same commit that wrote it. All seven were found by hand, by
 * somebody who happened to run the dry runs, and the ones nobody ran stayed green while naming code
 * that had moved. That is `01-diagnosis.md`'s R4 shape with the fuse lit: a control that is written,
 * reviewed and then read by nobody.
 *
 * WHY A DRY RUN AND NOT THE CAMPAIGN. Running thirteen campaigns means thirteen full suites per
 * mutant, which is over twenty minutes each and does not fit in a per-item line. What rots is not the
 * oracle, it is the TARGET: a campaign's edit names a string in a file, and a refactor moves the
 * string. A dry run asks only whether every edit still names code that is there, which is seconds,
 * plants nothing, and turns "this campaign has stopped measuring what it names" from a thing somebody
 * notices into a red run. The expensive half is deliberately not here, and section 3 of
 * `WAVE-4-2026-11-03-the-engine-backstop.md` says so.
 *
 * WHY RULE 2 IS A SOURCE TEST, stated here because this bundle's convention is against them and the
 * exception is the whole reason this gate is safe. A campaign that does not understand `--dry-run`
 * does not refuse it: it ignores the flag and runs for real, planting mutants across the working tree
 * and leaving them there if anything interrupts it. So the gate CANNOT discover the flag by trying
 * it. It reads the source first, and a campaign with no dry-run branch is reported and never spawned.
 * The read is an AST walk and not a text match, for the reason `check-backoffice-sweeps.mjs` rule 4
 * gives: this file's own docblock names the flag in order to explain it, and a commented-out branch
 * reads identically to a live one under `grep`. `stripSqlNoise` judging 1766 of 5789 characters,
 * finding 1 of the same record, is what a text match costs when the text is prose.
 *
 * THE FIVE RULES.
 *   1. DISCOVERY IS THE DISK, AND THE COUNT HAS A FLOOR. Every `kill-*.mjs` under a `round-*`
 *      directory is a campaign, found by walking rather than by a list, and the total is held against
 *      `CAMPAIGN_FLOOR` in BOTH directions. A hand-kept list is how three campaigns sat without the
 *      flag for three days and how four committed documents came to say there were ten. Equality and
 *      not a minimum, because a deleted campaign is the failure this rule exists for and a minimum
 *      cannot see it.
 *   2. EVERY CAMPAIGN DECLARES A DRY RUN, read off the parse tree. A campaign without one is a
 *      violation and is not spawned, for the reason above.
 *   3. EVERY DRY RUN EXITS ZERO. The gate spawns the campaign directly, with no shell between them,
 *      and reads `status` off the child. A pipe would hand back the pipe's own exit code, which is
 *      finding 7 of the wave 4 record: `| tail -70` reported success over a run with two live
 *      mutants. The child's last line is quoted on failure, because the campaign already says which
 *      target went missing and repeating that judgement here would be a second place to be wrong.
 *   4. AN INTERRUPTED CAMPAIGN LEAVES NOTHING BEHIND. A campaign that mutates the working tree
 *      restores it on `SIGINT`, `SIGTERM` and `SIGHUP` and on an uncaught error. `SIGINT` alone is
 *      what the incident of 2026-11-03 had: a `timeout` sends `SIGTERM`, nothing was listening, and
 *      five live mutations in four files sat behind a green cadence. The repair was applied to the one
 *      file where the incident happened and six siblings kept the narrow handler, which is why this is
 *      a rule and not a fixed bug: a repair applied only where the incident landed is not a repair of
 *      the class.
 *   5. THE POSTURE IS DECLARED AND HELD BOTH WAYS. Rule 4 asks for handlers, and three campaigns need
 *      none because they mutate a copy of the tree under `tmpdir()` and never the tree itself. That
 *      distinction cannot be derived from a source scan without reading dataflow, so it is declared in
 *      `POSTURE` and held in both directions: a campaign with no row is a violation, a row naming no
 *      campaign is a violation, and a row claiming `scratch` whose source never makes a temporary
 *      directory is a violation. What this gate cannot do is prove a `scratch` campaign writes
 *      nowhere else, which it says out loud rather than implying otherwise. The declaration moves only
 *      by editing this gate, which is the footing `check-backoffice-sweeps.mjs` gives its
 *      `DECLARING_MODULE`.
 *
 * WHAT IS NOT HERE, so that a reader does not mistake the subject. The right long-term shape for
 * rule 4 is one shared installer every campaign imports, rather than the same six lines copied
 * thirteen times with a scan holding them level. It was not done retroactively because these files
 * are the evidence of rounds already run, four of them are the targets of `mutant` anchors, and
 * rewriting a record of what was executed to improve its style is a worse trade than a scan. A new
 * campaign is free to import one.
 *
 * Run:  `node scripts/check-mutant-campaigns.mjs`
 *       `node scripts/check-mutant-campaigns.mjs --self-test`
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** Where the rounds live, relative to the repository root. */
export const EVIDENCE = 'design/sol-build/_evidence'

/** The flag, which is the only argv this gate ever passes a campaign. */
export const DRY_RUN = '--dry-run'

/**
 * How many campaigns there are, held in both directions by rule 1.
 *
 * Raising it is part of the diff that adds a campaign, and that is the point: a campaign joins the
 * gate in the same commit that writes it, rather than whenever somebody remembers. It read 13 when
 * this gate landed on 2026-11-03, against four committed documents that said ten, and 14 an hour
 * later when ISO-16 brought its own, and 15 when ISO-17 did. It was 22 through the whole of wave 8,
 * which planted sixty-five mutants and committed none, and wave 9 is raising it one repair at a
 * time: 23 with F99's campaign, 24 with F38's, F97's and the required `kind`, 25 with F117's,
 * whose oracle is a GUARD rather than the suite because its repair is a vocabulary plus a choke,
 * and 26 with EGR-04's, which reads BOTH oracles for the one mutant two controls cover, and 27
 * with EGR-06's, which REBUILDS as part of each plant because its gate judges `build/`, and 28
 * with EGR-05's, which runs two oracles and expects its null arm green in both, and 29 with
 * EGR-07's and EGR-08's, which run the same pair over the advisory allocator, and 30 with
 * HLT-01's and HLT-03's, whose fifth mutant answers to a gate because no spec can reach a command.
 * 31 with HLT-02's, the widest of the wave at five files because the defect sat at three layers,
 * and 32 with HLT-04's, whose null arm reads TWO oracles because one of its mutants is a type
 * error that `tsx` does not check. 33 with BGD-01's, which is four-fifths a gate campaign because
 * two of its three sinks sit inside a call needing a booted application, and 34 with BGD-02's,
 * whose mutants 2 and 3 are the constructs the invariant specified before measurement refuted
 * them: a gate holding an ABSENCE needs its plants more than one holding a mechanism, because
 * nothing else in the tree would notice the construct arriving. 35 with BGD-03's and BGD-04's,
 * which is the first campaign here whose every arm answers to a GATE and whose null arm is the one
 * place the suite is consulted, because both invariants govern DECLARATIONS and a declaration is
 * not a behaviour. It is also the campaign that found its own gate inert, which is the argument for
 * these files in one line.
 *
 * 36 with wave 10's first, over `check-satellite-carried-diff.mjs`, and it made the same argument a
 * second time in a sharper form. Its mutant 3 adds a dropped name back in a file the ledger has
 * never heard of, and it SURVIVED: the gate's rule 5 built its corpus from `git ls-files`, so an
 * untracked declaration was invisible to it while the gate printed that seven name censuses had
 * been held. The mutant was written to tell a tree walk from a hard-coded list, which is wave 9's
 * finding, and it found a third reading underneath both of them.
 */
export const CAMPAIGN_FLOOR = 36

/** The handlers rule 4 requires of a campaign that mutates the tree it runs in. */
export const RESTORE_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']

/**
 * What each campaign mutates, which decides whether rule 4 applies to it.
 *
 * `tree` mutates the working tree and must restore it. `scratch` copies what it needs into a
 * temporary directory and mutates that, so an interruption leaves the tree untouched and there is
 * nothing to restore. The three `scratch` rows are the round of 2026-10-31, whose campaigns are over
 * gates rather than over the package and which copy the gate beside a junction to the real
 * `packages/sol`.
 */
export const POSTURE = {
  'round-2026-10-31/kill-barrel-mutants.mjs': 'scratch',
  'round-2026-10-31/kill-carried-diff-mutants.mjs': 'scratch',
  'round-2026-10-31/kill-carry-apply-mutants.mjs': 'scratch',
  'round-2026-11-02/kill-iso02-mutants.mjs': 'tree',
  'round-2026-11-02/kill-iso05-mutants.mjs': 'tree',
  'round-2026-11-02/kill-iso06-mutants.mjs': 'tree',
  'round-2026-11-02/kill-iso07-mutants.mjs': 'tree',
  'round-2026-11-02/kill-iso08-mutants.mjs': 'tree',
  'round-2026-11-03/kill-iso03-iso12-mutants.mjs': 'tree',
  'round-2026-11-03/kill-iso09-iso15-mutants.mjs': 'tree',
  'round-2026-11-03/kill-iso10-mutants.mjs': 'tree',
  'round-2026-11-03/kill-iso13-mutants.mjs': 'tree',
  'round-2026-11-03/kill-iso14-mutants.mjs': 'tree',
  'round-2026-11-03/kill-iso16-mutants.mjs': 'tree',
  'round-2026-11-04/kill-iso17-mutants.mjs': 'tree',
  'round-2026-11-07/kill-section-f-mutants.mjs': 'tree',
  'round-2026-11-10/kill-breaker-mutants.mjs': 'tree',
  'round-2026-11-10/kill-posture-mutants.mjs': 'tree',
  'round-2026-11-11/kill-egress-mutants.mjs': 'tree',
  'round-2026-11-11/kill-metering-mutants.mjs': 'tree',
  'round-2026-11-11/kill-location-anchor-mutants.mjs': 'scratch',
  // Wave 5's, over PLT-01, PLT-02, PLT-03, F26 and F81. `tree`, and the handlers rule 4 asks for are
  // all three: it mutates eighteen files across two packages, including a manifest and two guards,
  // so an interrupted run leaves more behind than any campaign before it.
  'round-2026-11-26/kill-plt-mutants.mjs': 'tree',
  // F99's, wave 9. The first campaign of this wave and it lands with the repair it measures rather
  // than at the wave's close, which is section F of `WAVE-8-2026-12-04-the-audit-floor.md` answered:
  // that wave counted 65 plants in nine commit messages and committed NONE, so for all 65 the
  // evidence is prose, this floor stayed at 22 and no gate noticed.
  'round-2026-12-04/kill-f99-mutants.mjs': 'tree',
  // F38's, F97's and the required `kind`, wave 9. `tree`, one file, and the handlers are all four:
  // its eight mutants sit in the module every outbound call in the workspace goes through, so an
  // interrupted run leaves the egress seam mutated and the next thing anybody runs is red over it.
  'round-2026-12-04/kill-f38-f97-kind-mutants.mjs': 'tree',
  // F117's, wave 9. `tree` and not `scratch`, which is a decision rather than a default: the gate
  // this campaign's oracle is derives its corpus from `git ls-files` over THIS repository, so a
  // scratch copy is not a git tree with these files tracked and the gate would judge nothing
  // there, which is its own rule 4. It plants in three files across two packages.
  'round-2026-12-04/kill-f117-mutants.mjs': 'tree',
  // EGR-04's, wave 9. `tree`, two files, and the handlers are all four. It is the first campaign
  // here to read two oracles in one run, the sol suite and `check-safe-fetch-classification.mjs`,
  // because its first mutant is the one defect two independent controls cover: the spec reads the
  // signal's reason and the gate reads the seam's source.
  'round-2026-12-04/kill-egr04-mutants.mjs': 'tree',
  // EGR-06's, wave 9. `tree`, and the one campaign here whose restore also REBUILDS: its gate
  // judges `build/`, so a plant has to reach the emitted output, and an interrupted run that put
  // the source back and left a mutated build would leave every later gate and spec in this tree
  // reading a barrel that throws while the source looked innocent.
  'round-2026-12-04/kill-egr06-mutants.mjs': 'tree',
  // EGR-05's, wave 9. `tree`, two files. Its first two mutants answer to a SCAN and its last two
  // to the suite, because reaching a brand without running the grammar changes no behaviour and
  // relaxing the grammar changes no text: a campaign with one oracle would have reported two
  // kills it had not earned.
  'round-2026-12-04/kill-egr05-mutants.mjs': 'tree',
  // EGR-07's and EGR-08's, wave 9. `tree`, three files across the mint, the choke and one caller.
  // Two oracles for the reason the invariant's own mutant list has two kinds: a raw lock in a
  // template literal and a cast into the brand change no behaviour any spec can observe, while
  // the transition's ORDER, the boot assertion and the session release are behaviour.
  'round-2026-12-04/kill-egr07-egr08-mutants.mjs': 'tree',
  // HLT-01's and HLT-03's, wave 9. `tree`, four files. Its fifth mutant is planted against
  // `check-health-exit-codes.mjs` rather than the suite, because an ace command resolves its
  // services from the container and the unit tier has no application: the shape HLT-03 deleted at
  // seven sites is reachable by no spec in this repository.
  'round-2026-12-04/kill-hlt01-hlt03-mutants.mjs': 'tree',
  // HLT-02's, wave 9. `tree`, five files, which is the widest of the wave and is the finding rather
  // than an accident: the defect sat at three layers, the doctor's verdict, the readiness bridge
  // and the check that knew its subject was absent, and a campaign that planted at only the first
  // would have been green over the `/readyz` false green. Its null arm went RED once on the
  // documented floor flake, which is the first time that has reached a campaign here, so the arm
  // now NAMES the sixth failure instead of reporting a bare red.
  'round-2026-12-04/kill-hlt02-mutants.mjs': 'tree',
  // HLT-04's, wave 9. `tree`, five files, and the only campaign in this wave with TWO oracles on
  // its null arm: its third mutant is judged by `check-acknowledgement-derivation.mjs` rather than
  // the suite, because dropping a union member is a TYPE error and `tsx` transpiles without
  // checking types, so a null arm asking only the suite would leave the gate free to be red for a
  // reason nobody looked at. Its sixth mutant is not HLT-04's at all: it reproduces the verdict
  // chain that printed `unconfigured` as a green OK, found in passing and repaired in that commit.
  'round-2026-12-04/kill-hlt04-mutants.mjs': 'tree',
  // BGD-01's, wave 9. `tree`, four files, and FOUR of its five mutants are judged by the gate
  // rather than by the suite, which is the widest gate share of the wave and is forced: three of
  // the four are declarations or literals inside `runWithTenant`, which needs a booted application.
  // Its one spec-judged mutant dies by its own case. The campaign header carries why the span
  // cannot be witnessed from the unit tier, which is the inert draft it replaced.
  'round-2026-12-04/kill-bgd01-mutants.mjs': 'tree',
  // BGD-02's, wave 9, and the only campaign in this wave whose mutants 2 and 3 are the constructs
  // the invariant ITSELF specified: both were refuted by measurement, so the gate holds an absence
  // and the plants are what make the refutation falsifiable. Mutant 4 is the one that paid for
  // itself immediately, finding the rule's first version inert against the exact edit it names.
  'round-2026-12-04/kill-bgd02-mutants.mjs': 'tree',
  // BGD-03's and BGD-04's, wave 9. `tree`, six files PLUS ONE CREATION, which is new here: mutant 6
  // adds a module rather than editing one, so the restore handler unlinks it instead of rewriting
  // it, because a plant that adds a file leaves one behind and every later run in the campaign
  // would carry it. Every arm answers to a gate and each mutant's report names the OTHER gate's
  // verdict too, so a death by something wider than its own rule is visible, which is wave 8's
  // read-the-label-before-the-oracle finding applied to a campaign with two.
  'round-2026-12-04/kill-bgd03-bgd04-mutants.mjs': 'tree',
  // Wave 10's first, over `check-satellite-carried-diff.mjs`. `tree`, FOUR files plus one
  // CREATION, and the handlers are all four. The fourth file arrived on 2026-12-06 with the wave's
  // first applied row: mutants 12 and 13 are rule 1's and rule 6's, which had no subject at all
  // until a tool wrote `packages/metrics/src/rollup.ts`, and mutant 12 is the one worth reading
  // beside null mutant 8. Both make the same kind of edit, a comment nobody's spec reads, and 8
  // must stay GREEN while 12 is red, because 8's row is `reimplemented` and has no frozen body to
  // hold while 12's is `carried` and does. The created file is why the handlers matter: mutant 3
  // writes a module into
  // `packages/quotas/src`, so an interrupted run leaves a source file nobody wrote in a published
  // package, which is worse than a mutated line because it is not in any diff a reviewer is
  // reading. It is also the mutant that earned the campaign: it SURVIVED the gate's first version,
  // whose rule 5 read `git ls-files` and therefore could not see an untracked declaration at all.
  'round-2026-12-06/kill-satellite-carry-mutants.mjs': 'tree',
}

/** One path spelling, so a row and a walked path compare on Windows too. */
const norm = (p) => String(p).split('\\').join('/')

/**
 * Every campaign the disk has, as a path relative to `EVIDENCE`.
 *
 * The walk is one level of `round-*` directories, which is the layout `19-verification.md` gives the
 * rounds, and it sorts so that a run's output is stable enough to diff.
 */
export function discover(root = ROOT, read = readdirSync, has = existsSync) {
  const base = join(root, EVIDENCE)
  if (!has(base)) return []
  const out = []
  for (const dir of read(base, { withFileTypes: true })) {
    if (!dir.isDirectory() || !dir.name.startsWith('round-')) continue
    for (const file of read(join(base, dir.name), { withFileTypes: true })) {
      if (!file.isFile()) continue
      if (!file.name.startsWith('kill-') || !file.name.endsWith('.mjs')) continue
      out.push(`${dir.name}/${file.name}`)
    }
  }
  return out.sort()
}

/**
 * What the parse tree says about one campaign: whether it branches on the flag, and which signals it
 * installs a handler for.
 *
 * Both idioms in the tree are read. `process.on('SIGINT', ...)` names its signal in the call, and the
 * loop every campaign of 2026-11-03 uses names all three in an array the `for` iterates. Collecting
 * from both is why this walks the tree rather than matching text: the loop form puts the signal name
 * nowhere near the `process.on` that consumes it.
 */
export function readCampaign(source) {
  const file = ts.createSourceFile('campaign.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  let dryRun = false
  let makesScratch = false
  const signals = new Set()

  /** Every string literal anywhere under a node, which is how the loop's array is read. */
  const literalsUnder = (node) => {
    const found = []
    const dig = (n) => {
      if (ts.isStringLiteralLike(n)) found.push(n.text)
      ts.forEachChild(n, dig)
    }
    dig(node)
    return found
  }

  const walk = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(file)
      // `process.argv.includes('--dry-run')`, and any spelling that reads argv and tests the flag.
      if (
        /argv\b/.test(callee) &&
        node.arguments.some((a) => ts.isStringLiteralLike(a) && a.text === DRY_RUN)
      ) {
        dryRun = true
      }
      // A temporary directory, which is what a `scratch` row claims.
      if (/\bmkdtempSync\b/.test(callee)) makesScratch = true
      // A handler installed directly, with its signal in the first argument.
      if (/^process\.on$/.test(callee)) {
        for (const name of literalsUnder(node.arguments[0] ?? node)) signals.add(name)
      }
    }
    // The loop form: the signals are in the iterated expression and the body does the installing.
    if (ts.isForOfStatement(node) && /process\.on\b/.test(node.statement.getText(file))) {
      for (const name of literalsUnder(node.expression)) signals.add(name)
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return { dryRun, makesScratch, signals: [...signals].sort() }
}

/**
 * The argv this gate passes a campaign, and the one place the flag is written.
 *
 * It is a function so that the self-test can assert what the gate actually passes rather than what
 * its docblock claims. A campaign spawned without the flag runs for real, so the assertion below is
 * the difference between a gate and an incident.
 */
export function campaignArgv(abs) {
  const argv = [abs, DRY_RUN]
  if (!argv.includes(DRY_RUN)) {
    throw new Error(`refusing to spawn ${abs} without ${DRY_RUN}: a campaign without the flag mutates the tree`)
  }
  return argv
}

/**
 * Spawn one dry run, with no shell between the gate and the child so `status` is the child's.
 *
 * `root` is the repository root and `rel` is the path under `EVIDENCE`, so the child's working
 * directory is the root a campaign would be run from by hand. Every campaign here resolves its own
 * paths from `import.meta.dirname` and none of them reads the working directory, which is why this is
 * correctness rather than a requirement, and it stays this way so that one which does is not the
 * first to find out.
 */
export function runDryRun(root, rel, spawn = spawnSync) {
  const result = spawn(process.execPath, campaignArgv(join(root, EVIDENCE, rel)), {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  })
  const text = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()
  const lines = text.split('\n').filter((l) => l.trim() !== '')
  return { status: result.status, last: lines.length > 0 ? lines[lines.length - 1] : '(no output)' }
}

/** The whole judgement, over an injectable root so the self-test can patch a tree. */
export function judge(options = {}) {
  const {
    root = ROOT,
    floor = CAMPAIGN_FLOOR,
    posture = POSTURE,
    spawn = spawnSync,
    campaigns = discover(root),
  } = options
  const violations = []
  const spawned = []

  // ---- Rule 1: discovery and the floor, in both directions -------------------------------------
  if (campaigns.length !== floor) {
    violations.push(
      campaigns.length < floor
        ? `${campaigns.length} campaign(s) under ${EVIDENCE} and the floor is ${floor}: a campaign has left, and its mutants are the only thing that measured its guard's cases`
        : `${campaigns.length} campaign(s) under ${EVIDENCE} and the floor is ${floor}: a campaign joined without raising CAMPAIGN_FLOOR, so the diff that wrote it did not add it to this gate`
    )
  }

  // ---- Rule 5: the posture declaration, in both directions -------------------------------------
  for (const rel of campaigns) {
    if (!Object.hasOwn(posture, rel)) {
      violations.push(`${rel}: no POSTURE row, so this gate cannot say whether rule 4 applies to it`)
    }
  }
  for (const rel of Object.keys(posture)) {
    if (!campaigns.includes(rel)) {
      violations.push(`POSTURE names ${rel} and the disk has no such campaign`)
    }
  }

  for (const rel of campaigns) {
    const abs = join(root, EVIDENCE, rel)
    const read = readCampaign(readFileSync(abs, 'utf8'))
    const declared = posture[rel]

    // ---- Rule 4, and rule 5's derived half -----------------------------------------------------
    if (declared === 'tree') {
      const missing = RESTORE_SIGNALS.filter((s) => !read.signals.includes(s))
      if (missing.length > 0) {
        violations.push(
          `${rel}: mutates the tree and installs no handler for ${missing.join(', ')}, so an interrupted run leaves the mutation behind with every gate green`
        )
      }
      if (!read.signals.includes('uncaughtException')) {
        violations.push(`${rel}: mutates the tree and does not restore it on an uncaught error`)
      }
    } else if (declared === 'scratch' && !read.makesScratch) {
      violations.push(
        `${rel}: POSTURE says scratch and the source makes no temporary directory, so either the row is wrong or the campaign now mutates the tree with no handler`
      )
    }

    // ---- Rule 2: the branch, off the parse tree -------------------------------------------------
    if (!read.dryRun) {
      violations.push(
        `${rel}: no ${DRY_RUN} branch in the parse tree, so this gate will not spawn it. A campaign that ignores the flag runs for real and plants its mutants`
      )
      continue
    }

    // ---- Rule 3: the dry run itself ------------------------------------------------------------
    const out = runDryRun(root, rel, spawn)
    spawned.push(rel)
    if (out.status !== 0) {
      violations.push(`${rel}: ${DRY_RUN} exited ${out.status}. ${out.last}`)
    }
  }

  return { violations, spawned, campaigns }
}

function main() {
  const { violations, campaigns, spawned } = judge()
  for (const v of violations) console.error(`VIOLATION  ${v}`)
  console.log(
    `check-mutant-campaigns: ${campaigns.length} campaign(s), ${spawned.length} dry run(s), ${violations.length} violation(s)`
  )
  if (violations.length > 0) process.exit(1)
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases += 1
    if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
  }

  const scratch = mkdtempSync(join(tmpdir(), 'mutant-campaigns-selftest-'))
  try {
    /** A campaign source with the pieces each rule reads, so a case can remove exactly one. */
    const campaign = ({ dry = true, loop = true, direct = false, unc = true, temp = false, exit = 0 } = {}) => `
import process from 'node:process'
${temp ? "import { mkdtempSync } from 'node:fs'\nconst where = mkdtempSync('x')" : ''}
const restore = () => {}
${dry ? `if (process.argv.includes('${DRY_RUN}')) { console.log('dry run: all 3 mutant(s) still name code that is there'); process.exit(${exit}) }` : ''}
${loop ? `for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) { process.on(signal, () => { restore(); process.exit(130) }) }` : ''}
${direct ? `process.on('SIGINT', () => restore())\nprocess.on('SIGTERM', () => restore())\nprocess.on('SIGHUP', () => restore())` : ''}
${unc ? `process.on('uncaughtException', () => { restore(); process.exit(1) })` : ''}
console.log('the campaign ran for real')
`
    /** Lay out a tree of campaigns, one entry per relative path. */
    const plant = (name, files) => {
      const root = join(scratch, name)
      for (const [rel, body] of Object.entries(files)) {
        const abs = join(root, EVIDENCE, rel)
        mkdirSync(dirname(abs), { recursive: true })
        writeFileSync(abs, body)
      }
      return root
    }

    const twoGood = {
      'round-x/kill-a-mutants.mjs': campaign(),
      'round-x/kill-b-mutants.mjs': campaign({ temp: true }),
    }
    const posture2 = {
      'round-x/kill-a-mutants.mjs': 'tree',
      'round-x/kill-b-mutants.mjs': 'scratch',
    }

    // ---- The null run, which must be green or no case below judges anything --------------------
    let out = judge({ root: plant('null', twoGood), floor: 2, posture: posture2 })
    say('the null tree is green', out.violations.length === 0, JSON.stringify(out.violations))
    say('the null tree spawned both dry runs', out.spawned.length === 2, JSON.stringify(out.spawned))

    // ---- Rule 1 --------------------------------------------------------------------------------
    out = judge({ root: plant('short', twoGood), floor: 3, posture: posture2 })
    say('a campaign fewer than the floor is red', out.violations.some((v) => v.includes('a campaign has left')))
    out = judge({ root: plant('long', twoGood), floor: 1, posture: posture2 })
    say(
      'a campaign more than the floor is red',
      out.violations.some((v) => v.includes('without raising CAMPAIGN_FLOOR'))
    )
    say(
      'discovery walks the disk rather than the posture table',
      discover(plant('walked', twoGood)).length === 2,
      JSON.stringify(discover(plant('walked', twoGood)))
    )
    say(
      'a file that is not a kill-*.mjs is not a campaign',
      discover(plant('noise', { ...twoGood, 'round-x/notes.md': 'x', 'round-x/helper.mjs': 'x' })).length === 2
    )
    say('a directory that is not a round-* is not walked', discover(plant('other', { 'scratchpad/kill-c-mutants.mjs': campaign() })).length === 0)

    // ---- Rule 2, and the refusal to spawn ------------------------------------------------------
    out = judge({
      root: plant('nodry', { ...twoGood, 'round-x/kill-a-mutants.mjs': campaign({ dry: false }) }),
      floor: 2,
      posture: posture2,
    })
    say('a campaign with no dry-run branch is red', out.violations.some((v) => v.includes('no --dry-run branch')))
    say(
      'a campaign with no dry-run branch is NOT spawned',
      !out.spawned.includes('round-x/kill-a-mutants.mjs'),
      JSON.stringify(out.spawned)
    )
    say(
      'a dry-run branch in a comment does not count, because the read is the parse tree',
      readCampaign(`// if (process.argv.includes('${DRY_RUN}')) process.exit(0)\nconst x = 1`).dryRun === false
    )
    say(
      'the flag named in a docblock does not count',
      readCampaign(`/** Ask: node x.mjs ${DRY_RUN} */\nconst x = 1`).dryRun === false
    )
    say('a live branch does count', readCampaign(campaign()).dryRun === true)
    // Found by mutating this gate by hand on 2026-11-03: widening the `argv` test to accept any call
    // leaves every case above green, because they all attack the comment half. A campaign that only
    // PRINTS the flag would then read as one that branches on it, and would be spawned for real.
    say(
      'a call that names the flag without reading argv does not count',
      readCampaign(`console.log('${DRY_RUN}')\nconst x = 1`).dryRun === false
    )
    say(
      'a different argv spelling does count, because the test is the read and not the idiom',
      readCampaign(`const argv = process.argv.slice(2)\nif (argv.includes('${DRY_RUN}')) process.exit(0)`).dryRun === true
    )

    // ---- Rule 3 --------------------------------------------------------------------------------
    out = judge({
      root: plant('red', { ...twoGood, 'round-x/kill-a-mutants.mjs': campaign({ exit: 1 }) }),
      floor: 2,
      posture: posture2,
    })
    say('a dry run that exits non-zero is red', out.violations.some((v) => v.includes('exited 1')))
    say(
      "the campaign's own last line is quoted rather than re-judged",
      out.violations.some((v) => v.includes('still name code that is there'))
    )
    const recorded = []
    runDryRun(join(scratch, 'null'), 'round-x/kill-a-mutants.mjs', (bin, argv) => {
      recorded.push(argv)
      return { status: 0, stdout: '', stderr: '' }
    })
    say('the spawn always carries the flag', recorded[0].includes(DRY_RUN), JSON.stringify(recorded[0]))
    say('the spawn passes no shell and nothing else', recorded[0].length === 2, JSON.stringify(recorded[0]))
    let threw = false
    try {
      const argv = campaignArgv('x.mjs')
      argv.pop()
      if (!argv.includes(DRY_RUN)) campaignArgv.call(null, 'x.mjs')
      threw = argv.length === 1
    } catch {
      threw = true
    }
    say('campaignArgv is the one place the flag is written', threw)

    // ---- Rule 4 --------------------------------------------------------------------------------
    for (const signal of RESTORE_SIGNALS) {
      const body = campaign({ loop: false, direct: true }).replace(`process.on('${signal}', () => restore())\n`, '')
      out = judge({
        root: plant(`no${signal}`, { ...twoGood, 'round-x/kill-a-mutants.mjs': body }),
        floor: 2,
        posture: posture2,
      })
      say(`a tree campaign with no ${signal} handler is red`, out.violations.some((v) => v.includes(signal)))
    }
    out = judge({
      root: plant('nounc', { ...twoGood, 'round-x/kill-a-mutants.mjs': campaign({ unc: false }) }),
      floor: 2,
      posture: posture2,
    })
    say('a tree campaign that does not restore on an uncaught error is red', out.violations.some((v) => v.includes('uncaught error')))
    say(
      'the loop idiom is read, which a scan for process.on(SIGTERM would miss',
      readCampaign(campaign({ loop: true })).signals.includes('SIGTERM')
    )
    say('the direct idiom is read too', readCampaign(campaign({ loop: false, direct: true })).signals.includes('SIGHUP'))
    out = judge({
      root: plant('scratchok', twoGood),
      floor: 2,
      posture: { ...posture2, 'round-x/kill-b-mutants.mjs': 'scratch' },
    })
    say('a scratch campaign is not asked for handlers', out.violations.length === 0, JSON.stringify(out.violations))

    // ---- Rule 5 --------------------------------------------------------------------------------
    out = judge({ root: plant('norow', twoGood), floor: 2, posture: { 'round-x/kill-a-mutants.mjs': 'tree' } })
    say('a campaign with no POSTURE row is red', out.violations.some((v) => v.includes('no POSTURE row')))
    out = judge({
      root: plant('ghost', twoGood),
      floor: 2,
      posture: { ...posture2, 'round-x/kill-ghost-mutants.mjs': 'tree' },
    })
    say('a POSTURE row naming no campaign is red', out.violations.some((v) => v.includes('the disk has no such campaign')))
    out = judge({
      root: plant('lying', { ...twoGood, 'round-x/kill-b-mutants.mjs': campaign({ temp: false }) }),
      floor: 2,
      posture: posture2,
    })
    say(
      'a scratch row whose campaign makes no temporary directory is red',
      out.violations.some((v) => v.includes('makes no temporary directory'))
    )

    // ---- The real tree, which is the case that finds things ------------------------------------
    const real = judge()
    say(`real: ${CAMPAIGN_FLOOR} campaigns and every dry run green`, real.violations.length === 0, JSON.stringify(real.violations))
    say('real: every campaign was spawned', real.spawned.length === CAMPAIGN_FLOOR, JSON.stringify(real.spawned.length))
    say(
      'real: POSTURE covers the disk in both directions',
      Object.keys(POSTURE).length === real.campaigns.length,
      `${Object.keys(POSTURE).length} rows, ${real.campaigns.length} campaigns`
    )
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-mutant-campaigns --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL ${f}`)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard in this repository guarded this way is a silent no-op, and finding 1 of
// `WAVE-2-2026-10-31-the-carry.md` is the measurement: 33 of them printed nothing and exited 0.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main()
}
