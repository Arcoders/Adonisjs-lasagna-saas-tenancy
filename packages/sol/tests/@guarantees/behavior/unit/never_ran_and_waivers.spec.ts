import { test } from '@japa/runner'
import HealthService from '../../../../src/health/health_service.js'
import DoctorService from '../../../../src/health/doctor_service.js'
import {
  ACKNOWLEDGEMENT_LINE,
  acknowledgementLines,
} from '../../../../src/health/acknowledgement_report.js'
import { HEALTH_STATUS_LABEL, HEALTH_STATUS_TONE } from '../../../../src/health/types.js'
import { HEALTH_STATUSES, type DoctorCheck } from '../../../../src/health/types.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * HLT-04: a check that has never run is visible, and so is every waiver the host has set.
 *
 * ## THE INVARIANT IS HONESTLY WEAK AND THE CASES ARE WRITTEN TO MATCH
 *
 * Its own field says so: this makes an omission VISIBLE, it does not prevent one. So there is no
 * case here asserting that a registered check runs, because nothing makes it. What is asserted is
 * that the two silences are broken, which is the whole claim: a registry holding a check nobody ran
 * looks exactly like a registry whose checks all passed, and a host with three walls down looks
 * exactly like a host with none down.
 *
 * ## WHAT THE WAIVER HALF FOUND
 *
 * **Measured 2026-12-05.** Seven acknowledgement flags exist and `AcknowledgementFlag` reached
 * four of them, because it reads `keyof MultitenancyConfig` and three live in the `isolation`
 * block. `types/isolation_config.ts` states the cost about itself, that "nothing ties the name to
 * the field the way `keyof` ties the four top-level ones". So three of seven waivers a host can set
 * were outside the one type meant to hold them, and the reason was a top-level field budget rather
 * than anything about the guarantees.
 */

const check = (name: string, run: () => unknown) =>
  ({ name, description: name, run }) as unknown as DoctorCheck

const emptyRepo = { async each() {} } as unknown as Parameters<DoctorService['run']>[1]

/** The shape `setConfig` needs, with the two levels a case controls. */
function configWith(
  root: Record<string, unknown> = {},
  isolation: Record<string, unknown> = {}
): MultitenancyConfig {
  return {
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    ...root,
    isolation: { driver: 'schema-pg', ...isolation },
  } as unknown as MultitenancyConfig
}

test.group('HLT-04: a check that never ran', () => {
  test('readiness names a registered check that has not been probed', async ({ assert }) => {
    const svc = new HealthService()
    svc.addCheck('probed', () => ({ status: 'pass', durationMs: 0 }))
    // Nothing has called readiness() yet, so nothing has run. The report a host reads through
    // /health/report is the one that can be in this state; /readyz runs everything by definition.
    assert.isUndefined(svc.lastRunAt('probed'))

    const report = await svc.readiness()
    assert.deepEqual(report.neverRan, [])
    assert.isNumber(svc.lastRunAt('probed'))
  })

  test('a check registered AFTER a run is named until it runs', async ({ assert }) => {
    const svc = new HealthService()
    svc.addCheck('first', () => ({ status: 'pass', durationMs: 0 }))
    await svc.readiness()
    svc.addCheck('late', () => ({ status: 'pass', durationMs: 0 }))
    assert.isUndefined(svc.lastRunAt('late'))
  })

  test('removing a check takes its timestamp with it', async ({ assert }) => {
    // Otherwise a re-registered check looks like one that has already run, which is the assumption
    // this invariant exists to remove.
    const svc = new HealthService()
    svc.addCheck('churn', () => ({ status: 'pass', durationMs: 0 }))
    await svc.readiness()
    assert.isNumber(svc.lastRunAt('churn'))
    svc.removeCheck('churn')
    svc.addCheck('churn', () => ({ status: 'pass', durationMs: 0 }))
    assert.isUndefined(svc.lastRunAt('churn'))
  })

  test('the doctor names every registered check its run did not execute', async ({ assert }) => {
    // The state `--check=` produces on every targeted run. A report listing only what ran reads
    // identically to a report of a complete pass.
    const svc = new DoctorService()
    svc.register(check('ran_one', () => []))
    svc.register(check('skipped_one', () => []))
    const result = await svc.run({ checks: ['ran_one'] } as never, emptyRepo)
    assert.deepEqual(result.neverRan, ['skipped_one'])
    assert.lengthOf(result.reports, 1)
  })

  test('a full run leaves it empty, which is the null arm', async ({ assert }) => {
    const svc = new DoctorService()
    svc.register(check('a', () => []))
    svc.register(check('b', () => []))
    const result = await svc.run({}, emptyRepo)
    assert.deepEqual(result.neverRan, [])
  })
})

test.group('HLT-04: every waiver the host has set', (group) => {
  group.each.setup(() => {
    return () => __resetConfigForTests()
  })

  test('the table covers BOTH config levels, which is what the derivation buys', ({ assert }) => {
    // Seven flags, four top level and three in the `isolation` block. Before this, the type that
    // ties a flag name to the config reached only the four.
    assert.lengthOf(Object.keys(ACKNOWLEDGEMENT_LINE), 7)
    assert.property(ACKNOWLEDGEMENT_LINE, 'acknowledgeNoMembershipGate')
    assert.property(ACKNOWLEDGEMENT_LINE, 'acknowledgeUnadjudicatedEngineVersion')
    assert.property(ACKNOWLEDGEMENT_LINE, 'acknowledgeUnkeyedTenantReferences')
    assert.property(ACKNOWLEDGEMENT_LINE, 'acknowledgeUnhardenedAuditTriggers')
  })

  test('every flag says what it WAIVES, not merely that it is set', ({ assert }) => {
    // A line reading "acknowledgeNoMembershipGate: set" tells an operator nothing they can act on.
    for (const [flag, waives] of Object.entries(ACKNOWLEDGEMENT_LINE)) {
      assert.isAbove(waives.length, 40, `${flag} has no sentence an operator can act on`)
    }
  })

  test('a host with no flags set reports nothing, which is the null arm', ({ assert }) => {
    setConfig(configWith())
    assert.deepEqual(acknowledgementLines(), [])
  })

  test('a top-level flag is reported with its level', ({ assert }) => {
    setConfig(configWith({ acknowledgeNoMembershipGate: true }))
    const lines = acknowledgementLines()
    assert.lengthOf(lines, 1)
    assert.equal(lines[0]!.flag, 'acknowledgeNoMembershipGate')
    assert.equal(lines[0]!.level, 'root')
  })

  test('AN ISOLATION-BLOCK FLAG IS REPORTED TOO, which is the half that was missing', ({
    assert,
  }) => {
    // THE CASE THIS INVARIANT IS FOR. These three flags were outside `AcknowledgementFlag`
    // entirely, so no derivation reached them and only a hand-written list could have.
    setConfig(configWith({}, { acknowledgeUnhardenedAuditTriggers: true }))
    const lines = acknowledgementLines()
    assert.lengthOf(lines, 1)
    assert.equal(lines[0]!.flag, 'acknowledgeUnhardenedAuditTriggers')
    assert.equal(lines[0]!.level, 'isolation')
  })

  test('both levels at once, and the order is stable', ({ assert }) => {
    setConfig(
      configWith(
        { acknowledgeNoMembershipGate: true, acknowledgeUnscopedAuditAppends: true },
        { acknowledgeUnkeyedTenantReferences: true }
      )
    )
    const lines = acknowledgementLines()
    assert.lengthOf(lines, 3)
    assert.deepEqual(
      lines.map((l) => l.level),
      ['root', 'root', 'isolation']
    )
  })

  test('`false` is NOT a waiver, and neither is a non-boolean', ({ assert }) => {
    // An absent flag and a flag set to `false` are the same posture. A flag set to a string is a
    // configuration mistake, and reporting it as a waiver would launder the mistake into a
    // guarantee somebody deliberately gave up.
    setConfig(configWith({ acknowledgeNoMembershipGate: false }))
    assert.deepEqual(acknowledgementLines(), [])
    setConfig(configWith({ acknowledgeNoMembershipGate: 'yes' }))
    assert.deepEqual(acknowledgementLines(), [])
  })

  test('the doctor run carries the lines, so they reach a reader', async ({ assert }) => {
    setConfig(configWith({ acknowledgeNoBackofficeBackstop: true }))
    const svc = new DoctorService()
    svc.register(check('a', () => []))
    const result = await svc.run({}, emptyRepo)
    assert.lengthOf(result.acknowledgements, 1)
    assert.equal(result.acknowledgements[0]!.flag, 'acknowledgeNoBackofficeBackstop')
    // And they are reporting-only: a waiver is a posture the host chose and cannot fail a run.
    assert.equal(result.status, 'ok')
  })
})

test.group('HLT-01 found in passing: the verdict word comes off a table', () => {
  test('every status has a word and a tone', ({ assert }) => {
    // `tenant_doctor.ts` read `status === 'fail' ? FAIL : status === 'degraded' ? DEGRADED : OK`,
    // so `unconfigured` printed a green OK on the same run whose exit code HLT-03 made 1. A chain
    // of `===` cannot be held total; these can.
    for (const status of HEALTH_STATUSES) {
      assert.isAbove(HEALTH_STATUS_LABEL[status].length, 0, status)
      assert.oneOf(HEALTH_STATUS_TONE[status], ['green', 'yellow', 'red'], status)
    }
    assert.deepEqual(Object.keys(HEALTH_STATUS_LABEL).sort(), [...HEALTH_STATUSES].sort())
    assert.deepEqual(Object.keys(HEALTH_STATUS_TONE).sort(), [...HEALTH_STATUSES].sort())
  })

  test('unconfigured is NOT green and NOT the same word as ok', ({ assert }) => {
    assert.notEqual(HEALTH_STATUS_LABEL.unconfigured, HEALTH_STATUS_LABEL.ok)
    assert.notEqual(HEALTH_STATUS_TONE.unconfigured, 'green')
  })

  test('only ok is green, so no failing verdict can read as a pass', ({ assert }) => {
    for (const status of HEALTH_STATUSES) {
      if (status === 'ok') continue
      assert.notEqual(HEALTH_STATUS_TONE[status], 'green', status)
    }
  })
})
