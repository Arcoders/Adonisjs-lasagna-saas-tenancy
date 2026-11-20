import { test } from '@japa/runner'
import { fakeFetch, jsonResponse } from '../../../helpers/fake_fetch.js'
import { HttpAiProvider } from '../../../../src/egress/providers/base_provider.js'
import type { AIProviderDeps } from '../../../../src/egress/providers/base_provider.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { collect } from '../../../helpers/sse_source.js'
import type { AIProviderConfig, AIProviderName } from '../../../../src/config/define_config.js'
import type {
  AIStreamRequest,
  StreamFragment,
} from '../../../../src/config/ai_provider_contract.js'

/**
 * W7 of `design/ai-rebuild/05-egress.md`: a provider refuses locally rather than dialling with an
 * empty model.
 *
 * `builtinDefaultModel` defaults to the empty string, so a subclass that passes no built-in, on a
 * deployment whose config names no `defaultModel`, for a request that names no model, resolved to
 * `''` and SENT it. What came back was whatever that vendor does with an empty model field,
 * classified as a provider failure, after the request had reached the wire and been charged for.
 *
 * The mirror of this has always refused: `openai_compatible_embedding_provider.ts`'s own
 * `#resolveModel` throws `invalid_request` on exactly this state. The same defect in the same shape
 * one layer over, and only one of the two had the guard.
 *
 * **The second assertion is the one that matters** and the invariant asks for it in those words:
 * `deps.fetch` must not have been called. A refusal that happens after the dial is a refusal that
 * has already spent the request, and nothing in the thrown code would say so.
 *
 * W7 is explicit that this is DETECTION for this package's providers only. `resolveModel` is
 * `protected` and `requestBody` is `protected abstract`, so the population this cannot reach is
 * precisely the host subclass that overrides either, and the real fix for that one is an assertion
 * inside `stream` between `resolveModel` and `post`, which belongs to the wave that brings the
 * conformance harness.
 */

/** The smallest real subclass: no built-in model, which is the shape the defect needs. */
class NoBuiltinProvider extends HttpAiProvider {
  readonly name = 'openai-compatible' as AIProviderName

  constructor(cfg: AIProviderConfig, deps: AIProviderDeps) {
    super(cfg, deps)
  }

  protected endpoint(): string {
    return 'https://api.example.test/v1/chat/completions'
  }

  protected headers(): Record<string, string> {
    return { 'content-type': 'application/json' }
  }

  protected requestBody(request: AIStreamRequest, model: string): unknown {
    return { model, messages: request.messages }
  }

  protected async *parseBody(): AsyncIterable<StreamFragment> {
    yield { data: 'unreachable', tokens: 0 }
  }
}

const request: AIStreamRequest = { messages: [{ role: 'user', content: 'hi' }], maxTokens: 10 }

test.group('security: a provider refuses an empty model instead of dialling with one', () => {
  test('no request model, no config default and no built-in is invalid_request', async ({
    assert,
  }) => {
    const { deps, calls } = fakeFetch(() => jsonResponse({ ok: true }, 200))
    const provider = new NoBuiltinProvider({ apiKey: 'k' }, deps)

    let threw: unknown
    try {
      await collect(provider.stream(request, new AbortController().signal))
    } catch (error) {
      threw = error
    }

    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'invalid_request')
    assert.lengthOf(
      calls,
      0,
      'the refusal is local: an empty model must never reach the wire, because a request that ' +
        'reached it has been paid for'
    )
  })

  test('a model from the request is enough, and a model from config is too', async ({ assert }) => {
    // The anti-inert half. A refusal that fires whatever the configuration says would pass the
    // case above while refusing every real request, and the code is the same one either way.
    const named = fakeFetch(() => jsonResponse({ ok: true }, 200))
    await collect(
      new NoBuiltinProvider({ apiKey: 'k' }, named.deps).stream(
        { ...request, model: 'asked-for' },
        new AbortController().signal
      )
    )
    assert.lengthOf(named.calls, 1)

    const configured = fakeFetch(() => jsonResponse({ ok: true }, 200))
    await collect(
      new NoBuiltinProvider({ apiKey: 'k', defaultModel: 'from-config' }, configured.deps).stream(
        request,
        new AbortController().signal
      )
    )
    assert.lengthOf(configured.calls, 1)
  })
})
