import { test } from '@japa/runner'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  type AiIdempotencyStore,
} from '../../../../src/async/idempotency.js'
import type RetrievalService from '../../../../src/retrieval/retrieval_service.js'
import type { QueryEmbedding } from '../../../../src/retrieval/retrieval_service.js'
import type { AiGatewayAuditEvent, AiGatewayAuditSink } from '../../../../src/audit/audit_seam.js'
import { FakeQuota, makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import {
  AI_SEMANTIC_CACHE_MISS_METRIC,
  AI_SEMANTIC_CACHE_NEAR_HIT_METRIC,
} from '../../../../src/config/constants.js'
import type { AIProviderContract } from '../../../../src/config/ai_provider_contract.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The similarity tier, driven end to end through the controller.
 *
 * Every other spec for this feature tests a piece: the geometry, the ring, the config
 * refusals, the bounds. All of them stay green if the tier is never CALLED, which is the
 * shape of dead guard this repo keeps finding — a mechanism that is correct, tested, and
 * wired to nothing. So this one asserts the wiring itself, in the only terms that
 * matter: a second person asks the same thing in different words and the PROVIDER IS
 * NOT DIALED.
 *
 * The other half of the same argument is here too. A cache that answers everything is
 * not a cache, so the negative case drives an unrelated question through the same
 * controller and asserts the provider WAS dialed. A spec with only the positive half
 * passes against a tier that returns the first entry it finds.
 */

const APP_KEY = 'test-app-key'

/** A provider that records how many times it was actually asked to produce an answer. */
function countingProvider(): { provider: AIProviderContract; calls: { n: number } } {
  const calls = { n: 0 }
  const provider: AIProviderContract = {
    name: 'claude',
    contractVersion: 2,
    capabilities: { streaming: true },
    async verifyConfig() {},
    async *stream() {
      calls.n += 1
      yield { data: 'the answer', tokens: 1 }
    },
  }
  return { provider, calls }
}

/**
 * An embedding double whose vectors are CHOSEN, so the distances in these cases are
 * facts rather than a property of whatever model a CI box would have reached.
 *
 * Anything mentioning a password embeds along one axis; anything else along another,
 * orthogonal one. That makes "near" and "unrelated" exact.
 */
function fakeRetrieval(): { service: RetrievalService; embeds: { n: number } } {
  const embeds = { n: 0 }
  const service = {
    providerFingerprint: 'fp',
    async embedQuery(_tenant: unknown, request: { query: string }): Promise<QueryEmbedding> {
      embeds.n += 1
      const password = /password/i.test(request.query)
      // A small tilt on the second axis so two password questions are near but not
      // identical: identical vectors would also pass with the ceiling ignored.
      const tilt = request.query.length / 5000
      return {
        vector: password ? [1, tilt] : [0, 1],
        model: 'text-embed',
        tokens: 2,
      }
    },
  } as unknown as RetrievalService
  return { service, embeds }
}

function build(config: Partial<AiConfig> = {}) {
  const { svc } = makeService(new FakeQuota())
  const { provider, calls } = countingProvider()
  const registry = new AIProviderRegistry()
  registry.register(provider, { activate: true })

  const map = new Map<string, string>()
  const store: AiIdempotencyStore = {
    async get(tenantId, key) {
      return map.get(`${tenantId}:${key}`)
    },
    getShared: noSharedTier,
    setShared: noSharedWrite,
    hasSharedTier: claimsSharedTier,
    async set(tenantId, key, value) {
      map.set(`${tenantId}:${key}`, value)
    },
  }
  const audited: AiGatewayAuditEvent[] = []
  const sink: AiGatewayAuditSink = { append: (event) => void audited.push(event) }
  const metrics: { name: string; value: number }[] = []
  const { service: retrieval, embeds } = fakeRetrieval()

  const controller = new AiChatController({
    stream: svc,
    registry,
    idempotency: new AiIdempotencyService({ store, macKey: deriveAiIdempotencyMacKey(APP_KEY) }),
    liveness: new TenantLivenessWatcher(),
    circuit: testCircuit(),
    retrieval,
    audit: sink,
    emitMetric: (_tenantId, name, value) => void metrics.push({ name, value }),
    config: {
      allowedProviders: ['claude'],
      authorizeAIAccess: () => true,
      resolvePrincipal: () => 'user-1',
      semanticCache: { enabled: true, maxDistance: 0.2 },
      ...config,
    } as AiConfig,
  })
  return { controller, calls, audited, metrics, embeds }
}

async function ask(controller: AiChatController, content: string) {
  const { ctx } = fakeHttpContext({
    tenant: fakeTenant,
    body: { messages: [{ role: 'user', content }] },
  })
  await controller.chat(ctx)
  return ctx
}

test.group('behavior | the similarity tier is wired into the chat sequence', () => {
  test('a second person asking the same thing differently is not billed a provider call', async ({
    assert,
  }) => {
    const { controller, calls, audited, metrics } = build()

    await ask(controller, 'how do I reset my password')
    assert.equal(calls.n, 1, 'the first ask has nothing to be served from')

    await ask(controller, 'what is the way to reset my password again')
    assert.equal(
      calls.n,
      1,
      'the second ask was answered from the first one, so the provider was never dialed'
    )

    assert.include(
      audited.map((event) => event.outcome),
      'near_replay',
      'and the disclosure is on the record under its own outcome'
    )
    assert.include(
      metrics.map((metric) => metric.name),
      AI_SEMANTIC_CACHE_NEAR_HIT_METRIC
    )
  })

  test('one eligible request increments exactly one series of the family', async ({ assert }) => {
    // `ai_semantic_cache_total` promises its three outcomes PARTITION the eligible
    // requests, which is what makes its sum the population and each ratio a real rate.
    // The first build of this tier broke that promise quietly: the exact tier reported
    // its miss, then the similarity tier reported a near hit, and one request landed on
    // two series. That is the double count the metric module's own docblock forbids with
    // a worked example, and nothing would have shown it except a number that was wrong.
    const { controller, metrics } = build()
    const cacheSeries = () =>
      metrics.filter((metric) => metric.name.startsWith('ai_semantic_cache_')).length

    await ask(controller, 'how do I reset my password')
    assert.equal(cacheSeries(), 1, 'the first ask: one miss and nothing else')

    await ask(controller, 'what is the way to reset my password again')
    assert.equal(cacheSeries(), 2, 'the second: one near hit, NOT a miss as well')

    await ask(controller, 'summarise the quarterly revenue report')
    assert.equal(cacheSeries(), 3, 'and an unrelated ask is one miss')

    await ask(controller, 'how do I reset my password')
    assert.equal(cacheSeries(), 4, 'an exact repeat is one hit')
  })

  test('an unrelated question still reaches the provider', async ({ assert }) => {
    // The half that keeps the case above honest. Without it, a tier that served the
    // first entry it found to everything would pass.
    const { controller, calls, audited } = build()

    await ask(controller, 'how do I reset my password')
    await ask(controller, 'summarise the quarterly revenue report')

    assert.equal(calls.n, 2, 'a different question is a different question')
    assert.notInclude(
      audited.map((event) => event.outcome),
      'near_replay'
    )
  })

  test('the ceiling is the host figure, not a constant in this package', async ({ assert }) => {
    // The same two asks, under a ceiling tight enough to exclude them. A tier that
    // ignored `maxDistance` would answer the second from the first here too.
    const { controller, calls } = build({
      semanticCache: { enabled: true, maxDistance: 0.000_001 },
    })

    await ask(controller, 'how do I reset my password')
    await ask(controller, 'what is the way to reset my password again')

    assert.equal(calls.n, 2, 'inside a tighter ceiling these are two questions')
  })

  test('without a declared distance the tier does not run at all', async ({ assert }) => {
    // The exact tier still works; what must not happen is an embed. A deployment that
    // never asked for similarity must not start paying for one per cache miss.
    const { controller, calls, embeds, metrics } = build({
      semanticCache: { enabled: true },
    })

    await ask(controller, 'how do I reset my password')
    await ask(controller, 'what is the way to reset my password again')

    assert.equal(calls.n, 2)
    assert.equal(embeds.n, 0, 'no ceiling, no embed, no cost')
    assert.include(
      metrics.map((metric) => metric.name),
      AI_SEMANTIC_CACHE_MISS_METRIC,
      'and the exact tier still counts its misses'
    )
  })

  /**
   * R3 (D13-I3). The `off` arm of the plan, which is the half that keeps the DENOMINATOR honest
   * rather than the numerator.
   *
   * A request that was never eligible is not in the population the three series partition, so it
   * must increment none of them. The shipped code held that incidentally, through
   * `sharedScope !== null` guarding one site and `#nearReplay` never being reached on the other;
   * `reportSemanticCacheOutcome` holds it by reading the plan, and returns on `off` before it
   * touches the emit seam. Without this case the plan could carry an outcome for an ineligible
   * request and every ratio in the family would be computed against a population that includes
   * every session-bound chat the deployment serves.
   */
  test('an INELIGIBLE request increments none of the three, because it is not in the denominator', async ({
    assert,
  }) => {
    const { controller, metrics, embeds } = build()
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      // A session disqualifies the request: conversation memory replays prior turns the MAC does
      // not carry and that belong to one caller. `decideSemanticCacheSharing` answers
      // `session_bound`, so the plan is `off`.
      body: {
        messages: [{ role: 'user', content: 'how do I reset my password' }],
        sessionId: 's1',
      },
    })
    await controller.chat(ctx)

    assert.lengthOf(
      metrics.filter((metric) => metric.name.startsWith('ai_semantic_cache_')),
      0,
      'a request that is not eligible is not a miss: counting it would make every ratio in the ' +
        'family a function of how many sessions the deployment runs'
    )
    assert.equal(embeds.n, 0, 'and it pays for no probe embed either')
  })

  test('a deployment with no embeddings wired degrades to the exact tier', async ({ assert }) => {
    // `retrieval` is the only path to a vector, so its absence has to mean "no near
    // hits" rather than a refused chat.
    //
    // THIS IS THE DOUBLE-COUNT CONFIGURATION AND THIS CASE COULD NOT SEE IT. It asserted two
    // answers and no refusal, which was true, and wired no metric sink, so the fact that both
    // tiers reported a miss for the same request went unmeasured. The exact tier reported one
    // because `willTrySimilarity` was false with no retrieval service, and the similarity method
    // reported one on its way out because the CALL SITE never checked that service: it checked
    // four other things, so the method's own docblock calling that arm unreachable was false.
    // B2 moved the call site onto `willTrySimilarity` and this case now counts.
    const misses: number[] = []
    const { svc } = makeService(new FakeQuota())
    const { provider, calls } = countingProvider()
    const registry = new AIProviderRegistry()
    registry.register(provider, { activate: true })
    const map = new Map<string, string>()
    const controller = new AiChatController({
      stream: svc,
      registry,
      idempotency: new AiIdempotencyService({
        store: {
          async get(tenantId, key) {
            return map.get(`${tenantId}:${key}`)
          },
          getShared: noSharedTier,
          setShared: noSharedWrite,
          hasSharedTier: claimsSharedTier,
          async set(tenantId, key, value) {
            map.set(`${tenantId}:${key}`, value)
          },
        },
        macKey: deriveAiIdempotencyMacKey(APP_KEY),
      }),
      liveness: new TenantLivenessWatcher(),
      circuit: testCircuit(),
      config: {
        allowedProviders: ['claude'],
        authorizeAIAccess: () => true,
        resolvePrincipal: () => 'user-1',
        semanticCache: { enabled: true, maxDistance: 0.2 },
      } as AiConfig,
      emitMetric: (_tenantId: string, name: string, value: number) => {
        if (name === AI_SEMANTIC_CACHE_MISS_METRIC) misses.push(value)
      },
    })

    await ask(controller, 'how do I reset my password')
    await ask(controller, 'what is the way to reset my password again')
    assert.equal(calls.n, 2, 'two answers, and neither request was refused')
    assert.deepEqual(
      misses,
      [1, 1],
      'and ONE miss per request: the three series of ai_semantic_cache_total partition the ' +
        'eligible requests, so exactly one of them may be incremented per request, which is the ' +
        'invariant stated where willTrySimilarity is computed'
    )
  })

  test('an identical repeat is the EXACT tier, and is not reported as a near hit', async ({
    assert,
  }) => {
    // The two tiers must stay tellable apart in the audit, because they are different
    // claims: `shared_replay` answered the question that was asked, `near_replay`
    // answered a different one.
    const { controller, calls, audited } = build()

    await ask(controller, 'how do I reset my password')
    await ask(controller, 'how do I reset my password')

    assert.equal(calls.n, 1)
    const outcomes = audited.map((event) => event.outcome)
    assert.include(outcomes, 'shared_replay')
    assert.notInclude(outcomes, 'near_replay')
  })
})
