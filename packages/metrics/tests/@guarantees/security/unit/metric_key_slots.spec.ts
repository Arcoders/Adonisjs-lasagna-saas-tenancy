import { test } from '@japa/runner'
import {
  MetricsService,
  assertMetricName,
  assertMetricValue,
} from '../../../../src/metrics_service.js'
import type { MetricCounterStore } from '../../../../src/types.js'

function recordingStore(): { store: MetricCounterStore; keys: string[] } {
  const keys: string[] = []
  return {
    keys,
    store: {
      async increment(key) {
        keys.push(key)
      },
    },
  }
}

test.group('metrics | the positional key slots cannot be forged', () => {
  test('a tenant id carrying the delimiter is dropped rather than written', async ({ assert }) => {
    // THIS IS THE CROSS-TENANT WRITE THE GUARD EXISTS FOR. The key is
    // `custom_metrics:<tenant>:<period>:<name>` and a drain reads the tenant out of slot 1
    // by position, so `acme:2026-01-01:evil` as a tenant id writes a counter that a drain
    // files under `acme` with a name and period of the caller's choosing. Escaping would not
    // help: the drain splits, it does not unescape.
    const { store, keys } = recordingStore()
    const warnings: string[] = []
    const metrics = new MetricsService({ store, onWarn: (m) => warnings.push(m) })

    await metrics.emitMetric('acme:2026-01-01:forged', 'ai_requests', 1)

    assert.lengthOf(keys, 0)
    assert.lengthOf(warnings, 1)
    assert.include(warnings[0]!, 'not a safe identifier')
  })

  test('a safe tenant id is written, so the guard is not refusing everything', async ({
    assert,
  }) => {
    // The null arm. A guard that drops every id would pass the test above while making the
    // sink useless, and nothing else here would notice.
    const { store, keys } = recordingStore()
    const metrics = new MetricsService({ store, now: () => new Date('2026-11-11T00:00:00.000Z') })

    await metrics.emitMetric('acme_tenant_1', 'ai_requests', 1)

    assert.deepEqual(keys, ['custom_metrics:acme_tenant_1:2026-11-11:ai_requests'])
  })

  test('a metric name carrying the delimiter throws rather than being dropped', ({ assert }) => {
    // Fail-loud, unlike the tenant id. A bad name is a literal at a call site, so throwing
    // names the line that has to change; a bad tenant id arrives from resolution at runtime,
    // where a throw would break the request being measured.
    assert.throws(() => assertMetricName('ai:tokens'), /safe identifier/)
    assert.throws(() => assertMetricName('ai tokens'), /safe identifier/)
    assert.throws(() => assertMetricName(''), /safe identifier/)
  })

  test('a name that is a safe identifier is accepted', ({ assert }) => {
    assert.doesNotThrow(() => assertMetricName('ai_tokens_in'))
  })

  test('a value that is not a finite integer throws, including the two infinities', ({
    assert,
  }) => {
    // The counter is an integer increment, so a float would be truncated by the store and a
    // monetary metric would drift. `Number.isInteger` is already false for NaN and both
    // infinities, which is why the check has one clause and not three.
    assert.throws(() => assertMetricValue(1.5), /finite integer/)
    assert.throws(() => assertMetricValue(Number.NaN), /finite integer/)
    assert.throws(() => assertMetricValue(Number.POSITIVE_INFINITY), /finite integer/)
    assert.throws(() => assertMetricValue(Number.NEGATIVE_INFINITY), /finite integer/)
    assert.doesNotThrow(() => assertMetricValue(0))
    assert.doesNotThrow(() => assertMetricValue(-3))
  })
})
