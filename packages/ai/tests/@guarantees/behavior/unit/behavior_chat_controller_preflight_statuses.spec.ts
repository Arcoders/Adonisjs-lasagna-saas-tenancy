import { test } from '@japa/runner'
import { TenantAccessForbiddenException } from '@adonisjs-lasagna/sol/exceptions'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiRateLimiter, { resolveAiRateLimitPolicies } from '../../../../src/cost/ai_rate_limiter.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { renderAiRefusal } from '../../../../src/runtime/refusal_terminus.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import type { AIProviderContract } from '../../../../src/config/ai_provider_contract.js'
import {
  FakeBreaker,
  FakeQuota,
  codedError,
  fakeTenant,
  makeService,
  testCircuit,
} from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AiGatewayAuditEvent, AiGatewayAuditSink } from '../../../../src/audit/audit_seam.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The pre-flight status map, pinned end to end at the controller: over_budget
 * is 402, rate_limited 429, a reserve-backend outage and an open breaker 503,
 * and NONE of them flush SSE headers (the spine's commit-point contract), so
 * a real status always reaches the client. Request-shape rejections are 400s
 * that never reach reservation.
 *
 * Fatal typed refusals the provider raises before the first byte keep their own
 * pinned status rather than collapsing to a retryable 503: a model outside the
 * per-provider allow-list is 403 (provider_not_allowed), a BYOK-endpoint block
 * from the SSRF pin is 400 (byok_endpoint_blocked). Surfacing either as a 503
 * would invert retryability and let a client retry loop hammer a permanently
 * denied model or endpoint.
 */

const chatBody = { messages: [{ role: 'user', content: 'hola' }] }

function buildController(deps: {
  quota?: FakeQuota
  breaker?: FakeBreaker
  provider?: AIProviderContract
  rateLimiter?: AiRateLimiter
  /** R6: the attribution seam, so a case can read the row a refusal writes. */
  audit?: AiGatewayAuditSink
  /** R6: for the residency case, which needs a second provider and a narrowing posture. */
  config?: Partial<AiConfig>
  /** R6: for the selection case, where `forTenant` is the seam that throws. */
  registryThrows?: AIException
}) {
  const { svc } = makeService(deps.quota ?? new FakeQuota(), deps.breaker ?? new FakeBreaker())
  const registry = new AIProviderRegistry()
  registry.register(deps.provider ?? new MockAIProvider({ name: 'claude', contractVersion: 2 }), {
    activate: true,
  })
  return new AiChatController({
    stream: svc,
    registry,
    idempotency: new AiIdempotencyService({
      store: {
        get: async () => undefined,
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        set: async () => {},
      },
      macKey: deriveAiIdempotencyMacKey('test-app-key'),
    }),
    liveness: new TenantLivenessWatcher(),
    circuit: testCircuit(),
    ...(deps.rateLimiter ? { rateLimiter: deps.rateLimiter } : {}),
    ...(deps.audit ? { audit: deps.audit } : {}),
    config: {
      allowedProviders: ['claude'],
      authorizeAIAccess: () => true,
      ...deps.config,
    } as AiConfig,
  })
}

/** R6: a recorder for the `failed_preflight` rows the terminus writes. */
function auditRecorder(): { sink: AiGatewayAuditSink; events: AiGatewayAuditEvent[] } {
  const events: AiGatewayAuditEvent[] = []
  return { sink: { append: (event) => void events.push(event) }, events }
}

test.group('chat controller pre-flight statuses', () => {
  /**
   * R6 (D13-I6), the first of the two refusals the invariant names, and the one that could not be
   * audited at all before it.
   *
   * `#selectProvider` was one of three seams in `#chat` wrapped by nothing. A residency denial on
   * it left the controller as an exception, so the client got the framework's default body shape
   * and the trail got NO row: a request that was refused for a regulatory reason left no record
   * that it had been. The panel's narrowing holds and is why this case asserts a row rather than a
   * guard event: `residency_gate.ts` already emits `guard.ai_residency_denied`, so what was
   * missing was never visibility, it was the hash-chained audit row and a body shape.
   */
  test('a residency refusal renders a 403 AND writes a failed_preflight row', async ({
    assert,
  }) => {
    const audit = auditRecorder()
    const controller = buildController({
      audit: audit.sink,
      config: { residency: () => ({ allowedProviders: ['deepseek'] }) },
    })
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 403)
    assert.deepEqual(responseFacade.sentBody, { error: 'residency_denied' })
    const preflight = audit.events.filter((event) => event.outcome === 'failed_preflight')
    assert.lengthOf(preflight, 1, 'the row this path never wrote')
    assert.equal(preflight[0]!.reason, 'residency_denied')
    assert.equal(preflight[0]!.tenantId, fakeTenant.id)
  })

  /**
   * R6's second: a refusal from the registry itself, which is the other half of the same seam. It
   * is a different code on a different arm, so a terminus that only covered the residency gate
   * would pass the case above and fail this one.
   */
  test('a provider_unavailable refusal from selection renders and is attributed too', async ({
    assert,
  }) => {
    const audit = auditRecorder()
    const controller = buildController({ audit: audit.sink, config: { allowedProviders: [] } })
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 403)
    assert.deepEqual(responseFacade.sentBody, { error: 'provider_not_allowed' })
    const preflight = audit.events.filter((event) => event.outcome === 'failed_preflight')
    assert.lengthOf(preflight, 1)
    assert.equal(preflight[0]!.reason, 'provider_not_allowed')
  })

  /**
   * R6's COMMIT-POINT BRANCH, which its fix order puts BEFORE the widened catch and calls a
   * strictly worse failure than the hole it fixes.
   *
   * Widening `chat()`'s catch to the whole request is what closes the three unwrapped seams. Done
   * without this branch, a post-commit throw would render `ctx.response.status().send({ error })`
   * on a FLUSHED SSE response, replacing a clean terminal error frame with a broken stream. So
   * `renderAiRefusal` reads the raw response and, past the commit point, writes the attribution,
   * renders nothing and lets the error propagate.
   *
   * The case drives the terminus directly, because reaching a post-commit throw through the whole
   * controller means making the spine throw after its first frame, which is the spine's own
   * contract and a different subject. What is asserted here is the branch: the row is written, the
   * body is not, and the caller still sees the error.
   */
  test('past the commit point the terminus writes the row, renders nothing, and rethrows', async ({
    assert,
  }) => {
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })
    // A stream that has written a frame: headers sent, response not ended.
    ctx.response.response.flushHeaders()
    ctx.response.response.write('event: token\ndata: hi\n\n')
    const rows: string[] = []
    const refusal = new AIException('provider_unavailable', 'the provider died mid-stream')

    let thrown: unknown
    try {
      await renderAiRefusal(ctx, refusal, () => void rows.push('row'))
    } catch (error) {
      thrown = error
    }

    assert.deepEqual(rows, ['row'], 'the attribution still runs past the commit point')
    assert.isUndefined(responseFacade.sentStatus, 'and a JSON body on a flushed stream does not')
    assert.equal(responseFacade.sends, 0)
    assert.strictEqual(thrown, refusal, 'the error propagates rather than being swallowed')
  })

  test('before the commit point it renders, which is the other half of that branch', async ({
    assert,
  }) => {
    const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })
    const rows: string[] = []

    await renderAiRefusal(
      ctx,
      new AIException('over_budget', 'the tenant is at its limit'),
      () => void rows.push('row')
    )

    assert.deepEqual(rows, ['row'])
    assert.equal(responseFacade.sentStatus, 402)
    assert.deepEqual(responseFacade.sentBody, { error: 'over_budget' })
  })

  test('over budget answers 402 with headers unsent', async ({ assert }) => {
    const quota = new FakeQuota()
    quota.reserveError = codedError('E_TENANT_QUOTA_EXCEEDED')
    const controller = buildController({ quota })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 402)
    assert.deepEqual(responseFacade.sentBody, { error: 'over_budget' })
    assert.isFalse(res.flushed, 'a pre-flight failure must leave headers unsent')
  })

  test('a reserve-backend outage answers 503 (fail-closed cost rail)', async ({ assert }) => {
    const quota = new FakeQuota()
    quota.reserveError = codedError('E_DEPENDENCY_UNAVAILABLE')
    const controller = buildController({ quota })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'rate_limit_unavailable' })
    assert.isFalse(res.flushed)
  })

  test('an open TENANT breaker answers 503 and names the tenant, not the provider', async ({
    assert,
  }) => {
    const breaker = new FakeBreaker()
    breaker.open = true
    const controller = buildController({ breaker })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    // C5 (D2-I6). It said `provider_unavailable`, and the title of this case said
    // "provider outage is a dependency outage" as if the two were the same thing. This
    // breaker is sol's, over the TENANT's plane: the vendor is fine. An operator chasing
    // the 503 spike opened the vendor's status page, found it green, and had nothing left
    // to look at. The status does not move, because what a client does about either is
    // identical; the code moves, because what an operator does is not.
    assert.deepEqual(responseFacade.sentBody, { error: 'tenant_circuit_open' })
    assert.isFalse(res.flushed)
  })

  test('a provider 429 before the first byte answers 429', async ({ assert }) => {
    const rateLimited: AIProviderContract = {
      name: 'claude',
      contractVersion: 2,
      capabilities: { streaming: true },
      async verifyConfig() {},

      async *stream(): AsyncIterable<never> {
        throw new AIException('rate_limited', 'claude returned HTTP 429')
      },
    }
    const controller = buildController({ provider: rateLimited })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 429)
    assert.deepEqual(responseFacade.sentBody, { error: 'rate_limited' })
    assert.isFalse(res.flushed)
  })

  test('a model outside the allow-list answers 403, not a retryable 503', async ({ assert }) => {
    const notAllowed: AIProviderContract = {
      name: 'claude',
      contractVersion: 2,
      capabilities: { streaming: true },
      async verifyConfig() {},

      async *stream(): AsyncIterable<never> {
        throw new AIException(
          'provider_not_allowed',
          'Refusing to stream: model "gpt-9" is not allow-listed for claude'
        )
      },
    }
    const controller = buildController({ provider: notAllowed })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 403)
    assert.deepEqual(responseFacade.sentBody, { error: 'provider_not_allowed' })
    assert.isFalse(res.flushed, 'a fatal refusal is a pre-flight failure: headers unsent')
  })

  test('a BYOK endpoint block answers 400, not a retryable 503', async ({ assert }) => {
    const blocked: AIProviderContract = {
      name: 'claude',
      contractVersion: 2,
      capabilities: { streaming: true },
      async verifyConfig() {},

      async *stream(): AsyncIterable<never> {
        throw new AIException('byok_endpoint_blocked', 'claude endpoint blocked')
      },
    }
    const controller = buildController({ provider: blocked })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'byok_endpoint_blocked' })
    assert.isFalse(res.flushed)
  })

  test('a per-key rate-limit trip answers 429 before any reservation', async ({ assert }) => {
    const quota = new FakeQuota()
    quota.reserveError = new Error('reserve must not run when rate-limited')
    const rateLimiter = new AiRateLimiter({
      consume: async () => ({ count: 99 }),
      policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 1, windowSeconds: 60 } }),
    })
    const provider = new MockAIProvider({ name: 'claude', contractVersion: 2 })
    const controller = buildController({ quota, rateLimiter, provider })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    // The refusal is a HANDLED pre-flight 429 `{ error: 'rate_limited' }` (like the
    // reserve/retrieval refusals), never an uncaught throw, and never streams.
    assert.equal(responseFacade.sentStatus, 429)
    assert.deepEqual(responseFacade.sentBody, { error: 'rate_limited' })
    assert.isFalse(res.flushed)
    assert.lengthOf(provider.calls, 0, 'the provider is never called when rate-limited')
  })

  test('a malformed body is a 400 invalid_request that never reaches reservation', async ({
    assert,
  }) => {
    const quota = new FakeQuota()
    quota.reserveError = new Error('reserve must not be called')
    const controller = buildController({ quota })

    for (const body of [
      undefined,
      {},
      { messages: [] },
      { messages: [{ role: 'wizard', content: 'x' }] },
      { messages: [{ role: 'user', content: '' }] },
      { messages: [{ role: 'user', content: 'x' }], maxTokens: -1 },
      { messages: [{ role: 'user', content: 'x' }], model: '' },
      { messages: [{ role: 'user', content: 'x' }], sessionId: '' },
    ]) {
      const { ctx, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body })
      await controller.chat(ctx)
      // R6 (D13-I6). REWRITTEN, AND THE ESCAPE IS THE THING THAT CHANGED. These eight bodies used
      // to leave the controller as an `AIException` for the framework's default handler to render,
      // because `parseChatBody` ran outside every `try` in this file. `/ai/chat` renders its own
      // refusals now, in the body shape every other endpoint already sends, and the status is
      // unchanged because `AIException` was carrying `STATUS_BY_CODE` into the framework renderer
      // anyway. Open decision 4 of `17-chat-retrieval.md` takes this as a behavioural break.
      assert.equal(responseFacade.sentStatus, 400, `should refuse: ${JSON.stringify(body)}`)
      assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    }
  })

  test('an over-long prompt is a 400 and the response carries no content at all', async ({
    assert,
  }) => {
    const controller = buildController({})
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'x'.repeat(33_000) }] },
    })

    await controller.chat(ctx)

    // R6. REWRITTEN, AND ONE HALF OF IT IS STRONGER WHILE THE OTHER IS GONE.
    //
    // It used to assert that the thrown message NAMED the bound (`maxPromptChars (32000)`) and did
    // not echo the prompt. The message no longer reaches anybody: `/ai/chat` renders
    // `{ error: <code> }` and the exception does not escape, which is what the other three
    // operations have done since the gate chain landed. So the leak half is now a property of the
    // body shape rather than of one message, which is strictly stronger: there is no sentence in
    // the response to leak through.
    //
    // THE COST IS REAL AND IS NOT HIDDEN HERE. An operator debugging a 400 used to get the bound
    // in their framework error log and now gets the code, on the audit row's `reason` and nowhere
    // else. That is the gate chain's posture applied to the fourth operation rather than a
    // regression this rail invented, and `refusal_terminus.ts` records it where a reader meets it.
    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.notInclude(JSON.stringify(responseFacade.sentBody), 'xxxx')
  })

  test('no resolvable tenant is a fail-closed 403 (mis-mounted route backstop)', async ({
    assert,
  }) => {
    const controller = buildController({})
    const { ctx } = fakeHttpContext({ tenant: null, body: chatBody })

    let threw: unknown
    try {
      await controller.chat(ctx)
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, TenantAccessForbiddenException)
  })

  test('an access-gate denial propagates as the 403 exception', async ({ assert }) => {
    const { svc } = makeService()
    const registry = new AIProviderRegistry()
    registry.register(new MockAIProvider({ name: 'claude', contractVersion: 2 }), {
      activate: true,
    })
    const controller = new AiChatController({
      stream: svc,
      registry,
      idempotency: new AiIdempotencyService({
        store: {
          get: async () => undefined,
          getShared: noSharedTier,
          setShared: noSharedWrite,
          hasSharedTier: claimsSharedTier,
          set: async () => {},
        },
        macKey: deriveAiIdempotencyMacKey('test-app-key'),
      }),
      liveness: new TenantLivenessWatcher(),
      circuit: testCircuit(),
      config: { allowedProviders: ['claude'], authorizeAIAccess: () => false } as AiConfig,
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    let threw: unknown
    try {
      await controller.chat(ctx)
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, TenantAccessForbiddenException)
  })
})
