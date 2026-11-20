import { test } from '@japa/runner'
import AiIngestionQueue from '../../../../src/async/ingestion_queue.js'

/**
 * `countOf` requires a WHOLE number, and this file is the only thing that holds the predicate.
 *
 * WHY IT LANDS BEFORE THE BRANDING RATHER THAN WITH IT, which is D9's fix order and is the one
 * ordering in that table that comes from a retraction. D9-I8 brands every reported count as
 * `ReportedCount`, a type whose whole meaning is "this came from `countOf`, so it is a whole
 * non-negative number". The first design's row claimed `countOf` already required that. It did not:
 * the predicate was `Number.isFinite`, so `countOf(1.5)` returned `1.5` unchanged, and a brand
 * applied on top would have certified a predicate that is false. A spec asserting integrality
 * written at that point could not have discriminated anything either, being red before the fix,
 * after the fix and under the mutant alike. **The predicate has to be true before a type is allowed
 * to mean it**, so the tightening is its own change with its own case and the brand arrives on top of
 * something that holds.
 *
 * WHAT THIS CAN AND CANNOT REACH, said plainly because the honest reach is narrow. `countOf` is
 * module-private and is called by `readBatch` alone, which is reached through `AiIngestionQueue.status`
 * off a job's `returnvalue`. So the only way in is a job whose return value carries a fractional or
 * negative tally, and in this repository nothing writes one: `summarizeBatch` always writes
 * `items.length` and three integer tallies, and BullMQ's JSON round trip turns `NaN` and `Infinity`
 * into `null`, which the `typeof` gate above already catches. What is left, and what these cases
 * drive, is a value from a hand-edited key or from a different build of this package, which is
 * exactly the threat model the field-by-field narrowing around it was written against.
 *
 * `total` IS DELIBERATELY NOT ASSERTED HERE. It goes through a bare `typeof` gate rather than through
 * `countOf`, which is the defect D9-I8 closes with the brand; a case pinning it now would be a case
 * that has to be rewritten by the change it is meant to protect. The three counts that DO go through
 * the predicate are the subject of this file, and `total` is the subject of that one.
 */

const TENANT = '11111111-1111-4111-8111-111111110001'
const JOB_ID = 'job-1'

/** A queue whose one job hands back exactly the return value a case wants narrowed. */
function queueReturning(returnvalue: unknown): AiIngestionQueue {
  return new AiIngestionQueue({
    queue: {
      dispatch: async () => {},
      withTempQueue: async (_tenantId, fn) =>
        fn({
          getJob: async () => ({
            getState: async () => 'completed',
            attemptsMade: 0,
            returnvalue,
            progress: undefined,
          }),
        }),
    },
  })
}

test.group('behavior: every reported count is a whole number', () => {
  test('A FRACTIONAL TALLY IS SUBSTITUTED RATHER THAN REPORTED, which the old predicate did not do', async ({
    assert,
  }) => {
    const status = await queueReturning({
      items: [],
      total: 3,
      completed: 1.5,
      failed: 0,
      skipped: 0,
    }).status(TENANT, JOB_ID)

    // The discriminating assertion of the whole change. Under `Number.isFinite` this was `1.5`, and
    // a client reading "1.5 of your 3 documents completed" is being handed a number that cannot be
    // true of a count of documents.
    assert.equal(status?.batch?.completed, 0)
  })

  test('a negative tally is substituted too, which the old predicate also did', async ({
    assert,
  }) => {
    const status = await queueReturning({
      items: [],
      total: 3,
      completed: 0,
      failed: -1,
      skipped: 0,
    }).status(TENANT, JOB_ID)

    // The null arm of the case above: this one was already closed before the tightening, so it
    // passing proves the change did not WIDEN anything while narrowing the fractional case.
    assert.equal(status?.batch?.failed, 0)
  })

  test('a whole tally is passed through unchanged, which is what stops this being a zeroing function', async ({
    assert,
  }) => {
    const status = await queueReturning({
      items: [],
      total: 7,
      completed: 5,
      failed: 1,
      skipped: 1,
    }).status(TENANT, JOB_ID)

    assert.equal(status?.batch?.completed, 5)
    assert.equal(status?.batch?.failed, 1)
    assert.equal(status?.batch?.skipped, 1)
  })

  test('every reported count satisfies the predicate the brand will be allowed to mean', async ({
    assert,
  }) => {
    // The property, over all three at once and over the hostile values together, so a fourth count
    // added to `readBatch` without going through `countOf` is visible here rather than only at the
    // scan D9-I8 adds later.
    const status = await queueReturning({
      items: [],
      total: 9,
      completed: 1.5,
      failed: -2,
      skipped: Number.NaN,
    }).status(TENANT, JOB_ID)

    for (const [name, value] of Object.entries({
      completed: status?.batch?.completed,
      failed: status?.batch?.failed,
      skipped: status?.batch?.skipped,
    })) {
      assert.isTrue(
        typeof value === 'number' && Number.isInteger(value) && value >= 0,
        `${name} is ${String(value)}, which is not a whole non-negative number`
      )
    }
  })
})
