import { test } from '@japa/runner'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import {
  auditPrincipalMac,
  type AiGatewayAuditEvent,
  type AiGatewayAuditSink,
} from '../../../../src/audit/audit_seam.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import { makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The forward contract on the audit seam: the event field set is pinned EXACTLY (a new
 * field is a reviewed decision, and content can never slip in silently), the principal
 * is one-way hashed, and no prompt or response text appears anywhere in a serialized
 * event.
 */

const PINNED_FIELDS = [
  // The two currency-governor fields are the reviewed extension this list exists to
  // demand. Both are integer micros or null, so the non-PII property below still holds:
  // an amount of money says how much a request cost, never what was in it.
  'actualCostMicros',
  'estimatedCostMicros',
  'fragments',
  'idempotentReplay',
  'latencyMs',
  'model',
  'modelVersion',
  'occurredAt',
  'outcome',
  'principalHash',
  'provider',
  'reason',
  'tenantId',
  'tokensSettled',
]

const PROMPT = 'the-secret-prompt-text'
const COMPLETION = 'the-secret-completion-text'

function capturingSink() {
  const events: AiGatewayAuditEvent[] = []
  const sink: AiGatewayAuditSink = {
    append: (event) => {
      events.push(event)
    },
  }
  return { sink, events }
}

function buildController(sink: AiGatewayAuditSink) {
  const { svc } = makeService()
  const registry = new AIProviderRegistry()
  registry.register(
    new MockAIProvider({
      name: 'claude',
      contractVersion: 2,
      fragments: [{ data: COMPLETION, tokens: 4 }],
    }),
    { activate: true }
  )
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
    config: { allowedProviders: ['claude'], authorizeAIAccess: () => true } as AiConfig,
    audit: sink,
  })
}

test.group('audit seam non-PII contract', () => {
  test('a completed stream lands an intent then a settled event, both with the pinned field set', async ({
    assert,
  }) => {
    const { sink, events } = capturingSink()
    const controller = buildController(sink)
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
      auth: { user: { id: 'user-1' } },
    })

    await controller.chat(ctx)

    // Two rows, in order: the durable pre-flight intent and the settled result.
    // An intent with nothing after it is what a crash mid-effect looks like, so
    // the ORDER is the guarantee, not an incidental detail.
    assert.lengthOf(events, 2)
    assert.deepEqual(
      events.map((event) => event.outcome),
      ['intent', 'completed']
    )
    for (const event of events) {
      assert.deepEqual(
        Object.keys(event).sort(),
        PINNED_FIELDS,
        'the audit event field set is FROZEN; extending it is a reviewed decision'
      )
    }

    const [intent, settled] = events as [AiGatewayAuditEvent, AiGatewayAuditEvent]
    assert.equal(intent.tokensSettled, 0, 'nothing is settled yet at intent time')
    assert.isNull(intent.latencyMs, 'the intent is written before the clock starts')
    assert.equal(settled.tenantId, 't1')
    assert.equal(settled.provider, 'claude')
    assert.equal(settled.tokensSettled, 4)
    assert.isFalse(settled.idempotentReplay)
    assert.isNumber(settled.latencyMs, 'the settled row carries the measured duration')
  })

  test('the principal is one-way hashed, never raw', async ({ assert }) => {
    const { sink, events } = capturingSink()
    const controller = buildController(sink)
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
      auth: { user: { id: 'user-1' } },
    })

    await controller.chat(ctx)

    // THE TENANT IS VISIBLE IN THIS EXPECTATION NOW, and A7 names this line as the clearest
    // evidence the old property was pinned deliberately: the digest used to be a function of the
    // principal alone, so one person carried one value across every tenant on the box.
    assert.equal(events[0]!.principalHash, auditPrincipalMac(fakeTenant.id, 'user-1'))
    assert.match(events[0]!.principalHash!, /^[0-9a-f]{64}$/)
    assert.notInclude(JSON.stringify(events[0]), 'user-1')
  })

  test('no prompt or completion content ever reaches the event', async ({ assert }) => {
    const { sink, events } = capturingSink()
    const controller = buildController(sink)
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    const serialized = JSON.stringify(events)
    assert.notInclude(serialized, PROMPT)
    assert.notInclude(serialized, COMPLETION)
  })

  test('an anonymous request lands a null principalHash (not an empty hash)', async ({
    assert,
  }) => {
    const { sink, events } = capturingSink()
    const controller = buildController(sink)
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: PROMPT }] },
    })

    await controller.chat(ctx)

    assert.isNull(events[0]!.principalHash)
    assert.isNull(auditPrincipalMac(fakeTenant.id, null))
  })
})
