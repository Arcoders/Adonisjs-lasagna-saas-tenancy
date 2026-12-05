import { test } from '@japa/runner'
import { createServer, type Server } from 'node:http'
import { EventEmitter } from 'node:events'
import { type AddressInfo } from 'node:net'
import type { HttpContext } from '@adonisjs/core/http'
import { abortReasonOf, safeFetch, SafeFetchError } from '../../../../src/egress/safe_fetch.js'
import {
  ABORT_REASONS,
  composeSignals,
  onRequestDisconnect,
  RequestDisconnected,
  type AbortReason,
} from '../../../../src/egress/signals.js'

/**
 * EGR-04: cancellation is one vocabulary, and an abort says who cut the request short.
 *
 * ## WHAT THE DEFECT WAS, WHICH IS NOT THAT SOMETHING WAS WRONG
 *
 * `safeFetch` has reported `kind: 'aborted'` since the taxonomy was written, and that word is
 * correct: nobody failed. What it never said is WHO, and the three sources need three different
 * things from whoever reads the incident. A caller's own signal firing is the caller's business. A
 * `timeoutMs` elapsing is sol's bound being too tight for this destination. A client hanging up
 * mid-stream is neither, and on a streaming surface it is the commonest of the three. All three
 * arrived as one word, so the only way to tell them apart was to inspect the `AbortError` and
 * guess.
 *
 * ## THE ATTRIBUTION IS BY IDENTITY AND THAT IS WHAT THESE CASES ASSERT
 *
 * Sol knows which signal object it minted for `timeoutMs` and which one it was handed, so the
 * derivation asks `signal.aborted` of each rather than reading anything off the error. The
 * disconnect is identified by `instanceof RequestDisconnected`, because the first version of that
 * seam aborted with `new Error('client_disconnect')` and matching that string would have been a
 * control a reworded message deletes. The pair of cases below that drive a real dial are the ones
 * that would have been green against a message match, so the UNIT cases that check the class are
 * where that property actually lives.
 */

/** A port that was bound and released, so a dial to it is refused rather than filtered. */
async function closedPort(): Promise<number> {
  const probe = createServer(() => {})
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address() as AddressInfo
  await new Promise<void>((resolve, reject) =>
    probe.close((err) => (err ? reject(err) : resolve()))
  )
  return port
}

const caught = async (fn: () => Promise<unknown>): Promise<SafeFetchError> => {
  try {
    await fn()
    throw new Error('expected the dial to be aborted')
  } catch (error) {
    if (error instanceof SafeFetchError) return error
    throw error
  }
}

/**
 * The minimum of an `HttpContext` that `onRequestDisconnect` touches.
 *
 * It reads `ctx.request.request` for the `close` event and `ctx.response.response` for
 * `writableEnded`, and nothing else, which its own docblock states and
 * `inbound_request_seam.spec.ts` holds. A double is honest here for the same reason a real socket
 * is honest in the ceiling spec: the subject is which REASON the seam aborts with, not whether node
 * emits `close`.
 */
function fakeContext(): { ctx: HttpContext; hangUp: () => void } {
  const request = new EventEmitter()
  const response = { writableEnded: false }
  const ctx = {
    request: { request },
    response: { response },
  } as unknown as HttpContext
  return { ctx, hangUp: () => request.emit('close') }
}

test.group('EGR-04: an abort says who cut the request short', (group) => {
  let idle: Server
  let origin: string

  group.setup(async () => {
    // A listener that accepts and never answers, so every case below reaches its abort rather than
    // racing a response.
    idle = createServer(() => {})
    await new Promise<void>((resolve) => idle.listen(0, '127.0.0.1', resolve))
    const { port } = idle.address() as AddressInfo
    origin = `http://127.0.0.1:${port}/`
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) =>
      idle.close((err) => (err ? reject(err) : resolve()))
    )
  })

  test('the timeout sol minted is reported as timeout, on the pinned route', async ({ assert }) => {
    const error = await caught(() =>
      safeFetch(origin, { maxBytes: 1024, allowedOrigins: [origin], timeoutMs: 60 })
    )
    assert.equal(error.kind, 'aborted')
    assert.equal(error.abortReason, 'timeout')
    assert.isFalse(error.retryable, 'nobody failed, so nothing is retried')
  })

  test('the timeout is reported as timeout on the non-pinned route too', async ({ assert }) => {
    // The two routes reach the abort through different machinery, the socket's `signal` option and
    // undici's rejection, so a derivation that worked on one and not the other is exactly the F38
    // shape and worth a case of its own.
    const error = await caught(() =>
      safeFetch(origin, { maxBytes: 1024, allowLoopback: true, timeoutMs: 60 })
    )
    assert.equal(error.kind, 'aborted')
    assert.equal(error.abortReason, 'timeout')
  })

  test("the caller's own signal is reported as caller-signal and not as a timeout", async ({
    assert,
  }) => {
    // THE CASE THAT FAILS AGAINST THE SHIPPED BEHAVIOUR, in EGR-04's own words: "abort via the
    // caller's signal and assert the reason is not 'timeout'".
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 40)
    const error = await caught(() =>
      safeFetch(origin, { maxBytes: 1024, allowedOrigins: [origin], signal: controller.signal })
    )
    assert.equal(error.kind, 'aborted')
    assert.equal(error.abortReason, 'caller-signal')
    assert.notEqual(error.abortReason, 'timeout')
  })

  test('a client hang-up is reported as client-disconnect, through the seam that owns it', async ({
    assert,
  }) => {
    const { ctx, hangUp } = fakeContext()
    const disconnect = onRequestDisconnect(ctx)
    try {
      setTimeout(hangUp, 40)
      const error = await caught(() =>
        safeFetch(origin, {
          maxBytes: 1024,
          allowedOrigins: [origin],
          signal: disconnect.signal,
        })
      )
      assert.equal(error.kind, 'aborted')
      assert.equal(error.abortReason, 'client-disconnect')
    } finally {
      disconnect.dispose()
    }
  })

  test('a disconnect composed with other signals still reports the disconnect', async ({
    assert,
  }) => {
    // The shape a streaming host actually passes: the disconnect latch composed with a liveness
    // signal and a deadline, which is what the AI satellite's companion runner does. `AbortSignal.any`
    // propagates the REASON of whichever fired, so the attribution survives composition. Without
    // this case the derivation would be asserted only on the one-signal shape, and the composed one
    // is the shape production uses.
    const { ctx, hangUp } = fakeContext()
    const disconnect = onRequestDisconnect(ctx)
    const spare = new AbortController()
    try {
      const composed = composeSignals([spare.signal, disconnect.signal])
      // `composeSignals` answers `undefined` for an empty list, and `exactOptionalPropertyTypes`
      // refuses that where `signal` is declared, so the assertion is the narrowing rather than a
      // courtesy: two live signals is the branch this case is about.
      assert.isDefined(composed)
      setTimeout(hangUp, 40)
      const error = await caught(() =>
        safeFetch(origin, { maxBytes: 1024, allowedOrigins: [origin], signal: composed! })
      )
      assert.equal(error.abortReason, 'client-disconnect')
    } finally {
      disconnect.dispose()
    }
  })

  test('a caller signal that fires BEFORE the timeout is still the caller', async ({ assert }) => {
    // Both signals are live here and only one fires, which is the case that separates "ask the
    // timeout first" from "report the timeout whenever one exists". A derivation that read
    // `opts.timeoutMs !== undefined` rather than `timeout.aborted` would call this a timeout.
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 40)
    const error = await caught(() =>
      safeFetch(origin, {
        maxBytes: 1024,
        allowedOrigins: [origin],
        signal: controller.signal,
        timeoutMs: 5_000,
      })
    )
    assert.equal(error.abortReason, 'caller-signal')
  })
})

test.group('EGR-04: the vocabulary and the seam that tags it', () => {
  test('the disconnect reason is a class and carries its own word', ({ assert }) => {
    // The identity half. `onRequestDisconnect` aborts with this value, and the attribution reads
    // `instanceof` rather than the message, so the message is free to change and the control is not.
    const reason = new RequestDisconnected()
    assert.instanceOf(reason, Error)
    assert.equal(reason.abortReason, 'client-disconnect')
    assert.include(ABORT_REASONS as readonly string[], reason.abortReason)
  })

  test('the seam aborts with that class and not with a bare Error', ({ assert }) => {
    // THE MUTANT'S CASE. Restoring `controller.abort(new Error('client_disconnect'))` leaves every
    // message in the system identical and turns the attribution into `caller-signal`, so this reads
    // the reason OFF the signal rather than trusting the dial to notice.
    const { ctx, hangUp } = fakeContext()
    const disconnect = onRequestDisconnect(ctx)
    try {
      hangUp()
      assert.isTrue(disconnect.signal.aborted)
      assert.instanceOf(disconnect.signal.reason, RequestDisconnected)
    } finally {
      disconnect.dispose()
    }
  })

  test('a clean end of response does not abort, so a finished stream is not a disconnect', ({
    assert,
  }) => {
    // `close` fires on both a hangup and the normal end of response, and the seam's whole
    // distinction is `writableEnded`. Without this the mutant that deletes that check would look
    // like an improvement.
    const request = new EventEmitter()
    const response = { writableEnded: true }
    const ctx = { request: { request }, response: { response } } as unknown as HttpContext
    const disconnect = onRequestDisconnect(ctx)
    try {
      request.emit('close')
      assert.isFalse(disconnect.signal.aborted)
    } finally {
      disconnect.dispose()
    }
  })

  test('the vocabulary is four words and unknown is one of them', ({ assert }) => {
    // `unknown` is the fail-open member EGR-04's posture names: an abort sol cannot attribute is
    // said out loud rather than folded into the timeout, which would be an absence reported as a
    // measurement.
    assert.deepEqual(
      [...ABORT_REASONS],
      ['caller-signal', 'timeout', 'client-disconnect', 'unknown']
    )
    const reasons: readonly AbortReason[] = ABORT_REASONS
    assert.include(reasons as readonly string[], 'unknown')
  })

  test('a signal already aborted before sol saw it is still the caller', async ({ assert }) => {
    // The honest boundary of the dial-level cases: a pre-aborted caller signal is the caller's, and
    // the error still carries the field rather than reporting the kind alone.
    const port = await closedPort()
    const error = await caught(() =>
      safeFetch(`http://127.0.0.1:${port}/`, {
        maxBytes: 1024,
        allowLoopback: true,
        signal: AbortSignal.abort(),
      })
    )
    assert.equal(error.kind, 'aborted')
    assert.equal(error.abortReason, 'caller-signal')
  })

  test('THE FOUR ARMS, over the derivation itself, because one of them has no socket', ({
    assert,
  }) => {
    // `abortReasonOf` is exported for the reason `connectionFailureReason` is: the `unknown` arm
    // needs an abort with no signal of ours holding anything, which no test can construct through
    // `safeFetch`, so driving the vocabulary end to end would have left the fail-open member with
    // no witness at all. That is the shape this bundle calls ISO-04, read from the inside, and it is
    // also the mutant that would otherwise survive: folding `unknown` into `timeout` is the exact
    // R6 the posture field forbids.
    const fired = () => AbortSignal.abort()
    const live = () => new AbortController().signal

    assert.equal(abortReasonOf({ timeout: fired(), caller: undefined }), 'timeout')
    assert.equal(abortReasonOf({ timeout: undefined, caller: fired() }), 'caller-signal')
    assert.equal(
      abortReasonOf({ timeout: undefined, caller: AbortSignal.abort(new RequestDisconnected()) }),
      'client-disconnect'
    )
    // NEITHER aborted: the socket layer's own abort, which is the arm that must say so.
    assert.equal(abortReasonOf({ timeout: live(), caller: live() }), 'unknown')
    assert.equal(abortReasonOf({ timeout: undefined, caller: undefined }), 'unknown')
    assert.equal(abortReasonOf(undefined), 'unknown')

    // The timeout is asked FIRST and the pair below is where that is observable: both fired, and
    // the answer is the one sol can be certain about because it minted that signal.
    assert.equal(abortReasonOf({ timeout: fired(), caller: fired() }), 'timeout')
  })

  test('a failure that is not an abort carries no reason at all', ({ assert }) => {
    // The other direction, which is what keeps the field honest: `abortReason` is present exactly
    // when the kind is `aborted`. A refusal with a reason would be two facts that cannot both be
    // true, and the constructor's non-aborted overload has no parameter for one.
    const refusal = new SafeFetchError('url_blocks_private', 'refused', 'refused')
    assert.isUndefined(refusal.abortReason)
  })
})
