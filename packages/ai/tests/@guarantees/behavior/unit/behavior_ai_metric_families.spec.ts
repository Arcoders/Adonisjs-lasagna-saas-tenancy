import { test } from '@japa/runner'
import { settleRejectionBookkeeping } from '../../../helpers/settle_rejection.js'
import {
  AI_METRICS_SATELLITE,
  aiBoundFamilyNames,
  aiMetricFamilies,
  aiMetricFamilyHelp,
  aiMetricFamilyNames,
  bridgeAiMetrics,
  countAiMetric,
  isBridgedAiMetric,
  __resetAiMetricCounters,
} from '../../../../src/guards/ai_metric_counters.js'
import {
  AI_GUARD_REJECTIONS_METRIC,
  __resetAiGuardCounters,
  emitAiGuardEvent,
} from '../../../../src/guards/ai_guard_audit.js'
import {
  AI_COMPANION_BUS_OUTCOMES,
  AI_COMPANION_PAYLOAD_OUTCOMES,
  AI_COMPANION_SESSION_OUTCOMES,
  aiCompanionBusMetric,
  aiCompanionPayloadMetric,
  aiCompanionSessionMetric,
  AI_COST_ESTIMATE_CLAMPED_METRIC,
  AI_COST_MICROS_METRIC,
  AI_COST_SOFT_THRESHOLD_METRIC,
  AI_ERRORS_METRIC,
  AI_REQUESTS_METRIC,
  AI_STREAM_DISCONNECTS_METRIC,
  AI_TOKENS_TOTAL_METRIC,
  AI_TOOL_CALLS_METRIC,
  AI_TOOL_DENIALS_METRIC,
} from '../../../../src/config/constants.js'
import type { ProviderCircuitSample } from '../../../../src/egress/provider_circuit.js'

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

  test('the bridge SWALLOWS the sink failure itself, so no caller has a promise to forget', async ({
    assert,
  }) => {
    // The streaming spine writes `void Promise.resolve(emit(...)).catch(() => {})` on
    // purpose: a metrics backend that rejects must not become an unhandled rejection.
    // A bridge that discarded the promise would hand it `undefined` to attach that catch
    // to and leave the real rejection floating, which under Node's default
    // --unhandled-rejections=throw takes the process down mid-stream.
    // N7 INVERTED THIS CASE'S CONTRACT, and it is the only case in the suite that had one to
    // invert. It asserted that the minter is TRANSPARENT: that it hands the sink's promise back so
    // the caller can write `void Promise.resolve(...).catch(() => {})`. That requirement on callers
    // was honoured at one wiring site out of twenty-four, and `=> void` is "return value ignored",
    // so every other site assigned an async function and left the rejection floating. The catch
    // lives in the minter now, so what this case asserts is the opposite and stronger thing: the
    // emitter answers `undefined`, the fleet count still moved, and the rejection never escapes.
    //
    // It also refutes N7's own measurement that "of the 36 specs mentioning emitMetric today, zero
    // make one reject or throw". This one did, which is why the design's proposed anti-inert spec is
    // not the first witness for the class but the second.
    const sink = bridgeAiMetrics(async () => {
      throw new Error('metrics backend down')
    })
    const captured: unknown[] = []
    const onUnhandled = (reason: unknown) => captured.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      assert.isUndefined(sink('t1', AI_REQUESTS_METRIC, 1))
      await settleRejectionBookkeeping()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
    assert.lengthOf(captured, 0, 'the backend failure never reaches the caller or the process')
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

  test('the companion families partition their events by outcome', ({ assert }) => {
    // Three families rather than one, because a shared `outcome` label would collide
    // on the word `refused`: a refused SESSION is a desktop that could not open a
    // stream, a refused PAYLOAD is a phone whose upload the gate turned away. One
    // series meaning both would answer neither question.
    countAiMetric(aiCompanionSessionMetric('refused'), 2)
    countAiMetric(aiCompanionSessionMetric('opened'), 5)
    countAiMetric(aiCompanionPayloadMetric('refused'), 3)
    countAiMetric(aiCompanionBusMetric('reconciled'), 1)
    const families = aiMetricFamilies()

    assert.deepEqual(
      [...familyNamed(families, 'ai_companion_sessions_total')!.samples].sort((a, b) =>
        a.labels.outcome! < b.labels.outcome! ? -1 : 1
      ),
      [
        { labels: { outcome: 'opened' }, value: 5 },
        { labels: { outcome: 'refused' }, value: 2 },
      ]
    )
    assert.deepEqual(familyNamed(families, 'ai_companion_payloads_total')!.samples, [
      { labels: { outcome: 'refused' }, value: 3 },
    ])
    assert.deepEqual(familyNamed(families, 'ai_companion_bus_total')!.samples, [
      { labels: { outcome: 'reconciled' }, value: 1 },
    ])
  })

  test('one companion stream never counts twice inside one family', ({ assert }) => {
    // A stream emits into the session vocabulary TWICE: once when it opens and once
    // when it ends. Both on one family would make sum(rate(...)) report twice the
    // session rate, which is the same double count ai_errors and ai_stream_disconnects
    // are kept apart to avoid. This is the assertion that keeps them apart: it fails
    // the moment somebody folds the endings back onto the starts.
    countAiMetric(aiCompanionSessionMetric('opened'), 1)
    countAiMetric(aiCompanionSessionMetric('delivered'), 1)
    const families = aiMetricFamilies()
    const starts = familyNamed(families, 'ai_companion_sessions_total')!
    const endings = familyNamed(families, 'ai_companion_session_endings_total')!
    assert.deepEqual(starts.samples, [{ labels: { outcome: 'opened' }, value: 1 }])
    assert.deepEqual(endings.samples, [{ labels: { outcome: 'delivered' }, value: 1 }])
    for (const family of [starts, endings]) {
      assert.equal(
        family.samples.reduce((sum, sample) => sum + sample.value, 0),
        1,
        `${family.name} counted one stream more than once`
      )
    }
  })

  test('the payload family says its outcomes are not a partition', ({ assert }) => {
    // A refused handoff emits its REASON and then `refused` from the catch, so the
    // four values overlap on purpose, exactly like the tool family. The help text is
    // the only place a dashboard author can learn that before adding them up.
    countAiMetric(aiCompanionPayloadMetric('tombstoned'), 1)
    countAiMetric(aiCompanionPayloadMetric('refused'), 1)
    assert.include(
      familyNamed(aiMetricFamilies(), 'ai_companion_payloads_total')!.help,
      'subsets of refused'
    )
  })

  test('every outcome any companion vocabulary declares reaches a family', ({ assert }) => {
    // The bindings are derived from the vocabularies, so this is the test that keeps
    // the derivation honest: a member added to a vocabulary without a binding would
    // emit a per-tenant counter that silently never reaches a scrape, and nothing
    // else in the suite would notice, because a metric with no binding is DROPPED
    // rather than rejected.
    const cases = [
      ...AI_COMPANION_SESSION_OUTCOMES.map((o) => aiCompanionSessionMetric(o)),
      ...AI_COMPANION_PAYLOAD_OUTCOMES.map((o) => aiCompanionPayloadMetric(o)),
      ...AI_COMPANION_BUS_OUTCOMES.map((o) => aiCompanionBusMetric(o)),
    ]
    const unbridged = cases.filter((name) => !isBridgedAiMetric(name))
    assert.deepEqual(
      unbridged,
      [],
      `these companion counters reach the per-tenant rail and no Prometheus family: ${unbridged.join(', ')}`
    )
    // Anti-inert: a matcher that answered true for anything would pass the line above
    // while binding nothing at all.
    assert.isFalse(isBridgedAiMetric('ai_companion_sessions_invented'))
  })

  test('every family the BINDINGS can produce carries help text', ({ assert }) => {
    // Deliberately driven from the bindings, not from `aiMetricFamilyNames()`. That
    // list IS the help table's keys, so asking it whether every family has help is
    // circular and can never fail. The drift worth catching runs the other way: a
    // family bound with no help entry, which reaches the scrape with a bare HELP line
    // and is missing from every list the docs and the other specs consult.
    const unhelped = aiBoundFamilyNames().filter(
      (name) => aiMetricFamilyHelp(name).trim().length === 0
    )
    assert.deepEqual(unhelped, [], `families bound with no help text: ${unhelped.join(', ')}`)
    assert.isAbove(aiBoundFamilyNames().length, 10, 'anti-inert: the binding table was read')
    // And every bound family really is declared, so the two lists cannot drift apart
    // in the other direction either.
    const undeclared = aiBoundFamilyNames().filter((name) => !aiMetricFamilyNames().includes(name))
    assert.deepEqual(undeclared, [])
  })

  test('a failing per-tenant sink still counts on the fleet rail', ({ assert }) => {
    // The bridge runs the counter FIRST, so the fleet number survives a metrics
    // backend that is having a bad day.
    //
    // N7 INVERTED THE SECOND HALF OF THIS CASE TOO. It asserted that a SYNCHRONOUS throw from the
    // sink escapes, which is the sibling of the rejection the case above used to let through, and
    // it escapes for the same reason it used to: nothing between the sink and the caller caught
    // anything. Inside a BullMQ worker that is a thrown job, a thrown job is a retried job, and
    // retrying a half-finished batch re-pays for every document that already succeeded. The
    // minter's try owns it now, and the two paths stay distinct in the body: a synchronous throw is
    // the `catch`, a rejection is the `.catch`.
    const sink = bridgeAiMetrics(() => {
      throw new Error('metrics backend down')
    })
    assert.doesNotThrow(() => sink('t1', AI_REQUESTS_METRIC, 1))
    assert.deepEqual(familyNamed(aiMetricFamilies(), 'ai_requests_total')!.samples, [
      { labels: {}, value: 1 },
    ])
  })
})

/**
 * K6 (D12-I6). This group did not exist, and that absence is the finding rather than an inert
 * guard: the control the invariant publishes is `grep -c "replication"` over this file returning
 * 0 against 20 `test(` hits, and `replication` was the one `AiMetricSources` member with no spec
 * anywhere. So the reader that folded four facts onto one `undefined` was held by nothing, and the
 * family's help text asserting that absence meant "no replication destination is wired" was a
 * sentence about three states it could not see.
 */
test.group('behavior: the replication reading has three states and absence is decidable', () => {
  test('a destination that has never answered is reported as unmeasured, not as unwired', ({
    assert,
  }) => {
    // THE POSITIVE CASE. A wired destination this box could not read: the lag family is ABSENT,
    // which is what preserves its own meaning, and the sibling gauge says which of the two wired
    // states holds. Before this both of those were the same silence.
    const families = aiMetricFamilies({
      replication: () => {
        throw new Error('the replication marks are unreadable')
      },
    })
    assert.isUndefined(familyNamed(families, 'ai_audit_replication_lag_seq'))
    assert.deepEqual(familyNamed(families, 'ai_audit_replication_measured')!.samples, [
      { labels: { state: 'read_failed' }, value: 0 },
    ])
  })

  test('a process that has not read yet is a different state from one whose read failed', ({
    assert,
  }) => {
    const families = aiMetricFamilies({
      replication: () => ({ state: 'unmeasured', reason: 'never_read' }),
    })
    assert.deepEqual(familyNamed(families, 'ai_audit_replication_measured')!.samples, [
      { labels: { state: 'never_read' }, value: 0 },
    ])
  })

  test('a deployment with no destination wired emits NEITHER family', ({ assert }) => {
    // THE ANTI-INERT HALF. Without it the case above passes against a gauge that is always
    // emitted, and "absence means nothing is wired" would stop being true of anything.
    countAiMetric(AI_REQUESTS_METRIC, 1)
    for (const families of [
      aiMetricFamilies({ replication: () => ({ state: 'not_configured' }) }),
      // And an omitted reader, which is the CLI and the spec: also nothing wired.
      aiMetricFamilies({}),
    ]) {
      assert.isDefined(familyNamed(families, 'ai_requests_total'))
      assert.isUndefined(familyNamed(families, 'ai_audit_replication_lag_seq'))
      assert.isUndefined(familyNamed(families, 'ai_audit_replication_measured'))
    }
  })

  test('a measured reading carries all three figures and says it is measured', ({ assert }) => {
    const families = aiMetricFamilies({
      replication: () => ({
        state: 'measured',
        worstLag: 42,
        laggingTenants: 3,
        tenantsAboveHead: 1,
      }),
    })
    assert.deepEqual(familyNamed(families, 'ai_audit_replication_measured')!.samples, [
      { labels: { state: 'measured' }, value: 1 },
    ])
    assert.deepEqual(
      Object.fromEntries(
        familyNamed(families, 'ai_audit_replication_lag_seq')!.samples.map((s) => [
          s.labels.kind,
          s.value,
        ])
      ),
      { worst: 42, tenants_behind: 3, tenants_above_head: 1 }
    )
  })

  test('a measured reading carrying a non-number is a failed read and not a figure', ({
    assert,
  }) => {
    // The fourth of the four facts the `undefined` carried, and the only one that keeps its old
    // destination: a read that did not produce a number is the same fact a throw reports.
    const families = aiMetricFamilies({
      replication: () => ({
        state: 'measured',
        worstLag: Number.NaN,
        laggingTenants: 0,
        tenantsAboveHead: 0,
      }),
    })
    assert.isUndefined(familyNamed(families, 'ai_audit_replication_lag_seq'))
    assert.deepEqual(familyNamed(families, 'ai_audit_replication_measured')!.samples, [
      { labels: { state: 'read_failed' }, value: 0 },
    ])
  })
})
