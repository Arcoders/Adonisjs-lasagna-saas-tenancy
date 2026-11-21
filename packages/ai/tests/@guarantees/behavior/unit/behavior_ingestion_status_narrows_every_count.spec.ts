import { test } from '@japa/runner'
import AiIngestionQueue from '../../../../src/async/ingestion_queue.js'

/**
 * EVERY COUNT A STATUS ENDPOINT HANDS A CLIENT IS WHOLE AND NOT NEGATIVE, in all three readers.
 *
 * N8's behavioural half. The brand is compile-time and needs no spec: a raw `number` is not a
 * `ReportedCount`, so `total: v.total` does not compile, and `check-ai-no-count-cast` holds the one
 * route back. What this file holds is that the readers actually mint, and which fields were loose.
 *
 * THE DEFECT WAS A READER THAT REBUILDS A PAYLOAD FIELD BY FIELD AND THEN PASSES ONE THROUGH.
 * `readBatch` sent `total: v.total` through a bare `typeof` gate while its three siblings went
 * through the narrowing, and the same looseness sat at `readResult` for `count`, `inserted` and
 * `dimension`, and in the item loop for `index` and `inserted`. At least six fields across three
 * readers in one file, with the correct reader thirty lines away, which is what makes this a type
 * rather than six patches.
 *
 * **THE REACH IS NARROW AND IS SAID SO RATHER THAN DRESSED UP.** No HTTP input produces a bad count:
 * `summarizeBatch` always writes `total: items.length` and BullMQ's JSON round trip turns `NaN` and
 * `Infinity` into `null`, which the `typeof` gate already catches. What reaches these cases is a
 * negative or non-integer from a hand-edited Redis key or a different build of this package, which
 * is exactly the threat model the field-by-field narrowing around it was written against.
 *
 * `index` IS THE ONE FIELD OUTSIDE THE BRANDED SET, and its case is the last one here. A corrupt
 * item reported `-1` before, a sentinel the response contract never documented; it reports `null`
 * now, which is a response-contract change on `GET /ai/embed/jobs/:id` and is named as one. What it
 * must NOT become is a branded count, because a non-negative count would turn an unidentifiable item
 * into a real item 0 and collide with the real item 0 in the list a client uses to know which of its
 * fifty documents to resubmit.
 */

const TENANT = '11111111-1111-4111-8111-11111111f001'
const JOB_ID = 'job-1'

/** A queue whose one job hands back exactly the return value a case wants narrowed. */
function queueReturning(returnvalue: unknown, progress?: unknown): AiIngestionQueue {
  return new AiIngestionQueue({
    queue: {
      dispatch: async () => {},
      withTempQueue: async (_tenantId, fn) =>
        fn({
          getJob: async () => ({
            getState: async () => 'completed',
            attemptsMade: 0,
            returnvalue,
            progress,
          }),
        }),
    },
  })
}

/** Whole and not negative, which is what `ReportedCount` is allowed to mean. */
function isReported(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

test.group('behavior: the ingestion status narrows every count', () => {
  test('READBATCH NARROWS `total`, which is the field that was passed straight through', async ({
    assert,
  }) => {
    // The discriminating case. `total: -1` reached a client unchanged, because this one field went
    // through a bare `typeof` gate while `completed`, `failed` and `skipped` next to it did not.
    const status = await queueReturning({
      items: [],
      total: -1,
      completed: 2,
      failed: 0,
      skipped: 0,
    }).status(TENANT, JOB_ID)

    assert.equal(status?.batch?.total, 0)
    assert.isTrue(isReported(status?.batch?.total))
  })

  test('READRESULT narrows `count`, `inserted` and `dimension`', async ({ assert }) => {
    // Three more fields with the same shape: two bare `typeof` tests and one ternary default, all
    // thirty lines from the function that narrows properly.
    const status = await queueReturning({
      count: -1,
      inserted: 1.5,
      model: 'text-embed',
      dimension: -3,
    }).status(TENANT, JOB_ID)

    assert.equal(status?.result?.count, 0)
    assert.equal(status?.result?.inserted, 0)
    assert.equal(status?.result?.dimension, 0)
  })

  test('AND THE ITEM LOOP narrows `inserted` while reporting a corrupt `index` as null', async ({
    assert,
  }) => {
    const status = await queueReturning({
      items: [
        { index: 'x', outcome: 'completed', reason: null, inserted: 1.5 },
        { index: 1, outcome: 'completed', reason: null, inserted: 2 },
      ],
      total: 2,
      completed: 2,
      failed: 0,
      skipped: 0,
    }).status(TENANT, JOB_ID)

    const [corrupt, sound] = status!.batch!.items
    assert.isNull(
      corrupt!.index,
      'an unidentifiable item reports null, never -1 and never 0: 0 is a real item in this list'
    )
    assert.equal(corrupt!.inserted, 0)
    assert.equal(sound!.index, 1, 'and a sound index is passed through, not zeroed')
    assert.equal(sound!.inserted, 2)
  })

  test('readProgress narrows its four counts too, which were four casts', async ({ assert }) => {
    // These were `v.total as number` and three siblings: an assertion does not check the shape it
    // asserts, so the all-or-nothing gate above them was the only thing standing there, and it
    // admitted a fractional value.
    const status = await queueReturning(undefined, {
      total: 4,
      completed: 1,
      failed: 0,
      skipped: 0,
    }).status(TENANT, JOB_ID)

    for (const [name, value] of Object.entries(status!.progress!)) {
      assert.isTrue(isReported(value), `${name} is ${String(value)}`)
    }
  })

  test('the PROPERTY, over every count the three readers hand back at once', async ({ assert }) => {
    // One hostile payload through all three, so a seventh field added loose next month is visible
    // here as well as at the compiler.
    const status = await queueReturning(
      {
        items: [{ index: -5, outcome: 'failed', reason: 'doc_fetch_blocked', inserted: -2 }],
        total: 1.5,
        completed: Number.NaN,
        failed: -1,
        skipped: 2.5,
        count: -1,
        inserted: 1.5,
        model: 'm',
        dimension: -3,
      },
      { total: -1, completed: 1.5, failed: Number.NaN, skipped: -2 }
    ).status(TENANT, JOB_ID)

    const counts: [string, unknown][] = [
      ['batch.total', status?.batch?.total],
      ['batch.completed', status?.batch?.completed],
      ['batch.failed', status?.batch?.failed],
      ['batch.skipped', status?.batch?.skipped],
      ['item.inserted', status?.batch?.items[0]?.inserted],
      ['result.count', status?.result?.count],
      ['result.inserted', status?.result?.inserted],
      ['result.dimension', status?.result?.dimension],
    ]
    for (const [name, value] of counts) {
      assert.isTrue(isReported(value), `${name} is ${String(value)}`)
    }
    // `progress` is all-or-nothing by design: a partial progress object reads as authoritative
    // counts that are simply wrong, which is worse than no progress at all. A hostile one is
    // therefore absent rather than zeroed, and that is a different fail posture from the counts
    // above on purpose.
    assert.isNull(status?.progress ?? null)
    // And `index` is the exception in the other direction: `null`, not a branded zero.
    assert.isNull(status?.batch?.items[0]?.index ?? null)
  })
})
