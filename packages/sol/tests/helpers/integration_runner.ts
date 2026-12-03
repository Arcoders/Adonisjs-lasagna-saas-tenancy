// The integration suite's runner entry, the sibling of `runner_entries.ts` and deliberately not a
// branch inside it.
//
// `runIntegrationSuite` IS NAMED IN THE PRESENT TENSE BY THREE CARRIED MODULES AND WAS WRITTEN IN
// NONE. `real_pg.ts`, `fault_infra.ts` and `required_run.ts` each describe a `requireNoSkips` option
// of this function as the tier-wide mechanism their own per-site helpers cannot be, and
// `runner_logic.ts`'s `decideUnitExit` describes its exit fold. In the frozen monorepo it is 270
// lines against an application fixture of twenty files that the carry never included, so for eleven
// weeks four committed docblocks explained a module nobody could open. This is that name with the
// user's decision of 2026-12-02 behind it: a thin harness and no app fixture, which is reachable
// because every writer sol publishes takes its database through a two-method seam.
//
// THE TWO THINGS IT DOES THAT THE UNIT RUNNER DOES NOT, and both are refusals. It connects to the
// cluster ONCE before configuring japa and exits 2 when it cannot, because a tier with no engine
// verifies nothing and `exit 2` is this repository's code for "I could not see my subject" as
// distinct from "I saw it and found something". And it fails a run in which anything was SKIPPED,
// which is the `requireNoSkips` property, with no env var to turn it on: the carried arrangement is
// opt-in through `REQUIRE_REAL_PG`, so the posture every developer run got by default was the one
// its own header calls "green is not the same as verified".
//
// Both decisions are in `integration_policy.ts` as pure functions with unit specs, so this file is
// wiring. That split is the one `runner_entries.ts` already has with `runner_logic.ts`, and it is
// what lets the refusal be witnessed by a suite that needs no cluster to run.

import { configure, processCLIArgs, run } from '@japa/runner'
import { assert } from '@japa/assert'
import { guaranteeGlobs, type GuaranteeGlobsOptions } from './guarantees.js'
import { resolveOrderedSpecFiles } from './spec_order.js'
import { decideIntegrationExit } from './integration_policy.js'
import { describeTarget } from './integration_policy.js'
import { IntegrationClusterUnreachable, openCluster } from './integration_pg.js'

/** What japa's summary gives this runner, narrowed to the four numbers the fold reads. */
interface IntegrationSummaryLike {
  readonly aggregates: {
    readonly total: number
    readonly failed?: number
    readonly skipped?: number
    readonly passed?: number
  }
  readonly failedTestsTitles?: string[]
  readonly hasError?: boolean
}

/**
 * The tally line, with its OWN marker.
 *
 * `sol integration harness:` and never `sol test harness:`, which is root 13 of the round of
 * 2026-11-07 applied before it can happen again: the unit tally's marker is how a RUN is counted
 * when an exit code cannot be read, and a second emitter of the same marker makes `grep -c` answer
 * two for one run. The failing titles carry their own marker for the same reason, so a reader
 * greps names out of either tier without the two mixing.
 */
export function summariseIntegrationRun(summary: IntegrationSummaryLike | undefined): string {
  if (summary === undefined) {
    return 'sol integration harness: no summary, so the run did not reach a clean end. Read the output above.'
  }
  const a = summary.aggregates
  const parts = [`${a.passed ?? 0} passed`, `${a.failed ?? 0} failed`]
  if ((a.skipped ?? 0) > 0) parts.push(`${a.skipped} skipped`)
  const lines = [`sol integration harness: ${a.total} tests, ${parts.join(', ')}.`]
  for (const title of summary.failedTestsTitles ?? []) {
    lines.push(`sol integration failing test: ${title}`)
  }
  return lines.join('\n')
}

/**
 * Run the integration suite, or refuse.
 *
 * It is `async` where the unit runner is not, because the cluster check has to finish before japa is
 * configured: a refusal raised from inside a spec would already have been printed once per file and
 * whatever ran before it would have reported a pass.
 */
export async function runIntegrationSuite(options: GuaranteeGlobsOptions = {}): Promise<void> {
  processCLIArgs(process.argv.splice(2))
  const globs = guaranteeGlobs(options).integration
  const cwd = process.cwd()

  if (globs.length === 0) {
    console.error(
      'sol integration harness: no integration tier was named, so this run would select nothing. ' +
        'Pass integrationTiers, which tests/helpers/suite.ts declares for this package.'
    )
    process.exitCode = 2
    return
  }

  // THE CLUSTER FIRST, AND ITS HANDLE IS CLOSED AGAIN IMMEDIATELY. This connection exists to answer
  // one question, is there an engine, and each spec opens its own fixture afterwards: a handle held
  // open across the whole run is the lingering connection the exit fold deliberately has no branch
  // to excuse.
  let target: string
  try {
    const opened = await openCluster()
    target = describeTarget(opened.target)
    await opened.client.end()
  } catch (error) {
    if (error instanceof IntegrationClusterUnreachable) {
      console.error(error.message)
      process.exitCode = 2
      return
    }
    throw error
  }
  console.error(`sol integration harness: cluster ${target}, tiers ${globs.join(', ')}`)

  let sawProcessError = false
  const onProcessError = (reason: unknown): void => {
    sawProcessError = true
    console.error('[sol] integration run: process-level error, printed where it fired:')
    console.error(reason)
  }
  process.on('unhandledRejection', onProcessError)
  process.on('uncaughtException', onProcessError)

  let capturedRunner: { getSummary(): IntegrationSummaryLike } | undefined
  let runnerEnded = false
  const captureRunner = ({ runner, emitter }: { runner: any; emitter: any }): void => {
    capturedRunner = runner
    emitter.on('runner:end', () => {
      runnerEnded = true
    })
  }

  configure({
    files: () => resolveOrderedSpecFiles(globs, cwd),
    plugins: [assert(), captureRunner],
    // THE TIMEOUT IS DECLARED HERE AND THE DEFAULT IS WHY. Japa allows a test two seconds, which is
    // the right number for a unit suite and is less than one fixture in this tier takes: each spec
    // creates a database and two roles, installs forty-odd rendered statements and drops all of it
    // again. The tier's first green run was inside two seconds per test and the second was not, so
    // the default was a flake waiting for a slower machine rather than a bound anybody chose. A
    // timeout is still a FAILURE and never a skip, so the posture above is unchanged by raising it.
    timeout: 60_000,
  })

  await Promise.resolve(run()).finally(() => {
    let summary: IntegrationSummaryLike | undefined
    try {
      summary = capturedRunner?.getSummary()
    } catch {
      summary = undefined
    }
    console.error(summariseIntegrationRun(summary))

    const { code, reason } = decideIntegrationExit({
      sawProcessError,
      runnerEnded,
      total: summary?.aggregates.total ?? 0,
      failed: summary?.aggregates.failed ?? 0,
      skipped: summary?.aggregates.skipped ?? 0,
      currentExitCode: Number(process.exitCode ?? 0),
      globs,
      cwd,
    })
    if (reason !== undefined) console.error(reason)
    process.exitCode = code
  })
}
