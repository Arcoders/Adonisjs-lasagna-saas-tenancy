import { test } from '@japa/runner'
import {
  clearSatelliteMetrics,
  collectSatelliteMetrics,
  registerSatelliteMetrics,
  registeredSatellites,
  __resetSatelliteMetricDrops,
  MAX_SATELLITE_METRIC_FAMILIES,
  MAX_SATELLITE_METRIC_SAMPLES,
  type SatelliteMetricFamily,
} from '../../../../src/health/satellite_metrics.js'
import { renderPrometheus, type MetricsSnapshot } from '../../../../src/health/metrics_exporter.js'

function family(overrides: Partial<SatelliteMetricFamily> = {}): SatelliteMetricFamily {
  return {
    name: 'ai_requests_total',
    type: 'counter',
    help: 'AI requests.',
    samples: [{ labels: {}, value: 3 }],
    ...overrides,
  }
}

function dropsFor(
  snapshot: Awaited<ReturnType<typeof collectSatelliteMetrics>>,
  satellite: string
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const row of snapshot.dropped) {
    if (row.satellite === satellite) out[row.reason] = row.value
  }
  return out
}

function emptySnapshot(): MetricsSnapshot {
  return { tenantsTotal: 0, tenantsByStatus: {}, circuits: {}, queues: [], uptimeSeconds: 0 }
}

test.group('satellite metrics registry', (group) => {
  group.each.setup(() => {
    clearSatelliteMetrics()
    __resetSatelliteMetricDrops()
    return () => {
      clearSatelliteMetrics()
      __resetSatelliteMetricDrops()
    }
  })

  test('a registered collector contributes its families', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [family()])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, 1)
    assert.equal(snapshot.families[0]!.satellite, 'ai')
    assert.equal(snapshot.families[0]!.name, 'ai_requests_total')
    assert.deepEqual(snapshot.dropped, [])
  })

  test('registering the same satellite twice replaces its collector', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [family()])
    registerSatelliteMetrics('ai', () => [family({ name: 'ai_tokens_total' })])
    const snapshot = await collectSatelliteMetrics()
    assert.deepEqual(registeredSatellites(), ['ai'])
    assert.deepEqual(
      snapshot.families.map((f) => f.name),
      ['ai_tokens_total']
    )
  })

  test('an invalid satellite name is refused at registration, not at scrape', ({ assert }) => {
    // Loud at boot beats a family that silently never appears on a dashboard.
    assert.throws(() => registerSatelliteMetrics('AI Satellite', () => []))
    assert.deepEqual(registeredSatellites(), [])
  })

  test('a family that is not satellite-prefixed is dropped and counted', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [family({ name: 'requests_total' })])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, 0)
    assert.equal(dropsFor(snapshot, 'ai').unprefixed_name, 1)
  })

  test('a malformed family name is dropped and counted', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [family({ name: 'ai-requests total' })])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, 0)
    assert.equal(dropsFor(snapshot, 'ai').invalid_name, 1)
  })

  test('a tenant_id label costs the whole family', async ({ assert }) => {
    // The cardinality rule core documents everywhere else, made a mechanism: half a
    // family on a dashboard is worse than none, so the sample does not simply drop.
    registerSatelliteMetrics('ai', () => [
      family({
        samples: [
          { labels: { provider: 'claude' }, value: 1 },
          { labels: { tenant_id: 't1' }, value: 2 },
        ],
      }),
    ])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, 0)
    assert.equal(dropsFor(snapshot, 'ai').tenant_label, 1)
  })

  test('a malformed label name drops only its sample', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [
      family({
        samples: [
          { labels: { provider: 'claude' }, value: 1 },
          { labels: { 'Provider Name': 'claude' }, value: 2 },
        ],
      }),
    ])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families[0]!.samples, 1)
    assert.equal(dropsFor(snapshot, 'ai').invalid_label, 1)
  })

  test('a non-finite value is dropped and counted', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [family({ samples: [{ labels: {}, value: Number.NaN }] })])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families[0]!.samples, 0)
    assert.equal(dropsFor(snapshot, 'ai').invalid_value, 1)
  })

  test('a duplicate family name is dropped and counted', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [family(), family()])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, 1)
    assert.equal(dropsFor(snapshot, 'ai').duplicate_family, 1)
  })

  test('families past the cap are truncated and every skipped one is counted', async ({
    assert,
  }) => {
    const over = MAX_SATELLITE_METRIC_FAMILIES + 5
    registerSatelliteMetrics('ai', () =>
      Array.from({ length: over }, (_, i) => family({ name: `ai_f${i}_total` }))
    )
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, MAX_SATELLITE_METRIC_FAMILIES)
    assert.equal(dropsFor(snapshot, 'ai').family_limit, 5)
  })

  test('samples past the per-satellite budget are truncated and counted', async ({ assert }) => {
    const over = MAX_SATELLITE_METRIC_SAMPLES + 3
    registerSatelliteMetrics('ai', () => [
      family({
        samples: Array.from({ length: over }, (_, i) => ({ labels: { op: `o${i}` }, value: 1 })),
      }),
    ])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families[0]!.samples, MAX_SATELLITE_METRIC_SAMPLES)
    assert.equal(dropsFor(snapshot, 'ai').sample_limit, 3)
  })

  test('a collector that throws costs its own satellite and nothing else', async ({ assert }) => {
    // Adding a satellite must never be a risk to the scrape as a whole; that isolation
    // is the reason an operator can install one without a change window.
    registerSatelliteMetrics('broken', () => {
      throw new Error('boom')
    })
    registerSatelliteMetrics('ai', () => [family()])
    const warnings: string[] = []
    const snapshot = await collectSatelliteMetrics({ warn: (message) => warnings.push(message) })
    assert.deepEqual(
      snapshot.families.map((f) => f.name),
      ['ai_requests_total']
    )
    assert.equal(dropsFor(snapshot, 'broken').collector_failed, 1)
    assert.lengthOf(warnings, 1)
  })

  test('a collector that hangs is abandoned at the deadline', async ({ assert }) => {
    registerSatelliteMetrics('slow', () => new Promise<SatelliteMetricFamily[]>(() => {}))
    registerSatelliteMetrics('ai', () => [family()])
    const snapshot = await collectSatelliteMetrics({ timeoutMs: 20 })
    assert.deepEqual(
      snapshot.families.map((f) => f.name),
      ['ai_requests_total']
    )
    assert.equal(dropsFor(snapshot, 'slow').collector_timeout, 1)
  })

  test('a collector returning a non-array yields nothing rather than throwing', async ({
    assert,
  }) => {
    registerSatelliteMetrics('ai', () => undefined as unknown as SatelliteMetricFamily[])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families, 0)
  })

  test('a malformed family body cannot cost another satellite its data', async ({ assert }) => {
    // The isolation promise has to hold against a MALFORMED return, not only a
    // thrown one: a hole in the samples array used to throw past the
    // per-collector catch and take every other satellite down with it.
    registerSatelliteMetrics('broken', () => [
      family({ name: 'broken_a_total', samples: [null as unknown as never] }),
      family({ name: 'broken_b_total', samples: 7 as unknown as never }),
      family({ name: 'broken_c_total', samples: [{ labels: null as unknown as never, value: 1 }] }),
    ])
    registerSatelliteMetrics('ai', () => [family()])
    const snapshot = await collectSatelliteMetrics()
    assert.include(
      snapshot.families.map((f) => f.name),
      'ai_requests_total'
    )
    assert.equal(dropsFor(snapshot, 'broken').invalid_value, 1)
    assert.isUndefined(dropsFor(snapshot, 'broken').collector_failed)
    // A null label bag is simply an unlabelled sample, not a reason to drop.
    const c = snapshot.families.find((f) => f.name === 'broken_c_total')
    assert.deepEqual(c!.samples, [{ labels: {}, value: 1 }])
  })

  test('a label value that is not a string is refused before it reaches the renderer', async ({
    assert,
  }) => {
    // `renderPrometheus` stringifies label values and `String(x)` THROWS on a
    // null-prototype object or a throwing toString. That exception would escape the
    // uncaught render in the health controller and 500 the whole endpoint, taking every
    // kernel family down with it. So the value is checked here, not there.
    registerSatelliteMetrics('ai', () => [
      family({
        samples: [
          { labels: { provider: Object.create(null) as unknown as string }, value: 1 },
          { labels: { provider: 'claude' }, value: 2 },
        ],
      }),
    ])
    const snapshot = await collectSatelliteMetrics()
    assert.deepEqual(snapshot.families[0]!.samples, [{ labels: { provider: 'claude' }, value: 2 }])
    assert.equal(dropsFor(snapshot, 'ai').invalid_label, 1)
    assert.doesNotThrow(() => renderPrometheus({ ...emptySnapshot(), satellites: snapshot }))
  })

  test('a label getter cannot fire again at render time', async ({ assert }) => {
    // Validating what a getter returns and then letting the renderer call it a second
    // time is validating a different value from the one that gets rendered.
    let reads = 0
    const labels = {
      get provider() {
        reads += 1
        return reads === 1 ? 'claude' : 'surprise'
      },
    }
    registerSatelliteMetrics('ai', () => [family({ samples: [{ labels, value: 1 }] })])
    const snapshot = await collectSatelliteMetrics()
    const out = renderPrometheus({ ...emptySnapshot(), satellites: snapshot })
    assert.include(out, 'provider="claude"')
    assert.notInclude(out, 'surprise')
  })

  test('a Prometheus-reserved __ label is refused', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [
      family({ samples: [{ labels: { __name__: 'hijacked' }, value: 1 }] }),
    ])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families[0]!.samples, 0)
    assert.equal(dropsFor(snapshot, 'ai').invalid_label, 1)
  })

  test('the kernel prefix cannot be claimed by a satellite', ({ assert }) => {
    assert.throws(() => registerSatelliteMetrics('multitenancy', () => []))
  })

  test('a rejected family gives its sample budget back', async ({ assert }) => {
    // Charging a satellite for a family it lost would silently truncate the families
    // that come after it, which reads on a dashboard as data that stopped arriving.
    registerSatelliteMetrics('ai', () => [
      family({
        name: 'ai_rejected_total',
        samples: [
          { labels: { op: 'a' }, value: 1 },
          { labels: { tenant_id: 't1' }, value: 2 },
        ],
      }),
      family({
        name: 'ai_kept_total',
        samples: Array.from({ length: MAX_SATELLITE_METRIC_SAMPLES }, () => ({
          labels: {},
          value: 1,
        })),
      }),
    ])
    const snapshot = await collectSatelliteMetrics()
    assert.lengthOf(snapshot.families[0]!.samples, MAX_SATELLITE_METRIC_SAMPLES)
    assert.isUndefined(dropsFor(snapshot, 'ai').sample_limit)
  })

  test('drop counters are monotonic across scrapes', async ({ assert }) => {
    registerSatelliteMetrics('ai', () => [family({ name: 'nope_total' })])
    await collectSatelliteMetrics()
    const second = await collectSatelliteMetrics()
    assert.equal(dropsFor(second, 'ai').unprefixed_name, 2)
  })
})

test.group('renderPrometheus — satellite families', () => {
  test('renders a satellite family with its HELP, TYPE and labels', ({ assert }) => {
    const out = renderPrometheus({
      ...emptySnapshot(),
      satellites: {
        families: [
          {
            satellite: 'ai',
            name: 'ai_requests_total',
            type: 'counter',
            help: 'AI requests.',
            samples: [{ labels: { provider: 'claude' }, value: 4 }],
          },
        ],
        dropped: [],
      },
    })
    assert.include(out, '# HELP ai_requests_total AI requests.')
    assert.include(out, '# TYPE ai_requests_total counter')
    assert.match(out, /ai_requests_total\{provider="claude"\} 4/)
  })

  test('renders the drop counter so the seam failing is itself observable', ({ assert }) => {
    const out = renderPrometheus({
      ...emptySnapshot(),
      satellites: {
        families: [],
        dropped: [{ satellite: 'ai', reason: 'tenant_label', value: 2 }],
      },
    })
    assert.match(
      out,
      /multitenancy_satellite_metrics_dropped_total\{satellite="ai",reason="tenant_label"\} 2/
    )
  })

  test('escapes a multi-line help string', ({ assert }) => {
    const out = renderPrometheus({
      ...emptySnapshot(),
      satellites: {
        families: [
          {
            satellite: 'ai',
            name: 'ai_requests_total',
            type: 'counter',
            help: 'line one\nline two',
            samples: [],
          },
        ],
        dropped: [],
      },
    })
    assert.include(out, '# HELP ai_requests_total line one\\nline two')
    // One HELP line, so the exposition format stays parseable.
    assert.lengthOf(
      out.split('\n').filter((l) => l.startsWith('# HELP ai_requests_total')),
      1
    )
  })

  test('a snapshot without satellites renders exactly as before', ({ assert }) => {
    const out = renderPrometheus(emptySnapshot())
    assert.notInclude(out, 'multitenancy_satellite_metrics_dropped_total')
  })
})
