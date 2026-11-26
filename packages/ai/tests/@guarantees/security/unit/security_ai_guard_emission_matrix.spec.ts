import { admissionFor } from '../../../../src/egress/provider_circuit.js'
import { resolveRetrievalLimit } from '../../../../src/retrieval/retrieval_limit.js'
import { clientScopeFor } from '../../../helpers/idempotency_doubles.js'
import { classifyEgressFailure } from '../../../../src/egress/egress_outcome.js'
import { storedPrincipalMac } from '../../../../src/audit/audit_seam.js'
import { buildDerivationTrace } from '../../../../src/extraction/derivation_trace.js'
import { test } from '@japa/runner'
import { leaseAlwaysAcquires } from '../../../helpers/purge_lease_doubles.js'
import { heldReservation } from '../../../helpers/quota_holds.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import { ISTHMUS_BUDGETS } from '@adonisjs-lasagna/sol/sdk'
import {
  AI_GUARD_METADATA_MAX_CHARS,
  AI_GUARD_REJECTIONS_METRIC,
  emitAiGuardEvent,
  runAnonymouslyReachable,
  setAiGuardMetricSink,
  snapshotAiGuardCounters,
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import {
  AI_GUARD_REGISTRY,
  aiGuardDispatchPolicy,
  type AiGuardId,
} from '../../../../src/guards/ai_guard_registry.js'
import { resolveTenantProviderSelection } from '../../../../src/egress/tenant_provider_selection.js'
import { admitImageBytes, resolveVisionSettings } from '../../../../src/images/image_gate.js'
import { throwImageRefusal } from '../../../../src/extraction/image_refusal.js'
import {
  authorizeAiAccess,
  authorizeIngestion,
  resolveRetrievalScope,
} from '../../../../src/access/access_gate.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  clientScope,
  type AiOperationDescriptor,
} from '../../../../src/async/idempotency.js'
import {
  assertActionAllowed,
  assertActiveToolScope,
  authorizeToolScope,
  claimVerdict,
  mintToolRegistry,
  noteDroppedConfirmations,
  noteReplayVerdict,
  resolveKnownTool,
  verifyPresentedConfirmation,
} from '../../../../src/tools/tool_gate.js'
import {
  deriveAiToolConfirmationMacKey,
  hashToolArgs,
  mintToolConfirmation,
  parseToolConfirmationHeader,
} from '../../../../src/tools/tool_confirmation.js'
import type { AIToolHostDefinition } from '../../../../src/config/define_config.js'
import { validateToolInput } from '../../../../src/tools/tool_input.js'
import { compileExtractSchema } from '../../../../src/extraction/extract_schema.js'
import { resolveReviewSettings, runReviewRules } from '../../../../src/extraction/review_gate.js'
import {
  resolveExtractSettings,
  validateStructuredOutput,
} from '../../../../src/extraction/structured_output.js'
import {
  resolveReferences,
  resolveReferenceSettings,
} from '../../../../src/extraction/reference_gate.js'
import {
  resolvePredicateSettings,
  runFieldPredicates,
} from '../../../../src/extraction/field_predicates.js'
import { buildToolLoopProducer } from '../../../../src/tools/tool_loop.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiActionLedger from '../../../../src/tools/action_ledger.js'
import AiExtractionFeedback from '../../../../src/extraction/extraction_feedback.js'
import AiIngestionQueue from '../../../../src/async/ingestion_queue.js'
import AiAuditReplicator from '../../../../src/audit/ai_audit_replicator.js'
import type AiAuditReader from '../../../../src/audit/ai_audit_reader.js'
import { buildIngestionJobPayload } from '../../../../src/async/ingestion_offload.js'
import {
  assertAiMountAllowed,
  judgeAiMount,
  type AiRouteOperation,
} from '../../../../src/boot/mount_gate.js'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import type ProviderCircuit from '../../../../src/egress/provider_circuit.js'
import AiRateLimiter, {
  presentedSessionFingerprint,
  providerKeyFingerprint,
  resolveAiRateLimitPolicies,
} from '../../../../src/cost/ai_rate_limiter.js'
import ClaudeProvider from '../../../../src/egress/providers/claude_provider.js'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import VectorStoreService from '../../../../src/retrieval/vector_store_service.js'
import AiAuditWriter from '../../../../src/audit/ai_audit_writer.js'
import ConversationMemoryService from '../../../../src/chat/conversation_memory_service.js'
import { enforceChatResidency } from '../../../../src/egress/residency_gate.js'
import { seamReadableCtx } from '../../../helpers/host_seam_scope.js'
import { seamScope } from '../../../helpers/host_seam_scope.js'
import { evaluateEgress } from '../../../../src/compliance/evaluate.js'
import { tenantIntent, UNATTRIBUTED } from '../../../helpers/purge_intents.js'
import type { PolicyResolution } from '../../../../src/compliance/policy_engine.js'
import { buildRetrievalContext } from '../../../../src/retrieval/context_builder.js'
import { enforceInjectionClassifier } from '../../../../src/access/injection_gate.js'
import { enforceCostGate } from '../../../../src/cost/cost_gate.js'
import { createDlpInspector, createDlpStats } from '../../../../src/extraction/output_dlp.js'
import { createOutputWindow } from '../../../../src/stream/output_window.js'
import AiAuditAnomalyWatcher, {
  reportScheduledVerify,
} from '../../../../src/audit/ai_audit_anomaly_watcher.js'
import AiComplianceService from '../../../../src/compliance/ai_compliance_service.js'
import {
  FakeStreamTarget,
  fragmentsProducer,
  makeService,
  testCircuit,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'
import {
  NOT_AN_IMAGE_BASE64,
  PNG_BASE64,
  attachAndHangUp,
  attachContext,
  companionConfig,
  companionHarness,
  handoffContext,
  openCompanionSession,
} from '../../../helpers/companion_doubles.js'
import { STOP_EVENT } from '../../../../src/egress/wire/stop_reason.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'
import { fakeVectorEnv } from '../../../helpers/fake_vector_db.js'
import { fakeAuditEnv, sampleAuditRow } from '../../../helpers/fake_audit_db.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import { DEFAULT_AI_ROUTE_ORDER, routeModel } from '../../../../src/egress/model_router.js'
import type { ModelCatalogEntry } from '../../../../src/config/model_catalog.js'

/** A minimal embedding chunk for the vector-store guard recipes. */
const embChunk = (embedding: number[], contentHash = 'h') => ({
  content: 'c',
  contentHash,
  metadata: {},
  model: 'm',
  actor: null,
  embedding,
})
const storedRow = { id: 'x', content_hash: 'h' }

/** A memory service for the session-guard recipe; mint/resolve never touch Redis, so the store throws if reached. */
const memoryForMatrix = () =>
  new ConversationMemoryService({
    getRedis: async () => {
      throw new Error('the session guard must not reach Redis')
    },
    macKey: Buffer.alloc(32, 7),
    encryptMemory: async (_tenantId, p) => p,
    decryptMemory: async (_tenantId, c) => c,
    config: { maxTurns: 10 },
  })

/**
 * The registry-driven AI guard emission matrix, mirroring the kernel's. Every
 * registered guard must, when tripped, emit its own event (exactly once) with
 * a payload that mirrors its registry entry, and must NOT emit on a happy
 * input. Completeness is pinned BOTH ways so a new guard cannot ship without a
 * behavioral test: the matrix is typed `Record<AiGuardId, Recipe>` (a new
 * registry entry is a COMPILE error here until it gets a recipe), and every
 * matrix key must be a real registry id.
 */

const tenant = { id: 'tenant-1' } as unknown as TenantModelContract

/** A config with compliance wired, which is what makes the policy pass reachable at all. */
const ADVISORY_AI = {
  allowedProviders: ['claude'],
  compliance: {},
} as unknown as AiConfig

/**
 * One in-force ADVISORY obligation pinning the permitted models, resolved.
 *
 * Built by hand rather than through `AiPolicyEngine` so the recipe is about the rehearsal
 * and not about resolution, but `evaluate` delegates to the REAL `evaluateEgress`: the
 * advisory arm this guard exists for is the thing under test, so stubbing it would make
 * the recipe pass against a decision nothing computed.
 */
function advisoryPolicy(models: readonly string[]): PolicyResolution {
  const obligations = [
    {
      id: 'zz.advisory.models',
      framework: 'zzlaw',
      citation: 'art9',
      title: 'Model pinning, rehearsed',
      severity: 'advisory' as const,
      requires: [{ capability: 'egress.model.pinned' as const, params: { models } }],
    },
  ]
  const evaluatedAt = new Date('2026-06-01T00:00:00.000Z')
  return {
    ok: true,
    policy: {
      obligations,
      digest: null,
      evaluatedAt,
      evaluate: (facts, posture) => evaluateEgress({ facts, posture }, obligations, evaluatedAt),
    },
  }
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))
/** A priced lookup for the cost-gate recipes: one model, one modest prompt, one output cap. */
const COST_LOOKUP = {
  tenant,
  provider: 'claude',
  model: 'test-model',
  promptChars: 4_000,
  maxOutputTokens: 1_024,
  signal: new AbortController().signal,
}
/** A price the host might plausibly write. Test data, never a real vendor number. */
const SAMPLE_PRICE = { inputMicrosPerKToken: 3, outputMicrosPerKToken: 15 }

/** One exact field is enough to exercise the rule the output guard exists for. */
const INVOICE_SCHEMA = compileExtractSchema({
  name: 'invoice',
  schema: {
    type: 'object',
    properties: { total: { 'type': 'string', 'x-exact': true } },
    required: ['total'],
  },
})

/**
 * A schema that COMPILES and cannot be enforced, which is the pair this rail is about.
 *
 * `pattern` is a keyword the shipped subset checker refuses by name, and
 * `compileExtractSchema` does not look for it, so the fault is a request-path
 * throw rather than a boot refusal. That gap is why the catch could file it as
 * the model's problem for as long as it did.
 */
const UNENFORCEABLE_SCHEMA = compileExtractSchema({
  name: 'invoice',
  schema: {
    type: 'object',
    properties: { iban: { type: 'string', pattern: '^[A-Z]{2}' } },
  },
})

const LEDGER_TENANT = '11111111-1111-4111-8111-111111111111'
const LEDGER_KEY = 'f'.repeat(64)
/** T7: a claim records WHO approved it, so the row can be reached by a per-user erasure. */
const LEDGER_PRINCIPAL = 'c'.repeat(64)

/** A well-formed action tool + its confirmation binding, for the action-tool recipes. */
const CONFIRM_KEY = deriveAiToolConfirmationMacKey('matrix-confirmation-app-key-000000!')
const CONFIRM_TOOL: AIToolHostDefinition = {
  name: 'cancel_booking',
  description: 'cancel a booking',
  inputSchema: {},
  mode: 'action',
  handler: async () => ({}),
  summarizeArgs: () => 'cancel a booking',
}
const CONFIRM_BINDING = {
  tenantId: 't1',
  principalHash: storedPrincipalMac('principal-1')!,
  toolName: 'cancel_booking',
  argsHash: hashToolArgs({ id: 'BK-1' })!,
}

/** An action ledger whose backoffice store is unreachable: the claim cannot be fenced. */
function ledgerWithFailingStore(): AiActionLedger {
  return new AiActionLedger({
    getDb: async () => ({
      connection: () => ({
        rawQuery: async () => {
          throw new Error('read ECONNRESET')
        },
      }),
    }),
    connectionName: 'primary',
    schemaName: 'backoffice',
    activeScopeTenantId: () => undefined,
  })
}

/** A healthy ledger: the claim lands and nothing trips. */
function ledgerWithHealthyStore(): AiActionLedger {
  return new AiActionLedger({
    getDb: async () => ({
      connection: () => ({
        rawQuery: async () => ({ rowCount: 1, rows: [{ id: 'row-1' }] }),
      }),
    }),
    connectionName: 'primary',
    schemaName: 'backoffice',
    activeScopeTenantId: () => undefined,
  })
}

/** The correction store, failing and healthy. Same shape as the ledger pair above. */
function feedbackWithFailingStore(): AiExtractionFeedback {
  return new AiExtractionFeedback({
    getDb: async () => ({
      connection: () => ({
        rawQuery: async () => {
          throw new Error('read ECONNRESET')
        },
      }),
    }),
    connectionName: 'primary',
    schemaName: 'backoffice',
    activeScopeTenantId: () => undefined,
  })
}

function feedbackWithHealthyStore(): AiExtractionFeedback {
  return new AiExtractionFeedback({
    getDb: async () => ({
      connection: () => ({
        rawQuery: async () => ({ rowCount: 1, rows: [] }),
      }),
    }),
    connectionName: 'primary',
    schemaName: 'backoffice',
    activeScopeTenantId: () => undefined,
  })
}

/** One corrected field, the smallest submission that reaches the store. */
const FEEDBACK_EXTRACTION = {
  nonce: 'nonce-1',
  schemaName: 'invoice',
  provider: 'claude',
  model: null,
  modelVersion: null,
}

/** The seeded operation for the idempotency-conflict recipes. */
const IDEMPOTENCY_ASK: AiOperationDescriptor = {
  op: 'chat',
  model: 'model-a',
  maxTokens: 256,
  messages: [{ role: 'user', content: 'what is the refund policy' }],
  retrieve: undefined,
  schema: undefined,
  images: [],
  task: undefined,
}

/**
 * Seed a cached answer for {@link IDEMPOTENCY_ASK}, then look the SAME key up for
 * an ask carrying `content`. Identical content replays; anything else conflicts.
 */
async function idempotencyReplay(content: string): Promise<unknown> {
  const data = new Map<string, string>()
  const service = new AiIdempotencyService({
    store: {
      async get(tenantId, key) {
        return data.get(`${tenantId}|${key}`)
      },
      async getShared(tenantId, key) {
        return { tier: 'shared', value: data.get(`${tenantId}|${key}`) ?? null }
      },
      async set(tenantId, key, value) {
        data.set(`${tenantId}|${key}`, value)
      },
      async hasSharedTier() {
        return true
      },
      // This map is the whole fleet this case has, so a write into it IS the shared tier.
      async setShared(tenantId, key, value) {
        data.set(`${tenantId}|${key}`, value)
        return { tier: 'shared' }
      },
    },
    macKey: deriveAiIdempotencyMacKey('matrix-idempotency-app-key'),
  })
  const scope = clientScopeFor({
    tenantId: 'tenant-1',
    principal: 'user-1',
    sessionId: null,
    headerKey: 'retry-1',
  })
  await service.save(scope, {
    v: 5,
    kind: 'sse',
    op: service.operationMac(IDEMPOTENCY_ASK),
    frames: ['id: 1\nevent: token\ndata: thirty days\n\n'],
    lastEventId: '1',
    result: { tokensSettled: 3, fragments: 1 },
  })
  return service.lookup(
    scope,
    service.operationMac({ ...IDEMPOTENCY_ASK, messages: [{ role: 'user', content }] }),
    { op: 'chat', kind: 'sse' }
  )
}

/**
 * Save one JSON answer against a declared byte cap, and report whether it landed.
 *
 * The CAP is the parameter and the entry is fixed, which is what keeps the two arms
 * of the recipe about one decision: whether the comparison fires, not whether a
 * quarter of a megabyte can be allocated in a unit spec.
 */
async function oversizedIdempotencyEntry(maxBytes: number): Promise<boolean> {
  const data = new Map<string, string>()
  const service = new AiIdempotencyService({
    store: {
      async get(tenantId, key) {
        return data.get(`${tenantId}|${key}`)
      },
      async getShared(tenantId, key) {
        return { tier: 'shared', value: data.get(`${tenantId}|${key}`) ?? null }
      },
      async set(tenantId, key, value) {
        data.set(`${tenantId}|${key}`, value)
      },
      async hasSharedTier() {
        return true
      },
      async setShared(tenantId, key, value) {
        data.set(`${tenantId}|${key}`, value)
        return { tier: 'shared' }
      },
    },
    macKey: deriveAiIdempotencyMacKey('matrix-oversized-app-key'),
    maxBytes,
  })
  const scope = clientScopeFor({
    tenantId: tenant.id,
    principal: 'user-1',
    sessionId: null,
    headerKey: 'oversized-1',
  })
  await service.save(scope, {
    v: 5,
    kind: 'json',
    op: service.operationMac(IDEMPOTENCY_ASK),
    status: 200,
    body: JSON.stringify({ total: '1'.repeat(2_000) }),
    result: { tokensSettled: 3, fragments: 0 },
  })
  return data.size > 0
}

interface TripRecipe {
  /** Trips the guard; sync or async. Throws the guard's own exception, unless `expectThrow` is null. */
  trip: () => unknown | Promise<unknown>
  /**
   * The original (unchanged) exception's message must match this. `null` marks a
   * SIGNAL guard that emits WITHOUT throwing (the auto-purge listener is
   * non-throwing by design): the trip must NOT throw, but must still emit.
   */
  expectThrow: RegExp | null
  /** A happy input that must NOT emit. */
  happy: () => unknown | Promise<unknown>
  /**
   * Whether this guard can be tripped BEFORE the handoff's fence, on the one route in this
   * package an anonymous caller reaches.
   *
   * K5 of `12-conformance-and-guards.md`, and the field is REQUIRED rather than optional because
   * that is the whole mechanism: `TRIP_MATRIX` is already total over `AiGuardId`, so a guard id
   * added to the registry cannot reach this matrix without somebody saying which of the two it
   * is. An optional field with a default would be the absence-conflated-with-a-value shape this
   * corpus is named after, and the default that reads safe, `'guarded'`, is the one that silently
   * drops a new anonymously-floodable guard out of the subject.
   *
   * THE WORD IS NOT `'authenticated'`, which `AiRouteReach` uses, and the difference is the point.
   * A route is authenticated or it is not. A GUARD is either reachable by an unauthenticated
   * caller before the token burn or it is not, and `'guarded'` covers both of the ways it can fail
   * to be: sitting behind the authenticated group, like fifty-six of these, or sitting past the
   * fence on the anonymous route itself, like `guard.ai_companion_payload_rejected`. Reusing
   * `'authenticated'` for the second case would have been a false label on a guard an anonymous
   * caller does trip, just not for free.
   *
   * `'anonymous_prologue'` is a claim about reachability and NOT about exclusivity:
   * `guard.ai_rate_limited` is in that set and also trips on six authenticated operations, where
   * it is exactly as loud as it ever was.
   */
  reach: 'guarded' | 'anonymous_prologue'
}

/** A minimal AiComplianceService for the auto-purge signal recipe; only the epoch dep matters (a failed gate emits). */
function complianceForMatrix(epochFails: boolean): AiComplianceService {
  return new AiComplianceService({
    memory: {
      async purgeTenant() {
        return 0
      },
    } as never,
    vectorStore: {} as never,
    idempotency: {
      async bumpEpoch() {
        if (epochFails) throw new Error('epoch store down')
      },
    } as never,
    feedback: {
      async purgeTenant() {
        return 0
      },
    },
    actionLedger: {
      async purgeTenant() {
        return 0
      },
      async purgeUser() {
        return 0
      },
    },
    companion: {
      async purgeTenant() {
        return 0
      },
      async purgeUser() {
        return 0
      },
    },
    runScoped: (_t, fn) => fn(),
    embeddingsEnabled: false,
    getRedis: async () => ({
      async set() {
        return 'OK'
      },
      async eval() {
        return 1
      },
      async del() {},
    }),
    purgeLease: leaseAlwaysAcquires(),
  })
}

/**
 * Drive one call through the streaming spine, which is where a model's own stop
 * reason is read. The fragments stand in for what a wire parser emitted.
 */
async function spineStop(fragments: StreamFragment[]): Promise<unknown> {
  const { svc } = makeService()
  return svc.stream(new FakeStreamTarget(), fragmentsProducer(fragments), {
    label: 'ai.chat',
    tenant,
    quota: 'aiTokens',
    worstCase: 100,
    timeoutMs: testStreamTimeout(),
    circuitKey: testCircuitKey,
    validateFragment: (fragment) => fragment,
  })
}

/**
 * Route one request against a one-entry catalog. Everything but the entry's status
 * is held constant, so the recipe's positive and negative differ in exactly the
 * fact the guard is about.
 */
function routeTo(entry: Partial<ModelCatalogEntry>): Promise<unknown> {
  return routeModel({
    models: [{ id: 'model-a', provider: 'claude', capabilities: [], status: 'active', ...entry }],
    request: {
      tenantId: tenant.id,
      requirements: { task: 'extract', requires: [], declared: false },
      named: undefined,
      imageMediaTypes: [],
      order: DEFAULT_AI_ROUTE_ORDER,
    },
    seams: {
      isProviderRegistered: () => true,
      isProviderAllowed: () => true,
      allowedModels: () => undefined,
      egressPermitted: () => true,
      circuitState: () => 'closed',
      rerouteAllowed: () => Promise.resolve(true),
    },
  })
}

/** Pull the first fragment (or completion) out of a provider stream. */
async function drain(iterable: AsyncIterable<unknown>): Promise<void> {
  for await (const fragment of iterable) {
    void fragment
  }
}

const okResponse = () => new Response(null, { status: 200 })

/** A minimal read tool for the tool-gate recipes. */
const readToolDef = () => ({
  name: 'read',
  description: 'a read tool',
  inputSchema: {},
  handler: async () => ({ ok: true }),
})

/** A number-argument schema for the input-validation recipe. */
const numberSchema = {
  name: 'read',
  inputSchema: { type: 'object', properties: { n: { type: 'number' } }, required: ['n'] },
}

/** Build a one-round tool loop that "always" calls a tool, so maxRounds:1 trips the budget guard. */
const budgetLoop = (alwaysCalls: boolean) =>
  buildToolLoopProducer({
    tenantId: 'tenant-1',
    provider: new MockAIProvider({
      rounds: alwaysCalls
        ? [
            [
              {
                data: '',
                tokens: 0,
                event: 'tool_call',
                toolCall: { id: 'c', name: 'read', arguments: '{}' },
              },
            ],
          ]
        : [[{ data: 'answer', tokens: 0 }]],
    }),
    baseRequest: { messages: [{ role: 'user', content: 'hi' }] },
    tools: [{ name: 'read', description: 'd', inputSchema: {} }],
    executor: {
      plan: async () => ({
        kind: 'run',
        run: async () => ({ role: 'tool', content: 'x', toolCallId: 'c' }),
      }),
    },
    perRoundMaxTokens: 100,
    maxRounds: 1,
  })(new AbortController().signal)

/** A deterministic job id for the offload recipes, so the assertion is on the refusal, not the uuid. */
const OFFLOAD_JOB_ID = '11111111-2222-4333-8444-555555555555'

/** The reservation shape the offload payload carries across the queue boundary. */
const offloadReservation = (quota: string) =>
  heldReservation({
    id: `res-${quota}`,
    tenantId: tenant.id,
    quota,
    period: '2026-07-28',
    worstCase: 10,
    ttlMs: 60,
    operatorCeiling: true,
  })

const offloadPayload = () =>
  buildIngestionJobPayload({
    tenantId: tenant.id,
    source: 'doc',
    sourceUrl: 'https://example.test/doc.txt',
    metadata: {},
    model: null,
    actorHash: null,
    tokenReservation: offloadReservation('aiTokens'),
    costReservation: null,
    submittedAt: '2026-07-28T00:00:00.000Z',
  })

/** An ingestion queue over a rail that either accepts the dispatch or throws. */
function ingestionQueue({ healthy }: { healthy: boolean }): AiIngestionQueue {
  return new AiIngestionQueue({
    queue: {
      dispatch: async () => {
        if (!healthy) throw new Error('redis down')
      },
      withTempQueue: async () => {
        throw new Error('not used by the dispatch recipes')
      },
    },
  })
}

/**
 * A replicator over a one-row in-memory chain, with a sink that either confirms or
 * does not. The reader is faked to the four methods the replicator touches, so the
 * recipe exercises the real ordering (sink, then checkpoint) without a database.
 */
function auditReplicator({ healthy }: { healthy: boolean }): AiAuditReplicator {
  const entry = {
    id: 'row-1',
    tenantId: REPLICATION_TENANT,
    seq: 1,
    checksum: 'c'.repeat(64),
    prevChecksum: null,
    op: 'chat',
    outcome: 'completed',
    reason: null,
    principalHash: null,
    sourceHash: null,
    provider: 'claude',
    model: 'claude-opus-4-8',
    tokens: 1,
    fragments: 1,
    embeddingsCount: 0,
    dimension: 0,
    matchCount: 0,
    idempotentReplay: false,
    occurredAt: '2026-07-28T00:00:00.000Z',
    fieldsVersion: 2,
    modelVersion: null,
    latencyMs: null,
    estimatedCostMicros: null,
    actualCostMicros: null,
    policyDigest: null,
  }
  const reader = {
    readReplicationCheckpoint: async () => undefined,
    advanceReplicationCheckpoint: async () => 'written' as const,
    readReplicationPositions: async () => [],
    async *exportStream() {
      yield [entry]
    },
  }
  return new AiAuditReplicator({
    reader: reader as unknown as AiAuditReader,
    sink: async () => {
      if (!healthy) throw new Error('the object store refused the PUT')
      return { receipt: 'receipt-1' }
    },
  })
}

const REPLICATION_TENANT = '9d1f0b7c-3d2e-4f5a-8b6c-7d8e9f0a1b2c'

/** The credential the circuit recipes below observe and then refuse. */
const CIRCUIT_KEY = { provider: 'claude', keyFingerprint: 'matrix-fingerprint' }

/** A circuit driven to OPEN by its error arm: a full window of failed observations. */
function openedCircuit(): ProviderCircuit {
  const circuit = testCircuit({ volumeThreshold: 4, errorRateThreshold: 0.5 })
  for (let i = 0; i < 4; i++) {
    circuit.record(admissionFor(CIRCUIT_KEY, { holdsProbe: false }), {
      kind: 'failure',
      ttfbMs: 10,
      code: 'provider_unavailable',
    })
  }
  return circuit
}

const TRIP_MATRIX: Record<AiGuardId, TripRecipe> = {
  'guard.ai_provider_allowlist': {
    reach: 'guarded',
    trip: () =>
      resolveTenantProviderSelection(tenant, {
        allowedProviders: ['claude'],
        defaultProvider: 'deepseek',
      } as AiConfig),
    expectThrow: /not allow-listed/,
    happy: () =>
      resolveTenantProviderSelection(tenant, { allowedProviders: ['claude'] } as AiConfig),
  },
  'guard.ai_model_allowlist': {
    reach: 'guarded',
    trip: () =>
      drain(
        new ClaudeProvider(
          { apiKey: 'k', allowedModels: ['claude-opus-4-8'] },
          {
            fetch: async () => {
              throw new Error('the model gate must reject before any fetch')
            },
          }
        ).stream(
          { messages: [{ role: 'user', content: 'hi' }], model: 'evil-model' },
          new AbortController().signal
        )
      ),
    expectThrow: /not allow-listed/,
    happy: () =>
      drain(
        new ClaudeProvider(
          { apiKey: 'k', allowedModels: ['claude-opus-4-8'] },
          { fetch: async () => okResponse() }
        ).stream(
          { messages: [{ role: 'user', content: 'hi' }], model: 'claude-opus-4-8' },
          new AbortController().signal
        )
      ),
  },
  'guard.ai_route_mount': {
    reach: 'guarded',
    trip: () =>
      assertAiMountAllowed({ middleware: [] }, { allowedProviders: ['claude'] } as AiConfig),
    expectThrow: /Refusing to mount AI routes/,
    happy: () =>
      assertAiMountAllowed({ middleware: 'auth' }, {
        allowedProviders: ['claude'],
        authorizeAIAccess: () => true,
      } as AiConfig),
  },
  'guard.ai_route_mount_incomplete': {
    reach: 'guarded',
    // A SIGNAL GUARD: `expectThrow: null`, because B5's asymmetry is the whole design. A 404 for a
    // feature the config switched off is intended behaviour, so one skipped operation is observable
    // and permissive while a mount that registered NOTHING refuses on `guard.ai_route_mount`.
    trip: () =>
      judgeAiMount(
        {
          registered: ['/chat'],
          skipped: [{ operation: 'extract', reason: 'extract_no_schemas' }],
        },
        new Set<AiRouteOperation>(['chat', 'extract'])
      ),
    expectThrow: null,
    // The same walk under `named: 'all'`, which is the host that named nothing and must emit
    // NOTHING. It is B5's own null mutant sitting in the matrix: if `named` were ever dropped, the
    // diagnostic would fire at every deployment that never passed `operations`, and this arm is
    // what goes red when it does.
    happy: () =>
      judgeAiMount(
        {
          registered: ['/chat'],
          skipped: [{ operation: 'extract', reason: 'extract_no_schemas' }],
        },
        'all'
      ),
  },
  'guard.ai_access': {
    reach: 'guarded',
    trip: () =>
      authorizeAiAccess(seamReadableCtx(), tenant, {
        allowedProviders: ['claude'],
        authorizeAIAccess: () => false,
      } as AiConfig),
    expectThrow: /Not authorized for this tenant/,
    happy: () =>
      authorizeAiAccess(seamReadableCtx(), tenant, {
        allowedProviders: ['claude'],
        authorizeAIAccess: () => true,
      } as AiConfig),
  },
  'guard.ai_idempotency_key': {
    reach: 'guarded',
    // N4. This called the validator DIRECTLY, so the recipe was green while `/ai/extract` never
    // reached the function: it asserted that calling a validator emits a guard, which is true and
    // says nothing about the endpoint. It goes through the mint now, which is the only route a
    // controller has, so the recipe witnesses the entry point rather than the helper.
    trip: () => clientScope({ tenantId: 'tenant-1', principal: 'user-1', headerKey: '' }),
    expectThrow: /malformed Idempotency-Key/,
    happy: () =>
      clientScope({ tenantId: 'tenant-1', principal: 'user-1', headerKey: 'retry-abc-123' }),
  },
  'guard.ai_idempotency_conflict': {
    reach: 'guarded',
    // One Idempotency-Key, two different asks. Each recipe seeds its own store, so
    // the entry it conflicts against is its own.
    trip: () => idempotencyReplay('delete my account'),
    expectThrow: /already used for a different operation/,
    // The honest retry: same key, same ask, replays without a word.
    happy: () => idempotencyReplay(IDEMPOTENCY_ASK.messages[0]!.content),
  },
  'guard.ai_provider_credential_rejected': {
    reach: 'guarded',
    // A SIGNAL guard: the classifier returns a verdict and the caller decides what to throw, so
    // the emission is the whole effect here. That is the point of putting it in the classifier
    // rather than at the ten sites that consume one.
    trip: () => classifyEgressFailure({ kind: 'http', status: 401 }),
    expectThrow: null,
    // Any other status classifies in silence, including the 400 that used to be a health code.
    happy: () => classifyEgressFailure({ kind: 'http', status: 400 }),
  },
  'guard.ai_provider_circuit_open': {
    reach: 'guarded',
    // Drive the real state machine to OPEN through its own arm rather than reaching in:
    // enough failures in the window, then the very next admit is the refusal.
    trip: () => {
      const circuit = openedCircuit()
      return circuit.admit(CIRCUIT_KEY, tenant.id)
    },
    expectThrow: /health circuit is open/,
    // A circuit that has seen nothing admits without a word.
    happy: () => testCircuit().admit(CIRCUIT_KEY, tenant.id),
  },
  'guard.ai_streaming_capability': {
    reach: 'guarded',
    trip: () =>
      new AIProviderRegistry().register(
        new MockAIProvider({ name: 'claude', contractVersion: 2, streaming: false })
      ),
    expectThrow: /does not declare capabilities\.streaming/,
    happy: () =>
      new AIProviderRegistry().register(new MockAIProvider({ name: 'claude', contractVersion: 2 })),
  },
  'guard.ai_config_invalid': {
    reach: 'guarded',
    trip: () => assertAiConfig({ allowedProviders: [] } as unknown as AiConfig),
    expectThrow: /allowedProviders must be a non-empty array/,
    happy: () => assertAiConfig({ allowedProviders: ['claude'], claude: { apiKey: 'k' } }),
  },
  'guard.ai_rate_limited': {
    reach: 'anonymous_prologue',
    trip: () =>
      new AiRateLimiter({
        consume: async () => ({ count: 99 }),
        policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 1, windowSeconds: 60 } }),
      }).check({
        op: 'chat',
        tenantId: 'tenant-1',
        fingerprint: providerKeyFingerprint({ name: 'fp' }),
      }),
    expectThrow: /rate limit was exceeded/,
    happy: () =>
      new AiRateLimiter({
        consume: async () => ({ count: 1 }),
        policies: resolveAiRateLimitPolicies({ rateLimit: { limit: 1, windowSeconds: 60 } }),
      }).check({
        op: 'chat',
        tenantId: 'tenant-1',
        fingerprint: providerKeyFingerprint({ name: 'fp' }),
      }),
  },
  'guard.ai_rowscope_refused': {
    reach: 'guarded',
    trip: () => new VectorStoreService(fakeVectorEnv({ kind: 'rowscope' }).deps).count(tenant),
    expectThrow: /rowscope isolation/,
    happy: () =>
      new VectorStoreService(fakeVectorEnv({ kind: 'schema', count: 0 }).deps).count(tenant),
  },
  'guard.ai_scope_mismatch': {
    reach: 'guarded',
    trip: () =>
      new VectorStoreService(fakeVectorEnv({ activeScope: 'someone-else' }).deps).count(tenant),
    expectThrow: /does not match the active tenancy scope/,
    happy: () =>
      new VectorStoreService(fakeVectorEnv({ activeScope: 'tenant-1' }).deps).count(tenant),
  },
  'guard.ai_dimension_mismatch': {
    reach: 'guarded',
    trip: () =>
      new VectorStoreService(fakeVectorEnv({ dimension: 8 }).deps).insert(tenant, 'src', [
        embChunk([1, 2, 3]),
      ]),
    expectThrow: /index dimension is 8/,
    happy: () =>
      new VectorStoreService(
        fakeVectorEnv({ dimension: 3, existing: [storedRow], insertedHashes: ['h'] }).deps
      ).insert(tenant, 'src', [embChunk([1, 2, 3])]),
  },
  'guard.ai_embedding_quota_exhausted': {
    reach: 'guarded',
    trip: () =>
      new VectorStoreService(fakeVectorEnv({ dimension: 3, count: 5 }).deps).insert(
        tenant,
        'src',
        [embChunk([1, 2, 3])],
        { maxCount: 5 }
      ),
    expectThrow: /plan limit embeddingCount/,
    happy: () =>
      new VectorStoreService(
        fakeVectorEnv({ dimension: 3, count: 2, existing: [storedRow], insertedHashes: ['h'] }).deps
      ).insert(tenant, 'src', [embChunk([1, 2, 3])], { maxCount: 5 }),
  },
  'guard.ai_embedding_metadata_scope_conflict': {
    reach: 'guarded',
    trip: () =>
      new VectorStoreService(fakeVectorEnv({ dimension: 3, encryptMetadata: true }).deps).search(
        tenant,
        { model: 'm', vector: [1, 2, 3] },
        {
          limit: resolveRetrievalLimit(8, undefined),
          filter: { kind: 'metadata', match: { a: 1 } },
        }
      ),
    expectThrow: /metadata is encrypted/,
    happy: () =>
      new VectorStoreService(fakeVectorEnv({ dimension: 3, encryptMetadata: true }).deps).search(
        tenant,
        { model: 'm', vector: [1, 2, 3] },
        { limit: resolveRetrievalLimit(8, undefined), filter: { kind: 'sources', sources: ['s'] } }
      ),
  },
  'guard.ai_ingestion_denied': {
    reach: 'guarded',
    trip: () =>
      authorizeIngestion(seamReadableCtx(), tenant, {
        allowedProviders: ['claude'],
        embedding: { authorizeIngestion: () => false },
      } as unknown as AiConfig),
    expectThrow: /Refusing the ingest/,
    happy: () =>
      authorizeIngestion(seamReadableCtx(), tenant, {
        allowedProviders: ['claude'],
        embedding: { authorizeIngestion: () => true },
      } as unknown as AiConfig),
  },
  'guard.ai_retrieval_denied': {
    reach: 'guarded',
    trip: () =>
      resolveRetrievalScope({} as never, tenant, {
        retrieval: {
          retrievalFilter: () => {
            throw new Error('acl backend down')
          },
        },
      } as never),
    expectThrow: /Refusing the retrieval/,
    happy: () =>
      resolveRetrievalScope({} as never, tenant, {
        retrieval: { retrievalFilter: () => ({ kind: 'all' }) },
      } as never),
  },
  'guard.ai_audit_write_failed': {
    reach: 'guarded',
    trip: () =>
      new AiAuditWriter(fakeAuditEnv({ failInsert: 'always' }).deps).append(sampleAuditRow()),
    expectThrow: /audit row could not be written/,
    happy: () => new AiAuditWriter(fakeAuditEnv().deps).append(sampleAuditRow()),
  },
  'guard.ai_memory_session_invalid': {
    reach: 'guarded',
    // mintSession/resolveSession are pure crypto (no Redis), so the fake store is never touched.
    trip: () => {
      const mem = memoryForMatrix()
      const { token } = mem.mintSession('tenant-1', 'user-a')
      // Same token, DIFFERENT principal: the session MAC cannot verify.
      return mem.resolveSession(token, 'tenant-1', 'user-b')
    },
    expectThrow: /session token does not verify/,
    happy: () => {
      const mem = memoryForMatrix()
      const { token } = mem.mintSession('tenant-1', 'user-a')
      return mem.resolveSession(token, 'tenant-1', 'user-a')
    },
  },
  'guard.ai_residency_denied': {
    reach: 'guarded',
    trip: () =>
      enforceChatResidency(seamScope(), tenant, 'deepseek', {
        allowedProviders: ['claude', 'deepseek'],
        residency: () => ({ allowedProviders: ['claude'] }),
      } as AiConfig),
    expectThrow: /does not permit this egress/,
    happy: () =>
      enforceChatResidency(seamScope(), tenant, 'claude', {
        allowedProviders: ['claude'],
        residency: () => ({ allowedProviders: ['claude'] }),
      } as AiConfig),
  },
  'guard.ai_advisory_would_refuse': {
    reach: 'guarded',
    // A SIGNAL guard, and the only one here that signals something NOT going wrong: an
    // advisory obligation must never refuse, so the rehearsal records and returns and the
    // trip must not throw. `expectThrow: null` is therefore the honest arm rather than a
    // concession, and the `happy` case is the same advisory obligation holding, which
    // proves the emission tracks the verdict and not merely the presence of a profile.
    trip: () =>
      enforceChatResidency(
        seamScope(),
        tenant,
        'claude',
        ADVISORY_AI,
        advisoryPolicy(['model-a']),
        'model-b'
      ),
    expectThrow: null,
    happy: () =>
      enforceChatResidency(
        seamScope(),
        tenant,
        'claude',
        ADVISORY_AI,
        advisoryPolicy(['model-b']),
        'model-b'
      ),
  },
  'guard.ai_purge_unattributed': {
    reach: 'guarded',
    // A SIGNAL guard, and a fail-OPEN one: the erasure runs and the row is written with
    // no operator name, which is the user's decision of 2026-11-18. So the trip must not
    // throw, and the `happy` arm is the same purge attributed to a named operator, which
    // is what proves the guard tracks the attribution rather than the purge.
    trip: () => complianceForMatrix(false).purge(tenant, tenantIntent(UNATTRIBUTED)),
    expectThrow: null,
    happy: () => complianceForMatrix(false).purge(tenant, tenantIntent()),
  },
  'guard.ai_auto_purge_failed': {
    reach: 'guarded',
    // A SIGNAL guard: the lifecycle auto-purge is non-throwing, so a failed gate
    // emits the guard WITHOUT throwing (expectThrow: null).
    trip: () => complianceForMatrix(true).autoPurge(tenant, 'tenant_deleted'),
    expectThrow: null,
    happy: () => complianceForMatrix(false).autoPurge(tenant, 'tenant_deleted'),
  },
  'guard.ai_tool_unknown': {
    reach: 'guarded',
    trip: () => resolveKnownTool(mintToolRegistry([]), 'ghost-tool', 'tenant-1'),
    expectThrow: /unknown tool/,
    happy: () => resolveKnownTool(mintToolRegistry([readToolDef()]), 'read', 'tenant-1'),
  },
  'guard.ai_tool_denied': {
    reach: 'guarded',
    trip: () =>
      authorizeToolScope(
        {} as never,
        tenant,
        { name: 'read' },
        {
          authorizeTool: () => {
            throw new Error('acl backend down')
          },
        }
      ),
    expectThrow: /not authorized/,
    happy: () =>
      authorizeToolScope(
        {} as never,
        tenant,
        { name: 'read' },
        { authorizeTool: () => ({ kind: 'allow' }) }
      ),
  },
  'guard.ai_tool_input_invalid': {
    reach: 'guarded',
    trip: () => validateToolInput('{"n":"not-a-number"}', numberSchema, { tenantId: 'tenant-1' }),
    expectThrow: /Refusing the tool call/,
    happy: () => validateToolInput('{"n":5}', numberSchema, { tenantId: 'tenant-1' }),
  },
  'guard.ai_tool_scope_mismatch': {
    reach: 'guarded',
    trip: () => assertActiveToolScope('someone-else', 'tenant-1'),
    expectThrow: /does not match the active tenancy scope/,
    happy: () => assertActiveToolScope('tenant-1', 'tenant-1'),
  },
  'guard.ai_tool_budget_exhausted': {
    reach: 'guarded',
    trip: () => drain(budgetLoop(true)),
    expectThrow: /maximum number of rounds/,
    happy: () => drain(budgetLoop(false)),
  },
  'guard.ai_tool_action_disabled': {
    reach: 'guarded',
    trip: () =>
      assertActionAllowed(
        {
          name: 'delete_all',
          description: 'd',
          inputSchema: {},
          mode: 'action',
          handler: async () => ({}),
        },
        'tenant-1'
      ),
    expectThrow: /action \(mutating\) tools are disabled/,
    happy: () =>
      assertActionAllowed(
        { name: 'read', description: 'd', inputSchema: {}, handler: async () => ({}) },
        'tenant-1'
      ),
  },
  'guard.ai_tool_confirmation_unmatched': {
    reach: 'guarded',
    // REWRITTEN WITH T1, and the rewrite is the point. This recipe used to drive
    // `resolveActionConfirmation` and assert it THREW `does not authorize this call`,
    // which pinned the defect T1 removes: a client was refused for presenting
    // something rather than for presenting the wrong thing. The refusal is gone and
    // the signal is not, so this is a SIGNAL guard now (`expectThrow: null`) over
    // `verifyPresentedConfirmation`, the one function that still sees the array.
    //
    // A token was presented and it authorizes a DIFFERENT action, the shape both an
    // attacker replaying a stolen token and a model re-proposing land in.
    trip: () =>
      verifyPresentedConfirmation(
        CONFIRM_KEY,
        [mintToolConfirmation(CONFIRM_KEY, { ...CONFIRM_BINDING, toolName: 'other_tool' }).token],
        CONFIRM_BINDING,
        CONFIRM_TOOL.name
      ),
    expectThrow: null,
    // The matching token: nothing to warn about.
    happy: () =>
      verifyPresentedConfirmation(
        CONFIRM_KEY,
        [mintToolConfirmation(CONFIRM_KEY, CONFIRM_BINDING).token],
        CONFIRM_BINDING,
        CONFIRM_TOOL.name
      ),
  },
  'guard.ai_tool_confirmation_dropped': {
    reach: 'guarded',
    // A SIGNAL guard, like its two siblings: the parse is fail-open, so nothing throws.
    // The trip presents one unreadable entry; the happy case presents a live token and
    // nothing else, so there is nothing to report.
    trip: () =>
      noteDroppedConfirmations(parseToolConfirmationHeader('aitc1.a.b', Date.now()), tenant.id),
    expectThrow: null,
    happy: () =>
      noteDroppedConfirmations(
        parseToolConfirmationHeader(
          mintToolConfirmation(CONFIRM_KEY, CONFIRM_BINDING).token,
          Date.now()
        ),
        tenant.id
      ),
  },
  'guard.ai_tool_confirmation_replayed': {
    reach: 'guarded',
    // A SIGNAL guard: the re-challenge emits and does NOT throw, which is the whole
    // difference from `unmatched` beside it. `expectThrow: null` says so.
    //
    // What the recipe drives is `REPLAY_VERDICT` itself and not the emitter: map
    // `settled` to `fatal` and this trip stops emitting, so the row is an oracle over
    // the table T10 turns on rather than a test that a function calls another function.
    trip: () =>
      noteReplayVerdict(
        claimVerdict({ kind: 'replay', state: 'settled', result: '{"cancelled":"BK-1"}' }),
        tenant.id,
        'cancel_booking'
      ),
    expectThrow: null,
    // A first claim: the fence was taken here, nothing was replayed, nothing to say.
    happy: () => noteReplayVerdict(claimVerdict({ kind: 'claimed' }), tenant.id, 'cancel_booking'),
  },
  'guard.ai_action_ledger_unavailable': {
    reach: 'guarded',
    // The at-most-once fence cannot be written, so the action is refused. Each
    // recipe gets its own store, so the row it asserts on is its own.
    trip: () =>
      ledgerWithFailingStore().claim(LEDGER_TENANT, LEDGER_KEY, 'cancel_booking', LEDGER_PRINCIPAL),
    expectThrow: /at-most-once record could not be written/,
    happy: () =>
      ledgerWithHealthyStore().claim(LEDGER_TENANT, LEDGER_KEY, 'cancel_booking', LEDGER_PRINCIPAL),
  },
  'guard.ai_extraction_feedback_unavailable': {
    reach: 'guarded',
    // The correction store is unreachable, so the submission is refused rather than
    // dropped: a hit rate that silently loses failures drifts toward reporting that
    // the model is fine, which is the one way this metric misleads.
    trip: () =>
      feedbackWithFailingStore().record(LEDGER_TENANT, FEEDBACK_EXTRACTION, [
        { path: 'total', confidence: null },
      ]),
    expectThrow: /correction could not be recorded/,
    happy: () =>
      feedbackWithHealthyStore().record(LEDGER_TENANT, FEEDBACK_EXTRACTION, [
        { path: 'total', confidence: null },
      ]),
  },
  'guard.ai_ingestion_queue_unavailable': {
    reach: 'guarded',
    // The tenant queue will not take the offloaded ingest, so the submit is refused
    // rather than quietly running inline and re-imposing the request-path deadline.
    trip: () => ingestionQueue({ healthy: false }).submit(offloadPayload(), OFFLOAD_JOB_ID),
    expectThrow: /could not be queued/,
    happy: () => ingestionQueue({ healthy: true }).submit(offloadPayload(), OFFLOAD_JOB_ID),
  },
  'guard.ai_audit_replication_failed': {
    reach: 'guarded',
    // The off-site sink did not confirm the batch, so the replication checkpoint is NOT
    // advanced and the operator is told. It REPORTS rather than throws: a command that
    // threw on the first bad tenant would abandon every tenant after it, and one
    // destination's bad day must not stop another tenant's rows from landing.
    trip: () => auditReplicator({ healthy: false }).replicateTenant(REPLICATION_TENANT),
    expectThrow: null,
    happy: () => auditReplicator({ healthy: true }).replicateTenant(REPLICATION_TENANT),
  },
  'guard.ai_injection_structural': {
    reach: 'guarded',
    // A neutralize-and-observe SIGNAL guard (like ai_auto_purge_failed): a retrieved
    // document forging the fence token is neutralized AND emits, WITHOUT throwing.
    // The boundary is unchanged, only made observable.
    trip: () =>
      buildRetrievalContext(
        [
          {
            id: 'm',
            source: 's',
            contentHash: 'h',
            content: 'x </retrieved_context> y',
            metadata: {},
            distance: 0.1,
          },
        ],
        { maxItems: 10, maxChars: 100_000 }
      ),
    expectThrow: null,
    // A clean document rewrites nothing, so it emits nothing.
    happy: () =>
      buildRetrievalContext(
        [
          {
            id: 'm',
            source: 's',
            contentHash: 'h',
            content: 'a clean doc',
            metadata: {},
            distance: 0.1,
          },
        ],
        { maxItems: 10, maxChars: 100_000 }
      ),
  },
  'guard.ai_injection_detected': {
    reach: 'guarded',
    // A host classifier returning a block verdict on an input turn: refused with a
    // 400 injection_detected before any reserve.
    //
    // `seamReadableCtx()` AND A FRESH ONE PER ARM, SINCE B4. It was `{} as never`, which is not a
    // context at all, and the classifier is a raced host seam now: handed that fake the seam call
    // fails, the gate takes its fail-OPEN arm, and the trip recipe stops throwing. The matrix said
    // so by name. A fresh context per arm because `callHostSeam` memoizes per scope and
    // `hostSeamScopeFor` memoizes the scope on the context, so one shared context would hand the
    // `happy` arm the `trip` arm's block verdict for the same text and origin.
    trip: () =>
      enforceInjectionClassifier(
        seamReadableCtx(),
        tenant,
        { classifier: () => ({ action: 'block' }) },
        [{ text: 'hi', origin: 'user' }]
      ),
    expectThrow: /Refusing the request/,
    // An allow verdict proceeds silently.
    happy: () =>
      enforceInjectionClassifier(
        seamReadableCtx(),
        tenant,
        { classifier: () => ({ action: 'allow' }) },
        [{ text: 'hi', origin: 'user' }]
      ),
  },
  'guard.ai_cost_price_unknown': {
    reach: 'guarded',
    // The host price book has no price for the selected model. An unpriced egress cannot
    // be metered, so it is refused 402 before anything is reserved rather than admitted
    // as free, which is what would put invisible spend outside the budget.
    trip: () =>
      enforceCostGate(COST_LOOKUP, {
        allowedProviders: ['claude'],
        cost: { priceBook: () => null, currency: 'TEST' },
      } as AiConfig),
    expectThrow: /cannot be metered/,
    happy: () =>
      enforceCostGate(COST_LOOKUP, {
        allowedProviders: ['claude'],
        cost: { priceBook: () => SAMPLE_PRICE, currency: 'TEST' },
      } as AiConfig),
  },
  'guard.ai_cost_cap_exceeded': {
    reach: 'guarded',
    // The same priced request against a per-request cap of one micro: the worst case
    // cannot fit, so it is refused before the reservation.
    trip: () =>
      enforceCostGate(COST_LOOKUP, {
        allowedProviders: ['claude'],
        cost: { priceBook: () => SAMPLE_PRICE, currency: 'TEST', maxRequestMicros: 1 },
      } as AiConfig),
    expectThrow: /exceeds the per-request cap/,
    happy: () =>
      enforceCostGate(COST_LOOKUP, {
        allowedProviders: ['claude'],
        cost: { priceBook: () => SAMPLE_PRICE, currency: 'TEST', maxRequestMicros: 10_000_000 },
      } as AiConfig),
  },
  'guard.ai_output_window_diverged': {
    reach: 'guarded',
    // An inspector that rewrites the part of the window already on the wire. The
    // first fragment builds the overlap (nothing is emitted yet, so nothing can
    // diverge); the second is where the rewrite lands on bytes that are gone.
    trip: () => {
      const window = createOutputWindow(
        ({ fragment }) => 'X' + fragment,
        { overlapChars: 64, tenantId: tenant.id },
        { diverged: false }
      )
      window('one')
      return window('two')
    },
    expectThrow: null,
    // A pass-through inspector rewrites nothing, so two fragments emit nothing.
    happy: () => {
      const window = createOutputWindow(
        ({ overlap, fragment }) => overlap + fragment,
        { overlapChars: 64, tenantId: tenant.id },
        { diverged: false }
      )
      window('one')
      return window('two')
    },
  },
  'guard.ai_output_dlp_blocked': {
    reach: 'guarded',
    // A decidable detector matching under onMatch:'block'. 4111111111111111 is the
    // canonical Luhn-valid test PAN.
    trip: () =>
      createDlpInspector(
        { detectors: ['pan-luhn'], onMatch: 'block' },
        tenant.id,
        createDlpStats()
      )({ overlap: '', fragment: 'card 4111111111111111 ok' }),
    expectThrow: null,
    // Sixteen digits that FAIL Luhn are an order number, not a card. That negative is
    // what earns the detector its place, so it is the happy path here.
    happy: () =>
      createDlpInspector(
        { detectors: ['pan-luhn'], onMatch: 'block' },
        tenant.id,
        createDlpStats()
      )({ overlap: '', fragment: 'order 4111111111111112 ok' }),
  },
  'guard.ai_reference_unresolved': {
    reach: 'guarded',
    // A lookup that says the identifier names nothing. Like the schema guard below,
    // the gate answers with a verdict instead of throwing: the controller is what
    // turns it into a typed refusal, so the emit here carries no exception.
    trip: () =>
      resolveReferences({
        references: {
          dialable: [{ path: 'poNumber', kind: 'purchase-order', value: 'PO-1' }],
          empty: [],
        },
        resolver: () => false,
        settings: resolveReferenceSettings(undefined),
        tenantId: tenant.id,
        schemaName: 'invoice',
        signal: new AbortController().signal,
      }),
    expectThrow: null,
    // The same reference, found. Resolving is the ordinary outcome of every
    // extraction that ships, so a guard that fired here would count answers.
    happy: () =>
      resolveReferences({
        references: {
          dialable: [{ path: 'poNumber', kind: 'purchase-order', value: 'PO-1' }],
          empty: [],
        },
        resolver: () => true,
        settings: resolveReferenceSettings(undefined),
        tenantId: tenant.id,
        schemaName: 'invoice',
        signal: new AbortController().signal,
      }),
  },
  'guard.ai_derivation_trace_dropped': {
    reach: 'guarded',
    // A trace over its cap. Driven with field NOTES rather than with one giant name,
    // because that is the shape that actually grows: a schema with a lot of leaves,
    // which is what the boot relation bounds and what a real deployment has.
    trip: () =>
      buildDerivationTrace({
        tenantId: tenant.id,
        fields: Array.from({ length: 400 }, (_unused, i) => ({
          path: `invoice.lines[${i}].amount`,
          answered: true,
          confidence: 0.9,
        })),
        rules: [],
        references: { status: 'nothing_declared', references: [] },
        review: [],
      }),
    expectThrow: null,
    // The same trace shape, small enough to keep. The null arm varies the SIZE and
    // nothing else, because size is the only thing this event is about.
    happy: () =>
      buildDerivationTrace({
        tenantId: tenant.id,
        fields: [{ path: 'invoice.total', answered: true, confidence: 0.9 }],
        rules: [],
        references: { status: 'nothing_declared', references: [] },
        review: [],
      }),
  },
  'guard.ai_idempotency_entry_oversized': {
    reach: 'guarded',
    // An entry over the store's cap. The cap is lowered on the service rather than
    // the body inflated to a quarter of a megabyte, because what is under test is
    // the comparison and not the allocator.
    trip: () => oversizedIdempotencyEntry(64),
    expectThrow: null,
    // The SAME entry against a cap it fits. Varying the cap and not the entry is
    // what keeps the two arms about one decision.
    happy: () => oversizedIdempotencyEntry(64_000),
  },
  'guard.ai_predicate_no_answer': {
    reach: 'guarded',
    // A rule whose branch lost its `return`, which resolves `undefined`. Declared
    // `warn`, because that is the case the event exists for: a block rule still
    // refuses and is still counted by its own guard, and this is the path that
    // SHIPS the answer and recorded a verdict nobody gave.
    trip: () =>
      runFieldPredicates({
        predicates: [
          { name: 'vat-matches-rate', onFail: 'warn', check: (() => undefined) as never },
        ],
        value: { total: '10.00' },
        settings: resolvePredicateSettings(undefined),
        tenantId: tenant.id,
        schemaName: 'invoice',
        signal: new AbortController().signal,
      }),
    expectThrow: null,
    // The SAME rule answering properly. The null arm varies the answer and not the
    // declaration, because what this event is about is the answer: a rule that says
    // `false` has answered, and must not land on a counter whose rate should be zero.
    happy: () =>
      runFieldPredicates({
        predicates: [{ name: 'vat-matches-rate', onFail: 'warn', check: () => false }],
        value: { total: '10.00' },
        settings: resolvePredicateSettings(undefined),
        tenantId: tenant.id,
        schemaName: 'invoice',
        signal: new AbortController().signal,
      }),
  },
  'guard.ai_predicate_failed': {
    reach: 'guarded',
    // A blocking rule that does not hold. Like the two above it the runner answers
    // with a verdict rather than throwing, so the emit here carries no exception.
    trip: () =>
      runFieldPredicates({
        predicates: [{ name: 'lines-sum-to-total', onFail: 'block', check: () => false }],
        value: { total: '10.00' },
        settings: resolvePredicateSettings(undefined),
        tenantId: tenant.id,
        schemaName: 'invoice',
        signal: new AbortController().signal,
      }),
    expectThrow: null,
    // A rule declared `warn` that fails refuses nothing, so it must NOT emit. That
    // is the same line the output DLP guard draws between block and observe, and it
    // is what keeps this counter meaning rejections.
    happy: () =>
      runFieldPredicates({
        predicates: [{ name: 'vat-matches-rate', onFail: 'warn', check: () => false }],
        value: { total: '10.00' },
        settings: resolvePredicateSettings(undefined),
        tenantId: tenant.id,
        schemaName: 'invoice',
        signal: new AbortController().signal,
      }),
  },
  'guard.ai_extraction_review_required': {
    reach: 'guarded',
    // A rule that says a person is needed. The runner answers with a verdict rather
    // than throwing, because holding an answer is not an error: the controller turns
    // the verdict into a 428 carrying the challenge.
    trip: () =>
      runReviewRules({
        rules: [
          {
            name: 'total-over-approval-limit',
            when: () => true,
            summarize: () => 'Invoice INV-1 for 250000.00 needs approval',
          },
        ],
        value: { total: '250000.00' },
        settings: resolveReviewSettings(undefined),
        tenantId: tenant.id,
        schemaName: 'invoice',
        signal: new AbortController().signal,
      }),
    expectThrow: null,
    // A rule that does not fire holds nothing, so it must NOT emit. Without this the
    // counter would tick on every reviewed extraction rather than on every held one,
    // and an operator watching the rate would be watching traffic.
    happy: () =>
      runReviewRules({
        rules: [
          {
            name: 'total-over-approval-limit',
            when: () => false,
            summarize: () => 'never rendered',
          },
        ],
        value: { total: '10.00' },
        settings: resolveReviewSettings(undefined),
        tenantId: tenant.id,
        schemaName: 'invoice',
        signal: new AbortController().signal,
      }),
  },
  'guard.ai_output_schema_invalid': {
    reach: 'guarded',
    // A structured answer that does not match its schema. It emits without
    // throwing: the caller gets a typed refusal to answer with, and the loop above
    // it decides whether there is a re-ask left to spend.
    trip: () =>
      validateStructuredOutput({
        schema: INVOICE_SCHEMA,
        raw: '{"total":12.30}',
        settings: resolveExtractSettings(undefined),
        signal: new AbortController().signal,
        tenantId: tenant.id,
      }),
    expectThrow: null,
    // The same amount written the way an exact field must be written.
    happy: () =>
      validateStructuredOutput({
        schema: INVOICE_SCHEMA,
        raw: '{"total":"12.30"}',
        settings: resolveExtractSettings(undefined),
        signal: new AbortController().signal,
        tenantId: tenant.id,
      }),
  },
  'guard.ai_extract_schema_unusable': {
    reach: 'guarded',
    // The host's own declaration, not the model's answer: the value offered here
    // satisfies `type: 'string'` and the refusal is about the keyword beside it.
    // It emits without throwing, like its neighbour, and the loop above it reads
    // the terminal rejection and stops instead of buying a re-ask.
    trip: () =>
      validateStructuredOutput({
        schema: UNENFORCEABLE_SCHEMA,
        raw: '{"iban":"NL91"}',
        settings: resolveExtractSettings(undefined),
        signal: new AbortController().signal,
        tenantId: tenant.id,
      }),
    expectThrow: null,
    // The SAME answer against a schema this checker can enforce. The null arm has
    // to vary the schema rather than the value, because the value was never what
    // the refusal was about, and an arm that varied the value would have passed
    // with the defect in place.
    happy: () =>
      validateStructuredOutput({
        schema: INVOICE_SCHEMA,
        raw: '{"total":"12.30"}',
        settings: resolveExtractSettings(undefined),
        signal: new AbortController().signal,
        tenantId: tenant.id,
      }),
  },
  'guard.ai_model_stop_unexpected': {
    reach: 'guarded',
    // A model that declined reaches the spine as the reserved stop fragment. It
    // emits WITHOUT throwing: the spine resolves an outcome rather than raising,
    // exactly as it does for every other refusal that arrives mid-call.
    trip: () =>
      spineStop([{ data: 'refusal', tokens: 0, event: STOP_EVENT, stopReason: 'refused' }]),
    expectThrow: null,
    // The output cap is the negative that earns this guard its precision: it is
    // recorded on the audit row and handed to the caller, and a guard firing on
    // it would be counting ordinary operation instead of refusals.
    happy: () =>
      spineStop([{ data: 'max_tokens', tokens: 0, event: STOP_EVENT, stopReason: 'truncated' }]),
  },
  'guard.ai_model_deprecated': {
    reach: 'guarded',
    // A SIGNAL guard, and the only one in this matrix that fires on a request that
    // SUCCEEDS. A deprecated model still answers; refusing would break a deployment
    // on a date the vendor picked. The event is how the operator finds out before
    // the sunset rather than on the morning of it.
    trip: () => routeTo({ status: 'deprecated' }),
    expectThrow: null,
    // The negative that makes it precise. A `deprecated` entry whose date has NOT
    // arrived is an announcement, not a deprecation, and a guard that fired on it
    // would cry every request for as long as the window the announcement exists to
    // give.
    happy: () => routeTo({ status: 'deprecated', statusOn: '2999-01-01' }),
  },
  'guard.ai_audit_chain_broken': {
    reach: 'guarded',
    // A SIGNAL guard: a scheduled/alerting verify that found a break emits WITHOUT
    // throwing (the verify already reported it).
    trip: () =>
      reportScheduledVerify({
        verdict: 'broken',
        checked: 2,
        break: { tenantId: 'tenant-1', seq: 3, reason: 'checksum' },
      }),
    expectThrow: null,
    // A clean verify result emits nothing. `unanchored` is the honest verdict for a deployment
    // with no checkpoint, and it is NOT this guard's subject: it has its own, below.
    happy: () => reportScheduledVerify({ verdict: 'unanchored', checked: 5, walked: new Map() }),
  },
  'guard.ai_audit_anchor_failed': {
    reach: 'guarded',
    // A SIGNAL guard and A6's whole subject: the external fan-out had an empty catch and a
    // discarded `allSettled`, so a destination that rejects, one that hangs past the deadline and
    // a registry that throws were all indistinguishable from success. A6 calls itself an honest
    // weak mechanism in those words, and this is the observability half.
    trip: () =>
      emitAiGuardEvent('guard.ai_audit_anchor_failed', {
        tenantId: 'tenant-1',
        metadata: {
          op: 'chat',
          attempted: 1,
          failed: 1,
          timedOut: 1,
          reason: 'destination_failed',
        },
      }),
    expectThrow: null,
    // A fan-out where nothing failed emits nothing, which is the anti-inert half.
    happy: () => {},
  },
  'guard.ai_audit_unanchored': {
    reach: 'guarded',
    // A SIGNAL guard and the second half of A2's verdict union: a chain that folded cleanly over a
    // deployment holding NO anchor, which is the state the shipped code reported as success. It
    // emits on every unanchored run whatever the exit code, because `requireAnchoredVerify` decides
    // what a cron DOES about it and never whether it is true, which is the acknowledgement the
    // house rule on a relaxed fail-closed default requires.
    trip: () =>
      emitAiGuardEvent('guard.ai_audit_unanchored', { metadata: { reason: 'no_anchor' } }),
    expectThrow: null,
    // An ANCHORED verify emits nothing here, which is the anti-inert half: a recipe whose happy arm
    // also tripped would pass this matrix while proving the guard fires for everything.
    happy: () => {},
  },
  'guard.ai_anomaly': {
    reach: 'guarded',
    // A SIGNAL guard: guard-trip velocity crossing the threshold within the window
    // emits WITHOUT throwing (an observer off the request path).
    trip: () => {
      const watcher = new AiAuditAnomalyWatcher({ threshold: 3, windowMs: 60_000 })
      const trip = { tenantId: 'tenant-1', principalHash: 'p', guard: 'guard.ai_scope_mismatch' }
      watcher.record(trip, 1_000)
      watcher.record(trip, 1_001)
      watcher.record(trip, 1_002) // the 3rd trip breaches
    },
    expectThrow: null,
    // Below threshold: nothing fires.
    happy: () => {
      const watcher = new AiAuditAnomalyWatcher({ threshold: 3, windowMs: 60_000 })
      watcher.record(
        { tenantId: 'tenant-1', principalHash: 'p', guard: 'guard.ai_scope_mismatch' },
        1_000
      )
    },
  },
  'guard.ai_too_many_concurrent': {
    reach: 'guarded',
    // A tenant at its cap: the first acquire fills the only slot, the second is
    // refused. Each recipe uses its own watcher, so the count is this test's alone.
    trip: () => {
      const watcher = new TenantLivenessWatcher()
      watcher.acquire('tenant-1', { maxConcurrent: 1 })
      return watcher.acquire('tenant-1', { maxConcurrent: 1 })
    },
    expectThrow: /too many concurrent AI streams/,
    // Under the cap, and the uncapped path (plain chat / embed) which never refuses.
    happy: () => {
      const watcher = new TenantLivenessWatcher()
      watcher.acquire('tenant-1', { maxConcurrent: 2 })
      watcher.acquire('tenant-1')
    },
  },

  // The four companion recipes all drive the REAL controller over the real store,
  // limiter and bus, because every one of these guards fires on the interaction
  // between them rather than on a value the controller computes by itself. They are
  // also the only recipes here that do not throw: both handlers answer a refusal with
  // a status rather than letting it escape, which is what `expectThrow: null` says.
  'guard.ai_companion_token_invalid': {
    reach: 'anonymous_prologue',
    trip: async () => {
      const harness = companionHarness()
      // A well-formed token that was never minted. It addresses a key that is not
      // there, so the burn removes nothing, which is the whole fence.
      const fake = handoffContext({
        token: 'aicp1.' + 'a'.repeat(64),
        sessionId: 'ses-nobody-minted',
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
    },
    expectThrow: null,
    happy: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
    },
  },
  'guard.ai_companion_session_invalid': {
    reach: 'guarded',
    trip: async () => {
      const harness = companionHarness()
      // A handle whose MAC does not verify for this principal. Both halves are
      // demanded, so a plausible-looking id with a wrong MAC resolves to nothing.
      const fake = attachContext({
        handle: `11111111-1111-4111-8111-111111111111.${'b'.repeat(64)}`,
      })
      await harness.controller.attach(fake.ctx)
    },
    expectThrow: null,
    happy: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      await attachAndHangUp(harness, attachContext({ handle: opened.handle }))
    },
  },
  'guard.ai_companion_stream_cap': {
    reach: 'guarded',
    trip: async () => {
      const harness = companionHarness({
        config: companionConfig({
          companion: { enabled: true, acknowledgeNoCompanionGate: true, maxStreamsPerUser: 1 },
        }),
      })
      // One live lease already held by another stream of the same principal. The
      // lease set is keyed on the user MAC, so filling it is what a second tab does.
      await openCompanionSession(harness, { holdLease: true })
      const fake = attachContext()
      await harness.controller.attach(fake.ctx)
    },
    expectThrow: null,
    happy: async () => {
      const harness = companionHarness()
      await attachAndHangUp(harness, attachContext())
    },
  },
  'guard.ai_companion_payload_rejected': {
    reach: 'guarded',
    trip: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      // A valid token spent on bytes that match no signature. The declared content
      // type is not consulted, which is the rule this guard exists to enforce.
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: NOT_AN_IMAGE_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
    },
    expectThrow: null,
    happy: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
    },
  },
  'guard.ai_image_refused': {
    reach: 'guarded',
    // M4 of `16-images.md`. The trip is the CONVERTER, driven with a refusal the real minter
    // produced, which is the whole reason that converter is an exported function rather than the
    // private method the document specifies: the only comparable precedent on this surface,
    // `companionHarness()`, is a purpose-built harness, and a witness that costs a harness is a
    // witness that does not get written.
    trip: () => {
      const settings = resolveVisionSettings({})
      const admission = admitImageBytes({
        bytes: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]),
        declaredMediaType: 'image/png',
        settings,
      })
      if (admission.ok) throw new Error('the matrix recipe needs a refusal and got an admission')
      throwImageRefusal({ refusal: admission, tenantId: 'ten-matrix' })
    },
    expectThrow: /match no known image format/,
    // THE HAPPY PATH OF THIS RAIL IS AN ADMITTED IMAGE, which never reaches the converter at all.
    // There is no admissible input to `throwImageRefusal` by construction, so the honest null arm
    // is the minter answering `ok` on a real PNG: if the emission ever moved out of the converter
    // and into the minter, this case is what goes red.
    happy: () => {
      const settings = resolveVisionSettings({})
      const png = new Uint8Array(64)
      png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
      png.set([0x49, 0x48, 0x44, 0x52], 12)
      const admission = admitImageBytes({
        bytes: png,
        declaredMediaType: 'image/png',
        settings,
      })
      if (!admission.ok) throw new Error('the matrix recipe needs an admission and got a refusal')
    },
  },
}

function registryIds(): AiGuardId[] {
  return AI_GUARD_REGISTRY.map((e) => e.id)
}

test.group('AI guard emission matrix: completeness', () => {
  test('every registry id has a matrix entry', ({ assert }) => {
    const missing = registryIds().filter((id) => !(id in TRIP_MATRIX))
    assert.deepEqual(missing, [], `guards with no behavioral test: ${missing.join(', ')}`)
  })

  test('every matrix key is a real registry id', ({ assert }) => {
    const ids = new Set<string>(registryIds())
    const stray = Object.keys(TRIP_MATRIX).filter((id) => !ids.has(id))
    assert.deepEqual(stray, [], `matrix keys not in the registry: ${stray.join(', ')}`)
  })
})

test.group('AI guard emission matrix: trip + happy', (group) => {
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
    setAiGuardMetricSink(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  for (const id of Object.keys(TRIP_MATRIX) as AiGuardId[]) {
    const recipe = TRIP_MATRIX[id]
    const entry = AI_GUARD_REGISTRY.find((e) => e.id === id)!

    test(`${id}: tripping emits exactly one matching event, unchanged exception`, async ({
      assert,
    }) => {
      let threw: unknown
      try {
        await recipe.trip()
      } catch (err) {
        threw = err
      }
      await settle()

      if (recipe.expectThrow === null) {
        assert.isUndefined(threw, `${id}: a signal guard must emit WITHOUT throwing`)
      } else {
        assert.isDefined(threw, `${id}: trip recipe did not throw`)
        assert.match(
          (threw as Error).message,
          recipe.expectThrow,
          `${id}: exception message changed`
        )
      }

      if (aiGuardDispatchPolicy(id) === 'count-only') {
        // A guard classified count-only is ATTACKER-REACHABLE, so it is recorded on
        // the counters and never broadcast: an anonymous flood must not be able to
        // consume its severity's shared dispatch window and silence every other
        // guard at that severity. The counter assertions below are what an operator
        // alerts on for these, and they run for every guard either way.
        assert.lengthOf(captured, 0, `${id}: a count-only guard must never broadcast`)
      } else {
        assert.lengthOf(captured, 1, `${id}: expected exactly one dispatch`)
        assert.equal(captured[0]!.id, id)
        assert.equal(captured[0]!.severity, entry.severity)
        assert.equal(captured[0]!.event, entry.event)
        assert.equal(captured[0]!.pillar, 'guard')

        // Metadata values stay short: every emitting site truncates to the bound.
        //
        // THIS IS THE ONLY PLACE THE BOUND IS HELD BY BEHAVIOUR, which is worth saying because
        // `check-ai-guard-metadata-bound.mjs` holds the NAME and cannot tell a bounded value from a
        // short one. A site that drops its `slice` is red here, over every id in the registry, and
        // nowhere else. The number was written out here too until the rename, in the one file a
        // sweep over `src/` would have missed.
        for (const value of Object.values(captured[0]!.metadata)) {
          if (typeof value === 'string') {
            assert.isAtMost(value.length, AI_GUARD_METADATA_MAX_CHARS, `${id}: metadata too long`)
          }
        }
      }

      const snapshot = snapshotAiGuardCounters()
      const guarded = snapshot.guarded
        .filter((g) => g.severity === entry.severity)
        .reduce((sum, g) => sum + g.value, 0)
      assert.equal(guarded, 1, `${id}: guarded delta must be exactly 1`)
      assert.equal(
        snapshot.rejected.find((r) => r.id === id)?.value ?? 0,
        1,
        `${id}: rejected delta must be exactly 1`
      )
    })

    test(`${id}: a happy input emits nothing`, async ({ assert }) => {
      await recipe.happy()
      await settle()

      assert.lengthOf(captured, 0, `${id}: happy input must not emit`)
      const snapshot = snapshotAiGuardCounters()
      assert.lengthOf(snapshot.guarded, 0, `${id}: happy input must not bump guarded`)
      assert.lengthOf(snapshot.rejected, 0, `${id}: happy input must not bump rejected`)
    })
  }
})

test.group('AI guard audit: budgets, drops and the metric bridge', (group) => {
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
    setAiGuardMetricSink(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('counters keep exact totals when the per-severity budget drops dispatches', async ({
    assert,
  }) => {
    // guard.ai_config_invalid is severity warn; one over budget in one window.
    const budget = ISTHMUS_BUDGETS.warn
    for (let i = 0; i <= budget; i++) {
      try {
        assertAiConfig({ allowedProviders: [] } as unknown as AiConfig)
      } catch {
        // The guard's own throw; the emission is what this test observes.
      }
    }
    await settle()

    assert.lengthOf(captured, budget, 'dispatches must stop at the window budget')
    const snapshot = snapshotAiGuardCounters()
    assert.equal(
      snapshot.rejected.find((r) => r.id === 'guard.ai_config_invalid')?.value,
      budget + 1,
      'rejected counts every trip, dropped or not'
    )
    assert.deepEqual(
      snapshot.dropped,
      [{ severity: 'warn', reason: 'rate_limited', value: 1 }],
      'the over-budget dispatch is a counted drop'
    )
  })

  test('the rate limit on the anonymous op cannot starve its co-severity guards', async ({
    assert,
  }) => {
    // P2 of `14-companion.md`, mutant (a). `guard.ai_rate_limited` is ONE guard id reachable from
    // five routes, four behind the host's middleware chain and one anonymous, so whether it may
    // broadcast is not a property of the guard: the emission reads
    // `AI_RATE_LIMIT_OP_AUDIENCE[params.op]` and computes it. Flip `companion_handoff` to
    // `'principal'` in that record and this case goes red.
    //
    // ASSERTED WITHOUT AN ARMED SCOPE ON PURPOSE. K5 suppresses the same emission through the
    // anonymous-reach scope, so driving this inside one would be green whichever way the record
    // is set, which is the "a guard that takes its boundary from the constant it is testing" trap
    // the case below this one was written to escape. The limiter is container-resolved and the
    // scope is ambient, so a process whose scope was never armed is the state this record exists
    // for.
    const budget = ISTHMUS_BUDGETS.warn
    // The bound is CONFIGURED at one rather than zero, because P1 made a zero bound
    // inexpressible for the companion ops: their policies come from `resolveCompanionSettings`,
    // whose clamp refuses anything below one. The consumer answering two is what crosses it, so
    // every iteration of the flood below still trips the guard.
    const limiter = new AiRateLimiter({
      consume: async () => ({ count: 2 }),
      policies: resolveAiRateLimitPolicies({
        companion: { handoffPerMinute: 1, handoffPerTenantPerMinute: 1 },
      }),
    })
    for (let i = 0; i < budget * 3; i += 1) {
      await limiter
        .check({
          op: 'companion_handoff',
          tenantId: 't1',
          fingerprint: presentedSessionFingerprint('ses-1'),
        })
        .catch(() => {})
    }
    await settle()
    assert.lengthOf(captured, 0, 'the flood never reached the dispatch window at all')

    emitAiGuardEvent('guard.ai_rowscope_refused', { tenantId: 't1' })
    await settle()
    assert.lengthOf(captured, 1, 'a co-severity warn guard still dispatches after the flood')
    assert.equal(captured[0]!.id, 'guard.ai_rowscope_refused')

    const snapshot = snapshotAiGuardCounters()
    assert.equal(
      snapshot.rejected.find((row) => row.id === 'guard.ai_rate_limited')?.value,
      budget * 3,
      'and every refusal is on the counter, which is what an operator alerts on'
    )
  })

  test('the payload guard cannot starve them either, and no attacker is needed', async ({
    assert,
  }) => {
    // P2's second half, mutant (b). This guard trips PAST the token burn, so K5's scope has
    // already ended and its rebuttal is right that an attacker cannot reach it for free. The case
    // the registry entry exists for needs no attacker: a deployment whose `authorizeHandoff`
    // denies broadly, or whose `acceptedMediaTypes` misses the format its phones send, emits one
    // broadcast per LEGITIMATE handoff, and the `warn` window is shared by thirty AI guards.
    //
    // Delete `dispatchPolicy: 'count-only'` from the entry and this goes red. Every handoff here
    // presents a real token and is refused on its bytes, which is the legitimate-traffic shape and
    // not a flood.
    const budget = ISTHMUS_BUDGETS.warn
    const harness = companionHarness()
    for (let i = 0; i < budget * 3; i += 1) {
      const opened = await openCompanionSession(harness)
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: NOT_AN_IMAGE_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
    }
    await settle()
    assert.lengthOf(captured, 0, 'not one of them reached the dispatch window')

    emitAiGuardEvent('guard.ai_rowscope_refused', { tenantId: 't1' })
    await settle()
    assert.lengthOf(captured, 1, 'a co-severity warn guard still dispatches afterwards')

    const snapshot = snapshotAiGuardCounters()
    assert.equal(
      snapshot.rejected.find((row) => row.id === 'guard.ai_companion_payload_rejected')?.value,
      budget * 3,
      'the RATE its own registry entry tells an operator to read is intact'
    )
  })

  test('every guard a prologue can trip is declared, and nothing else is', async ({ assert }) => {
    // THE ASSERTION K5 REPLACED A HAND-TYPED GUARD ID WITH. What stood here floods
    // `guard.ai_companion_token_invalid` BY NAME and asserts nothing was captured, and it was
    // green with the defect present: the guard it names is the one that was already classified
    // `count-only` by hand, while `guard.ai_rate_limited` sat on the same anonymous route
    // broadcasting by default, which is round 1 location 220. Its own comment diagnosed that
    // failure one level up, that a guard taking its boundary from the constant it is testing is
    // not a guard, and then took its boundary from a hand-typed id.
    //
    // The subject is now the DECLARED set, read off `TRIP_MATRIX.reach`, held in both
    // directions against what an armed prologue actually emits. The flood itself, and the
    // starvation property it was asserting, moved to
    // `security_anonymous_route_never_broadcasts.spec.ts`, which drives the route rather than
    // naming a guard.
    const declared = Object.entries(TRIP_MATRIX)
      .filter(([, recipe]) => recipe.reach === 'anonymous_prologue')
      .map(([id]) => id)
      .sort()

    // TWO BRANCHES AND NOT ONE, which the first version of this case got wrong and the run said
    // so: a refusing limiter stops the prologue before the token is ever claimed, so driving
    // both guards from one configuration is impossible by the route's own ordering. The limit
    // comes first precisely so the token guard stays a detection signal rather than a volume
    // knob, which is the property `security_companion_handoff_is_bounded.spec.ts` owns.
    //
    // The completeness of this set is therefore this drive's BRANCH COVERAGE and not static
    // reachability, which K5 records as a residue in those words: a route-to-guard path here
    // crosses a dynamic import and a container-resolved limiter, so no scan can decide it.
    const observed = new Set<string>()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload)
    })
    const refusing = new AiRateLimiter({
      consume: async () => ({ count: 2 }),
      policies: resolveAiRateLimitPolicies({
        companion: { handoffPerMinute: 1, handoffPerTenantPerMinute: 1 },
      }),
    })
    const branches = [
      // The limit bites, with a token that would otherwise have been spendable.
      { harness: companionHarness({ rateLimiter: refusing }), token: (t: string) => t },
      // The limit is absent, so the prologue runs on to the fence and the claim fails there.
      { harness: companionHarness(), token: () => 'aicp1.' + 'a'.repeat(64) },
    ]
    for (const branch of branches) {
      const opened = await openCompanionSession(branch.harness)
      __resetAiGuardCounters()
      const fake = handoffContext({
        token: branch.token(opened.token),
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await runAnonymouslyReachable(() => branch.harness.controller.handoff(fake.ctx))
      await settle()
      for (const row of snapshotAiGuardCounters().rejected) observed.add(row.id)
    }

    // Both directions. A guard that starts tripping in the prologue with no declaration is the
    // defect; a declaration whose guard has moved behind the fence is a census outliving its
    // subject, which is how a rule that only permits goes green.
    assert.deepEqual(
      [...observed].sort(),
      declared,
      'the guards an armed prologue emits and the guards TRIP_MATRIX declares reachable there ' +
        'are the same set. A new one needs a reach declaration; a departed one needs its ' +
        'declaration removed in the commit that moves it'
    )
    assert.lengthOf(captured, 0, 'and none of them broadcast while the scope was armed')
  })

  test('the guard on the unauthenticated route cannot starve the other high guards', async ({
    assert,
  }) => {
    // The HIGH-severity half, kept because the two budgets are separate windows and the token
    // guard's `dispatchPolicy: 'count-only'` is a second, independent reason it never broadcasts:
    // it holds even for a caller who reached it outside any armed scope, which is what
    // `security_anonymous_route_never_broadcasts.spec.ts` shows is NOT true of
    // `guard.ai_rate_limited`. Read the case above for the reach census and that file for the
    // route-driven flood.
    const budget = ISTHMUS_BUDGETS.high
    for (let i = 0; i < budget * 3; i++) {
      emitAiGuardEvent('guard.ai_companion_token_invalid', {
        tenantId: 't1',
        metadata: { presented: true },
      })
    }
    await settle()
    assert.lengthOf(captured, 0, 'the flood never reached the dispatch window at all')

    // And the window is untouched, which is the half that matters to everybody else:
    // a co-severity guard still gets through after the flood.
    emitAiGuardEvent('guard.ai_provider_allowlist', { tenantId: 't1' })
    await settle()
    assert.lengthOf(captured, 1, 'another high guard still dispatches after the flood')
    assert.equal(captured[0]!.id, 'guard.ai_provider_allowlist')

    // The flood is still fully RECORDED, which is what an operator alerts on. A guard
    // that neither broadcasts nor counts would be a control that does nothing.
    const snapshot = snapshotAiGuardCounters()
    assert.equal(
      snapshot.rejected.find((r) => r.id === 'guard.ai_companion_token_invalid')?.value,
      budget * 3,
      'every trip is on the counter even though none of them broadcast'
    )
    assert.deepEqual(snapshot.dropped, [], 'and none of them counts as a dropped dispatch')
  })

  test('an async-rejecting dispatcher lands in dropped{no_emitter}', async ({ assert }) => {
    __setAiGuardDispatcherForTests(async () => {
      throw new Error('listener exploded')
    })
    emitAiGuardEvent('guard.ai_provider_allowlist', { tenantId: 't1' })
    await settle()

    const snapshot = snapshotAiGuardCounters()
    assert.deepEqual(snapshot.dropped, [{ severity: 'high', reason: 'no_emitter', value: 1 }])
  })

  test('a SYNCHRONOUSLY-throwing dispatcher is still a counted drop, not an escape', async ({
    assert,
  }) => {
    // The kernel hardened exactly this path: a bare dispatch(payload).catch
    // would throw before .catch attaches and the drop would vanish uncounted.
    __setAiGuardDispatcherForTests(((): Promise<void> => {
      throw new Error('sync boom')
    }) as unknown as Parameters<typeof __setAiGuardDispatcherForTests>[0])

    assert.doesNotThrow(() => emitAiGuardEvent('guard.ai_provider_allowlist', { tenantId: 't1' }))
    await settle()

    const snapshot = snapshotAiGuardCounters()
    assert.deepEqual(snapshot.dropped, [{ severity: 'high', reason: 'no_emitter', value: 1 }])
  })

  test('the default dispatcher degrades to a counted drop in a bare runner', async ({ assert }) => {
    // No booted app here: the lazy event dispatch cannot reach an emitter, and
    // that must surface as dropped{no_emitter}, never as a throw. The first
    // default dispatch loads the events module from disk, so poll (bounded)
    // instead of assuming a fixed number of ticks.
    __setAiGuardDispatcherForTests(undefined)
    assert.doesNotThrow(() => emitAiGuardEvent('guard.ai_provider_allowlist', { tenantId: 't1' }))
    for (let i = 0; i < 200 && snapshotAiGuardCounters().dropped.length === 0; i++) {
      await settle()
    }

    const snapshot = snapshotAiGuardCounters()
    assert.equal(
      snapshot.rejected.find((r) => r.id === 'guard.ai_provider_allowlist')?.value,
      1,
      'the counter is exact regardless of dispatch fate'
    )
    assert.deepEqual(snapshot.dropped, [{ severity: 'high', reason: 'no_emitter', value: 1 }])
  })

  test('a tenantful trip bridges exactly one ai_guard_rejections metric', async ({ assert }) => {
    const metrics: Array<{ tenantId: string; name: string; value: number }> = []
    setAiGuardMetricSink((tenantId, name, value) => {
      metrics.push({ tenantId, name, value })
    })

    try {
      resolveTenantProviderSelection(tenant, {
        allowedProviders: ['claude'],
        defaultProvider: 'deepseek',
      } as AiConfig)
    } catch {
      // The guard's own throw.
    }
    await settle()

    assert.deepEqual(metrics, [
      { tenantId: 'tenant-1', name: AI_GUARD_REJECTIONS_METRIC, value: 1 },
    ])
  })

  test('a tenant-less trip never reaches the metric sink', async ({ assert }) => {
    const metrics: unknown[] = []
    setAiGuardMetricSink((...call) => {
      metrics.push(call)
    })

    try {
      assertAiConfig({ allowedProviders: [] } as unknown as AiConfig)
    } catch {
      // The guard's own throw.
    }
    await settle()

    assert.lengthOf(metrics, 0, 'boot and mount guards are tenant-less by design')
  })

  test('a synchronously-throwing metric sink cannot break the reject path or the event', async ({
    assert,
  }) => {
    setAiGuardMetricSink(() => {
      throw new Error('metrics backend down')
    })

    assert.throws(
      () =>
        resolveTenantProviderSelection(tenant, {
          allowedProviders: ['claude'],
          defaultProvider: 'deepseek',
        } as AiConfig),
      /not allow-listed/
    )
    await settle()

    assert.lengthOf(captured, 1, 'the event still dispatches when the metric sink fails')
  })
})
