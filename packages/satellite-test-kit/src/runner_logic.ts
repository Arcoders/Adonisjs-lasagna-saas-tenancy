// Pure decision logic for the integration runner, extracted so it is
// unit-testable WITHOUT an Ignitor and SAFE to import before the app boots.
//
// This module imports nothing from `@adonisjs/*`, lucid, the app, or `@japa/*`.
// That is the same discipline behind reporting's `guard.ts`/`validate.ts`: the
// app-service modules top-level-`await app.booted(...)` and throw when imported
// pre-boot, so the fragile bits of `run_integration_suite.ts` live here as plain
// functions over plain values.

/**
 * Minimal structural shape of japa's `RunnerSummary` (`@japa/core`). Declared
 * locally so this module stays dependency-free; the caller passes the result of
 * `runner.getSummary()`, which is structurally compatible. `aggregates.total`
 * counts every registered test including skipped/todo ones.
 */
export interface SummaryLike {
  hasError: boolean
  aggregates: { total: number; skipped?: number }
}

/**
 * Lucid drains the pg pool whenever a connection is released. That happens at
 * `app.terminate()`, but also when a per-tenant pool idle-closes or a schema is
 * dropped in a group teardown mid-suite. A query in flight at that moment
 * rejects with `Error: Connection terminated` (pg/lib/client.js, from the socket
 * `end` listener), and pg surfaces the same condition on the Client `'error'`
 * event when no query is queued. The originating caller is almost always a
 * fire-and-forget DB write from an event listener whose handler returned before
 * the write resolved, so the rejection has no `.catch()` and Node escalates it
 * to the process, flipping the exit code to 1 even though every test passed.
 *
 * This is never a real test signal. A query a test depends on is awaited and
 * fails that test's assertion directly; only orphaned, un-awaited writes reach
 * the process-level handlers. So callers swallow this one specific error wherever
 * it fires and rethrow everything else.
 */
const CONNECTION_TERMINATED = /Connection terminated(?: unexpectedly)?\.?\s*$/
/** Cheap cycle and depth guard: a cause chain this deep is a bug, not a teardown race. */
const MAX_CAUSE_DEPTH = 10

/**
 * Every message in an error's `cause` chain, including the branches of an
 * `AggregateError`. pg wraps, knex wraps again, and the string that names the
 * condition is often not the outermost one.
 */
function* messageChain(reason: unknown, depth = 0): Generator<string> {
  if (depth > MAX_CAUSE_DEPTH) return
  if (typeof reason === 'string') {
    yield reason
    return
  }
  if (!(reason instanceof Error)) return
  yield reason.message
  if (reason instanceof AggregateError && Array.isArray(reason.errors)) {
    for (const inner of reason.errors) yield* messageChain(inner, depth + 1)
  }
  if (reason.cause !== undefined && reason.cause !== null) {
    yield* messageChain(reason.cause, depth + 1)
  }
}

export function isConnectionTerminated(reason: unknown): boolean {
  for (const message of messageChain(reason)) {
    // Anchored at the END, not the start. knex prepends the failing SQL to a query
    // error's message ("select * from x - Connection terminated unexpectedly"), so a
    // start anchor missed exactly the orphaned query-builder rejection this exists
    // for, and the run exited 1 with every test green.
    if (CONNECTION_TERMINATED.test(message.trim())) return true
  }
  return false
}

/**
 * Derive the suite directories from the suite globs by stripping a trailing
 * `/**...` segment, mirroring core's rewrite. A leading-slash glob such as
 * `/**\/*.spec.ts` strips to an empty string; fall back to `tests/integration`
 * in that case so the suite definition keeps a usable directory.
 */
export function deriveSuiteDirectories(globs: string[]): string[] {
  return globs.map((glob) => {
    const stripped = glob.replace(/\/\*\*.*$/, '')
    return stripped === '' ? 'tests/integration' : stripped
  })
}

/**
 * Classify a spec path into the specifier the runner should `import()`. A
 * `./`- or `../`-relative path resolves against the fixture root (the spec lives
 * in the calling package, but the importer runs from the fixture); a bare
 * specifier (a third-party or peer module) is imported as-is. Returns the
 * string to import so this stays pure; the caller wraps it in `import(...)`.
 */
export function resolveSpecImport(filePath: string, fixtureRoot: URL): string {
  if (filePath.startsWith('./') || filePath.startsWith('../')) {
    return new URL(filePath, fixtureRoot).href
  }
  return filePath
}

/**
 * Fold the final process exit code from real signals only. @japa/runner's
 * exceptions monitor flips the run to exit 1 on ANY unhandled rejection,
 * including the benign "Connection terminated" teardown race, so the caller lets
 * japa set its code and then calls this to recompute the authoritative one.
 *
 * Order matters: the zero-tests guard must precede the clean-pass downgrade,
 * because a run with 0 tests also reports `hasError:false` and would otherwise be
 * downgraded to exit 0 (a silent green on a broken `suiteGlobs`/`cwd`).
 */
export function decideExit(input: {
  sawNonBenignProcessError: boolean
  runnerEnded: boolean
  summary: SummaryLike | undefined
  currentExitCode: number
  allowEmpty: boolean
  suiteGlobs: string[]
  fixtureRoot: string
  cwd: string
  /**
   * Fail the run if ANY test self-skipped. Off by default, because a dev without
   * infrastructure should not be blocked. A job that has declared the tier
   * mandatory turns it on, and then a skip is a failure rather than a quiet pass.
   *
   * Tier-neutral on purpose. Three tiers set it now from three different env
   * gates (REQUIRE_REAL_PG, REQUIRE_FAULT_INFRA, REQUIRE_EVAL_SET), so the
   * failure it prints cannot name faults: an evaluation run told to provide
   * "the infrastructure" for a missing corpus sends the reader to the wrong
   * problem. What names the specific prerequisite is the per-site
   * `failLoudIf*Required` helper.
   */
  requireNoSkips?: boolean
}): { code: number; reason?: string } {
  const { sawNonBenignProcessError, runnerEnded, summary, currentExitCode, allowEmpty } = input

  // A non-benign process error (or a rejected run) always fails.
  if (sawNonBenignProcessError) return { code: 1 }

  // A skipped test is HONEST about itself (unlike an `assert.isTrue(true)`), but a
  // run that was declared mandatory and skipped half its files still reports success,
  // and success is the thing being claimed falsely. Checked here, once, rather than
  // in each spec: a per-spec assertion only covers the specs somebody remembered to
  // wire, and the tier grew from 2 files to 11 without anyone re-wiring it.
  const skipped = summary?.aggregates.skipped ?? 0
  if (input.requireNoSkips === true && runnerEnded && skipped > 0) {
    return {
      code: 1,
      reason:
        `satellite-test-kit: ${skipped} test(s) self-skipped on a run that was declared ` +
        `mandatory. Whatever this tier could not reach IS the test, so a run that ` +
        `skipped it is not a run that passed. Provide what it needs, or do not declare ` +
        `the run mandatory.`,
    }
  }

  // Fail loud when the run completed but matched zero specs. Self-skipping specs
  // still register (they count in aggregates.total), so this only trips on a
  // glob that matched no files.
  if (runnerEnded && summary !== undefined && summary.aggregates.total === 0 && !allowEmpty) {
    return {
      code: 1,
      reason:
        `satellite-test-kit: 0 tests ran. No spec matched ${input.suiteGlobs.join(', ')} ` +
        `from ${input.cwd} (fixtureRoot ${input.fixtureRoot}). ` +
        `Check suiteGlobs/fixtureRoot, or pass allowEmpty:true.`,
    }
  }

  // Downgrade japa's exit code to 0 only when the run reached a clean end with
  // every test passing: the lingering exit-1 can then only be the benign
  // "Connection terminated" teardown race.
  if (runnerEnded && summary !== undefined && summary.hasError === false) {
    return { code: 0 }
  }

  // Test failures (hasError), early aborts (runnerEnded false), or an unreadable
  // summary keep japa's own exit code.
  return { code: currentExitCode }
}

/**
 * The same fold for the UNIT runner, and deliberately not {@link decideExit}.
 *
 * The two differ in the one branch that matters. `decideExit` downgrades japa's
 * exit code to 0 on a clean pass, because on the integration path a lingering
 * exit 1 can only be the benign "Connection terminated" teardown race. Nothing on
 * the unit path touches a database, so no process-level rejection there is benign,
 * and reusing the downgrade would make the unit runner hide exactly the class of
 * failure this exists to surface: a run that exits 1 with every test green and no
 * word about why. That happened once, left no evidence, and could not be
 * reproduced in seventeen runs precisely because nothing recorded it.
 *
 * The zero-tests guard is the same rule, and it was missing on the path every
 * package's `bin/test.ts` actually uses: a broken glob or a wrong cwd matched no
 * specs, japa reported no error, and the run exited 0 having verified nothing.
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
        'satellite-test-kit: the unit run raised a process-level error. Nothing in a unit ' +
        'suite talks to a database, so there is no benign teardown race to excuse it. The ' +
        'cause was printed above, at the moment it fired.',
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
        `satellite-test-kit: 0 tests ran. No spec matched ${input.suiteGlobs.join(', ')} ` +
        `from ${input.cwd}. Check the globs and the working directory, or pass ` +
        `allowEmpty:true.`,
    }
  }

  // Everything else keeps japa's own code. There is no downgrade branch on purpose.
  return { code: input.currentExitCode }
}
