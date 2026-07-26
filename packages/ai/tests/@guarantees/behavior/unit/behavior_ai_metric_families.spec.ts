import { test } from '@japa/runner'
import {
  AI_METRICS_SATELLITE,
  aiMetricFamilies,
  aiMetricFamilyNames,
  bridgeAiMetrics,
  countAiMetric,
  isBridgedAiMetric,
  __resetAiMetricCounters,
} from '../../../../src/isthmus/ai_metric_counters.js'
import {
  AI_GUARD_REJECTIONS_METRIC,
  __resetAiGuardCounters,
  emitAiGuardEvent,
} from '../../../../src/isthmus/ai_guard_audit.js'
import {
  AI_COST_ESTIMATE_CLAMPED_METRIC,
  AI_COST_MICROS_METRIC,
  AI_COST_SOFT_THRESHOLD_METRIC,
  AI_ERRORS_METRIC,
  AI_REQUESTS_METRIC,
  AI_STREAM_DISCONNECTS_METRIC,
  AI_TOKENS_TOTAL_METRIC,
  AI_TOOL_CALLS_METRIC,
  AI_TOOL_DENIALS_METRIC,
} from '../../../../src/constants.js'
import type { ProviderCircuitSample } from '../../../../src/services/provider_circuit.js'

function familyNamed(families: ReturnType<typeof aiMetricFamilies>, name: string) {
  return families.find((family) => family.name === name)
}

const circuits: readonly ProviderCircuitSample[] = [
  {
    circuitId: 'ctok_aaaa',
    provider: 'claude',
    state: 'open',
    observations: 20,
    failures: 12,
    slow: 4,
    retryAfterMs: 5000,
  },
  {
    circuitId: 'ctok_bbbb',
    provider: 'claude',
    state: 'closed',
    observations: 5,
    failures: 0,
    slow: 1,
    retryAfterMs: null,
  },
  {
    circuitId: 'ctok_cccc',
    provider: 'deepseek',
    state: 'closed',
    observations: 3,
    failures: 1,
    slow: 0,
    retryAfterMs: null,
  },
]

test.group('AI Prometheus families', (group) => {
  group.each.setup(() => {
    __resetAiMetricCounters()
    __resetAiGuardCounters()
    return () => {
      __resetAiMetricCounters()
      __resetAiGuardCounters()
    }
  })

  test('a bridged per-tenant metric lands on its fleet family', ({ assert }) => {
    countAiMetric(AI_REQUESTS_METRIC, 1)
    countAiMetric(AI_REQUESTS_METRIC, 1)
    countAiMetric(AI_TOKENS_TOTAL_METRIC, 40)
    const families = aiMetricFamilies()
    assert.deepEqual(familyNamed(families, 'ai_requests_total')!.samples, [
      { labels: {}, value: 2 },
    ])
    assert.deepEqual(familyNamed(families, 'ai_tokens_total')!.samples, [{ labels: {}, value: 40 }])
  })

  test('metrics that share a family are separated by their fixed label', ({ assert }) => {
    // Sharing a family is allowed only where the label values genuinely partition the
    // events: a clamp, an orphaned hold and a soft-threshold admission are three
    // different things that never happen as the same event.
    countAiMetric(AI_COST_ESTIMATE_CLAMPED_METRIC, 3)
    countAiMetric(AI_COST_SOFT_THRESHOLD_METRIC, 1)
    const samples = familyNamed(aiMetricFamilies(), 'ai_cost_events_total')!.samples
    assert.deepEqual(
      [...samples].sort((a, b) => (a.labels.event! < b.labels.event! ? -1 : 1)),
      [
        { labels: { event: 'estimate_clamped' }, value: 3 },
        { labels: { event: 'soft_threshold' }, value: 1 },
      ]
    )
  })

  test('the fleet counters sum across tenants and drop the tenant dimension', ({ assert }) => {
    const seen: string[] = []
    const sink = bridgeAiMetrics((tenantId: string) => {
      seen.push(tenantId)
    })
    sink('t1', AI_COST_MICROS_METRIC, 100)
    sink('t2', AI_COST_MICROS_METRIC, 250)
    // The per-tenant rail still sees both writes; the scrape sees one number.
    assert.deepEqual(seen, ['t1', 't2'])
    const samples = familyNamed(aiMetricFamilies(), 'ai_cost_micros_total')!.samples
    assert.deepEqual(samples, [{ labels: {}, value: 350 }])
  })

  test('an unmapped metric name reaches the per-tenant rail only', ({ assert }) => {
    countAiMetric('ai_something_new', 5)
    assert.isFalse(isBridgedAiMetric('ai_something_new'))
    assert.lengthOf(aiMetricFamilies(), 0)
  })

  test('guard rejections are derived from the guard audit, not counted twice', ({ assert }) => {
    // Binding `ai_guard_rejections` in the table as well would produce two families
    // disagreeing about the same event, and they would disagree differently after a
    // restart, which is the worst kind of metrics bug to diagnose.
    assert.isFalse(isBridgedAiMetric(AI_GUARD_REJECTIONS_METRIC))
    emitAiGuardEvent('guard.ai_tool_denied', { tenantId: 't1', dispatch: false })
    emitAiGuardEvent('guard.ai_tool_denied', { tenantId: 't2', dispatch: false })
    const samples = familyNamed(aiMetricFamilies(), 'ai_guard_rejections_total')!.samples
    const denied = samples.find((s) => s.labels.guard === 'guard.ai_tool_denied')
    assert.equal(denied!.value, 2)
    assert.isUndefined(denied!.labels.tenant_id)
  })

  test('provider circuits are aggregated per provider, never per credential', ({ assert }) => {
    // The circuit is keyed on the CREDENTIAL and holds up to a thousand of them, so a
    // BYOK fleet has roughly one per tenant. A sample each would be the tenant fan-out
    // the whole seam exists to prevent, wearing an opaque token as a disguise.
    const families = aiMetricFamilies({ circuits: () => circuits })
    const states = familyNamed(families, 'ai_provider_circuits')!.samples
    assert.deepEqual(
      [...states].sort((a, b) =>
        `${a.labels.provider}${a.labels.state}` < `${b.labels.provider}${b.labels.state}` ? -1 : 1
      ),
      [
        { labels: { provider: 'claude', state: 'closed' }, value: 1 },
        { labels: { provider: 'claude', state: 'open' }, value: 1 },
        { labels: { provider: 'deepseek', state: 'closed' }, value: 1 },
      ]
    )
    const rendered = JSON.stringify(families)
    assert.notInclude(rendered, 'ctok_')
  })

  test('circuit observations carry the latency signal as a slow-call count', ({ assert }) => {
    const observations = familyNamed(
      aiMetricFamilies({ circuits: () => circuits }),
      'ai_provider_observations'
    )!.samples
    const claude = observations.filter((s) => s.labels.provider === 'claude')
    assert.deepEqual(Object.fromEntries(claude.map((s) => [s.labels.kind, s.value])), {
      observed: 25,
      failed: 12,
      slow: 5,
    })
  })

  test('a throwing circuit reader costs only its own families', ({ assert }) => {
    countAiMetric(AI_REQUESTS_METRIC, 1)
    const families = aiMetricFamilies({
      circuits: () => {
        throw new Error('circuit exploded')
      },
    })
    assert.isDefined(familyNamed(families, 'ai_requests_total'))
    assert.isUndefined(familyNamed(families, 'ai_provider_circuits'))
  })

  test('every family is satellite-prefixed and carries help text', ({ assert }) => {
    countAiMetric(AI_REQUESTS_METRIC, 1)
    emitAiGuardEvent('guard.ai_tool_denied', { tenantId: 't1', dispatch: false })
    for (const family of aiMetricFamilies({ circuits: () => circuits })) {
      assert.isTrue(
        family.name.startsWith(`${AI_METRICS_SATELLITE}_`),
        `${family.name} is not satellite-prefixed`
      )
      assert.match(family.name, /^[a-z][a-z0-9_]*$/)
      assert.isAbove(family.help.length, 0, `${family.name} has no help text`)
      for (const sample of family.samples) {
        assert.isUndefined(sample.labels.tenant_id, `${family.name} carries a tenant_id label`)
        assert.isTrue(Number.isFinite(sample.value))
      }
    }
  })

  test('the declared family list matches what can actually be produced', ({ assert }) => {
    // A documented family with no producer reads to an operator as a broken exporter.
    countAiMetric(AI_REQUESTS_METRIC, 1)
    emitAiGuardEvent('guard.ai_tool_denied', { tenantId: 't1', dispatch: false })
    const produced = aiMetricFamilies({ circuits: () => circuits }).map((f) => f.name)
    for (const name of produced) assert.include(aiMetricFamilyNames(), name)
  })

  test('a non-finite or negative value is ignored rather than thrown', ({ assert }) => {
    countAiMetric(AI_REQUESTS_METRIC, Number.NaN)
    countAiMetric(AI_REQUESTS_METRIC, -5)
    assert.lengthOf(aiMetricFamilies(), 0)
  })

  test('the bridge forwards the sink promise so a caller can still swallow a failure', async ({
    assert,
  }) => {
    // The streaming spine writes `void Promise.resolve(emit(...)).catch(() => {})` on
    // purpose: a metrics backend that rejects must not become an unhandled rejection.
    // A bridge that discarded the promise would hand it `undefined` to attach that catch
    // to and leave the real rejection floating, which under Node's default
    // --unhandled-rejections=throw takes the process down mid-stream.
    const sink = bridgeAiMetrics(async () => {
      throw new Error('metrics backend down')
    })
    const returned = sink('t1', AI_REQUESTS_METRIC, 1)
    assert.instanceOf(returned, Promise)
    await assert.rejects(() => returned as Promise<void>, /metrics backend down/)
    assert.deepEqual(familyNamed(aiMetricFamilies(), 'ai_requests_total')!.samples, [
      { labels: {}, value: 1 },
    ])
  })

  test('nested signals get their own family so no family double-counts', ({ assert }) => {
    // The spine emits ai_errors for EVERY aborted stream and ai_stream_disconnects for
    // the subset that were hang-ups. Folding both into one family under a `kind` label
    // would make sum(rate(ai_errors_total)) report 8 for 5 aborts.
    countAiMetric(AI_ERRORS_METRIC, 5)
    countAiMetric(AI_STREAM_DISCONNECTS_METRIC, 3)
    const families = aiMetricFamilies()
    assert.deepEqual(familyNamed(families, 'ai_errors_total')!.samples, [{ labels: {}, value: 5 }])
    assert.deepEqual(familyNamed(families, 'ai_stream_disconnects_total')!.samples, [
      { labels: {}, value: 3 },
    ])
    // Whatever an operator sums inside one family equals the number of events.
    for (const f of families) {
      const total = f.samples.reduce((sum, s) => sum + s.value, 0)
      assert.isAtMost(total, 5, `${f.name} sums above the event count`)
    }
  })

  test('the tool family labels attempts as attempts', ({ assert }) => {
    // The executor emits AI_TOOL_CALLS_METRIC at the top of #planOne, before the gate
    // chain, so it counts what the model ASKED for. Labelling that `executed` would make
    // a success-rate dashboard read 67% when the true rate is 50%.
    countAiMetric(AI_TOOL_CALLS_METRIC, 10)
    countAiMetric(AI_TOOL_DENIALS_METRIC, 3)
    const samples = familyNamed(aiMetricFamilies(), 'ai_tool_calls_total')!.samples
    const outcomes = Object.fromEntries(samples.map((s) => [s.labels.outcome, s.value]))
    assert.deepEqual(outcomes, { attempted: 10, denied: 3 })
    assert.include(
      familyNamed(aiMetricFamilies(), 'ai_tool_calls_total')!.help,
      'subsets of it',
      'the help text has to say the outcomes are not a partition'
    )
  })

  test('a failing per-tenant sink still counts on the fleet rail', ({ assert }) => {
    // The bridge runs the counter FIRST, so the fleet number survives a metrics
    // backend that is having a bad day.
    const sink = bridgeAiMetrics(() => {
      throw new Error('metrics backend down')
    })
    assert.throws(() => sink('t1', AI_REQUESTS_METRIC, 1))
    assert.deepEqual(familyNamed(aiMetricFamilies(), 'ai_requests_total')!.samples, [
      { labels: {}, value: 1 },
    ])
  })
})
