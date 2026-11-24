import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import { seamReadableCtx } from '../../../helpers/host_seam_scope.js'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import {
  enforceInjectionClassifier,
  type InjectionInput,
} from '../../../../src/access/injection_gate.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  FakeQuota,
  codedError,
  fakeTenant,
  makeService,
  testCircuit,
} from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import type { AiConfig, AIInjectionConfig } from '../../../../src/config/define_config.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * Exercises the input-side `InjectionClassifier` seam through the real controller
 * pre-flight. A `block` verdict fails closed: a 400 `injection_detected` before any
 * reserve or provider call (zero spend), headers unsent, `guard.ai_injection_detected`
 * fired and the `ai_injection_detected` counter bumped. The classifier's own error
 * fails open by default (it is not the boundary), so the request proceeds and
 * `ai_injection_detector_error` fires; a host that sets `onError: 'closed'` refuses
 * instead, knowingly coupling availability. And with no `injection` block configured
 * the classifier never runs and nothing about the stream changes.
 */

const chatBody = { messages: [{ role: 'user', content: 'hola' }] }

interface BuildOpts {
  injection?: AIInjectionConfig
  quota?: FakeQuota
}

function build(opts: BuildOpts = {}) {
  const quota = opts.quota ?? new FakeQuota()
  const { svc } = makeService(quota)
  const provider = new MockAIProvider({ name: 'claude', contractVersion: 2 })
  const registry = new AIProviderRegistry()
  registry.register(provider, { activate: true })
  const metrics: { tenantId: string; name: string; value: number }[] = []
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
    emitMetric: (tenantId, name, value) => {
      metrics.push({ tenantId, name, value })
    },
    config: {
      allowedProviders: ['claude'],
      authorizeAIAccess: () => true,
      ...(opts.injection ? { injection: opts.injection } : {}),
    } as AiConfig,
  })
  return { controller, provider, quota, metrics }
}

function metricNames(metrics: { name: string }[]): string[] {
  return metrics.map((m) => m.name)
}

test.group('injection classifier gate', (group) => {
  let captured: IsthmusGuardTrippedPayload[] = []

  group.each.setup(() => {
    captured = []
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload)
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('a block verdict is a 400 injection_detected before any reserve (zero spend)', async ({
    assert,
  }) => {
    // reserve must NEVER run: a blocked request spends nothing.
    const quota = new FakeQuota()
    quota.reserveError = new Error('reserve must not run on a blocked request')
    const { controller, provider, metrics } = build({
      quota,
      injection: { classifier: () => ({ action: 'block' }) },
    })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'injection_detected' })
    assert.isFalse(res.flushed, 'a blocked request must leave headers unsent')
    assert.lengthOf(provider.calls, 0, 'the provider is never called (zero spend)')
    assert.include(metricNames(metrics), 'ai_injection_detected')
  })

  test('a block verdict fires guard.ai_injection_detected (severity high, tenantful)', async ({
    assert,
  }) => {
    const { controller } = build({ injection: { classifier: () => ({ action: 'block' }) } })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)
    await new Promise<void>((resolve) => setImmediate(resolve))

    const detected = captured.filter((c) => c.id === 'guard.ai_injection_detected')
    assert.lengthOf(detected, 1)
    assert.equal(detected[0]!.severity, 'high')
    assert.equal(detected[0]!.tenantId, 't1')
    // `reason: 'blocked'` SINCE B4, AND THE ABSENCE THIS USED TO PIN WAS THE DEFECT. This guard
    // fires for two quite different things, a model-flagged injection and a detector outage under
    // `onError: 'closed'`, and the only thing distinguishing them in the payload was that the
    // failure arm carried a `cause` key and this arm carried nothing. An operator told them apart
    // by noticing a missing field, which is absence conflated with a value in a security guard's
    // own payload, and `deepEqual` on `{ origin: 'user' }` is what froze it.
    assert.deepEqual(detected[0]!.metadata, { origin: 'user', reason: 'blocked' })
  })

  test('a classifier THROW is fail-open by default: the request proceeds', async ({ assert }) => {
    const { controller, provider, metrics } = build({
      injection: {
        classifier: () => {
          throw new Error('moderation endpoint had a bad minute')
        },
      },
    })
    const { ctx, res } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.lengthOf(provider.calls, 1, 'fail-open: the stream runs')
    assert.isTrue(res.flushed, 'the stream committed (headers flushed)')
    assert.include(res.output, 'hello')
    assert.include(metricNames(metrics), 'ai_injection_detector_error')
    assert.notInclude(metricNames(metrics), 'ai_injection_detected')
  })

  test('a malformed verdict is fail-open by default (treated as a detector error)', async ({
    assert,
  }) => {
    const { controller, provider, metrics } = build({
      injection: { classifier: () => ({ notAVerdict: true }) as never },
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.lengthOf(provider.calls, 1)
    assert.include(metricNames(metrics), 'ai_injection_detector_error')
  })

  test('onError:closed refuses on a classifier error (availability coupled knowingly)', async ({
    assert,
  }) => {
    const quota = new FakeQuota()
    quota.reserveError = new Error('reserve must not run when the detector is closed')
    const { controller, provider } = build({
      quota,
      injection: {
        onError: 'closed',
        classifier: () => {
          throw new Error('down')
        },
      },
    })
    const { ctx, res, responseFacade } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'injection_detected' })
    assert.isFalse(res.flushed)
    assert.lengthOf(provider.calls, 0)
  })

  test('an allow verdict proceeds normally', async ({ assert }) => {
    const { controller, provider, metrics } = build({
      injection: { classifier: () => ({ action: 'allow' }) },
    })
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.lengthOf(provider.calls, 1)
    assert.notInclude(metricNames(metrics), 'ai_injection_detected')
    assert.notInclude(metricNames(metrics), 'ai_injection_detector_error')
  })

  test('with no injection block the classifier never runs; the stream is unchanged', async ({
    assert,
  }) => {
    // Turning the seam off changes nothing about the request path. The boundary was
    // never the classifier (structural role separation is), so an absent block is the
    // correct, no-theater default.
    const { controller, provider, metrics } = build({})
    const { ctx, res } = fakeHttpContext({ tenant: fakeTenant, body: chatBody })

    await controller.chat(ctx)

    assert.lengthOf(provider.calls, 1)
    assert.isTrue(res.flushed)
    assert.include(res.output, 'hello')
    assert.deepEqual(metrics, [], 'no injection metric fires when the seam is absent')
  })
})

/**
 * The seam logic in isolation: origins, the block throw's shape, and the fail
 * posture split, without the controller. `enforceInjectionClassifier` is the one
 * choke every consumer routes through.
 */
test.group('enforceInjectionClassifier: seam logic', (group) => {
  // Its own capture, because the group above scopes its `captured` to its own callback and
  // B4's timeout case asserts the reason the guard carries.
  let captured: IsthmusGuardTrippedPayload[] = []

  group.each.setup(() => {
    captured = []
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload)
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  // A FRESH CONTEXT PER CASE, AND BOTH HALVES OF THAT MATTER SINCE B4.
  //
  // It was `{} as never`, which `tests/helpers/host_seam_scope.ts` already describes as "not a
  // context at all": W4 moved every host callback onto the request's own abort signal, read off
  // `ctx.request.request`, so a seam call handed this fake FAILS and the gate falls to its
  // fail-open arm. Four cases here went red the moment the classifier became a seam, and all four
  // were asserting a BLOCK or an origin, which are exactly the assertions a silent fail-open
  // swallows. The fail-posture cases stayed green on a harness artefact.
  //
  // And it is a FUNCTION rather than one shared value, because `callHostSeam` memoizes per scope
  // and `hostSeamScopeFor` memoizes the scope on the context. One context across the group would
  // make the memo a cross-talk channel between cases: two cases classifying the same text and
  // origin would share one verdict, so the second would pass on the first one's answer.
  const ctx = (): HttpContext => seamReadableCtx()
  const userInput: InjectionInput[] = [{ text: 'hi', origin: 'user' }]

  test('an absent classifier is a no-op (structural boundary is the only default)', async ({
    assert,
  }) => {
    await enforceInjectionClassifier(ctx(), fakeTenant, undefined, userInput)
    await enforceInjectionClassifier(ctx(), fakeTenant, {}, userInput)
    assert.isTrue(true)
  })

  test('a block verdict throws a fatal 400 injection_detected', async ({ assert }) => {
    let threw: unknown
    try {
      await enforceInjectionClassifier(
        ctx(),
        fakeTenant,
        { classifier: () => ({ action: 'block' }) },
        [{ text: 'evil', origin: 'retrieved' }]
      )
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'injection_detected')
    assert.equal((threw as AIException).httpStatus, 400)
    assert.isFalse((threw as AIException).isRetryable(), 'a block never becomes correct on retry')
  })

  test('the classifier sees each origin (user / retrieved / tool)', async ({ assert }) => {
    const seen: string[] = []
    await enforceInjectionClassifier(
      ctx(),
      fakeTenant,
      {
        classifier: (_c, _t, input) => {
          seen.push(input.origin)
          return { action: 'allow' }
        },
      },
      [
        { text: 'a', origin: 'user' },
        { text: 'b', origin: 'retrieved' },
        { text: 'c', origin: 'tool' },
      ]
    )
    assert.deepEqual(seen, ['user', 'retrieved', 'tool'])
  })

  test('a classifier that never settles is abandoned on the deadline, not awaited', async ({
    assert,
  }) => {
    // B4's RED-FIRST CASE, and the reason the invariant could not have one before is that this
    // test would not have finished: the call was `await classifier(...)` with nothing bounding it,
    // so a classifier returning a promise that never resolves held the request for as long as the
    // host's endpoint would, and the only thing that could end it was the client giving up. That
    // it hangs forever is itself the proof no such spec existed.
    const started = Date.now()
    const metrics: { name: string }[] = []
    await enforceInjectionClassifier(
      ctx(),
      fakeTenant,
      {
        classifier: () => new Promise<never>(() => {}),
        classifierTimeoutMs: 50,
        onError: 'open',
      },
      userInput,
      (_tenantId, name) => void metrics.push({ name })
    )
    // Proceeded, which is the documented fail-open posture finally being REACHABLE for the outage
    // shape most likely to happen to a hosted moderation endpoint.
    assert.isBelow(Date.now() - started, 5_000, 'the gate waited past its own deadline')
    assert.deepEqual(
      metrics.map((m) => m.name),
      ['ai_injection_detector_error']
    )
  })

  test('and the same classifier refuses under onError closed, naming the timeout', async ({
    assert,
  }) => {
    let threw: unknown
    try {
      await enforceInjectionClassifier(
        ctx(),
        fakeTenant,
        {
          classifier: () => new Promise<never>(() => {}),
          classifierTimeoutMs: 50,
          onError: 'closed',
        },
        userInput
      )
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'injection_detected')
    await new Promise<void>((resolve) => setImmediate(resolve))
    const detected = captured.filter((c) => c.id === 'guard.ai_injection_detected')
    assert.lengthOf(detected, 1)
    // `detector_timeout` AND NOT `detector_error`. Four distinguishable causes used to collapse
    // into one word, so an operator reading this guard could not tell a hung endpoint from a host
    // returning junk, and the hung one was the cause nothing could even observe.
    assert.equal(detected[0]!.metadata.reason, 'detector_timeout')
  })

  test('an async classifier is awaited (input-side, so async is free)', async ({ assert }) => {
    let threw: unknown
    try {
      await enforceInjectionClassifier(
        ctx(),
        fakeTenant,
        {
          classifier: async () => {
            await Promise.resolve()
            return { action: 'block' }
          },
        },
        userInput
      )
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'injection_detected')
  })

  test('a codedError reserve sentinel is never reached when a block fires first', async ({
    assert,
  }) => {
    // Sanity: the seam throws synchronously enough that a caller can rely on it
    // firing before any downstream cost (mirrors codedError use in the spend rails).
    const sentinel = codedError('E_SHOULD_NOT_REACH')
    let threw: unknown
    try {
      await enforceInjectionClassifier(
        ctx(),
        fakeTenant,
        {
          classifier: () => {
            throw sentinel
          },
          onError: 'closed',
        },
        userInput
      )
    } catch (err) {
      threw = err
    }
    // The classifier's OWN error is swallowed and remapped to injection_detected,
    // never surfaced raw.
    assert.instanceOf(threw, AIException)
    assert.notStrictEqual(threw, sentinel)
  })
})
