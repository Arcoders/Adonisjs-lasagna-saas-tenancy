import { test } from '@japa/runner'
import {
  decideExit,
  decideUnitExit,
  deriveSuiteDirectories,
  isConnectionTerminated,
  resolveSpecImport,
  type SummaryLike,
} from '../../../../src/runner_logic.js'

/**
 * The runner's fragile decision logic, extracted so it is testable without an
 * Ignitor. These are the bits whose silent failure would propagate to every
 * satellite's integration suite: the benign-error filter, the suite-directory
 * derivation, the spec-import classification, and the exit-code recompute
 * (including the zero-tests false-green guard).
 */

const summaryWith = (over: Partial<SummaryLike> = {}): SummaryLike => ({
  hasError: false,
  aggregates: { total: 1 },
  ...over,
})

test.group('isConnectionTerminated', () => {
  test('matches the benign pg teardown race (Error)', ({ assert }) => {
    assert.isTrue(isConnectionTerminated(new Error('Connection terminated unexpectedly')))
  })

  test('matches the benign pg teardown race (string)', ({ assert }) => {
    assert.isTrue(isConnectionTerminated('Connection terminated'))
  })

  test('rejects an unrelated error', ({ assert }) => {
    assert.isFalse(isConnectionTerminated(new Error('relation does not exist')))
  })

  test('matches when a wrapper has PREFIXED the message', ({ assert }) => {
    // This assertion used to read `isFalse`, and that was the bug: knex prepends the
    // failing SQL to a query error, so the orphaned query-builder rejection this
    // helper exists to swallow never matched the old start-anchored pattern, and the
    // run exited 1 with every test passing. Both real shapes must match.
    assert.isTrue(isConnectionTerminated('pg: Connection terminated'))
    assert.isTrue(
      isConnectionTerminated(
        new Error('select * from "tenant_x"."notes" - Connection terminated unexpectedly')
      )
    )
  })

  test('still rejects a message that merely mentions the phrase mid-sentence', ({ assert }) => {
    // The anchor moved to the end, it did not disappear. A sentence that goes on to
    // say something else is not the teardown race.
    assert.isFalse(
      isConnectionTerminated('Connection terminated handling is covered by another test')
    )
  })

  test('finds the phrase down a cause chain', ({ assert }) => {
    // pg wraps, knex wraps again, and the string that names the condition is often
    // not the outermost one.
    const wrapped = new Error('insert into "audit" failed', {
      cause: new Error('Connection terminated unexpectedly'),
    })
    assert.isTrue(isConnectionTerminated(wrapped))
  })

  test('finds it inside an AggregateError branch', ({ assert }) => {
    const aggregate = new AggregateError(
      [new Error('unrelated'), new Error('Connection terminated')],
      'several failures'
    )
    assert.isTrue(isConnectionTerminated(aggregate))
  })

  test('a deep chain of unrelated causes is still not a match', ({ assert }) => {
    // ANTI-INERT for the walk: it must find the phrase, not merely tolerate depth.
    let deep = new Error('root cause: relation does not exist')
    for (let i = 0; i < 5; i++) deep = new Error(`layer ${i}`, { cause: deep })
    assert.isFalse(isConnectionTerminated(deep))
  })

  test('handles non-Error, non-string input', ({ assert }) => {
    assert.isFalse(isConnectionTerminated(undefined))
    assert.isFalse(isConnectionTerminated({ message: 'Connection terminated' }))
    assert.isFalse(isConnectionTerminated(42))
  })
})

test.group('deriveSuiteDirectories', () => {
  test('strips the trailing glob to the directory', ({ assert }) => {
    assert.deepEqual(deriveSuiteDirectories(['tests/integration/**/*.spec.ts']), [
      'tests/integration',
    ])
  })

  test('maps every glob independently', ({ assert }) => {
    assert.deepEqual(deriveSuiteDirectories(['a/**/*.spec.ts', 'b/c/**/*.spec.ts']), ['a', 'b/c'])
  })

  test('passes a glob with no /** segment through unchanged', ({ assert }) => {
    assert.deepEqual(deriveSuiteDirectories(['tests/integration']), ['tests/integration'])
  })

  test('falls back to tests/integration when stripping leaves an empty string', ({ assert }) => {
    // A leading-slash glob strips entirely; without the guard this would yield
    // an empty directory and silently match nothing.
    assert.deepEqual(deriveSuiteDirectories(['/**/*.spec.ts']), ['tests/integration'])
  })
})

test.group('resolveSpecImport', () => {
  const fixtureRoot = new URL('file:///app/packages/core/tests/fixtures/')

  test('resolves a ./-relative spec against the fixture root', ({ assert }) => {
    // `./` is relative to the fixtures/ directory itself (the base ends in `/`).
    assert.equal(
      resolveSpecImport('./tests/integration/foo.spec.ts', fixtureRoot),
      'file:///app/packages/core/tests/fixtures/tests/integration/foo.spec.ts'
    )
  })

  test('resolves a ../-relative spec against the fixture root', ({ assert }) => {
    assert.equal(
      resolveSpecImport('../other/bar.spec.ts', fixtureRoot),
      'file:///app/packages/core/tests/other/bar.spec.ts'
    )
  })

  test('returns a bare specifier unchanged', ({ assert }) => {
    assert.equal(resolveSpecImport('@japa/runner', fixtureRoot), '@japa/runner')
  })
})

test.group('decideExit', () => {
  const base = {
    sawNonBenignProcessError: false,
    runnerEnded: true,
    summary: summaryWith() as SummaryLike | undefined,
    currentExitCode: 0,
    allowEmpty: false,
    suiteGlobs: ['tests/integration/**/*.spec.ts'],
    fixtureRoot: 'file:///app/fixture/',
    cwd: '/app/packages/sso',
  }

  test('clean pass downgrades a lingering exit-1 to 0', ({ assert }) => {
    const out = decideExit({ ...base, currentExitCode: 1, summary: summaryWith() })
    assert.deepEqual(out, { code: 0 })
  })

  test('a non-benign process error always fails, even with a passing summary', ({ assert }) => {
    const out = decideExit({
      ...base,
      sawNonBenignProcessError: true,
      summary: summaryWith({ aggregates: { total: 0 } }),
    })
    assert.equal(out.code, 1)
    assert.isUndefined(out.reason)
  })

  test('a test failure preserves japa exit code', ({ assert }) => {
    const out = decideExit({
      ...base,
      currentExitCode: 1,
      summary: summaryWith({ hasError: true }),
    })
    assert.deepEqual(out, { code: 1 })
  })

  test('an early abort (runner never ended) preserves japa exit code', ({ assert }) => {
    const out = decideExit({ ...base, runnerEnded: false, currentExitCode: 1, summary: undefined })
    assert.deepEqual(out, { code: 1 })
  })

  test('an unreadable summary preserves japa exit code', ({ assert }) => {
    const out = decideExit({ ...base, currentExitCode: 7, summary: undefined })
    assert.deepEqual(out, { code: 7 })
  })

  test('zero tests fails loud with a diagnostic reason', ({ assert }) => {
    const out = decideExit({
      ...base,
      currentExitCode: 0,
      summary: summaryWith({ aggregates: { total: 0 } }),
    })
    assert.equal(out.code, 1)
    assert.match(out.reason ?? '', /0 tests ran/)
    assert.match(out.reason ?? '', /tests\/integration\/\*\*\/\*\.spec\.ts/)
    assert.match(out.reason ?? '', /\/app\/packages\/sso/)
    assert.match(out.reason ?? '', /allowEmpty:true/)
  })

  test('allowEmpty lets a zero-test run pass', ({ assert }) => {
    const out = decideExit({
      ...base,
      allowEmpty: true,
      summary: summaryWith({ aggregates: { total: 0 } }),
    })
    assert.deepEqual(out, { code: 0 })
  })
})

/**
 * The UNIT runner's fold. Its whole reason to exist separately from `decideExit`
 * is the branch it does NOT have, so the load-bearing test here is the one that
 * proves a clean pass is never downgraded to 0. Reintroducing that downgrade is
 * the one-line mutation that would put the unit runner back to swallowing an
 * unexplained exit 1, which is the failure nobody could name for want of any
 * record of it.
 */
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
