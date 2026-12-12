import { test } from '@japa/runner'
import { collectSnapshot } from '../../../../src/health/unpublished/metrics_collector.js'
import { TENANT_STATUSES } from '../../../../src/types/contracts.js'
import {
  clearSatelliteMetrics,
  registerSatelliteMetrics,
} from '../../../../src/health/satellite_metrics.js'
import { __resetSatelliteMetricDrops } from '../../../../src/health/unpublished/satellite_metric_drops.js'

/**
 * `collectSnapshot`: the scrape must always answer, and the answer must always have every field.
 *
 * ## WHY THE SHAPE IS THE ASSERTION
 *
 * The module states the rule in a comment: "The /metrics endpoint must always respond: it's polled
 * by Prometheus and a hard failure cascades into alerts about the alerting system." Every section
 * is therefore wrapped in its own try block that surfaces zeros and warns. That design has a
 * failure mode a happy-path test never sees: a section whose catch arm forgets to leave its
 * variable initialised hands `renderPrometheus` a snapshot with a missing key, and the renderer
 * iterates `Object.entries(snapshot.tenantsByStatus)` and `snapshot.queues` without guarding, so
 * the degradation that was supposed to be visible becomes a 500 on the metrics endpoint. The
 * section that degraded is then the one an operator cannot see.
 *
 * So the assertion is that the REQUIRED keys of `MetricsSnapshot` are present and of the right kind
 * on a run where every underlying source is unreachable, which in a bare process is every one of
 * them: this spec runs with no app and no config, so the tenant repository resolution, the breaker
 * service and the queue binding all fail and are all caught.
 *
 * ## IT IS NOT APP-BLOCKED, DESPITE THE IMPORT
 *
 * `metrics_collector.ts` imports `@adonisjs/core/services/app`, and the brief this spec was written
 * from called that out as a caveat. Measured 2026-12-12: the only `app` read is inside `warn()`,
 * under a try that falls through to `console.warn`, so the module runs end to end here. The default
 * export of that service module is `undefined` in a process with no app rather than a throwing
 * proxy, which is why `app.container` raises a TypeError the catch arm absorbs. The degradation is
 * audible on stdout during this spec and that is the collector working as designed.
 *
 * ## WHAT IS DELIBERATELY NOT ASSERTED
 *
 * `uptimeSeconds` is derived from a module-level `startedAt`, so its value depends on when the
 * module was first imported in the test process. Pinning a number there would be a flake; what is
 * held is that it is a finite non-negative number, which is the property the gauge needs.
 */

/** The keys `MetricsSnapshot` declares as required, which is what the renderer reads unguarded. */
const REQUIRED_KEYS = [
  'tenantsTotal',
  'tenantsByStatus',
  'circuits',
  'queues',
  'uptimeSeconds',
] as const

test.group('the scrape always answers, with every required field', (group) => {
  group.each.setup(() => {
    clearSatelliteMetrics()
    __resetSatelliteMetricDrops()
    return () => {
      clearSatelliteMetrics()
      __resetSatelliteMetricDrops()
    }
  })

  test('every required key is present when every source is unreachable', async ({ assert }) => {
    // The whole-snapshot assertion, over the run where nothing works. `includeTenants` and
    // `includeQueues` are left at their defaults on purpose: the options exist to SKIP sections, so
    // passing false would test the skip path and quietly stop testing the catch arms.
    const snapshot = await collectSnapshot()
    for (const key of REQUIRED_KEYS) {
      assert.property(snapshot, key, `a degraded collector dropped "${key}" from the snapshot`)
    }
    assert.isNumber(snapshot.tenantsTotal)
    assert.isObject(snapshot.tenantsByStatus)
    assert.isObject(snapshot.circuits)
    assert.isArray(snapshot.queues)
    assert.isTrue(Number.isFinite(snapshot.uptimeSeconds) && snapshot.uptimeSeconds >= 0)
  })

  test('the status histogram is seeded over the WHOLE tenant status vocabulary', async ({
    assert,
  }) => {
    // Not a convenience. A status with no key is a status with no series, and a missing series on a
    // dashboard reads as zero anyway, so the two states would be indistinguishable while one of
    // them means the collector never counted that status at all. The seeding is single-sourced from
    // `TENANT_STATUSES`, so a new status is counted without an edit here, and this holds that the
    // single-sourcing is real rather than a comment above a hand-written list.
    const snapshot = await collectSnapshot()
    for (const status of TENANT_STATUSES) {
      assert.property(snapshot.tenantsByStatus, status, `no bucket for "${status}"`)
      assert.equal(snapshot.tenantsByStatus[status], 0, `"${status}" was counted without a source`)
    }
    assert.lengthOf(
      Object.keys(snapshot.tenantsByStatus),
      TENANT_STATUSES.length,
      'the histogram carries a bucket that is not a tenant status'
    )
    assert.isAbove(
      TENANT_STATUSES.length,
      1,
      'the status vocabulary collapsed, so this measured little'
    )
  })

  test('a section that could not be read reports its zero rather than its absence', async ({
    assert,
  }) => {
    // The three sections whose sources are unreachable here, asserted as EMPTY rather than merely
    // present, because an empty collection is what the renderer needs to emit the family with no
    // series. A `null` or `undefined` in any of them throws out of `renderPrometheus`.
    const snapshot = await collectSnapshot()
    assert.deepEqual(snapshot.circuits, {})
    assert.deepEqual(snapshot.queues, [])
    assert.deepEqual(snapshot.poolSaturation, [])
    assert.deepEqual(
      snapshot.quotaCeilings,
      [],
      'the quota section is the quotas satellite to fill'
    )
  })

  test('skipping a section is not the same as failing to read it, but the shape is', async ({
    assert,
  }) => {
    // The options path, which is what a host with an unreachable database passes. The keys must
    // still be there: a skipped section is a section with nothing in it, not a missing field.
    const snapshot = await collectSnapshot({ includeTenants: false, includeQueues: false })
    for (const key of REQUIRED_KEYS) assert.property(snapshot, key)
    assert.deepEqual(snapshot.queues, [])
    assert.equal(snapshot.tenantsTotal, 0)
  })
})

test.group('ISO-05 and the satellite section are absent rather than empty', (group) => {
  group.each.setup(() => {
    clearSatelliteMetrics()
    __resetSatelliteMetricDrops()
    return () => {
      clearSatelliteMetrics()
      __resetSatelliteMetricDrops()
    }
  })

  test('rlsProtectedSet is ABSENT in a process that never booted sol', async ({ assert }) => {
    // The collector's half of the distinction `metrics_exporter_render.spec.ts` holds at the
    // renderer. It is spread conditionally rather than assigned, so the KEY does not exist, which
    // under `exactOptionalPropertyTypes` is a different state from a key holding `undefined`. A
    // `??` or a plain assignment here would publish three gauges of zero as a measurement nobody
    // made, and the renderer would be right to print them.
    const snapshot = await collectSnapshot()
    assert.notProperty(
      snapshot,
      'rlsProtectedSet',
      'the collector invented an ISO-05 answer in a process that derived none'
    )
  })

  test('the satellite section carries whatever the registry answered, drops included', async ({
    assert,
  }) => {
    // The collector's catch around the registry is a second net behind the registry's own
    // per-satellite isolation, and this is the case that shows the section is wired at all: without
    // it, a collector that silently stopped calling `collectSatelliteMetrics` would be invisible,
    // because an absent `satellites` key is also what an empty registry produces.
    registerSatelliteMetrics('billing', () => [
      { name: 'billing_charges_total', type: 'counter', help: 'charges', samples: [] },
    ])
    const snapshot = await collectSnapshot({ includeTenants: false, includeQueues: false })
    assert.property(snapshot, 'satellites')
    assert.deepEqual(
      (snapshot.satellites?.families ?? []).map((f) => f.name),
      ['billing_charges_total']
    )
  })

  test('and a satellite that throws does not cost the snapshot a field', async ({ assert }) => {
    registerSatelliteMetrics('billing', () => {
      throw new Error('billing is down')
    })
    const snapshot = await collectSnapshot({ includeTenants: false, includeQueues: false })
    for (const key of REQUIRED_KEYS) assert.property(snapshot, key)
    assert.property(snapshot, 'satellites')
    assert.lengthOf(snapshot.satellites?.families ?? ['unset'], 0)
    assert.isAbove(
      snapshot.satellites?.dropped.length ?? 0,
      0,
      'the failure was absorbed without being counted'
    )
  })
})
