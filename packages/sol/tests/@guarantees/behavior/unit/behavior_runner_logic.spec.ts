import { test } from '@japa/runner'
import { decideUnitExit, type SummaryLike } from '../../../helpers/runner_logic.js'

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
