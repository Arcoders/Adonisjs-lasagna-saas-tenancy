import type { HttpContext } from '@adonisjs/core/http'

/**
 * Who cut a request short, as a closed vocabulary.
 *
 * ## THIS IS EGR-04, AND THE DEFECT IS THAT THERE WAS NOTHING TO READ
 *
 * `safeFetch` has reported `kind: 'aborted'` since the taxonomy was written, and `aborted` answers
 * "did anybody fail" with no: nobody did. What it never said is WHO, and the three answers need
 * three different things from an operator. A caller's own signal firing is the caller's business. A
 * `timeoutMs` elapsing is sol's bound being too tight for this destination, or the destination being
 * slow. A client hanging up mid-stream is neither, and on a streaming surface it is the commonest of
 * the three. All three arrived as one word, so the only way to tell them apart was to inspect the
 * `AbortError` and guess, which is the same defect the failure taxonomy on this surface already
 * fixed one level up: `01-diagnosis.md`'s condition two, where one representation serves several
 * facts.
 *
 * ## `unknown` IS A MEMBER AND IT IS THE FAIL-OPEN ONE
 *
 * EGR-04's own fail posture says so in those words: "an abort with no identifiable source reports
 * `'unknown'`, which is a member, rather than being reported as a timeout". An abort sol cannot
 * attribute does happen, because the socket layer can raise `AbortError` for a reason no signal of
 * ours is holding, and folding that into `timeout` would be an absence reported as a measurement.
 */
export const ABORT_REASONS = ['caller-signal', 'timeout', 'client-disconnect', 'unknown'] as const

/** Who cut a request short, as the element type of {@link ABORT_REASONS}. */
export type AbortReason = (typeof ABORT_REASONS)[number]

/**
 * The reason {@link onRequestDisconnect} aborts with, so a disconnect is identified by IDENTITY.
 *
 * WHY A CLASS AND NOT A STRING. The first version of this seam aborted with
 * `new Error('client_disconnect')`, and attributing a disconnect then meant matching that message,
 * which is a control that a reworded message silently deletes. `00-foundation.md`'s own rule about
 * prose applies to a string used as a tag: it either becomes a type or it is not a mechanism. An
 * `instanceof` against a class this module exports cannot be reworded, and the class is exported
 * because the attribution happens in `safe_fetch.ts`, one module over.
 *
 * It carries the reason WORD rather than only its identity, so a reader of the field and a reader
 * of the class get the same answer from one place.
 */
export class RequestDisconnected extends Error {
  readonly abortReason = 'client-disconnect' as const

  constructor() {
    super('client_disconnect')
    this.name = 'RequestDisconnected'
  }
}

/**
 * Combine several optional abort signals into one that fires when the earliest of
 * them aborts, carrying that signal's reason. Absent entries are dropped, so a
 * caller passes a heterogeneous list (an internal timeout, a caller signal, a
 * liveness signal, a disconnect signal) without pre-checking each. Zero live
 * signals give undefined (nothing to abort on); exactly one gives that signal
 * unwrapped (no needless `AbortSignal.any` layer); two or more give `AbortSignal.any`.
 *
 * This is the single `AbortSignal.any` composition point in the kernel. safeFetch
 * and executeExtension both route through it, so signal composition is defined
 * once and cannot drift between the two.
 */
export function composeSignals(signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
  const live = signals.filter((s): s is AbortSignal => s !== undefined)
  if (live.length === 0) return undefined
  if (live.length === 1) return live[0]
  return AbortSignal.any(live)
}

/**
 * Bridge a client disconnect on the inbound request into an AbortSignal, so a
 * long-lived handler (a streamed response) can stop when the caller hangs up.
 *
 * This helper is the ONLY sanctioned place that touches `ctx.request.request`
 * (the raw Node `IncomingMessage`); an `@architecture` guard
 * (`inbound_request_seam.spec.ts`) enforces that, because attaching a listener to
 * the raw socket anywhere else is how a `'close'` listener leaks and how
 * disconnect handling drifts from this disposed seam.
 *
 * The `'close'` event fires on BOTH a real client hangup and the normal
 * end-of-response, so we abort only while the response has NOT finished
 * (`writableEnded === false`), which is the hangup case; a clean finish disposes
 * without aborting. Call `dispose()` in the same `finally` that settles/releases
 * so the listener is always removed.
 *
 * `writableEnded` means the handler has CALLED `res.end()` (the producer is done),
 * which is the correct boundary here: we abort the producer only while it is still
 * producing. It is deliberately not `writableFinished` (fully flushed). Once
 * `end()` is called there is nothing left to abort, so a disconnect during the
 * final flush needs no signal. A handler that streams without a pre-emptive
 * `end()` (the SSE case this seam serves) never sees that window.
 */
export function onRequestDisconnect(ctx: HttpContext): {
  signal: AbortSignal
  dispose: () => void
} {
  const controller = new AbortController()
  const req = ctx.request.request
  const res = ctx.response.response
  const onClose = () => {
    // A 'close' while the response is not yet finished is a real client hangup;
    // the normal end-of-response 'close' (writableEnded === true) must not abort.
    // The reason is a CLASS and not a message, so `safeFetch` attributes the abort by identity.
    // See {@link RequestDisconnected}: a tag that is a string is a control a reworded message
    // deletes, and the message itself is unchanged for anything that logs it.
    if (!res.writableEnded) controller.abort(new RequestDisconnected())
  }
  req.on('close', onClose)
  return {
    signal: controller.signal,
    dispose: () => {
      req.removeListener('close', onClose)
    },
  }
}
