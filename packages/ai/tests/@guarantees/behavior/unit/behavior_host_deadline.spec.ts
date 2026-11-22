import { test } from '@japa/runner'
import {
  HOST_CALL_FAILURES,
  runHostCallback,
  type HostCallFailure,
} from '../../../../src/runtime/host_deadline.js'

/**
 * Running the host's code without letting it decide how long the request lasts,
 * and saying which of three things happened.
 *
 * Eleven seams share this file and none of them had a spec for it, which is how the
 * defused-signal defect below survived: every caller tests what its own gate
 * decides, and nobody tested what the signal those gates hand the host actually
 * does.
 *
 * ## Why this file no longer drives the two halves directly
 *
 * It used to import `composeDeadlineSignal` and `raceDeadline` and test them apart.
 * Both are module-private now, because exporting them is what let seven of the
 * eleven callers assemble the same three lines and decline to ask which of the
 * three causes they were looking at. Every property those thirteen cases pinned is
 * still pinned here, through the one function that is exported: it HANDS the
 * composed signal to `work`, so a test captures it and asserts on it afterwards,
 * which is exactly what a host callback does with it in production.
 */

const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const never = (): Promise<never> => new Promise(() => {})

/** Run a callback and keep the signal it was handed, which is what a host holds. */
async function withCapturedSignal<T>(options: {
  parent: AbortSignal
  timeoutMs: number
  label?: string
  work: (signal: AbortSignal) => T | Promise<T>
}): Promise<{
  outcome: Awaited<ReturnType<typeof runHostCallback<T>>>
  signal: AbortSignal | null
}> {
  let captured: AbortSignal | null = null
  const outcome = await runHostCallback<T>({
    parent: options.parent,
    timeoutMs: options.timeoutMs,
    label: options.label ?? 'seam',
    work: (signal) => {
      captured = signal
      return options.work(signal)
    },
  })
  return { outcome, signal: captured }
}

test.group('runHostCallback: what it answers', () => {
  test('resolves the work when it beats the deadline', async ({ assert }) => {
    const outcome = await runHostCallback({
      parent: new AbortController().signal,
      timeoutMs: 60_000,
      label: 'seam',
      work: () => 'done',
    })
    assert.isTrue(outcome.ok)
    if (outcome.ok) assert.equal(outcome.value, 'done')
  })

  test('a caller that goes away mid-call is `caller_aborted`, naming the seam', async ({
    assert,
  }) => {
    const parent = new AbortController()
    const running = runHostCallback({
      parent: parent.signal,
      timeoutMs: 60_000,
      label: 'the reference resolver',
      work: never,
    })
    parent.abort()
    const outcome = await running
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.cause, 'caller_aborted')
    assert.match(outcome.detail, /the reference resolver was abandoned/)
  })

  test('a parent that already fired never runs the work at all', async ({ assert }) => {
    const parent = new AbortController()
    parent.abort()
    let ran = false
    const outcome = await runHostCallback({
      parent: parent.signal,
      timeoutMs: 60_000,
      label: 'seam',
      work: () => {
        ran = true
        return 'unreachable'
      },
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.cause, 'caller_aborted')
    assert.isFalse(ran, 'a request that is already gone does not get to dial the host')
  })

  test('a deadline that fires under a live parent is `seam_deadline`', async ({ assert }) => {
    const outcome = await runHostCallback({
      parent: new AbortController().signal,
      timeoutMs: 5,
      label: 'parseOutput',
      work: never,
    })
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.cause, 'seam_deadline')
    assert.match(outcome.detail, /parseOutput did not answer within 5ms/)
  })

  test("the host's own throw is `seam_threw` and arrives as itself", async ({ assert }) => {
    const raised = new Error('pool exhausted')
    const outcome = await runHostCallback({
      parent: new AbortController().signal,
      timeoutMs: 60_000,
      label: 'seam',
      work: () => {
        throw raised
      },
    })
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.cause, 'seam_threw')
    // The caller distinguishes "the host's code threw" from "the host's code ran
    // out of time", so the two must not arrive wearing the same message, and the
    // error itself is carried for the callers that re-throw it untouched.
    assert.match(outcome.detail, /pool exhausted/)
    assert.strictEqual(outcome.error, raised)
  })

  test('THE ORDERING: a throw is classified before dispose aborts the child', async ({
    assert,
  }) => {
    // This is the one property the whole three-way discrimination rests on, and it
    // used to be a comment repeated at four call sites. `dispose` aborts the child
    // on EVERY path, including the success path, so a cause read after the `finally`
    // would answer `seam_deadline` for every failure there has ever been. Reading it
    // in the `catch` is what keeps a host's own throw distinguishable, and the
    // captured signal below proves the abort really did happen afterwards.
    const { outcome, signal } = await withCapturedSignal({
      parent: new AbortController().signal,
      timeoutMs: 60_000,
      work: () => {
        throw new Error('first lookup failed')
      },
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.cause, 'seam_threw')
    assert.isNotNull(signal)
    assert.isTrue(signal?.aborted, 'the seam is over, so the signal it handed out fired')
  })

  test('the three causes are the whole vocabulary, held in both directions', ({ assert }) => {
    // A fourth cause has to be decided at every consumer, and each of them keys a
    // `Record` on this union to make that a compile error. The vocabulary is pinned
    // here so a member added without that conversation is visible in one diff.
    const expected: Record<HostCallFailure, true> = {
      caller_aborted: true,
      seam_deadline: true,
      seam_threw: true,
    }
    assert.deepEqual([...HOST_CALL_FAILURES].sort(), Object.keys(expected).sort())
  })
})

/**
 * The defect this group exists for.
 *
 * `dispose` used to clear the timer and detach the parent listener without aborting,
 * which left the child signal unable to fire on ANY of the three things it promises.
 * A host callback still running (and after the race gives up, one always is) held a
 * signal that could never tell it to stop, while the request had already answered.
 * On the reference gate that means the other workers of a bounded pool keep querying
 * the host's database with cancellation permanently disarmed.
 */
test.group('runHostCallback: the seam ends rather than being defused', () => {
  test('the signal handed to the host fires once the call is over', async ({ assert }) => {
    const { signal } = await withCapturedSignal({
      parent: new AbortController().signal,
      timeoutMs: 60_000,
      work: () => 'done',
    })
    assert.isTrue(signal?.aborted, 'a seam that is over must not leave a live signal behind')
  })

  test('the abort carries a reason that names the seam ending, not a client hangup', async ({
    assert,
  }) => {
    const { signal } = await withCapturedSignal({
      parent: new AbortController().signal,
      timeoutMs: 60_000,
      work: () => 'done',
    })
    assert.instanceOf(signal?.reason, Error)
    assert.match(String((signal?.reason as Error).message), /host_seam_closed/)
  })

  test('the signal fires when the PARENT fires, before any deadline', async ({ assert }) => {
    const parent = new AbortController()
    let sawAbort = false
    const running = runHostCallback({
      parent: parent.signal,
      timeoutMs: 60_000,
      label: 'seam',
      work: (signal) => {
        signal.addEventListener('abort', () => {
          sawAbort = true
        })
        return never()
      },
    })
    await tick()
    assert.isFalse(sawAbort)
    parent.abort()
    await running
    assert.isTrue(sawAbort, 'a disconnected client reaches the host through its own signal')
  })

  test('work abandoned by the race still sees the signal fire', async ({ assert }) => {
    // The scenario in full: one lookup rejects, the race gives up, the gate returns
    // its verdict, and the callbacks still in flight must be told.
    let stopped = false
    const outcome = await runHostCallback({
      parent: new AbortController().signal,
      timeoutMs: 60_000,
      label: 'the reference resolver',
      work: (signal) => {
        signal.addEventListener('abort', () => {
          stopped = true
        })
        throw new Error('first lookup failed')
      },
    })
    assert.isFalse(outcome.ok)
    assert.isTrue(stopped, 'the abandoned lookups must be told the seam is over')
  })

  test('the timer it armed is the timer it clears', async ({ assert }) => {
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
      await runHostCallback({
        parent: new AbortController().signal,
        timeoutMs: 60_000,
        label: 'seam',
        work: () => 'done',
      })
      assert.lengthOf(created, 1, 'the seam arms exactly one timer')
      assert.includeMembers(cleared, created, 'the timer the seam armed must be the one it clears')
    } finally {
      globalThis.setTimeout = realSetTimeout
      globalThis.clearTimeout = realClearTimeout
    }
  })

  test('the listener it attached to the parent is the listener it detaches', async ({ assert }) => {
    // The other half, observed the same way and for the same reason. Without the
    // detach a long-lived parent accumulates one listener per seam it ever ran, and
    // nothing about the child signal can show it: the leaked listener calls abort on
    // a controller that is already aborted.
    const parent = new AbortController()
    const added: unknown[] = []
    const removed: unknown[] = []
    const realAdd = parent.signal.addEventListener.bind(parent.signal)
    const realRemove = parent.signal.removeEventListener.bind(parent.signal)
    parent.signal.addEventListener = ((...args: Parameters<AbortSignal['addEventListener']>) => {
      if (args[0] === 'abort') added.push(args[1])
      return realAdd(...args)
    }) as AbortSignal['addEventListener']
    parent.signal.removeEventListener = ((
      ...args: Parameters<AbortSignal['removeEventListener']>
    ) => {
      if (args[0] === 'abort') removed.push(args[1])
      return realRemove(...args)
    }) as AbortSignal['removeEventListener']

    await runHostCallback({
      parent: parent.signal,
      timeoutMs: 60_000,
      label: 'seam',
      work: () => 'done',
    })
    assert.lengthOf(added, 1, 'the seam attaches exactly one abort listener')
    assert.includeMembers(removed, added, 'and detaches the one it attached')
  })

  test('a finished seam still aborts exactly once for its consumer', async ({ assert }) => {
    // What the two cases above deliberately do NOT assert, kept because it is a real
    // property: whatever the tidy-up does, the host sees one abort and no more.
    const parent = new AbortController()
    let fires = 0
    const { signal } = await withCapturedSignal({
      parent: parent.signal,
      timeoutMs: 5,
      work: (handed) => {
        handed.addEventListener('abort', () => {
          fires += 1
        })
        return 'done'
      },
    })
    parent.abort()
    await tick(25)
    assert.isTrue(signal?.aborted)
    assert.equal(fires, 1)
  })
})
