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
 * carries. Every case below is byte-identical to the frozen one; what changed is which groups are
 * here. The dropped groups are carried by wave 2 with the functions they cover, and a carried spec
 * that changes without an invariant authorising it is what `20-execution.md`'s R8 and the wave-2
 * cross-repository diff exist to make visible.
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
})
