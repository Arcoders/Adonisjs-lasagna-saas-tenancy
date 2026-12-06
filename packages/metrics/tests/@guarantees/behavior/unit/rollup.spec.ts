import { test } from '@japa/runner'
import {
  buildMonthlyRollupSql,
  endOfLastCompletedMonth,
  endOfMonth,
  firstOfMonth,
  monthBuckets,
  monthChunkBounds,
  resolveRollupWindow,
} from '../../../../src/rollup.js'

/**
 * The witness for wave 10's first carried row.
 *
 * `src/rollup.ts` landed here byte for byte from the frozen kernel, which is what
 * `design/sol-build/satellite-carry-ledger.json` records and what rule 1 of
 * `scripts/check-satellite-carried-diff.mjs` holds: reverse the row's rewrites, of which that row
 * has none, and the git blob id has to come back as `db260abb`. So a hand editing that module is a
 * red run rather than a reviewer's problem.
 *
 * WHY THE ROW OWES A SPEC AT ALL, AND IT IS NOT ONLY HYGIENE. Both of this module's real consumers
 * are rows wave 10 has not landed, the `tenant_metrics_rollup` command and the monthly model, and
 * `knip.json` makes `tests/**` an entry of this package. Without this file the module is reachable
 * from nothing and knip reports it, and the two repairs a tired hand reaches for are both wrong:
 * publishing it from the barrel is surface with no measured demand, which the user's decision of
 * 2026-09-22 withdraws, and silencing knip hides a module nobody can call. A witness is the answer
 * that costs nothing it should not cost.
 *
 * The assertions are the frozen spec's, from
 * `packages/core/tests/@guarantees/behavior/unit/behavior_rollup.spec.ts` at `e861abd`, so they are
 * what the kernel's own suite held over these seven functions and not a weaker set written here.
 * What changed is the prose, under the house voice.
 */
test.group('rollup | the recompute statement overwrites and never accumulates', () => {
  const sql = buildMonthlyRollupSql()

  test('the identifiers are placeholders and only the dates are parameters', ({ assert }) => {
    // Two `??.??` pairs give four `??`, for the target and the source relation, and exactly two
    // single `?` for the date bounds. An identifier that arrived as a parameter would be quoted as
    // a value and the statement would not run; one spliced in as text is the injection this shape
    // exists to refuse.
    assert.equal((sql.match(/\?\?/g) ?? []).length, 4)
    const dateParams = sql.replace(/\?\?/g, '').match(/\?/g) ?? []
    assert.equal(dateParams.length, 2)
    assert.match(sql, /WHERE period >= \? AND period <= \?/)
  })

  test('the conflict clause overwrites with EXCLUDED rather than adding to what is there', ({
    assert,
  }) => {
    assert.match(sql, /ON CONFLICT \(tenant_id, month\) DO UPDATE/)
    assert.include(sql, 'EXCLUDED.request_count')
    // The trap this asserts against: `col = col + EXCLUDED.col` reads as the natural thing to write
    // and makes a re-run over the same range double every tenant's usage, which is a billing input.
    assert.notMatch(sql, /request_count\s*\+/)
  })

  test('the month bucket is the whitelisted DATE_TRUNC and never a caller value', ({ assert }) => {
    assert.include(sql, "DATE_TRUNC('month', period)::date")
  })
})

test.group('rollup | the month arithmetic is UTC', () => {
  test('firstOfMonth is the first day, and a first day is already one', ({ assert }) => {
    assert.equal(firstOfMonth('2026-06-24'), '2026-06-01')
    assert.equal(firstOfMonth('2026-06-01'), '2026-06-01')
  })

  test('endOfMonth answers 30, 31 and both Februaries', ({ assert }) => {
    assert.equal(endOfMonth('2026-06-15'), '2026-06-30')
    assert.equal(endOfMonth('2026-01-01'), '2026-01-31')
    assert.equal(endOfMonth('2024-02-10'), '2024-02-29')
    assert.equal(endOfMonth('2026-02-10'), '2026-02-28')
  })

  test('endOfLastCompletedMonth excludes the open month and crosses a year', ({ assert }) => {
    assert.equal(endOfLastCompletedMonth('2026-06-24'), '2026-05-31')
    // The first day of a month maps to the previous month's end rather than to its own.
    assert.equal(endOfLastCompletedMonth('2026-03-01'), '2026-02-28')
    assert.equal(endOfLastCompletedMonth('2026-01-15'), '2025-12-31')
  })
})

test.group('rollup | resolveRollupWindow decides what a run covers', () => {
  test('with neither bound it runs from the earliest metric to the last completed month', ({
    assert,
  }) => {
    assert.deepEqual(resolveRollupWindow({ minPeriod: '2025-03-15', asOf: '2026-06-24' }), {
      since: '2025-03-01',
      until: '2026-05-31',
    })
  })

  test('an explicit window is honoured verbatim, open month included', ({ assert }) => {
    // A host backfilling deliberately is not a mistake to correct here, and the read side is what
    // refuses to serve an open month.
    assert.deepEqual(
      resolveRollupWindow({
        minPeriod: '2025-03-15',
        since: '2026-01-01',
        until: '2026-06-24',
        asOf: '2026-06-24',
      }),
      { since: '2026-01-01', until: '2026-06-24' }
    )
  })

  test('an explicit since alone still stops at the last completed month', ({ assert }) => {
    assert.deepEqual(
      resolveRollupWindow({ minPeriod: null, since: '2026-01-01', asOf: '2026-06-24' }),
      { since: '2026-01-01', until: '2026-05-31' }
    )
  })

  test('an empty table with no explicit since answers null rather than a window', ({ assert }) => {
    // This is the absence that must not be conflated with a value: a window computed from no data
    // would be an unbounded statement, and the caller no-ops on the null instead.
    assert.isNull(resolveRollupWindow({ minPeriod: null, asOf: '2026-06-24' }))
  })
})

test.group('rollup | the window is walked one month at a time', () => {
  test('monthBuckets names every month the window touches, ascending', ({ assert }) => {
    assert.deepEqual(monthBuckets('2026-01-15', '2026-03-10'), [
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
    ])
    assert.deepEqual(monthBuckets('2026-01-05', '2026-01-31'), ['2026-01-01'])
    assert.deepEqual(monthBuckets('2025-11-05', '2026-02-20'), [
      '2025-11-01',
      '2025-12-01',
      '2026-01-01',
      '2026-02-01',
    ])
  })

  test('an inverted window yields no buckets at all', ({ assert }) => {
    assert.deepEqual(monthBuckets('2026-03-01', '2026-01-01'), [])
  })

  test('monthChunkBounds clamps the first and last bucket to the window edges', ({ assert }) => {
    const window = { since: '2026-01-15', until: '2026-03-10' }
    assert.deepEqual(monthChunkBounds('2026-01-01', window), { lo: '2026-01-15', hi: '2026-01-31' })
    assert.deepEqual(monthChunkBounds('2026-02-01', window), { lo: '2026-02-01', hi: '2026-02-28' })
    assert.deepEqual(monthChunkBounds('2026-03-01', window), { lo: '2026-03-01', hi: '2026-03-10' })
  })
})
