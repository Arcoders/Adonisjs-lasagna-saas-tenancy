import { test } from '@japa/runner'
import {
  decideUnitExit,
  summariseUnitRun,
  type SummaryLike,
} from '../../../helpers/runner_logic.js'

/**
 * The unit runner's exit fold, extracted so it is testable without an Ignitor. This is the bit
 * whose silent failure would make every package's unit suite able to pass having verified nothing.
 *
 * CARRIED FROM `packages/satellite-test-kit/tests/@guarantees/behavior/unit/behavior_runner_logic.spec.ts`
 * AT `e861abd`, REDUCED TO THE UNIT HALF, because the module it covers was carried the same way:
 * the frozen spec also drives `isConnectionTerminated`, `deriveSuiteDirectories`,
 * `resolveSpecImport` and `decideExit`, all four of which belong to the stack runner that wave 2
 * carries. The `decideUnitExit` group below is byte-identical to the frozen one; what changed is
 * which groups are here. The dropped groups are carried by wave 2 with the functions they cover, and
 * a carried spec that changes without an invariant authorising it is what `20-execution.md`'s R8 and
 * the wave-2 cross-repository diff exist to make visible.
 *
 * THAT SENTENCE USED TO SAY "every case below", AND IT HAD BEEN FALSE SINCE 2026-11-02. The
 * `summariseUnitRun` group is in no frozen spec, because the function it covers does not exist
 * there; measured on 2026-11-07 by diffing both groups against `e861abd`, where `decideUnitExit`
 * came back identical and `summariseUnitRun` came back absent. Scoping the claim to the group it is
 * true of is the house rule about prose applied to this file: a blanket claim over a file that grows
 * is one a later reader cannot check, and this one had already stopped being checkable.
 */

const summaryWith = (over: Partial<SummaryLike> = {}): SummaryLike => ({
  hasError: false,
  aggregates: { total: 1 },
  ...over,
})

test.group('decideUnitExit', () => {
  const base = {
    sawProcessError: false,
    runnerEnded: true,
    summary: summaryWith() as SummaryLike | undefined,
    currentExitCode: 0,
    allowEmpty: false,
    suiteGlobs: ['tests/@guarantees/**/unit/**/*.spec.ts'],
    cwd: '/app/packages/ai',
  }

  test('a clean pass keeps japa exit code and is never downgraded', ({ assert }) => {
    // The mutation this kills: copying decideExit's
    // `if (runnerEnded && summary && !summary.hasError) return { code: 0 }`.
    // Every test passed AND japa still flagged 1, which on a path with no database
    // can only be a real unhandled rejection.
    const out = decideUnitExit({ ...base, currentExitCode: 1 })
    assert.deepEqual(out, { code: 1 })
  })

  test('a clean pass with a clean code stays 0', ({ assert }) => {
    assert.deepEqual(decideUnitExit(base), { code: 0 })
  })

  test('a process-level error fails even when every test passed', ({ assert }) => {
    const out = decideUnitExit({ ...base, sawProcessError: true, currentExitCode: 0 })
    assert.equal(out.code, 1)
    assert.match(out.reason ?? '', /process-level error/)
    assert.match(out.reason ?? '', /no benign teardown race/)
  })

  test('zero specs fails loud and names the globs and the cwd', ({ assert }) => {
    const out = decideUnitExit({
      ...base,
      summary: summaryWith({ aggregates: { total: 0 } }),
    })
    assert.equal(out.code, 1)
    assert.match(out.reason ?? '', /0 tests ran/)
    assert.match(out.reason ?? '', /tests\/@guarantees/)
    assert.match(out.reason ?? '', /\/app\/packages\/ai/)
    assert.match(out.reason ?? '', /allowEmpty:true/)
  })

  test('allowEmpty lets a zero-spec run pass', ({ assert }) => {
    const out = decideUnitExit({
      ...base,
      allowEmpty: true,
      summary: summaryWith({ aggregates: { total: 0 } }),
    })
    assert.deepEqual(out, { code: 0 })
  })

  test('a run that aborted early keeps japa exit code rather than reading a stale summary', ({
    assert,
  }) => {
    const out = decideUnitExit({
      ...base,
      runnerEnded: false,
      summary: summaryWith({ aggregates: { total: 0 } }),
      currentExitCode: 1,
    })
    assert.deepEqual(out, { code: 1 })
  })

  test('an unreadable summary keeps japa exit code', ({ assert }) => {
    const out = decideUnitExit({ ...base, summary: undefined, currentExitCode: 3 })
    assert.deepEqual(out, { code: 3 })
  })

  test('test failures keep japa exit code', ({ assert }) => {
    const out = decideUnitExit({
      ...base,
      summary: summaryWith({ hasError: true }),
      currentExitCode: 1,
    })
    assert.deepEqual(out, { code: 1 })
  })
})

/**
 * The tally the runner prints after the reporter, which exists because the way this repository
 * counted failures was wrong for a commit.
 *
 * `summariseUnitRun`'s own docblock carries the measurement: japa's error printer crashes on this
 * tree and takes the "Tests N failed" line with it, so the count was being read by counting the error
 * blocks that survived, which answered five over a run with seventeen failures. These cases are what
 * make the replacement a tested fold rather than a line written inline in the runner.
 */
test.group('summariseUnitRun', () => {
  test('it names the failures, which is the number that was being lost', ({ assert }) => {
    const line = summariseUnitRun({
      hasError: true,
      aggregates: { total: 213, passed: 196, failed: 17 },
    })
    assert.include(line, '213 tests')
    assert.include(line, '17 failed')
    assert.include(line, '196 passed')
  })

  test('it prints on a clean run too, so the count has a baseline', ({ assert }) => {
    // A number that appears only on failure is a number nobody has a baseline for, which is half the
    // reason twelve red tests survived a cadence: no run had ever stated its own count out loud.
    const line = summariseUnitRun({
      hasError: false,
      aggregates: { total: 42, passed: 42, failed: 0 },
    })
    assert.include(line, '42 tests')
    assert.include(line, '0 failed')
  })

  test('the optional tallies appear only when they are not zero', ({ assert }) => {
    const quiet = summariseUnitRun({
      hasError: false,
      aggregates: { total: 2, passed: 2, failed: 0, skipped: 0, todo: 0, regression: 0 },
    })
    assert.notInclude(quiet, 'skipped')
    assert.notInclude(quiet, 'todo')
    assert.notInclude(quiet, 'regression')
    const loud = summariseUnitRun({
      hasError: false,
      aggregates: { total: 5, passed: 2, failed: 0, skipped: 1, todo: 1, regression: 1 },
    })
    assert.include(loud, '1 skipped')
    assert.include(loud, '1 todo')
    assert.include(loud, '1 regression')
  })

  test('a missing summary says the run did not finish rather than printing zeroes', ({
    assert,
  }) => {
    // The distinction `decideUnitExit` already makes, kept in the line a reader sees: a run that
    // aborted is not a run that passed, and "0 failed" over an aborted run is exactly the sentence
    // this whole repair exists to stop being printed.
    const line = summariseUnitRun(undefined)
    assert.include(line, 'did not reach a clean end')
    assert.notInclude(line, '0 failed')
  })

  // THE NAMES, added 2026-11-07, which are the half a count could not give. The floor of this suite
  // flickered from five failures to six on a clean tree, was measured four times, and stayed
  // unidentified for a day, because the only thing that would have named the sixth test is the
  // reporter that crashes before it gets there.

  test('it names every failing test, which is what the count alone could not say', ({ assert }) => {
    const line = summariseUnitRun({
      hasError: true,
      aggregates: { total: 611, passed: 605, failed: 6 },
      failedTestsTitles: ['the fifth declared failure', 'the sixth nobody could name'],
    })
    assert.include(line, 'the fifth declared failure')
    assert.include(line, 'the sixth nobody could name')
  })

  test('the harness marker stays on ONE line however many failed', ({ assert }) => {
    // The load-bearing property, because this suite exits 1 on every run by design: the floor is
    // five deliberate failures, so the exit code is not a signal and a run is counted by grepping
    // the marker. A marker repeated per failure would make that count answer the failure count.
    const line = summariseUnitRun({
      hasError: true,
      aggregates: { total: 611, passed: 605, failed: 3 },
      failedTestsTitles: ['one', 'two', 'three'],
    })
    const markers = line.split('\n').filter((l) => l.includes('sol test harness:'))
    assert.lengthOf(markers, 1)
    assert.lengthOf(line.split('\n'), 4)
  })

  test('an ABSENT title list and an EMPTY one are different facts', ({ assert }) => {
    // R6 inside the function written to stop a count from lying. "The summary had no such field" and
    // "nothing failed" are one representation unless something keeps them apart, and the first is a
    // summary that did not come from japa at all.
    const absent = summariseUnitRun({
      hasError: true,
      aggregates: { total: 10, passed: 8, failed: 2 },
    })
    assert.include(absent, 'carried no failedTestsTitles')
    assert.include(absent, '2 failure(s) have no names')

    const empty = summariseUnitRun({
      hasError: true,
      aggregates: { total: 10, passed: 8, failed: 2 },
      failedTestsTitles: [],
    })
    assert.notInclude(empty, 'carried no failedTestsTitles')
    assert.include(empty, 'says 2 failed and 0 title(s) came back')
  })

  test('a clean run with no titles adds no second line', ({ assert }) => {
    const line = summariseUnitRun({
      hasError: false,
      aggregates: { total: 42, passed: 42, failed: 0 },
    })
    assert.lengthOf(line.split('\n'), 1)
    assert.notInclude(line, 'sol failing test')
  })

  test('a tally that disagrees with the names says so instead of printing quietly', ({
    assert,
  }) => {
    // Japa increments `aggregates.failed` and pushes the title in one function, `#markTestAsFailed`,
    // so these two numbers cannot diverge within a run. A disagreement therefore means they came
    // from different runs, and reading past it is how a flake hunt measures the wrong thing.
    const line = summariseUnitRun({
      hasError: true,
      aggregates: { total: 611, passed: 605, failed: 6 },
      failedTestsTitles: ['only one name'],
    })
    assert.include(line, 'only one name')
    assert.include(line, 'says 6 failed and 1 title(s) came back')
    assert.include(line, 'neither should be trusted')
  })

  // ROOT 6 OF THE ROUND OF 2026-11-07, which was a defect in the half above. Japa counts a failure
  // only in `#markTestAsFailed`, so a `group.teardown` throw produced `0 failed` with no name and
  // output byte-identical to a clean baseline, and a `group.setup` throw merely made the total drop.
  // The exit code carries both and rescues nothing, because this suite exits 1 on every run.

  test('an uncounted group failure reaches the TALLY line, not just a later one', ({ assert }) => {
    // It has to be the tally, because the tally is the one line this repository greps. Naming it
    // further down would leave the number a reader checks still reading clean.
    const line = summariseUnitRun({
      hasError: true,
      aggregates: { total: 617, passed: 612, failed: 5 },
      failedTestsTitles: ['one', 'two', 'three', 'four', 'five'],
      failureTree: [
        {
          type: 'suite',
          name: 'unit',
          errors: [],
          children: [
            {
              type: 'group',
              name: 'a group whose teardown threw',
              errors: [{ phase: 'teardown' }],
            },
          ],
        },
      ],
    })
    const tally = line.split('\n')[0]
    assert.include(tally, '1 uncounted group/suite failure(s)')
    assert.include(line, 'unit > a group whose teardown threw')
    assert.include(line, 'japa counted as no test')
  })

  test('a group that merely CONTAINS a failed test is not reported as uncounted', ({ assert }) => {
    // The separator is that japa gives such a group an EMPTY `errors`, so the length test tells "a
    // hook of mine threw" from "something inside me failed and was counted elsewhere". Measured
    // against both shapes rather than assumed.
    const line = summariseUnitRun({
      hasError: true,
      aggregates: { total: 10, passed: 9, failed: 1 },
      failedTestsTitles: ['the failing test'],
      failureTree: [
        {
          type: 'suite',
          name: 'unit',
          errors: [],
          children: [
            {
              type: 'group',
              name: 'a group holding a failed test',
              errors: [],
              children: [{ type: 'test', title: 'the failing test', errors: [{ e: 1 }] }],
            },
          ],
        },
      ],
    })
    assert.notInclude(line, 'uncounted')
    assert.notInclude(line, 'sol failing hook')
    assert.include(line, 'sol failing test: the failing test')
  })

  test('japa saying the run FAILED with nothing named is said out loud', ({ assert }) => {
    // The last resort, and japa's own verdict rather than a structural guess about it: `hasError` is
    // what japa sets the exit code from. This is the shape that would have caught root 6 on the day
    // the first half of this instrument was written.
    const line = summariseUnitRun({
      hasError: true,
      aggregates: { total: 10, passed: 10, failed: 0 },
      failedTestsTitles: [],
      failureTree: [],
    })
    assert.include(line, 'reports the run FAILED and nothing here is named')
    assert.include(line, 'a failure channel this harness cannot see')
  })

  test('a clean run says none of it', ({ assert }) => {
    const line = summariseUnitRun({
      hasError: false,
      aggregates: { total: 10, passed: 10, failed: 0 },
      failedTestsTitles: [],
      failureTree: [],
    })
    assert.lengthOf(line.split('\n'), 1)
    assert.notInclude(line, 'uncounted')
    assert.notInclude(line, 'cannot see')
  })

  test('two failures with one title print twice, because a set would answer one', ({ assert }) => {
    const line = summariseUnitRun({
      hasError: true,
      aggregates: { total: 10, passed: 8, failed: 2 },
      failedTestsTitles: ['the same title twice', 'the same title twice'],
    })
    const named = line.split('\n').filter((l) => l.includes('the same title twice'))
    assert.lengthOf(named, 2)
    assert.notInclude(line, 'came back')
  })
})
