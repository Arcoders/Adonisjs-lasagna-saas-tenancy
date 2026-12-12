import { test } from '@japa/runner'
import {
  FORBIDDEN_SATELLITE_LABEL,
  KERNEL_METRIC_PREFIX,
  MAX_SATELLITE_LABEL_VALUE_LENGTH,
  MAX_SATELLITE_METRIC_FAMILIES,
  MAX_SATELLITE_METRIC_SAMPLES,
  clearSatelliteMetrics,
  collectSatelliteMetrics,
  registerSatelliteMetrics,
  registeredSatellites,
} from '../../../../src/health/satellite_metrics.js'
import type {
  SatelliteMetricDropReason,
  SatelliteMetricFamily,
  SatelliteMetricsCollector,
  SatelliteMetricsSnapshot,
} from '../../../../src/health/satellite_metrics.js'
import { __resetSatelliteMetricDrops } from '../../../../src/health/unpublished/satellite_metric_drops.js'

/**
 * The satellite metrics seam: a privileged position, so every refusal is COUNTED.
 *
 * ## WHAT THIS SPEC IS FOR
 *
 * A satellite writing into the operator's Prometheus scrape can do two kinds of damage that are
 * invisible from inside its own package. It can multiply the series count by traffic, which is the
 * `tenant_id` ban, and it can stop contributing without anybody noticing, which is why
 * `collectSatelliteMetrics` counts every drop instead of logging it. The module's own docblock puts
 * the second one in these words: "the failure of the seam has to be as visible as the data it
 * carries, or an operator ends up trusting a graph that quietly stopped being fed."
 *
 * Both halves are the same assertion shape and it is the one this repository prefers: a refusal that
 * MUST happen, over a CLOSED vocabulary. `SatelliteMetricDropReason` has eleven members and each one
 * is a different way to be refused, so the table below drives all eleven and the last case holds
 * that the table is total over the type. A reason added to the union with no row here is a refusal
 * nobody has watched happen.
 *
 * ## THE TWO ASSERTIONS THAT ARE NOT ABOUT ONE INPUT
 *
 * A drop has to be visible in THREE places at once and the spec checks all three: the family is
 * absent from `snapshot.families`, the counter is in `snapshot.dropped` under the right reason, and
 * the satellite is named on the row. Checking only the first is the mistake measured in this
 * repository two days ago on a metrics middleware: "no counter was written" was true whichever of
 * two layers dropped the value, so the witness held the wrong layer's control. Here the equivalent
 * trap is real, because a family can be absent for a reason other than the one under test, so every
 * case asserts the REASON and not merely the absence.
 *
 * And the isolation promise is the one claim no single-input case can witness: one satellite's
 * throwing collector must not cost another satellite its valid family. That is the whole argument
 * for the seam being safe to add a satellite to, and it is asserted with two satellites registered
 * at once.
 *
 * ## THE STATE IS PROCESS-WIDE, SO BOTH HALVES ARE RESET
 *
 * `collectors` lives in `satellite_metrics.ts` and the drop counters live in
 * `unpublished/satellite_metric_drops.ts`, which is a two-module split MFT-07 forces: `/health`
 * publishes every module directly in `src/health/`, so a test mutator left beside the collectors
 * would be published API. The practical consequence for a spec is that forgetting either reset
 * leaks into the next case, and the counters are MONOTONIC, so a leak reads as a higher count
 * rather than as an error. Both are cleared per case below.
 */

/** A well-formed family under a given satellite's prefix, so a case can vary exactly one field. */
function family(
  satellite: string,
  overrides: Partial<SatelliteMetricFamily> = {}
): SatelliteMetricFamily {
  return {
    name: `${satellite}_requests_total`,
    type: 'counter',
    help: 'requests seen',
    samples: [{ labels: { route: 'index' }, value: 1 }],
    ...overrides,
  }
}

/** Register one satellite whose collector returns exactly `produced`, however malformed. */
function registerReturning(satellite: string, produced: unknown): void {
  registerSatelliteMetrics(satellite, (() => produced) as SatelliteMetricsCollector)
}

/** The drop count recorded for one satellite and reason, or 0 when the row is absent. */
function dropCount(
  snapshot: SatelliteMetricsSnapshot,
  satellite: string,
  reason: SatelliteMetricDropReason
): number {
  return snapshot.dropped.find((d) => d.satellite === satellite && d.reason === reason)?.value ?? 0
}

/** Every reason the snapshot recorded for one satellite, so a case can assert the reason is the one it meant. */
function reasonsFor(snapshot: SatelliteMetricsSnapshot, satellite: string): string[] {
  return snapshot.dropped
    .filter((d) => d.satellite === satellite && d.value > 0)
    .map((d) => d.reason)
    .sort()
}

test.group('the satellite name is decided at boot, loudly', (group) => {
  group.each.setup(() => {
    clearSatelliteMetrics()
    __resetSatelliteMetricDrops()
    return () => {
      clearSatelliteMetrics()
      __resetSatelliteMetricDrops()
    }
  })

  test('an invalid satellite name throws at REGISTER and not at scrape', ({ assert }) => {
    // The module argues for this and the argument is worth holding: a name is decided once, at
    // boot, and a family that silently never appears on a dashboard three weeks later is the
    // expensive failure. So the refusal is at the only moment somebody is watching.
    assert.throws(() => registerSatelliteMetrics('Billing', () => []), /not a valid satellite name/)
    assert.throws(() => registerSatelliteMetrics('9lives', () => []), /not a valid satellite name/)
    assert.throws(() => registerSatelliteMetrics('', () => []), /not a valid satellite name/)
    assert.lengthOf(registeredSatellites(), 0, 'a refused name still reached the registry')
  })

  test('a satellite may not register under the kernel prefix, which an operator already alerts on', ({
    assert,
  }) => {
    assert.throws(
      () => registerSatelliteMetrics(KERNEL_METRIC_PREFIX, () => []),
      /reserved for the kernel/
    )
    assert.notInclude(registeredSatellites(), KERNEL_METRIC_PREFIX)
  })

  test('registering twice REPLACES, because a collector is a boot-time binding', async ({
    assert,
  }) => {
    registerReturning('billing', [family('billing', { name: 'billing_first_total' })])
    registerReturning('billing', [family('billing', { name: 'billing_second_total' })])
    assert.deepEqual(registeredSatellites(), ['billing'])
    const snapshot = await collectSatelliteMetrics()
    assert.deepEqual(
      snapshot.families.map((f) => f.name),
      ['billing_second_total']
    )
  })

  test('clearing one satellite leaves the others, which is what shutdown needs', async ({
    assert,
  }) => {
    registerReturning('billing', [family('billing')])
    registerReturning('crypto', [family('crypto')])
    clearSatelliteMetrics('billing')
    assert.deepEqual(registeredSatellites(), ['crypto'])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, 1)
    assert.equal(snapshot.families[0]?.satellite, 'crypto')
  })
})

test.group('every refusal is counted, over the closed reason vocabulary', (group) => {
  group.each.setup(() => {
    clearSatelliteMetrics()
    __resetSatelliteMetricDrops()
    return () => {
      clearSatelliteMetrics()
      __resetSatelliteMetricDrops()
    }
  })

  /**
   * One row per reason: what a satellite returns, and the reason the seam must record for it.
   *
   * `produced` is whatever the collector hands back, including shapes the published types forbid,
   * because a satellite is another package and its compiler is not this one. The seam's own
   * docblock says so: validation runs inside the collector's try block precisely because "written
   * to be total" is not a property the scrape can rely on.
   */
  const rows: {
    reason: SatelliteMetricDropReason
    label: string
    produced: unknown
    /**
     * How much of the satellite's contribution survives the refusal, which is the asymmetry this
     * table exists to pin and the thing I got wrong writing it: three cases below were asserted as
     * whole-family drops and went RED, because a rejected SAMPLE is a `continue` and leaves its
     * family in the scrape with fewer points, while a rejected FAMILY is gone. Those are different
     * promises to an operator, and a table that said "nothing survives" everywhere would have been
     * true of the wrong ones by accident.
     */
    expect: { families: number; firstName?: string; samples?: number }
  }[] = [
    {
      reason: 'collector_failed',
      label: 'a collector that throws',
      produced: undefined,
      expect: { families: 0 },
    },
    {
      reason: 'invalid_name',
      label: 'a family name that is not snake_case',
      produced: [family('billing', { name: 'Billing-Requests' })],
      expect: { families: 0 },
    },
    {
      reason: 'unprefixed_name',
      label: 'a family that does not carry its satellite prefix',
      produced: [family('billing', { name: 'requests_total' })],
      expect: { families: 0 },
    },
    {
      reason: 'invalid_type',
      label: 'a family type outside counter and gauge',
      produced: [family('billing', { type: 'histogram' as never })],
      expect: { families: 0 },
    },
    {
      reason: 'duplicate_family',
      label: 'the same family name twice in one collection',
      produced: [family('billing'), family('billing')],
      // The FIRST one wins and the second is the drop, so the scrape keeps one series rather than
      // losing both to the collision.
      expect: { families: 1, firstName: 'billing_requests_total', samples: 1 },
    },
    {
      reason: 'tenant_label',
      label: 'a sample carrying the forbidden tenant label',
      produced: [
        family('billing', {
          samples: [{ labels: { [FORBIDDEN_SATELLITE_LABEL]: 't1' }, value: 1 }],
        }),
      ],
      // The whole family, clean samples included. See the dedicated group below for why.
      expect: { families: 0 },
    },
    {
      reason: 'invalid_label',
      label: 'a label value longer than the bound',
      produced: [
        family('billing', {
          samples: [
            { labels: { route: 'x'.repeat(MAX_SATELLITE_LABEL_VALUE_LENGTH + 1) }, value: 1 },
          ],
        }),
      ],
      // The SAMPLE goes and the family stays, with nothing in it. A label is one point's
      // identifier, so an operator keeps the series and loses the reading.
      expect: { families: 1, firstName: 'billing_requests_total', samples: 0 },
    },
    {
      reason: 'invalid_value',
      label: 'a sample value that is not a finite number',
      produced: [
        family('billing', { samples: [{ labels: { route: 'index' }, value: Number.NaN }] }),
      ],
      expect: { families: 1, firstName: 'billing_requests_total', samples: 0 },
    },
    {
      reason: 'family_limit',
      label: 'more families than the per-satellite ceiling',
      produced: Array.from({ length: MAX_SATELLITE_METRIC_FAMILIES + 3 }, (_unused, i) =>
        family('billing', { name: `billing_f${i}_total` })
      ),
      // Truncated rather than dropped whole, which the module argues for: partial data plus a
      // visible drop count beats nothing at all mid-incident.
      expect: { families: MAX_SATELLITE_METRIC_FAMILIES, firstName: 'billing_f0_total' },
    },
    {
      reason: 'sample_limit',
      label: 'more samples than the per-satellite budget',
      produced: [
        family('billing', {
          samples: Array.from({ length: MAX_SATELLITE_METRIC_SAMPLES + 5 }, (_unused, i) => ({
            labels: { route: `r${i}` },
            value: 1,
          })),
        }),
      ],
      expect: {
        families: 1,
        firstName: 'billing_requests_total',
        samples: MAX_SATELLITE_METRIC_SAMPLES,
      },
    },
  ]

  for (const row of rows) {
    test(`${row.label} is dropped with reason ${row.reason}`, async ({ assert }) => {
      if (row.reason === 'collector_failed') {
        registerSatelliteMetrics('billing', () => {
          throw new Error('the billing collector is broken')
        })
      } else {
        registerReturning('billing', row.produced)
      }

      const snapshot = await collectSatelliteMetrics({ timeoutMs: 50 })

      // The reason is asserted, not merely the absence. A family can be missing for a reason other
      // than the one under test, and a case that only checked `families` would then pass while the
      // operator is told the wrong thing about why their graph is empty.
      assert.isAbove(
        dropCount(snapshot, 'billing', row.reason),
        0,
        `nothing was counted under ${row.reason}; counted instead: ${reasonsFor(snapshot, 'billing').join(', ') || '(nothing)'}`
      )
      assert.deepEqual(
        reasonsFor(snapshot, 'billing'),
        [row.reason],
        'a second reason was counted for the same input'
      )

      const names = snapshot.families.map((f) => f.name)
      assert.lengthOf(
        names,
        row.expect.families,
        `the scrape carried ${names.length} families and not ${row.expect.families}: ${names.join(', ') || '(none)'}`
      )
      if (row.expect.firstName !== undefined) {
        assert.equal(names[0], row.expect.firstName, 'the wrong family survived')
      }
      if (row.expect.samples !== undefined) {
        assert.lengthOf(
          snapshot.families[0]?.samples ?? [],
          row.expect.samples,
          'the surviving family carried the wrong number of points'
        )
      }
    })
  }

  test('the table above is TOTAL over the reason vocabulary', ({ assert }) => {
    // The corpus assertion. Eleven reasons, and a twelfth added to the union without a row here
    // would be a refusal this spec reports as covered and has never watched happen. The vocabulary
    // is a type rather than a runtime array, so this is the only place the two can be held level,
    // and the list is spelled out on purpose: deriving it from the rows would make the assertion
    // compare the table with itself.
    const declared: SatelliteMetricDropReason[] = [
      'collector_failed',
      'collector_timeout',
      'invalid_name',
      'unprefixed_name',
      'invalid_type',
      'duplicate_family',
      'tenant_label',
      'invalid_label',
      'invalid_value',
      'family_limit',
      'sample_limit',
    ]
    assert.deepEqual(
      rows.map((r) => r.reason).sort(),
      [...declared].filter((r) => r !== 'collector_timeout').sort(),
      'the drop table and the reason vocabulary have diverged'
    )
    // `collector_timeout` is the one reason a table row cannot carry, because it needs a collector
    // that never settles and therefore its own case below.
    assert.lengthOf(declared, 11)
  })

  test('a collector that never settles is counted as a TIMEOUT and not as a failure', async ({
    assert,
  }) => {
    // The eleventh reason, and the distinction is what an operator acts on: a collector that threw
    // has a bug, a collector that hung is holding up a scrape that is polled on a fixed interval.
    // The deadline is overridden rather than waited out, which is what `timeoutMs` exists for.
    registerSatelliteMetrics('billing', () => new Promise<never>(() => {}))
    const snapshot = await collectSatelliteMetrics({ timeoutMs: 10 })
    assert.deepEqual(reasonsFor(snapshot, 'billing'), ['collector_timeout'])
    assert.lengthOf(snapshot.families, 0)
  })

  test('a non-array return is counted rather than only warned', async ({ assert }) => {
    // The module says why in a comment above the counter: an operator reading the scrape has to be
    // able to see that a satellite contributed nothing ON PURPOSE rather than because it had
    // nothing to say. A warn alone is a line in a log nobody is reading mid-incident.
    const warnings: string[] = []
    registerReturning('billing', { families: [] })
    const snapshot = await collectSatelliteMetrics({ warn: (m) => warnings.push(m) })
    assert.isAbove(dropCount(snapshot, 'billing', 'collector_failed'), 0)
    assert.isAbove(warnings.length, 0, 'the non-array was counted but nobody was told')
  })
})

test.group('the tenant label ban is a mechanism and not a comment', (group) => {
  group.each.setup(() => {
    clearSatelliteMetrics()
    __resetSatelliteMetricDrops()
    return () => {
      clearSatelliteMetrics()
      __resetSatelliteMetricDrops()
    }
  })

  test('a family carrying a tenant label is dropped WHOLE, counted, and absent from the scrape', async ({
    assert,
  }) => {
    // All three places at once, which is the assertion this file is built around. The family goes
    // whole rather than sample by sample because, as the module puts it, a family that SOMETIMES
    // carries a tenant label is a family whose cardinality is decided by traffic, and half of it on
    // a dashboard is worse than none of it.
    registerReturning('billing', [
      family('billing', {
        name: 'billing_charges_total',
        samples: [
          { labels: { route: 'checkout' }, value: 3 },
          { labels: { [FORBIDDEN_SATELLITE_LABEL]: 't1', route: 'checkout' }, value: 1 },
        ],
      }),
    ])
    const snapshot = await collectSatelliteMetrics()

    assert.equal(dropCount(snapshot, 'billing', 'tenant_label'), 1)
    assert.notInclude(
      snapshot.families.map((f) => f.name),
      'billing_charges_total',
      'the family reached the scrape with a tenant label in it'
    )
    // And the clean half did not survive either, which is the "whole" in "dropped whole". Without
    // this the family could be absent because the first sample was rejected on its own.
    assert.lengthOf(snapshot.families, 0)
  })

  test('the ban reads OWN properties, so a label bag cannot smuggle one through a prototype', async ({
    assert,
  }) => {
    // The null arm of the rule above, and the reason it is `hasOwnProperty.call`: a bag whose
    // PROTOTYPE carries `tenant_id` has no own property of that name, so the family is legal, and
    // the renderer only ever writes the keys `readLabels` copied. Asserting the opposite would pin
    // an implementation detail rather than the rule, and would make the seam refuse ordinary
    // objects whose prototype chain nobody controls.
    const bag = Object.create({ [FORBIDDEN_SATELLITE_LABEL]: 'inherited' }) as Record<
      string,
      string
    >
    bag.route = 'checkout'
    registerReturning('billing', [family('billing', { samples: [{ labels: bag, value: 2 }] })])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, 1)
    assert.deepEqual(snapshot.families[0]?.samples[0]?.labels, { route: 'checkout' })
    assert.notProperty(snapshot.families[0]?.samples[0]?.labels ?? {}, FORBIDDEN_SATELLITE_LABEL)
  })
})

test.group('one satellite cannot cost another its data', (group) => {
  group.each.setup(() => {
    clearSatelliteMetrics()
    __resetSatelliteMetricDrops()
    return () => {
      clearSatelliteMetrics()
      __resetSatelliteMetricDrops()
    }
  })

  test('a throwing collector leaves the OTHER satellite its valid family in the scrape', async ({
    assert,
  }) => {
    // THE ISOLATION PROMISE, which is the claim that makes adding a satellite safe. The module
    // states it as the point of the design: an operator adds a satellite to get MORE visibility, and
    // a seam where a new one can take down the whole scrape would make adding one a risk.
    //
    // It is asserted with the broken satellite registered FIRST, because the loop pushes families as
    // it goes and a break rather than a continue would lose everything after the failure. Order is
    // the half a single-satellite case cannot see.
    registerSatelliteMetrics('billing', () => {
      throw new Error('billing is down')
    })
    registerReturning('crypto', [family('crypto', { name: 'crypto_keys_total' })])

    const snapshot = await collectSatelliteMetrics()
    assert.deepEqual(
      snapshot.families.map((f) => f.name),
      ['crypto_keys_total'],
      'the healthy satellite lost its family to the broken one'
    )
    assert.isAbove(dropCount(snapshot, 'billing', 'collector_failed'), 0)
    assert.equal(
      dropCount(snapshot, 'crypto', 'collector_failed'),
      0,
      'crypto was charged for billing'
    )
  })

  test('and a satellite is never charged for the refusal of another one', async ({ assert }) => {
    registerReturning('billing', [family('billing', { name: 'NOT_SNAKE' })])
    registerReturning('crypto', [family('crypto', { name: 'crypto_keys_total' })])
    const snapshot = await collectSatelliteMetrics()
    assert.deepEqual(reasonsFor(snapshot, 'billing'), ['invalid_name'])
    assert.deepEqual(reasonsFor(snapshot, 'crypto'), [])
  })

  test('the drop counters are MONOTONIC across scrapes, like any counter', async ({ assert }) => {
    // A counter that reset per scrape would make the drop series unusable: a Prometheus `rate()`
    // over a gauge that keeps returning 1 says the seam refused one family for ever, however many
    // it actually refused.
    registerReturning('billing', [family('billing', { name: 'NOT_SNAKE' })])
    const first = await collectSatelliteMetrics()
    const second = await collectSatelliteMetrics()
    assert.equal(dropCount(first, 'billing', 'invalid_name'), 1)
    assert.equal(dropCount(second, 'billing', 'invalid_name'), 2)
  })
})
