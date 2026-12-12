import { test } from '@japa/runner'
import { renderPrometheus } from '../../../../src/health/unpublished/metrics_exporter.js'
import type { MetricsSnapshot } from '../../../../src/health/unpublished/metrics_exporter.js'
import { CIRCUIT_STATES } from '../../../../src/contracts/breaker.js'
import { RLS_PROTECTED_SET_GAUGE } from '../../../../src/observability/unpublished/names.js'

/**
 * `renderPrometheus`: one pure function over a plain snapshot, and the two things it must never do.
 *
 * ## THE FIRST IS AN ABSENCE THAT MUST NOT BECOME A VALUE
 *
 * `MetricsSnapshot.rlsProtectedSet` is optional, and the renderer reads
 * `if (planes !== undefined)` rather than the `?? []` its neighbours use. That is deliberate and
 * the field's own docblock says why: a scrape taken in a process that never booted sol has NO
 * answer about which relations ISO-05 protects, and three gauges reading zero would publish
 * "no relation is protected" as a measurement nobody made. `exactOptionalPropertyTypes` is on in
 * this package, so an absent key and a key holding `undefined` are different states, and this is
 * the surface where the difference reaches an operator's alert.
 *
 * `isolation_backstop_wiring.spec.ts` already holds absent against POPULATED. What it does not
 * hold, and what this file adds, is absent against the EMPTY ARRAY, which is the input that
 * separates the two readings: a booted host that protects nothing. Under a `?? []` read those two
 * render identically, and the spec that compared absent with populated would still have passed.
 *
 * ## THE SECOND IS A LINE PROMETHEUS CANNOT PARSE
 *
 * The exposition format is line-oriented and a scrape is accepted or rejected WHOLE. So one
 * unescaped newline in a host-supplied `help` string, or one value rendered as `NaN` where the
 * parser wants a number, does not cost that family: it costs every family in the payload,
 * including the kernel's own. The last group holds the structural properties over a deliberately
 * hostile snapshot rather than over a tidy one.
 *
 * ## AND ONE MEASURED HOLE IS RECORDED HERE RATHER THAN ASSERTED
 *
 * `CIRCUIT_STATE_VALUE`'s docblock says the `?? 0` that made an unknown breaker state scrape as a
 * HEALTHY one is gone. The compile-time half is true: the record is keyed on `CircuitState`, so a
 * fourth state does not compile. The runtime half is not, and it is one call away:
 * `metricLine` at `metrics_exporter.ts:81` renders `Number.isFinite(value) ? value : 0`, and an
 * off-vocabulary state reads `undefined` out of the record, which is not finite, so it renders 0,
 * which is CLOSED. Nothing in this file asserts that, because the spec must hold what the code MUST
 * do and the repair is not mine to write. What it does assert is the fact that makes the hole
 * matter: 0 means CLOSED and nothing else does.
 */

/** The smallest legal snapshot: the five required fields and nothing optional. */
function bareSnapshot(): MetricsSnapshot {
  return { tenantsTotal: 0, tenantsByStatus: {}, circuits: {}, queues: [], uptimeSeconds: 1 }
}

/** The metric lines of a rendered payload, in order, with the HELP and TYPE commentary removed. */
function valueLines(rendered: string): string[] {
  return rendered.split('\n').filter((line) => line.length > 0 && !line.startsWith('#'))
}

test.group('ISO-05: an unmeasured plane set is not a measured zero', () => {
  test('ABSENT renders no protected-set family at all', ({ assert }) => {
    const rendered = renderPrometheus(bareSnapshot())
    assert.notInclude(rendered, RLS_PROTECTED_SET_GAUGE.relations)
    assert.notInclude(rendered, RLS_PROTECTED_SET_GAUGE.rowScope)
    assert.notInclude(rendered, RLS_PROTECTED_SET_GAUGE.armed)
  })

  test('an EMPTY array renders the family and no rows, which is a different claim', ({
    assert,
  }) => {
    // THE INPUT THAT SEPARATES THE TWO READINGS. A host that booted sol and derived nothing has an
    // answer, and the answer is "nothing". A `?? []` read here would make this payload identical to
    // the one above, and "nobody booted sol" would be published as "nothing is protected".
    const rendered = renderPrometheus({ ...bareSnapshot(), rlsProtectedSet: [] })
    assert.include(
      rendered,
      `# TYPE ${RLS_PROTECTED_SET_GAUGE.relations} gauge`,
      'a booted host that protects nothing declared no family, so the absence and the zero are one state again'
    )
    assert.include(rendered, `# TYPE ${RLS_PROTECTED_SET_GAUGE.rowScope} gauge`)
    assert.include(rendered, `# TYPE ${RLS_PROTECTED_SET_GAUGE.armed} gauge`)
    // Declared and empty: the family exists in the payload and carries no series.
    assert.notInclude(valueLines(rendered).join('\n'), RLS_PROTECTED_SET_GAUGE.relations)
  })

  test('the two payloads DIFFER, which is the whole assertion in one line', ({ assert }) => {
    // Written as a comparison rather than as two separate inclusion checks because that is the
    // property: whatever the renderer chooses to emit, it must not emit the same bytes for "no
    // answer" and for "the answer is nothing". An inclusion check passes for both if a later edit
    // folds them, as long as the fold happens to omit the gauge name from both.
    assert.notEqual(
      renderPrometheus(bareSnapshot()),
      renderPrometheus({ ...bareSnapshot(), rlsProtectedSet: [] })
    )
  })

  test('a populated plane set renders one row per plane including its zeros', ({ assert }) => {
    // The null arm. Without it the three cases above are satisfied by a renderer that emits the
    // headers and never a row, and the family would be permanently empty on every host.
    const rendered = renderPrometheus({
      ...bareSnapshot(),
      rlsProtectedSet: [
        { plane: 'tenant', relations: 0, rowScope: true, armed: false },
        { plane: 'backoffice', relations: 2, rowScope: true, armed: true },
      ],
    })
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.relations}{plane="tenant"} 0`)
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.armed}{plane="tenant"} 0`)
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.relations}{plane="backoffice"} 2`)
    assert.include(rendered, `${RLS_PROTECTED_SET_GAUGE.armed}{plane="backoffice"} 1`)
  })
})

test.group('the breaker state gauge is one number per state', () => {
  test('every state in the closed vocabulary renders a DISTINCT value', ({ assert }) => {
    // Total over `CIRCUIT_STATES` rather than over the three names spelled here, so a fourth state
    // added to the contract arrives in this loop without an edit. What it refuses is two states
    // sharing a number, which would make the gauge unable to express one of them.
    const seen = new Map<string, string>()
    for (const state of CIRCUIT_STATES) {
      const rendered = renderPrometheus({
        ...bareSnapshot(),
        circuits: { t1: { state, failures: 0, successes: 0, fallbackCalls: 0, tenantId: 't1' } },
      })
      const line = valueLines(rendered).find((l) => l.startsWith('multitenancy_circuit_state'))
      assert.isString(line, `${state} rendered no circuit_state line`)
      const value = line?.slice(line.lastIndexOf(' ') + 1) ?? ''
      assert.isFalse(seen.has(value), `${state} renders the same number as ${seen.get(value)}`)
      seen.set(value, state)
    }
    assert.lengthOf(seen, CIRCUIT_STATES.length)
  })

  test('and 0 means CLOSED, which is why an absence must never fall through to it', ({
    assert,
  }) => {
    // The fact the measured hole in this file's docblock rests on. It is asserted rather than
    // assumed because the argument for the total record is only as strong as this: if 0 were not a
    // healthy reading, `metricLine`'s non-finite fallback would be harmless.
    const rendered = renderPrometheus({
      ...bareSnapshot(),
      circuits: {
        t1: { state: 'CLOSED', failures: 0, successes: 0, fallbackCalls: 0, tenantId: 't1' },
      },
    })
    assert.include(rendered, 'multitenancy_circuit_state{tenant_id="t1"} 0')
  })
})

test.group('one malformed line costs the whole scrape, so there are none', () => {
  /**
   * A snapshot carrying everything a host can put in one, including the hostile strings. The
   * satellite families arrive pre-validated in production, so the only free-form text that reaches
   * the renderer from outside is `help`, and `escapeHelp` is what stands in front of it.
   */
  function hostileSnapshot(): MetricsSnapshot {
    return {
      tenantsTotal: 3,
      tenantsByStatus: { 'active': 2, 'weird"status': 1 },
      circuits: {
        'tenant"with\\quote': {
          state: 'OPEN',
          failures: 1,
          successes: 2,
          fallbackCalls: 0,
          tenantId: 'tenant"with\\quote',
        },
      },
      queues: [
        {
          tenantId: 't1',
          queueName: 'line\nbreak',
          waiting: 1,
          active: 0,
          completed: 0,
          failed: 0,
          delayed: 0,
        },
      ],
      poolSaturation: [
        { connection: 'tenant_1', numUsed: 1, numFree: 1, numPending: 0, max: 2, ratio: 0.5 },
      ],
      // A NON-FINITE value on purpose, and it is the realistic one rather than a contrivance:
      // `utilization` is `(committed + outstanding) / ceiling` computed by the quotas satellite, so
      // a quota whose ceiling is zero hands this renderer a NaN. It is the input `metricLine`'s
      // finite fallback exists for.
      quotaCeilings: [
        { quota: 'tokens', ceiling: 0, committed: 0, outstanding: 0, utilization: Number.NaN },
      ],
      isthmus: {
        guarded: [{ pillar: 'seal', severity: 'critical', value: 1 }],
        rejected: [{ id: 'seal.tenant_context', pillar: 'seal', severity: 'critical', value: 1 }],
        dropped: [{ severity: 'critical', reason: 'no_emitter', value: 1 }],
      },
      satellites: {
        families: [
          {
            satellite: 'billing',
            name: 'billing_charges_total',
            type: 'counter',
            help: 'a help string\nwith a newline and a \\ backslash',
            samples: [{ labels: { route: 'checkout' }, value: 7 }],
          },
        ],
        dropped: [{ satellite: 'billing', reason: 'invalid_name', value: 2 }],
      },
      rlsProtectedSet: [{ plane: 'tenant', relations: 1, rowScope: true, armed: true }],
      uptimeSeconds: 42,
    }
  }

  test('a newline in a host-supplied help string stays INSIDE its HELP line', ({ assert }) => {
    // The defect a raw newline produces: the text after it becomes a line of its own, and a line
    // that is neither a comment nor `name value` makes Prometheus reject the entire scrape, the
    // kernel's own families included. `escapeHelp` is what turns it into two literal characters.
    //
    // THIS CASE IS WRITTEN THE WAY IT IS BECAUSE THE OBVIOUS VERSION WAS NOT A WITNESS. The first
    // version asserted that no line fails a `name value` regex, and the plant that deleted the
    // newline escaping SURVIVED it: the orphaned tail begins with a word followed by a space, so
    // it IMPERSONATES a metric line called `with`. The plant went red on two neighbouring cases
    // instead, which means the file was green for the right reason and this case was green for the
    // wrong one. What holds the rule is where the tail ENDED UP, so that is what is asserted.
    const lines = renderPrometheus(hostileSnapshot()).split('\n')
    const helpLines = lines.filter((line) => line.startsWith('# HELP billing_charges_total'))
    assert.lengthOf(helpLines, 1, 'the family declared its help text more than once')
    assert.include(
      helpLines[0] ?? '',
      'with a newline',
      'the text after the raw newline left the HELP line and became a line of its own'
    )
  })

  test('and no line in the payload is unparseable, which is the weaker structural read', ({
    assert,
  }) => {
    // Kept beside the case above rather than instead of it, because the two refuse different
    // things: this one catches a tail that does NOT happen to look like a metric name, which is
    // most of them, and the case above catches the one that does.
    const bad = renderPrometheus(hostileSnapshot())
      .split('\n')
      .filter(
        (line) =>
          line.length > 0 && !line.startsWith('#') && !/^[a-zA-Z_:][a-zA-Z0-9_:]*[{ ]/.test(line)
      )
    assert.deepEqual(bad, [], `unparseable line(s): ${bad.join(' | ')}`)
  })

  test('every value is a number the parser accepts, never NaN or Infinity', ({ assert }) => {
    // This is what `metricLine`'s non-finite fallback buys, and it is worth holding because the
    // alternative is not a wrong gauge but a REJECTED PAYLOAD: Prometheus accepts or refuses a
    // scrape whole, so one `NaN` token costs the kernel's own families too. The snapshot above
    // carries a NaN utilization so this case has a real subject rather than only tidy inputs.
    //
    // The price is in this file's docblock and is worth restating: a value that cannot be rendered
    // is reported as 0, which is a real reading and not an absence. That is the same fold as the
    // breaker-state one, and it is why 0 must never be the healthy end of a gauge whose absence
    // falls through to it.
    for (const line of valueLines(renderPrometheus(hostileSnapshot()))) {
      const value = line.slice(line.lastIndexOf(' ') + 1)
      assert.isTrue(
        Number.isFinite(Number(value)),
        `"${line}" ends in "${value}", which Prometheus cannot read`
      )
    }
  })

  test('a quoted or backslashed label value is escaped rather than closing the label set', ({
    assert,
  }) => {
    const rendered = renderPrometheus(hostileSnapshot())
    assert.include(rendered, 'tenant_id="tenant\\"with\\\\quote"')
    assert.notInclude(rendered, 'tenant_id="tenant"with')
  })

  test('satellite families render AFTER the kernel owns its say', ({ assert }) => {
    // The module's own claim, in its words: satellite families render last "so a misbehaving
    // satellite can only ever affect the tail of the payload". It is a real property and not
    // cosmetic, because a truncated or refused response loses the tail first.
    const rendered = renderPrometheus(hostileSnapshot())
    const satellite = rendered.indexOf('billing_charges_total')
    assert.isAbove(satellite, 0)
    for (const kernelFamily of [
      'multitenancy_tenants_total',
      'multitenancy_queue_jobs',
      'multitenancy_isthmus_guarded_total',
      RLS_PROTECTED_SET_GAUGE.relations,
    ]) {
      assert.isBelow(
        rendered.indexOf(kernelFamily),
        satellite,
        `${kernelFamily} renders after a satellite family`
      )
    }
  })

  test('every family declares its TYPE before the first series carrying its name', ({ assert }) => {
    // An exposition-format requirement rather than a preference: a series whose family was never
    // typed is read as untyped, and the operator's rate() over a counter silently becomes a gauge
    // read. It is asserted over the hostile snapshot so every optional section is present.
    const lines = renderPrometheus(hostileSnapshot()).split('\n')
    const typed = new Set<string>()
    for (const line of lines) {
      if (line.startsWith('# TYPE ')) {
        typed.add(line.split(' ')[2] ?? '')
        continue
      }
      if (line.length === 0 || line.startsWith('#')) continue
      const name = line.slice(
        0,
        Math.min(...[line.indexOf('{'), line.indexOf(' ')].filter((i) => i > 0))
      )
      assert.isTrue(typed.has(name), `${name} carries a series before its TYPE line`)
    }
    assert.isAbove(
      typed.size,
      8,
      'the hostile snapshot rendered almost nothing, so this measured little'
    )
  })
})
