import { test } from '@japa/runner'
import {
  boundedBatch,
  type BoundedBatchOptions,
} from '../../../../src/sdk/unpublished/bounded_batch.js'

/**
 * The bounded-concurrency core behind `mapTenants`, which is how every fleet-wide command in this
 * package walks a tenant list.
 *
 * WHAT A WRONG ANSWER COSTS HERE, AND WHY THE WIDTH IS MEASURED RATHER THAN READ. The width is a
 * promise to the operator's database: one connection per in-flight tenant, against a pool whose
 * ceiling the process derives at boot. A clamp that let `0` through would run nothing and report a
 * clean sweep over an empty result set, and a clamp that let the width grow would open as many
 * tenant connections as the fleet has tenants. Neither is visible in a return value, so every case
 * below observes the PEAK number of workers in flight rather than the output.
 *
 * THE SECOND SUBJECT IS THE ERROR POSTURE, which is two postures with one flag. `continueOnError`
 * decides whether a tenant that throws is a collected error or the end of the run, and the
 * documented bound on the second is the one that is easy to lose: the call rejects only AFTER the
 * slice that was already in flight has settled, so nothing is left running behind a thrown error
 * and no rejection dangles. That is asserted by watching the workers rather than by trusting the
 * shape of the code.
 */

/** The options record, with the two fields every case here varies and a key that is the item. */
const opts = (
  concurrency: number,
  continueOnError: boolean,
  keyOf: (item: string) => string = (item) => item
): BoundedBatchOptions<string> => ({ concurrency, continueOnError, keyOf })

/** A worker that records when it starts and stops, so the peak width is observable. */
const tracked = (onCall?: (item: string) => Promise<string>) => {
  const state = { inFlight: 0, peak: 0, started: [] as string[], finished: [] as string[] }
  const worker = async (item: string): Promise<string> => {
    state.inFlight += 1
    state.peak = Math.max(state.peak, state.inFlight)
    state.started.push(item)
    try {
      if (onCall) return await onCall(item)
      await new Promise((resolve) => setTimeout(resolve, 5))
      return item.toUpperCase()
    } finally {
      state.inFlight -= 1
      state.finished.push(item)
    }
  }
  return { state, worker }
}

const six = ['a', 'b', 'c', 'd', 'e', 'f']

test.group('bounded batch | the width is a promise to the database', () => {
  test('the declared width is the peak, and it is actually reached', async ({ assert }) => {
    // Both halves matter. A sequential implementation satisfies "never more than two in flight" and
    // makes a fleet sweep take as long as the fleet is long, which is the reason this function
    // exists at all, so the peak is asserted to EQUAL the width and not merely to be under it.
    const { state, worker } = tracked()
    await boundedBatch(six, worker, opts(2, true))
    assert.equal(state.peak, 2)
    assert.lengthOf(state.finished, 6)
  })

  test('A WIDTH BELOW ONE IS CLAMPED TO ONE, so nothing is a refusal to work', async ({
    assert,
  }) => {
    // The R6 shape in an arithmetic field. Zero, a negative, a fraction below one and `NaN` are
    // four different ways for a caller to have failed to compute a width, and the one answer none
    // of them may produce is "do nothing": a sweep over no tenants returns an empty result set,
    // which reads exactly like a fleet with no work to do. `NaN` is in the corpus because it is
    // what arithmetic on an unread config field produces, and it is the one a `Math.max` alone does
    // not catch, since every comparison against `NaN` is false.
    const widths = [0, -5, 0.5, Number.NaN]
    assert.isAbove(widths.length, 3, 'the clamp corpus is trivial')
    for (const width of widths) {
      const { state, worker } = tracked()
      const result = await boundedBatch(['a', 'b'], worker, opts(width, true))
      assert.equal(state.peak, 1, `width ${width} did not clamp to one`)
      assert.lengthOf(result.results, 2, `width ${width} dropped work`)
    }
  })

  test('a fractional width is floored rather than rounded up', async ({ assert }) => {
    // Rounding up would breach the ceiling the caller computed, which is the direction that costs
    // connections. 1.9 workers is one worker.
    const { state, worker } = tracked()
    await boundedBatch(six, worker, opts(1.9, true))
    assert.equal(state.peak, 1)
  })

  test('an infinite width runs the whole list at once, which is what the option promises', async ({
    assert,
  }) => {
    const { state, worker } = tracked()
    await boundedBatch(six, worker, opts(Number.POSITIVE_INFINITY, true))
    assert.equal(state.peak, 6)
  })

  test('a width wider than the list is the list, not a crash or a pad', async ({ assert }) => {
    const { state, worker } = tracked()
    const result = await boundedBatch(['a'], worker, opts(99, true))
    assert.equal(state.peak, 1)
    assert.deepEqual(result.results, [{ key: 'a', value: 'A' }])
  })

  test('an empty list does no work and reports two empty lists', async ({ assert }) => {
    const { state, worker } = tracked()
    const result = await boundedBatch([], worker, opts(4, true))
    assert.deepEqual(result, { results: [], errors: [] })
    assert.isEmpty(state.started)
  })
})

test.group('bounded batch | what comes back, and in what order', () => {
  test('results come back in input order across slices, not in completion order', async ({
    assert,
  }) => {
    // The caller correlates by key, so this is not a correctness requirement for a caller that
    // reads the keys. It is a requirement for the operator reading the printed output of a fleet
    // command, where a list that reorders itself between runs cannot be diffed. The workers below
    // finish in deliberately reversed order inside each slice.
    const delays = new Map([
      ['a', 20],
      ['b', 1],
      ['c', 20],
      ['d', 1],
    ])
    const result = await boundedBatch(
      ['a', 'b', 'c', 'd'],
      async (item: string) => {
        await new Promise((resolve) => setTimeout(resolve, delays.get(item) ?? 0))
        return item.toUpperCase()
      },
      opts(2, true)
    )
    assert.deepEqual(result.results, [
      { key: 'a', value: 'A' },
      { key: 'b', value: 'B' },
      { key: 'c', value: 'C' },
      { key: 'd', value: 'D' },
    ])
  })

  test('the key is computed ONCE per item and carried on the result and on the error alike', async ({
    assert,
  }) => {
    // The key is the only thing correlating an outcome with the tenant it belongs to, and it is
    // computed once because a caller may well be reading a database row to produce it.
    const calls: string[] = []
    const result = await boundedBatch(
      ['ok', 'bad'],
      async (item: string) => {
        if (item === 'bad') throw new Error('it failed')
        return item.toUpperCase()
      },
      opts(2, true, (item) => {
        calls.push(item)
        return `tenant:${item}`
      })
    )
    assert.deepEqual(calls, ['ok', 'bad'])
    assert.deepEqual(result.results, [{ key: 'tenant:ok', value: 'OK' }])
    assert.lengthOf(result.errors, 1)
    assert.equal(result.errors[0]!.key, 'tenant:bad')
    assert.equal(result.errors[0]!.error.message, 'it failed')
  })

  test('a falsy result is a result, not a missing one', async ({ assert }) => {
    // The outcome is read through `if (r.ok)` rather than through the value, which is what keeps a
    // worker that legitimately returns `undefined`, `0` or `false` out of the error list. A reader
    // written against the value would turn a tenant with nothing to do into a failure.
    const result = await boundedBatch<string, unknown>(
      ['u', 'z', 'f'],
      async (item: string) => (item === 'u' ? undefined : item === 'z' ? 0 : false),
      opts(3, true, (item) => item)
    )
    assert.deepEqual(result.results, [
      { key: 'u', value: undefined },
      { key: 'z', value: 0 },
      { key: 'f', value: false },
    ])
    assert.isEmpty(result.errors)
  })
})

test.group('bounded batch | collecting errors, and refusing to', () => {
  test('a thrown item is collected and THE REST OF THE FLEET STILL RUNS', async ({ assert }) => {
    // The whole point of the collecting posture: one tenant's broken migration does not stop the
    // other ninety-nine, and the operator gets one list of the ones that failed. The assertion is
    // on the workers that ran, because an implementation that stopped at the failing SLICE would
    // still return a plausible-looking error list.
    const { state, worker } = tracked(async (item) => {
      if (item === 'b') throw new Error(`broken ${item}`)
      return item.toUpperCase()
    })
    const result = await boundedBatch(six, worker, opts(2, true))
    assert.lengthOf(state.finished, 6)
    assert.lengthOf(result.results, 5)
    assert.deepEqual(
      result.errors.map((e) => e.key),
      ['b']
    )
  })

  test('a worker that REJECTS rather than throwing is collected too', async ({ assert }) => {
    // The await inside the mapper is what makes these the same thing. Without it the rejected
    // promise is the `value` of a successful result: the error is never reported, the caller's
    // success count is right, and a promise nobody awaits sits in the results array.
    const result = await boundedBatch(
      ['a'],
      (item: string) => Promise.reject(new Error(`rejected ${item}`)),
      opts(4, true, (item) => item)
    )
    assert.isEmpty(result.results)
    assert.lengthOf(result.errors, 1)
    assert.equal(result.errors[0]!.error.message, 'rejected a')
  })

  test('A NON-CONTINUING RUN REJECTS, which is a refusal that must happen', async ({ assert }) => {
    await assert.rejects(
      () =>
        boundedBatch(
          six,
          async (item: string) => {
            if (item === 'b') throw new Error('stop here')
            return item.toUpperCase()
          },
          opts(2, false)
        ),
      /stop here/
    )
  })

  test('IT REJECTS ONLY AFTER THE IN-FLIGHT SLICE HAS SETTLED, and no later slice begins', async ({
    assert,
  }) => {
    // The documented bound, and the reason `Promise.allSettled` is in that line rather than
    // `Promise.all`. The naive fail-fast rejects the moment the first worker throws, which leaves
    // the siblings of that slice running against a database the caller has already given up on, and
    // on this path the caller is a command that is about to exit. The slow sibling below is the
    // witness: it has to have FINISHED by the time the rejection arrives.
    //
    // The second half is the complement. A slice that is settled is not a licence to start the next
    // one, so `d` and the two after it must never have been touched.
    //
    // WHAT THIS CASE CANNOT SEE, measured by a plant that SURVIVED and recorded where a reader meets
    // it. Adding the naive `if (!opts.continueOnError) throw error` to the mapper, with
    // `Promise.allSettled` left alone, leaves all sixteen cases in this file green: `allSettled`
    // waits for every member of the slice whether the mapper resolves or rejects, so it carries the
    // property on its own and the throw site is invisible from out here. Removing `allSettled` does
    // kill this case, but it also changes the shape of what the loop reads, so the kill is not
    // attributable to the timing alone. The property is witnessed; its mechanism is not localised.
    const { state, worker } = tracked(async (item) => {
      if (item === 'a') throw new Error('first fails')
      await new Promise((resolve) => setTimeout(resolve, 30))
      return item.toUpperCase()
    })
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      await assert.rejects(() => boundedBatch(six, worker, opts(3, false)), /first fails/)
      assert.deepEqual(state.started, ['a', 'b', 'c'], 'a later slice was started')
      assert.deepEqual(
        [...state.finished].sort(),
        ['a', 'b', 'c'],
        'the call rejected while its own slice was still in flight'
      )
      assert.equal(state.inFlight, 0)
      // A turn of the macrotask queue, because an unhandled rejection is reported after the
      // microtask queue drains and not at the moment it is created.
      await new Promise((resolve) => setTimeout(resolve, 20))
      assert.isEmpty(unhandled, 'a rejection was left dangling behind the refusal')
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  test('the error a non-continuing run throws is the one the WORKER threw, unwrapped', async ({
    assert,
  }) => {
    // An operator reads this on a terminal, so a wrapper carrying "one or more items failed" costs
    // them the one line that says which tenant and why. Identity is asserted rather than the
    // message, so a re-thrown copy does not pass.
    const mine = new Error('the original')
    let caught: unknown
    try {
      await boundedBatch(
        ['a'],
        async () => Promise.reject(mine),
        opts(1, false, (i) => i)
      )
    } catch (error) {
      caught = error
    }
    assert.strictEqual(caught, mine)
  })
})

test.group('bounded batch | an item whose key cannot be computed', () => {
  test('A THROWING keyOf IS REPORTED RATHER THAN CRASHING THE SWEEP, under the collecting posture', async ({
    assert,
  }) => {
    // THE COMMENT ON THAT BRANCH IS FALSE AND THIS IS THE MEASUREMENT. The source says "the mapper
    // always resolves (it catches), so this is always 'fulfilled'; the defensive `rejected` branch
    // keeps us safe if that ever changes", and the mapper reads `opts.keyOf(item)` OUTSIDE its own
    // try block. So a `keyOf` that throws rejects the mapper, the branch described as defensive is
    // the branch that runs, and it is reachable from the published `mapTenants` by any caller whose
    // key function reads a field off a row that is not there.
    //
    // What must hold is that the sweep survives it: the other tenants are processed and the failure
    // is reported. What is lost is the attribution, and that is the R6 edge worth naming: the error
    // is filed under the literal string `unknown`, which is a value a real `keyOf` may also return,
    // so "I could not work out which tenant this was" and "the tenant called unknown" are the same
    // row in the operator's output.
    const result = await boundedBatchKeyThrow()
    assert.deepEqual(result.results, [{ key: 'a', value: 'A' }])
    assert.lengthOf(result.errors, 1)
    assert.equal(result.errors[0]!.error.message, 'no key for b')
    assert.equal(result.errors[0]!.key, 'unknown')
  })

  test('under the refusing posture a key that cannot be computed rejects the call', async ({
    assert,
  }) => {
    await assert.rejects(
      () =>
        boundedBatch(
          ['a', 'b'],
          async (item: string) => item.toUpperCase(),
          opts(1, false, (item) => {
            if (item === 'b') throw new Error('no key for b')
            return item
          })
        ),
      'no key for b'
    )
  })
})

/** The collecting-posture run with a key function that throws on its second item. */
async function boundedBatchKeyThrow() {
  return boundedBatch(
    ['a', 'b'],
    async (item: string) => item.toUpperCase(),
    opts(1, true, (item) => {
      if (item === 'b') throw new Error('no key for b')
      return item
    })
  )
}
