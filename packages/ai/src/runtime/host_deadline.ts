/**
 * Running somebody else's code inside a request without letting it decide how
 * long the request lasts.
 *
 * Two host seams need this and a third is coming, so it lives in one place: a
 * second copy of a deadline is how one of them ends up subtly weaker than the
 * other, and the weaker one is the one that will be holding a cost reservation
 * at three in the morning.
 *
 * The property worth stating out loud: **a deadline that only cancels is not a
 * deadline**. Passing an `AbortSignal` asks a callback to stop, and a callback
 * that ignores it (or is doing something synchronous enough not to notice) keeps
 * the request, the reservation and the connection for as long as it likes. So
 * the wait is RACED against the deadline rather than delegated to it. The
 * abandoned work finishes into nothing, which is the price of not being able to
 * kill a promise, and much cheaper than a held reservation.
 */

/**
 * Wait for `work`, but no longer than `signal`.
 *
 * `label` names the seam in the rejection, so an operator reading a log knows
 * which host callback ran out of time rather than that something did. The
 * listener is detached on both paths, so a fast callback leaves nothing attached
 * to a signal that outlives it.
 */
export function raceDeadline<T>(
  work: () => Promise<T>,
  signal: AbortSignal,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error(`${label} aborted`))
      return
    }
    const onAbort = (): void => reject(new Error(`${label} aborted`))
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve()
      .then(work)
      .then(
        (value) => {
          signal.removeEventListener('abort', onAbort)
          resolve(value)
        },
        (error) => {
          signal.removeEventListener('abort', onAbort)
          reject(error)
        }
      )
  })
}

/**
 * Compose a request's signal with one seam's deadline into a single child signal.
 *
 * It fires when the client disconnects, when the request's own deadline passes,
 * when this seam has had its time, or when the seam is over. `dispose` must be
 * called on every path, or a slow request leaves a timer and a listener behind.
 *
 * That fourth case is the whole reason `dispose` ABORTS rather than only tidying
 * up, and it used to be missing. Clearing the timer and detaching the parent
 * listener without aborting leaves the child signal permanently DEFUSED: it can no
 * longer fire on the deadline, because the timer is gone, nor on a client
 * disconnect, because the listener is gone. Every one of the three promises above
 * became false at exactly the moment the seam gave up on the callback.
 *
 * Which matters because giving up does not stop anything. `raceDeadline` abandons
 * the work rather than killing it, so a host callback is still running, and the
 * fan-out seam makes that concrete: `mapWithConcurrency` hands each worker a
 * `while` loop over a shared cursor, so one rejected lookup leaves the other
 * workers pulling items and querying the host's database, holding a signal that
 * can never tell them to stop, after the request has already answered.
 *
 * Aborting on the success path too, deliberately. `dispose` means the seam is
 * over, and anything still running under a finished seam's signal should be told
 * so. Every caller reads `deadline.aborted` inside its `catch`, which runs before
 * the `finally`, so no existing timeout diagnosis is affected.
 */
export function composeDeadlineSignal(
  parent: AbortSignal,
  timeoutMs: number
): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController()
  if (parent.aborted) {
    controller.abort()
    return { signal: controller.signal, dispose: () => {} }
  }
  const onAbort = (): void => controller.abort()
  parent.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  if (typeof timer.unref === 'function') timer.unref()
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer)
      parent.removeEventListener('abort', onAbort)
      // Last, and never omitted. A reason rather than a bare abort so a host
      // callback that inspects `signal.reason` can tell "your seam is over" from
      // "the client hung up", which are the same event to it but different
      // incidents to whoever reads the logs.
      controller.abort(new Error('host_seam_closed'))
    },
  }
}
