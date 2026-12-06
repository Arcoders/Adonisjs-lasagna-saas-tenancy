import { test } from '@japa/runner'
import MetricRecorded from '../../../../src/events/metric_recorded.js'
import MetricsFlushed from '../../../../src/events/metrics_flushed.js'
import type { MetricRecordedPayload } from '../../../../src/events/metric_recorded.js'
import type { MetricsFlushedPayload } from '../../../../src/events/metrics_flushed.js'

/**
 * The witness for wave 10's two metrics event rows, landed on 2026-12-06 as the first `rewritten`
 * rows of this carry, each for one reason: the frozen prose asserted a dispatcher this tree does
 * not have, and `metrics_flushed.ts` also named a `reporting` satellite that exists nowhere here.
 * The bodies are otherwise the frozen ones, which rule 1 of
 * `scripts/check-satellite-carried-diff.mjs` holds by reversing each row's docblock pair and
 * demanding the frozen blob back.
 *
 * WHAT A SPEC CAN AND CANNOT WITNESS HERE, declared because the gap is the point of the rows. An
 * event class is a payload carrier: what a spec reaches is the shape it carries and the identity a
 * listener subscribes by. What no spec here can reach is the DISPATCH, because nothing in this tree
 * dispatches either event: `MetricsService` is the sink and the drain is two pending rows of this
 * same wave. So these assertions hold the carrier and they do not hold that anybody ever fires it,
 * and the day the flush command lands is the day that half becomes testable.
 *
 * These rows also owe a spec for the mechanical reason wave 10's first row did: `knip.json` makes
 * `tests/**` an entry of this package, neither event is published from the barrel, and publishing
 * them is a decision the user reserved, since `export *` would carry the payload interface and not
 * the class a host subscribes with.
 */
test.group('metrics | the recorded event carries the counter a drain will read', () => {
  test('the payload is carried verbatim, which is all a listener gets', ({ assert }) => {
    const payload: MetricRecordedPayload = {
      tenantId: 'acme',
      name: 'ai_tokens_in',
      value: 412,
      period: '2026-12-06',
    }
    const event = new MetricRecorded(payload)

    // Carried by reference and not copied: a listener mutating it would see the caller's object,
    // which is the frozen shape and is why the field is `readonly`.
    assert.strictEqual(event.payload, payload)
    assert.equal(event.payload.name, 'ai_tokens_in')
    assert.equal(event.payload.value, 412)
  })

  test('the period is the UTC day bucket the sink writes, as a string', ({ assert }) => {
    // The sink keys its counter on `YYYY-MM-DD` in UTC, so the event carries the same spelling
    // rather than a Date: a listener comparing against a local-time day would be off by one for
    // half the fleet, and a Date would invite exactly that.
    const event = new MetricRecorded({
      tenantId: 'acme',
      name: 'ai_tokens_in',
      value: 1,
      period: '2026-12-06',
    })

    assert.isString(event.payload.period)
    assert.match(event.payload.period, /^\d{4}-\d{2}-\d{2}$/)
  })
})

test.group('metrics | the flushed event reports what a flush wrote', () => {
  test('the tenant count is optional, because a flush need not have computed one', ({ assert }) => {
    // An absent count is not a count of zero, and the payload keeps the two apart: zero tenants
    // written and "this flush did not count" are different facts, and folding them would be the
    // absence-conflated-with-a-value shape in a field a dashboard reads.
    const counted = new MetricsFlushed({ period: '2026-12-06', tenantCount: 17 })
    const uncounted: MetricsFlushedPayload = { period: '2026-12-06' }

    assert.equal(counted.payload.tenantCount, 17)
    assert.isUndefined(new MetricsFlushed(uncounted).payload.tenantCount)
  })

  test('a count of zero survives as zero and not as absent', ({ assert }) => {
    const event = new MetricsFlushed({ period: '2026-12-06', tenantCount: 0 })

    assert.strictEqual(event.payload.tenantCount, 0)
    assert.isDefined(event.payload.tenantCount)
  })
})

test.group('metrics | a listener subscribes by class identity', () => {
  test('the two events are distinct classes, so one handler cannot answer for both', ({
    assert,
  }) => {
    // `emitter.on(Class, handler)` matches by identity. Two events that compared equal, or one
    // re-exported under the other's name, would fire the wrong handler and the tally a dashboard
    // reads would come from the wrong flush.
    assert.notStrictEqual(MetricRecorded, MetricsFlushed)
    assert.equal(MetricRecorded.name, 'MetricRecorded')
    assert.equal(MetricsFlushed.name, 'MetricsFlushed')
  })

  test('both classes are constructible with no emitter in sight', ({ assert }) => {
    // The one assertion in this file about the ROWS rather than the classes. Both frozen docblocks
    // named a live dispatcher and one named a `reporting` satellite; the repair is what makes the
    // rows `rewritten`, and a hand restoring the frozen prose turns rule 1 of the carry gate red
    // rather than this test. What this holds is the direction no gate can: that the classes stay
    // constructible with no emitter in sight, which is what a sink-only tree can offer.
    assert.doesNotThrow(
      () => new MetricRecorded({ tenantId: 'a', name: 'b', value: 1, period: '2026-12-06' })
    )
    assert.doesNotThrow(() => new MetricsFlushed({ period: '2026-12-06' }))
  })
})
