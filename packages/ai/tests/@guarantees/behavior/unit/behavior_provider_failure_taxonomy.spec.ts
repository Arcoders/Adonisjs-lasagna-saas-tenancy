import { test } from '@japa/runner'
import { SafeFetchError, type AbortReason } from '@adonisjs-lasagna/sol/egress'
import { DeepSeekProvider } from '../../../../src/egress/providers/openai_compatible_provider.js'
import { aiProviderDeps } from '../../../../src/egress/providers/base_provider.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { providerHealthCode } from '../../../../src/egress/provider_circuit.js'
import type { AIStreamRequest } from '../../../../src/config/ai_provider_contract.js'

/**
 * What a failed dial is ATTRIBUTED to, which decides whether it counts against the
 * provider's breaker.
 *
 * The breaker is keyed on the API-key fingerprint, so it aggregates every tenant on
 * a shared operator key: enough recorded failures inside the window and it opens for
 * all of them. That makes attribution a correctness question rather than a labelling
 * one, and two of these four dials must never be attributed to the provider at all.
 *
 * The regression this pins was introduced by the repair one round earlier. Before it,
 * every SafeFetchError became `byok_endpoint_blocked`, which is not a health code, so
 * nothing was recorded. Splitting refusal from transient sent everything that was not
 * a refusal to `provider_unavailable`, which IS a health code — so a user pressing
 * stop, a browser navigating away, and a certificate that will never validate all
 * started voting to open a circuit on a provider that was perfectly healthy.
 */

const request: AIStreamRequest = {
  messages: [{ role: 'user', content: 'hello' }],
}

/** Drive `post()` through a fetch that throws the given transport failure. */
async function dialFailingWith(error: unknown): Promise<AIException> {
  const deps = aiProviderDeps(undefined, {
    fetch: async () => {
      throw error
    },
  })
  const provider = new DeepSeekProvider({ apiKey: 'k' }, deps)
  try {
    const stream = provider.stream(request, new AbortController().signal)
    for await (const _ of stream) void _
  } catch (thrown) {
    if (thrown instanceof AIException) return thrown
    throw thrown
  }
  throw new Error('expected the dial to fail')
}

/**
 * THE `retryable` ARGUMENT IS GONE AND THAT IS THE KERNEL'S REPAIR ARRIVING HERE. This fake took
 * the boolean and the kind as two arguments, which is what the class took, so a fixture could
 * construct `{ retryable: true, kind: 'refused' }` and assert on a failure that cannot happen. The
 * kernel derives the boolean from the kind now, so there is one argument and the fixtures say the
 * one thing that was ever theirs to say.
 */
const safeFetchFailure = (code: string, kind: 'refused' | 'transient' | 'tls') =>
  new SafeFetchError(code, `safeFetch: ${code}`, kind)

/**
 * THE ABORTED ARM HAS A DOOR OF ITS OWN NOW, which is the kernel's EGR-04 arriving here.
 *
 * `kind: 'aborted'` cannot be constructed without saying WHO cut the request short: the
 * kernel's constructor has two overloads and the one that takes `'aborted'` requires an
 * `abortReason`. Three facts used to arrive as one word, and on this surface they are three
 * different incidents: a person pressing stop, sol's own `timeoutMs` being too tight for this
 * destination, and a browser navigating away mid-stream. None of them is the provider failing,
 * which is what this group is about, so the fixtures say which one they mean.
 */
const safeFetchAbort = (code: string, abortReason: AbortReason) =>
  new SafeFetchError(code, `safeFetch: ${code}`, 'aborted', { abortReason })

test.group('a failed dial is attributed to the thing that actually failed', () => {
  test('the pin refusing is a fatal config fault, and not the provider being sick', async ({
    assert,
  }) => {
    const failure = await dialFailingWith(safeFetchFailure('url_blocks_private', 'refused'))

    assert.equal(failure.aiCode, 'byok_endpoint_blocked')
    assert.isFalse(failure.isRetryable())
    assert.isUndefined(
      providerHealthCode(failure.aiCode),
      'our own allow-list refusing is not evidence about the provider'
    )
  })

  test('a rejected TLS handshake names the certificate and never retries', async ({ assert }) => {
    // The box answered. Reporting this as an outage told the operator to restart a
    // model server that was running, and told the client to retry a handshake that
    // cannot succeed until somebody changes a certificate.
    const failure = await dialFailingWith(safeFetchFailure('tls_error', 'tls'))

    assert.equal(failure.aiCode, 'byok_endpoint_untrusted')
    assert.isFalse(failure.isRetryable(), 'a certificate is not fixed by asking again')
    assert.isUndefined(
      providerHealthCode(failure.aiCode),
      'a certificate this host does not trust says nothing about the provider'
    )
  })

  test('a caller hang-up does not vote to open the circuit', async ({ assert }) => {
    // THE regression. This is an ordinary "stop" click, which is `caller-signal` now that the
    // kernel makes the fixture name its source: the caller's own signal fired, nobody failed.
    const failure = await dialFailingWith(safeFetchAbort('request_aborted', 'caller-signal'))

    assert.equal(failure.aiCode, 'request_aborted')
    assert.isUndefined(
      providerHealthCode(failure.aiCode),
      'nobody failed, so nothing may be recorded against a shared-key circuit'
    )
  })

  test('ANTI-INERT: a real outage still IS recorded against the provider', async ({ assert }) => {
    // Without this the three assertions above would all pass on a breaker that had
    // stopped recording anything at all, which is the same bug pointing the other way.
    const failure = await dialFailingWith(safeFetchFailure('network_error', 'transient'))

    assert.equal(failure.aiCode, 'provider_unavailable')
    assert.isTrue(failure.isRetryable())
    assert.equal(
      providerHealthCode(failure.aiCode),
      'provider_unavailable',
      'a box that did not answer is exactly what the breaker is for'
    )
  })

  test('the four dials do not collapse into each other', async ({ assert }) => {
    // Stated as a set so that any future arm quietly reusing a neighbour's code is a
    // failure here, rather than something noticed the next time a circuit opens.
    const codes = await Promise.all([
      dialFailingWith(safeFetchFailure('url_blocks_private', 'refused')),
      dialFailingWith(safeFetchFailure('tls_error', 'tls')),
      dialFailingWith(safeFetchAbort('request_aborted', 'client-disconnect')),
      dialFailingWith(safeFetchFailure('network_error', 'transient')),
    ]).then((failures) => failures.map((f) => f.aiCode))

    assert.equal(new Set(codes).size, 4, `four kinds must give four codes, got ${codes.join(', ')}`)
    assert.lengthOf(
      codes.filter((code) => providerHealthCode(code) !== undefined),
      1,
      'exactly one of the four is the provider being sick'
    )
  })

  test('an error that is not a SafeFetchError is left alone', async ({ assert }) => {
    // The catch-all must stay a narrowing. Swallowing an unrelated bug into a
    // provider verdict is how a real defect gets reported as a vendor outage.
    const boom = new Error('a bug in our own serializer')
    const deps = aiProviderDeps(undefined, {
      fetch: async () => {
        throw boom
      },
    })
    const provider = new DeepSeekProvider({ apiKey: 'k' }, deps)

    const thrown = await (async () => {
      try {
        for await (const _ of provider.stream(request, new AbortController().signal)) void _
      } catch (error) {
        return error
      }
      return undefined
    })()

    assert.strictEqual(thrown, boom, 'it must be rethrown untouched, not relabelled')
  })
})
