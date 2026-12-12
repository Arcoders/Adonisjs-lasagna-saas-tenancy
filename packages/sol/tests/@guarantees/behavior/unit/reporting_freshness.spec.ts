import { test } from '@japa/runner'
import { isStale, mapDataAsOf, staleDays } from '../../../../src/sdk/freshness.js'

/**
 * The three pure helpers behind the "how fresh is the reporting data?" signal, which the metrics
 * satellite's opt-in doctor check is the one real consumer of.
 *
 * WHY THE ABSENCES ARE THE SUBJECT. All three functions have a value answer and an absence answer,
 * and the consumer renders each absence as a sentence an operator acts on. `mapDataAsOf` answering
 * null becomes "tenant_metrics is empty. Has tenant:metrics:flush ever run?", which is a claim
 * about the database. `isStale` answering true on a null is what makes an empty table a warning at
 * all. And `staleDays` answering null rather than zero is the one that would be invisible: zero
 * means "flushed today" and null means "there is nothing to measure", and they are one keystroke
 * apart in the source and one word apart in an operator's reading of the same report.
 *
 * THE UTC ASSERTIONS USE AN INDEPENDENT ORACLE on purpose. Comparing a luxon format against a
 * luxon-derived expectation proves that two calls agree with each other, which they would also do
 * if both read the local zone. So the expected value comes from `Date.prototype.toISOString`, which
 * is UTC by specification and knows nothing about this module. One caveat is worth stating because
 * it bounds what these cases can catch: on a machine whose local zone IS UTC the distinction has no
 * observable consequence, so the corpus below spans a whole day of instants to make any non-zero
 * offset differ on at least one of them.
 */

/** UTC calendar date of an instant, computed without luxon, which is the whole point. */
const utcDate = (iso: string) => new Date(iso).toISOString().slice(0, 10)

/** Instants spread across a day, so any local offset puts at least one of them on another date. */
const ACROSS_THE_CLOCK = [
  '2026-03-01T00:00:00Z',
  '2026-03-01T00:30:00Z',
  '2026-03-01T06:00:00Z',
  '2026-03-01T12:00:00Z',
  '2026-03-01T18:00:00Z',
  '2026-03-01T22:45:00Z',
  '2026-03-01T23:30:00Z',
  '2026-03-01T23:59:59Z',
]

test.group('reporting freshness | the flushed period, coerced', () => {
  test('ABSENT IS NULL, in each of the three ways a row can fail to carry a period', ({
    assert,
  }) => {
    // `MAX(period)` over no rows is a row whose single column is null, and a query that matched no
    // row at all is no row, which is why `?.[0]` at the call site can hand this `undefined`. All
    // three are the same fact and the only answer that does not invent one is null.
    assert.isNull(mapDataAsOf(undefined))
    assert.isNull(mapDataAsOf({}))
    assert.isNull(mapDataAsOf({ as_of: null }))
    assert.isNull(mapDataAsOf({ as_of: undefined }))
  })

  test('a JavaScript Date is read as its UTC calendar date and not as the local one', ({
    assert,
  }) => {
    // A driver that types the column as a date hands over a `Date`, and the period it represents is
    // a UTC day. Read in the local zone, every host west of Greenwich reports yesterday for half the
    // day and every host east of it reports tomorrow, which moves the staleness arithmetic by a day
    // in whichever direction the operator happens to be sitting.
    for (const iso of ACROSS_THE_CLOCK) {
      assert.equal(
        mapDataAsOf({ as_of: new Date(iso) }),
        utcDate(iso),
        `${iso} was not read in UTC`
      )
    }
  })

  test('an ISO string is read as its UTC calendar date, offset and all', ({ assert }) => {
    // The shape the one real consumer actually produces, since it asks for `MAX(period)::text`. An
    // offset in the string is the case that separates "parse it as UTC" from "parse it and then
    // convert", and both of those from "parse it in the local zone".
    for (const iso of ACROSS_THE_CLOCK) {
      assert.equal(mapDataAsOf({ as_of: iso }), utcDate(iso), `${iso} was not read in UTC`)
    }
    assert.equal(mapDataAsOf({ as_of: '2026-03-01T23:30:00-05:00' }), '2026-03-02')
    assert.equal(mapDataAsOf({ as_of: '2026-03-02T00:30:00+02:00' }), '2026-03-01')
    assert.equal(mapDataAsOf({ as_of: '2026-03-01' }), '2026-03-01')
  })

  test('AN UNREADABLE VALUE INVENTS NOTHING, which is the half that must never regress', ({
    assert,
  }) => {
    // The must: no fabricated date, ever, whatever arrives. A reader that fell back to "now" would
    // report a perfectly fresh fleet on a host whose flush died years ago, and a reader that fell
    // back to the epoch would report every host as stale.
    //
    // AND THE FOLD IS RECORDED HERE RATHER THAN REPAIRED. Null has two meanings coming out of this
    // function, "there is no period" and "I could not read the period", and the consumer prints the
    // first one as fact: `metrics_freshness_check.ts:79` chooses its code with `asOf ?
    // 'metrics_stale' : 'metrics_absent'` and the message for the second reads "tenant_metrics is
    // empty. Has tenant:metrics:flush ever run?". So any value this coercion cannot parse becomes
    // an assertion about the operator's database that is not true. What bounds it today is the
    // `::text` cast on a date column, which cannot produce a string luxon refuses, and that is a
    // property of the one call site rather than of this function.
    for (const value of ['not a date', '', 'yesterday', '2026-13-45', 1700000000000, 0, {}, []]) {
      assert.isNull(
        mapDataAsOf({ as_of: value }),
        `${JSON.stringify(value)} was coerced into a date`
      )
    }
    assert.isNull(mapDataAsOf({ as_of: new Date('nonsense') }))
  })
})

test.group('reporting freshness | stale, fresh, and the boundary between them', () => {
  test('NO DATA IS STALE, which is what turns an empty table into a warning', ({ assert }) => {
    // The deliberate asymmetry with `staleDays` two groups down, and the reason it is deliberate:
    // the question "is the flush still running?" is answered by a table that has never been
    // written just as well as by one that stopped being written, so an absence here is a finding
    // and not an abstention.
    assert.isTrue(isStale(null, '2026-03-10', 2))
    assert.isTrue(isStale(null, '2026-03-10', 0))
    assert.isTrue(isStale(null, '2026-03-10', 365))
  })

  test('THE THRESHOLD ITSELF IS FRESH, so a two-day threshold admits data from two days ago', ({
    assert,
  }) => {
    // A comparison written `>=` moves every host's warning a day earlier and makes a threshold of
    // zero mean "warn always", which is the shape an operator reads as a broken check rather than
    // as stale data. The three cases are the day before the boundary, the boundary, and the day
    // after, because only the middle one distinguishes the two spellings.
    assert.isFalse(isStale('2026-03-08', '2026-03-10', 2), 'one day inside the threshold')
    assert.isFalse(isStale('2026-03-08', '2026-03-10', 2.0), 'the boundary is fresh')
    assert.isTrue(isStale('2026-03-07', '2026-03-10', 2), 'one day past the threshold')
    // And a hair past the boundary is stale, which is what says the comparison is on the real
    // difference rather than on whole days rounded somewhere.
    assert.isTrue(isStale('2026-03-08T00:00:00Z', '2026-03-10T00:00:01Z', 2))
  })

  test('a threshold of zero means the data must be from today, and today still passes', ({
    assert,
  }) => {
    assert.isFalse(isStale('2026-03-10', '2026-03-10', 0))
    assert.isTrue(isStale('2026-03-09', '2026-03-10', 0))
  })

  test('A FUTURE PERIOD IS FRESH RATHER THAN NEGATIVELY STALE, because clocks disagree', ({
    assert,
  }) => {
    // A flush host a few minutes ahead of the doctor host writes a period in the future, and the
    // honest reading of that is "the flush is running", not an age below zero compared against a
    // threshold. The far-future case is in the corpus because an arithmetic sign error makes a date
    // a year ahead the stalest thing in the fleet.
    //
    // AND THE LINE THAT LOOKS LIKE THE MECHANISM IS NOT IT, measured by a plant that SURVIVED.
    // Deleting `if (ageDays < 0) return false` leaves all thirteen cases in this file green, and it
    // has to: a negative age is already not greater than a threshold of zero or more, so that line
    // only changes the answer for a NEGATIVE threshold, which no caller passes. What this case
    // really holds is the DIRECTION of the subtraction, and that is killed: swapping `n.diff(a)`
    // for `a.diff(n)` turns every stale host fresh and reddens three cases including this one.
    assert.isFalse(isStale('2026-03-11', '2026-03-10', 2))
    assert.isFalse(isStale('2027-03-10', '2026-03-10', 2))
    assert.isFalse(isStale('2026-03-10T00:00:01Z', '2026-03-10T00:00:00Z', 0))
  })

  test('AN UNREADABLE DATE IS STALE, which is the conservative direction and not the convenient one', ({
    assert,
  }) => {
    // Either side of the comparison. A `now` that does not parse is the caller's own bug and the
    // answer still has to be the safe one: reported as stale, an operator looks and finds nothing
    // wrong, which costs them a minute; reported as fresh, a dead flush is invisible for as long as
    // whatever produced the unparseable value lasts.
    assert.isTrue(isStale('nonsense', '2026-03-10', 2))
    assert.isTrue(isStale('2026-03-08', 'nonsense', 2))
    assert.isTrue(isStale('', '2026-03-10', 2))
  })
})

test.group('reporting freshness | an age of nothing is not an age of zero', () => {
  test('NO DATA HAS NO AGE, and that is null and not zero', ({ assert }) => {
    // The sharpest absence in this module. Zero is a real age and it means the newest flushed
    // period is today, which is the healthiest state the fleet can be in. Null means there is
    // nothing to be an age of. They go into the same `meta.staleDays` field of the doctor's issue,
    // so a reader of that report sees either "0" or nothing at all, and `0` there would say the
    // metrics pipeline ran today on a host where it has never run.
    assert.isNull(staleDays(null, '2026-03-10'))
    assert.isNotNull(staleDays('2026-03-10', '2026-03-10'))
    assert.equal(staleDays('2026-03-10', '2026-03-10'), 0)
  })

  test('an unreadable date on either side has no age either', ({ assert }) => {
    assert.isNull(staleDays('nonsense', '2026-03-10'))
    assert.isNull(staleDays('2026-03-08', 'nonsense'))
    assert.isNull(staleDays('', '2026-03-10'))
  })

  test('the age is whole days, floored, so a day and a half is one day', ({ assert }) => {
    // Rounded up it would report two days where the threshold comparison in `isStale` is reading
    // one and a half, and the message the operator gets carries both numbers in one sentence.
    assert.equal(staleDays('2026-03-09T00:00:00Z', '2026-03-10T12:00:00Z'), 1)
    assert.equal(staleDays('2026-03-01', '2026-03-10'), 9)
    assert.equal(staleDays('2026-03-09T23:00:00Z', '2026-03-10T00:00:00Z'), 0)
  })

  test('A FUTURE PERIOD IS CLAMPED TO ZERO rather than reported as a negative age', ({
    assert,
  }) => {
    // The same clock skew `isStale` admits, arriving at the field an operator reads. "Flushed minus
    // three days ago" is a sentence nobody can act on, and the clamp is what makes the two
    // functions agree about the same host: fresh, and zero days old.
    assert.equal(staleDays('2026-03-11', '2026-03-10'), 0)
    assert.equal(staleDays('2027-03-10', '2026-03-10'), 0)
    assert.isFalse(isStale('2026-03-11', '2026-03-10', 2))
  })
})
