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
  return `sol test harness: ${a.total} tests, ${parts.join(', ')}.`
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
        'sol test harness: the unit run raised a process-level error. Nothing in a unit suite ' +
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
        `sol test harness: 0 tests ran. No spec matched ${input.suiteGlobs.join(', ')} ` +
        `from ${input.cwd}. Check the globs and the working directory, or pass allowEmpty:true.`,
    }
  }

  // Everything else keeps japa's own code. There is no downgrade branch on purpose.
  return { code: input.currentExitCode }
}
