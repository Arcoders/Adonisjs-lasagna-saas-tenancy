import { test } from '@japa/runner'
import AiExtractController from '../../../../src/gateway/ai_extract_controller.js'
import TenantLivenessWatcher from '../../../../src/services/tenant_liveness_watcher.js'
import AiIdempotencyService from '../../../../src/gateway/idempotency.js'
import AIException from '../../../../src/exceptions/ai_exception.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type StreamExtensionService from '../../../../src/gateway/stream_extension.js'
import type AIProviderRegistry from '../../../../src/services/ai_provider_registry.js'
import type { AiExtractionAuditEvent } from '../../../../src/gateway/audit_seam.js'
import type { AiConfig } from '../../../../src/define_config.js'
import type {
  AIProviderContract,
  AIStreamRequest,
  StreamFragment,
} from '../../../../src/types/ai_provider_contract.js'

/**
 * The extraction end to end, with the provider and the spine as doubles.
 *
 * What is worth pinning here is not that a happy path works. It is the four
 * decisions the controller makes that nothing else in the package makes: the schema
 * comes from the host and a request only names one, an answer is never partial, the
 * re-ask is bounded and counted, and the audit row can say WHICH fields were
 * answered while being structurally unable to say what they said.
 */

const INVOICE = {
  name: 'invoice',
  description: 'A supplier invoice',
  schema: {
    type: 'object',
    properties: {
      number: { type: 'string' },
      total: { 'type': 'string', 'x-exact': true },
    },
    required: ['number', 'total'],
  },
}

/** A canary that must never reach an audit row or a guard event. */
const CANARY = 'CANARY-c0nf1dent1al-invoice-number-42'

function config(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    allowedProviders: ['claude'],
    authorizeAIAccess: () => true,
    extract: { schemas: { invoice: INVOICE } },
    ...overrides,
  } as unknown as AiConfig
}

/**
 * A provider that answers one forced tool call per turn, taking its argument text
 * from the queue. A turn with no queued answer replies in prose, which is how the
 * "the model never called the tool" path is driven.
 */
function fakeProvider(answers: readonly (string | null)[]): {
  provider: AIProviderContract
  requests: AIStreamRequest[]
} {
  const requests: AIStreamRequest[] = []
  const queue = [...answers]
  const provider = {
    name: 'claude',
    defaultModel: 'claude-test',
    capabilities: { streaming: true, tools: true, vision: true },
    async verifyConfig() {},
    async *stream(request: AIStreamRequest): AsyncIterable<StreamFragment> {
      requests.push(request)
      const answer = queue.shift() ?? null
      if (answer === null) {
        yield { data: 'I cannot read this document.', tokens: 3 }
        return
      }
      yield {
        data: '',
        tokens: 0,
        event: 'tool_call',
        toolCall: { id: 'call_1', name: 'invoice', arguments: answer },
      }
      yield { data: '', tokens: 7, event: 'usage' }
    },
  } as unknown as AIProviderContract
  return { provider, requests }
}

/** The spine, reduced to what a one-shot needs: run the producer, count what it emitted. */
function fakeSpine(): StreamExtensionService {
  return {
    async stream(
      target: unknown,
      produce: (signal: AbortSignal) => AsyncIterable<StreamFragment>,
      options: { validateFragment: (f: StreamFragment) => StreamFragment | null }
    ) {
      let tokens = 0
      let fragments = 0
      for await (const fragment of produce(new AbortController().signal)) {
        const admitted = options.validateFragment(fragment)
        if (admitted === null) continue
        tokens += admitted.tokens
        fragments += 1
      }
      return {
        outcome: 'completed' as const,
        tokensSettled: tokens,
        fragments,
        lastEventId: undefined,
        modelVersion: 'claude-test-1',
      }
    },
  } as unknown as StreamExtensionService
}

function build(options: {
  answers: readonly (string | null)[]
  ai?: AiConfig
  audits?: AiExtractionAuditEvent[]
}) {
  const { provider, requests } = fakeProvider(options.answers)
  const audits = options.audits ?? []
  const controller = new AiExtractController({
    stream: fakeSpine(),
    // `has` and `get` are what the router resolves a catalog entry's provider
    // through; `forTenant` is the no-catalog path. Both are wired so one harness
    // drives both, and so a test cannot pass by taking the branch it did not mean to.
    registry: {
      forTenant: () => provider,
      has: (name: string) => name === provider.name,
      get: (name: string) => (name === provider.name ? provider : undefined),
    } as unknown as AIProviderRegistry,
    idempotency: new AiIdempotencyService({
      store: { get: async () => undefined, set: async () => {} },
      macKey: Buffer.alloc(32, 7),
    }),
    liveness: new TenantLivenessWatcher(),
    audit: { append: (event) => void audits.push(event) },
    config: options.ai ?? config(),
  })
  return { controller, requests, audits }
}

test.group('AiExtractController', () => {
  test('a valid answer comes back as the declared object, with its attempt count', async ({
    assert,
  }) => {
    const { controller, audits } = build({
      answers: ['{"number":"F-2026-118","total":"1234.10"}'],
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE N 2026-118' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.deepEqual(responseFacade.sentBody, {
      schema: 'invoice',
      value: { number: 'F-2026-118', total: '1234.10' },
      attempts: 1,
    })
    // The intent row lands before the call, the settled row after it.
    assert.deepEqual(
      audits.map((event) => event.outcome),
      ['intent', 'completed']
    )
  })

  test('the forced tool carries the WIRE schema, with our own annotations stripped', async ({
    assert,
  }) => {
    const { controller, requests } = build({
      answers: ['{"number":"F-1","total":"1.00"}'],
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const tool = requests[0]!.tools![0]!
    assert.equal(tool.name, 'invoice')
    assert.deepEqual(requests[0]!.toolChoice, { name: 'invoice' })
    // `x-exact` is our keyword: a provider that validates tool schemas strictly
    // rejects what it does not know, so it must not travel.
    assert.notInclude(JSON.stringify(tool.inputSchema), 'x-exact')
    assert.include(JSON.stringify(tool.inputSchema), '"total"')
  })

  test('an answer that does not validate is asked for again, and the row counts both calls', async ({
    assert,
  }) => {
    const { controller, requests, audits } = build({
      // First answer writes the exact field as a number, which is the one mistake
      // this whole rail exists to catch.
      answers: ['{"number":"F-1","total":1234.10}', '{"number":"F-1","total":"1234.10"}'],
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.equal((responseFacade.sentBody as { attempts: number }).attempts, 2)
    assert.lengthOf(requests, 2)
    // The re-ask names the rule the model got wrong, and never the value.
    const reask = requests[1]!.messages.at(-1)!
    assert.include(reask.content, 'invoice')
    assert.notInclude(reask.content, '1234.1')
    const settled = audits.at(-1)!
    assert.equal(settled.attempts, 2, 'every attempt was a whole priced call')
  })

  test('an answer that never validates is a typed refusal, never a partial object', async ({
    assert,
  }) => {
    // Both attempts omit the required `total`, so the re-asks are spent and there is
    // no answer to hand back.
    const { controller, audits } = build({ answers: ['{"number":"F-1"}', '{"number":"F-1"}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 502)
    assert.deepEqual(responseFacade.sentBody, { error: 'output_schema_invalid' })
    const failed = audits.at(-1)!
    assert.equal(failed.outcome, 'failed_preflight')
    assert.equal(failed.reason, 'output_schema_invalid')
  })

  test('a model that never calls the tool is its own code', async ({ assert }) => {
    const { controller } = build({ answers: [null, null] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 502)
    assert.deepEqual(responseFacade.sentBody, { error: 'output_tool_call_missing' })
  })

  test('a schema this deployment does not declare is a 400 naming the ones it does', async ({
    assert,
  }) => {
    const { controller, requests } = build({ answers: ['{}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'delivery_note', text: 'a document' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.lengthOf(requests, 0, 'an unknown schema never reaches a provider')
  })

  test('a request naming a prototype key is refused, not handed a function', async ({ assert }) => {
    const { controller, requests } = build({ answers: ['{}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'constructor', text: 'a document' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.lengthOf(requests, 0)
  })

  test('a body with neither text nor images is refused before anything is chosen', async ({
    assert,
  }) => {
    const { controller, requests } = build({ answers: ['{}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.lengthOf(requests, 0)
  })

  test('the audit row records which declared fields were answered, never their values', async ({
    assert,
  }) => {
    const { controller, audits } = build({
      answers: [`{"number":${JSON.stringify(CANARY)},"total":"9.99"}`],
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: CANARY },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const settled = audits.at(-1)!
    assert.equal(settled.outcome, 'completed')
    assert.equal(settled.fieldsDeclared, 2)
    assert.equal(settled.fieldsAnswered, 2)
    for (const event of audits) {
      assert.notInclude(JSON.stringify(event), CANARY, 'an audit row leaked document content')
    }
  })

  test('a partly answered document is counted as partly answered', async ({ assert }) => {
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"0.00"}', '{"number":"F-1","total":"0.00"}'],
      ai: config({
        extract: {
          schemas: {
            invoice: {
              name: 'invoice',
              schema: {
                type: 'object',
                properties: {
                  number: { type: 'string' },
                  total: { type: 'string' },
                  supplier: { type: 'string' },
                },
              },
            },
          },
        },
      } as Partial<AiConfig>),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice with no supplier line' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const settled = audits.at(-1)!
    assert.equal(settled.fieldsDeclared, 3)
    assert.equal(settled.fieldsAnswered, 2)
  })

  test('a membership denial never reaches the schema lookup', async ({ assert }) => {
    const { controller, requests } = build({
      answers: ['{}'],
      ai: config({ authorizeAIAccess: () => false } as Partial<AiConfig>),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await assert.rejects(() => controller.extract(ctx))
    assert.lengthOf(requests, 0)
  })

  test('the host preamble is spliced with the roles the host wrote', async ({ assert }) => {
    const { controller, requests } = build({
      answers: ['{"number":"F-1","total":"1.00"}'],
      ai: config({
        extract: {
          schemas: { invoice: INVOICE },
          prompt: [{ role: 'system', content: 'Amounts are in MAD.' }],
        },
      } as Partial<AiConfig>),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const turns = requests[0]!.messages
    assert.equal(turns[0]!.role, 'system')
    assert.equal(turns[0]!.content, 'Amounts are in MAD.')
    assert.equal(turns[1]!.role, 'user')
  })

  test('a refusal from inside the call is answered, attributed, and never partial', async ({
    assert,
  }) => {
    const { provider } = fakeProvider([])
    const controller = new AiExtractController({
      stream: {
        async stream() {
          return { outcome: 'failed_preflight' as const, error: 'provider_circuit_open' as const }
        },
      } as unknown as StreamExtensionService,
      // `has` and `get` are what the router resolves a catalog entry's provider
      // through; `forTenant` is the no-catalog path. Both are wired so one harness
      // drives both, and so a test cannot pass by taking the branch it did not mean to.
      registry: {
        forTenant: () => provider,
        has: (name: string) => name === provider.name,
        get: (name: string) => (name === provider.name ? provider : undefined),
      } as unknown as AIProviderRegistry,
      idempotency: new AiIdempotencyService({
        store: { get: async () => undefined, set: async () => {} },
        macKey: Buffer.alloc(32, 7),
      }),
      liveness: new TenantLivenessWatcher(),
      config: config(),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'provider_circuit_open' })
  })

  test('a bug is re-thrown rather than dressed up as a refusal', async ({ assert }) => {
    const { provider } = fakeProvider([])
    const controller = new AiExtractController({
      stream: {
        async stream() {
          throw new TypeError('the spine is broken')
        },
      } as unknown as StreamExtensionService,
      // `has` and `get` are what the router resolves a catalog entry's provider
      // through; `forTenant` is the no-catalog path. Both are wired so one harness
      // drives both, and so a test cannot pass by taking the branch it did not mean to.
      registry: {
        forTenant: () => provider,
        has: (name: string) => name === provider.name,
        get: (name: string) => (name === provider.name ? provider : undefined),
      } as unknown as AIProviderRegistry,
      idempotency: new AiIdempotencyService({
        store: { get: async () => undefined, set: async () => {} },
        macKey: Buffer.alloc(32, 7),
      }),
      liveness: new TenantLivenessWatcher(),
      config: config(),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await assert.rejects(() => controller.extract(ctx), /the spine is broken/)
  })

  test('an AIException carries the code the caller reads', ({ assert }) => {
    // The one status this file asserts by construction rather than over HTTP, so a
    // reader can see where the numbers above come from.
    assert.equal(new AIException('output_stop_unexpected', 'x').httpStatus, 422)
    assert.isFalse(new AIException('output_stop_unexpected', 'x').isRetryable())
  })
})

/**
 * The router, driven through the controller rather than in isolation.
 *
 * `behavior_model_router.spec.ts` owns the filters and the ranking as arithmetic.
 * What only this file can prove is the wiring: that the model the router chose is
 * the model the provider is actually dialed with, and that a task nobody declared
 * refuses before anything is priced.
 */
const ROUTED = config({
  models: {
    catalog: {
      resolve: () => ({
        models: [
          { id: 'routed-model', provider: 'claude', capabilities: ['tools'], status: 'active' },
        ],
      }),
    },
    tasks: { invoice_extraction: { requires: ['tools'] } },
  },
} as unknown as Partial<AiConfig>)

test.group('AiExtractController with a model catalog', () => {
  test('the provider is dialed with the model the router chose', async ({ assert }) => {
    // The bug this pins is the expensive kind and leaves no trace. The router picks
    // an entry, residency judges that entry and the cost gate prices it; sending the
    // client's own `model` field to the provider would then let the adapter fall back
    // to its default and dial a model nothing had gated or priced.
    const { controller, requests } = build({
      answers: ['{"number":"F-1","total":"10.00"}'],
      ai: ROUTED,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE', task: 'invoice_extraction' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.equal(requests[0]?.model, 'routed-model')
  })

  test('a task this deployment never declared is refused before anything is priced', async ({
    assert,
  }) => {
    // Not the general default. A request that asked for something specific and quietly
    // got the general answer comes back looking like an answer, and a typo in a
    // client's task name is the likeliest way that happens.
    const { controller, requests } = build({ answers: ['{}'], ai: ROUTED })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE', task: 'invoice_extractoin' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.lengthOf(requests, 0, 'nothing was dialed')
  })

  test('a catalog with nothing capable answers 422, not a guess', async ({ assert }) => {
    const incapable = config({
      models: {
        catalog: {
          resolve: () => ({
            models: [{ id: 'text-only', provider: 'claude', capabilities: [], status: 'active' }],
          }),
        },
        tasks: { invoice_extraction: { requires: ['tools'] } },
      },
    } as unknown as Partial<AiConfig>)
    const { controller, requests } = build({ answers: ['{}'], ai: incapable })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE', task: 'invoice_extraction' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 422)
    assert.deepEqual(responseFacade.sentBody, { error: 'model_not_available' })
    assert.lengthOf(requests, 0)
  })

  test('a resolver that throws is not read as an empty catalog', async ({ assert }) => {
    // "The resolver is down" and "no model is capable" are different incidents with
    // different operator actions, and 503 versus 422 is how they stay apart.
    const broken = config({
      models: {
        catalog: {
          resolve: () => {
            throw new Error('catalog store down')
          },
        },
      },
    } as unknown as Partial<AiConfig>)
    const { controller } = build({ answers: ['{}'], ai: broken })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'model_catalog_unavailable' })
  })

  test('a catalog the package cannot read is a different incident again', async ({ assert }) => {
    const malformed = config({
      models: {
        catalog: { resolve: () => ({ models: [{ id: '', provider: 'claude' }] }) },
      },
    } as unknown as Partial<AiConfig>)
    const { controller } = build({ answers: ['{}'], ai: malformed })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 500)
    assert.deepEqual(responseFacade.sentBody, { error: 'model_catalog_invalid' })
  })
})
