import { test } from '@japa/runner'
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * The unit runner's WIRING, driven end to end in a child process.
 *
 * `decideUnitExit` is a pure fold and it is exhaustively unit-tested, but every one
 * of those cases passes `runnerEnded` and `sawProcessError` as literals. Both are
 * produced here, by an emitter subscription and two `process.on` handlers that no
 * spec touched and that the kit's coverage config does not include. So the fold could
 * be perfect while the thing feeding it was deleted, and the defect the fold exists to
 * prevent — a suite that matches no specs and exits 0 having verified nothing — would
 * come straight back with all eight fold cases green.
 *
 * That cannot be checked by reading the source. A scan proves what a call site says,
 * never what it means. The only honest observation is the exit code of a real run, so
 * these spawn one: a throwaway package with its own spec files, `runUnitSuite` called
 * against it, and the process's status read.
 */

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '../../../..')
const entryUrl = pathToFileURL(join(packageRoot, 'tests/helpers/runner_entries.js')).href

/** A throwaway package inside the repo, so node resolves @japa/* from the root. */
function scratchRun(options: { specs: Record<string, string>; allowEmpty?: boolean }): {
  status: number
  stderr: string
  stdout: string
} {
  const dir = join(
    packageRoot,
    `.tmp-runner-wiring-${process.pid}-${Math.random().toString(36).slice(2)}`
  )
  try {
    for (const [relative, source] of Object.entries(options.specs)) {
      const file = join(dir, relative)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, source, 'utf8')
    }
    mkdirSync(dir, { recursive: true })
    const driver = join(dir, 'drive.ts')
    writeFileSync(
      driver,
      `import { runUnitSuite } from ${JSON.stringify(entryUrl)}\n` +
        `runUnitSuite({ allowEmpty: ${options.allowEmpty === true} })\n`,
      'utf8'
    )

    const result = spawnSync(process.execPath, ['--import', 'tsx', driver], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, FORCE_COLOR: '0' },
    })
    return {
      status: result.status ?? -1,
      stderr: result.stderr ?? '',
      stdout: result.stdout ?? '',
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const PASSING = `import { test } from '@japa/runner'
test.group('scratch', () => {
  test('passes', ({ assert }) => { assert.equal(1, 1) })
})
`

test.group('behavior: the unit runner wiring, as a process', () => {
  test('a run that matched no spec files exits 1 and says why', ({ assert }) => {
    // The defect this whole entry point was written to close. It needs `runnerEnded`,
    // which only exists because of the `runner:end` subscription: delete that line and
    // the zero-spec branch becomes unreachable, japa reports no error, and this exits
    // 0. Every pure-fold case stays green through that mutation.
    const run = scratchRun({ specs: {} })

    assert.equal(run.status, 1, 'a suite that verified nothing must not report success')
    assert.include(run.stderr + run.stdout, '0 tests ran')
  }).timeout(60_000)

  test('a passing suite exits 0', ({ assert }) => {
    // The other anti-inert half. A runner that always exits 1 satisfies the first case
    // and is useless.
    const run = scratchRun({
      specs: { 'tests/@guarantees/behavior/unit/scratch.spec.ts': PASSING },
    })

    assert.equal(run.status, 0, run.stderr)
  }).timeout(60_000)

  test('an unhandled rejection fails the run and is printed where it fired', ({ assert }) => {
    // The second producer nothing observed: `process.on('unhandledRejection')`. Japa's
    // own monitor flips the exit code without naming the cause, which is how a red run
    // could say nothing at all. Deleting the handler leaves the run red but silent, so
    // the assertion is on the TEXT, not only on the status.
    const run = scratchRun({
      specs: {
        'tests/@guarantees/behavior/unit/scratch.spec.ts':
          `import { test } from '@japa/runner'\n` +
          `test.group('scratch', () => {\n` +
          `  test('leaks a rejection', ({ assert }) => {\n` +
          `    void Promise.reject(new Error('SENTINEL_LEAKED_REJECTION'))\n` +
          `    assert.equal(1, 1)\n` +
          `  })\n` +
          `})\n`,
      },
    })

    const output = run.stderr + run.stdout
    assert.notEqual(run.status, 0, 'a leaked rejection must not pass silently')
    assert.include(output, 'SENTINEL_LEAKED_REJECTION')
    // The two lines above are NOT enough, and the first draft of this test stopped
    // there and was decorative: with the handler deleted, node has no
    // `unhandledRejection` listener, falls back to its default throw, prints the same
    // reason and exits non-zero all by itself. Both assertions passed against the
    // mutant. Registering a listener is precisely what suppresses that default, so
    // the only honest evidence that OUR handler ran is text only it emits — and the
    // exit reason below, which `decideUnitExit` produces solely when the flag it sets
    // is true.
    assert.include(
      output,
      '[sol] unit run: process-level error',
      'the handler has to be the thing that caught it, not node falling back'
    )
    assert.include(output, 'no benign teardown race to excuse it')
  }).timeout(60_000)

  test('an uncaught exception fails the run and is printed where it fired', ({ assert }) => {
    // The OTHER half of the handler pair, and it was watched by nothing. The closing round of
    // 2026-09-20 deleted `process.on('uncaughtException', onProcessError)` and the whole suite
    // stayed green, which restores exactly the defect `runner_logic.ts` names in its own docblock:
    // a run that exits non-zero with every test green and no word about why, which happened once
    // and could not be reproduced in seventeen runs because nothing recorded it.
    const run = scratchRun({
      specs: {
        'tests/@guarantees/behavior/unit/scratch.spec.ts':
          `import { test } from '@japa/runner'\n` +
          `test.group('scratch', () => {\n` +
          `  test('leaks a throw off the stack', ({ assert }) => {\n` +
          `    setTimeout(() => { throw new Error('SENTINEL_UNCAUGHT_THROW') }, 0)\n` +
          `    assert.equal(1, 1)\n` +
          `  })\n` +
          `})\n`,
      },
    })

    const output = run.stderr + run.stdout
    assert.notEqual(run.status, 0, 'an uncaught throw must not pass silently')
    assert.include(output, 'SENTINEL_UNCAUGHT_THROW')
    // Same argument as the case above: node's default handler prints the reason and exits non-zero
    // by itself, so the only honest evidence that OURS ran is text only it emits.
    assert.include(
      output,
      '[sol] unit run: process-level error',
      'the handler has to be the thing that caught it, not node falling back'
    )
    assert.include(output, 'no benign teardown race to excuse it')
  }).timeout(60_000)
})
