import { test } from '@japa/runner'
import { composeDeadlineSignal, raceDeadline } from '../../../../src/gateway/host_deadline.js'

/**
 * Running the host's code without letting it decide how long the request lasts.
 *
 * Eight seams share this file and none of them had a spec for it, which is how the
 * defect below survived: every caller tests what its own gate decides, and nobody
 * tested what the signal those gates hand the host actually does.
 */

const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const never = (): Promise<never> => new Promise(() => {})

test.group('raceDeadline', () => {
  test('resolves the work when it beats the signal', async ({ assert }) => {
    const signal = new AbortController().signal
    assert.equal(await raceDeadline(async () => 'done', signal, 'seam'), 'done')
  })

  test('rejects naming the seam when the signal fires first', async ({ assert }) => {
    const controller = new AbortController()
    const raced = raceDeadline(never, controller.signal, 'reference resolver')
    controller.abort()
    await assert.rejects(() => raced, /reference resolver aborted/)
  })

  test('rejects immediately on a signal that already fired', async ({ assert }) => {
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      () => raceDeadline(async () => 'unreachable', controller.signal, 'seam'),
      /seam aborted/
    )
  })

  test('a work rejection is surfaced as itself, not as an abort', async ({ assert }) => {
    // The caller distinguishes "the host's code threw" from "the host's code ran out
    // of time", so the two must not arrive wearing the same message.
    const signal = new AbortController().signal
    await assert.rejects(
      () =>
        raceDeadline(
          async () => {
            throw new Error('pool exhausted')
          },
          signal,
          'seam'
        ),
      /pool exhausted/
    )
  })
})

test.group('composeDeadlineSignal', () => {
  test('fires when the parent fires', ({ assert }) => {
    const parent = new AbortController()
    const { signal, dispose } = composeDeadlineSignal(parent.signal, 60_000)
    assert.isFalse(signal.aborted)
    parent.abort()
    assert.isTrue(signal.aborted)
    dispose()
  })

  test('fires on its own deadline', async ({ assert }) => {
    const parent = new AbortController()
    const { signal, dispose } = composeDeadlineSignal(parent.signal, 5)
    assert.isFalse(signal.aborted)
    await tick(25)
    assert.isTrue(signal.aborted)
    dispose()
  })

  test('a parent that already fired yields an already-fired child', ({ assert }) => {
    const parent = new AbortController()
    parent.abort()
    const { signal, dispose } = composeDeadlineSignal(parent.signal, 60_000)
    assert.isTrue(signal.aborted)
    // The early return hands back a no-op dispose; calling it must still be safe,
    // because callers put it in a `finally` and do not know which path they took.
    dispose()
    assert.isTrue(signal.aborted)
  })
})

/**
 * The defect this group exists for.
 *
 * `dispose` used to clear the timer and detach the parent listener without aborting,
 * which left the child signal unable to fire on ANY of the three things it promises.
 * A host callback still running (and after `raceDeadline` gives up, one always is)
 * held a signal that could never tell it to stop, while the request had already
 * answered. On the reference gate that means the other workers of a bounded pool
 * keep querying the host's database with cancellation permanently disarmed.
 */
test.group('composeDeadlineSignal: dispose ends the seam rather than defusing it', () => {
  test('dispose aborts the signal it handed the host', ({ assert }) => {
    const parent = new AbortController()
    const { signal, dispose } = composeDeadlineSignal(parent.signal, 60_000)
    assert.isFalse(signal.aborted)
    dispose()
    assert.isTrue(signal.aborted, 'a seam that is over must not leave a live signal behind')
  })

  test('the abort carries a reason that names the seam ending, not a client hangup', ({
    assert,
  }) => {
    const { signal, dispose } = composeDeadlineSignal(new AbortController().signal, 60_000)
    dispose()
    assert.instanceOf(signal.reason, Error)
    assert.match(String((signal.reason as Error).message), /host_seam_closed/)
  })

  test('work abandoned by the race still sees the signal fire', async ({ assert }) => {
    // The scenario in full: one lookup rejects, the race gives up, the gate returns
    // its verdict and disposes, and the callbacks still in flight must be told.
    const parent = new AbortController()
    const { signal: deadline, dispose } = composeDeadlineSignal(parent.signal, 60_000)
    let stopped = false
    deadline.addEventListener('abort', () => {
      stopped = true
    })

    try {
      await raceDeadline(
        async () => {
          throw new Error('first lookup failed')
        },
        deadline,
        'reference resolver'
      )
    } catch {
      // The gate's own catch, which reads `deadline.aborted` BEFORE the finally runs.
      assert.isFalse(deadline.aborted, 'a throw is not a timeout, and must not read as one')
    } finally {
      dispose()
    }

    assert.isTrue(stopped, 'the abandoned lookups must be told the seam is over')
  })

  test('dispose clears the timer it created', ({ assert }) => {
    // ANTI-INERT for the abort, and it has to observe the CLEARING rather than the
    // signal. Both halves of the tidy-up are invisible downstream once dispose aborts:
    // a timer that was never cleared fires into an already-aborted controller, and
    // abort is idempotent, so it dispatches nothing. This test used to count abort
    // events and pass with `clearTimeout` deleted, while its own comment explained why
    // that quantity could not show the leak.
    const realSetTimeout = globalThis.setTimeout
    const realClearTimeout = globalThis.clearTimeout
    const created: unknown[] = []
    const cleared: unknown[] = []
    globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
      const handle = realSetTimeout(...args)
      created.push(handle)
      return handle
    }) as typeof setTimeout
    globalThis.clearTimeout = ((handle: Parameters<typeof clearTimeout>[0]) => {
      cleared.push(handle)
      return realClearTimeout(handle)
    }) as typeof clearTimeout

    try {
      const { dispose } = composeDeadlineSignal(new AbortController().signal, 60_000)
      assert.lengthOf(created, 1, 'the seam arms exactly one timer')
      dispose()
      assert.includeMembers(
        cleared,
        created,
        'the timer the seam armed must be the timer it clears'
      )
    } finally {
      globalThis.setTimeout = realSetTimeout
      globalThis.clearTimeout = realClearTimeout
    }
  })

  test('dispose detaches the listener it attached to the parent', ({ assert }) => {
    // The other half, observed the same way and for the same reason. Without the
    // detach a long-lived parent accumulates one listener per seam it ever ran, and
    // nothing about the child signal can show it: the leaked listener calls abort on
    // a controller that is already aborted.
    const parent = new AbortController()
    const added: unknown[] = []
    const removed: unknown[] = []
    const realAdd = parent.signal.addEventListener.bind(parent.signal)
    const realRemove = parent.signal.removeEventListener.bind(parent.signal)
    parent.signal.addEventListener = ((
      ...args: Parameters<AbortSignal['addEventListener']>
    ) => {
      if (args[0] === 'abort') added.push(args[1])
      return realAdd(...args)
    }) as AbortSignal['addEventListener']
    parent.signal.removeEventListener = ((
      ...args: Parameters<AbortSignal['removeEventListener']>
    ) => {
      if (args[0] === 'abort') removed.push(args[1])
      return realRemove(...args)
    }) as AbortSignal['removeEventListener']

    const { dispose } = composeDeadlineSignal(parent.signal, 60_000)
    assert.lengthOf(added, 1, 'the seam attaches exactly one abort listener')
    dispose()
    assert.includeMembers(removed, added, 'and detaches the one it attached')
  })

  test('a disposed seam still aborts exactly once for its consumer', async ({ assert }) => {
    // What the two cases above deliberately do NOT assert, kept because it is a real
    // property: whatever the tidy-up does, the host sees one abort and no more.
    const parent = new AbortController()
    const { signal, dispose } = composeDeadlineSignal(parent.signal, 5)
    let fires = 0
    signal.addEventListener('abort', () => {
      fires += 1
    })
    dispose()
    parent.abort()
    await tick(25)
    assert.equal(fires, 1)
  })
})
