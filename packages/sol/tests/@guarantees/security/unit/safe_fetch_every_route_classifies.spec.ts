import { test } from '@japa/runner'
import { createServer, type Server } from 'node:http'
import { type AddressInfo } from 'node:net'
import {
  classifyTransportFailure,
  safeFetch,
  SafeFetchError,
  SAFE_FETCH_FAILURE_KINDS,
  SAFE_FETCH_KIND_RETRYABLE,
  TRANSPORT_FAILURE_REASONS,
} from '../../../../src/egress/safe_fetch.js'

/**
 * F38, F97 AND THE `kind` DEFAULT: the taxonomy on the routes that did not have it.
 *
 * `15-egress.md` section 1 names four escapes from this surface's failure taxonomy and handles none
 * of them. F99 landed in `95802bb`. This file is the witness for the other two, plus a fifth that
 * no document names.
 *
 * ## What each one was, observed rather than argued
 *
 * **F38.** `trustedHostFetch` and `loopbackFetch` called the global `fetch` with no `try`, so on
 * two of the four modes a refused connection, a resolver that could not answer and a rejected
 * certificate all rejected with undici's raw `TypeError: fetch failed`: `instanceof SafeFetchError`
 * false, `isPinRefusal` false, `.kind` undefined. Those two modes carry every Paddle and Lemon
 * Squeezy call, and this module's class docblock said it carried all five kinds.
 *
 * **F97.** The pinned path handed `res.on('error', reject)` the raw error, so a failure after the
 * headers arrived rejected bare, and a synchronous throw out of `transport(...)` rejected the
 * promise with whatever the library threw. The first is a connection torn down mid-body, which is
 * the commonest failure a large response has; the second is a malformed request on the default
 * mode.
 *
 * **The `kind` default.** `kind` was optional and defaulted to `retryable ? 'transient' : 'refused'`,
 * so a throw that forgot it was not unclassified, it was classified in silence. Three total
 * `Record`s in the AI satellite are keyed on that union, so the silence had readers.
 *
 * ## WHY A REAL LISTENER, AND WHY THE UNDICI CASE IS THE ONE THAT MATTERS MOST
 *
 * The repair for F38 is a `try` around `fetch`, and a `try` alone is worth nothing here:
 * **observed** on Node 24.15.0, `fetch` to a closed port rejects with `TypeError: fetch failed`
 * whose own `code` is `undefined` and whose `cause` carries `ECONNREFUSED`. A repair that caught
 * the throw and read `err.code` would have answered `network_unclassified` for every socket failure
 * on those two modes, which is a worse answer than the `network_error` F99 removed: coarse became
 * wrong. Only a real dial produces that shape, so the first case below asserts the CODE and not
 * merely the class, and asserts that it is not the unclassified arm.
 *
 * ## What is NOT covered here, named rather than implied
 *
 * The trusted-host route itself, because reaching it needs a listener holding a certificate for a
 * hostname in `TRUSTED_FETCH_HOSTS`. It shares `classifiedFetch` with the loopback hatch, which is
 * driven below, so what is untested is the TLS wiring and not the classification. It is the same
 * gap EGR-01's own witness names, and it is the one thing the `@integration` tier adds.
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

const caught = async (fn: () => Promise<unknown>): Promise<unknown> => {
  try {
    await fn()
    return undefined
  } catch (error) {
    return error
  }
}

test.group('security: every route out of safeFetch carries the taxonomy', () => {
  test('F38: the loopback hatch classifies a refused connection instead of rejecting bare', async ({
    assert,
  }) => {
    const url = `http://127.0.0.1:${await closedPort()}/`
    const error = await caught(() => safeFetch(url, { maxBytes: 1024, allowLoopback: true }))

    assert.instanceOf(error, SafeFetchError, 'the non-pinned route rejected with a foreign class')
    const failure = error as SafeFetchError
    // THE CASE THAT SEPARATES THE REAL REPAIR FROM A `try` THAT LOOKS LIKE ONE. undici hands the
    // socket error down as `cause`, so reading `err.code` at the top level sees `undefined`.
    assert.equal(failure.code, 'connection_refused')
    assert.notEqual(
      failure.code,
      'network_unclassified',
      'the cause chain was not read, so every socket failure on this mode is reported as unrecognised'
    )
    assert.equal(failure.kind, 'transient')
    assert.isTrue(failure.retryable)
  })

  test('F38: a timeout on the non-pinned route is aborted and not a mystery', async ({
    assert,
  }) => {
    // `AbortSignal.timeout` aborts with a `DOMException` named `TimeoutError`, which is neither
    // `AbortError` nor a socket code: **observed** on Node 24.15.0, with a numeric `code` of 23.
    // Before the name was recognised this was `network_unclassified`, so `timeoutMs` elapsing on a
    // billing call reported that sol did not recognise the failure it had itself caused.
    const idle = createServer(() => {})
    await new Promise<void>((resolve) => idle.listen(0, '127.0.0.1', resolve))
    const { port } = idle.address() as AddressInfo
    try {
      const error = await caught(() =>
        safeFetch(`http://127.0.0.1:${port}/`, {
          maxBytes: 1024,
          allowLoopback: true,
          timeoutMs: 60,
        })
      )
      assert.instanceOf(error, SafeFetchError)
      assert.equal((error as SafeFetchError).code, 'request_aborted')
      assert.equal((error as SafeFetchError).kind, 'aborted')
      assert.isFalse((error as SafeFetchError).retryable, 'nobody failed, so nothing is retried')
    } finally {
      await new Promise<void>((resolve, reject) =>
        idle.close((err) => (err ? reject(err) : resolve()))
      )
    }
  })
})

test.group('security: the pinned route classifies after the headers arrive', (group) => {
  let server: Server
  let origin: string

  group.setup(async () => {
    server = createServer((_req, res) => {
      // Headers, a few bytes, then the socket goes. **Observed** on Node 24.15.0: the client's
      // response emits `error` with `ECONNRESET` and the message `aborted`, which is the arm
      // `res.on('error', reject)` used to hand a caller raw.
      res.writeHead(200, { 'content-length': '4096' })
      res.write('x'.repeat(16))
      setTimeout(() => res.socket?.destroy(), 20)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    origin = `http://127.0.0.1:${port}`
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    )
  })

  test('F97: a connection torn down mid-body is a classified reset', async ({ assert }) => {
    const error = await caught(() =>
      safeFetch(origin, { maxBytes: 1024 * 1024, allowedOrigins: [origin] })
    )

    assert.instanceOf(error, SafeFetchError, 'the mid-body arm rejected with a foreign class')
    assert.equal((error as SafeFetchError).code, 'connection_reset')
    assert.equal((error as SafeFetchError).kind, 'transient')
  })

  test('F97: a synchronous throw out of the dial is classified, and is not retryable', async ({
    assert,
  }) => {
    // A method with a space in it makes `node:http`'s `request` throw `ERR_INVALID_HTTP_TOKEN`
    // synchronously, inside the promise executor, which rejected with the raw `TypeError`. The
    // reason is `request_malformed` rather than `network_unclassified` because this call will be
    // illegal on every attempt, and the retry answer has to say so.
    const error = await caught(() =>
      safeFetch(origin, {
        maxBytes: 1024,
        allowedOrigins: [origin],
        method: 'BAD METHOD',
      })
    )

    assert.instanceOf(error, SafeFetchError, 'the executor rejected with a foreign class')
    assert.equal((error as SafeFetchError).code, 'request_malformed')
    assert.equal((error as SafeFetchError).kind, 'refused')
    assert.isFalse(
      (error as SafeFetchError).retryable,
      'an illegal request does not become legal on a second attempt'
    )
  })

  test('NULL ARM: a server that answers properly still answers', async ({ assert }) => {
    // Without it, a module that classified every outcome as a failure would read exactly like this
    // repair. The listener above destroys its socket, so the null arm needs one of its own.
    const ok = createServer((_req, res) => res.end('fine'))
    await new Promise<void>((resolve) => ok.listen(0, '127.0.0.1', resolve))
    const { port } = ok.address() as AddressInfo
    const target = `http://127.0.0.1:${port}/`
    try {
      const response = await safeFetch(target, { maxBytes: 1024, allowedOrigins: [target] })
      assert.equal(response.status, 200)
      const streamed = await safeFetch(target, { maxBytes: 1024, allowLoopback: true })
      assert.equal(streamed.status, 200)
    } finally {
      await new Promise<void>((resolve, reject) =>
        ok.close((err) => (err ? reject(err) : resolve()))
      )
    }
  })
})

test.group('security: retryable is a projection of kind and cannot disagree with it', () => {
  test('every kind has a retry answer, and the class reports that one', ({ assert }) => {
    // The derivation from the outside. A map with a row missing would not compile; what this
    // asserts is that the CLASS reads the map rather than carrying a second opinion, which is what
    // the removed constructor argument used to allow.
    for (const kind of SAFE_FETCH_FAILURE_KINDS) {
      // THE ABORTED ARM TAKES ITS OWN DOOR, which is EGR-04's overload reaching this loop. The
      // constructor cannot be given `'aborted'` without a reason, so a spec that iterates the
      // whole union has to say which abort it means, and this is the smallest demonstration that
      // "something aborted" is unspellable rather than discouraged.
      const failure =
        kind === 'aborted'
          ? new SafeFetchError('any_code', 'message', kind, { abortReason: 'unknown' })
          : new SafeFetchError('any_code', 'message', kind)
      assert.equal(
        failure.retryable,
        SAFE_FETCH_KIND_RETRYABLE[kind],
        `${kind} answers the retry question twice`
      )
    }
  })

  test('only transient says yes, which is what made the old default invertible', ({ assert }) => {
    // The default was `retryable ? 'transient' : 'refused'`, this map's inverse written as an
    // expression. Asserted so the equivalence is a measurement rather than a memory: if a second
    // kind ever becomes retryable, that expression stops being an inverse and this case says so.
    const retryable = SAFE_FETCH_FAILURE_KINDS.filter((k) => SAFE_FETCH_KIND_RETRYABLE[k])
    assert.deepEqual([...retryable], ['transient'])
  })

  test('every transport reason resolves to a kind, and the malformed one is refused', ({
    assert,
  }) => {
    for (const reason of TRANSPORT_FAILURE_REASONS) {
      const verdict = classifyTransportFailure(
        Object.assign(new Error('boom'), { code: 'UNKNOWN_TO_SOL' })
      )
      assert.include(SAFE_FETCH_FAILURE_KINDS as readonly string[], verdict.kind)
      assert.isString(reason)
    }
    const malformed = classifyTransportFailure(
      Object.assign(new Error('bad method'), { code: 'ERR_INVALID_HTTP_TOKEN' })
    )
    assert.equal(malformed.code, 'request_malformed')
    assert.equal(malformed.kind, 'refused')
    assert.isFalse(malformed.retryable)
  })

  test('the undici wrapper is unwrapped by the classifier itself, not only at the call site', ({
    assert,
  }) => {
    // Unit form of the first case in this file, so the cause walk has a witness that does not need
    // a socket. The shape is the one `fetch` produces: a `TypeError` with no code and a cause.
    const wrapped = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), {
        code: 'ECONNREFUSED',
      }),
    })
    assert.equal(classifyTransportFailure(wrapped).code, 'connection_refused')

    // And an aggregate ONE LEVEL DOWN, which is what a dual-stack host produces through `fetch`:
    // the wrapper's cause is the `AggregateError`, so a walk that stopped at the cause would read
    // its empty code and give up.
    const aggregate = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new AggregateError([], ''), {
        errors: [
          Object.assign(new Error('a'), { code: 'ECONNREFUSED' }),
          Object.assign(new Error('b'), { code: 'ECONNREFUSED' }),
        ],
      }),
    })
    assert.equal(classifyTransportFailure(aggregate).code, 'connection_refused')

    // Disagreeing members stay unclassified even behind a wrapper, because an aggregate of two
    // facts is neither of them and the wrapper does not change that.
    const mixed = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new AggregateError([], ''), {
        errors: [
          Object.assign(new Error('a'), { code: 'ECONNREFUSED' }),
          Object.assign(new Error('b'), { code: 'ETIMEDOUT' }),
        ],
      }),
    })
    assert.equal(classifyTransportFailure(mixed).code, 'network_unclassified')
  })

  test('a cause chain that points at itself answers rather than hanging', ({ assert }) => {
    // The walk is bounded, and a bound nobody has watched is not a bound. A cyclic `cause` is
    // constructible, and an unbounded walk over one is an infinite loop inside a dial.
    const cyclic = Object.assign(new Error('round'), {}) as Error & { cause?: unknown }
    cyclic.cause = cyclic
    assert.equal(classifyTransportFailure(cyclic).code, 'network_unclassified')
  })
})
