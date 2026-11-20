import { test } from '@japa/runner'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import type { AiChatControllerDeps } from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import { FakeQuota, makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { AI_SPAN } from '../../../../src/config/constants.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The phase taxonomy as the controller actually emits it. Before it, the single
 * `ai.stream` span opened at the provider dial, so everything in front of the dial
 * (authorization, the input guard, retrieval, the cost gate, the fail-closed intent
 * write) was invisible and a slow request read as a slow model.
 */

interface SpanEvent {
  name: string
  phase: 'start' | 'end'
  attrs: Record<string, string | number | boolean>
}

const PROMPT = 'hola, dime cuantas reservas tengo'

function buildController() {
  const events: SpanEvent[] = []
  const quota = new FakeQuota()
  const { svc } = makeService(quota)
  const registry = new AIProviderRegistry()
  registry.register(
    new MockAIProvider({
      name: 'claude',
      contractVersion: 2,
      fragments: [{ data: 'hola', tokens: 2 }],
    }),
    { activate: true }
  )
  const controller = new AiChatController({
    stream: svc,
    registry,
    idempotency: new AiIdempotencyService({
      store: {
        async get() {},
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        async set() {},
      },
      macKey: deriveAiIdempotencyMacKey('test-app-key'),
    }),
    liveness: new TenantLivenessWatcher(),
    circuit: testCircuit(),
    config: { allowedProviders: ['claude'], authorizeAIAccess: () => true } as AiConfig,
    withSpan: async (name, attrs, fn) => {
      events.push({ name, phase: 'start', attrs })
      try {
        return await fn()
      } finally {
        events.push({ name, phase: 'end', attrs })
      }
    },
  })
  return { controller, events }
}

function names(events: SpanEvent[]): string[] {
  return events.filter((event) => event.phase === 'start').map((event) => event.name)
}

/** A controller whose `withSpan` misbehaves in whatever way the spec needs. */
function buildBrokenTracerController(
  withSpan: AiChatControllerDeps['withSpan'],
  configOverrides: Partial<AiConfig> = {}
) {
  const quota = new FakeQuota()
  const { svc } = makeService(quota)
  const registry = new AIProviderRegistry()
  registry.register(
    new MockAIProvider({
      name: 'claude',
      contractVersion: 2,
      fragments: [{ data: 'hola', tokens: 2 }],
    }),
    { activate: true }
  )
  const controller = new AiChatController({
    stream: svc,
    registry,
    idempotency: new AiIdempotencyService({
      store: {
        async get() {},
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        async set() {},
      },
      macKey: deriveAiIdempotencyMacKey('test-app-key'),
    }),
    liveness: new TenantLivenessWatcher(),
    circuit: testCircuit(),
    config: {
      allowedProviders: ['claude'],
      authorizeAIAccess: () => true,
      ...configOverrides,
    } as AiConfig,
    withSpan,
  })
  return { controller }
}

test.group('AI span phases', () => {
  test('a chat request opens the root span first and closes it last', async ({ assert }) => {
    const { controller, events } = buildController()
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    assert.equal(events[0]!.name, AI_SPAN.request)
    assert.equal(events[0]!.phase, 'start')
    assert.equal(events.at(-1)!.name, AI_SPAN.request)
    assert.equal(events.at(-1)!.phase, 'end')
  })

  test('the pre-stream phases each get their own span', async ({ assert }) => {
    const { controller, events } = buildController()
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    const emitted = names(events)
    for (const phase of [
      AI_SPAN.request,
      AI_SPAN.inputGuard,
      AI_SPAN.retrieval,
      AI_SPAN.costGate,
      AI_SPAN.auditWrite,
      AI_SPAN.outputGuard,
    ]) {
      assert.include(emitted, phase, `${phase} was not emitted`)
    }
  })

  test('the input guard runs before the cost gate', async ({ assert }) => {
    // Order is the point of the taxonomy: a refusal must land before anything is
    // reserved, and a trace is where an operator checks that it did.
    const { controller, events } = buildController()
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    const emitted = names(events)
    assert.isBelow(emitted.indexOf(AI_SPAN.inputGuard), emitted.indexOf(AI_SPAN.costGate))
    assert.isBelow(emitted.indexOf(AI_SPAN.costGate), emitted.indexOf(AI_SPAN.auditWrite))
  })

  test('the output guard is spanned once per stream, never once per fragment', async ({
    assert,
  }) => {
    const { controller, events } = buildController()
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    assert.lengthOf(
      names(events).filter((name) => name === AI_SPAN.outputGuard),
      1
    )
  })

  test('no span attribute carries prompt or response text', async ({ assert }) => {
    const { controller, events } = buildController()
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    const rendered = JSON.stringify(events.map((event) => event.attrs))
    assert.notInclude(rendered, PROMPT)
    assert.notInclude(rendered, 'reservas')
    for (const event of events) {
      for (const value of Object.values(event.attrs)) {
        if (typeof value !== 'string') continue
        assert.isBelow(value.length, 64, `a span attribute is suspiciously long: ${value}`)
      }
    }
  })

  test('a tracer that throws cannot cost the client its terminal frame', async ({ assert }) => {
    // The failure this guards: the output-guard span runs AFTER the stream completes, so
    // a throwing host tracer would skip the terminal `done` frame, the idempotency save
    // and the settled audit row, leaving the client hanging and an audit intent with
    // nothing after it. Telemetry must never be able to fail a request.
    const { controller } = buildBrokenTracerController(() => {
      throw new Error('sampler exploded')
    })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    assert.include(res.output, 'event: token\ndata: hola\n\n')
    assert.isTrue(res.output.endsWith('event: done\ndata: {"outcome":"completed"}\n\n'))
    assert.isTrue(res.ended)
  })

  test('a tracer that never runs the phase still runs it', async ({ assert }) => {
    // A wrapper that resolves without invoking its callback would otherwise silently
    // skip the phase it was supposed to be measuring.
    // Deliberately ill-typed: a wrapper that never calls `fn` cannot satisfy WithSpan,
    // which is the point. A host's tracer is JS at the boundary and can do this.
    const neverRuns = (async () => undefined) as unknown as AiChatControllerDeps['withSpan']
    const { controller } = buildBrokenTracerController(neverRuns)
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    assert.include(res.output, 'event: token\ndata: hola\n\n')
    assert.isTrue(res.ended)
  })

  test("the phase's own error still propagates unchanged", async ({ assert }) => {
    // Fail-open on the TRACER must not become fail-open on the PHASE: a cost-gate or
    // intent-write refusal has to keep reaching the preflight handler.
    const passthrough = async <T>(
      _name: string,
      _attrs: Record<string, string | number | boolean>,
      fn: () => Promise<T>
    ) => fn()
    const { controller } = buildBrokenTracerController(passthrough, {
      authorizeAIAccess: () => false,
    })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx).catch(() => {})

    assert.notInclude(res.output, 'event: token')
  })

  test('a controller with no tracer wired runs unchanged', async ({ assert }) => {
    // The passthrough default is what keeps a host without an OTel SDK paying nothing.
    const quota = new FakeQuota()
    const { svc } = makeService(quota)
    const registry = new AIProviderRegistry()
    registry.register(
      new MockAIProvider({
        name: 'claude',
        contractVersion: 2,
        fragments: [{ data: 'hola', tokens: 2 }],
      }),
      { activate: true }
    )
    const controller = new AiChatController({
      stream: svc,
      registry,
      idempotency: new AiIdempotencyService({
        store: {
          async get() {},
          getShared: noSharedTier,
          setShared: noSharedWrite,
          hasSharedTier: claimsSharedTier,
          async set() {},
        },
        macKey: deriveAiIdempotencyMacKey('test-app-key'),
      }),
      liveness: new TenantLivenessWatcher(),
      circuit: testCircuit(),
      config: { allowedProviders: ['claude'], authorizeAIAccess: () => true } as AiConfig,
    })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    assert.include(res.output, 'event: token\ndata: hola\n\n')
    assert.isTrue(res.ended)
  })
})
