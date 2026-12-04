import { test } from '@japa/runner'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { SafeFetchError } from '@adonisjs-lasagna/sol/egress'
import { DeepSeekProvider } from '../../../../src/egress/providers/openai_compatible_provider.js'
import { aiProviderDeps } from '../../../../src/egress/providers/base_provider.js'
import { fakeFetch, jsonResponse, sseResponse } from '../../../helpers/fake_fetch.js'
import type { AIStreamRequest } from '../../../../src/config/ai_provider_contract.js'

/**
 * The reachability probe: one cheap GET turned into a verdict.
 *
 * The distinction it exists to make is between "nothing answered" and "something
 * answered something you did not want", because only the first one means the box
 * is down. A self-hosted model server that is loading weights answers its metadata
 * path immediately, so a probe that reported it as unreachable would page somebody
 * for a deployment that is working exactly as intended.
 */

const signal = (): AbortSignal => new AbortController().signal

test.group('the probe reports what answered', () => {
  test('a 2xx is reachable and ok', async ({ assert }) => {
    const { deps, calls } = fakeFetch(() => jsonResponse({ data: [] }))
    const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())

    assert.isTrue(result.reachable)
    assert.equal(result.reason, 'ok')
    assert.equal(result.status, 200)
    // Bounded rather than `>= 0`, which every number this can hold satisfies. The way
    // this breaks is a clock read from the wrong place — module load, provider
    // construction — and that shows up as a latency of minutes, not as a negative.
    assert.isBelow(result.latencyMs, 1_000, 'latency must be measured from the request')
    // Metadata, not a completion: it must cost nothing and answer while a model loads.
    // The path hangs off the provider's configured base, whatever that is, so an
    // Ollama box at `http://localhost:11434/v1` is asked `/v1/models` and DeepSeek,
    // whose base carries no version segment, is asked `/models`.
    assert.equal(calls[0]!.url, 'https://api.deepseek.com/models')
    assert.equal(calls[0]!.opts.method, 'GET')
    assert.isUndefined(calls[0]!.opts.body)
  })

  test('a 401 is reachable and unauthorized, which is a different problem', async ({ assert }) => {
    // The box is up and rejecting the key. Reporting this as "unreachable" would
    // send an operator to look at their network for a credential fault.
    const { deps } = fakeFetch(() => jsonResponse({ error: 'nope' }, 401))
    const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())

    assert.isTrue(result.reachable)
    assert.equal(result.reason, 'unauthorized')
    assert.equal(result.status, 401)
  })

  test('a 403 is unauthorized too', async ({ assert }) => {
    const { deps } = fakeFetch(() => jsonResponse({}, 403))
    const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())
    assert.equal(result.reason, 'unauthorized')
  })

  test('a 404 is still reachable: not every server serves the metadata path', async ({
    assert,
  }) => {
    // TGI and some vLLM builds do not implement /models. The box answered, which is
    // the question the probe asked.
    const { deps } = fakeFetch(() => jsonResponse({}, 404))
    const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())

    assert.isTrue(result.reachable)
    assert.equal(result.reason, 'http_error')
    assert.equal(result.status, 404)
  })

  test('a transport error is unreachable, with no status', async ({ assert }) => {
    const { deps } = fakeFetch(() => {
      throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8000'), {
        code: 'ECONNREFUSED',
      })
    })
    const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())

    assert.isFalse(result.reachable)
    assert.equal(result.reason, 'unreachable')
    assert.isUndefined(result.status)
  })

  test('the SSRF pin refusing the endpoint is its own reason', async ({ assert }) => {
    // A config fault, permanently true until somebody edits the config, and the one
    // outcome where the remedy is a line in `selfHosted.origins` rather than a box.
    const { deps } = fakeFetch(() => {
      throw new SafeFetchError('url_must_be_https', 'blocked', 'refused')
    })
    const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())

    assert.isFalse(result.reachable)
    assert.equal(result.reason, 'endpoint_blocked')
  })

  test('but a SafeFetchError the transport marks RETRYABLE is unreachable', async ({ assert }) => {
    // The one that reads correct and is not. safeFetch throws the same class for a
    // connection it could not complete (`network_error`, `url_dns_failure`) as for
    // one it would not make, so deciding on `instanceof` reported a box that is
    // simply down as an SSRF refusal. That is the headline case for this whole
    // check, and the message it produced sent an operator to audit DNS and their
    // origin list when the fix was to start the model server.
    for (const code of ['network_error', 'url_dns_failure']) {
      const { deps } = fakeFetch(() => {
        throw new SafeFetchError(code, `safeFetch: ${code}`, 'transient')
      })
      const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())

      assert.isFalse(result.reachable)
      assert.equal(result.reason, 'unreachable', code)
    }
  })

  test('an aborted signal reads as a timeout whatever the transport threw', async ({ assert }) => {
    // Decided on the signal rather than on the error's name, because the transports
    // disagree about what they throw and agree about the signal.
    const controller = new AbortController()
    const { deps } = fakeFetch(() => {
      controller.abort()
      throw new Error('some transport-specific abort word')
    })
    const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(controller.signal)

    assert.isFalse(result.reachable)
    assert.equal(result.reason, 'timeout')
  })

  test('the probe never throws, whatever the transport does', async ({ assert }) => {
    // A probe that threw would make "the endpoint is not there" indistinguishable
    // from "the probe is broken", which is the one distinction it exists to make.
    for (const thrown of [new Error('x'), 'a string', null, undefined]) {
      const { deps } = fakeFetch(() => {
        throw thrown
      })
      const result = await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())
      assert.isFalse(result.reachable)
    }
  })
})

/**
 * Through the REAL transport, against a real closed port.
 *
 * The fakes above are the reason the wrong classification survived: one of them
 * throws a raw `Error` carrying `code: 'ECONNREFUSED'`, and `safeFetch` never does
 * that. It wraps the connect failure in a `SafeFetchError`, the same class it
 * throws when it refuses an address, so a test written against the fake asserted a
 * path production never takes. This group asserts the mapping end to end, which is
 * the only version of it that could have gone red.
 */
test.group('the probe against a socket that is really not there', () => {
  test('a closed loopback port is unreachable, not an SSRF refusal', async ({ assert }) => {
    // Take a port the OS just handed out and give it straight back, so nothing is
    // listening on it and nothing else is going to claim it in between.
    const closedPort = await new Promise<number>((resolve, reject) => {
      const probeServer = createServer()
      probeServer.on('error', reject)
      probeServer.listen(0, '127.0.0.1', () => {
        const port = (probeServer.address() as AddressInfo).port
        probeServer.close(() => resolve(port))
      })
    })

    const origin = `http://127.0.0.1:${closedPort}`
    const provider = new DeepSeekProvider(
      { apiKey: 'k', baseUrl: `${origin}/v1` },
      aiProviderDeps([origin])
    )

    const result = await provider.probe(signal())

    assert.isFalse(result.reachable)
    assert.equal(
      result.reason,
      'unreachable',
      'a declared origin with nothing listening is a box that is down, not a blocked endpoint'
    )
    assert.isUndefined(result.status)
  })

  test('an address no declaration can admit really is endpoint_blocked', async ({ assert }) => {
    // The other half, through the same transport: cloud metadata is refused by the
    // pin whatever the operator declares, and that refusal is not retryable. If both
    // halves did not run through the real safeFetch, the mapping would be asserting
    // its own assumptions.
    const origin = 'http://169.254.169.254'
    const provider = new DeepSeekProvider(
      { apiKey: 'k', baseUrl: `${origin}/v1` },
      aiProviderDeps([origin])
    )

    const result = await provider.probe(signal())

    assert.isFalse(result.reachable)
    assert.equal(result.reason, 'endpoint_blocked')
  })
})

test.group('the probe dials on the same terms as the stream', () => {
  test('it carries the operator declaration to the transport', async ({ assert }) => {
    // Without this, a probe of a declared self-hosted endpoint is refused by the pin
    // and reports `endpoint_blocked` for an endpoint that is correctly declared: the
    // doctor would then tell the operator to fix config that is already right.
    const origins = ['http://vllm.internal:8000']
    const { deps, calls } = fakeFetch(() => jsonResponse({ data: [] }))
    const provider = new DeepSeekProvider(
      { apiKey: 'k', baseUrl: 'http://vllm.internal:8000/v1' },
      aiProviderDeps(origins, deps)
    )

    await provider.probe(signal())

    assert.equal(calls[0]!.url, 'http://vllm.internal:8000/v1/models')
    assert.deepEqual(calls[0]!.opts.allowedOrigins, origins)
  })

  test('it sends the configured credential, which is what makes a 401 mean anything', async ({
    assert,
  }) => {
    // The `unauthorized` verdict reaches the operator as an ERROR that says "check the
    // key", and that severity is justified ENTIRELY by this. A probe that dialled
    // anonymously would report 401 against every server that requires a key, including
    // every correctly configured one, and the doctor would send operators to look at a
    // credential that works.
    const { deps, calls } = fakeFetch(() => jsonResponse({ data: [] }))
    await new DeepSeekProvider({ apiKey: 'sk-configured' }, deps).probe(signal())

    const headers = calls[0]!.opts.headers as Record<string, string>
    assert.equal(headers.authorization, 'Bearer sk-configured')
  })

  test('and the same headers the stream sends, not a second hand-written set', async ({
    assert,
  }) => {
    // The probe predicts what a completion will do. It can only do that while it dials
    // on the same terms: one header set, taken from the adapter, so a vendor that adds
    // a required header tomorrow cannot end up with a probe that passes and a stream
    // that 401s.
    const request: AIStreamRequest = { messages: [{ role: 'user', content: 'hi' }], maxTokens: 8 }
    const { deps, calls } = fakeFetch((call) =>
      call.opts.method === 'GET'
        ? jsonResponse({ data: [] })
        : sseResponse('data: {"choices":[{"delta":{"content":"x"}}]}\n\ndata: [DONE]\n\n')
    )
    const provider = new DeepSeekProvider({ apiKey: 'sk-configured' }, deps)

    await provider.probe(signal())
    for await (const _ of provider.stream(request, new AbortController().signal)) void _

    assert.lengthOf(calls, 2)
    assert.deepEqual(calls[0]!.opts.headers, calls[1]!.opts.headers)
  })

  test('and never asks the transport for a hatch', async ({ assert }) => {
    // The same boundary the streaming call is held to: no trustedHost, no
    // allowLoopback. A probe is not a reason to relax the pin.
    const { deps, calls } = fakeFetch(() => jsonResponse({ data: [] }))
    await new DeepSeekProvider({ apiKey: 'k' }, deps).probe(signal())

    assert.isUndefined(calls[0]!.opts.trustedHost)
    assert.isUndefined(calls[0]!.opts.allowLoopback)
    assert.isUndefined(calls[0]!.opts.allowedOrigins)
  })
})
