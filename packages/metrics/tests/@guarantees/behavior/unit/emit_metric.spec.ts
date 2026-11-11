import { test } from '@japa/runner'
import {
  MetricsService,
  COUNTER_TTL_SECONDS,
  counterKey,
  periodOf,
} from '../../../../src/metrics_service.js'
import { InMemoryCounterStore } from '../../../../src/in_memory_counter_store.js'
import type { MetricCounterStore } from '../../../../src/types.js'

/** A clock fixed to one instant, so the period in the key is assertable. */
const at = (iso: string) => () => new Date(iso)

test.group('metrics | emitMetric writes the counter the drain will read', () => {
  test('writes one counter under the tenant, period and name, with the declared TTL', async ({
    assert,
  }) => {
    const calls: Array<{ key: string; amount: number; ttl: number }> = []
    const store: MetricCounterStore = {
      async increment(key, amount, ttl) {
        calls.push({ key, amount, ttl })
      },
    }

    const metrics = new MetricsService({ store, now: at('2026-11-11T22:30:00.000Z') })
    await metrics.emitMetric('acme', 'ai_tokens_in', 412)

    assert.lengthOf(calls, 1)
    assert.deepEqual(calls[0], {
      key: 'custom_metrics:acme:2026-11-11:ai_tokens_in',
      amount: 412,
      ttl: COUNTER_TTL_SECONDS,
    })
  })

  test('the period is UTC, so an instant late in the day does not roll into tomorrow', async ({
    assert,
  }) => {
    // 23:30 UTC is already the next calendar day in several zones a server might run in.
    // The period has to be the UTC day or two instances in two zones file the same request
    // under two different keys.
    assert.equal(periodOf(new Date('2026-11-11T23:30:00.000Z')), '2026-11-11')
    assert.equal(periodOf(new Date('2026-11-12T00:30:00.000Z')), '2026-11-12')
  })

  test('the value defaults to one, which is what a plain occurrence counter wants', async ({
    assert,
  }) => {
    const store = new InMemoryCounterStore()
    const metrics = new MetricsService({ store, now: at('2026-11-11T10:00:00.000Z') })

    await metrics.emitMetric('acme', 'ai_requests')
    await metrics.emitMetric('acme', 'ai_requests')

    assert.equal(store.read(counterKey('acme', 'ai_requests', '2026-11-11')), 2)
  })

  test('a store that refuses never reaches the caller, and the drop is announced', async ({
    assert,
  }) => {
    // Fail-open is the posture every caller in this tree relies on: the AI emits off the
    // reject path, so a metric that throws would turn an observability write into a 500.
    const warnings: string[] = []
    const store: MetricCounterStore = {
      async increment() {
        throw new Error('store is down')
      },
    }

    const metrics = new MetricsService({
      store,
      now: at('2026-11-11T10:00:00.000Z'),
      onWarn: (message) => warnings.push(message),
    })

    await metrics.emitMetric('acme', 'ai_requests', 1)

    assert.lengthOf(warnings, 1)
    assert.include(warnings[0]!, 'dropped metric "ai_requests"')
  })
})

test.group('metrics | the in-memory store bounds itself', () => {
  test('a write for a new key past capacity is dropped and counted, not evicted', async ({
    assert,
  }) => {
    const store = new InMemoryCounterStore({ capacity: 2 })

    await store.increment('a', 1, 10)
    await store.increment('b', 1, 10)
    await store.increment('c', 1, 10)

    assert.deepEqual(store.keys(), ['a', 'b'])
    assert.equal(store.droppedWrites(), 1)
  })

  test('a key already present keeps accumulating once capacity is reached', async ({ assert }) => {
    // Evicting instead of dropping would reset a counter mid-period, so a drain would read a
    // partial value as if it were the whole one. Dropping the new key loses a metric and
    // says so; evicting an old one corrupts a metric and does not.
    const store = new InMemoryCounterStore({ capacity: 1 })

    await store.increment('a', 5, 10)
    await store.increment('b', 1, 10)
    await store.increment('a', 5, 10)

    assert.equal(store.read('a'), 10)
    assert.isUndefined(store.read('b'))
  })
})
