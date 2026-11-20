import { test } from '@japa/runner'
import {
  __resetAiMetricCounters,
  aiMetricFamilies,
  bridgeAiMetrics,
} from '../../../../src/guards/ai_metric_counters.js'
import { AI_REQUESTS_METRIC } from '../../../../src/config/constants.js'
import { settleRejectionBookkeeping } from '../../../helpers/settle_rejection.js'

/**
 * A REJECTING METRICS BACKEND NEVER REACHES THE CALLER OR THE PROCESS, and the fleet count still
 * moves.
 *
 * N7's behavioural half, and the only thing constraining the minter's BODY: the brand constrains
 * construction at all twenty-four wiring sites and says nothing about whether this function keeps
 * its catch.
 *
 * THE DEFECT WAS A SIGNATURE. `AiMetricEmitter` was `(t, n, v) => void`, and in TypeScript `=> void`
 * is not "returns nothing", it is "return value ignored": the one signature that makes assigning an
 * async function legal and its rejection silent. So `emitMetric: (t, n, v) => metrics.emitMetric(t,
 * n, v)` typechecked everywhere while handing a job a promise nobody attaches a catch to. The old
 * minter was deliberately TRANSPARENT and its docblock turned that into a requirement on callers,
 * honoured at one wiring out of twenty-four. Inside a BullMQ worker an unhandled rejection is a
 * thrown job, a thrown job is a retried job, and retrying a half-finished batch re-pays for every
 * document that already succeeded.
 *
 * **THE SETTLE IS THE PROMOTED HELPER AND NOT A MICROTASK LOOP**, which is the one thing about this
 * file that is load-bearing beyond the assertions. Node emits `unhandledRejection` in its per-tick
 * bookkeeping, AFTER the microtask queue drains, so a witness that awaits a couple of microtasks and
 * then asserts nothing was captured passes whether or not anything was swallowed. That version is
 * inert, and this repository has the written post-mortem at
 * `resilience_companion_tick_never_escapes.spec.ts`. The design's own first draft of this spec got it
 * wrong in exactly that way.
 *
 * ONE CORRECTION TO THE DESIGN, recorded here because it changes what this file is. N7 says "of the
 * 36 specs mentioning `emitMetric` today, zero make one reject or throw", and offers this spec as
 * the anti-inert witness for the class. That is false: `behavior_ai_metric_families.spec.ts` had TWO
 * such cases, one rejecting and one throwing synchronously, and both asserted the TRANSPARENT
 * contract this invariant inverts. They were rewritten in the same commit, because left alone they
 * would have been a green suite pinning a contract that no longer exists. So this file is the second
 * witness for the class and not the first, and the first ones are where the inversion is visible.
 */

const TENANT = 't1'

test.group('behavior: the metric sink swallows a rejecting backend', (group) => {
  group.each.setup(() => {
    __resetAiMetricCounters()
    return () => __resetAiMetricCounters()
  })

  test('A REJECTING BACKEND IS SWALLOWED AND THE FLEET COUNT STILL MOVES', async ({ assert }) => {
    const captured: unknown[] = []
    const onUnhandled = (reason: unknown) => captured.push(reason)
    process.on('unhandledRejection', onUnhandled)

    try {
      const emitter = bridgeAiMetrics(async () => {
        throw new Error('metrics backend down')
      })

      // Synchronous by contract: the caller gets nothing to attach a catch to, which is the point.
      assert.isUndefined(emitter(TENANT, AI_REQUESTS_METRIC, 1))
      await settleRejectionBookkeeping()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }

    assert.lengthOf(captured, 0, 'nothing was reported, which is what the catch in the minter buys')
    assert.deepEqual(
      aiMetricFamilies().find((f) => f.name === 'ai_requests_total')!.samples,
      [{ labels: {}, value: 1 }],
      'and the fleet number is correct BECAUSE the counter runs before the backend call'
    )
  })

  test('a synchronously throwing backend is swallowed too, which is the sibling path', async ({
    assert,
  }) => {
    // Two different paths in the minter's body: a synchronous throw is the `catch`, a rejection is
    // the `.catch`. A fix that only covered one would leave the other taking a worker down, and
    // which one a sink uses is not something a wiring site chooses deliberately.
    const emitter = bridgeAiMetrics(() => {
      throw new Error('metrics backend down')
    })

    assert.doesNotThrow(() => emitter(TENANT, AI_REQUESTS_METRIC, 1))
    assert.deepEqual(aiMetricFamilies().find((f) => f.name === 'ai_requests_total')!.samples, [
      { labels: {}, value: 1 },
    ])
  })

  test('and a healthy backend is still called, which is the null arm', async ({ assert }) => {
    // Without this, a minter that simply ignored its sink would pass both cases above. The whole
    // point of the bridge is that BOTH rails are written, and "swallows failures" must not become
    // "never calls the backend".
    const seen: [string, string, number][] = []
    const emitter = bridgeAiMetrics((tenantId: string, name: string, value: number) => {
      seen.push([tenantId, name, value])
    })

    emitter(TENANT, AI_REQUESTS_METRIC, 3)
    await settleRejectionBookkeeping()

    assert.deepEqual(seen, [[TENANT, AI_REQUESTS_METRIC, 3]])
    assert.deepEqual(aiMetricFamilies().find((f) => f.name === 'ai_requests_total')!.samples, [
      { labels: {}, value: 3 },
    ])
  })

  test('A PLAIN ARROW IS NOT AN EMITTER, which is the construction half', ({ assert }) => {
    // The brand, asserted the only way a runtime spec can: the minted value is a function and the
    // type that refuses a plain arrow is checked by `tsc`, which this suite runs under. The two job
    // deps declare `AiMetricEmitter`, so `emitMetric: () => {}` at any wiring site is a build
    // failure, and three spec doubles had to be minted when the brand landed.
    assert.isFunction(bridgeAiMetrics(() => {}))
  })
})
