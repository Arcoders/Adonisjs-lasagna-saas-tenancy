import { test } from '@japa/runner'
import { createServer, type Server } from 'node:http'
import { type AddressInfo } from 'node:net'
import {
  classifyTransportFailure,
  isPinRefusal,
  safeFetch,
  SafeFetchError,
} from '../../../../src/utils/safe_fetch.js'

/**
 * `safeFetch` fails in FOUR ways, and for a long time it reported two.
 *
 * The guard refusing an address and the network failing to complete a request
 * were split once already, because conflating them told an operator to audit
 * their allow-list when the fix was to start a server. This is the same defect
 * one level down: a TLS rejection and an aborted request were both being folded
 * into the transient bucket, so a model server behind an untrusted certificate
 * was reported with the same words as a dead port, and a user pressing "stop"
 * looked to the caller exactly like a provider outage.
 *
 * These assert the DISTINCTIONS, not the labels: what matters is that no two of
 * the four collapse into each other, because each one sends a person somewhere
 * different.
 */
test.group('safeFetch failure taxonomy — the four kinds stay four', () => {
  test('an aborted request is not a network failure and not a refusal', ({ assert }) => {
    const abort = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })
    const verdict = classifyTransportFailure(abort)

    assert.equal(verdict.kind, 'aborted')
    assert.isFalse(verdict.retryable, 'nobody failed, so there is nothing to retry')
    assert.notEqual(verdict.kind, 'transient', 'a hang-up is not a provider outage')
  })

  test('the node ABORT_ERR code is classified the same as the AbortError name', ({ assert }) => {
    // Node raises the abort either way depending on where in the dial it lands.
    const verdict = classifyTransportFailure(
      Object.assign(new Error('aborted'), { code: 'ABORT_ERR' })
    )
    assert.equal(verdict.kind, 'aborted')
  })

  test('every TLS failure code says the box is up, and none of them is retryable', ({ assert }) => {
    // Each of these means a listener accepted the connection and TLS then said no.
    const tlsCodes = [
      'DEPTH_ZERO_SELF_SIGNED_CERT',
      'SELF_SIGNED_CERT_IN_CHAIN',
      'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'CERT_HAS_EXPIRED',
      'CERT_NOT_YET_VALID',
      'ERR_TLS_CERT_ALTNAME_INVALID',
      'ERR_SSL_WRONG_VERSION_NUMBER',
      'EPROTO',
    ]
    for (const code of tlsCodes) {
      const verdict = classifyTransportFailure(Object.assign(new Error('tls'), { code }))
      assert.equal(verdict.kind, 'tls', `${code} must classify as a TLS rejection`)
      assert.isFalse(verdict.retryable, `${code} does not fix itself on a retry`)
    }
  })

  test('a dead port stays transient and retryable', ({ assert }) => {
    const verdict = classifyTransportFailure(
      Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
    )
    assert.equal(verdict.kind, 'transient')
    assert.isTrue(verdict.retryable, 'a box that is down may come back')
  })

  test('a TLS rejection is not reported the same as a dead port', ({ assert }) => {
    // The titular defect. If these two ever compare equal again, the operator
    // running a healthy model server behind a private CA is told nothing is there.
    const tls = classifyTransportFailure(
      Object.assign(new Error('x'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' })
    )
    const dead = classifyTransportFailure(Object.assign(new Error('y'), { code: 'ECONNREFUSED' }))
    assert.notDeepEqual(tls, dead)
    assert.notEqual(tls.kind, dead.kind)
    assert.notEqual(tls.code, dead.code)
  })

  test('isPinRefusal answers only for the guard, never for the other three', ({ assert }) => {
    const refusal = new SafeFetchError('url_blocks_private', 'refused', false)
    assert.isTrue(isPinRefusal(refusal), 'ANTI-INERT: the yes case must still be yes')

    for (const kind of ['transient', 'tls', 'aborted'] as const) {
      const other = new SafeFetchError('x', 'y', false, { kind })
      assert.isFalse(
        isPinRefusal(other),
        `${kind} is not the pin refusing; it was un-retryable that made this wrong before`
      )
    }
  })

  test('a throw that predates the taxonomy keeps its old meaning', ({ assert }) => {
    // Back-compat: `kind` defaults from `retryable`, so every existing throw site
    // classifies exactly as it did before the field existed.
    assert.equal(new SafeFetchError('url_must_be_https', 'm').kind, 'refused')
    assert.equal(new SafeFetchError('url_dns_failure', 'm', true).kind, 'transient')
  })
})

/**
 * The wiring half. The classifier being right proves nothing if `pinnedRequest`
 * does not consult it, which is the failure mode a previous round caught twice:
 * the resolver had tests, the matcher had tests, and the cable between them had
 * none.
 */
test.group('safeFetch failure taxonomy — the transport actually reports it', (group) => {
  let server: Server
  let origin: string
  let httpsOriginAtPlaintextServer: string

  group.setup(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true}')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    origin = `http://127.0.0.1:${port}`
    // Same live listener, dialled as https. The TCP connect succeeds and the TLS
    // handshake fails, which is a real "the box is up, TLS said no" without
    // needing a certificate fixture in the repo.
    httpsOriginAtPlaintextServer = `https://127.0.0.1:${port}`
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    )
  })

  test('a live listener that fails the TLS handshake is not "nothing is there"', async ({
    assert,
  }) => {
    const error = await safeFetch(`${httpsOriginAtPlaintextServer}/v1/models`, {
      allowedOrigins: [httpsOriginAtPlaintextServer],
    }).then(
      () => undefined,
      (e: unknown) => e
    )

    assert.instanceOf(error, SafeFetchError)
    const failure = error as SafeFetchError
    assert.equal(failure.kind, 'tls', 'the server is listening; TLS is what refused')
    assert.isFalse(failure.retryable, 'retrying will not make the handshake succeed')
    assert.isFalse(isPinRefusal(failure), 'the pin admitted this address; TLS rejected it')
  })

  test('a caller abort surfaces as aborted, not as a provider outage', async ({ assert }) => {
    const controller = new AbortController()
    controller.abort()

    const error = await safeFetch(`${origin}/v1/models`, {
      allowedOrigins: [origin],
      signal: controller.signal,
    }).then(
      () => undefined,
      (e: unknown) => e
    )

    assert.instanceOf(error, SafeFetchError)
    const failure = error as SafeFetchError
    assert.equal(failure.kind, 'aborted')
    assert.isFalse(isPinRefusal(failure), 'the caller hung up; the guard refused nothing')
  })

  test('ANTI-INERT: the same transport still reports a real refusal and a real outage', async ({
    assert,
  }) => {
    // Without this, every assertion above would pass on a transport that had
    // stopped classifying anything at all.
    const refused = await safeFetch('http://169.254.169.254/latest/meta-data', {}).then(
      () => undefined,
      (e: unknown) => e as SafeFetchError
    )
    assert.instanceOf(refused, SafeFetchError)
    assert.equal(refused!.kind, 'refused')
    assert.isTrue(isPinRefusal(refused))

    const deadPort = `http://127.0.0.1:${(server.address() as AddressInfo).port + 1}`
    const down = await safeFetch(`${deadPort}/v1/models`, { allowedOrigins: [deadPort] }).then(
      () => undefined,
      (e: unknown) => e as SafeFetchError
    )
    assert.instanceOf(down, SafeFetchError)
    assert.equal(down!.kind, 'transient')
    assert.isTrue(down!.retryable)
  })
})
