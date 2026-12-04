import { test } from '@japa/runner'
import { SafeFetchError } from '@adonisjs-lasagna/sol/egress'
import ClaudeProvider from '../../../../src/egress/providers/claude_provider.js'
import { DeepSeekProvider } from '../../../../src/egress/providers/openai_compatible_provider.js'
import OpenAICompatibleEmbeddingProvider from '../../../../src/egress/providers/openai_compatible_embedding_provider.js'
import { aiProviderDeps } from '../../../../src/egress/providers/base_provider.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { fakeFetch, jsonResponse, sseResponse } from '../../../helpers/fake_fetch.js'
import { collect } from '../../../helpers/sse_source.js'
import type { AIStreamRequest } from '../../../../src/config/ai_provider_contract.js'

const request: AIStreamRequest = { messages: [{ role: 'user', content: 'hi' }], maxTokens: 100 }

async function drain(iter: AsyncIterable<unknown>): Promise<void> {
  for await (const _ of iter) void _
}

test.group('providers: secret handling', () => {
  test('verifyConfig throws config_missing without a key (never a shared/env fallback)', async ({
    assert,
  }) => {
    const provider = new ClaudeProvider({ apiKey: '' })
    await assert.rejects(() => provider.verifyConfig())
    try {
      await provider.verifyConfig()
      assert.fail('expected a throw')
    } catch (err) {
      assert.instanceOf(err, AIException)
      assert.equal((err as AIException).aiCode, 'config_missing')
    }
  })

  test('a canary key never appears in a stream fragment', async ({ assert }) => {
    const canary = 'sk-CANARY-do-not-leak'
    const { deps } = fakeFetch(() =>
      sseResponse(
        'event: content_block_delta\ndata: {"delta":{"text":"ok"}}\n\nevent: message_stop\ndata: {}\n\n'
      )
    )
    const provider = new ClaudeProvider({ apiKey: canary }, deps)
    const fragments = await collect(provider.stream(request, new AbortController().signal))
    for (const f of fragments) assert.notInclude(f.data, canary)
  })
})

test.group('providers: SSRF boundary', () => {
  test('the adapter never passes trustedHost or allowLoopback to the transport', async ({
    assert,
  }) => {
    const { deps, calls } = fakeFetch(() =>
      sseResponse('data: {"choices":[{"delta":{"content":"x"}}]}\n\ndata: [DONE]\n\n')
    )
    await collect(
      new DeepSeekProvider({ apiKey: 'k' }, deps).stream(request, new AbortController().signal)
    )
    assert.isUndefined(calls[0]!.opts.trustedHost)
    assert.isUndefined(calls[0]!.opts.allowLoopback)
    assert.isTrue(calls[0]!.opts.streaming)
    // A deployment that declared nothing must reach the transport with nothing
    // declared. This is the "byte-for-byte as before" claim, asserted rather than
    // promised.
    assert.isUndefined(calls[0]!.opts.allowedOrigins)
  })

  test('a declared self-hosted origin reaches the transport, on chat and on embeddings', async ({
    assert,
  }) => {
    // The line under test is one spread in `HttpAiProvider.post`, and until this
    // spec existed NOTHING observed it: deleting it left 1854 ai tests, 1831 core
    // tests, 60 guards and 12 api goldens green while every self-hosted
    // deployment silently went back to being refused by the pin. An adversarial
    // panel found that by mutation, which is a bad way to find out.
    const origins = ['http://vllm.internal:8000']

    const chat = fakeFetch(() =>
      sseResponse('data: {"choices":[{"delta":{"content":"x"}}]}\n\ndata: [DONE]\n\n')
    )
    await collect(
      new DeepSeekProvider(
        { apiKey: 'k', baseUrl: 'http://vllm.internal:8000/v1' },
        aiProviderDeps(origins, chat.deps)
      ).stream(request, new AbortController().signal)
    )
    assert.deepEqual(chat.calls[0]!.opts.allowedOrigins, origins)

    const embed = fakeFetch(() => jsonResponse({ data: [{ embedding: [0.1, 0.2] }] }))
    await new OpenAICompatibleEmbeddingProvider(
      { name: 'openai-compatible', baseUrl: 'http://vllm.internal:8000/v1' },
      { apiKey: 'k' },
      aiProviderDeps(origins, embed.deps)
    ).embed({ input: ['hi'], model: 'm' }, new AbortController().signal)
    assert.deepEqual(embed.calls[0]!.opts.allowedOrigins, origins)
  })

  test('aiProviderDeps treats an empty declaration as no declaration', async ({ assert }) => {
    // The transport does too. Two places deciding what an empty array means is
    // how they end up deciding differently.
    const { deps, calls } = fakeFetch(() =>
      sseResponse('data: {"choices":[{"delta":{"content":"x"}}]}\n\ndata: [DONE]\n\n')
    )
    await collect(
      new DeepSeekProvider({ apiKey: 'k' }, aiProviderDeps([], deps)).stream(
        request,
        new AbortController().signal
      )
    )
    assert.isUndefined(calls[0]!.opts.allowedOrigins)
  })

  test('a pin rejection of a BYOK endpoint surfaces as byok_endpoint_blocked', async ({
    assert,
  }) => {
    const { deps } = fakeFetch(() => {
      throw new SafeFetchError('url_blocks_private', 'refusing a private target', 'refused')
    })
    const provider = new ClaudeProvider({ apiKey: 'k', baseUrl: 'https://internal.example' }, deps)
    try {
      await drain(provider.stream(request, new AbortController().signal))
      assert.fail('expected a throw')
    } catch (err) {
      assert.instanceOf(err, AIException)
      assert.equal((err as AIException).aiCode, 'byok_endpoint_blocked')
      assert.isFalse((err as AIException).isRetryable())
    }
  })

  test('but a connection the pin ALLOWED and could not complete is an outage', async ({
    assert,
  }) => {
    // `safeFetch` throws SafeFetchError for both, and `retryable` is the field that
    // separates them. Reading the class alone answered a vendor's DNS blip with a
    // fatal 400 naming the operator's own configuration, so a client that respects
    // retryability stopped retrying something that would have cleared by itself.
    for (const code of ['network_error', 'url_dns_failure']) {
      const { deps } = fakeFetch(() => {
        throw new SafeFetchError(code, `safeFetch: ${code}`, 'transient')
      })
      const provider = new ClaudeProvider({ apiKey: 'k' }, deps)
      try {
        await drain(provider.stream(request, new AbortController().signal))
        assert.fail('expected a throw')
      } catch (err) {
        assert.instanceOf(err, AIException)
        assert.equal((err as AIException).aiCode, 'provider_unavailable', code)
        assert.isTrue((err as AIException).isRetryable(), code)
      }
    }
  })

  test('a model outside the per-provider allow-list is rejected', async ({ assert }) => {
    const { deps } = fakeFetch(() => sseResponse('data: [DONE]\n\n'))
    const provider = new DeepSeekProvider({ apiKey: 'k', allowedModels: ['deepseek-chat'] }, deps)
    try {
      await drain(
        provider.stream({ ...request, model: 'deepseek-reasoner' }, new AbortController().signal)
      )
      assert.fail('expected a throw')
    } catch (err) {
      assert.instanceOf(err, AIException)
      assert.equal((err as AIException).aiCode, 'provider_not_allowed')
    }
  })
})
