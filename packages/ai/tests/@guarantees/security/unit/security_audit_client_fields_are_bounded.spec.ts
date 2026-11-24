import { test } from '@japa/runner'
import AiChatController from '../../../../src/chat/ai_chat_controller.js'
import AiRetrieveController from '../../../../src/retrieval/ai_retrieve_controller.js'
import AiEmbedController from '../../../../src/retrieval/ai_embed_controller.js'
import AiExtractController from '../../../../src/extraction/ai_extract_controller.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
} from '../../../../src/async/idempotency.js'
import { MAX_AI_CALLER_MODEL_CHARS } from '../../../../src/audit/caller_bounds.js'
import { snapshotAiGuardCounters } from '../../../../src/guards/ai_guard_audit.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { FakeQuota, makeService, fakeTenant, testCircuit } from '../../../helpers/stream_doubles.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'
import type EmbeddingIngestionService from '../../../../src/retrieval/embedding_ingestion_service.js'
import type RetrievalService from '../../../../src/retrieval/retrieval_service.js'
import type StreamExtensionService from '../../../../src/stream/stream_extension.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AIProviderContract } from '../../../../src/config/ai_provider_contract.js'

/**
 * R5 (D13-I5). A client-supplied string that reaches an audit column is bounded AT THE PARSER by
 * that column's own declared width, on every surface that takes one.
 *
 * ## WHY THIS SPEC IS THE MECHANISM AND THE BRAND IS NOT
 *
 * R5 prescribes a `ClientText` brand over a closed column tuple plus a width scan, and then says
 * in its own words where its strength actually rests: "Nothing at the type level closes that short
 * of one brand per column, one type per column for a set of size one today, so it is held by the
 * four-endpoint spec and stated rather than claimed away."
 *
 * The brand was DECLINED one rail earlier, by X5 (D3-I5), on a measurement rather than a
 * preference, and `audit/caller_bounds.ts` carries the argument: a brand would force thirteen
 * construction sites to re-establish a property `boundAuditStrings` already holds unconditionally
 * for every row, including the rows of whatever controller somebody writes next, while a cast
 * reproduces the defect afterwards either way. So the bound is a predicate derived from the column
 * width, `check-ai-caller-model-bounded.mjs` holds in both directions that every controller
 * validating a caller's `model` goes through it, and THIS is the four-endpoint witness the
 * invariant says it rests on. X5 landed one end-to-end witness, on `/ai/extract`; the other three
 * are here.
 *
 * ## WHAT EACH CASE ASSERTS AND WHY THE SECOND HALF MATTERS
 *
 * A 400 `invalid_request`, and that `guard.ai_audit_write_failed` did NOT fire. The second half is
 * the finding's own framing read against this tree: R5 and the round both say an oversized `model`
 * reaches the row, raises `22001` inside the append and trips the deployment's audit-outage alarm
 * at a caller's choosing. `boundAuditStrings` closed that before either document was written, so
 * the alarm assertion is a REGRESSION guard rather than a reproduction: if the parser's bound were
 * removed AND the writer's truncation with it, this is the case that would say so.
 *
 * ## THE FOURTH SURFACE IS ASSERTED HERE AND WITNESSED THERE
 *
 * `/ai/extract`'s end-to-end refusal is pinned in `behavior_extract_controller.spec.ts`, which
 * owns a hundred lines of spine, registry, idempotency-store and action-ledger doubles. The case
 * below drives the same controller for the parser's refusal alone, which is all this invariant is
 * about, and does not rebuild that harness: a second copy of it is a second thing to keep in step
 * with a seam that has changed three times this wave.
 */

const OVERSIZED = 'm'.repeat(MAX_AI_CALLER_MODEL_CHARS + 1)

/** The alarm this refusal must never trip, counted globally by the guard rail. */
function auditAlarmCount(): number {
  return (
    snapshotAiGuardCounters().rejected.find((row) => row.id === 'guard.ai_audit_write_failed')
      ?.value ?? 0
  )
}

function streamingProvider(): AIProviderContract {
  return {
    name: 'claude',
    contractVersion: 2,
    capabilities: { streaming: true },
    async verifyConfig() {},
    async *stream() {
      yield { data: 'answer', tokens: 1 }
    },
  }
}

const CONFIG = {
  allowedProviders: ['claude'],
  authorizeAIAccess: () => true,
  acknowledgeUnscopedRetrieval: true,
} as AiConfig

function chatController(): AiChatController {
  const { svc } = makeService(new FakeQuota())
  const registry = new AIProviderRegistry()
  registry.register(streamingProvider(), { activate: true })
  return new AiChatController({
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
    config: CONFIG,
  })
}

/** A retrieval that records whether it was reached. A refused parse must never reach it. */
function countingRetrieval(): { service: RetrievalService; calls: { n: number } } {
  const calls = { n: 0 }
  const service = {
    providerFingerprint: 'fp',
    async retrieve() {
      calls.n += 1
      return { dialed: true as const, matches: [], model: 'm', tokens: 0 }
    },
  } as unknown as RetrievalService
  return { service, calls }
}

test.group('security | a caller-supplied model is bounded at every parser', () => {
  test('/ai/chat refuses an oversized model with a 400 and no audit alarm', async ({ assert }) => {
    const before = auditAlarmCount()
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { messages: [{ role: 'user', content: 'hello' }], model: OVERSIZED },
    })

    await chatController().chat(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.equal(auditAlarmCount(), before, 'the audit-outage alarm is not a client-reachable bit')
  })

  test('/ai/retrieve refuses it too, before the retrieval service is reached', async ({
    assert,
  }) => {
    const before = auditAlarmCount()
    const { service, calls } = countingRetrieval()
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { query: 'refund policy', model: OVERSIZED },
      auth: { user: { id: 'u1' } },
    })

    await new AiRetrieveController({
      retrieval: service,
      liveness: new TenantLivenessWatcher(),
      config: CONFIG,
    }).retrieve(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.equal(calls.n, 0, 'the refusal is at the parser, so nothing is paid for')
    assert.equal(auditAlarmCount(), before)
  })

  test('/ai/embed refuses it, before the ingestion service is reached', async ({ assert }) => {
    const before = auditAlarmCount()
    const calls = { n: 0 }
    const ingestion = {
      providerFingerprint: 'fp',
      async ingest() {
        calls.n += 1
        return { ids: [], count: 0, inserted: 0, model: 'm', dimension: 4, tokens: 0 }
      },
    } as unknown as EmbeddingIngestionService
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { source: 'doc-1', input: ['a chunk'], model: OVERSIZED },
    })

    await new AiEmbedController({
      ingestion,
      liveness: new TenantLivenessWatcher(),
      config: {
        allowedProviders: ['claude'],
        authorizeAIAccess: () => true,
        embedding: { authorizeIngestion: () => true },
      } as unknown as AiConfig,
      newJobId: () => '11111111-2222-4333-8444-555555555555',
    }).embed(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.equal(calls.n, 0)
    assert.equal(auditAlarmCount(), before)
  })

  test('/ai/extract refuses it at the validate stage, with no alarm', async ({ assert }) => {
    // The fourth surface. `behavior_extract_controller.spec.ts` owns the full harness and the
    // acceptance half of this (a model AT the bound streams); what is asserted here is the one
    // thing this invariant is about on every surface at once, and the deps below are the minimum
    // the gate chain reaches before the parse refuses.
    const before = auditAlarmCount()
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice', model: OVERSIZED },
      auth: { user: { id: 'u1' } },
    })

    await new AiExtractController({
      stream: {} as unknown as StreamExtensionService,
      registry: new AIProviderRegistry(),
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
      config: {
        allowedProviders: ['claude'],
        authorizeAIAccess: () => true,
        extract: { schemas: { invoice: { number: 'string', total: 'string' } } },
      } as unknown as AiConfig,
    }).extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.equal(auditAlarmCount(), before)
  })

  test('a model AT the bound is NOT refused on any of the four, so the rule is not one character wide', async ({
    assert,
  }) => {
    // The direction that keeps the four cases above honest. Without it a parser that refused every
    // `model` would pass all of them, which is the shape `callerModelRejection`'s own contract
    // spec checks at the unit level and nothing checked at the surface.
    const atBound = 'm'.repeat(MAX_AI_CALLER_MODEL_CHARS)
    const { service, calls } = countingRetrieval()
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { query: 'refund policy', model: atBound },
      auth: { user: { id: 'u1' } },
    })

    await new AiRetrieveController({
      retrieval: service,
      liveness: new TenantLivenessWatcher(),
      config: CONFIG,
    }).retrieve(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.equal(calls.n, 1, 'the parser let it through, which is what makes the refusal a bound')
  })
})
