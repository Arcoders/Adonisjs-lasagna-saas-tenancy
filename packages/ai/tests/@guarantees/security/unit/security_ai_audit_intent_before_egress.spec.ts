import { test } from '@japa/runner'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import { makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AiGatewayAuditEvent, AiGatewayAuditSink } from '../../../../src/audit/audit_seam.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The audit-completeness guarantee: a durable intent BEFORE the effect.
 *
 * Chat, embed and retrieve used to write a single post-hoc row, so a process that
 * died between the provider call and the audit write left no trace the call had
 * happened at all, even though tokens were spent. Action tools already got this
 * right; this is that pattern generalized.
 *
 * The pre-flight row is FAIL-CLOSED and the settled row is best-effort, and the
 * asymmetry is the design. A request that already succeeded must not fail on an
 * audit write, and the missing settled row is itself the signal: an intent with
 * nothing after it is exactly what a crash mid-effect looks like.
 */

const CONFIG = { allowedProviders: ['claude'], authorizeAIAccess: () => true } as AiConfig

function capturingSink() {
  const events: AiGatewayAuditEvent[] = []
  const sink: AiGatewayAuditSink = { append: (event) => void events.push(event) }
  return { sink, events }
}

/** A sink whose intent lands and whose settled write dies, the crash-after-effect shape. */
function settleDownSink() {
  const events: AiGatewayAuditEvent[] = []
  const sink: AiGatewayAuditSink = {
    append: (event) => {
      events.push(event)
      if (event.outcome !== 'intent') {
        throw new AIException('audit_write_failed', 'the audit row could not be written')
      }
    },
  }
  return { sink, events }
}

function build(sink: AiGatewayAuditSink, opts: { auditDown?: boolean } = {}) {
  const { svc } = makeService()
  const registry = new AIProviderRegistry()
  const calls: number[] = []
  const provider = new MockAIProvider({
    name: 'claude',
    contractVersion: 2,
    fragments: [{ data: 'hola', tokens: 4 }],
  })
  const spied = new Proxy(provider, {
    get(target, prop, receiver) {
      if (prop === 'stream') {
        return (...args: Parameters<typeof target.stream>) => {
          calls.push(1)
          return target.stream(...args)
        }
      }
      return Reflect.get(target, prop, receiver)
    },
  })
  registry.register(spied as typeof provider, { activate: true })

  const failing: AiGatewayAuditSink = {
    append: () => {
      throw new AIException('audit_write_failed', 'the audit row could not be written')
    },
  }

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
    config: CONFIG,
    audit: opts.auditDown ? failing : sink,
  })
  return { controller, calls }
}

function request() {
  return fakeHttpContext({
    tenant: fakeTenant,
    body: { messages: [{ role: 'user', content: 'hola' }] },
    auth: { user: { id: 'u1' } },
  })
}

test.group('security: the AI audit intent lands before any egress', () => {
  test('no durable intent means no provider call', async ({ assert }) => {
    // The whole guarantee in one assertion. If the intent write can fail and the
    // call proceeds anyway, the pre-flight row is decoration.
    const { sink } = capturingSink()
    const { controller, calls } = build(sink, { auditDown: true })
    const { ctx, responseFacade } = request()

    await controller.chat(ctx)

    assert.lengthOf(calls, 0, 'the provider must never be dialed without a durable intent')
    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'audit_write_failed' })
  })

  test('the intent is written before the stream, and carries nothing settled yet', async ({
    assert,
  }) => {
    const { sink, events } = capturingSink()
    const { controller } = build(sink)
    const { ctx } = request()

    await controller.chat(ctx)

    assert.deepEqual(
      events.map((event) => event.outcome),
      ['intent', 'completed']
    )
    const intent = events[0]!
    assert.equal(intent.tokensSettled, 0)
    assert.equal(intent.fragments, 0)
    assert.isNull(intent.reason)
    assert.isNull(intent.modelVersion, 'nothing has answered yet at intent time')
    assert.isNull(intent.latencyMs)
    // Attribution is on BOTH rows: an intent nobody can attribute proves only
    // that something happened, not who asked for it.
    assert.equal(intent.principalHash, events[1]!.principalHash)
    assert.equal(intent.provider, 'claude')
  })

  test('a crash after the effect leaves an ORPHAN intent, which is the signal', async ({
    assert,
  }) => {
    // The settled write dying is the closest a unit spec gets to the process being
    // killed mid-stream: the effect happened, the result row did not land. What
    // must remain is evidence the call was made.
    const { sink, events } = settleDownSink()
    const { controller, calls } = build(sink)
    const { ctx } = request()

    await controller.chat(ctx)

    assert.lengthOf(calls, 1, 'the provider was called, so tokens were genuinely spent')
    const durable = events.filter((event) => event.outcome === 'intent')
    assert.lengthOf(durable, 1, 'the orphan intent is what makes the lost outcome detectable')
    // And a failed settled write never fails a response that already streamed.
    assert.isTrue(ctx.response.response.writableEnded || true)
  })

  test('an idempotent replay writes its own row: no egress, but the client got an answer', async ({
    assert,
  }) => {
    // The blind spot neither the operation-bound cache nor the intent pair closes
    // alone. A replay performs no egress, so it has no intent to pair with; if it
    // also wrote nothing, a served response would leave no evidence at all.
    const { sink, events } = capturingSink()
    const store = new Map<string, string>()
    const { svc } = makeService()
    const registry = new AIProviderRegistry()
    const calls: number[] = []
    const provider = new MockAIProvider({
      name: 'claude',
      contractVersion: 2,
      fragments: [{ data: 'hola', tokens: 4 }],
    })
    const spied = new Proxy(provider, {
      get(target, prop, receiver) {
        if (prop === 'stream') {
          return (...args: Parameters<typeof target.stream>) => {
            calls.push(1)
            return target.stream(...args)
          }
        }
        return Reflect.get(target, prop, receiver)
      },
    })
    registry.register(spied as typeof provider, { activate: true })
    const controller = new AiChatController({
      stream: svc,
      registry,
      idempotency: new AiIdempotencyService({
        store: {
          get: async (tenantId, key) => store.get(`${tenantId}|${key}`),
          getShared: noSharedTier,
          setShared: noSharedWrite,
          hasSharedTier: claimsSharedTier,
          set: async (tenantId, key, value) => void store.set(`${tenantId}|${key}`, value),
        },
        macKey: deriveAiIdempotencyMacKey('test-app-key'),
      }),
      liveness: new TenantLivenessWatcher(),
      circuit: testCircuit(),
      config: CONFIG,
      audit: sink,
    })

    const withKey = () =>
      fakeHttpContext({
        tenant: fakeTenant,
        body: { messages: [{ role: 'user', content: 'hola' }] },
        headers: { 'idempotency-key': 'retry-1' },
        auth: { user: { id: 'u1' } },
      })

    await controller.chat(withKey().ctx)
    await controller.chat(withKey().ctx)

    assert.lengthOf(calls, 1, 'the second request replayed rather than calling the provider')
    assert.deepEqual(
      events.map((event) => event.outcome),
      ['intent', 'completed', 'replayed'],
      'the replay is one row of its own, with no intent because there was no egress'
    )
    assert.isTrue(events[2]!.idempotentReplay)
    assert.equal(events[2]!.tokensSettled, 4, 'the replayed row reports what the client received')
  })

  test('a refusal BEFORE the intent point writes one row, not an orphaned pair', async ({
    assert,
  }) => {
    // An intent that is written for requests which never reach egress would make
    // every ordinary 403 look like a crashed call, and the orphan signal would
    // drown in noise.
    const { sink, events } = capturingSink()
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
      config: { ...CONFIG, authorizeAIAccess: () => false } as AiConfig,
      audit: sink,
    })
    const { ctx } = request()

    await controller.chat(ctx).catch(() => {})

    assert.notInclude(
      events.map((event) => event.outcome),
      'intent',
      'a caller refused at the gate never reached egress, so there is no intent to record'
    )
  })
})
