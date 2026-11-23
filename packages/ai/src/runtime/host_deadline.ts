/**
 * Running somebody else's code inside a request without letting it decide how
 * long the request lasts, and saying which of three things happened.
 *
 * Eleven call sites need this, so it lives in one place: a second copy of a
 * deadline is how one of them ends up subtly weaker than the other, and the
 * weaker one is the one that will be holding a cost reservation at three in the
 * morning.
 *
 * The property worth stating out loud: **a deadline that only cancels is not a
 * deadline**. Passing an `AbortSignal` asks a callback to stop, and a callback
 * that ignores it (or is doing something synchronous enough not to notice) keeps
 * the request, the reservation and the connection for as long as it likes. So
 * the wait is RACED against the deadline rather than delegated to it. The
 * abandoned work finishes into nothing, which is the price of not being able to
 * kill a promise, and much cheaper than a held reservation.
 *
 * ## Why this module stopped exporting its two halves
 *
 * It used to export `composeDeadlineSignal` and `raceDeadline`, and every caller
 * assembled the same three lines around them: compose, race, `catch`, `finally
 * dispose()`. Four of the eleven then read `parent.aborted` and `deadline.aborted`
 * inside the `catch` to tell the three cases apart, and seven did not: they
 * answered one rejection for all three. So a client hanging up mid-request was
 * reported as the host's own repository being down, and an operator reading that
 * went and looked at a database that was fine.
 *
 * The three lines are here now, inside {@link runHostCallback}, and the two halves
 * are module-private. What a caller gets back is a total union it has to branch
 * on, so collapsing the three causes is still possible and has to be WRITTEN as a
 * line a reviewer can object to, rather than being an implication of a `catch`.
 * That is the honest bound of this mechanism, in those words: nothing forbids a
 * deliberate mapping of all three to one code.
 */

/** The three things that happen instead of a host answering. Closed, and total by construction. */
export const HOST_CALL_FAILURES = ['caller_aborted', 'seam_deadline', 'seam_threw'] as const

/**
 * Why a host callback did not produce an answer.
 *
 * Three members and not two, which is the whole correction. `caller_aborted` and
 * `seam_deadline` are the pair the four careful call sites already told apart by
 * hand; `seam_threw` is the one every one of them left implicit, because a throw
 * was whatever fell out of the `catch` after the two signal tests had failed. A
 * cause with no name is a cause nobody maps, and the consumers below key a
 * `Record` on this union so a fourth member would be a compile error at each of
 * them rather than a silent default.
 */
export type HostCallFailure = (typeof HOST_CALL_FAILURES)[number]

/**
 * What one host callback produced, as a union a caller cannot read a value off a
 * failure of.
 *
 * `error` is carried beside `detail` on purpose: `detail` is the log-safe sentence
 * and `error` is what a caller re-throws or inspects when it has a reason to. The
 * two are separate because every existing `catch` in this package built its own
 * message from the error and several of them quoted it into a response, so a union
 * carrying only a message would have silently changed what those answers say.
 */
export type HostCallOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false
      readonly cause: HostCallFailure
      /** Log-safe, naming the seam and the cause, never the host's data. */
      readonly detail: string
      /** What was raised, for a caller that re-throws or reads it. Never a value. */
      readonly error: unknown
    }

/**
 * Wait for `work`, but no longer than `signal`.
 *
 * `label` names the seam in the rejection, so an operator reading a log knows
 * which host callback ran out of time rather than that something did. The
 * listener is detached on both paths, so a fast callback leaves nothing attached
 * to a signal that outlives it.
 *
 * MODULE-PRIVATE as of X4's sibling rail. It is the half that cannot answer the
 * question a caller actually has, which is WHICH of the three things happened,
 * and exporting it is what let seven call sites decide not to ask.
 */
function raceDeadline<T>(work: () => Promise<T>, signal: AbortSignal, label: string): Promise<T> {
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
 * It fires whenever the PARENT fires, when this seam has had its time, or when
 * the seam is over. `dispose` must be called on every path, or a slow request
 * leaves a timer and a listener behind.
 *
 * Naming the parent rather than naming a cause, since M3 of `16-images.md`. This
 * said "when the client disconnects, when the request's own deadline passes" and
 * that is what most callers pass, `scope.signal` from the gate chain's base being
 * the real disconnect signal. The image preparer is the one seam that is handed
 * `liveness.signal` instead, because preparation runs in the `cost` stage and
 * needs the handle that stage was given, and that signal fires on
 * `TenantSuspended` and `TenantDeleted` and never on a hang-up. A shared
 * composer asserting where its parent came from is a sentence that can only be
 * true of some of its callers.
 *
 * That fourth case is the whole reason `dispose` ABORTS rather than only tidying
 * up, and it used to be missing. Clearing the timer and detaching the parent
 * listener without aborting leaves the child signal permanently DEFUSED: it can no
 * longer fire on the deadline, because the timer is gone, nor on the parent,
 * because the listener is gone. Every one of the three promises above became
 * false at exactly the moment the seam gave up on the callback.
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
 * so. The cause is classified INSIDE the catch, which runs before the `finally`,
 * so no timeout diagnosis is affected.
 *
 * MODULE-PRIVATE for the reason `raceDeadline` is.
 */
function composeDeadlineSignal(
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

/**
 * Run one host callback under its own deadline, and say which of three things
 * happened.
 *
 * The composed signal is handed to `work` rather than left for the caller to pass,
 * because a caller that composes a deadline and then does not give it to the host
 * has a deadline that only races: the callback is abandoned on time and keeps
 * running, which is the state the module docblock above calls much cheaper than a
 * held reservation but is not free either.
 *
 * The classification order is not negotiable and the ordering is why it is in one
 * place. The PARENT's state is what separates the first two: a dead parent means
 * the request or job went away, a dead child under a live parent means this seam
 * had its time, and anything else is the host's own failure. Both are read inside
 * the `catch`, which runs before the `finally`, because `dispose` aborts the child
 * on every path and would make the second test answer `true` afterwards. Four of
 * the eleven call sites got that ordering right by hand and one comment per site
 * explained it; there is one comment now.
 */
export async function runHostCallback<T>(options: {
  /** The request's or job's signal. Its state is what names `caller_aborted`. */
  readonly parent: AbortSignal
  readonly timeoutMs: number
  /** Names the seam in every message. An operator reads this first. */
  readonly label: string
  /** The host's callback. The composed signal is handed to it, not to the caller. */
  readonly work: (signal: AbortSignal) => T | Promise<T>
}): Promise<HostCallOutcome<T>> {
  const { parent, timeoutMs, label, work } = options
  const { signal, dispose } = composeDeadlineSignal(parent, timeoutMs)
  try {
    const value = await raceDeadline(async () => work(signal), signal, label)
    return { ok: true, value }
  } catch (error) {
    if (parent.aborted) {
      return {
        ok: false,
        cause: 'caller_aborted',
        detail: `${label} was abandoned: the request or job it ran under went away`,
        error,
      }
    }
    if (signal.aborted) {
      return {
        ok: false,
        cause: 'seam_deadline',
        detail: `${label} did not answer within ${timeoutMs}ms`,
        error,
      }
    }
    return {
      ok: false,
      cause: 'seam_threw',
      detail: `${label} failed: ${messageOf(error)}`,
      error,
    }
  } finally {
    dispose()
  }
}

/** Bound on a host's own message before it is quoted into a detail somebody reads. */
const MAX_HOST_MESSAGE_CHARS = 200

/** A host's message, bounded, or a stand-in. Never the host's data. */
function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  return message.length > 0 ? message.slice(0, MAX_HOST_MESSAGE_CHARS) : 'no message'
}
