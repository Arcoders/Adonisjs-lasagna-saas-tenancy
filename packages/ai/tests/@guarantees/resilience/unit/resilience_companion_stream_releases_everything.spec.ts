import { test } from '@japa/runner'
import CompanionStreamRunner, {
  type CompanionStreamBus,
  type CompanionStreamLease,
  type CompanionStreamSessions,
} from '../../../../src/companion/companion_stream.js'
import type { CompanionSessionRecord } from '../../../../src/companion/companion_envelope.js'
import type { StreamTarget } from '../../../../src/stream/stream_extension.js'
import {
  AI_COMPANION_MAX_READ_FAILURES,
  AI_COMPANION_READ_TIMEOUT_MS,
  AI_COMPANION_TEARDOWN_GRACE_MS,
} from '../../../../src/config/constants.js'
import { HEARTBEAT_FRAME } from '../../../../src/runtime/sse_constants.js'
import { FakeIncomingMessage, FakeServerResponse } from '../../../helpers/fake_http_context.js'
import { sseFrames } from '../../../helpers/companion_doubles.js'

/**
 * What a companion stream leaves behind when it ends, on every path it can end on.
 *
 * A stream that waits for a phone is the longest-lived request this package serves,
 * and everything it holds is something a pod runs out of: a socket, a Redis
 * subscription, a lease slot, a timer. The adversarial pass over the design found
 * three separate leaks in the first shape, all of them invisible in ordinary testing
 * because they only show up after the response is over:
 *
 * A deadline timer armed for the session's remaining life and never cleared. The
 * common case is delivery in seconds against a five-minute session, so every
 * completed stream left a live, REFERENCED timer for the rest of that window: they
 * accumulate at the arrival rate, and a SIGTERM during a rolling deploy cannot exit
 * until the longest one elapses.
 *
 * A heartbeat tick whose Redis work outlives the response. `clearInterval` cancels
 * future ticks and does nothing about the one already in flight, so its continuation
 * resumed after the finally and wrote to a response that had ended, which surfaces as
 * an unhandled rejection inside an interval callback and takes the pod down.
 *
 * A subscription released before its SUBSCRIBE had landed, leaving the process
 * subscribed to a channel with nobody listening, forever.
 *
 * So the assertions here are about the state AFTER the run resolves, which is the
 * only place any of those three are visible.
 */

const TENANT = 'tenant-1'
const SESSION = 'session-1'
const CHANNEL = `ai:cmp:ch:${TENANT}:${SESSION}`

function record(overrides: Partial<CompanionSessionRecord> = {}): CompanionSessionRecord {
  return {
    v: 1,
    owner: 'f'.repeat(64),
    principalHash: 'a'.repeat(64),
    openedAt: 1_000_000,
    expiresAt: 1_300_000,
    rev: 0,
    payload: null,
    ...overrides,
  }
}

/** A target over the fake response, with a real disconnect latch. */
function target(): { target: StreamTarget; res: FakeServerResponse; raw: FakeIncomingMessage } {
  const res = new FakeServerResponse()
  const raw = new FakeIncomingMessage()
  return {
    res,
    raw,
    target: {
      sink: res as never,
      flushHeaders: () => res.flushHeaders(),
      disconnect: () => {
        const controller = new AbortController()
        const onClose = () => controller.abort()
        raw.on('close', onClose)
        return { signal: controller.signal, dispose: () => raw.removeListener('close', onClose) }
      },
    },
  }
}

/** A bus that counts its live listeners, so a leak is a number rather than a feeling. */
function countingBus(): CompanionStreamBus & { live: () => number; reconciles: number } {
  const listeners = new Map<string, Set<(message: string) => void>>()
  const bus = {
    reconciles: 0,
    live: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
    attach: async (options: {
      channel: string
      tenantId: string
      listener: (message: string) => void
    }) => {
      let set = listeners.get(options.channel)
      if (!set) {
        set = new Set()
        listeners.set(options.channel, set)
      }
      set.add(options.listener)
      return {
        release: () => {
          set!.delete(options.listener)
          if (set!.size === 0) listeners.delete(options.channel)
        },
      }
    },
    reconciled: () => {
      bus.reconciles += 1
    },
  }
  return bus
}

/** A lease that says whether it was released, and how many times it was refreshed. */
function countingLease(): CompanionStreamLease & { released: number; refreshed: number } {
  const lease = {
    released: 0,
    refreshed: 0,
    refresh: async () => {
      lease.refreshed += 1
    },
    release: async () => {
      lease.released += 1
    },
  }
  return lease
}

const ready = { sessionId: SESSION, handle: `${SESSION}.x`, expiresAt: 1_300_000, token: 'aicp1.t' }

test.group('resilience: a companion stream gives back everything it took', () => {
  test('a client hangup releases the subscription, the lease and the timer', async ({ assert }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    const sessions: CompanionStreamSessions = { read: async () => record() }
    const runner = new CompanionStreamRunner({ sessions, bus, now: () => 1_000_000 })

    const running = runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      heartbeatMs: 10_000,
    })
    await settle()
    assert.equal(bus.live(), 1, 'the stream is listening while it waits')

    io.raw.emitClose()
    const result = await running

    assert.equal(result.outcome, 'disconnected')
    assert.equal(bus.live(), 0, 'the subscription is released')
    assert.equal(lease.released, 1, 'the slot goes back exactly once')
    // The disconnect latch is disposed too, so a raw request that outlives the
    // response (keep-alive) is not holding a closure over the writer.
    assert.equal(io.raw.listenerCount('close'), 0, 'the disconnect listener is detached')
  })

  test('every timer the run armed is cleared before it resolves', async ({ assert }) => {
    // Counted rather than described, because this is the assertion the first version
    // of this file did not actually make: its name said "and the timer" and nothing in
    // it could tell a cleared timer from a leaked one.
    //
    // `process.getActiveResourcesInfo()` cannot answer it either. The runner unrefs its
    // deadline, and an unref'd timer is invisible there, so a spec built on it reads
    // green while timers pile up at the stream arrival rate for the whole session TTL.
    // Watching the two globals is the only oracle that sees both halves.
    const timers = watchTimers()
    try {
      const bus = countingBus()
      const lease = countingLease()
      const io = target()
      const runner = new CompanionStreamRunner({
        sessions: { read: async () => record() },
        bus,
        now: () => 1_000_000,
      })

      const running = runner.run({
        tenantId: TENANT,
        sessionId: SESSION,
        target: io.target,
        record: record(),
        ready,
        channel: CHANNEL,
        lease,
        // A five-minute deadline against a stream that ends in milliseconds, which is
        // the ordinary case and the one that leaks: delivery is fast and the session
        // is long, so a deadline left armed outlives its stream by minutes.
        heartbeatMs: 10_000,
      })
      await settle()
      assert.isAtLeast(timers.outstanding(), 1, 'the run really did arm a timer')
      io.raw.emitClose()
      await running

      assert.equal(
        timers.outstanding(),
        0,
        'a timer armed by the run is still outstanding after it ended'
      )
    } finally {
      timers.restore()
    }
  })

  test('a delivered payload ends the stream and leaves nothing behind', async ({ assert }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    const withPayload = record({
      rev: 1,
      payload: { mediaType: 'image/png', data: 'aGk=', byteLength: 2, receivedAt: 1_000_050 },
    })
    const runner = new CompanionStreamRunner({
      sessions: { read: async () => withPayload },
      bus,
      now: () => 1_000_000,
    })

    const result = await runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: withPayload,
      ready,
      channel: CHANNEL,
      lease,
      heartbeatMs: 10_000,
    })

    assert.equal(result.outcome, 'delivered')
    assert.equal(result.deliveredRev, 1)
    assert.equal(bus.live(), 0)
    assert.equal(lease.released, 1)
    const frames = sseFrames(io.res.output)
    assert.deepEqual(
      frames.map((frame) => frame.event),
      ['ready', 'payload'],
      'the ready frame comes first, so a desktop can render its QR before anything arrives'
    )
    // `rev` rides the frame because it is the only number that survives a reconnect:
    // SSE ids count frames on one connection, so two connections stamp the same
    // document differently and a client de-duplicating on the id would render twice.
    assert.equal(JSON.parse(frames[1]!.data).rev, 1)
  })

  test('a tick still in flight when the response ends writes nothing and rejects nothing', async ({
    assert,
  }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    // A read that never settles on its own. The runner has to wait for it in the
    // finally, and its late resolution must not reach the writer.
    let release: (value: CompanionSessionRecord) => void = () => {}
    const pending = new Promise<CompanionSessionRecord>((resolve) => {
      release = resolve
    })
    let reads = 0
    const sessions: CompanionStreamSessions = {
      read: async () => {
        reads += 1
        return reads === 1 ? pending : record()
      },
    }
    const runner = new CompanionStreamRunner({ sessions, bus, now: () => 1_000_000 })

    const rejections: unknown[] = []
    const onRejection = (reason: unknown) => rejections.push(reason)
    process.on('unhandledRejection', onRejection)

    try {
      const running = runner.run({
        tenantId: TENANT,
        sessionId: SESSION,
        target: io.target,
        record: record(),
        ready,
        channel: CHANNEL,
        lease,
        heartbeatMs: 1,
      })
      // Let a tick start and block on the read, then hang up underneath it.
      await settle(40)
      assert.isAbove(reads, 0, 'a heartbeat tick really did start a read')
      io.raw.emitClose()
      // The run must not resolve while the tick is outstanding: that is the whole
      // point of holding the tick promise. Releasing the read is what lets it finish.
      const before = io.res.output.length
      release(
        record({
          rev: 9,
          payload: { mediaType: 'image/png', data: 'aGk=', byteLength: 2, receivedAt: 1_000_050 },
        })
      )
      await running
      await settle(10)

      // The late read carried a payload, and the stream was already over. Writing it
      // would have been a write to an ended response.
      assert.equal(io.res.output.length, before, 'nothing is written after teardown')
      assert.lengthOf(rejections, 0, 'a late continuation never becomes an unhandled rejection')
      assert.equal(bus.live(), 0)
      assert.equal(lease.released, 1)
    } finally {
      process.off('unhandledRejection', onRejection)
    }
  })

  test('the slot is never re-armed by a refresh that lands after the release', async ({
    assert,
  }) => {
    // The property the in-flight join actually exists for, and the one the first
    // version of this file did not test: it asserted that nothing is WRITTEN after
    // teardown, which the `closed` flag already guarantees on its own, so removing the
    // join left every assertion green.
    //
    // The real harm is one line further on. A tick's last act is to REFRESH the lease.
    // If teardown releases the slot while a tick is between its read and its refresh,
    // the refresh re-adds the member that was just removed, and the principal's slot
    // stays held for a full lease window by a stream that has already ended. That is
    // the cap leaking through the code that maintains it.
    const bus = countingBus()
    const io = target()
    const order: string[] = []
    let letRefreshFinish: () => void = () => {}
    const lease: CompanionStreamLease = {
      refresh: async () => {
        order.push('refresh:start')
        await new Promise<void>((resolve) => {
          letRefreshFinish = resolve
        })
        order.push('refresh:end')
      },
      release: async () => {
        order.push('release')
      },
    }
    const runner = new CompanionStreamRunner({
      sessions: { read: async () => record() },
      bus,
      now: () => 1_000_000,
    })

    const running = runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      heartbeatMs: 1,
    })
    const started = await until(() => order.includes('refresh:start'))
    assert.isTrue(started, 'a tick reached its lease refresh')

    io.raw.emitClose()
    await settle(20)
    assert.notInclude(order, 'release', 'teardown waits for the tick rather than racing it')

    letRefreshFinish()
    await running
    assert.deepEqual(
      order,
      ['refresh:start', 'refresh:end', 'release'],
      'the release is the LAST thing that touches the lease'
    )
  })

  test('a tick that never finishes cannot wedge the response', async ({ assert }) => {
    // The other half of the same decision, and the reason the join is bounded. The
    // tick's read goes to a connection this package does not own: ioredis ships no
    // default command timeout and queues while offline, so an unbounded join would
    // turn a sick Redis into a request that never completes. After the grace the
    // stream finishes anyway, and `closed` has already made every later write inert.
    const bus = countingBus()
    const io = target()
    const runner = new CompanionStreamRunner({
      sessions: { read: () => new Promise<never>(() => {}) },
      bus,
      now: () => 1_000_000,
    })

    const running = runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease: countingLease(),
      heartbeatMs: 1,
    })
    await settle(20)
    io.raw.emitClose()

    const result = await Promise.race([
      running.then(() => 'finished' as const),
      new Promise<'wedged'>((resolve) => {
        const timer = setTimeout(() => resolve('wedged'), AI_COMPANION_TEARDOWN_GRACE_MS * 4)
        timer.unref?.()
      }),
    ])
    assert.equal(result, 'finished', 'the run gave up on the hung tick and ended')
    assert.equal(bus.live(), 0, 'and still released everything on the way out')
  })

  test('a stream whose session is gone ends on its own rather than holding the socket', async ({
    assert,
  }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    const runner = new CompanionStreamRunner({
      // `undefined` is "there is no such session": it expired, or it was erased.
      sessions: { read: async () => undefined },
      bus,
      now: () => 1_000_000,
    })

    const result = await runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      heartbeatMs: 1,
    })

    assert.equal(result.outcome, 'expired')
    assert.equal(bus.live(), 0)
    assert.equal(lease.released, 1)
  })
})

test.group('resilience: a companion stream survives a blip and names an outage', () => {
  test('one failed read does not end the stream', async ({ assert }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    let reads = 0
    const runner = new CompanionStreamRunner({
      sessions: {
        read: async () => {
          reads += 1
          if (reads === 1) throw new Error('a blip')
          return record()
        },
      },
      bus,
      now: () => 1_000_000,
    })

    const running = runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      heartbeatMs: 1,
    })
    // Driven by the READ COUNT rather than by a wall-clock guess. A fixed wait makes
    // this assertion a race: on a loaded machine it lands one tick short and reports
    // "the tick never ran" for a stream that was working perfectly.
    const ran = await until(() => reads > AI_COMPANION_MAX_READ_FAILURES)

    // Still open, and still heartbeating. A 200ms blip must not cost somebody the
    // session they are staring at, and a stream that tore down here would provoke a
    // reconnect that costs another lease acquisition.
    assert.isTrue(ran, `the tick stopped after ${reads} reads`)
    assert.notInclude(io.res.output, 'companion_unavailable')

    io.raw.emitClose()
    await running
  })

  test('three consecutive failures write a typed retryable error and end', async ({ assert }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    const runner = new CompanionStreamRunner({
      sessions: {
        read: async () => {
          throw new Error('redis is gone')
        },
      },
      bus,
      now: () => 1_000_000,
    })

    const result = await runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      heartbeatMs: 1,
    })

    assert.equal(result.outcome, 'unavailable')
    // In band, because the headers are long gone by the time this is known. A client
    // that receives a typed retryable code reconnects; one that receives a socket
    // going quiet hangs.
    const frames = sseFrames(io.res.output)
    assert.deepInclude(frames.at(-1), { event: 'error', data: 'companion_unavailable' })
    assert.equal(bus.live(), 0)
    assert.equal(lease.released, 1)
  })

  test('a record this build cannot read is a rolling deploy, not a loss', async ({ assert }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    const runner = new CompanionStreamRunner({
      // `null` is "there is a record and this build cannot read it".
      sessions: { read: async () => null },
      bus,
      now: () => 1_000_000,
    })

    const result = await runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      heartbeatMs: 1,
    })

    // D2-I3. THE RESULT WAS DISCARDED HERE, which is why this ending had no witness: the
    // frame was asserted and the word the audit row and the session metric both read was
    // not. It said `expired`, the state initialiser's value, so a rolling deploy was
    // filed as a QR code nobody scanned on both the trail and the dashboard while the
    // socket said the right thing.
    assert.equal(result.outcome, 'unreadable')

    const frames = sseFrames(io.res.output)
    assert.deepInclude(frames.at(-1), { event: 'error', data: 'companion_payload_unreadable' })
    // Kept apart from the outage code on purpose: both say come back, but only this
    // one stops by itself as the rollout finishes, and folding the two together would
    // bury it inside the Redis alert.
    assert.notInclude(io.res.output, 'companion_unavailable')
  })

  test('a store that never answers does not take the heartbeat down with it', async ({
    assert,
  }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    let reads = 0
    const runner = new CompanionStreamRunner({
      // Every read hangs for ever. ioredis ships no default command timeout and queues
      // while offline, so this is what a sick Redis actually looks like from here: not
      // a rejection, silence.
      sessions: {
        read: () => {
          reads += 1
          return new Promise(() => {})
        },
      },
      bus,
      now: () => 1_000_000,
    })

    const running = runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      heartbeatMs: 1,
    })
    // Past one read bound, so the first tick has given up and a later one has run.
    await settle(AI_COMPANION_READ_TIMEOUT_MS + 250)
    io.raw.emitClose()
    await running

    // C4's second half, and the location's own subject. The tick SKIPS while one is
    // outstanding and `writer.writeHeartbeat()` is inside the tick, so an unbounded
    // read meant exactly one heartbeat ever reached the socket and then silence for as
    // long as the store stayed sick: an upstream proxy reaps that, and the stream dies
    // looking healthy.
    const heartbeats = io.res.output.split(HEARTBEAT_FRAME).length - 1
    assert.isAbove(heartbeats, 1, 'the socket kept breathing while the store did not answer')
    assert.isAbove(reads, 1, 'and a later tick really did issue another read')

    // THE THREE-STRIKE ARM IS NOT WRITTEN HERE AND THAT IS A COST RATHER THAN AN
    // OVERSIGHT. Reaching `companion_unavailable` through TIMEOUTS costs
    // AI_COMPANION_MAX_READ_FAILURES whole bounds of wall clock, and the property it
    // would show (three failures in a row end the stream in band) is already pinned by
    // the throwing-read case above. What this case is for is the CONVERSION: a hang now
    // counts as a read failure where before it counted as nothing at all.
    assert.equal(lease.released, 1)
    assert.equal(bus.live(), 0)
    // One read bound of real wall clock, which is the price of driving this through the
    // SHIPPED constant rather than through an injected one. A `readTimeoutMs` option
    // would make it instant and would be a knob whose only reader is this spec, which
    // is the pattern this package spends its waves deleting.
  }).timeout(AI_COMPANION_READ_TIMEOUT_MS + 4_000)

  test('a tenant revoked mid-wait is `revoked` and never `expired`', async ({ assert }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    const liveness = new AbortController()
    const runner = new CompanionStreamRunner({
      sessions: { read: async () => record() },
      bus,
      now: () => 1_000_000,
    })

    const running = runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      livenessSignal: liveness.signal,
    })
    await settle(5)
    liveness.abort()
    const result = await running

    // D2-I3. The liveness signal was COMPOSED into the wait and read by nothing: the
    // only attribution was a single `disconnect.signal.aborted` check, so a tenant
    // suspend or delete woke the runner and it reported the state initialiser's word.
    // An operator chasing "scans stopped arriving" could not tell a tenancy that ended
    // from a QR code nobody scanned, which are different incidents with different
    // owners.
    assert.equal(result.outcome, 'revoked')
    assert.notEqual(result.outcome, 'expired')
    // The ending is what the controller writes as the row's `reason` and what the
    // session metric's label becomes, so this one word is both halves of the mutant.
    assert.equal(result.deliveredRev, 0)
    assert.equal(bus.live(), 0)
    assert.equal(lease.released, 1)
  })

  test('a stream that broke before it waited is `unavailable`, not `expired`', async ({
    assert,
  }) => {
    const bus = countingBus()
    const lease = countingLease()
    const io = target()
    // The ready frame is the first write `run` makes, before the subscribe and before
    // the wait. A throw there is the only way out of the block with nothing observed
    // and no abort source fired, which is the fourth arm of the attribution and the
    // one the old initialiser answered `expired` for.
    io.res.writeError = new Error('socket gone')
    const emitted: string[] = []
    const runner = new CompanionStreamRunner({
      sessions: { read: async () => record() },
      bus,
      now: () => 1_000_000,
      emitMetric: (_tenantId, name) => {
        emitted.push(name)
      },
    })

    await assert.rejects(() =>
      runner.run({
        tenantId: TENANT,
        sessionId: SESSION,
        target: io.target,
        record: record(),
        ready,
        channel: CHANNEL,
        lease,
      })
    )
    // D2-I3(c1). The terminal metric sat AFTER the `finally`, so every way out of this
    // method that was not a clean return emitted nothing at all: the one case an
    // operator would chase was the one case the session counter could not see.
    assert.include(emitted, 'ai_companion_sessions_unavailable')
    assert.notInclude(emitted, 'ai_companion_sessions_expired')
  })
})

/**
 * Yield long enough for the heartbeat interval to have run.
 *
 * A real wait rather than a pile of `setImmediate`s. Immediates run in the check
 * phase and a tight loop of them can starve the timers phase, so a spec built on
 * them reads "the tick never ran" when what really happened is that the runner never
 * got the turn. That is a false red on a good day and a false green on a bad one.
 */
async function settle(ms = 20): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms))
}

/**
 * Track every timer armed while it is installed, and say how many are still live.
 *
 * A timer stops being outstanding when it FIRES or when it is cleared, which is the
 * distinction that matters: a `setTimeout` that ran did its job, and one that is
 * still pending after its owner finished is a leak whatever its ref state.
 */
function watchTimers() {
  const live = new Set<unknown>()
  const realSetTimeout = globalThis.setTimeout
  const realClearTimeout = globalThis.clearTimeout
  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval

  globalThis.setTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
    const handle: unknown = realSetTimeout(
      (...args: unknown[]) => {
        live.delete(handle)
        fn(...args)
      },
      ms,
      ...rest
    )
    live.add(handle)
    return handle
  }) as typeof globalThis.setTimeout

  globalThis.setInterval = ((fn: (...args: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
    const handle: unknown = realSetInterval(fn, ms, ...rest)
    live.add(handle)
    return handle
  }) as typeof globalThis.setInterval

  globalThis.clearTimeout = ((handle: unknown) => {
    live.delete(handle)
    return realClearTimeout(handle as never)
  }) as typeof globalThis.clearTimeout

  globalThis.clearInterval = ((handle: unknown) => {
    live.delete(handle)
    return realClearInterval(handle as never)
  }) as typeof globalThis.clearInterval

  return {
    outstanding: () => live.size,
    restore: () => {
      globalThis.setTimeout = realSetTimeout
      globalThis.clearTimeout = realClearTimeout
      globalThis.setInterval = realSetInterval
      globalThis.clearInterval = realClearInterval
    },
  }
}

/** Wait for a condition rather than for a duration, with a bound so a failure is loud. */
async function until(predicate: () => boolean, timeoutMs = 1_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await settle(2)
  }
  return predicate()
}
