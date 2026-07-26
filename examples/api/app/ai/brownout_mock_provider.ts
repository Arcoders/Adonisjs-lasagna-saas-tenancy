import { MockAIProvider } from '@adonisjs-lasagna/ai/testing'
import type { MockAIProviderOptions } from '@adonisjs-lasagna/ai/testing'
import type { AIStreamRequest, StreamFragment } from '@adonisjs-lasagna/ai'

/**
 * The magic prompt that makes this provider fail. Anything else streams normally.
 */
export const BROWNOUT_MARKER = '__demo_provider_brownout__'

/**
 * The demo chat provider: the offline mock, plus a way to make it fail on request.
 *
 * The provider-health breaker can only be proven end to end if something can actually
 * make the provider unhealthy, and the demo deliberately has no network to unplug. A
 * header would not reach here (a provider only ever sees the request it is given), so the
 * trigger is the prompt itself: a message containing {@link BROWNOUT_MARKER} fails the
 * same way a real vendor 503 does, which is what the e2e drives the circuit with.
 *
 * It is a demo affordance, not a library feature. Nothing in `packages/ai` knows the
 * marker exists, and a request that does not contain it behaves byte for byte as before.
 */
export default class BrownoutMockAIProvider extends MockAIProvider {
  constructor(options: MockAIProviderOptions = {}) {
    super(options)
  }

  override async *stream(
    request: AIStreamRequest,
    signal: AbortSignal
  ): AsyncIterable<StreamFragment> {
    const asked = request.messages.map((message) => String(message.content ?? '')).join('\n')
    if (asked.includes(BROWNOUT_MARKER)) {
      // Thrown before the first byte, which is the shape a real adapter produces for a
      // non-2xx head. The gateway classifies an untyped pre-first-byte throw as a
      // provider outage, so this reaches the breaker exactly as a live 503 would.
      throw new Error('mock provider returned HTTP 503')
    }
    yield* super.stream(request, signal)
  }
}
