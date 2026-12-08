import { test } from '@japa/runner'
import { setConfig } from '@adonisjs-lasagna/sol'
import { builtInChecks, isDoctorInconclusive } from '@adonisjs-lasagna/sol/health'
import type { DoctorContext } from '@adonisjs-lasagna/sol/health'
import * as module from '../../../../src/metrics_freshness_check.js'

/**
 * The witness for wave 10's `metrics_freshness_check` row, landed on 2026-12-08 as `rewritten` for
 * `docblock-rewrite` and `kernel-api`.
 *
 * WHAT IT HOLDS, and the first of the two is the repair this row exists for. A check that cannot
 * READ answers `could-not-check` and not an issue. The frozen body returned a `DiagnosisIssue` at
 * severity `info` when the read failed, which is an absence arriving as a note on an otherwise
 * healthy run, and the same body answered `metrics_absent` at severity `warn` for a table it had
 * read as empty. Under ISO-13's policy, which this package's own models brought on 2026-12-07, a
 * claimless read of `tenant_metrics` matches NO row rather than failing, so the frozen check would
 * have announced an empty table on every host whose flush is running. The read is a platform
 * session now, and when the session cannot be opened at all the answer says so.
 *
 * A process with no database is exactly that state, which is what makes this a unit test: the
 * session's own ledger row cannot be written, `runAsPlatform` throws, and the assertion is that the
 * check reports an inconclusive outcome rather than inventing `metrics_absent` out of a failure.
 *
 * AND THE SECOND IS THE OPT-IN POSTURE, which is the frozen design's and is load-bearing: a fresh
 * install has no metrics, so a check registered for every host warns for ever. The check is
 * therefore absent from sol's `builtInChecks` and present as a published name a host registers,
 * which is the named export MFT-07 forces beside the default binding.
 *
 * WHAT IT CANNOT WITNESS. That the policy admits the session's read on a real engine is ISO-13's
 * subject and belongs to an integration tier this package does not have; and the staleness
 * arithmetic is sol's `isStale` and `staleDays`, tested where they live.
 */
test.group('metrics | the freshness check reads across tenants or says it could not', (group) => {
  group.setup(() => {
    setConfig({ backofficeSchemaName: 'backoffice' } as never)
  })

  test('it is not a built-in check, so a fresh install is not warned at', ({ assert }) => {
    assert.equal(module.default.name, 'metrics_freshness')
    assert.notInclude(
      builtInChecks.map((check) => check.name),
      'metrics_freshness'
    )
  })

  test('the named export MFT-07 forces is the same check as the default binding', ({ assert }) => {
    assert.strictEqual(module.metricsFreshnessCheck, module.default)
  })

  test('with no database the answer is could-not-check and never metrics_absent', async ({
    assert,
  }) => {
    const outcome = await module.default.run({} as unknown as DoctorContext)

    assert.isTrue(
      isDoctorInconclusive(outcome),
      `expected an inconclusive outcome, got ${JSON.stringify(outcome)}`
    )
    if (isDoctorInconclusive(outcome)) {
      assert.equal(outcome.outcome, 'could-not-check')
      assert.match(outcome.why, /platform read of tenant_metrics/)
    }
  })
})
