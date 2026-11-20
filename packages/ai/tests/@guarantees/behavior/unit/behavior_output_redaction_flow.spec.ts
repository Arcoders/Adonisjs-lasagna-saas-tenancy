import { test } from '@japa/runner'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  type AiIdempotencyStore,
} from '../../../../src/async/idempotency.js'
import ConversationMemoryService from '../../../../src/chat/conversation_memory_service.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import { FakeQuota, makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { FakeRedisLists } from '../../../helpers/fake_redis_lists.js'
import type {
  AiConfig,
  AIOutputDlpConfig,
  RedactOutput,
} from '../../../../src/config/define_config.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'
import { AI_DLP_MASK, AI_OUTPUT_DLP_METRICS } from '../../../../src/config/constants.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The `redactOutput` coherence proofs (the enterprise
 * "no-gap" core). Because redaction sits at the single fragment choke point
 * upstream of the recording tee, the redacted bytes are what the client, the
 * idempotency cache, AND conversation memory all see. Driven through the REAL
 * StreamExtensionService + recording target + idempotency + memory services
 * (only the Redis/cache backends are in-memory doubles), so the coherence is the
 * production path, not a mock of it.
 */

function mapStore(): { store: AiIdempotencyStore; data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    store: {
      async get(tenantId, key) {
        return data.get(`${tenantId}|${key}`)
      },
      getShared: noSharedTier,
      setShared: noSharedWrite,
      hasSharedTier: claimsSharedTier,
      async set(tenantId, key, value) {
        data.set(`${tenantId}|${key}`, value)
      },
    },
  }
}

interface BuildOptions {
  fragments: StreamFragment[]
  redactOutput?: RedactOutput
  outputDlp?: AIOutputDlpConfig
  withMemory?: boolean
  store?: AiIdempotencyStore
  redis?: FakeRedisLists
}

function buildDeps(opts: BuildOptions) {
  const quota = new FakeQuota()
  const { svc } = makeService(quota)
  const provider = new MockAIProvider({
    name: 'claude',
    contractVersion: 2,
    fragments: opts.fragments,
  })
  const registry = new AIProviderRegistry()
  registry.register(provider, { activate: true })
  const config = {
    allowedProviders: ['claude'],
    authorizeAIAccess: () => true,
    redactOutput: opts.redactOutput,
    outputDlp: opts.outputDlp,
    ...(opts.withMemory ? { memory: { maxTurns: 5, ttlMs: 60_000 } } : {}),
  } as AiConfig
  const idempotency = new AiIdempotencyService({
    store: opts.store ?? mapStore().store,
    macKey: deriveAiIdempotencyMacKey('test-app-key'),
  })
  const memory = opts.withMemory
    ? new ConversationMemoryService({
        getRedis: async () => opts.redis ?? new FakeRedisLists(),
        macKey: Buffer.alloc(32, 4),
        encryptMemory: async (_tenantId, plain) => `e:${plain}`,
        decryptMemory: async (_tenantId, cipher) => {
          if (!cipher.startsWith('e:')) throw new Error('not ciphertext')
          return cipher.slice(2)
        },
        config: { maxTurns: 5, ttlMs: 60_000 },
      })
    : undefined
  const metrics: Array<{ tenantId: string; name: string; value: number }> = []
  const controller = new AiChatController({
    stream: svc,
    registry,
    idempotency,
    liveness: new TenantLivenessWatcher(),
    circuit: testCircuit(),
    config,
    memory,
    emitMetric: (tenantId, name, value) => {
      metrics.push({ tenantId, name, value })
    },
  })
  return { controller, provider, quota, metrics }
}

const auth = { user: { id: 'u1' } }

test.group('redactOutput coherence: client + idempotency replay', () => {
  test('the client stream is redacted and the metric counts the change', async ({ assert }) => {
    let calls = 0
    const redact: RedactOutput = (_c, _t, chunk) => {
      calls++
      return chunk.replace('SECRET', '[redacted]')
    }
    const { controller, metrics } = buildDeps({
      fragments: [
        { data: 'my SECRET', tokens: 2 },
        { data: 'ok', tokens: 3 },
      ],
      redactOutput: redact,
    })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
    })

    await controller.chat(ctx)

    assert.include(res.output, 'data: my [redacted]')
    assert.notInclude(res.output, 'SECRET', 'the un-redacted token never reaches the socket')
    assert.equal(calls, 2, 'the redactor sees every fragment')
    assert.deepEqual(
      metrics.filter((m) => m.name === 'ai_output_redacted'),
      [{ tenantId: fakeTenant.id, name: 'ai_output_redacted', value: 1 }],
      'only the changed fragment is counted (the unchanged one is not)'
    )
  })

  test('an idempotent replay serves the redacted bytes and does NOT re-run the redactor', async ({
    assert,
  }) => {
    const shared = mapStore()
    let calls = 0
    const redact: RedactOutput = (_c, _t, chunk) => {
      calls++
      return chunk.replace('SECRET', '[redacted]')
    }
    const { controller, provider } = buildDeps({
      fragments: [{ data: 'a SECRET b', tokens: 4 }],
      redactOutput: redact,
      store: shared.store,
    })
    const options = {
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
      headers: { 'idempotency-key': 'redact-1' },
      auth,
    }

    const first = fakeHttpContext(options)
    await controller.chat(first.ctx)
    assert.include(first.res.output, 'a [redacted] b')
    assert.equal(calls, 1)

    const second = fakeHttpContext(options)
    await controller.chat(second.ctx)

    assert.lengthOf(provider.calls, 1, 'the replay never touches the provider')
    assert.equal(second.res.headers['x-ai-idempotent-replay'], '1')
    assert.equal(second.res.output, first.res.output, 'the replay is the same redacted bytes')
    assert.equal(
      calls,
      1,
      'the replay reuses cached redacted frames, never re-running the redactor'
    )
  })
})

test.group('redactOutput coherence: conversation memory', () => {
  test('memory persists the REDACTED assistant turn (the model never re-sees the raw output)', async ({
    assert,
  }) => {
    const redact: RedactOutput = (_c, _t, chunk) => chunk.replace('SECRET', '[redacted]')
    const { controller, provider } = buildDeps({
      fragments: [{ data: 'hi SECRET', tokens: 1 }],
      redactOutput: redact,
      withMemory: true,
      redis: new FakeRedisLists(),
    })

    const t1 = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'first' }] },
      auth,
    })
    await controller.chat(t1.ctx)
    const token = t1.res.headers['x-ai-session']
    assert.isString(token)
    assert.include(t1.res.output, 'hi [redacted]')

    const t2 = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'second' }], sessionId: token },
      auth,
    })
    await controller.chat(t2.ctx)

    assert.deepEqual(
      provider.calls[1]!.request.messages,
      [
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'hi [redacted]' },
        { role: 'user', content: 'second' },
      ],
      'the replayed assistant turn is the redacted text, not the raw model output'
    )
  })
})

test.group('output DLP over the real SSE stream', () => {
  /** The Visa test PAN, split so that neither fragment contains a card number. */
  const splitPan = [
    { data: 'your card is 4111 1111 ', tokens: 2 },
    { data: '1111 1111, thanks', tokens: 3 },
  ]

  test('a PAN split across two SSE fragments aborts the stream on the wire', async ({ assert }) => {
    const { controller, quota, metrics } = buildDeps({
      fragments: splitPan,
      outputDlp: { detectors: ['pan-luhn'], onMatch: 'block' },
    })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
    })

    await controller.chat(ctx)

    assert.include(res.output, 'data: your card is 4111 1111 ', 'the first half is not yet a card')
    assert.notInclude(res.output, '1111 1111, thanks', 'the completing half never reaches the wire')
    assert.include(res.output, '"outcome":"aborted"')
    assert.include(res.output, '"reason":"fragment_rejected"')
    assert.equal(quota.settles.at(-1), 2, 'only the delivered fragment settled')
    assert.deepEqual(
      metrics.filter((m) => m.name === AI_OUTPUT_DLP_METRICS['pan-luhn']),
      [{ tenantId: fakeTenant.id, name: AI_OUTPUT_DLP_METRICS['pan-luhn'], value: 1 }],
      'the detector emits its own content-free per-tenant counter'
    )
  })

  test('with no detectors configured the same stream is delivered whole', async ({ assert }) => {
    // The regression this wave closes, stated as a fact about the unconfigured
    // path rather than as history: nothing here detects anything.
    const { controller } = buildDeps({ fragments: splitPan })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
    })

    await controller.chat(ctx)

    assert.include(res.output, '1111 1111, thanks')
    assert.include(res.output, '"outcome":"completed"')
  })

  test('mask: the redacted bytes are what the client AND the replay cache hold', async ({
    assert,
  }) => {
    const shared = mapStore()
    const { controller, provider } = buildDeps({
      fragments: [{ data: 'card 4111111111111111 ok', tokens: 4 }],
      outputDlp: { detectors: ['pan-luhn'], onMatch: 'mask' },
      store: shared.store,
    })
    const options = {
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
      headers: { 'idempotency-key': 'dlp-1' },
      auth,
    }

    const first = fakeHttpContext(options)
    await controller.chat(first.ctx)
    assert.include(first.res.output, `card ${AI_DLP_MASK} ok`)
    assert.notInclude(first.res.output, '4111111111111111')

    const second = fakeHttpContext(options)
    await controller.chat(second.ctx)

    assert.lengthOf(provider.calls, 1, 'the replay never touches the provider')
    assert.notInclude(second.res.output, '4111111111111111', 'and never holds the raw card')
    assert.equal(second.res.output, first.res.output)
  })

  test('observe: the bytes go out unchanged and only the counter moves', async ({ assert }) => {
    const { controller, metrics } = buildDeps({
      fragments: [{ data: 'card 4111111111111111 ok', tokens: 4 }],
      outputDlp: { detectors: ['pan-luhn'], onMatch: 'observe' },
    })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
    })

    await controller.chat(ctx)

    assert.include(res.output, 'card 4111111111111111 ok', 'observe enforces nothing')
    assert.include(res.output, '"outcome":"completed"')
    assert.lengthOf(
      metrics.filter((m) => m.name === AI_OUTPUT_DLP_METRICS['pan-luhn']),
      1,
      'but the rollout mode is only useful if it counts'
    )
  })

  test('memory persists the MASKED assistant turn', async ({ assert }) => {
    const { controller, provider } = buildDeps({
      fragments: [{ data: 'card 4111111111111111', tokens: 1 }],
      outputDlp: { detectors: ['pan-luhn'], onMatch: 'mask' },
      withMemory: true,
      redis: new FakeRedisLists(),
    })

    const t1 = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'first' }] },
      auth,
    })
    await controller.chat(t1.ctx)
    const token = t1.res.headers['x-ai-session']

    const t2 = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'second' }], sessionId: token },
      auth,
    })
    await controller.chat(t2.ctx)

    assert.deepEqual(provider.calls[1]!.request.messages[1], {
      role: 'assistant',
      content: `card ${AI_DLP_MASK}`,
    })
  })
})

test.group('redactOutput coherence: fail-closed + cost', () => {
  test('a throwing redactor mid-stream aborts cleanly; prior tokens still settle', async ({
    assert,
  }) => {
    const redact: RedactOutput = (_c, _t, chunk) => {
      if (chunk.includes('mundo')) throw new Error('DLP backend down')
      return chunk
    }
    const { controller, quota, metrics } = buildDeps({
      fragments: [
        { data: 'hola', tokens: 2 },
        { data: 'mundo', tokens: 3 },
      ],
      redactOutput: redact,
    })
    const { ctx, res } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
    })

    await controller.chat(ctx)

    assert.include(res.output, 'data: hola', 'the fragment before the failure is delivered')
    assert.notInclude(res.output, 'mundo', 'the failing fragment is never emitted (fail-closed)')
    assert.include(res.output, '"outcome":"aborted"')
    assert.include(res.output, '"reason":"fragment_rejected"')
    assert.equal(quota.settles.at(-1), 2, 'only the delivered fragment settled')
    assert.deepEqual(
      metrics.filter((m) => m.name === 'ai_output_redacted'),
      [{ tenantId: fakeTenant.id, name: 'ai_output_redacted', value: 1 }],
      'the fail-closed abort is counted'
    )
  })

  test('redaction does not change cost: tokens settle on the original fragment totals', async ({
    assert,
  }) => {
    const redact: RedactOutput = (_c, _t, chunk) => chunk.replace('SECRET', '[redacted]')
    const { controller, quota } = buildDeps({
      fragments: [
        { data: 'a SECRET', tokens: 2 },
        { data: 'b SECRET', tokens: 3 },
      ],
      redactOutput: redact,
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'q' }] },
    })

    await controller.chat(ctx)

    assert.equal(
      quota.settles.at(-1),
      5,
      'settlement is on provider tokens, unaffected by redaction'
    )
  })
})
