// Pure decision logic for the unit runner, extracted so it is unit-testable WITHOUT an Ignitor and
// SAFE to import before the app boots.
//
// This module imports nothing from `@adonisjs/*`, lucid, the app, or `@japa/*`.
//
// CARRIED FROM `packages/satellite-test-kit/src/runner_logic.ts` AT `e861abd`, WITH THE
// INTEGRATION HALF OMITTED. The frozen file also carries `decideExit`, `isConnectionTerminated`,
// `deriveSuiteDirectories` and `resolveSpecImport`, every one of which exists for the stack runner:
// they classify a pg teardown race, derive suite directories and resolve a spec import against a
// fixture root. Wave 1 has no integration tier, so carrying them whole would land four exports with
// no consumer on the kernel's first day, which is `01-diagnosis.md`'s R4 in the commit that exists
// to make R4 impossible. They are carried by wave 2, with the tier that calls them.

/**
 * Minimal structural shape of japa's `RunnerSummary` (`@japa/core`). Declared locally so this
 * module stays dependency-free; the caller passes the result of `runner.getSummary()`, which is
 * structurally compatible. `aggregates.total` counts every registered test including skipped ones.
 *
 * `failedTestsTitles` is optional HERE and mandatory in japa, at
 * `node_modules/@japa/core/build/src/types.d.ts:282`. It is optional because this interface is the
 * structural minimum the fold needs rather than a copy of japa's type, and a caller that builds a
 * summary by hand should not have to supply a field it is not exercising. The fold below treats an
 * absent field and an empty one as different facts for that reason.
 */
export interface SummaryLike {
  hasError: boolean
  aggregates: {
    total: number
    skipped?: number
    passed?: number
    failed?: number
    todo?: number
    regression?: number
  }
  /** One entry per failed test, in failure order. Japa pushes `title.original`. */
  failedTestsTitles?: string[]
  /**
   * Japa's failure tree. It carries the failures `aggregates.failed` does NOT count, which is
   * root 6 of the round of 2026-11-07 and the reason this field is read at all: see
   * {@link uncountedFailuresOf}.
   */
  failureTree?: readonly FailureNodeLike[]
}

/**
 * One node of japa's failure tree, to the depth this fold needs. A suite node carries `name`, a
 * group node carries `name`, a test node carries `title`; all three carry `errors` and the first
 * two carry `children`.
 */
export interface FailureNodeLike {
  readonly type?: string
  readonly name?: string
  readonly title?: string
  readonly errors?: readonly unknown[]
  readonly children?: readonly FailureNodeLike[]
}

/**
 * The failures japa counted NOWHERE, named by the suite and group they happened in.
 *
 * ROOT 6 OF THE ROUND OF 2026-11-07, AND IT WAS A DEFECT IN THIS FILE'S OWN FIRST HALF. Japa has
 * three failure channels and only one of them touches a number this harness was reading.
 * `#markTestAsFailed` increments `aggregates.failed` AND pushes a title, so an ordinary failure, an
 * `each.setup` throw and a timeout are all counted and named. `#onGroupEnd` and `#onSuiteEnd`
 * increment nothing: they push the node onto `failureTree` and that is all. So a `group.teardown`
 * that throws produced `0 failed`, no name, and output byte-identical to a clean baseline, while a
 * `group.setup` that throws merely made the total silently DROP, because its tests never ran.
 *
 * The exit code does carry both, and that is not a rescue: this suite exits 1 on EVERY run because
 * its floor is five deliberate failures, so a run that fails this way is indistinguishable from a
 * clean one by the exit code, by the tally and by the names. The floor is the oracle every plant in
 * this repository is judged against, which made this instrument's blind spot a licence for any
 * mutant that killed a hook rather than a test.
 *
 * A node is counted here only when it carries errors OF ITS OWN. A group containing a failed test
 * also ends with `hasError`, and japa assigns that group `payload.errors`, which is empty in that
 * case, so the length test is what separates "a hook of mine threw" from "something inside me
 * failed and was counted elsewhere". That was measured against both shapes rather than assumed.
 */
export function uncountedFailuresOf(
  tree: readonly FailureNodeLike[] | undefined
): { where: string; count: number }[] {
  const out: { where: string; count: number }[] = []
  const walk = (node: FailureNodeLike, path: readonly string[]): void => {
    const label = node.name ?? node.title ?? '(unnamed)'
    const here = [...path, label]
    // A test node's failure is already counted and named by `failedTestsTitles`.
    if (node.type !== 'test' && (node.errors?.length ?? 0) > 0) {
      out.push({ where: here.join(' > '), count: node.errors?.length ?? 0 })
    }
    for (const child of node.children ?? []) walk(child, here)
  }
  for (const node of tree ?? []) walk(node, [])
  return out
}

/**
 * One line naming what the run actually did, printed where no reporter can lose it.
 *
 * THE DEFECT THIS EXISTS FOR WAS MEASURED ON 2026-11-02 AND IT HAD ALREADY COST A COMMIT. Japa's
 * error report crashes on this tree: `youch-core`'s stack parser calls `exec` on a frame it cannot
 * match and dereferences `null`, which throws inside the reporter after it has printed four or five
 * error blocks. Everything after that is lost, the "Tests N failed" summary included. The habit that
 * grew around the crash was to count the surviving blocks, `npm test | grep -cE "^> "`, which answers
 * five; five is also the number of deliberately red wave-1 specs, so the answer looked right. It was
 * not. The run at `334be65` had SEVENTEEN failures, five declared and twelve not, and the record and
 * the memory for that commit both say five.
 *
 * So the tally is read from japa's own `getSummary()` and printed from the runner's `.finally`, which
 * is after the reporter and cannot be reached by anything the reporter throws. It is a pure function
 * over the summary for the reason every other fold in this file is one: `behavior_runner_logic.spec.ts`
 * is where it is watched, and a line written inline in `runUnitSuite` would be a line no test reads.
 *
 * It prints on a PASSING run too, which is not symmetry for its own sake. A number that appears only
 * on failure is a number nobody has a baseline for, and the whole reason twelve red tests survived a
 * cadence is that no run had ever stated its own count out loud.
 *
 * THE SECOND HALF OF THE SAME REPAIR, ADDED 2026-11-07, IS THE NAMES. A count told this repository
 * that the floor had moved and never which test moved it, so the floor flickering from five to six on
 * a clean tree could be measured four times and stay unidentified: the one reporter that would have
 * named the sixth test is the reporter that crashes. Japa's own summary carries
 * `failedTestsTitles`, maintained in `#markTestAsFailed` beside the very counter this line already
 * prints, so the names were one property away from a tally that was already being read from the
 * right place at the right time.
 *
 * Four things about the shape are deliberate. The tally stays the FIRST line and is the only thing
 * in this package carrying the `sol test harness:` marker, because that marker is how a run is
 * counted when the exit code cannot be read, and a marker that appears once per failure would make
 * `grep -c` answer the failure count instead of the run count. THAT CLAIM WAS FALSE WHEN IT WAS
 * FIRST WRITTEN, which is root 13 of the round of 2026-11-07: `decideUnitExit`'s two reasons and
 * `bin/test.ts`'s declaration audit all carried it too, so a run could answer two. They say
 * `sol harness note:` now, and the claim is a fact about this package rather than an intention,
 * which is the difference between a mechanism and prose. An ABSENT `failedTestsTitles` and an EMPTY one are
 * reported differently, because folding "the summary had no such field" into "nothing failed" is
 * `01-diagnosis.md`'s R6 inside the function written to stop a count from lying. A list whose length
 * disagrees with `aggregates.failed` is called out rather than printed quietly, since japa increments
 * that counter and pushes the title in one function and the two therefore cannot diverge: a
 * disagreement means the number and the names did not come from the same run. And titles are printed
 * in failure order with NO de-duplication, because two identical lines are two failures and a set
 * would silently answer one.
 */
export function summariseUnitRun(summary: SummaryLike | undefined): string {
  if (summary === undefined) {
    return 'sol test harness: no summary, so the run did not reach a clean end. Read the output above.'
  }
  const a = summary.aggregates
  const parts = [`${a.passed ?? 0} passed`, `${a.failed ?? 0} failed`]
  if ((a.skipped ?? 0) > 0) parts.push(`${a.skipped} skipped`)
  if ((a.todo ?? 0) > 0) parts.push(`${a.todo} todo`)
  if ((a.regression ?? 0) > 0) parts.push(`${a.regression} regression`)

  // THE UNCOUNTED FAILURES GO IN THE TALLY ITSELF, which is the whole of root 6's repair. Naming
  // them on a later line would have left the ONE number this repository greps still reading clean,
  // and a mutant that kills a hook would still have looked alive.
  const uncounted = uncountedFailuresOf(summary.failureTree)
  const uncountedTotal = uncounted.reduce((n, u) => n + u.count, 0)
  if (uncountedTotal > 0) {
    parts.push(`${uncountedTotal} uncounted group/suite failure(s)`)
  }

  const lines = [`sol test harness: ${a.total} tests, ${parts.join(', ')}.`]
  const failed = a.failed ?? 0
  const titles = summary.failedTestsTitles

  for (const u of uncounted) {
    lines.push(
      `sol failing hook: ${u.where} raised ${u.count} error(s) that japa counted as no test. ` +
        `A group or suite hook threw.`
    )
  }

  if (titles === undefined) {
    if (failed > 0) {
      lines.push(
        `sol failing test: the summary carried no failedTestsTitles, so ${failed} failure(s) ` +
          `have no names here. That is a summary this harness did not get from japa.`
      )
    }
  } else {
    for (const title of titles) lines.push(`sol failing test: ${title}`)

    if (titles.length !== failed) {
      lines.push(
        `sol failing test: the tally says ${failed} failed and ${titles.length} title(s) came back. ` +
          `Japa counts a failure and names it in the same function, so these two numbers are from ` +
          `different runs and neither should be trusted.`
      )
    }
  }

  // THE LAST RESORT, because the two readers above are both structural guesses about japa and this
  // one is japa's own verdict. `hasError` is what japa sets the exit code from, so a run that says
  // it failed while nothing above named anything is a channel this fold does not know about, and
  // saying so is the only honest answer. It is the shape that would have caught root 6 on the day
  // the first half was written.
  if (summary.hasError && failed === 0 && uncountedTotal === 0) {
    lines.push(
      'sol failing test: japa reports the run FAILED and nothing here is named. ' +
        'There is a failure channel this harness cannot see. Read the output above.'
    )
  }

  return lines.join('\n')
}

/**
 * The exit fold for the UNIT runner, and deliberately not the integration one.
 *
 * The two differ in the one branch that matters. The integration fold downgrades japa's exit code
 * to 0 on a clean pass, because on that path a lingering exit 1 can only be the benign
 * "Connection terminated" teardown race. Nothing on the unit path touches a database, so no
 * process-level rejection there is benign, and reusing the downgrade would make the unit runner
 * hide exactly the class of failure this exists to surface: a run that exits 1 with every test
 * green and no word about why. That happened once, left no evidence, and could not be reproduced
 * in seventeen runs precisely because nothing recorded it.
 *
 * The zero-tests guard is the same rule, and it was missing on the path every package's
 * `bin/test.ts` actually uses: a broken glob or a wrong cwd matched no specs, japa reported no
 * error, and the run exited 0 having verified nothing.
 */
export function decideUnitExit(input: {
  /** Any `unhandledRejection` / `uncaughtException` the run saw. None is benign here. */
  sawProcessError: boolean
  runnerEnded: boolean
  summary: SummaryLike | undefined
  currentExitCode: number
  allowEmpty: boolean
  suiteGlobs: string[]
  cwd: string
}): { code: number; reason?: string } {
  if (input.sawProcessError) {
    return {
      code: 1,
      reason:
        'sol harness note: the unit run raised a process-level error. Nothing in a unit suite ' +
        'talks to a database, so there is no benign teardown race to excuse it. The cause was ' +
        'printed above, at the moment it fired.',
    }
  }

  if (
    input.runnerEnded &&
    input.summary !== undefined &&
    input.summary.aggregates.total === 0 &&
    !input.allowEmpty
  ) {
    return {
      code: 1,
      reason:
        `sol harness note: 0 tests ran. No spec matched ${input.suiteGlobs.join(', ')} ` +
        `from ${input.cwd}. Check the globs and the working directory, or pass allowEmpty:true.`,
    }
  }

  // Everything else keeps japa's own code. There is no downgrade branch on purpose.
  return { code: input.currentExitCode }
}
