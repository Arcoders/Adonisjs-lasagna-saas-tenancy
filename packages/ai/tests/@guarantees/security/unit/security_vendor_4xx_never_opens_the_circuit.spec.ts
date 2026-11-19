import { test } from '@japa/runner'
import ClaudeProvider from '../../../../src/egress/providers/claude_provider.js'
import OpenAICompatibleEmbeddingProvider from '../../../../src/egress/providers/openai_compatible_embedding_provider.js'
import { providerHealthCode } from '../../../../src/egress/provider_circuit.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  __resetAiGuardCounters,
  __setAiGuardDispatcherForTests,
  snapshotAiGuardCounters,
} from '../../../../src/guards/ai_guard_audit.js'
import { fakeFetch, jsonResponse } from '../../../helpers/fake_fetch.js'
import { collect } from '../../../helpers/sse_source.js'
import type { AIStreamRequest } from '../../../../src/config/ai_provider_contract.js'

const request: AIStreamRequest = { messages: [{ role: 'user', content: 'hi' }], maxTokens: 100 }

/**
 * W2's witness, and it exists because the mutant SURVIVED.
 *
 * ## What the plant measured
 *
 * Restoring `res.status === 429 ? 'rate_limited' : 'provider_unavailable'` at
 * `base_provider.stream` left the entire AI suite green over 2703 tests. The classifier, the two
 * total records and the single-sourcing scan were all in place and NOTHING drove a vendor 4xx
 * through a provider and looked at what the caller got. That is the shape `05-egress.md` keeps
 * warning about: a control with a spec, where the spec never enters the state the control reads.
 *
 * ## Why a 4xx reaching a health code is worse than it sounds
 *
 * `provider_unavailable` and `rate_limited` are the two PROVIDER-HEALTH codes, and only a health
 * code is recorded on the circuit keyed by the API key's fingerprint, which every tenant on that
 * operator key shares. So a vendor 400 on one tenant's malformed request, or a 401 on a key that
 * was revoked an hour ago, counted toward opening a breaker for everybody, and the client was told
 * 503, which is the status that invites a retry. A retrying client then manufactures exactly the
 * failures that open the circuit. That is the amplifying loop the invariant says cannot be closed
 * additively, because the whole defect is the status the client is given.
 */
test.group('security: a vendor 4xx never opens the circuit', (group) => {
  group.each.setup(() => {
    __resetAiGuardCounters()
    __setAiGuardDispatcherForTests(async () => {})
  })
  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
  })

  test('a 401 on the chat path is invalid_request, and NOT a health code', async ({ assert }) => {
    const { deps } = fakeFetch(() => jsonResponse({ error: 'invalid api key' }, 401))
    const provider = new ClaudeProvider({ apiKey: 'revoked' }, deps)

    let caught: unknown
    try {
      await collect(provider.stream(request, new AbortController().signal))
    } catch (error) {
      caught = error
    }

    assert.instanceOf(caught, AIException)
    const code = (caught as AIException).aiCode
    assert.equal(code, 'invalid_request', 'a rejected credential is not the provider being sick')
    assert.isUndefined(
      providerHealthCode(code),
      'only a health code reaches the breaker every tenant on this key shares'
    )
  })

  test('and the rejection is SIGNALLED, which is the passive detector', async ({ assert }) => {
    const { deps } = fakeFetch(() => jsonResponse({ error: 'forbidden' }, 403))
    try {
      await collect(
        new ClaudeProvider({ apiKey: 'k' }, deps).stream(request, new AbortController().signal)
      )
    } catch {
      // The code is the case above; this one is about the signal.
    }
    assert.include(
      snapshotAiGuardCounters().rejected.map((r) => r.id),
      'guard.ai_provider_credential_rejected',
      'the doctor reports a dead credential when somebody RUNS it; this is what real traffic says'
    )
  })

  test('a 400 is invalid_request too, which is the arm a ternary got wrong', async ({ assert }) => {
    const { deps } = fakeFetch(() => jsonResponse({ error: 'bad request' }, 400))
    let caught: unknown
    try {
      await collect(
        new ClaudeProvider({ apiKey: 'k' }, deps).stream(request, new AbortController().signal)
      )
    } catch (error) {
      caught = error
    }
    assert.equal((caught as AIException).aiCode, 'invalid_request')
    assert.isUndefined(providerHealthCode((caught as AIException).aiCode))
  })

  test('a 429 STAYS a health code, because the provider is telling us the rate', async ({
    assert,
  }) => {
    const { deps } = fakeFetch(() => jsonResponse({ error: 'slow down' }, 429))
    let caught: unknown
    try {
      await collect(
        new ClaudeProvider({ apiKey: 'k' }, deps).stream(request, new AbortController().signal)
      )
    } catch (error) {
      caught = error
    }
    assert.equal((caught as AIException).aiCode, 'rate_limited')
    assert.equal(
      providerHealthCode((caught as AIException).aiCode),
      'rate_limited',
      'the one 4xx that is health information, with a remedy of its own'
    )
  })

  test('a 503 STAYS a health code too, so the breaker still works', async ({ assert }) => {
    // The other half of the rule, and the reason this file is not just a list of 4xx: narrowing
    // the health set until nothing is in it would also pass the cases above.
    const { deps } = fakeFetch(() => jsonResponse({ error: 'upstream down' }, 503))
    let caught: unknown
    try {
      await collect(
        new ClaudeProvider({ apiKey: 'k' }, deps).stream(request, new AbortController().signal)
      )
    } catch (error) {
      caught = error
    }
    assert.equal((caught as AIException).aiCode, 'provider_unavailable')
    assert.equal(providerHealthCode((caught as AIException).aiCode), 'provider_unavailable')
  })

  test('the EMBEDDING path answers the same way, where the two used to diverge', async ({
    assert,
  }) => {
    // The two adapters carried the same expression twice, under a comment saying they must not
    // diverge. They did diverge twice in fact, each time by a kind the kernel added and only one
    // of them learning it, so this case drives the other adapter rather than trusting the comment.
    const { deps } = fakeFetch(() => jsonResponse({ error: 'invalid api key' }, 401))
    const provider = new OpenAICompatibleEmbeddingProvider(
      { name: 'openai', baseUrl: 'https://api.example.com/v1' },
      { apiKey: 'revoked' },
      deps
    )
    let caught: unknown
    try {
      await provider.embed(
        { input: ['hi'], model: 'text-embedding-3-small' },
        new AbortController().signal
      )
    } catch (error) {
      caught = error
    }
    assert.equal((caught as AIException).aiCode, 'invalid_request')
    assert.isUndefined(providerHealthCode((caught as AIException).aiCode))
  })
})
